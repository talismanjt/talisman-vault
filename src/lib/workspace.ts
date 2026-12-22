import type { VaultSnapshot } from '../../shared/contracts.js'

export type Workspace = 'Human' | 'Machine'
export type Page = 'today' | 'kanban' | 'library' | 'operations'
export type View = { page: Page; workspace: Workspace }
export type Selection = { kind: 'task' | 'note' | 'workflow' | 'brief'; path: string }

export interface SearchEntry {
  view: View
  selection: Selection
  title: string
  context: string
  terms: string
}

export const pageLabels: Record<Page, string> = {
  today: 'Today',
  kanban: 'Kanban',
  library: 'Library',
  operations: 'Operations',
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
  return entries
}
