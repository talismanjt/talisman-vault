import { ArrowUpRight, BookOpen, CheckCircle2, Circle, CircleAlert, Clock3, FileText, Workflow } from 'lucide-react'
import { taskStatuses, type TaskStatus, type VaultNote, type VaultTask, type WorkflowSummary } from '../../shared/contracts.js'
import type { Selection } from '../lib/workspace'

const statusIcons = { Next: Circle, Now: Clock3, Blocked: CircleAlert, Done: CheckCircle2 }

interface StatusProps {
  status: TaskStatus
}

export function Status({ status }: StatusProps) {
  const Icon = statusIcons[status]
  return <span className="status-label" data-status={status}><Icon size={15} aria-hidden="true" />{status}</span>
}

interface BoardProps {
  tasks: VaultTask[]
  project: string
  selectedPath: string | undefined
  onSelect: (selection: Selection) => void
}

export function Board({ tasks, project, selectedPath, onSelect }: BoardProps) {
  const visible = project ? tasks.filter((task) => task.project === project) : tasks

  return (
    <>
      <p className="section-meta mono" role="status">{visible.length} {visible.length === 1 ? 'task' : 'tasks'}</p>
      <div className="board">
        {taskStatuses.map((status) => {
          const cards = visible.filter((task) => task.status === status)
          return (
            <section className="lane" key={status} aria-labelledby={`lane-${status}`}>
              <div className="lane-header">
                <h2 id={`lane-${status}`}><Status status={status} /></h2>
                <span className="count mono">{cards.length}</span>
              </div>
              {cards.length > 0 ? (
                <ul className="lane-cards">
                  {cards.map((task) => (
                    <li key={task.path}>
                      <button className="task-card" type="button" aria-pressed={selectedPath === task.path} data-task-path={task.path}
                        aria-describedby={`lane-${status}`}
                        onClick={() => onSelect({ kind: 'task', path: task.path })}>
                        <strong>{task.title}</strong>
                        <span className="project-tag">{task.project}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="lane-empty">No {status.toLowerCase()} tasks</p>}
            </section>
          )
        })}
      </div>
    </>
  )
}

interface SourceListProps {
  notes: (VaultNote | WorkflowSummary)[]
  kind: 'note' | 'workflow'
  selectedPath?: string
  onSelect: (selection: Selection) => void
}

export function SourceList({ notes, kind, selectedPath, onSelect }: SourceListProps) {
  const Icon = kind === 'note' ? BookOpen : Workflow
  return (
    <section className="panel">
      <div className="panel-header">
        <h2><Icon aria-hidden="true" size={16} />{kind === 'note' ? 'Vault notes' : 'Workflow index'}</h2>
        <span className="mono muted">{notes.length} indexed</span>
      </div>
      {notes.length ? (
        <ul className="note-list">
          {notes.map((note) => (
            <li key={note.path}>
              <button type="button" className="note-row" aria-pressed={selectedPath === note.path}
                onClick={() => onSelect({ kind, path: note.path })}>
                <FileText className="row-icon" size={17} aria-hidden="true" />
                <span className="row-label">
                  <strong>{note.title}</strong>
                  <small className="mono muted">{note.path}</small>
                </span>
                {'project' in note && <span className="project-tag">{note.project}</span>}
                <ArrowUpRight className="row-arrow" size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="empty-copy">No {kind === 'note' ? 'Human notes' : 'Machine workflows'} were found in this vault.</p>}
    </section>
  )
}
