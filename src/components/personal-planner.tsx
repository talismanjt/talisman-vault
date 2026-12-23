import {
  Archive, ArrowRight, ArrowUpRight, CalendarDays, CheckCircle2, CircleAlert, Clock3,
  FileText, Flag, GripVertical, Inbox, Link2, ListChecks, Pencil, Plus, RotateCcw, Tag, Trash2, X,
} from 'lucide-react'
import { AlertDialog, Dialog } from 'radix-ui'
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import {
  cleanPlanningTag, isMissedPlanningGoal, matchesPlanningPreset, matchesPlanningTopics, maxPlanningTags,
  planningHorizons, planningKinds, planningPresets, planningStatuses, planningTagKey, uniquePlanningTags,
  type ArchivedCard, type PlanningDraft, type PlanningKind, type PlanningPreset, type PlanningRecord,
  type PlanningSource, type PlanningSourceTags, type VaultSnapshot, type PlanningBatchReceipt, type PlanningBatchItem, type PlanningBatchChange,
} from '../../shared/contracts'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { ProjectPlannerSelector } from './project-planner-selector'
import './personal-planner.css'
import { displayScheduleDay, resolveWallTime, shiftDay } from '../../shared/scheduling'
import { durationLabel, PlannerSchedule, type ScheduleChange } from './planner/schedule'
import { FilterManager, readFilters, matchQuick, type CardFilters } from './planner/filters'
import { CardDetails } from './planner/card-details'
import { Portfolio, useLanePreferences } from './planner/portfolio'
import { usePlannerPosition } from './planner/position'
import { displayOccurrence, localDay } from './today/records'
import { SeriesEditor, SeriesQueue } from './planner/series'

const PlannerOrganizer = lazy(() => import('./planner/organizer').then(m => ({ default: m.PlannerOrganizer })))

type PlanningStatus = PlanningDraft['status']
type Filter = 'All' | PlanningKind
const plannerViews = ['Board', 'List', 'Agenda', 'Week', 'Month', 'Timeline', 'Review'] as const
type PlannerView = typeof plannerViews[number]
type EditField = 'horizon' | 'goalDate' | 'topics' | 'schedule'
const zones = Intl.supportedValuesOf('timeZone')

