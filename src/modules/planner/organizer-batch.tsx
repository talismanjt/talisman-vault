import { ErrorMessage } from '@/components/shared/feedback'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { History, RotateCcw } from 'lucide-react'
import { AlertDialog } from '@/components/ui/dialog'
import { useRef, useState } from 'react'
import { planningStatuses, type PlanningBatchChange, type PlanningBatchReceipt, type PlanningRecord } from '../../../shared/contracts'
import { resolveWallTime } from '../../../shared/scheduling'
import { Button } from '@/components/ui/button'
import type { OrganizerProps } from './organizer'
import { projectName, scheduleLabel } from './organizer-model'

export const selectionLimit = 100

type Props = Pick<OrganizerProps, 'busy' | 'history' | 'onBatch' | 'onUndo' | 'records' | 'view'> & {
  rows: readonly PlanningRecord[]
  selected: Map<string, PlanningRecord>
  onSelect: (next: Map<string, PlanningRecord>) => void
}
type Preview = {
  trigger: HTMLElement
  ids: string[]
} & ({ change: PlanningBatchChange } | { undo: PlanningBatchReceipt })

function changes(card: PlanningRecord, change: PlanningBatchChange) {
  return 'status' in change ? card.status !== change.status : card.scheduledDay !== change.scheduledDay
}

function localStamp(at: number) {
  return `${new Date(at).toLocaleString()} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`
}

