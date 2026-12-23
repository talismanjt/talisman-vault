import { ErrorMessage } from '@/components/shared/feedback'
import { CheckCircle2, ExternalLink, GitBranch, Settings2, UserRound } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { GitHubAccount, RepositoryStatus, SourceProgress } from '../../../shared/contracts.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface GitHubProps {
  repository: RepositoryStatus | null
  busy: string
  onConnect: () => void
  onOpenProfile: (login: string) => void
  onOpenCli: () => void
}

function accountLabel(account: GitHubAccount | null) {
  if (!account) return 'Checking GitHub…'
  if (account.state === 'signed-out') {
    if (account.reason === 'expired') return 'GitHub sign-in expired'
    if (account.reason === 'cancelled') return 'Sign-in cancelled'
    if (account.reason === 'failed') return 'Sign-in did not complete.'
    return 'Not signed in'
  }
  if (account.state === 'unavailable') {
    if (account.reason === 'offline') return 'GitHub is offline or unreachable'
    return account.reason === 'gh-missing' ? 'GitHub CLI not found' : 'GitHub could not be checked'
  }
  return account.name || `@${account.login}`
}

function progressLabel(progress: SourceProgress | null) {
  if (!progress) return ''
  if (progress.phase === 'awaiting-browser') return progress.code
    ? 'Approve the request in your browser, then return here.' : 'Requesting a code from GitHub…'
  if (progress.phase === 'verifying-sign-in') return 'Checking your GitHub sign-in…'
  if (progress.phase === 'cloning') return 'Cloning the source repository…'
  return 'Checking the cloned source…'
}

function SignInCode({ code, attemptId, browserFailed }: { code: string; attemptId: number; browserFailed?: boolean }) {
  const [manualFailed, setManualFailed] = useState<boolean>()
  return <div className="settings-github-code wrap-anywhere">
    <p>Enter this code only at <strong>https://github.com/login/device</strong></p>
    <Input aria-label="Temporary GitHub code" value={code} readOnly autoComplete="off"
      spellCheck={false} onFocus={event => event.currentTarget.select()} />
    {(manualFailed ?? browserFailed) && <ErrorMessage>The browser did not open. Try again or type the address above in your browser.</ErrorMessage>}
    <Button onClick={() => void window.vault.utilities.openGitHubDevice(attemptId)
      .then(() => setManualFailed(false), () => setManualFailed(true))}>Open GitHub device page <ExternalLink aria-hidden="true" /></Button>
    <small className="muted">Keep Profile open while you approve. Never share this code.</small>
  </div>
}

/** Public source setup never depends on the optional Profile session. */
export function SourceConnection(props: Pick<GitHubProps, 'repository' | 'busy' | 'onConnect'> & {
  progress: SourceProgress | null
  unavailable: boolean
  onChoose: () => void
}) {
  const { repository, busy, progress, unavailable } = props
  const working = progress?.phase === 'cloning' || progress?.phase === 'verifying-clone' ? progressLabel(progress) : ''
  return <div className="settings-github" aria-busy={!!working || undefined}>
    <div className="settings-github-identity">
      <span className="settings-github-mark" aria-hidden="true"><GitBranch /></span>
      <div>
        <strong>{unavailable ? 'Saved source unavailable' : 'Official public source'}</strong>
        <small role="status">{working || (repository ? 'Updates use this checkout without signing in.'
          : 'Connect the app-managed copy or choose an existing official clone outside Obsidian.')}</small>
      </div>
      {repository && <Badge variant="outline"><CheckCircle2 aria-hidden="true" /> Source connected</Badge>}
    </div>
    <div className="settings-actions">
      {!repository && <Button variant="primary" disabled={!!busy} onClick={props.onConnect}>Connect source repository</Button>}
      <Button disabled={!!busy} onClick={props.onChoose}><Settings2 aria-hidden="true" /> {repository ? 'Change repository' : 'Choose repository'}</Button>
    </div>
  </div>
}

// Keep attempts distinct even when leaving and reopening Profile.
let nextAttempt = 0

