import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildGraph, connectionsFor, createLinkResolver, direction, linkedTargets, sharedNeighbors } from '../shared/graph.ts'

function note(path, body = '', aliases) {
  return { path, title: path.split('/').at(-1).replace(/\.(md|base)$/, ''), body, properties: { aliases } }
}

test('resolver returns only canonical indexed paths; ambiguity never depends on order', () => {
  const source = note('00 Human/Books/Source.md')
  const book = note('00 Human/Books/Café.md', '', ['Espresso', 'Morning'])
  const other = note('01 Machine/Logs/Café.md', '', 'Morning')
  const base = note('00 Human/Reading List.base')
  const fake = note('00 Human/Books/01 Machine/Outside.md')
  for (const records of [[source, book, other, base, fake], [fake, base, other, book, source]]) {
    const resolve = createLinkResolver(records)
    const link = target => resolve(source.path, target)
    for (const target of ['![[Espresso#Part: One|Read]]', './Café#^block-id', 'Books/cafe\u0301', '00 Human/Books/Café.md']) {
      assert.deepEqual(link(target), { status: 'resolved', path: book.path })
    }
    assert.deepEqual(link('[[#Local heading]]'), { status: 'resolved', path: source.path })
    assert.deepEqual(link('../Reading%20List.base#Table'), { status: 'resolved', path: base.path })
    assert.deepEqual(link('01 Machine/Logs/Café'), { status: 'resolved', path: other.path })
    assert.equal(link('Café').status, 'ambiguous')
    assert.equal(link('Morning').status, 'ambiguous')
    assert.equal(link('01 Machine/Outside').status, 'missing')
    assert.equal(link('../Missing').status, 'missing')
    for (const target of ['/private/path', '../../01 Machine/Logs/Café', './%2e%2e/%2e%2e/outside',
      'file://unsafe', 'bad\\name', 'bad%00name', 'foo//bar', 'https://example.test', './.hidden/x']) {
      assert.equal(link(target).status, 'unsafe', target)
    }
    assert.equal(resolve('outside.md', 'Morning').status, 'unsafe')
  }
})

test('literal # and % in indexed names take precedence over fragments and decoding', () => {
  const path = '01 Machine/Projects/Notebook/Tasks/Nested/Check café #1 50%.md'
  const source = '01 Machine/Projects/Notebook/Tasks.md'
  const resolve = createLinkResolver([{ path: source }, { path, aliases: ['Review'] }, { path: path.replace(' #1 50%', '') }])
  for (const target of [path, `[[${path}|Check]]`, 'Check café #1 50%', 'Review#Notes']) {
    let fragment = ''
    assert.deepEqual(resolve(source, target, value => { fragment = value }), { status: 'resolved', path })
    assert.equal(fragment, target === 'Review#Notes' ? 'Notes' : '')
  }
})

test('prose scanner handles embeds and relative Markdown without interpreting comments, code or remote targets', () => {
  const body = [
    '[[First]] [[First|again]] ![[Second#^block|label]] [See](../Third.md#heading)',
    '![Table](Local%20List.base) [Elsewhere](https://example.test/External.md)',
    '`[[inline]]` \\[[escaped]] %%[[comment]]%% <!-- [[html]] -->',
    '    [[indented]]', '> ```js', '> [[quoted]]', '> ```',
    '~~~', '[[fence]]', '~~~', '[[Fourth]]',
  ].join('\n')
  assert.deepEqual(linkedTargets(body), ['First', 'Second#^block', '../Third.md#heading', './Local%20List.base', 'Fourth'])
})

