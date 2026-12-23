import { FolderOpen, LockKeyhole, TriangleAlert } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './components/collections'
import { LibraryBrowser } from './components/library-browser'
import { Details } from './components/details'
import { HumanDashboard } from './components/human-dashboard'
import { HealthDashboard, MachineDashboard } from './components/machine-dashboard'
import { Projects } from './components/projects'
import { SearchDialog } from './components/search-dialog'
import { Shell } from './components/shell'
import { Button } from './components/ui/button'
import { VideoLibrary } from './components/video-library'
import { useVault } from './hooks/use-vault'
import { usePreferences } from './hooks/use-preferences'
import talisman from './assets/talisman.svg'
import { makeSearchIndex, pageLabels, type Page, type SearchEntry, type Selection, type View, type Workspace } from './lib/workspace'

const PersonalPlanner = lazy(() => import('./components/personal-planner').then(module => ({ default: module.PersonalPlanner })))
const KnowledgeGraph = lazy(() => import('./components/knowledge-graph').then(module => ({ default: module.KnowledgeGraph })))
const Settings = lazy(() => import('./components/settings').then(module => ({ default: module.Settings })))
const WorkflowCanvas = lazy(() => import('./components/workflow-canvas').then(module => ({ default: module.WorkflowCanvas })))
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function App() {
  const [view, setView] = useState<View>({ workspace: 'Human', page: 'today' })
  const [project, setProject] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [videoId, setVideoId] = useState<string>()
  const [videoDay, setVideoDay] = useState<string>()
  const [videoVisit, setVideoVisit] = useState(0)
  const [openTodayPlanner, setOpenTodayPlanner] = useState(false)
  const [openCardId, setOpenCardId] = useState<string>()
  const [quickAdd, setQuickAdd] = useState(false)
  const [capturePath, setCapturePath] = useState('')
  const [captureVisit, setCaptureVisit] = useState(0)
  const [captureFragment, setCaptureFragment] = useState('')
  const [trail, setTrail] = useState<{ path: string; fragment: string; scroll: number }[]>([])
  const [fragment, setFragment] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const { snapshot, operation, error, load, openNote, openVideo, savePlanning, removePlanning, restorePlanning, changeBatch, undoBatch } = useVault()
  const [preferences, setPreferences] = usePreferences(snapshot)
  const heading = useRef<HTMLHeadingElement>(null)
  const detailsHeading = useRef<HTMLHeadingElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const searchReturn = useRef<HTMLElement | null>(null)
  const inspectorReturn = useRef<HTMLElement | null>(null)
  const searchPicked = useRef(false)
  const entries = useMemo(() => makeSearchIndex(snapshot), [snapshot])
  const projects = useMemo(() => [...new Set([...(snapshot?.tasks.map((task) => task.project) ?? []),
    ...(snapshot?.plannerProjects?.map(item => item.name) ?? [])])]
    .sort((a, b) => a.localeCompare(b)), [snapshot])
  const activeProject = projects.includes(project) ? project : ''
  const activeSelection = snapshot && selection && (
    (selection.kind === 'task' && snapshot.tasks.some((task) => task.path === selection.path))
    || (selection.kind === 'note' && (snapshot.humanNotes.some(note => note.path === selection.path)
      || snapshot.machineNotes?.some(note => note.path === selection.path)))
    || (selection.kind === 'workflow' && snapshot.workflows.some((workflow) => workflow.path === selection.path))
    || (selection.kind === 'brief' && snapshot.brief?.path === selection.path)
  ) ? selection : null
  const scanTime = snapshot ? new Date(snapshot.scannedAt) : null
  const searchKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

  function openSearch() {
    searchReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    searchPicked.current = false
    setSearchOpen(true)
  }

  function modalOpen() {
    return !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
        && event.key.toLowerCase() === 'k' && !event.isComposing) {
        event.preventDefault()
        if (!searchOpen && !event.repeat && !modalOpen()) openSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [searchOpen])

  useEffect(() => {
    function onSettingsShortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key !== ',' || searchOpen) return
      event.preventDefault()
      if (modalOpen()) return
      setView(current => ({ ...current, page: 'settings' }))
      setSelection(null)
      requestAnimationFrame(() => heading.current?.focus())
    }
    window.addEventListener('keydown', onSettingsShortcut)
    return () => window.removeEventListener('keydown', onSettingsShortcut)
  }, [searchOpen])

  useEffect(() => {
    if (!preferences.refreshOnFocus || !snapshot) return
    const refresh = () => { void load('refresh') }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [preferences.refreshOnFocus, snapshot, load])

  function select(next: Selection) {
    setTrail([])
    setFragment('')
    const trigger = document.activeElement
    inspectorReturn.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : null
    if (next.kind !== 'brief' && activeSelection?.kind === next.kind && activeSelection.path === next.path) {
      closeDetails()
      return
    }
    setSelection(next)
    requestAnimationFrame(() => detailsHeading.current?.focus())
  }

  function closeDetails() {
    setTrail([])
    setFragment('')
    setSelection(null)
    requestAnimationFrame(() => {
      const previous = inspectorReturn.current
      if (previous?.isConnected) previous.focus()
      else {
        const taskCard = selection?.kind === 'task'
          ? document.querySelector<HTMLButtonElement>(`[data-task-path="${CSS.escape(selection.path)}"]`)
          : null
        const fallback = taskCard ?? heading.current
        fallback?.focus()
      }
    })
  }

  function readNote(path: string, anchor = '', scroll = 0, follow = false) {
    if (!snapshot || ![...snapshot.humanNotes, ...snapshot.machineNotes ?? []].some(note => note.path === path)) return
    if (follow && activeSelection?.kind === 'note') {
      setTrail(current => [...current.slice(-39), { path: activeSelection.path, fragment, scroll }])
    } else setTrail([])
    setFragment(anchor)
    const workspace = path.startsWith('00 Human/') ? 'Human' : 'Machine'
    if (view.page === 'planner' && workspace === view.workspace) {
      if (!follow && !activeSelection && document.activeElement instanceof HTMLElement) {
        inspectorReturn.current = document.activeElement
      }
    } else {
      setView({ workspace, page: 'library' })
      setCapturePath('')
    }
    setSelection({ kind: 'note', path })
    requestAnimationFrame(() => detailsHeading.current?.focus())
  }

  function backNote() {
    const previous = trail.at(-1)
    if (!previous) return
    readNote(previous.path, previous.fragment)
    setTrail(trail.slice(0, -1))
    requestAnimationFrame(() => {
      const pane = document.querySelector('.note-reading')
      if (pane) pane.scrollTop = previous.scroll
    })
  }

  function navigate(page: Page) {
    setTrail([])
    setFragment('')
    if (view.page === page) {
      heading.current?.focus()
      return
    }
    setView({ ...view, page })
    setQuickAdd(false)
    setOpenCardId(undefined)
    setCapturePath('')
    setOpenTodayPlanner(false)
    setSelection(null)
    setVideoId(undefined)
    setVideoDay(undefined)
    requestAnimationFrame(() => heading.current?.focus())
  }

  function switchWorkspace(workspace: Workspace) {
    if (workspace === view.workspace) return
    setTrail([])
    setFragment('')
    setView({ workspace, page: 'today' })
    setQuickAdd(false)
    setOpenCardId(undefined)
    setCapturePath('')
    setOpenTodayPlanner(false)
    setSelection(null)
    setVideoId(undefined)
    setVideoDay(undefined)
    requestAnimationFrame(() => heading.current?.focus())
  }

  function openCard(id: string) {
    if (!snapshot?.planning[view.workspace].some(card => card.id === id)) return
    navigate('planner')
    setOpenCardId(id)
  }

  useEffect(() => {
    function capture(event: KeyboardEvent) {
      if (!snapshot || event.defaultPrevented || event.isComposing || event.repeat || event.shiftKey || event.altKey ||
        !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'n' || modalOpen()) return
      event.preventDefault()
      if (view.page === 'planner') {
        document.querySelector<HTMLButtonElement>('[data-planner-new]')?.click()
        return
      }
      const path = activeSelection?.path ?? ''
      setCapturePath(/^(?:00 Human|01 Machine\/Projects\/[^/]+)\/.+\.md$/i.test(path) ? path : '')
      setCaptureFragment(fragment)
      setOpenCardId(undefined)
      setOpenTodayPlanner(false)
      setSelection(null)
      setQuickAdd(true)
      setView(current => ({ ...current, page: 'planner' }))
    }
    window.addEventListener('keydown', capture)
    return () => window.removeEventListener('keydown', capture)
  }, [snapshot, view.page, activeSelection, fragment])

  function showVideos(id?: string, day?: string) {
    setVideoId(id)
    setVideoDay(day)
    setVideoVisit(visit => visit + 1)
    setView({ workspace: 'Human', page: 'youtube' })
    setSelection(null)
    if (!id) requestAnimationFrame(() => heading.current?.focus())
  }

  function showBoard(path?: string, filter = '') {
    setView({ workspace: 'Machine', page: 'kanban' })
    setProject(filter)
    if (path) {
      inspectorReturn.current = null
      setSelection({ kind: 'task', path })
      requestAnimationFrame(() => detailsHeading.current?.focus())
    }
    else {
      setSelection(null)
      setVideoId(undefined)
      setVideoVisit(visit => visit + 1)
      requestAnimationFrame(() => heading.current?.focus())
    }
  }

  async function chooseVault() {
    const next = await load('chooseVault')
    if (next && (next.scannedAt !== snapshot?.scannedAt || next.vaultId !== snapshot?.vaultId)) {
      if (next.vaultId !== snapshot?.vaultId) {
        setOpenCardId(undefined)
        setVideoId(undefined)
        setVideoDay(undefined)
        setOpenTodayPlanner(false)
      }
      setSelection(null)
      setProject('')
      setTrail([])
      setFragment('')
      setCapturePath('')
      requestAnimationFrame(() => heading.current?.focus())
    }
  }

  function pickSearch(entry: SearchEntry) {
    setTrail([])
    setFragment('')
    searchPicked.current = true
    inspectorReturn.current = null
    setView(entry.view)
    setCapturePath('')
    setProject('')
    setVideoDay(undefined)
    if (entry.selection.kind === 'video') {
      setSelection(null)
      setVideoId(entry.selection.path)
      setVideoVisit(visit => visit + 1)
    } else {
      setSelection(entry.selection)
      setVideoId(undefined)
    }
    setSearchOpen(false)
  }

  function restoreSearchFocus() {
    if (searchPicked.current) {
      if (view.page === 'youtube' && videoId) return
      (detailsHeading.current ?? heading.current)?.focus()
    } else {
      const previous = searchReturn.current
      if (previous?.isConnected && previous !== document.body) previous.focus()
      else searchTrigger.current?.focus()
    }
  }

  const descriptions: Record<Page, string> = {
    today: view.workspace === 'Machine'
      ? 'Pick up active work, check system reports and read the latest brief.'
      : 'Pick up your notes, practise what’s due, or follow a topic.',
    kanban: 'Follow project work as recorded in your Machine task notes.',
    library: `Browse ${view.workspace} notes and open the originals in Obsidian.`,
    operations: 'Review documented workflows and schedules. Live scheduler status is unknown.',
    youtube: 'Revisit watched videos and read their summaries without leaving the vault.',
    health: 'Inspect dated system checks and tasks that need attention.',
    graph: 'Follow links between indexed notes in this workspace.',
    projects: 'See work in progress, blockers, and completed tasks by project.',
    planner: view.workspace === 'Human'
      ? 'Organize your tasks, goals, projects, needs, wants, and things. Original Human notes stay read-only.'
      : 'Create and organize app-managed Machine records stored as Obsidian Markdown.',
    settings: 'Manage appearance, vault storage, backups, notifications, and source updates.',
  }

  return (
    <Shell view={view} snapshot={snapshot} busy={operation !== null} searchKey={searchKey} appearance={preferences}
      searchTrigger={searchTrigger} onSearch={openSearch} onChoose={() => void chooseVault()}
      onRefresh={() => void load('refresh')} onNavigate={navigate} onWorkspace={switchWorkspace}>
      <main className="page" id="main-content" tabIndex={-1}>
        <header className="page-header">
          <div>
            <h1 ref={heading} tabIndex={-1}>{pageLabels[view.page]}</h1>
            <p className="page-description">{descriptions[view.page]}</p>
          </div>
          {snapshot && view.page === 'kanban' && (
            <label className="project-filter">
              <span>Project</span>
              <select value={activeProject} onChange={(event) => {
                setProject(event.target.value)
                setSelection(null)
              }}>
                <option value="">All projects</option>
                {projects.map((project) => <option key={project} value={project}>{project}</option>)}
              </select>
            </label>
          )}
        </header>
        <div className="page-notices">
          {operation && <p className="notice" role="status">
            {operation === 'chooseVault' ? 'Choosing a vault…' : operation === 'refresh' ? 'Refreshing the vault…' : 'Reading the saved vault…'}
          </p>}
          {error && <p className="notice notice-error" role="alert"><TriangleAlert size={16} aria-hidden="true" />{error}</p>}
          {snapshot?.diagnostics?.length ? <details className="scan-issues">
            <summary>Vault scan · {snapshot.diagnostics.length} {snapshot.diagnostics.length === 1 ? 'issue' : 'issues'} to review</summary>
            <ul>{snapshot.diagnostics.map(({ path, reason }, index) =>
              <li key={`${path}:${index}`}>{reason} <span className="mono">{path}</span></li>)}</ul>
            <Button disabled={!!operation} onClick={() => void load('refresh')}>Retry scan</Button>
          </details> : !!snapshot?.unavailable && <p className="notice notice-error" role="status">
            <TriangleAlert size={16} aria-hidden="true" />
            {snapshot.unavailable} {snapshot.unavailable === 1 ? 'entry was' : 'entries were'} skipped or unavailable. Results may be incomplete.
          </p>}
        </div>
        {view.page === 'settings' && <Suspense fallback={<p role="status">Opening Settings…</p>}>
          <Settings preferences={preferences} onChange={setPreferences} snapshot={snapshot}
            onChoose={() => void chooseVault()} onRefresh={() => void load('refresh')} />
        </Suspense>}
        {view.page !== 'settings' && !snapshot && operation !== 'snapshot' && (
          <section className="empty-vault">
            <img className="empty-mark" src={talisman} alt="" width={52} height={52} />
            <h2>Choose your Obsidian vault</h2>
            <p>Select its root folder to see your notes, tasks and daily brief. Planner changes are stored in Machine.</p>
            <Button variant="primary" onClick={() => void chooseVault()} disabled={operation !== null}>
              <FolderOpen /> Connect vault
            </Button>
          </section>
        )}
        {view.page !== 'settings' && snapshot && (
          <>
            <div className={`work-area${activeSelection && view.page !== 'operations' ? ' has-inspector' : ''}${view.page === 'library' ? ' library-area' : ''}`}>
              <div className="work-content">
                {view.page === 'today' && (view.workspace === 'Machine'
                  ? <MachineDashboard snapshot={snapshot} onShowBoard={showBoard} onOpenCard={openCard} onReadNote={readNote}
                      onShowBrief={path => select({ kind: 'brief', path })}
                      onShowHealth={() => navigate('health')} />
                  : <HumanDashboard snapshot={snapshot} onOpenCard={openCard} onReadNote={readNote} onOpenSource={path => void openNote(path)}
                      onShowLibrary={() => navigate('library')} onShowGraph={() => navigate('graph')}
                      onShowPlanner={() => { navigate('planner'); setOpenTodayPlanner(true) }} onShowVideos={showVideos} />)}
                {view.page === 'kanban' && <Board tasks={snapshot.tasks} project={activeProject}
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'library' && <LibraryBrowser key={`${snapshot.vaultId}:${view.workspace}`}
                  vaultId={snapshot.vaultId}
                  notes={view.workspace === 'Human' ? snapshot.humanNotes : snapshot.machineNotes ?? []}
                  workspace={view.workspace} onRefresh={() => load('refresh')} onOpenVault={() => window.vault.openVault(snapshot.vaultId)}
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'operations' && <Suspense fallback={<p role="status">Opening Operations…</p>}>
                  <WorkflowCanvas snapshot={snapshot} selectedPath={activeSelection?.path} onSelect={setSelection} onOpenSource={path => void openNote(path)} />
                </Suspense>}
                {view.page === 'youtube' && <VideoLibrary key={`${snapshot.vaultId}:${videoVisit}`} vaultId={snapshot.vaultId}
                  onRefresh={() => load('refresh')}
                  videos={snapshot.videos} initialId={videoId} initialDay={videoDay} lastIntake={snapshot.lastIntake}
                  onOpenSource={path => void openNote(path)} onWatch={id => void openVideo(id)} />}
                {view.page === 'health' && <HealthDashboard snapshot={snapshot} onOpenSource={path => void openNote(path)}
                  onShowBoard={showBoard} onShowOperations={() => navigate('operations')} />}
                {view.page === 'graph' && <Suspense fallback={<p role="status">Opening graph…</p>}>
                  <KnowledgeGraph snapshot={snapshot} workspace={view.workspace} onReadNote={readNote}
                    onOpenSource={path => void openNote(path)} />
                </Suspense>}
                {view.page === 'projects' && <Projects snapshot={snapshot} onShowBoard={showBoard}
                  onOpenSource={path => void openNote(path)} />}
                {view.page === 'planner' && <Suspense fallback={<p role="status">Opening Planner…</p>}>
                  <PersonalPlanner key={`${view.workspace}:${snapshot.vaultId}:${capturePath}:${captureVisit}`}
                  quickAdd={quickAdd}
                  openCardId={openCardId}
                  snapshot={snapshot}
                  capturePath={capturePath}
                  captureFragment={capturePath ? captureFragment : ''}
                  onReadNote={readNote}
                  onRestore={archiveId => restorePlanning(view.workspace, snapshot.vaultId, archiveId)}
                  onBatch={(items, change) => changeBatch(view.workspace, items, change)}
                  onUndo={(id, revision) => undoBatch(view.workspace, id, revision)}
                  records={snapshot.planning[view.workspace]} workspace={view.workspace}
                  initialPreset={view.workspace === 'Human' && openTodayPlanner ? 'Today' : undefined}
                  sourceItems={view.workspace === 'Human' ? snapshot.planningSources : []}
                  sourceTagsByPath={view.workspace === 'Human' ? Object.fromEntries(snapshot.humanNotes
                    .filter(note => note.tags?.length).map(note => [note.path, note.tags ?? []])) : undefined}
                  onSave={(draft, previous) => savePlanning(view.workspace, draft, previous)}
                  onRemove={record => removePlanning(view.workspace, record)} onOpenSource={path => void openNote(path)} />
                </Suspense>}
              </div>
                {view.page !== 'operations' && <Details snapshot={snapshot} selection={activeSelection} headingRef={detailsHeading}
                 onRefresh={() => load('refresh')}
                 fragment={fragment} onFollow={(path, anchor, scroll) => readNote(path, anchor, scroll, true)}
                 onBack={trail.length && activeSelection?.kind === 'note' ? backNote : undefined}
                 onPlan={path => {
                   navigate('planner')
                   setSelection(null)
                   setOpenCardId(undefined)
                   setCapturePath(path)
                   setCaptureFragment(fragment)
                   setCaptureVisit(visit => visit + 1)
                 }}
                 onClose={closeDetails} onOpenSource={(path) => void openNote(path)} />}
            </div>
            <footer className="page-footer mono">
              <span><LockKeyhole size={13} aria-hidden="true" /> {view.workspace === 'Human' ? 'Human notes read-only' : 'Planner edits stay in Machine'}</span>
              {scanTime && !Number.isNaN(scanTime.getTime()) && (
                <span>Last scanned <time dateTime={scanTime.toISOString()}>{dateFormat.format(scanTime)}</time></span>
              )}
            </footer>
          </>
        )}
      </main>
      <SearchDialog open={searchOpen} indexed={!!snapshot} entries={entries} onOpenChange={setSearchOpen}
        onPick={pickSearch} onRestoreFocus={restoreSearchFocus} />
    </Shell>
  )
}
