import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, BookOpen, ExternalLink, Focus, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/choice'
import { SearchField } from '@/components/shared/search-field'
import type { VaultNote, VaultSnapshot, VaultTask } from '../../../shared/contracts.js'
import { connectionsFor, direction, sharedNeighbors, type NoteGraph } from '../../../shared/graph.js'
import { linkEvidence, neighborhood, suggestionsFor } from '../../../shared/graph-explore.js'
import { projectName, type GraphState } from './session'

const relation = { incoming: 'Backlink', outgoing: 'Outgoing link', both: 'Links both ways' }
type PickNote = (path: string) => void

export function matchNotes(notes: VaultNote[], term: string) {
  const query = term.trim().normalize().toLowerCase()
  if (!query) return notes
  return notes.filter(note => [note.title, note.path, ...note.tags ?? [], ...note.aliases ?? []]
    .some(text => text.normalize().toLowerCase().includes(query)))
}

export function Results({ notes, label, onSelect, detail, selected }: {
  notes: VaultNote[]; label: string; onSelect: PickNote; detail?: (note: VaultNote) => string; selected?: string
}) {
  const [page, setPage] = useState(() => {
    const index = selected ? notes.findIndex(note => note.path === selected) : 0
    return Math.floor(Math.max(0, index) / 20)
  })
  const list = useRef<HTMLUListElement>(null)
  function changePage(next: number) {
    setPage(next)
    requestAnimationFrame(() => list.current?.querySelector('button')?.focus())
  }
  const last = Math.max(0, Math.ceil(notes.length / 20) - 1)
  const current = Math.min(last, page)
  return <>
    <ul ref={list} aria-label={label} className="graph-results">
      {notes.slice(current * 20, current * 20 + 20).map(note => (
        <li key={note.path}>
          <Button variant="item" aria-pressed={selected === note.path} onClick={() => onSelect(note.path)}>
            <strong>{note.title}</strong>
            {detail && <span>{detail(note)}</span>}
            <small className="mono">{note.path}</small>
          </Button>
        </li>
      ))}
    </ul>
    {last > 0 && <div className="graph-actions">
      <Button disabled={!current} onClick={() => changePage(current - 1)}>Previous</Button>
      <span role="status">{current + 1} / {last + 1}</span>
      <Button disabled={current === last} onClick={() => changePage(current + 1)}>Next</Button>
    </div>}
  </>
}

function Endpoint({ label, note, notes, choose }: {
  label: string; note?: VaultNote; notes: VaultNote[]; choose: PickNote
}) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => matchNotes(notes, query), [notes, query])
  return <div className="graph-endpoint">
    <strong>{label}</strong>
    {note ? <Button className="graph-change" title={note.path} aria-label={`Change ${label}: ${note.title}`}
      onClick={() => choose('')}>{note.title}<span>Change</span></Button>
      : <>
        <SearchField aria-label={label} placeholder="Find a note…" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && results.length) choose(results[0].path) }} />
        <div className="graph-choices">
          {results.length ? <Results key={query} notes={results} label={`${label} options`} onSelect={choose} /> : 'No matching notes.'}
        </div>
      </>}
  </div>
}

function Evidence({ graph, from, to, read, step }: { graph: NoteGraph; from: string; to: string; read: PickNote; step?: number }) {
  const evidence = useMemo(() => linkEvidence(graph, from, to), [graph, from, to])
  return <>{step && <p className="graph-step">Step {step} · {graph.notes.get(from)?.title} → {graph.notes.get(to)?.title}</p>}
    {evidence.map(link => (
    <div className="graph-evidence" key={link.source}>
      <strong>{graph.notes.get(link.source)?.title} → {graph.notes.get(link.target)?.title}</strong>
      {link.source !== from && <small>{evidence.length === 1 ? 'Following a backlink' : 'Also linked in reverse'}</small>}
      <blockquote>{link.excerpt}</blockquote>
      <Button variant="link" onClick={() => read(link.source)}>Read source</Button>
    </div>
  ))}</>
}

function PathSteps({ graph, route, read }: { graph: NoteGraph; route: string[]; read: PickNote }) {
  const [start, setStart] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  const size = 10
  const count = route.length - 1
  function jump(next: number) {
    setStart(next)
    title.current?.focus()
  }
  return <>
    <h3 ref={title} tabIndex={-1} role="status">{count} {count === 1 ? 'link' : 'links'} on the shortest path</h3>
    <ol start={start + 1}>{route.slice(start + 1, start + size + 1).map((path, i) => <li key={path}>
      <Evidence graph={graph} from={route[start + i]} to={path} step={start + i + 1} read={read} />
    </li>)}</ol>
    {count > size && <div className="graph-actions">
      <Button disabled={!start} onClick={() => jump(start - size)}>Previous steps</Button>
      <Button disabled={start + size >= count} onClick={() => jump(start + size)}>Next steps</Button>
    </div>}
  </>
}

