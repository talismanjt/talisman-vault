import { randomUUID } from 'node:crypto'
import { join, posix } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { taskStatuses, type TaskChange, type TaskReceipt, type TaskStatus } from '../shared/contracts.js'
import { taskFileName } from '../shared/task-file.js'
import { bind, ensureDirectory, occupied } from './coding-projects.js'
import { eligible } from './inventory.js'
import { commitTask, digest, taskText, type TaskEdits } from './task-journal.js'
import { moveTaskText, newTaskText, TaskError, taskConflict, updateTaskIndex } from './task-markdown.js'
import { scanVault } from './vault.js'

type Scan = Awaited<ReturnType<typeof scanVault>>
type Undo = { root: string; token: string; edits: TaskEdits; status: TaskStatus; indexStatus?: TaskStatus; candidates: Set<string> }
const duplicate = () => new TaskError('A task with that filename already exists or is offline. Choose a different title.')
const unavailable = () => new TaskError('Check this project’s Context.md, Tasks.md and Tasks folder in Obsidian, then refresh.')

function parseInput(input: unknown): TaskChange {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw taskConflict()
  const row = input as TaskChange
  const only = (...fields: string[]) => Object.keys(row).every(key => key === 'kind' || fields.includes(key))
  if (row.kind === 'undo' && only('token') && typeof row.token === 'string' && row.token) return row
  if (row.kind !== 'create' && row.kind !== 'move' || !taskStatuses.includes(row.status) ||
      typeof row.indexRevision !== 'string' || !row.indexRevision) throw taskConflict()
  if (row.kind === 'move') {
    if (only('path', 'status', 'revision', 'indexRevision') && typeof row.path === 'string' &&
        typeof row.revision === 'string' && row.revision) return row
    throw taskConflict()
  }
  if (!only('project', 'title', 'status', 'body', 'indexRevision') || typeof row.project !== 'string') throw taskConflict()
  if (typeof row.title !== 'string' || row.title.length > 200 || row.title !== row.title.trim() ||
      /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}\p{Cs}]/u.test(row.title) || !taskFileName(row.title)) {
    throw new TaskError('Use a single line of up to 200 characters with a valid note name.')
  }
  if (typeof row.body !== 'string' || row.body.length > 16_000 || /[\0\p{Cs}]/u.test(row.body)) {
    throw new TaskError('Use up to 16,000 characters of Markdown for the task notes.')
  }
  return row
}

function projectState(scan: Scan, project: string, indexRevision: string) {
  const entry = scan.plannerProjects.find(item => item.name === project)
  const base = `01 Machine/Projects/${project}`
  if (!entry?.indexRevision || entry.paths?.Context !== `${base}/Context.md` || entry.paths.Tasks !== `${base}/Tasks.md` ||
      /[[\]|#`%\\\p{Cc}\p{Bidi_Control}]/u.test(project) || scan.snapshot.diagnostics?.some(issue =>
        issue.kind === 'limit' && !issue.reason.startsWith('Optional graph data ') ||
        issue.path.startsWith(`${base}/Tasks/`) && ['unavailable', 'oversized'].includes(issue.kind))) throw unavailable()
  if (entry.indexRevision !== indexRevision) throw taskConflict()
  // Resolve short links against all candidates, including malformed task notes.
  const candidates = new Set([...scan.notes].filter(path => path.startsWith(`${base}/Tasks/`) && path.endsWith('.md')))
  const context = scan.snapshot.machineNotes?.find(note => note.path === entry.paths?.Context)
  return { base, candidates, context }
}

/** Last move only. The renderer gets a random handle, never the before-images
 * or permission to replace arbitrary Markdown. Creation has no delete action. */
export class ProjectTasks {
  private undo?: Undo
  constructor(private readonly userData: string) {}
  clear() { this.undo = undefined }

