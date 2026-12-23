import {
  Activity, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, CircleHelp, CircleX,
  ExternalLink, FileText, History, ListChecks, NotebookPen, TriangleAlert, type LucideIcon,
} from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { HealthCheck, VaultSnapshot } from '../../shared/contracts.js'
import { markdownProse } from '../../shared/markdown.js'
import { useCalendarDay } from '../hooks/use-calendar-day'
import { agendaFor, projectActivity, type AgendaItem } from './today/agenda'
import { dayLabel, excerpt, shiftDay, weekday } from './today/records'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import './machine-dashboard.css'

const states = {
  passed: { label: 'Passed', Icon: CircleCheck },
  warning: { label: 'Attention', Icon: TriangleAlert },
  failed: { label: 'Failed', Icon: CircleX },
  unknown: { label: 'Unknown', Icon: CircleHelp },
}

export function HealthBadge({ status }: { status: HealthCheck['status'] }) {
  const { label, Icon } = states[status]
  return <Badge className="check-status" data-check-status={status}><Icon size={13} aria-hidden="true" />{label}</Badge>
}

function ReportChecks({ checks, onOpenSource }: { checks: HealthCheck[]; onOpenSource?: (path: string) => void }) {
  if (!checks.length) return <p className="check-empty">No health report was found in the connected vault.</p>
  return (
    <ul className="check-list">
      {checks.map((check, index) => (
        <li key={`${check.path}:${check.name}:${index}`}>
          <div>
            <strong>{check.name}</strong>
            {onOpenSource && <p>{check.detail}</p>}
            <time className="mono" dateTime={check.date}>{check.date}</time>
          </div>
          <HealthBadge status={check.status} />
          {onOpenSource && <Button variant="ghost" size="icon" onClick={() => onOpenSource(check.path)}
            aria-label={`Open evidence for ${check.name}`} title="Open in Obsidian"><ExternalLink /></Button>}
        </li>
      ))}
    </ul>
  )
}

export function HealthDashboard({ snapshot, onOpenSource, onShowBoard, onShowOperations }: {
  snapshot: VaultSnapshot
  onOpenSource: (path: string) => void
  onShowBoard: (path: string) => void
  onShowOperations: () => void
}) {
  const blocked = snapshot.tasks.filter(task => task.status === 'Blocked')
  return (
    <div className="machine-stack">
      <section className="machine-surface" aria-labelledby="recorded-health">
        <div className="machine-section-header">
          <div><h2 id="recorded-health">Recorded system checks</h2>
            <p>Results are dated evidence from your vault. Scheduler connectivity is unknown.</p></div>
          <Button variant="ghost" onClick={onShowOperations}>Operations <ArrowRight /></Button>
        </div>
        <ReportChecks checks={snapshot.health} onOpenSource={onOpenSource} />
      </section>
      <section className="machine-surface" aria-labelledby="blocked-health">
        <div className="machine-section-header">
          <h2 id="blocked-health">Blocked tasks</h2><Badge variant="outline">{blocked.length}</Badge>
        </div>
        {blocked.length > 0 ? <ul className="check-list">{blocked.map(task => (
          <li key={task.path}>
            <div><strong>{task.title}</strong><p>{task.project}</p></div>
            <Button variant="ghost" onClick={() => onShowBoard(task.path)}>Inspect task <ArrowRight /></Button>
          </li>
        ))}</ul> : <p className="check-empty">No indexed tasks are marked Blocked.</p>}
      </section>
    </div>
  )
}

interface MachineDashboardProps {
  snapshot: VaultSnapshot
  onShowBoard: (path?: string) => void
  onShowBrief: (path: string) => void
  onShowHealth: () => void
  onOpenCard?: (id: string) => void
  onReadNote?: (path: string, fragment?: string) => void
}

function WeekStrip({ day, today, onChange }: { day: string; today: string; onChange: (day: string) => void }) {
  const monday = shiftDay(day, -((new Date(day).getUTCDay() + 6) % 7))
  return <div className="machine-week" role="group" aria-label="Agenda week">
    <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => onChange(shiftDay(day, -7))}><ChevronLeft /></Button>
    {Array.from({ length: 7 }, (_, index) => {
      const date = shiftDay(monday, index)
      return <button type="button" key={date} aria-label={dayLabel(date)} aria-pressed={date === day}
        aria-current={date === today ? 'date' : undefined} onClick={() => onChange(date)}>
        <span>{weekday(date)}</span><time dateTime={date}>{Number(date.slice(-2))}</time>
      </button>
    })}
    <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => onChange(shiftDay(day, 7))}><ChevronRight /></Button>
  </div>
}

