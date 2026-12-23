import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { ReleaseInfo } from '../shared/contracts.js'
import { removeStaging } from './remove-staging.js'

const project = 'talismanjt/talisman-vault'
const branch = 'main'
const mainRef = `refs/heads/${branch}`
const trackingRef = `refs/remotes/origin/${branch}`
const httpsOrigin = `https://github.com/${project}.git`
const publicApi = `https://api.github.com/repos/${project}/releases/latest`
const stableTag = /^v?(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/
const origins = new Set(
  ['https://github.com/', 'git@github.com:', 'ssh://git@github.com/']
    .flatMap(prefix => [prefix + project, `${prefix}${project}.git`]),
)
const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const unsuitable = 'Choose the root of a standard Talisman Vault clone on main, with the official GitHub origin.'
const syncing = new Set<string>()

export type RepositoryStatus = {
  path: string
  branch: string
  ahead: number
  behind: number
  dirty: boolean
  head: string
}

type Clone = { root: string, gitDir: string, url: string, head: string }

function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeout: number, message: string) {
  // No shell, inherited command overrides, raw stderr, or command strings in errors.
  // Bound output and kill the whole process group, including network helpers, on timeout.
  return new Promise<string>((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const output: Buffer[] = []
    let bytes = 0
    let denied = false
    const abort = () => {
      clearTimeout(timer)
      try { if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
      reject(new Error(message))
    }
    const timer = setTimeout(abort, timeout)
    const count = (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes <= 1024 * 1024) return true
      abort()
      return false
    }
    child.stdout.on('data', (chunk: Buffer) => { if (count(chunk)) output.push(chunk) })
    child.stderr.on('data', (chunk: Buffer) => {
      if (count(chunk) && /authentication failed|could not read username|terminal prompts disabled|returned error: (401|403)/i.test(chunk.toString())) {
        denied = true
      }
    })
    child.once('error', abort)
    child.once('close', code => {
      clearTimeout(timer)
      if (code === 0) resolve(Buffer.concat(output).toString('utf8'))
      else if (denied) reject(new Error('GitHub denied access to the public source. No sign-in is required. Try again later.'))
      else reject(new Error(message))
    })
  })
}

function git(args: string[], cwd = '/', message = 'Git could not read this clone.', timeout = 8_000) {
  return run('/usr/bin/git', [
    '--no-pager', '--no-optional-locks', '--no-replace-objects',
    '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.fsmonitor=false',
    '-c', 'core.untrackedCache=false',
    '-c', 'submodule.recurse=false',
    '-c', 'maintenance.auto=false',
    '-c', 'gc.auto=0',
    '-c', 'http.followRedirects=false',
    '-c', 'http.sslVerify=true',
    '-c', 'credential.helper=',
    '-c', 'credential.interactive=false',
    ...args,
  ], cwd, {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    LC_ALL: 'C',
    // Ignore user credentials, including curl's ~/.netrc and Git's keychain helpers.
    HOME: '/dev/null',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ALLOW_PROTOCOL: 'https',
  }, timeout, message)
}

function line(output: string) {
  return output.replace(/\n$/, '')
}

