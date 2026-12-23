export type Point = { x: number; y: number }
export type MapView = Point & { zoom: number }
export type MapNode = Point & { path: string; degree: number }
export type MapLayout = {
  nodes: MapNode[]
  byPath: Map<string, MapNode>
  links: [MapNode, MapNode][]
  simplified: boolean
}

export const initialView: MapView = { x: 0, y: 0, zoom: 1 }
export const minZoom = .125
export const maxZoom = 64

// Both cursor and offsets use fitted half-spans, so resizing preserves focus.
export function zoomAt(view: MapView, factor: number, cursor: Point): MapView {
  const zoom = Math.min(maxZoom, Math.max(minZoom, view.zoom * factor))
  const ratio = zoom / view.zoom
  return { zoom, x: cursor.x + (view.x - cursor.x) * ratio, y: cursor.y + (view.y - cursor.y) * ratio }
}

// Stable path-derived jitter, including for a collection of wholly isolated notes.
function seed(path: string) {
  let value = 0
  for (let i = 0; i < path.length; i++) value = Math.imul(value ^ path.charCodeAt(i), 16777619)
  return (Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0) / 4294967296
}

function bounds(nodes: MapNode[]) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (const { x, y } of nodes) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { left, top, width: right - left, height: bottom - top }
}

/** Solve once in world space. No simulation or position changes during interaction. */
function settle(nodes: MapNode[], springs: [number, number][], anchor: boolean, total: number) {
  const count = nodes.length
  const dx = new Float64Array(count)
  const dy = new Float64Array(count)
  const steps = count > 2000 ? 8 : count > 250 ? 20 : total > 1500 ? 28 : count > 60 ? 48 : 96
  const phase = seed(nodes[0].path) * Math.PI * 2
  const columns = Math.ceil(Math.sqrt(count))
  for (let i = 0; i < count; i++) {
    const angle = phase + i * 2.39996323
    const radius = Math.sqrt(i) * .69
    nodes[i].x = radius * Math.cos(angle)
    nodes[i].y = radius * Math.sin(angle)
    // Along long chains, seed consecutive breadth-first neighbors close
    // together instead of stretching every edge across the whole map.
    if (count > 96 && nodes[0].degree < count / 4 && !anchor) {
      const row = Math.floor(i / columns)
      nodes[i].x = (row % 2 ? columns - 1 - i % columns : i % columns) + .4 * Math.cos(angle)
      nodes[i].y = row + .4 * Math.sin(angle)
    }
  }

  function repel(i: number, j: number) {
    const x = nodes[i].x - nodes[j].x, y = nodes[i].y - nodes[j].y
    const d2 = x * x + y * y
    if (d2 >= 9) return
    const strength = .46 * (1 / Math.max(.0001, d2) - 1 / 9)
    dx[i] += x * strength
    dy[i] += y * strength
    dx[j] -= x * strength
    dy[j] -= y * strength
  }

  const cells = new Map<number, number[]>()
  for (let step = 0; step < steps; step++) {
    dx.fill(0)
    dy.fill(0)
    if (count < 96) {
      for (let i = 1; i < count; i++) for (let j = 0; j < i; j++) repel(i, j)
    } else {
      // Examine nine nearby cells instead of every pair. Cap even a degenerate
      // cell so dense hubs cannot turn a pass into quadratic work.
      cells.clear()
      for (let i = 0; i < count; i++) {
        const cell = Math.floor(nodes[i].x / 3) + Math.floor(nodes[i].y / 3) * 65536
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
          const bucket = cells.get(cell + x + y * 65536)
          if (bucket) for (const j of bucket) repel(i, j)
        }
        const bucket = cells.get(cell)
        if (!bucket) cells.set(cell, [i])
        else if (bucket.length < 24) bucket.push(i)
      }
    }
    for (const [i, j] of springs) {
      const x = nodes[j].x - nodes[i].x, y = nodes[j].y - nodes[i].y
      const strength = .72 * (1 - 1 / Math.max(.01, Math.sqrt(x * x + y * y)))
      dx[i] += x * strength
      dy[i] += y * strength
      dx[j] -= x * strength
      dy[j] -= y * strength
    }
    // Limit displacement, including the cumulative pull on a common hub.
    const limit = .38 * (1 - step / steps)
    for (let i = anchor ? 1 : 0; i < count; i++) {
      const length = Math.sqrt(dx[i] ** 2 + dy[i] ** 2)
      const scale = Math.min(.45, limit / Math.max(length, .001))
      nodes[i].x += dx[i] * scale
      nodes[i].y += dy[i] * scale
    }
  }
}

type Island = Point & { radius: number; members: MapNode[] }

// Pack component envelopes, never adding fictitious springs between them.
// Probe a seeded sequence near the growing frontier. After a fixed number of
// misses the enclosing radius gives a guaranteed free position.
function pack(islands: Island[]) {
  islands.sort((a, b) => b.radius - a.radius)
  const occupied = spatialIndex<Island>(2.5)
  let area = 0, outer = 0
  for (const island of islands) {
    const { members, radius } = island
    const offset = seed(members[0].path) * Math.PI * 2
    for (let attempt = 0; ; attempt++) {
      const angle = offset + attempt * 2.39996323
      const distance = attempt === 24 ? outer + radius :
        Math.sqrt(area) * (1.04 + .002 * attempt * attempt) + radius * (area ? .35 : 0)
      const x = Math.cos(angle) * distance, y = Math.sin(angle) * distance
      const box = { x: x - radius, y: y - radius, width: radius * 2, height: radius * 2 }
      if (attempt < 24 && occupied.some(box, other =>
        (x - other.x) ** 2 + (y - other.y) ** 2 < (radius + other.radius) ** 2)) continue
      island.x = x
      island.y = y
      occupied.insert(box, island)
      area += radius * radius
      outer = Math.max(outer, distance + radius)
      for (const node of members) {
        node.x += x
        node.y += y
      }
      break
    }
  }
}