function AgendaGroup({ label, icon: Icon, items, selected, onSelect, action, empty }: {
  label: string
  icon: LucideIcon
  items: AgendaItem[]
  selected?: string
  onSelect: (key: string, trigger: HTMLButtonElement) => void
  action?: ReactNode
  empty?: string
}) {
  const [limit, setLimit] = useState(3)
  if (!items.length && !empty) return null
  return <section className="agenda-group" aria-label={label}>
    <div className="machine-section-header">
      <h2><Icon size={17} aria-hidden="true" />{label}</h2>{action}
    </div>
    {!items.length && <p className="agenda-empty">{empty}</p>}
    {items.slice(0, limit).map(item => (
      <button key={item.key} type="button" className="agenda-row" aria-pressed={selected === item.key}
        aria-controls="agenda-preview" onClick={event => onSelect(item.key, event.currentTarget)}>
        <span><strong>{item.title}</strong><span>{item.detail}</span></span>
        {item.check ? <HealthBadge status={item.check.status} /> : <span className="agenda-state" data-status={item.status}>{item.status}</span>}
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    ))}
    {items.length > limit && <Button variant="ghost" className="agenda-more"
      onClick={event => {
        const trigger = event.currentTarget
        const group = trigger.closest('section')
        setLimit(limit + 12)
        requestAnimationFrame(() => {
          if (document.activeElement === trigger || document.activeElement === document.body)
            group?.querySelectorAll<HTMLButtonElement>('.agenda-row')[limit]?.focus()
        })
      }}>Show more {label.toLowerCase()} · {items.length - limit} left</Button>}
  </section>
}

function Preview({ item, notes, snapshot, latest, onShowBoard, onShowHealth, onShowBrief, onReadNote, onOpenCard }: MachineDashboardProps & {
  item: AgendaItem
  notes: ReadonlySet<string>
  latest?: AgendaItem
}) {
  const { cardId, source } = item
  const body = markdownProse(item.body.slice(0, 8_000))
  const checklist = item.kind === 'Task' || item.kind === 'Card'
    ? [...body.matchAll(/^[ \t]*[-+*] \[([ xX])\] (\S[^\r\n]*)/gm)] : []
  const summary = item.check ? item.body : excerpt(checklist.length ? body.replace(/^[ \t]*[-+*] \[[ xX]\] .+$/gm, '') : body)
  const project = snapshot.plannerProjects?.find(project => project.name === item.project)
  const activityPath = project?.paths?.Activity
  const reason = item.kind === 'Task' ? ({
    Now: 'Marked Now in the task note.',
    Next: 'Queued next in the task note.',
    Blocked: 'The task note marks this work as blocked.',
    'Needs owner': 'The task note calls for an owner decision.',
    Done: 'Marked Done in the task note.',
  } as Record<string, string>)[item.status] : null
  return <>
    <p className="agenda-context">{item.check ? <HealthBadge status={item.check.status} />
      : item.status !== 'Preview' && <span>{item.status}</span>}{item.detail}</p>
    <h3>{item.title}</h3>
    {reason && <p>{reason}</p>}
    <div className="agenda-actions">
      {item.kind === 'Task' && <Button variant="primary" onClick={() => onShowBoard(item.path)}>View task on Kanban <ArrowRight /></Button>}
      {cardId && onOpenCard && <Button variant="primary" onClick={() => onOpenCard(cardId)}>Open card in Planner <ArrowRight /></Button>}
      {item.kind === 'Brief' && <Button variant="primary" onClick={() => onShowBrief(item.path)}>Open brief <ArrowRight /></Button>}
      {item.check && <Button variant="primary" onClick={onShowHealth}>View health <ArrowRight /></Button>}
      {onReadNote && notes.has(item.path) && <Button variant="ghost" onClick={() => onReadNote(item.path)}>
        <FileText />{item.kind === 'Task' ? 'Task note' : 'Read evidence'}
      </Button>}
      {source && (onReadNote && notes.has(source)
        ? <Button onClick={() => onReadNote(source, item.fragment)}>Read source</Button>
        : <span className="muted">Source unavailable</span>)}
    </div>
    {(summary || !checklist.length) && <p>{summary || 'No further detail is recorded.'}</p>}
    {checklist.length > 0 && <div className="agenda-project">
      <h4>Checklist preview</h4>
      <ul>{checklist.slice(0, 4).map(([, mark, text], index) =>
        <li key={index}>{mark === ' ' ? 'Open' : 'Checked'} · {text}</li>)}</ul>
      {checklist.length > 4 && <p>Open the source for more items.</p>}
    </div>}
    {item.check && <p className="muted">Recorded result only. Live system status is unknown.</p>}
    <p className="mono agenda-path">{item.path}</p>
    {project && <div className="agenda-project">
      <h4>{project.name}</h4>
      {project.purpose && <p>{excerpt(project.purpose)}</p>}
      {latest && <p>Latest activity · {latest.detail} · {latest.title}</p>}
      {activityPath && onReadNote && notes.has(activityPath)
        ? <Button variant="ghost" onClick={() => onReadNote(activityPath)}>Open project activity <ArrowRight /></Button>
        : !activityPath && <p className="muted">Project activity index unavailable.</p>}
    </div>}
  </>
}