async function exists(path: string) {
  try { await lstat(path); return true } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function verifyMetadata(gitDir: string) {
  // Reject redirected metadata where Git reads or writes the worktree state,
  // fetched objects, or the branch and tracking refs.
  const dirs = ['objects', 'objects/info', 'objects/pack', 'refs', 'refs/heads', 'refs/remotes',
    'refs/remotes/origin', 'logs', 'logs/refs', 'logs/refs/heads', 'logs/refs/remotes', 'logs/refs/remotes/origin']
  const files = ['index', 'packed-refs', 'ORIG_HEAD', mainRef, trackingRef, 'logs/HEAD',
    `logs/${mainRef}`, `logs/${trackingRef}`]
  const validType = async (path: string, directory: boolean) => {
    try {
      const entry = await lstat(join(gitDir, path))
      return directory ? entry.isDirectory() : entry.isFile()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
      throw error
    }
  }
  const valid = await Promise.all([
    ...dirs.map(path => validType(path, true)),
    ...files.map(path => validType(path, false)),
  ])
  if (valid.some(value => !value)) throw new Error(unsuitable)
}

// Git config can select executable helpers, include files, rewrite URLs, or
// redirect the worktree. Read its keys without includes, from outside the clone,
// and accept only the ordinary clone settings and settings we hard-override.
const localKeys = new Set([
  'core.repositoryformatversion', 'core.filemode', 'core.bare', 'core.logallrefupdates',
  'core.ignorecase', 'core.precomposeunicode', 'core.symlinks', 'core.autocrlf',
  'core.eol', 'core.safecrlf', 'core.hookspath', 'core.fsmonitor', 'core.untrackedcache',
  'remote.origin.url', 'remote.origin.fetch',
  'branch.main.remote', 'branch.main.merge', 'pull.rebase', 'merge.ff', 'user.name', 'user.email',
])

async function verifyPackage(root: string, head: string) {
  try {
    const manifest: unknown = JSON.parse(await git(['cat-file', 'blob', `${head}:package.json`], root))
    if (!manifest || typeof manifest !== 'object' || !('name' in manifest) || manifest.name !== 'talisman-vault') {
      throw new Error()
    }
    return 'version' in manifest && typeof manifest.version === 'string' ? manifest.version : undefined
  } catch {
    throw new Error(unsuitable)
  }
}

async function inspectClone(chosenRoot: string): Promise<Clone> {
  try {
    if (!isAbsolute(chosenRoot)) throw new Error()
    const root = await realpath(chosenRoot)
    const gitDir = join(root, '.git')
    if (!(await lstat(gitDir)).isDirectory() || !(await lstat(join(gitDir, 'config'))).isFile() ||
        !(await lstat(join(gitDir, 'HEAD'))).isFile()) throw new Error()
    await verifyMetadata(gitDir)
    if ((await Promise.all(['commondir', 'config.worktree', 'info/grafts', 'objects/info/alternates',
      'objects/info/http-alternates'].map(path => exists(join(gitDir, path))))).some(Boolean)) throw new Error()

    const config = new Map<string, string[]>()
    for (const entry of (await git(['config', '--file', join(gitDir, 'config'), '--no-includes', '--null', '--list'])).split('\0')) {
      if (!entry) continue
      const separator = entry.indexOf('\n')
      const key = separator < 0 ? entry : entry.slice(0, separator)
      const value = separator < 0 ? '' : entry.slice(separator + 1)
      if (!localKeys.has(key)) throw new Error()
      config.set(key, [...(config.get(key) ?? []), value])
    }
    const urls = config.get('remote.origin.url')
    if (urls?.length !== 1 || !origins.has(urls[0])) throw new Error()
    if ((config.get('remote.origin.fetch') ?? []).some(value =>
      value !== '+refs/heads/*:refs/remotes/origin/*' && value !== `+${mainRef}:${trackingRef}`) ||
      (config.get('branch.main.remote') ?? []).some(value => value !== 'origin') ||
      (config.get('branch.main.merge') ?? []).some(value => value !== mainRef)) throw new Error()
    if (line(await git(['rev-parse', '--show-toplevel'], root)) !== root ||
        line(await git(['symbolic-ref', '--no-recurse', '--quiet', 'HEAD'], root)) !== mainRef) throw new Error()
    const head = line(await git(['rev-parse', '--verify', 'HEAD^{commit}'], root))
    if (!objectId.test(head)) throw new Error()
    await verifyPackage(root, head)
    return { root, gitDir, url: urls[0], head }
  } catch {
    throw new Error(unsuitable)
  }
}

async function statusOf({ root, gitDir, head }: Clone) {
  const upstream = line(await git(['rev-parse', '--verify', `${trackingRef}^{commit}`], root,
    'No origin/main tracking commit is available. Fetch the repository first.'))
  if (!objectId.test(upstream)) throw new Error('The origin/main tracking commit is invalid.')
  const counts = /^(\d+)\s+(\d+)$/.exec(line(await git(['rev-list', '--left-right', '--count', `${head}...${upstream}`], root)))
  if (!counts) throw new Error('Git returned invalid ahead/behind counts.')
  const ahead = Number(counts[1])
  const behind = Number(counts[2])
  if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) throw new Error('Git returned invalid ahead/behind counts.')

  const state = await git(['status', '--porcelain=v1', '-z', '--untracked-files=normal', '--ignore-submodules=all', '--no-renames'], root)
  // Git can intentionally hide flagged paths (sparse or assume-unchanged)
  // from status. Treat those and submodules as unsafe for a checkout.
  const entries = await git(['ls-files', '-v', '--stage', '-z'], root)
  const unsafeIndex = /(?:^|\0)(?:[a-zS] |. 160000 )/.test(entries)
  const inProgress = (await Promise.all(['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD',
    'BISECT_START', 'rebase-merge', 'rebase-apply', 'sequencer'].map(path => exists(join(gitDir, path))))).some(Boolean)
  const status: RepositoryStatus = {
    path: root, branch, ahead, behind, dirty: state.length > 0 || unsafeIndex || inProgress, head,
  }
  return { status, upstream }
}

