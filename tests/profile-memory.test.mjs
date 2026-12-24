import assert from 'node:assert/strict'
import { chmod, link, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { ProfileMemory } from '../dist/main/electron/profile-memory.js'
import { briefFormat, briefLimit, briefTextLimit, memoryItemLimit, memoryTextLimit } from '../dist/main/shared/memory.js'

const vault = 'a'.repeat(64)
const other = 'b'.repeat(64)
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4})-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const add = { kind: 'add', text: 'Private idea', source: { path: '00 Human/Ideas.md', fragment: 'Heading' } }
const ref = ({ id, revision }) => ({ id, revision })

async function fixture(t) {
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'memory-test-')))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const store = new ProfileMemory(profile)
  const file = join(profile, 'memory', vault, 'Human.json')
  const brief = join(profile, 'project-briefs', vault, 'briefs.json')
  const change = input => store.change(vault, 'Human', input)
  return { profile, store, file, brief, change }
}

test('thoughts survive restart, keep their source and require fresh revisions', async t => {
  const { profile, store, file, change } = await fixture(t)
  const first = await change(add)
  assert.deepEqual(await new ProfileMemory(profile).read(vault, 'Human'), first)
  assert.deepEqual(await store.read(other, 'Human'), { vaultId: other, workspace: 'Human', items: [] })
  assert.deepEqual((await store.read(vault, 'Machine')).items, [])
  const [idea] = first.items
  assert.equal(idea.state, 'inbox')
  assert.match(idea.id, uuid)
  assert.match(idea.revision, uuid)
  assert.equal(idea.createdAt, new Date(idea.updatedAt).toISOString())
  const [later] = (await change({ ...ref(idea), kind: 'review', state: 'later' })).items
  const tomorrow = new Date(later.updatedAt)
  tomorrow.setDate(tomorrow.getDate() + 1)
  assert.equal(later.reviewAt, tomorrow.toISOString())
  assert.notEqual(later.revision, idea.revision)
  const [edited] = (await change({ ...ref(later), kind: 'edit', text: 'Edited' })).items
  assert.equal(edited.text, 'Edited')
  assert.equal(edited.createdAt, idea.createdAt)
  assert.equal(edited.reviewAt, later.reviewAt)
  assert.deepEqual(edited.source, add.source)
  assert.notEqual(edited.revision, later.revision)
  const [kept] = (await change({ ...ref(edited), kind: 'review', state: 'kept' })).items
  assert.equal(kept.state, 'kept')
  assert.ok(!('reviewAt' in kept))
  const before = await readFile(file)
  for (const invalid of [
    { ...ref(kept), kind: 'edit', text: 'Text', source: add.source },
    { ...ref(kept), kind: 'review', state: 'unknown' },
    { ...ref(edited), kind: 'delete' },
    { ...ref(kept), kind: 'remove' },
  ]) await assert.rejects(change(invalid))
  assert.deepEqual(await readFile(file), before)
  assert.deepEqual((await change({ ...ref(kept), kind: 'delete' })).items, [])
})

test('invalid scopes, sources and oversized captures are rejected', async t => {
  const { store, change } = await fixture(t)
  for (const id of [null, vault.toUpperCase(), `${vault}/..`, [vault]]) {
    assert.throws(() => store.briefPath(id))
    await assert.rejects(store.read(id, 'Human'))
  }
  await assert.rejects(store.read(vault, '../Human'))
  for (const path of ['01 Machine/Idea.md', '00 Human/../Idea.md', '00 Human/./a.md', '00 Human//a.md',
    '/00 Human/a.md', '00 Human/evil\\note.md', '00 Human/a.md/other', '00 Human/a.txt']) {
    await assert.rejects(change({ ...add, source: { path } }))
  }
  for (const invalid of [null, {}, { ...add, state: 'kept' }, { ...add, source: { ...add.source, fragment: 1 } },
    ...[' ', '\0', 12, 'a'.repeat(memoryTextLimit + 1)].map(text => ({ ...add, text }))]) {
    await assert.rejects(change(invalid))
  }
  assert.deepEqual((await store.read(vault, 'Human')).items, [])
  await store.change(vault, 'Machine', { ...add, source: { path: '01 Machine/Index.base' } })
})

test('queued writers preserve captures and only one concurrent edit wins', async t => {
  const { profile, store, change } = await fixture(t)
  const second = new ProfileMemory(profile)
  await Promise.all([change(add), second.change(vault, 'Human', { kind: 'add', text: 'Second' })])
  const { items } = await store.read(vault, 'Human')
  assert.equal(items.length, 2)
  const edit = { kind: 'edit', ...ref(items[0]), text: 'Updated' }
  const results = await Promise.allSettled([change(edit), second.change(vault, 'Human', edit)])
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected'])
  assert.equal((await store.read(vault, 'Human')).items[0].text, 'Updated')
})

test('corrupt, misplaced or over-limit memory is never silently reset', async t => {
  const { file, change } = await fixture(t)
  const data = await change(add)
  const [item] = data.items
  for (const bytes of [
    'Private idea', JSON.stringify({ ...data, workspace: 'Machine' }), JSON.stringify({ ...data, vaultId: other }),
    JSON.stringify({ ...data, items: Array(memoryItemLimit + 1).fill(item) }),
    JSON.stringify({ ...data, items: [item, item] }),
    ...[{ id: 'x' }, { updatedAt: 'today' }, { state: 'later' }, { source: { path: '01 Machine/X.md' } }]
      .map(patch => JSON.stringify({ ...data, items: [{ ...item, ...patch }] })),
  ]) {
    await writeFile(file, bytes)
    await assert.rejects(change(add), error => !/Private idea|memory-test-/.test(error.message))
    assert.equal(await readFile(file, 'utf8'), bytes)
  }
})

