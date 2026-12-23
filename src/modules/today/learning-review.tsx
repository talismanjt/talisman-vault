import { ErrorMessage } from '@/components/shared/feedback'
import { ArrowLeft, ArrowRight, ChevronDown, ExternalLink, Eye, EyeOff, NotebookPen } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import type { ReviewCard, VaultSnapshot } from '../../../shared/contracts.js'
import {
  alternateAnswers, gradeReview, indexedPrompts, intervals, parseHistory, reviewKey, reviewQueue,
  type Grade, type ReviewEvent,
} from '../../../shared/learning.js'
import { calendarDay } from '@/hooks/use-calendar-day'
import { Button } from '@/components/ui/button'

type Props = { snapshot: VaultSnapshot; today: string; onOpenSource: (path: string) => void }

function loadHistory(key: string) {
  try {
    const raw = localStorage.getItem(key)
    const events = parseHistory(raw)
    return events && { raw, events }
  } catch {
    return null
  }
}

function ReviewPrompt({ card, prompts, heading, sources, onOpenSource, today, onGrade }: {
  card: ReviewCard
  prompts: ReadonlyMap<string, ReviewCard>
  heading: React.RefObject<HTMLHeadingElement | null>
  sources: ReadonlyMap<string, string>
  onOpenSource: Props['onOpenSource']
  today: string
  onGrade: (grade: Grade) => void
}) {
  const [revealed, setRevealed] = useState(false)
  const answerId = useId()
  const alternatives = useMemo(() => revealed ? alternateAnswers(card, prompts.values()) : [], [revealed, card, prompts])
  return <>
    <h3 className="human-question" ref={heading} tabIndex={-1}>{card.question}</h3>
    <div className="human-actions">
      <Button variant={revealed ? 'outline' : 'primary'} aria-controls={answerId} aria-expanded={revealed}
        onClick={() => setRevealed(!revealed)}>
        {revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        {revealed ? 'Hide answer' : 'Reveal answer'}
      </Button>
      <Button variant="ghost" onClick={() => onOpenSource(card.path)}>
        <ExternalLink aria-hidden="true" /> Open card in Obsidian
      </Button>
    </div>
    <div className="human-answer" id={answerId} hidden={!revealed}>
      {revealed && <>
        <h4>Answer</h4>
        <p>{card.answer}</p>
        <h4>Evidence</h4>
        {card.evidence.length ? <ul>
          {card.evidence.map(path => <li key={path}>
            {sources.has(path)
              ? <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(path)}>
                <ExternalLink aria-hidden="true" />
                <span>{sources.get(path)}<span className="sr-only"> (open in Obsidian)</span></span>
              </Button>
              : <span className="human-evidence-text">Not indexed · {path}</span>}
          </li>)}
        </ul> : <p className="muted">No evidence is listed on this card.</p>}
        {alternatives.length > 0 && <details className="human-related learning-records">
          <summary><ChevronDown size={15} aria-hidden="true" /> Same question, different answers · {alternatives.length}</summary>
          <ul>{alternatives.map(other => <li key={other.path}>
            <p>{other.answer}</p>
            <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(other.path)}>
              <ExternalLink aria-hidden="true" />{other.path}<span className="sr-only"> (open in Obsidian)</span>
            </Button>
          </li>)}</ul>
        </details>}
        <h4>How well did you remember?</h4>
        <p className="muted">Choose a grade to save the next review on this Mac.</p>
        <div className="learning-grades" role="group" aria-label="Grade and schedule next review">
          {(Object.keys(intervals) as Grade[]).map(grade => {
            const { next } = gradeReview(card.path, today, grade)
            return <Button key={grade} onClick={() => onGrade(grade)}>
              {grade}<span className="sr-only"> · Next review </span><time dateTime={next}>{next}</time>
            </Button>
          })}
        </div>
      </>}
    </div>
  </>
}

function ReviewHistory({ events, sources, onOpenSource }: {
  events: ReviewEvent[]; sources: ReadonlyMap<string, string>; onOpenSource: Props['onOpenSource']
}) {
  const [limit, setLimit] = useState(10)
  return <details className="human-related learning-records">
    <summary><ChevronDown size={15} aria-hidden="true" /> Review history · {events.length} completed</summary>
    <ol>{events.slice(-limit).reverse().map(({ path, day, grade, next }, index) =>
      <li key={events.length - index}>
        <div><time dateTime={day}>{day}</time> · <strong>{grade}</strong> · Next set for <time dateTime={next}>{next}</time></div>
        {sources.has(path)
          ? <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(path)}>
            <ExternalLink aria-hidden="true" />{sources.get(path)}<span className="sr-only"> (open in Obsidian)</span>
          </Button>
          : <span className="muted">Not indexed · {path}</span>}
      </li>)}</ol>
    {events.length > limit && <Button onClick={() => setLimit(limit + 10)}>Show older reviews</Button>}
  </details>
}

