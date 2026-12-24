import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baseViewNames, evaluateBase } from '../dist/main/shared/base-tables.js'

const note = (path, properties = {}, body = '') => ({
  path: `00 Human/${path}.md`, title: 'Heading, not filename', body, properties,
})
const base = body => ({ path: '00 Human/Index.base', title: 'Index', body })
const context = { ...note('Maps/River'), aliases: ['Waterway'] }

test('Machine directory separates projects using only current indexed shortcuts', () => {
  const index = base(`views:
  - type: table
    name: Other
    filters:
      and:
        - file.name == "Context"
        - not:
            - link("01 Machine/Coding Projects/" + note.project + ".md").asFile().isTruthy()
    order: [project, updated]`)
  const notes = ['App', 'Import'].map(project => ({
    path: `01 Machine/Projects/${project}/Context.md`, body: '', properties: { project, updated: '2026-01-01' },
  }))
  assert.equal(evaluateBase(index, '', context, notes).total, 2)
  notes.push({ path: '01 Machine/Coding Projects/App.md', body: '' })
  assert.deepEqual(evaluateBase(index, '', context, notes).rows.map(row => row.cells), [['Import', '2026-01-01']])
})

test('view names preserve order; an unsupported sibling cannot silently replace the selected table', () => {
  const index = base('views: [{type: cards, name: By color}, {type: table, name: By date}]')
  assert.deepEqual(baseViewNames(index), ['By color', 'By date'])
  assert.throws(() => evaluateBase(index, '', context, []), /table/)
  assert.equal(evaluateBase(index, 'By date', context, []).title, 'By date')
  assert.throws(() => baseViewNames(base(index.body.replace('By date', 'By color'))), /ambiguous/)
  assert.throws(() => baseViewNames(base('views: [PRIVATE')), /YAML/)
})

test('exact view selection, nested folder boundaries, named columns and global plus view filters', () => {
  const index = base(`
filters:
  and:
    - file.ext == "md"
    - file.inFolder("00 Human/Trips")
    - not: [file.inFolder("00 Human/Trips/Old")]
properties:
  file.name: {displayName: Trip}
  note.status: {displayName: Stage}
views:
  - type: table
    name: Upcoming
    filters:
      and:
        - priority == "High"
        - status != "Done"
    order: [file.name, status, file.folder, note.estimated_cost]
    sort: [{property: due, direction: ASC}]
  - type: table
    name: All
    order: [file.name]
    sort: [{property: file.name, direction: DESC}]
`)
  const notes = [
    note('Trips/Falls', { status: 'Done' }), note('Trips/Old/Falls', { priority: 'High' }),
    note('Trips/Valley', { due: '2026-04-01', priority: 'High' }),
    note('Trips/East/Ridge', { status: 'Open', priority: 'High', estimated_cost: 0, due: '2026-03-31' }),
    note('Trips2/Valley', { priority: 'High' }), index,
  ]
  const before = structuredClone(notes)
  assert.deepEqual(evaluateBase(index, '', context, notes), {
    title: 'Upcoming', columns: ['Trip', 'Stage', 'folder', 'estimated_cost'], total: 2,
    rows: [
      { path: notes[3].path, cells: ['Ridge', 'Open', '00 Human/Trips/East', '0'] },
      { path: notes[2].path, cells: ['Valley', '', '00 Human/Trips', ''] },
    ],
  })
  assert.deepEqual(evaluateBase(index, 'All', context, notes).rows.map(row => row.cells[0]), ['Valley', 'Ridge', 'Falls'])
  assert.throws(() => evaluateBase(index, 'all', context, notes), /view/)
  assert.deepEqual(notes, before)
})

test('this.file resolves against the embedding note, not the Base, heading, code, or ambiguous name', () => {
  const index = base(`
filters:
  and:
    - or: [file.inFolder("00 Human/Field"), file.inFolder("00 Human/Log")]
    - or: [file.hasLink(this.file), note.category == this.file.asLink()]
views:
  - type: table
    name: Sightings
    order: [file.name, pages]
    sort:
      - {property: pages, direction: ASC}
      - {property: file.name, direction: DESC}
`)
  const notes = [
    note('Else/River'), note('Field/A', { pages: 10 }, '[[Waterway#bend|alias]]'),
    note('Field/B', { pages: 2, category: '[[Maps/River]]' }),
    note('Log/C', { pages: 2 }, '[map](../Maps/River.md#bend)'),
    note('Log/D', {}, '`[[Waterway]]`\n```\n[[Maps/River]]\n```'),
    note('Log/E', {}, '[[River]] [[Index.base]]'), index,
  ]
  assert.deepEqual(evaluateBase(index, '', context, notes).rows.map(row => row.cells),
    [['C', '2'], ['B', '2'], ['A', '10']])
  const categoryOnly = base(index.body.replace('file.hasLink(this.file), ', ''))
  assert.deepEqual(evaluateBase(categoryOnly, '', context, notes).rows.map(row => row.cells), [['B', '2']])
})