export async function repositoryStatus(root: string): Promise<RepositoryStatus> {
  return (await statusOf(await inspectClone(root))).status
}

export async function syncRepository(root: string, apply: boolean): Promise<RepositoryStatus> {
  if (typeof apply !== 'boolean') throw new Error('Choose whether to fetch only or allow a fast-forward.')
  const clone = await inspectClone(root)
  if (syncing.has(clone.root)) throw new Error('A repository sync is already running.')
  syncing.add(clone.root)
  try {
    // Even for an official SSH checkout use anonymous HTTPS; never change its configured origin.
    await git([
      'fetch', '--atomic', '--no-tags', '--no-recurse-submodules', '--no-auto-maintenance',
      '--no-write-fetch-head', '--no-prune', '--no-prune-tags', '--refmap=',
      httpsOrigin, `${mainRef}:${trackingRef}`,
    ], clone.root, 'Could not fetch the public source. Check your connection and try again.', 45_000)

    const current = await inspectClone(clone.root)
    if (current.url !== clone.url) throw new Error('The repository origin changed during fetch. Try again.')
    const { status, upstream } = await statusOf(current)
    if (!apply || status.dirty || status.ahead > 0 || status.behind === 0) return status
    if (current.head !== clone.head) throw new Error('HEAD changed during fetch. Review status and try again.')
    await verifyPackage(clone.root, upstream)
    const tree = await git(['ls-tree', '-r', '-z', upstream], clone.root)
    if (/(?:^|\0)160000 /.test(tree)) throw new Error('This update adds a submodule. Review it in Git before updating.')
    // Pin the verified commit. Git independently checks fast-forwardability and
    // refuses to overwrite local changes, untracked paths, or ignored files.
    if (line(await git(['symbolic-ref', '--no-recurse', '--quiet', 'HEAD'], clone.root)) !== mainRef ||
        line(await git(['rev-parse', '--verify', 'HEAD^{commit}'], clone.root)) !== current.head) {
      throw new Error('HEAD changed during sync. Review status and try again.')
    }
    await git(['merge', '--ff-only', '--no-autostash', '--no-edit', '--no-overwrite-ignore', upstream], clone.root,
      'Could not fast-forward safely. Review local Git status before retrying.', 30_000)
    return await repositoryStatus(clone.root)
  } finally {
    syncing.delete(clone.root)
  }
}

export async function githubCli() {
  for (const candidate of ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']) {
    try { await access(candidate, constants.X_OK); return candidate } catch { /* try the next install location */ }
  }
}

