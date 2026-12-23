import { ExternalLink, PanelRightClose } from 'lucide-react'
import { lazy, Suspense, type Ref } from 'react'
import type { VaultSnapshot } from '../../shared/contracts.js'
import type { Selection } from '../lib/workspace'
import { Button } from './ui/button'
const NoteReader = lazy(() => import('./note-reader'))

interface DetailsProps {
  fragment: string
  onFollow: (path: string, fragment: string, scroll: number) => void
  onBack?: () => void
  snapshot: VaultSnapshot
  selection: Selection | null
  headingRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onOpenSource: (path: string) => void
  onPlan: (path: string) => void
}

export function Details({ snapshot, selection, headingRef, onClose, onOpenSource, onPlan, fragment, onFollow, onBack }: DetailsProps) {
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
    <aside className="inspector" aria-labelledby="inspector-title">
      <div className="inspector-content">
        <div className="inspector-heading">
          <h2 id="inspector-title" ref={headingRef} tabIndex={-1}>{source.title}</h2>
          <Button variant="ghost" size="icon" aria-label="Close details" title="Close details" onClick={onClose}>
            <PanelRightClose />
          </Button>
        </div>
        <p className="source-path mono">{source.path}</p>
        <div className="flex flex-wrap gap-2">
          {onBack && <Button variant="outline" onClick={onBack}>Back</Button>}
          <Button variant="primary" onClick={() => onOpenSource(source.path)}>
            <ExternalLink /> {source.path.startsWith('00 Human/') && source.path.endsWith('.md') ? 'Edit in Obsidian' : 'Open in Obsidian'}
          </Button>
          {source.path.startsWith('00 Human/') && source.path.endsWith('.md') &&
            <Button variant="outline" onClick={() => onPlan(source.path)}>Plan a follow-up</Button>}
        </div>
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