test('literal conditionals honor explicit group order; unique topic links exclude genre and unrelated folders', () => {
  const index = base(`
filters: file.inFolder("00 Human/Journal")
formulas:
  bucket: 'if(status == "New", "Next", if(status == "Done", "Past", "Other"))'
  subjects: 'file.links.filter(value.asFile() && value.asFile().inFolder("00 Human/Maps") && value != genre).unique()'
properties:
  formula.subjects: {displayName: Maps}
views:
  - type: table
    name: Journal
    order: [file.name, formula.subjects]
    groupBy: {property: formula.bucket, direction: ASC}
    groupOrder: [Past, Next, Other]
    sort: [{property: file.name, direction: ASC}]
`)
  const notes = [
    context, note('Maps/Lake'), note('Maps2/Peak'),
    note('Journal/B', { status: 'New', genre: '[[Lake]]' }, '[[Lake]] [[River|view]] [[Maps/River#end]] [[Peak]] [[Gone]]'),
    note('Journal/C', { status: 'Done' }), note('Journal/A', { status: 'New' }), note('Journal/D'),
  ]
  const result = evaluateBase(index, '', context, notes)
  assert.deepEqual(result.columns, ['name', 'Maps'])
  assert.deepEqual(result.rows.map(row => [row.group, ...row.cells]), [
    ['Past', 'C', ''], ['Next', 'A', ''], ['Next', 'B', 'River'], ['Other', 'D', ''],
  ])
})

test('unsupported logic and malformed YAML fail even with zero candidates, without leaking source or parser errors', () => {
  const views = 'views: [{name: Listing, type: table, order: [file.name]}]'
  for (const body of [
    `filters: {or: [file.hasLink(this.file), run("PRIVATE")]}\n${views}`,
    `filters: file.inFolder("PRIVATE") || true\n${views}`,
    `formulas: {value: 'if(status == "ok", "ok", run("PRIVATE"))'}\n${views}`,
    `filters: note.constructor == "PRIVATE"\n${views}`,
    `filters: &x {and: [*x]}\n${views}`,
    `filters: !!js/function PRIVATE\n${views}`,
    'views: [{type: table, name: PRIVATE, order: [formula.unknown]}]',
    'views: [{type: table, name: PRIVATE, sort: [{property: pages, direction: invalid}]}]',
    'views: [{type: cards, name: PRIVATE}]',
    'views: [{type: table, name: PRIVATE, name: duplicate}]',
    'views: [{type: table, name: PRIVATE',
  ]) assert.throws(() => evaluateBase(base(body), '', context, []), error =>
    error instanceof Error && !/PRIVATE|line \d|column \d|stack/i.test(error.message) && !error.cause)
})

test('preview sorts before limiting rows, reports total, and refuses oversized or deeply nested inputs', () => {
  const index = base('views: [{type: table, name: Pages, sort: [{property: pages, direction: DESC}]}]')
  const notes = Array.from({ length: 300 }, (_, pages) => note(`Journal/${pages}`, { pages }))
  const result = evaluateBase(index, '', context, notes)
  assert.equal(result.rows.length, 250)
  assert.equal(result.total, 300)
  assert.equal(result.rows[0].path, notes.at(-1).path)
  assert.throws(() => evaluateBase(base(' '.repeat(20_000)), '', context, []), /limits/)
  const deep = '{and: ['.repeat(10) + 'file.hasLink(this.file)' + ']}'.repeat(10)
  assert.throws(() => evaluateBase(base(`filters: ${deep}\n${index.body}`), '', context, []), /limits/)
  assert.throws(() => evaluateBase(index, '', context, Array(20_001).fill(context)), /limits/)
})

test('typed numbers sort numerically, with missing values last and literal false preserved', () => {
  const index = base(`views:
    - type: table
      name: Costs
      order: [estimated_cost, rating]
      sort: [{property: estimated_cost, direction: ASC}]`)
  const notes = [undefined, 1.5, 1.25, 0, -5].map((estimated_cost, i) =>
    note(`Items/${i}`, { estimated_cost, rating: false }))
  assert.deepEqual(evaluateBase(index, '', context, notes).rows.map(row => row.cells),
    ['-5', '0', '1.25', '1.5', ''].map(cost => [cost, 'false']))
})

test('folder restrictions run before body link scans; exceeding the link budget never returns partial matches', () => {
  const index = base(`
filters:
  and:
    - file.hasLink(this.file)
    - file.inFolder("00 Human/Field")
views: [{type: table, name: Maps}]`)
  const oversized = '[[Waterway]]' + ' '.repeat(512 * 1024)
  const item = note('Field/One', {}, '[[Waterway]]')
  assert.equal(evaluateBase(index, '', context, [item, note('Other/Big', {}, oversized)]).total, 1)
  assert.throws(() => evaluateBase(index, '', context, [item, note('Field/Big', {}, oversized)]), /limits/)
})
