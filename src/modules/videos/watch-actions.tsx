import { Dialog } from '@/components/ui/dialog'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { VideoRecord, WatchSelection, WatchState } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/shared/feedback'

type Watch = Pick<VideoRecord, 'id' | 'title'> & { day: string }
type History = { vaultId: string; videos: VideoRecord[]; state: WatchState }
type Review = { videos: VideoRecord[]; state: WatchState | null; watch?: Watch }
const maxBatch = 1000
const watchKey = (id: string, day: string) => `${day}\0${id}`

export function useWatchSelection() {
  const [selecting, setSelecting] = useState(false)
  const [checked, setChecked] = useState(new Map<string, Watch>())
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<History | null>(null)
  const [readError, setReadError] = useState('')
  const [preview, setPreview] = useState<Review | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const entries = useMemo(() => new Map(history?.state.entries.map(entry => [watchKey(entry.id, entry.day), entry])), [history])

  function removalBlock(video: VideoRecord, day: string) {
    if (readError) return readError
    if (!history || busy) return 'Checking importer records…'
    if (!video.watchDates.includes(day) || !entries.get(watchKey(video.id, day))?.revision) {
      return 'The importer could not verify this watch. Refresh the vault and check the date.'
    }
    return ''
  }

  return {
    selecting, setSelecting, checked, busy, setBusy,
    history, setHistory, entries, readError, setReadError, preview, setPreview, trigger,
    removalBlock,
    removeOne(video: VideoRecord, day: string, button: HTMLButtonElement) {
      if (!history || removalBlock(video, day)) return
      trigger.current = button
      setPreview({ videos: history.videos, state: history.state, watch: { id: video.id, title: video.title, day } })
    },
    forget(keys: Set<string>) {
      setChecked(current => new Map([...current].filter(([key]) => !keys.has(key))))
    },
    has: (id: string, day: string) => checked.has(watchKey(id, day)),
    clear: () => setChecked(new Map()),
    select: (matching: Map<string, Watch>) => setChecked(current => new Map([...current, ...matching])),
    toggle({ id, title }: VideoRecord, day: string) {
      const key = watchKey(id, day)
      setChecked(current => {
        const next = new Map(current)
        if (!next.delete(key)) next.set(key, { id, title, day })
        return next
      })
    },
  }
}

interface WatchActionsProps {
  children: React.ReactNode
  vaultId: string
  videos: VideoRecord[]
  groups: [string, VideoRecord[]][] | null
  selection: ReturnType<typeof useWatchSelection>
  onRefresh: () => Promise<unknown>
}

function errorDetail(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : ''
}

function WatchLabel({ watch }: { watch: Watch }) {
  return <>
    <strong>{watch.title.trim() || 'Untitled video'}</strong>
    {' · '}<time className="mono" dateTime={watch.day}>{watch.day}</time> Manila
  </>
}

function WatchArchive({ archive, onUndo }: { archive: WatchState['removed'][number]; onUndo: () => void }) {
  const listId = useId()
  return (
    <section className="video-archive">
      <ul id={listId} className="video-removal-list" tabIndex={0} aria-label="Watch records to restore">
        {archive.entries.map(watch => <li key={watchKey(watch.id, watch.day)}><WatchLabel watch={watch} /></li>)}
      </ul>
      <Button aria-describedby={listId} onClick={onUndo}>Undo removal</Button>
    </section>
  )
}

