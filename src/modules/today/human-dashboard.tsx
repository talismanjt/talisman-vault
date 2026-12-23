import {
  ArrowRight, ChevronDown, ExternalLink, FileText, FolderOpen, Network, Target,
} from 'lucide-react'
import { useId, useMemo, useSyncExternalStore } from 'react'
import type { PlanningRecord, VaultNote, VaultSnapshot } from '../../../shared/contracts.js'
import { createLinkResolver, linkedTargets } from '../../../shared/graph.js'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/feedback'
import { HumanTodayMedia } from './human-today-media'
import { ReadingShelf } from './reading-shelf'
import { Headland } from './headland'
import { ReviewQueue } from './learning-review'
import { cardDates, dailyPlan, excerpt } from './records'
import { dayLabel } from '@/lib/calendar'
import { useCalendarDay } from '@/hooks/use-calendar-day'
import { useOnline } from '@/hooks/use-online'
import { parsePins, pinKey, starterTopics, subscribePins } from '@/lib/tidbit-pins'
import './human-dashboard.css'

interface HumanDashboardProps {
  onReadNote: (path: string, fragment?: string) => void
  onOpenCard?: (id: string) => void
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
  onShowLibrary: () => void
  onShowLearning: (path?: string) => void
  onShowGraph: () => void
  onShowPlanner: () => void
  onShowVideos: (id?: string, day?: string) => void
}

type OpenSource = HumanDashboardProps['onOpenSource']
type Topic = { note: VaultNote; sources: VaultNote[] }

const topicFolder = '00 Human/3 - Tags/Topics/'
const tagsFolder = '00 Human/3 - Tags/'
const mainFolder = '00 Human/6 - Main Notes/'

