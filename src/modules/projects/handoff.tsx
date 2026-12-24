import { Check, ClipboardCopy, FileOutput, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ErrorMessage } from '@/components/shared/feedback'
import { ProjectOptions } from '@/components/shared/project-options'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/choice'
import { Dialog } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/native-select'
import type { VaultSnapshot } from '../../../shared/contracts'
import { briefSections, renderBrief } from '../../../shared/handoff'
import { briefTextLimit, type BriefChange, type BriefState } from '../../../shared/memory'
import './handoff.css'

interface Props { snapshot: VaultSnapshot; project: string }

export function Handoff({ snapshot, project }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return <Dialog.Root open={open} onOpenChange={value => { if (!busy) setOpen(value) }}>
    <Dialog.Trigger asChild><Button><FileOutput /> Prepare handoff</Button></Dialog.Trigger>
    {open && <Dialog.Portal>
      <Dialog.Overlay />
      <Dialog.Content className="handoff-dialog">
        <header>
          <Dialog.Title>Prepare handoff</Dialog.Title>
          <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label="Close handoff" disabled={busy}><X /></Button></Dialog.Close>
        </header>
        <Dialog.Description>Review the exact Machine excerpts and paths before copying or sharing. Leave out private information and secrets.</Dialog.Description>
        <Preview snapshot={snapshot} project={project} busy={busy} setBusy={setBusy} />
      </Dialog.Content>
    </Dialog.Portal>}
  </Dialog.Root>
}

const results = {
  copy: 'Brief copied. Paste it where you want to use it.',
  export: 'Snapshot shared with MCP. Future edits stay private until you share again.',
  revoke: 'Stopped sharing. The next request can no longer retrieve this snapshot.',
  'copy-config': 'OpenCode configuration copied. Merge its server entry into a trusted project’s own settings.',
}