export function PathPanel({ graph, state, route, machine, update, broaden, read }: {
  graph: NoteGraph; state: GraphState; route: string[]; machine: boolean
  update: (next: Partial<GraphState>) => void; broaden?: () => void; read: PickNote
}) {
  const from = graph.notes.get(state.from)
  const to = graph.notes.get(state.to)
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('input[type="search"], [role="status"]')?.focus()
  }, [from, to])
  return <div ref={panel} className="graph-path">
    <Endpoint key={`from:${state.from}`} label="From" note={from} notes={graph.ordered} choose={path => update({ from: path })} />
    {from && <Endpoint key={`to:${state.to}`} label="To" note={to} notes={graph.ordered} choose={path => update({ to: path })} />}
    {machine && <label><Checkbox checked={state.skipIndexes} onChange={e => update({ skipIndexes: e.target.checked })} /> Skip project indexes</label>}
    {from && to && (from === to ? <p role="status" tabIndex={-1}>Choose two different notes.</p> : route.length ?
      <PathSteps key={`${state.from}:${state.to}:${route.length}:${state.skipIndexes}`} graph={graph} route={route} read={read} />
      : <>
      <p role="status" tabIndex={-1}>No path found {broaden ? 'in this view' : 'in the indexed links'}.</p>
      {broaden && <Button onClick={broaden}>Try the full map</Button>}
      {state.skipIndexes && <Button onClick={() => update({ skipIndexes: false })}>Include project indexes</Button>}
    </>)}
  </div>
}

function RelatedReading({ graph, note, onSelect }: { graph: NoteGraph; note: VaultNote; onSelect: PickNote }) {
  const suggestions = useMemo(() => suggestionsFor(graph, note.path), [graph, note])
  if (!suggestions.length) return null
  return <section>
    <h3>Related reading</h3>
    <p className="muted">Suggestions outside your direct links.</p>
    <Results label="Related reading" notes={suggestions.map(item => item.note)} onSelect={onSelect} detail={item => {
      const { shared, tags } = suggestions.find(row => row.note === item)!
      return [shared.length ? `Connected through ${shared.slice(0, 3).map(n => n.title).join(', ')}` : 'Tags only',
        ...tags.slice(0, 3).map(tag => `#${tag}`)].join(' · ')
    }} />
  </section>
}

function ProjectTrace({ graph, task, trace, read, paths }: {
  graph: NoteGraph; task: VaultTask; trace: PickNote; read: PickNote; paths: Set<string>
}) {
  const project = projectName(task.path)
  const records = useMemo(() => graph.ordered.filter(n => project && projectName(n.path) === project &&
    /\/(?:Context\.md|(?:Activity|Decisions)\/.+\.md)$/i.test(n.path)), [graph, project])
  const distances = useMemo(() => neighborhood(graph, task.path, 3, 'all', paths), [graph, task, paths])
  const linked = records.filter(n => distances.has(n.path)).sort((a, b) => distances.get(a.path)! - distances.get(b.path)!)
  const others = records.filter(n => !distances.has(n.path))
  return <section>
    <h3>Project context</h3>
    {linked.length ? <Results notes={linked} label="Linked project records" onSelect={trace}
      detail={n => distances.get(n.path) === 1 ? 'Direct link · Show path' : `${distances.get(n.path)} links away · Show path`} />
      : <p>No decisions, activity or context within three links in this view.</p>}
    {!!others.length && <details>
      <summary>Also filed in {project} · {others.length}</summary>
      <p>Grouped by folder. Open a record to check its relevance.</p>
      <Results notes={others} label="Other project records" onSelect={read} />
    </details>}
  </section>
}

