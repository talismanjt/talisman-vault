import { FolderOpen, LockKeyhole, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board, SourceList } from './components/collections'
import { Details } from './components/details'
import { HumanDashboard } from './components/human-dashboard'
import { KnowledgeGraph } from './components/knowledge-graph'
import { HealthDashboard, MachineDashboard } from './components/machine-dashboard'
import { PersonalPlanner } from './components/personal-planner'
import { Projects } from './components/projects'
import { SearchDialog } from './components/search-dialog'
import { Settings } from './components/settings'
import { Shell } from './components/shell'
import { Button } from './components/ui/button'
import { VideoLibrary } from './components/video-library'
import { WorkflowCanvas } from './components/workflow-canvas'
import { useVault } from './hooks/use-vault'
import { usePreferences } from './hooks/use-preferences'
import keeper from './assets/vault-keeper.svg'
import { makeSearchIndex, pageLabels, type Page, type SearchEntry, type Selection, type View, type Workspace } from './lib/workspace'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function App() {
  const [view, setView] = useState<View>({ workspace: 'Human', page: 'today' })
  const [project, setProject] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [videoId, setVideoId] = useState<string>()
  const [videoDay, setVideoDay] = useState<string>()
  const [videoVisit, setVideoVisit] = useState(0)
  const [openTodayPlanner, setOpenTodayPlanner] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const { snapshot, operation, error, load, openNote, openVideo, savePlanning, removePlanning } = useVault()
  const [preferences, setPreferences] = usePreferences(snapshot)
  const heading = useRef<HTMLHeadingElement>(null)
  const detailsHeading = useRef<HTMLHeadingElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const searchReturn = useRef<HTMLElement | null>(null)
  const inspectorReturn = useRef<HTMLElement | null>(null)
  const searchPicked = useRef(false)
  const entries = useMemo(() => makeSearchIndex(snapshot), [snapshot])
  const projects = useMemo(() => [...new Set(snapshot?.tasks.map((task) => task.project) ?? [])]
    .sort((a, b) => a.localeCompare(b)), [snapshot])
  const activeProject = projects.includes(project) ? project : ''
  const activeSelection = snapshot && selection && (
    (selection.kind === 'task' && snapshot.tasks.some((task) => task.path === selection.path))
    || (selection.kind === 'note' && snapshot.humanNotes.some((note) => note.path === selection.path))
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

  function navigate(page: Page) {
    if (view.page === page) {
      heading.current?.focus()
      return
    }
    setView({ ...view, page })
    setOpenTodayPlanner(false)
    setSelection(null)
    setVideoId(undefined)
    setVideoDay(undefined)
    requestAnimationFrame(() => heading.current?.focus())
  }

  function switchWorkspace(workspace: Workspace) {
    if (workspace === view.workspace) return
    setView({ workspace, page: 'today' })
    setOpenTodayPlanner(false)
    setSelection(null)
    setVideoId(undefined)
    setVideoDay(undefined)
    requestAnimationFrame(() => heading.current?.focus())
  }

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
      setSelection(null)
      setProject('')
      requestAnimationFrame(() => heading.current?.focus())
    }
  }

  function pickSearch(entry: SearchEntry) {
    searchPicked.current = true
    inspectorReturn.current = null
    setView(entry.view)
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
    library: 'Browse personal notes without changing anything in your vault.',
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
          {!!snapshot?.unavailable && <p className="notice notice-error" role="status">
            <TriangleAlert size={16} aria-hidden="true" />
            {snapshot.unavailable} {snapshot.unavailable === 1 ? 'entry was' : 'entries were'} skipped or unavailable. Results may be incomplete.
          </p>}
        </div>
        {view.page === 'settings' && <Settings preferences={preferences} onChange={setPreferences} snapshot={snapshot}
          onChoose={() => void chooseVault()} onRefresh={() => void load('refresh')} />}
        {view.page !== 'settings' && !snapshot && operation !== 'snapshot' && (
          <section className="empty-vault">
            <img className="empty-mark" src={keeper} alt="" width={52} height={52} />
            <h2>Choose your Obsidian vault</h2>
            <p>Select its root folder to see your notes, tasks and daily brief. Planner changes are stored in Machine.</p>
            <Button variant="primary" onClick={() => void chooseVault()} disabled={operation !== null}>
              <FolderOpen /> Connect vault
            </Button>
          </section>
        )}
        {view.page !== 'settings' && snapshot && (
          <>
            <div className={`work-area${activeSelection && view.page !== 'operations' ? ' has-inspector' : ''}`}>
              <div className="work-content">
                {view.page === 'today' && (view.workspace === 'Machine'
                  ? <MachineDashboard snapshot={snapshot} onShowBoard={showBoard}
                      onShowBrief={path => select({ kind: 'brief', path })}
                      onShowHealth={() => navigate('health')} />
                  : <HumanDashboard snapshot={snapshot} onOpenSource={path => void openNote(path)}
                      onShowLibrary={() => navigate('library')} onShowGraph={() => navigate('graph')}
                      onShowPlanner={() => { navigate('planner'); setOpenTodayPlanner(true) }} onShowVideos={showVideos} />)}
                {view.page === 'kanban' && <Board tasks={snapshot.tasks} project={activeProject}
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'library' && <SourceList notes={snapshot.humanNotes} kind="note"
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'operations' && <WorkflowCanvas snapshot={snapshot}
                  selectedPath={activeSelection?.path} onSelect={setSelection} onOpenSource={path => void openNote(path)} />}
                {view.page === 'youtube' && <VideoLibrary key={`${snapshot.vaultId}:${videoVisit}`} videos={snapshot.videos} initialId={videoId} initialDay={videoDay}
                  onOpenSource={path => void openNote(path)} onWatch={id => void openVideo(id)} />}
                {view.page === 'health' && <HealthDashboard snapshot={snapshot} onOpenSource={path => void openNote(path)}
                  onShowBoard={showBoard} onShowOperations={() => navigate('operations')} />}
                {view.page === 'graph' && <KnowledgeGraph snapshot={snapshot} workspace={view.workspace}
                  onOpenSource={path => void openNote(path)} />}
                {view.page === 'projects' && <Projects snapshot={snapshot} onShowBoard={showBoard}
                  onOpenSource={path => void openNote(path)} />}
                {view.page === 'planner' && <PersonalPlanner key={`${view.workspace}:${snapshot.vaultId}`}
                  records={snapshot.planning[view.workspace]} workspace={view.workspace}
                  initialPreset={view.workspace === 'Human' && openTodayPlanner ? 'Today' : undefined}
                  sourceItems={view.workspace === 'Human' ? snapshot.planningSources : []}
                  sourceTagsByPath={view.workspace === 'Human' ? Object.fromEntries(snapshot.humanNotes
                    .filter(note => note.tags?.length).map(note => [note.path, note.tags ?? []])) : undefined}
                  onSave={(draft, previous) => savePlanning(view.workspace, draft, previous)}
                  onRemove={record => removePlanning(view.workspace, record)} onOpenSource={path => void openNote(path)} />}
              </div>
               {view.page !== 'operations' && <Details snapshot={snapshot} selection={activeSelection} headingRef={detailsHeading}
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