  async change(scan: Scan, input: unknown) {
    const row = parseInput(input)
    const { root } = scan
    const prior = this.undo
    if (row.kind === 'undo' && (!prior || prior.root !== root || row.token !== prior.token)) {
      throw new TaskError('This move can no longer be undone. Refresh and check the task.')
    }
    const create = row.kind === 'create'
    const path = create ? `01 Machine/Projects/${row.project}/Tasks/${taskFileName(row.title)}`
      : row.kind === 'move' ? row.path : prior!.edits.task
    const previous = scan.snapshot.tasks.find(item => item.path === path)
    const revision = create ? null : row.kind === 'move' ? row.revision : prior!.edits.beforeNote
    const indexRevision = row.kind === 'undo' ? prior!.edits.beforeIndex : row.indexRevision
    if (!create && (!previous || !revision || previous.revision !== revision)) throw taskConflict()
    const project = create ? row.project : previous!.project
    const state = projectState(scan, project, indexRevision)
    const { base, candidates } = state
    if (row.kind === 'undo' && !isDeepStrictEqual(candidates, prior!.candidates)) throw taskConflict()
    if (!path.startsWith(`${base}/Tasks/`) || !eligible(path)) {
      throw new TaskError('That filename is excluded from the vault index. Choose a different title.')
    }
    let saved = false
    try {
      const fresh = await scanVault(root)
      if (fresh.root !== root || !isDeepStrictEqual(state, projectState(fresh, project, indexRevision))) throw taskConflict()
      const index = await taskText(root, `${base}/Tasks.md`)
      if (digest(index) !== indexRevision) throw taskConflict()
      let edits: TaskEdits
      let undo: Undo | undefined
      if (create) {
        const name = posix.basename(path)
        // A second copy of an existing nested name could break a short link.
        if ([...candidates].some(file => posix.basename(file).normalize('NFC').toLowerCase() === name.toLowerCase())) throw duplicate()
        const folder = await bind(join(root, base))
        if (await occupied(folder.path, 'Tasks') && await occupied(join(folder.path, 'Tasks'), name)) throw duplicate()
        candidates.add(path)
        edits = { task: path, note: newTaskText(project, row.title, row.status, row.body),
          index: updateTaskIndex(index, base, path, row.status, candidates, true), beforeNote: null, beforeIndex: indexRevision }
        await ensureDirectory(folder, 'Tasks')
      } else {
        const note = await taskText(root, path)
        if (digest(note) !== revision || fresh.snapshot.tasks.find(item => item.path === path)?.revision !== revision) throw taskConflict()
        if (row.kind === 'undo') edits = prior!.edits
        else {
          edits = { task: path, note: moveTaskText(note, project, previous!.status, row.status),
            index: updateTaskIndex(index, base, path, row.status, candidates, false), beforeNote: revision, beforeIndex: indexRevision }
          undo = { root, token: randomUUID(), status: previous!.status, indexStatus: previous!.indexStatus, candidates, edits: {
            task: path, note, index, beforeNote: digest(edits.note), beforeIndex: digest(edits.index),
          } }
        }
      }
      await commitTask(root, this.userData, edits)
      saved = true
      this.undo = undo
      const result = await scanVault(root)
      const task = result.snapshot.tasks.find(item => item.path === path)
      const updatedIndex = result.plannerProjects.find(item => item.name === project)
      if (result.root !== root || task?.revision !== digest(edits.note) || updatedIndex?.indexRevision !== digest(edits.index) ||
          task.status !== (row.kind === 'undo' ? prior!.status : row.status) ||
          task.indexStatus !== (row.kind === 'undo' ? prior!.indexStatus : row.status)) throw taskConflict()
      const receipt: TaskReceipt = { path, title: task.title, status: task.status, revision: task.revision,
        indexRevision: updatedIndex.indexRevision, undoToken: undo?.token }
      return { result, receipt }
    } catch (error) {
      if (saved) throw new TaskError('The task was saved. Refresh and check the task and Tasks.md before retrying.')
      if (error instanceof TaskError) throw error
      throw new TaskError('Could not save. Check for a duplicate filename or changes to the project, then refresh.')
    }
  }
}