/**
 * Clones the official source into an app-managed folder when none is connected.
 * The clone is validated with the same rules as a manually chosen checkout, and
 * `destination` is only created after validation succeeds.
 */
export async function connectSource(
  destination: string,
  onProgress?: (phase: 'cloning' | 'verifying-clone') => void,
): Promise<RepositoryStatus> {
  if (!isAbsolute(destination)) throw new Error('The source folder is not valid.')
  if (await exists(destination)) {
    try {
      if (!(await lstat(destination)).isDirectory()) throw new Error()
      return await repositoryStatus(destination)
    } catch {
      throw new Error('The source folder already exists and could not be verified. Choose an existing official clone instead.')
    }
  }
  await mkdir(dirname(destination), { recursive: true })
  const staging = join(dirname(destination), `.source-${randomUUID()}`)
  try {
    onProgress?.('cloning')
    await git([
      'clone', '--origin', 'origin', '--branch', branch, '--single-branch',
      '--no-tags', '--no-recurse-submodules', '--progress', '--', httpsOrigin, staging,
    ], '/', 'Could not clone the public source. Check your connection and try again.', 10 * 60_000)
    // --no-tags records this key, which the strict clone validator does not expect.
    await git(['config', '--local', '--unset-all', 'remote.origin.tagopt'], staging).catch(() => undefined)
    onProgress?.('verifying-clone')
    await repositoryStatus(staging)
    await rename(staging, destination)
    const status = await repositoryStatus(destination)
    return status
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}

export function releaseInfo(version: unknown, url: unknown, notes?: unknown, asset?: unknown): ReleaseInfo {
  if (typeof version !== 'string' || !stableTag.test(version) ||
      url !== `https://github.com/${project}/releases/tag/${version}`) {
    throw new Error('GitHub did not return a valid official stable release.')
  }
  const info: ReleaseInfo = { version, url }
  if (typeof notes === 'string' && notes.trim()) {
    info.notes = notes.trim().replace(/^# Talisman Vault [\d.]+\s*/, '').replace(/^#+ /gm, '')
      .replaceAll('**', '').slice(0, 4000)
  }
  const name = `Talisman-Vault-${version.replace(/^v/, '')}-mac-arm64.zip`
  if (process.platform === 'darwin' && process.arch === 'arm64' &&
      asset && typeof asset === 'object' && 'name' in asset && asset.name === name &&
      'size' in asset && typeof asset.size === 'number' && Number.isSafeInteger(asset.size) &&
      asset.size > 0 && asset.size <= 512 * 1024 * 1024 &&
      'digest' in asset && typeof asset.digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
    info.asset = { name, size: asset.size, digest: asset.digest }
  }
  return info
}

export function assetUrl(version: string, name: string) {
  return `https://github.com/${project}/releases/download/${version}/${name}`
}

/** Anonymous, bounded metadata only. No CLI, local Git operations or renderer cookies. */
export async function latestRelease(cancel?: AbortSignal): Promise<ReleaseInfo> {
  const offline = 'Could not reach GitHub to check releases. Check your connection and try again.'
  const invalid = 'GitHub did not return a valid official stable release.'
  const response = await fetch(publicApi, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Talisman-Vault' },
    credentials: 'omit', redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(20_000), ...(cancel ? [cancel] : [])]),
  }).catch(() => { throw new Error(offline) })
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 429 || response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
      throw new Error('GitHub’s public release check limit was reached. Try again later.')
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('GitHub denied access to public releases. No sign-in is required. Try again later.')
    }
    if (response.status === 404) throw new Error('No public stable release was found.')
    throw new Error('GitHub releases are temporarily unavailable. Try again later.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Error(offline) })
    if (done) break
    bytes += value.byteLength
    if (bytes > 1024 * 1024) {
      await reader.cancel().catch(() => undefined)
      throw new Error(invalid)
    }
    chunks.push(value)
  }
  let release: unknown
  try {
    release = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error(invalid)
  }
  if (!release || typeof release !== 'object' || !('draft' in release) || release.draft !== false ||
    !('prerelease' in release) || release.prerelease !== false || !('tag_name' in release) || !('html_url' in release)) {
    throw new Error(invalid)
  }
  const info = releaseInfo(release.tag_name, release.html_url, 'body' in release ? release.body : undefined)
  if ('immutable' in release && release.immutable === true && 'assets' in release && Array.isArray(release.assets)) {
    const matches = release.assets.filter(item => item?.name === `Talisman-Vault-${info.version.replace(/^v/, '')}-mac-arm64.zip`)
    const asset = matches[0]
    if (matches.length === 1 && asset.state === 'uploaded' && asset.browser_download_url === assetUrl(info.version, asset.name)) {
      return releaseInfo(info.version, info.url, info.notes, asset)
    }
  }
  return info
}

