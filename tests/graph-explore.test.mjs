import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildGraph } from '../shared/graph.ts'
import { isProjectIndex, linkEvidence, neighborhood, shortestPath, suggestionsFor } from '../shared/graph-explore.ts'

function human(title, body = '', tags = []) {
  return { path: `00 Human/${title}.md`, title, body, tags }
}

function machine(title, body = '') {
  return { path: `01 Machine/Projects/A/${title}.md`, title, body }
}

test('local distance follows the selected direction on every hop, including cycles and filtered nodes', () => {
  const a = human('A', '[[B]] [[01 Machine/Projects/A/Other]]')
  const b = human('B', '[[C]]')
  const c = human('C', '[[D]]')
  const d = human('D', '[[A]]')
  const other = machine('Other', '[[A]] [[C]]')
  const graph = buildGraph({ humanNotes: [a, b, c, d], machineNotes: [other] }, 'Human')
  assert.deepEqual(neighborhood(graph, a.path, 0, 'all'), new Map([[a.path, 0]]))
  assert.deepEqual(neighborhood(graph, a.path, 2, 'outgoing'), new Map([[a.path, 0], [b.path, 1], [c.path, 2]]))
  assert.deepEqual(neighborhood(graph, a.path, 2, 'incoming'), new Map([[a.path, 0], [d.path, 1], [c.path, 2]]))
  assert.deepEqual(neighborhood(graph, a.path, 5, 'all'), new Map([[a.path, 0], [b.path, 1], [d.path, 1], [c.path, 2]]))
  const allowed = new Set([a.path, other.path, c.path])
  assert.deepEqual(neighborhood(graph, a.path, 3, 'all', allowed), new Map([[a.path, 0]]))
  assert.equal(neighborhood(graph, b.path, 1, 'incoming', allowed).size, 0)
  assert.equal(neighborhood(graph, other.path, 1, 'outgoing').size, 0)
  assert.deepEqual(shortestPath(graph, a.path, c.path, allowed), [])
  assert.deepEqual(shortestPath(graph, a.path, other.path), [])
  assert.deepEqual(linkEvidence(graph, a.path, other.path), [])
})

test('shortest route uses backlinks, honors filters on every step and distinguishes isolated from missing notes', () => {
  const a = human('A', '[[B]] [[C]]')
  const b = human('B', '[[D]]')
  const c = human('C')
  const d = human('D', '[[End]]')
  const end = human('End', '[[C]]')
  const lone = human('Alone', '[[Unindexed]]')
  const graph = buildGraph({ humanNotes: [a, b, c, d, end, lone] }, 'Human')
  assert.deepEqual(shortestPath(graph, a.path, end.path), [a.path, c.path, end.path])
  const allowed = new Set([a.path, b.path, d.path, end.path])
  assert.deepEqual(shortestPath(graph, a.path, end.path, allowed), [...allowed])
  assert.deepEqual(shortestPath(graph, a.path, c.path, allowed), [])
  assert.deepEqual(shortestPath(graph, c.path, a.path, allowed), [])
  assert.deepEqual(shortestPath(graph, a.path, lone.path), [])
  assert.deepEqual(shortestPath(graph, lone.path, lone.path), [lone.path])
  assert.deepEqual(shortestPath(graph, 'missing', 'missing'), [])
  assert.deepEqual(linkEvidence(graph, c.path, end.path), [{ source: end.path, target: c.path, excerpt: 'C' }])
})

test('only project indexes are optional shortcuts; endpoints and similarly named records stay selectable', () => {
  for (const title of ['Tasks', 'Context', 'Activity', 'Decisions']) assert.equal(isProjectIndex(machine(title).path), true)
  for (const path of [human('Tasks').path, machine('Tasks/Context').path, machine('Tasks again').path,
    '01 Machine/Context.md', '01 Machine/Projects/A/Tasks.base']) assert.equal(isProjectIndex(path), false)
  const index = machine('Context', '[[Start]] [[End]]')
  const start = machine('Start', '[[Tasks/Context]]')
  const nested = machine('Tasks/Context', '[[Review]]')
  const review = machine('Review', '[[End]]')
  const end = machine('End')
  const graph = buildGraph({ humanNotes: [], machineNotes: [index, start, nested, review, end] }, 'Machine')
  assert.deepEqual(shortestPath(graph, start.path, end.path), [start.path, index.path, end.path])
  assert.deepEqual(shortestPath(graph, start.path, end.path, undefined, true), [start.path, nested.path, review.path, end.path])
  assert.deepEqual(shortestPath(graph, start.path, index.path, undefined, true), [start.path, index.path])
  assert.deepEqual(shortestPath(graph, index.path, end.path, undefined, true), [index.path, end.path])
  assert.deepEqual(shortestPath(graph, start.path, end.path, new Set([index.path, start.path, end.path]), true), [])
})

test('evidence quotes each true direction once, resolving labels, aliases and duplicate names against the whole inventory', () => {
  const a = human('Notes/A', [
    '> ```', '> [[Survey]]', '> ```', '    [[Survey]]', '\\[[Survey]]', '[[Twin]]',
    '%% hidden [[Survey]] %% Compare [[Survey#Map|the map]] today. `secret` <!-- hidden -->',
    'Repeated [[Survey]]',
  ].join('\n'))
  const b = { ...human('Other/Twin', 'Read [field notes](../Notes/A.md#Intro "ignored title") here.'), aliases: ['Survey'] }
  const other = machine('Twin')
  const graph = buildGraph({ humanNotes: [a, b], machineNotes: [other] }, 'Human')
  assert.equal(graph.ambiguous, 1)
  assert.deepEqual(linkEvidence(graph, a.path, b.path), [
    { source: a.path, target: b.path, excerpt: 'Compare the map today.' },
    { source: b.path, target: a.path, excerpt: 'Read field notes here.' },
  ])
  assert.deepEqual(linkEvidence(graph, a.path, other.path), [])
})

