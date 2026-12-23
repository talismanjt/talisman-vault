import { ErrorMessage } from '@/components/shared/feedback'
import { Dialog } from '@/components/ui/dialog'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { VideoRecord, WatchSelection, WatchState } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'

type Watch = Pick<VideoRecord, 'id' | 'title'> & { day: string }
const maxBatch = 1000
const watchKey = (id: string, day: string) => `${day}\0${id}`

export function useWatchSelection() {
  const [checked, setChecked] = useState(new Map<string, Watch>())
  const [busy, setBusy] = useState(false)
  return {
    checked, busy, setBusy,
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

export function WatchActions({ vaultId, videos, groups, selection, onRefresh }: WatchActionsProps) {
  const { checked, busy } = selection
  const active = groups !== null
  const [history, setHistory] = useState<{ videos: VideoRecord[]; state: WatchState } | null>(null)
  const [readError, setReadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [preview, setPreview] = useState<VideoRecord[] | null>(null)
  const [notice, setNotice] = useState('')
  const [writeError, setWriteError] = useState('')
  const writing = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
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
        if (!ignore) setHistory({ videos, state })
      } catch (error) {
        if (!ignore) setReadError(`Watch removal and Undo are unavailable. ${errorDetail(error)}`)
      }
    }
    // Do not acquire the importer lock for an effect already discarded by React.
    queueMicrotask(() => { if (!ignore) void read() })
    return () => { ignore = true }
  }, [active, busy, retry, vaultId, videos])

  const state = history?.videos === videos ? history.state : null
  const entries = useMemo(() => new Map(state?.entries.map(entry => [watchKey(entry.id, entry.day), entry])), [state])
  const matching = useMemo(() => {
    const result = new Map<string, Watch>()
    for (const [day, group] of groups ?? []) {
      for (const { id, title } of group) result.set(watchKey(id, day), { id, day, title })
    }
    return result
  }, [groups])
  const rows = useMemo(() => [...checked].map(([key, watch]) => ({
    key, watch, entry: entries.get(key), hidden: !matching.has(key),
  })).sort((a, b) => b.watch.day.localeCompare(a.watch.day) || a.watch.title.localeCompare(b.watch.title)),
  [checked, entries, matching])
  const hidden = rows.filter(row => row.hidden).length
  const request: WatchSelection[] = rows.flatMap(({ entry }) => entry?.revision
    ? [{ id: entry.id, day: entry.day, revision: entry.revision }] : [])
  function blockedReason() {
    if (preview !== videos) return 'History was refreshed. Cancel and review your selection again.'
    if (readError) return readError
    if (!state || busy) return 'Checking importer records…'
    if (rows.length > maxBatch) return 'Remove up to 1,000 records at a time. Cancel and select a smaller batch.'
    if (!request.length || request.length !== rows.length) {
      return 'Some records cannot be verified by the importer. Deselect them to remove the others.'
    }
    return ''
  }
  const blocked = blockedReason()

  async function write(action: 'remove' | 'undo', operation: () => Promise<void>) {
    if (writing.current || !state || (action === 'remove' && blocked)) return
    writing.current = true
    selection.setBusy(true)
    // Consume the entire review even on conflict. Never retry against a newer revision automatically.
    selection.clear()
    setPreview(null)
    setHistory(null)
    setWriteError('')
    setNotice(action === 'remove' ? 'Removing watch records…' : 'Restoring watch records…')
    if (action === 'undo') feedback.current?.focus()
    try {
      await operation()
      setNotice(action === 'remove'
        ? 'Watch records removed. Open Removed watches to undo.'
        : 'Watch records restored.')
    } catch (error) {
      setNotice('')
      setWriteError(`Could not confirm ${action === 'remove' ? 'removal' : 'Undo'}. ${errorDetail(error)} Check the refreshed history before trying again.`)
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

  if (!active && !busy && !notice && !writeError) return null
  return (
    <div className="video-watch-actions">
      <div ref={feedback} tabIndex={-1} className="video-watch-feedback">
        <p role="status">{notice}</p>
        {writeError && <ErrorMessage>{writeError}</ErrorMessage>}
      </div>
      {active && <>
        {(matching.size > 0 || checked.size > 0) && <div className="video-selection-bar">
          {matching.size > 0 && <Button disabled={busy} onClick={() => selection.select(matching)}>
            Select all {matching.size} matching
          </Button>}
          {checked.size > 0 && <>
            <span role="status" className="mono">{checked.size} selected</span>
            {hidden > 0 && <span className="video-badge">{hidden} hidden by filters</span>}
            <Button variant="ghost" onClick={selection.clear}>Clear selection</Button>
          </>}
          <Dialog.Root open={preview !== null} onOpenChange={open => setPreview(open ? videos : null)}>
            {checked.size > 0 && <Dialog.Trigger asChild><Button ref={trigger} variant="primary">Preview removal</Button></Dialog.Trigger>}
            <Dialog.Portal>
              <Dialog.Overlay />
              <Dialog.Content className="video-removal"
                onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus() }}
                onCloseAutoFocus={event => {
                  if (!trigger.current?.isConnected) { event.preventDefault(); feedback.current?.focus() }
                }}>
                <Dialog.Title>Removal preview</Dialog.Title>
                <Dialog.Description className="muted">
                  {rows.length} Machine watch {rows.length === 1 ? 'record' : 'records'} would be archived.
                  {' '}Human video notes, summaries and your YouTube account history are not changed.
                  {' '}Bookmarks stay saved.
                </Dialog.Description>
                {hidden > 0 && <p><strong>Includes {hidden} hidden by filters.</strong></p>}
                <ul className="video-removal-list" aria-label="Watch records in this preview" tabIndex={0}>
                  {rows.map(({ key, watch, entry, hidden }) => <li key={key}>
                    <WatchLabel watch={entry ?? watch} />
                    {entry && entry.title !== watch.title && <div className="muted">Library: {watch.title}</div>}
                    {hidden && <span className="video-badge">Hidden by filters</span>}
                    {state && !entry?.revision && <span className="video-badge">Preview only</span>}
                  </li>)}
                </ul>
                <p className="muted" role="status">
                  {blocked || 'Only the listed daily records will be removed, not individual plays or later watches. You can undo this in Removed watches, even after restart.'}
                </p>
                <div className="video-removal-actions">
                  <Dialog.Close asChild><Button ref={cancel}>Cancel</Button></Dialog.Close>
                  <Button variant="destructive" disabled={!!blocked}
                    onClick={() => void write('remove', () => window.vault.removeWatches(vaultId, request))}>
                    Remove records
                  </Button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>}
        {readError && <div className="video-selection-bar">
          <ErrorMessage>{readError}</ErrorMessage>
          <Button onClick={() => setRetry(value => value + 1)}>Retry watch history</Button>
        </div>}
        {!!state?.removed.length && <details className="video-filters video-removed">
          <summary>Removed watches ({state.removed.reduce((sum, archive) => sum + archive.entries.length, 0)}) · Review and undo</summary>
          {state.removed.map(archive => <WatchArchive key={archive.archiveId} archive={archive}
            onUndo={() => void write('undo', () => window.vault.undoWatches(vaultId, archive.archiveId))} />)}
        </details>}
      </>}
    </div>
  )
}
