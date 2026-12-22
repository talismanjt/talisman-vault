import { ArrowRight, BookOpen, Check, Clapperboard, ExternalLink, LayoutGrid, List, Play, Search, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useId, useMemo, useRef, useState } from 'react'
import type { VideoRecord } from '../../shared/contracts.js'
import { Button } from './ui/button'
import { Input } from './ui/input'
import './video-library.css'

const filters = [
  { value: 'all', label: 'All videos' },
  { value: 'summarized', label: 'Summarized' },
  { value: 'history', label: 'History only' },
] as const
type Filter = (typeof filters)[number]['value']
type Layout = 'grid' | 'list'

const watchedFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' })
const textSections = [
  ['summary', 'Summary', 'No summary was recorded.'],
  ['insight', 'Insight', 'No insight was recorded.'],
  ['practice', 'Practice', 'No practice was recorded.'],
  ['coverage', 'Source coverage', 'No source coverage was recorded.'],
] as const

function validYouTubeId(id: string) {
  return id.length === 11 && /^[A-Za-z0-9_-]+$/.test(id)
}

function watchedDay(watched: string): string {
  const day = /^\d{4}-\d{2}-\d{2}(?=$|T)/.exec(watched.trim())?.[0]
  if (!day) return ''
  const date = new Date(`${day}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day) ? day : ''
}

function WatchDate({ day }: { day: string }) {
  return day
    ? <time dateTime={day}>{watchedFormat.format(new Date(`${day}T00:00:00.000Z`))}</time>
    : <>Watch date not recorded</>
}

function hasSummary(video: VideoRecord) {
  return Boolean(video.summary.trim())
}

function summaryPreview(summary: string) {
  const text = summary.trim().replace(/\s+/g, ' ')
  const length = 180
  if (text.length <= length) return text
  const boundary = text.lastIndexOf(' ', length)
  return text.slice(0, boundary > length / 2 ? boundary : length).replace(/[\uD800-\uDBFF]$/, '') + '…'
}

function Thumbnail({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="video-thumbnail" aria-hidden="true">
      {validYouTubeId(id) && !failed ? (
        <img
          src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`}
          alt=""
          width={320}
          height={180}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="video-thumbnail-fallback">
          <Clapperboard size={24} />
          <span>No thumbnail</span>
        </span>
      )}
    </div>
  )
}

function VideoStatus({ summarized }: { summarized: boolean }) {
  return summarized
    ? <span className="video-badge video-badge-summary"><Check size={13} aria-hidden="true" /> Summarized</span>
    : <span className="video-badge">History only</span>
}

interface VideoCardProps {
  video: VideoRecord
  onRead: () => void
}

function VideoEntry({ video, day, onRead }: {
  video: VideoRecord
  day?: string
  onRead: (trigger: HTMLButtonElement) => void
}) {
  const titleId = useId()
  const actionId = useId()
  const summarized = hasSummary(video)
  const title = video.title.trim() || 'Untitled video'
  return (
    <article className="video-card">
      <Thumbnail key={video.id} id={video.id} />
      <div className="video-card-body">
        <div className="video-card-heading">
          <h3 id={titleId}>{title}</h3>
          <p className="video-card-creator">{video.creator.trim() || 'Creator not recorded'}</p>
        </div>
        <div className="video-card-meta">
          <VideoStatus summarized={summarized} />
          {day !== undefined && <span className="video-card-date mono"><WatchDate day={day} /></span>}
        </div>
        <p className="video-card-preview">
          {summarized ? summaryPreview(video.summary) : 'No summary has been recorded for this video.'}
        </p>
        <Button
          variant="ghost"
          className="video-card-action"
          aria-labelledby={`${actionId} ${titleId}`}
          onClick={(event) => onRead(event.currentTarget)}
        >
          <span id={actionId}>{summarized ? 'Read summary' : 'View history record'}</span>
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </article>
  )
}

export function VideoCard({ video, onRead }: VideoCardProps) {
  return <VideoEntry video={video} day={watchedDay(video.watched)} onRead={onRead} />
}

interface VideoLibraryProps {
  videos: VideoRecord[]
  initialId?: string
  onOpenSource: (path: string) => void
  onWatch: (id: string) => void
}

function prepareRecords(videos: VideoRecord[]) {
  return videos.map((video) => ({
    video,
    day: watchedDay(video.watched),
    summarized: hasSummary(video),
    searchable: [video.title, video.creator, video.watched, ...video.topics, ...textSections.map(([key]) => video[key])]
      .join(' ').normalize('NFKC').toLocaleLowerCase(),
  })).sort((a, b) => b.day.localeCompare(a.day))
}

