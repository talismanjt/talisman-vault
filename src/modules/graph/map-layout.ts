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

// Order disk samples along a Hilbert curve. Consecutive notes then start
// close together, without laying long chains out in visible rows.
function diskOrder(x: number, y: number, radius: number) {
  let u = Math.floor(2048 * (1 + x / radius)), v = Math.floor(2048 * (1 + y / radius))
  let order = 0
  for (let bit = 2048; bit; bit >>= 1) {
    const right = (u & bit) ? 1 : 0, upper = (v & bit) ? 1 : 0
    order = 4 * order + ((3 * right) ^ upper)
    if (!upper) {
      const next = right ? ~v : v
      v = right ? ~u : u
      u = next
    }
  }
  return order
}

// Walk branches depth-first for placement only. Seeding a whole breadth-first
// level together would put parents and leaves on opposite sides of the disk.
function branchOrder(nodes: MapNode[], springs: [number, number][]) {
  const children: number[][] = []
  for (const [a, b] of springs) (children[a] ??= []).push(b)
  const order = new Set<MapNode>()
  const stack = nodes.map((_, i) => i).reverse()
  while (stack.length) {
    const i = stack.pop()!
    if (order.has(nodes[i])) continue
    order.add(nodes[i])
    for (const child of children[i] ?? []) stack.push(child)
  }
  return [...order]
}

function seedDisk(nodes: MapNode[], springs: [number, number][], cloud: boolean) {
  const phase = seed(nodes[0].path) * Math.PI * 2
  const radius = Math.sqrt(nodes.length)
  const groupBranches = cloud && springs.length > 0
  const samples = nodes.map(({ path }, i) => {
    // Tangential jitter breaks up the golden-angle spiral without changing
    // the amount of space allotted to each note.
    const r = Math.sqrt(i)
    const jitter = cloud ? (seed(path) - .5) * 7 / Math.max(1, r) : 0
    const angle = phase + i * 2.39996323 + jitter
    const x = r * Math.cos(angle), y = r * Math.sin(angle)
    return { x, y, order: groupBranches ? diskOrder(x, y, radius) : -1 }
  })
  if (groupBranches) {
    // Let a dominant hub start in the center rather than near the rim.
    if (nodes[0].degree >= nodes.length / 4) samples[0].order = -1
    samples.sort((a, b) => a.order - b.order)
  }
  const order = groupBranches ? branchOrder(nodes, springs) : nodes
  for (let i = 0; i < nodes.length; i++) {
    order[i].x = samples[i].x
    order[i].y = samples[i].y
  }
}

/** Solve once in world space. No simulation or position changes during interaction. */
function settle(nodes: MapNode[], springs: [number, number][], anchor: boolean, machine: boolean) {
  const count = nodes.length
  const dx = new Float64Array(count)
  const dy = new Float64Array(count)
  // Small and focused maps give link forces more room to reveal structure.
  const cloud = !anchor && count >= 24
  const steps = count > 2000 ? 8 : cloud || count > 250 ? 16 : count > 60 ? 24 : 48
  const gap = cloud ? (machine ? .8 : 1.02) : 2.5
  const rest = machine ? .78 : 1.1
  seedDisk(nodes, springs, cloud)

  function repel(i: number, j: number) {
    const x = nodes[i].x - nodes[j].x, y = nodes[i].y - nodes[j].y
    const d2 = x * x + y * y
    if (d2 >= gap * gap) return
    const strength = 1 / Math.max(.0001, d2) - 1 / (gap * gap)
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
        const cell = Math.floor(nodes[i].x / gap) + Math.floor(nodes[i].y / gap) * 65536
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
      // A hub or a dense mesh must not pull the whole field into the middle.
      const distance = Math.max(.01, Math.sqrt(x * x + y * y))
      const strength = cloud ? Math.min(.24, .28 * (distance - rest)) /
        (distance * Math.sqrt(Math.max(nodes[i].degree, nodes[j].degree))) : .72 * (1 - rest / distance)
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

/**
 * Only the induced workspace graph provides springs. Parse adjacency once;
 * bound the solver's edge count independently of inventory link density.
 */
export function layoutMap(paths: string[], adjacent: Map<string, Set<string>>, center = '', machine = false): MapLayout {
  const nodes = paths.slice().sort().map(path => ({ path, degree: adjacent.get(path)?.size ?? 0, x: 0, y: 0 }))
  nodes.sort((a, b) => Number(b.path === center) - Number(a.path === center) || b.degree - a.degree)
  const byPath = new Map(nodes.map(node => [node.path, node]))
  const links: MapLayout['links'] = []
  const indices = new Map<MapNode, number>()
  const members: MapNode[] = []
  const springs: [number, number][] = []
  let simplified = false
  for (const root of nodes) {
    if (indices.has(root)) continue
    const start = members.length
    indices.set(root, start)
    members.push(root)
    for (let i = start; i < members.length; i++) {
      const next: MapNode[] = []
      for (const path of adjacent.get(members[i].path) ?? []) {
        const neighbor = byPath.get(path)
        if (neighbor && (indices.get(neighbor) ?? Infinity) > i) next.push(neighbor)
      }
      next.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
      let extras = 0
      for (const neighbor of next) {
        const treeEdge = !indices.has(neighbor)
        if (treeEdge) {
          indices.set(neighbor, members.length)
          members.push(neighbor)
        } else extras++
        if (treeEdge || extras <= 12) springs.push([i, indices.get(neighbor)!])
        if (treeEdge || extras <= 12 || links.length < 32000) links.push([members[i], neighbor])
        else simplified = true
      }
    }
  }
  // All components share the disk and repel one another, without invented links.
  if (members.length > 1) settle(members, springs, byPath.has(center), machine)
  if (nodes.length) {
    const box = bounds(nodes)
    const originX = byPath.get(center)?.x ?? box.left + box.width / 2
    const originY = byPath.get(center)?.y ?? box.top + box.height / 2
    // One radial fit for both axes. Keep tiny sets from zooming in too far.
    let span = 1.45
    for (const node of nodes) {
      node.x -= originX
      node.y -= originY
      span = Math.max(span, Math.hypot(node.x, node.y))
    }
    for (const node of nodes) {
      node.x /= span
      node.y /= span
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