function MachineAgenda(props: MachineDashboardProps) {
  const { snapshot, onShowBoard, onShowBrief, onShowHealth } = props
  const today = useCalendarDay()
  const [date, setDate] = useState('')
  const [key, setKey] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const preview = useRef<HTMLHeadingElement>(null)
  const day = date || today
  const current = day === today
  const notes = useMemo(() => new Set([...snapshot.machineNotes ?? [], ...snapshot.humanNotes].map(note => note.path)), [snapshot])
  const activity = useMemo(() => projectActivity(snapshot.machineNotes ?? []), [snapshot.machineNotes])
  const { cards, tasks, blockers, checks, briefs, entries } = useMemo(
    () => agendaFor(snapshot, day, today, activity), [snapshot, day, today, activity])
  const groups = [cards, tasks, blockers, checks, briefs, entries]
  const choice = key ? groups.map(group => group.find(item => item.key === key)).find(Boolean) : undefined
  const selected = choice ?? cards.find(card => !['Waiting', 'Done'].includes(card.status))
    ?? tasks.find(task => task.status !== 'Done') ?? blockers[0] ?? groups.find(group => group.length)?.[0]
  const latest = current && selected?.project && selected.kind !== 'Activity'
    ? entries.find(entry => entry.project === selected.project) : undefined
  const selection = {
    selected: selected?.key,
    onSelect: (key: string, button: HTMLButtonElement) => {
      setKey(key)
      trigger.current = button
      requestAnimationFrame(() => preview.current?.focus())
    },
  }
  function changeDate(value: string) {
    setDate(value === today ? '' : value)
    setKey('')
    trigger.current = null
  }
  return (
    <div className="machine-agenda">
      <div className="machine-section-header agenda-date">
        <time dateTime={day} aria-live="polite">{dayLabel(day)}</time>
        {!current && <Button variant="ghost" onClick={event => {
          const agenda = event.currentTarget.closest('.machine-agenda')
          changeDate(today)
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) agenda?.querySelector<HTMLButtonElement>('[aria-current="date"]')?.focus()
          })
        }}>Back to today</Button>}
      </div>
      <WeekStrip day={day} today={today} onChange={changeDate} />
      {!current && <p className="muted">Dates from the latest scan. Task and card statuses are current, not historical.</p>}
      {snapshot.planningBlocked?.Machine && <p role="status">{snapshot.planningBlocked.Machine}</p>}
      <div className="agenda-columns">
        <div className="machine-surface agenda-list" key={day}>
          <AgendaGroup label="Planner" icon={CalendarDays} items={cards} {...selection} />
          <AgendaGroup label={current ? 'Project tasks' : 'Dated project tasks'} icon={ListChecks} items={tasks} {...selection}
            empty={!cards.length && !blockers.length ? 'No matching tasks or planner cards in this scan.' : undefined}
            action={<Button variant="ghost" onClick={() => onShowBoard()}>
              {tasks.length ? `${tasks.length} on Kanban` : 'View Kanban'} <ArrowRight />
            </Button>} />
          <AgendaGroup label="Blockers" icon={TriangleAlert} items={blockers} {...selection}
            action={<Button variant="ghost" onClick={onShowHealth}>{blockers.length} blocked <ArrowRight /></Button>} />
          <AgendaGroup label="System health" icon={Activity} items={checks} {...selection}
            empty={current ? 'No health report found.' : 'No matching reports in the latest checks.'}
            action={<Button variant="ghost" onClick={onShowHealth}>
              All checks {snapshot.health.length > 0 && <span>{snapshot.health.length}</span>} <ArrowRight />
            </Button>} />
          <AgendaGroup label="Latest daily brief" icon={NotebookPen} items={briefs} {...selection}
            empty={current ? 'No daily brief found.' : 'The latest brief does not match this date.'}
            action={briefs.length > 0 && <Button variant="ghost" onClick={() => onShowBrief(briefs[0].path)}>Read brief <ArrowRight /></Button>} />
          <AgendaGroup label="Project activity" icon={History} items={entries} {...selection} empty="No matching dated activity notes." />
        </div>
        <section id="agenda-preview" className="machine-surface agenda-preview" aria-labelledby="agenda-preview-heading">
          <h2 id="agenda-preview-heading" tabIndex={-1} ref={preview}>
            <ListChecks size={18} aria-hidden="true" />{selected ? `${selected.kind} preview` : 'Preview'}
          </h2>
          {selected ? <Preview {...props} notes={notes} item={selected} latest={latest} />
            : <p className="muted">No matching records. Choose another day.</p>}
          {choice && <Button variant="ghost" onClick={() => trigger.current?.focus()}><ChevronLeft />Back to agenda</Button>}
        </section>
      </div>
    </div>
  )
}

export function MachineDashboard(props: MachineDashboardProps) {
  return <MachineAgenda key={props.snapshot.vaultId} {...props} />
}
