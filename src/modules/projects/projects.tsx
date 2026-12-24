import { ArrowRight, Folder } from 'lucide-react'
import { useMemo } from 'react'
import { EmptyState } from '@/components/shared/feedback'
import { ProjectOptions } from '@/components/shared/project-options'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import type { CodingProjectInput, PlannerProject, VaultSnapshot } from '../../../shared/contracts.js'
import { AddProject } from './add-project'
import { Handoff } from './handoff'
import './projects.css'

export interface ProjectsProps {
  snapshot: VaultSnapshot
  project: string
  onFilter: (name: string) => void
  onShowBoard: (path?: string, project?: string) => void
  onAdd: (input: CodingProjectInput) => Promise<void>
}

export type DirectoryProject = Pick<PlannerProject, 'name' | 'purpose' | 'codingPath' | 'paths' | 'checkoutStatus'> & {
  total: number
  open: number
  blocked: number
}

function directory({ tasks, plannerProjects }: VaultSnapshot) {
  const rows = new Map<string, DirectoryProject>()
  for (const project of plannerProjects ?? []) {
    rows.set(project.name, { ...project, total: 0, open: 0, blocked: 0 })
  }
  for (const { project, status } of tasks) {
    const row = rows.get(project) ?? { name: project, purpose: '', total: 0, open: 0, blocked: 0 }
    row.total++
    if (status !== 'Done') row.open++
    if (status === 'Blocked') row.blocked++
    rows.set(project, row)
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function Projects({ snapshot, project, onFilter, onShowBoard, onAdd }: ProjectsProps) {
  const rows = useMemo(() => directory(snapshot), [snapshot])
  const coding = rows.filter(row => row.codingPath)
  const other = rows.filter(row => !row.codingPath)

  const open = (name: string) => onShowBoard(undefined, name)

  function group(title: string, items: DirectoryProject[], expanded: boolean) {
    return <details className="panel project-group" open={expanded}>
      <summary>{title} <span className="count mono">· {items.length}</span></summary>
      {items.length ? <ul className="note-list">
        {items.map(row => <li key={row.name}>
          <Button variant="item" className="note-row project-row" aria-label={row.name}
            aria-description={`${row.purpose} · ${row.open} open · ${row.blocked} blocked${row.checkoutStatus === 'Blocked' ? ' · Source blocked' : ''}`}
            aria-current={project === row.name} onClick={() => open(row.name)}>
            <Folder className="row-icon" size={16} aria-hidden="true" />
            <span className="row-label">
              <strong>{row.name}</strong>
              {row.checkoutStatus === 'Blocked' && <span className="project-blocked">Source blocked</span>}
              <span className="muted">{row.purpose || 'No purpose recorded.'}</span>
            </span>
            <span className="mono">{row.open} open · <span className={row.blocked ? 'project-blocked' : undefined}>{row.blocked} blocked</span></span>
            <ArrowRight className="row-arrow" size={16} aria-hidden="true" />
          </Button>
        </li>)}
      </ul> : <EmptyState>No projects in this group.</EmptyState>}
    </details>
  }

  return <div className="project-overview">
    <div className="project-overview-toolbar">
      <div className="project-actions">
        <label className="project-filter">Project
          <NativeSelect value={project} onChange={event => onFilter(event.target.value)}>
            <option value="">All projects</option>
            <ProjectOptions projects={snapshot.plannerProjects ?? []} />
          </NativeSelect>
        </label>
        <Button onClick={() => open(project)}>Open Kanban <ArrowRight /></Button>
        <Handoff snapshot={snapshot} project={project} />
      </div>
      <AddProject key={snapshot.vaultId} vaultId={snapshot.vaultId} rows={rows} onOpen={open} onAdd={onAdd} />
    </div>
    {group('Coding Projects', coding, true)}
    {group('Other Machine Projects', other, !coding.length || other.some(row => row.name === project))}
  </div>
}
