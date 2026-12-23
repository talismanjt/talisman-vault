import { Download, FolderOpen, RotateCw, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ErrorMessage } from '@/components/shared/feedback'
import { Button } from '@/components/ui/button'
import type { DownloadState, ReleaseInfo } from '../../../shared/contracts.js'

const status = {
  checking: 'Checking the download…',
  downloading: 'Downloading update…',
  verifying: 'Verifying download…',
  ready: 'Download verified. Ready to install manually.',
  cancelled: 'Download cancelled.',
  failed: 'Download failed.',
}

export function SoftwareDownload({ release, newer, blocked, size, actions }: {
  release?: ReleaseInfo
  newer: boolean
  blocked: boolean
  size: (bytes: number) => string
  actions: (downloading: boolean) => ReactNode
}) {
  const api = window.vault.utilities
  const [download, setDownload] = useState<DownloadState | null>()
  const [pending, setPending] = useState<'start' | 'cancel' | 'reveal'>()
  const [error, setError] = useState<{ version?: string; message: string }>()
  const revision = useRef(0)
  const controls = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Main owns the transfer. A live event supersedes a slower initial snapshot.
    const initial = ++revision.current
    let observed = false
    const stop = api.onDownloadState(value => {
      observed = true
      setDownload(value)
      if (value.phase !== 'checking' && value.phase !== 'downloading' && value.phase !== 'verifying') {
        revision.current++
        setError(undefined)
        setPending(undefined)
      }
    })
    void api.downloadState().then(value => {
      if (!observed && initial === revision.current) setDownload(value)
    }, () => { if (!observed && initial === revision.current) setDownload(null) })
    return () => { revision.current++; stop() }
  }, [api])

  const active = download?.phase === 'checking' || download?.phase === 'downloading' || download?.phase === 'verifying'
  // Do not present an old archive or retry as belonging to a newly checked release.
  const transfer = download && download.phase !== 'idle' && (active || !release || download.version === release.version)
    ? download : undefined
  const ready = transfer?.phase === 'ready'
  const retry = transfer?.phase === 'failed' || transfer?.phase === 'cancelled'
  const available = newer && release?.asset
  const action = active ? 'cancel' : ready ? 'reveal' : 'start'
  const disabled = pending === action || (action === 'start' && blocked)
  const total = transfer?.total || release?.asset?.size || 0
  const received = transfer?.received ?? 0
  const progress = active && total > 0 ? `${size(received)} of ${size(total)} · ${Math.min(100, Math.floor(100 * received / total))}%` : ''

  useLayoutEffect(() => {
    // Notes and progress can push the focused action below a compact window.
    const focused = document.activeElement
    if (focused && controls.current?.contains(focused)) focused.scrollIntoView({ block: 'nearest' })
  }, [release, transfer?.phase, blocked])

  async function perform() {
    if (disabled) return
    const current = ++revision.current
    setPending(action)
    setError(undefined)
    try {
      if (action === 'cancel') await api.cancelDownload()
      else if (action === 'reveal') await api.revealDownload()
      else if (release && available) await api.downloadUpdate(release.version)
    } catch {
      // A terminal event already carries the authoritative failure message.
      if (current === revision.current) setError({
        version: release?.version,
        message: action === 'cancel' ? 'Could not cancel the download. Try again.'
          : action === 'reveal' ? 'Could not show the verified download in Finder. Check for updates again.'
            : 'Could not start the download. Check for updates again.',
      })
    } finally {
      if (current === revision.current) setPending(undefined)
    }
  }

  return <>
    {release && <section className="settings-release-notes">
      <h3>Release notes</h3>
      {release.notes ? <p dir="auto">{release.notes}</p> : <p className="muted">No notes provided for this release.</p>}
    </section>}
    {newer && !available && !active && !ready && <p className="muted">No compatible download is available for this Mac. Check again or view GitHub releases.</p>}
    {download === null && <ErrorMessage>Could not read download status. Reopen Update to try again.</ErrorMessage>}
    {(available || ready || active) && <p className="muted">This Mac app is ad hoc signed and not notarized by Apple. If macOS blocks it, stop and keep your current app. Do not bypass macOS security.</p>}
    <div className="settings-download-status" role="status" aria-atomic="true">
      {transfer && <>{transfer.version} · {pending === 'cancel' && active ? 'Cancelling download…' : status[transfer.phase]}
        {transfer.phase === 'failed' && transfer.message && <p>{transfer.message}</p>}</>}
    </div>
    {progress && <div className="settings-download-progress">
      <progress aria-label="Update download" aria-valuetext={progress} max={total} value={received} />
      <span>{progress}</span>
    </div>}
    {error && error.version === release?.version && <ErrorMessage>{error.message}</ErrorMessage>}
    <div className="settings-actions" ref={controls}>
      {/* Keep one button mounted so keyboard focus follows Cancel, Retry and Finder. */}
      {download && (available || active || ready) && <Button variant={active ? 'outline' : 'primary'}
        aria-disabled={disabled || undefined} onClick={() => void perform()}>
        {active ? <><X aria-hidden="true" /> Cancel download</>
          : ready ? <><FolderOpen aria-hidden="true" /> Show in Finder</>
            : retry ? <><RotateCw aria-hidden="true" /> Retry download</>
              : <><Download aria-hidden="true" /> Download update</>}
      </Button>}
      {actions(active || pending === 'start')}
    </div>
    {ready && <section className="settings-install">
      <h3>Install manually</h3>
      <ol>
        <li>Choose Show in Finder and double-click the verified ZIP to extract Talisman Vault.</li>
        <li>Quit Talisman Vault. Keep the previous app for rollback by moving it from Applications to a safe folder.</li>
        <li>Drag the extracted app into Applications. Open it and check the running version in Settings → About.</li>
        <li>To roll back, quit the new app, move it out of Applications and restore the previous app.</li>
      </ol>
    </section>}
  </>
}
