import { ArrowLeft, ExternalLink, GraduationCap, Network, PanelRightClose } from 'lucide-react'
import { lazy, Suspense, useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { VaultNote, VaultSnapshot } from '../../../shared/contracts.js'
import type { Selection } from '@/lib/workspace'
import { watchEditReturn, type EditStatus } from './edit-return'
import { Button } from '@/components/ui/button'
const NoteReader = lazy(() => import('./note-reader'))

interface DetailsProps {
  returnLabel?: string
  onShowLearning?: (path: string) => void
  fragment: string
  onFollow: (path: string, fragment: string, scroll: number) => void
  onBack?: () => void
  snapshot: VaultSnapshot
  selection: Selection | null
  headingRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onOpenSource: (path: string) => void
  onRefresh?: () => Promise<VaultSnapshot | null | undefined>
  onPlan: (path: string) => void
  onGraph: (path: string) => void
  onReturnGraph?: () => void
}

const editMessages: Record<EditStatus, string> = {
  requested: 'Asked Obsidian to open this note. Edit and save there, then return to check for changes.',
  checking: 'Checking this note…',
  unchanged: 'No indexed changes yet. Check that the note has saved and synced, then try again.',
  changed: 'Verified a change in this note’s indexed text or properties.',
  missing: 'This note is no longer indexed at the original path. Check its location and sync.',
  failed: 'Could not verify this note. Refresh the vault and try again.',
}

type EditProps = Pick<DetailsProps, 'snapshot' | 'onOpenSource' | 'onRefresh' | 'onPlan'> & { note: VaultNote }

function EditActions({ note, snapshot, onOpenSource, onRefresh, onPlan }: EditProps) {
  const [status, setStatus] = useState<EditStatus>()
  const watch = useRef<ReturnType<typeof watchEditReturn> | null>(null)
  // The shell's Refresh action (including refresh-on-focus) can supply the scan too.
  useLayoutEffect(() => { watch.current?.observe(snapshot) }, [snapshot])
  useLayoutEffect(() => () => watch.current?.stop(), [])

  function edit() {
    watch.current?.stop()
    watch.current = watchEditReturn(window, snapshot.vaultId, note, onRefresh, setStatus)
    onOpenSource(note.path)
  }

  return <>
    <Button variant="primary" onClick={edit}><ExternalLink /> Edit in Obsidian</Button>
    <Button variant="outline" onClick={() => onPlan(note.path)}>Plan a follow-up</Button>
    {status && onRefresh && <Button aria-disabled={status === 'checking'} onClick={() => void watch.current?.check()}>
      Check for changes
    </Button>}
    {status && <p className="muted basis-full" role="status">{editMessages[status]}</p>}
  </>
}

export function Details({ snapshot, selection, headingRef, onClose, onOpenSource, onRefresh, onPlan, fragment,
  onFollow, onBack, returnLabel, onShowLearning, onGraph, onReturnGraph }: DetailsProps) {
  const inspector = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!returnLabel || !selection || !matchMedia('(max-width: 1119px)').matches) return
    const frame = requestAnimationFrame(() => inspector.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [returnLabel, selection, fragment])
  const task = selection?.kind === 'task' ? snapshot.tasks.find((task) => task.path === selection.path) : undefined
  const workflow = selection?.kind === 'workflow'
    ? snapshot.workflows.find((workflow) => workflow.path === selection.path) : undefined
  const projectWorkflow = task?.workflow
    ? snapshot.workflows.find((workflow) => workflow.path === task.workflow) : undefined
  const note = selection?.kind === 'brief' && snapshot.brief?.path === selection.path ? snapshot.brief
    : selection?.kind === 'note' ? snapshot.humanNotes.find(note => note.path === selection.path)
      ?? snapshot.machineNotes?.find(note => note.path === selection.path)
    : undefined
  const source = task ?? workflow ?? note
  if (!source) return null

  const fields = task ? [['Project', task.project], ['Task status', task.status]]
    : workflow ? [['Project', workflow.project], ['Documented status', workflow.status ?? 'Not recorded'],
        ['Documented schedule', workflow.schedule ?? 'Not recorded'], ['Run in workflow notes', workflow.lastRun ?? 'Not recorded']]
    : []
  const document = note ?? task

  return (
    <aside ref={inspector} className="inspector" aria-labelledby="inspector-title" onKeyDown={event => {
      if (returnLabel && event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLSelectElement)) {
        event.preventDefault()
        if (onBack) onBack()
        else onClose()
      }
    }}>
      <div className="inspector-content">
        {returnLabel && <Button variant="ghost" className="reader-return" onClick={onClose}><ArrowLeft />{returnLabel}</Button>}
        <div className="inspector-heading">
          <h2 id="inspector-title" ref={headingRef} tabIndex={-1}>{source.title}</h2>
          <Button variant="ghost" size="icon" aria-label="Close details" title="Close details" onClick={onClose}>
            <PanelRightClose />
          </Button>
        </div>
        {!document && <p className="source-path mono">{source.path}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {onBack && <Button variant="outline" onClick={onBack}>Back</Button>}
          {onReturnGraph && (task || note) && <Button onClick={onReturnGraph}>Return to graph</Button>}
          {(note || (task && snapshot.machineNotes?.some(item => item.path === task.path))) &&
            <Button onClick={() => onGraph(source.path)}><Network /> Show in graph</Button>}
          {note && note.path.startsWith('00 Human/') && /\.md$/i.test(note.path)
            ? <EditActions key={`${snapshot.vaultId}:${note.path}`} note={note} snapshot={snapshot}
                onOpenSource={onOpenSource} onRefresh={onRefresh} onPlan={onPlan} />
            : <Button variant="primary" onClick={() => onOpenSource(source.path)}>
                <ExternalLink /> Open in Obsidian
              </Button>}
          {(task || note) && /^01 Machine\/Projects\/[^/]+\/.+\.md$/i.test(source.path) &&
            <Button onClick={() => onPlan(source.path)}>Plan a follow-up</Button>}
          {onShowLearning && snapshot.books.some(book => book.path === source.path) &&
            <Button onClick={() => onShowLearning(source.path)}><GraduationCap />Open in Learning</Button>}
        </div>
        {document && <details className="reader-properties" key={source.path}>
          <summary>File details</summary>
          <p className="source-path mono">{source.path}</p>
          {document.properties && <dl className="detail-fields">{Object.entries(document.properties).map(([key, value]) =>
            <div key={key}><dt>{key}</dt><dd>{Array.isArray(value) ? value.join(', ') : String(value)}</dd></div>)}</dl>}
        </details>}
        {fields.some(([, value]) => value) && (
          <dl className="detail-fields">
            {fields.map(([label, value]) => value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        )}
        {projectWorkflow && (
          <section className="preview-section" aria-labelledby="workflow-heading">
            <h3 id="workflow-heading">Project workflow</h3>
            <p>{projectWorkflow.title}</p>
            <p className="source-path mono">{projectWorkflow.path}</p>
            <dl className="detail-fields">
              <div><dt>Documented status</dt><dd>{projectWorkflow.status ?? 'Not recorded'}</dd></div>
              <div><dt>Documented schedule</dt><dd>{projectWorkflow.schedule ?? 'Not recorded'}</dd></div>
              <div><dt>Run in workflow notes</dt><dd>{projectWorkflow.lastRun ?? 'Not recorded'}</dd></div>
            </dl>
            <Button onClick={() => onOpenSource(projectWorkflow.path)}>
              <ExternalLink /> Open workflow in Obsidian
            </Button>
          </section>
        )}
        {document && <Suspense fallback={<p role="status">Opening note…</p>}>
          <NoteReader key={`${snapshot.vaultId}:${source.path}:${fragment}`} note={document} snapshot={snapshot}
            fragment={fragment} onFollow={onFollow} />
        </Suspense>}
      </div>
    </aside>
  )
}
