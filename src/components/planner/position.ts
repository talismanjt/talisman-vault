import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { planningStatuses, type PlanningStatus } from '../../../shared/contracts'

type Place = { view: string; filters: string; lane: PlanningStatus; top: number; item: string }

function read(key: string, view: string, filters: string): Place | undefined {
  try {
    const place = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (place?.view === view && place.filters === filters && planningStatuses.includes(place.lane)
      && Number.isFinite(place.top) && place.top >= 0 && typeof place.item === 'string' && place.item.length <= 128) {
      return place
    }
  } catch { /* Start at the top if the preference is unavailable. */ }
}

// Only the reading position survives navigation. Never resume a draft, selection
// for a batch operation, destructive control or confirmation.
export function usePlannerPosition(root: RefObject<HTMLDivElement | null>, preferenceKey: string,
  transient: boolean, view: string, filters: string, fallback: PlanningStatus) {
  const key = `${preferenceKey}:position`
  const [initial] = useState(() => transient ? undefined : read(key, view, filters))
  const [choice, setChoice] = useState(() => initial && { status: initial.lane, filters })
  const lane = choice?.filters === filters ? choice.status : fallback
  const current = useRef({ view, filters, lane, item: initial?.item ?? '' })
  useLayoutEffect(() => {
    const old = current.current
    const same = old.view === view && old.filters === filters && old.lane === lane
    current.current = { view, filters, lane, item: same ? old.item : '' }
  }, [view, filters, lane])

  useLayoutEffect(() => {
    const node = root.current
    if (!node || transient) return
    let frame = 0
    // Chromium can scroll the page while moving keyboard focus into sticky
    // navigation. Use the offset before that jump unless the user scrolls again.
    const page = node.closest('main')
    let departure: number | undefined
    let navigationOffset: number | undefined
    const leaving = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.command-bar, .shell-navigation')) {
        departure = window.scrollY
      }
    }
    const entering = (event: FocusEvent) => {
      if (event.target instanceof Element && page?.contains(event.target)) departure = undefined
      else if (departure !== undefined) navigationOffset = window.scrollY
    }
    const remember = (event: FocusEvent) => {
      const item = event.target instanceof Element && event.target.closest<HTMLElement>('[data-planner-item]')
      if (item) current.current.item = item.dataset.plannerItem ?? ''
    }
    const save = () => {
      const top = departure !== undefined && navigationOffset === window.scrollY ? departure : window.scrollY
      try { localStorage.setItem(key, JSON.stringify({ ...current.current, top })) }
      catch { /* Position is optional. */ }
    }
    const restore = () => {
      if (!initial || current.current.view !== initial.view || current.current.filters !== initial.filters) return
      if (node.querySelector('[data-opening]')) return
      observer.disconnect()
      frame = requestAnimationFrame(() => {
        // Let navigation announce the page before restoring a visible card.
        if (document.activeElement !== document.body && !document.activeElement?.matches('.page-header h1')) return
        window.scrollTo(0, initial.top)
        if (!initial.item) return
        const items = node.querySelectorAll<HTMLElement>(`[data-planner-item="${CSS.escape(initial.item)}"]`)
        for (const item of items) {
          const button = item.matches('button') ? item : item.querySelector('.planner-card-title button')
          if (!(button instanceof HTMLButtonElement)) continue
          const box = button.getBoundingClientRect()
          if (box.height && box.top >= 0 && box.bottom <= innerHeight &&
            button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) {
            button.focus({ preventScroll: true })
            break
          }
        }
      })
    }
    const observer = new MutationObserver(restore)
    if (initial && node.querySelector('[data-opening]')) observer.observe(node, { childList: true })
    else restore()
    node.addEventListener('focusin', remember)
    page?.addEventListener('focusout', leaving)
    document.addEventListener('focusin', entering)
    window.addEventListener('pagehide', save)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      node.removeEventListener('focusin', remember)
      page?.removeEventListener('focusout', leaving)
      document.removeEventListener('focusin', entering)
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [initial, key, root, transient])

  return [lane, setChoice] as const
}
