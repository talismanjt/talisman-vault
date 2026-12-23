import type { VaultNote, VaultSnapshot } from './contracts.js'

const roots = { Human: '00 Human/', Machine: '01 Machine/' }
type Workspace = keyof typeof roots
type LinkResult = { status: 'resolved'; path: string } | { status: 'ambiguous' | 'missing' | 'unsafe' }

const fold = (value: string) => value.normalize('NFC').toLowerCase()
const unsafe = /[\\:\p{Cc}\p{Bidi_Control}]/u
const compareNotes = (a: VaultNote, b: VaultNote) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path)

/** Only canonical inventory paths can be returned. Never resolve a duplicate by scan order. */
export function createLinkResolver(notes: Iterable<Pick<VaultNote, 'path' | 'aliases' | 'properties'>>) {
  const paths = new Set<string>()
  const names = new Map<string, string | null>()
  function remember(name: string, path: string) {
    const key = fold(name)
    names.set(key, names.has(key) && names.get(key) !== path ? null : path)
  }
  for (const { path, aliases: suppliedAliases, properties } of notes) {
    if (!/^(00 Human|01 Machine)\/.+\.(md|base)$/i.test(path) || unsafe.test(path) ||
      path.split('/').some(part => !part || part.startsWith('.'))) continue
    paths.add(path)
    const parts = path.split('/')
    for (let i = 0; i < parts.length; i++) {
      const suffix = parts.slice(i).join('/')
      // A vault-qualified link must never match a nested folder of the same name.
      if (!i || !/^(00 Human|01 Machine)\//i.test(suffix)) remember(suffix, path)
    }
    const aliases = suppliedAliases ?? properties?.aliases
    for (const alias of Array.isArray(aliases) ? aliases : typeof aliases === 'string' ? [aliases] : []) {
      if (alias.trim() && !alias.includes('/')) remember(`${alias.trim().replace(/\.md$/i, '')}.md`, path)
    }
  }

  function lookup(sourcePath: string, name: string): LinkResult {
    const parts = name.split('/')
    if (unsafe.test(name) || parts.some(part => !part || (part.startsWith('.') && part !== '.' && part !== '..')) ||
        parts.at(-1)!.startsWith('.')) return { status: 'unsafe' }
    if (/^\.\.?\//.test(name)) {
      const relative = sourcePath.split('/').slice(0, -1)
      for (const part of parts) {
        if (part === '.') continue
        if (part === '..') {
          if (relative.length <= 1) return { status: 'unsafe' }
          relative.pop()
        } else relative.push(part)
      }
      name = relative.join('/')
    } else if (parts.some(part => part.startsWith('.'))) return { status: 'unsafe' }
    const file = /\.(md|base)$/i.test(name) ? name : `${name}.md`
    const path = paths.has(file) ? file : names.get(fold(file))
    if (path === null) return { status: 'ambiguous' }
    return path ? { status: 'resolved', path } : { status: 'missing' }
  }

  return function resolve(sourcePath: string, target: string, onFragment?: (fragment: string) => void): LinkResult {
    if (!paths.has(sourcePath)) return { status: 'unsafe' }
    const raw = target.trim().replace(/^!?\[\[(.*)\]\]$/, '$1').split('|', 1)[0].trim()
    // A literal indexed filename may itself contain a # or percent escape.
    if (raw.includes('#') || raw.includes('%')) {
      const literal = lookup(sourcePath, raw)
      if (literal.status === 'resolved' || literal.status === 'ambiguous') return literal
    }
    if (raw.includes('#') && onFragment) {
      const anchor = raw.slice(raw.indexOf('#') + 1)
      let decoded = anchor
      try { decoded = decodeURIComponent(anchor) } catch { /* A literal percent sign is valid. */ }
      onFragment(decoded)
    }
    if (raw.startsWith('#')) return { status: 'resolved', path: sourcePath }
    const name = raw.split('#', 1)[0].trim()
    if (!/%[\da-f]{2}/i.test(name)) return lookup(sourcePath, name)
    try { return lookup(sourcePath, decodeURIComponent(name)) } catch { return { status: 'unsafe' } }
  }
}

/** Prose only: skip fenced/indented code, inline code, comments and escaped openers. */
export function linkedTargets(body: string): string[] {
  let fence: { character: string; length: number } | undefined
  const prose = body.split(/\r?\n/).map(line => {
    const unquoted = line.replace(/^(?:[ \t]*>[ \t]?)+/, '')
    const marker = /^\s*(?:[-+*]\s+|\d+[.)]\s+)?(`{3,}|~{3,})(.*)$/.exec(unquoted)
    if (fence) {
      if (marker?.[1][0] === fence.character && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined
      return ''
    }
    if (marker) {
      fence = { character: marker[1][0], length: marker[1].length }
      return ''
    }
    return /^(?: {4}|\t)/.test(unquoted) ? '' : unquoted
  }).join('\n')
  const tokens = /<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|`+[^\n]*|\\.|(?<!\[)\[\[([^\n[\]|]+)(?:\|[^\n[\]]*)?\]\](?!\])|(?<!\[)\[[^\n[\]]*\]\((?:<([^>\n]+)>|([^\s()]+))(?:\s+"[^"\n]*")?\)/g
  const targets = new Set<string>()
  for (const match of prose.matchAll(tokens)) {
    const wiki = match[2]?.trim()
    if (wiki) targets.add(wiki)
    const markdown = match[3] ?? match[4]
    if (!markdown || /^(?:[a-z]+:|\/\/)/i.test(markdown)) continue
    const file = markdown.split('#', 1)[0]
    if (!/\.(md|base)$/i.test(file)) continue
    targets.add(/^(?:00(?: |%20)Human|01(?: |%20)Machine|\.\.?)\//i.test(file) ? markdown : `./${markdown}`)
  }
  return [...targets]
}

type Edges = Map<string, Set<string>>
function add(edges: Edges, from: string, to: string) {
  const links = edges.get(from) ?? new Set<string>()
  links.add(to)
  edges.set(from, links)
}

type Inventory = Pick<VaultSnapshot, 'humanNotes' | 'machineNotes' | 'projectGraphs'>
export function buildGraph(snapshot: Inventory, workspace: Workspace) {
  const records = [...snapshot.humanNotes, ...snapshot.machineNotes ?? []]
  const indexed = new Map(records.map(note => [note.path, note]))
  const notes = new Map([...indexed].filter(([path]) => path.startsWith(roots[workspace])))
  const ordered = [...notes.values()].sort(compareNotes)
  const resolve = createLinkResolver(indexed.values())
  const outgoing: Edges = new Map()
  const incoming: Edges = new Map()
  const adjacent: Edges = new Map()
  const cross: Edges = new Map()
  const graphify: Edges = new Map()
  const issues = new Map<string, { target: string; status: 'missing' | 'ambiguous' | 'unsafe' }[]>()
  let ambiguous = 0
  let unresolved = 0
  for (const { path, body } of indexed.values()) {
    if (!/\.md$/i.test(path)) continue
    for (const target of linkedTargets(body)) {
      const result = resolve(path, target)
      if (result.status !== 'resolved') {
        if (notes.has(path)) {
          const list = issues.get(path) ?? []
          list.push({ target, status: result.status })
          issues.set(path, list)
          unresolved++
          if (result.status === 'ambiguous') ambiguous++
        }
        continue
      }
      const to = result.path
      if (path === to || (!notes.has(path) && !notes.has(to))) continue
      add(outgoing, path, to)
      add(incoming, to, path)
      if (notes.has(path) && notes.has(to)) {
        add(adjacent, path, to)
        add(adjacent, to, path)
      } else add(cross, notes.has(path) ? path : to, notes.has(path) ? to : path)
    }
  }

  // Graphify is secondary, potentially stale evidence, never a source of nodes or backlinks.
  const projects = workspace === 'Machine' ? snapshot.projectGraphs ?? [] : []
  const mismatched = new Set<string>()
  for (const project of projects) {
    const paths = new Map(project.nodes.map(node => [node.id, node.path]))
    for (const edge of project.edges) {
      if (edge.confidence !== 'EXTRACTED' || edge.relation !== 'references') continue
      const from = paths.get(edge.from)
      const to = paths.get(edge.to)
      if (!from || !to || !notes.has(from) || !notes.has(to)) {
        mismatched.add(project.project)
        continue
      }
      if (from === to) continue
      if (!adjacent.get(from)?.has(to)) mismatched.add(project.project)
      add(graphify, from, to)
      add(graphify, to, from)
    }
  }
  return { notes, indexed, ordered, incoming, outgoing, adjacent, cross, issues, unresolved, ambiguous,
    graphify, mismatched, snapshots: projects.length }
}

export type NoteGraph = ReturnType<typeof buildGraph>

export function direction(graph: NoteGraph, center: string, path: string): 'incoming' | 'outgoing' | 'both' | undefined {
  if (graph.incoming.get(center)?.has(path)) return graph.outgoing.get(center)?.has(path) ? 'both' : 'incoming'
  return graph.outgoing.get(center)?.has(path) ? 'outgoing' : undefined
}

export function sharedNeighbors(graph: NoteGraph, a: string, b: string) {
  const left = graph.adjacent.get(a)
  const right = graph.adjacent.get(b)
  if (!left || !right || a === b) return []
  const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left]
  return [...smaller].filter(path => larger.has(path)).map(path => graph.notes.get(path)!)
}

export function connectionsFor(graph: NoteGraph, center: string) {
  return [...graph.adjacent.get(center) ?? []].map(path => ({
    note: graph.notes.get(path)!,
    direction: direction(graph, center, path)!,
    shared: sharedNeighbors(graph, center, path).length,
  })).sort((a, b) => b.shared - a.shared || Number(b.direction === 'both') - Number(a.direction === 'both') ||
    compareNotes(a.note, b.note))
}
