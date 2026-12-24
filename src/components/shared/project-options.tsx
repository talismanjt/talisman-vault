import type { PlannerProject } from '../../../shared/contracts'

export function ProjectOptions({ projects }: { projects: PlannerProject[] }) {
  return ['Coding Projects', 'Other Machine Projects'].map((label, index) => {
    const group = projects.filter(project => Boolean(project.codingPath) === (index === 0))
    return group.length ? <optgroup key={label} label={label}>
      {group.map(project => <option key={project.name} value={project.name}>{project.name}</option>)}
    </optgroup> : null
  })
}
