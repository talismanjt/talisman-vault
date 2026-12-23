import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activityKey, parseActivity, recordOpen, requestLimit, requestSummary, revisitLimit, validYouTubeId,
} from '../src/components/videos/preferences.ts'
import { createThumbnailStore, thumbnailLimit } from '../src/components/videos/preferences-thumbnails.ts'

const id = '0123456789A'
const missing = { id, summary: '  ', watchDates: [], title: 'Not stored' }

test('only explicit open requests create revisits; repeated opens stay distinct from imported watches', () => {
  const initial = parseActivity(null)
  const requested = requestSummary(initial, missing)
  assert.deepEqual(initial, { requests: [], revisits: [] })
  assert.deepEqual(requested, { requests: [id], revisits: [] })
  const opened = recordOpen(recordOpen(requested, id, 1), id, 2)
  assert.deepEqual(opened.revisits, [{ id, at: 2 }, { id, at: 1 }])
  assert.deepEqual(missing.watchDates, [])
  const storage = new Map([[activityKey('first'), JSON.stringify(opened)]])
  assert.deepEqual(parseActivity(storage.get(activityKey('first'))), opened)
  assert.deepEqual(parseActivity(storage.get(activityKey('other'))), initial)
  assert.equal(JSON.stringify(opened).includes(missing.title), false)
})

test('requests require a missing summary and a valid ID; local records are bounded', () => {
  let data = parseActivity(null)
  assert.equal(requestSummary(data, { ...missing, summary: 'Already present' }), data)
  for (const invalid of ['../01234567', id + '\n', 'a', null, [id]]) {
    assert.equal(validYouTubeId(invalid), false)
    assert.equal(requestSummary(data, { ...missing, id: invalid }), data)
    assert.equal(recordOpen(data, invalid), data)
  }
  data = requestSummary(data, missing)
  assert.equal(requestSummary(data, missing), data)
  const total = Math.max(requestLimit, revisitLimit) + 2
  for (let i = 1; i <= total; i++) {
    const key = String(i).padStart(11, '0')
    data = requestSummary(recordOpen(data, key, i), { id: key, summary: '' })
  }
  assert.equal(data.requests.length, requestLimit)
  assert.equal(data.requests[0], id)
  assert.equal(data.revisits.length, revisitLimit)
  assert.equal(data.revisits[0].at, total)
  assert.deepEqual(parseActivity(JSON.stringify(data)), data)
})

test('invalid, excessive or corrupted storage does not invent activity or break date rendering', () => {
  for (const value of ['{', 'null', '[]', ' '.repeat(32768) + '{}']) {
    assert.deepEqual(parseActivity(value), { revisits: [], requests: [] })
  }
  assert.deepEqual(parseActivity(JSON.stringify({
    requests: [id, id, '../untrusted', 9, null],
    revisits: [null, { id, at: -1 }, { id, at: 9e15 }, { id, at: 1, title: 'Ignored' }],
  })), { requests: [id], revisits: [{ id, at: 1 }] })
})

test('session thumbnail copies are opt-in, bounded, display-only and cleared when hidden', t => {
  const storage = new Map()
  globalThis.window = { localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } }
  t.after(() => { delete globalThis.window })
  const draws = []
  const canvas = () => ({ getContext: () => ({ drawImage: (...args) => draws.push(args) }) })
  const cache = createThumbnailStore(canvas)
  const image = {}
  cache.capture(id, image)
  assert.equal(cache.size(), 0)
  cache.setMode('cached')
  cache.capture(id, image)
  assert.deepEqual(draws[0], [image, 0, 0, 320, 180])
  assert.equal(cache.paint(id, canvas()), true)
  assert.equal(createThumbnailStore(canvas).size(), 0)
  for (let i = 0; i < thumbnailLimit; i++) cache.capture(String(i).padStart(11, '0'), image)
  assert.equal(cache.size(), thumbnailLimit)
  assert.equal(cache.has(id), false)
  cache.clear()
  assert.equal(cache.size(), 0)
  cache.capture(id, image)
  cache.setMode('hidden')
  cache.capture(id, image)
  assert.equal(cache.paint(id, canvas()), false)
  assert.deepEqual([...storage.values()], ['hidden'])
  assert.equal(createThumbnailStore(canvas).mode(), 'hidden')
  const unsupported = createThumbnailStore(() => ({ getContext: () => null }))
  unsupported.setMode('cached')
  unsupported.capture(id, image)
  assert.equal(unsupported.unavailable(), true)
  assert.equal(unsupported.size(), 0)
})

test('unreadable privacy preference fails closed and a failed save is reported', () => {
  const cache = createThumbnailStore()
  assert.equal(cache.mode(), 'hidden')
  cache.setMode('online')
  assert.equal(cache.saveFailed(), true)
})
