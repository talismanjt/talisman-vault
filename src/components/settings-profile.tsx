import { CheckCircle2, ClipboardCopy, GitBranch, RefreshCw, UserRound } from 'lucide-react'
import { useState } from 'react'
import type { GitHubAccount, GitHubProfile, RepositoryStatus, SourceProgress } from '../../shared/contracts.js'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

interface GitHubProps {
  account: GitHubAccount | null
  profile: GitHubProfile | null
  repository: RepositoryStatus | null
  busy: string
  progress: SourceProgress | null
  onSignIn: () => void
  onConnect: () => void
  onRefresh: () => void
  onOpenProfile: () => void
  onOpenCli: () => void
}

function accountLabel(account: GitHubAccount | null) {
  if (!account) return 'Checking GitHub…'
  if (account.state === 'signed-out') return 'Not signed in'
  if (account.state === 'unavailable') {
    return account.reason === 'gh-missing' ? 'GitHub CLI not found' : 'GitHub could not be checked'
  }
  return account.login ? `Signed in as @${account.login}` : 'Signed in'
}

function progressLabel(progress: SourceProgress | null) {
  if (!progress) return ''
  if (progress.phase === 'awaiting-browser') return 'Waiting for GitHub in your browser…'
  if (progress.phase === 'verifying-sign-in') return 'Checking your GitHub sign-in…'
  if (progress.phase === 'cloning') return 'Cloning the source repository…'
  return 'Checking the cloned source…'
}

function SignInCode({ progress }: { progress: SourceProgress | null }) {
  const [copied, setCopied] = useState('')
  const code = progress?.code
  if (!code) return null
  return <div className="settings-github-code">
    <p><GitBranch aria-hidden="true" /> Enter this code on the GitHub page that opened:</p>
    <code>{code}</code>
    <Button onClick={() => void navigator.clipboard?.writeText(code)
      .then(() => setCopied('Code copied.'))
      .catch(() => setCopied('GitHub CLI already copied it to your clipboard.'))}>
      <ClipboardCopy aria-hidden="true" /> Copy code
    </Button>
    {copied && <small role="status">{copied}</small>}
  </div>
}

/** Compact connection block shown at the top of the Update tab. */
export function GitHubConnection(props: GitHubProps) {
  const { account, repository, busy, progress } = props
  const working = progressLabel(progress)
  const unavailable = account?.state === 'unavailable'
  return <div className="settings-github" aria-busy={!account || !!working || undefined}>
    <div className="settings-github-identity">
      <span className="settings-github-mark" aria-hidden="true">{account?.state === 'signed-in' && account.login
        ? account.login.slice(0, 1).toUpperCase() : <GitBranch />}</span>
      <div>
        <strong>{accountLabel(account)}</strong>
        <small>{working || (account?.state === 'signed-in'
          ? repository ? 'Updates can use this account.' : 'Connect a source repository to update.'
          : account?.state === 'signed-out' ? 'Sign in to make updating easier.' : '')}</small>
      </div>
      {account?.state === 'signed-in' && repository && <Badge variant="outline"><CheckCircle2 aria-hidden="true" /> Source connected</Badge>}
    </div>
    <SignInCode progress={progress} />
    <div className="settings-actions">
      {!account || working
        ? null
        : unavailable
          ? <Button onClick={account.reason === 'gh-missing' ? props.onOpenCli : props.onRefresh}>
            {account.reason === 'gh-missing' ? 'Open install guide' : <><RefreshCw aria-hidden="true" /> Check again</>}
          </Button>
          : account.state === 'signed-out'
            ? <Button variant="primary" disabled={!!busy} onClick={props.onSignIn}>Sign in with GitHub</Button>
            : !repository
              ? <Button variant="primary" disabled={!!busy} onClick={props.onConnect}>Connect source repository</Button>
              : null}
    </div>
  </div>
}

/** The Profile tab: a blank profile when signed out, the account when connected. */
export function ProfilePanel(props: GitHubProps) {
  const { account, profile, repository, busy, progress } = props
  const working = progressLabel(progress)
  const login = account?.state === 'signed-in' ? account.login ?? profile?.login ?? null : null
  return <div className="settings-panel settings-profile" aria-busy={!account || !!working || undefined}>
    <h2>Profile</h2>
    {!account || account.state === 'unavailable' ? <div className="settings-profile-blank">
      <span className="settings-profile-avatar" aria-hidden="true"><UserRound /></span>
      <div>
        <strong>{accountLabel(account)}</strong>
        <p className="muted">{!account ? 'Reading the GitHub CLI session on this Mac.'
          : account.reason === 'gh-missing'
            ? 'Install the GitHub CLI to sign in and check releases.'
            : 'GitHub could not be read. Try again.'}</p>
      </div>
      {account?.state === 'unavailable' && <Button onClick={account.reason === 'gh-missing' ? props.onOpenCli : props.onRefresh}>
        {account.reason === 'gh-missing' ? 'Open install guide' : 'Check again'}
      </Button>}
    </div> : account.state === 'signed-out' ? <div className="settings-profile-blank">
      <span className="settings-profile-avatar" aria-hidden="true"><UserRound /></span>
      <div>
        <strong>Not signed in</strong>
        <p className="muted">Sign in with GitHub to make updating easier. Nothing is stored in this app.</p>
      </div>
      <Button variant="primary" disabled={!!busy} onClick={props.onSignIn}>Sign in with GitHub</Button>
    </div> : <div className="settings-profile-account">
      <span className="settings-profile-avatar" aria-hidden="true">{login ? login.slice(0, 1).toUpperCase() : <UserRound />}</span>
      <div>
        <strong>{profile?.name || (login ? `@${login}` : 'GitHub account')}</strong>
        <p className="muted">{login ? `@${login}${profile?.name ? ' · signed in with the GitHub CLI' : ''}` : 'Signed in with the GitHub CLI'}</p>
      </div>
      <Badge variant="outline"><CheckCircle2 aria-hidden="true" /> GitHub connected</Badge>
    </div>}
    <SignInCode progress={progress} />
    {working && <p role="status">{working}</p>}
    {account?.state === 'signed-in' && <>
      <dl className="settings-values">
        <div><dt>Source repository</dt><dd className="mono">{repository?.path ?? 'Not connected'}</dd></div>
        {repository && <div><dt>Source state</dt><dd>{repository.ahead} ahead · {repository.behind} behind · {repository.head.slice(0, 10)}</dd></div>}
      </dl>
      <div className="settings-actions">
        {!repository && <Button variant="primary" disabled={!!busy} onClick={props.onConnect}>Connect source repository</Button>}
        <Button disabled={!login || !!busy} onClick={props.onOpenProfile}>Open GitHub profile</Button>
      </div>
    </>}
  </div>
}
