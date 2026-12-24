import assert from 'node:assert/strict'
import test from 'node:test'
import { initialView, labelField, layoutMap, maxZoom, minZoom, zoomAt } from '../src/modules/graph/map-layout.ts'

function links(pairs) {
  const graph = new Map()
  for (const [a, b] of pairs) {
    if (!graph.has(a)) graph.set(a, new Set())
    if (!graph.has(b)) graph.set(b, new Set())
    graph.get(a).add(b)
    graph.get(b).add(a)
  }
  return graph
}

function assertRound({ nodes }) {
  const radii = nodes.map(({ x, y }) => Math.hypot(x, y))
  assert.ok(radii.every(r => r <= 1.000001), 'no corners outside the fitted disk')
  assert.ok(radii.filter(r => r < .4).length > nodes.length * .07, 'populated center')
  assert.ok(radii.filter(r => r > .8).length > nodes.length * .18, 'no compressed core with distant outliers')
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4
    const extent = Math.max(...nodes.map(({ x, y }) => x * Math.cos(angle) + y * Math.sin(angle)))
    assert.ok(extent > .82, `fill the disk in direction ${i}, got ${extent}`)
  }
}

test('fit is deterministic across inventory and edge order, with distinct islands and a pinned local center', () => {
  const paths = ['A/Note', 'B/Note', 'C', 'D', 'E', 'F', 'G']
  const pairs = [['A/Note', 'C'], ['A/Note', 'D'], ['D', 'C'], ['B/Note', 'E'], ['E', 'F'], ['F', 'B/Note']]
  const map = layoutMap(paths, links(pairs))
  assert.deepEqual(map, layoutMap(paths.toReversed(), links(pairs.toReversed())))
  assert.equal(map.links.length, pairs.length)
  assert.equal(map.byPath.get('G').degree, 0)
  const a = map.byPath.get('A/Note')
  const distance = path => Math.hypot(a.x - map.byPath.get(path).x, a.y - map.byPath.get(path).y)
  assert.ok(distance('C') < distance('B/Note'))
  const local = layoutMap(['A/Note', 'C'], links(pairs), 'C')
  assert.deepEqual(local.byPath.get('C'), { path: 'C', x: 0, y: 0, degree: 2 })
  assert.equal(local.links.length, 1)
  assert.equal(local.nodes.length, 2)
  assert.deepEqual(layoutMap([], links(pairs)).nodes, [])
  assert.deepEqual(layoutMap(['G'], links(pairs)).nodes, [{ path: 'G', x: 0, y: 0, degree: 0 }])
})

test('sparse, hub-heavy and dense overviews stay bounded and use only actual edges', () => {
  const paths = Array.from({ length: 10_000 }, (_, i) => `Note ${i}`)
  const dense = paths.slice(0, 360)
  for (const [notes, graph] of [
    [paths.slice(0, 2005), new Map()],
    [paths, links(paths.filter((_, i) => i % 2).map(path => [paths[0], path]))],
    [dense, links(dense.flatMap((path, i) => dense.slice(0, i).map(other => [path, other])))],
  ]) {
    const map = layoutMap(notes, graph)
    assert.equal(map.nodes.length, notes.length)
    assert.equal(map.byPath.size, notes.length)
    assert.equal(map.simplified, notes === dense)
    assert.ok(map.links.length <= 32_000 + 13 * notes.length)
    assert.ok(map.links.every(([a, b]) => graph.get(a.path).has(b.path)))
    assert.ok(map.nodes.every(({ x, y }) => Math.abs(x) <= 1.000001 && Math.abs(y) <= 1.000001))
    assertRound(map)
    assert.equal(new Set(map.nodes.map(({ x, y }) => `${x},${y}`)).size, notes.length)
    if (!graph.size) {
      // A runaway fallback placement must not compress the cloud into the center.
      assert.ok(map.nodes.filter(({ x, y }) => x * x + y * y > .16).length > notes.length / 2)
    }
  }
})

test('long chains fill a disk without stretching successive links across the map', () => {
  const paths = Array.from({ length: 10_000 }, (_, i) => `Station ${i}`)
  const map = layoutMap(paths, links(paths.slice(1).map((path, i) => [paths[i], path])))
  assertRound(map)
  assert.equal(map.links.length, paths.length - 1)
  const length = map.links.reduce((sum, [a, b]) => sum + Math.hypot(a.x - b.x, a.y - b.y), 0)
  assert.ok(length / map.links.length < .03)
})

