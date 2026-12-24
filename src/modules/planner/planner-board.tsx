import { CalendarDays, CheckCircle2, Clock3, Inbox, ListChecks, Plus, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { planningStatuses, type PlanningDraft, type PlanningRecord, type PlanningStatus } from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { AlertDialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { PlannerError } from './planner-fields'
import { NativeSelect } from '@/components/ui/native-select'
import { compareCards } from './planner-card'
import type { useLanePreferences } from './portfolio'
import type { usePlannerDrag } from './use-planner-drag'

const lanes = {
  Inbox: { icon: Inbox, description: 'Captured, not sorted yet.' },
  Planned: { icon: CalendarDays, description: 'Decided, not started.' },
  Active: { icon: ListChecks, description: 'Getting attention now.' },
  Waiting: { icon: Clock3, description: 'On hold or waiting on something.' },
  Done: { icon: CheckCircle2, description: 'Finished or resolved.' },
} satisfies Record<PlanningStatus, { icon: typeof Inbox; description: string }>

export interface LaneDrafts {
  laneDrafts?: Partial<Record<PlanningStatus, PlanningDraft>>
  changeLaneDraft: (status: PlanningStatus, draft?: PlanningDraft) => void
}

interface PlannerBoardProps extends LaneDrafts {
  headingId: string
  records: readonly PlanningRecord[]
  byStatus: ReadonlyMap<PlanningStatus, readonly PlanningRecord[]>
  laneSettings: Pick<ReturnType<typeof useLanePreferences>, 'order' | 'limits'>
  compactLane: PlanningStatus
  onSelectLane: (status: PlanningStatus) => void
  busy: boolean
  draftFor: (status: PlanningStatus) => PlanningDraft
  onQuickSave: (draft: PlanningDraft) => Promise<void>
  onDetails: (draft: PlanningDraft, trigger: HTMLElement) => void
  workspace: 'Human' | 'Machine'
  drag: ReturnType<typeof usePlannerDrag>
  renderCard: (record: PlanningRecord) => ReactNode
}

type ComposeProps = LaneDrafts & Pick<PlannerBoardProps, 'busy' | 'draftFor' | 'onQuickSave' | 'onDetails' | 'workspace'>

function LaneComposer({ status, empty, busy, draftFor, laneDrafts, changeLaneDraft, onQuickSave, onDetails, workspace }: ComposeProps & {
  status: PlanningStatus; empty: boolean
}) {
  const draft = laneDrafts?.[status]
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState(false)
  const add = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  function cancel() {
    if (draft?.title.trim()) {
      setDiscard(true)
      return
    }
    reset()
  }
  function reset() {
    setDiscard(false)
    changeLaneDraft(status)
    setError('')
    add.current?.focus()
  }
  function begin() {
    if (!draft) changeLaneDraft(status, draftFor(status))
    requestAnimationFrame(() => input.current?.focus())
  }
  async function save() {
    if (!draft?.title.trim() || busy) return
    setError('')
    try {
      await onQuickSave({ ...draft, title: draft.title.trim() })
      changeLaneDraft(status)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the card. Try again.')
      requestAnimationFrame(() => input.current?.focus())
    }
  }
  return <>
    <Button variant="ghost" size="icon" className="planner-lane-add" ref={add} disabled={busy}
      aria-label={`Add card to ${status}`} title={`Add card to ${status}`} aria-expanded={!!draft} onClick={begin}>
      <Plus />
    </Button>
    {draft ? <form className="planner-composer" aria-label={`Quick add to ${status}`}
      onSubmit={event => { event.preventDefault(); void save() }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !busy && !discard) { event.preventDefault(); cancel() }
      }}>
      <Input ref={input} required maxLength={160} aria-label={`Card title in ${status}`} disabled={busy}
        placeholder="Card title…" value={draft.title} onChange={event => { changeLaneDraft(status, { ...draft, title: event.target.value }); setError('') }} />
      <small className="muted">{draft.kind}{draft.linkedProject && ` · ${draft.linkedProject.split('/').at(-1)}`}
        {` · ${workspace} Planner · .md`}</small>
      <div className="planner-actions">
        <Button variant="primary" type="submit" disabled={busy || !draft.title.trim()}>Add</Button>
        <Button variant="ghost" disabled={busy} onClick={() => {
          if (!add.current) return
          onDetails(draft, add.current)
          changeLaneDraft(status)
          setError('')
        }}>More details</Button>
        <Button variant="ghost" size="icon" disabled={busy} aria-label="Cancel quick add" title="Cancel (Esc)" onClick={cancel}><X /></Button>
      </div>
      {error && <PlannerError>{error}</PlannerError>}
      <AlertDialog.Root open={discard} onOpenChange={setDiscard}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="planner-overlay" />
          <AlertDialog.Content className="planner-dialog" onCloseAutoFocus={event => {
            event.preventDefault()
            const target = input.current ?? add.current
            target?.focus()
          }}>
            <AlertDialog.Title>Discard card draft?</AlertDialog.Title>
            <AlertDialog.Description className="planner-dialog-description">
              Your title in {status} hasn’t been saved.
            </AlertDialog.Description>
            <div className="planner-actions planner-dialog-actions">
              <AlertDialog.Cancel asChild><Button>Keep editing</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button variant="destructive" onClick={reset}>Discard draft</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </form> : empty && <Button variant="ghost" disabled={busy} className="planner-first" onClick={begin}>
      <Plus />Add a card
    </Button>}
  </>
}

export function PlannerBoard({
  headingId, records, byStatus, laneSettings, compactLane, onSelectLane, drag, renderCard, ...compose
}: PlannerBoardProps) {
  const { draggingId, dropTarget, trackDrag, dropCard, onDragCancel } = drag
  return (
    <>
      <label className="planner-lane-picker">Show lane
        <NativeSelect value={compactLane} onChange={event => {
          const status = planningStatuses.find(value => value === event.target.value)
          if (status) onSelectLane(status)
        }}>
          {laneSettings.order.map(status => <option key={status} value={status}>{status} · {byStatus.get(status)?.length}{compose.laneDrafts?.[status]?.title && ' · draft'}</option>)}
        </NativeSelect>
      </label>
      <div className="planner-board" data-dragging={draggingId !== null || undefined}
        onPointerMove={trackDrag} onPointerUp={dropCard} onPointerCancel={onDragCancel} onLostPointerCapture={onDragCancel}>
        {laneSettings.order.map((status) => {
          const cards = (byStatus.get(status) ?? []).toSorted(compareCards)
          const limit = laneSettings.limits[status]
          const count = records.filter(card => card.status === status).length
          const { icon: Icon, description } = lanes[status]
          const laneId = `${headingId}-${status}`
          return (
            <section className="planner-lane" data-status={status} data-compact={status === compactLane} data-drop-target={status === dropTarget || undefined}
              aria-labelledby={laneId} key={status}>
              <header className="planner-lane-header">
                <h3 id={laneId} title={description}><Icon aria-hidden="true" />{status}</h3>
                <span className="planner-count mono" aria-label={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}>{cards.length}</span>
                <LaneComposer status={status} empty={!cards.length} {...compose} />
              </header>
              {limit && <p className="planner-card-spec">{count > limit ? 'Over limit · ' : ''}{count}/{limit} across all cards</p>}
              {cards.length > 0 && (
                <ul className="planner-cards">
                  {cards.map(renderCard)}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}
