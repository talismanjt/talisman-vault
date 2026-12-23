import type { PlanningDraft, PlanningRecord } from './contracts.js'
import { resolveWallTime, shiftDay } from './scheduling.js'
import { expandOccurrences } from './recurrence.js'

export interface PlanningDetails {
  version: 1
  nextAction?: string
  blocker?: string
  parentGoal?: string
  milestone?: boolean
  dependsOn?: string[]
  checklist?: { title: string; done: boolean }[]
  benefit?: string
  cost?: string
  urgency?: string
  tradeOff?: string
  remindBefore?: number
}

const invalid = () => new Error('Check the planner details or open this card in a compatible version.')
const uuid = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
const text = (s: unknown): s is string => typeof s === 'string' && s.length <= 500 && !/[\p{Cc}\p{Bidi_Control}]/u.test(s)

export function parseDetails(value: unknown, timed: boolean): PlanningDetails | undefined {
  if (value === undefined) return
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('version' in value) || value.version !== 1) throw invalid()
  const out: PlanningDetails = { version: 1 }
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue
    switch (key) {
      case 'version': break
      case 'nextAction': case 'blocker': case 'cost': case 'urgency': case 'benefit': case 'tradeOff':
        if (!text(item)) throw invalid()
        if (item.trim()) out[key] = item.trim()
        break
      case 'parentGoal':
        if (!uuid(item)) throw invalid()
        out.parentGoal = item
        break
      case 'milestone':
        if (typeof item !== 'boolean') throw invalid()
        if (item) out.milestone = true
        break
      case 'dependsOn':
        if (!Array.isArray(item) || item.length > 100 || !item.every(uuid) || new Set(item).size !== item.length) throw invalid()
        if (item.length) out.dependsOn = item
        break
      case 'checklist':
        if (!Array.isArray(item) || item.length > 100 || item.some(step => !step || !text(step.title) ||
          !step.title.trim() || typeof step.done !== 'boolean' || Object.keys(step).length !== 2)) throw invalid()
        if (item.length) out.checklist = item.map(({ title, done }) => ({ title: title.trim(), done }))
        break
      case 'remindBefore':
        if (!timed || typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 10080) throw invalid()
        out.remindBefore = item
        break
      default: throw invalid()
    }
  }
  return Object.keys(out).length > 1 ? out : undefined
}

const references = (details?: PlanningDetails) => [...(details?.dependsOn ?? []), ...(details?.parentGoal ? [details.parentGoal] : [])]

export function validateLinks(cards: readonly PlanningRecord[], draft: PlanningDraft, previous?: PlanningRecord) {
  const targets = references(draft.planningDetails)
  if (!targets.length) return []
  const index = new Map(cards.map(card => [card.id, card]))
  const old = new Set(references(previous?.planningDetails))
  for (const id of targets) {
    const target = index.get(id)
    if (!target && !old.has(id)) throw new Error('A linked card is missing. Refresh the planner.')
    if (id === draft.planningDetails?.parentGoal && id !== previous?.planningDetails?.parentGoal && target?.kind !== 'Goal') {
      throw new Error('Choose an existing goal.')
    }
  }
  const visited = new Set<string>()
  const checked: PlanningRecord[] = []
  while (targets.length) {
    const id = targets.pop()!
    if (id === previous?.id) throw new Error('This link would create a dependency cycle.')
    if (visited.has(id)) continue
    visited.add(id)
    const target = index.get(id)
    if (target) {
      checked.push(target)
      targets.push(...references(target.planningDetails))
    }
  }
  return checked
}

export function reminderAt(card: PlanningDraft) {
  if (card.recurrence) return
  const minutes = card.planningDetails?.remindBefore
  if (minutes === undefined || !card.scheduledDay || !card.scheduledTime || !card.timeZone || card.status === 'Done') return
  const times = resolveWallTime(card.scheduledDay, card.scheduledTime, card.timeZone)
  if (times.length === 1) return times[0] - minutes * 60_000
}

// Recompute on each local day change. Include enough time for a week of advance
// notice, zone offsets across the date line, and a month of missed repetitions.
export function remindersFor(card: PlanningRecord, today: string) {
  const lead = card.planningDetails?.remindBefore
  if (lead === undefined || !card.scheduledTime || card.status === 'Done') return []
  const workspace = card.path.split('/')[2]
  if (!card.recurrence) {
    const at = reminderAt(card)
    return at === undefined ? [] : [{ key: `${workspace}:${card.id}`, at }]
  }
  return expandOccurrences(card, shiftDay(today, -32), shiftDay(today, 9)).flatMap(item =>
    item.instant === undefined ? [] : [{ key: `${workspace}:${item.id}`, at: item.instant - lead * 60_000 }])
}

export function isQuiet(clock: string, start: string, end: string) {
  if (!start || !end || start === end) return false
  return start < end ? clock >= start && clock < end : clock >= start || clock < end
}
