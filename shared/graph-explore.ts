import type { VaultNote } from './contracts.js'
import type { NoteGraph } from './graph.js'

export function isProjectIndex(path: string): boolean {
  return /^01 Machine\/Projects\/[^/]+\/(?:Context|Tasks|Activity|Decisions)\.md$/i.test(path)
}

function visible(graph: NoteGraph, path: string, allowed?: Set<string>) {
  return graph.notes.has(path) && (!allowed || allowed.has(path))
}

export function neighborhood(graph: NoteGraph, path: string, depth: number,
  direction: 'all' | 'incoming' | 'outgoing', allowed?: Set<string>): Map<string, number> {
  const distances = new Map<string, number>()
  if (!visible(graph, path, allowed)) return distances
  const edges = direction === 'all' ? graph.adjacent : graph[direction]
  const radius = Math.floor(depth) || 0
  distances.set(path, 0)
  // Map iteration visits newly appended keys in FIFO order, so the first visit is shortest.
  for (const [current, distance] of distances) {
    if (distance >= radius) break
    for (const next of edges.get(current) ?? []) {
      // Incoming and outgoing include handoffs; only adjacent is workspace-local by construction.
      if (!distances.has(next) && visible(graph, next, allowed)) distances.set(next, distance + 1)
    }
  }
  return distances
}

export function shortestPath(graph: NoteGraph, from: string, to: string,
  allowed?: Set<string>, skipIndexes = false): string[] {
  if (!visible(graph, from, allowed) || !visible(graph, to, allowed)) return []
  const previous = new Map<string, string | undefined>([[from, undefined]])
  for (const current of previous.keys()) {
    if (previous.has(to)) break
    for (const next of graph.adjacent.get(current) ?? []) {
      if (previous.has(next) || !visible(graph, next, allowed)) continue
      if (skipIndexes && next !== to && isProjectIndex(next)) continue
      previous.set(next, current)
    }
  }
  if (!previous.has(to)) return []
  const route: string[] = []
  for (let step: string | undefined = to; step !== undefined; step = previous.get(step)) route.push(step)
  return route.reverse()
}

/** Report the real direction(s), even if the route follows a backlink. */
export function linkEvidence(graph: NoteGraph, from: string, to: string) {
  const evidence: { source: string; target: string; excerpt: string }[] = []
  for (const [source, target] of [[from, to], [to, from]]) {
    const excerpt = graph.excerpt(source, target)
    if (excerpt) evidence.push({ source, target, excerpt })
  }
  return evidence
}

const genericTags = new Set([
  'article', 'articles', 'book', 'books', 'common', 'daily', 'draft', 'general', 'generic', 'human', 'inbox', 'index',
  'log', 'misc', 'miscellaneous', 'note', 'notes', 'other', 'personal', 'project', 'projects',
  'read', 'reading', 'reference', 'references', 'resource', 'resources', 'source', 'sources',
  'summary', 'tag', 'tags', 'todo', 'untagged', 'video', 'videos', 'youtube',
])
const tagKey = (tag: string) => tag.normalize('NFKC').trim().replace(/^#/, '').toLowerCase()
type Suggestion = { note: VaultNote; shared: VaultNote[]; tags: string[] }

/** Human reading suggestions are evidence, not edges. Never mutate the map to add them. */
export function suggestionsFor(graph: NoteGraph, path: string): Suggestion[] {
  const center = graph.notes.get(path)
  if (!center || !path.startsWith('00 Human/')) return []
  const direct = graph.adjacent.get(path)
  const candidates = new Map<string, Suggestion & { score: number }>()
  function candidate(other: string) {
    if (other === path || direct?.has(other)) return
    const note = graph.notes.get(other)
    if (!note) return
    let item = candidates.get(other)
    if (!item) {
      item = { note, shared: [], tags: [], score: 0 }
      candidates.set(other, item)
    }
    return item
  }

  // A shared link counts twice as much as an equally rare tag. Ignore broad navigation
  // hubs and ubiquitous tags: at most a quarter of the workspace, with a pair always
  // eligible and a 64-note ceiling to bound fan-out on large inventories.
  const common = Math.min(64, Math.max(2, Math.floor(graph.notes.size / 4)))
  for (const via of direct ?? []) {
    const links = graph.adjacent.get(via)
    const shared = graph.notes.get(via)
    if (!shared || !links || links.size > common) continue
    for (const other of links) {
      const item = candidate(other)
      if (!item) continue
      item.shared.push(shared)
      item.score += 2 / Math.log2(1 + links.size)
    }
  }

  const topics = new Map<string, { label: string; paths: Set<string> }>()
  for (const tag of center.tags ?? []) {
    const key = tagKey(tag)
    if (key && !genericTags.has(key)) topics.set(key, { label: tag.trim().replace(/^#/, ''), paths: new Set() })
  }
  if (topics.size) {
    for (const note of graph.notes.values()) {
      for (const tag of note.tags ?? []) {
        const topic = topics.get(tagKey(tag))
        if (topic && topic.paths.size <= common) topic.paths.add(note.path)
      }
    }
    for (const { label, paths } of topics.values()) {
      if (paths.size > common) continue
      for (const other of paths) {
        const item = candidate(other)
        if (!item) continue
        item.tags.push(label)
        item.score += 1 / Math.log2(1 + paths.size)
      }
    }
  }
  return [...candidates.values()].sort((a, b) => b.score - a.score ||
    a.note.title.localeCompare(b.note.title) || a.note.path.localeCompare(b.note.path))
    .slice(0, 5).map(({ note, shared, tags }) => ({ note, shared, tags }))
}
