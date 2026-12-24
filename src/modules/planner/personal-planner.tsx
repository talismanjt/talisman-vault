import { NativeSelect } from '@/components/ui/native-select'
import { FilterGroup } from '@/components/shared/filter-group'
import { EmptyState } from '@/components/shared/feedback'
import { MarkdownReceipt } from '@/components/shared/markdown-receipt'
import { Archive, ArrowUpRight, FileText, Pencil, Plus, Undo2, X } from 'lucide-react'
import { AlertDialog } from '@/components/ui/dialog'
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  isMissedPlanningGoal, matchesPlanningPreset, matchesPlanningTopics,
  planningKinds, planningPresets, planningStatuses, planningTagKey, uniquePlanningTags,
  type ArchivedCard, type PlanningDraft, type PlanningKind, type PlanningPreset, type PlanningRecord, type PlanningStatus,
  type PlanningSource, type PlanningSourceTags, type VaultSnapshot, type PlanningBatchReceipt, type PlanningBatchItem, type PlanningBatchChange,
} from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { SearchField } from '@/components/shared/search-field'
import { ViewSwitch } from '@/components/shared/view-switch'
import { ProjectPlannerSelector } from './project-planner-selector'
import './personal-planner.css'
import { displayScheduleDay, shiftDay } from '../../../shared/scheduling'
import { PlannerSchedule, type ScheduleChange } from './schedule'
import { FilterManager, readFilters, matchQuick, type CardFilters } from './filters'
import { Portfolio, useLanePreferences } from './portfolio'
import { usePlannerPosition } from './position'
import { displayOccurrence, localDay } from '@/lib/calendar'
import { SeriesQueue } from './series'
import { PlannerBoard, type LaneDrafts } from './planner-board'
import { compareCards, displayDate, dueGroup, PlannerCard, PlanningProperties, ScheduleLabel } from './planner-card'
import { PlannerEditor, usePlannerEditor } from './planner-editor'
import { PlannerError, type EditField, type Operation } from './planner-fields'
import { usePlannerDrag } from './use-planner-drag'

const PlannerOrganizer = lazy(() => import('./organizer').then(m => ({ default: m.PlannerOrganizer })))

type Filter = 'All' | PlanningKind
const plannerViews = ['Board', 'List', 'Agenda', 'Week', 'Month', 'Timeline', 'Review'] as const
type PlannerView = typeof plannerViews[number]
type CardFocus = { target: 'title' | 'status'; id: string; trigger: Element | null }
  | { target: 'retry'; trigger: HTMLElement }

interface PersonalPlannerProps extends LaneDrafts {
  onBatch: (items: PlanningBatchItem[], change: PlanningBatchChange) => Promise<void>
  onUndo: (batchId: string, revision: string) => Promise<void>
  openCardId?: string
  quickAdd?: boolean
  capturePath: string
  captureFragment: string
  onReadNote: (path: string, fragment?: string) => void
  onProject: (project: string) => void
  snapshot: VaultSnapshot
  onRestore: (archiveId: string) => Promise<VaultSnapshot>
  records: PlanningRecord[]
  sourceItems: PlanningSource[]
  sourceTagsByPath?: PlanningSourceTags
  topicSuggestions?: readonly string[]
  initialPreset?: PlanningPreset
  onSave: (input: PlanningDraft, previous?: PlanningRecord) => Promise<PlanningRecord>
  onRemove: (record: PlanningRecord) => Promise<void>
  onOpenSource: (path: string) => void
  workspace: 'Human' | 'Machine'
}

const filters: readonly Filter[] = ['All', ...planningKinds]
const filterCopy = {
  All: { label: 'All', description: 'From things to sort to work you’ve finished.' },
  Task: { label: 'Tasks', description: 'Track concrete to-dos and decide what to work on next.' },
  Goal: { label: 'Goals', description: 'Track outcomes you want to reach.' },
  Project: { label: 'Projects', description: 'Follow work that takes more than one step.' },
  Need: { label: 'Needs', description: 'Track essentials that still need attention.' },
  Want: { label: 'Wants', description: 'Keep a list of wishes and decide which to pursue.' },
  Thing: { label: 'Things', description: 'Keep track of items and ideas that don’t fit elsewhere.' },
} satisfies Record<Filter, { label: string; description: string }>

const sourcePageSize = 8
const agendaGroups = ['Overdue', 'Due today', 'Needs rescheduling', 'Scheduled today', 'Upcoming', 'Unscheduled', 'Done'] as const
const emptySourceTags: PlanningSourceTags = {}
const noTags: readonly string[] = []

function readSavedView(key: string, isHuman: boolean): { view: PlannerView; preset: PlanningPreset } {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? (isHuman ? localStorage.getItem('talisman-human-planner-view') : null) ?? '{}')
    return {
      view: plannerViews.find(value => value === stored?.view) ?? 'Board',
      preset: planningPresets.find((value) => value === stored?.preset) ?? 'All cards',
    }
  } catch {
    return { view: 'Board', preset: 'All cards' }
  }
}

