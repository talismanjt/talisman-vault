import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, mkdir, realpath, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'

const project = 'talismanjt/talisman-vault'
const branch = 'main'
const mainRef = `refs/heads/${branch}`
const trackingRef = `refs/remotes/origin/${branch}`
const httpsOrigin = `https://github.com/${project}.git`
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

function systemEnvironment(): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: process.env.HOME,
    LC_ALL: 'C',
  }
}

function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeout: number, message: string) {
  // No shell, inherited command overrides, raw stderr, or command strings in errors.
  // Bound output and kill the whole process group, including network helpers, on timeout.
  return new Promise<string>((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const output: Buffer[] = []
    let bytes = 0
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
    child.stderr.on('data', count)
    child.once('error', abort)
    child.once('close', code => {
      clearTimeout(timer)
      if (code === 0) resolve(Buffer.concat(output).toString('utf8'))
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
    ...args,
  ], cwd, {
    ...systemEnvironment(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ALLOW_PROTOCOL: 'https:ssh',
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    // Ignore per-user SSH commands, forwarding/proxies, and key exchanges with unknown hosts.
    GIT_SSH_COMMAND: '/usr/bin/ssh -F /dev/null -oBatchMode=yes -oStrictHostKeyChecking=yes',
    GIT_SSH_VARIANT: 'ssh',
    SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK,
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
    const credentials: string[] = []
    if (clone.url.startsWith('https://')) {
      const gh = await githubCli()
      // Use only fixed executables with the official GitHub HTTPS origin.
      // Git and gh exchange credentials directly; the app never requests a token.
      if (gh) credentials.push('-c', `credential.https://github.com.helper=!${gh} auth git-credential`)
      if (process.platform === 'darwin') credentials.push('-c', 'credential.https://github.com.helper=osxkeychain')
    }
    await git([
      ...credentials,
      'fetch', '--atomic', '--no-tags', '--no-recurse-submodules', '--no-auto-maintenance',
      '--no-write-fetch-head', '--no-prune', '--no-prune-tags', '--refmap=',
      clone.url, `${mainRef}:${trackingRef}`,
    ], clone.root, 'Could not fetch the official origin. Check Git credentials and connectivity, then retry.', 45_000)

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
  const existing = await lstat(destination).catch(() => null)
  if (existing) {
    try {
      return await repositoryStatus(destination)
    } catch {
      throw new Error('The source folder already exists and is not a Talisman Vault clone. Move it away and try again.')
    }
  }
  await mkdir(dirname(destination), { recursive: true })
  const staging = join(dirname(destination), `.source-${randomUUID()}`)
  try {
    const gh = await githubCli()
    const credentials = gh
      ? ['-c', `credential.https://github.com.helper=!${gh} auth git-credential`,
        ...(process.platform === 'darwin' ? ['-c', 'credential.https://github.com.helper=osxkeychain'] : [])]
      : []
    onProgress?.('cloning')
    await git([
      ...credentials,
      'clone', '--origin', 'origin', '--branch', branch, '--single-branch',
      '--no-tags', '--no-recurse-submodules', '--progress', '--', httpsOrigin, staging,
    ], dirname(destination), 'Could not clone the Talisman Vault source. Check your connection and try again.', 10 * 60_000)
    // --no-tags records this key, which the strict clone validator does not expect.
    await git(['config', '--local', '--unset-all', 'remote.origin.tagopt'], staging).catch(() => undefined)
    onProgress?.('verifying-clone')
    await inspectClone(staging)
    await rename(staging, destination)
    const status = await repositoryStatus(destination)
    return status
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function latestRelease(): Promise<{ version: string, url: string }> {
  const gh = await githubCli()
  if (!gh) throw new Error('GitHub CLI is not installed in a supported location.')

  const message = 'Could not check the official release. Check your GitHub CLI sign-in and connectivity.'
  try {
    const release: unknown = JSON.parse(await run(gh, [
      'release', 'view', '--repo', `github.com/${project}`, '--json', 'tagName,url',
    ], '/', { ...systemEnvironment(), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }, 20_000, message))
    if (!release || typeof release !== 'object' || !('tagName' in release) || !('url' in release) ||
        typeof release.tagName !== 'string' || release.tagName !== release.tagName.trim() ||
        !/^v?\d+\.\d+\.\d+(?:-[A-Za-z\d.-]+)?(?:\+[A-Za-z\d.-]+)?$/.test(release.tagName) ||
        (release.url !== `https://github.com/${project}/releases/tag/${release.tagName}` &&
         release.url !== `https://github.com/${project}/releases/tag/${encodeURIComponent(release.tagName)}`)) {
      throw new Error()
    }
    return { version: release.tagName, url: release.url }
  } catch {
    throw new Error(message)
  }
}
