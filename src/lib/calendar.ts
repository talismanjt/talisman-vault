import type { PlanningRecord } from '../../shared/contracts'
import { displayScheduleDay } from '../../shared/scheduling'
import { queueOccurrences } from '../../shared/recurrence'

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

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone
export function displayOccurrence(card: PlanningRecord, day: string, through = day) {
  if (!card.recurrence) return card
  const next = queueOccurrences(card, day, through, localZone)[0]?.occurrence
  return { ...card, scheduledDay: next?.scheduledDay, scheduledTime: next?.scheduledTime }
}
export function localDay(card: PlanningRecord) {
  return card.scheduledDay && displayScheduleDay(card.scheduledDay, card.scheduledTime, card.timeZone, localZone)
}
