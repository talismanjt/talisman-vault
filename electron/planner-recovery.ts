import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ArchivedCard, PlanningWorkspace } from '../shared/contracts.js'

export const planningRoot = '01 Machine/Planner'
export const planningWorkspaces = ['Human', 'Machine'] as const
export const planningId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const planningRevision = (text: string) => createHash('sha256').update(text).digest('hex')
export const conflict = () => new Error('This record changed on disk. Refresh the vault and try again.')
const invalid = () => new Error('Planner recovery needs attention. Check the archive and recovery files before retrying.')
const maxBytes = 512 * 1024
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

// One pending operation per workspace, under the main process's vault lock.
// Only a committed removal has a receipt; legacy and displaced edit backups
// are intentionally never inferred to be removals from file names or dates.
type Intent = {
  version: 1
  workspace: PlanningWorkspace
  id: string
  archiveId: string
  at: number
  operation: 'create' | 'edit' | 'remove' | 'restore'
  before: string | null
  after: string | null
}

async function checkFolder(path: string) {
  if (!(await lstat(path)).isDirectory() || await realpath(path) !== path) {
    throw new Error('The planner folder must be a regular directory inside Machine.')
  }
}

async function syncFolder(path: string) {
  await checkFolder(path)
  const folder = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try { await folder.sync() } finally { await folder.close() }
}

async function folder(root: string, relative: string, create: boolean) {
  await checkFolder(root)
  let path = root
  for (const part of relative.split('/')) {
    const parent = path
    path = join(parent, part)
    try {
      await checkFolder(path)
    } catch (error) {
      if (!missing(error)) throw error
      if (!create) return null
      await checkFolder(parent)
      await mkdir(path, { mode: 0o700 })
      await checkFolder(path)
      await syncFolder(parent)
    }
  }
  return path
}

async function exists(path: string) {
  await checkFolder(dirname(path))
  try { return await lstat(path) } catch (error) {
    if (!missing(error)) throw error
    return null
  }
}

export async function checkActive(root: string, workspace: PlanningWorkspace, id: string) {
  if (!planningWorkspaces.includes(workspace) || !planningId.test(id)) throw invalid()
  const dir = await folder(root, `${planningRoot}/${workspace}`, false)
  const card = dir && await exists(join(dir, `${id}.md`))
  if (!card || !card.isFile() || card.nlink !== 1 || card.size > maxBytes) throw conflict()
}

// Reject links, non-regular files, concurrent replacement and lossy UTF-8.
async function read(path: string, limit = maxBytes) {
  const entry = await exists(path)
  if (!entry?.isFile() || entry.nlink !== 1 || entry.size > limit) throw invalid()
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (stat.dev !== entry.dev || stat.ino !== entry.ino || await realpath(path) !== path) throw invalid()
    const bytes = Buffer.alloc(entry.size + 1)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    const current = await lstat(path)
    if (offset !== entry.size || current.dev !== entry.dev || current.ino !== entry.ino ||
      current.ctimeMs !== entry.ctimeMs || current.nlink !== 1) throw conflict()
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset))
  } finally { await file.close() }
}

async function write(path: string, text: string) {
  await checkFolder(dirname(path))
  const file = await open(path, 'wx', 0o600)
  try {
    await file.writeFile(text)
    await file.sync()
  } finally { await file.close() }
}

async function move(source: string, destination: string) {
  if (await exists(destination)) throw conflict()
  await checkFolder(dirname(source))
  await rename(source, destination)
  await syncFolder(dirname(destination))
  if (dirname(source) !== dirname(destination)) await syncFolder(dirname(source))
}

async function journal(root: string, workspace: PlanningWorkspace, create = false) {
  if (!planningWorkspaces.includes(workspace)) throw new Error('Invalid planning workspace.')
  return folder(root, `${planningRoot}/.recovery/${workspace}`, create)
}

