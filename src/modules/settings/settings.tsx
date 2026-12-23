import { ErrorMessage } from '@/components/shared/feedback'
import { Checkbox, Radio } from '@/components/ui/choice'
import { Input } from '@/components/ui/input'
import { Archive, Bell, Database, GitBranch, Info, Monitor, RefreshCw, UserRound } from 'lucide-react'
import { Tabs } from '@/components/ui/tabs'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type {
  AppInfo, AutoUpdatePreference, ReleaseInfo,
  RepositoryStatus, SourceProgress, StorageReport, VaultSnapshot,
} from '../../../shared/contracts.js'
import { newerVersion } from '../../../shared/version.js'
import type { Preferences } from '@/hooks/use-preferences'
import { AboutCredits, AboutIdentity, AboutNotes } from './settings-about'
import { BackupControls } from './settings-backup'
import { AboutGuide } from './settings-guide'
import { ProfilePanel, SourceConnection } from './settings-profile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import './settings.css'

interface SettingsProps {
  preferences: Preferences
  onChange: (value: Preferences) => void
  snapshot: VaultSnapshot | null
  onChoose: () => void
  onRefresh: () => void
}

const Appearance = lazy(() => import('./appearance'))
type ToggleKey = 'refreshOnFocus' | 'notifyDue' | 'notifyHealth' | 'notifySchedule'
const tabs = [
  ['appearance', 'Appearance', Monitor], ['vault', 'Vault & Sync', Database],
  ['storage', 'Storage & Memory', Archive], ['notifications', 'Notifications', Bell],
  ['profile', 'Profile', UserRound], ['updates', 'Update', GitBranch], ['about', 'About', Info],
] as const
// Keep Arrow keys aligned with the vertical rail or narrow, horizontal tab list.
const narrowTabs = '(max-width: 900px)'
const horizontalTabs = () => window.matchMedia(narrowTabs).matches
function subscribeToTabLayout(change: () => void) {
  const media = window.matchMedia(narrowTabs)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}
