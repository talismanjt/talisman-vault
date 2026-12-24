import type { VaultNote, VaultSnapshot } from '../../shared/contracts.js'
import type { MemoryItem } from '../../shared/memory.js'
import type { RecallSource } from '../../shared/recall.js'

export type Workspace = 'Human' | 'Machine'
export type Page = 'today' | 'memory' | 'kanban' | 'library' | 'learning' | 'operations' | 'youtube' | 'health' | 'graph' | 'projects' | 'planner' | 'settings'
export type View = { page: Page; workspace: Workspace }
export type Selection = { kind: 'task' | 'note' | 'workflow' | 'brief'; path: string }

export interface SearchEntry extends RecallSource {
  view: View
  selection: Selection | { kind: 'video'; path: string } | { kind: 'memory'; path: string } | { kind: 'card'; path: string }
}

export type SearchAction = 'capture' | 'new-card' | 'review' | Page
export type SearchPosition = { workspace: Workspace; query: string; limit: number; allNotes: boolean; match: string }

export function searchId({ view, selection }: SearchEntry) {
  return `${view.workspace}:${selection.kind}:${selection.path}`
}

export const pageLabels: Record<Page, string> = {
  today: 'Today',
  memory: 'Memory',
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

export function makeSearchIndex(snapshot: VaultSnapshot | null, workspace: Workspace, items: MemoryItem[]): SearchEntry[] {
  if (!snapshot) return []
  const entries: SearchEntry[] = items.map(item => ({
    view: { workspace, page: 'memory' }, selection: { kind: 'memory', path: item.id },
    title: item.text.split('\n', 1)[0].slice(0, 88).replace(/\p{Cs}$/u, ''), body: item.text, plainText: true,
    context: 'Memory', path: item.source?.path ?? '', keywords: item.source?.fragment ? [item.source.fragment] : [],
  }))
  const machine = new Map(snapshot.machineNotes?.map(note => [note.path, note]))
  const add = (
    workspace: Workspace,
    page: Page,
    kind: Selection['kind'],
    source: Pick<VaultNote, 'path' | 'title'> & Partial<VaultNote>,
    context: string,
  ) => {
    const document = 'body' in source ? source : machine.get(source.path)
    entries.push({
      view: { workspace, page },
      selection: { kind, path: source.path },
      title: source.title,
      context,
      path: source.path,
      keywords: [workspace, ...document?.aliases ?? [], ...document?.tags ?? []],
      body: /\.md$/i.test(source.path) ? document?.body : undefined,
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
    if (!specialized.has(note.path) && !note.path.startsWith('01 Machine/Planner/')) add('Machine', 'library', 'note', note, 'Machine notes')
  }
  for (const card of snapshot.planning[workspace]) {
    entries.push({
      view: { workspace, page: 'planner' }, selection: { kind: 'card', path: card.id },
      path: card.path, title: card.title, context: `Planner · ${card.status}`, body: card.body,
      keywords: [card.kind, card.priority, card.source, card.sourceFragment ?? '', card.linkedProject ?? '',
        card.planningDetails?.nextAction ?? '', card.planningDetails?.blocker ?? '',
        ...card.planningDetails?.checklist?.map(step => step.title) ?? [], ...card.topicTags ?? []],
    })
  }
  for (const video of snapshot.videos) {
    entries.push({
      view: { workspace: 'Human', page: 'youtube' },
      selection: { kind: 'video', path: video.id },
      title: video.title,
      context: video.creator ? `YouTube · ${video.creator}` : 'YouTube',
      path: video.path ?? '', keywords: video.topics, body: video.summary,
    })
  }
  return entries
}
