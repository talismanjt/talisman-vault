import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecall, queryTerms, selectionHeading } from '../dist/main/shared/recall.js'

const note = (title, body, more = {}) => ({ title, body, context: 'Library', path: `00 Human/${title}.md`, ...more })
const passage = note('Viewing angles', `# Viewing angles

## **West** wall
The wet stones shone like amber sundials. Return at 18:40.

## East wall
The path is in shade.`)

test('the current index is built on first search and reused for subsequent queries', () => {
  let builds = 0
  const lookup = createRecall(() => {
    builds++
    return [note('West wall', '# West wall\n\nThree stones shone like amber sundials.')]
  })
  assert.equal(lookup('', 30).total, 0)
  assert.equal(builds, 0)
  const [hit] = lookup('amber', 30).hits
  assert.equal(hit.fragment, 'West wall')
  assert.equal(hit.excerpt, 'Three stones shone like amber sundials.')
  assert.equal(lookup('stones', 30).total, 1)
  assert.equal(builds, 1)
})

test('a body-only phrase finds a cited passage, respecting case, quotes, and Unicode normalization', () => {
  const lookup = createRecall([note('Unrelated', 'Amber rays and sundials'), passage, note('Café', 'A pause')])
  const { total, hits: [hit] } = lookup('"AMBER sundials"', 30)
  assert.equal(total, 1)
  assert.equal(hit.reason, 'Passage')
  assert.match(hit.excerpt, /like amber sundials/)
  assert.equal(hit.entry.path, passage.path)
  assert.equal(hit.fragment, '**West** wall')
  assert.deepEqual(lookup('amber sundials', 2).hits.map(hit => hit.entry.title), ['Viewing angles', 'Unrelated'])
  assert.equal(lookup('cafe\u0301', 1).hits[0].reason, 'Title')
  assert.equal(lookup('angles "amber sundials"', 3).total, 1)
  assert.deepEqual(queryTerms('  AMBER amber "two stones" '), ['amber', 'two stones'])
})

test('match order favors exact titles, paths and adjacent words, with stable paging and active scope', () => {
  const rows = Array.from({ length: 45 }, (_, i) => note(`Entry ${i}`, 'amber sundials'))
  const lookup = createRecall([...rows, note('Amber sundials', ''), note('On the wall', '', {
    path: '01 Machine/Projects/Amber sundials/Context.md',
  })])
  assert.equal(lookup('', 30).total, 0)
  const result = lookup('amber sundials', 30)
  assert.equal(result.total, 47)
  assert.equal(result.hits.length, 30)
  assert.deepEqual(result.hits.slice(0, 3).map(hit => hit.reason), ['Title', 'Path', 'Passage'])
  assert.equal(lookup('amber sundials', 60).hits[30].entry.title, 'Entry 28')
  assert.equal(lookup('amber sundials', 1, item => item.path.startsWith('00 Human/')).total, 46)
  assert.equal(lookup('Library', 1).hits[0].reason, 'Details')
})

test('Markdown comments and fenced samples stay out of snippets; a thought is plain text', () => {
  const hidden = '%%hidden memo%%\n<!-- hidden line -->\n```text\nhidden sample\n```\nVisible words'
  const lookup = createRecall([note('Note', hidden), note('Local', hidden, { plainText: true, path: '' })])
  assert.equal(lookup('hidden', 2).total, 1)
  assert.equal(lookup('hidden', 1).hits[0].reason, 'Saved thought')
  const [visible] = lookup('visible', 1).hits
  assert.doesNotMatch(visible.excerpt, /hidden/)
  assert.match(visible.excerpt, /Visible words/)
})

test('ambiguous headings fall back to the full source and deep matches have bounded excerpts', () => {
  const long = `${'x'.repeat(200_000)} north 🍂 [dusk]. ${'y'.repeat(200_000)}`
  const lookup = createRecall([note('Survey', `# Memo\n## One\nFirst\n## ONE\n${long}`)])
  const [hit] = lookup('[dusk].', 1).hits
  assert.equal(hit.fragment, undefined)
  assert.match(hit.excerpt, /north 🍂 \[dusk\]/)
  assert.ok(hit.excerpt.length < 210)
  assert.ok(hit.excerpt.isWellFormed())
})

test('selection uses a unique visible passage; repeated text and hidden headings never guess a source', () => {
  const body = '# Survey\nA stone\n## North\nBlue sky\n%%\n## Example\nUnknown\n%%\n## South\nCafe\u0301\nA stone\n'
  assert.equal(selectionHeading(body, 'Café'), 'South')
  assert.equal(selectionHeading(body, 'Blue sky'), 'North')
  assert.equal(selectionHeading(body, 'A stone'), undefined)
  assert.equal(selectionHeading(body, 'Unknown'), undefined)
  assert.equal(selectionHeading(body, ''), undefined)
})

test('expanded lowercase letters before a match do not shift the cited heading', () => {
  const body = `# Survey\n${'İ'.repeat(500)}\n## West\nLight on the rail.\n## East\n${'x'.repeat(700)}`
  const [hit] = createRecall([note('Coast', body)])('Light', 1).hits
  assert.equal(hit.fragment, 'West')
  assert.match(hit.excerpt, /Light on the rail/)
})
