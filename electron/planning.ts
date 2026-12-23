import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { Document, parseDocument } from 'yaml'
import {
  cleanPlanningTag, maxPlanningTags, planningHorizons, planningKinds, planningStatuses, uniquePlanningTags,
  type PlanningDraft, type PlanningWorkspace,
} from '../shared/contracts.js'

export const planningRoot = '01 Machine/Planner'
export const planningWorkspaces = ['Human', 'Machine'] as const
export const planningId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const planningRevision = (text: string) => createHash('sha256').update(text).digest('hex')
const noteHeader = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
export const planningBody = (text: string) => text.replace(noteHeader, '')

export function isPlanningWorkspace(value: unknown): value is PlanningWorkspace {
  return value === 'Human' || value === 'Machine'
}

function isPlanningDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value
}

export function parsePlanningDraft(value: unknown): PlanningDraft {
  if (!value || typeof value !== 'object') throw new Error('Invalid planning record.')
  const { title, body, due, source, kind, status, priority, horizon, goalDate, topicTags } = value as PlanningDraft
  if (typeof title !== 'string' || !title.trim() || title.length > 160 || /[\r\n]/u.test(title) || title.includes('\0')
    || typeof body !== 'string' || Buffer.byteLength(body) > 240_000
    || typeof due !== 'string' || (due && !isPlanningDate(due))
    || typeof source !== 'string' || (source && (source.length > 1024 || !/^00 Human\/.+\.md$/u.test(source)
      || source.split('/').some(part => !part || part.startsWith('.')) || /[\r\n]/u.test(source) || source.includes('\0')))
    || !planningKinds.includes(kind) || !planningStatuses.includes(status)
    || !['', 'Low', 'Medium', 'High'].includes(priority)) throw new Error('Check the title, date, and planning fields.')
  if ((horizon !== undefined && !planningHorizons.includes(horizon))
    || (goalDate !== undefined && (typeof goalDate !== 'string' || !isPlanningDate(goalDate)))
    || (topicTags !== undefined && (!Array.isArray(topicTags) || topicTags.length > maxPlanningTags
      || topicTags.some(tag => typeof tag !== 'string' || tag.length > 128 || !cleanPlanningTag(tag))))) {
    throw new Error('Check the goal horizon, goal date and topic tags.')
  }
  const tags = uniquePlanningTags(topicTags ?? [])
  return {
    title: title.trim(), body, due, source, kind, status, priority,
    ...(horizon ? { horizon } : {}),
    ...(goalDate ? { goalDate } : {}),
    ...(tags.length ? { topicTags: tags } : {}),
  }
}

async function ensureDirectory(root: string, subpath: string) {
  let path = root
  for (const segment of subpath.split('/')) {
    path = join(path, segment)
    try {
      await mkdir(path, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const entry = await lstat(path)
    if (!entry.isDirectory() || entry.isSymbolicLink() || await realpath(path) !== path) {
      throw new Error('The planner folder must be a regular directory inside Machine.')
    }
  }
  return path
}

async function recheck(directory: string) {
  if (await realpath(directory) !== directory) throw new Error('The planner directory moved. Refresh the vault.')
}

export async function changePlanning(root: string, workspace: PlanningWorkspace, input: PlanningDraft | null,
  previous: unknown, readCurrent: (path: string) => Promise<string | null>) {
  if (workspace !== 'Human' && (input?.horizon !== undefined || input?.goalDate !== undefined || input?.topicTags !== undefined)) {
    throw new Error('Goal horizons, goal dates and topic tags are available in the Human planner only.')
  }
  let id = randomUUID() as string
  let revision: string | undefined
  if (previous !== undefined) {
    const record = previous as { id?: unknown; revision?: unknown } | null
    if (!record || typeof record.id !== 'string' || !planningId.test(record.id)
      || typeof record.revision !== 'string' || !/^[a-f0-9]{64}$/.test(record.revision)) {
      throw new Error('Invalid planner selection.')
    }
    id = record.id
    revision = record.revision
  }
  if (!input && !revision) throw new Error('Select a record to remove.')
  const relativeDir = `${planningRoot}/${workspace}`
  const relative = `${relativeDir}/${id}.md`
  const directory = await ensureDirectory(root, relativeDir)
  const destination = join(root, relative)
  const conflict = () => new Error('This record changed on disk. Refresh the vault and try again.')
  const existing = revision ? await readCurrent(relative) : null
  if (revision && (existing === null || planningRevision(existing) !== revision)) throw conflict()
  const archiveDirectory = revision ? await ensureDirectory(root, `${planningRoot}/Archive/${workspace}`) : null
  const archivedName = `${id}-${randomUUID()}.md`
  const archived = archiveDirectory ? join(archiveDirectory, archivedName) : null

  async function restore(backup: string) {
    try {
      await recheck(directory)
      await link(backup, destination)
    } catch {
      throw new Error(`The active record changed while saving. Its prior content is preserved in Planner/Archive/${workspace}/${archivedName}.`)
    }
  }

  async function movePrior(backup: string, parent: string) {
    await recheck(parent)
    await recheck(directory)
    await rename(destination, backup)
    const displaced = await readCurrent(`${planningRoot}/Archive/${workspace}/${archivedName}`)
    if (displaced === null || planningRevision(displaced) !== revision) {
      await restore(backup)
      throw conflict()
    }
  }

  if (!input && archived && archiveDirectory) {
    await movePrior(archived, archiveDirectory)
    return { id, record: null }
  }
  if (!input) throw new Error('Select a record to remove.')

  const { body, horizon, goalDate, topicTags, ...properties } = input
  const header = existing && noteHeader.exec(existing)?.[1]
  const document = header ? parseDocument(header) : new Document({})
  for (const [key, value] of Object.entries({ ...properties, planner: true })) document.set(key, value)
  if (workspace === 'Human') {
    for (const [key, value] of Object.entries({ horizon, goalDate, topicTags })) {
      if (value === undefined) document.delete(key)
      else document.set(key, value)
    }
  }
  const text = `---\n${document.toString()}---\n${body}`
  const temporary = join(directory, `.${id}.${randomUUID()}.tmp`)
  await recheck(directory)
  const file = await open(temporary, 'wx', 0o600)
  try {
    try {
      await file.writeFile(text)
      await file.sync()
    } finally {
      await file.close()
    }
    if (archived && archiveDirectory) await movePrior(archived, archiveDirectory)
    try {
      await recheck(directory)
      await link(temporary, destination)
    } catch (error) {
      if (archived) await restore(archived)
      throw error
    }
    return { id, record: { ...input, id, path: relative, revision: planningRevision(text) } }
  } finally {
    await recheck(directory).then(() => unlink(temporary)).catch(() => undefined)
  }
}
