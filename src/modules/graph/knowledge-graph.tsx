import { EmptyState } from '@/components/shared/feedback'
import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { ExternalLink, Minus, Network, Plus } from 'lucide-react'
import { SearchField } from '@/components/shared/search-field'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { VaultNote, VaultSnapshot } from '../../../shared/contracts.js'
import { buildGraph, connectionsFor, direction, sharedNeighbors, type NoteGraph } from '../../../shared/graph.js'
import type { Workspace } from '@/lib/workspace'
import { Button } from '@/components/ui/button'
import './knowledge-graph.css'

interface KnowledgeGraphProps {
  onReadNote: (path: string) => void
  snapshot: VaultSnapshot
  workspace: Workspace
  onOpenSource: (path: string) => void
}

const directionLabel = { incoming: 'Backlink', outgoing: 'Outgoing link', both: 'Links both ways' }
const pageSize = 8
const initialView = { x: 0, y: 0, zoom: 1 }

function group(note: VaultNote) {
  const parts = note.path.split('/')
  if (parts[0] === '00 Human' && note.tags?.length) return `#${note.tags[0]}`
  if (parts.length > 3 && parts[1] === 'Projects') return parts[2]
  return parts.length > 2 ? parts[1] : parts[0]
}

// Keep neighboring projects/topics together on concentric rings. Focus reserves the origin.
function layout(notes: VaultNote[], center: string) {
  const ordered = center ? notes : notes.map(note => ({ note, group: group(note) }))
    .sort((a, b) => a.group.localeCompare(b.group)).map(item => item.note)
  const points = new Map<string, { x: number; y: number }>()
  const rings = Math.ceil((Math.sqrt(1 + 4 * (ordered.length - 1) / 3) - 1) / 2)
  let i = 0
  for (let ring = 0; ring <= rings; ring++) {
    const count = Math.min(ring * 6 || 1, ordered.length - i)
    for (let j = 0; j < count; j++) {
      const angle = j * 2 * Math.PI / count - Math.PI / 2 + ring * .21
      const radius = ring / (rings || 1)
      points.set(ordered[i++].path, { x: radius * Math.cos(angle), y: radius * Math.sin(angle) })
    }
  }
  return points
}

interface MapProps {
  graph: NoteGraph
  notes: VaultNote[]
  center: string
  selected: string
  strong: Set<string>
  onSelect: (path: string) => void
}

