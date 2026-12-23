import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  conflict, digest, ensureRecovery, folder, invalid, locked, pending, read, recovery, replace, retire,
} from './watch-files.js'
import {
  archives, date, hash, location, maxBatch, select, snapshot, state, transform, validateArchive, video,
  type Archive, type Removed, type Selection, type Snapshot,
} from './watch-records.js'

// The archive name binds every original row to the Undo request. Active
// archives double as the importer's day/ID suppression set. An Undo retires
// the receipt, never the original Human note or any later day's watch.
type Intent = {
  version: 1
  undo: boolean
  archive: Archive
  changes: { key: string; before: string | null; after: string }[]
}
const maxJournal = 64 * 1024 * 1024

function transaction(before: Snapshot, removed: Removed, archive: Archive, undo: boolean) {
  validateArchive(archive)
  const after = transform(before, removed, archive, undo)
  const changes = []
  for (const [key, value] of before) {
    const next = after.get(key)
    if (next !== value) {
      if (!next) throw invalid()
      changes.push({ key, before: value, after: digest(next) })
    }
  }
  const intent: Intent = { version: 1, undo, archive, changes }
  const text = JSON.stringify(intent)
  if (Buffer.byteLength(text) > maxJournal) throw invalid()
  return { text, intent, after }
}

function paths(root: string, archive: Archive) {
  const original = JSON.stringify(archive)
  const id = digest(original)
  const active = join(root, recovery, `${id}.removed.json`)
  const retired = join(root, recovery, `${id}.restored.json`)
  return { id, active, retired, original }
}

async function verify(root: string, data: Snapshot, text: string) {
  if (await read(join(root, pending), maxJournal) !== text) throw conflict()
  const actual = await snapshot(root, true)
  if (actual.size !== data.size) throw conflict()
  for (const [key, value] of data) if (actual.get(key) !== value) throw conflict()
}

async function recover(root: string) {
  if (!await folder(join(root, recovery), true)) return
  const path = join(root, pending)
  const text = await read(path, maxJournal)
  if (text === null) return
  const tx: Intent = JSON.parse(text)
  if (tx?.version !== 1 || typeof tx.undo !== 'boolean' || !Array.isArray(tx.changes)) throw invalid()
  validateArchive(tx.archive)
  const { id, active, retired, original } = paths(root, tx.archive)
  const removed = await archives(root)
  const restored = await read(retired)
  if (restored !== null && (!tx.undo || restored !== original || removed.has(id))) throw invalid()
  const committed = tx.undo ? restored !== null : removed.has(id)
  if (committed) {
    if (tx.undo) removed.set(id, tx.archive)
    else removed.delete(id)
  }

  // Treat the journal as untrusted. Recompute the full transition from
  // validated day/ID rows and the actual inventory. No path or replacement
  // bytes from a journal are applied just because a hash matched.
  const current = await snapshot(root, true)
  const before = new Map(current)
  for (const change of tx.changes) {
    if (!current.has(change.key) || !(change.before === null || typeof change.before === 'string')) throw invalid()
    before.set(change.key, change.before)
  }
  const expected = transaction(before, removed, tx.archive, tx.undo)
  if (expected.text !== text) throw invalid()
  for (const { key, before: old } of tx.changes) {
    const now = current.get(key)
    if (now !== expected.after.get(key) && (committed || now !== old)) throw conflict()
  }
  // Roll back an interrupted removal. Finish an interrupted Undo forward:
  // recovery must never delete a watch that is now present on disk.
  const target = committed || tx.undo ? expected.after : before
  for (const { key } of tx.changes) {
    if (current.get(key) !== target.get(key)) await replace(location(root, key), current.get(key)!, target.get(key)!)
  }
  await verify(root, target, text)
  if (tx.undo && !committed) await retire(active, retired, original)
  await replace(path, text, null, maxJournal)
}

async function commit(root: string, before: Snapshot, removed: Removed, archive: Archive, undo: boolean) {
  const { intent, text, after } = transaction(before, removed, archive, undo)
  const { active, retired, original } = paths(root, archive)
  const path = join(root, pending)
  await ensureRecovery(root)
  if (await read(active) !== (undo ? original : null) || await read(retired) !== null) throw conflict()
  await replace(path, null, text, maxJournal)
  try {
    for (const { key, before: old } of intent.changes) {
      await replace(location(root, key), old, after.get(key)!)
    }
    await verify(root, after, text)
    if (undo) await retire(active, retired, original)
    else await replace(active, null, original)
    await replace(path, text, null, maxJournal)
  } catch (error) {
    if (await read(path, maxJournal) === text) await recover(root)
    throw error
  }
}

export async function watchState(root: string) {
  return locked(root, async () => {
    await recover(root)
    return state(await snapshot(root, false), await archives(root))
  })
}

export async function removeWatches(root: string, entries: Selection[]): Promise<void> {
  if (!Array.isArray(entries) || !entries.length || entries.length > maxBatch) throw invalid()
  const requested: Selection[] = []
  for (const entry of entries) {
    if (!video(entry?.id) || !date(entry.day) || !hash(entry.revision)) throw invalid()
    requested.push({ id: entry.id, day: entry.day, revision: entry.revision })
  }
  return locked(root, async () => {
    await recover(root)
    const data = await snapshot(root, true)
    const archive: Archive = {
      version: 1, at: Date.now(), nonce: randomUUID(), entries: select(data, requested),
    }
    await commit(root, data, await archives(root), archive, false)
  })
}

export async function undoWatches(root: string, archiveId: string): Promise<void> {
  if (!hash(archiveId)) throw invalid()
  return locked(root, async () => {
    await recover(root)
    const removed = await archives(root)
    const archive = removed.get(archiveId)
    if (!archive) throw conflict()
    await commit(root, await snapshot(root, true), removed, archive, true)
  })
}