export function ReviewQueue({ snapshot, onOpenSource, today }: Props) {
  const key = reviewKey(snapshot.vaultId)
  const [saved, setSaved] = useState(() => loadHistory(key))
  const [selectedPath, setSelectedPath] = useState('')
  const [practiceMode, setPracticeMode] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const section = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const { brief, machineNotes, humanNotes } = snapshot
  const sources = useMemo(() => new Map([...humanNotes, ...machineNotes ?? []].map(note => [note.path, note.title])),
    [humanNotes, machineNotes])
  const prompts = useMemo(() => indexedPrompts({ brief, machineNotes }), [brief, machineNotes])
  const { due, practice, scheduled, unavailable } = useMemo(() => reviewQueue(prompts, saved?.events ?? [], today),
    [prompts, saved, today])
  const practicing = !due.length || (practiceMode && !!practice.length)
  const cards = practicing ? practice : due
  const index = Math.max(0, cards.findIndex(item => item.card.path === selectedPath))
  const item = cards[index]
  const card = item?.card
  const unreadable = brief?.reviews.filter(note => !prompts.has(note.path)).length ?? 0

  function focusPrompt() {
    requestAnimationFrame(() => (heading.current ?? section.current)?.focus())
  }

  function select(path: string, practice: boolean) {
    setSelectedPath(path)
    setPracticeMode(practice)
    setFeedback('')
    setError('')
    focusPrompt()
  }

  function grade(value: Grade) {
    if (!saved || !card) return
    setFeedback('')
    if (today !== calendarDay()) {
      setError('The day changed. Check the updated dates before grading again.')
      return
    }
    try {
      if (localStorage.getItem(key) !== saved.raw) {
        setSaved(loadHistory(key))
        setError('Review history changed. No grade saved. Check the queue and try again.')
        return
      }
      const event = gradeReview(card.path, today, value)
      const events = [...saved.events, event]
      const raw = JSON.stringify(events)
      localStorage.setItem(key, raw)
      setSaved({ events, raw })
      setError('')
      setFeedback(`${value} saved · Next review ${event.next}`)
      setSelectedPath(cards[index + 1]?.card.path ?? '')
      setPracticeMode(practicing && cards.length > 1)
      focusPrompt()
    } catch {
      setError('Grade not saved. Check local storage and try again.')
    }
  }

  return <section className="human-review human-surface" aria-labelledby={headingId}>
    <div className="human-section-heading">
      <h2 id={headingId} tabIndex={-1} ref={section}><NotebookPen aria-hidden="true" /> Review due</h2>
      {saved && <div className="human-actions">
        {due.length ? <Button variant="ghost" aria-pressed={!practicing} onClick={() => select('', false)}>
          {due.length} due <ArrowRight aria-hidden="true" />
        </Button> : <span className="muted">0 due</span>}
        {!!practice.length && <Button variant="ghost" aria-pressed={practicing} onClick={() => select('', true)}>
          Practice · {practice.length}
        </Button>}
      </div>}
    </div>
    {brief?.date !== today && <p className="human-review-intro">{brief
      ? `Latest brief: ${brief.date}. This is not today’s list.`
      : 'No daily brief is available for review.'} Only dated cards and local schedules count as due.</p>}
    {unreadable > 0 && <p className="muted">{unreadable} {unreadable === 1 ? 'card' : 'cards'} in the {brief?.date} brief
      {' '}without a readable prompt and answer. Not counted.</p>}
    {!saved ? <>
      <ErrorMessage>Local review history is unreadable. Scheduling is paused to protect existing grades.</ErrorMessage>
      <Button onClick={() => setSaved(loadHistory(key))}>Retry history</Button>
    </> : <>
      <p role="status" className="learning-feedback">{feedback}</p>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {card ? <>
        <p className="human-review-intro">{item.date
          ? <>{item.date < today ? 'Overdue' : 'Due'} <time dateTime={item.date}>{item.date}</time> · {item.origin}</>
          : 'Practice only · No confirmed due date.'}</p>
        <ReviewPrompt key={JSON.stringify([card.path, card.question, card.answer, card.evidence])}
          card={card} prompts={prompts} heading={heading} sources={sources} today={today} onOpenSource={onOpenSource} onGrade={grade} />
        <div className="human-review-footer">
          <div className="human-review-meta mono">
            <span>Card {index + 1} of {cards.length}</span>
            {card.briefDate && <span>Listed in brief <time dateTime={card.briefDate}>{card.briefDate}</time></span>}
            {card.cardDue && card.cardDue !== item.date && <span>Card says due {card.cardDue} · Local date used</span>}
          </div>
          {cards.length > 1 && <div className="human-actions" aria-label="Browse review cards" role="group">
            <Button size="icon" aria-label="Previous card" disabled={!index}
              onClick={() => select(cards[index - 1].card.path, practicing)}><ArrowLeft aria-hidden="true" /></Button>
            <Button size="icon" aria-label="Next card" disabled={index === cards.length - 1}
              onClick={() => select(cards[index + 1].card.path, practicing)}><ArrowRight aria-hidden="true" /></Button>
          </div>}
        </div>
      </> : <p className="muted">{scheduled.length ? 'No indexed cards due today.' : 'No readable review prompts in this scan.'}</p>}
      {!!scheduled.length && <details className="human-related learning-records">
        <summary><ChevronDown size={15} aria-hidden="true" /> Next review {scheduled[0].date} · {scheduled.length} scheduled</summary>
        <ul>{scheduled.map(({ card, origin, date }) => <li key={card.path}>
          <div><time dateTime={date}>{date}</time> · {origin}</div>
          <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(card.path)}>
            <ExternalLink aria-hidden="true" />{card.question}<span className="sr-only"> (open in Obsidian)</span>
          </Button>
          {card.briefDate && <p className="muted">Listed in brief {card.briefDate} · Using {origin?.toLowerCase()}</p>}
          {card.cardDue && card.cardDue !== date && <p className="muted">Card says due {card.cardDue} · Local date used</p>}
        </li>)}</ul>
      </details>}
      {!!unavailable.length && <details className="human-related learning-records">
        <summary><ChevronDown size={15} aria-hidden="true" /> Unavailable prompts · {unavailable.length} not counted</summary>
        <ul>{unavailable.map(event => <li key={event.path}>Due {event.next} · {event.path}</li>)}</ul>
      </details>}
      {saved.events.length > 0 && <ReviewHistory events={saved.events} sources={sources} onOpenSource={onOpenSource} />}
    </>}
  </section>
}
