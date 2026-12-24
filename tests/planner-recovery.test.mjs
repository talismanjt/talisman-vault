import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  changePlanning, listArchivedPlanning, planningRevision, recoverPlanning, restorePlanning,
} from '../dist/main/electron/planning.js'

const draft = {
  title: 'Read chapter one', kind: 'Goal', status: 'Active', priority: 'High', due: '2027-01-03',
  source: '00 Human/Example.md', horizon: 'Long-term', goalDate: '2027-02-04', topicTags: ['Books'],
  body: '## Outline\n\n- [ ] Write ideas\n',
}

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'planner-recovery-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, '01 Machine'))
  const base = join(root, '01 Machine/Planner')
  const read = path => readFile(join(root, path), 'utf8')
  const change = (input, previous) => changePlanning(root, 'Human', input, previous, read)
  const { record } = await change(draft)
  return {
    root, change, record, active: join(root, record.path), dir: join(base, '.recovery/Human'),
    archive: join(base, 'Archive/Human'), list: () => listArchivedPlanning(root, 'Human'),
    restore: id => restorePlanning(root, 'Human', id),
  }
}

test('only current removals are listed; restore keeps original bytes, path and ID across restart', async t => {
  const { root, change, record, active, list, restore, archive } = await fixture(t)
  const { record: edited } = await change({ ...draft, title: 'Read chapter two' }, record)
  const [oldEdit] = await readdir(archive)
  assert.match(oldEdit, /\.md\.txt$/)
  assert.deepEqual(await list(), [])
  await assert.rejects(restore(oldEdit.slice(record.id.length + 1, -'.md.txt'.length)), /no longer available/)
  const text = (await readFile(active, 'utf8')).replace('planner: true', 'planner: true\nextra: { unknown: 5 } # keep')
    .replaceAll('\n', '\r\n')
  await writeFile(active, text)
  const previous = { ...edited, revision: planningRevision(text) }
  await change(null, previous)
  await recoverPlanning(root)
  const [item] = await list()
  assert.deepEqual(await list(), [{ id: record.id, archiveId: item.archiveId, title: edited.title }])
  assert.deepEqual(await listArchivedPlanning(root, 'Machine'), [])
  await assert.rejects(restorePlanning(root, 'Machine', item.archiveId))
  await assert.rejects(restore('../' + item.archiveId), /Invalid/)
  await assert.rejects(listArchivedPlanning(root, '../Human'), /workspace/)
  await restore(item.archiveId)
  assert.equal(await readFile(active, 'utf8'), text)
  assert.equal((await lstat(active)).nlink, 1)
  assert.deepEqual(await list(), [])
  const { record: another } = await change(draft)
  await change(null, another)
  await change(null, previous)
  await assert.rejects(restore(item.archiveId), /no longer available/)
  const latest = await list()
  assert.deepEqual(latest.map(row => row.id), [record.id, another.id])
  assert.notEqual(latest[0].archiveId, item.archiveId)
  await restore(latest[0].archiveId)
  assert.equal(await readFile(active, 'utf8'), text)
})

test('edit and removal backups stay out of Markdown search; legacy removals still restore byte-for-byte', async t => {
  const { archive, record, active, change, list, restore } = await fixture(t)
  const original = await readFile(active)
  const { record: edited } = await change({ ...draft, status: 'Done' }, record)
  const final = await readFile(active)
  await change(null, edited)
  const names = await readdir(archive)
  assert.equal(names.length, 2)
  assert.ok(names.every(name => name.endsWith('.md.txt')))
  assert.deepEqual(await readFile(join(archive, names.find(name => !name.includes('-removed-')))), original)
  const [{ archiveId }] = await list()
  const legacy = join(archive, `${record.id}-removed-${archiveId}.md`)
  await copyFile(`${legacy}.txt`, legacy)
  assert.equal((await list())[0].unavailable, true)
  await assert.rejects(restore(archiveId), /needs attention/)
  await assert.rejects(lstat(active), { code: 'ENOENT' })
  await unlink(`${legacy}.txt`)
  assert.equal((await list())[0].title, draft.title)
  await restore(archiveId)
  assert.deepEqual(await readFile(active), final)
  assert.deepEqual(await readFile(legacy), final)
  assert.deepEqual(await list(), [])
})

