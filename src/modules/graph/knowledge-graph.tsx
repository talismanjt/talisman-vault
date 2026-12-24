import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Expand, ListChecks, Minimize, Route, SlidersHorizontal, X } from 'lucide-react'
import { SearchField } from '@/components/shared/search-field'
import { ViewSwitch } from '@/components/shared/view-switch'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import type { Workspace } from '@/lib/workspace'
import type { VaultNote, VaultSnapshot } from '../../../shared/contracts.js'
import { buildGraph, type NoteGraph } from '../../../shared/graph.js'
import { neighborhood, shortestPath } from '../../../shared/graph-explore.js'
import { NoteMap } from './note-map'
import { palette } from './particles'
import { Manifests, matchNotes, NotePanel, PathPanel, Results } from './graph-panels'
import { emptyPath, fit, globalMap, initialGraph, projectName, scope, type GraphSession, type GraphState, type Panel } from './session'
import './knowledge-graph.css'

interface KnowledgeGraphProps {
  snapshot: VaultSnapshot
  workspace: Workspace
  start?: string
  session?: GraphSession
  onRemember: (session: GraphSession) => void
  onReadNote: (path: string) => void
  onOpenSource: (path: string) => void
  onTask: (path: string) => void
  onPlan: (path: string) => void
}

const reviews = ['Isolated notes', 'Cross-workspace only', 'Unresolved links', 'Ambiguous names'] as const
function reviewNotes(graph: NoteGraph, review: string) {
  return graph.ordered.filter(({ path }) => {
    if (review === reviews[0]) return !graph.adjacent.has(path) && !graph.cross.has(path)
    if (review === reviews[1]) return !graph.adjacent.has(path) && graph.cross.has(path)
    if (review === reviews[2]) return graph.issues.has(path)
    return graph.issues.get(path)?.some(issue => issue.status === 'ambiguous')
  })
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

function groupNotes(notes: VaultNote[], machine: boolean) {
  const group = (note: VaultNote) => machine ? projectName(note.path) : note.tags?.[0]
  const totals = new Map<string, number>()
  for (const note of notes) {
    const name = group(note)
    if (name) totals.set(name, (totals.get(name) ?? 0) + 1)
  }
  const names = [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)! || a.localeCompare(b))
    .slice(0, palette(machine).light.length)
  const groups = new Map<string, number>()
  for (const note of notes) {
    const index = names.indexOf(group(note) ?? '')
    if (index >= 0) groups.set(note.path, index)
  }
  return { names, groups }
}

