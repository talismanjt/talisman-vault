import { CheckCircle2, GitBranch, Settings2, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { GitHubAccount, RepositoryStatus, SourceProgress } from '../../shared/contracts.js'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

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
  return `Signed in as @${account.login}`
}

function progressLabel(progress: SourceProgress | null) {
  if (!progress) return ''
  if (progress.phase === 'awaiting-browser') return 'Waiting for GitHub in your browser…'
  if (progress.phase === 'verifying-sign-in') return 'Checking your GitHub sign-in…'
  if (progress.phase === 'cloning') return 'Cloning the source repository…'
  return 'Checking the cloned source…'
}

function SignInCode({ code }: { code: string }) {
  const [failed, setFailed] = useState(false)
  return <div className="settings-github-code">
    <p>Enter this temporary code only at https://github.com/login/device:</p>
    <code>{code}</code>
    <Button onClick={() => void window.vault.utilities.openGitHubDevice()
      .then(() => setFailed(false), () => setFailed(true))}>Open GitHub device page</Button>
    {failed && <small role="alert">Open the address above in your browser.</small>}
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

/** The Profile tab: a blank profile when signed out, the account when connected. */
export function ProfilePanel(props: GitHubProps) {
  const { repository, busy } = props
  const api = window.vault.utilities
  const [account, setAccount] = useState<GitHubAccount | null>(null)
  const [progress, setProgress] = useState<SourceProgress | null>(null)
  const signingIn = useRef<'idle' | 'pending' | 'cancelling'>('idle')
  const [check, setCheck] = useState(0)
  useEffect(() => {
    let live = true
    void api.githubAccount().then(value => {
      if (live) setAccount(value)
    }, () => { if (live) setAccount({ state: 'unavailable', reason: 'error' }) })
    const stop = api.onSourceProgress(update => {
      if (signingIn.current === 'pending' && (update.phase === 'awaiting-browser' || update.phase === 'verifying-sign-in')) {
        setProgress(update)
      }
    })
    return () => {
      live = false
      stop()
      if (signingIn.current === 'pending') void api.cancelSignIn().catch(() => undefined)
    }
  }, [api, check])

  function refresh() {
    setAccount(null)
    setCheck(value => value + 1)
  }
  async function signIn() {
    if (signingIn.current !== 'idle') return
    signingIn.current = 'pending'
    setProgress({ phase: 'awaiting-browser' })
    try {
      const next = await api.signIn()
      setAccount(next.state === 'signed-out' && !next.reason ? { state: 'signed-out', reason: 'failed' } : next)
    } catch {
      setAccount({ state: 'signed-out', reason: 'failed' })
    } finally {
      signingIn.current = 'idle'
      setProgress(null)
    }
  }
  function cancel() {
    signingIn.current = 'cancelling'
    setProgress(current => current && { phase: current.phase })
    void api.cancelSignIn().catch(() => {
      if (signingIn.current === 'cancelling') signingIn.current = 'pending'
    })
  }
  return <div className="settings-panel settings-profile">
    <h2>Profile</h2>
    {progress ? <>
      <p role="status">{progressLabel(progress)}</p>
      {progress.code && <SignInCode code={progress.code} />}
      <div className="settings-actions"><Button onClick={cancel}>Cancel</Button></div>
    </> : !account || account.state === 'unavailable' ? <div className="settings-profile-blank">
      <span className="settings-profile-avatar" aria-hidden="true"><UserRound /></span>
      <div>
        <strong role="status">{accountLabel(account)}</strong>
        <p className="muted">{!account ? 'Reading the GitHub CLI session on this Mac.'
          : account.reason === 'gh-missing'
            ? 'Install the GitHub CLI to sign in. Public updates work without it.'
            : 'Could not verify your account. Check your connection and try again.'}</p>
      </div>
      {account?.state === 'unavailable' && <>
        {account.reason === 'gh-missing' && <Button disabled={!!busy} onClick={props.onOpenCli}>Open install guide</Button>}
        <Button onClick={refresh}>Retry</Button>
      </>}
    </div> : account.state === 'signed-out' ? <div className="settings-profile-blank">
      <span className="settings-profile-avatar" aria-hidden="true"><UserRound /></span>
      <div>
        <strong role="status">{accountLabel(account)}</strong>
        <p className="muted">Sign in to show your GitHub profile. Public updates do not require an account.</p>
      </div>
      <Button variant="primary" disabled={!!busy} onClick={() => void signIn()}>{account.reason ? 'Retry' : 'Sign in with GitHub'}</Button>
    </div> : <div className="settings-profile-account">
      <span className="settings-profile-avatar" aria-hidden="true">{account.login.slice(0, 1).toUpperCase()}</span>
      <div>
        <strong>{account.name || `@${account.login}`}</strong>
        <p className="muted">{account.name && `@${account.login} · `}Signed in with the GitHub CLI</p>
      </div>
      <Badge role="status" variant="outline"><CheckCircle2 aria-hidden="true" /> GitHub connected</Badge>
    </div>}
    {account?.state === 'signed-in' && <>
      <dl className="settings-values">
        <div><dt>Source repository</dt><dd className="mono">{repository?.path ?? 'Not connected'}</dd></div>
        {repository && <div><dt>Source state</dt><dd>{repository.ahead} ahead · {repository.behind} behind · {repository.head.slice(0, 10)}</dd></div>}
      </dl>
      <div className="settings-actions">
        {!repository && <Button variant="primary" disabled={!!busy} onClick={props.onConnect}>Connect source repository</Button>}
        <Button disabled={!!busy} onClick={() => props.onOpenProfile(account.login)}>Open GitHub profile</Button>
        <Button disabled={!!busy} onClick={refresh}>Refresh profile</Button>
      </div>
    </>}
  </div>
}