test('a recreated active file, edited archive, symlink or hard link cannot be restored over', async t => {
  const { root, change, record, active, list, restore, archive } = await fixture(t)
  await change(null, record)
  const [{ archiveId }] = await list()
  await writeFile(active, 'New version')
  await assert.rejects(restore(archiveId), /changed on disk/)
  assert.equal(await readFile(active, 'utf8'), 'New version')
  await unlink(active)
  const stored = join(archive, (await readdir(archive))[0])
  const external = join(root, 'unrelated.md')
  const original = await readFile(stored)
  await writeFile(external, original)
  await writeFile(stored, 'Changed after removal')
  await assert.rejects(restore(archiveId), /changed on disk/)
  for (const redirect of [symlink, link]) {
    await unlink(stored)
    await redirect(external, stored)
    await assert.rejects(restore(archiveId))
    await assert.rejects(lstat(active), { code: 'ENOENT' })
    assert.deepEqual(await readFile(external), original)
  }
})

test('a verified manually restored copy can be edited; a conflicting copy is preserved', async t => {
  const { record, active, list, restore, change } = await fixture(t)
  const original = await readFile(active, 'utf8')
  await change(null, record)
  const [{ archiveId }] = await list()
  await writeFile(active, original + 'extra')
  assert.equal((await list())[0].unavailable, true)
  await assert.rejects(change(draft, { ...record, revision: planningRevision(original + 'extra') }), /changed on disk/)
  assert.equal(await readFile(active, 'utf8'), original + 'extra')
  await writeFile(active, original)
  assert.deepEqual(await list(), [])
  await change({ ...draft, status: 'Done' }, record)
  await assert.rejects(restore(archiveId), /no longer available/)
  assert.match(await readFile(active, 'utf8'), /status: Done/)
})

test('an unavailable archive leaves other verified removals recoverable', async t => {
  const { record, archive, change, list, restore } = await fixture(t)
  const { record: other } = await change(draft)
  await change(null, record)
  const [missing] = await list()
  await unlink(join(archive, (await readdir(archive))[0]))
  await change(null, other)
  const cards = await list()
  assert.equal(cards.find(card => card.id === record.id).unavailable, true)
  await assert.rejects(restore(missing.archiveId))
  await restore(cards.find(card => card.id === other.id).archiveId)
  assert.deepEqual((await list()).map(card => card.id), [record.id])
})

test('replaying a committed removal as pending cannot resurrect the card', async t => {
  const { root, dir, active, record, change, archive } = await fixture(t)
  await change(null, record)
  const receipt = join(dir, `${record.id}.removed.json`)
  const pending = join(dir, 'pending.json')
  const original = await readFile(receipt)
  const stored = join(archive, (await readdir(archive))[0])
  const bytes = await readFile(stored)
  await copyFile(receipt, pending)
  await assert.rejects(recoverPlanning(root), /needs attention/)
  await assert.rejects(lstat(active), { code: 'ENOENT' })
  assert.deepEqual(await readFile(receipt), original)
  assert.deepEqual(await readFile(pending), original)
  assert.deepEqual(await readFile(stored), bytes)
})

test('duplicate archive IDs reject listing and restoring before selecting either receipt', async t => {
  const { root, dir, active, record, change, archive, list, restore } = await fixture(t)
  const { record: other } = await change({ ...draft, title: 'Another card' })
  await change(null, record)
  const [{ archiveId }] = await list()
  await change(null, other)
  const file = join(dir, `${other.id}.removed.json`)
  const receipt = JSON.parse(await readFile(file, 'utf8'))
  await rename(join(archive, `${other.id}-removed-${receipt.archiveId}.md.txt`),
    join(archive, `${other.id}-removed-${archiveId}.md.txt`))
  await writeFile(file, JSON.stringify({ ...receipt, archiveId }))
  await assert.rejects(list(), /needs attention/)
  await assert.rejects(restore(archiveId), /needs attention/)
  for (const path of [active, join(root, other.path)]) await assert.rejects(lstat(path), { code: 'ENOENT' })
  assert.equal((await readdir(dir)).length, 2)
})

