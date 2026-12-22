import { FolderOpen, LockKeyhole, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board, SourceList } from './components/collections'
import { Details } from './components/details'
import { SearchDialog } from './components/search-dialog'
import { Shell } from './components/shell'
import { Today } from './components/today'
import { Button } from './components/ui/button'
import { useVault } from './hooks/use-vault'
import { makeSearchIndex, pageLabels, type Page, type SearchEntry, type Selection, type View, type Workspace } from './lib/workspace'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function App() {
  const [view, setView] = useState<View>({ workspace: 'Machine', page: 'today' })
  const [project, setProject] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const { snapshot, operation, error, load, openNote } = useVault()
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

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
        && event.key.toLowerCase() === 'k' && !event.isComposing) {
        event.preventDefault()
        if (!searchOpen && !event.repeat) openSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [searchOpen])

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
    setSelection(null)
    requestAnimationFrame(() => heading.current?.focus())
  }

  function switchWorkspace(workspace: Workspace) {
    if (workspace === view.workspace) return
    setView({ workspace, page: workspace === 'Human' ? 'library' : 'today' })
    setSelection(null)
  }

  function showBoard(path?: string) {
    setView({ workspace: 'Machine', page: 'kanban' })
    setProject('')
    if (path) {
      inspectorReturn.current = null
      setSelection({ kind: 'task', path })
      requestAnimationFrame(() => detailsHeading.current?.focus())
    }
    else {
      setSelection(null)
      requestAnimationFrame(() => heading.current?.focus())
    }
  }

  async function chooseVault() {
    const next = await load('chooseVault')
    if (next && (next.scannedAt !== snapshot?.scannedAt || next.vaultName !== snapshot?.vaultName)) {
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
    setSelection(entry.selection)
    setSearchOpen(false)
  }

  function restoreSearchFocus() {
    if (searchPicked.current) {
      (detailsHeading.current ?? heading.current)?.focus()
    } else {
      const previous = searchReturn.current
      if (previous?.isConnected && previous !== document.body) previous.focus()
      else searchTrigger.current?.focus()
    }
  }

  const descriptions: Record<Page, string> = {
    today: view.workspace === 'Machine'
      ? 'See what’s in progress and revisit the latest brief from your Obsidian vault.'
      : 'A quiet starting point for your personal notes.',
    kanban: 'Follow project work as recorded in your Machine task notes.',
    library: 'Browse personal notes without changing anything in your vault.',
    operations: 'Read workflow status and schedule metadata from the vault. Nothing runs from this view.',
  }

  return (
    <Shell view={view} snapshot={snapshot} busy={operation !== null} searchKey={searchKey}
      searchTrigger={searchTrigger} onSearch={openSearch} onChoose={() => void chooseVault()}
      onRefresh={() => void load('refresh')} onNavigate={navigate} onWorkspace={switchWorkspace}>
      <main className="page" id="main-content" tabIndex={-1}>
        <header className="page-header">
          <div>
            <p className="eyebrow"><span className="workspace-dot" />{view.workspace} workspace</p>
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
        {!snapshot && operation !== 'snapshot' && (
          <section className="empty-vault">
            <div className="empty-mark"><FolderOpen aria-hidden="true" size={23} /></div>
            <p className="eyebrow">Local workspace</p>
            <h2>Choose your Obsidian vault</h2>
            <p>Select its root folder to see your notes, tasks and daily brief. Talisman Vault reads files locally and leaves them unchanged.</p>
            <Button variant="primary" onClick={() => void chooseVault()} disabled={operation !== null}>
              <FolderOpen /> Connect vault
            </Button>
          </section>
        )}
        {snapshot && (
          <>
            <div className={`work-area${activeSelection ? ' has-inspector' : ''}`}>
              <div className="work-content">
                {view.page === 'today' && (
                  <Today snapshot={snapshot} workspace={view.workspace} onOpenSource={(path) => void openNote(path)}
                    onShowBoard={showBoard} onShowBrief={(path) => select({ kind: 'brief', path })}
                    onShowLibrary={() => navigate('library')} />
                )}
                {view.page === 'kanban' && <Board tasks={snapshot.tasks} project={activeProject}
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'library' && <SourceList notes={snapshot.humanNotes} kind="note"
                  selectedPath={activeSelection?.path} onSelect={select} />}
                {view.page === 'operations' && <SourceList notes={snapshot.workflows} kind="workflow"
                  selectedPath={activeSelection?.path} onSelect={select} />}
              </div>
              <Details snapshot={snapshot} selection={activeSelection} headingRef={detailsHeading}
                onClose={closeDetails} onOpenSource={(path) => void openNote(path)} />
            </div>
            <footer className="page-footer mono">
              <span><LockKeyhole size={13} aria-hidden="true" /> Read-only workspace</span>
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
