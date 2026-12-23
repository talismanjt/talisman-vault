import type { PlanningRecord } from './contracts.js'
import { displayScheduleDay, resolveWallTime, scheduleDays, shiftDay, shiftMonth } from './scheduling.js'

/** Derived calendar rows must always be mapped back to their source before editing. */
export function scheduledOccurrences(records: readonly PlanningRecord[], dates: string[], zone: string) {
  const series = new Map<string, PlanningRecord>()
  const from = shiftDay(dates[0], -3)
  const through = shiftDay(dates.at(-1)!, 2)
  const expanded = records.flatMap(card => {
    if (!card.recurrence) return [card]
    return expandOccurrences(card, from < '0001-01-01' ? '0001-01-01' : from,
      through > '9998-12-31' ? '9998-12-31' : through).map(item => {
      series.set(item.id, card)
      return { ...card, id: item.id, scheduledDay: item.scheduledDay }
    })
  })
  return { ...scheduleDays(expanded, dates, zone), series }
}

/** Weekdays use the calendar's UTC convention: Sunday = 0, Monday = 1. */
export type Pattern = { frequency: 'daily' | 'weekly' | 'monthly' } | { frequency: 'weekdays'; weekdays: number[] }
export type Exception =
  | { day: string; type: 'skip' }
  | { day: string; type: 'complete'; completedOn: string }
  | { day: string; type: 'move'; to: string }

export type Recurrence = Pattern & {
  mode: 'scheduled' | 'completion'
  until?: string
  changes?: (Pattern & { from: string })[]
  exceptions?: Exception[]
}

export interface Occurrence {
  id: string
  originalDay: string
  scheduledDay: string
  scheduledTime?: string
  timeZone?: string
  instant?: number
  invalidTime: boolean
}

function check(ok: unknown, message = 'Check the repeat settings.'): asserts ok {
  if (!ok) throw new Error(message)
}

function fields(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value))
    && Object.keys(value).every(key => allowed.includes(key)))
}

function date(day: unknown): string {
  check(typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '0001-01-01' && day <= '9998-12-31'
    && new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day, 'Check the repeat date.')
  return day
}

function pattern({ frequency, weekdays }: Record<string, unknown>): Pattern {
  if (frequency === 'weekdays') {
    check(Array.isArray(weekdays) && weekdays.length > 0 && weekdays.length <= 7 &&
      Array.from(weekdays).every(n => Number.isInteger(n) && n >= 0 && n <= 6)
      && new Set(weekdays).size === weekdays.length, 'Select one or more distinct weekdays.')
    return { frequency, weekdays: [...weekdays].sort() }
  }
  check(weekdays === undefined && (frequency === 'daily' || frequency === 'weekly' || frequency === 'monthly'))
  return { frequency }
}

function exception(value: unknown): Exception {
  fields(value, ['day', 'type', 'to', 'completedOn'])
  const day = date(value.day)
  if (value.type === 'move') {
    check(!('completedOn' in value))
    return { day, type: 'move', to: date(value.to) }
  }
  check(!('to' in value))
  if (value.type === 'complete') return { day, type: 'complete', completedOn: date(value.completedOn) }
  check(value.type === 'skip' && !('completedOn' in value))
  return { day, type: 'skip' }
}

/** Reconstruct from plain data; never accept multiple dispositions for the same occurrence. */
export function parseRecurrence(input: unknown): Recurrence {
  fields(input, ['frequency', 'weekdays', 'mode', 'until', 'changes', 'exceptions'])
  const { mode = 'scheduled', until, changes, exceptions } = input
  check(mode === 'scheduled' || mode === 'completion')
  const rule: Recurrence = { ...pattern(input), mode }
  if (until !== undefined) rule.until = date(until)
  if (changes !== undefined) {
    check(Array.isArray(changes) && changes.length <= 128, 'Use at most 128 repeat pattern changes.')
    rule.changes = Array.from(changes, change => {
      fields(change, ['from', 'frequency', 'weekdays'])
      return { from: date(change.from), ...pattern(change) }
    }).sort((a, b) => a.from.localeCompare(b.from))
    check(new Set(rule.changes.map(change => change.from)).size === changes.length)
  }
  if (exceptions !== undefined) {
    check(Array.isArray(exceptions) && exceptions.length <= 2048, 'Repeat history is full. Start a new series.')
    rule.exceptions = Array.from(exceptions, exception).sort((a, b) => a.day.localeCompare(b.day))
    check(new Set(rule.exceptions.map(item => item.day)).size === exceptions.length)
  }
  return rule
}

export function setException(rule: Recurrence, item: Exception): Recurrence {
  const others = rule.exceptions?.filter(entry => entry.day !== item.day) ?? []
  return parseRecurrence({ ...rule, exceptions: [...others, item] })
}

