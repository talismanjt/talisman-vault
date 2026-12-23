import assert from 'node:assert/strict'
import test from 'node:test'
import {
  alternateAnswers, gradeReview, indexedPrompts, parseHistory, reviewCard, reviewKey, reviewQueue,
} from '../dist/main/shared/learning.js'

const root = '01 Machine/Projects/Machine Intelligence/Cards/'
const path = `${root}Practice.md`
const today = '2026-12-28'
const note = {
  path, title: 'What should you check?',
  body: 'Source: [[00 Human/Practice #1|Practice]] · [[00 Human/Practice #1]] · [[00 Human/../Other]]\n\n> [!question]- Reveal answer\n> Check the result.\n>\n> Repeat.\n\n## Reviews\nNo grades here.',
}
const brief = { date: today, reviews: [note] }
const prompts = (current, notes = [note]) => indexedPrompts({ brief: current, machineNotes: notes })

test('only structured, indexed Machine Intelligence prompts qualify, never a brief reference alone', () => {
  assert.deepEqual(reviewCard(note), {
    path, question: note.title, answer: 'Check the result.\n\nRepeat.', evidence: ['00 Human/Practice #1.md'],
  })
  for (const body of ['ordinary prose', '> [!question] Reveal answer\n>\nOther text', `%%\n${note.body}\n%%`, `\`\`\`\n${note.body}\n\`\`\``]) {
    assert.equal(reviewCard({ ...note, body }), null)
  }
  for (const invalid of ['00 Human/Practice.md', `${root}Index.md`, `${root}../Other.md`, `${root}Test.base`]) {
    assert.equal(reviewCard({ ...note, path: invalid }), null)
  }
  assert.equal(prompts(brief, []).size, 0)
  assert.equal(prompts(brief, [note, note]).size, 1)
})

test('stale and missing briefs do not assign due dates; explicit card dates outrank a listing', () => {
  assert.equal(reviewQueue(prompts(brief), [], today).due[0].date, today)
  for (const current of [null, { ...brief, date: '2026-12-27' }, { ...brief, date: '2026-12-29' }]) {
    const result = reviewQueue(prompts(current), [], today)
    assert.equal(result.due.length, 0)
    assert.equal(result.practice[0].date, undefined)
  }
  const dated = (file, due) => ({ ...note, path: `${root}${file}.md`, properties: { due } })
  const queue = reviewQueue(prompts(brief, [dated('Practice', '2027-01-01'), dated('Missing', '2026-02-29'),
    dated('Recent', today), dated('Earlier', '2026-11-10')]), [], today)
  assert.deepEqual(queue.due.map(item => item.date), ['2026-11-10', today])
  assert.equal(queue.scheduled[0].date, '2027-01-01')
  assert.equal(queue.practice.length, 1)
})

test('only another indexed prompt with the same question and a different answer is offered for comparison', () => {
  const other = { ...note, path: `${root}Other.md`, body: note.body.replace('Repeat.', 'Stop.') }
  const same = { ...note, path: `${root}Copy.md`, body: note.body.replace('Repeat.', '   Repeat.') }
  const unrelated = { ...other, path: `${root}Different.md`, title: 'Another question?' }
  const cards = prompts(null, [note, other, same, unrelated])
  assert.deepEqual(alternateAnswers(cards.get(path), cards.values()), [cards.get(other.path)])
})

test('a grade survives unrelated, missing and stale briefs; unavailable cards keep their schedule but cannot be graded', () => {
  const first = gradeReview(path, today, 'Good')
  assert.equal(first.next, '2027-01-04')
  const saved = parseHistory(JSON.stringify([first]))
  for (const current of [brief, null, { date: first.next, reviews: [] }]) {
    const cards = prompts(current, [{ ...note, properties: { due: '2026-12-20' } }])
    const queue = reviewQueue(cards, saved, today)
    assert.equal(queue.due.length + queue.practice.length, 0)
    assert.equal(queue.scheduled[0].date, first.next)
    assert.equal(reviewQueue(cards, saved, first.next).due[0].origin, 'Local schedule')
    assert.equal(reviewQueue(cards, saved, '2027-02-01').due.length, 1)
  }
  const missing = reviewQueue(prompts(brief, []), saved, first.next)
  assert.deepEqual(missing.unavailable, [first])
  assert.deepEqual(missing.due, [])
  const second = gradeReview(path, first.next, 'Hard')
  assert.equal(reviewQueue(prompts(null), [...saved, second], first.next).scheduled[0].date, '2027-01-07')
  assert.deepEqual(saved, [first])
})

test('history is vault-specific, uses local calendar labels and rejects corrupt records without manufacturing events', () => {
  assert.notEqual(reviewKey('vault-A'), reviewKey('vault-B'))
  assert.deepEqual(parseHistory(null), [])
  assert.equal(parseHistory('broken JSON'), null)
  const event = gradeReview(path, '2028-02-28', 'Again')
  assert.equal(event.next, '2028-02-29')
  assert.equal(gradeReview(path, '2026-03-08', 'Easy').next, '2026-03-22')
  assert.deepEqual(parseHistory(JSON.stringify([event])), [event])
  for (const bad of [{ grade: '__proto__' }, { day: '2026-02-29' }, { next: today }, { path: `${root}../Test.md` }]) {
    assert.equal(parseHistory(JSON.stringify([event, { ...event, ...bad }])), null)
  }
})
