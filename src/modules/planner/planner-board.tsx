import { CalendarDays, CheckCircle2, Clock3, Inbox, ListChecks, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { planningStatuses, type PlanningRecord, type PlanningStatus } from '../../../shared/contracts'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/feedback'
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

interface PlannerBoardProps {
  headingId: string
  records: readonly PlanningRecord[]
  byStatus: ReadonlyMap<PlanningStatus, readonly PlanningRecord[]>
  laneSettings: Pick<ReturnType<typeof useLanePreferences>, 'order' | 'limits'>
  compactLane: PlanningStatus
  onSelectLane: (status: PlanningStatus) => void
  busy: boolean
  createCard: (trigger: HTMLElement, status: PlanningStatus) => void
  drag: ReturnType<typeof usePlannerDrag>
  renderCard: (record: PlanningRecord) => ReactNode
}

export function PlannerBoard({
  headingId, records, byStatus, laneSettings, compactLane, onSelectLane, busy, createCard, drag, renderCard,
}: PlannerBoardProps) {
  const { draggingId, dropTarget, trackDrag, dropCard, onDragCancel } = drag
  return (
    <>
      <p className="planner-board-help">Drag a card by its grip, or choose a status and use Move.</p>
      <label className="planner-lane-picker">Show lane
        <NativeSelect value={compactLane} onChange={event => {
          const status = planningStatuses.find(value => value === event.target.value)
          if (status) onSelectLane(status)
        }}>
          {laneSettings.order.map(status => <option key={status} value={status}>{status} · {byStatus.get(status)?.length}</option>)}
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
                <h3 id={laneId}><Icon aria-hidden="true" />{status}</h3>
                <span className="planner-count mono" aria-label={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}>{cards.length}</span>
              </header>
              <p className="planner-lane-description">{description}</p>
              {limit && <p className="planner-card-spec">{count > limit ? 'Over limit · ' : ''}{count}/{limit} across all cards</p>}
              {cards.length ? (
                <ul className="planner-cards">
                  {cards.map(renderCard)}
                </ul>
              ) : <EmptyState className="planner-empty">No cards here.</EmptyState>}
              <Button variant="ghost" className="planner-lane-add" disabled={busy}
                aria-label={`Add card to ${status}`} onClick={(event) => createCard(event.currentTarget, status)}
              ><Plus aria-hidden="true" /> Add card</Button>
            </section>
          )
        })}
      </div>
    </>
  )
}
