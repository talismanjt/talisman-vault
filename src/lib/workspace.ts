import type { VaultSnapshot } from '../../shared/contracts.js'

export type Workspace = 'Human' | 'Machine'
export type Page = 'today' | 'kanban' | 'library' | 'learning' | 'operations' | 'youtube' | 'health' | 'graph' | 'projects' | 'planner' | 'settings'
export type View = { page: Page; workspace: Workspace }
export type Selection = { kind: 'task' | 'note' | 'workflow' | 'brief'; path: string }

export interface SearchEntry {
  view: View
  selection: Selection | { kind: 'video'; path: string }
  title: string
  context: string
  terms: string
}

export const pageLabels: Record<Page, string> = {
  today: 'Today',
  kanban: 'Kanban',
  library: 'Library',
  learning: 'Learning',
  operations: 'Operations',
  youtube: 'Videos',
  health: 'Health',
  graph: 'Knowledge graph',
  projects: 'Projects',
  planner: 'Planner',
  settings: 'Settings',
}

export function makeSearchIndex(snapshot: VaultSnapshot | null): SearchEntry[] {
  if (!snapshot) return []
  const entries: SearchEntry[] = []
  const add = (
    workspace: Workspace,
    page: Page,
    kind: Selection['kind'],
    source: { path: string; title: string },
    context: string,
  ) => {
    entries.push({
      view: { workspace, page },
      selection: { kind, path: source.path },
      title: source.title,
      context,
      terms: `${source.title} ${source.path} ${context} ${workspace}`.toLocaleLowerCase(),
    })
  }
  for (const task of snapshot.tasks) {
    add('Machine', 'kanban', 'task', task, `${task.project} · ${task.status}`)
  }
  for (const note of snapshot.humanNotes) add('Human', 'library', 'note', note, 'Library')
  for (const workflow of snapshot.workflows) {
    add('Machine', 'operations', 'workflow', workflow, `${workflow.project} · Workflow`)
  }
  if (snapshot.brief) {
    add('Machine', 'today', 'brief', snapshot.brief, `Brief · ${snapshot.brief.date}`)
  }
  const specialized = new Set(entries.map(entry => entry.selection.path))
  for (const note of snapshot.machineNotes ?? []) {
    if (!specialized.has(note.path)) add('Machine', 'library', 'note', note, 'Machine notes')
  }
  for (const video of snapshot.videos) {
    entries.push({
      view: { workspace: 'Human', page: 'youtube' },
      selection: { kind: 'video', path: video.id },
      title: video.title,
      context: video.creator ? `YouTube · ${video.creator}` : 'YouTube',
      terms: `${video.title} ${video.creator} ${video.summary} ${video.topics.join(' ')}`.toLocaleLowerCase(),
    })
  }
  return entries
}
