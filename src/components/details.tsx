import { ExternalLink, FileText, PanelRightClose } from 'lucide-react'
import type { Ref } from 'react'
import type { VaultSnapshot } from '../../shared/contracts.js'
import type { Selection } from '../lib/workspace'
import { Button } from './ui/button'

interface DetailsProps {
  snapshot: VaultSnapshot
  selection: Selection | null
  headingRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onOpenSource: (path: string) => void
}

export function Details({ snapshot, selection, headingRef, onClose, onOpenSource }: DetailsProps) {
  const task = selection?.kind === 'task' ? snapshot.tasks.find((task) => task.path === selection.path) : undefined
  const workflow = selection?.kind === 'workflow'
    ? snapshot.workflows.find((workflow) => workflow.path === selection.path) : undefined
  const projectWorkflow = task?.workflow
    ? snapshot.workflows.find((workflow) => workflow.path === task.workflow) : undefined
  const note = selection?.kind === 'brief' && snapshot.brief?.path === selection.path ? snapshot.brief
    : selection?.kind === 'note' ? snapshot.humanNotes.find((note) => note.path === selection.path)
    : undefined
  const source = task ?? workflow ?? note
  if (!source) return null

  const fields = task ? [['Project', task.project], ['Task status', task.status]]
    : workflow ? [['Project', workflow.project], ['Documented status', workflow.status ?? 'Not recorded'],
        ['Documented schedule', workflow.schedule ?? 'Not recorded'], ['Run in workflow notes', workflow.lastRun ?? 'Not recorded']]
    : []
  const body = task?.body ?? note?.body

  return (
    <aside className="inspector" aria-labelledby="inspector-title">
      <div className="inspector-header">
        <p className="eyebrow"><FileText size={14} aria-hidden="true" /> Source details</p>
        <Button variant="ghost" size="icon" aria-label="Close details" title="Close details" onClick={onClose}>
          <PanelRightClose />
        </Button>
      </div>
      <div className="inspector-content">
        <h2 id="inspector-title" ref={headingRef} tabIndex={-1}>{source.title}</h2>
        <p className="source-path mono">{source.path}</p>
        <Button variant="primary" onClick={() => onOpenSource(source.path)}>
          <ExternalLink /> Open in Obsidian
        </Button>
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
        {body !== undefined && (
          <section className="preview-section" aria-labelledby="preview-heading">
            <h3 id="preview-heading">Markdown preview</h3>
            {body.trim() ? (
              <div key={source.path} className="markdown-preview" tabIndex={0}
                role="region" aria-labelledby="preview-heading">{body}</div>
            ) : <p className="muted">No text to preview.</p>}
          </section>
        )}
      </div>
    </aside>
  )
}
