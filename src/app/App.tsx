import { FolderOpen, LayoutDashboard, ListFilter, LockKeyhole, NotebookPen, TriangleAlert, X } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { LibraryBrowser, Details } from '@/modules/library'
import { HumanDashboard, MachineDashboard, SimpleToday } from '@/modules/today'
import { MemoryPage, ThoughtEditor } from '@/modules/memory'
import { AlertDialog } from '@/components/ui/dialog'
import { ProjectOptions } from '@/components/shared/project-options'
import { SearchDialog } from '@/modules/search'
import { Shell } from '@/components/shell/shell'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { ErrorMessage } from '@/components/shared/feedback'
import { useWorkspace } from './use-workspace'
import '@/components/shared/machine.css'
import talisman from '@/assets/talisman.svg'
import { pageLabels, type Page } from '@/lib/workspace'

const PersonalPlanner = lazy(() => import('@/modules/planner').then(module => ({ default: module.PersonalPlanner })))
const Projects = lazy(() => import('@/modules/projects').then(module => ({ default: module.Projects })))
const ProjectBoard = lazy(() => import('@/modules/projects').then(module => ({ default: module.ProjectBoard })))
const VideoLibrary = lazy(() => import('@/modules/videos').then(module => ({ default: module.VideoLibrary })))
const HealthDashboard = lazy(() => import('@/modules/health').then(module => ({ default: module.HealthDashboard })))
const Learning = lazy(() => import('@/modules/learning').then(module => ({ default: module.Learning })))
const KnowledgeGraph = lazy(() => import('@/modules/graph').then(module => ({ default: module.KnowledgeGraph })))
const Settings = lazy(() => import('@/modules/settings').then(module => ({ default: module.Settings })))
const WorkflowCanvas = lazy(() => import('@/modules/operations').then(module => ({ default: module.WorkflowCanvas })))
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function App() {
  const {
    view, snapshot, operation, preferences, searchKey, searchTrigger, openSearch, chooseVault, load,
    memory, showMemory, memoryVisit, fullToday, toggleDashboard, rememberNote, backToSearch, searchVisit, passage,
    showLearning, learningBook, changeTask, draftWarning, setDraftWarning, discardDrafts,
    navigate, switchWorkspace, heading, addProject, staleProject, activeProject, filterProject, setSelection, error, setPreferences,
    activeSelection, showBoard, openCard, readNote, select, openNote, showTodayPlanner, showVideos,
    videos: { videoVisit, videoId, videoDay, openVideo },
    planner: { capturePath, captureVisit, quickAdd, openCardId, captureFragment, laneDrafts, changeLaneDraft,
      restorePlanning, changeBatch, undoBatch, openTodayPlanner, savePlanning, removePlanning },
    detailsHeading, fragment, backNote, planFromNote, closeDetails, scanTime, search, graph, showInGraph, rememberGraph,
  } = useWorkspace()

  const descriptions: Record<Page, string> = {
    today: !snapshot ? 'Connect your notes or start with a working example.' : !fullToday ? `${view.workspace} · Your next step and recent work.` : view.workspace === 'Machine'
      ? 'Pick up active work, check system reports and read the latest brief.'
      : 'Pick up your notes, practise what’s due, or follow a topic.',
    memory: `${view.workspace} thoughts for this vault stay in your app profile on this Mac.`,
    kanban: 'Create and move project tasks. Each task has its own Markdown note in Obsidian.',
    library: `Browse ${view.workspace} notes and open the originals in Obsidian.`,
    learning: 'Pick up a book, revisit a session or write a new log in Obsidian.',
    operations: 'Review documented workflows and schedules. Live scheduler status is unknown.',
    youtube: 'Revisit watched videos and read their summaries without leaving the vault.',
    health: 'Inspect dated system checks and tasks that need attention.',
    graph: 'Follow links between indexed notes in this workspace.',
    projects: 'See work in progress, blockers, and completed tasks by project.',
    planner: view.workspace === 'Human'
      ? 'Each card saves as Markdown in 01 Machine/Planner/Human. Original Human notes stay read-only.'
      : 'Each card saves as Markdown in 01 Machine/Planner/Machine. Use Kanban for project tasks.',
    settings: 'Manage appearance, vault storage, backups, notifications, and software updates.',
  }

  return (
    <Shell view={view} snapshot={snapshot} busy={operation !== null} searchKey={searchKey} appearance={preferences}
      searchTrigger={searchTrigger} onSearch={openSearch} onChoose={() => void chooseVault()}
      onRefresh={() => void load('refresh')} onNavigate={navigate} onWorkspace={switchWorkspace}>
      <AlertDialog.Root open={!!draftWarning} onOpenChange={open => { if (!open) setDraftWarning(undefined) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay />
          <AlertDialog.Content className="project-dialog">
            <AlertDialog.Title>Unsaved Planner cards</AlertDialog.Title>
            <AlertDialog.Description>
              {draftWarning !== 'close' ? 'Switching vaults discards unfinished quick adds in both workspaces.' :
                'Return to the Planner board to save your quick adds, or discard them before closing.'}
            </AlertDialog.Description>
            <div className="project-actions">
              <AlertDialog.Cancel asChild><Button>Keep drafts</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button variant="destructive" onClick={() => {
                if (draftWarning !== 'close') void chooseVault(true, draftWarning === 'starter')
                else discardDrafts()
              }}>{draftWarning === 'starter' ? 'Try starter' : draftWarning === 'choose' ? 'Choose vault' : 'Discard drafts'}</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      <main className="page" id="main-content" tabIndex={-1}>
        <header className="page-header">
          <div>
            <h1 ref={heading} tabIndex={-1}>{pageLabels[view.page]}</h1>
            <p className="page-description">{descriptions[view.page]}</p>
          </div>
          {snapshot && view.page === 'today' && <Button onClick={toggleDashboard}>
            {fullToday ? <><ListFilter /> Simple view</> : <><LayoutDashboard /> Full dashboard</>}
          </Button>}
          {snapshot && view.page === 'kanban' && (
            <label className="project-filter">
              <span>Project</span>
              <NativeSelect value={activeProject} onChange={event => filterProject(event.target.value)}>
                <option value="">All projects</option>
                <ProjectOptions projects={snapshot.plannerProjects ?? []} />
              </NativeSelect>
            </label>
          )}
        </header>
        <div className="sr-only" role="status">{!memory.draft && memory.notice}</div>
        <div className="page-notices">
          {staleProject && (view.page === 'kanban' || view.page === 'projects') &&
            <p className="notice" role="status">Your selected project is unavailable. Showing all projects.</p>}
          {operation && <p className="notice" role="status">
            {operation === 'chooseVault' ? 'Choosing a vault…' : operation === 'createStarter' ? 'Preparing the starter vault…'
              : operation === 'refresh' ? 'Refreshing the vault…' : 'Reading the saved vault…'}
          </p>}
          {error && <ErrorMessage className="notice notice-error">{error}</ErrorMessage>}
          {snapshot && memory.notice && <div className="notice memory-notice">
            <NotebookPen aria-hidden="true" size={16} /><span>{memory.notice}</span>
            {view.page !== 'memory' && <Button variant="link" onClick={() => showMemory()}>Open Memory</Button>}
            <Button variant="ghost" size="icon" aria-label="Dismiss Memory message" onClick={memory.dismiss}><X /></Button>
          </div>}
          {snapshot && view.page === 'today' && memory.problem && <div className="notice">
            <ErrorMessage>{memory.problem}</ErrorMessage><Button onClick={() => void memory.reload()}>Reload Memory</Button>
          </div>}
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
            onChoose={() => void chooseVault()} onStarter={() => void chooseVault(false, true)} onRefresh={() => void load('refresh')} />
        </Suspense>}
        {view.page !== 'settings' && !snapshot && operation !== 'snapshot' && (
          <section className="empty-vault">
            <img className="empty-mark" src={talisman} alt="" width={52} height={52} />
            <h2>Choose your Obsidian vault</h2>
            <p>Select the folder containing <strong>00 Human</strong> and <strong>01 Machine</strong>. Human notes stay read-only.</p>
            <Button variant="primary" onClick={() => void chooseVault()} disabled={operation !== null}>
              <FolderOpen /> Connect vault
            </Button>
            <hr className="w-full" />
            <h3>Explore Lantern Bay</h3>
            <p>Try 13 fictional notes, a reading log and a project. Choose a folder outside your vault. We’ll create a separate <strong>Talisman Starter</strong> folder there.</p>
            <Button onClick={() => void chooseVault(false, true)} disabled={operation !== null}>
              <NotebookPen /> Try a starter vault
            </Button>
          </section>
        )}
        {view.page !== 'settings' && snapshot && (
          <>
            <div className={`work-area ${view.page}-area${activeSelection && view.page !== 'operations' ? ' has-inspector' : ''}`}>
              <div className="work-content">
                {view.page === 'today' && !fullToday && <SimpleToday snapshot={snapshot} workspace={view.workspace} project={activeProject}
                  reviewCount={memory.review.length} onCapture={() => memory.capture()} onSearch={openSearch}
                  onTask={showBoard} onOpenCard={openCard} onRead={readNote} onPlanner={() => navigate('planner')}
                  onLearning={showLearning} onReview={() => showMemory({ review: true })} />}
                {view.page === 'today' && fullToday && <Suspense fallback={<p role="status">Opening dashboard…</p>}>
                  {view.workspace === 'Machine'
                  ? <MachineDashboard snapshot={snapshot} onShowBoard={showBoard} onOpenCard={openCard} onReadNote={readNote}
                      onShowBrief={path => select({ kind: 'brief', path })}
                      onShowHealth={() => navigate('health')} />
                  : <HumanDashboard snapshot={snapshot} onOpenCard={openCard} onReadNote={readNote} onOpenSource={path => void openNote(path)}
                      onShowLibrary={() => navigate('library')} onShowGraph={() => navigate('graph')} onShowLearning={showLearning}
                      onShowPlanner={showTodayPlanner} onShowVideos={showVideos} />}
                </Suspense>}
                {view.page === 'memory' && <MemoryPage key={`${memory.scope}:${memoryVisit.visit}`} initial={memoryVisit.target}
                  memory={memory} notes={view.workspace === 'Human' ? snapshot.humanNotes : snapshot.machineNotes ?? []}
                  onRead={readNote} onPlan={planFromNote} onSearch={openSearch} />}
                {view.page === 'kanban' && <Suspense fallback={<p role="status">Opening Kanban…</p>}>
                  <ProjectBoard key={snapshot.vaultId} snapshot={snapshot} project={activeProject}
                    onChangeTask={changeTask} busy={operation !== null} onRefresh={() => load('refresh')}
                    onOpenSource={path => void openNote(path)}
                    selectedPath={activeSelection?.path} onSelect={select} />
                </Suspense>}
                {view.page === 'learning' && view.workspace === 'Human' && <Suspense fallback={<p role="status">Opening Learning…</p>}>
                  <Learning key={snapshot.vaultId}
                    snapshot={snapshot} initialBook={learningBook} previewing={!!activeSelection}
                    onPreview={path => select({ kind: 'note', path })} onOpen={openNote}
                    busy={operation !== null} onRefresh={() => load('refresh')} />
                </Suspense>}
                {view.page === 'library' && <LibraryBrowser key={`${snapshot.vaultId}:${view.workspace}`}
                  vaultId={snapshot.vaultId}
                  notes={view.workspace === 'Human' ? snapshot.humanNotes : snapshot.machineNotes ?? []}
                  workspace={view.workspace} onRefresh={() => load('refresh')} onOpenVault={() => window.vault.openVault(snapshot.vaultId)}
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'operations' && <Suspense fallback={<p role="status">Opening Operations…</p>}>
                  <WorkflowCanvas snapshot={snapshot} selectedPath={activeSelection?.path} onSelect={setSelection} onOpenSource={path => void openNote(path)} />
                </Suspense>}
                {view.page === 'youtube' && <Suspense fallback={<p role="status">Opening Videos…</p>}>
                  <VideoLibrary key={`${snapshot.vaultId}:${videoVisit}`} vaultId={snapshot.vaultId}
                    onRefresh={() => load('refresh')}
                    videos={snapshot.videos} initialId={videoId} initialDay={videoDay} lastIntake={snapshot.lastIntake}
                    onOpenSource={path => void openNote(path)} onWatch={id => void openVideo(id)} />
                </Suspense>}
                {view.page === 'health' && <Suspense fallback={<p role="status">Opening Health…</p>}>
                  <HealthDashboard snapshot={snapshot} onOpenSource={path => void openNote(path)}
                    onShowBoard={showBoard} onShowOperations={() => navigate('operations')} />
                </Suspense>}
                {view.page === 'graph' && <Suspense fallback={<p role="status">Opening graph…</p>}>
                  <KnowledgeGraph snapshot={snapshot} workspace={view.workspace} onReadNote={readNote}
                    start={graph?.start} session={graph?.session} onRemember={rememberGraph}
                    onPlan={planFromNote} onTask={showBoard}
                    onOpenSource={path => void openNote(path)} />
                </Suspense>}
                {view.page === 'projects' && <Suspense fallback={<p role="status">Opening Projects…</p>}>
                  <Projects key={snapshot.vaultId} snapshot={snapshot} onShowBoard={showBoard}
                    project={activeProject} onFilter={filterProject} onAdd={addProject} />
                </Suspense>}
                {view.page === 'planner' && <Suspense fallback={<p role="status">Opening Planner…</p>}>
                  <PersonalPlanner key={`${view.workspace}:${snapshot.vaultId}:${capturePath}:${captureVisit}`}
                  quickAdd={quickAdd}
                  laneDrafts={laneDrafts} changeLaneDraft={changeLaneDraft}
                  openCardId={openCardId}
                  snapshot={snapshot}
                  capturePath={capturePath}
                  captureFragment={capturePath ? captureFragment : ''}
                  onReadNote={readNote}
                  onProject={project => showBoard(undefined, project)}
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
                 onShowLearning={view.page === 'library' && view.workspace === 'Human' ? showLearning : undefined}
                 returnLabel={backToSearch ? 'Back to search' : view.page === 'memory' ? 'Back to Memory'
                   : view.page === 'learning' ? 'Back to Learning' : view.page === 'library' ? 'Back to results' : undefined}
                 onReturn={backToSearch} onRemember={rememberNote} passage={passage}
                 onRefresh={() => load('refresh')}
                 fragment={fragment} onFollow={(path, anchor, scroll) => readNote(path, anchor, scroll, 'next')}
                 onBack={backNote} onPlan={planFromNote}
                 onGraph={showInGraph} onReturnGraph={graph?.session ? () => navigate('graph') : undefined}
                 onClose={closeDetails} onOpenSource={(path) => void openNote(path)} />}
            </div>
            <footer className="page-footer mono">
              <span><LockKeyhole size={13} aria-hidden="true" /> {view.workspace === 'Human' ? 'Human notes read-only' : 'Vault edits stay in Machine'}</span>
              {scanTime && !Number.isNaN(scanTime.getTime()) && (
                <span>Last scanned <time dateTime={scanTime.toISOString()}>{dateFormat.format(scanTime)}</time></span>
              )}
            </footer>
          </>
        )}
      </main>
      <SearchDialog key={searchVisit} indexed={!!snapshot} {...search} />
      {snapshot && memory.draft && <ThoughtEditor key={memory.scope} memory={memory} draft={memory.draft} />}
    </Shell>
  )
}