interface PersonalPlannerProps {
  onBatch: (items: PlanningBatchItem[], change: PlanningBatchChange) => Promise<void>
  onUndo: (batchId: string, revision: string) => Promise<void>
  openCardId?: string
  quickAdd?: boolean
  capturePath: string
  captureFragment: string
  onReadNote: (path: string, fragment?: string) => void
  snapshot: VaultSnapshot
  onRestore: (archiveId: string) => Promise<VaultSnapshot>
  records: PlanningRecord[]
  sourceItems: PlanningSource[]
  sourceTagsByPath?: PlanningSourceTags
  topicSuggestions?: readonly string[]
  initialPreset?: PlanningPreset
  onSave: (input: PlanningDraft, previous?: PlanningRecord) => Promise<void>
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

const lanes = {
  Inbox: { icon: Inbox, description: 'Captured, not sorted yet.' },
  Planned: { icon: CalendarDays, description: 'Decided, not started.' },
  Active: { icon: ListChecks, description: 'Getting attention now.' },
  Waiting: { icon: Clock3, description: 'On hold or waiting on something.' },
  Done: { icon: CheckCircle2, description: 'Finished or resolved.' },
} satisfies Record<PlanningStatus, { icon: typeof Inbox; description: string }>

const priorities = ['Low', 'Medium', 'High'] as const
const priorityOrder: Record<PlanningDraft['priority'], number> = { High: 0, Medium: 1, Low: 2, '': 3 }
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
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

function ScheduleLabel({ record }: { record: PlanningRecord }) {
  return <>
    {record.scheduledDay && <>Scheduled <time dateTime={record.scheduledDay}>{displayDate(record.scheduledDay)}</time>
      {record.scheduledTime && ` · ${record.scheduledTime} ${record.timeZone}`}</>}
    {record.estimateMinutes && `${record.scheduledDay ? ' · ' : ''}${durationLabel(record.estimateMinutes)}`}
  </>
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

function displayDate(value: string) {
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? value : dateFormat.format(parsed)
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

function dueGroup(due: string, today: string) {
  return due < today ? 'Overdue' : due === today ? 'Due today' : 'Upcoming'
}

function errorMessage(action: string, error: unknown) {
  const detail = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return `${action}.${detail ? ` ${detail}` : ' Please try again.'}`
}

function compareCards(a: PlanningRecord, b: PlanningRecord) {
  return Number(!a.due) - Number(!b.due) || a.due.localeCompare(b.due)
    || priorityOrder[a.priority] - priorityOrder[b.priority] || a.title.localeCompare(b.title)
}

function StatusOptions() {
  return planningStatuses.map((status) => <option key={status}>{status}</option>)
}

function PlannerError({ children, id }: { children: string; id?: string }) {
  return <p id={id} className="planner-error" role="alert"><CircleAlert size={16} aria-hidden="true" /> {children}</p>
}

function PlanningProperties({ record, today, sourceTags, busy, onEdit }: {
  record: PlanningRecord
  today: string
  sourceTags: readonly string[]
  busy: boolean
  onEdit: (trigger: HTMLElement, field: EditField) => void
}) {
  const cardTags = record.topicTags ?? noTags
  const inherited = uniquePlanningTags(sourceTags).filter((tag) =>
    !cardTags.some((own) => planningTagKey(own) === planningTagKey(tag)))
  if (!record.horizon && !record.goalDate && !cardTags.length && !inherited.length) return null
  const missed = isMissedPlanningGoal(record, today)
  return (
    <div className="planner-property-chips">
      {record.horizon && <Button type="button" variant="outline" className="planner-chip" data-property={record.horizon}
        aria-label={`Edit goal horizon for ${record.title}: ${record.horizon}`} disabled={busy}
        onClick={(event) => onEdit(event.currentTarget, 'horizon')}>{record.horizon}</Button>}
      {record.goalDate && <Button type="button" variant="outline" className="planner-chip" data-property={missed ? 'missed' : 'goal'}
        aria-label={`Edit goal date for ${record.title}: ${displayDate(record.goalDate)}`} disabled={busy}
        onClick={(event) => onEdit(event.currentTarget, 'goalDate')}>
        <CalendarDays aria-hidden="true" />
        {record.goalDate === today ? 'Today’s goal' : `Goal · ${displayDate(record.goalDate)}`}
      </Button>}
      {cardTags.map((tag) => <Button key={tag} type="button" variant="outline" className="planner-chip" data-property="topics"
        aria-label={`Edit topic tags for ${record.title}: ${tag}`} disabled={busy}
        onClick={(event) => onEdit(event.currentTarget, 'topics')}>
        <Tag aria-hidden="true" /> {tag}
      </Button>)}
      {inherited.map((tag) => <span key={tag} className="planner-chip planner-source-chip" title="From the linked Obsidian note">
        <Link2 aria-hidden="true" /> <span className="sr-only">Source topic: </span>{tag}
      </span>)}
    </div>
  )
}

interface PlannerCardProps {
  onReadNote: (path: string, fragment?: string) => void
  record: PlanningRecord
  sourceTitle?: string
  today: string
  busy: boolean
  moving: boolean
  error?: string
  onEdit: (trigger: HTMLElement, field?: EditField) => void
  onRemove: (trigger: HTMLElement) => void
  onOpenSource: (path: string) => void
  onMove: (status: PlanningStatus, trigger: HTMLElement) => void
  registerStatus: (element: HTMLSelectElement | null) => void
  dragging: boolean
  onDragStart: (event: PointerEvent<HTMLSpanElement>) => void
  sourceTags?: readonly string[]
}

function PlannerCard({ record, sourceTitle, today, busy, moving, error, onEdit, onRemove, onOpenSource, onMove, registerStatus, dragging, onDragStart, sourceTags, onReadNote }: PlannerCardProps) {
  const [choice, setChoice] = useState({ revision: record.revision, value: record.status })
  const targetStatus = choice.revision === record.revision ? choice.value : record.status
  const timing = record.due && record.status !== 'Done' ? dueGroup(record.due, today) : undefined

  function move(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || targetStatus === record.status) return
    const trigger = (event.nativeEvent as SubmitEvent).submitter
    onMove(targetStatus, trigger ?? event.currentTarget)
  }

  return (
    <li className="planner-card" data-planner-item={record.id} data-dragging={dragging || undefined}>
      <div className="planner-card-head">
        <span className="planner-drag-handle" aria-hidden="true" data-busy={busy || undefined}
          title={busy ? undefined : 'Drag to another status lane'} onPointerDown={onDragStart}>
          <GripVertical />
        </span>
        <span className="planner-kind">{record.kind}</span>
        <Button variant="ghost" size="icon" className="planner-complete" disabled={busy}
          aria-label={`${record.status === 'Done' ? 'Reopen' : 'Complete'} ${record.title}`}
          title={record.status === 'Done' ? 'Reopen in Active' : 'Complete'}
          onClick={event => onMove(record.status === 'Done' ? 'Active' : 'Done', event.currentTarget)}>
          {record.status === 'Done' ? <RotateCcw /> : <CheckCircle2 />}
        </Button>
        <Button
          variant="ghost" size="icon" className="planner-delete" aria-label={`Remove ${record.title}`}
          disabled={busy} onClick={(event) => onRemove(event.currentTarget)}
        ><Trash2 aria-hidden="true" /></Button>
      </div>
      <h4 className="planner-card-title">
        <Button variant="ghost" aria-label={`Edit ${record.title}`} disabled={busy} onClick={(event) => onEdit(event.currentTarget)}>
          <span>{record.title}</span><Pencil aria-hidden="true" />
        </Button>
      </h4>
      <form className="planner-card-status" aria-label={`Change status for ${record.title}`} onSubmit={move}>
        <select
          ref={registerStatus} className="planner-select" aria-label={`Status for ${record.title}`} data-status={targetStatus}
          value={targetStatus} disabled={busy && !moving}
          aria-disabled={moving || undefined}
          onChange={(event) => {
            if (!busy) setChoice({ revision: record.revision, value: event.target.value as PlanningStatus })
          }}
        ><StatusOptions /></select>
        <Button
          type="submit" size="icon" variant="outline" title="Move card" aria-label={`Move ${record.title}`}
          disabled={!moving && (busy || targetStatus === record.status)} aria-disabled={moving || undefined}
        ><ArrowRight aria-hidden="true" /></Button>
      </form>
      {record.body && <p className="planner-card-preview">{record.body}</p>}
      {record.recurrence && <p className="planner-card-spec">Repeating · Done ends the series</p>}
      {record.planningDetails?.milestone && <p className="planner-card-spec">Milestone</p>}
      {record.planningDetails?.nextAction && <p className="planner-card-spec">Next · {record.planningDetails.nextAction}</p>}
      {record.planningDetails?.blocker && <p className="planner-card-spec">Blocked · {record.planningDetails.blocker}</p>}
      {!!record.planningDetails?.checklist?.length && <p className="planner-card-spec">
        Steps · {record.planningDetails.checklist.filter(step => step.done).length}/{record.planningDetails.checklist.length}</p>}
      {record.linkedProject && <p className="planner-card-spec">Project · {record.linkedProject.split('/').at(-1)}</p>}
      {(record.scheduledDay || record.estimateMinutes) && <p className="planner-card-spec"><span><ScheduleLabel record={record} /></span></p>}
      {(record.due || record.priority) && (
        <div className="planner-card-meta">
          {record.due && (
            <span className="planner-card-spec" data-timing={timing}>
              <CalendarDays size={13} aria-hidden="true" />
              <span>{timing === 'Overdue' ? 'Overdue · ' : timing === 'Due today' ? 'Due today · ' : 'Due '}<time dateTime={record.due}>{displayDate(record.due)}</time></span>
            </span>
          )}
          {record.priority && (
            <span className="planner-card-spec" data-priority={record.priority}>
              <Flag size={13} aria-hidden="true" /> {record.priority} priority
            </span>
          )}
        </div>
      )}
      {sourceTags && <PlanningProperties record={record} today={today} sourceTags={sourceTags} busy={busy} onEdit={onEdit} />}
      {sourceTitle && <Button variant="outline" onClick={() => onReadNote(record.source, record.sourceFragment)}>
        Read source{record.sourceFragment && ` · ${record.sourceFragment}`}
      </Button>}
      {record.source && (
        <Button
          variant="ghost" className="planner-linked" title={record.source}
          aria-label={`${sourceTitle || 'Open linked note'} — open in Obsidian`} onClick={() => onOpenSource(record.source)}
        ><Link2 aria-hidden="true" /><span>{sourceTitle || 'Open linked note'}</span><ArrowUpRight aria-hidden="true" /></Button>
      )}
      {error && <PlannerError>{error}</PlannerError>}
    </li>
  )
}

type Editor = { draft: PlanningDraft; previous?: PlanningRecord; imported: boolean; focus?: EditField }
type Operation = { kind: 'save' | 'remove' | 'restore' | 'move'; id?: string }
type CardDrag = { pointerId: number; handle: HTMLSpanElement; record: PlanningRecord; trigger?: HTMLElement }

function dragLane(event: PointerEvent<HTMLDivElement>) {
  // Pointer capture keeps events on the handle; hit-test the position, not event.target.
  const lane = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.planner-lane')
  if (lane?.parentElement !== event.currentTarget) return null
  return planningStatuses.find((status) => status === lane.dataset.status) ?? null
}

export function PersonalPlanner(props: PersonalPlannerProps) {
  return <PlannerWorkspace key={props.workspace} {...props} />
}

function PlannerWorkspace({
  records, sourceItems, sourceTagsByPath = emptySourceTags, topicSuggestions = noTags, initialPreset,
  onSave, onRemove, onRestore, onOpenSource, workspace, snapshot, capturePath, captureFragment, onReadNote, openCardId, onBatch, onUndo, quickAdd,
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
  const [dirty, setDirty] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [topicInput, setTopicInput] = useState('')
  const calendar = view === 'Week' || view === 'Month'
  const [editor, setEditor] = useState<Editor | null>(() => {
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
  const [removing, setRemoving] = useState<PlanningRecord | null>(null)
  const [removed, setRemoved] = useState<ArchivedCard[]>([])
  const [archiveError, setArchiveError] = useState(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [editorError, setEditorError] = useState('')
  const [removeError, setRemoveError] = useState('')
  const [boardError, setBoardError] = useState<{ kind: 'move' | 'restore'; id: string; text: string } | null>(null)
  const [message, setMessage] = useState('')
  const [sourceLimit, setSourceLimit] = useState(sourcePageSize)
  const [moveFocus, setMoveFocus] = useState<{ id: string; trigger: HTMLElement } | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<PlanningStatus | null>(null)
  const dragRef = useRef<CardDrag | null>(null)
  const writeLock = useRef(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const timeInput = useRef<HTMLInputElement>(null)
  const calendarRoot = useRef<HTMLDivElement>(null)
  const savedScheduleId = useRef<string | undefined>(undefined)
  const horizonInput = useRef<HTMLSelectElement>(null)
  const goalDateInput = useRef<HTMLInputElement>(null)
  const tagInput = useRef<HTMLInputElement>(null)
  const topicFilterInput = useRef<HTMLSelectElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const dialogTrigger = useRef<HTMLElement>(null)
  const statusFields = useRef(new Map<string, HTMLSelectElement>())
  const headingId = useId()
  const sourcesId = useId()
  const editorLabelId = useId()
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
      ...record.topicTags ?? [], ...tagsFor(record.source)].join(' ').toLowerCase().includes(term)))
    && (!isHuman || (matchesPlanningPreset(preset === 'Today' ? { ...record, scheduledDay: localDay(displayOccurrence(record, today)) } : record, preset, today)
      && matchesPlanningTopics(record.topicTags ?? noTags, tagsFor(record.source), topicFilters))))
  const done = visible.filter((record) => record.status === 'Done').length
  const currentFilters = { filter, projectFilter, query, preset, topicFilters, quick }
  const laneFilters = JSON.stringify(currentFilters)
  const byStatus = new Map(planningStatuses.map(status => [status, visible.filter(card => card.status === status)]))
  const [compactLane, setLaneChoice] = usePlannerPosition(calendarRoot, savedViewKey, transient, view, laneFilters,
    laneSettings.order.find(status => byStatus.get(status)?.length) ?? 'Inbox')
  const agenda = view === 'Agenda' ? visible.map(record => ({
    record, display: displayOccurrence(record, today, shiftDay(today, 31)),
  })).sort((a, b) => (localDay(a.display) || a.record.due).localeCompare(localDay(b.display) || b.record.due)
    || compareCards(a.record, b.record)) : []
  const missed = isHuman ? records.filter((record) => isMissedPlanningGoal(record, today))
    .sort((a, b) => (a.goalDate ?? '').localeCompare(b.goalDate ?? '') || a.title.localeCompare(b.title)) : []
  const hiddenMoveError = boardError?.kind === 'move' && (view !== 'Board' || !visible.some((record) => record.id === boardError.id))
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

  useEffect(() => {
    if (!dirty && !operation) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, operation])

  useLayoutEffect(() => {
    if (!moveFocus || (document.activeElement !== moveFocus.trigger && document.activeElement !== document.body)) return
    const target = statusFields.current.get(moveFocus.id) ?? addButton.current
    target?.focus()
  }, [moveFocus])

  const stopDrag = useCallback(() => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId)
    setDraggingId(null)
    setDropTarget(null)
  }, [])

  useEffect(() => {
    if (draggingId === null) return
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && dragRef.current) {
        event.preventDefault()
        stopDrag()
      }
    }
    window.addEventListener('keydown', onEscape)
    window.addEventListener('blur', stopDrag)
    return () => {
      window.removeEventListener('keydown', onEscape)
      window.removeEventListener('blur', stopDrag)
    }
  }, [draggingId, stopDrag])

  function startDrag(event: PointerEvent<HTMLSpanElement>, record: PlanningRecord) {
    if (blocked || event.button !== 0 || !event.isPrimary || writeLock.current || editor || removing || dragRef.current) return
    event.preventDefault()
    const handle = event.currentTarget
    const active = document.activeElement
    const trigger = active instanceof HTMLElement && handle.closest('.planner-card')?.contains(active) ? active : undefined
    handle.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, handle, record, trigger }
    setDraggingId(record.id)
  }

  function trackDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const status = dragLane(event)
    setDropTarget(status === drag.record.status ? null : status)
  }

  function dropCard(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const status = dragLane(event)
    stopDrag()
    if (status) void move(drag.record, status, drag.trigger)
  }

  function onDragCancel(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) stopDrag()
  }

  function startWrite(next: Operation) {
    if (blocked || writeLock.current) return false
    stopDrag()
    writeLock.current = true
    setOperation(next)
    setBoardError(null)
    setMessage('')
    return true
  }

  function finishWrite() {
    writeLock.current = false
    setOperation(null)
  }

  async function bulk(action: () => Promise<void>) {
    if (!startWrite({ kind: 'save' })) throw new Error('Another change is in progress.')
    try { await action() } finally { finishWrite() }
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

  function createCard(trigger: HTMLElement, status: PlanningStatus = 'Inbox', source?: PlanningSource) {
    stopDrag()
    dialogTrigger.current = trigger
    setEditorError('')
    setTopicInput('')
    const kind = source?.kind ?? (filter === 'All' ? 'Task' : filter)
    const draft = makeDraft(kind, status, source)
    if (calendar) draft.scheduledDay = selected
    if (isHuman && preset === 'Today') draft.goalDate = today
    if (isHuman && preset !== 'All cards' && preset !== 'Today') draft.horizon = preset
    setEditor({ draft, imported: source !== undefined })
  }

  function editCard(record: PlanningRecord, trigger: HTMLElement, focus?: EditField, change?: ScheduleChange) {
    if (blocked || writeLock.current) return
    stopDrag()
    dialogTrigger.current = trigger
    setEditorError('')
    setTopicInput('')
    setEditor({ draft: { ...toDraft(record), ...change }, previous: record, imported: false, focus })
  }

  function askRemove(record: PlanningRecord, trigger: HTMLElement) {
    stopDrag()
    dialogTrigger.current = trigger
    setRemoveError('')
    setRemoving(record)
  }

  function changeField<K extends keyof PlanningDraft>(key: K, value: PlanningDraft[K]) {
    setDirty(true)
    setEditor((current) => current && { ...current, draft: { ...current.draft, [key]: value,
      ...((key === 'scheduledDay' || key === 'scheduledTime') && !value && current.draft.planningDetails
        ? { planningDetails: { ...current.draft.planningDetails, remindBefore: undefined } } : {}),
      ...(key === 'scheduledDay' && !value ? { scheduledTime: undefined, timeZone: undefined } : {}),
      ...(key === 'scheduledTime' ? { timeZone: value ? current.draft.timeZone || zone : undefined } : {}),
      ...(key === 'source' ? { sourceFragment: undefined } : {}) } })
    if (editorError) setEditorError('')
  }

  function addTopicTag(draft: PlanningDraft) {
    const tag = cleanPlanningTag(topicInput)
    if (!tag) {
      setEditorError('Enter a topic tag of 1–96 characters.')
      tagInput.current?.focus()
      return null
    }
    const tags = uniquePlanningTags([...(draft.topicTags ?? []), tag])
    if (tags.length > maxPlanningTags) {
      setEditorError(`Use up to ${maxPlanningTags} topic tags on a card.`)
      tagInput.current?.focus()
      return null
    }
    return tags
  }

  function commitTopicTag() {
    if (!editor || !topicInput.trim()) return
    const tags = addTopicTag(editor.draft)
    if (!tags) return
    changeField('topicTags', tags)
    setTopicInput('')
    tagInput.current?.focus()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || writeLock.current) return
    const draft = { ...editor.draft, title: editor.draft.title.trim() }
    if (!draft.title) {
      setEditorError('Enter a title for this card.')
      titleInput.current?.focus()
      return
    }
    if (draft.scheduledTime) {
      const matches = resolveWallTime(draft.scheduledDay ?? '', draft.scheduledTime, draft.timeZone ?? '')
      if (matches.length !== 1) {
        setEditorError(matches.length ? 'This local time occurs twice. Choose a time outside the clock change.'
          : 'This time does not exist on the selected day in this zone. Choose another time or zone.')
        timeInput.current?.focus()
        return
      }
    }
    if (isHuman && topicInput.trim()) {
      const tags = addTopicTag(draft)
      if (!tags) return
      draft.topicTags = tags
    }
    if (!startWrite({ kind: 'save' })) return
    setEditorError('')
    try {
      await onSave(draft, editor.previous)
      if (calendar) {
        if (draft.scheduledDay) selectDay(displayScheduleDay(draft.scheduledDay, draft.scheduledTime, draft.timeZone, zone))
        savedScheduleId.current = editor.previous?.id
      }
      setLaneChoice({ status: draft.status, filters: laneFilters })
      if (projectFilter && projectFilter !== (draft.linkedProject ?? 'unlinked')) setProjectFilter('')
      if (!editor.previous) setQuery('')
      if (filter !== 'All' && filter !== draft.kind) {
        setFilter(draft.kind)
        setSourceLimit(sourcePageSize)
      }
      setDirty(false)
      setEditor(null)
      setMessage(`${editor.previous ? 'Saved' : 'Added'} “${draft.title}”.`)
    } catch (error) {
      setEditorError(errorMessage('Could not save this card', error))
    } finally {
      finishWrite()
    }
  }

  async function move(record: PlanningRecord, status: PlanningStatus, trigger?: HTMLElement) {
    if (status === record.status || !startWrite({ kind: 'move', id: record.id })) return
    try {
      await onSave({ ...toDraft(record), status }, record)
      setLaneChoice({ status, filters: laneFilters })
      if (trigger) setMoveFocus({ id: record.id, trigger })
      setMessage(`Moved “${record.title}” to ${status}.`)
    } catch (error) {
      setBoardError({ kind: 'move', id: record.id, text: errorMessage('Could not move this card', error) })
      if (trigger) requestAnimationFrame(() => {
        if (document.activeElement === document.body) trigger.focus()
      })
    } finally {
      finishWrite()
    }
  }

  async function remove() {
    if (!removing || !startWrite({ kind: 'remove', id: removing.id })) return
    setRemoveError('')
    try {
      await onRemove(removing)
      setRemoving(null)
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
      if (card) setLaneChoice({ status: card.status, filters: laneFilters })
      setRemoved((current) => current.filter((item) => item.archiveId !== record.archiveId))
      setMessage(`Restored “${record.title}” with its original links and status.`)
      setMoveFocus({ id: record.id, trigger })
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
        <div className="planner-view-switch" role="group" aria-label="Planner view">
          {plannerViews.map(option => (
            <Button key={option} variant="ghost" aria-pressed={view === option}
              onClick={() => { stopDrag(); setSavedView(current => ({ ...current, view: option })) }}>
              {option}
            </Button>
          ))}
        </div>
        <Input type="search" aria-label="Find a card" placeholder="Find a card" value={query} maxLength={512}
          onChange={event => setQuery(event.currentTarget.value)} />
        <span className="mono" role="status">{visible.length - done} open · {done} done</span>
        <Button ref={addButton} data-planner-new="" aria-keyshortcuts="Meta+N Control+N" title="New card (⌘N)"
          variant="primary" disabled={busy} onClick={(event) => createCard(event.currentTarget)}>
          <Plus aria-hidden="true" /> New card
        </Button>
      </div>

      <div className="planner-feedback">
        <p className={message ? 'planner-message' : 'sr-only'} role="status">{message}</p>
        {hiddenMoveError && <PlannerError>{boardError.text}</PlannerError>}
      </div>

      <div className="planner-options">
      <ProjectPlannerSelector snapshot={snapshot} workspace={workspace} />
      <details className="planner-context">
        <summary>Filters · {filterCopy[filter].label}{isHuman && ` · ${preset}`}{topicFilters.map(tag => ` · ${tag}`)}
          {quick !== 'Any schedule' && ` · ${quick}`}
          {projectFilter && ` · ${projectFilter === 'unlinked' ? 'No project' : projectFilter.split('/').at(-1)}`}</summary>
        <FilterManager storageKey={`${savedViewKey}:named`} current={currentFilters} apply={applyFilters} />
        <label className="planner-field">Filter by project
          <select className="planner-select" value={projectFilter} onChange={event => setProjectFilter(event.target.value)}>
            <option value="">All projects</option>
            <option value="unlinked">No project</option>
            {[...new Set([...projects.keys(), ...linked, projectFilter])].filter(path => path && path !== 'unlinked').map(path =>
              <option key={path} value={path}>{projects.get(path) ?? `${path.split('/').at(-1)} (unavailable)`}</option>)}
          </select>
        </label>
        <div className="planner-filters" role="group" aria-label="Filter planning cards by type">
          {filters.map(kind => <Button key={kind} variant="ghost" aria-pressed={kind === filter}
            onClick={() => { stopDrag(); setFilter(kind); setSourceLimit(sourcePageSize) }}>{filterCopy[kind].label}</Button>)}
        </div>
      {isHuman && (
        <>
          <div className="planner-saved-views">
            <div className="planner-view-switch" role="group" aria-label="Saved planner views">
              {planningPresets.map((option) => (
                <Button key={option} variant="ghost" aria-pressed={preset === option}
                  onClick={() => { stopDrag(); setSavedView((current) => ({ ...current, preset: option })) }}>
                  {option}
                </Button>
              ))}
            </div>
            {(suggestions.length > 0 || topicFilters.length > 0) && (
              <div className="planner-topic-filter" role="group" aria-label="Topic filters (matches all selected topics)">
                <label className="planner-field">
                  Topic tags
                  <select className="planner-select" ref={topicFilterInput} value=""
                    onChange={(event) => {
                      const tag = event.target.value
                      if (tag) { stopDrag(); setTopicFilters((current) => [...current, tag]) }
                    }}>
                    <option value="">Add topic filter</option>
                    {suggestions.filter((tag) => !hasTopicFilter(tag)).map((tag) => <option key={tag}>{tag}</option>)}
                  </select>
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
            <>
              <p className="planner-board-help">Drag a card by its grip, or choose a status and use Move.</p>
              <label className="planner-lane-picker">Show lane
                <select className="planner-select" value={compactLane} onChange={event => {
                  const status = planningStatuses.find(value => value === event.target.value)
                  if (status) setLaneChoice({ status, filters: laneFilters })
                }}>
                  {laneSettings.order.map(status => <option key={status} value={status}>{status} · {byStatus.get(status)?.length}</option>)}
                </select>
              </label>
              <div className="planner-board" data-dragging={draggingId !== null || undefined}
                onPointerMove={trackDrag} onPointerUp={dropCard} onPointerCancel={onDragCancel} onLostPointerCapture={onDragCancel}>
                {laneSettings.order.map((status) => {
                  const cards = (byStatus.get(status) ?? []).sort(compareCards)
                  const limit = laneSettings.limits[status]
                  const count = records.filter(card => card.status === status).length
                  const { icon: Icon, description } = lanes[status]
                  const laneId = `${headingId}-${status}`
                  return (
                    <section className="planner-lane" data-status={status} data-compact={status === compactLane} data-drop-target={status === dropTarget || undefined}
                      aria-labelledby={laneId} key={status}>
                      <header className="planner-lane-header">
                        <h3 id={laneId}><Icon aria-hidden="true" />{status}</h3>
                        <span className="planner-count mono" aria-label={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}>{cards.length}</span>
                      </header>
                      <p className="planner-lane-description">{description}</p>
                      {limit && <p className="planner-card-spec">{count > limit ? 'Over limit · ' : ''}{count}/{limit} across all cards</p>}
                      {cards.length ? (
                        <ul className="planner-cards">
                          {cards.map((record) => (
                            <PlannerCard key={record.id} record={record} today={today} sourceTitle={sourceTitles.get(record.source)}
                              busy={busy} moving={operation?.kind === 'move' && operation.id === record.id}
                              error={boardError?.kind === 'move' && boardError.id === record.id ? boardError.text : undefined}
                              onEdit={(trigger, field) => editCard(record, trigger, field)} onRemove={(trigger) => askRemove(record, trigger)}
                              onReadNote={onReadNote} onOpenSource={onOpenSource} onMove={(next, trigger) => { void move(record, next, trigger) }}
                              dragging={draggingId === record.id} onDragStart={(event) => startDrag(event, record)}
                              sourceTags={isHuman ? tagsFor(record.source) : undefined}
                              registerStatus={(element) => {
                                if (element) statusFields.current.set(record.id, element)
                                else statusFields.current.delete(record.id)
                              }}
                            />
                          ))}
                        </ul>
                      ) : <p className="planner-empty">No cards here.</p>}
                      <Button variant="ghost" className="planner-lane-add" disabled={busy}
                        aria-label={`Add card to ${status}`} onClick={(event) => createCard(event.currentTarget, status)}
                      ><Plus aria-hidden="true" /> Add card</Button>
                    </section>
                  )
                })}
              </div>
            </>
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
                            <span className="planner-kind">{record.kind}</span>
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
          ) : <p className="planner-empty">No cards match these filters.</p>}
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

      <section className="planner-surface planner-sources" aria-labelledby={sourcesId}>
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
                  <span className="planner-kind">{source.kind}</span>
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
        ) : <p className="planner-empty">{filter === 'All' ? 'No planning sources were found in this workspace.' : 'No Obsidian sources match this type.'}</p>}
        {visibleSources.length > sourcePageSize && (
          <Button variant="outline" aria-disabled={visibleSources.length <= sourceLimit || undefined}
            onClick={() => setSourceLimit((current) => Math.min(current + sourcePageSize, visibleSources.length))}
          >{visibleSources.length > sourceLimit ? `Show more (${visibleSources.length - sourceLimit} left)` : 'All sources shown'}</Button>
        )}
      </section>

      <Dialog.Root open={editor !== null} onOpenChange={open => {
        if (open || writeLock.current) return
        if (dirty || topicInput.trim()) setDiscard(true)
        else setEditor(null)
      }}>
        <Dialog.Portal>
          <Dialog.Overlay className="planner-overlay" />
          <Dialog.Content className="planner-dialog" onCloseAutoFocus={returnDialogFocus}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              const field = editor?.focus
              const target = field === 'horizon' ? horizonInput : field === 'goalDate' ? goalDateInput
                : field === 'topics' ? tagInput : field === 'schedule' ? timeInput : titleInput
              const control = target.current ?? titleInput.current
              control?.focus()
            }}
            onPointerDownOutside={(event) => event.preventDefault()}
          >
            <div className="planner-dialog-heading">
              <Dialog.Title>{editor?.previous ? 'Edit planning card' : editor?.imported ? 'Import planning card' : 'New planning card'}</Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="Close card editor" disabled={!!operation}><X aria-hidden="true" /></Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="planner-dialog-description">
              {editor?.imported ? 'This creates a separate card and links it to the read-only Obsidian note.' : 'Changes are saved to this board, not to linked Obsidian notes.'}
            </Dialog.Description>
            {editor && (
              <form className="planner-editor" onChange={() => setDirty(true)} onSubmit={(event) => { void save(event) }}>
                {blocked && <PlannerError>{blocked}</PlannerError>}
                <fieldset disabled={busy}>
                  <label className="planner-field">
                    <span>Title <span className="planner-required">(required)</span></span>
                    <Input ref={titleInput} value={editor.draft.title} aria-required="true"
                      aria-invalid={!!editorError && !editor.draft.title.trim() || undefined}
                      aria-describedby={editorError && !editor.draft.title.trim() ? `${editorLabelId}-error` : undefined}
                      onChange={(event) => changeField('title', event.target.value)}
                    />
                  </label>
                  <div className="planner-fields">
                    <label className="planner-field">
                      <span>Type</span>
                      <select className="planner-select" value={editor.draft.kind} onChange={(event) => changeField('kind', event.target.value as PlanningKind)}>
                        {planningKinds.map((kind) => <option key={kind}>{kind}</option>)}
                      </select>
                    </label>
                    <label className="planner-field">
                      <span>Status</span>
                      <select className="planner-select" value={editor.draft.status} onChange={(event) => changeField('status', event.target.value as PlanningStatus)}>
                        <StatusOptions />
                      </select>
                    </label>
                    <label className="planner-field">
                      <span>Scheduled day</span>
                      <Input type="date" min="0001-01-01" max="9998-12-31" value={editor.draft.scheduledDay ?? ''}
                        onChange={event => changeField('scheduledDay', event.target.value || undefined)} />
                    </label>
                    <label className="planner-field">
                      <span>Due date</span>
                      <Input type="date" value={editor.draft.due} onChange={(event) => changeField('due', event.target.value)} />
                    </label>
                    <label className="planner-field">
                      <span>Scheduled time</span>
                      <Input ref={timeInput} type="time" step={60} value={editor.draft.scheduledTime ?? ''}
                        aria-describedby={`${editorLabelId}-time-help`} disabled={!editor.draft.scheduledDay}
                        onChange={event => changeField('scheduledTime', event.target.value || undefined)} />
                    </label>
                    <label className="planner-field">
                      <span>Time zone</span>
                      <select className="planner-select" disabled={!editor.draft.scheduledTime} value={editor.draft.timeZone ?? zone}
                        onChange={event => changeField('timeZone', event.target.value)}>
                        {Array.from(new Set([zone, 'UTC', editor.draft.timeZone ?? zone, ...zones])).map(value =>
                          <option key={value} value={value}>{value}</option>)}
                      </select>
                    </label>
                    <label className="planner-field">
                      <span>Estimate (minutes)</span>
                      <Input type="number" min={1} max={1440} step={1} placeholder="No estimate" value={editor.draft.estimateMinutes ?? ''}
                        onChange={event => changeField('estimateMinutes', event.target.value ? event.target.valueAsNumber : undefined)} />
                    </label>
                    <label className="planner-field">
                      <span>Priority</span>
                      <select className="planner-select" value={editor.draft.priority} onChange={(event) => changeField('priority', event.target.value as PlanningDraft['priority'])}>
                        <option value="">No priority</option>
                        {priorities.map((priority) => <option key={priority}>{priority}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="planner-field-help" id={`${editorLabelId}-time-help`}>
                    Choose a day, then a time or leave it blank for all day. Clear the day to unschedule. The deadline stays separate.
                  </p>
                  {isHuman && (
                    <div className="planner-human-fields">
                      <div className="planner-fields">
                        <label className="planner-field">
                          <span>Goal horizon</span>
                          <select ref={horizonInput} className="planner-select" value={editor.draft.horizon ?? ''}
                            onChange={(event) => changeField('horizon', planningHorizons.find((value) => value === event.target.value))}>
                            <option value="">No horizon</option>
                            {planningHorizons.map((horizon) => <option key={horizon}>{horizon}</option>)}
                          </select>
                        </label>
                        <label className="planner-field">
                          <span>Goal date</span>
                          <Input ref={goalDateInput} type="date" value={editor.draft.goalDate ?? ''}
                            aria-describedby={`${editorLabelId}-goal-help`}
                            onChange={(event) => changeField('goalDate', event.target.value || undefined)} />
                        </label>
                      </div>
                      <div className="planner-actions">
                        <Button type="button" variant="outline" className="planner-chip" data-property="goal"
                          onClick={() => changeField('goalDate', today)}>Set as today’s goal</Button>
                        {editor.draft.goalDate && <Button type="button" variant="ghost" className="planner-chip"
                          onClick={() => { changeField('goalDate', undefined); goalDateInput.current?.focus() }}>Clear goal date</Button>}
                      </div>
                      <p id={`${editorLabelId}-goal-help`} className="planner-field-help">
                        The goal date controls the Today view. It does not change the deadline or horizon.
                      </p>
                      <label className="planner-field" htmlFor={`${editorLabelId}-tag`}>Topic tags</label>
                      {(editor.draft.topicTags?.length ?? 0) > 0 && (
                        <div className="planner-property-chips">
                          {editor.draft.topicTags?.map((tag) => <Button key={tag} type="button" variant="outline"
                            className="planner-chip" aria-label={`Remove ${tag} topic tag`}
                            onClick={() => {
                              changeField('topicTags', editor.draft.topicTags?.filter((value) => value !== tag))
                              tagInput.current?.focus()
                            }}>{tag}<X aria-hidden="true" /></Button>)}
                        </div>
                      )}
                      <div className="planner-tag-editor">
                        <Input ref={tagInput} id={`${editorLabelId}-tag`} list={`${editorLabelId}-suggestions`}
                          aria-describedby={`${editorLabelId}-topic-help`} placeholder="e.g. Music" value={topicInput}
                          maxLength={97} onChange={(event) => { setTopicInput(event.target.value); if (editorError) setEditorError('') }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing && topicInput.trim()) {
                              event.preventDefault()
                              commitTopicTag()
                            }
                          }} />
                        <datalist id={`${editorLabelId}-suggestions`}>
                          {suggestions.filter((tag) => !editor.draft.topicTags?.some((selected) => planningTagKey(selected) === planningTagKey(tag)))
                            .map((tag) => <option key={tag} value={tag} />)}
                        </datalist>
                        <Button type="button" variant="outline" disabled={!topicInput.trim()} onClick={commitTopicTag}>Add tag</Button>
                      </div>
                      <p id={`${editorLabelId}-topic-help`} className="planner-field-help">
                        Choose an existing topic or type your own. Only tags added here are saved to the card.
                      </p>
                      {tagsFor(editor.draft.source).length > 0 && <p className="planner-field-help">
                        Linked note topics (read-only): {uniquePlanningTags(tagsFor(editor.draft.source)).join(' · ')}
                      </p>}
                    </div>
                  )}
                  <label className="planner-field">
                    <span>Notes</span>
                    <textarea rows={3} value={editor.draft.body} onChange={(event) => changeField('body', event.target.value)} />
                  </label>
                  <label className="planner-field">Link this card to a project
                    <select className="planner-select" value={editor.draft.linkedProject ?? ''}
                      onChange={event => changeField('linkedProject', event.target.value || undefined)}>
                      <option value="">No project</option>
                      {editor.draft.linkedProject && !projects.has(editor.draft.linkedProject) &&
                        <option value={editor.draft.linkedProject}>{editor.draft.linkedProject} (unavailable)</option>}
                      {[...projects].map(([path, name]) => <option key={path} value={path}>{name}</option>)}
                    </select>
                  </label>
                  <label className="planner-field">
                    <span>Obsidian source</span>
                    <select className="planner-select" value={editor.draft.source} aria-describedby={editorLabelId}
                      onChange={(event) => changeField('source', event.target.value)}
                    >
                      <option value="">No linked note</option>
                      {editor.draft.source && !sourceTitles.has(editor.draft.source) && (
                        <option value={editor.draft.source}>{editor.draft.source} (not in the source list)</option>
                      )}
                      {[...sourceTitles].map(([path, title]) => <option key={path} value={path}>{title} — {path}</option>)}
                    </select>
                  </label>
                  <p id={editorLabelId} className="planner-field-help">Link a note for reference without changing it.</p>
                  <CardDetails draft={editor.draft} records={records} id={editor.previous?.id}
                    change={details => changeField('planningDetails', details)} />
                  <SeriesEditor draft={editor.draft} onChange={draft => {
                    setDirty(true)
                    setEditor({ ...editor, draft })
                    setEditorError('')
                  }} />
                  {editor.draft.source && <label className="planner-field">
                    <span>Heading or ^block ID (optional)</span>
                    <Input value={editor.draft.sourceFragment ?? ''} maxLength={512}
                      onChange={event => changeField('sourceFragment', event.target.value || undefined)} />
                  </label>}
                  {!editor.previous && editor.draft.source && records.some(record => record.source === editor.draft.source) &&
                    <p role="status">Already linked to: {records.filter(record => record.source === editor.draft.source)
                      .map(record => `${record.title} (${record.status})`).join(' · ')}. Saving creates a separate card.</p>}
                </fieldset>
                {editorError && <PlannerError id={`${editorLabelId}-error`}>{editorError}</PlannerError>}
                <div className="planner-actions planner-dialog-actions">
                  <Dialog.Close asChild><Button variant="outline" disabled={!!operation}>Cancel</Button></Dialog.Close>
                  <Button variant="primary" type="submit" aria-disabled={busy || undefined}>
                    {operation?.kind === 'save' ? 'Saving…' : editor.previous ? 'Save changes' : 'Create card'}
                  </Button>
                </div>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <AlertDialog.Root open={discard} onOpenChange={setDiscard}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="planner-overlay" />
          <AlertDialog.Content className="planner-dialog">
            <AlertDialog.Title>Discard unsaved changes?</AlertDialog.Title>
            <AlertDialog.Description className="planner-dialog-description">Your edits have not been saved to this card.</AlertDialog.Description>
            <div className="planner-actions planner-dialog-actions">
              <AlertDialog.Cancel asChild><Button variant="outline">Keep editing</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button className="planner-destructive" onClick={() => {
                setDirty(false)
                setTopicInput('')
                setEditor(null)
              }}>Discard changes</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>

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
                <Button variant="outline" className="planner-destructive" aria-disabled={busy || undefined} onClick={(event) => {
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
