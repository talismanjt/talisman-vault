import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  planningStatuses, type ArchivedCard, type PlanningBatchChange, type PlanningBatchItem,
  type PlanningBatchReceipt, type PlanningRecord, type PlanningWorkspace,
} from '../shared/contracts.js'

export const planningRoot = '01 Machine/Planner'
export const planningWorkspaces = ['Human', 'Machine'] as const
export const planningId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const planningRevision = (text: string) => createHash('sha256').update(text).digest('hex')
export const conflict = () => new Error('This record changed on disk. Refresh the vault and try again.')
const invalid = () => new Error('Planner recovery needs attention. Check the archive and recovery files before retrying.')
const maxBytes = 512 * 1024
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

// One pending operation per workspace, under the main process's vault lock.
// Removal and batch receipts are distinct; legacy and displaced edit backups
// are never inferred to be removals from file names or dates.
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

type BatchRow = { id: string; before: string; after: string }
type Batch = {
  version: 2
  workspace: PlanningWorkspace
  batchId: string
  undoId: string | null
  at: number
  change: PlanningBatchChange
  rows: BatchRow[]
}
const batchBytes = 32 * 1024
const hash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const uuid = (value: unknown): value is string => typeof value === 'string' && planningId.test(value)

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
export async function locked<T>(dir: string, run: () => Promise<T>, operation = 'planner'): Promise<T> {
  const busy = () => new Error(`Another ${operation} operation is in progress. Try again.`)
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

function parseIntent(text: string, workspace: PlanningWorkspace): Intent | Batch {
  let tx: Intent | Batch
  try { tx = JSON.parse(text) } catch { throw invalid() }
  if (!tx || tx.workspace !== workspace || JSON.stringify(tx) !== text) throw invalid()
  if (tx.version === 2) {
    if (Object.keys(tx).length !== 7 || !uuid(tx.batchId) || !Number.isSafeInteger(tx.at) || tx.at < 0
      || (tx.undoId !== null && (!uuid(tx.undoId) || tx.undoId === tx.batchId))
      || !validChange(tx.change) || !Array.isArray(tx.rows) || !tx.rows.length || tx.rows.length > 100
      || tx.rows.some(row => !row || Object.keys(row).length !== 3 || !uuid(row.id) ||
        !hash(row.before) || !hash(row.after) || row.before === row.after)
      || new Set(tx.rows.map(row => row.id)).size !== tx.rows.length) throw invalid()
    return tx
  }
  if (tx.version !== 1 || Object.keys(tx).length !== 8
    || tx.workspace !== workspace || typeof tx.id !== 'string' || !planningId.test(tx.id)
    || typeof tx.archiveId !== 'string' || !planningId.test(tx.archiveId) || !Number.isSafeInteger(tx.at)
    || !((tx.operation === 'create' && tx.before === null && hash(tx.after))
      || (tx.operation === 'edit' && hash(tx.before) && hash(tx.after))
      || (tx.operation === 'remove' && hash(tx.before) && tx.after === null)
      || (tx.operation === 'restore' && hash(tx.before) && tx.before === tx.after))) throw invalid()
  return tx
}

async function readIntent(path: string, workspace: PlanningWorkspace): Promise<Intent> {
  const tx = parseIntent(await read(path, 1024), workspace)
  if (tx.version !== 1) throw invalid()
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

async function publishPending(dir: string, pending: string, tx: Intent | Batch) {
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

// Obsidian indexes every .md file, including the title alias in a displaced
// revision. Keep the original Markdown bytes as a plain-text attachment.
// Old journals and receipts identify the same copies by UUID. Never choose
// between two copies or use a legacy path as a new write destination.
async function storedArchive(path: string) {
  if (!path.endsWith('.md.txt')) throw invalid()
  const legacy = path.slice(0, -4)
  if (!await exists(legacy)) return path
  if (await exists(path)) throw invalid()
  return legacy
}

function paths(root: string, dir: string, tx: Intent) {
  const { workspace, id, archiveId, operation } = tx
  const suffix = operation === 'edit' ? archiveId : `removed-${archiveId}`
  return {
    pending: join(dir, 'pending.json'),
    receipt: join(dir, `${id}.removed.json`),
    stage: join(dir, `${archiveId}.tmp`),
    active: join(root, planningRoot, workspace, `${id}.md`),
    archive: join(root, planningRoot, 'Archive', workspace, `${id}-${suffix}.md.txt`),
  }
}
type Paths = ReturnType<typeof paths>

async function finish(path: string, tx: Intent | Batch) {
  if (await read(path, batchBytes) !== JSON.stringify(tx)) throw invalid()
  await unlink(path)
  await syncFolder(dirname(path))
}

// The only publication primitive for active cards is a no-replace link.
// After a crash between link and unlink, detach only our own staging alias.
type Publication = Pick<Paths, 'stage' | 'active'>
async function detach({ stage, active }: Publication, ...revisions: Array<string | null>) {
  const temp = await exists(stage)
  if (!temp) return
  const target = await exists(active)
  if (temp.nlink === 2 && temp.isFile() && temp.dev === target?.dev && temp.ino === target.ino) {
    await syncFolder(dirname(active))
  } else if (!revisions.includes(planningRevision(await read(stage)))) throw invalid()
  await unlink(stage)
  await syncFolder(dirname(stage))
}

async function publish(files: Publication, revision: string) {
  if (planningRevision(await read(files.stage)) !== revision) throw invalid()
  await checkFolder(dirname(files.active))
  await link(files.stage, files.active)
  await detach(files, revision)
  if (planningRevision(await read(files.active)) !== revision) throw conflict()
}

async function rollback(files: Publication, text: string) {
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
  const tx = parseIntent(await read(path, batchBytes), workspace)
  if (tx.version === 2) {
    if (!validate) throw invalid()
    // Load the same transform used for edits only after planning has initialized.
    const { patchCard } = await import('./planner-batch.js')
    return recoverBatch(root, dir, tx, patchCard)
  }
  const files = paths(root, dir, tx)
  const { pending, receipt, active } = files
  const archive = tx.before && tx.operation !== 'restore' ? await storedArchive(files.archive) : files.archive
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
        planningRevision(await read(await storedArchive(paths(root, dir, saved).archive))) !== before) throw conflict()
    await finish(receipt, saved)
  }
  await folder(root, `${planningRoot}/${workspace}`, true)
  if (before) await folder(root, `${planningRoot}/Archive/${workspace}`, true)
  if (before && operation !== 'restore' && await storedArchive(archive) !== archive) throw conflict()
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
    if (operation === 'restore' && planningRevision(await read(await storedArchive(archive))) !== before) throw conflict()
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
      text = await read(await storedArchive(archive))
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

// Version 2 uses the same workspace lock, exclusive pending.json and
// no-replace publication as a single edit. The commit point is ONE rename
// from pending to a receipt, never the publication of an individual card.
function validChange(change: PlanningBatchChange) {
  if (!change || typeof change !== 'object' || Object.keys(change).length !== 1) return false
  if (Object.hasOwn(change, 'status') && 'status' in change) return planningStatuses.includes(change.status)
  if (!Object.hasOwn(change, 'scheduledDay') || !('scheduledDay' in change)) return false
  const day = change.scheduledDay
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
    && new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day
}

function batchFiles(root: string, dir: string, tx: Batch, row: BatchRow) {
  const { workspace, batchId, undoId } = tx
  const name = `${row.id}-${undoId ?? batchId}`
  const archive = join(root, planningRoot, 'Archive', workspace)
  return {
    active: join(root, planningRoot, workspace, `${row.id}.md`),
    stage: join(dir, `${name}.tmp`),
    original: join(archive, `${row.id}-${batchId}.md.txt`),
    archive: join(archive, `${name}.md.txt`),
    aborted: join(archive, `${name}-aborted.md.txt`),
    removal: join(dir, `${row.id}.removed.json`),
    before: undoId ? row.after : row.before,
    after: undoId ? row.before : row.after,
  }
}

async function readBatch(dir: string, workspace: PlanningWorkspace, batchId: string, undo = false) {
  if (!uuid(batchId)) throw invalid()
  const path = join(dir, `${batchId}.${undo ? 'undo' : 'batch'}.json`)
  const tx = parseIntent(await read(path, batchBytes), workspace)
  if (tx.version !== 2 || tx.batchId !== batchId || !!tx.undoId !== undo) throw invalid()
  return tx
}

// parseIntent rejects non-canonical JSON, so these are the exact receipt bytes.
const receiptRevision = (tx: Batch) => planningRevision(JSON.stringify(tx))

async function checkBatchReceipts(dir: string, tx: Batch) {
  if (await exists(join(dir, `${tx.batchId}.undo.json`))) throw invalid()
  if (tx.undoId) {
    const saved = await readBatch(dir, tx.workspace, tx.batchId)
    if (JSON.stringify(saved) !== JSON.stringify({ ...tx, undoId: null })) throw invalid()
  } else if (await exists(join(dir, `${tx.batchId}.batch.json`))) throw invalid()
}

export async function readBatchHistory(root: string, workspace: PlanningWorkspace): Promise<PlanningBatchReceipt[]> {
  const dir = await journal(root, workspace)
  if (!dir) return []
  return locked(dir, async () => {
    if (await exists(join(dir, 'pending.json'))) throw invalid()
    const history: PlanningBatchReceipt[] = []
    for (const name of await readdir(dir)) {
      if (!name.endsWith('.batch.json')) continue
      const batchId = name.slice(0, -'.batch.json'.length)
      const tx = await readBatch(dir, workspace, batchId)
      const undone = !!await exists(join(dir, `${batchId}.undo.json`))
      if (undone) {
        const undo = await readBatch(dir, workspace, batchId, true)
        if (JSON.stringify(tx) !== JSON.stringify({ ...undo, undoId: null })) throw invalid()
      }
      const label = 'status' in tx.change ? `Status: ${tx.change.status}` : `Scheduled: ${tx.change.scheduledDay}`
      history.push({ batchId, revision: receiptRevision(tx), at: tx.at, label, ids: tx.rows.map(row => row.id), undone })
    }
    return history.sort((a, b) => b.at - a.at).slice(0, 100)
  })
}

async function checkPending(dir: string, tx: Batch) {
  if (await read(join(dir, 'pending.json'), batchBytes) !== JSON.stringify(tx)) throw invalid()
}

// Never replace a concurrent writer. If it won the race between the last
// revision check and rename, put its bytes back and keep the journal for review.
async function displace(files: ReturnType<typeof batchFiles>, target: string, expected: string) {
  if (planningRevision(await read(files.active)) !== expected) throw conflict()
  await move(files.active, target)
  const displaced = await read(target)
  if (planningRevision(displaced) !== expected) {
    await detach(files, files.after)
    await rollback(files, displaced)
    throw conflict()
  }
}

async function recoverBatch(root: string, dir: string, tx: Batch, patch: PatchCard) {
  await checkBatchReceipts(dir, tx)
  const restore = []
  for (const row of tx.rows) {
    const files = batchFiles(root, dir, tx, row)
    const { active, before, after } = files
    const archive = await storedArchive(files.archive)
    if (await exists(files.removal)) throw invalid()
    const prior = await exists(archive) ? await read(archive) : null
    if (prior !== null && planningRevision(prior) !== before) throw invalid()
    // Hashes in a journal can be changed together. Reconstruct the permitted
    // edit from the original note, including for Undo where the displaced
    // file is the *result* of that edit, not its input.
    const original = tx.undoId ? await read(await storedArchive(files.original)) : prior ?? await read(active)
    if (!tx.undoId && prior === null && planningRevision(original) !== row.before) {
      // An untouched later card can have an intervening edit. Never move it.
      if (planningRevision(original) === row.after) throw invalid()
      await detach(files, before, after)
      continue
    }
    if (planningRevision(original) !== row.before) throw invalid()
    const changed = patch(original, tx.change)
    if (planningRevision(changed) !== row.after || (tx.undoId && prior !== null && prior !== changed)) throw invalid()
    await detach(files, before, after)
    const current = await exists(active) ? planningRevision(await read(active)) : null
    if (prior === null) {
      if (current === null || current === after) throw invalid()
      continue
    }
    if (current === before) continue
    if (current !== null && current !== after) throw invalid()
    restore.push({ files, prior, current })
  }
  // Preflight the entire rollback before touching any active file. A second
  // interruption can leave an absent card or a linked stage; both are resumable.
  for (const { files, prior, current } of restore) {
    await checkPending(dir, tx)
    if (current) await displace(files, files.aborted, current)
    await rollback(files, prior)
  }
  await finish(join(dir, 'pending.json'), tx)
}

type UndoRequest = { batchId: string; receiptRevision: string; records: readonly PlanningRecord[] }
type BatchRequest = { items: PlanningBatchItem[]; change: PlanningBatchChange } | UndoRequest
type PatchCard = (text: string, change: PlanningBatchChange) => string

async function prepareUndo(dir: string, workspace: PlanningWorkspace, request: UndoRequest): Promise<Batch> {
  const receipt = await readBatch(dir, workspace, request.batchId)
  if (receiptRevision(receipt) !== request.receiptRevision) throw conflict()
  const expected = new Map(receipt.rows.map(row => [row.id, row.after]))
  const indexed = new Set<string>()
  for (const record of request.records) {
    if (!expected.has(record.id)) continue
    if (indexed.has(record.id) || expected.get(record.id) !== record.revision) throw conflict()
    indexed.add(record.id)
  }
  if (indexed.size !== expected.size) throw conflict()
  return { ...receipt, undoId: randomUUID() }
}

async function prepareBatch(root: string, dir: string, workspace: PlanningWorkspace, request: BatchRequest, patch: PatchCard) {
  const tx: Batch = 'batchId' in request
    ? await prepareUndo(dir, workspace, request)
    : { version: 2, workspace, batchId: randomUUID(), undoId: null, at: Date.now(), change: request.change, rows: [] }
  await checkBatchReceipts(dir, tx)
  const items = 'items' in request ? request.items : tx.rows.map(row => ({ id: row.id, revision: row.after }))
  const writes = []
  const result = []
  for (const [index, { id, revision }] of items.entries()) {
    await checkActive(root, workspace, id)
    const row = tx.undoId ? tx.rows[index] : { id, before: revision, after: '' }
    const files = batchFiles(root, dir, tx, row)
    if (await exists(files.removal)) throw conflict()
    const current = await read(files.active)
    if (planningRevision(current) !== revision) throw conflict()
    let next: string
    if (tx.undoId) {
      next = await read(await storedArchive(files.original))
      // A receipt alone must not grant permission to install unrelated YAML.
      if (planningRevision(next) !== row.before || patch(next, tx.change) !== current) throw conflict()
    } else {
      next = patch(current, tx.change)
      row.after = planningRevision(next)
      if (next !== current) tx.rows.push(row)
    }
    result.push({ id, revision: planningRevision(next) })
    if (next === current) continue
    if (Buffer.byteLength(next) > maxBytes) throw new Error('The planner record is too large.')
    writes.push({ files: batchFiles(root, dir, tx, row), next })
  }
  return { tx, writes, result }
}

export async function storeBatch(root: string, workspace: PlanningWorkspace, request: BatchRequest, patch: PatchCard) {
  if ('items' in request) {
    const { items, change } = request
    if (!Array.isArray(items) || !items.length || items.length > 100 || !validChange(change)
      || items.some(item => !item || !uuid(item.id) || !hash(item.revision))
      || new Set(items.map(item => item.id)).size !== items.length) throw new Error('Invalid planner selection or change.')
    request = { items: items.map(({ id, revision }) => ({ id, revision })), change: { ...change } }
  } else if (!uuid(request.batchId) || !hash(request.receiptRevision) || !Array.isArray(request.records)) {
    throw new Error('Invalid batch.')
  }
  let dir = await journal(root, workspace)
  if (!dir && 'items' in request) {
    // Legacy cards can predate the journal. Repeat these checks after locking.
    for (const { id, revision } of request.items) {
      await checkActive(root, workspace, id)
      const current = await read(join(root, planningRoot, workspace, `${id}.md`))
      if (planningRevision(current) !== revision) throw conflict()
      patch(current, request.change)
    }
    dir = await journal(root, workspace, true)
  }
  if (!dir) throw invalid()
  return locked(dir, async () => {
    const pending = join(dir, 'pending.json')
    if (await exists(pending)) throw invalid()
    const { tx, writes, result } = await prepareBatch(root, dir, workspace, request, patch)
    if (!writes.length) return result
    await folder(root, `${planningRoot}/Archive/${workspace}`, true)
    for (const { files } of writes) {
      if (await exists(await storedArchive(files.archive)) || await exists(await storedArchive(files.aborted)) ||
          await exists(files.stage)) throw invalid()
    }
    await checkBatchReceipts(dir, tx)
    for (const { files, next } of writes) await write(files.stage, next)
    await publishPending(dir, pending, tx)
    try {
      await checkBatchReceipts(dir, tx)
      for (const { files } of writes) {
        await checkPending(dir, tx)
        await displace(files, files.archive, files.before)
        await publish(files, files.after)
      }
      for (const { id, revision } of result) {
        if (planningRevision(await read(join(root, planningRoot, workspace, `${id}.md`))) !== revision) throw conflict()
      }
      for (const { files } of writes) if (planningRevision(await read(files.archive)) !== files.before) throw conflict()
      await checkBatchReceipts(dir, tx)
      await checkPending(dir, tx)
      await move(pending, join(dir, `${tx.batchId}.${tx.undoId ? 'undo' : 'batch'}.json`))
      return result
    } catch (error) {
      if (await exists(pending)) {
        await checkPending(dir, tx)
        await recoverBatch(root, dir, tx, patch)
      }
      throw error
    }
  })
}
