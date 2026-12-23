import assert from 'node:assert/strict'
import test from 'node:test'
import { watchEditReturn, watchReadingReturn } from '../src/modules/library/edit-return.ts'

const note = {
  path: '00 Human/Books/Café #1 50%.md', title: 'Practice', body: 'Original',
  properties: { status: 'Reading', rating: 4 }, aliases: ['Piano'], tags: ['music'],
}
const other = { ...note, path: '00 Human/Articles/Café #1 50%.md', body: 'Different' }
const snapshot = (...humanNotes) => ({ vaultId: 'one', humanNotes })

test('reading checks only new links in the original vault, once on return and again on request', async () => {
  const target = new EventTarget()
  const log = (path, bookPath = note.path, match = 'link') => ({ path, bookPath, match })
  const before = { vaultId: 'one', books: [note], readingLogs: [log('old')], diagnostics: [{ path: 'unavailable' }] }
  const after = { ...before, readingLogs: [log('old'), log('unavailable'), log('other', other.path),
    log('guess', note.path, 'folder'), log('new2'), log('new1')] }
  const reports = []
  let calls = 0
  const watcher = watchReadingReturn(target, before, note.path, async () => ++calls === 1 ? before : after,
    (status, paths) => reports.push([status, paths]))
  watcher.observe(before)
  target.dispatchEvent(new Event('focus'))
  await Promise.resolve()
  target.dispatchEvent(new Event('focus'))
  assert.equal(calls, 1)
  assert.deepEqual(reports.at(-1), ['unchanged', []])
  await watcher.check()
  assert.deepEqual(reports.at(-1), ['changed', ['new2', 'new1']])
  watcher.observe({ ...after, books: [] })
  assert.equal(reports.at(-1)[0], 'missing')
  watcher.observe({ ...after, vaultId: 'two' })
  assert.equal(reports.at(-1)[0], 'failed')
  watcher.stop()
  watcher.observe(after)
  assert.equal(reports.at(-1)[0], 'failed')
})

function start(refresh) {
  const target = new EventTarget()
  const statuses = []
  const watch = watchEditReturn(target, 'one', note, refresh, status => statuses.push(status))
  return { ...watch, statuses, focus: () => target.dispatchEvent(new Event('focus')) }
}

test('a request is not a save; focus checks once and manual retry compares against the original note', async () => {
  const scan = Promise.withResolvers()
  let calls = 0
  const edit = start(() => ++calls === 1 ? scan.promise : Promise.resolve(snapshot(other, { ...note, body: 'Edited' })))
  assert.deepEqual(edit.statuses, ['requested'])
  edit.focus()
  edit.focus()
  await edit.check()
  assert.equal(calls, 1)
  scan.resolve(snapshot(other, { ...note, properties: { rating: 4, status: 'Reading' } }))
  await scan.promise
  edit.focus()
  assert.deepEqual(edit.statuses, ['requested', 'checking', 'unchanged'])
  await edit.check()
  assert.equal(calls, 2)
  assert.equal(edit.statuses.at(-1), 'changed')
})

test('a shell refresh can verify indexed metadata at the exact path, never a title or another vault', () => {
  const edit = start()
  edit.observe(snapshot(other))
  edit.observe({ ...snapshot(other, { ...note, body: 'Changed' }), vaultId: 'two' })
  edit.observe(snapshot(other, structuredClone(note)))
  for (const change of [{ title: 'New' }, { properties: { ...note.properties, rating: 5 } },
    { aliases: ['Play'] }, { tags: ['new'] }]) {
    edit.observe(snapshot(other, { ...note, ...change }))
  }
  assert.deepEqual(edit.statuses, ['requested', 'missing', 'failed', 'unchanged', 'changed', 'changed', 'changed', 'changed'])
})

test('failed scans stay unverified and can be retried without a second handoff', async () => {
  const results = [undefined, null, new Error('offline'), snapshot(note)]
  const edit = start(async () => {
    const result = results.shift()
    if (result instanceof Error) throw result
    return result
  })
  for (const expected of ['failed', 'failed', 'failed', 'unchanged']) {
    await edit.check()
    assert.equal(edit.statuses.at(-1), expected)
  }
  edit.focus()
  assert.equal(edit.statuses.at(-1), 'unchanged')
})

test('closing, reopening or switching notes discards focus and late scan results', async () => {
  const scan = Promise.withResolvers()
  const edit = start(() => scan.promise)
  const pending = edit.check()
  edit.stop()
  scan.resolve(snapshot(other))
  await pending
  edit.observe(snapshot(note))
  edit.focus()
  assert.deepEqual(edit.statuses, ['requested', 'checking'])

  const closed = start(async () => snapshot(note))
  closed.stop()
  closed.focus()
  assert.deepEqual(closed.statuses, ['requested'])
})
