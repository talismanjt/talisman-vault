import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Document, isSeq, parseDocument } from 'yaml'
import { resolveWallTime } from '../shared/scheduling.js'
import { parseDetails } from '../shared/planning-details.js'
import { parseRecurrence } from '../shared/recurrence.js'
import {
  cleanPlanningTag, maxPlanningTags, planningHorizons, planningKinds, planningStatuses, uniquePlanningTags,
  type PlanningDraft, type PlanningWorkspace,
} from '../shared/contracts.js'
import {
  archivedPlanning, checkActive, conflict, planningId, planningRevision, planningRoot, recoverPending, restoreArchived, storePlanning,
} from './planner-recovery.js'

export { planningId, planningRevision, planningRoot, planningWorkspaces } from './planner-recovery.js'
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
  const { title, body, due, scheduledDay, source, sourceFragment, kind, status, priority, horizon, goalDate, topicTags } = value as PlanningDraft
  const { linkedProject, scheduledTime, timeZone, estimateMinutes } = value as PlanningDraft
  if (estimateMinutes !== undefined && (!Number.isInteger(estimateMinutes) || estimateMinutes < 1 || estimateMinutes > 1440)) {
    throw new Error('Enter an estimate of 1 to 1,440 minutes.')
  }
  if (scheduledTime !== undefined || timeZone !== undefined) {
    if (!scheduledDay || typeof scheduledTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(scheduledTime) ||
        typeof timeZone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/.test(timeZone)) {
      throw new Error('A timed card needs a day, a 24-hour time and a time zone.')
    }
    if (typeof scheduledDay !== 'string' || resolveWallTime(scheduledDay, scheduledTime, timeZone).length !== 1) {
      throw new Error('Choose a valid time zone and a time that occurs exactly once that day.')
    }
  }
  if (linkedProject !== undefined && (typeof linkedProject !== 'string' || linkedProject.length > 1024 ||
      !/^01 Machine\/Projects\/(?!\.)[^/\\:\p{Cc}\p{Bidi_Control}]+$/u.test(linkedProject))) {
    throw new Error('Check the linked project folder.')
  }
  if (typeof title !== 'string' || !title.trim() || title.length > 160 || /[\r\n]/u.test(title) || title.includes('\0')
    || typeof body !== 'string' || Buffer.byteLength(body) > 240_000
    || typeof due !== 'string' || (due && !isPlanningDate(due))
    || (scheduledDay !== undefined && (typeof scheduledDay !== 'string' || !isPlanningDate(scheduledDay)))
    || (sourceFragment !== undefined && (!source || typeof sourceFragment !== 'string' || !sourceFragment.trim()
      || sourceFragment.length > 512 || /[\p{Cc}\p{Bidi_Control}]/u.test(sourceFragment)))
    || typeof source !== 'string' || (source && (source.length > 1024 || !/^(?:00 Human|01 Machine\/Projects\/[^/]+)\/.+\.md$/iu.test(source)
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
  const extra = value as PlanningDraft
  const planningDetails = parseDetails(extra.planningDetails, !!scheduledTime)
  const recurrence = extra.recurrence === undefined ? undefined : parseRecurrence(extra.recurrence)
  if (recurrence && !scheduledDay) throw new Error('A recurring card needs a scheduled day.')
  if (recurrence?.until && typeof scheduledDay === 'string' && recurrence.until < scheduledDay)
    throw new Error('The last repeat cannot be before the scheduled day.')
  return {
    title: title.trim(), body, due, source, kind, status, priority,
    ...(scheduledDay ? { scheduledDay } : {}),
    ...(scheduledTime ? { scheduledTime, timeZone } : {}),
    ...(estimateMinutes ? { estimateMinutes } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(planningDetails ? { planningDetails } : {}),
    ...(sourceFragment ? { sourceFragment } : {}),
    ...(linkedProject ? { linkedProject } : {}),
    ...(horizon ? { horizon } : {}),
    ...(goalDate ? { goalDate } : {}),
    ...(tags.length ? { topicTags: tags } : {}),
  }
}

function cardDocument(text: string) {
  const header = noteHeader.exec(text)?.[1]
  if (!header) throw new Error('Invalid planner note.')
  const document = parseDocument(header)
  if (document.errors.length || document.get('planner') !== true) throw new Error('Invalid planner note.')
  const properties = document.toJS({ maxAliasCount: 0 })
  for (const key of ['scheduledDay', 'horizon', 'goalDate', 'topicTags']) {
    if (properties[key] === '' || properties[key] === null) delete properties[key]
  }
  const draft = parsePlanningDraft({ ...properties, body: planningBody(text) })
  return { document, draft }
}

export async function listArchivedPlanning(root: string, workspace: PlanningWorkspace) {
  return archivedPlanning(root, workspace, text => cardDocument(text).draft.title)
}

export async function restorePlanning(root: string, workspace: PlanningWorkspace, archiveId: string) {
  if (typeof archiveId !== 'string' || !planningId.test(archiveId)) throw new Error('Invalid planner removal.')
  return restoreArchived(root, workspace, archiveId, cardDocument)
}

export async function recoverPlanning(root: string, workspace?: PlanningWorkspace): Promise<void> {
  await recoverPending(root, cardDocument, workspace)
}

export async function changePlanning(root: string, workspace: PlanningWorkspace, input: PlanningDraft | null,
  previous: unknown, readCurrent: (path: string) => Promise<string | null>) {
  if (!isPlanningWorkspace(workspace)) throw new Error('Invalid planning workspace.')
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
  const relative = `${planningRoot}/${workspace}/${id}.md`
  if (revision) await checkActive(root, workspace, id)
  const existing = revision ? await readCurrent(relative) : null
  if (revision && (existing === null || planningRevision(existing) !== revision)) throw conflict()
  const current = existing === null ? null : cardDocument(existing)
  if (!input) {
    if (!revision) throw new Error('Select a record to remove.')
    await storePlanning(root, workspace, id, revision, null)
    return { id, record: null }
  }

  const draft = parsePlanningDraft(input)
  if (current && existing !== null && current.draft.status !== draft.status &&
      isDeepStrictEqual({ ...current.draft, status: draft.status }, draft)) {
    // A lane change must not reformat the whole note or round unknown YAML
    // values. Use the same validated scalar patch as a batch status change.
    const { patchCard } = await import('./planner-batch.js')
    const text = patchCard(existing, { status: draft.status })
    await storePlanning(root, workspace, id, revision ?? null, text)
    return { id, record: { ...draft, id, path: relative, revision: planningRevision(text) } }
  }
  const document = current?.document ?? new Document({})
  const { body, horizon, goalDate, topicTags, ...properties } = draft
  // Obsidian Quick Switcher can find a new card by title while the UUID
  // remains stable for links, dependencies, archive and recovery.
  const oldTitle = document.get('title')
  const aliases = document.get('aliases')
  if (!current) document.set('aliases', [draft.title])
  else if (oldTitle !== draft.title && isSeq(aliases) && aliases.items.length === 1 &&
      document.getIn(['aliases', 0]) === oldTitle) {
    document.setIn(['aliases', 0], draft.title)
  }
  for (const [key, value] of Object.entries({ ...properties, planner: true })) document.set(key, value)
  if (!properties.scheduledDay) document.delete('scheduledDay')
  if (!properties.scheduledTime) {
    document.delete('scheduledTime')
    document.delete('timeZone')
  }
  if (!properties.estimateMinutes) document.delete('estimateMinutes')
  if (!properties.planningDetails) document.delete('planningDetails')
  if (!properties.recurrence) document.delete('recurrence')
  if (!properties.sourceFragment) document.delete('sourceFragment')
  if (!properties.linkedProject) document.delete('linkedProject')
  if (workspace === 'Human') {
    for (const [key, value] of Object.entries({ horizon, goalDate, topicTags })) {
      if (value === undefined) document.delete(key)
      else document.set(key, value)
    }
  }
  const text = `---\n${document.toString()}---\n${body}`
  await storePlanning(root, workspace, id, revision ?? null, text)
  return { id, record: { ...draft, id, path: relative, revision: planningRevision(text) } }
}