test('journal contents and redirected recovery directories are not trusted', async t => {
  const { root, change, record, dir, active, list, restore } = await fixture(t)
  await change(null, record)
  const [{ archiveId }] = await list()
  const receipt = join(dir, `${record.id}.removed.json`)
  const json = JSON.parse(await readFile(receipt, 'utf8'))
  await writeFile(receipt, JSON.stringify({ ...json, id: '../Machine' }))
  await assert.rejects(restore(archiveId), /needs attention/)
  await writeFile(join(dir, 'pending.json'), JSON.stringify({ ...json, archiveId: '../../other' }))
  await assert.rejects(recoverPlanning(root), /needs attention/)
  await rm(dir, { recursive: true })
  await symlink(root, dir)
  await assert.rejects(recoverPlanning(root), /regular directory/)
  await assert.rejects(change(draft), /regular directory/)
  await assert.rejects(lstat(active), { code: 'ENOENT' })
})

test('an active link is rejected before passing its path to the card reader', async t => {
  const { root, active, record, dir } = await fixture(t)
  const other = join(root, 'another.md')
  const original = await readFile(active)
  await writeFile(other, original)
  let reads = 0
  for (const redirect of [symlink, link]) {
    await unlink(active)
    await redirect(other, active)
    await assert.rejects(changePlanning(root, 'Human', null, record, async () => {
      reads++
      return original.toString()
    }), /changed on disk/)
  }
  assert.equal(reads, 0)
  assert.deepEqual(await readFile(other), original)
  assert.deepEqual(await readdir(dir), [])
})

// Run a disposable writer with a controlled stop at a real filesystem
// operation. No test hooks in production code.
function writer({ root, record, active, dir }, operation, point, archiveId) {
  const module = new URL('../dist/main/electron/planning.js', import.meta.url)
  return ['--input-type=module', '-e', `
    import fs from 'node:fs/promises'
    import { syncBuiltinESMExports } from 'node:module'
    import { join } from 'node:path'
    import { changePlanning, restorePlanning, recoverPlanning } from ${JSON.stringify(module.href)}
    const { root, record, active, dir, operation, point, archiveId, draft } = JSON.parse(process.argv[1])
    const original = fs[point]
    fs[point] = async (from, to) => {
      const pending = to === join(dir, 'pending.json')
      if (pending && operation === 'collision') await fs.writeFile(to, 'another intent', { flag: 'wx' })
      await original(from, to)
      if (pending && operation === 'prepare') process.exit(75)
      if (operation === 'pause' && from === active) {
        process.send('moved')
        await new Promise(resolve => process.once('message', resolve))
        process.disconnect()
        return
      }
      if (from === active || to === active) process.exit(75)
    }
    syncBuiltinESMExports()
    if (operation === 'restore') await restorePlanning(root, 'Human', archiveId)
    else if (operation === 'recover') await recoverPlanning(root)
    else await changePlanning(root, 'Human', operation === 'remove' ? null : { ...draft, status: 'Done' },
      record, path => fs.readFile(join(root, path), 'utf8')).catch(error => {
        if (operation === 'collision' && error.code === 'EEXIST') process.exit(75)
        throw error
      })
  `, JSON.stringify({ root, record, active, dir, operation, point, archiveId, draft })]
}

function interrupt(vault, operation, point, archiveId) {
  const child = spawnSync(process.execPath, writer(vault, operation, point, archiveId), { encoding: 'utf8', timeout: 10_000 })
  assert.equal(child.status, 75, child.stderr || child.error?.message)
}

test('exclusive journal publication cannot replace a pending file created after preflight', async t => {
  const vault = await fixture(t)
  const original = await readFile(vault.active)
  interrupt(vault, 'collision', 'link')
  assert.equal(await readFile(join(vault.dir, 'pending.json'), 'utf8'), 'another intent')
  assert.deepEqual(await readFile(vault.active), original)
})