test('MCP file contains only current confirmed exports; replacement and revocation target exact IDs', async t => {
  const { profile, brief, store, change } = await fixture(t)
  await change(add)
  assert.equal(store.briefPath(vault), brief)
  const [first] = await store.publish(vault, 'Notebook', '# Summary\n')
  assert.match(first.id, uuid)
  assert.equal(first.exportedAt, new Date(first.exportedAt).toISOString())
  assert.deepEqual(first, { id: first.id, exportedAt: first.exportedAt, project: 'Notebook', markdown: '# Summary\n' })
  assert.deepEqual(JSON.parse(await readFile(brief, 'utf8')), { format: 'talisman.project-briefs/v1', vaultId: vault, briefs: [first] })
  assert.deepEqual(await store.briefs(other), [])
  await assert.rejects(store.publish(vault, 'Notebook', 'New'))
  await assert.rejects(store.publish(vault, 'Another', 'New', first.id))
  const [, another] = await store.publish(vault, 'Another', 'Different')
  const [next] = await store.publish(vault, 'Notebook', 'New', first.id)
  assert.notEqual(next.id, first.id)
  await assert.rejects(store.publish(vault, 'Notebook', 'Stale', first.id))
  await assert.rejects(store.revoke(vault, first.id))
  assert.deepEqual(await new ProfileMemory(profile).briefs(vault), [next, another])
  assert.deepEqual(await store.revoke(vault, next.id), [another])
  await store.revoke(vault, another.id)
  assert.deepEqual(JSON.parse(await readFile(brief, 'utf8')), { format: briefFormat, vaultId: vault, briefs: [] })
  assert.equal((await store.read(vault, 'Human')).items[0].text, add.text)
})

test('brief limits and corrupt exports fail closed', async t => {
  const { store, brief } = await fixture(t)
  for (const project of ['', ' ', '.', '..', 'X/../Y', 'X\\Y', 'A\nB', 'x'.repeat(201)]) {
    await assert.rejects(store.publish(vault, project, 'Content'))
  }
  await assert.rejects(store.publish(vault, 'A', 'x'.repeat(briefTextLimit + 1)))
  const [entry] = await store.publish(vault, 'A', 'x'.repeat(briefTextLimit))
  for (let i = 1; i < briefLimit; i++) await store.publish(vault, `P${i}`, 'Content')
  await assert.rejects(store.publish(vault, 'Extra', 'Content'))
  assert.equal((await store.publish(vault, 'A', 'Replacement', entry.id)).length, briefLimit)
  for (const data of [{ format: 'wrong', vaultId: vault, briefs: [] }, { format: briefFormat, vaultId: vault, briefs: [entry, entry] },
    { format: briefFormat, vaultId: other, briefs: [entry] }, { format: briefFormat, briefs: [entry] },
    { format: briefFormat, vaultId: vault, briefs: [{ ...entry, private: 'value' }] }]) {
    await writeFile(brief, JSON.stringify(data))
    await assert.rejects(store.publish(vault, 'Other', 'Content'))
    assert.deepEqual(JSON.parse(await readFile(brief, 'utf8')), data)
  }
  await truncate(brief, 2 * 1024 * 1024 + 1)
  await assert.rejects(store.briefs(vault))
})

test('profile-wide sharing review reveals metadata only and isolates a damaged store during offline revocation', async t => {
  const { store, brief, profile } = await fixture(t)
  assert.deepEqual(await store.reviewSharing(), { shared: [], unavailable: 0 })
  await store.publish(vault, 'Bay', 'Machine text')
  const [live] = await store.publish(other, 'Bay', 'Other text')
  await writeFile(brief, await readFile(store.briefPath(other)))
  const restarted = new ProfileMemory(profile)
  assert.deepEqual(await restarted.reviewSharing(), {
    shared: [{ vaultId: other, id: live.id, project: 'Bay', exportedAt: live.exportedAt }], unavailable: 1,
  })
  await assert.rejects(restarted.revoke(vault, live.id))
  await assert.rejects(restarted.revoke('../bad path', live.id))
  await restarted.revoke(other, live.id)
  assert.deepEqual(await restarted.reviewSharing(), { shared: [], unavailable: 1 })
  await assert.rejects(restarted.revoke(other, live.id))
})

test('stores are private and reject linked files or redirected parents', async t => {
  const { store, file, brief, change } = await fixture(t)
  await change(add)
  await store.publish(vault, 'X', 'Content')
  for (const path of [file, brief]) {
    const write = path === file ? () => change(add) : () => store.publish(vault, 'Y', 'Content')
    const folder = dirname(path)
    assert.equal((await stat(folder)).mode & 0o777, 0o700)
    assert.equal((await stat(path)).mode & 0o777, 0o600)
    assert.equal((await readdir(folder)).length, 1)
    const original = await readFile(path)
    await chmod(path, 0o644)
    await assert.rejects(write())
    await chmod(path, 0o600)
    await link(path, `${path}.link`)
    await assert.rejects(write())
    await rm(`${path}.link`)
    await rename(path, `${path}.real`)
    await symlink(`${path}.real`, path)
    await assert.rejects(write())
    assert.deepEqual(await readFile(`${path}.real`), original)
    await rm(path)
    await rename(`${path}.real`, path)
    await rename(folder, `${folder}.real`)
    await symlink(`${folder}.real`, folder)
    await assert.rejects(write())
    assert.deepEqual(await readFile(path), original)
  }
})