// Kernel-owned locks disappear on process exit. A PID file with stale-lock
// deletion would let two simultaneous recovery attempts steal each other's lock.
async function locked<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const busy = () => new Error('Another planner operation is in progress. Try again.')
  await checkFolder(dir)
  if (process.platform === 'darwin') {
    // Darwin sys/fcntl.h: Node accepts O_EXLOCK but does not export it.
    const O_EXLOCK = 0x00000020
    const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    const handle = await open(dir, flags | O_EXLOCK).catch(error => {
      if (error.code === 'EAGAIN') throw busy()
      throw error
    })
    try {
      const held = await handle.stat()
      const current = await lstat(dir)
      if (held.dev !== current.dev || held.ino !== current.ino) throw invalid()
      return await run()
    } finally { await handle.close() }
  }
  if (process.platform === 'linux') {
    // Linux lacks O_EXLOCK. Bind a local abstract Unix name (never TCP,
    // no filesystem socket or stale lock left after a crash).
    const { createServer } = await import('node:net')
    const server = createServer(socket => socket.destroy())
    const { dev, ino } = await lstat(dir, { bigint: true })
    await new Promise<void>((resolve, reject) => {
      server.once('error', (error: NodeJS.ErrnoException) => reject(error.code === 'EADDRINUSE' ? busy() : error))
      server.listen(`\0talisman-planner-${dev}-${ino}`, resolve)
    })
    try { return await run() } finally { server.close() }
  }
  throw new Error('Planner locking is unavailable on this platform.')
}

async function readIntent(path: string, workspace: PlanningWorkspace): Promise<Intent> {
  const text = await read(path, 1024)
  let tx: Intent
  try { tx = JSON.parse(text) } catch { throw invalid() }
  const hash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
  if (tx?.version !== 1 || JSON.stringify(tx) !== text || Object.keys(tx).length !== 8
    || tx.workspace !== workspace || typeof tx.id !== 'string' || !planningId.test(tx.id)
    || typeof tx.archiveId !== 'string' || !planningId.test(tx.archiveId) || !Number.isSafeInteger(tx.at)
    || !((tx.operation === 'create' && tx.before === null && hash(tx.after))
      || (tx.operation === 'edit' && hash(tx.before) && hash(tx.after))
      || (tx.operation === 'remove' && hash(tx.before) && tx.after === null)
      || (tx.operation === 'restore' && hash(tx.before) && tx.before === tx.after))) throw invalid()
  return tx
}

// Validate the complete set before returning any candidate, even when the
// caller asked for a specific archive ID or a duplicate has an active card.
async function receipts(dir: string, workspace: PlanningWorkspace) {
  const byArchive = new Map<string, Intent>()
  for (const name of await readdir(dir)) {
    if (!name.endsWith('.removed.json')) continue
    const tx = await readIntent(join(dir, name), workspace)
    if (tx.operation !== 'remove' || name !== `${tx.id}.removed.json` || byArchive.has(tx.archiveId)) throw invalid()
    byArchive.set(tx.archiveId, tx)
  }
  return byArchive
}

async function publishPending(dir: string, pending: string, tx: Intent) {
  const prepared = join(dir, `${randomUUID()}.json.tmp`)
  await write(prepared, JSON.stringify(tx))
  await checkFolder(dir)
  // Never rename over another process's intent, even after a successful
  // absence check. No active card has moved at this point.
  await link(prepared, pending)
  await unlink(prepared)
  await syncFolder(dir)
}

async function detachPrepared(dir: string, pending: string) {
  const entry = await exists(pending)
  if (!entry?.isFile() || entry.nlink !== 2) return
  // Interrupted between exclusive publication and dropping the temporary
  // alias. Never accept another hard link as a prepared journal file.
  for (const name of await readdir(dir)) {
    if (!name.endsWith('.json.tmp') || !planningId.test(name.slice(0, -9))) continue
    const path = join(dir, name)
    const alias = await exists(path)
    if (alias?.dev !== entry.dev || alias.ino !== entry.ino) continue
    await unlink(path)
    await syncFolder(dir)
    return
  }
  throw invalid()
}

function paths(root: string, dir: string, tx: Intent) {
  const { workspace, id, archiveId, operation } = tx
  const suffix = operation === 'edit' ? archiveId : `removed-${archiveId}`
  return {
    pending: join(dir, 'pending.json'),
    receipt: join(dir, `${id}.removed.json`),
    stage: join(dir, `${archiveId}.tmp`),
    active: join(root, planningRoot, workspace, `${id}.md`),
    archive: join(root, planningRoot, 'Archive', workspace, `${id}-${suffix}.md`),
  }
}
type Paths = ReturnType<typeof paths>

