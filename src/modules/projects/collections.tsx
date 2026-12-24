import { EmptyState } from '@/components/shared/feedback'
import { ViewSwitch } from '@/components/shared/view-switch'
import { Button } from '@/components/ui/button'
import { CheckCircle2, Circle, CircleAlert, Clock3, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { taskStatuses, type PlannerProject, type TaskStatus, type VaultSnapshot, type VaultTask } from '../../../shared/contracts.js'
import { markdownProse } from '../../../shared/markdown.js'
import type { Selection } from '@/lib/workspace'

const statusIcons = { Next: Circle, Now: Clock3, Blocked: CircleAlert, Done: CheckCircle2 }

interface StatusProps {
  status: TaskStatus
}

export function Status({ status }: StatusProps) {
  const Icon = statusIcons[status]
  return <span className="status-label" data-status={status}><Icon size={15} aria-hidden="true" />{status}</span>
}

interface BoardProps {
  snapshot: VaultSnapshot
  project: string
  onOpenSource: (path: string) => void
  selectedPath: string | undefined
  onSelect: (selection: Selection) => void
}

function ProjectContext({ item, onOpenSource }: { item: PlannerProject; onOpenSource: BoardProps['onOpenSource'] }) {
  const { codingPath } = item
  return <details className="project-context">
    <summary>Project context · {item.name}</summary>
    <p>{item.purpose || 'No purpose recorded.'}</p>
    {codingPath && <p className="muted">
      <strong>{item.checkoutStatus === 'Blocked' ? 'Source blocked' : item.checkoutStatus === 'Ready' ? 'Registered checkout' : 'Context only'}</strong>
      {item.localFolderName && ` · ${item.localFolderName} on this Mac`}.
      {!item.checkoutStatus && ' Register the checkout in Engineering/Coding Projects.md before using OpenCode.'}
      {item.checkoutStatus === 'Blocked' && ' Confirm the source folder before requesting code changes.'}
    </p>}
    <div className="project-actions">
      {(['Context', 'Tasks', 'Activity', 'Decisions'] as const).map(label => {
        const path = item.paths?.[label]
        return path && <Button key={label} onClick={() => onOpenSource(path)}>
          <ExternalLink />{label}<span className="sr-only"> in Obsidian</span>
        </Button>
      })}
      {codingPath && <Button onClick={() => onOpenSource(codingPath)}><ExternalLink />Coding shortcut</Button>}
    </div>
  </details>
}

function Checklist({ prose, onOpen }: { prose: string; onOpen: () => void }) {
  const steps = [...prose.matchAll(/^[ \t]*[-+*][ \t]+\[([ xX])\][ \t]+(\S[^\r\n]*)/gm)]
  if (!steps.length) return null
  return <details className="project-checklist">
    <summary>Checklist · {steps.length}</summary>
    <ul>{steps.map(([, mark, text], index) => <li key={index}>
      {mark === ' ' ? 'Open' : 'Checked'} · <Button variant="link" onClick={onOpen}>
        {text}<span className="sr-only"> · Open task in Obsidian</span>
      </Button>
    </li>)}</ul>
  </details>
}

function responsibleAgent({ properties }: VaultTask, prose: string) {
  const agent = properties?.responsible_agent ?? properties?.agent ?? properties?.responsible_role
  if (typeof agent === 'string' && agent.trim()) return agent.trim()
  return /^(?:- )?(?:\*\*)?(?:Responsible (?:agent|role)|Agent)(?:\*\*)?:(?:\*\*)?[ \t]+(.+)$/im.exec(prose)?.[1]?.trim()
}

const views = ['Kanban', 'To-dos'] as const
const todoOrder = ['Now', 'Next', 'Blocked', 'Done'] as const

export function ProjectBoard({ snapshot, project, selectedPath, onSelect, onOpenSource }: BoardProps) {
  const [view, setView] = useState<typeof views[number]>('Kanban')
  const todos = view === 'To-dos'
  const visible = project ? snapshot.tasks.filter(task => task.project === project) : snapshot.tasks
  const item = snapshot.plannerProjects?.find(row => row.name === project)
  const indexPath = item?.paths?.Tasks

  return (
    <div className="project-overview">
      <div className="project-overview-toolbar">
        <ViewSwitch label="Project view" options={views} value={view} onChange={setView} />
        <p className="muted mono" role="status">{visible.length} {visible.length === 1 ? 'task' : 'tasks'}</p>
      </div>
      {item && <ProjectContext key={item.name} item={item} onOpenSource={onOpenSource} />}
      {!visible.length ? <div className="panel project-empty">
        <EmptyState>No task notes indexed for {project || 'this vault'}.</EmptyState>
        {indexPath && <Button onClick={() => onOpenSource(indexPath)}><ExternalLink />Open Tasks in Obsidian</Button>}
      </div> : <div className={todos ? 'project-todos' : 'board'}>
        {(todos ? todoOrder : taskStatuses).map((status) => {
          const cards = visible.filter((task) => task.status === status)
          const count = <span className="count mono">{cards.length}</span>
          const list = cards.length ? <ul className="lane-cards">
            {cards.map(task => {
              const prose = markdownProse(task.body)
              const agent = responsibleAgent(task, prose)
              return <li key={task.path}>
                <Button variant="item" className="task-card" aria-pressed={selectedPath === task.path} data-task-path={task.path}
                  aria-describedby={`lane-${status}`} onClick={() => onSelect({ kind: 'task', path: task.path })}>
                  <strong>{task.title}</strong>
                  <span className="project-tag">{task.project}</span>
                  {agent && <span className="muted">Agent: {agent}</span>}
                </Button>
                {todos && <Checklist prose={prose} onOpen={() => onOpenSource(task.path)} />}
              </li>
            })}
          </ul> : <EmptyState className="lane-empty">No {status.toLowerCase()} tasks</EmptyState>
          return todos && status === 'Done'
            ? <details key={`${project}:${status}`} className="lane" ref={node => {
              if (node && cards.some(task => task.path === selectedPath)) node.open = true
            }}>
              <summary id={`lane-${status}`}><Status status={status} /> {count}</summary>{list}
            </details>
            : <section className="lane" key={status} aria-labelledby={`lane-${status}`}>
              <div className="lane-header"><h2 id={`lane-${status}`}><Status status={status} /></h2>{count}</div>
              {list}
            </section>
        })}
      </div>}
    </div>
  )
}
