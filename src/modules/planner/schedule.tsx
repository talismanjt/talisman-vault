import { Input } from '@/components/ui/input'
import { EmptyState, ErrorMessage } from '@/components/shared/feedback'
import { ChevronLeft, ChevronRight, Clock3, Folder } from 'lucide-react'
import { useId, useMemo, useRef, useState, type DragEvent } from 'react'
import type { PlanningDraft, PlanningRecord } from '../../../shared/contracts'
import { scheduledOccurrences } from '../../../shared/recurrence'
import {
  calendarDays, clockLabel, shiftDay, shiftMonth, type ScheduleBlock, type ScheduleDay,
} from '../../../shared/scheduling'
import { Button } from '@/components/ui/button'
import './schedule.css'

export type ScheduleChange = Pick<PlanningDraft, 'scheduledDay' | 'scheduledTime' | 'timeZone'>

interface ScheduleProps {
  view: 'Week' | 'Month'
  records: PlanningRecord[]
  selected: string
  today: string
  zone: string
  busy: boolean
  preferenceKey: string
  onSelect: (date: string) => void
  onEdit: (record: PlanningRecord, trigger: HTMLElement, change?: ScheduleChange) => void
}

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const shortDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const period = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateValue = (date: string) => new Date(`${date}T00:00:00Z`)
const localDragType = 'application/x-talisman-planner'

