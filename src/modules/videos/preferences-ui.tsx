import { ErrorMessage } from '@/components/shared/feedback'
import { Checkbox } from '@/components/ui/choice'
import { Clapperboard } from 'lucide-react'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { VideoRecord } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'
import { activityKey, parseActivity, recordOpen, requestLimit, requestSummary, revisitLimit, validYouTubeId, type VideoActivity } from './preferences'
import { createThumbnailStore, thumbnailLimit } from './preferences-thumbnails'

const thumbnails = createThumbnailStore()
const openedFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function OnlineThumbnail({ id }: { id: string }) {
  const [cached, setCached] = useState(() => thumbnails.has(id))
  const [failed, setFailed] = useState(false)
  const paint = useCallback((canvas: HTMLCanvasElement | null) => {
    if (canvas && !thumbnails.paint(id, canvas)) setCached(false)
  }, [id])
  if (cached) return <canvas width={320} height={180} ref={paint} />
  if (failed) return <Placeholder label="No thumbnail" />
  return <img
    src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`}
    alt="" width={320} height={180} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    onLoad={event => thumbnails.capture(id, event.currentTarget)}
    onError={() => setFailed(true)}
  />
}

function Placeholder({ label }: { label: string }) {
  return <span className="video-thumbnail-fallback"><Clapperboard size={24} />{label}</span>
}

export function Thumbnail({ id, recorded }: { id: string; recorded: boolean }) {
  const mode = useSyncExternalStore(thumbnails.subscribe, thumbnails.mode)
  return <div className="video-thumbnail" aria-hidden="true">
    {recorded && validYouTubeId(id) && mode !== 'hidden'
      ? <OnlineThumbnail key={id} id={id} />
      : <Placeholder label={recorded ? 'Thumbnail hidden' : 'Local note'} />}
  </div>
}

function ThumbnailControls() {
  const mode = useSyncExternalStore(thumbnails.subscribe, thumbnails.mode)
  const count = useSyncExternalStore(thumbnails.subscribe, thumbnails.size)
  const unavailable = useSyncExternalStore(thumbnails.subscribe, thumbnails.unavailable)
  const saveFailed = useSyncExternalStore(thumbnails.subscribe, thumbnails.saveFailed)
  return <details className="video-filters video-local">
    <summary>Thumbnail privacy</summary>
    <p>Applies to Today and Videos in all vaults on this Mac. Only logged videos can load images from YouTube.</p>
    <label><Checkbox checked={mode !== 'hidden'}
      onChange={event => thumbnails.setMode(event.target.checked ? 'online' : 'hidden')} /> Load YouTube thumbnails</label>
    <label><Checkbox checked={mode === 'cached'} disabled={mode === 'hidden' || unavailable}
      onChange={event => thumbnails.setMode(event.target.checked ? 'cached' : 'online')} /> Cache newly loaded thumbnails in memory</label>
    {unavailable ? <p role="status">Thumbnail caching isn’t supported in this session.</p> : mode === 'cached' && <>
      <p>Keep up to {thumbnailLimit} images until the app closes. Clearing these copies leaves displayed images and the browser cache alone.</p>
      <Button disabled={!count} onClick={thumbnails.clear}>Clear thumbnail cache ({count})</Button>
    </>}
    {saveFailed && <ErrorMessage>Could not save thumbnail privacy. This change only applies until the app closes.</ErrorMessage>}
  </details>
}

export function useVideoActivity(vaultId: string) {
  const key = activityKey(vaultId)
  const [{ data, error }, setState] = useState(() => {
    try {
      return { data: parseActivity(window.localStorage.getItem(key)), error: false }
    } catch {
      return { data: parseActivity(null), error: true }
    }
  })

  function save(next: VideoActivity) {
    try {
      window.localStorage.setItem(key, JSON.stringify(next))
      setState({ data: next, error: false })
    } catch {
      setState({ data: next, error: true })
    }
  }

  return {
    ...data, error,
    open: (id: string) => save(recordOpen(data, id)),
    clear: () => save({ ...data, revisits: [] }),
    request: (video: VideoRecord) => save(requestSummary(data, video)),
    cancel: (id: string) => save({ ...data, requests: data.requests.filter(item => item !== id) }),
  }
}

type Activity = ReturnType<typeof useVideoActivity>

export function LocalVideoLists({ activity, videos, onRead }: {
  activity: Activity
  videos: VideoRecord[]
  onRead: (id: string, trigger: HTMLButtonElement) => void
}) {
  const byId = useMemo(() => new Map(videos.map(video => [video.id, video])), [videos])
  const revisits = useRef<HTMLElement>(null)
  const requests = useRef<HTMLElement>(null)
  function link(id: string) {
    const video = byId.get(id)
    return video
      ? <Button variant="ghost" onClick={event => onRead(id, event.currentTarget)}>{video.title || 'Untitled video'}</Button>
      : <span>Not in the current index · {id}</span>
  }
  return <>
    <details className="video-filters video-local">
      <summary ref={revisits}>Revisit history ({activity.revisits.length})</summary>
      <p>The last {revisitLimit} times you chose “Watch on YouTube” in this vault on this Mac. These are open requests, not confirmed plays or imported watches.</p>
      {!!activity.revisits.length && <>
        <ol aria-label="Video open requests">
          {activity.revisits.map(({ id, at }, index) => <li key={`${id}:${at}:${index}`}>
            {link(id)}<time dateTime={new Date(at).toISOString()}>{openedFormat.format(at)}</time>
          </li>)}
        </ol>
        <Button onClick={() => { revisits.current?.focus(); activity.clear() }}>Clear revisit history</Button>
      </>}
    </details>
    <details className="video-filters video-local">
      <summary ref={requests}>Summary requests ({activity.requests.length})</summary>
      <p>Request a missing summary from the video reader. This list stays on this Mac for this vault. Nothing is sent or generated.</p>
      {!!activity.requests.length && <ol aria-label="Local summary requests">
        {activity.requests.map(id => <li key={id}>
          {link(id)}
          {byId.get(id)?.summary.trim() && <span className="video-badge video-badge-summary">Summary available</span>}
          <Button aria-label={`Remove request for ${byId.get(id)?.title || id}`}
            onClick={() => { requests.current?.focus(); activity.cancel(id) }}>Remove request</Button>
        </li>)}
      </ol>}
    </details>
    <ThumbnailControls />
    {activity.error && <ErrorMessage>Local video activity storage is unavailable. Changes only apply to this view.</ErrorMessage>}
  </>
}

export function SummaryRequest({ activity, video }: { activity: Activity; video: VideoRecord }) {
  const queued = activity.requests.includes(video.id)
  const full = !queued && activity.requests.length >= requestLimit
  return <div className="video-summary-request">
    <Button disabled={full} onClick={() => queued ? activity.cancel(video.id) : activity.request(video)}>
      {queued ? 'Cancel summary request' : 'Request summary'}
    </Button>
    <p role="status">{full ? 'Your list is full. Remove a request to make room.'
      : activity.error ? 'Storage unavailable. Changes only apply to this view.'
        : queued ? 'Added to Summary requests on this Mac. Nothing was sent.'
          : 'Save to a local list for this vault. No automation runs.'}</p>
  </div>
}
