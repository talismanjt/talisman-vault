import {
  ArrowLeft, ArrowRight, ChevronDown, Clapperboard, ExternalLink, Eye, EyeOff,
  FileText, FolderOpen, ListTodo, Network, NotebookPen,
} from 'lucide-react'
import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { VaultNote, VaultSnapshot } from '../../shared/contracts.js'
import { markdownProse } from '../../shared/markdown.js'
import { Button } from './ui/button'
import keeper from '../assets/vault-keeper.svg'
import { HumanTodayMedia } from './human-today-media'
import { BookCover, ReadingShelf } from './reading-shelf'
import { useCalendarDay } from '../hooks/use-calendar-day'
import { useOnline } from '../hooks/use-online'
import { parsePins, pinKey, starterTopics, subscribePins } from '../lib/tidbit-pins'
import './human-dashboard.css'

interface HumanDashboardProps {
  onReadNote: (path: string) => void
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
  onShowLibrary: () => void
  onShowGraph: () => void
  onShowPlanner: () => void
  onShowVideos: (id?: string, day?: string) => void
}

type OpenSource = HumanDashboardProps['onOpenSource']
type Review = VaultSnapshot['reviews'][number]
type Topic = { note: VaultNote; sources: VaultNote[] }

const pathTitle = (path: string) => (path.split('/').at(-1) ?? path).replace(/\.md$/i, '')
const topicFolder = '00 Human/3 - Tags/Topics/'
const tagsFolder = '00 Human/3 - Tags/'
const mainFolder = '00 Human/6 - Main Notes/'

