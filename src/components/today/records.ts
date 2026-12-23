import { isMissedPlanningGoal, matchesPlanningPreset, type PlanningRecord } from '../../../shared/contracts'
import { markdownProse } from '../../../shared/markdown'
import { displayScheduleDay } from '../../../shared/scheduling'
import { queueOccurrences } from '../../../shared/recurrence'

// Planner dates are local calendar labels, not instants. Use UTC only for arithmetic
// and formatting so changing offsets (including DST) never moves a date by a day.
const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' })
const shortDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
export const dayLabel = (day: string) => longDate.format(new Date(day))
export const weekday = (day: string) => shortDay.format(new Date(day))

export function validDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

export function shiftDay(day: string, count: number) {
  const date = new Date(day)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone
export function displayOccurrence(card: PlanningRecord, day: string, through = day) {
  if (!card.recurrence) return card
  const next = queueOccurrences(card, day, through, localZone)[0]?.occurrence
  return { ...card, scheduledDay: next?.scheduledDay, scheduledTime: next?.scheduledTime }
}
export function localDay(card: PlanningRecord) {
  return card.scheduledDay && displayScheduleDay(card.scheduledDay, card.scheduledTime, card.timeZone, localZone)
}

export function cardDates(card: PlanningRecord) {
  return [card.goalDate && `Goal ${card.goalDate}`, card.scheduledDay && `Scheduled ${card.scheduledDay}`,
    card.scheduledTime && `${card.scheduledTime} ${card.timeZone}`,
    card.due && `Due ${card.due}`].filter(Boolean).join(' · ')
}

export function dailyPlan(records: PlanningRecord[], today: string) {
  const through = shiftDay(today, 31)
  const cards = records.map(card => displayOccurrence(card, today, through))
  const goals = cards.filter(card => matchesPlanningPreset({ ...card, scheduledDay: localDay(card) }, 'Today', today))
  const open = cards.filter(card => card.status !== 'Done')
  const missed = open.filter(card => isMissedPlanningGoal(card, today))
  const overdue = open.filter(card => card.due && card.due < today)
  const dueToday = open.filter(card => card.due === today)
  const upcoming = open.flatMap(card => {
    const day = [card.goalDate, localDay(card), card.due]
      .filter((value): value is string => !!value && value > today).sort()[0]
    return day ? [{ card, day }] : []
  }).sort((a, b) => a.day.localeCompare(b.day)).map(item => item.card)
  const priority = { High: 0, Medium: 1, '': 2, Low: 3 }
  const candidates = [...new Set([...goals.filter(card => card.status !== 'Done'), ...dueToday, ...overdue, ...missed])]
  const focus = candidates.sort((a, b) =>
    Number(a.status === 'Waiting') - Number(b.status === 'Waiting')
    || Number(!a.due || a.due > today) - Number(!b.due || b.due > today)
    || priority[a.priority] - priority[b.priority])[0]
  return { goals, missed, overdue, dueToday, upcoming, focus }
}

const pathTitle = (path: string) => (path.split('/').at(-1) ?? path).replace(/\.md$/i, '')

export function excerpt(body: string) {
  const firstParagraph = markdownProse(body.slice(0, 8_000))
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !/^(?:#|%%|[-*_]{3,}$|(?:- )?(?:tags?|links?|source|status)\s*::?)/i.test(line))
    .slice(0, 3)
    .join(' ')
    .replace(/!\[\[[^\]]*]]|!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[\[([^|\]]+)(?:\|([^\]]+))?]]/g, (_, target: string, label?: string) =>
      label ?? pathTitle(target.split('#')[0]))
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return firstParagraph.length > 152 ? `${firstParagraph.slice(0, 152).trimEnd()}…` : firstParagraph
}
