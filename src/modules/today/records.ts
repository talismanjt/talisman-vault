import { isMissedPlanningGoal, matchesPlanningPreset, type PlanningRecord } from '../../../shared/contracts'
import { markdownProse } from '../../../shared/markdown'
import { shiftDay } from '../../../shared/scheduling'
import { displayOccurrence, localDay } from '@/lib/calendar'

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

/** Keep the one-action view free of navigation links and completed steps. */
export function nextStep(body: string) {
  for (const raw of markdownProse(body.slice(0, 8_000)).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^(?:[-+*]\s+\[x\]|Updated:|Checkout:)/i.test(line) ||
        !line.replace(/\[\[[^\]]+]]/g, '').replace(/[·|•\s]/g, '')) continue
    const text = excerpt(line.replace(/^(?:[-+*]\s+(?:\[ \]\s+)?|\d+[.)]\s+)/, ''))
    if (text) return text
  }
  return ''
}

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
