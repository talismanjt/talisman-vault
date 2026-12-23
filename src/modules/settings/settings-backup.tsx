import { ErrorMessage } from '@/components/shared/feedback'
import { Radio } from '@/components/ui/choice'
import { Archive, FolderDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BackupStatus, RecoveryResult } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'

interface BackupProps {
  vaultId?: string
  busy: boolean
  run: (label: string, action: () => Promise<string | undefined>) => Promise<void>
  size: (bytes: number) => string
}

const date = (value: string) => new Date(value).toLocaleString()

export function BackupControls({ vaultId, busy, run, size }: BackupProps) {
  const api = window.vault.utilities
  const [status, setStatus] = useState<BackupStatus | null>()
  const [selection, setSelection] = useState('')
  const [recovery, setRecovery] = useState<RecoveryResult>()
  const generation = useRef(0)
  useEffect(() => {
    const refresh = () => {
      const request = ++generation.current
      void api.backupStatus().then(value => {
        if (generation.current === request) setStatus(value)
      }).catch(() => { if (generation.current === request) setStatus(null) })
    }
    const stop = api.onBackupChanged(refresh)
    refresh()
    return () => { generation.current++; stop() }
  }, [api])

  if (status === undefined) return <p role="status">Reading backup history…</p>
  if (!status || vaultId && status.vaultId !== vaultId) return <ErrorMessage>Cannot verify backup settings. Reconnect the vault and reopen Storage &amp; Memory.</ErrorMessage>
  const latest = status.history[0]
  const backup = status.history.find(item => item.createdAt === selection) ?? latest
  const reference = backup && vaultId ? { vaultId, createdAt: backup.createdAt } : undefined
  return <>
    <p className="muted">The ZIP is unencrypted. Choose a private folder. Recovery extracts into a new folder outside the vault and never replaces existing files. Decide in Obsidian what to restore.</p>
    <p className="muted">{latest ? `Last backup: ${date(latest.createdAt)} · ${size(latest.bytes)}` : 'No backup recorded for this vault on this Mac.'}</p>
    {latest && !vaultId && <p className="muted">Offline preview of the last backup on this Mac. Connect the vault to manage backups.</p>}
    {status.legacy && <p className="muted">This older ZIP has no recorded vault identity. Check the path before recovery. Use Backup now before enabling a schedule.</p>}
    {latest && <details className="settings-disclosure">
      <summary>Backup history · {status.history.length}</summary>
      <p className="muted">The latest {status.retention} records per vault are kept on this Mac. ZIPs are never deleted automatically. Select a record and use Reveal backup to review and remove old copies yourself in Finder.</p>
      {status.history.map(item => <label key={item.path} className="settings-toggle">
        <span style={{ overflowWrap: 'anywhere' }}>{date(item.createdAt)} · {size(item.bytes)}<small>{item.path}</small></span>
        <Radio name="backup-history" checked={item === backup} disabled={busy} onChange={() => {
          setSelection(item.createdAt)
          setRecovery(undefined)
        }} />
      </label>)}
    </details>}
    {backup && <details className="settings-disclosure">
      <summary>Recovery preview</summary>
      <p className="muted">Recorded when the selected ZIP passed its integrity check. This preview does not inspect the current vault or restore any files.</p>
      <p className="mono">{backup.path}</p>
      {backup.contents ? <>
        <dl className="settings-values">{backup.contents.map(group => <div key={group.name}>
          <dt>{group.name}</dt><dd>{group.files} files · {group.markdown} Markdown · {size(group.bytes)} before compression</dd>
        </div>)}</dl>
        <p className="muted">{backup.excludedEntries ?? 0} excluded entries within Human and Machine. An excluded folder counts once. Vault configuration and other top-level folders are outside the archive’s scope.</p>
      </> : <p className="muted">This older backup has no recorded content counts. Create a new backup for a preview.</p>}
    </details>}
    {backup && backup !== latest && <p role="status">Selected for recovery: {date(backup.createdAt)}</p>}
    <div className="settings-actions">
      <Button variant="primary" disabled={busy || !vaultId} onClick={() => void run('Creating backup', async () => {
        if (!vaultId || !await api.backup(vaultId)) return
        generation.current++
        setStatus(await api.backupStatus())
        setSelection('')
        setRecovery(undefined)
        return 'Archive created and checked.'
      })}><Archive /> Backup now</Button>
      {backup && <Button disabled={busy || !reference} onClick={() => void run('Opening Finder', async () => {
        if (reference) await api.revealBackup(reference)
      })}>Reveal backup</Button>}
      {backup && <Button disabled={busy || !reference} onClick={() => void run('Recovering backup', async () => {
        const result = reference && await api.recoverBackup(reference)
        if (!result) return 'Recovery cancelled.'
        setRecovery(result)
        return 'Backup recovered into a new folder.'
      })}><FolderDown /> Recover backup</Button>}
    </div>
    {recovery && <dl className="settings-values">
      <div><dt>Recovered</dt><dd>{recovery.files} files · {recovery.markdown} Markdown · {size(recovery.bytes)}</dd></div>
      <div><dt>Recovery folder</dt><dd className="mono">{recovery.path}</dd></div>
    </dl>}
    <fieldset className="settings-choice" disabled={busy || !vaultId || !status.destination}>
      <legend>Automatic backups while the app is open</legend>
      <div>{([['off', 'Off'], ['daily', 'Daily'], ['weekly', 'Weekly']] as const).map(([frequency, label]) =>
        <label key={frequency}>
          <Radio name="backup-frequency" checked={status.frequency === frequency} onChange={() =>
            void run('Saving backup schedule', async () => {
              if (!vaultId || !latest) return
              const result = await api.setBackupSchedule({ vaultId, createdAt: latest.createdAt, frequency })
              if (!result) return 'Schedule unchanged.'
              generation.current++
              setStatus(result)
              return 'Backup schedule saved.'
            })} />{label}
        </label>)}</div>
    </fieldset>
    {status.destination ? <dl className="settings-values">
      <div><dt>Latest destination</dt><dd className="mono">{status.destination}</dd></div>
      {status.nextAt && <div><dt>Next due</dt><dd>{date(status.nextAt)}</dd></div>}
    </dl> : <small>Use Backup now to choose a destination first.</small>}
    {status.failedAt && <ErrorMessage>Automatic backup failed on {date(status.failedAt)}. Scheduling is off. Check the folder and free space, then use Backup now and enable the schedule again.</ErrorMessage>}
    <small>Checks run at launch and hourly while a window is open. Daily means every 24 hours; weekly means every 7 days. Backing up to a different folder turns scheduling off.</small>
  </>
}
