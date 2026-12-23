import { ArrowRight, BookOpen, Bookmark, Check, Clapperboard, ExternalLink, LayoutGrid, List, Play, Search, X } from 'lucide-react'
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
  { value: 'saved', label: 'Saved' },
] as const
type Filter = (typeof filters)[number]['value']
type Layout = 'grid' | 'list'

const watchedFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' })
const bookmarkKey = 'talisman-vault.video-bookmarks'
const textSections = [
  ['summary', 'Summary', 'No summary was recorded.'],
  ['insight', 'Insight', 'No insight was recorded.'],
  ['practice', 'Practice', 'No practice was recorded.'],
  ['coverage', 'Source coverage', 'No source coverage was recorded.'],
] as const

function validYouTubeId(id: string) {
  return id.length === 11 && /^[A-Za-z0-9_-]+$/.test(id)
}

function readBookmarks(): Set<string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(bookmarkKey) ?? 'null')
    return new Set(Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string' && validYouTubeId(id))
      : [])
  } catch {
    return new Set()
  }
}

function filterKey(value: string) {
  return value.trim().normalize('NFKC').toLocaleLowerCase()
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

function BookmarkButton({ title, saved, onToggle, withLabel = false }: {
  title: string
  saved: boolean
  onToggle: () => void
  withLabel?: boolean
}) {
  return (
    <Button
      variant={withLabel ? 'outline' : 'ghost'}
      size={withLabel ? 'default' : 'icon'}
      className="video-bookmark"
      aria-label={`Bookmark ${title}`}
      aria-pressed={saved}
      title={saved ? 'Remove bookmark' : 'Save video'}
      onClick={onToggle}
    >
      <Bookmark aria-hidden="true" />
      {withLabel && 'Bookmark'}
    </Button>
  )
}

function VideoEntry({ video, day, onRead, saved = false, onToggleBookmark }: {
  video: VideoRecord
  day?: string
  onRead: (trigger: HTMLButtonElement) => void
  saved?: boolean
  onToggleBookmark?: () => void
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
        <div className="video-card-actions">
          <Button
            variant="ghost"
            className="video-card-action"
            aria-labelledby={`${actionId} ${titleId}`}
            onClick={(event) => onRead(event.currentTarget)}
          >
            <span id={actionId}>{summarized ? 'Read summary' : 'View history record'}</span>
            <ArrowRight aria-hidden="true" />
          </Button>
          {onToggleBookmark && <BookmarkButton title={title} saved={saved} onToggle={onToggleBookmark} />}
        </div>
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
    creator: filterKey(video.creator),
    topics: video.topics.map(filterKey),
    searchable: filterKey([video.title, video.creator, video.watched, ...video.topics, ...textSections.map(([key]) => video[key])].join(' ')),
  })).sort((a, b) => b.day.localeCompare(a.day))
}

function filterOptions(labels: string[]) {
  const options = new Map<string, string>()
  for (const label of labels) {
    const value = filterKey(label)
    if (value && !options.has(value)) options.set(value, label.trim())
  }
  return new Map([...options].sort(([, a], [, b]) => a.localeCompare(b)))
}

