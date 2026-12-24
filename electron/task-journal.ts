import { createHash, randomUUID } from 'node:crypto'
import { linkSync, lstatSync, renameSync, unlinkSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { bind, exclusive, guarded, identity, separate, type Folder } from './coding-projects.js'
import { eligible, readBoundedFile } from './inventory.js'
import { locked } from './planner-recovery.js'
import { TaskError, taskConflict } from './task-markdown.js'

const limit = 512 * 1024
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const recovery = () => new TaskError('A project save needs review. Keep the task, Tasks.md and hidden .talisman files together. Check for external changes and refresh.')
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const revision = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

// Only the app profile can initiate recovery. Vault folders contain transient
// siblings of the target files, never instructions or user-supplied filenames.
type Side = { folderId: string; stageId: string; before: string | null; after: string }
type Journal = { version: 1; vault: string; id: string; task: string; index: Side; note: Side }
type Files = Side & { folder: Folder; active: string; stage: string; old: string }
export type TaskEdits = { task: string; note: string; index: string; beforeNote: string | null; beforeIndex: string }

function paths(task: string) {
  const match = /^(01 Machine\/Projects\/[^/]+)\/Tasks\/.+\.md$/.exec(task)
  if (!match || !eligible(task) || task.length > 2048) throw recovery()
  return { index: `${match[1]}/Tasks.md`, note: task }
}

function parseJournal(text: string, root: string) {
  const tx: Journal = JSON.parse(text)
  if (tx?.version !== 1 || tx.vault !== digest(root) || typeof tx.task !== 'string' ||
      typeof tx.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tx.id)) throw recovery()
  paths(tx.task)
  for (const row of [tx.index, tx.note]) {
    if (!row || typeof row.folderId !== 'string' || typeof row.stageId !== 'string' ||
      !revision(row.after) || !(row.before === null || revision(row.before))) throw recovery()
  }
  if (!tx.index.before) throw recovery()
  return tx
}

async function info(path: string) {
  try { return await lstat(path, { bigint: true }) } catch (error) {
    if (!missing(error)) throw error
    return null
  }
}

export async function taskText(root: string, path: string) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readBoundedFile(root, path, limit))
}

async function hash(path: string) {
  return digest(await taskText(dirname(path), basename(path)))
}

function files(folder: Folder, name: string, id: string, side: Side): Files {
  const stem = join(folder.path, `.talisman-${id}`)
  return { ...side, folder, active: join(folder.path, name), stage: `${stem}.next`, old: `${stem}.old` }
}

function checkId(path: string, id: string) {
  const stat = lstatSync(path, { bigint: true })
  if (!stat.isFile() || stat.nlink !== 1n || identity(stat) !== id) throw taskConflict()
}

async function prepare(folder: Folder, name: string, id: string, before: string | null, next: string): Promise<Side> {
  const active = join(folder.path, name)
  if (before === null ? !!await info(active) : await hash(active) !== before) throw taskConflict()
  const stage = `.talisman-${id}.next`
  if (Buffer.byteLength(next) > limit) throw new TaskError('This change would exceed the 512 KiB note limit.')
  await exclusive(folder, stage, next)
  const state = await lstat(join(folder.path, stage), { bigint: true })
  return { folderId: folder.id, stageId: identity(state), before, after: digest(next) }
}

// Publish without clobbering an editor that saved after our last read. The
// displaced original remains a sibling until both new files have been checked.
async function install(row: Files) {
  const { active, stage, old, folder, before, after, stageId } = row
  if (await hash(stage) !== after || await info(old)) throw taskConflict()
  if (before) {
    const original = await lstat(active, { bigint: true })
    if (await hash(active) !== before) throw taskConflict()
    guarded(folder, () => {
      checkId(active, identity(original))
      if (lstatSync(active, { bigint: true }).ctimeNs !== original.ctimeNs) throw taskConflict()
      renameSync(active, old)
    })
    if (await hash(old) !== before) throw taskConflict()
  }
  guarded(folder, () => {
    checkId(stage, stageId)
    linkSync(stage, active)
    unlinkSync(stage)
  })
  if (await hash(active) !== after) throw taskConflict()
}

async function detachAlias(row: Files) {
  const active = await info(row.active)
  if (active?.nlink !== 2n || !active.isFile()) return
  for (const path of [row.stage, row.old]) {
    const alias = await info(path)
    if (alias && identity(alias) === identity(active) && alias.isFile()) {
      guarded(row.folder, () => {
        const live = lstatSync(row.active, { bigint: true })
        if (live.nlink !== 2n || identity(live) !== identity(active) ||
            identity(lstatSync(path, { bigint: true })) !== identity(live)) throw recovery()
        unlinkSync(path)
      })
      return
    }
  }
  throw recovery()
}

async function discard(row: Files, path: string, expected: string | null) {
  const file = await info(path)
  if (!file) return
  if (!expected || await hash(path) !== expected) throw recovery()
  guarded(row.folder, () => {
    checkId(path, identity(file))
    if (lstatSync(path, { bigint: true }).ctimeNs !== file.ctimeNs) throw recovery()
    unlinkSync(path)
  })
}