function toDraft(record: PlanningRecord): PlanningDraft {
  const draft: Partial<PlanningRecord> = { ...record }
  delete draft.path
  delete draft.id
  delete draft.revision
  return draft as PlanningDraft
}

function readSelectedDay(key: string) {
  try {
    const date = localStorage.getItem(`${key}:day`)
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '0001-01-01' && date <= '9998-12-31'
      && new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) === date) return date
  } catch { /* Session-only navigation still works. */ }
}

function agendaGroup(card: PlanningRecord, today: string) {
  const { due, status } = card
  const scheduledDay = localDay(card)
  if (status === 'Done') return 'Done'
  if (due && due <= today) return dueGroup(due, today)
  if (scheduledDay && scheduledDay <= today) return scheduledDay === today ? 'Scheduled today' : 'Needs rescheduling'
  return due || scheduledDay ? 'Upcoming' : 'Unscheduled'
}

function makeDraft(kind: PlanningKind, status: PlanningStatus, source?: PlanningSource): PlanningDraft {
  return { kind, status, title: source?.title ?? '', body: '', due: '', priority: '', source: source?.path ?? '' }
}

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function usePlanningDay() {
  const [today, setToday] = useState(localDate)
  useEffect(() => {
    let timeout: number
    function update() {
      window.clearTimeout(timeout)
      setToday(localDate())
      const now = new Date()
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timeout = window.setTimeout(update, Math.min(60_000, midnight.getTime() - now.getTime()))
    }
    update()
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return today
}

function errorMessage(action: string, error: unknown) {
  const detail = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const clean = detail.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  return `${action}.${clean ? ` ${clean}` : ' Please try again.'}`
}

export function PersonalPlanner(props: PersonalPlannerProps) {
  return <PlannerWorkspace key={props.workspace} {...props} />
}

function PlannerWorkspace({
  records, sourceItems, sourceTagsByPath = emptySourceTags, topicSuggestions = noTags, initialPreset, laneDrafts, changeLaneDraft,
  onSave, onRemove, onRestore, onOpenSource, workspace, snapshot, capturePath, captureFragment, onReadNote, onProject, openCardId, onBatch, onUndo, quickAdd,
}: PersonalPlannerProps) {
  const { vaultId, scannedAt } = snapshot
  const blocked = snapshot.planningBlocked?.[workspace]
  const isHuman = workspace === 'Human'
  const savedViewKey = `talisman-planner:${vaultId}:${workspace}`
  const laneSettings = useLanePreferences(savedViewKey)
  const today = usePlanningDay()
  const [zone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [selectedDay, setSelectedDay] = useState(() => initialPreset === 'Today' ? undefined : readSelectedDay(savedViewKey))
  const selected = selectedDay ?? today
  function selectDay(date: string) {
    if (date < '0001-01-01' || date > '9998-12-31') return
    setSelectedDay(date === today ? undefined : date)
    if (transient) return
    try {
      if (date === today) localStorage.removeItem(`${savedViewKey}:day`)
      else localStorage.setItem(`${savedViewKey}:day`, date)
    } catch { /* Session-only navigation still works. */ }
  }
  const transient = !!(capturePath || initialPreset || openCardId || quickAdd)
  const [defaults] = useState(() => readFilters(transient ? undefined : `${savedViewKey}:filters`))
  const [filter, setFilter] = useState<Filter>(defaults.filter)
  const [projectFilter, setProjectFilter] = useState(defaults.projectFilter)
  const [quick, setQuick] = useState(defaults.quick)
  const projects = new Map(snapshot.plannerProjects?.map(project => [`01 Machine/Projects/${project.name}`, project.name]))
  const linked = new Set(records.flatMap(card => card.linkedProject ? [card.linkedProject] : []))
  const [query, setQuery] = useState(defaults.query)
  const [{ view, preset }, setSavedView] = useState<{ view: PlannerView; preset: PlanningPreset }>(() => {
    const saved = readSavedView(savedViewKey, isHuman)
    return transient ? { view: 'Board', preset: initialPreset ?? 'All cards' } : saved
  })
  const [topicFilters, setTopicFilters] = useState<string[]>(defaults.topicFilters)
  const [history, setHistory] = useState<PlanningBatchReceipt[]>([])
  const [historyFailed, setHistoryFailed] = useState(false)
  const calendar = view === 'Week' || view === 'Month'
  const editorState = usePlannerEditor(() => {
    if (blocked) return null
    const previous = openCardId && records.find(record => record.id === openCardId)
    if (previous) return { draft: toDraft(previous), previous, imported: false }
    const note = capturePath && (isHuman ? snapshot.humanNotes : snapshot.machineNotes)?.find(note => note.path === capturePath)
    const draft = makeDraft('Task', 'Inbox')
    if (!note) return quickAdd ? { draft, imported: false } : null
    draft.source = note.path
    if (!isHuman) draft.linkedProject = note.path.split('/').slice(0, 3).join('/')
    if (captureFragment) draft.sourceFragment = captureFragment
    draft.title = `Follow up: ${note.title}`.slice(0, 160)
    return { draft, imported: true }
  })
  const { editor, openEditor, closeEditor, setEditorError } = editorState
  const [removing, setRemoving] = useState<PlanningRecord | null>(null)
  const [removed, setRemoved] = useState<ArchivedCard[]>([])
  const [archiveError, setArchiveError] = useState(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [removeError, setRemoveError] = useState('')
  const [boardError, setBoardError] = useState<{ kind: 'move' | 'restore'; id: string; text: string } | null>(null)
  const [message, setMessage] = useState('')
  const [receipt, setReceipt] = useState<{ card: PlanningRecord; undo?: PlanningRecord }>()
  const [reveal, setReveal] = useState<string>()
  const revealButton = useRef<HTMLButtonElement>(null)
  const [sourceLimit, setSourceLimit] = useState(sourcePageSize)
  const [cardFocus, setCardFocus] = useState<CardFocus>()
  const writeLock = useRef(false)
  const calendarRoot = useRef<HTMLDivElement>(null)
  const savedScheduleId = useRef<string | undefined>(undefined)
  const topicFilterInput = useRef<HTMLSelectElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const dialogTrigger = useRef<HTMLElement>(null)
  const statusFields = useRef(new Map<string, HTMLSelectElement>())
  const headingId = useId()
  const sourcesId = useId()
  const suggestions = useMemo(() => !isHuman ? [] : uniquePlanningTags([
    ...topicSuggestions, ...Object.values(sourceTagsByPath).flat(), ...records.flatMap(record => record.topicTags ?? []),
  ]).sort((a, b) => a.localeCompare(b)), [isHuman, records, sourceTagsByPath, topicSuggestions])
  const hasTopicFilter = (tag: string) => topicFilters.some((selected) => planningTagKey(selected) === planningTagKey(tag))
  const tagsFor = (path: string) => Object.hasOwn(sourceTagsByPath, path) ? sourceTagsByPath[path] : noTags
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = matchQuick(quick, today, zone)
  const visible = records.filter((record) => matches(record) && (filter === 'All' || record.kind === filter)
    && (!projectFilter || (record.linkedProject ?? 'unlinked') === projectFilter)
    && (!terms.length || terms.every(term => [record.title, record.body, record.source, record.linkedProject, record.priority, record.status,
      record.planningDetails?.blocker, record.planningDetails?.nextAction, ...record.planningDetails?.checklist?.map(step => step.title) ?? [],
      ...record.topicTags ?? [], ...tagsFor(record.source)].join(' ').toLowerCase().includes(term)))
    && (!isHuman || (matchesPlanningPreset(preset === 'Today' ? { ...record, scheduledDay: localDay(displayOccurrence(record, today)) } : record, preset, today)
      && matchesPlanningTopics(record.topicTags ?? noTags, tagsFor(record.source), topicFilters))))
  const done = visible.filter((record) => record.status === 'Done').length
  const currentFilters = { filter, projectFilter, query, preset, topicFilters, quick }
  const laneFilters = JSON.stringify(currentFilters)
  const savedCard = receipt && records.find(card => card.id === receipt.card.id && card.revision === receipt.card.revision)
  const hidden = savedCard && !visible.some(card => card.id === savedCard.id)
  const showingSaved = !!hidden && view === 'Board' && reveal === laneFilters
  const boardCards = showingSaved && savedCard ? [savedCard, ...visible] : visible
  const byStatus = new Map(planningStatuses.map(status => [status, boardCards.filter(card => card.status === status)]))
  const [compactLane, setLaneChoice] = usePlannerPosition(calendarRoot, savedViewKey, transient, view, laneFilters,
    laneSettings.order.find(status => byStatus.get(status)?.length) ?? 'Inbox')
  const agenda = view === 'Agenda' ? visible.map(record => ({
    record, display: displayOccurrence(record, today, shiftDay(today, 31)),
  })).sort((a, b) => (localDay(a.display) || a.record.due).localeCompare(localDay(b.display) || b.record.due)
    || compareCards(a.record, b.record)) : []
  const missed = isHuman ? records.filter((record) => isMissedPlanningGoal(record, today))
    .sort((a, b) => (a.goalDate ?? '').localeCompare(b.goalDate ?? '') || a.title.localeCompare(b.title)) : []
  const confirmation = message + (hidden ? showingSaved ? ' Shown outside the current filters.' : ' Hidden by your filters.' : '')
  const visibleSources = sourceItems.filter((source) => filter === 'All' || source.kind === filter)
  const sourceTitles = new Map<string, string>((isHuman ? snapshot.humanNotes : snapshot.machineNotes ?? [])
    .filter(note => /\.md$/i.test(note.path) && (isHuman || note.path.startsWith('01 Machine/Projects/')))
    .map(note => [note.path, note.title]))
  for (const source of sourceItems) {
    // Multiple checklist items can share one note path. Link to the note, not a specific checkbox.
    if (source.kind !== 'Task') sourceTitles.set(source.path, source.title)
    else if (!sourceTitles.has(source.path)) sourceTitles.set(source.path, source.path.split('/').at(-1)?.replace(/\.md$/i, '') || source.path)
  }
  const busy = operation !== null || !!blocked

  useEffect(() => {
    let active = true
    void window.vault.archivedPlanning(workspace, vaultId).then(cards => {
      if (!active) return
      setRemoved(cards)
      setArchiveError(false)
    }, () => { if (active) setArchiveError(true) })
    return () => { active = false }
  }, [workspace, vaultId, scannedAt])

  const organizing = view === 'List' || view === 'Timeline' || view === 'Review'
  useEffect(() => {
    if (!organizing) return
    let active = true
    void window.vault.batchHistory(workspace, vaultId).then(rows => {
      if (active) { setHistory(rows); setHistoryFailed(false) }
    }, () => { if (active) { setHistory([]); setHistoryFailed(true) } })
    return () => { active = false }
  }, [organizing, workspace, vaultId, scannedAt])

  useEffect(() => {
    if (transient) return
    try {
      localStorage.setItem(savedViewKey, JSON.stringify({ view, preset }))
      localStorage.setItem(`${savedViewKey}:filters`, laneFilters)
    } catch {
      // The views still work for this session if local preference storage is unavailable.
    }
  }, [transient, preset, view, savedViewKey, laneFilters])

  useLayoutEffect(() => {
    // Resolve the saved card in the committed lane, once the controls are enabled.
    if (!cardFocus || (document.activeElement !== cardFocus.trigger && document.activeElement !== document.body)) return
    if (cardFocus.target === 'retry') {
      cardFocus.trigger.focus()
      return
    }
    const field = cardFocus.target === 'status' ? statusFields.current.get(cardFocus.id) :
      calendarRoot.current?.querySelector<HTMLButtonElement>(`[data-planner-item="${CSS.escape(cardFocus.id)}"] .planner-card-title button`)
    const target = field?.getClientRects().length ? field : revealButton.current ?? addButton.current
    target?.focus()
    if (cardFocus.target === 'title') target?.scrollIntoView({ block: 'nearest' })
  }, [cardFocus])

  const drag = usePlannerDrag({ disabled: !!(blocked || editor || removing), writeLock, move })
  const { stopDrag } = drag

  function startWrite(next: Operation) {
    if (blocked || writeLock.current) return false
    stopDrag()
    writeLock.current = true
    setOperation(next)
    setBoardError(null)
    return true
  }

  function clearReceipt() {
    setReceipt(undefined)
    setMessage('')
    setReveal(undefined)
  }

  function finishWrite() {
    writeLock.current = false
    setOperation(null)
  }

  async function bulk(action: () => Promise<unknown>) {
    if (!startWrite({ kind: 'save' })) throw new Error('Another change is in progress.')
    try { await action(); clearReceipt() } finally { finishWrite() }
  }

  function applyFilters(next: CardFilters) {
    stopDrag()
    setQuery(next.query)
    setFilter(next.filter)
    setProjectFilter(next.projectFilter)
    setQuick(next.quick)
    setTopicFilters(next.topicFilters)
    setSavedView(current => ({ ...current, preset: next.preset }))
    setSourceLimit(sourcePageSize)
  }

  function returnDialogFocus(event: Event) {
    event.preventDefault()
    const saved = savedScheduleId.current
    savedScheduleId.current = undefined
    if (saved) {
      const buttons = calendarRoot.current?.querySelectorAll<HTMLButtonElement>('[data-schedule-id]')
      const card = Array.from(buttons ?? []).find(button => button.dataset.scheduleId === saved && button.getClientRects().length)
      if (card) {
        card.focus()
        return
      }
    }
    const trigger = dialogTrigger.current
    const target = trigger?.isConnected && trigger.getClientRects().length ? trigger : addButton.current
    target?.focus()
  }

  function draftFor(status: PlanningStatus, source?: PlanningSource) {
    const kind = source?.kind ?? (filter === 'All' ? 'Task' : filter)
    const draft = makeDraft(kind, status, source)
    if (projectFilter && projects.has(projectFilter)) draft.linkedProject = projectFilter
    if (calendar) draft.scheduledDay = selected
    if (isHuman && preset === 'Today') draft.goalDate = today
    if (isHuman && preset !== 'All cards' && preset !== 'Today') draft.horizon = preset
    return draft
  }

  function createCard(trigger: HTMLElement, status: PlanningStatus = 'Inbox', source?: PlanningSource) {
    stopDrag()
    dialogTrigger.current = trigger
    openEditor({ draft: draftFor(status, source), imported: source !== undefined })
  }

  function focusCard(id: string, trigger = document.activeElement) {
    setCardFocus({ target: 'title', id, trigger })
  }

  function confirmCard(card: PlanningRecord, message: string, undo?: PlanningRecord) {
    setLaneChoice({ status: card.status, filters: laneFilters })
    if (receipt?.card.id !== card.id) setReveal(undefined)
    setReceipt({ card, undo })
    setMessage(message)
  }

  async function quickSave(draft: PlanningDraft) {
    const trigger = document.activeElement
    if (!startWrite({ kind: 'save' })) throw new Error('Another change is in progress.')
    try {
      const saved = await onSave(draft)
      confirmCard(saved, `Added “${saved.title}” to ${saved.status}.`)
      focusCard(saved.id, trigger)
    } catch (error) {
      throw new Error(errorMessage('Could not save this card', error), { cause: error })
    } finally { finishWrite() }
  }

  function editCard(record: PlanningRecord, trigger: HTMLElement, focus?: EditField, change?: ScheduleChange) {
    if (blocked || writeLock.current) return
    stopDrag()
    dialogTrigger.current = trigger
    openEditor({ draft: { ...toDraft(record), ...change }, previous: record, imported: false, focus })
  }

  function askRemove(record: PlanningRecord, trigger: HTMLElement) {
    stopDrag()
    dialogTrigger.current = trigger
    setRemoveError('')
    setRemoving(record)
  }

  async function save(draft: PlanningDraft, previous?: PlanningRecord) {
    if (!startWrite({ kind: 'save' })) return
    setEditorError('')
    try {
      const saved = await onSave(draft, previous)
      if (calendar) {
        if (draft.scheduledDay) selectDay(displayScheduleDay(draft.scheduledDay, draft.scheduledTime, draft.timeZone, zone))
        savedScheduleId.current = saved.id
      }
      closeEditor()
      confirmCard(saved, `${previous ? 'Saved' : 'Added'} “${saved.title}” · ${saved.status}.`)
    } catch (error) {
      setEditorError(errorMessage('Could not save this card', error))
    } finally {
      finishWrite()
    }
  }

  async function move(record: PlanningRecord, status: PlanningStatus, trigger?: HTMLElement) {
    if (status === record.status || !startWrite({ kind: 'move', id: record.id })) return
    try {
      const saved = await onSave({ ...toDraft(record), status }, record)
      if (trigger) setCardFocus({ target: 'status', id: record.id, trigger })
      confirmCard(saved, `Moved “${record.title}” to ${status}.`, record)
    } catch (error) {
      setBoardError({ kind: 'move', id: record.id, text: errorMessage(`Could not move “${record.title}”`, error) })
      if (trigger) setCardFocus({ target: 'retry', trigger })
    } finally {
      finishWrite()
    }
  }

  async function toggleStep(record: PlanningRecord, index: number, trigger: HTMLInputElement) {
    const details = record.planningDetails
    if (!details?.checklist?.[index] || !startWrite({ kind: 'save', id: record.id })) return
    const checklist = details.checklist.map((step, i) => i === index ? { ...step, done: !step.done } : step)
    try {
      const saved = await onSave({ ...toDraft(record), planningDetails: { ...details, checklist } }, record)
      confirmCard(saved, `Saved “${record.title}” · ${checklist.filter(item => item.done).length}/${checklist.length} steps.`)
    } catch (error) {
      setBoardError({ kind: 'move', id: record.id, text: errorMessage('Could not update this step', error) })
    } finally {
      finishWrite()
      if (document.activeElement === document.body) trigger.focus()
    }
  }

  async function undoMove(saved: PlanningRecord, original: PlanningRecord) {
    const trigger = document.activeElement
    if (!startWrite({ kind: 'move', id: saved.id })) return
    try {
      const restored = await onSave(toDraft(original), saved)
      confirmCard(restored, `Returned “${restored.title}” to ${restored.status}.`)
      focusCard(restored.id, trigger)
    } catch (error) {
      setBoardError({ kind: 'move', id: saved.id, text: errorMessage('Could not undo this move', error) })
    } finally { finishWrite() }
  }

  async function remove() {
    if (!removing || !startWrite({ kind: 'remove', id: removing.id })) return
    setRemoveError('')
    try {
      await onRemove(removing)
      setRemoving(null)
      clearReceipt()
      setMessage(`Removed “${removing.title}”. You can restore it from Recently removed, even after restarting.`)
    } catch (error) {
      setRemoveError(errorMessage('Could not remove this card', error))
    } finally {
      finishWrite()
    }
  }

  async function restore(record: ArchivedCard, trigger: HTMLElement) {
    if (!startWrite({ kind: 'restore', id: record.id })) return
    try {
      const restored = await onRestore(record.archiveId)
      const card = restored.planning[workspace].find(item => item.id === record.id)
      if (card) confirmCard(card, `Restored “${record.title}” with its original links and status.`)
      setRemoved((current) => current.filter((item) => item.archiveId !== record.archiveId))
      setCardFocus({ target: 'status', id: record.id, trigger })
    } catch (error) {
      setBoardError({ kind: 'restore', id: record.id, text: errorMessage(`Could not restore “${record.title}”`, error) })
    } finally {
      finishWrite()
    }
  }

  return (
    <section className="personal-planner" data-workspace={workspace} aria-labelledby={headingId}>
      {blocked && <PlannerError>{blocked}</PlannerError>}
      {capturePath && <Button variant="ghost" onClick={() => onReadNote(capturePath, captureFragment)}>Back to source note</Button>}
      <div className="planner-heading">
        <h2 className="sr-only" id={headingId}>Planning {view.toLowerCase()}</h2>
        <ViewSwitch label="Planner view" options={plannerViews} value={view}
          onChange={option => { stopDrag(); setSavedView(current => ({ ...current, view: option })) }} />
        <SearchField controlSize="lg" aria-label="Find a card" placeholder="Find a card" value={query} maxLength={512}
          onChange={event => setQuery(event.currentTarget.value)} />
        <Button ref={addButton} data-planner-new="" aria-keyshortcuts="Meta+N Control+N" title="New card (⌘N)"
          variant="primary" size="lg" disabled={busy} onClick={(event) => createCard(event.currentTarget)}>
          <Plus aria-hidden="true" /> New card
        </Button>
      </div>

      <div className="planner-feedback">
        <p className={message && !receipt ? 'planner-message' : 'sr-only'} role="status" aria-atomic="true">
          {savedCard ? confirmation : !receipt && message}
        </p>
        {savedCard && <MarkdownReceipt kind="card" path={savedCard.path} message={confirmation}
          onOpen={onOpenSource} onDismiss={() => { clearReceipt(); focusCard(savedCard.id) }}>
          {(hidden || view !== 'Board') && <Button ref={revealButton} disabled={busy} onClick={() => {
            if (showingSaved) {
              setReveal(undefined)
              return
            }
            setReveal(laneFilters)
            setSavedView(current => ({ ...current, view: 'Board' }))
            setLaneChoice({ status: savedCard.status, filters: laneFilters })
            focusCard(savedCard.id)
          }}>{showingSaved ? 'Hide again' : 'Show saved card'}</Button>}
          {receipt?.undo && <Button aria-disabled={busy || undefined} onClick={() => { if (!busy && receipt.undo) void undoMove(savedCard, receipt.undo) }}>
            <Undo2 />Undo move
          </Button>}
        </MarkdownReceipt>}
        {boardError?.kind === 'move' && <PlannerError>{boardError.text}</PlannerError>}
      </div>

      <div className="planner-options">
      <ProjectPlannerSelector snapshot={snapshot} workspace={workspace} onProject={onProject} />
      <details className="planner-context">
        <summary>Filters · {filterCopy[filter].label}{isHuman && ` · ${preset}`}{topicFilters.map(tag => ` · ${tag}`)}
          {quick !== 'Any schedule' && ` · ${quick}`}
          {projectFilter && ` · ${projectFilter === 'unlinked' ? 'No project' : projectFilter.split('/').at(-1)}`}</summary>
        <FilterManager storageKey={`${savedViewKey}:named`} current={currentFilters} apply={applyFilters} />
        <label className="planner-field">Filter by project
          <NativeSelect controlSize="lg" value={projectFilter} onChange={event => setProjectFilter(event.target.value)}>
            <option value="">All projects</option>
            <option value="unlinked">No project</option>
            {[...new Set([...projects.keys(), ...linked, projectFilter])].filter(path => path && path !== 'unlinked').map(path =>
              <option key={path} value={path}>{projects.get(path) ?? `${path.split('/').at(-1)} (unavailable)`}</option>)}
          </NativeSelect>
        </label>
        <FilterGroup label="Filter planning cards by type" options={filters} value={filter}
          format={kind => filterCopy[kind].label}
          onChange={kind => { stopDrag(); setFilter(kind); setSourceLimit(sourcePageSize) }} />
      {isHuman && (
        <>
          <div className="planner-saved-views">
            <FilterGroup label="Saved planner views" options={planningPresets} value={preset}
              onChange={option => { stopDrag(); setSavedView(current => ({ ...current, preset: option })) }} />
            {(suggestions.length > 0 || topicFilters.length > 0) && (
              <div className="planner-topic-filter" role="group" aria-label="Topic filters (matches all selected topics)">
                <label className="planner-field">
                  Topic tags
                  <NativeSelect controlSize="lg" ref={topicFilterInput} value=""
                    onChange={(event) => {
                      const tag = event.target.value
                      if (tag) { stopDrag(); setTopicFilters((current) => [...current, tag]) }
                    }}>
                    <option value="">Add topic filter</option>
                    {suggestions.filter((tag) => !hasTopicFilter(tag)).map((tag) => <option key={tag}>{tag}</option>)}
                  </NativeSelect>
                </label>
                {topicFilters.map((tag) => <Button key={tag} variant="outline" className="planner-chip" aria-label={`Remove ${tag} topic filter`}
                  onClick={() => { stopDrag(); setTopicFilters((current) => current.filter((item) => item !== tag)); topicFilterInput.current?.focus() }}>
                  {tag}<X aria-hidden="true" />
                </Button>)}
                {topicFilters.length > 1 && <Button variant="ghost" className="planner-chip"
                  onClick={() => { stopDrag(); setTopicFilters([]); topicFilterInput.current?.focus() }}>Clear topics</Button>}
              </div>
            )}
          </div>
        </>
      )}
      </details>
      {view === 'Board' && !!records.length && <span className="board-move-help">
        Drag by the grip or choose a status and press Move.
      </span>}
      <span className="planner-total" role="status">{visible.length !== records.length && `${visible.length} of ${records.length} · `}{visible.length - done} open · {done} done</span>
      {visible.length !== records.length && <Button variant="ghost" onClick={() => applyFilters(readFilters())}>Clear filters</Button>}
      </div>
          {missed.length > 0 && (
            <details className="planner-surface planner-missed">
              <summary>Goals to reschedule · {missed.length}</summary>
              <p>These goals weren’t finished on their planned day. Their goal dates and deadlines haven’t changed.</p>
              <ul className="planner-recovery-list">
                {missed.map((record) => record.goalDate && (
                  <li key={record.id}>
                    <span><strong>{record.title}</strong> · <time dateTime={record.goalDate}>{displayDate(record.goalDate)}</time></span>
                    <Button variant="outline" aria-label={`Reschedule ${record.title}`} disabled={busy}
                      onClick={(event) => editCard(record, event.currentTarget, 'goalDate')}>Reschedule</Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        <div className="planner-filter-content" ref={calendarRoot}>
          {organizing ? (
            <Suspense fallback={<p role="status" data-opening="">Opening {view}…</p>}>
              {historyFailed && <PlannerError>Could not load batch history. Refresh before undoing changes.</PlannerError>}
              <PlannerOrganizer view={view} records={records} visible={visible} today={today} preferenceKey={savedViewKey}
                busy={busy} history={history} onEdit={editCard}
                onBatch={(items, change) => bulk(() => onBatch(items, change))}
                onUndo={(id, revision) => bulk(() => onUndo(id, revision))} />
            </Suspense>
          ) : calendar ? (
            <PlannerSchedule view={view} records={visible} selected={selected} zone={zone} today={today}
              busy={busy} preferenceKey={savedViewKey} onSelect={selectDay}
              onEdit={(record, trigger, change) => editCard(record, trigger, 'schedule', change)} />
          ) : view === 'Board' ? (
            <PlannerBoard headingId={headingId} records={records} byStatus={byStatus} laneSettings={laneSettings}
              laneDrafts={laneDrafts} changeLaneDraft={changeLaneDraft}
              compactLane={compactLane} onSelectLane={status => setLaneChoice({ status, filters: laneFilters })}
              busy={busy} workspace={workspace} draftFor={draftFor} onQuickSave={quickSave} drag={drag}
              onDetails={(draft, trigger) => {
                stopDrag()
                dialogTrigger.current = trigger
                openEditor({ draft, imported: false })
                editorState.setDirty(!!draft.title)
              }} renderCard={record => (
                <PlannerCard key={record.id} record={record} today={today} sourceTitle={sourceTitles.get(record.source)}
                  busy={busy} moving={operation?.kind === 'move' && operation.id === record.id}
                  onEdit={(trigger, field) => editCard(record, trigger, field)} onRemove={(trigger) => askRemove(record, trigger)}
                  onReadNote={onReadNote} onOpenSource={onOpenSource} onMove={(next, trigger) => { void move(record, next, trigger) }}
                  onStep={(index, trigger) => { void toggleStep(record, index, trigger) }}
                  dragging={drag.draggingId === record.id} onDragStart={(event) => drag.startDrag(event, record)}
                  sourceTags={isHuman ? tagsFor(record.source) : undefined}
                  registerStatus={(element) => {
                    if (element) statusFields.current.set(record.id, element)
                    else statusFields.current.delete(record.id)
                  }}
                />
              )} />
          ) : agenda.length ? (
            <div className="planner-agenda">
              {agendaGroups.map((group) => {
                const cards = agenda.filter(({ display }) => agendaGroup(display, today) === group)
                const groupId = `${headingId}-${group.replaceAll(' ', '-')}`
                return cards.length > 0 && (
                  <section key={group} className="planner-surface planner-agenda-group" aria-labelledby={groupId} data-timing={group}>
                    <h3 id={groupId}>{group}</h3>
                    <ul className="planner-agenda-list">
                      {cards.map(({ record, display }) => (
                        <li key={record.id} data-planner-item={record.id}>
                          <span>
                            {record.recurrence && record.status !== 'Done' && !display.scheduledDay &&
                              <>No open repeat in the next 32 days<br /></>}
                            {(display.scheduledDay || display.estimateMinutes) && <><ScheduleLabel record={display} /><br /></>}
                            {record.due ? <>Due <time dateTime={record.due}>{displayDate(record.due)}</time></> : 'No deadline'}
                          </span>
                          <h4 className="planner-card-title">
                            <Button variant="ghost" aria-label={`Edit ${record.title}`} disabled={busy} onClick={(event) => editCard(record, event.currentTarget)}>
                              <span>{record.title}</span><Pencil aria-hidden="true" />
                            </Button>
                          </h4>
                          <span className="planner-agenda-meta">
                            <Badge variant="context">{record.kind}</Badge>
                            {record.linkedProject && <span>Project · {record.linkedProject.split('/').at(-1)}</span>}
                            <span className={isHuman ? 'planner-status-chip' : undefined} data-status={record.status}>{record.status}</span>
                          </span>
                          {isHuman && <PlanningProperties record={record} today={today} sourceTags={tagsFor(record.source)} busy={busy}
                            onEdit={(trigger, field) => editCard(record, trigger, field)} />}
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          ) : <EmptyState className="planner-empty">No cards match these filters.</EmptyState>}
        </div>

      {view === 'Board' && laneSettings.controls}
      <Portfolio records={records} today={today} onEdit={editCard} busy={busy} />
      {visible.some(card => card.recurrence) && <SeriesQueue records={visible} today={today} busy={busy}
        onSave={(draft, previous) => bulk(() => onSave(draft, previous))} />}
      {archiveError && !blocked && <PlannerError>Recently removed could not be read. Refresh the vault to try again.</PlannerError>}
      {!archiveError && removed.length > 0 && (
        <section className="planner-surface planner-recovery" aria-labelledby={`${headingId}-recovery`}>
          <h3 id={`${headingId}-recovery`}><Archive aria-hidden="true" /> Recently removed</h3>
          <p>Restore the original card from the Machine archive. An existing card will never be replaced.</p>
          {boardError?.kind === 'restore' && <PlannerError>{boardError.text}</PlannerError>}
          <ul className="planner-recovery-list">
            {removed.map((record) => (
              <li key={record.archiveId}>
                <span>{record.title}</span>
                {record.unavailable ? <span>Check the downloaded archive and active card. If the copies differ, back up both and resolve the conflict in Obsidian before refreshing.</span>
                  : <Button variant="outline" aria-disabled={busy || undefined} aria-label={`Restore ${record.title}`}
                  onClick={event => { void restore(record, event.currentTarget) }}>
                  {operation?.kind === 'restore' && operation.id === record.id ? 'Restoring…' : 'Restore'}
                </Button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {isHuman && sourceItems.length > 0 && <section className="planner-surface planner-sources" aria-labelledby={sourcesId}>
        <div className="planner-source-heading">
          <div>
            <h3 id={sourcesId}><FileText aria-hidden="true" /> Obsidian sources</h3>
            <p>These notes are read-only here. Import creates a separate planning card linked to the original.</p>
          </div>
          <span className="planner-count mono">{visibleSources.length} {visibleSources.length === 1 ? 'note' : 'notes'}</span>
        </div>
        {visibleSources.length > 0 ? (
          <ul className="planner-source-list">
            {visibleSources.slice(0, sourceLimit).map((source, index) => (
              <li key={`${source.path}:${source.kind}:${index}`}>
                <div className="planner-source-copy">
                  <Badge variant="context">{source.kind}</Badge>
                  <strong>{source.title}</strong>
                  {source.detail && source.detail !== source.title && <p>{source.detail}</p>}
                  <span className="planner-source-path mono">{source.path}</span>
                </div>
                <div className="planner-actions">
                  <Button variant="ghost" aria-label={`Open ${source.title} in Obsidian`} onClick={() => onOpenSource(source.path)}>
                    Open <ArrowUpRight aria-hidden="true" />
                  </Button>
                  <Button variant="outline" disabled={busy} aria-label={`Import ${source.title} as a new card`}
                    onClick={(event) => createCard(event.currentTarget, 'Inbox', source)}
                  ><Plus aria-hidden="true" /> Import</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState className="planner-empty">{filter === 'All' ? 'No planning sources were found in this workspace.' : 'No Obsidian sources match this type.'}</EmptyState>}
        {visibleSources.length > sourcePageSize && (
          <Button variant="outline" aria-disabled={visibleSources.length <= sourceLimit || undefined}
            onClick={() => setSourceLimit((current) => Math.min(current + sourcePageSize, visibleSources.length))}
          >{visibleSources.length > sourceLimit ? `Show more (${visibleSources.length - sourceLimit} left)` : 'All sources shown'}</Button>
        )}
      </section>}

      <PlannerEditor state={editorState} records={records} options={{ projects, sourceTitles, suggestions, tagsFor }}
        today={today} zone={zone} isHuman={isHuman} blocked={blocked} operation={operation} writeLock={writeLock}
        onSave={save} onOpenSource={onOpenSource} returnDialogFocus={returnDialogFocus} />

      <AlertDialog.Root open={removing !== null} onOpenChange={(open) => { if (!open && !writeLock.current) setRemoving(null) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="planner-overlay" />
          <AlertDialog.Content className="planner-dialog" onCloseAutoFocus={returnDialogFocus}>
            <AlertDialog.Title>Remove planning card?</AlertDialog.Title>
            <AlertDialog.Description className="planner-dialog-description">
              “{removing?.title}” will leave the board. Linked notes stay unchanged. You can restore the card later from Recently removed.
            </AlertDialog.Description>
            {removeError && <PlannerError>{removeError}</PlannerError>}
            <div className="planner-actions planner-dialog-actions">
              {blocked && <PlannerError>{blocked}</PlannerError>}
              <AlertDialog.Cancel asChild><Button variant="outline" disabled={!!operation}>Cancel</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button variant="destructive" aria-disabled={busy || undefined} onClick={(event) => {
                  event.preventDefault()
                  void remove()
                }}>{operation?.kind === 'remove' ? 'Removing…' : 'Remove card'}</Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </section>
  )
}
