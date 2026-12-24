import { useEffect, useMemo, useRef, useState } from 'react'
import { useVault } from '@/hooks/use-vault'
import { useCloseGuard } from '@/hooks/use-close-guard'
import { usePreferences } from '@/hooks/use-preferences'
import type { CodingProjectInput, PlanningDraft, PlanningStatus } from '../../shared/contracts'
import type { GraphSession } from '@/modules/graph'
import { makeSearchIndex, type Page, type SearchEntry, type Selection, type View, type Workspace } from '@/lib/workspace'

function savedProject(key: string) {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}

export function useWorkspace() {
  const [view, setView] = useState<View>({ workspace: 'Human', page: 'today' })
  const [choice, setChoice] = useState<{ key: string; name: string; stale?: boolean }>()
  const [taskProject, setTaskProject] = useState<string>()
  const [selection, setSelection] = useState<Selection | null>(null)
  const [graphVisit, setGraphVisit] = useState<{ vaultId: string; workspace: Workspace; start?: string; session?: GraphSession }>()
  const [videoId, setVideoId] = useState<string>()
  const [videoDay, setVideoDay] = useState<string>()
  const [videoVisit, setVideoVisit] = useState(0)
  const [learningBook, setLearningBook] = useState<string>()
  const [openTodayPlanner, setOpenTodayPlanner] = useState(false)
  const [openCardId, setOpenCardId] = useState<string>()
  const [quickAdd, setQuickAdd] = useState(false)
  // A lane draft lasts only in this window and vault, including trips to
  // other views. Never persist its title in preferences or the vault.
  type Lanes = Partial<Record<PlanningStatus, PlanningDraft>>
  const [drafts, setDrafts] = useState<Partial<Record<Workspace, Lanes>>>({})
  const [draftWarning, setDraftWarning] = useState<'close' | 'choose'>()
  const hasDraft = Object.values(drafts).some(lanes => Object.values(lanes).some(draft => draft?.title.trim()))
  const [capturePath, setCapturePath] = useState('')
  const [captureVisit, setCaptureVisit] = useState(0)
  const [captureFragment, setCaptureFragment] = useState('')
  const [trail, setTrail] = useState<{ path: string; fragment: string; scroll: number }[]>([])
  const [fragment, setFragment] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const { snapshot, operation, error, load, addCodingProject, changeTask, openNote, openVideo, savePlanning, removePlanning, restorePlanning, changeBatch, undoBatch } = useVault()
  const [preferences, setPreferences] = usePreferences(snapshot)
  const heading = useRef<HTMLHeadingElement>(null)
  const detailsHeading = useRef<HTMLHeadingElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const searchReturn = useRef<HTMLElement | null>(null)
  const inspectorReturn = useRef<HTMLElement | null>(null)
  const returnScroll = useRef<number | undefined>(undefined)
  const searchPicked = useRef(false)
  const entries = useMemo(() => makeSearchIndex(snapshot), [snapshot])
  const projectKey = snapshot ? `talisman-board:${snapshot.vaultId}` : ''
  const project = choice?.key === projectKey ? choice.name : savedProject(projectKey)
  const missing = !!projectKey && !!project && !snapshot?.plannerProjects?.some(item => item.name === project)
  const staleProject = missing || (choice?.key === projectKey && choice.stale)
  const activeProject = (view.page === 'kanban' && taskProject !== undefined &&
    (!taskProject || snapshot?.plannerProjects?.some(item => item.name === taskProject)))
    ? taskProject : missing ? '' : project
  useEffect(() => {
    if (!missing) return
    try { localStorage.removeItem(projectKey) } catch { /* Use in-memory selection. */ }
    setChoice({ key: projectKey, name: '', stale: true })
  }, [projectKey, missing])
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

  useCloseGuard(hasDraft, () => {
    if (!modalOpen()) setDraftWarning('close')
  })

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
    if (next.kind !== 'brief' && activeSelection?.kind === next.kind && activeSelection.path === next.path) {
      closeDetails()
      return
    }
    const trigger = document.activeElement
    returnScroll.current = view.page === 'library' || view.page === 'learning' ? window.scrollY : undefined
    inspectorReturn.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : null
    setSelection(next)
    requestAnimationFrame(() => detailsHeading.current?.focus())
  }

  function closeDetails() {
    setTrail([])
    setFragment('')
    setSelection(null)
    requestAnimationFrame(() => {
      const previous = inspectorReturn.current
      if (previous?.isConnected && previous.getClientRects().length) {
        if (returnScroll.current !== undefined) window.scrollTo(0, returnScroll.current)
        previous.focus()
      }
      else {
        const taskCard = selection?.kind === 'task'
          ? document.querySelector<HTMLButtonElement>(`[data-task-path="${CSS.escape(selection.path)}"]`)
          : null
        const libraryTarget = view.page === 'library' && selection?.kind === 'note'
          ? document.querySelector<HTMLButtonElement>(`[data-note-path="${CSS.escape(selection.path)}"]`)
            ?? document.querySelector<HTMLInputElement>('.library-browser input[type="search"]')
          : null
        const fallback = taskCard ?? libraryTarget ?? heading.current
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
    if ((view.page === 'planner' || view.page === 'learning') && workspace === view.workspace) {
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

  function navigate(page: Page, workspace = view.workspace) {
    setTrail([])
    setFragment('')
    if (view.page === page && workspace === view.workspace) {
      heading.current?.focus()
      return
    }
    setView({ workspace, page })
    setTaskProject(undefined)
    setLearningBook(undefined)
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
    if (workspace !== view.workspace) navigate('today', workspace)
  }

  function showLearning(path?: string) {
    if (view.workspace !== 'Human') return
    navigate('learning')
    setLearningBook(path)
  }

  const graph = graphVisit?.vaultId === snapshot?.vaultId && graphVisit?.workspace === view.workspace ? graphVisit : undefined
  function showInGraph(path: string) {
    if (!snapshot) return
    const notes = view.workspace === 'Human' ? snapshot.humanNotes : snapshot.machineNotes
    if (!notes?.some(note => note.path === path)) return
    setGraphVisit({ vaultId: snapshot.vaultId, workspace: view.workspace, start: path })
    navigate('graph')
  }

  function rememberGraph(session: GraphSession) {
    setGraphVisit({ vaultId: session.vaultId, workspace: session.workspace, session })
  }

  function planFromNote(path: string) {
    navigate('planner')
    setSelection(null)
    setOpenCardId(undefined)
    setCapturePath(path)
    setCaptureFragment(fragment)
    setCaptureVisit(visit => visit + 1)
  }

  function filterProject(name: string) {
    try { localStorage.setItem(projectKey, name) } catch { /* Optional preference. */ }
    setChoice({ key: projectKey, name })
    setTaskProject(undefined)
    setSelection(null)
  }

  function changeLaneDraft(status: PlanningStatus, draft?: PlanningDraft) {
    const { workspace } = view
    setDrafts(current => ({ ...current, [workspace]: { ...current[workspace], [status]: draft } }))
  }

  async function addProject(input: CodingProjectInput) {
    await addCodingProject(input)
    showBoard(undefined, input.name)
  }

  function showTodayPlanner() {
    navigate('planner')
    setOpenTodayPlanner(true)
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

  function showBoard(path?: string, filter?: string) {
    setView({ workspace: 'Machine', page: 'kanban' })
    // A direct task jump should reveal its owner without replacing an explicit preference.
    if (path || filter === undefined) setTaskProject(snapshot?.tasks.find(task => task.path === path)?.project ?? '')
    else filterProject(filter)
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

  async function chooseVault(confirmed = false) {
    if (hasDraft && !confirmed) {
      setDraftWarning('choose')
      return
    }
    const next = await load('chooseVault')
    if (next && next.vaultId !== snapshot?.vaultId) setDrafts({})
    if (next && (next.scannedAt !== snapshot?.scannedAt || next.vaultId !== snapshot?.vaultId)) {
      if (next.vaultId !== snapshot?.vaultId) {
        setLearningBook(undefined)
        setOpenCardId(undefined)
        setVideoId(undefined)
        setVideoDay(undefined)
        setOpenTodayPlanner(false)
      }
      setSelection(null)
      setTaskProject(undefined)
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
    setTaskProject(entry.selection.kind === 'task' ? snapshot?.tasks.find(task => task.path === entry.selection.path)?.project ?? '' : undefined)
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

  return {
    view, snapshot, operation, preferences, searchKey, searchTrigger, openSearch, chooseVault, load,
    draftWarning, setDraftWarning, discardDrafts: () => setDrafts({}),
    showLearning, learningBook, changeTask,
    navigate, switchWorkspace, heading, addProject, staleProject, activeProject, filterProject, setSelection, error, setPreferences,
    activeSelection, showBoard, openCard, readNote, select, openNote, showTodayPlanner, showVideos,
    videos: { videoVisit, videoId, videoDay, openVideo },
    planner: { capturePath, captureVisit, quickAdd, openCardId, captureFragment, laneDrafts: drafts[view.workspace], changeLaneDraft,
      restorePlanning, changeBatch, undoBatch, openTodayPlanner, savePlanning, removePlanning },
    detailsHeading, fragment, backNote: trail.length && activeSelection?.kind === 'note' ? backNote : undefined,
    planFromNote, closeDetails, scanTime,
    graph, showInGraph, rememberGraph,
    search: { open: searchOpen, entries, onOpenChange: setSearchOpen, onPick: pickSearch, onRestoreFocus: restoreSearchFocus },
  }
}