async function finish(path: string, tx: Intent) {
  if (await read(path, 1024) !== JSON.stringify(tx)) throw invalid()
  await unlink(path)
  await syncFolder(dirname(path))
}

// The only publication primitive for active cards is a no-replace link.
// After a crash between link and unlink, detach only our own staging alias.
async function detach({ stage, active }: Paths, ...revisions: Array<string | null>) {
  const temp = await exists(stage)
  if (!temp) return
  const target = await exists(active)
  if (temp.nlink === 2 && temp.isFile() && temp.dev === target?.dev && temp.ino === target.ino) {
    await syncFolder(dirname(active))
  } else if (!revisions.includes(planningRevision(await read(stage)))) throw invalid()
  await unlink(stage)
  await syncFolder(dirname(stage))
}

async function publish(files: Paths, revision: string) {
  if (planningRevision(await read(files.stage)) !== revision) throw invalid()
  await checkFolder(dirname(files.active))
  await link(files.stage, files.active)
  await detach(files, revision)
  if (planningRevision(await read(files.active)) !== revision) throw conflict()
}

async function rollback(files: Paths, text: string) {
  // An interruption while writing this copy must not leave a half-written
  // stage that prevents a second recovery attempt.
  const copy = join(dirname(files.stage), `${randomUUID()}.tmp`)
  await write(copy, text)
  await move(copy, files.stage)
  await publish(files, planningRevision(text))
}

function removal(tx: Intent): Intent {
  return { ...tx, operation: 'remove', after: null }
}

async function recoverLocked(root: string, workspace: PlanningWorkspace, dir: string, validate?: (text: string) => void) {
  const path = join(dir, 'pending.json')
  if (!await exists(path)) return
  await detachPrepared(dir, path)
  const tx = await readIntent(path, workspace)
  const files = paths(root, dir, tx)
  const { pending, receipt, active, archive } = files
  // Removal commits by renaming pending to its receipt. Both cannot exist
  // for that card unless this is a restore of that exact receipt.
  const saved = await receipts(dir, workspace)
  if (saved.has(tx.archiveId) || await exists(receipt)) {
    if (tx.operation !== 'restore' || JSON.stringify(saved.get(tx.archiveId)) !== JSON.stringify(removal(tx))) throw invalid()
  }
  await detach(files, tx.after, tx.before)
  const current = await exists(active) ? planningRevision(await read(active)) : null
  if (tx.operation === 'restore') {
    if (current === tx.after) {
      if (await exists(receipt)) await finish(receipt, removal(tx))
    } else if (current !== null || !await exists(receipt)) throw invalid()
  } else if (tx.before && await exists(archive)) {
    const prior = await read(archive)
    if (planningRevision(prior) !== tx.before) throw invalid()
    if (current === null) {
      // The original was displaced but publication never completed. Roll
      // back with an independent copy; future edits must not change history.
      validate?.(prior)
      await rollback(files, prior)
    } else if (current !== tx.before && current !== tx.after) throw invalid()
  } else if (tx.before && current === null) throw invalid()
  await finish(pending, tx)
}

export async function recoverPending(root: string, validate: (text: string) => void, only?: PlanningWorkspace) {
  for (const workspace of only ? [only] : planningWorkspaces) {
    const dir = await journal(root, workspace)
    if (dir) await locked(dir, () => recoverLocked(root, workspace, dir, validate))
  }
}

