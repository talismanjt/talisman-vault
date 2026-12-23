import { useEffect, useState } from 'react'
import type { RepositoryStatus, SourceProgress } from '../../../shared/contracts.js'
import { Button } from '@/components/ui/button'
import { SourceConnection } from './settings-profile'

export function DeveloperSettings({ busy, run }: {
  busy: string
  run: (label: string, action: () => Promise<string | undefined>) => Promise<void>
}) {
  const api = window.vault.utilities
  const [opened, setOpened] = useState(false)
  const [repo, setRepo] = useState<RepositoryStatus | null>()
  const [unavailable, setUnavailable] = useState(false)
  const [progress, setProgress] = useState<SourceProgress | null>(null)

  // The normal Software Update path never needs to inspect a checkout.
  useEffect(() => {
    if (!opened) return
    let live = true
    void api.repository().then(value => { if (live) setRepo(value) }, () => {
      if (live) { setRepo(null); setUnavailable(true) }
    })
    const stop = api.onSourceProgress(value => {
      if (value.phase === 'cloning' || value.phase === 'verifying-clone') setProgress(value)
    })
    return () => { live = false; stop() }
  }, [api, opened])

  function connect(choose: boolean) {
    void run(choose ? 'Choosing repository' : 'Connecting source', async () => {
      try {
        const result = await (choose ? api.chooseRepository() : api.connectSource())
        if (!result) return 'Source connection cancelled.'
        setRepo(result)
        setUnavailable(false)
        return 'Source repository connected.'
      } finally {
        setProgress(null)
      }
    })
  }

  function sync() {
    void run('Syncing source', async () => {
      const result = await api.syncSource()
      if (!result) return 'Source sync cancelled.'
      setRepo(result)
      if (result.dirty) return 'Source has uncommitted changes. Your changes were kept.'
      if (result.ahead) return 'Source has local commits. Your commits were kept.'
      return 'Source sync finished.'
    })
  }

  return <section className="settings-panel">
    <h2>Advanced</h2>
    <details className="settings-disclosure" onToggle={event => { if (event.currentTarget.open) setOpened(true) }}>
      <summary>Developer settings</summary>
      <div className="settings-source">
        <p className="muted">Sync source can fast-forward a clean Git checkout after confirmation. It never builds or installs the app.</p>
        {repo === undefined ? <p role="status">Reading source settings…</p> : <>
          <dl className="settings-values">
            <div><dt>Source repository</dt><dd className="mono">{repo?.path ?? (unavailable ? 'Unavailable' : 'Not connected')}</dd></div>
            {repo && <div><dt>Source state</dt><dd>{repo.ahead} ahead · {repo.behind} behind{repo.dirty ? ' · Uncommitted changes' : ''} · {repo.head.slice(0, 10)}</dd></div>}
          </dl>
          <SourceConnection repository={repo} unavailable={unavailable} busy={busy} progress={progress}
            onConnect={() => connect(false)} onChoose={() => connect(true)} />
          <div className="settings-actions">
            <Button disabled={!!busy || !repo} onClick={sync}>Sync source</Button>
          </div>
        </>}
      </div>
    </details>
  </section>
}