function excerpt(body: string) {
  const firstParagraph = markdownProse(body)
    .slice(0, 8_000)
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

function organizeNotes(notes: VaultNote[]) {
  const references = new Map<string, VaultNote | null>()
  const topics = new Map<string, Topic>()
  const readingNotes = notes.filter(note => !note.path.startsWith(tagsFolder))

  for (const note of notes) {
    const segments = note.path.toLowerCase().replace(/\.md$/i, '').split('/')
    for (let index = 0; index < segments.length; index++) {
      const suffix = segments.slice(index).join('/')
      references.set(suffix, references.has(suffix) ? null : note)
    }
    if (note.path.startsWith(topicFolder)) topics.set(note.path, { note, sources: [] })
  }

  for (const note of readingNotes) {
    const linked = new Set<Topic>()
    for (const [, link] of note.body.matchAll(/(?<!!)\[\[([^|\]#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?]]/g)) {
      const target = references.get(link.trim().replace(/\.md$/i, '').toLowerCase())
      const topic = target ? topics.get(target.path) : undefined
      if (topic) linked.add(topic)
    }
    for (const topic of linked) topic.sources.push(note)
  }

  const mostLinked = [...topics.values()]
    .filter(topic => topic.sources.length > 0)
    .sort((a, b) => b.sources.length - a.sources.length || a.note.title.localeCompare(b.note.title))
    .slice(0, 3)

  // Prefer written notes to source material, without implying reading history.
  const suggested = (pool: VaultNote[]) => pool.find(note => note.path.startsWith(mainFolder) && excerpt(note.body))
    ?? pool.find(note => excerpt(note.body))
    ?? pool[0]

  const featured = suggested(readingNotes) ?? notes[0]
  const shown = new Set(featured ? [featured.path] : [])
  const topicCards = mostLinked.map((topic) => {
    const preview = suggested(topic.sources.filter(note => !shown.has(note.path))) ?? topic.sources[0]
    shown.add(preview.path)
    return { ...topic, preview }
  })
  const alternatives = readingNotes.filter(note => !shown.has(note.path)).slice(0, 3)

  return { featured, topicCards, alternatives }
}

function NotePreview({ note, onOpenSource }: { note: VaultNote; onOpenSource: OpenSource }) {
  const preview = excerpt(note.body)
  return (
    <div className="human-note-preview">
      <Button variant="ghost" className="human-note-link" onClick={() => onOpenSource(note.path)}>
        <FileText aria-hidden="true" />
        <span>{note.title}<span className="sr-only"> (open in Obsidian)</span></span>
        <ExternalLink aria-hidden="true" />
      </Button>
      {preview && <p>{preview}</p>}
    </div>
  )
}

function ReviewPrompt({ card, heading, sources, onOpenSource }: {
  card: Review
  heading: React.RefObject<HTMLHeadingElement | null>
  sources: ReadonlyMap<string, string>
  onOpenSource: OpenSource
}) {
  const [revealed, setRevealed] = useState(false)
  const answerId = useId()
  const evidence = [...new Set(card.evidence.filter(item => item.trim()))]

  return (
    <>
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
        <h4>Answer</h4>
        <p>{card.answer}</p>
        <h4>Evidence</h4>
        {evidence.length > 0 ? (
          <ul>
            {evidence.map(item => sources.has(item) ? (
              <li key={item}>
                <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(item)}>
                  <ExternalLink aria-hidden="true" />
                  <span>{sources.get(item)}<span className="sr-only"> (open in Obsidian)</span></span>
                </Button>
              </li>
            ) : <li key={item}><span className="human-evidence-text">{item}</span></li>)}
          </ul>
        ) : <p className="muted">No evidence is listed on this card.</p>}
      </div>
    </>
  )
}

function ReviewQueue({ snapshot, onOpenSource }: Pick<HumanDashboardProps, 'snapshot' | 'onOpenSource'>) {
  const [selectedPath, setSelectedPath] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const cards = snapshot.reviews
  const index = Math.max(0, cards.findIndex(card => card.path === selectedPath))
  const card = cards[index]
  const brief = snapshot.brief
  const fromBrief = brief && card && brief.reviews.some(note => note.path === card.path)
  const sources = useMemo(() => {
    const known = [
      ...snapshot.humanNotes, ...snapshot.tasks, ...snapshot.workflows,
      ...(snapshot.brief ? [snapshot.brief, ...snapshot.brief.reviews, ...snapshot.brief.connections] : []),
    ]
    return new Map(known.map(note => [note.path, note.title]))
  }, [snapshot])

  function move(offset: number) {
    const next = cards[index + offset]
    if (!next) return
    setSelectedPath(next.path)
    requestAnimationFrame(() => heading.current?.focus())
  }

  return (
    <section className="human-review human-surface" aria-labelledby={headingId}>
      <div className="human-section-heading">
        <h2 id={headingId}><NotebookPen aria-hidden="true" /> Review due</h2>
        <span className="human-count mono">{cards.length} due</span>
      </div>
      {card ? (
        <>
          <p className="human-review-intro">Try to recall the answer before revealing it.</p>
          <ReviewPrompt key={card.path} card={card} heading={heading} sources={sources} onOpenSource={onOpenSource} />
          <div className="human-review-footer">
            <div className="human-review-meta mono">
              <span>Card {index + 1} of {cards.length}</span>
              {fromBrief && <span>Listed in brief <time dateTime={brief.date}>{brief.date}</time></span>}
            </div>
            {cards.length > 1 && (
              <div className="human-actions" aria-label="Browse review cards" role="group">
                <Button variant="outline" size="icon" aria-label="Previous card"
                  disabled={index === 0} onClick={() => move(-1)}><ArrowLeft aria-hidden="true" /></Button>
                <Button variant="outline" size="icon" aria-label="Next card"
                  disabled={index === cards.length - 1} onClick={() => move(1)}><ArrowRight aria-hidden="true" /></Button>
              </div>
            )}
          </div>
        </>
      ) : <p className="muted">No due cards were found in this scan.</p>}
    </section>
  )
}

function TopicCard({ topic, preview, onOpenSource }: { topic: Topic; preview: VaultNote; onOpenSource: OpenSource }) {
  const remaining = topic.sources.filter(note => note.path !== preview.path).slice(0, 5)
  return (
    <article className="human-surface human-topic">
      <div className="human-topic-heading">
        <h3>{topic.note.title}</h3>
        <span className="human-topic-count mono">
          {topic.sources.length} linked {topic.sources.length === 1 ? 'note' : 'notes'}
        </span>
      </div>
      <NotePreview note={preview} onOpenSource={onOpenSource} />
      {remaining.length > 0 && (
        <details className="human-related">
          <summary><ChevronDown size={15} aria-hidden="true" /> {remaining.length} more linked {remaining.length === 1 ? 'note' : 'notes'}</summary>
          <ul>
            {remaining.map(note => (
              <li key={note.path}>
                <Button variant="ghost" className="human-evidence-link" onClick={() => onOpenSource(note.path)}>
                  <ExternalLink aria-hidden="true" />
                  <span>{note.title}<span className="sr-only"> (open in Obsidian)</span></span>
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}

function usePinnedCount(vaultId: string) {
  const key = pinKey(vaultId)
  return useSyncExternalStore(subscribePins, () => {
    try {
      return parsePins(localStorage.getItem(key)).length
    } catch {
      return starterTopics.length
    }
  }, () => starterTopics.length)
}

function HeroThumb({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  const valid = id.length === 11 && /^[A-Za-z0-9_-]+$/.test(id)
  return <span className="overview-tile overview-thumb" aria-hidden="true">
    {valid && !failed
      ? <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" decoding="async"
        referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <Clapperboard />}
  </span>
}

function HumanOverview({ snapshot, goals }: { snapshot: VaultSnapshot; goals: number }) {
  const online = useOnline()
  const pinned = usePinnedCount(snapshot.vaultId)
  const watchDay = useCalendarDay('Asia/Manila')
  const watched = snapshot.videos.filter(video => video.watchDates.includes(watchDay))
  const reading = snapshot.books.filter(book => book.status === 'Reading').length
  const now = new Date()
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Manila' }).format(now))
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' }).format(now)
  const stats = [['Goals today', goals], ['Watches today', watched.length], ['Books reading', reading], ['Pinned topics', pinned]] as const
  const covers = snapshot.books.filter(book => book.status !== 'Unknown').slice(0, 3)
  return (
    <section className="human-surface overview-hero" aria-label="Today overview">
      <div className="overview-copy">
        <p className="overview-greeting">{greeting}</p>
        <p className="overview-date"><time dateTime={watchDay}>{date}</time> · Asia/Manila</p>
        <dl className="overview-stats">
          {stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {!online && <p className="muted">Offline · imagery is unavailable, everything else still works.</p>}
      </div>
      <div className="overview-mosaic" aria-hidden="true">
        {covers.map(book => <span className="overview-tile overview-cover" key={book.path}><BookCover book={book} online={online} /></span>)}
        {watched.slice(0, 2).map(video => <HeroThumb key={video.id} id={video.id} />)}
        <span className="overview-tile overview-mark"><img src={keeper} alt="" /></span>
      </div>
    </section>
  )
}

export function HumanDashboard({ snapshot, onOpenSource, onShowLibrary, onShowGraph, onShowPlanner, onShowVideos, onReadNote }: HumanDashboardProps) {
  const { topicCards, alternatives } = useMemo(() => organizeNotes(snapshot.humanNotes.filter(note => /\.md$/i.test(note.path))), [snapshot.humanNotes])
  const topicsId = useId()
  const planId = useId()
  const today = useCalendarDay()
  const goals = snapshot.planning.Human.filter(record => record.goalDate === today || record.scheduledDay === today)

  return (
    <div className="human-dashboard">
      <HumanOverview snapshot={snapshot} goals={goals.length} />
      <section className="human-surface" aria-labelledby={planId}>
        <div className="machine-section-header">
          <div><h2 id={planId}><ListTodo aria-hidden="true" size={20} />Today’s goals</h2>
            <p>{goals.filter(item => item.status === 'Done').length} completed · {goals.length} planned</p></div>
          <Button variant="primary" onClick={onShowPlanner}>Open planner <ArrowRight /></Button>
        </div>
        {goals.length > 0 ? <ul className="check-list">{goals.map(record => (
          <li key={record.id}><div><strong>{record.title}</strong><p>{record.horizon ? `${record.horizon} · ` : ''}{record.status}</p></div>
            {record.due && <time dateTime={record.due}>Due {record.due}</time>}
            {record.source && <Button onClick={() => onReadNote(record.source)}>Read source</Button>}
          </li>
        ))}</ul> : <p className="muted">No planner cards are marked as today’s goals.</p>}
      </section>
      <HumanTodayMedia key={snapshot.vaultId} snapshot={snapshot} onOpenSource={onOpenSource} onShowVideos={onShowVideos} />
      <div className="human-overview">
        <ReviewQueue key={snapshot.vaultId} snapshot={snapshot} onOpenSource={onOpenSource} />
        <ReadingShelf books={snapshot.books} onOpenSource={onOpenSource} onReadNote={onReadNote} footer={<>
          <Button variant="outline" onClick={onShowLibrary}><FolderOpen aria-hidden="true" /> Browse library</Button>
          <Button variant="outline" onClick={onShowGraph}><Network aria-hidden="true" /> Open graph</Button>
        </>} />
      </div>
      <section className="human-explore" aria-labelledby={topicsId}>
        <div className="human-section-heading">
          <h2 id={topicsId}>{topicCards.length ? 'Explore topics' : 'Explore your notes'}</h2>
          {topicCards.length > 0 && <p className="muted">Grouped by links to topic notes.</p>}
        </div>
        {topicCards.length > 0 ? (
          <div className="human-topic-grid">
            {topicCards.map(topic => <TopicCard key={topic.note.path} topic={topic} preview={topic.preview} onOpenSource={onOpenSource} />)}
          </div>
        ) : alternatives.length > 0 ? (
          <ul className="human-topic-grid">
            {alternatives.map(note => (
              <li className="human-surface human-topic" key={note.path}><NotePreview note={note} onOpenSource={onOpenSource} /></li>
            ))}
          </ul>
        ) : <p className="human-surface human-empty muted">No linked topics were found in your Human notes.</p>}
      </section>
    </div>
  )
}
