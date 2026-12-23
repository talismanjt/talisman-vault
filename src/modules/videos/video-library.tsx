import { ArrowRight, BookOpen, Bookmark, Check, Clapperboard, Ellipsis, ExternalLink, LayoutGrid, List, Play, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { AlertDialog, Dialog } from '@/components/ui/dialog'
import { useId, useMemo, useRef, useState } from 'react'
import type { VideoRecord } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Checkbox } from '@/components/ui/choice'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorMessage } from '@/components/shared/feedback'
import { SearchField } from '@/components/shared/search-field'
import { categories, groupRows, videoCategories, type Category, type VideoRow } from './categories'
import { readTake, saveTake, type Take } from './takes'
import { VideoPreview } from './video-preview'
import { validYouTubeId } from './preferences'
import { LocalVideoLists, Thumbnail, useVideoActivity } from './preferences-ui'
import { useWatchSelection, WatchActions } from './watch-actions'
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
  selectionDisabled?: boolean
  onRemove?: (trigger: HTMLButtonElement) => void
  removalBlock?: string
}

function VideoEntry({ video, day, onRead, saved = false, onToggleBookmark, selected, onToggleSelected, selectionDisabled, onRemove, removalBlock }: VideoEntryProps) {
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
            <Checkbox checked={!!selected} disabled={selectionDisabled} onChange={onToggleSelected}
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
          {onToggleBookmark && <div className="video-clip-actions">
            <BookmarkButton title={title} saved={saved} onToggle={onToggleBookmark} />
            {onRemove && <Button variant="ghost" size="icon" className="video-trash"
              aria-label={`Remove watch: ${title} · ${day} Manila`} disabled={!!removalBlock}
              title={removalBlock || 'Remove this watch'} aria-description={removalBlock || undefined}
              onClick={event => onRemove(event.currentTarget)}><Trash2 aria-hidden="true" /></Button>}
          </div>}
        </div>
      </div>
    </article>
  )
}

export function VideoCard({ video, day, onRead }: VideoCardProps) {
  return <VideoEntry video={video} day={day ?? watchedDay(video.watchDates[0] ?? '')} onRead={onRead} />
}

interface VideoLibraryProps {
  lastIntake?: import('../../../shared/contracts').VaultSnapshot['lastIntake']
  vaultId: string
  videos: VideoRecord[]
  initialId?: string
  initialDay?: string
  onOpenSource: (path: string) => void
  onWatch: (id: string) => void
  onRefresh: () => Promise<unknown>
}

