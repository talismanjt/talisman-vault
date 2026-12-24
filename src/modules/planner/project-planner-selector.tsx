import { useState } from 'react'
import type { PlanningWorkspace, VaultSnapshot } from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { ProjectOptions } from '@/components/shared/project-options'

interface ProjectPlannerSelectorProps {
  readonly snapshot: VaultSnapshot
  readonly workspace: PlanningWorkspace
  readonly onProject: (project: string) => void
}

const groups = ['Now', 'Next', 'Blocked', 'Done'] as const
const links = ['Context', 'Activity', 'Decisions', 'Tasks'] as const

/** The selector changes reference material only. Planner cards have their own filters. */
export function ProjectPlannerSelector({ snapshot, workspace, onProject }: ProjectPlannerSelectorProps) {
  const projects = snapshot.plannerProjects ?? []
  const key = `talisman-project:${snapshot.vaultId}:${workspace}`
  const [selected, setSelected] = useState(() => {
    try { return localStorage.getItem(key) } catch { return null }
  })
  const [notice, setNotice] = useState('')
  const project = projects.find(item => item.name === selected) ?? projects[0]
  const tasks = snapshot.tasks.filter(task => task.project === project?.name)

  function open(path: string) {
    setNotice('')
    void window.vault.openNote(path, snapshot.vaultId).catch(() => setNotice('Could not open that note. Refresh the vault and try again.'))
  }

  return <details className="planner-context">
    <summary>Project context · {project?.name ?? 'No projects found'} · {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</summary>
    <div className="planner-projects">
      <div className="planner-project-heading">
        <label htmlFor="planner-project">Project</label>
        <NativeSelect id="planner-project" value={project?.name ?? ''} disabled={!projects.length}
          onChange={event => {
            setNotice('')
            setSelected(event.target.value)
            try { localStorage.setItem(key, event.target.value) } catch { /* Optional local preference. */ }
          }}>
          {workspace === 'Machine' ? <ProjectOptions projects={projects} />
            : projects.map(item => <option key={item.name}>{item.name}</option>)}
        </NativeSelect>
        {project && <Button onClick={() => onProject(project.name)}>Open in Machine Kanban</Button>}
      </div>
      {project ? <>
        <p className="planner-project-purpose">{project.purpose || 'No purpose is written in Context.md yet.'}</p>
        <p className="muted">This view shows project tasks. Your Planner cards keep their own status and filters.</p>
        <div className="planner-project-links">
          {links.map(name => {
            const path = project.paths?.[name]
            return <Button key={name} variant="outline" disabled={!path} onClick={() => path && open(path)}>
              {name}{!path && ' unavailable'}
            </Button>
          })}
        </div>
        <dl className="planner-project-tasks">
          {groups.map(status => {
            const items = tasks.filter(task => task.status === status)
            return <div key={status} data-group={status.toLowerCase()}>
              <dt>{status} <small>{items.length}</small></dt>
              <dd>{items.length ? <ul>{items.map(task => <li key={task.path}>
                <Button variant="link" className="project-task-link" title={task.path} onClick={() => open(task.path)}>{task.title}</Button>
                {task.unlisted && <small> · Outside index</small>}
                {task.indexStatus && task.indexStatus !== status && <small> · Index says {task.indexStatus}</small>}
              </li>)}</ul> : 'None'}</dd>
            </div>
          })}
        </dl>
      </> : <p>Check the Machine project folders and refresh the vault.</p>}
      {notice && <p role="status" className="planner-project-error">{notice}</p>}
    </div>
  </details>
}
