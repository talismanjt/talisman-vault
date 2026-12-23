import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { planningStatuses, type PlanningRecord, type PlanningStatus } from '../../../shared/contracts'

type CardDrag = { pointerId: number; handle: HTMLSpanElement; record: PlanningRecord; trigger?: HTMLElement }

function dragLane(event: PointerEvent<HTMLDivElement>) {
  // Pointer capture keeps events on the handle; hit-test the position, not event.target.
  const lane = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.planner-lane')
  if (lane?.parentElement !== event.currentTarget) return null
  return planningStatuses.find((status) => status === lane.dataset.status) ?? null
}

interface PlannerDragOptions {
  disabled: boolean
  writeLock: RefObject<boolean>
  move: (record: PlanningRecord, status: PlanningStatus, trigger?: HTMLElement) => Promise<void>
}

export function usePlannerDrag({ disabled, writeLock, move }: PlannerDragOptions) {
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<PlanningStatus | null>(null)
  const dragRef = useRef<CardDrag | null>(null)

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
    if (disabled || event.button !== 0 || !event.isPrimary || writeLock.current || dragRef.current) return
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

  return { draggingId, dropTarget, startDrag, stopDrag, trackDrag, dropCard, onDragCancel }
}
