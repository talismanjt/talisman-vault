import type { PlanningRecord } from './contracts.js'

const minute = 60_000
const day = 1440 * minute
const formatters = new Map<string, Intl.DateTimeFormat>()

// Civil dates are not instants. Calendar arithmetic must not skip a date or
// repeat it when a machine changes offset overnight.
export function shiftDay(date: string, count: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + count * day).toISOString().slice(0, 10)
}

export function shiftMonth(date: string, count: number) {
  const first = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  first.setUTCMonth(first.getUTCMonth() + count + 1, 0)
  first.setUTCDate(Math.min(first.getUTCDate(), Number(date.slice(-2))))
  return first.toISOString().slice(0, 10)
}

export function calendarDays(date: string, month: boolean) {
  const anchor = month ? `${date.slice(0, 7)}-01` : date
  const offset = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7
  const length = month ? Math.ceil((offset + Number(shiftDay(shiftMonth(anchor, 1), -1).slice(-2))) / 7) * 7 : 7
  return Array.from({ length }, (_, index) => shiftDay(anchor, index - offset))
}

function formatter(timeZone: string) {
  let format = formatters.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    if (formatters.size >= 64) formatters.clear()
    formatters.set(timeZone, format)
  }
  return format
}

function wallClock(instant: number, format: Intl.DateTimeFormat) {
  const parts = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]))
  const date = `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`
  return {
    date, minutes: Number(parts.hour) * 60 + Number(parts.minute),
    stamp: Date.parse(`${date}T${parts.hour}:${parts.minute}:${parts.second}Z`),
  }
}

/** All matching UTC instants (ms). Reject holes and folds unless exactly one matches. */
export function resolveWallTime(date: string, time: string, timeZone: string): number[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    || typeof timeZone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+./-]{0,99}$/.test(timeZone)) return []
  const stamp = Date.parse(`${date}T${time}:00Z`)
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) return []
  try {
    const format = formatter(timeZone)
    // Sample the offsets on both sides of a transition, then require an
    // exact round trip. A transition need not be a whole hour (Lord Howe).
    const offsets = new Set([stamp - day, stamp, stamp + day].map(sample => wallClock(sample, format).stamp - sample))
    return Array.from(offsets, offset => stamp - offset)
      .filter(candidate => wallClock(candidate, format).stamp === stamp).sort((a, b) => a - b)
  } catch {
    return []
  }
}

export function clockLabel(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export function displayScheduleDay(date: string, time: string | undefined, timeZone: string | undefined, zone: string) {
  if (!time || !timeZone || timeZone === zone) return date
  const [instant] = resolveWallTime(date, time, timeZone)
  return instant === undefined ? date : wallClock(instant, formatter(zone)).date
}

export interface ScheduleBlock {
  card: PlanningRecord
  start: number
  end: number
  conflict: boolean
  continued: boolean
}

export interface ScheduleDay {
  blocks: ScheduleBlock[]
  allDay: PlanningRecord[]
  minutes: number
  unknown: number
}

// Binary search actual elapsed minutes rather than assuming midnight exists,
// or that a local day is 24 hours long.
function minutesOnDate(start: number, duration: number, date: string, format: Intl.DateTimeFormat) {
  let low = 1
  let high = duration
  if (wallClock(start + (high - 1) * minute, format).date === date) return high
  while (low < high) {
    const mid = Math.floor((high + low) / 2)
    if (wallClock(start + mid * minute, format).date === date) low = mid + 1
    else high = mid
  }
  return low
}

/** Days float; timed cards project into the viewer's zone. Only open,
 * estimated work consumes capacity. Deadlines are intentionally not read. */
export function scheduleDays(records: readonly PlanningRecord[], dates: readonly string[], zone: string) {
  const days = new Map<string, ScheduleDay>(dates.map(date => [date, { blocks: [], allDay: [], minutes: 0, unknown: 0 }]))
  const invalid: PlanningRecord[] = []
  if (!dates.length) return { days, invalid }
  const format = formatter(zone)
  const first = shiftDay(dates[0], -3)
  const last = shiftDay(dates[dates.length - 1], 2)
  const ranges: { start: number; end: number; block: ScheduleBlock }[] = []
  for (const card of records) {
    const { scheduledDay, scheduledTime, estimateMinutes, timeZone } = card
    if (!scheduledDay || scheduledDay < first || scheduledDay > last) continue
    if (estimateMinutes !== undefined && (!Number.isInteger(estimateMinutes) || estimateMinutes < 1 || estimateMinutes > 1440)) {
      if (days.has(scheduledDay)) invalid.push(card)
      continue
    }
    const open = card.status !== 'Done'
    if (!scheduledTime) {
      const target = days.get(scheduledDay)
      if (!target) continue
      target.allDay.push(card)
      if (open) {
        target.minutes += estimateMinutes ?? 0
        if (!estimateMinutes) target.unknown++
      }
      continue
    }
    const instants = resolveWallTime(scheduledDay, scheduledTime, timeZone ?? '')
    if (instants.length !== 1) {
      if (days.has(scheduledDay)) invalid.push(card)
      continue
    }
    let start = instants[0]
    // A start without an estimate is a marker, never invented work.
    let remaining = estimateMinutes ?? 1
    while (remaining > 0) {
      const local = wallClock(start, format)
      const length = minutesOnDate(start, remaining, local.date, format)
      const end = start + length * minute
      const target = days.get(local.date)
      if (target) {
        const finish = wallClock(end, format)
        const block = {
          card, start: local.minutes, end: finish.date === local.date ? finish.minutes : 1440,
          continued: start !== instants[0], conflict: false,
        }
        target.blocks.push(block)
        if (open && estimateMinutes) {
          target.minutes += length
          ranges.push({ start, end, block })
        } else if (open) target.unknown++
      }
      remaining -= length
      start = end
    }
  }
  // The longest still-running interval overlaps every new start before
  // its end. Mark both sides without comparing every pair in a busy week.
  let active: typeof ranges[number] | undefined
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    if (active && range.start < active.end) active.block.conflict = range.block.conflict = true
    if (!active || range.end > active.end) active = range
  }
  for (const value of days.values()) value.blocks.sort((a, b) => a.start - b.start)
  return { days, invalid }
}