test('source excerpt stays bounded around the matching link and strips unsafe controls', () => {
  const a = human('A', `${'first '.repeat(100)}follow \u202e[[B]]\u0000 here${' last'.repeat(100)}`)
  const b = human('B')
  const graph = buildGraph({ humanNotes: [a, b] }, 'Human')
  const [{ excerpt }] = linkEvidence(graph, a.path, b.path)
  assert.ok(excerpt.length <= 160)
  assert.match(excerpt, /^….*follow B here.*…$/)
  assert.doesNotMatch(excerpt, /[\p{Bidi_Control}\p{Cc}]/u)
})

test('a stale Machine snapshot cannot invent a route, evidence or reading recommendations after refresh', () => {
  const a = machine('A', '[[B]]')
  const b = machine('B')
  const old = buildGraph({ humanNotes: [], machineNotes: [a, b] }, 'Machine')
  const nodes = [a, b].map(note => ({ id: note.title, path: note.path }))
  const edges = [{ from: 'A', to: 'B', relation: 'references', confidence: 'EXTRACTED' }]
  const graph = buildGraph({ humanNotes: [], machineNotes: [{ ...a, body: '', tags: ['Survey'] }, { ...b, tags: ['Survey'] }],
    projectGraphs: [{ project: 'A', nodes, edges }] }, 'Machine')
  assert.deepEqual(shortestPath(old, a.path, b.path), [a.path, b.path])
  assert.equal(graph.mismatched.has('A'), true)
  assert.deepEqual(shortestPath(graph, a.path, b.path), [])
  assert.deepEqual(linkEvidence(graph, a.path, b.path), [])
  assert.deepEqual(suggestionsFor(graph, a.path), [])
})

test('reading suggestions name real shared links and specific tags without creating edges or using direct links', () => {
  const a = human('A', '[[Survey]] [[Direct]]', ['Cartography', 'Notes', 'Sketching', 'Geology'])
  const b = human('B', '[[Survey]]', ['#cartography', 'Cartography'])
  const survey = human('Survey')
  const direct = human('Direct', '', ['Sketching'])
  const backlink = human('Backlink', '[[A]]', ['Geology'])
  const machineNote = { ...machine('Report', '[[Survey]] [[A]]'), tags: ['Cartography'] }
  const graph = buildGraph({ humanNotes: [a, b, survey, direct, backlink], machineNotes: [machineNote] }, 'Human')
  assert.deepEqual(suggestionsFor(graph, a.path), [{ note: b, shared: [survey], tags: ['Cartography'] }])
  assert.deepEqual(suggestionsFor(graph, machineNote.path), [])
  assert.deepEqual(shortestPath(graph, a.path, b.path), [a.path, survey.path, b.path])
  assert.deepEqual(linkEvidence(graph, a.path, b.path), [])
})

test('an isolated note can share a rare topic but generic tags, common tags and hub links alone are weak', () => {
  const a = human('A', '', ['reading', 'Fieldwork', '#Café'])
  const b = human('B', '', ['Cafe\u0301'])
  const c = human('C', '[[Hub]]', ['reading'])
  const others = ['D', 'E', 'F', 'G'].map(title => human(title, '[[Hub]]', ['Fieldwork']))
  const graph = buildGraph({ humanNotes: [a, b, c, ...others, human('Hub')] }, 'Human')
  assert.deepEqual(suggestionsFor(graph, a.path), [{ note: b, shared: [], tags: ['Café'] }])
  assert.deepEqual(suggestionsFor(graph, c.path), [])
  assert.deepEqual(shortestPath(graph, a.path, b.path), [])
})

test('top five suggestions are ranked by evidence with stable title and path tie breaks', () => {
  const topics = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(letter => `Topic ${letter}`)
  const a = human('Start', '[[Shared]]', topics)
  const related = topics.map((topic, i) => ({ ...human(String(i), i === 6 ? '[[Shared]]' : '', [topic]),
    title: i < 2 ? '0' : String(i) }))
  for (const notes of [related, [...related].reverse()]) {
    const graph = buildGraph({ humanNotes: [a, ...notes, human('Shared')] }, 'Human')
    assert.deepEqual(suggestionsFor(graph, a.path).map(item => item.note.path), [6, 0, 1, 2, 3].map(i => related[i].path))
  }
})

test('sparse route traversal stays iterative and large hubs do not flood related reading', () => {
  const notes = Array.from({ length: 10_000 }, (_, i) => human(`N${i}`, i ? `[[N${i - 1}]]` : ''))
  const graph = buildGraph({ humanNotes: notes }, 'Human')
  assert.equal(shortestPath(graph, notes[0].path, notes.at(-1).path).length, notes.length)
  const hub = human('Hub', notes.slice(0, 100).map(note => `[[${note.title}]]`).join(' '))
  const changed = buildGraph({ humanNotes: [...notes, hub] }, 'Human')
  assert.deepEqual(suggestionsFor(changed, notes[0].path), [{ note: notes[2], shared: [notes[1]], tags: [] }])
})