test('interruption immediately after exclusive journal publication is recoverable', async t => {
  const vault = await fixture(t)
  const original = await readFile(vault.active)
  interrupt(vault, 'prepare', 'link')
  assert.equal((await lstat(join(vault.dir, 'pending.json'))).nlink, 2)
  await recoverPlanning(vault.root)
  assert.deepEqual(await readFile(vault.active), original)
  assert.deepEqual(await readdir(vault.dir), [])
})

test('another process cannot commit or recover while a writer holds the journal', async t => {
  const vault = await fixture(t)
  const { root, dir, active, change } = vault
  const child = spawn(process.execPath, writer(vault, 'pause', 'rename'), {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'], timeout: 10_000,
  })
  t.after(() => { if (child.exitCode === null) child.kill() })
  const exit = once(child, 'exit')
  assert.deepEqual(await Promise.race([once(child, 'message').then(([message]) => message), exit]), 'moved')
  const pending = join(dir, 'pending.json')
  const intent = await readFile(pending)
  await assert.rejects(recoverPlanning(root), /in progress/)
  await assert.rejects(change(draft), /in progress/)
  assert.deepEqual(await readFile(pending), intent)
  await assert.rejects(lstat(active), { code: 'ENOENT' })
  child.send('resume')
  assert.deepEqual(await exit, [0, null])
  await recoverPlanning(root)
  assert.match(await readFile(active, 'utf8'), /status: Done/)
  assert.deepEqual(await readdir(dir), [])
})

for (const action of ['edit', 'remove']) {
  test(`recover a legacy .md backup after an interrupted ${action} without rewriting history`, async t => {
    const vault = await fixture(t)
    const { root, active, archive } = vault
    const original = await readFile(active)
    interrupt(vault, action, 'rename')
    const [name] = await readdir(archive)
    assert.match(name, /\.md\.txt$/)
    const legacy = join(archive, name.slice(0, -4))
    await rename(join(archive, name), legacy)
    await recoverPlanning(root)
    assert.deepEqual(await readFile(active), original)
    assert.deepEqual(await readFile(legacy), original)
  })

  test(`interrupted ${action} before publication rolls back, even across a second interruption`, async t => {
    const vault = await fixture(t)
    const { root, active, list } = vault
    const original = await readFile(active)
    interrupt(vault, action, 'rename')
    await assert.rejects(lstat(active), { code: 'ENOENT' })
    interrupt(vault, 'recover', 'link')
    await recoverPlanning(root)
    await recoverPlanning(root)
    assert.deepEqual(await readFile(active), original)
    assert.equal((await lstat(active)).nlink, 1)
    assert.deepEqual(await list(), [])
  })
}

test('interrupted edit and restore after publication retain the new card and consume the receipt once', async t => {
  const vault = await fixture(t)
  const { root, active, change, list, record, restore } = vault
  interrupt(vault, 'edit', 'link')
  await recoverPlanning(root)
  const saved = await readFile(active, 'utf8')
  assert.match(saved, /status: Done/)
  await change(null, { ...record, revision: planningRevision(saved) })
  const [{ archiveId }] = await list()
  interrupt(vault, 'restore', 'link', archiveId)
  await recoverPlanning(root)
  assert.equal(await readFile(active, 'utf8'), saved)
  assert.equal((await lstat(active)).nlink, 1)
  assert.deepEqual(await list(), [])
  await assert.rejects(restore(archiveId), /no longer available/)
})

test('intervening writes after interruption are preserved and require review', async t => {
  const vault = await fixture(t)
  const { root, active, archive, dir } = vault
  const original = await readFile(active)
  interrupt(vault, 'edit', 'rename')
  await writeFile(active, 'Intervening write')
  await assert.rejects(recoverPlanning(root), /needs attention/)
  assert.equal(await readFile(active, 'utf8'), 'Intervening write')
  assert.deepEqual(await readFile(join(archive, (await readdir(archive))[0])), original)
  assert.ok((await lstat(join(dir, 'pending.json'))).isFile())
})
