import {
  ArrowUpRight, CalendarDays, CheckCircle2, Flag, GripVertical, Link2, Pencil, RotateCcw, Tag, Trash2,
} from 'lucide-react'
import { useState, type FormEvent, type PointerEvent } from 'react'
import {
  isMissedPlanningGoal, planningTagKey, uniquePlanningTags,
  type PlanningDraft, type PlanningRecord, type PlanningStatus,
} from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { NativeSelect } from '@/components/ui/native-select'
import { durationLabel } from './schedule'
import { PlannerError, StatusOptions, type EditField } from './planner-fields'

const priorityOrder: Record<PlanningDraft['priority'], number> = { High: 0, Medium: 1, Low: 2, '': 3 }
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const noTags: readonly string[] = []

export function displayDate(value: string) {
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? value : dateFormat.format(parsed)
}

export function dueGroup(due: string, today: string) {
  return due < today ? 'Overdue' : due === today ? 'Due today' : 'Upcoming'
}

export function compareCards(a: PlanningRecord, b: PlanningRecord) {
  return Number(!a.due) - Number(!b.due) || a.due.localeCompare(b.due)
    || priorityOrder[a.priority] - priorityOrder[b.priority] || a.title.localeCompare(b.title)
}

export function ScheduleLabel({ record }: { record: PlanningRecord }) {
  return <>
    {record.scheduledDay && <>Scheduled <time dateTime={record.scheduledDay}>{displayDate(record.scheduledDay)}</time>
      {record.scheduledTime && ` · ${record.scheduledTime} ${record.timeZone}`}</>}
    {record.estimateMinutes && `${record.scheduledDay ? ' · ' : ''}${durationLabel(record.estimateMinutes)}`}
  </>
}

export function PlanningProperties({ record, today, sourceTags, busy, onEdit }: {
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

export function PlannerCard({ record, sourceTitle, today, busy, moving, error, onEdit, onRemove, onOpenSource, onMove, registerStatus, dragging, onDragStart, sourceTags, onReadNote }: PlannerCardProps) {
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
        <Badge variant="context">{record.kind}</Badge>
        <Button variant="ghost" size="icon" className="planner-complete" disabled={busy}
          aria-label={`${record.status === 'Done' ? 'Reopen' : 'Complete'} ${record.title}`}
          title={record.status === 'Done' ? 'Reopen in Active' : 'Complete'}
          onClick={event => onMove(record.status === 'Done' ? 'Active' : 'Done', event.currentTarget)}>
          {record.status === 'Done' ? <RotateCcw /> : <CheckCircle2 />}
        </Button>
        <Button
          variant="ghost" size="icon" className="planner-delete" aria-label={`Remove ${record.title}`} title="Remove card"
          disabled={busy} onClick={(event) => onRemove(event.currentTarget)}
        ><Trash2 aria-hidden="true" /></Button>
      </div>
      <h4 className="planner-card-title">
        <Button variant="ghost" aria-label={`Edit ${record.title}`} disabled={busy} onClick={(event) => onEdit(event.currentTarget)}>
          <span>{record.title}</span><Pencil aria-hidden="true" />
        </Button>
      </h4>
      <form className="planner-card-status" aria-label={`Change status for ${record.title}`} onSubmit={move}>
        <NativeSelect
          ref={registerStatus} aria-label={`Status for ${record.title}`} data-status={targetStatus}
          value={targetStatus} disabled={busy && !moving}
          aria-disabled={moving || undefined}
          onChange={(event) => {
            if (!busy) setChoice({ revision: record.revision, value: event.target.value as PlanningStatus })
          }}
        ><StatusOptions /></NativeSelect>
        <Button
          type="submit" variant={targetStatus === record.status ? 'ghost' : 'primary'} aria-label={`Move ${record.title}`}
          disabled={!moving && (busy || targetStatus === record.status)} aria-disabled={moving || undefined}
        >Move</Button>
      </form>
      {record.body.trim() && <p className="planner-card-preview">{record.body}</p>}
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