test('both workspaces keep the same evidence and silhouette, with closer Machine neighborhoods', () => {
  const paths = Array.from({ length: 336 }, (_, i) => `Synthetic note ${i}`)
  const branches = paths.slice(1).map((path, i) => [paths[Math.floor((i + 1) / 3)], path])
  const scattered = branches.concat(paths.map((path, i) => [path, paths[(i * 71 + 3) % paths.length]]))
  for (const pairs of [branches, scattered]) {
    const human = layoutMap(paths, links(pairs), '')
    const machine = layoutMap(paths, links(pairs), '', true)
    assertRound(human)
    assertRound(machine)
    assert.deepEqual(human, layoutMap(paths, links(pairs), '', false))
    assert.deepEqual(machine, layoutMap(paths.toReversed(), links(pairs.toReversed()), '', true))
    const edges = map => map.links.map(([a, b]) => [a.path, b.path])
    assert.deepEqual(edges(machine), edges(human))
    const gaps = map => map.nodes.map(a => Math.min(...map.nodes.map(b =>
      a === b ? Infinity : Math.hypot(a.x - b.x, a.y - b.y))))
    const humanGaps = gaps(human), machineGaps = gaps(machine)
    const mean = values => values.reduce((sum, d) => sum + d, 0) / values.length
    assert.ok(Math.min(...machineGaps, ...humanGaps) > .03)
    assert.ok(mean(machineGaps) < mean(humanGaps) * .95)
    if (pairs === branches) {
      assert.ok(mean(human.links.map(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y))) < .2)
    }
  }
})

test('equal disconnected components are separated without locking their centers into rows', () => {
  const pairs = Array.from({ length: 30 }, (_, i) => [`A/${i}`, `B/${i}`])
  const paths = pairs.flat()
  const { byPath } = layoutMap(paths, links(pairs))
  const centers = pairs.map(([a, b]) => {
    const first = byPath.get(a), second = byPath.get(b)
    return [(first.x + second.x) / 2, (first.y + second.y) / 2]
  })
  assert.ok(new Set(centers.map(([, y]) => y.toFixed(2))).size > pairs.length / 2)
  for (const [x, y] of centers) {
    assert.equal(centers.filter(([u, v]) => Math.hypot(x - u, y - v) < .08).length, 1)
  }
})

test('zoom keeps the world point under the cursor fixed, including at both limits', () => {
  const cursor = { x: 60, y: -100 }
  const before = { ...initialView, x: -40, y: 20 }
  const after = zoomAt(before, 2, cursor)
  assert.deepEqual(after, { x: -140, y: 140, zoom: 2 })
  assert.deepEqual(zoomAt(after, .5, cursor), before)
  for (const [factor, zoom] of [[1e6, maxZoom], [.0001, minZoom]]) {
    const next = zoomAt(before, factor, cursor)
    assert.equal(next.zoom, zoom)
    for (const key of ['x', 'y']) assert.equal((cursor[key] - next[key]) / zoom, cursor[key] - before[key])
  }
})

test('captions avoid reserved dots, other labels and margins, even when placement is crowded', () => {
  const field = labelField(280, 140)
  const point = { x: 125, y: 70 }
  field.reserve({ x: 110, y: 78, width: 30, height: 25 })
  const first = field.place(point, 6, 110, false)
  assert.ok(first.y + first.height < point.y)
  const boxes = [first]
  for (let i = 0; i < 50; i++) {
    const box = field.place({ x: i * 5, y: 75 }, 5, 90, true)
    if (!box) continue
    assert.ok(box.x >= 6 && box.x + box.width <= 274 && box.y >= 6 && box.y + box.height <= 134)
    for (const other of boxes) {
      assert.ok(box.x >= other.x + other.width || other.x >= box.x + box.width ||
        box.y >= other.y + other.height || other.y >= box.y + box.height)
    }
    boxes.push(box)
  }
  assert.ok(boxes.length > 1 && boxes.length < 50)
  field.reserve({ x: 0, y: 0, width: 280, height: 140 }, true)
  assert.equal(field.place(point, 5, 20, true), undefined)
})
