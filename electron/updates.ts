import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

export const productName = 'Talisman Vault'
const bundleName = `${productName}.app`
const bundleIdentifier = 'com.talismantimpac.talisman-vault'
type ExpectedBuild = { version: string; commit: string }

export function applicationsFolder() {
  return join(homedir(), 'Applications')
}

/** Resolves the running .app bundle from the executable path, if it is one. */
export function runningBundle(executable: string) {
  const bundle = resolve(dirname(executable), '..', '..')
  return basename(bundle) === bundleName ? bundle : undefined
}

/** Updates replace the running bundle, or the usual Applications copy. */
export function installTarget(running?: string) {
  return running ?? join(applicationsFolder(), bundleName)
}

function run(file: string, args: string[], cwd: string, timeout: number, message: string) {
  // Fixed executables and argument arrays. No shell strings from user input.
  return new Promise<void>((resolvePromise, reject) => {
    const child = spawn(file, args, {
      cwd,
      env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
      stdio: 'ignore',
      detached: true,
    })
    let settled = false
    const abort = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
      reject(new Error(message))
    }
    const timer = setTimeout(abort, timeout)
    child.once('error', abort)
    child.once('close', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code === 0) resolvePromise()
      else reject(new Error(message))
    })
  })
}

/** Builds the current checkout with the owner's own toolchain through a login shell. */
export async function buildPackage(repo: string) {
  await run('/bin/zsh', ['-lc', 'pnpm install --frozen-lockfile --prefer-offline && pnpm package:mac'], repo, 15 * 60_000,
    'The update build did not finish. Run pnpm package:mac in the repository to see the details.')
}

const versionPattern = /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/

/** Locate a candidate only. Its directory name is not evidence of the packaged build. */
export async function packagedApp(repo: string, version: string, arch = process.arch) {
  if (!versionPattern.test(version)) throw new Error('The source version is not valid.')
  const path = join(repo, 'release', `v${version}`, `${productName}-darwin-${arch}`, bundleName)
  const entry = await lstat(path).catch(() => null)
  return entry?.isDirectory() ? path : null
}

const macBundle = {
  copy: (next: string, staging: string) =>
    run('/usr/bin/ditto', [next, staging], '/', 5 * 60_000, 'The update could not be copied into place.'),
  verifySignature: (path: string) =>
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', path], '/', 2 * 60_000,
      'The copied update failed its code signature check.'),
  async readPlist(path: string) {
    const { stdout } = await promisify(execFile)('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', path], {
      encoding: 'utf8', timeout: 10_000, maxBuffer: 256 * 1024,
    })
    return stdout
  },
  async readManifest(path: string) {
    // Electron's filesystem API can read inside app.asar without executing its code.
    const entry = await lstat(path)
    if (!entry.isFile() || entry.size > 64 * 1024) throw new Error()
    return readFile(path, 'utf8')
  },
}

async function metadata(read: (path: string) => Promise<string>, path: string): Promise<Record<string, unknown>> {
  try {
    const value = JSON.parse(await read(path))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* Do not expose raw file or command errors. */ }
  throw new Error('The copied update has missing or unreadable build metadata.')
}

export async function verifyBundle(path: string, expected: ExpectedBuild, io = macBundle) {
  if (!versionPattern.test(expected.version) || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(expected.commit)) {
    throw new Error('The expected update version or source commit is invalid.')
  }
  await io.verifySignature(path)
  const info = await metadata(io.readPlist, join(path, 'Contents', 'Info.plist'))
  const manifest = await metadata(io.readManifest, join(path, 'Contents', 'Resources', 'app.asar', 'package.json'))
  if (info.CFBundleIdentifier !== bundleIdentifier || info.CFBundleName !== productName ||
      manifest.name !== 'talisman-vault' || manifest.productName !== productName) {
    throw new Error('The copied update does not identify itself as Talisman Vault.')
  }
  if (info.CFBundleShortVersionString !== expected.version || manifest.version !== expected.version) {
    throw new Error('The copied update does not match the expected version.')
  }
  if (manifest.sourceDirty !== false || manifest.sourceCommit !== expected.commit) {
    throw new Error('The copied update was not built from the expected clean source commit.')
  }
}

/**
 * Moves a staged bundle into place, keeping the previous bundle for rollback.
 * The caller installs only bundles that already passed verification.
 */
export async function swapBundle(staging: string, target: string) {
  const folder = dirname(target)
  await mkdir(folder, { recursive: true })
  const previous = join(folder, `.${bundleName}.old-${randomUUID()}`)
  const existing = await lstat(target).then(() => true, () => false)
  if (existing) await rename(target, previous)
  try {
    await rename(staging, target)
  } catch (error) {
    if (existing) await rename(previous, target).catch(() => undefined)
    throw error
  }
  return existing ? previous : undefined
}

export async function installBundle(next: string, target: string, expected: ExpectedBuild, io = macBundle) {
  const folder = dirname(target)
  await mkdir(folder, { recursive: true })
  const staging = join(folder, `.${bundleName}.new-${randomUUID()}`)
  try {
    await io.copy(next, staging)
    await verifyBundle(staging, expected, io)
    return await swapBundle(staging, target)
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}

const previousBundle = /^\.Talisman Vault\.app\.old-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Removes bundles left by earlier updates; only while the installed app exists. */
export async function cleanPreviousBundles(target: string) {
  const folder = dirname(target)
  const installed = await lstat(target).then(() => true, () => false)
  if (!installed) return
  for (const entry of await readdir(folder).catch(() => [] as string[])) {
    if (previousBundle.test(entry)) await rm(join(folder, entry), { recursive: true, force: true }).catch(() => undefined)
  }
}
