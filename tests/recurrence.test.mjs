import assert from 'node:assert/strict'
import test from 'node:test'
import { parse, stringify } from 'yaml'
import { editPattern, expandOccurrences, parseRecurrence, queueOccurrences, setException } from '../dist/main/shared/recurrence.js'

const card = (rule, scheduledDay = '2026-01-01') => ({
  id: '12345678-1234-1234-1234-123456789abc', status: 'Active', recurrence: parseRecurrence(rule), scheduledDay,
})
const daily = { frequency: 'daily' }
const days = (...args) => expandOccurrences(...args).map(item => item.scheduledDay)

test('repeat data is bounded, date-checked and canonical; bad input is never downgraded', () => {
  for (const value of [null, [], {}, false, { frequency: 'yearly' }, { ...daily, mode: 'sometimes' },
    { ...daily, version: 99 }, { ...daily, weekdays: [] }, { ...daily, until: '2026-02-29' },
    { ...daily, until: '0000-01-01' }, { ...daily, until: '2026-1-4' }, { ...daily, until: 20260101 },
    ...[[], [7], [1, 1], [-1], [1.1], ['2'], [, 1]].map(weekdays => ({ frequency: 'weekdays', weekdays })),
    { ...daily, exceptions: Array(2049) }, { ...daily, changes: Array(129) }, { ...daily, changes: {} },
    { ...daily, changes: [{ from: '2026-01-01', ...daily }, { from: '2026-01-01', frequency: 'weekly' }] },
    { ...daily, changes: [{ from: '2026-01-01', frequency: 'weekdays' }] },
    ...[{ type: 'skip', to: '2026-01-02' }, { type: 'complete' }, { type: 'move', to: '2026-13-01' },
      { type: 'skip', day: 'bad' }, { type: 'unknown' }, { type: 'skip', extra: true }].map(item =>
      ({ ...daily, exceptions: [{ day: '2026-01-01', ...item }] })),
    { ...daily, exceptions: Array(2).fill({ day: '2026-01-01', type: 'skip' }) },
  ]) assert.throws(() => parseRecurrence(value))
  assert.deepEqual(parseRecurrence({ frequency: 'weekdays', weekdays: [6, 0] }),
    { frequency: 'weekdays', weekdays: [0, 6], mode: 'scheduled' })
})

test('weekly and selected dates respect the start, inclusive end and calendar year', () => {
  const work = card({ frequency: 'weekdays', weekdays: [1, 5], until: '2026-01-05' }, '2025-12-28')
  assert.deepEqual(days(work, '2025-12-23', '2026-01-12'), ['2025-12-29', '2026-01-02', '2026-01-05'])
  assert.deepEqual(days(card({ frequency: 'weekly' }), '2026-01-03', '2026-01-15'), ['2026-01-08', '2026-01-15'])
  assert.deepEqual(days({ ...work, status: 'Done' }, '2025-12-28', '2026-01-05'), [])
  assert.deepEqual(days({ ...work, recurrence: undefined }, '2025-12-28', '2026-01-05'), [])
})