export function WatchActions({ vaultId, videos, groups, selection, onRefresh, children }: WatchActionsProps) {
  const { selecting, checked, busy, history, setHistory, entries, readError, setReadError, preview, setPreview, trigger } = selection
  const active = groups !== null
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState('')
  const [writeError, setWriteError] = useState('')
  const [undoId, setUndoId] = useState('')
  const pendingUndo = useRef<Set<string> | null>(null)
  const writing = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const mode = useRef<HTMLButtonElement>(null)
  const feedback = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setHistory(null)
    setReadError('')
    if (!active || busy) return
    let ignore = false
    async function read() {
      try {
        if (!window.vault.watchState || !window.vault.removeWatches || !window.vault.undoWatches) {
          throw new Error('This importer does not support reversible removal.')
        }
        const state = await window.vault.watchState(vaultId)
        if (ignore) return
        setHistory({ vaultId, videos, state })
        // Removal returns no receipt ID. Match the whole dated set once, never the newest archive.
        const pending = pendingUndo.current
        if (pending) {
          const receipt = state.removed.find(({ entries }) => entries.length === pending.size
            && entries.every(({ id, day }) => pending.has(watchKey(id, day))))
          setUndoId(receipt?.archiveId ?? '')
          pendingUndo.current = null
        }
      } catch (error) {
        if (!ignore) setReadError(`Watch removal and Undo are unavailable. ${errorDetail(error)}`)
      }
    }
    // Do not acquire the importer lock for an effect already discarded by React.
    queueMicrotask(() => { if (!ignore) void read() })
    return () => { ignore = true }
  }, [active, busy, retry, vaultId, videos, setHistory, setReadError])

  const state = history?.vaultId === vaultId && history.videos === videos ? history.state : null
  const immediateUndo = state?.removed.find(archive => archive.archiveId === undoId)
  const matching = useMemo(() => {
    const result = new Map<string, Watch>()
    for (const [day, group] of groups ?? []) {
      for (const { id, title } of group) result.set(watchKey(id, day), { id, day, title })
    }
    return result
  }, [groups])
  const hidden = [...checked.keys()].filter(key => !matching.has(key)).length
  const single = preview?.watch
  const rows = useMemo(() => {
    if (!preview) return []
    const targets = single ? [single] : [...checked.values()]
    return targets.map(watch => {
      const key = watchKey(watch.id, watch.day)
      return { key, watch, entry: entries.get(key), hidden: !matching.has(key) }
    }).sort((a, b) => b.watch.day.localeCompare(a.watch.day) || a.watch.title.localeCompare(b.watch.title))
  }, [preview, single, checked, entries, matching])
  const request: WatchSelection[] = rows.flatMap(({ entry }) => entry?.revision
    ? [{ id: entry.id, day: entry.day, revision: entry.revision }] : [])
  function blockedReason() {
    if (!active || !preview || preview.videos !== videos || (preview.state && preview.state !== state) || (single && rows[0]?.hidden)) {
      return 'History was refreshed. Cancel and review your selection again.'
    }
    if (readError) return readError
    if (!state || busy) return 'Checking importer records…'
    if (rows.length > maxBatch) return 'Remove up to 1,000 records at a time. Cancel and select a smaller batch.'
    if (!request.length || request.length !== rows.length) {
      return 'Some records cannot be verified by the importer. Deselect them to remove the others.'
    }
    return ''
  }
  const blocked = blockedReason()

  async function write(archiveId?: string) {
    const removing = archiveId === undefined
    if (writing.current || !state || (removing && blocked)) return
    writing.current = true
    selection.setBusy(true)
    // Consume the review even on conflict. Never retry against a newer revision automatically.
    trigger.current = null
    setPreview(null)
    setHistory(null)
    setWriteError('')
    setUndoId('')
    setNotice(removing ? 'Removing watch records…' : 'Restoring watch records…')
    if (!removing) feedback.current?.focus()
    try {
      if (removing) {
        await window.vault.removeWatches(vaultId, request)
        const removed = new Set(request.map(({ id, day }) => watchKey(id, day)))
        selection.forget(removed)
        pendingUndo.current = removed
        setNotice(single ? `Watch removed: ${single.title.trim() || 'Untitled video'} · ${single.day} Manila.` : 'Watch records removed.')
      } else {
        await window.vault.undoWatches(vaultId, archiveId)
        setNotice('Watch records restored.')
      }
    } catch (error) {
      setNotice('')
      setWriteError(`Could not confirm ${removing ? 'removal' : 'Undo'}. ${errorDetail(error)} Check the refreshed history before trying again.`)
    }
    try {
      if (await onRefresh() == null) throw new Error()
    } catch {
      setWriteError(current => `${current} The video list may be out of date. Refresh the vault before making another change.`.trim())
    } finally {
      writing.current = false
      selection.setBusy(false)
      setRetry(value => value + 1)
    }
  }

  return (
    <div className="video-watch-actions">
      <div className="video-count-row">
        {children}
        {active && (matching.size > 0 || selecting) && <Button variant="ghost" ref={mode} disabled={busy} onClick={() => {
          if (selecting) selection.clear()
          selection.setSelecting(!selecting)
        }}>{selecting ? 'Done' : 'Select'}</Button>}
      </div>
      <div ref={feedback} tabIndex={-1} className="video-watch-feedback">
        <p role="status">{notice}</p>
        {active && immediateUndo && <Button onClick={() => void write(immediateUndo.archiveId)}>Undo</Button>}
        {writeError && <ErrorMessage>{writeError}</ErrorMessage>}
      </div>
      {active && <>
        {selecting && <div className="video-selection-bar">
          {matching.size > 0 && <Button disabled={busy} onClick={() => selection.select(matching)}>
            Select all {matching.size} matching
          </Button>}
          {checked.size > 0 && <>
            <span role="status" className="mono">{checked.size} selected</span>
            {hidden > 0 && <span className="video-badge">{hidden} hidden by filters</span>}
            <Button variant="ghost" disabled={busy} onClick={() => {
              selection.clear()
              mode.current?.focus()
            }}>Clear selection</Button>
            <Button variant="primary" disabled={busy} onClick={event => {
              trigger.current = event.currentTarget
              setPreview({ videos, state })
            }}>Preview removal</Button>
          </>}
        </div>}
        <Dialog.Root open={preview !== null} onOpenChange={open => { if (!open) setPreview(null) }}>
          <Dialog.Portal>
            <Dialog.Overlay className="video-reader-overlay" />
            <Dialog.Content className="video-removal"
              onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus() }}
              onCloseAutoFocus={event => {
                event.preventDefault()
                if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus()
                else feedback.current?.focus()
                trigger.current = null
              }}>
              <Dialog.Title>{single ? 'Remove this watch?' : 'Removal preview'}</Dialog.Title>
              <Dialog.Description className="muted">
                {single
                  ? <><WatchLabel watch={single} /><br />Only this dated Machine watch record will be archived.</>
                  : <>{rows.length} Machine watch {rows.length === 1 ? 'record' : 'records'} would be archived.</>}
                {' '}Human video notes, summaries and your YouTube account history are not changed.
                {' '}Bookmarks and opinions stay saved.
              </Dialog.Description>
              {single && rows[0]?.entry && rows[0].entry.title !== single.title &&
                <p className="muted">Importer title: {rows[0].entry.title}</p>}
              {!single && hidden > 0 && <p><strong>Includes {hidden} hidden by filters.</strong></p>}
              {!single && <ul className="video-removal-list" aria-label="Watch records in this preview" tabIndex={0}>
                {rows.map(({ key, watch, entry, hidden }) => <li key={key}>
                  <WatchLabel watch={entry ?? watch} />
                  {entry && entry.title !== watch.title && <div className="muted">Library: {watch.title}</div>}
                  {hidden && <span className="video-badge">Hidden by filters</span>}
                  {state && !entry?.revision && <span className="video-badge">Preview only</span>}
                </li>)}
              </ul>}
              <p className="muted" role="status">
                {blocked || (single
                  ? 'Other watch dates stay intact. You can undo this in Removed watches, even after restart.'
                  : 'Only the listed daily records will be removed, not individual plays or later watches. You can undo this in Removed watches, even after restart.')}
              </p>
              <div className="video-removal-actions">
                <Dialog.Close asChild><Button ref={cancel}>Cancel</Button></Dialog.Close>
                <Button variant="primary" disabled={!!blocked} onClick={() => void write()}>
                  {single ? 'Remove watch' : 'Remove records'}
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        {readError && <div className="video-selection-bar">
          <ErrorMessage>{readError}</ErrorMessage>
          <Button onClick={() => {
            mode.current?.focus()
            setRetry(value => value + 1)
          }}>Retry watch history</Button>
        </div>}
        {!!state?.removed.length && <details className="video-filters video-removed">
          <summary>Removed watches ({state.removed.reduce((sum, archive) => sum + archive.entries.length, 0)}) · Review and undo</summary>
          {state.removed.map(archive => <WatchArchive key={archive.archiveId} archive={archive}
            onUndo={() => void write(archive.archiveId)} />)}
        </details>}
      </>}
    </div>
  )
}