async function commitLocked(root: string, dir: string, tx: Intent, text: string | null) {
  const { workspace, operation, before, after } = tx
  const files = paths(root, dir, tx)
  const { stage, pending, archive, active, receipt } = files
  if (await exists(pending)) throw invalid()
  if (operation === 'restore') {
    if (await exists(active) || await read(receipt, 1024) !== JSON.stringify(removal(tx))) throw conflict()
  } else if (await exists(receipt)) {
    // The owner may have put the archived bytes back in Obsidian. Retire only
    // a verified, matching receipt, and only during an explicit edit/removal.
    const saved = [...(await receipts(dir, workspace)).values()].find(item => item.id === tx.id)
    if (!saved || !before || saved.before !== before || planningRevision(await read(active)) !== before ||
        planningRevision(await read(paths(root, dir, saved).archive)) !== before) throw conflict()
    await finish(receipt, saved)
  }
  await folder(root, `${planningRoot}/${workspace}`, true)
  if (before) await folder(root, `${planningRoot}/Archive/${workspace}`, true)
  if (text !== null) {
    if (Buffer.byteLength(text) > maxBytes) throw new Error('The planner record is too large.')
    await write(stage, text)
  }
  await publishPending(dir, pending, tx)
  try {
    if (await read(pending, 1024) !== JSON.stringify(tx)) throw invalid()
    if (before && operation !== 'restore') {
      if (planningRevision(await read(active)) !== before) throw conflict()
      await move(active, archive)
      const displaced = await read(archive)
      if (planningRevision(displaced) !== before) {
        // A writer won the race with rename. Put its bytes back, not ours.
        await detach(files, after)
        await rollback(files, displaced)
        await finish(pending, tx)
        throw conflict()
      }
    }
    if (operation === 'remove') {
      if (await exists(active) || await read(pending, 1024) !== JSON.stringify(tx)) throw conflict()
      await move(pending, receipt)
      return
    }
    if (!after) throw invalid()
    if (operation === 'restore' && planningRevision(await read(archive)) !== before) throw conflict()
    await publish(files, after)
    if (operation === 'restore') await finish(receipt, removal(tx))
    await finish(pending, tx)
  } catch (error) {
    // Never roll back another writer's pending operation as our own.
    if (await exists(pending) && await read(pending, 1024) !== JSON.stringify(tx)) throw invalid()
    await recoverLocked(root, workspace, dir)
    throw error
  }
}

export async function storePlanning(root: string, workspace: PlanningWorkspace, id: string, before: string | null, text: string | null) {
  if (!planningId.test(id)) throw invalid()
  const dir = await journal(root, workspace, true)
  if (!dir) throw invalid()
  await locked(dir, () => commitLocked(root, dir, {
    version: 1, workspace, id, archiveId: randomUUID(), at: Date.now(),
    operation: !before ? 'create' : text === null ? 'remove' : 'edit',
    before, after: text === null ? null : planningRevision(text),
  }, text))
}

async function* removals(root: string, workspace: PlanningWorkspace, dir: string, restoreId?: string) {
  if (await exists(join(dir, 'pending.json'))) throw invalid()
  for (const tx of (await receipts(dir, workspace)).values()) {
    if (restoreId !== undefined && restoreId !== tx.archiveId) continue
    const { active, archive } = paths(root, dir, tx)
    let text: string
    try {
      if (await exists(active)) {
        if (restoreId !== undefined || planningRevision(await read(active)) !== tx.before) throw conflict()
        continue
      }
      text = await read(archive)
      if (planningRevision(text) !== tx.before) throw conflict()
    } catch (error) {
      if (restoreId !== undefined) throw error
      yield { tx, text: null }
      continue
    }
    yield { tx, text }
  }
}

export async function archivedPlanning(root: string, workspace: PlanningWorkspace, title: (text: string) => string) {
  const dir = await journal(root, workspace)
  if (!dir) return []
  return locked(dir, async () => {
    const records: Array<ArchivedCard & { at: number }> = []
    for await (const { tx, text } of removals(root, workspace, dir)) {
      const { id, archiveId, at } = tx
      try {
        if (text === null) throw invalid()
        records.push({ id, archiveId, title: title(text), at })
      } catch {
        records.push({ id, archiveId, title: `Unavailable removal · ${id}`, at, unavailable: true })
      }
    }
    return records.sort((a, b) => b.at - a.at).map(({ id, archiveId, title, unavailable }) =>
      ({ id, archiveId, title, ...(unavailable ? { unavailable } : {}) }))
  })
}

export async function restoreArchived(root: string, workspace: PlanningWorkspace, archiveId: string, validate: (text: string) => void) {
  const dir = await journal(root, workspace)
  const unavailable = () => new Error('That removal is no longer available. Refresh the planner.')
  if (!dir) throw unavailable()
  return locked(dir, async () => {
    for await (const { tx, text } of removals(root, workspace, dir, archiveId)) {
      if (text === null || !tx.before) throw unavailable()
      validate(text)
      await commitLocked(root, dir, { ...tx, operation: 'restore', after: tx.before }, text)
      return { id: tx.id, record: { revision: tx.before } }
    }
    throw unavailable()
  })
}
