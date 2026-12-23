import type { HealthCheck, VaultNote, VaultSnapshot } from '../../../shared/contracts'
import { cardDates } from './records'
import { displayOccurrence, localDay, validDay } from '@/lib/calendar'

export interface AgendaItem {
  key: string
  kind: 'Task' | 'Card' | 'Check' | 'Brief' | 'Activity'
  title: string
  detail: string
  status: string
  body: string
  path: string
  cardId?: string
  source?: string
  fragment?: string
  project?: string
  check?: HealthCheck
}

export function projectActivity(notes: VaultNote[]) {
  return notes.flatMap(note => {
    const match = /^01 Machine\/Projects\/([^/]+)\/Activity\/(\d{4}-\d{2}-\d{2})(?!\d).*\.md$/i.exec(note.path)
    if (!match || !validDay(match[2])) return []
    return [{ note, project: match[1], date: match[2] }]
  }).sort((a, b) => b.date.localeCompare(a.date))
}

const checkPriority = { failed: 0, warning: 1, unknown: 2, passed: 3 }
const taskPriority = { Now: 0, Next: 1, Blocked: 2, Done: 3 }

export function agendaFor(snapshot: VaultSnapshot, day: string, today: string, activity: ReturnType<typeof projectActivity>) {
  const current = day === today
  // Older days filter the current inventory. They cannot reconstruct historical
  // statuses, missing reports or the contents of a past board.
  const tasks: AgendaItem[] = []
  const blockers: AgendaItem[] = []
  const ordered = [...snapshot.tasks].sort((a, b) => taskPriority[a.status] - taskPriority[b.status]
    || Number(b.properties?.status === 'Blocked / needs owner') - Number(a.properties?.status === 'Blocked / needs owner'))
  for (const task of ordered) {
    const due = task.properties?.due
    const scheduled = task.properties?.scheduledDay
    const onDay = due === day || scheduled === day
    if (!onDay && (!current || task.status === 'Done')) continue
    const detail = [task.project, !validDay(scheduled) && !validDay(due) && 'Undated', validDay(scheduled) && `Scheduled ${scheduled}`,
      validDay(due) && `${task.status !== 'Done' && due < today ? 'Overdue' : 'Due'} ${due}`].filter(Boolean).join(' · ')
    const owner = task.properties?.status === 'Blocked / needs owner'
    const list = task.status === 'Blocked' ? blockers : tasks
    list.push({
      kind: 'Task', key: task.path, path: task.path, title: task.title, project: task.project,
      status: owner ? 'Needs owner' : task.status, detail, body: task.body,
    })
  }
  const cards: AgendaItem[] = snapshot.planning.Machine
    .map(card => displayOccurrence(card, day))
    .filter(card => card.due === day || localDay(card) === day
      || (current && card.status !== 'Done' && card.due && card.due < day))
    .sort((a, b) => Number(a.status === 'Done') - Number(b.status === 'Done')
      || Number(a.status === 'Waiting') - Number(b.status === 'Waiting')
      || (a.due || a.scheduledDay || day).localeCompare(b.due || b.scheduledDay || day))
    .map(card => ({
      kind: 'Card', key: card.path, cardId: card.id, path: card.path, title: card.title, status: card.status,
      detail: [card.due && card.due < today && card.status !== 'Done' && 'Overdue', cardDates(card)].filter(Boolean).join(' · '),
      body: card.body, source: card.source, fragment: card.sourceFragment, project: card.linkedProject?.split('/').at(-1),
    }))
  const evidenceDate = (date: string) => !validDay(date) ? 'Date unavailable'
    : `${date}${date < today ? ' · Older than today' : date > today ? ' · Future date' : ''}`
  const checks: AgendaItem[] = snapshot.health.flatMap((check, index) => {
    if (!current && check.date !== day) return []
    return [{
      kind: 'Check' as const, key: `${check.path}:${index}`, title: check.name, path: check.path,
      body: check.detail, detail: evidenceDate(check.date), status: check.status, check,
    }]
  }).sort((a, b) => checkPriority[a.check.status] - checkPriority[b.check.status])
  const brief = snapshot.brief
  const briefs: AgendaItem[] = brief && (current || day === brief.date) ? [{
    kind: 'Brief', key: brief.path, title: brief.title, path: brief.path, status: 'Preview', body: brief.body,
    detail: `${evidenceDate(brief.date)} · ${brief.reviews.length} reviews · ${brief.connections.length} connections`,
  }] : []
  const entries: AgendaItem[] = activity.filter(entry => current || day === entry.date).map(({ note, date, project }) => ({
    kind: 'Activity', key: note.path, title: note.title, path: note.path, body: note.body,
    detail: `${date} · ${project}`, project, status: 'Preview',
  }))
  return { cards, tasks, blockers, checks, briefs, entries }
}
