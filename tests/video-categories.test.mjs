import assert from 'node:assert/strict'
import test from 'node:test'
import { categories, groupRows, videoCategories } from '../src/modules/videos/categories.ts'
import { emptyTake, opinionLimit, readTake, saveTake } from '../src/modules/videos/takes.ts'

test('subjects use exact tags first, stable ties, full aliases and no guesses', () => {
  assert.deepEqual(videoCategories(['ＰＩＡＮＯ', 'programming', 'Stoic', 'Personal Finance', 'psych', 'deep_work']), categories)
  assert.deepEqual(videoCategories(['piano', 'finance', ' Coding ', 'CODING']), ['Coding', 'Finance', 'Music'])
  assert.deepEqual(videoCategories(['musicology', 'pianola', 'log']), [])
  assert.deepEqual(videoCategories([]), [])
})

test('type order preserves unique watches, date order and the raw bulk targets', () => {
  const video = { id: '0123456789A' }
  const other = { id: '0123456789B' }
  const rows = [
    { video: other, day: '2026-12-22', type: 'Other' },
    { video, day: '2026-12-20', type: 'Music' },
    { video, day: '2026-12-22', type: 'Music' },
  ]
  const grouped = groupRows(rows, true)
  assert.equal(grouped.count, 3)
  assert.deepEqual(grouped.sections, [['Music', [rows[2], rows[1]]], ['Other', [rows[0]]]])
  assert.deepEqual(grouped.byDate, [['2026-12-22', [other, video]], ['2026-12-20', [video]]])
  assert.deepEqual(grouped.byDate, groupRows(rows, false).byDate)
})

test('takes validate inputs and preserve the saved opinion on a failed write', t => {
  const storage = new Map()
  const id = '0123456789A'
  const take = { opinion: 'Revisit', status: '' }
  globalThis.window = { localStorage: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
  } }
  t.after(() => { delete globalThis.window })
  assert.equal(saveTake('one', 'bad', take), false)
  assert.equal(saveTake('one', id, { ...take, status: 'other' }), false)
  assert.equal(saveTake('one', id, { ...take, opinion: 'x'.repeat(opinionLimit + 1) }), false)
  assert.equal(saveTake('one', id, take), true)
  assert.deepEqual(readTake('one', id), take)
  assert.deepEqual(readTake('two', id), emptyTake)
  window.localStorage.setItem = () => { throw Error('Full') }
  assert.equal(saveTake('one', id, { ...take, status: 'watched' }), false)
  assert.deepEqual(readTake('one', id), take)
  storage.set([...storage.keys()][0], '{')
  assert.equal(readTake('one', id), null)
  assert.equal(saveTake('one', id, emptyTake), true)
  assert.equal(storage.size, 0)
})
