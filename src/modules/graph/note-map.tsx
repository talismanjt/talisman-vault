import { ChevronUp, Focus, Maximize, Minus, Pause, Play, Plus, X } from 'lucide-react'
import { useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { VaultNote } from '../../../shared/contracts.js'
import type { NoteGraph } from '../../../shared/graph.js'
import {
  initialView, labelField, layoutMap, maxZoom, minZoom, zoomAt,
  type MapLayout, type MapNode, type MapView, type Point,
} from './map-layout'
import './note-map.css'
import { mapColors, ring, texture } from './particles'

export type { MapView, Point }

interface NoteMapProps {
  machine: boolean
  onLegend: () => void
  onClear: () => void
  paused: boolean
  onPause: (paused: boolean) => void
  covered: boolean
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
  locate?: { path: string; revealOnly: boolean }
  positions: Map<string, Point>
}

type Dot = Point & { node: MapNode; radius: number; priority: number }
type Drag = Point & { id: number; moved: boolean; node?: MapNode; origin: Point }

function frame(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth, height = canvas.clientHeight
  const tools = canvas.parentElement!.querySelector<HTMLElement>('.note-map-tools')!
  const right = tools.offsetLeft + tools.offsetWidth + 8, top = tools.offsetTop - 8
  const cx = width / 2, cy = (right >= cx ? top : height) / 2
  // Inscribe the cloud in the space left by the measured controls, without stretching it.
  const scale = Math.max(1, Math.min(cx * .84, cy * .84, Math.hypot(Math.max(0, cx - right), Math.max(0, top - cy)) - 12))
  return { width, height, cx, cy, sx: scale, sy: scale, right, top }
}

function paint(canvas: HTMLCanvasElement, orbit: HTMLDivElement, layout: MapLayout, hover: string,
  { graph, center, selected, route, view, groups, labels, positions: moved, machine, covered }: NoteMapProps) {
  const { width, height, sx, sy, cx, cy, right, top } = frame(canvas)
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
  const ink = style.color, routeColor = style.borderRightColor, surface = style.backgroundColor
  const { colors, neutral } = mapColors(canvas, machine)
  const accent = colors[0]
  const anchor = hover || selected || center
  const neighbors = graph.adjacent.get(anchor)
  const steps = new Set(route)
  const dots: Dot[] = []
  const spacing = Math.sqrt(4 * sx * sy / Math.max(layout.nodes.length, 1)) * view.zoom
  const scale = Math.max(.22, Math.min(1.3, Math.sqrt(spacing / 42)))
  const positions = new Map<string, Point>()
  const target = moved.get(selected) ?? layout.byPath.get(selected)
  const drawer = covered && target ? canvas.closest('.graph-body')?.querySelector('aside') : null
  // On compact windows the drawer overlays the inert stage. Reveal the selected note
  // in the exposed strip, then restore the exact pan/zoom when the drawer closes.
  const strip = width - (drawer?.clientWidth ?? 0)
  const reveal = drawer && target && strip > 82
  const x0 = reveal ? strip / 2 - target.x * view.zoom * sx : cx + view.x * sx
  const y0 = reveal ? cy - target.y * view.zoom * sy : cy + view.y * sy
  ctx.strokeStyle = ink
  texture(ctx, x0, y0, sx * view.zoom, layout.nodes.length, view.zoom)
  for (const node of layout.nodes) {
    const { path, degree } = node
    const point = moved.get(path) ?? node
    const x = x0 + point.x * view.zoom * sx
    const y = y0 + point.y * view.zoom * sy
    positions.set(path, { x, y })
    if (x < -16 || y < -16 || x > width + 16 || y > height + 16) continue
    const priority = path === hover ? 5 : path === selected ? 4 : path === center ? 3
      : steps.has(path) ? 2 : neighbors?.has(path) ? 1 : 0
    const base = degree ? 3.6 + .72 * Math.log2(degree + 1) : 3.7
    const radius = Math.max(priority >= 2 ? 6 : 1.25, Math.min(11, base * scale))
    dots.push({ node, x, y, radius, priority })
  }

  function segment(a: Point, b: Point) {
    if ((a.x < 0 && b.x < 0) || (a.y < 0 && b.y < 0) ||
      (a.x > width && b.x > width) || (a.y > height && b.y > height)) return
    ctx!.moveTo(a.x, a.y)
    ctx!.lineTo(b.x, b.y)
  }
  const focus = !!anchor || !!route.length
  ctx.strokeStyle = ink
  ctx.lineWidth = spacing < 20 ? .65 : 1.05
  ctx.globalAlpha = (focus ? .03 : Math.min(.2, .045 * view.zoom)) *
    Math.min(1, 1.5 / Math.sqrt(layout.links.length / layout.nodes.length || 1))
  ctx.beginPath()
  for (const [a, b] of layout.links) segment(positions.get(a.path)!, positions.get(b.path)!)
  ctx.stroke()
  // Even when the overview is simplified, inspect every actual direct link.
  const origin = positions.get(anchor)
  if (origin && neighbors) {
    ctx.globalAlpha = route.length ? .45 : .86
    ctx.strokeStyle = accent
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
    ctx.lineWidth = 2.4
    ctx.strokeStyle = routeColor
    ctx.beginPath()
    for (let i = 1; i < route.length; i++) {
      const a = positions.get(route[i - 1]), b = positions.get(route[i])
      if (a && b && graph.adjacent.get(route[i - 1])?.has(route[i])) segment(a, b)
    }
    ctx.stroke()
  }

  dots.sort((a, b) => b.priority - a.priority)
  const field = labelField(width, height)
  field.reserve({ x: 0, y: top, width: right, height: height - top }, true)
  if (selected) field.reserve({ x: width - 102, y: 0, width: 102, height: 55 }, true)
  if (route.length) field.reserve({ x: 0, y: 0, width: 222, height: 52 }, true)
  else if (layout.simplified) field.reserve({ x: width / 2 - 145, y: 0, width: 290, height: 46 }, true)
  const nucleus = positions.get(selected)
  const onScreen = nucleus && nucleus.x >= 0 && nucleus.x <= strip && nucleus.y >= 0 && nucleus.y <= height
  orbit.dataset.visible = String(!!onScreen)
  if (nucleus && onScreen) {
    orbit.style.transform = `translate(${nucleus.x}px, ${nucleus.y}px) scale(${Math.min(1, Math.max(.55, spacing / 35))})`
    orbit.style.color = accent
    field.reserve({ x: nucleus.x - 32, y: nucleus.y - 24, width: 64, height: 48 }, true)
  }
  for (let i = dots.length - 1; i >= 0; i--) {
    const { x, y, node: { path, degree }, radius, priority } = dots[i]
    const group = groups?.get(path)
    const highlight = priority >= 3 || steps.has(path)
    const color = priority >= 3 ? accent : group !== undefined ? colors[group] : neutral
    const rim = steps.has(path) ? routeColor : group === undefined ? neutral : colors[group ^ 1]
    ctx.globalAlpha = priority ? 1 : focus ? .36 : degree ? .69 + Math.min(.31, degree * .06) : .86
    ring(ctx, dots[i], color, rim, surface, !!degree, highlight, path === selected)
    if ((labels && view.zoom > 1 && spacing > 11) || priority >= 2) {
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
    if ((!labels || view.zoom <= 1) && priority !== 5) break
    const important = priority >= 2 || (!focus && node.degree > 8 && candidates < 4 && spacing > 7)
    // Above Fit, density determines how fast captions appear.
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
    const box = field.place(dot, node.path === selected ? 26 : radius + (priority >= 3 ? 4 : 0), w, important)
    if (!box) continue
    const x = box.x + w / 2, y = box.y + box.height / 2
    ctx.globalAlpha = fade * (focus && !priority ? .52 : 1)
    ctx.fillStyle = priority >= 3 ? accent : steps.has(node.path) ? routeColor : ink
    ctx.strokeText(text, x, y)
    ctx.fillText(text, x, y)
  }
  ctx.globalAlpha = 1
  return dots
}

export function NoteMap(props: NoteMapProps) {
  const { graph, notes, center, view, onViewChange, onSelect, locate, positions: moved, machine, selected } = props
  const layout = useMemo(() => layoutMap(notes.map(note => note.path), graph.adjacent, center, machine), [notes, graph, center, machine])
  const canvas = useRef<HTMLCanvasElement>(null)
  const orbit = useRef<HTMLDivElement>(null)
  const { paused, onPause } = props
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
    if (canvas.current && orbit.current) dots.current = paint(canvas.current, orbit.current, layout, active, props)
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
    resize.observe(element.parentElement!.querySelector('.note-map-tools')!)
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
  useLayoutEffect(schedule, [layout, moved, active, view, props.labels, props.groups, props.route, selected, props.covered])
  useLayoutEffect(() => {
    if (!locate || locate === lastLocate.current) return
    const node = layout.byPath.get(locate.path)
    if (!node) return
    lastLocate.current = locate
    const { x, y } = moved.get(node.path) ?? node
    if (locate.revealOnly) {
      // Opening a side panel can shrink the viewport around a zoomed-in note.
      // Pan just enough to keep its marker clear of the edges and controls.
      const { width, height, cx, cy, sx, sy, right, top } = frame(canvas.current!)
      const px = cx + (view.x + x * view.zoom) * sx
      const py = cy + (view.y + y * view.zoom) * sy
      const tx = Math.max(34, Math.min(width - 34, px))
      const ty = Math.max(tx > width - 132 ? 80 : 28, Math.min((tx < right + 32 ? top : height) - 28, py))
      if (tx !== px || ty !== py) onViewChange({ ...view, x: view.x + (tx - px) / sx, y: view.y + (ty - py) / sy })
      return
    }
    onViewChange({ x: -x * view.zoom, y: -y * view.zoom, zoom: view.zoom })
  }, [layout, moved, locate, view, onViewChange])

  function recenter() {
    const path = selected || center
    const point = moved.get(path) ?? layout.byPath.get(path)
    setHover('')
    setKeyboard('')
    onViewChange({ zoom: view.zoom, x: point ? -point.x * view.zoom : 0, y: point ? -point.y * view.zoom : 0 })
  }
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
        else if (event.key === '0' || event.key === 'Home' || event.key.toLowerCase() === 'z') fit()
        else if (event.key.toLowerCase() === 'c') recenter()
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
    <div ref={orbit} className="note-orbit" aria-hidden="true" data-paused={paused}>
      <i /><i />
    </div>
    {selected && <div className="note-actions">
      <Button variant="ghost" size="icon" aria-label={paused ? 'Resume orbit' : 'Pause orbit'}
        title={paused ? 'Resume orbit' : 'Pause orbit'} onClick={() => onPause(!paused)}>{paused ? <Play /> : <Pause />}</Button>
      <Button variant="ghost" size="icon" aria-label="Clear selection" title="Clear selection" onClick={() => {
        props.onClear()
        canvas.current?.focus()
      }}><X /></Button>
    </div>}
    <p className="sr-only" id={instructions}>
      Drag empty space or use the arrow keys to pan. Drag a ring to move a note. Use the wheel, pinch, plus or minus to zoom.
      Press Z or 0 to fit, C to center. Use brackets to cycle visible notes, then Enter to select. List includes all results.
    </p>
    <span className="sr-only" role="status">{graph.notes.get(keyboard)?.title}</span>
    {layout.simplified && !props.route.length && <small className="note-map-hint">Dense map · Hover a note to see all its links</small>}
    <div className="note-map-tools" role="group" aria-label="Map controls">
      <Button variant="ghost" title="Fit map (Z or 0)" onClick={fit}><Maximize />Fit<kbd aria-hidden="true">Z</kbd></Button>
      <Button variant="ghost" title="Center without changing zoom (C)" onClick={recenter}><Focus />Center<kbd aria-hidden="true">C</kbd></Button>
      <div className="map-zoom">
        <Button variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out (−)" disabled={view.zoom <= minZoom}
          onClick={() => zoom(1 / 1.4)}><Minus /></Button>
        <span>{Math.round(view.zoom * 100)}%</span>
        <Button variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in (+)" disabled={view.zoom >= maxZoom}
          onClick={() => zoom(1.4)}><Plus /></Button>
      </div>
      <Button variant="ghost" aria-label="Legend" title="Legend and display options" onClick={props.onLegend}>
        <ChevronUp />Legend<span className="graph-legend">{notes.length} {notes.length === 1 ? 'note' : 'notes'}</span>
      </Button>
    </div>
  </div>
}
