import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { isQuiet, parseDetails, reminderAt, remindersFor, validateLinks } from '../dist/main/shared/planning-details.js'

test('repeating alerts use open occurrences, hold identity on snooze and skip DST gaps', () => {
  const card = { id: 'a', path: '01 Machine/Planner/Human/a.md', scheduledDay: '2026-03-05',
    scheduledTime: '02:30', timeZone: 'America/New_York', planningDetails: { remindBefore: 15 },
    recurrence: { frequency: 'daily', mode: 'scheduled', until: '2026-03-09', exceptions: [
      { type: 'skip', day: '2026-03-05' }, { type: 'complete', day: '2026-03-06', completedOn: '2026-03-06' },
      { type: 'move', day: '2026-03-07', to: '2026-03-10' },
    ] } }
  assert.equal(reminderAt(card), undefined)
  const result = remindersFor(card, '2026-03-10')
  assert.deepEqual(result.sort((a,b) => a.at - b.at), [
    { key: 'Human:a:2026-03-09', at: Date.parse('2026-03-09T06:15Z') },
    { key: 'Human:a:2026-03-07', at: Date.parse('2026-03-10T06:15Z') },
  ])
  assert.deepEqual(remindersFor({ ...card, status: 'Done' }, '2026-03-10'), [])
})

test('planning links reject cycles and unknown targets while retaining offline references', () => {
  const a = { id: randomUUID(), kind: 'Goal' }
  const b = { id: randomUUID(), planningDetails: { version: 1, parentGoal: a.id } }
  const c = { id: randomUUID(), planningDetails: { version: 1, dependsOn: [b.id] } }
  const cards = [a, b, c]
  assert.deepEqual(validateLinks(cards, c), [b, a])
  assert.throws(() => validateLinks(cards, { planningDetails: { dependsOn: [c.id] } }, a), /cycle/)
  assert.throws(() => validateLinks(cards, { planningDetails: { parentGoal: c.id } }), /goal/)
  assert.throws(() => validateLinks([a], c), /missing/)
  assert.deepEqual(validateLinks([a], c, c), [])
  assert.deepEqual(parseDetails(c.planningDetails, false), c.planningDetails)
  for (const invalid of [{ version: 2 }, { version: 1, unknown: 'data' }, { version: 1, dependsOn: [a.id, a.id] },
    { version: 1, remindBefore: 10 }, { version: 1, checklist: [{ title: ' ', done: false }] }]) {
    assert.throws(() => parseDetails(invalid, false))
  }
})

test('quiet hours wrap at midnight and reminders use absolute zoned minutes', () => {
  for (const [time, quiet] of [['21:59', false], ['22:00', true], ['00:00', true], ['06:59', true], ['07:00', false]]) {
    assert.equal(isQuiet(time, '22:00', '07:00'), quiet)
  }
  assert.equal(isQuiet('10:00', '09:00', '12:00'), true)
  assert.equal(isQuiet('10:00', '', ''), false)
  const card = { scheduledDay: '2026-12-24', scheduledTime: '07:00', timeZone: 'Asia/Manila', planningDetails: { remindBefore: 15 } }
  assert.equal(reminderAt(card), Date.parse('2026-12-23T22:45:00Z'))
  assert.equal(reminderAt({ ...card, status: 'Done' }), undefined)
})
