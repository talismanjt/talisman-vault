import { ArrowDownLeft, ArrowUpRight, ExternalLink, FileText, MoveUpRight, Network, Search } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import type { VaultNote, VaultSnapshot } from '../../shared/contracts.js'
import type { Workspace } from '../lib/workspace'
import { Button } from './ui/button'
import './knowledge-graph.css'

interface KnowledgeGraphProps {
  snapshot: VaultSnapshot
  workspace: Workspace
  onOpenSource: (path: string) => void
}

type Direction = 'incoming' | 'outgoing' | 'both'
type Neighbor = { note: VaultNote; direction: Direction }

const directionLabel: Record<Direction, string> = {
  incoming: 'Links to the center note',
  outgoing: 'Linked from the center note',
  both: 'Links in both directions',
}
const pageSize = 8
const workspaceRoot = { Human: '00 Human', Machine: '01 Machine' }

function linkedTargets(body: string): string[] {
  // This is a deliberately limited prose scanner, not a Markdown renderer.
  // Don't interpret code, comments or escaped opening brackets as wikilinks.
  let fence: { character: string; length: number } | undefined
  const prose = body.split(/\r?\n/).map((line) => {
    const unquoted = line.replace(/^(?:[ \t]*>[ \t]?)+/, '')
    const marker = /^\s*(?:[-+*]\s+|\d+[.)]\s+)?(`{3,}|~{3,})(.*)$/.exec(unquoted)
    if (fence) {
      if (marker?.[1][0] === fence.character && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined
      }
      return ''
    }
    if (marker) {
      fence = { character: marker[1][0], length: marker[1].length }
      return ''
    }
    return /^(?: {4}|\t)/.test(unquoted) ? '' : unquoted
  }).join('\n')

  const tokens = /<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|`+[^\n]*|\\.|(?<!\[)\[\[([^\n#[\]|]+)(?:#[^\n[\]|]*)?(?:\|[^\n[\]]*)?\]\](?!\])/g
  return [...prose.matchAll(tokens)].flatMap((match) => match[2]?.trim() ? [match[2].trim()] : [])
}

function buildGraph(snapshot: VaultSnapshot, workspace: Workspace) {
  const root = workspaceRoot[workspace]
  const projects = workspace === 'Machine' ? snapshot.projectGraphs ?? [] : []
  const graphNotes = new Map<string, VaultNote>()
  for (const project of projects) {
    for (const node of project.nodes) {
      if (!graphNotes.has(node.path)) graphNotes.set(node.path, {
        path: node.path, title: node.path.split('/').at(-1)?.replace(/\.md$/, '') ?? node.label, body: '',
      })
    }
  }
  const records = workspace === 'Human' ? snapshot.humanNotes : [...graphNotes.values(), ...snapshot.tasks]
  const notes = new Map(records.filter(({ path }) => path.startsWith(`${root}/`)).map((note) => [note.path, note]))
  const ordered = [...notes.values()].sort((a, b) =>
    a.title.localeCompare(b.title) || a.path.localeCompare(b.path))
  const knownPaths = new Set([...snapshot.humanNotes, ...snapshot.tasks, ...snapshot.workflows, ...graphNotes.values(),
    ...(snapshot.brief ? [snapshot.brief, ...snapshot.brief.reviews, ...snapshot.brief.connections] : []),
  ].map(({ path }) => path))
  const suffixes = new Map<string, string | null>()
  for (const path of knownPaths) {
    const segments = path.split('/')
    // A shorthand is usable only when it names exactly one indexed path.
    for (let start = 1; start < segments.length; start++) {
      const suffix = segments.slice(start).join('/')
      suffixes.set(suffix, suffixes.has(suffix) ? null : path)
    }
  }

  function resolve(source: string, target: string) {
    if (/^\/|[\\:]/u.test(target) || Array.from(target).some(character => character.charCodeAt(0) < 32)) return undefined
    const file = target.endsWith('.md') ? target : `${target}.md`
    const segments = file.split('/')
    if (segments.some((part) => !part)) return undefined
    if (/^\.\.?\//.test(target)) {
      const relative = source.split('/').slice(0, -1)
      for (const part of segments) {
        if (part === '.') continue
        if (part === '..') {
          if (relative.length <= 1) return undefined
          relative.pop()
        } else relative.push(part)
      }
      return relative.join('/')
    }
    if (segments.includes('.') || segments.includes('..')) return undefined
    if (segments.length > 1 && Object.values(workspaceRoot).includes(segments[0])) return file
    return suffixes.get(file) ?? undefined
  }

  const outgoing = new Map<string, Set<string>>()
  const incoming = new Map<string, Set<string>>()
  const graphLinks = new Set<string>()
  function addLink(from: string, to: string) {
    if (from === to || !notes.has(from) || !notes.has(to)) return
    const links = outgoing.get(from) ?? new Set<string>()
    links.add(to)
    outgoing.set(from, links)
    const backlinks = incoming.get(to) ?? new Set<string>()
    backlinks.add(from)
    incoming.set(to, backlinks)
  }
  for (const project of projects) {
    const paths = new Map(project.nodes.map(node => [node.id, node.path]))
    for (const edge of project.edges) {
      const from = paths.get(edge.from)
      const to = paths.get(edge.to)
      if (!from || !to || from === to || edge.confidence !== 'EXTRACTED' || edge.relation !== 'references') continue
      addLink(from, to)
      graphLinks.add(JSON.stringify([from, to].sort()))
      if (!project.directed) addLink(to, from)
    }
  }
  for (const note of ordered) {
    for (const target of linkedTargets(note.body)) {
      const path = resolve(note.path, target)
      if (path) addLink(note.path, path)
    }
  }

  return { notes, ordered, outgoing, incoming, graphLinks, hasProjects: projects.length > 0 }
}

function LinkDiagram({ neighbors, selectedPath }: { neighbors: Neighbor[]; selectedPath: string }) {
  const nodes = neighbors.map(({ note }, index) => {
    const angle = -Math.PI / 2 + index * 2 * Math.PI / neighbors.length
    return { path: note.path, x: 160 + 122 * Math.cos(angle), y: 101 + 74 * Math.sin(angle) }
  })

  return (
    <figure className="knowledge-diagram" aria-hidden="true">
      <svg viewBox="0 0 320 202" focusable="false">
        <ellipse className="knowledge-diagram-orbit" cx="160" cy="101" rx="122" ry="74" />
        {nodes.map(({ path, x, y }) => (
          <line key={path} x1="160" y1="101" x2={x} y2={y} data-selected={path === selectedPath} />
        ))}
        <circle className="knowledge-diagram-center" cx="160" cy="101" r="21" />
        <circle className="knowledge-diagram-center-ring" cx="160" cy="101" r="27" />
        <text className="knowledge-diagram-center-label" x="160" y="101" dy=".35em">0</text>
        {nodes.map(({ path, x, y }, index) => (
          <g key={path} data-selected={path === selectedPath}>
            <circle cx={x} cy={y} r="15" />
            <text x={x} y={y} dy=".35em">{index + 1}</text>
          </g>
        ))}
      </svg>
      <figcaption><span>0</span> Center note <span>1–{neighbors.length}</span> Direct connections</figcaption>
    </figure>
  )
}

function GraphWorkspace({ snapshot, workspace, onOpenSource }: KnowledgeGraphProps) {
  const graph = useMemo(() => buildGraph(snapshot, workspace), [snapshot, workspace])
  const id = useId()
  const centerHeading = useRef<HTMLHeadingElement>(null)
  const [centerPath, setCenterPath] = useState('')
  const [previousCenters, setPreviousCenters] = useState<string[]>([])
  const [selectedPath, setSelectedPath] = useState('')
  const [query, setQuery] = useState('')
  const [searchPage, setSearchPage] = useState(0)
  const [filter, setFilter] = useState<'all' | 'incoming' | 'outgoing'>('all')
  const [neighborPage, setNeighborPage] = useState(0)
  const center = graph.notes.get(centerPath) ?? graph.ordered.find(({ path }) =>
    graph.incoming.has(path) || graph.outgoing.has(path)) ?? graph.ordered[0]
  const outgoing = center ? graph.outgoing.get(center.path) : undefined
  const incoming = center ? graph.incoming.get(center.path) : undefined
  const adjacent = new Set([...(incoming ?? []), ...(outgoing ?? [])])
  const neighbors: Neighbor[] = [...adjacent].map((path) => ({
    note: graph.notes.get(path)!,
    direction: outgoing?.has(path) ? incoming?.has(path) ? 'both' : 'outgoing' : 'incoming',
  }))
  neighbors.sort((a, b) => a.note.title.localeCompare(b.note.title) || a.note.path.localeCompare(b.note.path))
  const shown = neighbors.filter(({ direction }) => filter === 'all' || direction === 'both' || direction === filter)
  const lastPage = Math.max(0, Math.ceil(shown.length / pageSize) - 1)
  const page = Math.min(neighborPage, lastPage)
  const displayedNeighbors = shown.slice(page * pageSize, (page + 1) * pageSize)
  const selectedNeighbor = shown.find(({ note }) => note.path === selectedPath)
  const selection = selectedNeighbor?.note ?? center
  const term = query.trim().toLocaleLowerCase()
  const matches = term ? graph.ordered.filter(({ path, title }) =>
    `${title} ${path}`.toLocaleLowerCase().includes(term)) : []
  const matchLastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1)
  const matchPage = Math.min(searchPage, matchLastPage)
  const displayedMatches = matches.slice(matchPage * pageSize, (matchPage + 1) * pageSize)
  const priorCenter = previousCenters.find((path) => graph.notes.has(path) && path !== center?.path)

  function changeCenter(path: string, goBack = false) {
    if (goBack) setPreviousCenters(previousCenters.slice(previousCenters.indexOf(path) + 1))
    else if (center && center.path !== path) setPreviousCenters([center.path, ...previousCenters].slice(0, 20))
    setCenterPath(path)
    setSelectedPath('')
    setNeighborPage(0)
    setFilter('all')
    setQuery('')
    setSearchPage(0)
    requestAnimationFrame(() => centerHeading.current?.focus())
  }

  const sourceKind = workspace === 'Human' ? 'Human notes' : 'Machine notes'
  return (
    <div className="knowledge-graph">
      <p className="knowledge-coverage muted">
        {workspace === 'Human'
          ? 'Shows direct wikilinks between indexed Human notes.'
          : graph.hasProjects
            ? 'Shows extracted references from local Graphify snapshots and direct task wikilinks. Undirected references appear in both directions.'
            : 'Shows direct wikilinks between indexed Machine task notes. No usable project Graphify snapshot was found.'}
        {' '}Links outside this workspace and links that can’t be uniquely matched are omitted.
      </p>
      {center && selection ? (
        <>
          <section className="panel knowledge-find" aria-labelledby={`${id}-find`}>
            <div className="panel-header"><h2 id={`${id}-find`}><Search aria-hidden="true" size={16} /> Find a starting note</h2></div>
            <label className="knowledge-query">
              <span>Search {sourceKind} by title or path</span>
              <input type="search" value={query} onChange={(event) => {
                setQuery(event.target.value)
                setSearchPage(0)
              }} />
            </label>
            {term && (
              <>
                <p className="muted knowledge-results" role="status">{matches.length} {matches.length === 1 ? 'match' : 'matches'}
                  {matchLastPage > 0 && ` · Page ${matchPage + 1} of ${matchLastPage + 1}`}
                </p>
                <ul className="note-list">
                  {displayedMatches.map((note) => (
                    <li key={note.path}>
                      <button type="button" className="note-row" onClick={() => changeCenter(note.path)}>
                        <FileText size={16} className="row-icon" aria-hidden="true" />
                        <span className="row-label"><strong>{note.title}</strong><small className="mono muted">{note.path}</small></span>
                        <MoveUpRight size={16} className="row-arrow" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {matchLastPage > 0 && (
                  <div className="knowledge-pagination">
                    <Button aria-disabled={matchPage === 0} onClick={() => setSearchPage(Math.max(0, matchPage - 1))}>Previous results</Button>
                    <Button aria-disabled={matchPage === matchLastPage} onClick={() => setSearchPage(Math.min(matchLastPage, matchPage + 1))}>Next results</Button>
                  </div>
                )}
              </>
            )}
          </section>
          <div className="knowledge-columns">
            <section className="panel knowledge-neighborhood" aria-labelledby={`${id}-center`}>
              <header className="panel-header">
                <h2 id={`${id}-center`} tabIndex={-1} ref={centerHeading}><Network aria-hidden="true" size={16} /> {center.title}</h2>
                {priorCenter && <Button onClick={() => changeCenter(priorCenter, true)}>Back to previous center</Button>}
              </header>
              <div className="knowledge-toolbar">
                <label className="project-filter">
                  <span>Direction</span>
                  <select value={filter} onChange={(event) => {
                    const value = event.target.value
                    setFilter(value === 'incoming' || value === 'outgoing' ? value : 'all')
                    setNeighborPage(0)
                    setSelectedPath('')
                  }}>
                    <option value="all">All directions</option>
                    <option value="incoming">Incoming links</option>
                    <option value="outgoing">Outgoing links</option>
                  </select>
                </label>
                <p className="muted" role="status">
                  {shown.length} direct {shown.length === 1 ? 'connection' : 'connections'}
                  {lastPage > 0 && ` · Page ${page + 1} of ${lastPage + 1}`}
                </p>
              </div>
              {displayedNeighbors.length > 0 && <LinkDiagram neighbors={displayedNeighbors} selectedPath={selection.path} />}
              <ul className="note-list" aria-label="Center note and direct connections">
                <li>
                  <button type="button" className="note-row knowledge-choice" aria-pressed={selection.path === center.path}
                    onClick={() => setSelectedPath('')}>
                    <span className="knowledge-node-number mono" aria-hidden="true">0</span>
                    <span className="row-label"><strong>{center.title}</strong><small className="muted">Center note</small><small className="mono muted">{center.path}</small></span>
                  </button>
                </li>
                {displayedNeighbors.map(({ note, direction }, index) => (
                  <li key={note.path}>
                    <button type="button" className="note-row knowledge-choice" aria-pressed={selection.path === note.path}
                      onClick={() => setSelectedPath(note.path)}>
                      <span className="knowledge-node-number mono" aria-hidden="true">{index + 1}</span>
                       <span className="row-label"><strong>{note.title}</strong><small className="muted">{directionLabel[direction]}
                         {graph.graphLinks.has(JSON.stringify([center.path, note.path].sort())) && ' · Graphify reference'}</small>
                        <small className="mono muted">{note.path}</small></span>
                      {direction === 'incoming' ? <ArrowDownLeft size={16} className="row-arrow" aria-hidden="true" />
                        : direction === 'outgoing' ? <ArrowUpRight size={16} className="row-arrow" aria-hidden="true" /> : null}
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length === 0 && <p className="empty-copy">{neighbors.length
                ? 'No direct connections match this direction.' : 'No direct wikilinks resolve to another indexed note from or to this note.'}</p>}
              {lastPage > 0 && (
                <div className="knowledge-pagination">
                  <Button aria-disabled={page === 0} onClick={() => {
                    if (page === 0) return
                    setNeighborPage(page - 1)
                    setSelectedPath('')
                  }}>Previous connections</Button>
                  <Button aria-disabled={page === lastPage} onClick={() => {
                    if (page === lastPage) return
                    setNeighborPage(page + 1)
                    setSelectedPath('')
                  }}>Next connections</Button>
                </div>
              )}
            </section>
            <aside className="inspector knowledge-inspector" aria-labelledby={`${id}-selected`}>
              <div className="inspector-content">
                <h2 id={`${id}-selected`}>{selection.title}</h2>
                <p className="source-path mono">{selection.path}</p>
                <div className="knowledge-source-actions">
                  <Button variant="primary" onClick={() => onOpenSource(selection.path)}><ExternalLink /> Open in Obsidian</Button>
                  {selectedNeighbor && (
                    <Button onClick={() => changeCenter(selection.path)}><Network /> Explore this note’s links</Button>
                  )}
                </div>
                {selectedNeighbor && <p className="knowledge-evidence muted">{directionLabel[selectedNeighbor.direction]}.</p>}
              </div>
            </aside>
          </div>
        </>
      ) : <div className="panel"><p className="empty-copy">No {sourceKind} were found in this vault.</p></div>}
    </div>
  )
}

export function KnowledgeGraph(props: KnowledgeGraphProps) {
  // A workspace change resets the local graph and selection, rather than leaking state across sides.
  return <GraphWorkspace key={`${props.workspace}:${props.snapshot.vaultName}`} {...props} />
}