export function durationLabel(minutes?: number) {
  if (minutes === undefined) return 'No estimate'
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`
}

function readCapacity(key: string) {
  try {
    const minutes = Number(localStorage.getItem(key))
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440) return minutes
  } catch { /* Local preferences are optional. */ }
  return 360
}

function loadLabel(day: ScheduleDay, capacity: number) {
  return `${durationLabel(day.minutes)} / ${durationLabel(capacity)}${day.minutes > capacity ? ' · Over capacity' : ''}`
    + (day.unknown ? ` · ${day.unknown} without estimates` : '')
}

// Short starts and overlapping blocks share a horizontally scrollable
// cluster instead of covering one another or shifting the time axis.
function clusters(blocks: ScheduleBlock[]) {
  const groups: { start: number; end: number; items: ScheduleBlock[] }[] = []
  for (const block of blocks) {
    const last = groups.at(-1)
    const end = Math.max(block.end, block.start + 50)
    if (last && block.start < last.end) {
      last.end = Math.max(last.end, end)
      last.items.push(block)
    } else groups.push({ start: block.start, end, items: [block] })
  }
  return groups
}

export function PlannerSchedule({ view, records, selected, today, zone, busy, preferenceKey, onSelect, onEdit }: ScheduleProps) {
  const month = view === 'Month'
  const dates = useMemo(() => calendarDays(selected, month), [selected, month])
  const { days, invalid, series } = useMemo(() => scheduledOccurrences(records, dates, zone), [records, dates, zone])
  const current = days.get(selected)!
  const unscheduled = records.filter(card => !card.scheduledDay && card.status !== 'Done')
  const capacityKey = `${preferenceKey}:capacity`
  const [capacity, setCapacity] = useState(() => readCapacity(capacityKey))
  const [capacityInput, setCapacityInput] = useState(String(capacity))
  const capacityHelp = useId()
  const badCapacity = !Number.isInteger(Number(capacityInput)) || Number(capacityInput) < 1 || Number(capacityInput) > 1440
  const [storageFailed, setStorageFailed] = useState(false)
  const drag = useRef<{ card: PlanningRecord; trigger: HTMLElement } | null>(null)
  const [target, setTarget] = useState('')
  const blocks = Array.from(days.values()).flatMap(value => value.blocks)
  let start = 480
  let end = 1020
  for (const block of blocks) {
    start = Math.min(start, Math.floor(block.start / 60) * 60)
    end = Math.max(end, Math.ceil(block.end / 60) * 60, block.start + 50)
  }
  const hours = Array.from({ length: Math.ceil((Math.min(end, 1440) - start) / 60) }, (_, i) => clockLabel(start + i * 60))

  function navigate(delta: number) {
    const date = month ? shiftMonth(selected, delta) : shiftDay(selected, 7 * delta)
    if (/^\d{4}-/.test(date) && date >= '0001-01-01' && date <= '9998-12-31') onSelect(date)
  }

  function resetDrag() {
    drag.current = null
    setTarget('')
  }

  function cardButton(card: PlanningRecord, mode: 'tray' | 'block' | 'row', block?: ScheduleBlock) {
    const tray = mode === 'tray'
    const source = series.get(card.id) ?? card
    const time = block ? `${block.continued ? 'Continues · ' : ''}${clockLabel(block.start)}` : tray ? '' : 'All day'
    const schedule = `${time ? `${time} · ` : ''}${card.status} · ${durationLabel(card.estimateMinutes)}`
    const warning = block?.conflict ? 'Overlap · ' : ''
    return (
      <Button variant="item" key={card.id} type="button" className={`schedule-card schedule-${mode}`} data-planner-item={card.id} disabled={busy}
        data-status={card.status} data-conflict={block?.conflict || undefined} data-schedule-id={source.id}
        data-tall={block && block.end - block.start >= 85 || undefined}
        draggable={!busy && !card.recurrence} aria-label={`${tray ? 'Schedule' : card.recurrence ? 'Edit series' : 'Edit'} ${card.title} · ${warning}${schedule}`}
        title={`${card.title} · ${warning}${schedule}${card.timeZone && card.timeZone !== zone ? ` · ${card.scheduledTime} ${card.timeZone}` : ''}`}
        onDragStart={event => {
          if (card.recurrence) { event.preventDefault(); return }
          drag.current = { card, trigger: event.currentTarget }
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData(localDragType, 'schedule')
        }}
        onDragEnd={resetDrag}
        onClick={event => onEdit(source, event.currentTarget, tray ? { scheduledDay: selected } : undefined)}>
        {tray && <span><Folder aria-hidden="true" size={13} />{card.linkedProject?.split('/').at(-1) || card.kind} · {card.status}</span>}
        <strong>{card.recurrence && '↻ '}{card.title}</strong>
        <span>{tray && <Clock3 aria-hidden="true" size={13} />}{warning}{tray ? durationLabel(card.estimateMinutes) : schedule}</span>
      </Button>
    )
  }

  function dropZone(date: string, timeline = false) {
    return {
      'data-drop': target === date || undefined,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!drag.current || busy || !event.dataTransfer.types.includes(localDragType)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setTarget(date)
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const item = drag.current
        resetDrag()
        if (!item || busy || !event.dataTransfer.types.includes(localDragType)) return
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        const minutes = Math.floor((event.clientY - rect.top) / rect.height * (end - start) / 15) * 15 + start
        const change: ScheduleChange = { scheduledDay: date }
        if (timeline) {
          change.scheduledTime = clockLabel(Math.min(1425, Math.max(0, minutes)))
          change.timeZone = zone
        }
        // A drop is a proposal, never a write. Retain the captured revision
        // so a concurrent change still reaches the usual conflict check.
        onEdit(item.card, item.trigger, change)
      },
    }
  }

  const selectedLabel = shortDate.format(dateValue(selected))
  return (
    <div className="schedule-layout">
      <section className="planner-surface schedule-main" aria-label={`${view} schedule`}>
        <div className="schedule-navigation">
          <h3 aria-live="polite">{month ? monthName.format(dateValue(selected))
            : period.formatRange(dateValue(dates[0]), dateValue(dates[6]))}</h3>
          <div>
            <Button variant="ghost" size="icon" aria-label={`Previous ${view.toLowerCase()}`} onClick={() => navigate(-1)}><ChevronLeft /></Button>
            <Button onClick={() => onSelect(today)}>Today</Button>
            <Button variant="ghost" size="icon" aria-label={`Next ${view.toLowerCase()}`} onClick={() => navigate(1)}><ChevronRight /></Button>
          </div>
        </div>
        <div className={month ? 'schedule-month' : 'schedule-week'}>
          {month && weekdays.map(label => <strong key={label}>{label}</strong>)}
          {dates.map((date, index) => {
            const info = days.get(date)!
            const count = info.allDay.length + info.blocks.length
            const overlap = info.blocks.some(block => block.conflict)
            const label = `${shortDate.format(dateValue(date))} · ${count} cards · ${loadLabel(info, capacity)}`
              + (overlap ? ' · Overlap' : '')
            return <Button variant="item" type="button" key={date} className="schedule-day" {...dropZone(date)}
              aria-label={label} aria-current={date === today ? 'date' : undefined} aria-pressed={date === selected}
              title={label} data-outside={month && date.slice(0, 7) !== selected.slice(0, 7) || undefined}
              data-over={info.minutes > capacity || overlap || undefined} onClick={() => onSelect(date)}>
              {!month && weekdays[index]}
              <strong>{Number(date.slice(-2))}</strong>
              <span>{month ? (count ? `${count} ${count === 1 ? 'card' : 'cards'}` : '—')
                : <>{durationLabel(info.minutes)}<span className="schedule-limit"> / {durationLabel(capacity)}</span></>}
                {(info.minutes > capacity || overlap) && ' !'}</span>
              <span className="schedule-meter"><span style={{ width: `${Math.min(100, info.minutes / capacity * 100)}%` }} /></span>
            </Button>
          })}
        </div>
        {invalid.map(card => <Button key={card.id} disabled={busy} onClick={event => onEdit(series.get(card.id) ?? card, event.currentTarget)}>
          Check time or zone · {card.title}
        </Button>)}
        {!month && <>
          {Array.from(days.values()).some(value => value.allDay.length) && <div className="schedule-grid schedule-all-day">
            <span>All day</span>
            {dates.map(date => <div key={date} data-selected={selected === date}
              role="group" aria-label={`${shortDate.format(dateValue(date))} all-day cards`}>
              {days.get(date)!.allDay.map(card => cardButton(card, 'row'))}
            </div>)}
          </div>}
          <div className="schedule-grid schedule-time" style={{ height: end - start }}>
            <div aria-hidden="true">{hours.map(hour => <div className="mono" key={hour}>{hour}</div>)}</div>
            {dates.map(date => <div key={date} data-selected={selected === date} className="schedule-track"
              role="group" aria-label={`${shortDate.format(dateValue(date))} time blocks in ${zone}`} {...dropZone(date, true)}>
              {clusters(days.get(date)!.blocks).map(group => (
                <div key={group.start} className="schedule-cluster" style={{ top: group.start - start, height: group.end - group.start }}>
                  {group.items.map(block => <div key={block.card.id} style={{
                    marginTop: block.start - group.start, height: Math.max(50, block.end - block.start),
                  }}>{cardButton(block.card, 'block', block)}</div>)}
                </div>
              ))}
            </div>)}
          </div>
        </>}
        <div className="schedule-summary" role="status">
          <strong>{selectedLabel} · {loadLabel(current, capacity)}</strong>
          {!!series.size && <span>↻ opens the whole series. Use the repeat queue below to change one date.</span>}
          {current.blocks.some(block => block.conflict) && <span>Overlap: two or more open cards share time.</span>}
        </div>
        {month && <div className="schedule-list">
          {current.allDay.map(card => cardButton(card, 'row'))}
          {current.blocks.map(block => cardButton(block.card, 'row', block))}
          {!current.allDay.length && !current.blocks.length && <EmptyState className="planner-empty">No matching cards scheduled on this day.</EmptyState>}
        </div>}
        <div className="schedule-preferences">
          <label>Daily capacity (minutes)
            <Input controlSize="default" type="number" min="1" max="1440" step="1" required value={capacityInput}
              aria-invalid={badCapacity} aria-describedby={badCapacity ? capacityHelp : undefined}
              onChange={event => {
                const input = event.currentTarget
                setCapacityInput(input.value)
                if (!input.validity.valid) return
                setCapacity(input.valueAsNumber)
                try { localStorage.setItem(capacityKey, input.value) }
                catch { setStorageFailed(true) }
              }} />
          </label>
          {badCapacity && <ErrorMessage id={capacityHelp}>Enter a whole number from 1 to 1,440. Using {capacity} minutes for now.</ErrorMessage>}
          {storageFailed && <span role="status">Capacity changed for this session only.</span>}
          <p>Workload and overlaps use visible, open cards with estimates. Times in {zone}.</p>
        </div>
      </section>
      <aside className="planner-surface schedule-unscheduled" aria-label="Unscheduled cards">
        <h3>Unscheduled <span className="planner-count mono">{unscheduled.length}</span></h3>
        <p>{unscheduled.length ? `Choose a card to set a time on ${selectedLabel}.` : 'No matching open cards left to schedule.'}</p>
        {unscheduled.map(card => cardButton(card, 'tray'))}
      </aside>
    </div>
  )
}
