import {
  Archive, ArrowRight, ArrowUpRight, CalendarDays, CheckCircle2, CircleAlert, Clock3,
  FileText, Flag, GripVertical, Inbox, Link2, ListChecks, Pencil, Plus, Trash2, X,
} from 'lucide-react'
import { AlertDialog, Dialog, Tabs } from 'radix-ui'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import {
  planningKinds, planningStatuses, type PlanningDraft, type PlanningKind, type PlanningRecord, type PlanningSource,
} from '../../shared/contracts'
import { Button } from './ui/button'
import { Input } from './ui/input'
import './personal-planner.css'

type PlanningStatus = PlanningDraft['status']
type Filter = 'All' | PlanningKind
type PlannerView = 'Board' | 'Agenda'

interface PersonalPlannerProps {
  records: PlanningRecord[]
  sourceItems: PlanningSource[]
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
const agendaGroups = ['Overdue', 'Due today', 'Upcoming'] as const

function toDraft({ kind, status, title, body, due, priority, source }: PlanningDraft): PlanningDraft {
  return { kind, status, title, body, due, priority, source }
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

interface PlannerCardProps {
  record: PlanningRecord
  sourceTitle?: string
  today: string
  busy: boolean
  moving: boolean
  error?: string
  onEdit: (trigger: HTMLElement) => void
  onRemove: (trigger: HTMLElement) => void
  onOpenSource: (path: string) => void
  onMove: (status: PlanningStatus, trigger: HTMLElement) => void
  registerStatus: (element: HTMLSelectElement | null) => void
  dragging: boolean
  onDragStart: (event: PointerEvent<HTMLSpanElement>) => void
}

function PlannerCard({ record, sourceTitle, today, busy, moving, error, onEdit, onRemove, onOpenSource, onMove, registerStatus, dragging, onDragStart }: PlannerCardProps) {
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
    <li className="planner-card" data-dragging={dragging || undefined}>
      <div className="planner-card-head">
        <span className="planner-drag-handle" aria-hidden="true" data-busy={busy || undefined}
          title={busy ? undefined : 'Drag to another status lane'} onPointerDown={onDragStart}>
          <GripVertical />
        </span>
        <span className="planner-kind">{record.kind}</span>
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
      {record.body && <p className="planner-card-preview">{record.body}</p>}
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
      {record.source && (
        <Button
          variant="ghost" className="planner-linked" title={record.source}
          aria-label={`${sourceTitle || 'Open linked note'} — open in Obsidian`} onClick={() => onOpenSource(record.source)}
        ><Link2 aria-hidden="true" /><span>{sourceTitle || 'Open linked note'}</span><ArrowUpRight aria-hidden="true" /></Button>
      )}
      <form className="planner-card-status" aria-label={`Change status for ${record.title}`} onSubmit={move}>
        <select
          ref={registerStatus} className="planner-select" aria-label={`Status for ${record.title}`}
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
      {error && <PlannerError>{error}</PlannerError>}
    </li>
  )
}

type Editor = { draft: PlanningDraft; previous?: PlanningRecord; imported: boolean }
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

function PlannerWorkspace({ records, sourceItems, onSave, onRemove, onOpenSource, workspace }: PersonalPlannerProps) {
  const [filter, setFilter] = useState<Filter>('All')
  const [view, setView] = useState<PlannerView>('Board')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [removing, setRemoving] = useState<PlanningRecord | null>(null)
  const [removed, setRemoved] = useState<PlanningRecord[]>([])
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
  const addButton = useRef<HTMLButtonElement>(null)
  const dialogTrigger = useRef<HTMLElement>(null)
  const statusFields = useRef(new Map<string, HTMLSelectElement>())
  const headingId = useId()
  const sourcesId = useId()
  const editorLabelId = useId()
  const today = localDate()

  const visible = records.filter((record) => filter === 'All' || record.kind === filter)
  const done = visible.filter((record) => record.status === 'Done').length
  const agenda = view === 'Agenda' ? visible.filter((record) => record.status !== 'Done' && record.due).sort(compareCards) : []
  const hiddenMoveError = boardError?.kind === 'move' && (view === 'Agenda' || !visible.some((record) => record.id === boardError.id))
  const visibleSources = sourceItems.filter((source) => filter === 'All' || source.kind === filter)
  const sourceTitles = new Map<string, string>()
  for (const source of sourceItems) {
    // Multiple checklist items can share one note path. Link to the note, not a specific checkbox.
    if (source.kind !== 'Task') sourceTitles.set(source.path, source.title)
    else if (!sourceTitles.has(source.path)) sourceTitles.set(source.path, source.path.split('/').at(-1)?.replace(/\.md$/i, '') || source.path)
  }
  const busy = operation !== null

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
    if (event.button !== 0 || !event.isPrimary || writeLock.current || editor || removing || dragRef.current) return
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
    if (writeLock.current) return false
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

  function returnDialogFocus(event: Event) {
    event.preventDefault()
    const trigger = dialogTrigger.current
    const target = trigger?.isConnected ? trigger : addButton.current
    target?.focus()
  }

  function createCard(trigger: HTMLElement, status: PlanningStatus = 'Inbox', source?: PlanningSource) {
    stopDrag()
    dialogTrigger.current = trigger
    setEditorError('')
    const kind = source?.kind ?? (filter === 'All' ? 'Task' : filter)
    setEditor({ draft: makeDraft(kind, status, source), imported: source !== undefined })
  }

  function editCard(record: PlanningRecord, trigger: HTMLElement) {
    stopDrag()
    dialogTrigger.current = trigger
    setEditorError('')
    setEditor({ draft: toDraft(record), previous: record, imported: false })
  }

  function askRemove(record: PlanningRecord, trigger: HTMLElement) {
    stopDrag()
    dialogTrigger.current = trigger
    setRemoveError('')
    setRemoving(record)
  }

  function changeField<K extends keyof PlanningDraft>(key: K, value: PlanningDraft[K]) {
    setEditor((current) => current && { ...current, draft: { ...current.draft, [key]: value } })
    if (editorError) setEditorError('')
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
    if (!startWrite({ kind: 'save' })) return
    setEditorError('')
    try {
      await onSave(draft, editor.previous)
      if (filter !== 'All' && filter !== draft.kind) {
        setFilter(draft.kind)
        setSourceLimit(sourcePageSize)
      }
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
      if (trigger) setMoveFocus({ id: record.id, trigger })
      setMessage(`Moved “${record.title}” to ${status}.`)
    } catch (error) {
      setBoardError({ kind: 'move', id: record.id, text: errorMessage('Could not move this card', error) })
    } finally {
      finishWrite()
    }
  }

  async function remove() {
    if (!removing || !startWrite({ kind: 'remove', id: removing.id })) return
    setRemoveError('')
    try {
      await onRemove(removing)
      setRemoved((current) => [removing, ...current.filter((record) => record.id !== removing.id)])
      setRemoving(null)
      setMessage(`Removed “${removing.title}”. You can restore it from Recently removed while this board is open.`)
    } catch (error) {
      setRemoveError(errorMessage('Could not remove this card', error))
    } finally {
      finishWrite()
    }
  }

  async function restore(record: PlanningRecord, trigger: HTMLElement) {
    if (!startWrite({ kind: 'restore', id: record.id })) return
    try {
      await onSave(toDraft(record))
      setRemoved((current) => current.filter((item) => item.id !== record.id))
      setMessage(`Restored “${record.title}” to ${record.status} as a new card.`)
      setMoveFocus({ id: record.id, trigger })
    } catch (error) {
      setBoardError({ kind: 'restore', id: record.id, text: errorMessage(`Could not restore “${record.title}”`, error) })
    } finally {
      finishWrite()
    }
  }

  return (
    <section className="personal-planner" aria-labelledby={headingId}>
      <div className="planner-heading">
        <div>
          <h2 id={headingId}>{view === 'Board' ? 'Planning board' : 'Planning agenda'}</h2>
          <p>{workspace === 'Human' ? 'Personal to-dos, goals and the things you’re keeping track of.' : 'Plans for Machine work, separate from its vault tasks.'}</p>
        </div>
        <Button ref={addButton} variant="primary" disabled={busy} onClick={(event) => createCard(event.currentTarget)}>
          <Plus aria-hidden="true" /> New card
        </Button>
      </div>

      <div className="planner-feedback">
        <p className={message ? 'planner-message' : 'sr-only'} role="status">{message}</p>
        {hiddenMoveError && <PlannerError>{boardError.text}</PlannerError>}
      </div>

      <div className="planner-view-switch" role="group" aria-label="Planner view">
        {(['Board', 'Agenda'] as const).map((option) => (
          <Button key={option} variant="ghost" aria-pressed={view === option} onClick={() => { stopDrag(); setView(option) }}>
            {option === 'Board' ? <ListChecks aria-hidden="true" /> : <CalendarDays aria-hidden="true" />}
            {option}
          </Button>
        ))}
      </div>

      <Tabs.Root value={filter} onValueChange={(value) => { stopDrag(); setFilter(value as Filter); setSourceLimit(sourcePageSize) }}>
        <Tabs.List className="planner-filters" aria-label="Filter planning cards by type">
          {filters.map((kind) => (
            <Tabs.Trigger key={kind} value={kind} asChild>
              <Button variant="ghost">{filterCopy[kind].label}</Button>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {filters.filter((kind) => kind !== filter).map((kind) => <Tabs.Content key={kind} value={kind} />)}
        <Tabs.Content value={filter} className="planner-filter-content">
          <div className="planner-summary">
            <p>{view === 'Board' ? filterCopy[filter].description : 'Open cards with a due date, ordered by date.'}</p>
            <span className="mono">{view === 'Board' ? `${visible.length - done} open · ${done} done` : `${agenda.length} dated`}</span>
          </div>
          {view === 'Board' ? (
            <>
              <p className="planner-board-help">Drag a card by its grip, or choose a status and use Move.</p>
              <div className="planner-board" data-dragging={draggingId !== null || undefined}
                onPointerMove={trackDrag} onPointerUp={dropCard} onPointerCancel={onDragCancel} onLostPointerCapture={onDragCancel}>
                {planningStatuses.map((status) => {
                  const cards = visible.filter((record) => record.status === status).sort(compareCards)
                  const { icon: Icon, description } = lanes[status]
                  const laneId = `${headingId}-${status}`
                  return (
                    <section className="planner-lane" data-status={status} data-drop-target={status === dropTarget || undefined}
                      aria-labelledby={laneId} key={status}>
                      <header className="planner-lane-header">
                        <h3 id={laneId}><Icon aria-hidden="true" />{status}</h3>
                        <span className="planner-count mono" aria-label={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}>{cards.length}</span>
                      </header>
                      <p className="planner-lane-description">{description}</p>
                      {cards.length ? (
                        <ul className="planner-cards">
                          {cards.map((record) => (
                            <PlannerCard key={record.id} record={record} today={today} sourceTitle={sourceTitles.get(record.source)}
                              busy={busy} moving={operation?.kind === 'move' && operation.id === record.id}
                              error={boardError?.kind === 'move' && boardError.id === record.id ? boardError.text : undefined}
                              onEdit={(trigger) => editCard(record, trigger)} onRemove={(trigger) => askRemove(record, trigger)}
                              onOpenSource={onOpenSource} onMove={(next, trigger) => { void move(record, next, trigger) }}
                              dragging={draggingId === record.id} onDragStart={(event) => startDrag(event, record)}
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
                const cards = agenda.filter((record) => dueGroup(record.due, today) === group)
                const groupId = `${headingId}-${group.replace(' ', '-')}`
                return cards.length > 0 && (
                  <section key={group} className="planner-surface planner-agenda-group" aria-labelledby={groupId} data-timing={group}>
                    <h3 id={groupId}>{group}</h3>
                    <ul className="planner-agenda-list">
                      {cards.map((record) => (
                        <li key={record.id}>
                          <time dateTime={record.due}>{displayDate(record.due)}</time>
                          <h4 className="planner-card-title">
                            <Button variant="ghost" aria-label={`Edit ${record.title}`} disabled={busy} onClick={(event) => editCard(record, event.currentTarget)}>
                              <span>{record.title}</span><Pencil aria-hidden="true" />
                            </Button>
                          </h4>
                          <span className="planner-agenda-meta"><span className="planner-kind">{record.kind}</span>{record.status}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          ) : <p className="planner-empty">No open cards with a due date match this filter.</p>}
        </Tabs.Content>
      </Tabs.Root>

      {removed.length > 0 && (
        <section className="planner-surface planner-recovery" aria-labelledby={`${headingId}-recovery`}>
          <h3 id={`${headingId}-recovery`}><Archive aria-hidden="true" /> Recently removed</h3>
          <p>Removed cards are archived on the Machine side. Restore an item as a new card while this board is open.</p>
          {boardError?.kind === 'restore' && <PlannerError>{boardError.text}</PlannerError>}
          <ul className="planner-recovery-list">
            {removed.map((record) => (
              <li key={record.id}>
                <span>{record.title}</span>
                <Button variant="outline" aria-disabled={busy || undefined} aria-label={`Restore ${record.title}`}
                  onClick={event => { void restore(record, event.currentTarget) }}>
                  {operation?.kind === 'restore' && operation.id === record.id ? 'Restoring…' : 'Restore'}
                </Button>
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

      <Dialog.Root open={editor !== null} onOpenChange={(open) => { if (!open && !writeLock.current) setEditor(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="planner-overlay" />
          <Dialog.Content className="planner-dialog" onCloseAutoFocus={returnDialogFocus}
            onOpenAutoFocus={(event) => { event.preventDefault(); titleInput.current?.focus() }}
            onPointerDownOutside={(event) => event.preventDefault()}
          >
            <div className="planner-dialog-heading">
              <Dialog.Title>{editor?.previous ? 'Edit planning card' : editor?.imported ? 'Import planning card' : 'New planning card'}</Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="Close card editor" disabled={busy}><X aria-hidden="true" /></Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="planner-dialog-description">
              {editor?.imported ? 'This creates a separate card and links it to the read-only Obsidian note.' : 'Changes are saved to this board, not to linked Obsidian notes.'}
            </Dialog.Description>
            {editor && (
              <form className="planner-editor" onSubmit={(event) => { void save(event) }}>
                <fieldset disabled={operation?.kind === 'save'}>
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
                      <span>Due date</span>
                      <Input type="date" value={editor.draft.due} onChange={(event) => changeField('due', event.target.value)} />
                    </label>
                    <label className="planner-field">
                      <span>Priority</span>
                      <select className="planner-select" value={editor.draft.priority} onChange={(event) => changeField('priority', event.target.value as PlanningDraft['priority'])}>
                        <option value="">No priority</option>
                        {priorities.map((priority) => <option key={priority}>{priority}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="planner-field">
                    <span>Notes</span>
                    <textarea rows={3} value={editor.draft.body} onChange={(event) => changeField('body', event.target.value)} />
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
                </fieldset>
                {editorError && <PlannerError id={`${editorLabelId}-error`}>{editorError}</PlannerError>}
                <div className="planner-actions planner-dialog-actions">
                  <Dialog.Close asChild><Button variant="outline" disabled={busy}>Cancel</Button></Dialog.Close>
                  <Button variant="primary" type="submit" aria-disabled={busy || undefined}>
                    {operation?.kind === 'save' ? 'Saving…' : editor.previous ? 'Save changes' : 'Create card'}
                  </Button>
                </div>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <AlertDialog.Root open={removing !== null} onOpenChange={(open) => { if (!open && !writeLock.current) setRemoving(null) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="planner-overlay" />
          <AlertDialog.Content className="planner-dialog" onCloseAutoFocus={returnDialogFocus}>
            <AlertDialog.Title>Remove planning card?</AlertDialog.Title>
            <AlertDialog.Description className="planner-dialog-description">
              “{removing?.title}” will leave the board. This won’t change any linked note. You can restore the card while this board is open.
            </AlertDialog.Description>
            {removeError && <PlannerError>{removeError}</PlannerError>}
            <div className="planner-actions planner-dialog-actions">
              <AlertDialog.Cancel asChild><Button variant="outline" disabled={busy}>Cancel</Button></AlertDialog.Cancel>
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