export function ProfilePanel(props: GitHubProps) {
  const { repository, busy } = props
  const api = window.vault.utilities
  const [account, setAccount] = useState<GitHubAccount | null>(null)
  const [progress, setProgress] = useState<SourceProgress | null>(null)
  const signingIn = useRef<number | null>(null)
  const cancelRequested = useRef<'waiting' | 'verifying' | null>(null)
  const [cancelFailed, setCancelFailed] = useState(false)
  const restoreFocus = useRef(false)
  const status = useRef<HTMLElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const [check, setCheck] = useState(0)
  useEffect(() => {
    let live = true
    void api.githubAccount().then(value => {
      if (live) setAccount(value)
    }, () => { if (live) setAccount({ state: 'unavailable', reason: 'error' }) })
    const stop = api.onSourceProgress(update => {
      if (signingIn.current !== update.attemptId || cancelRequested.current) return
      if (update.phase === 'verifying-sign-in') setProgress({ phase: update.phase })
      if (update.phase === 'awaiting-browser') setProgress(current => {
        if (current?.phase !== 'awaiting-browser') return current
        return update.browserFailed ? { ...current, browserFailed: true } : update
      })
    })
    return () => {
      live = false
      stop()
      const id = signingIn.current
      signingIn.current = null
      if (id !== null) void api.cancelSignIn(id).catch(() => undefined)
    }
  }, [api, check])

  useLayoutEffect(() => {
    // Only move focus when our own control disappeared, never on tab entry.
    if (!restoreFocus.current) return
    const pending = progress || !account
    if (document.activeElement === document.body || document.activeElement === status.current) {
      (pending ? status : action).current?.focus()
    }
    if (!pending) restoreFocus.current = false
  }, [account, progress])

  function refresh() {
    restoreFocus.current = true
    setAccount(null)
    setCheck(value => value + 1)
  }
  async function signIn() {
    if (signingIn.current !== null) return
    const id = ++nextAttempt
    signingIn.current = id
    setCancelFailed(false)
    restoreFocus.current = true
    setProgress({ phase: 'awaiting-browser', attemptId: id })
    try {
      const next = await api.signIn(id)
      if (signingIn.current !== id) return
      // The CLI may already have accepted the browser approval before Cancel.
      if (cancelRequested.current === 'verifying') refresh()
      else setAccount(next.state === 'signed-out' && !next.reason ? { state: 'signed-out', reason: 'failed' } : next)
    } catch {
      if (signingIn.current === id) setAccount({ state: 'signed-out', reason: 'failed' })
    } finally {
      if (signingIn.current === id) {
        signingIn.current = null
        cancelRequested.current = null
        setProgress(null)
      }
    }
  }
  function cancel() {
    const id = signingIn.current
    if (id === null || !progress) return
    cancelRequested.current = progress.phase === 'verifying-sign-in' ? 'verifying' : 'waiting'
    setCancelFailed(false)
    setProgress({ phase: progress.phase })
    void api.cancelSignIn(id).catch(() => {
      if (signingIn.current === id) setCancelFailed(true)
    })
  }
  return <div className="settings-panel settings-profile">
    <h2>Profile</h2>
    <div className={account?.state === 'signed-in' ? 'settings-profile-account' : 'settings-profile-blank'}>
      <span className="settings-profile-avatar" aria-hidden="true">
        {account?.state === 'signed-in' ? account.login.slice(0, 1).toUpperCase() : <UserRound />}
      </span>
      <div className="wrap-anywhere">
        <strong ref={status} role="status" tabIndex={-1}>{progress
          ? cancelRequested.current ? cancelFailed ? 'Could not cancel. Try again.' : 'Cancelling sign-in…' : progressLabel(progress)
          : accountLabel(account)}</strong>
        {!account && <p className="muted">Checking the GitHub CLI session on this Mac.</p>}
        {account?.state === 'signed-in' && <p className="muted">{account.name && `@${account.login} · `}Verified with GitHub CLI</p>}
        {account?.state === 'unavailable' && <p className="muted">{account.reason === 'gh-missing'
          ? 'Install GitHub CLI, then retry to check your session.' : 'Check your connection and try again.'}</p>}
        {!progress && account?.state === 'signed-out' && <p className="muted">{account.reason === 'expired'
          ? 'Retry to request a new code.'
          : 'Sign in to show your GitHub name and handle here. You’ll approve a code in your browser.'}</p>}
      </div>
      {account?.state === 'signed-in' && <Badge variant="outline"><CheckCircle2 aria-hidden="true" /> GitHub connected</Badge>}
    </div>
    {progress ? <>
      {progress.code && progress.attemptId && <SignInCode code={progress.code} attemptId={progress.attemptId} browserFailed={progress.browserFailed} />}
      <div className="settings-actions"><Button disabled={!!cancelRequested.current && !cancelFailed} onClick={cancel}>Cancel</Button></div>
    </> : account && <>
      <p className="muted">GitHub CLI manages a shared session on this Mac. {account.state === 'signed-in' && 'After switching accounts there, refresh your profile.'}</p>
      {account.state !== 'signed-in' && <>
        <div className="settings-actions">
          {account.state === 'unavailable' ? <>
            {account.reason === 'gh-missing' && <Button disabled={!!busy} onClick={props.onOpenCli}>Open install guide</Button>}
            <Button ref={action} onClick={refresh}>Retry</Button>
          </> : <Button ref={action} variant="primary" disabled={!!busy} onClick={() => void signIn()}>
            {account.reason ? 'Retry' : 'Sign in with GitHub'} <ExternalLink aria-hidden="true" />
          </Button>}
        </div>
        <small>Public downloads, release checks and source setup work without signing in.</small>
      </>}
    </>}
    {account?.state === 'signed-in' && <>
      <dl className="settings-values">
        <div><dt>Source repository</dt><dd className="mono">{repository?.path ?? 'Not connected'}</dd></div>
        {repository && <div><dt>Source state</dt><dd>{repository.ahead} ahead · {repository.behind} behind · {repository.head.slice(0, 10)}</dd></div>}
      </dl>
      <div className="settings-actions">
        {!repository && <Button variant="primary" disabled={!!busy} onClick={props.onConnect}>Connect source repository</Button>}
        <Button ref={action} disabled={!!busy} onClick={() => props.onOpenProfile(account.login)}>Open GitHub profile</Button>
        <Button disabled={!!busy} onClick={refresh}>Refresh profile</Button>
      </div>
    </>}
  </div>
}