function GraphWorkspace({ snapshot, workspace, start, session, onRemember, onReadNote, onOpenSource, onTask, onPlan }: KnowledgeGraphProps) {
  const machine = workspace === 'Machine'
  const colors = palette(machine)
  const graph = useMemo(() => buildGraph(snapshot, workspace), [snapshot, workspace])
  const [state, setState] = useState<GraphState>(() => session?.state ?? (start && graph.notes.has(start)
    ? { ...initialGraph, selected: start, center: start, panel: 'Note' } : initialGraph))
  const [history, setHistory] = useState<GraphState[]>(session?.history ?? [])
  const [positions] = useState<GraphSession['positions']>(() => session?.positions ?? new Map())
  const moved = useMemo(() => positions.get(state.center) ?? new Map(), [positions, state.center])
  const [expanded, setExpanded] = useState(false)
  const [orbitPaused, setOrbitPaused] = useState(session?.orbitPaused ?? false)
  const [query, setQuery] = useState('')
  const [locate, setLocate] = useState<{ path: string; revealOnly: boolean }>()
  const search = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const pendingReturn = useRef<{ previous: Element | null; path: boolean } | null>(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const element = body.current!
    const measure = () => setCompact(element.clientWidth < 800)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])
  const { folder, tag, project, status, review, depth, direction, mode, panel } = state
  const center = graph.notes.get(state.center)
  const selected = graph.notes.get(state.selected)
  const scoped = !!(folder || project || tag || review)
  const pathMode = panel === 'Find a path'
  useEffect(() => {
    positions.set(state.center, moved)
    for (const [key, points] of positions) {
      if (key && !graph.notes.has(key)) positions.delete(key)
      else for (const path of points.keys()) if (!graph.notes.has(path)) points.delete(path)
    }
    while (positions.size > 24) positions.delete(positions.keys().next().value!)
  }, [graph, state.center, positions, moved])
  const facets = useMemo(() => ({
    folders: unique(graph.ordered.map(n => n.path.split('/').slice(1, -1).join('/'))),
    tags: unique(graph.ordered.flatMap(n => n.tags ?? [])),
    projects: unique(graph.ordered.map(n => projectName(n.path))),
    ...groupNotes(graph.ordered, machine),
  }), [graph, machine])
  const tasks = useMemo(() => new Map(snapshot.tasks.map(task => [task.path, task])), [snapshot.tasks])
  const checks = useMemo(() => new Map(reviews.map(label => [label, reviewNotes(graph, label)])), [graph])
  const eligible = useMemo(() => {
    if (review) return checks.get(review as typeof reviews[number]) ?? []
    return graph.ordered.filter(note => (!project || projectName(note.path) === project) &&
      (!folder || note.path.startsWith(`${machine ? '01 Machine' : '00 Human'}/${folder}/`)) &&
      (!tag || note.tags?.includes(tag)))
  }, [graph, checks, review, folder, tag, project, machine])
  const visible = useMemo(() => {
    if (!center) return eligible
    const allowed = new Set(eligible.map(note => note.path))
    allowed.add(center.path)
    const local = neighborhood(graph, center.path, depth, direction, allowed)
    return [...local.keys()].map(path => graph.notes.get(path)!)
  }, [graph, eligible, center, depth, direction])
  const paths = useMemo(() => new Set(visible.map(note => note.path)), [visible])
  const route = useMemo(() => state.from && state.to && state.from !== state.to && paths.has(state.from) && paths.has(state.to)
    ? shortestPath(graph, state.from, state.to, paths, state.skipIndexes) : [],
  [graph, paths, state.from, state.to, state.skipIndexes])
  const showingRoute = route.length > 1 && !pathMode && mode === 'Map'
  useEffect(() => {
    if (session?.state.mode !== 'List' || session.state.panel || !session.state.selected) return
    const frame = requestAnimationFrame(() => {
      const result = body.current?.querySelector<HTMLButtonElement>('.graph-list [aria-pressed="true"]')
      const target = result ?? search.current
      target?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [session])
  const matches = useMemo(() => matchNotes(visible, query), [visible, query])
  const taskNotes = useMemo(() => eligible.filter(n => tasks.get(n.path)?.status === status), [eligible, tasks, status])
  const stale = snapshot.projectGraphs?.some(p => p.manifest === 'differs') || graph.mismatched.size ||
    snapshot.health.some(check => check.name.endsWith(' project graph') && check.status === 'failed')

  function update(changes: Partial<GraphState>) {
    setState(current => ({ ...current, ...changes }))
  }

  function visit(changes: Partial<GraphState>) {
    setHistory(old => [state, ...old].slice(0, 20))
    setQuery('')
    setLocate(undefined)
    update(changes)
  }

  function leave(action: (path: string) => void) {
    return (path: string) => {
      if (!graph.notes.has(path)) return
      const returning = mode === 'List' && panel === 'Note' ? { ...state, panel: '' as const } : state
      onRemember({ vaultId: snapshot.vaultId, workspace, state: returning, history, positions, orbitPaused })
      action(path)
    }
  }

  // The compact map is inert until the panel closes. A frame callback can
  // run before React removes inert, or after a later keyboard action.
  useLayoutEffect(() => {
    const request = pendingReturn.current
    pendingReturn.current = null
    if (!request || panel) return
    if (document.activeElement !== document.body && document.activeElement !== request.previous) return
    const map = request.path ? body.current?.querySelector('canvas') : null
    const target = trigger.current?.isConnected ? trigger.current : map ?? search.current
    target?.focus()
  }, [panel])

  function close() {
    pendingReturn.current = { previous: document.activeElement, path: pathMode }
    update({ panel: '' })
  }

  function open(next: Panel) {
    if (panel === next) return close()
    trigger.current = document.activeElement as HTMLElement
    setQuery('')
    update({ panel: next })
    requestAnimationFrame(() => heading.current?.focus())
  }

  function pick(path: string, recenter = true) {
    if (pathMode && (!state.from || !state.to)) {
      setQuery('')
      update(state.from ? { to: path } : { from: path })
      return
    }
    if (!panel) trigger.current = document.activeElement as HTMLElement
    // A suggestion outside the current neighborhood opens in its own local map.
    const outside = !paths.has(path)
    visit({ ...emptyPath, ...(outside ? { ...globalMap, center: path } : {}), selected: path, panel: 'Note' })
    if (!outside && mode === 'Map') setLocate({ path, revealOnly: !recenter })
    requestAnimationFrame(() => heading.current?.focus())
  }

  function focus(path: string, trace = false) {
    if (!trace) pendingReturn.current = { previous: document.activeElement, path: false }
    visit({ ...globalMap, ...emptyPath, project: trace ? project : '', folder: trace ? folder : '', tag: trace ? tag : '',
      center: path, selected: path, depth: trace ? 3 : 1,
      panel: trace ? 'Note' : '' })
    if (trace) requestAnimationFrame(() => heading.current?.focus())
  }

  function showPath(to = '') {
    if (!document.activeElement?.closest('.graph-drawer')) {
      trigger.current = document.activeElement as HTMLElement
    }
    visit({ panel: 'Find a path', from: selected && paths.has(selected.path) ? selected.path : '', to, view: fit })
  }

  function resumePath() {
    trigger.current = body.current?.querySelector('canvas') ?? search.current
    update({ panel: 'Find a path' })
  }

  function describe(note: VaultNote) {
    const task = tasks.get(note.path)
    const links = graph.adjacent.get(note.path)?.size ?? 0
    return [task?.status, note === center && 'Center', `${links} ${links === 1 ? 'link' : 'links'}`].filter(Boolean).join(' · ')
  }

  // Never retain a missing source after a rescan or restore a path into a different vault.
  useEffect(() => {
    setState(current => {
      const missing = (key: string) => key && !graph.notes.has(key)
      if (missing(current.center) || missing(current.selected) || missing(current.from) || missing(current.to)) {
        return { ...initialGraph, mode: current.mode, colors: current.colors, labels: current.labels }
      }
      return current
    })
    setHistory(old => old.filter(item => [item.center, item.selected, item.from, item.to].every(p => !p || graph.notes.has(p))))
  }, [graph])

  useLayoutEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"]')) return
      if (query) {
        setQuery('')
        search.current?.focus()
      } else if (panel) {
        pendingReturn.current = { previous: document.activeElement, path: panel === 'Find a path' }
        setState(current => ({ ...current, panel: '' }))
      } else if (expanded) setExpanded(false)
      else if (mode === 'Map') setState(current => ({ ...current, selected: '' }))
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [query, panel, expanded, mode])

  const title = panel === 'Note' ? selected?.title : panel
  return <div className="knowledge-graph" data-expanded={expanded}>
    <div className="graph-toolbar">
      {!!history.length && <Button variant="ghost" size="icon" aria-label="Back in graph" title="Back in graph" onClick={() => {
        setState(history[0])
        setHistory(history.slice(1))
        setLocate(undefined)
        setQuery('')
        search.current?.focus()
      }}><ArrowLeft /></Button>}
      <div className="graph-search" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setQuery('')
      }}>
        <SearchField ref={search} aria-label={`Search ${workspace} notes by title or path`} placeholder={`Find a ${workspace} note…`}
          value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && matches.length) pick(matches[0].path) }} />
        {query && <div className="graph-search-menu">
          <p role="status">{matches.length} {matches.length === 1 ? 'match' : 'matches'}</p>
          <Results key={query} label={`${workspace} graph notes`} notes={matches} onSelect={path => pick(path)} />
          {(center || scoped) && <Button onClick={() => {
            update({ ...globalMap, ...emptyPath, panel: '', selected: '' })
            search.current?.focus()
          }}>Search full map</Button>}
        </div>}
      </div>
      <Button variant="ghost" aria-label="Filters" title="Filters and display" aria-pressed={panel === 'Filters' || scoped}
        onClick={() => open('Filters')}><SlidersHorizontal /><span>Filters</span></Button>
      <Button variant="ghost" aria-label="Find a path" title="Find a path" aria-pressed={pathMode}
        onClick={() => pathMode ? close() : route.length ? resumePath() : showPath()}><Route /><span>Find a path</span></Button>
      <Button variant="ghost" aria-label="Review links" title="Review links and indexing" aria-pressed={panel === 'Review links'}
        onClick={() => open('Review links')}><ListChecks /><span>Review links</span>
        {machine && !!stale && <small title="Check project snapshots">!</small>}</Button>
      <div className="graph-spacer" />
      <ViewSwitch label="Graph view" options={['Map', 'List'] as const} value={mode}
        onChange={mode => { setLocate(undefined); update({ mode, panel: '' }) }} />
      <Button size="icon" variant="ghost" title={expanded ? 'Exit expanded view' : 'Expand graph'}
        aria-label={expanded ? 'Exit expanded view' : 'Expand graph'} onClick={() => setExpanded(!expanded)}>
        {expanded ? <Minimize /> : <Expand />}</Button>
    </div>
    {(center || scoped) && <div className="graph-context">
      <h2 title={center?.path}>{center ? `Focus: ${center.title}` : [project, folder, tag && `#${tag}`, review].filter(Boolean).join(' · ')}</h2>
      {center && <>
        <NativeSelect aria-label="Depth" value={depth} onChange={e => update({ depth: Number(e.target.value), view: fit })}>
          <option value="1">1 hop</option><option value="2">2 hops</option><option value="3">3 hops</option>
        </NativeSelect>
        <NativeSelect aria-label="Direction" value={direction} onChange={e => update({ direction: e.target.value as GraphState['direction'], view: fit })}>
          <option value="all">Both ways</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option>
        </NativeSelect>
      </>}
      <Button onClick={() => {
        visit({ ...globalMap, ...emptyPath, panel: '', selected: '' })
        search.current?.focus()
      }}>Full map</Button>
    </div>}
    <div ref={body} className="graph-body">
      <div className="graph-stage" inert={compact && !!title} aria-hidden={compact && !!title || undefined}>
        {!visible.length ? <div className="graph-empty">
          {graph.notes.size ? <>No notes match this view.<Button onClick={() => visit(initialGraph)}>Clear filters</Button></>
            : `No ${workspace} notes are indexed.`}
        </div> : mode === 'Map' ? <>
          <NoteMap graph={graph} notes={visible} center={center?.path ?? ''} selected={paths.has(state.selected) ? state.selected : ''}
            machine={machine} covered={compact && !!title} onLegend={() => open('Legend')}
            paused={orbitPaused} onPause={setOrbitPaused}
            onClear={() => update({ selected: '', ...(panel === 'Note' ? { panel: '' } : {}) })}
            route={route} onSelect={path => pick(path, false)} view={state.view} onViewChange={view => update({ view })}
            groups={state.colors ? facets.groups : undefined} labels={state.labels} locate={locate} positions={moved} />
          {showingRoute && <div className="graph-route-tools">
            <Button variant="ghost" onClick={resumePath}>
              <Route /> Show path · {route.length - 1} {route.length === 2 ? 'link' : 'links'}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Clear path" onClick={() => {
              update(emptyPath)
              body.current?.querySelector('canvas')?.focus()
            }}><X /></Button>
          </div>}
        </> : <div className="graph-list">
          <h2>{visible.length} {workspace} notes</h2>
          <Results key={[state.center, review, tag, folder, project].join(':')} label={`${workspace} graph notes`}
            notes={visible} selected={state.selected} detail={describe} onSelect={path => pick(path)} />
        </div>}
      </div>
      {title && <aside className="graph-drawer" aria-labelledby="graph-heading" key={`${panel}:${state.selected}`}>
        <div className="graph-heading">
          <h2 id="graph-heading" tabIndex={-1} ref={heading}>{title}</h2>
          <Button size="icon" variant="ghost" aria-label="Close graph panel" onClick={close}><X /></Button>
        </div>
        {panel === 'Note' && selected && <NotePanel graph={graph} note={selected} center={center} task={tasks.get(selected.path)} paths={paths}
          onSelect={path => pick(path)} focus={path => focus(path)} path={showPath}
          read={leave(onReadNote)} open={onOpenSource} plan={leave(onPlan)} board={leave(onTask)} />}
        {pathMode && <PathPanel graph={graph} state={state} route={route} machine={machine} update={update}
          broaden={center || scoped ? () => visit({ ...globalMap }) : undefined} read={leave(onReadNote)} />}
        {panel === 'Review links' && <>
          <p>{graph.notes.size} indexed · {graph.unresolved} unresolved targets ({graph.ambiguous} ambiguous)</p>
          <p className="muted">An unindexed target may be excluded or unavailable. Review its source in Obsidian.</p>
          {reviews.map(label => <Button key={label} className="graph-change" disabled={!checks.get(label)?.length}
            onClick={() => {
              visit({ ...globalMap, ...emptyPath, review: label, mode: 'List', panel: '', selected: '' })
              requestAnimationFrame(() => body.current?.querySelector<HTMLButtonElement>('.graph-list button')?.focus())
            }}>
            {label}<span>{checks.get(label)?.length}</span></Button>)}
          {machine && <Manifests graph={graph} snapshot={snapshot} />}
        </>}
        {panel === 'Filters' && <>
          {machine && <label>Project
            <NativeSelect value={project} onChange={e => update({ ...globalMap, project: e.target.value, selected: '' })}>
              <option value="">All projects</option>{facets.projects.map(p => <option key={p}>{p}</option>)}
            </NativeSelect>
          </label>}
          <label>Folder
            <NativeSelect value={folder} onChange={e => update({ folder: e.target.value, review: '', view: fit })}>
              <option value="">All folders</option>{facets.folders.map(p => <option key={p}>{p}</option>)}
            </NativeSelect>
          </label>
          <label>Tag
            <NativeSelect value={tag} onChange={e => update({ tag: e.target.value, review: '', view: fit })}>
              <option value="">All tags</option>{facets.tags.map(t => <option key={t}>{t}</option>)}
            </NativeSelect>
          </label>
          {machine && <section>
            <label>Trace a task
              <NativeSelect value={status} onChange={e => update({ status: e.target.value })}>
                <option value="">Choose a status</option>
                {['Now', 'Blocked', 'Next', 'Done'].map(s => <option key={s}>{s}</option>)}
              </NativeSelect>
            </label>
            {status && (taskNotes.length ? <Results key={`${status}:${project}`} notes={taskNotes} label="Tasks to trace"
              onSelect={path => focus(path, true)} detail={describe} /> : <p>No matching tasks.</p>)}
          </section>}
          <Button onClick={() => update({ ...scope, view: fit })}>Clear filters</Button>
        </>}
        {(panel === 'Legend' || panel === 'Filters') && <section>
          <h3>Display</h3>
          <label><Checkbox checked={state.labels} onChange={e => update({ labels: e.target.checked })} /> Show labels</label>
          <label><Checkbox checked={state.colors} onChange={e => update({ colors: e.target.checked })} /> Color by {machine ? 'project' : 'first tag'}</label>
          {state.colors && <ul className="graph-swatches">{facets.names.map((name, i) =>
            <li key={name}><i style={{ borderColor: `light-dark(${colors.light[i]}, ${colors.dark[i]})` }} />{name}</li>)}
            <li>Other notes use the default color.</li>
          </ul>}
        </section>}
        {panel === 'Legend' && <>
          <p>Double rings show linked notes. A single ring means no links within {workspace}. Larger rings have more links. Faint squares are background texture.</p>
          <p>Drag empty space to pan or drag a ring to move it. Zoom in for labels. Select a ring to see its links, or browse List with the keyboard. Center keeps your zoom.</p>
          <p className="muted">{machine ? 'Planner edits stay in Machine.' : 'Human notes are read-only.'} Scanned {new Date(snapshot.scannedAt).toLocaleString()}.</p>
        </>}
      </aside>}
    </div>
  </div>
}

export function KnowledgeGraph(props: KnowledgeGraphProps) {
  return <GraphWorkspace key={`${props.workspace}:${props.snapshot.vaultId}`} {...props} />
}