/**
 * Only the induced workspace graph provides springs. Parse adjacency once;
 * bound the solver's edge count independently of inventory link density.
 */
export function layoutMap(paths: string[], adjacent: Map<string, Set<string>>, center = ''): MapLayout {
  const nodes = paths.slice().sort().map(path => ({ path, degree: adjacent.get(path)?.size ?? 0, x: 0, y: 0 }))
  nodes.sort((a, b) => Number(b.path === center) - Number(a.path === center) || b.degree - a.degree)
  const byPath = new Map(nodes.map(node => [node.path, node]))
  const links: MapLayout['links'] = []
  const visited = new Set<MapNode>()
  const islands: Island[] = []
  let simplified = false
  for (const root of nodes) {
    if (visited.has(root)) continue
    const members = [root]
    visited.add(root)
    const indices = new Map([[root, 0]])
    const springs: [number, number][] = []
    for (let i = 0; i < members.length; i++) {
      const next: MapNode[] = []
      for (const path of adjacent.get(members[i].path) ?? []) {
        const neighbor = byPath.get(path)
        if (neighbor && (indices.get(neighbor) ?? Infinity) > i) next.push(neighbor)
      }
      next.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
      let extras = 0
      for (const neighbor of next) {
        const treeEdge = !visited.has(neighbor)
        if (treeEdge) {
          visited.add(neighbor)
          indices.set(neighbor, members.length)
          members.push(neighbor)
        } else extras++
        if (treeEdge || extras <= 12) springs.push([i, indices.get(neighbor)!])
        if (treeEdge || extras <= 12 || links.length < 32000) links.push([members[i], neighbor])
        else simplified = true
      }
    }
    if (members.length > 1) settle(members, springs, root.path === center, nodes.length)
    const box = bounds(members)
    let extent = 0
    for (const node of members) {
      node.x -= box.left + box.width / 2
      node.y -= box.top + box.height / 2
      extent = Math.max(extent, Math.hypot(node.x, node.y))
    }
    islands.push({ members, x: 0, y: 0, radius: extent + (members.length === 1 ? .61 : .95) })
  }
  if (islands.length > 1) pack(islands)
  if (nodes.length) {
    const box = bounds(nodes)
    const originX = byPath.get(center)?.x ?? box.left + box.width / 2
    const originY = byPath.get(center)?.y ?? box.top + box.height / 2
    const spanX = Math.max(originX - box.left, box.left + box.width - originX, 1.45)
    const spanY = Math.max(originY - box.top, box.top + box.height - originY, 1.45)
    for (const node of nodes) {
      node.x = (node.x - originX) / spanX
      node.y = (node.y - originY) / spanY
    }
  }
  return { nodes, byPath, links, simplified }
}

type Box = Point & { width: number; height: number }

function spatialIndex<T>(size: number) {
  const cells = new Map<number, T[]>()
  function visit(box: Box, check: (key: number) => boolean) {
    for (let x = Math.floor(box.x / size); x <= (box.x + box.width) / size; x++) {
      for (let y = Math.floor(box.y / size); y <= (box.y + box.height) / size; y++) {
        if (check(x + y * 65536)) return true
      }
    }
    return false
  }
  function insert(box: Box, item: T) {
    visit(box, key => {
      const list = cells.get(key)
      if (list) list.push(item)
      else cells.set(key, [item])
      return false
    })
  }
  function some(box: Box, matches: (item: T) => boolean) {
    return visit(box, key => cells.get(key)?.some(matches) ?? false)
  }
  return { insert, some }
}

/** Index dot and label bounds in screen space. Priority labels may cover
 * nonessential dots in a dense overview, but never another label. */
export function labelField(width: number, height: number) {
  const occupied = spatialIndex<Box>(48)
  const labels = new Set<Box>()
  function reserve(box: Box, fixed = false) {
    if (fixed) labels.add(box)
    occupied.insert(box, box)
  }
  function place(point: Point, radius: number, w: number, priority: boolean) {
    const h = 21, gap = radius + 4
    const middle = Math.min(width - w - 6, Math.max(6, point.x - w / 2))
    const candidates = [
      { x: middle, y: point.y + gap },
      { x: middle, y: point.y - gap - h },
      { x: point.x + gap, y: point.y - h / 2 },
      { x: point.x - gap - w, y: point.y - h / 2 },
    ]
    for (let attempt = 0; attempt <= Number(priority); attempt++) {
      for (const { x, y } of candidates) {
        if (x < 6 || x + w > width - 6 || y < 6 || y + h > height - 6) continue
        const box = { x, y, width: w, height: h }
        if (occupied.some(box, other =>
          (!attempt || labels.has(other)) && x < other.x + other.width && x + w > other.x &&
          y < other.y + other.height && y + h > other.y)) continue
        reserve(box, true)
        return box
      }
    }
  }
  return { reserve, place }
}