async function restoreMissing(row: Files) {
  const { active, old, folder, before } = row
  if (!before || await hash(old) !== before) throw recovery()
  guarded(folder, () => {
    linkSync(old, active)
    unlinkSync(old)
  })
  if (await hash(active) !== before) throw recovery()
}

async function settle(profile: Folder, name: string, root: string, text: string) {
  const tx = parseJournal(text, root)
  const targets = paths(tx.task)
  const rows = []
  // If a stop left a visible name vacant, restore its verified original first.
  // A concurrent change on the other side must never strand a hidden task.
  for (const key of ['note', 'index'] as const) {
    const path = targets[key]
    const folder = await bind(join(root, dirname(path)))
    if (folder.id !== tx[key].folderId) throw recovery()
    const row = files(folder, basename(path), tx.id, tx[key])
    await detachAlias(row)
    const live = await info(row.active)
    const installed = !!live && identity(live) === row.stageId
    let displaced = !!await info(row.old)
    if (!live && displaced) {
      await restoreMissing(row)
      displaced = false
    }
    if ((installed && await hash(row.active) !== row.after) ||
        (displaced && (await hash(row.old) !== row.before || (live && !installed)))) throw recovery()
    rows.push({ ...row, installed, displaced })
  }
  // The index is published first. An interrupted creation never requires
  // deleting a project task. A complete pair is committed, even after restart.
  // After cleanup starts, an editor or sync service may atomically replace an
  // installed note with identical bytes and a new inode. Confirm the complete
  // pair by content before deciding whether the index can be rolled back.
  const [note, index] = rows
  const committed = rows.every(row => row.installed) ||
    (await info(note.active) && await hash(note.active) === note.after &&
      await info(index.active) && await hash(index.active) === index.after) === true
  if (!committed && rows[0].installed) throw recovery()
  if (!committed && index.installed) {
    const original = await info(note.active) ? await hash(note.active) : null
    if (!index.displaced || original !== note.before) throw recovery()
  }
  for (const row of rows) {
    const { active, old, stage, folder, stageId } = row
    if (!committed && row.displaced) {
      if (row.installed) {
        const current = await lstat(active, { bigint: true })
        if (await info(stage) || await hash(active) !== row.after) throw recovery()
        guarded(folder, () => {
          checkId(active, stageId)
          if (lstatSync(active, { bigint: true }).ctimeNs !== current.ctimeNs) throw recovery()
          renameSync(active, stage)
        })
      }
      await restoreMissing(row)
    }
    if (committed) await discard(row, old, row.before)
    await discard(row, stage, row.after)
  }
  if ((await readBoundedFile(profile.path, name, 16_384)).toString() !== text) throw recovery()
  guarded(profile, () => unlinkSync(join(profile.path, name)))
  return committed
}

const pendingName = (root: string) => `pending-task-${digest(root)}.json`
async function profileFolder(root: string, userData: string) {
  const profile = await bind(await realpath(userData))
  if (!separate(profile.path, root)) throw recovery()
  return profile
}

export async function recoverTasks(root: string, userData: string) {
  const name = pendingName(root)
  if (!await info(join(userData, name))) return
  const profile = await profileFolder(root, userData)
  await locked(join(root, '01 Machine/Projects'), async () => {
    const text = (await readBoundedFile(profile.path, name, 16_384)).toString()
    await settle(profile, name, root, text)
  }, 'project')
}

export async function commitTask(root: string, userData: string, edits: TaskEdits) {
  const profile = await profileFolder(root, userData)
  const name = pendingName(root)
  const targets = paths(edits.task)
  await locked(join(root, '01 Machine/Projects'), async () => {
    if (await info(join(profile.path, name))) throw recovery()
    const id = randomUUID()
    const project = await bind(join(root, dirname(targets.index)))
    const tasks = await bind(join(root, dirname(targets.note)))
    const index = await prepare(project, 'Tasks.md', id, edits.beforeIndex, edits.index)
    const first = files(project, 'Tasks.md', id, index)
    let second: Files | undefined
    let text: string
    try {
      const note = await prepare(tasks, basename(targets.note), id, edits.beforeNote, edits.note)
      second = files(tasks, basename(targets.note), id, note)
      text = JSON.stringify({ version: 1, vault: digest(root), id, task: edits.task, index, note } satisfies Journal)
      // Atomically expose a *single-link* recovery record. A crash while the
      // exclusive writer is unlinking its temporary alias leaves no live journal
      // and no visible vault changes. Writers share the Projects directory lock.
      const staged = `.pending-task-${id}.json`
      await exclusive(profile, staged, text)
      guarded(profile, () => {
        const target = join(profile.path, name)
        if (lstatSync(target, { throwIfNoEntry: false })) throw recovery()
        renameSync(join(profile.path, staged), target)
      })
    } catch (error) {
      await discard(first, first.stage, first.after)
      if (second) await discard(second, second.stage, second.after)
      throw error
    }
    try {
      await install(first)
      await install(second)
    } catch (error) {
      const committed = await settle(profile, name, root, text).catch(() => { throw recovery() })
      if (!committed) throw error
      return
    }
    if (!await settle(profile, name, root, text).catch(() => { throw recovery() })) throw taskConflict()
  }, 'project')
}