test('monthly repeats clamp once, not permanently; queries do not walk years of prior dates', () => {
  const work = card({ frequency: 'monthly' }, '0001-01-31')
  assert.deepEqual(days(work, '2028-01-31', '2028-04-30'), ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30'])
  assert.deepEqual(days(work, '2029-02-01', '2029-02-28'), ['2029-02-28'])
  assert.throws(() => expandOccurrences(work, '2028-02-30', '2028-03-01'))
  assert.throws(() => expandOccurrences(work, '2028-03-02', '2028-03-01'))
  assert.throws(() => expandOccurrences(work, '2028-01-01', '2029-01-01'))
  assert.equal(days(card(daily), '2028-01-01', '2028-12-31').length, 366)
})

test('one-day edits and snoozes retain identity across windows, midnight, YAML and same-day collisions', () => {
  const work = card(daily)
  const [original] = expandOccurrences(work, '2026-01-01', '2026-01-01')
  let rule = setException(work.recurrence, { day: original.originalDay, type: 'move', to: '2026-02-01' })
  rule = setException(rule, { day: '2026-01-02', type: 'skip' })
  const reopened = card(parse(stringify(rule)))
  assert.deepEqual(days(reopened, '2026-01-01', '2026-01-02'), [])
  const both = expandOccurrences(reopened, '2026-02-01', '2026-02-01')
  assert.equal(both.length, 2)
  assert.equal(both[0].id, original.id)
  assert.notEqual(both[0].id, both[1].id)
  assert.deepEqual(expandOccurrences(reopened, '2026-02-01', '2026-02-02').slice(0, 2), both)
  const completed = setException(reopened.recurrence, { day: original.originalDay, type: 'complete', completedOn: '2026-02-02' })
  assert.equal(completed.exceptions.length, 2)
  assert.deepEqual(expandOccurrences(card(completed), '2026-02-01', '2026-02-01'), [both[1]])
  assert.deepEqual(work, card(daily))
})

test('future and all pattern edits replace only the specified scope, keeping decisions', () => {
  const work = card({ ...daily, until: '2026-01-20', exceptions: [
    { day: '2026-01-01', type: 'complete', completedOn: '2026-01-02' },
    { day: '2026-01-02', type: 'move', to: '2026-01-03' },
    { day: '2026-01-11', type: 'skip' },
  ] })
  const changed = editPattern(work.recurrence, { frequency: 'weekly' }, '2026-01-04')
  assert.deepEqual(days(card(changed), '2026-01-01', '2026-01-31'), ['2026-01-03', '2026-01-03', '2026-01-04', '2026-01-18'])
  const all = editPattern(changed, { frequency: 'weekly' })
  assert.deepEqual(days(card(all), '2026-01-01', '2026-01-31'), ['2026-01-08', '2026-01-15'])
  assert.deepEqual(all.exceptions.map(item => item.type), ['complete', 'skip'])
  assert.equal(work.recurrence.exceptions.length, 3)
})

test('completion-based work waits for a decision and restarts from the completion day, not today', () => {
  const work = card({ frequency: 'weekly', mode: 'completion' })
  const start = '2026-01-01'
  const end = '2026-01-31'
  assert.deepEqual(days(work, start, end), [start])
  assert.deepEqual(days(work, '2026-01-02', end), [])
  const done = setException(work.recurrence, { day: start, type: 'complete', completedOn: '2026-01-06' })
  assert.deepEqual(days(card(parse(stringify(done))), start, end), ['2026-01-13'])
  const skipped = setException(done, { day: '2026-01-13', type: 'skip' })
  assert.deepEqual(days(card(skipped), start, end), ['2026-01-20'])
  assert.deepEqual(days(card({ ...skipped, until: '2026-01-19' }), start, end), [])
  assert.deepEqual(days(card({ ...done, mode: 'scheduled' }), start, end), ['2026-01-08', '2026-01-15', '2026-01-22', '2026-01-29'])
  assert.deepEqual(days(card(editPattern(done, daily, '2026-01-13')), start, end), ['2026-01-13'])
  assert.deepEqual(days(card(editPattern(done, { frequency: 'weekdays', weekdays: [0] })), start, end), ['2026-01-11'])
  const early = setException(done, { day: '2026-01-13', type: 'complete', completedOn: '2026-01-10' })
  assert.deepEqual(days(card(early), start, end), ['2026-01-17'])
  assert.deepEqual(days(card(editPattern(early, daily)), start, end), ['2026-01-14'])
  assert.deepEqual(days(card(editPattern(work.recurrence, { frequency: 'weekdays', weekdays: [0] }, start)), start, end), ['2026-01-04'])
})

test('gaps and folds remain visible exactly once, but cannot trigger reminders', () => {
  for (const [day, scheduledTime] of [['2026-03-08', '02:15'], ['2026-11-01', '01:30']]) {
    const work = { ...card(daily), scheduledTime, timeZone: 'America/New_York' }
    const [occurrence] = expandOccurrences(work, day, day)
    assert.equal(occurrence.invalidTime, true)
    assert.equal(occurrence.instant, undefined)
    const moved = setException(work.recurrence, { type: 'move', day, to: '2026-11-02' })
    const [fixed] = expandOccurrences({ ...work, recurrence: moved }, '2026-11-02', '2026-11-02')
    assert.equal(fixed.invalidTime, false)
    assert.equal(fixed.id, occurrence.id)
    assert.equal(fixed.instant, Date.parse(`2026-11-02T${scheduledTime}:00-05:00`))
  }
  const midnight = { ...card(daily), scheduledTime: '00:00', timeZone: 'Asia/Manila' }
  assert.equal(expandOccurrences(midnight, '2026-01-01', '2026-01-01')[0].instant, Date.parse('2025-12-31T16:00Z'))
})

test('adjacent queue windows neither lose nor double-count work across local midnight', () => {
  const work = { ...card(daily), scheduledTime: '00:15', timeZone: 'Pacific/Kiritimati' }
  const queue = day => queueOccurrences(work, day, day, 'Pacific/Pago_Pago')
  const [previous] = queue('2025-12-30')
  const [next] = queue('2025-12-31')
  assert.equal(previous.localDay, '2025-12-30')
  assert.equal(previous.occurrence.originalDay, '2026-01-01')
  assert.equal(next.occurrence.originalDay, '2026-01-02')
  assert.notEqual(previous.occurrence.id, next.occurrence.id)
  assert.deepEqual(queueOccurrences(card(daily), '2025-12-30', '2025-12-31', 'Pacific/Pago_Pago'), [])
})