export function NotePanel({ graph, note, center, task, onSelect, focus, read, open, plan, board, path, paths }: {
  graph: NoteGraph; note: VaultNote; center?: VaultNote; task?: VaultTask; paths: Set<string>
  onSelect: PickNote; focus: PickNote; read: PickNote; open: PickNote; plan: PickNote; board: PickNote; path: (to?: string) => void
}) {
  const human = note.path.startsWith('00 Human/')
  const links = useMemo(() => connectionsFor(graph, note.path), [graph, note])
  const byPath = new Map(links.map(link => [link.note.path, link]))
  const pair = center && direction(graph, center.path, note.path)
  const common = center && pair ? sharedNeighbors(graph, center.path, note.path) : []
  const tags = center && pair ? center.tags?.filter(tag => note.tags?.includes(tag)) ?? [] : []
  const cross = [...graph.cross.get(note.path) ?? []]
  const references = [...graph.graphify.get(note.path) ?? []]
  return <>
    <p className="mono muted">{note.path}</p>
    {task && <strong>{task.project} · {task.status}</strong>}
    <div className="graph-actions">
      {center !== note && <Button variant="primary" onClick={() => focus(note.path)}><Focus /> Focus here</Button>}
      <Button onClick={() => path()}><Route /> Find a path</Button>
      {task && <Button onClick={() => board(note.path)}>Open in Kanban</Button>}
      <Button onClick={() => read(note.path)}><BookOpen /> Read in Library</Button>
      <Button onClick={() => open(note.path)}><ExternalLink /> Open in Obsidian</Button>
      {(human || projectName(note.path)) && /\.md$/i.test(note.path) && <Button variant="link" onClick={() => plan(note.path)}>
        Plan a follow-up <ArrowRight size={14} />
      </Button>}
    </div>
    {graph.issues.has(note.path) && <section><h3>Unresolved targets</h3>
      {graph.issues.get(note.path)!.map(issue => <p key={issue.target}>
        {issue.status === 'unsafe' ? 'Unsafe target ignored' : `${issue.status === 'missing' ? 'Not indexed' : 'Ambiguous'}: ${issue.target}`}
      </p>)}
    </section>}
    {center && pair && <section>
      <h3>{relation[pair]} · {common.length} shared neighbors</h3>
      <Evidence graph={graph} from={center.path} to={note.path} read={read} />
      {!!tags.length && <p>Shared tags: {tags.join(', ')}</p>}
      {!!common.length && <details><summary>Shared notes</summary><Results label="Shared notes" notes={common} onSelect={onSelect} /></details>}
    </section>}
    {task && <ProjectTrace graph={graph} task={task} trace={path} read={read} paths={paths} />}
    <details><summary>Note preview</summary><p className="whitespace-pre-wrap">{note.body.trim().slice(0, 600) || 'No text to preview.'}</p></details>
    {human && <RelatedReading graph={graph} note={note} onSelect={onSelect} />}
    {!!cross.length && <details open={!links.length}>
      <summary>Across to {human ? 'Machine' : 'Human'} · {cross.length}</summary>
      <Results notes={cross.map(p => graph.indexed.get(p)!)} label="Cross-workspace links" onSelect={open}
        detail={n => `${relation[direction(graph, note.path, n.path)!]} · Open in Obsidian`} />
    </details>}
    {!!references.length && <details><summary>Graphify references · {references.length}</summary>
      <p>Snapshot evidence may be out of date.</p>
      <Results label="Graphify references" notes={references.map(p => graph.notes.get(p)!)} onSelect={open} detail={() => 'Open in Obsidian'} />
    </details>}
    <section>
      <h3>Direct connections · {links.length}</h3>
      {!links.length && <p>No links within this workspace.</p>}
      <Results label="Direct connections" notes={links.map(link => link.note)} onSelect={onSelect} detail={n => {
        const item = byPath.get(n.path)!
        return `${relation[item.direction]} · ${item.shared} shared neighbors`
      }} />
    </section>
  </>
}

export function Manifests({ graph, snapshot }: { graph: NoteGraph; snapshot: VaultSnapshot }) {
  const stale = snapshot.health.filter(check => check.name.endsWith(' project graph') && check.status === 'failed')
  return <>
    {graph.snapshots ? <details>
      <summary>Project manifests · Differences in {snapshot.projectGraphs?.filter(item => item.manifest === 'differs').length} of {graph.snapshots}</summary>
      <p>Compares Markdown inputs only. Differences can include excluded files. The map uses indexed links.</p>
      {snapshot.projectGraphs?.map(item => <p key={item.project}>{item.project} · {
        item.manifest === 'matches' ? 'Markdown matches' : item.manifest === 'differs' ? 'Markdown differs' : 'Unverified'
      }</p>)}
    </details> : <p>No Graphify snapshot available.</p>}
    {!!graph.mismatched.size && <p>Snapshot links differ from the index: {[...graph.mismatched].join(', ')}.</p>}
    {stale.map(check => <p key={check.name}>{check.date} · {check.detail}</p>)}
  </>
}