function organizeNotes(human: VaultNote[], machine: VaultNote[] = []) {
  const notes = human.filter(note => /\.md$/i.test(note.path))
  const topics = new Map<string, Topic>()
  const readingNotes = notes.filter(note => !note.path.startsWith(tagsFolder))

  for (const note of notes) {
    if (note.path.startsWith(topicFolder)) topics.set(note.path, { note, sources: [] })
  }

  if (topics.size) {
    const resolve = createLinkResolver([...human, ...machine])
    for (const note of readingNotes) {
      const linked = new Set<Topic>()
      for (const link of linkedTargets(note.body)) {
        const target = resolve(note.path, link)
        const topic = target.status === 'resolved' && topics.get(target.path)
        if (topic) linked.add(topic)
      }
      for (const topic of linked) topic.sources.push(note)
    }
  }

  const ranked = [...topics.values()]
    .sort((a, b) => b.sources.length - a.sources.length || a.note.title.localeCompare(b.note.title))
  const mostLinked = ranked.slice(0, 3).filter(topic => topic.sources.length > 0)

  // Prefer written notes to source material, without implying reading history.
  const suggested = (pool: VaultNote[]) => pool.find(note => note.path.startsWith(mainFolder) && excerpt(note.body))
    ?? pool.find(note => excerpt(note.body))
    ?? pool[0]

  const shown = new Set<string>()
  const topicCards = mostLinked.map((topic) => {
    const preview = suggested(topic.sources.filter(note => !shown.has(note.path))) ?? topic.sources[0]
    shown.add(preview.path)
    return { ...topic, preview }
  })
  const alternatives = readingNotes.filter(note => !shown.has(note.path)).slice(0, 3)

  return { topicCards, alternatives, otherTopics: ranked.slice(topicCards.length) }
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

function topicSummary(topic: Topic) {
  if (!topic.sources.length) return 'No links from indexed Human notes outside Tags'
  const captures = topic.sources.filter(note => note.path.startsWith('00 Human/2 - Source Material/')).length
  const main = topic.sources.filter(note => note.path.startsWith(mainFolder)).length
  return [captures && `${captures} source ${captures === 1 ? 'note' : 'notes'}`,
    main ? `${main} main ${main === 1 ? 'note' : 'notes'}` : 'No main note linked'].filter(Boolean).join(' · ')
}

function TopicCard({ topic, preview, onOpenSource, onReadNote }: {
  topic: Topic; preview: VaultNote; onOpenSource: OpenSource; onReadNote: HumanDashboardProps['onReadNote']
}) {
  const remaining = topic.sources.filter(note => note.path !== preview.path)
  return (
    <article className="human-surface human-topic">
      <div className="human-topic-heading">
        <h3><Button className="topic-reader" variant="ghost" onClick={() => onReadNote(topic.note.path)}>
          {topic.note.title} <ArrowRight aria-hidden="true" />
        </Button></h3>
        <span className="human-topic-count mono">
          {topic.sources.length} linked {topic.sources.length === 1 ? 'note' : 'notes'}
        </span>
        <p className="muted">{topicSummary(topic)}</p>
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

function DailyFocus({ snapshot, onShowPlanner, onReadNote, onOpenCard, today, onShowLearning }: HumanDashboardProps & { today: string }) {
  const { goals, focus, missed, overdue, dueToday, upcoming } = dailyPlan(snapshot.planning.Human, today)
  const heading = useId()
  const sources = useMemo(() => new Set([...snapshot.humanNotes, ...snapshot.machineNotes ?? []].map(note => note.path)), [snapshot])
  const blocked = snapshot.planningBlocked?.Human
  const reading = snapshot.books.find(book => book.status === 'Reading')
  const groups = [
    ['Goals today', goals], ['Missed goals', missed], ['Overdue', overdue], ['Due today', dueToday], ['Upcoming', upcoming],
  ] as const
  const reason = focus
    ? [focus.status === 'Waiting' && 'Waiting', overdue.includes(focus) && 'Overdue', missed.includes(focus) && 'Missed goal',
      focus.priority && `${focus.priority} priority`, cardDates(focus)].filter(Boolean).join(' · ')
    : goals.length ? 'All of today’s goals are complete.' : 'No planner cards are marked as today’s goals.'

  function sourceLink(card: PlanningRecord) {
    if (!card.source) return null
    return sources.has(card.source)
      ? <Button variant="ghost" onClick={() => onReadNote(card.source, card.sourceFragment)}><FileText />Read source</Button>
      : <span className="muted">Source unavailable</span>
  }

  return <section className="daily-focus" aria-labelledby={heading}>
    <div className="daily-banner">
      <Headland />
      <div className="daily-copy">
        <div className="daily-kicker">
          <h2 id={heading}><Target size={16} aria-hidden="true" />Today’s goals</h2>
          <time dateTime={today}>{dayLabel(today)}</time>
        </div>
        <h3 title={focus?.title}>{focus?.title ?? (reading ? `Continue reading: ${reading.title}` : 'Choose a focus for today')}</h3>
        <p>{reason}</p>
        {focus && focus.body && <p className="daily-excerpt">{excerpt(focus.body)}</p>}
        <div className="human-actions">
          {!focus && reading && <Button variant="primary" onClick={() => onShowLearning(reading.path)}>Continue in Learning <ArrowRight /></Button>}
          <Button variant={!focus && reading ? 'outline' : 'primary'}
            onClick={() => focus && onOpenCard ? onOpenCard(focus.id) : onShowPlanner()}>Open planner <ArrowRight /></Button>
          {focus && sourceLink(focus)}
        </div>
      </div>
    </div>
    {blocked && <p className="daily-warning" role="status">{blocked}</p>}
    <div className="daily-groups">
      {groups.map(([label, records]) => {
        if (!records.length && (label === 'Overdue' || label === 'Due today')) return null
        return <details key={label} name={heading}>
          <summary>
            <span>{label}</span> <strong>{records.length}</strong>
            {label === 'Goals today' && <span className="muted">· {goals.filter(card => card.status === 'Done').length} completed</span>}
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          {records.length ? <ul>
            {records.map(card => <li key={card.id}>
              <div>
                <strong>{card.title}</strong>
                <p>{[card.horizon, card.status, cardDates(card)].filter(Boolean).join(' · ')}</p>
              </div>
              {sourceLink(card)}
              {onOpenCard && <Button aria-label={`Open card: ${card.title}`} onClick={() => onOpenCard(card.id)}>Open card <ArrowRight /></Button>}
            </li>)}
          </ul> : <p className="muted">No matching cards in this scan.</p>}
        </details>
      })}
      <Button variant="ghost" onClick={onShowPlanner}>All goals today <ArrowRight /></Button>
    </div>
  </section>
}

function HumanOverview({ snapshot, onShowVideos, onShowLearning, watchDay }: HumanDashboardProps & { watchDay: string }) {
  const online = useOnline()
  const pinned = usePinnedCount(snapshot.vaultId)
  const watched = snapshot.videos.filter(video => video.watchDates.includes(watchDay))
  const reading = snapshot.books.filter(book => book.status === 'Reading').length
  function managePins() {
    const pins = document.querySelector<HTMLDetailsElement>('.human-overview .video-filters')
    if (!pins) return
    pins.open = true
    pins.querySelector('summary')?.focus()
  }
  return (
    <section className="human-actions daily-shortcuts" aria-label="Today overview">
      <Button variant="ghost" onClick={() => onShowLearning()}><span>Books reading</span>{reading}</Button>
      <Button variant="ghost" onClick={managePins}><span>Pinned topics</span>{pinned}</Button>
      <Button variant="ghost" onClick={() => onShowVideos(undefined, watchDay)}><span>Watches today</span>{watched.length} · Manila</Button>
      {!online && <p className="muted">Offline · imagery is unavailable. Indexed notes are still readable.</p>}
    </section>
  )
}

export function HumanDashboard(props: HumanDashboardProps) {
  const { snapshot, onOpenSource, onShowLibrary, onShowGraph, onShowVideos, onReadNote } = props
  const { topicCards, alternatives, otherTopics } = useMemo(() => organizeNotes(snapshot.humanNotes, snapshot.machineNotes),
    [snapshot.humanNotes, snapshot.machineNotes])
  const topicsId = useId()
  const today = useCalendarDay()
  const watchDay = useCalendarDay('Asia/Manila')
  const recent = useMemo(() => snapshot.videos.flatMap(video => {
    const date = video.watchDates.filter(day => day < watchDay).sort().at(-1)
    return date ? [{ video, date }] : []
  }).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3), [snapshot.videos, watchDay])

  return (
    <div className="human-dashboard">
      <DailyFocus key={snapshot.vaultId} {...props} today={today} />
      <HumanOverview {...props} watchDay={watchDay} />
      <div className="human-overview">
        <ReadingShelf books={snapshot.books} onOpenSource={onOpenSource} onReadNote={onReadNote} onShowLearning={props.onShowLearning} footer={<>
          <Button variant="outline" onClick={onShowLibrary}><FolderOpen aria-hidden="true" /> Browse library</Button>
          <Button variant="outline" onClick={onShowGraph}><Network aria-hidden="true" /> Open graph</Button>
        </>} />
        <ReviewQueue key={snapshot.vaultId} snapshot={snapshot} today={today} onOpenSource={onOpenSource} />
        <HumanTodayMedia key={`media:${snapshot.vaultId}`} snapshot={snapshot} onOpenSource={onOpenSource} onShowVideos={onShowVideos} />
        {recent.length > 0 && <section className="human-surface recent-watches" aria-label="Recent watches">
          <h2>Recent watches · Manila</h2>
          {recent.map(({ video, date }) => <Button key={video.id} variant="ghost" onClick={() => onShowVideos(video.id, date)}>
            <time className="mono" dateTime={date}>{date}</time><span>{video.title}</span><ArrowRight />
          </Button>)}
        </section>}
      </div>
      <section className="human-explore" aria-labelledby={topicsId}>
        <div className="human-section-heading">
          <h2 id={topicsId}>{topicCards.length ? 'Explore topics' : 'Explore your notes'}</h2>
          {topicCards.length > 0 && <p className="muted">Grouped by links to topic notes.</p>}
        </div>
        {topicCards.length > 0 ? (
          <div className="human-topic-grid">
            {topicCards.map(topic => <TopicCard key={topic.note.path} topic={topic} preview={topic.preview}
              onOpenSource={onOpenSource} onReadNote={onReadNote} />)}
          </div>
        ) : alternatives.length > 0 ? (
          <ul className="human-topic-grid">
            {alternatives.map(note => (
              <li className="human-surface human-topic" key={note.path}><NotePreview note={note} onOpenSource={onOpenSource} /></li>
            ))}
          </ul>
        ) : <EmptyState className="human-surface human-empty muted">No linked topics were found in your Human notes.</EmptyState>}
        {otherTopics.length > 0 && <details className="human-related human-surface">
          <summary><ChevronDown size={15} aria-hidden="true" />{topicCards.length ? 'More topics' : 'Topic notes'} · {otherTopics.length}</summary>
          <ul>{otherTopics.map(topic => <li key={topic.note.path}>
            <Button variant="ghost" className="human-evidence-link" onClick={() => onReadNote(topic.note.path)}>
              {topic.note.title} <ArrowRight aria-hidden="true" />
            </Button>
            <span className="muted">{topicSummary(topic)}</span>
          </li>)}</ul>
        </details>}
      </section>
    </div>
  )
}