export function VideoLibrary({ videos, initialId, onOpenSource, onWatch }: VideoLibraryProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [creator, setCreator] = useState('')
  const [topic, setTopic] = useState('')
  const [layout, setLayout] = useState<Layout>('grid')
  const [bookmarks, setBookmarks] = useState(readBookmarks)
  const [bookmarkStorageError, setBookmarkStorageError] = useState(false)
  const [reader, setReader] = useState(() => ({
    initialId,
    activeId: initialId ?? null,
    trigger: null as HTMLButtonElement | null,
  }))
  const searchRef = useRef<HTMLInputElement>(null)
  const savedFilterRef = useRef<HTMLButtonElement>(null)
  const readerTitle = useRef<HTMLHeadingElement>(null)
  const records = useMemo(() => prepareRecords(videos), [videos])
  const creators = useMemo(() => filterOptions(videos.map((video) => video.creator)), [videos])
  const topics = useMemo(() => filterOptions(videos.flatMap((video) => video.topics)), [videos])
  const activeCreator = creators.has(creator) ? creator : ''
  const activeTopic = topics.has(topic) ? topic : ''

  function toggleBookmark(id: string) {
    if (!validYouTubeId(id)) return
    const next = new Set(bookmarks)
    if (!next.delete(id)) next.add(id)
    setBookmarks(next)
    try {
      window.localStorage.setItem(bookmarkKey, JSON.stringify([...next]))
      setBookmarkStorageError(false)
    } catch {
      setBookmarkStorageError(true)
    }
  }

  if (reader.initialId !== initialId) {
    setReader({ initialId, activeId: initialId ?? null, trigger: null })
  }
  const selected = reader.activeId === null ? undefined : videos.find((video) => video.id === reader.activeId)
  const groups = useMemo(() => {
    const terms = filterKey(query).split(/\s+/).filter(Boolean)
    const byDate = new Map<string, VideoRecord[]>()
    let count = 0
    for (const record of records) {
      if ((filter === 'summarized' && !record.summarized)
        || (filter === 'history' && record.summarized)
        || (filter === 'saved' && !bookmarks.has(record.video.id))
        || (activeCreator && record.creator !== activeCreator)
        || (activeTopic && !record.topics.includes(activeTopic))
        || !terms.every((term) => record.searchable.includes(term))) continue
      const group = byDate.get(record.day)
      if (group) group.push(record.video)
      else byDate.set(record.day, [record.video])
      count++
    }
    return { byDate, count }
  }, [records, query, filter, bookmarks, activeCreator, activeTopic])
  const emptySaved = filter === 'saved' && !query.trim() && !activeCreator && !activeTopic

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
                    ref={value === 'saved' ? savedFilterRef : undefined}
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
          {(creators.size > 0 || topics.size > 0) && (
            <div className="video-facets">
              {creators.size > 0 && (
                <label>
                  <span>Creator</span>
                  <select value={activeCreator} onChange={(event) => setCreator(event.target.value)}>
                    <option value="">All creators</option>
                    {Array.from(creators, ([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              )}
              {topics.size > 0 && (
                <label>
                  <span>Topic</span>
                  <select value={activeTopic} onChange={(event) => setTopic(event.target.value)}>
                    <option value="">All topics</option>
                    {Array.from(topics, ([value, label]) => <option key={value} value={value}>{label.replaceAll('-', ' ')}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}
          <p className="video-result-count mono" role="status">
            {groups.count === videos.length
              ? `${groups.count} ${groups.count === 1 ? 'video' : 'videos'}`
              : `${groups.count} of ${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`}
          </p>
          <p className="video-bookmark-feedback" role="status">
            {bookmarkStorageError && 'Bookmarks could not be stored. Changes only apply to this view.'}
          </p>
        </div>
      )}

      {groups.count === 0 ? (
        <section className="video-empty">
          <Clapperboard aria-hidden="true" size={22} />
          <h2>{!videos.length ? 'No videos found' : emptySaved ? 'No saved videos' : 'No matching videos'}</h2>
          <p>{videos.length
            ? emptySaved ? 'Use the bookmark button on a video to save it here.' : 'Try a different search or change the filters.'
            : 'YouTube watch history and saved video summaries from Machine will appear here when indexed.'}</p>
          {videos.length > 0 && (
            <Button onClick={() => {
              setQuery('')
              setFilter('all')
              setCreator('')
              setTopic('')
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
                <VideoEntry
                  video={video}
                  onRead={(trigger) => setReader({ initialId, activeId: video.id, trigger })}
                  saved={bookmarks.has(video.id)}
                  onToggleBookmark={validYouTubeId(video.id) ? () => {
                    if (filter === 'saved') savedFilterRef.current?.focus()
                    toggleBookmark(video.id)
                  } : undefined}
                />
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
                  <>
                    <Button onClick={() => onWatch(selected.id)}>
                      <Play aria-hidden="true" /> Watch on YouTube <ExternalLink aria-hidden="true" />
                    </Button>
                    <BookmarkButton
                      title={selected.title.trim() || 'Untitled video'}
                      saved={bookmarks.has(selected.id)}
                      onToggle={() => toggleBookmark(selected.id)}
                      withLabel
                    />
                  </>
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