function prepareRecords(videos: VideoRecord[]) {
  return videos.map((video) => ({
    video,
    day: watchedDay(video.watched),
    summarized: hasSummary(video),
    creator: filterKey(video.creator),
    topics: video.topics.map(filterKey),
    categories: videoCategories(video.topics),
    searchable: filterKey([video.title, video.creator, video.watched, ...video.topics, video.summary, video.insight, video.practice, video.coverage].join(' ')),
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

export function VideoLibrary({ vaultId, videos, initialId, initialDay, onOpenSource, onWatch, onRefresh, lastIntake }: VideoLibraryProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category | 'All'>('All')
  const [byType, setByType] = useState(false)
  const [panel, setPanel] = useState<'filters' | 'more' | null>(null)
  const [tagQuery, setTagQuery] = useState('')
  const [status, setStatus] = useState('')
  const [takes, setTakes] = useState(new Map<string, Take>())
  const [draftVideo, setDraftVideo] = useState<VideoRecord | null>(null)
  const [discard, setDiscard] = useState<{ topic?: string } | null>(null)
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
  const watches = useWatchSelection()
  const activity = useVideoActivity(vaultId)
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
  const statuses = useMemo(() => {
    if (!status) return null
    return new Map(videos.map(({ id }) => {
      const take = takes.get(id) ?? readTake(vaultId, id)
      return [id, take ? take.status || 'unmarked' : null]
    }))
  }, [videos, takes, vaultId, status])
  const creators = useMemo(() => filterOptions(videos.map((video) => video.creator)), [videos])
  const topics = useMemo(() => filterOptions(videos.flatMap((video) => video.topics)), [videos])
  const activeCreator = creators.has(creator) ? creator : ''
  const topicCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const record of records) for (const topic of new Set(record.topics)) counts.set(topic, (counts.get(topic) ?? 0) + 1)
    return counts
  }, [records])
  const activeCount = [activeCreator, untagged, summaryFilter, status, from || to].filter(Boolean).length + selectedTopics.length
  const hasFilters = Boolean(query || category !== 'All' || activeCount)

  function clearFilters() {
    setQuery('')
    setCategory('All')
    setStatus('')
    setTagQuery('')
    setTopicMode('any')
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

  function closeReader(topic?: string) {
    if (draftVideo) return setDiscard({ topic })
    finishClose(topic)
  }

  function finishClose(topic?: string) {
    if (topic) toggleTopic(topic)
    setDraftVideo(null)
    setDiscard(null)
    setReader(previous => ({ ...previous, activeId: null, trigger: topic ? null : previous.trigger }))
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

  if (!draftVideo && reader.initialId !== initialId) {
    setReader({ initialId, activeId: initialId ?? null, day: initialDay, trigger: null })
  }
  const indexed = videos.find(video => video.id === reader.activeId)
  const selected = indexed ?? draftVideo
  const selectedTake = useMemo(() => reader.activeId
    ? takes.get(reader.activeId) ?? readTake(vaultId, reader.activeId) : null, [takes, vaultId, reader.activeId])
  const groups = useMemo(() => {
    const terms = filterKey(query).split(/\s+/).filter(Boolean)
    const rows: VideoRow[] = []
    for (const record of records) {
      if ((summaryFilter === 'yes' && !record.summarized)
        || (summaryFilter === 'no' && record.summarized)
        || (filter === 'saved' && !bookmarks.has(record.video.id))
        || (category !== 'All' && !record.categories.includes(category))
        || (statuses && statuses.get(record.video.id) !== status)
        || (activeCreator && record.creator !== activeCreator)
        || (untagged && record.topics.length)
        || !terms.every((term) => record.searchable.includes(term))) continue
      const matchesTopic = (topic: string) => record.topics.includes(topic)
      if (selectedTopics.length && !(topicMode === 'all' ? selectedTopics.every(matchesTopic) : selectedTopics.some(matchesTopic))) continue
      const dates = record.video.watchDates.filter(day => (!from || day >= from) && (!to || day <= to))
      if ((from || to) && !dates.length) continue
      for (const day of filter === 'history' ? dates : ['']) {
        rows.push({ video: record.video, day, type: record.categories[0] ?? 'Other' })
      }
    }
    return groupRows(rows, byType)
  }, [records, query, filter, bookmarks, activeCreator, selectedTopics, untagged, topicMode, summaryFilter, from, to, category, status, statuses, byType])
  const emptySaved = filter === 'saved' && !hasFilters

  return (
    <div className="video-library">
      <div className="video-library-tools">
        <div className="video-toolbar">
          {!!videos.length && <>
            {/* Keep pressed-button semantics and a single persistent choice in each group. */}
            <ToggleGroup className="video-tabs" type="multiple" value={[filter]} aria-label="Filter videos">
              {filters.map(({ value, label }) => (
                <ToggleGroupItem key={value} value={value} asChild>
                  <Button ref={value === 'saved' ? savedFilterRef : undefined}
                    variant="ghost" onClick={() => setFilter(value)}>{label}</Button>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <SearchField ref={searchRef} className="video-search" aria-label="Search videos" placeholder="Search videos…"
              value={query} onChange={event => setQuery(event.target.value)} />
            <NativeSelect aria-label="Sort videos" title="Sort videos" value={byType ? 'type' : 'newest'}
              onChange={event => setByType(event.target.value === 'type')}>
              <option value="newest">Newest</option><option value="type">Type</option>
            </NativeSelect>
            <ToggleGroup className="video-layout" type="multiple" value={[layout]} aria-label="Video layout">
              <ToggleGroupItem value="grid" asChild>
                <Button variant="ghost" size="icon" aria-label="Grid view"
                  title="Grid view" onClick={() => setLayout('grid')}><LayoutGrid aria-hidden="true" /></Button>
              </ToggleGroupItem>
              <ToggleGroupItem value="list" asChild>
                <Button variant="ghost" size="icon" aria-label="List view"
                  title="List view" onClick={() => setLayout('list')}><List aria-hidden="true" /></Button>
              </ToggleGroupItem>
            </ToggleGroup>
          </>}
          <Button variant="ghost" size="icon" aria-label="More video options" title="More video options"
            aria-expanded={panel === 'more'} aria-controls="video-options"
            onClick={() => setPanel(panel === 'more' ? null : 'more')}><Ellipsis aria-hidden="true" /></Button>
        </div>
        {!!videos.length && <div className="video-types">
          <ToggleGroup type="multiple" value={[category]} aria-label="Video type">
            {(['All', ...categories] as const).map(label => <ToggleGroupItem key={label} value={label} asChild>
              <Button variant={category === label ? 'primary' : 'ghost'} onClick={() => setCategory(label)}>{label}</Button>
            </ToggleGroupItem>)}
          </ToggleGroup>
          <Button variant="ghost" aria-expanded={panel === 'filters'} aria-controls="video-filters"
            onClick={() => setPanel(panel === 'filters' ? null : 'filters')}>
            <SlidersHorizontal aria-hidden="true" />Filters{activeCount > 0 && ` (${activeCount})`}
          </Button>
        </div>}
        {videos.length > 0 && <div id="video-filters" hidden={panel !== 'filters'}>
            <div className="video-facets">
              {creators.size > 0 && (
                <label>
                  <span>Creator</span>
                  <NativeSelect value={activeCreator} onChange={(event) => setCreator(event.target.value)}>
                    <option value="">All creators</option>
                    {Array.from(creators, ([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </NativeSelect>
                </label>
              )}
              <label><span>Summary</span><NativeSelect value={summaryFilter} onChange={event => setSummaryFilter(event.target.value)}>
                <option value="">Any summary status</option><option value="yes">Summarized</option><option value="no">No summary</option>
              </NativeSelect></label>
              <label><span>My watch status</span><NativeSelect value={status} onChange={event => setStatus(event.target.value)}>
                <option value="">Any status</option><option value="watched">Watched</option>
                <option value="later">Not yet</option><option value="unmarked">Unmarked</option>
              </NativeSelect></label>
              <label><span>Watched from</span><Input controlSize="default" type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
              <label><span>Watched through</span><Input controlSize="default" type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
            </div>
            <div className="video-facets">
              <label>Search tags<SearchField placeholder="Find a tag…" value={tagQuery} onChange={event => setTagQuery(event.target.value)} /></label>
              {selectedTopics.length > 1 && <label><span>Match tags</span><NativeSelect value={topicMode} onChange={event => setTopicMode(event.target.value === 'all' ? 'all' : 'any')}>
                <option value="any">Any selected tag</option><option value="all">All selected tags</option>
              </NativeSelect></label>}
            </div>
            <div className="video-topic-buttons" role="group" aria-label="Filter by Obsidian tags">
              <Button variant="outline" aria-pressed={untagged} onClick={() => { setUntagged(!untagged); setSelectedTopics([]) }}>Untagged</Button>
              {[...topics].filter(([value]) => selectedTopics.includes(value) || value.includes(filterKey(tagQuery)))
                .map(([value, label]) => <Button key={value} variant="ghost" aria-pressed={selectedTopics.includes(value)}
                onClick={() => toggleTopic(value)}>{label} <span className="mono">{topicCounts.get(value)}</span></Button>)}
            </div>
        </div>}
        <div className="video-options" id="video-options" hidden={panel !== 'more'}>
          <LocalVideoLists activity={activity} videos={videos}
            onRead={(activeId, trigger) => setReader({ initialId, activeId, day: undefined, trigger })} />
          {filter === 'history' && <p className="video-import-status">
            At most one record per video per Manila day. {lastIntake
              ? <>Last recorded intake: <time dateTime={lastIntake.at}>{new Date(lastIntake.at).toLocaleString()}</time> local.
                {' '}{lastIntake.day} Manila · {lastIntake.entries} records at intake · {lastIntake.pending} pending metadata.</>
              : 'Last import: unverified.'}
          </p>}
          {filter === 'saved' && legacyAvailable && <details className="video-filters">
            <summary>Bookmarks from earlier versions</summary>
            <p>Older bookmarks were shared across vaults. Copy only videos found in this vault. The original list stays on this Mac.</p>
            <Button onClick={importBookmarks}>Copy matching bookmarks</Button>
            {imported !== null && <p role="status">Added {imported} to this view.</p>}
          </details>}
        </div>
        {activity.error && panel !== 'more' && <ErrorMessage>Local video activity storage is unavailable.</ErrorMessage>}
        {videos.length > 0 && <>
          {statuses && [...statuses.values()].includes(null) && <p role="alert">
            Some saved answers could not be read. <Button variant="ghost" onClick={() => setTakes(new Map())}>Retry watch status</Button>
          </p>}
          <p className="video-bookmark-feedback" role="status">
            {bookmarkStorageError && 'Bookmarks could not be stored. Changes only apply to this view.'}
          </p>
        </>}
      </div>

      <WatchActions vaultId={vaultId} videos={videos} selection={watches} onRefresh={onRefresh}
        groups={filter === 'history' || !videos.length ? groups.byDate : null}>
        {!!videos.length && <>
          <p className="video-result-count mono" role="status">
            {groups.count} {filter === 'history' ? (groups.count === 1 ? 'watch record' : 'watch records') : (groups.count === 1 ? 'video' : 'videos')}
          </p>
          {hasFilters && <Button variant="ghost" onClick={() => { clearFilters(); searchRef.current?.focus() }}>Clear filters</Button>}
        </>}
      </WatchActions>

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
      ) : groups.sections.map(([label, group]) => (
        <section key={label} className="video-date-group">
          {label && <h2>{byType ? label : <WatchDate day={label} />}</h2>}
          <ul className="video-results" data-layout={layout} role="list">
            {group.map(({ video, day }) => (
              <li key={`${video.id}:${day}`}>
                <VideoEntry
                  video={video}
                  day={day || undefined}
                  onRead={(trigger) => setReader({ initialId, activeId: video.id, day: day || undefined, trigger })}
                  saved={bookmarks.has(video.id)}
                  onToggleBookmark={validYouTubeId(video.id) ? () => {
                    if (filter === 'saved') savedFilterRef.current?.focus()
                    toggleBookmark(video.id)
                  } : undefined}
                  selected={filter === 'history' && watches.has(video.id, day)}
                  selectionDisabled={watches.busy}
                  onToggleSelected={day && watches.selecting ? () => watches.toggle(video, day) : undefined}
                  onRemove={day ? trigger => watches.removeOne(video, day, trigger) : undefined}
                  removalBlock={day ? watches.removalBlock(video, day) : undefined}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}

      <Dialog.Root
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) closeReader()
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
              {!indexed && <p role="status">This clip is no longer in the index. You can still save your take on this Mac.</p>}
              <VideoPreview key={selected.id} video={indexed ?? { ...selected, watchDates: [] }} category={videoCategories(selected.topics)[0] ?? 'Other'}
                day={reader.day ?? selected.watchDates[0] ?? watchedDay(selected.watched)} activity={activity}
                take={selectedTake} onRetry={() => setTakes(new Map())}
                onDirty={dirty => setDraftVideo(dirty ? selected : null)} onSave={take => {
                  if (!saveTake(vaultId, selected.id, take)) return false
                  setTakes(current => new Map(current).set(selected.id, take))
                  return true
                }} />
              <div className="video-reader-actions">
                {indexed && selected.path && (
                  <Button onClick={() => selected.path && onOpenSource(selected.path)}>
                    <BookOpen aria-hidden="true" /> Open in Obsidian
                  </Button>
                )}
                {validYouTubeId(selected.id) && (
                  <>
                    <Button onClick={() => { onWatch(selected.id); activity.open(selected.id) }}>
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
              {activity.error && <ErrorMessage>Could not save video activity. Changes only apply to this view.</ErrorMessage>}
              {selected.topics.length > 0 && (
                <ul className="video-topics" role="list" aria-label="Video topics">
                  {selected.topics.map(topic => <li key={topic}><Button variant="outline"
                    onClick={() => closeReader(filterKey(topic))}>{topic}</Button></li>)}
                </ul>
              )}
              {indexed && (selected.sourcePaths?.length ?? 0) > 0 && <section className="video-reader-section video-reader-sources">
                <h3>Obsidian sources</h3>
                {selected.sourcePaths?.map(path => <Button key={path} variant="ghost" title={path} onClick={() => onOpenSource(path)}>
                  <ExternalLink aria-hidden="true" /> {path === selected.summaryPath ? 'Summary · ' : ''}{path.split('/').at(-1)?.replace(/\.md$/, '')}
                </Button>)}
              </section>}
              <AlertDialog.Root open={!!discard} onOpenChange={open => { if (!open) setDiscard(null) }}>
                <AlertDialog.Portal>
                  <AlertDialog.Overlay className="video-reader-overlay video-discard-overlay" />
                  <AlertDialog.Content className="video-removal video-discard">
                    <AlertDialog.Title>Discard changes to My take?</AlertDialog.Title>
                    <AlertDialog.Description>Your last saved opinion and status will stay as they were.</AlertDialog.Description>
                    <div className="video-removal-actions">
                      <AlertDialog.Cancel asChild><Button>Keep editing</Button></AlertDialog.Cancel>
                      <AlertDialog.Action asChild><Button variant="destructive" onClick={() => finishClose(discard?.topic)}>Discard changes</Button></AlertDialog.Action>
                    </div>
                  </AlertDialog.Content>
                </AlertDialog.Portal>
              </AlertDialog.Root>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