const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
function size(bytes: number) {
  const i = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024))))
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(bytes / 1024 ** i)} ${units[i]}`
}
const date = (value: string) => new Date(value).toLocaleString()

function Panel({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="settings-panel"><h2>{title}</h2>{description && <p className="muted">{description}</p>}{children}</section>
}

export function Settings({ preferences, onChange, snapshot, onChoose, onRefresh }: SettingsProps) {
  const api = window.vault.utilities
  const [tab, setTab] = useState('appearance')
  const [measurement, setMeasurement] = useState<{ report: StorageReport; indexedAt: string }>()
  const [memory, setMemory] = useState<{ name: string; bytes: number }[]>([])
  const [repo, setRepo] = useState<RepositoryStatus | null>(null)
  const [repoUnavailable, setRepoUnavailable] = useState(false)
  const [release, setRelease] = useState<ReleaseInfo>()
  const [lastChecked, setLastChecked] = useState<number>()
  const [releaseFailed, setReleaseFailed] = useState(false)
  const [appInfo, setAppInfo] = useState<AppInfo | null>()
  const [busy, setBusy] = useState('')
  const horizontal = useSyncExternalStore(subscribeToTabLayout, horizontalTabs)
  const lock = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [autoUpdate, setAutoUpdatePreference] = useState<AutoUpdatePreference>()
  const [sourceProgress, setSourceProgress] = useState<SourceProgress | null>(null)
  const [updateNotice, setUpdateNotice] = useState('')
  const storage = measurement?.indexedAt === snapshot?.scannedAt ? measurement?.report : undefined

  useEffect(() => {
    let live = true
    void api.appInfo().then(value => {
      if (!live) return
      setAppInfo(value)
      setRelease(current => current ?? value.lastRelease)
      setLastChecked(current => current ?? value.lastUpdateCheck)
    }).catch(() => { if (live) setAppInfo(null) })
    void api.repository().then(value => { if (live) setRepo(current => current ?? value) })
      .catch(() => { if (live) setRepoUnavailable(true) })
    void api.autoUpdate().then(value => { if (live) setAutoUpdatePreference(value) })
      .catch(() => { if (live) setUpdateNotice('Could not read the saved update preference. Automatic checks are paused.') })
    return () => { live = false }
  }, [api])

  useEffect(() => {
    const stopProgress = api.onSourceProgress(progress => {
      if (progress.phase === 'cloning' || progress.phase === 'verifying-clone') setSourceProgress(progress)
    })
    const stopUpdate = api.onUpdateEvent(event => {
      if (event.kind === 'checked') {
        if (event.release) {
          setRelease(event.release)
          setLastChecked(Date.now())
          setReleaseFailed(false)
          setUpdateNotice('')
        }
      } else {
        setReleaseFailed(true)
        setUpdateNotice(event.message)
      }
    })
    return () => { stopProgress(); stopUpdate() }
  }, [api])

  useEffect(() => {
    if (tab !== 'storage') return
    let live = true
    if (snapshot) void api.storage().then(report => { if (live) setMeasurement({ report, indexedAt: snapshot.scannedAt }) }).catch(() => {
      if (live) setError('Storage details could not be read. Try Rescan.')
    })
    void api.memory().then(value => { if (live) setMemory(value) }).catch(() => undefined)
    return () => { live = false }
  }, [api, snapshot, tab])

  async function run(label: string, action: () => Promise<string | undefined>) {
    if (lock.current) return
    lock.current = true
    setBusy(label)
    setError('')
    setMessage('')
    try {
      setMessage(await action() ?? '')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : `${label} failed.`)
    } finally {
      setSourceProgress(null)
      setBusy('')
      lock.current = false
    }
  }

  const connectSource = () => void run('Connecting source', async () => {
    const status = await api.connectSource()
    if (!status) return 'Source connection cancelled.'
    setRepo(status)
    setRepoUnavailable(false)
    return 'Source repository connected.'
  })
  const chooseRepository = () => void run('Choosing repository', async () => {
    const result = await api.chooseRepository()
    if (!result) return 'Repository selection cancelled.'
    setRepo(result)
    setRepoUnavailable(false)
    return 'Source repository connected.'
  })
  async function refreshSource() {
    // Sync may succeed before a cancellation, build failure or tag mismatch.
    try {
      setRepo(await api.repository())
      setRepoUnavailable(false)
    } catch {
      setRepo(null)
      setRepoUnavailable(true)
    }
  }

  function toggle(key: ToggleKey, title: string, description: string) {
    return <label className="settings-toggle"><span><strong>{title}</strong><small>{description}</small></span>
      <Checkbox role="switch" checked={preferences[key]}
        onChange={event => onChange({ ...preferences, [key]: event.currentTarget.checked })} />
    </label>
  }
  const repoCounts = repo ? `${repo.ahead} ahead · ${repo.behind} behind` : ''
  const version = appInfo?.version
  const releaseNewer = !!(version && release && newerVersion(release.version, version))

  function releasePanel(about = false) {
    return <Panel title={about ? 'Published releases' : 'Update'} description="Check public stable releases without signing in, installing GitHub CLI or connecting a repository.">
      <dl className="settings-values">
        {!about && <div><dt>Running version</dt><dd>{version ?? (appInfo === null ? 'Unavailable' : 'Reading…')}
          {appInfo?.sourceCommit ? ` · ${appInfo.sourceCommit.slice(0, 10)}` : ''}</dd></div>}
        {appInfo?.pendingRestart && <div><dt>Restart required</dt><dd>Installed v{appInfo.pendingRestart} · Quit and reopen to finish.</dd></div>}
        <div><dt>Latest published release</dt><dd>{release?.version ?? (releaseFailed ? 'Check unavailable' : 'Not checked')}{releaseFailed && release ? ' · Last known' : ''}</dd></div>
        <div><dt>Last successful check</dt><dd>{lastChecked ? new Date(lastChecked).toLocaleString() : 'Not yet checked'}</dd></div>
      </dl>
      {!releaseFailed && release && version && <Badge variant="outline">{releaseNewer ? 'Newer release available' : 'No newer release found'}</Badge>}
      {updateNotice && <p className="muted" role="status">{updateNotice}</p>}
      <div className="settings-actions">
        <Button disabled={!!busy} onClick={() => void run('Checking releases', async () => {
          setUpdateNotice('')
          try {
            setRelease(await api.release())
            setLastChecked(Date.now())
            setReleaseFailed(false)
          } catch (reason) {
            setReleaseFailed(true)
            throw reason
          }
          return 'Release check finished.'
        })}><RefreshCw aria-hidden="true" /> {about ? 'Check latest release' : 'Check for updates'}</Button>
        <Button disabled={!!busy} onClick={() => void run('Opening releases', async () => { await api.openReleases() })}>Open GitHub releases</Button>
        {about && <Button disabled={!!busy} onClick={() => void run('Opening release notes', async () => { await api.openAboutLink('latest-release') })}>
          Latest notes on GitHub
        </Button>}
      </div>
      {about && <p className="muted">A published release is separate from the version installed on this Mac.</p>}
    </Panel>
  }

  return <Tabs.Root orientation={horizontal ? 'horizontal' : 'vertical'} value={tab}
    onValueChange={value => { setTab(value); setError(''); setMessage('') }} className="settings">
    <Tabs.List className="settings-tabs" aria-label="Settings sections">
      {tabs.map(([id, label, Icon]) => <Tabs.Trigger key={id} className="settings-tab" value={id}><Icon size={17} aria-hidden="true" />{label}</Tabs.Trigger>)}
    </Tabs.List>
    <div className="settings-content">
      <div className="settings-live" role="status">{busy ? `${busy}…` : message}</div>
      {error && <ErrorMessage className="notice notice-error">{error}</ErrorMessage>}
      <Tabs.Content value="appearance">
        <Suspense fallback={<p role="status">Opening Appearance…</p>}>
          <Appearance preferences={preferences} onChange={onChange} />
        </Suspense>
      </Tabs.Content>
      <Tabs.Content value="vault">
        <Panel title="Vault & Sync" description="Rescans read local Obsidian files and leave original notes unchanged.">
          <dl className="settings-values"><div><dt>Connected vault</dt><dd>{snapshot?.vaultName ?? 'None'}</dd></div>
            <div><dt>Last indexed</dt><dd>{snapshot ? date(snapshot.scannedAt) : '—'}</dd></div></dl>
          {toggle('refreshOnFocus', 'Refresh when returning to the app', 'Rescan Obsidian when the window regains focus.')}
          <div className="settings-actions"><Button onClick={onChoose}>Choose vault</Button><Button onClick={onRefresh} disabled={!snapshot}><RefreshCw /> Refresh index</Button></div>
        </Panel>
      </Tabs.Content>
      <Tabs.Content value="storage">
        <Panel title="Obsidian storage" description="Logical sizes, including configuration. Local disk usage can differ for iCloud files.">
          {storage && snapshot ? <>
            <div className="settings-metric"><strong>{size(storage.bytes)}</strong><span>{storage.files} files · {storage.markdown} Markdown</span></div>
            <div className="settings-chart" aria-hidden="true">{storage.groups.filter(group => group.bytes > 0).map((group, index) =>
              <span key={group.name} data-color={index % 5} style={{ flexGrow: group.bytes, flexBasis: 0 }} />)}</div>
            <dl className="settings-values">{storage.groups.map((group, index) => <div key={group.name}>
              <dt><i className="settings-dot" data-color={index % 5} aria-hidden="true" />{group.name} <small>{group.files} files</small></dt><dd>{size(group.bytes)}</dd>
            </div>)}
              <div><dt>Free space on vault volume</dt><dd>{storage.freeBytes === null ? 'Unknown' : size(storage.freeBytes)}</dd></div>
              <div><dt>Skipped entries</dt><dd>{storage.skipped}</dd></div></dl>
            <p className="muted">Measured {date(storage.scannedAt)}</p>
          </> : <p className="muted">{snapshot ? 'Storage measurements are not available yet.' : 'Connect a vault to measure storage.'}</p>}
          <Button disabled={!!busy || !snapshot} onClick={() => void run('Scanning storage', async () => {
            if (snapshot) setMeasurement({ report: await api.storage(), indexedAt: snapshot.scannedAt })
            setMemory(await api.memory())
            return 'Storage and memory measurements refreshed.'
          })}><RefreshCw /> Rescan</Button>
        </Panel>
        <Panel title="Application memory" description="Working-set memory by process; shared pages can appear in more than one process.">
          <dl className="settings-values">{memory.map((item, index) => <div key={`${item.name}:${index}`}><dt>{item.name}</dt><dd>{size(item.bytes)}</dd></div>)}</dl>
        </Panel>
        <Panel title="Backup & Recovery" description="Save a verified archive of eligible Human and Machine content to a folder outside Obsidian. Hidden, credential-like and generated cache paths are excluded.">
          <BackupControls key={snapshot?.vaultId} vaultId={snapshot?.vaultId} busy={!!busy} run={run} size={size} />
        </Panel>
      </Tabs.Content>
      <Tabs.Content value="notifications">
        <Panel title="Notifications" description="Allow Talisman Vault in macOS System Settings → Notifications. Checks run while the app is open and resume on launch. Alerts omit titles and note text.">
          {toggle('notifySchedule', 'Scheduled card alerts', 'Set a reminder on a timed card. Missed alerts are grouped on return.')}
          {toggle('notifyDue', 'Planner due reminders', 'Notify once a day when an open Human planner card is due or overdue.')}
          {toggle('notifyHealth', 'Recorded health alerts', 'Notify once a day when a dated check from today reports a warning or failure.')}
          <fieldset className="settings-actions">
            <legend>Quiet hours · local time</legend>
            <label>From <Input controlSize="default" type="time" value={preferences.quietStart} onChange={event => onChange({ ...preferences, quietStart: event.target.value })} /></label>
            <label>Until <Input controlSize="default" type="time" value={preferences.quietEnd} onChange={event => onChange({ ...preferences, quietEnd: event.target.value })} /></label>
            <Button onClick={() => onChange({ ...preferences, quietStart: '', quietEnd: '' })}>Clear quiet hours</Button>
          </fieldset>
          <small>Enter two different times to pause automatic alerts. Test notifications bypass quiet hours.</small>
          <Button disabled={!!busy} onClick={() => void run('Sending notification', async () =>
            await api.notify('test') ? 'Test notification requested. Check macOS notification settings if it does not appear.' : 'Notifications are unavailable or were requested too recently.')}>
            <Bell /> Send test notification
          </Button>
        </Panel>
      </Tabs.Content>
      <Tabs.Content value="updates">
        {releasePanel()}
        <section className="settings-panel">
          <fieldset className="settings-choice" disabled={!!busy || !autoUpdate}>
            <legend>Keep Talisman Vault up to date</legend>
            <div>
              {([['off', 'Off'], ['check', 'Check automatically']] as const).map(([value, label]) =>
                <label key={value}>
                  <Radio name="auto-update" checked={autoUpdate === value} onChange={() =>
                    void run('Saving update preference', async () => {
                      setAutoUpdatePreference(await api.setAutoUpdate(value))
                      return 'Update preference saved.'
                    })} />
                  {label}
                </label>)}
            </div>
          </fieldset>
          <p className="muted">Checks run when enabled, at launch when due and daily while the app is open. The previous Install automatically setting now checks only. Off still allows manual checks.</p>
        </section>
        <Panel title="Source & installation" description="Update asks before syncing a clean checkout and again before building and installing a newer stable release.">
          <dl className="settings-values">
            <div><dt>Source repository</dt><dd className="mono">{repo?.path ?? 'Not connected'}</dd></div>
            {repo && <div><dt>Source state</dt><dd>{repoCounts}{repo.dirty ? ' · Uncommitted changes' : ''} · {repo.head.slice(0, 10)}</dd></div>}
          </dl>
          <SourceConnection repository={repo} unavailable={!repo && repoUnavailable} busy={busy} progress={sourceProgress}
            onConnect={connectSource} onChoose={chooseRepository} />
          <div className="settings-actions">
            <Button variant="primary" disabled={!!busy || !repo || !!appInfo?.pendingRestart} onClick={() => void run('Updating', async () => {
              const result = await api.update().catch(async reason => {
                await refreshSource()
                throw reason
              })
              if (!result) {
                await refreshSource()
                return 'Update cancelled.'
              }
              setRepo(result.repository)
              if (result.release) {
                setRelease(result.release)
                setReleaseFailed(false)
              }
              if (result.installed) setAppInfo(await api.appInfo())
              if (result.installed) return result.installed.restarting
                ? `Installed v${result.installed.version}. Restarting…`
                : `Installed v${result.installed.version} at ${result.installed.path}.`
              if (result.repository.dirty) return 'Local changes were kept; nothing was installed.'
              if (result.repository.ahead > 0) return 'Local commits are ahead; nothing was installed.'
              if (!appInfo?.packaged) return 'Source checked. This session runs from source, so no app was installed.'
              return result.synced ? 'Source updated. No newer stable release was installed.' : 'No newer stable release was installed.'
            })}>Update</Button>
          </div>
          {!repo && <p className="muted">Connect a source repository to update.</p>}
        </Panel>
      </Tabs.Content>
      <Tabs.Content value="profile">
        <ProfilePanel repository={repo} busy={busy} onConnect={connectSource}
          onOpenProfile={login => void run('Opening GitHub profile', async () => { await api.openGitHubProfile(login) })}
          onOpenCli={() => void run('Opening GitHub CLI', async () => { await api.openAboutLink('github-cli') })} />
      </Tabs.Content>
      <Tabs.Content value="about" className="settings-about">
        <AboutIdentity info={appInfo} latest={release?.version} />
        <AboutGuide />
        {releasePanel(true)}
        <AboutNotes version={version} latest={release?.version} />
        <AboutCredits packaged={appInfo?.packaged} busy={!!busy} onOpen={link => void run('Opening link', async () => { await api.openAboutLink(link) })} />
      </Tabs.Content>
    </div>
  </Tabs.Root>
}
