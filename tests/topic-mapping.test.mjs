import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mappingKey, mappingLimit, parseMappings, readMappings, saveMappings, topicCandidates,
} from '../src/lib/topic-mapping.ts'

const mapping = { topic: 'Music', tag: 'Piano' }

test('mappings add original tagged candidates once, without changing or recursively expanding source pools', () => {
  const note = Object.freeze({ path: 'Note.md', text: 'Original' })
  const video = { path: 'Summary.md' }
  const review = { path: 'Review.md', answer: 'Original answer' }
  const originals = Object.freeze([note])
  const pools = new Map([
    ['Music', originals], ['Piano', [{ ...note }, video]], ['Theory', [review, video]],
    ['Practice', [{ path: 'Not directly mapped.md' }]],
  ])
  const mappings = [
    mapping, { topic: 'Music', tag: 'Theory' }, { topic: 'Piano', tag: 'Practice' },
    { topic: 'Theory', tag: 'Music' }, { topic: 'Coding', tag: 'Piano' },
  ]
  const candidates = topicCandidates(pools, 'Music', mappings)
  assert.deepEqual(candidates, [note, video, review])
  assert.equal(candidates[0], note)
  assert.equal(candidates[2], review)
  assert.deepEqual(topicCandidates(pools, 'Coding', mappings), [note, video])
  assert.deepEqual(topicCandidates(pools, 'Unrelated', mappings), [])
  assert.equal(topicCandidates(pools, 'Music', []), originals)
  assert.deepEqual(topicCandidates(new Map([['Music', originals]]), 'Music', mappings), [note])
  assert.equal(pools.has('Coding'), false)
})

test('corrupt or excessive storage cannot inject sources, duplicate mappings or break native matches', () => {
  for (const raw of [null, '{', 'null', 'true', '{}', ' '.repeat(32_768) + JSON.stringify([mapping])]) {
    assert.deepEqual(parseMappings(raw), [])
  }
  const invalid = [null, 1, ['a'], {}, '', '  ', 'line\nbreak', 'a'.repeat(97)]
  assert.deepEqual(parseMappings(JSON.stringify([
    ...invalid, ...invalid.map(tag => ({ ...mapping, tag })), ...invalid.map(topic => ({ ...mapping, topic })),
    { ...mapping, tag: 'Music' }, { ...mapping, path: 'Ignored.md', answer: 'Ignored' }, mapping,
  ])), [mapping])
  const many = Array.from({ length: mappingLimit + 1 }, (_, i) => ({ ...mapping, tag: `Tag ${i}` }))
  assert.deepEqual(parseMappings(JSON.stringify(many)), many.slice(0, mappingLimit))
})

test('only explicit saves write local settings, isolated by vault; failed writes keep the last save', t => {
  const storage = new Map()
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, raw) => storage.set(key, raw),
  }
  globalThis.window = { localStorage }
  t.after(() => { delete globalThis.window })
  const draft = readMappings('one')
  draft.push(mapping)
  assert.equal(storage.size, 0)
  saveMappings('one', draft)
  assert.deepEqual([...storage.keys()], [mappingKey('one')])
  assert.deepEqual(readMappings('one'), draft)
  assert.deepEqual(readMappings('two'), [])
  saveMappings('two', draft)
  saveMappings('one', [])
  assert.deepEqual(readMappings('one'), [])
  localStorage.setItem = () => { throw new Error('denied') }
  assert.throws(() => saveMappings('two', []), /denied/)
  assert.deepEqual(readMappings('two'), [mapping])
  localStorage.getItem = () => { throw new Error('denied') }
  assert.deepEqual(readMappings('two'), [])
})