/** Resolve the published tag remotely, not the mutable default branch or a local tag. */
export async function releaseCommit(release: ReleaseInfo): Promise<string> {
  const { version } = releaseInfo(release.version, release.url)
  const tag = `refs/tags/${version}`
  const peeled = `${tag}^{}`
  const invalid = 'The official stable release tag could not be verified. Nothing was installed.'
  const refs = new Map<string, string>()
  const output = await git(['ls-remote', '--exit-code', httpsOrigin, tag, peeled], '/', invalid, 20_000)
  for (const entry of line(output).split('\n')) {
    const [id, ref, extra] = entry.split('\t')
    if (!objectId.test(id) || (ref !== tag && ref !== peeled) || extra !== undefined || refs.has(ref)) {
      throw new Error(invalid)
    }
    refs.set(ref, id)
  }
  const direct = refs.get(tag)
  if (!direct) throw new Error(invalid)
  return refs.get(peeled) ?? direct
}

export async function verifyReleaseSource(status: RepositoryStatus, release: ReleaseInfo) {
  const commit = await releaseCommit(release)
  if (status.dirty || status.ahead || status.behind) {
    throw new Error('Sync a clean checkout before installing a stable release.')
  }
  await git(['merge-base', '--is-ancestor', commit, status.head], status.path,
    'The published stable tag is outside this checkout’s history. Nothing was installed.')
  const version = await verifyPackage(status.path, commit)
  if (version !== release.version.replace(/^v/, '')) {
    throw new Error('The source version does not match the published stable tag. Nothing was installed.')
  }
  return { commit, version }
}

/** Build only from a fresh official tag. Never consume ignored files from the chosen checkout. */
export async function withReleaseBuild(release: ReleaseInfo, commit: string, build: (root: string) => Promise<void>,
  install: (root: string) => Promise<void>) {
  const { version } = releaseInfo(release.version, release.url)
  const mismatch = 'The staged source does not match the confirmed stable release. Nothing was installed.'
  if (!objectId.test(commit)) throw new Error(mismatch)
  const root = await mkdtemp(join(tmpdir(), 'talisman-stable-'))
  try {
    await git(['init', '--quiet', '--template=', '.'], root)
    await git(['fetch', '--depth=1', '--no-tags', '--no-recurse-submodules', httpsOrigin, `refs/tags/${version}`],
      root, 'Could not download the confirmed release.', 120_000)
    if (line(await git(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], root)) !== commit) throw new Error(mismatch)
    await git(['checkout', '--detach', commit], root)
    async function verify() {
      if (line(await git(['rev-parse', '--verify', 'HEAD'], root)) !== commit ||
          await verifyPackage(root, commit) !== version.replace(/^v/, '') ||
          await git(['status', '--porcelain=v1', '-z', '--untracked-files=normal'], root)) throw new Error(mismatch)
    }
    await verify()
    await build(root)
    await verify()
    if (await releaseCommit(release) !== commit) throw new Error(mismatch)
    await install(root)
  } finally {
    await removeStaging(root)
  }
}
