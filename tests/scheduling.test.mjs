import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calendarDays, clockLabel, displayScheduleDay, resolveWallTime, scheduleDays, shiftDay, shiftMonth,
} from '../shared/scheduling.ts'

const date = '2026-12-23'
const card = (id, time, estimateMinutes, timeZone = 'UTC') => ({
  id, scheduledDay: date, status: 'Planned', estimateMinutes, ...(time && { scheduledTime: time, timeZone }),
})

test('calendar navigation is Monday-first and independent of local DST and leap years', () => {
  assert.deepEqual(calendarDays('2027-01-01', false), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
  ])
  assert.equal(shiftDay('2026-03-08', 1), '2026-03-09')
  assert.equal(shiftMonth('2028-01-31', 1), '2028-02-29')
  assert.equal(shiftMonth('2027-03-31', -1), '2027-02-28')
  assert.equal(shiftMonth('2027-01-15', -1), '2026-12-15')
  assert.equal(calendarDays('2021-02-10', true).length, 28)
  const month = calendarDays('2026-03-10', true)
  assert.equal(month.length, 42)
  assert.equal(month[0], '2026-02-23')
  assert.equal(month.at(-1), '2026-04-05')
  assert.equal(clockLabel(5), '00:05')
  assert.equal(clockLabel(1439), '23:59')
})

test('zone resolution rejects malformed and missing times; distinguishes both fold instants', () => {
  for (const [day, time, zone] of [
    ['2026-02-29', '10:00', 'UTC'], [date, '24:00', 'UTC'], [date, '9:00', 'UTC'], [date, '00:60', 'UTC'],
    [date, '10:00', '+08:00'], [date, '10:00', 'Moon/Sea'], ['2026-03-08', '02:30', 'America/New_York'],
    ['2026-10-04', '02:15', 'Australia/Lord_Howe'], ['2011-12-30', '12:00', 'Pacific/Apia'],
  ]) assert.deepEqual(resolveWallTime(day, time, zone), [])
  assert.deepEqual(resolveWallTime('2026-11-01', '01:30', 'America/New_York'),
    [Date.parse('2026-11-01T05:30Z'), Date.parse('2026-11-01T06:30Z')])
  assert.equal(resolveWallTime('2026-04-05', '01:40', 'Australia/Lord_Howe').length, 2)
  assert.deepEqual(resolveWallTime(date, '00:15', 'Asia/Kathmandu'), [Date.parse('2026-12-22T18:30Z')])
})

test('all-day work floats, timed work shifts dates, deadlines never schedule or move cards', () => {
  const inputs = [
    card('timed', '01:15', 90, 'Asia/Manila'), card('floating', undefined, 45),
    { id: 'deadline', due: date }, { ...card('done', '10:00', 30), status: 'Done' },
    card('unknown', '10:30'), card('all-day unknown'), { ...card('other', '22:30', 60), due: '2027-01-02' },
  ]
  const before = structuredClone(inputs)
  const { days } = scheduleDays(inputs, ['2026-12-22', date], 'UTC')
  assert.equal(displayScheduleDay(date, '01:15', 'Asia/Manila', 'UTC'), '2026-12-22')
  assert.equal(displayScheduleDay(date, undefined, undefined, 'UTC'), date)
  assert.equal(days.get('2026-12-22').blocks[0].start, 17 * 60 + 15)
  assert.equal(days.get('2026-12-22').minutes, 90)
  assert.equal(days.get(date).minutes, 105)
  assert.equal(days.get(date).unknown, 2)
  assert.deepEqual(days.get(date).allDay.map(item => item.id), ['floating', 'all-day unknown'])
  assert.deepEqual(days.get(date).blocks.map(block => block.card.id), ['done', 'unknown', 'other'])
  assert.deepEqual(inputs, before)
})

test('overlap flags use elapsed half-open intervals, including nested and cross-zone work', () => {
  const { days } = scheduleDays([
    card('adjacent', '11:00', 30), card('outer', '09:00', 120), card('inner', '09:20', 10),
    card('another', '18:35', 15, 'Asia/Manila'), { ...card('done', '11:15', 15), status: 'Done' },
    card('marker', '11:20'),
  ], [date], 'UTC')
  assert.deepEqual(days.get(date).blocks.filter(block => block.conflict).map(block => block.card.id),
    ['outer', 'inner', 'another'])
  assert.equal(days.get(date).minutes, 175)
})

test('overnight work is split at local midnight even across a spring-forward day', () => {
  const dates = ['2026-03-07', '2026-03-08', '2026-03-09']
  const zone = 'America/New_York'
  const { days, invalid } = scheduleDays([
    { ...card('long', '23:30', 1440, zone), scheduledDay: dates[0] },
    { ...card('gap', '02:30', 30, zone), scheduledDay: dates[1] },
    { ...card('next', '00:15', 45, zone), scheduledDay: dates[2] },
  ], dates, zone)
  assert.deepEqual(invalid.map(item => item.id), ['gap'])
  assert.deepEqual(Array.from(days.values(), value => value.minutes), [30, 1380, 75])
  assert.equal(days.get(dates[1]).blocks[0].continued, true)
  assert.equal(days.get(dates[1]).blocks[0].conflict, false)
  assert.equal(days.get(dates[2]).blocks.every(block => block.conflict), true)
})

test('two projected starts in a repeated hour do not create a false overlap', () => {
  const day = '2026-11-01'
  const cards = ['05:00', '06:00'].map(time => ({ ...card(time, time, 45), scheduledDay: day }))
  const { days } = scheduleDays(cards, [day], 'America/New_York')
  assert.deepEqual(days.get(day).blocks.map(({ start, conflict }) => [start, conflict]), [[60, false], [60, false]])
  assert.equal(days.get(day).minutes, 90)
})
