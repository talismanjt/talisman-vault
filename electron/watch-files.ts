import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const workflow = '01 Machine/Workflows/YouTube Import'
export const recovery = `${workflow}/.recovery`
export const pending = `${recovery}/pending.json`
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export const invalid = () => new Error('Watch history or its recovery files are unsafe or incomplete. Check YouTube Import before retrying.')
export const conflict = () => new Error('Watch history changed. Refresh the vault and review the selected dates again.')
const incompatible = () => new Error('Watch changes require the compatible YouTube importer and its lock on this Mac.')
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

export async function folder(path: string, optional = false) {
  try {
    if (!(await lstat(path)).isDirectory() || await realpath(path) !== path) throw invalid()
    return true
  } catch (error) {
    if (optional && missing(error)) return false
    throw error
  }
}

async function stat(path: string) {
  await folder(dirname(path))
  try {
    const item = await lstat(path)
    if (!item.isFile() || item.nlink !== 1 || await realpath(path) !== path) throw invalid()
    return item
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
export async function read(path: string, limit = 8 * 1024 * 1024) {
  const item = await stat(path)
  if (!item) return null
  if (item.size > limit) throw invalid()
  const file = await open(path, flags)
  try {
    const held = await file.stat()
    if (held.dev !== item.dev || held.ino !== item.ino || held.nlink !== 1) throw conflict()
    const bytes = Buffer.alloc(item.size + 1)
    let length = 0
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    const current = await stat(path)
    if (length !== item.size || current?.dev !== item.dev || current.ino !== item.ino ||
        current.ctimeMs !== item.ctimeMs) throw conflict()
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length))
  } finally { await file.close() }
}

async function sync(dir: string) {
  await folder(dir)
  const handle = await open(dir, flags | constants.O_DIRECTORY)
  try { await handle.sync() } finally { await handle.close() }
}

export async function ensureRecovery(root: string) {
  const dir = join(root, recovery)
  await folder(dirname(dir))
  if (!await folder(dir, true)) {
    await mkdir(dir, { mode: 0o700 })
    await sync(dirname(dir))
  }
  await folder(dir)
}

// All destinations are derived by packaged code. Replace a complete file
// only if its revision still matches the one covered by the journal.
export async function replace(path: string, before: string | null, after: string | null, limit?: number) {
  const dir = dirname(path)
  await folder(dir)
  if (after === null) {
    if (before === null || await read(path, limit) !== before) throw conflict()
    await unlink(path)
  } else {
    const stage = join(dir, `.watch-${randomUUID()}.tmp`)
    const file = await open(stage, 'wx', 0o600)
    try {
      try {
        await file.writeFile(after)
        await file.sync()
      } finally { await file.close() }
      if (await read(stage, limit) !== after || await read(path, limit) !== before) throw conflict()
      await rename(stage, path)
    } catch (error) {
      await unlink(stage).catch(() => {})
      throw error
    }
  }
  await sync(dir)
  if (await read(path, limit) !== after) throw conflict()
}

export async function retire(path: string, target: string, expected: string) {
  if (await read(path) !== expected || await stat(target)) throw conflict()
  await rename(path, target)
  await sync(dirname(path))
  if (await read(target) !== expected || await stat(path)) throw conflict()
}

// Python creates the persistent lock file. Do not create it during a scan;
// never silently substitute a different lock if the importer is unavailable.
async function withImporterLock<T>(root: string, run: () => Promise<T>) {
  if (process.platform !== 'darwin' || !await folder(join(root, workflow), true)) throw incompatible()
  const path = join(root, workflow, '.import.lock')
  if (!await stat(path)) throw incompatible()
  const O_EXLOCK = 0x20 // Darwin sys/fcntl.h; interoperates with fcntl.flock
  const lock = await open(path, flags | O_EXLOCK).catch(error => {
    if (error.code === 'EAGAIN' || error.code === 'EWOULDBLOCK') {
      throw new Error('YouTube Import is busy. Retry after the import finishes.')
    }
    throw error
  })
  try {
    const held = await lock.stat()
    const current = await stat(path)
    if (held.dev !== current?.dev || held.ino !== current.ino || held.nlink !== 1) throw invalid()
    // Compatibility checks only. Never run, import or interpolate vault code.
    for (const script of ['youtube_import.py', 'youtube_note.py']) {
      const source = await read(join(root, '01 Machine/Scripts', script), 256 * 1024)
      const versions = source?.match(/^WATCH_RECOVERY_VERSION\s*=.*$/gm)
      if (versions?.length !== 1 || versions[0] !== 'WATCH_RECOVERY_VERSION = 1') throw incompatible()
    }
    return await run()
  } finally { await lock.close() }
}

export async function locked<T>(root: string, run: () => Promise<T>) {
  try {
    return await withImporterLock(root, run)
  } catch (error) {
    // IPC must not leak absolute paths, file contents or JSON parser excerpts.
    if (error instanceof Error && /^(Watch |YouTube Import )/.test(error.message)) throw error
    throw invalid()
  }
}
