import { useEffect, useState } from 'react'
import type { PlannerProjectTasks } from '../../shared/contracts'
import { usePlannerProjects } from '../hooks/use-planner-projects'
import { Button } from './ui/button'

const groups: [keyof PlannerProjectTasks, string][] = [
  ['now', 'Now'], ['next', 'Next'], ['blocked', 'Blocked'], ['done', 'Done'],
]

/** Read-only project context above the planner board. */
export function ProjectPlannerSelector() {
  const { projects, error, reload } = usePlannerProjects()
  const [selected, setSelected] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!projects) return
    if (!projects.some(project => project.name === selected)) setSelected(projects[0]?.name ?? '')
  }, [projects, selected])

  const project = projects?.find(item => item.name === selected)
  const open = (path: string) => {
    setNotice('')
    void window.vault.openNote(path).catch(() =>
      setNotice('That note is not in the vault index yet. Refresh the vault and try again.'))
  }

  return (
    <div className="planner-projects">
      <div className="planner-project-heading">
        <label htmlFor="planner-project">Project</label>
        <select id="planner-project" value={selected} disabled={!projects?.length}
          onChange={event => setSelected(event.target.value)}>
          {projects?.length
            ? projects.map(item => <option key={item.name} value={item.name}>{item.name}</option>)
            : <option value="">{projects ? 'No projects found' : 'Reading projects…'}</option>}
        </select>
        <Button variant="ghost" onClick={reload}>Refresh</Button>
      </div>
      {error && <p role="alert" className="planner-project-error">{error}</p>}
      {project && <>
        <p className="planner-project-purpose">{project.purpose || 'No purpose is written in Context.md yet.'}</p>
        <div className="planner-project-links">
          {(['Activity', 'Decisions', 'Tasks'] as const).map(name =>
            <Button key={name} variant="outline" onClick={() => open(`01 Machine/Projects/${project.name}/${name}.md`)}>
              {name}
            </Button>)}
        </div>
        <dl className="planner-project-tasks">
          {groups.map(([key, label]) => <div key={key} data-group={key}>
            <dt>{label} <small>{project.tasks[key].length}</small></dt>
            <dd>{project.tasks[key].length
              ? <ul>{project.tasks[key].map(task => <li key={task}>{task}</li>)}</ul>
              : 'None'}</dd>
          </div>)}
        </dl>
      </>}
      {notice && <p role="status" className="planner-project-error">{notice}</p>}
    </div>
  )
}