test('both maps include indexed isolates and Bases, exclude phantom tasks, separate cross-workspace links', () => {
  const human = note('00 Human/Index.md', '[[01 Machine/Daily/Log]] [[Missing]] [[Twin]]')
  const log = note('01 Machine/Daily/Log.md', '[[Index]] [[Brief]]')
  const brief = note('01 Machine/Outputs/Brief.md')
  const inventory = {
    humanNotes: [human, note('00 Human/Twin.md'), note('00 Human/Table.base', '[[Twin]]')],
    machineNotes: [log, brief, note('01 Machine/Twin.md'), note('01 Machine/Planner/Machine/Card.md')],
    tasks: [note('01 Machine/Unindexed.md')],
  }
  const left = buildGraph(inventory, 'Human')
  const right = buildGraph(inventory, 'Machine')
  assert.deepEqual([...left.notes.keys()], inventory.humanNotes.map(record => record.path))
  assert.deepEqual([...right.notes.keys()], inventory.machineNotes.map(record => record.path))
  assert.equal(left.adjacent.size, 0)
  assert.equal(left.ambiguous, 1)
  assert.equal(left.unresolved, 2)
  assert.equal(right.unresolved, 0)
  assert.deepEqual([...left.cross.get(human.path)], [log.path])
  assert.deepEqual([...right.cross.get(log.path)], [human.path])
  assert.equal(direction(left, human.path, log.path), 'both')
  assert.equal(direction(right, log.path, brief.path), 'outgoing')
  assert.equal(direction(right, brief.path, log.path), 'incoming')
  assert.equal(right.notes.size - right.adjacent.size, 2)
  assert.equal(right.snapshots, 0)
})

test('strength ranks direct neighbors by distinct shared notes then reciprocity, never repeated links or tags', () => {
  const a = note('00 Human/A.md', '[[A]] [[B]] [[B#^2]] [[C]] [[D]] [[E]]')
  const b = note('00 Human/B.md', '[[A]] ![[C]] [[D]] [[C|again]]')
  const c = note('00 Human/C.md', '[[B]]')
  const d = note('00 Human/D.md', '[[A]]')
  const e = note('00 Human/E.md', '[[A]]')
  a.tags = e.tags = ['field']
  const graph = buildGraph({ humanNotes: [a, b, c, d, e] }, 'Human')
  assert.deepEqual(connectionsFor(graph, a.path).map(link => [link.note.title, link.shared, link.direction]),
    [['B', 2, 'both'], ['D', 1, 'both'], ['C', 1, 'outgoing'], ['E', 0, 'both']])
  assert.deepEqual(sharedNeighbors(graph, a.path, b.path).map(record => record.path).sort(), [c.path, d.path])
  assert.equal(graph.adjacent.get(a.path).has(a.path), false)
})

test('Graphify adds secondary evidence only, never reciprocal links, invented paths or shared neighbors', () => {
  const a = note('01 Machine/P/A.md', '[[B]]')
  const b = note('01 Machine/P/B.md')
  const c = note('01 Machine/P/C.md')
  const nodes = [a, b, c, note('01 Machine/P/Deleted.md')].map(record => ({ id: record.title, path: record.path }))
  const edges = ['B', 'C', 'Deleted'].map(to => ({ from: 'A', to, relation: 'references', confidence: 'EXTRACTED' }))
  edges.push({ from: 'B', to: 'C', relation: 'references', confidence: 'INFERRED' })
  const graph = buildGraph({ humanNotes: [], machineNotes: [a, b, c],
    projectGraphs: [{ project: 'P', nodes, edges, directed: false }] }, 'Machine')
  assert.equal(graph.notes.size, 3)
  assert.equal(graph.adjacent.size, 2)
  assert.equal(direction(graph, a.path, b.path), 'outgoing')
  assert.deepEqual([...graph.graphify.get(a.path)], [b.path, c.path])
  assert.deepEqual([...graph.graphify.get(b.path)], [a.path])
  assert.deepEqual([...graph.mismatched], ['P'])
  assert.equal(connectionsFor(graph, a.path)[0].shared, 0)
})

test('large inventories remain complete with or without Graphify and refreshes cannot reuse old links', () => {
  const machineNotes = Array.from({ length: 10_000 }, (_, i) => note(`01 Machine/Logs/Note ${i}.md`, i % 2 ? '[[Note 0]]' : ''))
  const graph = buildGraph({ humanNotes: [], machineNotes }, 'Machine')
  assert.equal(graph.ordered.length, 10_000)
  assert.equal(graph.adjacent.size, 5001)
  assert.equal(connectionsFor(graph, machineNotes[0].path).length, 5000)
  const changed = buildGraph({ humanNotes: [], machineNotes: [machineNotes[0]] }, 'Machine')
  assert.equal(changed.adjacent.size, 0)
  assert.equal(changed.ordered.length, 1)
})
