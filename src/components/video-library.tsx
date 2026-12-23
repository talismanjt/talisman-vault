import { ArrowRight, BookOpen, Bookmark, Check, Clapperboard, ExternalLink, LayoutGrid, List, Play, Search, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useId, useMemo, useRef, useState } from 'react'
import type { VideoRecord } from '../../shared/contracts.js'
import { Button } from './ui/button'
import { Input } from './ui/input'
import './video-library.css'

const filters = [
  { value: 'all', label: 'Library' },
  { value: 'history', label: 'Watch history' },
  { value: 'saved', label: 'Saved' },
] as const
type Filter = (typeof filters)[number]['value']
type Layout = 'grid' | 'list'

const watchedFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' })
const legacyBookmarkKey = 'talisman-vault.video-bookmarks'
const textSections = [
  ['summary', 'Summary', 'No summary was recorded.'],
  ['insight', 'Insight', 'No insight was recorded.'],
  ['practice', 'Practice', 'No practice was recorded.'],
  ['coverage', 'Source coverage', 'No source coverage was recorded.'],
] as const

function validYouTubeId(id: string) {
  return id.length === 11 && /^[A-Za-z0-9_-]+$/.test(id)
}

function readBookmarks(bookmarkKey: string): Set<string> {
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

function Thumbnail({ id, recorded }: { id: string; recorded: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="video-thumbnail" aria-hidden="true">
      {recorded && validYouTubeId(id) && !failed ? (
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
          <span>{recorded ? 'No thumbnail' : 'Local note'}</span>
        </span>
      )}
    </div>
  )
}

function VideoStatus({ summarized }: { summarized: boolean }) {
  return summarized
    ? <span className="video-badge video-badge-summary"><Check size={13} aria-hidden="true" /> Summarized</span>
    : <span className="video-badge">No summary</span>
}

interface VideoCardProps {
  video: VideoRecord
  day?: string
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

interface VideoEntryProps {
  video: VideoRecord
  day?: string
  onRead: (trigger: HTMLButtonElement) => void
  saved?: boolean
  onToggleBookmark?: () => void
  selected?: boolean
  onToggleSelected?: () => void
}

function VideoEntry({ video, day, onRead, saved = false, onToggleBookmark, selected, onToggleSelected }: VideoEntryProps) {
  const titleId = useId()
  const actionId = useId()
  const summarized = hasSummary(video)
  const title = video.title.trim() || 'Untitled video'
  return (
    <article className="video-card">
      <Thumbnail key={video.id} id={video.id} recorded={video.watchDates.length > 0} />
      <div className="video-card-body">
        <div className="video-card-heading">
          <h3 id={titleId}>{title}</h3>
          <p className="video-card-creator">{video.creator.trim() || 'Creator not recorded'}</p>
        </div>
        <div className="video-card-meta">
          <VideoStatus summarized={summarized} />
          {day !== undefined && <span className="video-card-date mono"><WatchDate day={day} /></span>}
          {onToggleSelected && <label className="video-select">
            <input type="checkbox" checked={!!selected} onChange={onToggleSelected}
              aria-label={`Select ${title}${day ? ` watched ${watchedFormat.format(new Date(`${day}T00:00:00.000Z`))}` : ''}`} />
            <span aria-hidden="true">Select</span>
          </label>}
        </div>
        <p className="video-card-preview">
          {summarized ? summaryPreview(video.summary) : 'No summary has been recorded for this video.'}
        </p>
        {video.topics.length > 0 && <ul className="video-card-topics" aria-label="Video tags">
          {video.topics.slice(0, 4).map(topic => <li key={topic} className="video-badge">{topic}</li>)}
        </ul>}
        <div className="video-card-actions">
          <Button
            variant="ghost"
            className="video-card-action"
            aria-labelledby={`${actionId} ${titleId}`}
            onClick={(event) => onRead(event.currentTarget)}
          >
            <span id={actionId}>{summarized ? 'Read summary' : 'View video'}</span>
            <ArrowRight aria-hidden="true" />
          </Button>
          {onToggleBookmark && <BookmarkButton title={title} saved={saved} onToggle={onToggleBookmark} />}
        </div>
      </div>
    </article>
  )
}

export function VideoCard({ video, day, onRead }: VideoCardProps) {
  return <VideoEntry video={video} day={day ?? watchedDay(video.watchDates[0] ?? '')} onRead={onRead} />
}

interface VideoLibraryProps {
  vaultId: string
  videos: VideoRecord[]
  initialId?: string
  initialDay?: string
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

export function VideoLibrary({ vaultId, videos, initialId, initialDay, onOpenSource, onWatch }: VideoLibraryProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(initialDay ? 'history' : 'all')
  const [creator, setCreator] = useState('')
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])
  const [topicMode, setTopicMode] = useState<'any' | 'all'>('any')
  const [untagged, setUntagged] = useState(false)
  const [summaryFilter, setSummaryFilter] = useState('')
  const [from, setFrom] = useState(initialDay ?? '')
  const [to, setTo] = useState(initialDay ?? '')
  const [layout, setLayout] = useState<Layout>('grid')
  const bookmarkKey = `${legacyBookmarkKey}:${vaultId}`
  const [bookmarks, setBookmarks] = useState(() => readBookmarks(bookmarkKey))
  const [legacyAvailable] = useState(() => readBookmarks(legacyBookmarkKey).size > 0)
  const [imported, setImported] = useState<number | null>(null)
  const [bookmarkStorageError, setBookmarkStorageError] = useState(false)
  const [checked, setChecked] = useState<Map<string, { video: VideoRecord; day: string }>>(new Map())
  const [previewOpen, setPreviewOpen] = useState(false)
  const cancelRemoval = useRef<HTMLButtonElement>(null)
  const [reader, setReader] = useState(() => ({
    initialId,
    activeId: initialId ?? null,
    day: initialDay,
    trigger: null as HTMLButtonElement | null,
  }))
  const searchRef = useRef<HTMLInputElement>(null)
  const savedFilterRef = useRef<HTMLButtonElement>(null)
  const readerTitle = useRef<HTMLHeadingElement>(null)
  const records = useMemo(() => prepareRecords(videos), [videos])
  const creators = useMemo(() => filterOptions(videos.map((video) => video.creator)), [videos])
  const topics = useMemo(() => filterOptions(videos.flatMap((video) => video.topics)), [videos])
  const activeCreator = creators.has(creator) ? creator : ''
  const topicCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const record of records) for (const topic of new Set(record.topics)) counts.set(topic, (counts.get(topic) ?? 0) + 1)
    return counts
  }, [records])
  const hasFilters = Boolean(query || creator || selectedTopics.length || untagged || summaryFilter || from || to)

  function clearFilters() {
    setQuery('')
    setCreator('')
    setSelectedTopics([])
    setUntagged(false)
    setSummaryFilter('')
    setFrom('')
    setTo('')
  }

  function toggleTopic(topic: string) {
    setUntagged(false)
    setSelectedTopics(current => current.includes(topic) ? current.filter(value => value !== topic) : [...current, topic])
  }

  function toggleBookmark(id: string) {
    if (!validYouTubeId(id)) return
    const next = new Set(bookmarks)
    if (!next.delete(id)) next.add(id)
    saveBookmarks(next)
  }

  function importBookmarks() {
    const legacy = readBookmarks(legacyBookmarkKey)
    const next = new Set(bookmarks)
    for (const { id } of videos) if (legacy.has(id)) next.add(id)
    setImported(next.size - bookmarks.size)
    saveBookmarks(next)
  }

  function saveBookmarks(next: Set<string>) {
    setBookmarks(next)
    try {
      window.localStorage.setItem(bookmarkKey, JSON.stringify([...next]))
      setBookmarkStorageError(false)
    } catch {
      setBookmarkStorageError(true)
    }
  }

  if (reader.initialId !== initialId) {
    setReader({ initialId, activeId: initialId ?? null, day: initialDay, trigger: null })
  }
  const selected = reader.activeId === null ? undefined : videos.find((video) => video.id === reader.activeId)
  const groups = useMemo(() => {
    const terms = filterKey(query).split(/\s+/).filter(Boolean)
    const byDate = new Map<string, VideoRecord[]>()
    let count = 0
    for (const record of records) {
      if ((summaryFilter === 'yes' && !record.summarized)
        || (summaryFilter === 'no' && record.summarized)
        || (filter === 'saved' && !bookmarks.has(record.video.id))
        || (activeCreator && record.creator !== activeCreator)
        || (untagged && record.topics.length)
        || !terms.every((term) => record.searchable.includes(term))) continue
      const matchesTopic = (topic: string) => record.topics.includes(topic)
      if (selectedTopics.length && !(topicMode === 'all' ? selectedTopics.every(matchesTopic) : selectedTopics.some(matchesTopic))) continue
      const dates = record.video.watchDates.filter(day => (!from || day >= from) && (!to || day <= to))
      if ((from || to) && !dates.length) continue
      for (const day of filter === 'history' ? dates : ['']) {
        const group = byDate.get(day)
        if (group) group.push(record.video)
        else byDate.set(day, [record.video])
        count++
      }
    }
    return { byDate: [...byDate].sort(([left], [right]) => right.localeCompare(left)), count }
  }, [records, query, filter, bookmarks, activeCreator, selectedTopics, untagged, topicMode, summaryFilter, from, to])
  const emptySaved = filter === 'saved' && !hasFilters

  function toggleRecord(video: VideoRecord, day: string) {
    const key = `${day}\0${video.id}`
    setChecked((current) => {
      const next = new Map(current)
      if (!next.delete(key)) next.set(key, { video, day })
      return next
    })
  }

  function selectMatching() {
    setChecked((current) => {
      const next = new Map(current)
      for (const [day, group] of groups.byDate) for (const video of group) next.set(`${day}\0${video.id}`, { video, day })
      return next
    })
  }

  const checkedRecords = [...checked.values()].sort((left, right) =>
    right.day.localeCompare(left.day) || left.video.title.localeCompare(right.video.title))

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
          <details className="video-filters">
            <summary>Filters</summary>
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
              <label><span>Summary</span><select value={summaryFilter} onChange={event => setSummaryFilter(event.target.value)}>
                <option value="">Any summary status</option><option value="yes">Summarized</option><option value="no">No summary</option>
              </select></label>
              <label><span>Watched from</span><Input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
              <label><span>Watched through</span><Input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
              <label><span>Match tags</span><select value={topicMode} onChange={event => setTopicMode(event.target.value === 'all' ? 'all' : 'any')}>
                <option value="any">Any selected tag</option><option value="all">All selected tags</option>
              </select></label>
            </div>
            <div className="video-topic-buttons" role="group" aria-label="Filter by Obsidian tags">
              <Button variant="outline" aria-pressed={untagged} onClick={() => { setUntagged(!untagged); setSelectedTopics([]) }}>Untagged</Button>
              {[...topics].map(([value, label]) => <Button key={value} variant="outline" aria-pressed={selectedTopics.includes(value)}
                onClick={() => toggleTopic(value)}>{label} <span className="mono">{topicCounts.get(value)}</span></Button>)}
            </div>
          </details>
          {hasFilters && <Button variant="ghost" onClick={() => { clearFilters(); searchRef.current?.focus() }}>Clear all filters</Button>}
          <p className="video-result-count mono" role="status">
            {groups.count} {filter === 'history' ? (groups.count === 1 ? 'watch record' : 'watch records') : (groups.count === 1 ? 'video' : 'videos')}
          </p>
          {filter === 'history' && (groups.count > 0 || checked.size > 0) && <div className="video-selection-bar">
            {groups.count > 0 && <Button variant="outline" onClick={selectMatching}>Select all {groups.count} matching</Button>}
            {checked.size > 0 && <>
              <span className="mono" role="status">{checked.size} selected</span>
              <Button variant="ghost" onClick={() => setChecked(new Map())}>Clear selection</Button>
              <Dialog.Root open={previewOpen} onOpenChange={setPreviewOpen}>
                <Dialog.Trigger asChild><Button variant="primary">Preview removal</Button></Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="video-reader-overlay" />
                  <Dialog.Content className="video-removal" aria-describedby={undefined}
                    onOpenAutoFocus={(event) => { event.preventDefault(); cancelRemoval.current?.focus() }}>
                    <Dialog.Title>Removal preview</Dialog.Title>
                    <p className="muted">
                      {checkedRecords.length} Machine watch {checkedRecords.length === 1 ? 'record' : 'records'} would be archived.
                      Human video notes, summaries and your YouTube account history are not changed.
                    </p>
                    <ul className="video-removal-list" aria-label="Watch records in this preview">
                      {checkedRecords.map(({ video, day }) => <li key={`${day}\0${video.id}`}>
                        <strong>{video.title.trim() || 'Untitled video'}</strong>
                        {' · '}<WatchDate day={day} />
                      </li>)}
                    </ul>
                    <p className="muted">
                      Removal is not enabled yet. Before it is, affected records will be archived inside 01 Machine so the action
                      can be undone, and a later scheduled import must not recreate them.
                    </p>
                    <div className="video-removal-actions">
                      <Dialog.Close asChild><Button ref={cancelRemoval}>Cancel</Button></Dialog.Close>
                      <Button variant="primary" disabled title="Removal will be enabled after archive and Undo are verified.">
                        Remove records
                      </Button>
                    </div>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </>}
          </div>}
          {filter === 'saved' && legacyAvailable && <details className="video-filters">
            <summary>Bookmarks from earlier versions</summary>
            <p>Older bookmarks were shared across vaults. Copy only videos found in this vault. The original list stays on this Mac.</p>
            <Button onClick={importBookmarks}>Copy matching bookmarks</Button>
            {imported !== null && <p role="status">Added {imported} to this view.</p>}
          </details>}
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
            : 'Human video notes, recorded watch history and saved summaries appear here when indexed.'}</p>
          {videos.length > 0 && hasFilters && (
            <Button onClick={() => {
              clearFilters()
              searchRef.current?.focus()
            }}>Reset search and filters</Button>
          )}
        </section>
      ) : Array.from(groups.byDate, ([day, group]) => (
        <section key={day} className="video-date-group">
          {day && <h2><WatchDate day={day} /></h2>}
          <ul className="video-results" data-layout={layout} role="list">
            {group.map((video) => (
              <li key={video.id}>
                <VideoEntry
                  video={video}
                  day={day || undefined}
                  onRead={(trigger) => setReader({ initialId, activeId: video.id, day: day || undefined, trigger })}
                  saved={bookmarks.has(video.id)}
                  onToggleBookmark={validYouTubeId(video.id) ? () => {
                    if (filter === 'saved') savedFilterRef.current?.focus()
                    toggleBookmark(video.id)
                  } : undefined}
                  selected={filter === 'history' && checked.has(`${day}\0${video.id}`)}
                  onToggleSelected={filter === 'history' ? () => toggleRecord(video, day) : undefined}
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
                <span className="mono"><WatchDate day={reader.day ?? selected.watchDates[0] ?? ''} /></span>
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
                  {selected.topics.map(topic => <li key={topic}><Button variant="outline" onClick={() => {
                    toggleTopic(filterKey(topic))
                    setReader(current => ({ ...current, activeId: null, trigger: null }))
                  }}>{topic}</Button></li>)}
                </ul>
              )}
              {(selected.sourcePaths?.length ?? 0) > 0 && <section className="video-reader-section video-reader-sources">
                <h3>Obsidian sources</h3>
                {selected.sourcePaths?.map(path => <Button key={path} variant="ghost" title={path} onClick={() => onOpenSource(path)}>
                  <ExternalLink aria-hidden="true" /> {path === selected.summaryPath ? 'Summary · ' : ''}{path.split('/').at(-1)?.replace(/\.md$/, '')}
                </Button>)}
              </section>}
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