export function BatchActions({ busy, history, records, rows, selected, onSelect, onBatch, onUndo, view }: Props) {
  const [action, setAction] = useState(view === 'Review' ? 'Rollover' : 'Status')
  const [status, setStatus] = useState<(typeof planningStatuses)[number]>('Planned')
  const [date, setDate] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const lock = useRef(false)
  const fallback = useRef<HTMLDivElement>(null)
  const historyToggle = useRef<HTMLElement>(null)
  const ids = new Set(rows.map(card => card.id))
  const hidden = (items: string[]) => items.filter(id => !ids.has(id)).length
  const unselected = rows.filter(card => !selected.has(card.id))
  const available = Math.min(unselected.length, selectionLimit - selected.size)
  const undo = preview && 'undo' in preview ? preview.undo : undefined
  const change = preview && 'change' in preview ? preview.change : undefined
  const current = new Map(records.map(card => [card.id, card]))
  const cards = preview?.ids.flatMap(id => current.get(id) ?? []) ?? []
  const affected = cards.filter(card => !change || changes(card, change))
  const targetDay = change && 'scheduledDay' in change ? change.scheduledDay : undefined
  const invalid = new Set(affected.filter(card => targetDay && card.scheduledTime &&
    resolveWallTime(targetDay, card.scheduledTime, card.timeZone ?? '').length !== 1))
  const stale = preview && (cards.length !== preview.ids.length || (undo
    ? !history.some(item => item.batchId === undo.batchId && item.revision === undo.revision && !item.undone)
    : cards.some(card => selected.get(card.id)?.revision !== card.revision)))
  const movingSeries = targetDay && affected.some(card => card.recurrence)
  const blocked = busy || pending || !!stale || !!invalid.size || !!movingSeries || !affected.length

  function open(next: Preview) {
    setError('')
    setNotice('')
    setPreview(next)
  }

  async function confirm() {
    if (!preview || blocked || lock.current) return
    lock.current = true
    setPending(true)
    setError('')
    try {
      if ('undo' in preview) await onUndo(preview.undo.batchId, preview.undo.revision)
      else await onBatch(affected.map(({ id, revision }) => ({ id, revision })), preview.change)
      onSelect(new Map())
      setNotice(`${undo ? 'Undid batch for' : 'Updated'} ${affected.length} ${affected.length === 1 ? 'card' : 'cards'}.`)
      setPreview(undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not apply this change. Check the cards and try again.')
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return <>
    <div className="organizer-actions" ref={fallback} tabIndex={-1}>
      <div className="organizer-controls">
        {view !== 'Timeline' && <>
          <Button disabled={busy || !available} onClick={() => {
            const next = new Map(selected)
            for (const card of unselected.slice(0, available)) next.set(card.id, card)
            onSelect(next)
          }}>
            {unselected.length > available && available
              ? selected.size ? `Select ${available} more` : `Select first ${available}` : 'Select visible'}
          </Button>
          <span role="status">{selected.size} selected · {hidden([...selected.keys()])} hidden
            {selected.size === selectionLimit && ' · Limit reached'}</span>
          {selected.size > 0 && <Button variant="ghost" disabled={busy} onClick={() => {
            onSelect(new Map())
            fallback.current?.focus()
          }}>Clear selection</Button>}
        </>}
      </div>
      <details className="organizer-history" onToggle={event => setShowHistory(event.currentTarget.open)}>
        <summary ref={historyToggle}><History size={16} aria-hidden="true" /> Batch history · {history.length}</summary>
        {!history.length && <p className="muted">No recorded batch changes in this workspace.</p>}
        {history.length === 100 && <p className="muted">Showing the latest 100 batches.</p>}
        {showHistory && [...history].sort((a, b) => b.at - a.at).map(item => <div key={item.batchId} className="organizer-history-row">
          <div><strong>{item.label}</strong>
            <p>{localStamp(item.at)}</p>
            <details>
              <summary>{item.ids.length} {item.ids.length === 1 ? 'card' : 'cards'} · {hidden(item.ids)} hidden</summary>
              <ul>{item.ids.map(id => <li key={id}>{current.get(id)?.title ?? `Unavailable card · ${id}`}</li>)}</ul>
            </details>
          </div>
          {item.undone ? <span>Undone</span> : <Button disabled={busy} aria-label={`Undo ${item.label}`}
            onClick={event => open({ undo: item, ids: item.ids, trigger: event.currentTarget })}>
            <RotateCcw aria-hidden="true" /> Undo
          </Button>}
        </div>)}
      </details>
      {!!selected.size && <div className="organizer-controls organizer-bulk" role="group" aria-label="Selected cards">
        <label>Action
          <NativeSelect value={action} disabled={busy} onChange={event => setAction(event.target.value)}>
            <option>Status</option><option>Rollover</option>
          </NativeSelect>
        </label>
        {action === 'Status' ? <label>New status
          <NativeSelect disabled={busy} value={status} onChange={event => setStatus(planningStatuses[event.target.selectedIndex])}>
            {planningStatuses.map(value => <option key={value}>{value}</option>)}
          </NativeSelect>
        </label> : <label>Roll over to
          <Input controlSize="default" type="date" required min="0001-01-01" max="9998-12-31" disabled={busy} value={date}
            onChange={event => setDate(event.target.value)} />
        </label>}
        <Button variant="primary" disabled={busy || (action === 'Rollover' && (!/^\d{4}-\d\d-\d\d$/.test(date)
          || date < '0001-01-01' || date > '9998-12-31'))}
          onClick={event => open({
            ids: [...selected.keys()], trigger: event.currentTarget,
            change: action === 'Rollover' ? { scheduledDay: date } : { status },
          })}>{action === 'Rollover' ? 'Preview rollover' : 'Preview status change'}</Button>
      </div>}
    </div>
    <p className={notice ? 'planner-message' : 'sr-only'} role="status">{notice}</p>
    {preview && <AlertDialog.Root open onOpenChange={open => { if (!open && !lock.current) setPreview(undefined) }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="planner-overlay" />
        <AlertDialog.Content className="planner-dialog organizer-preview" onCloseAutoFocus={event => {
          event.preventDefault()
          const trigger = preview.trigger
          const target = trigger.isConnected && !trigger.matches(':disabled') ? trigger
            : undo ? historyToggle.current : fallback.current
          target?.focus()
        }}>
          <AlertDialog.Title>{undo ? `Undo ${undo.label}?` : targetDay ? `Roll over to ${targetDay}?`
            : change && 'status' in change ? `Change status to ${change.status}?` : 'Review changes'}</AlertDialog.Title>
          <AlertDialog.Description className="planner-dialog-description">
            {preview.ids.length} selected · {hidden(preview.ids)} hidden · {affected.length} affected
            {' '}({hidden(affected.map(card => card.id))} hidden).
            {undo ? ' Restore the previous values from this batch. Later edits will not be overwritten.'
              : ' Deadlines and goal dates stay unchanged. Times and time zones stay unchanged.'}
          </AlertDialog.Description>
          <p className="muted">Local time: {localStamp(Date.now())}</p>
          {movingSeries && <ErrorMessage>Deselect recurring cards. Move individual dates in the repeat queue.</ErrorMessage>}
          <ul aria-label="Cards in this change" tabIndex={0}>
            {preview.ids.map(id => {
              const card = current.get(id)
              if (!card) return <li key={id}>Unavailable card · {id}</li>
              return <li key={id}>
                <strong>{card.title}</strong> · {projectName(card)}{!ids.has(id) && ' · Hidden'}
                {card.recurrence && <p>Repeating · Done ends the entire series.</p>}
                <p>Status: {card.status}{change && 'status' in change && changes(card, change) && ` → ${change.status}`}</p>
                <p>Schedule: {scheduleLabel(card)}{targetDay && card.scheduledDay !== targetDay && ` → ${scheduleLabel(card, targetDay)}`}</p>
                <p>Deadline: {card.due || 'None'} · Goal date: {card.goalDate || 'None'}</p>
                {change && !changes(card, change) && <p>Already set · skipped</p>}
                {invalid.has(card) && <p className="organizer-warning">This time is missing or ambiguous on the new day.</p>}
              </li>
            })}
          </ul>
          {stale ? <ErrorMessage>Cards or history changed. Cancel and check your selection again.</ErrorMessage>
            : invalid.size ? <ErrorMessage>Choose a different day or edit the flagged times first.</ErrorMessage>
              : !affected.length ? <p role="status">Nothing to change.</p> : null}
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="planner-actions planner-dialog-actions">
            <AlertDialog.Cancel asChild><Button disabled={pending}>Cancel</Button></AlertDialog.Cancel>
            <Button variant="primary" disabled={blocked} onClick={confirm}>
              {pending ? 'Saving…' : undo ? 'Confirm undo' : targetDay ? 'Confirm rollover' : 'Confirm status change'}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>}
  </>
}
