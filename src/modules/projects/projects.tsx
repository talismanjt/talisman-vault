import { EmptyState } from '@/components/shared/feedback'
import { NativeSelect } from '@/components/ui/native-select'
import { ArrowRight, ExternalLink, Folder } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { taskStatuses, type TaskStatus, type VaultSnapshot, type VaultTask } from '../../../shared/contracts.js'
import { Status } from './collections'
import { Button } from '@/components/ui/button'
import './projects.css'

interface ProjectsProps {
  snapshot: VaultSnapshot
  onShowBoard: (path?: string, project?: string) => void
  onOpenSource: (path: string) => void
}

type ProjectGroup = { name: string; tasks: Record<TaskStatus, VaultTask[]>; count: number }

function groupProjects({ tasks, plannerProjects }: VaultSnapshot): ProjectGroup[] {
  const projects = new Map<string, ProjectGroup>()
  for (const { name } of plannerProjects ?? []) {
    projects.set(name, { name, tasks: { Next: [], Now: [], Blocked: [], Done: [] }, count: 0 })
  }
  for (const task of tasks) {
    const group = projects.get(task.project) ?? {
      name: task.project,
      tasks: { Next: [], Now: [], Blocked: [], Done: [] },
      count: 0,
    }
    group.tasks[task.status].push(task)
    group.count++
    projects.set(group.name, group)
  }
  return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name))
}

function ProjectSection({ project, onShowBoard, onOpenSource }: {
  project: ProjectGroup
  onShowBoard: ProjectsProps['onShowBoard']
  onOpenSource: ProjectsProps['onOpenSource']
}) {
  const id = useId()

  return (
    <section className="panel project-overview-group" aria-labelledby={`${id}-project`}>
      <header className="panel-header">
        <h2 id={`${id}-project`}><Folder aria-hidden="true" size={16} /> {project.name}</h2>
        <p className="mono muted">{project.count} {project.count === 1 ? 'task' : 'tasks'}</p>
      </header>
      <div className="project-overview-statuses">
        {taskStatuses.map((status) => (
          <section className="project-overview-status" key={status} aria-labelledby={`${id}-${status}`}>
            <header>
              <h3 id={`${id}-${status}`}><Status status={status} /></h3>
              <span className="count mono">{project.tasks[status].length}</span>
            </header>
            {project.tasks[status].length ? (
              <ul className="project-overview-tasks">
                {project.tasks[status].map((task) => (
                  <li key={task.path} className="project-overview-task">
                    <div className="project-overview-task-name">
                      <strong>{task.title}</strong>
                      <p className="mono muted">{task.path}</p>
                    </div>
                    <div className="project-overview-actions">
                      <Button onClick={() => onShowBoard(task.path)}>View on Kanban <ArrowRight />
                        <span className="sr-only">: {task.title}</span>
                      </Button>
                      <Button onClick={() => onOpenSource(task.path)}><ExternalLink /> Open in Obsidian
                        <span className="sr-only">: {task.title}</span>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <EmptyState className="project-overview-empty muted">No {status.toLowerCase()} tasks</EmptyState>}
          </section>
        ))}
      </div>
    </section>
  )
}

export function Projects({ snapshot, onShowBoard, onOpenSource }: ProjectsProps) {
  const projects = useMemo(() => groupProjects(snapshot), [snapshot])
  const [filter, setFilter] = useState('')
  const active = projects.find(({ name }) => name === filter)
  const shown = active ? [active] : projects
  const count = active?.count ?? snapshot.tasks.length

  return (
    <div className="project-overview">
      <div className="project-overview-toolbar">
        {projects.length > 0 && (
          <label className="project-filter">
            <span>Project</span>
            <NativeSelect value={active?.name ?? ''} onChange={(event) => setFilter(event.target.value)}>
              <option value="">All projects</option>
              {projects.map(({ name }) => <option key={name} value={name}>{name}</option>)}
            </NativeSelect>
          </label>
        )}
        <Button variant="primary" onClick={() => onShowBoard(undefined, active?.name)}>Open Kanban <ArrowRight /></Button>
      </div>
      <p className="mono muted" role="status">
        {count} indexed {count === 1 ? 'task' : 'tasks'} · {shown.length} {shown.length === 1 ? 'project' : 'projects'}
      </p>
      {shown.map((project) => (
        <ProjectSection key={project.name} project={project} onShowBoard={path => onShowBoard(path, active?.name)} onOpenSource={onOpenSource} />
      ))}
      {!projects.length && <div className="panel"><EmptyState>No Machine project task notes were indexed in this vault.</EmptyState></div>}
      <p className="project-overview-coverage muted">Task notes set status. The project index sets order. Projects without tasks stay visible.</p>
    </div>
  )
}