function NoteMap({ graph, notes, center, selected, strong, onSelect }: MapProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const hits = useRef<{ path: string; x: number; y: number }[]>([])
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const [view, setView] = useState(initialView)
  const [labels, setLabels] = useState(true)
  const [visible, setVisible] = useState<number | null>(null)
  const points = useMemo(() => layout(notes, center), [notes, center])
  const anchor = center || selected
  const instructions = useId()

  function zoom(factor: number) {
    setView(previous => {
      const scale = Math.min(32, Math.max(.5, previous.zoom * factor))
      return { x: previous.x * scale / previous.zoom, y: previous.y * scale / previous.zoom, zoom: scale }
    })
  }

  useEffect(() => {
    const element = canvas.current!
    const context = element.getContext('2d')!
    let frame = 0
    function draw() {
      cancelAnimationFrame(frame)
      const { clientWidth: width, clientHeight: height } = element
      const ratio = window.devicePixelRatio
      element.width = width * ratio
      element.height = height * ratio
      context.scale(ratio, ratio)
      const style = getComputedStyle(element)
      const colors = { primary: style.color, line: style.borderTopColor, text: style.caretColor, inset: style.backgroundColor }
      const sx = (width / 2 - 20) * view.zoom
      const sy = (height / 2 - 20) * view.zoom
      const x = (value: number) => width / 2 + view.x + value * sx
      const y = (value: number) => height / 2 + view.y + value * sy
      const radius = Math.min(7, Math.max(1, Math.min(sx, sy) / (2 * Math.sqrt(points.size))))
      hits.current = []
      setVisible(null)

      // Draw in batches rather than mounting one DOM element per link and note.
      function* paint() {
        for (const [path, point] of points) {
          for (const to of graph.adjacent.get(path) ?? []) {
            yield
            const end = points.get(to)
            if (!end || path >= to) continue
            const neighbor = path === anchor ? to : to === anchor ? path : ''
            context.strokeStyle = neighbor ? colors.primary : colors.line
            context.lineWidth = strong.has(neighbor) ? 2.5 : neighbor ? 1.4 : .65
            context.beginPath()
            context.moveTo(x(point.x), y(point.y))
            context.lineTo(x(end.x), y(end.y))
            context.stroke()
          }
        }
        const captions: { path: string; x: number; y: number }[] = []
        for (const [path, point] of points) {
          yield
          const px = x(point.x)
          const py = y(point.y)
          if (px < 0 || px > width || py < 0 || py > height) continue
          const hit = { path, x: px, y: py }
          hits.current.push(hit)
          const active = path === selected || path === center
          const size = active ? 8 : radius + Math.min(radius / 2, Math.log2(graph.adjacent.get(path)?.size ?? 1))
          context.beginPath()
          context.arc(px, py, size, 0, 2 * Math.PI)
          context.fillStyle = graph.adjacent.has(path) ? colors.primary : colors.inset
          context.fill()
          context.strokeStyle = active ? colors.text : colors.primary
          context.lineWidth = active ? 3 : 1
          context.stroke()
          if (active) captions.unshift(hit)
          else if (captions.length < 250) captions.push(hit)
        }
        setVisible(hits.current.length)
        if (!labels) return
        context.font = `600 12px ${style.fontFamily}`
        const used: { x: number; y: number; width: number }[] = []
        for (const hit of captions) {
          const name = graph.notes.get(hit.path)!.title
          const label = name.length > 24 ? `${name.slice(0, 23)}…` : name
          const w = Math.min(width, context.measureText(label).width + 8)
          const left = Math.max(0, Math.min(width - w, hit.x - w / 2))
          const top = hit.y > 31 ? hit.y - 30 : hit.y + 11
          if (used.some(box => Math.abs(top - box.y) < 20 && left < box.x + box.width && left + w > box.x)) continue
          used.push({ x: left, y: top, width: w })
          context.fillStyle = colors.inset
          context.fillRect(left, top, w, 18)
          context.fillStyle = colors.text
          context.fillText(label, left + 4, top + 13, w - 8)
        }
      }
      const painter = paint()
      function batch() {
        for (let i = 0; i < 4000; i++) if (painter.next().done) return
        frame = requestAnimationFrame(batch)
      }
      frame = requestAnimationFrame(batch)
    }
    const resize = new ResizeObserver(draw)
    resize.observe(element)
    const theme = new MutationObserver(draw)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')
    scheme.addEventListener('change', draw)
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoom(event.deltaY < 0 ? 1.2 : 1 / 1.2)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      theme.disconnect()
      scheme.removeEventListener('change', draw)
      element.removeEventListener('wheel', wheel)
      cancelAnimationFrame(frame)
    }
  }, [anchor, center, graph, labels, points, selected, strong, view])

  return (
    <figure className="knowledge-diagram">
      <div className="knowledge-toolbar">
        <span>{visible === null ? 'Drawing map…' : `${visible} visible`}</span>
        <label><Checkbox checked={labels} onChange={event => setLabels(event.target.checked)} /> Labels</label>
        <div className="knowledge-source-actions">
          <Button size="icon" aria-label="Zoom out" disabled={view.zoom <= .5} onClick={() => zoom(.5)}><Minus /></Button>
          <Button onClick={() => setView(initialView)}>Reset · {Math.round(view.zoom * 100)}%</Button>
          <Button size="icon" aria-label="Zoom in" disabled={view.zoom >= 32} onClick={() => zoom(2)}><Plus /></Button>
        </div>
      </div>
      <canvas ref={canvas} tabIndex={0} aria-label="Note map" aria-describedby={instructions}
        onKeyDown={event => {
          const delta = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key]
          if (!delta) return
          event.preventDefault()
          setView({ ...view, x: view.x + delta[0], y: view.y + delta[1] })
        }}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, moved: false }
        }}
        onPointerMove={event => {
          const start = drag.current
          if (!start) return
          const dx = event.clientX - start.x
          const dy = event.clientY - start.y
          if (!start.moved && Math.hypot(dx, dy) < 4) return
          drag.current = { x: event.clientX, y: event.clientY, moved: true }
          setView(value => ({ ...value, x: value.x + dx, y: value.y + dy }))
        }}
        onPointerCancel={() => { drag.current = null }}
        onPointerUp={event => {
          const start = drag.current
          drag.current = null
          if (!start || start.moved) return
          const bounds = event.currentTarget.getBoundingClientRect()
          let nearest = 14
          let path = ''
          for (const hit of hits.current) {
            const distance = Math.hypot(event.clientX - bounds.left - hit.x, event.clientY - bounds.top - hit.y)
            if (distance < nearest) { nearest = distance; path = hit.path }
          }
          if (path) onSelect(path)
        }} />
      <figcaption id={instructions}>Drag or use arrow keys to pan. Pinch or use zoom buttons. Hollow dots have no links in this workspace.
        Thick lines mark reciprocal or shared connections. Use the list below to select any note.</figcaption>
    </figure>
  )
}

