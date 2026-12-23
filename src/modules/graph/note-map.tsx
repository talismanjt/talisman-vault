import { Maximize, Minus, Plus } from 'lucide-react'
import { useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { VaultNote } from '../../../shared/contracts.js'
import type { NoteGraph } from '../../../shared/graph.js'
import {
  initialView, labelField, layoutMap, maxZoom, minZoom, zoomAt,
  type MapLayout, type MapNode, type MapView, type Point,
} from './map-layout'
import './note-map.css'

export type { MapView, Point }
export const groupColors: string[] = [
  '#878d40', '#b56c45', '#37887b', '#8a72ad', '#5082a8', '#ba6179', '#a08236', '#618a59',
]

interface NoteMapProps {
  graph: NoteGraph
  notes: VaultNote[]
  center: string
  selected: string
  route: string[]
  onSelect: (path: string) => void
  view: MapView
  onViewChange: (view: MapView) => void
  groups?: Map<string, number>
  labels: boolean
  locate?: { path: string }
  positions: Map<string, Point>
}

type Dot = Point & { node: MapNode; radius: number; priority: number }
type Drag = Point & { id: number; moved: boolean; node?: MapNode; origin: Point }

function frame(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth, height = canvas.clientHeight
  // Protect both the count/legend and Fit strips, including on compact windows.
  return {
    width, height, cx: width / 2, cy: (height - 48) / 2,
    sx: Math.max(1, width / 2 - Math.min(96, width * .115)),
    sy: Math.max(1, height / 2 - Math.min(82, height * .205)),
  }
}

function paint(canvas: HTMLCanvasElement, layout: MapLayout, hover: string,
  { graph, center, selected, route, view, groups, labels, positions: moved }: NoteMapProps) {
  const { width, height, sx, sy, cx, cy } = frame(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx || !width || !height) return []
  const ratio = window.devicePixelRatio
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio)
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const style = getComputedStyle(canvas)
  const ink = style.color, olive = style.borderTopColor, saddle = style.borderRightColor
  const neutral = style.borderBottomColor, link = style.borderLeftColor, surface = style.backgroundColor
  const anchor = hover || selected || center
  const neighbors = graph.adjacent.get(anchor)
  const steps = new Set(route)
  const dots: Dot[] = []
  const spacing = Math.sqrt(4 * sx * sy / Math.max(layout.nodes.length, 1)) * view.zoom
  const scale = Math.max(.2, Math.min(1.35, spacing / 54))
  const positions = new Map<string, Point>()
  for (const node of layout.nodes) {
    const { path, degree } = node
    const point = moved.get(path) ?? node
    const x = cx + (view.x + point.x * view.zoom) * sx
    const y = cy + (view.y + point.y * view.zoom) * sy
    positions.set(path, { x, y })
    if (x < -16 || y < -16 || x > width + 16 || y > height + 16) continue
    const priority = path === hover ? 5 : path === selected ? 4 : path === center ? 3
      : steps.has(path) ? 2 : neighbors?.has(path) ? 1 : 0
    const base = degree ? 3.1 + 1.36 * Math.log2(degree + 1) : 3.55
    const radius = Math.max(priority >= 2 ? 7 : 1.05, Math.min(14, base * scale))
    dots.push({ node, x, y, radius, priority })
  }

  function segment(a: Point, b: Point) {
    if ((a.x < 0 && b.x < 0) || (a.y < 0 && b.y < 0) ||
      (a.x > width && b.x > width) || (a.y > height && b.y > height)) return
    ctx!.moveTo(a.x, a.y)
    ctx!.lineTo(b.x, b.y)
  }
  const focus = !!anchor || !!route.length
  ctx.strokeStyle = link
  ctx.lineWidth = spacing < 20 ? .65 : 1.05
  ctx.globalAlpha = (focus ? .27 : .68) * Math.min(1, 2 / Math.sqrt(layout.links.length / layout.nodes.length || 1))
  ctx.beginPath()
  for (const [a, b] of layout.links) segment(positions.get(a.path)!, positions.get(b.path)!)
  ctx.stroke()
  // Even when the overview is simplified, inspect every actual direct link.
  const origin = positions.get(anchor)
  if (origin && neighbors) {
    ctx.globalAlpha = route.length ? .45 : .86
    ctx.strokeStyle = olive
    ctx.lineWidth = neighbors.size > 100 ? 1 : 1.7
    ctx.beginPath()
    for (const path of neighbors) {
      const point = positions.get(path)
      if (point) segment(origin, point)
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  if (route.length) {
    ctx.lineWidth = 3
    ctx.strokeStyle = saddle
    ctx.beginPath()
    for (let i = 1; i < route.length; i++) {
      const a = positions.get(route[i - 1]), b = positions.get(route[i])
      if (a && b && graph.adjacent.get(route[i - 1])?.has(route[i])) segment(a, b)
    }
    ctx.stroke()
  }

  dots.sort((a, b) => b.priority - a.priority)
  const field = labelField(width, height)
  field.reserve({ x: 0, y: height - 57, width: 168, height: 57 }, true)
  field.reserve({ x: width - 208, y: height - 63, width: 208, height: 63 }, true)
  if (route.length) field.reserve({ x: 0, y: 0, width: 222, height: 52 }, true)
  else if (layout.simplified) field.reserve({ x: width / 2 - 145, y: 0, width: 290, height: 46 }, true)
  for (let i = dots.length - 1; i >= 0; i--) {
    const { x, y, node: { path, degree }, radius, priority } = dots[i]
    const group = groups?.get(path)
    const color = priority >= 3 ? olive : steps.has(path) ? saddle
      : group !== undefined ? groupColors[group % groupColors.length] : priority ? olive : neutral
    ctx.globalAlpha = focus && !priority ? .42 : 1
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = degree ? color : surface
    ctx.fill()
    ctx.strokeStyle = degree ? surface : color
    ctx.lineWidth = Math.min(radius * .5, 1.65)
    ctx.stroke()
    if (priority >= 3) {
      ctx.beginPath()
      ctx.arc(x, y, radius + 3, 0, Math.PI * 2)
      ctx.strokeStyle = color
      ctx.lineWidth = path === selected ? 2.5 : 1.35
      ctx.stroke()
    }
    if ((labels && spacing > 11) || priority >= 2) {
      const r = radius + (priority >= 3 ? 4 : 1)
      field.reserve({ x: x - r, y: y - r, width: 2 * r, height: 2 * r })
    }
  }

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 5
  ctx.strokeStyle = surface
  let candidates = 0
  for (const dot of dots) {
    const { node, priority, radius } = dot
    if (!labels && priority !== 5) break
    const important = priority >= 2 || (!focus && node.degree > 8 && candidates < 4 && spacing > 7)
    // Density, not a hard zoom step, determines how fast captions appear.
    const fade = important ? 1 : Math.min(1, (spacing + Math.min(36, Math.log2(node.degree + 1) * 6) - 20) / 28)
    if (fade <= .1) continue
    if (++candidates > 420) break
    const title = graph.notes.get(node.path)!.title
    const size = important || (spacing > 115 && node.degree >= 5) ? 14 : 12.5
    ctx.font = `${important ? 685 : 555} ${size}px ${style.fontFamily}`
    const maxWidth = Math.min(width - 32, important ? 275 : 180)
    let text = title
    if (ctx.measureText(text).width > maxWidth) {
      const characters = Array.from(title.slice(0, 80))
      let low = 0, high = characters.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (ctx.measureText(characters.slice(0, mid).join('') + '…').width > maxWidth) high = mid - 1
        else low = mid
      }
      text = characters.slice(0, low).join('') + '…'
    }
    const w = Math.ceil(ctx.measureText(text).width) + 12
    const box = field.place(dot, radius + (priority >= 3 ? 4 : 0), w, important)
    if (!box) continue
    const x = box.x + w / 2, y = box.y + box.height / 2
    ctx.globalAlpha = fade * (focus && !priority ? .52 : 1)
    ctx.fillStyle = priority >= 3 ? olive : steps.has(node.path) ? saddle : ink
    ctx.strokeText(text, x, y)
    ctx.fillText(text, x, y)
  }
  ctx.globalAlpha = 1
  return dots
}

export function NoteMap(props: NoteMapProps) {
  const { graph, notes, center, view, onViewChange, onSelect, locate, positions: moved } = props
  const layout = useMemo(() => layoutMap(notes.map(note => note.path), graph.adjacent, center), [notes, graph, center])
  const canvas = useRef<HTMLCanvasElement>(null)
  const dots = useRef<Dot[]>([])
  const drag = useRef<Drag | null>(null)
  const pending = useRef(0)
  const lastLocate = useRef<NoteMapProps['locate']>(undefined)
  const instructions = useId()
  const [hover, setHover] = useState('')
  const [keyboard, setKeyboard] = useState('')
  const active = keyboard || hover
  const draw = useEffectEvent(() => {
    pending.current = 0
    if (canvas.current) dots.current = paint(canvas.current, layout, active, props)
  })
  function schedule() {
    if (!pending.current) pending.current = requestAnimationFrame(draw)
  }

  function zoom(factor: number, point: Point = { x: 0, y: 0 }) {
    onViewChange(zoomAt(view, factor, point))
    setHover('')
  }
  const wheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault()
    if (drag.current || !event.deltaY) return
    const { cx, cy, sx, sy } = frame(canvas.current!)
    const scale = event.deltaMode ? .1 : event.ctrlKey ? .012 : .002
    zoom(Math.exp(Math.max(-.6, Math.min(.6, -event.deltaY * scale))), {
      x: (event.offsetX - cx) / sx, y: (event.offsetY - cy) / sy,
    })
  })
  useLayoutEffect(() => {
    const element = canvas.current!
    const resize = new ResizeObserver(schedule)
    resize.observe(element)
    const theme = new MutationObserver(schedule)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const shell = element.closest('.shell')
    if (shell) theme.observe(shell, { attributes: true, attributeFilter: ['data-surface'] })
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')
    scheme.addEventListener('change', schedule)
    document.fonts.addEventListener('loadingdone', schedule)
    window.addEventListener('resize', schedule)
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      theme.disconnect()
      scheme.removeEventListener('change', schedule)
      document.fonts.removeEventListener('loadingdone', schedule)
      window.removeEventListener('resize', schedule)
      element.removeEventListener('wheel', wheel)
      cancelAnimationFrame(pending.current)
      pending.current = 0
    }
  }, [])
  useLayoutEffect(schedule, [layout, moved, active, view, props.labels, props.groups, props.route, props.selected])
  useLayoutEffect(() => {
    if (!locate || locate === lastLocate.current) return
    const node = layout.byPath.get(locate.path)
    if (!node) return
    lastLocate.current = locate
    const { x, y } = moved.get(node.path) ?? node
    onViewChange({ x: -x * view.zoom, y: -y * view.zoom, zoom: view.zoom })
  }, [layout, moved, locate, view.zoom, onViewChange])

  function fit() {
    setHover('')
    setKeyboard('')
    if (!moved.size) return onViewChange(initialView)
    let left = -1, right = 1, top = -1, bottom = 1
    for (const [path, { x, y }] of moved) {
      if (!layout.byPath.has(path)) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    const zoom = 2 / Math.max(right - left, bottom - top)
    onViewChange({ x: -(left + right) * zoom / 2, y: -(top + bottom) * zoom / 2, zoom })
  }
  function pick(clientX: number, clientY: number) {
    const rect = canvas.current!.getBoundingClientRect()
    let nearest: Dot | undefined
    let distance = Infinity
    for (const dot of dots.current) {
      const dx = clientX - rect.left - dot.x, dy = clientY - rect.top - dot.y
      const d = dx * dx + dy * dy
      if (d < distance && d < Math.max(dot.radius + 4, 10) ** 2) {
        nearest = dot
        distance = d
      }
    }
    return nearest?.node
  }
  function cancelDrag() {
    drag.current = null
    setHover('')
  }

  return <div className="note-map">
    <canvas ref={canvas} aria-label="Note map" tabIndex={0} aria-describedby={instructions}
      data-hover={!!hover} onBlur={() => setKeyboard('')}
      onKeyDown={event => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const delta = { ArrowLeft: [48, 0], ArrowRight: [-48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] }[event.key]
        if (delta) {
          setHover('')
          setKeyboard('')
          const { sx, sy } = frame(event.currentTarget)
          onViewChange({ ...view, x: view.x + delta[0] / sx, y: view.y + delta[1] / sy })
        } else if (event.key === '+' || event.key === '=') zoom(1.4)
        else if (event.key === '-' || event.key === '_') zoom(1 / 1.4)
        else if (event.key === '0' || event.key === 'Home') fit()
        else if (event.key === '[' || event.key === ']') {
          const onScreen = new Set(dots.current.map(dot => dot.node))
          const visible = layout.nodes.filter(node => onScreen.has(node))
          const index = visible.findIndex(node => node.path === (active || props.selected))
          const next = event.key === ']' ? index + 1 : (index < 0 ? 0 : index) - 1
          setKeyboard(visible.at(next % visible.length)?.path ?? '')
          setHover('')
        } else if (event.key === 'Enter' || event.key === ' ') {
          const path = active || dots.current[0]?.node.path
          if (path && layout.byPath.has(path)) onSelect(path)
        } else return
        event.preventDefault()
      }}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const node = pick(event.clientX, event.clientY)
        drag.current = {
          x: event.clientX, y: event.clientY, id: event.pointerId, node, moved: false,
          origin: node ? moved.get(node.path) ?? node : view,
        }
        setKeyboard('')
        setHover(node?.path ?? '')
      }}
      onPointerMove={event => {
        const gesture = drag.current
        if (!gesture) {
          setKeyboard('')
          setHover(pick(event.clientX, event.clientY)?.path ?? '')
          return
        }
        if (gesture.id !== event.pointerId) return
        const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y
        if (!gesture.moved && dx * dx + dy * dy < 16) return
        gesture.moved = true
        const { sx, sy } = frame(event.currentTarget)
        if (gesture.node) {
          moved.set(gesture.node.path, {
            x: gesture.origin.x + dx / (sx * view.zoom),
            y: gesture.origin.y + dy / (sy * view.zoom),
          })
          schedule()
        } else onViewChange({ ...view, x: gesture.origin.x + dx / sx, y: gesture.origin.y + dy / sy })
      }}
      onPointerLeave={() => { if (!drag.current) setHover('') }}
      onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
      onPointerUp={event => {
        const gesture = drag.current
        if (gesture?.id !== event.pointerId) return
        cancelDrag()
        if (gesture.node && !gesture.moved && layout.byPath.has(gesture.node.path)) onSelect(gesture.node.path)
      }} />
    <p className="sr-only" id={instructions}>
      Drag empty space or use the arrow keys to pan. Drag a dot to move a note. Use the wheel, pinch, plus or minus to zoom.
      Press 0 to fit. Use left and right brackets to cycle visible notes, then Enter to select. List includes all results.
    </p>
    <span className="sr-only" role="status">{keyboard}</span>
    {layout.simplified && !props.route.length && <small className="note-map-hint">Dense map · Hover a note to see all its links</small>}
    <div className="note-map-tools" role="group" aria-label="Map controls">
      <Button variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out (−)" disabled={view.zoom <= minZoom}
        onClick={() => zoom(1 / 1.4)}><Minus /></Button>
      <span>{Math.round(view.zoom * 100)}%</span>
      <Button variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in (+)" disabled={view.zoom >= maxZoom}
        onClick={() => zoom(1.4)}><Plus /></Button>
      <Button variant="ghost" title="Fit map (0)" onClick={fit}><Maximize />Fit</Button>
    </div>
  </div>
}
