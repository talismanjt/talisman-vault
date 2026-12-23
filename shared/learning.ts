import type { ReviewCard, VaultNote, VaultSnapshot } from './contracts.js'
import { markdownProse } from './markdown.js'
import { shiftDay } from './scheduling.js'

const cardRoot = '01 Machine/Projects/Machine Intelligence/Cards/'
export const intervals = { Again: 1, Hard: 3, Good: 7, Easy: 14 } as const
export type Grade = keyof typeof intervals
export type ReviewEvent = { path: string; day: string; grade: Grade; next: string }
export const reviewKey = (vaultId: string) => `talisman-vault.reviews.v1:${vaultId}`

function isDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function isCardPath(path: unknown): path is string {
  return typeof path === 'string' && path.startsWith(cardRoot) && /\.md$/i.test(path)
    && !/\/Index\.md$/i.test(path) && !/[\\:\p{Cc}\p{Bidi_Control}]/u.test(path)
    && !path.split('/').some(part => !part || part.startsWith('.'))
}

export function gradeReview(path: string, day: string, grade: Grade): ReviewEvent {
  return { path, day, grade, next: shiftDay(day, intervals[grade]) }
}

/** Fail closed on malformed storage: never silently replace somebody's history. */
export function parseHistory(raw: string | null): ReviewEvent[] | null {
  if (raw === null) return []
  try {
    const events: unknown = JSON.parse(raw)
    if (!Array.isArray(events)) return null
    const history: ReviewEvent[] = []
    for (const event of events) {
      if (!event || !isCardPath(event.path) || !isDay(event.day) || !isDay(event.next)
        || typeof event.grade !== 'string' || !Object.hasOwn(intervals, event.grade)) return null
      const record = gradeReview(event.path, event.day, event.grade)
      if (record.next !== event.next) return null
      history.push(record)
    }
    return history
  } catch {
    return null
  }
}

/** Same generated callout as the brief scanner. Never infer an answer from ordinary prose. */
export function reviewCard({ path, title, body }: VaultNote): ReviewCard | null {
  if (!isCardPath(path) || !title.trim()) return null
  const lines = markdownProse(body).split(/\r?\n/)
  const start = lines.findIndex(line => /^>\s*\[!question\][+-]?\s+Reveal answer\s*$/i.test(line))
  if (start < 0) return null
  const quoted = []
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('>')) break
    quoted.push(line.replace(/^> ?/, ''))
  }
  const answer = quoted.join('\n').trim()
  if (!answer) return null
  const source = lines.map(line => /(?:^| · )Source:\s+(.+)$/.exec(line)?.[1]).find(Boolean) ?? ''
  // Generated cards link to whole notes; a literal # can be part of the filename.
  const evidence = [...new Set([...source.matchAll(/\[\[((?:00 Human|01 Machine)\/[^|\]]+)(?:\|[^\]]+)?\]\]/g)]
    .map(match => match[1].trim())
    .filter(target => !target.split('/').some(segment => !segment || segment === '.' || segment === '..'))
    .map(target => target.endsWith('.md') ? target : `${target}.md`))]
  return { path, question: title, answer, evidence }
}

type Prompt = ReviewCard & { briefDate?: string; cardDue?: string }
export function indexedPrompts({ brief, machineNotes }: Pick<VaultSnapshot, 'brief' | 'machineNotes'>) {
  const listed = new Set(brief?.reviews.map(note => note.path))
  const prompts = new Map<string, Prompt>()
  for (const note of machineNotes ?? brief?.reviews ?? []) {
    const card = reviewCard(note)
    if (!card) continue
    const due = note.properties?.due
    prompts.set(note.path, {
      ...card,
      briefDate: listed.has(note.path) ? brief?.date : undefined,
      cardDue: isDay(due) ? due : undefined,
    })
  }
  return prompts
}

/** A different answer merits comparison, not a claim that the sources contradict one another. */
export function alternateAnswers(card: ReviewCard, prompts: Iterable<ReviewCard>) {
  const normalize = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim()
  const question = normalize(card.question)
  const answer = normalize(card.answer)
  return Array.from(prompts).filter(other => other.path !== card.path
    && normalize(other.question) === question && normalize(other.answer) !== answer)
}

type QueueItem = { card: Prompt; date?: string; origin?: 'Local schedule' | 'Card' | 'Today’s brief' }

/** A brief lists work for that day, not a durable due date. Only grades create local history. */
export function reviewQueue(prompts: Map<string, Prompt>, history: ReviewEvent[], today: string) {
  const latest = new Map(history.map(event => [event.path, event]))
  const due: QueueItem[] = []
  const practice: QueueItem[] = []
  const scheduled: QueueItem[] = []
  for (const card of prompts.values()) {
    const local = latest.get(card.path)
    const date = local?.next ?? card.cardDue ?? (card.briefDate === today ? today : undefined)
    if (date) {
      const origin = local ? 'Local schedule' : card.cardDue ? 'Card' : 'Today’s brief'
      const group = date <= today ? due : scheduled
      group.push({ card, date, origin })
    } else {
      practice.push({ card })
    }
  }
  const byDate = (a: QueueItem, b: QueueItem) => a.date!.localeCompare(b.date!)
  due.sort(byDate)
  scheduled.sort(byDate)
  practice.sort((a, b) => Number(!!b.card.briefDate) - Number(!!a.card.briefDate))
  const unavailable = [...latest.values()].filter(event => !prompts.has(event.path))
  return { due, practice, scheduled, unavailable }
}