export function VideoLibrary({ videos, initialId, onOpenSource, onWatch }: VideoLibraryProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [layout, setLayout] = useState<Layout>('grid')
  const [reader, setReader] = useState(() => ({
    initialId,
    activeId: initialId ?? null,
    trigger: null as HTMLButtonElement | null,
  }))
  const searchRef = useRef<HTMLInputElement>(null)
  const readerTitle = useRef<HTMLHeadingElement>(null)
  const records = useMemo(() => prepareRecords(videos), [videos])

  if (reader.initialId !== initialId) {
    setReader({ initialId, activeId: initialId ?? null, trigger: null })
  }
  const selected = reader.activeId === null ? undefined : videos.find((video) => video.id === reader.activeId)
  const groups = useMemo(() => {
    const terms = query.trim().normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean)
    const byDate = new Map<string, VideoRecord[]>()
    let count = 0
    for (const record of records) {
      if ((filter === 'summarized' && !record.summarized)
        || (filter === 'history' && record.summarized)
        || !terms.every((term) => record.searchable.includes(term))) continue
      const group = byDate.get(record.day)
      if (group) group.push(record.video)
      else byDate.set(record.day, [record.video])
      count++
    }
    return { byDate, count }
  }, [records, query, filter])

  return (
    <div className="video-library">
      {videos.length > 0 && (
        <div className="video-library-tools">
          <div className="video-toolbar">
            <div className="video-search">
              <Search size={17} aria-hidden="true" />
              <Input
                ref={searchRef}
                type="search"
                aria-label="Search videos"
                placeholder="Search videos…"
                className="video-search-input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="video-controls">
              <div className="video-toggle-group" role="group" aria-label="Filter videos">
                {filters.map(({ value, label }) => (
                  <Button
                    key={value}
                    variant="ghost"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >{label}</Button>
                ))}
              </div>
              <div className="video-toggle-group" role="group" aria-label="Video layout">
                <Button variant="ghost" size="icon" aria-label="Grid view" aria-pressed={layout === 'grid'}
                  title="Grid view" onClick={() => setLayout('grid')}><LayoutGrid aria-hidden="true" /></Button>
                <Button variant="ghost" size="icon" aria-label="List view" aria-pressed={layout === 'list'}
                  title="List view" onClick={() => setLayout('list')}><List aria-hidden="true" /></Button>
              </div>
            </div>
          </div>
          <p className="video-result-count mono" role="status">
            {groups.count === videos.length
              ? `${groups.count} ${groups.count === 1 ? 'video' : 'videos'}`
              : `${groups.count} of ${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`}
          </p>
        </div>
      )}

      {groups.count === 0 ? (
        <section className="video-empty">
          <Clapperboard aria-hidden="true" size={22} />
          <h2>{videos.length ? 'No matching videos' : 'No videos found'}</h2>
          <p>{videos.length
            ? 'Try a different search or change the filter.'
            : 'YouTube watch history and saved video summaries from Machine will appear here when indexed.'}</p>
          {videos.length > 0 && (
            <Button onClick={() => {
              setQuery('')
              setFilter('all')
              searchRef.current?.focus()
            }}>Reset search and filters</Button>
          )}
        </section>
      ) : Array.from(groups.byDate, ([day, group]) => (
        <section key={day} className="video-date-group">
          <h2><WatchDate day={day} /></h2>
          <ul className="video-results" data-layout={layout} role="list">
            {group.map((video) => (
              <li key={video.id}>
                <VideoEntry video={video} onRead={(trigger) => setReader({ initialId, activeId: video.id, trigger })} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      <Dialog.Root
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setReader((previous) => ({ ...previous, activeId: null }))
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="video-reader-overlay" />
          {selected && (
            <Dialog.Content
              className="video-reader"
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                readerTitle.current?.focus({ preventScroll: true })
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                if (reader.trigger?.isConnected) reader.trigger.focus()
                else searchRef.current?.focus()
              }}
            >
              <div className="video-reader-top">
                <Dialog.Title ref={readerTitle} tabIndex={-1}>{selected.title.trim() || 'Untitled video'}</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Close video reader" title="Close video reader">
                    <X aria-hidden="true" />
                  </Button>
                </Dialog.Close>
              </div>
              <div className="video-reader-meta">
                <VideoStatus summarized={hasSummary(selected)} />
                <span>{selected.creator.trim() || 'Creator not recorded'}</span>
                <span className="mono"><WatchDate day={watchedDay(selected.watched)} /></span>
              </div>
              <div className="video-reader-actions">
                {selected.path && (
                  <Button variant="primary" onClick={() => selected.path && onOpenSource(selected.path)}>
                    <BookOpen aria-hidden="true" /> Open in Obsidian
                  </Button>
                )}
                {validYouTubeId(selected.id) && (
                  <Button onClick={() => onWatch(selected.id)}>
                    <Play aria-hidden="true" /> Watch on YouTube <ExternalLink aria-hidden="true" />
                  </Button>
                )}
              </div>
              {selected.topics.length > 0 && (
                <ul className="video-topics" role="list" aria-label="Video topics">
                  {selected.topics.map((topic, i) => <li key={`${topic}:${i}`}>{topic}</li>)}
                </ul>
              )}
              {textSections.map(([key, label, empty]) => (
                <section className="video-reader-section" key={key}>
                  <h3>{label}</h3>
                  {selected[key].trim()
                    ? <p className="video-reader-text">{selected[key].trim()}</p>
                    : <p className="video-reader-no-text">{empty}</p>}
                </section>
              ))}
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
