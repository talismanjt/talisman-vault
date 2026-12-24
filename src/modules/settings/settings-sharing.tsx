import { useRef, useState } from 'react'
import { ErrorMessage } from '@/components/shared/feedback'
import { Button } from '@/components/ui/button'
import type { SharingReport } from '../../../shared/memory'

type Share = SharingReport['shared'][number]

export function SharingControls({ vaultId }: { vaultId?: string }) {
  const [report, setReport] = useState<SharingReport>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const check = useRef<HTMLButtonElement>(null)

  async function review(stop?: Share) {
    if (busy) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      if (stop) {
        await window.vault.stopSharing(stop.vaultId, stop.id)
        setNotice(`Stopped sharing ${stop.project}. Previously received copies may remain with clients.`)
        setReport(undefined)
        check.current?.focus()
      }
      setReport(await window.vault.reviewSharing())
    } catch {
      setError('Could not verify sharing. Check the app profile and reload the list. Disable the connection in your MCP client if needed.')
    } finally { setBusy(false) }
  }

  return <>
    <div className="settings-actions">
      <Button ref={check} aria-disabled={busy || undefined} onClick={() => void review()}>
        {report ? 'Refresh shared snapshots' : 'Review shared snapshots'}
      </Button>
      {report && <Button disabled={busy} onClick={() => {
        setReport(undefined)
        setError('')
        setNotice('')
        check.current?.focus()
      }}>Hide list</Button>}
    </div>
    <div role="status">{busy ? 'Checking local snapshots…' : notice ||
      (report && `${report.shared.length} shared ${report.shared.length === 1 ? 'snapshot' : 'snapshots'} found.`)}</div>
    {error && <ErrorMessage>{error}</ErrorMessage>}
    {!!report?.unavailable && <ErrorMessage>Could not check {report.unavailable} vault(s). Check the profile’s snapshot files and permissions.</ErrorMessage>}
    {!!report?.shared.length && <>
      <p className="muted">Match the vault ID to the start of the folder name in your MCP configuration. Stopping sharing prevents future reads of that snapshot.</p>
      <ul className="settings-shares">
        {report.shared.map(share => <li key={`${share.vaultId}:${share.id}`}>
          <div><strong>{share.project}</strong><small>
            {share.vaultId === vaultId ? 'Connected vault' : 'Vault'} · {share.vaultId.slice(0, 12)} · {new Date(share.exportedAt).toLocaleString()}
          </small></div>
          <Button aria-disabled={busy || undefined} onClick={() => void review(share)}>
            Stop sharing<span className="sr-only"> {share.project} · {share.vaultId.slice(0, 12)}</span>
          </Button>
        </li>)}
      </ul>
    </>}
  </>
}