function Preview({ snapshot, project, busy, setBusy }: Props & { busy: boolean; setBusy: (busy: boolean) => void }) {
  // Freeze what the user saw when opening the dialog. Recheck it in main before copying or publishing.
  const [original] = useState(snapshot)
  const { vaultId, plannerProjects: projects = [] } = original
  const [name, setName] = useState(project || (projects.length === 1 ? projects[0].name : ''))
  const sections = useMemo(() => briefSections(original, name), [original, name])
  const [excluded, setExcluded] = useState<string[]>([])
  const [state, setState] = useState<BriefState>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [lastAction, setLastAction] = useState<BriefChange['kind']>()
  const shareList = useRef<HTMLHeadingElement>(null)
  const selected = sections.filter(section => !excluded.includes(section.path))
  const firstTask = sections.find(section => ['Now', 'Next', 'Blocked'].includes(section.label))
  const markdown = renderBrief(name, selected)
  const current = state?.briefs.find(brief => brief.project === name)
  const tooLarge = markdown.length > briefTextLimit
  const disabled = !markdown || tooLarge
  const contents = { project: name, sections: selected.map(section => section.path), markdown }
  useEffect(() => {
    let active = true
    setFailed(false)
    void window.vault.sharedBriefs(vaultId).then(data => {
      if (active && data.vaultId === vaultId) setState(data)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [vaultId, attempt])

  function resetFeedback() {
    setError('')
    setMessage('')
  }
  async function perform(change: BriefChange) {
    if (busy) return
    setBusy(true)
    setLastAction(change.kind)
    resetFeedback()
    try {
      const next = await window.vault.changeBrief(vaultId, change)
      if (next && next !== 'copied') {
        if (next.vaultId !== vaultId) throw new Error()
        setState(next)
      }
      setMessage(next ? results[change.kind] : 'Sharing canceled. No changes made.')
      if (change.kind === 'revoke') requestAnimationFrame(() => shareList.current?.focus())
    } catch (error) {
      const detail = error instanceof Error ? error.message : ''
      setError(detail.includes('Revoke a brief') ? 'Sharing is full. Stop sharing a snapshot before adding another.'
        : detail.includes('changed or is unavailable') ? 'The source changed or is unavailable. Close this preview, refresh the vault and review it again.'
        : 'Could not complete the request. Close and reopen the preview to check the latest snapshots, then try again.')
    } finally {
      setBusy(false)
    }
  }

  function feedback(action: 'preview' | 'revoke' | 'copy-config') {
    const active = (lastAction === 'copy' || lastAction === 'export' ? 'preview' : lastAction) === action
    return <div className="brief-feedback">
      {active && error && <ErrorMessage>{error}</ErrorMessage>}
      <p role="status">{active && (busy ? 'Checking your request…' : message)}</p>
    </div>
  }

  return <>
    <label className="handoff-picker">Machine project
      <NativeSelect value={name} disabled={busy} onChange={event => {
        resetFeedback()
        setName(event.target.value)
        setExcluded([])
      }}>
        <option value="">Choose a project</option>
        <ProjectOptions projects={projects} />
      </NativeSelect>
    </label>
    {name && !sections.length && <ErrorMessage>No eligible excerpts. Check the project name, Context.md and source notes, then refresh.</ErrorMessage>}
    {sections.length > 0 && <>
      <fieldset disabled={busy} className="brief-parts">
        <legend>Include in this brief</legend>
        {sections.length > 2 && <div className="brief-selection">
          {firstTask && <Button variant="link" onClick={() => {
            resetFeedback()
            setExcluded(sections.filter(section => section !== firstTask && section.label !== 'Purpose').map(section => section.path))
          }}>Purpose and first task</Button>}
          <Button variant="link" onClick={() => {
            resetFeedback()
            setExcluded(selected.length ? sections.map(section => section.path) : [])
          }}>{selected.length ? 'Clear selection' : 'Select all'}</Button>
          <small role="status">{selected.length} of {sections.length} selected</small>
        </div>}
        {sections.map(section => <label key={section.path}>
          <Checkbox checked={!excluded.includes(section.path)} onChange={event => {
            resetFeedback()
            setExcluded(event.target.checked ? excluded.filter(path => path !== section.path) : [...excluded, section.path])
          }} />
          <span><strong>{section.label}</strong> · {section.path.split('/').at(-1)?.replace(/\.md$/, '')}</span>
        </label>)}
      </fieldset>
      <div className="brief-preview">
        <h3>Markdown preview <small>{markdown.length.toLocaleString()} / {briefTextLimit.toLocaleString()}</small></h3>
        {markdown ? <pre className="markdown-preview" tabIndex={0} aria-label="Brief preview">{markdown}</pre>
          : <p>Choose at least one excerpt.</p>}
        {tooLarge && <ErrorMessage>Remove an excerpt to shorten the brief.</ErrorMessage>}
        <div className="project-actions">
          <Button variant="primary" disabled={disabled} aria-disabled={busy || undefined} onClick={() => void perform({ kind: 'copy', ...contents })}>
            <ClipboardCopy /> Copy brief
          </Button>
          <Button disabled={disabled || !state} aria-disabled={busy || undefined} onClick={() => void perform({ kind: 'export', ...contents, previousId: current?.id })}>
            {current ? 'Replace shared snapshot' : 'Share with MCP'}
          </Button>
        </div>
        {feedback('preview')}
        <p>Copy uses the system clipboard. Sharing saves a separate snapshot on this Mac. Connected clients can read every shared brief for this vault and may send results to a model provider.</p>
      </div>
    </>}
    <section className="brief-shared" aria-label="Shared snapshots">
      <h3 ref={shareList} tabIndex={-1}>Shared with MCP{state && ` · ${state.briefs.length}`}</h3>
      {feedback('revoke')}
      {failed && <><ErrorMessage>Can’t read the shared snapshots. Check the app profile and try again.</ErrorMessage>
        <Button onClick={() => setAttempt(value => value + 1)}>Retry</Button></>}
      {!state && !failed && <p role="status">Checking local snapshots…</p>}
      {state && !state.briefs.length && <p>Nothing shared. Human notes and private Memory are never included automatically.</p>}
      {!!state?.briefs.length && <>
        <p>Stopping sharing prevents new reads. Copies already received by a client may remain there.</p>
        <ul>{state.briefs.map(brief => <li key={brief.id}>
          <details>
            <summary>{brief.project} · {new Date(brief.exportedAt).toLocaleString()}</summary>
            <pre className="markdown-preview" tabIndex={0}>{brief.markdown}</pre>
          </details>
          <Button aria-disabled={busy || undefined} onClick={() => void perform({ kind: 'revoke', id: brief.id })}>Stop sharing<span className="sr-only"> {brief.project}</span></Button>
        </li>)}</ul>
        <details className="brief-setup">
          <summary>Connect OpenCode V2</summary>
          <p>Requires Node.js 22 or 24. Merge the server below into <code>mcp.servers</code> in a trusted project’s <code>opencode.jsonc</code>. Keep local paths out of Git. Talisman never edits your config.</p>
          <pre className="markdown-preview" tabIndex={0}>{state.configuration}</pre>
          <Button aria-disabled={busy || undefined} onClick={() => void perform({ kind: 'copy-config' })}><Check /> Copy OpenCode config</Button>
          {feedback('copy-config')}
          <p>Use <code>opencode mcp list</code> to check the connection. Ask OpenCode to search the shared briefs and cite the sources. The connection stays with this vault when you switch.</p>
        </details>
      </>}
    </section>
  </>
}