/** Replace a suffix or the full pattern, never the completion/skip history. */
export function editPattern(rule: Recurrence, next: Pattern, from?: string): Recurrence {
  const exceptions = rule.exceptions?.filter(item => item.type !== 'move' || (from && item.day < from))
  const cadence = pattern(next)
  if (from === undefined) return parseRecurrence({ ...cadence, mode: rule.mode, until: rule.until, exceptions })
  const earlier = rule.changes?.filter(change => change.from < from) ?? []
  return parseRecurrence({ ...rule, exceptions, changes: [...earlier, { ...cadence, from }] })
}

export function patternAt(rule: Recurrence, day: string): Pattern {
  return rule.changes?.findLast(change => change.from <= day) ?? rule
}

function weekday(day: string) {
  return new Date(`${day}T00:00Z`).getUTCDay()
}

function matches(rule: Recurrence, start: string, day: string) {
  if (day < start || (rule.until && day > rule.until)) return false
  const change = rule.changes?.findLast(change => change.from <= day && change.from >= start)
  const anchor = change?.from ?? start
  const active = change ?? rule
  switch (active.frequency) {
    case 'daily': return true
    case 'weekdays': return active.weekdays.includes(weekday(day))
    case 'weekly': return weekday(day) === weekday(anchor)
    case 'monthly':
      // Clamp February independently, so a January 31 series returns to March 31.
      return day === shiftMonth(anchor, (Number(day.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12
        + Number(day.slice(5, 7)) - Number(anchor.slice(5, 7)))
  }
}

/** A completion-based series has only one open date. Jump to its last decision,
 * not through every calendar day since the card was created. */
function nextOpenDay(rule: Recurrence, start: string) {
  const last = rule.exceptions?.findLast(item => item.day >= start && item.type !== 'move')
  const anchor = last?.type === 'complete' ? last.completedOn : last?.day ?? start
  // Early completion shifts the cadence too, but never reuses an already
  // resolved ID or moves the series backwards.
  const floor = last && last.day > anchor ? last.day : anchor
  const active = rule.changes?.findLast(change => change.from >= start && change.from <= floor) ?? rule
  const relative = { ...active, mode: rule.mode, until: rule.until, changes: rule.changes?.filter(c => c.from > floor) }
  for (let offset = last ? 1 : 0; offset <= 31; offset++) {
    const day = shiftDay(floor, offset)
    if (day > '9998-12-31' || (rule.until && day > rule.until)) break
    if (matches(relative, anchor, day)) return day
  }
}

/** Inclusive civil dates in the card's zone. Bounded to 366 days plus explicit
 * moves into the window. Gaps and folds remain actionable but have no instant. */
export function expandOccurrences(card: PlanningRecord, from: string, through: string): Occurrence[] {
  const { recurrence: rule, scheduledDay: start, scheduledTime, timeZone } = card
  if (!rule || !start || card.status === 'Done') return []
  const span = (Date.parse(date(through)) - Date.parse(date(from))) / 86_400_000
  check(span >= 0 && span < 366, 'Choose a repeat window of 1–366 days.')
  const result: Occurrence[] = []
  function add(originalDay: string, scheduledDay: string) {
    if (scheduledDay < from || scheduledDay > through) return
    const times = scheduledTime ? resolveWallTime(scheduledDay, scheduledTime, timeZone ?? '') : []
    result.push({
      id: `${card.id}:${originalDay}`, originalDay, scheduledDay, scheduledTime, timeZone,
      instant: times.length === 1 ? times[0] : undefined,
      invalidTime: !!scheduledTime && times.length !== 1,
    })
  }
  if (rule.mode === 'completion') {
    const day = nextOpenDay(rule, start)
    if (day) {
      const item = rule.exceptions?.find(entry => entry.day === day)
      if (!item || item.type === 'move') add(day, item?.to ?? day)
    }
    return result
  }
  const handled = new Set<string>()
  for (const item of rule.exceptions ?? []) {
    handled.add(item.day)
    if (item.type === 'move' && item.to >= from && item.to <= through && matches(rule, start, item.day)) {
      add(item.day, item.to)
    }
  }
  for (let offset = 0; offset <= span; offset++) {
    const day = shiftDay(from, offset)
    if (!handled.has(day) && matches(rule, start, day)) add(day, day)
  }
  return result.sort((a, b) => a.scheduledDay.localeCompare(b.scheduledDay) || a.id.localeCompare(b.id))
}

/** Slice at the viewer's midnight, not the card's. Pad for offsets on
 * opposite sides of the date line. All-day and invalid times float. */
export function queueOccurrences<T extends PlanningRecord>(card: T, from: string, through: string, zone: string) {
  const padding = card.scheduledTime && card.timeZone !== zone ? 2 : 0
  const begin = shiftDay(date(from), -padding)
  const end = shiftDay(date(through), padding)
  return expandOccurrences(card, begin < '0001-01-01' ? '0001-01-01' : begin, end > '9998-12-31' ? '9998-12-31' : end)
    .flatMap(occurrence => {
      const localDay = occurrence.instant === undefined ? occurrence.scheduledDay :
        displayScheduleDay(occurrence.scheduledDay, occurrence.scheduledTime, occurrence.timeZone, zone)
      return localDay >= from && localDay <= through ? [{ card, occurrence, localDay }] : []
    })
}
