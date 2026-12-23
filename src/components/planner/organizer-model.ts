import { planningStatuses, type PlanningRecord } from '../../../shared/contracts'
import { displayScheduleDay, shiftDay } from '../../../shared/scheduling'
import { scheduledOccurrences, queueOccurrences } from '../../../shared/recurrence'

export const columns = ['Status', 'Kind', 'Project', 'Priority', 'Scheduled', 'Due', 'Goal date', 'Estimate'] as const
export const sorts = ['Title', ...columns] as const
export const groups = ['None', 'Status', 'Project', 'Kind', 'Priority'] as const
export type Column = typeof columns[number]
type Sort = typeof sorts[number]
type Group = typeof groups[number]
export interface Layout {
  columns: Column[]
  sort: Sort
  descending: boolean
  group: Group
}

export const defaultLayout: Layout = {
  columns: ['Status', 'Project', 'Scheduled', 'Due'],
  sort: 'Due', descending: false, group: 'None',
}

export function readLayout(key: string): Layout {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    return {
      columns: Array.isArray(value?.columns) ? columns.filter(column => value.columns.includes(column)) : defaultLayout.columns,
      sort: sorts.find(sort => sort === value?.sort) ?? defaultLayout.sort,
      descending: value?.descending === true,
      group: groups.find(group => group === value?.group) ?? defaultLayout.group,
    }
  } catch {
    return defaultLayout
  }
}

export function projectName(card: PlanningRecord) {
  return card.linkedProject?.split('/').at(-1) || 'No project'
}

export function scheduleLabel(card: PlanningRecord, date = card.scheduledDay) {
  if (!date) return 'Unscheduled'
  return card.scheduledTime ? `${date} · ${card.scheduledTime} ${card.timeZone}` : `${date} · All day`
}

function sortValue(card: PlanningRecord, sort: Sort) {
  switch (sort) {
    case 'Title': return card.title
    case 'Kind': return card.kind
    case 'Project': return card.linkedProject
    case 'Status': return planningStatuses.indexOf(card.status)
    case 'Priority': return card.priority && ['High', 'Medium', 'Low'].indexOf(card.priority)
    case 'Scheduled': return card.scheduledDay && `${card.scheduledDay} ${card.scheduledTime ?? ''}`
    case 'Due': return card.due
    case 'Goal date': return card.goalDate
    case 'Estimate': return card.estimateMinutes
  }
}

const collator = new Intl.Collator(undefined, { numeric: true })

function compare(a: PlanningRecord, b: PlanningRecord, sort: Sort, descending = false) {
  const left = sortValue(a, sort)
  const right = sortValue(b, sort)
  // Missing dates and estimates belong last in both directions. Zero is a valid rank.
  if (left === undefined || left === '') return right === undefined || right === '' ? 0 : 1
  if (right === undefined || right === '') return -1
  return (descending ? -1 : 1) * collator.compare(String(left), String(right))
}

export function groupCards(cards: readonly PlanningRecord[], layout: Layout) {
  const { group, sort, descending } = layout
  const grouped = new Map<string, PlanningRecord[]>()
  const ordered = [...cards].sort((a, b) =>
    (group === 'None' ? 0 : compare(a, b, group)) || compare(a, b, sort, descending) || compare(a, b, 'Title'))
  for (const card of ordered) {
    const key = group === 'None' ? '' : group === 'Project' ? card.linkedProject ?? ''
      : group === 'Status' ? card.status : group === 'Kind' ? card.kind : card.priority
    const entries = grouped.get(key)
    if (entries) entries.push(card)
    else grouped.set(key, [card])
  }
  return Array.from(grouped, ([key, entries]) => ({
    key, entries, label: group === 'Project' ? projectName(entries[0]) : key || 'No priority',
  }))
}

export function reviewCards(cards: readonly PlanningRecord[], today: string, zone: string) {
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(today, i))
  const open = cards.filter(card => card.status !== 'Done')
  const { days, invalid, series } = scheduledOccurrences(open, dates, zone)
  const upcoming = new Set<PlanningRecord>()
  let minutes = 0
  let unknown = 0
  for (const day of days.values()) {
    for (const card of day.allDay) upcoming.add(series.get(card.id) ?? card)
    for (const block of day.blocks) upcoming.add(series.get(block.card.id) ?? block.card)
    minutes += day.minutes
    unknown += day.unknown
  }
  const queues = {
    Open: open,
    Inbox: open.filter(card => card.status === 'Inbox'),
    Overdue: open.filter(card => card.due && card.due < today),
    Waiting: open.filter(card => card.status === 'Waiting'),
    Unscheduled: open.filter(card => !card.scheduledDay),
    'Past schedule': open.filter(card => card.scheduledDay && (card.recurrence
      ? queueOccurrences(card, shiftDay(today, -31), shiftDay(today, -1), zone).length > 0
      : displayScheduleDay(card.scheduledDay, card.scheduledTime, card.timeZone, zone) < today)),
    Goals: cards.filter(card => card.kind === 'Goal' || card.goalDate || card.horizon),
    'Next 7 days': Array.from(upcoming),
    Done: cards.filter(card => card.status === 'Done'),
  }
  return { queues, minutes, unknown, days, invalid, end: dates[6] }
}

export type Queue = keyof ReturnType<typeof reviewCards>['queues']

export function timelineEvents(cards: readonly PlanningRecord[], byProject: boolean) {
  const groups = new Map<string, { card: PlanningRecord; date: string; label: string }[]>()
  for (const card of cards) {
    const project = byProject ? card.linkedProject ?? '' : ''
    const events = groups.get(project) ?? []
    if (card.scheduledDay) events.push({ card, date: card.scheduledDay, label: 'Scheduled' })
    if (card.due) events.push({ card, date: card.due, label: 'Deadline' })
    if (card.goalDate) events.push({ card, date: card.goalDate, label: 'Goal date' })
    if (!card.scheduledDay && !card.due && !card.goalDate) events.push({ card, date: '', label: 'Undated' })
    groups.set(project, events)
  }
  return Array.from(groups, ([project, events]) => ({
    project, label: byProject ? projectName(events[0].card) : 'All projects',
    events: events.sort((a, b) => Number(!a.date) - Number(!b.date) || a.date.localeCompare(b.date)
      || (a.label === 'Scheduled' && b.label === 'Scheduled' ? compare(a.card, b.card, 'Scheduled') : a.label.localeCompare(b.label))
      || compare(a.card, b.card, 'Title')),
  })).sort((a, b) => collator.compare(a.label, b.label))
}