function Pages({ page, count, onChange, label }: {
  page: number; count: number; onChange: (page: number) => void; label: string
}) {
  const pages = Math.ceil(count / pageSize)
  if (pages < 2) return null
  return (
    <div className="knowledge-pagination">
      <Button disabled={!page} onClick={() => onChange(page - 1)}>Previous {label}</Button>
      <span role="status">Page {page + 1} of {pages}</span>
      <Button disabled={page >= pages - 1} onClick={() => onChange(page + 1)}>Next {label}</Button>
    </div>
  )
}

function NoteRow({ note, detail, onClick, selected }: {
  note: VaultNote; detail: string; onClick: () => void; selected?: boolean
}) {
  return (
    <li>
      <Button variant="item" type="button" className="note-row" aria-pressed={selected} onClick={onClick}>
        <span className="row-label"><strong>{note.title}</strong><small>{detail}</small>
          <small className="mono muted">{note.path}</small></span>
      </Button>
    </li>
  )
}

function GraphWorkspace({ snapshot, workspace, onOpenSource, onReadNote }: KnowledgeGraphProps) {
  const graph = useMemo(() => buildGraph(snapshot, workspace), [snapshot, workspace])
  const id = useId()
  const preview = useRef<HTMLHeadingElement>(null)
  const [centers, setCenters] = useState<string[]>([])
  const [selectedPath, setSelectedPath] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [listOnly, setListOnly] = useState(false)
  const [listPage, setListPage] = useState(0)
  const [linkPage, setLinkPage] = useState(0)
  const center = graph.notes.get(centers[0])
  const term = query.trim().toLowerCase()
  const matches = useMemo(() => {
    if (center) return [center, ...graph.ordered.filter(note => graph.adjacent.get(center.path)?.has(note.path) &&
      (filter === 'all' || (filter === 'incoming' ? graph.incoming : graph.outgoing).get(center.path)?.has(note.path)))]
    return graph.ordered.filter(note => {
      if (filter === 'isolates' && graph.adjacent.has(note.path)) return false
      if (filter === 'connected' && !graph.adjacent.has(note.path)) return false
      if (filter === 'unresolved' && !graph.issues.has(note.path)) return false
      return !term || [note.title, note.path, ...note.tags ?? [], ...note.aliases ?? []]
        .some(value => value.toLowerCase().includes(term))
    })
  }, [graph, center, filter, term])
  const selected = matches.find(note => note.path === selectedPath) ?? matches[0]
  const anchor = center ?? selected
  const connections = useMemo(() => anchor ? connectionsFor(graph, anchor.path) : [], [graph, anchor])
  const strong = useMemo(() => new Set(connections.filter(link => link.shared || link.direction === 'both')
    .map(link => link.note.path)), [connections])
  const pair = center && selected.path !== center.path ? direction(graph, center.path, selected.path) : undefined
  const shared = center && pair ? sharedNeighbors(graph, center.path, selected.path) : []
  const tags = center && pair ? center.tags?.filter(tag => selected.tags?.includes(tag)) ?? [] : []
  const page = Math.min(listPage, Math.max(0, Math.ceil(matches.length / pageSize) - 1))
  const neighborsPage = Math.min(linkPage, Math.max(0, Math.ceil(connections.length / pageSize) - 1))
  const other = workspace === 'Machine' ? 'Human' : 'Machine'
  const stale = workspace === 'Machine' ? snapshot.health.filter(check => check.name.endsWith(' project graph') && check.status === 'failed') : []

  function select(path: string) {
    setSelectedPath(path)
    setLinkPage(0)
    requestAnimationFrame(() => preview.current?.focus())
  }

  function explore(history: string[], path: string) {
    setCenters(history.slice(0, 20))
    setListPage(0)
    setFilter('all')
    setQuery('')
    select(path)
  }

  return (
    <div className="knowledge-graph">
      <section className="panel knowledge-find" aria-labelledby={`${id}-find`}>
        <header className="panel-header">
          <h2 id={`${id}-find`}><Network aria-hidden="true" size={16} /> {center ? `Focus: ${center.title}` : `${workspace} map`}</h2>
          <span role="status">{graph.notes.size} indexed · {matches.length} after filters · {graph.notes.size - graph.adjacent.size} isolates</span>
        </header>
        <div className="knowledge-toolbar">
          <label className="knowledge-query">
            <span>Search {workspace} notes by title or path</span>
            <SearchField value={query} placeholder="Title, path, tag or alias" onChange={event => {
              if (center) { setCenters([]); setFilter('all') }
              setQuery(event.target.value)
              setListPage(0)
              setLinkPage(0)
            }} />
          </label>
          <label className="project-filter">
            <span>{center ? 'Direction' : 'Filter'}</span>
            <NativeSelect value={filter} onChange={event => {
              setFilter(event.target.value)
              setListPage(0)
              setLinkPage(0)
            }}>
              {center ? <>
                <option value="all">All directions</option>
                <option value="incoming">Incoming links</option>
                <option value="outgoing">Outgoing links</option>
              </> : <>
                <option value="all">All notes</option>
                <option value="connected">Connected</option>
                <option value="isolates">Isolates</option>
                <option value="unresolved">Unresolved links</option>
              </>}
            </NativeSelect>
          </label>
          <div className="knowledge-source-actions">
            <Button aria-pressed={!center && !listOnly} onClick={() => {
              setListOnly(false)
              explore([], selected?.path ?? '')
            }}>All nodes</Button>
            <Button aria-pressed={!!center} disabled={!selected} onClick={() => {
              setListOnly(false)
              explore([selected.path, ...centers.filter(path => path !== selected.path)], selected.path)
            }}>Focus here</Button>
            <Button aria-pressed={listOnly} onClick={() => setListOnly(!listOnly)}>List only</Button>
            {center && centers.length > 1 && <Button onClick={() => explore(centers.slice(1), centers[1])}>Back to previous center</Button>}
          </div>
        </div>
        {term && <p role="status">{matches.length} {matches.length === 1 ? 'match' : 'matches'}</p>}
        <p className="muted knowledge-coverage">
          {graph.unresolved} unresolved targets ({graph.ambiguous} ambiguous). Cross-workspace links are separate.
          {workspace === 'Machine' && (graph.snapshots
            ? ` Graphify snapshots: ${graph.snapshots}.`
            : ' No Graphify snapshot available. Notes are independent of Graphify.')}
        </p>
        {workspace === 'Machine' && !!graph.snapshots && <details className="knowledge-evidence">
          <summary>Project manifests · Differences in {snapshot.projectGraphs?.filter(item => item.manifest === 'differs').length} of {graph.snapshots}</summary>
          <p>Differences can mean older snapshots or excluded files. This compares Markdown inputs only. The map uses the current note index.</p>
          <ul>{snapshot.projectGraphs?.map(item => <li key={item.project}>{item.project} · {
            item.manifest === 'matches' ? 'Markdown matches' : item.manifest === 'differs' ? 'Markdown differs' : 'Unverified'
          }</li>)}</ul>
        </details>}
        {graph.mismatched.size > 0 && <p>Graphify references differ from indexed links; snapshots may be stale: {[...graph.mismatched].join(', ')}.</p>}
        {stale.map(check => <p key={check.name}>{check.date} · {check.detail}</p>)}
      </section>
      {selected ? (
        <div className="knowledge-columns">
          <section className="panel knowledge-neighborhood" aria-label={`${workspace} notes`}>
            {!listOnly && <NoteMap key={`${center?.path}:${filter}:${term}`} notes={matches} graph={graph}
              center={center?.path ?? ''} selected={selected.path} strong={strong} onSelect={select} />}
            <header className="panel-header">
              <h2>{center ? `${matches.length - 1} direct connections and center` : 'Note list'}</h2>
              <span className="muted">{Math.min(pageSize, matches.length - page * pageSize)} visible in list</span>
            </header>
            <ul className="note-list" aria-label={center ? 'Center note and direct connections' : `${workspace} graph notes`}>
              {matches.slice(page * pageSize, (page + 1) * pageSize).map(note => {
                const relation = center && direction(graph, center.path, note.path)
                return <NoteRow key={note.path} note={note} selected={note.path === selected.path}
                  detail={center ? relation ? directionLabel[relation] : 'Center note'
                    : `${group(note)} · ${graph.adjacent.get(note.path)?.size ?? 0} connections`}
                  onClick={() => select(note.path)} />
              })}
            </ul>
            <Pages page={page} count={matches.length} onChange={setListPage} label="results" />
          </section>
          <aside className="inspector knowledge-inspector" aria-labelledby={`${id}-selected`}>
            <div className="inspector-content">
              <h2 ref={preview} tabIndex={-1} id={`${id}-selected`}>{selected.title}</h2>
              <p className="source-path mono">{selected.path}</p>
              <div className="knowledge-source-actions">
                <Button variant="outline" onClick={() => onReadNote(selected.path)}>Read in Library</Button>
                <Button variant="primary" onClick={() => onOpenSource(selected.path)}><ExternalLink /> Open in Obsidian</Button>
                {center?.path !== selected.path && <Button onClick={() => explore([selected.path, ...centers], selected.path)}>
                  <Network /> Explore this note’s links
                </Button>}
                {pair && center && <Button onClick={() => select(center.path)}>Return to center</Button>}
              </div>
              <div key={selected.path} className="markdown-preview" tabIndex={0} role="region" aria-label="Note preview">
                {selected.body.trim().slice(0, 600) || 'No text to preview.'}{selected.body.length > 600 && '…'}
              </div>
              {center && pair ? (
                <section className="knowledge-evidence">
                  <h3>{directionLabel[pair]} · {shared.length} shared neighbors</h3>
                  <p>Compared with {center.title}.</p>
                  {!!tags.length && <p>Shared tags: {tags.join(', ')}</p>}
                  {graph.graphify.get(center.path)?.has(selected.path) && <p>Graphify also cites this pair.</p>}
                  <ul className="note-list" aria-label="Shared neighbors">
                    {shared.map(note => <NoteRow key={note.path} note={note} detail="Open shared note in Obsidian"
                      onClick={() => onOpenSource(note.path)} />)}
                  </ul>
                </section>
              ) : (
                <section className="knowledge-evidence">
                  <h3>Connections · {connections.length}</h3>
                  <p className="muted">{connections.length ? 'Ranked by distinct shared neighbors, then reciprocal links.'
                    : `No direct connections in ${workspace}.`}</p>
                  <ul className="note-list" aria-label="Ranked connections">
                    {connections.slice(neighborsPage * pageSize, (neighborsPage + 1) * pageSize).map(link => (
                      <NoteRow key={link.note.path} note={link.note}
                        detail={`${directionLabel[link.direction]} · ${link.shared} shared neighbors`}
                        onClick={() => explore([selected.path, ...centers.filter(path => path !== selected.path)], link.note.path)} />
                    ))}
                  </ul>
                  <Pages page={neighborsPage} count={connections.length} onChange={setLinkPage} label="connections" />
                </section>
              )}
              {graph.cross.has(selected.path) && (
                <section className="knowledge-evidence">
                  <h3>Across to {other}</h3>
                  <ul className="note-list">
                    {[...graph.cross.get(selected.path)!].map(path => <NoteRow key={path} note={graph.indexed.get(path)!}
                      detail={`${directionLabel[direction(graph, selected.path, path)!]} · Open ${other} note in Obsidian`}
                      onClick={() => onOpenSource(path)} />)}
                  </ul>
                </section>
              )}
              {graph.graphify.has(selected.path) && (
                <details className="knowledge-evidence">
                  <summary>Graphify references · {graph.graphify.get(selected.path)!.size}</summary>
                  <ul className="note-list">
                    {[...graph.graphify.get(selected.path)!].map(path => <NoteRow key={path} note={graph.notes.get(path)!}
                      detail="Graphify evidence · Open in Obsidian" onClick={() => onOpenSource(path)} />)}
                  </ul>
                </details>
              )}
              {graph.issues.has(selected.path) && (
                <section className="knowledge-evidence">
                  <h3>Unresolved targets</h3>
                  {graph.issues.get(selected.path)!.map(issue => <p key={issue.target}>
                    {issue.status === 'unsafe' ? 'Unsafe target ignored' : `${issue.status}: ${issue.target}`}
                  </p>)}
                </section>
              )}
            </div>
          </aside>
        </div>
      ) : <div className="panel"><EmptyState>{graph.notes.size ? 'No notes match these filters.'
        : `No ${workspace} notes are indexed.`}</EmptyState></div>}
    </div>
  )
}

export function KnowledgeGraph(props: KnowledgeGraphProps) {
  return <GraphWorkspace key={`${props.workspace}:${props.snapshot.vaultId}`} {...props} />
}
