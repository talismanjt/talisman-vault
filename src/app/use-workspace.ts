import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useVault } from '@/hooks/use-vault'
import { useCloseGuard } from '@/hooks/use-close-guard'
import { usePreferences } from '@/hooks/use-preferences'
import type { CodingProjectInput, PlanningDraft, PlanningStatus } from '../../shared/contracts'
import type { GraphSession } from '@/modules/graph'
import { useMemory, type MemoryVisit } from '@/modules/memory'
import { createRecall, type RecallHit } from '../../shared/recall'
import { makeSearchIndex, type Page, type SearchAction, type SearchEntry, type SearchPosition, type Selection, type View, type Workspace } from '@/lib/workspace'

function savedChoice(key: string) {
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
  const [draftWarning, setDraftWarning] = useState<'close' | 'choose' | 'starter'>()
  const hasDraft = Object.values(drafts).some(lanes => Object.values(lanes).some(draft => draft?.title.trim()))
  const [capturePath, setCapturePath] = useState('')
  const [captureVisit, setCaptureVisit] = useState(0)
  const [captureFragment, setCaptureFragment] = useState('')
  const [trail, setTrail] = useState<{ path: string; fragment: string; scroll: number }[]>([])
  const [fragment, setFragment] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchVisit, setSearchVisit] = useState(0)
  const [searchInitial, setSearchInitial] = useState<SearchPosition>()
  const [fromSearch, setFromSearch] = useState<{ position: SearchPosition; path: string; body?: string; excerpt: string }>()
  const [memoryVisit, setMemoryVisit] = useState<{ target?: MemoryVisit; visit: number }>({ visit: 0 })
  const [dashboard, setDashboard] = useState<{ key: string; full: boolean }>()
  const { snapshot, operation, error, load, addCodingProject, changeTask, openNote, openVideo, savePlanning, removePlanning, restorePlanning, changeBatch, undoBatch } = useVault()
  const memory = useMemory(snapshot?.vaultId, view.workspace)
  const todayKey = `talisman-today:${memory.scope}`
  const fullToday = dashboard?.key === todayKey ? dashboard.full : savedChoice(todayKey) === 'full'
  function toggleDashboard() {
    try { localStorage.setItem(todayKey, fullToday ? 'simple' : 'full') } catch { /* Keep the choice for this view. */ }
    setDashboard({ key: todayKey, full: !fullToday })
  }
  const [preferences, setPreferences] = usePreferences(snapshot)
  const heading = useRef<HTMLHeadingElement>(null)
  const detailsHeading = useRef<HTMLHeadingElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const searchReturn = useRef<HTMLElement | null>(null)
  const inspectorReturn = useRef<HTMLElement | null>(null)
  const returnScroll = useRef<number | undefined>(undefined)
  const searchPicked = useRef(false)
  // Reuse folded passages between searches. A new snapshot, workspace or
  // Memory state discards the previous index; actions alone never build it.
  const recall = useMemo(() => createRecall(() => makeSearchIndex(snapshot, view.workspace, memory.items)),
    [snapshot, view.workspace, memory.items])
  const projectKey = snapshot ? `talisman-board:${snapshot.vaultId}` : ''
  const project = choice?.key === projectKey ? choice.name : savedChoice(projectKey)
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
    startSearch()
  }

  function startSearch(initial?: SearchPosition) {
    searchReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (initial && initial.workspace !== view.workspace) {
      // Rebuild the original index from the current snapshot and scoped Memory.
      setView({ workspace: initial.workspace, page: 'today' })
      setSelection(null)
      setFragment('')
      setTrail([])
      setFromSearch(undefined)
      setTaskProject(undefined)
      searchReturn.current = searchTrigger.current
    }
    searchPicked.current = false
    setSearchVisit(value => value + 1)
    setSearchInitial(initial)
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
    setFromSearch(undefined)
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
    setFromSearch(undefined)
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

  function readNote(path: string, anchor = '', scroll = 0, follow: 'next' | 'back' | undefined = undefined) {
    if (!snapshot || ![...snapshot.humanNotes, ...snapshot.machineNotes ?? []].some(note => note.path === path)) return
    if (follow === 'next' && activeSelection?.kind === 'note') {
      setTrail(current => [...current.slice(-39), { path: activeSelection.path, fragment, scroll }])
    } else if (follow === 'back') setTrail(trail.slice(0, -1))
    else setTrail([])
    setFragment(anchor)
    const workspace = path.startsWith('00 Human/') ? 'Human' : 'Machine'
    if (!follow) setFromSearch(undefined)
    if ((view.page === 'planner' || view.page === 'learning' || view.page === 'memory') && workspace === view.workspace) {
      if (!follow && !activeSelection && document.activeElement instanceof HTMLElement) {
        inspectorReturn.current = document.activeElement
        returnScroll.current = window.scrollY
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
    readNote(previous.path, previous.fragment, 0, 'back')
    requestAnimationFrame(() => {
      const pane = document.querySelector('.note-reading')
      if (pane) pane.scrollTop = previous.scroll
    })
  }

  function navigate(page: Page, workspace = view.workspace) {
    setTrail([])
    setFragment('')
    setFromSearch(undefined)
    memory.dismiss()
    if (page !== 'memory') setMemoryVisit({ visit: 0 })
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
    const previous = document.activeElement
    requestAnimationFrame(() => {
      // A returning view may already have restored a more specific target.
      if (document.activeElement === document.body || document.activeElement === previous) heading.current?.focus()
    })
  }

  function switchWorkspace(workspace: Workspace) {
    if (workspace !== view.workspace) navigate('today', workspace)
  }

  function showMemory(target?: MemoryVisit) {
    navigate('memory')
    setSelection(null)
    setMemoryVisit(previous => ({ target, visit: previous.visit + 1 }))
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

  function planFromNote(path: string, anchor = fragment) {
    navigate('planner')
    setSelection(null)
    setOpenCardId(undefined)
    setCapturePath(path)
    setCaptureFragment(anchor)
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
    setQuickAdd(false)
    setSelection(null)
    setCapturePath('')
    setCaptureVisit(visit => visit + 1)
    setOpenCardId(id)
  }

  function newCard() {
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

  const captureShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!snapshot || event.defaultPrevented || event.isComposing || event.repeat || event.altKey ||
      !(event.metaKey || event.ctrlKey) || modalOpen()) return
    if (event.shiftKey && event.key.toLowerCase() === 'm') {
      event.preventDefault()
      memory.capture()
    } else if (!event.shiftKey && event.key.toLowerCase() === 'n') {
      event.preventDefault()
      newCard()
    }
  })
  useEffect(() => {
    const capture = (event: KeyboardEvent) => captureShortcut(event)
    window.addEventListener('keydown', capture)
    return () => window.removeEventListener('keydown', capture)
  }, [])

  function showVideos(id?: string, day?: string) {
    setVideoId(id)
    setVideoDay(day)
    setVideoVisit(visit => visit + 1)
    setView({ workspace: 'Human', page: 'youtube' })
    setSelection(null)
    if (!id) requestAnimationFrame(() => heading.current?.focus())
  }

  function showBoard(path?: string, filter?: string) {
    setFromSearch(undefined)
    setFragment('')
    setTrail([])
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

  async function chooseVault(confirmed = false, starter = false) {
    if (hasDraft && !confirmed) {
      setDraftWarning(starter ? 'starter' : 'choose')
      return
    }
    const next = await load(starter ? 'createStarter' : 'chooseVault')
    if (next && next.vaultId !== snapshot?.vaultId) setDrafts({})
    if (next && (next.scannedAt !== snapshot?.scannedAt || next.vaultId !== snapshot?.vaultId)) {
      if (next.vaultId !== snapshot?.vaultId) {
        setSearchOpen(false)
        setFromSearch(undefined)
        setSearchInitial(undefined)
        setMemoryVisit({ visit: 0 })
        setQuickAdd(false)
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
      if (starter) setView({ page: 'today', workspace: 'Human' })
      requestAnimationFrame(() => heading.current?.focus())
    }
  }

  function pickSearch({ entry, fragment, excerpt }: RecallHit<SearchEntry>, position: SearchPosition) {
    setTrail([])
    setFragment(fragment ?? '')
    searchPicked.current = true
    inspectorReturn.current = null
    setFromSearch(undefined)
    setSearchOpen(false)
    if (entry.selection.kind === 'memory') {
      showMemory({ id: entry.selection.path })
      return
    }
    if (entry.selection.kind === 'card') {
      openCard(entry.selection.path)
      return
    }
    // Body matches belong in the reader even if the ordinary title opens a workflow.
    const readWorkflow = entry.selection.kind === 'workflow' && !!excerpt
    setView(readWorkflow ? { workspace: 'Machine', page: 'library' } : entry.view)
    setCapturePath('')
    setTaskProject(entry.selection.kind === 'task' ? snapshot?.tasks.find(task => task.path === entry.selection.path)?.project ?? '' : undefined)
    setVideoDay(undefined)
    if (entry.selection.kind === 'video') {
      setSelection(null)
      setVideoId(entry.selection.path)
      setVideoVisit(visit => visit + 1)
    } else {
      setSelection(readWorkflow ? { kind: 'note', path: entry.path } : entry.selection)
      if (readWorkflow || entry.selection.kind !== 'workflow') setFromSearch({ position, path: entry.path, body: entry.body, excerpt })
      setVideoId(undefined)
    }
  }

  function runAction(action: SearchAction) {
    searchPicked.current = true
    setSearchOpen(false)
    if (action === 'capture') memory.capture('', undefined, undefined, searchReturn.current)
    else if (action === 'new-card') newCard()
    else if (action === 'review' || action === 'memory') showMemory({ review: action === 'review' })
    else navigate(action)
  }

  const passage = fromSearch && !trail.length && fromSearch.path === activeSelection?.path && fromSearch.excerpt &&
    (view.workspace === 'Human' ? snapshot?.humanNotes : snapshot?.machineNotes)?.some(note =>
      note.path === fromSearch.path && note.body === fromSearch.body) ? fromSearch.excerpt : ''

  function rememberNote(path: string, title: string, selected?: string, heading = fragment) {
    const text = selected || passage || title
    memory.capture(text, { path, ...(heading && { fragment: heading }) })
  }

  function restoreSearchFocus() {
    if (searchPicked.current) {
      if (modalOpen() || (view.page === 'youtube' && videoId) || (view.page === 'memory' && memoryVisit.target?.id)) return
      (detailsHeading.current ?? heading.current)?.focus()
    } else {
      const previous = searchReturn.current
      if (previous?.isConnected && previous !== document.body) previous.focus()
      else searchTrigger.current?.focus()
    }
  }

  return {
    view, snapshot, operation, preferences, searchKey, searchTrigger, openSearch, chooseVault, load,
    memory, showMemory, memoryVisit, fullToday, toggleDashboard, rememberNote, searchVisit, passage,
    backToSearch: fromSearch ? () => startSearch(fromSearch.position) : undefined,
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
    search: { open: searchOpen, recall, initial: searchInitial, workspace: view.workspace, onOpenChange: setSearchOpen,
      onPick: pickSearch, onAction: runAction, onRestoreFocus: restoreSearchFocus },
  }
}
