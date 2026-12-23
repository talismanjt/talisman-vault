import { ErrorMessage } from '@/components/shared/feedback'
import { NativeSelect } from '@/components/ui/native-select'
import { useMemo, useRef, useState } from 'react'
import type { PlanningDraft, PlanningRecord } from '../../../shared/contracts'
import {
  editPattern, patternAt, queueOccurrences, setException, type Occurrence, type Pattern, type Recurrence,
} from '../../../shared/recurrence'
import { resolveWallTime, shiftDay } from '../../../shared/scheduling'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import './series.css'

const frequencies = { daily: 'Daily', weekdays: 'Selected weekdays', weekly: 'Weekly', monthly: 'Monthly' }
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const first = '0001-01-01'
const last = '9998-12-31'

function PatternFields({ value, change, optional }: {
  value?: Pattern
  change: (pattern: Pattern) => void
  optional?: { clear: () => void; disabled: boolean }
}) {
  return <>
    <label className="planner-field">Repeat
      <NativeSelect controlSize="lg" value={value?.frequency ?? ''} disabled={optional?.disabled}
        onChange={event => {
          const frequency = event.target.value as Pattern['frequency'] | ''
          if (!frequency) optional?.clear()
          else change(frequency === 'weekdays' ? { frequency, weekdays: [1, 2, 3, 4, 5] } : { frequency })
        }}>
        {optional && <option value="">Does not repeat</option>}
        {Object.entries(frequencies).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </NativeSelect>
    </label>
    {value?.frequency === 'weekdays' && <div role="group" aria-label="Repeat on" className="series-weekdays">
      {[1, 2, 3, 4, 5, 6, 0].map(day => {
        const checked = value.weekdays.includes(day)
        return <Button key={day} aria-pressed={checked} disabled={checked && value.weekdays.length === 1}
          onClick={() => change({ frequency: 'weekdays', weekdays: checked
            ? value.weekdays.filter(d => d !== day) : [...value.weekdays, day] })}>{weekdays[day]}</Button>
      })}
    </div>}
  </>
}

export function SeriesEditor({ draft, onChange }: { draft: PlanningDraft; onChange: (next: PlanningDraft) => void }) {
  const { recurrence: rule, scheduledDay } = draft
  const update = (recurrence?: Recurrence) => onChange({ ...draft, recurrence })
  return <div className="series-editor">
    {!!rule && (!!rule.changes?.length || !!rule.exceptions?.length) && <p>
      Changing the pattern replaces later patterns and moves. Turning repeats off removes the history on save.
    </p>}
    <PatternFields value={rule} optional={{ clear: () => update(), disabled: !scheduledDay && !rule }}
      change={pattern => update(rule
        ? { ...editPattern({ ...rule, until: undefined }, pattern), until: rule.until }
        : { ...pattern, mode: 'scheduled' })} />
    {!scheduledDay && <p>Set a scheduled day to repeat this card.</p>}
    {rule && <>
      <div className="planner-fields">
        <label className="planner-field">Repeat from
          <NativeSelect controlSize="lg" value={rule.mode}
            onChange={event => update({ ...rule, mode: event.target.value as Recurrence['mode'] })}>
            <option value="scheduled">Scheduled dates</option>
            <option value="completion">Last completion</option>
          </NativeSelect>
        </label>
        <label className="planner-field">Repeat until (inclusive)
          <Input type="date" min={scheduledDay || first} max={last} value={rule.until ?? ''}
            onChange={event => update({ ...rule, until: event.target.value || undefined })} />
        </label>
      </div>
      <p>{rule.frequency === 'weekdays' && 'Starts on the first selected weekday on or after the scheduled day. '}
        {rule.mode === 'completion' ? 'Only the next date appears. Complete or skip it to advance.' :
        'Missed dates stay open until completed or skipped.'} Use Repeating work for individual dates. Done ends the whole series.</p>
    </>}
  </div>
}

type SeriesCard = PlanningRecord & { recurrence: Recurrence }
type Row = { card: SeriesCard; occurrence: Occurrence; localDay: string }
type Save = (card: SeriesCard, next: () => Recurrence, message: string) => Promise<void>

function EditOccurrence({ row, save, cancel, disabled }: {
  row: Row; save: Save; cancel: () => void; disabled: boolean
}) {
  const { card, occurrence: { originalDay, scheduledDay } } = row
  const [scope, setScope] = useState('one')
  const [to, setTo] = useState(scheduledDay)
  const [pattern, setPattern] = useState<Pattern>(() => patternAt(card.recurrence, originalDay))
  const invalid = scope === 'one' && to && card.scheduledTime &&
    resolveWallTime(to, card.scheduledTime, card.timeZone ?? '').length !== 1
  return <form className="series-editor" onSubmit={event => {
    event.preventDefault()
    void save(card, () => scope === 'one' ? setException(card.recurrence, { type: 'move', day: originalDay, to })
      : editPattern(card.recurrence, pattern, scope === 'future' ? originalDay : undefined), 'Repeat updated.')
  }}>
    <label className="planner-field">Edit
      <NativeSelect controlSize="lg" value={scope} disabled={disabled} onChange={event => {
        setScope(event.target.value)
        setPattern(event.target.value === 'all' ? card.recurrence : patternAt(card.recurrence, originalDay))
      }}>
        <option value="one">This occurrence only</option>
        <option value="future">This and future occurrences</option>
        <option value="all">All occurrences</option>
      </NativeSelect>
    </label>
    {scope === 'one' ? <label className="planner-field">Move to
      <Input type="date" required min={first} max={last} value={to} disabled={disabled}
        onChange={event => setTo(event.target.value)} />
    </label> : <>
      <PatternFields value={pattern} change={setPattern} />
      <p>Replace the pattern and any moves from {scope === 'all' ? card.scheduledDay : originalDay}.
        Completed and skipped dates stay recorded.</p>
    </>}
    {invalid && <ErrorMessage>This time is missing or repeated in {card.timeZone}. Choose another day.</ErrorMessage>}
    <div className="series-actions">
      <Button type="submit" variant="primary" disabled={disabled || !!invalid}>Save repeat</Button>
      <Button onClick={cancel} disabled={disabled}>Cancel</Button>
    </div>
  </form>
}

function QueueRow({ row, today, save, disabled }: { row: Row; today: string; save: Save; disabled: boolean }) {
  const [editing, setEditing] = useState(false)
  const { card, occurrence: { originalDay: day, scheduledDay, scheduledTime, timeZone, invalidTime } } = row
  const seriesToday = () => timeZone ? new Date().toLocaleDateString('sv-SE', { timeZone }) : today
  return <li>
    <div>
      <strong>{card.title}</strong>
      <p>{row.localDay !== scheduledDay && `Local day ${row.localDay} · `}
        <time dateTime={scheduledDay}>{scheduledDay}</time>{scheduledTime && ` · ${scheduledTime} ${timeZone}`}
        {day !== scheduledDay && ` · Moved from ${day}`}</p>
      {invalidTime && <p className="series-warning">Clock change: time missing or repeated. Move or skip this date. No reminder.</p>}
    </div>
    {editing ? <EditOccurrence row={row} save={save} disabled={disabled} cancel={() => setEditing(false)} /> :
      <div className="series-actions">
        <Button disabled={disabled} onClick={() => void save(card, () => {
          return setException(card.recurrence, { type: 'complete', day, completedOn: seriesToday() })
        }, 'Occurrence completed. Card status unchanged.')}>
          Complete occurrence
        </Button>
        <Button disabled={disabled} onClick={() => void save(card, () =>
          setException(card.recurrence, { type: 'skip', day }), 'Occurrence skipped.')}>Skip</Button>
        <Button disabled={disabled || scheduledDay === last} title="One day after this date or today, whichever is later" onClick={() => {
          const now = seriesToday()
          const to = shiftDay(scheduledDay > now ? scheduledDay : now, 1)
          void save(card, () => {
            if (scheduledTime && resolveWallTime(to, scheduledTime, timeZone ?? '').length !== 1) {
              throw new Error('That time is missing or repeated on the next day. Use Edit to choose another date.')
            }
            return setException(card.recurrence, { type: 'move', day, to })
          }, `Snoozed until ${to}.`)
        }}>Snooze +1 day</Button>
        <Button onClick={() => setEditing(true)} disabled={disabled}>Edit</Button>
      </div>}
  </li>
}

const tabs = ['Upcoming', 'Missed', 'History'] as const
const pageSize = 12

export function SeriesQueue({ records, today, busy, onSave }: {
  records: readonly PlanningRecord[]
  today: string
  busy: boolean
  onSave: (draft: PlanningDraft, previous: PlanningRecord) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<typeof tabs[number]>('Upcoming')
  const [offset, setOffset] = useState(0)
  const [limit, setLimit] = useState(pageSize)
  const [notice, setNotice] = useState({ message: '', error: false })
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const feedback = useRef<HTMLParagraphElement>(null)
  const missed = tab === 'Missed'
  const from = shiftDay(today, (missed ? -offset - 1 : offset) * 31)
  const through = shiftDay(from, 30)
  const cards = useMemo(() => records.filter((card): card is SeriesCard => !!card.recurrence), [records])
  const rows = useMemo(() => {
    if (!open || tab === 'History') return []
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const entries = cards.flatMap(card => queueOccurrences(card, from, through, zone))
    return entries.sort((a, b) => (missed ? -1 : 1) * (a.localDay.localeCompare(b.localDay)
      || (a.occurrence.instant ?? Number.MIN_SAFE_INTEGER) - (b.occurrence.instant ?? Number.MIN_SAFE_INTEGER)))
  }, [cards, open, tab, from, through, missed])
  const history = useMemo(() => {
    if (!open || tab !== 'History') return []
    return cards.flatMap(card => (card.recurrence.exceptions ?? []).flatMap(item => item.type === 'move' ? [] :
      [{ card, day: item.day, completedOn: item.type === 'complete' ? item.completedOn : undefined }]))
      .sort((a, b) => (b.completedOn ?? b.day).localeCompare(a.completedOn ?? a.day))
  }, [cards, open, tab])
  const count = tab === 'History' ? history.length : rows.length
  const save: Save = async (card, next, message) => {
    if (busy || lock.current) return
    lock.current = true
    setPending(true)
    try {
      const draft: Partial<PlanningRecord> = { ...card, recurrence: next() }
      delete draft.id
      delete draft.revision
      delete draft.path
      await onSave(draft as PlanningDraft, card)
      setNotice({ message: `${card.title} · ${message}`, error: false })
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : 'Could not save this occurrence.', error: true })
    } finally {
      setPending(false)
      lock.current = false
      feedback.current?.focus({ preventScroll: true })
    }
  }
  function navigate(next: typeof tab, period = 0) {
    setTab(next)
    setOffset(period)
    setLimit(pageSize)
    setNotice({ message: '', error: false })
  }
  return <details className="planner-expansion series-queue" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Repeating work · {cards.length} {cards.length === 1 ? 'card' : 'cards'}</summary>
    <div className="series-body">
      <p>Complete one occurrence here. Moving a card to Done ends its whole series.</p>
      <div className="series-actions">
        {tabs.map(name => <Button key={name} aria-pressed={tab === name} onClick={() => navigate(name)}>{name}</Button>)}
      </div>
      {tab !== 'History' && <div className="series-actions">
        <Button disabled={!offset} onClick={() => navigate(tab, offset - 1)}>Nearer today</Button>
        <span>{from} – {through}</span>
        <Button disabled={missed ? shiftDay(from, -31) < first : shiftDay(through, 31) > last}
          onClick={() => navigate(tab, offset + 1)}>{missed ? 'Earlier' : 'Later'}</Button>
      </div>}
      <p ref={feedback} tabIndex={-1} role={notice.error ? 'alert' : 'status'}>{notice.message}</p>
      {!count && <p>{tab === 'History' ? 'No completed or skipped dates.' : 'No open occurrences in this period.'}</p>}
      <ul>
        {rows.slice(0, limit).map(row => <QueueRow key={`${row.occurrence.id}:${row.card.revision}`} row={row}
          today={today} save={save} disabled={busy || pending} />)}
        {history.slice(0, limit).map(({ card, day, completedOn }) => <li key={`${card.id}:${day}`}>
          <strong>{card.title}</strong><p>{day} · {completedOn ? `Completed ${completedOn}` : 'Skipped'}</p>
        </li>)}
      </ul>
      {count > limit && <Button onClick={() => setLimit(limit + pageSize)}>Show more ({count - limit} remaining)</Button>}
    </div>
  </details>
}
