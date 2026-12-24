import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { batchHistory, changeBatch, undoBatch } from '../dist/main/electron/planner-batch.js'
import { changePlanning, listArchivedPlanning, planningRevision, recoverPlanning } from '../dist/main/electron/planning.js'

const source = '00 Human/Ideas.md'
const done = { status: 'Done' }
const note = `---
planner: true
title: Follow up
status: "Active" # keep comment
kind: Goal
priority: High
due: 2027-05-01
source: ${source}
sourceFragment: ^paragraph
linkedProject: 01 Machine/Projects/Reading
horizon: Long-term
topicTags: [Book, Reading]
goalDate: 2027-05-10
extra: { other: 1.00000000000000001 } # unknown
---
## Draft
status: Active
`
const timed = time => note.replace('planner: true',
  `planner: true\nscheduledDay: 2027-02-01\nscheduledTime: "${time}"\ntimeZone: America/New_York\nestimateMinutes: 60`)
const originals = [note.replaceAll('\n', '\r\n'), timed('02:30'), timed('01:30')]

async function fixture(t, texts = originals) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'planner-batch-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const base = join(root, '01 Machine/Planner')
  const dir = join(base, '.recovery/Human')
  const archive = join(base, 'Archive/Human')
  await mkdir(join(root, '00 Human'))
  await writeFile(join(root, source), 'Read only')
  await mkdir(join(base, 'Human'), { recursive: true })
  const items = texts.map(text => ({ id: randomUUID(), revision: planningRevision(text) }))
  const paths = items.map(item => join(base, 'Human', `${item.id}.md`))
  await Promise.all(paths.map((path, i) => writeFile(path, texts[i])))
  return {
    root, dir, archive, paths, items,
    read: () => Promise.all(paths.map(path => readFile(path, 'utf8'))),
    change: (action, selection = items) => changeBatch(root, 'Human', selection, action),
    undo: (receipt, records) => undoBatch(root, 'Human', receipt.batchId, receipt.revision, records),
    history: () => batchHistory(root, 'Human'),
  }
}

test('bulk status and rollover preserve all other bytes, including metadata, comments, and CRLF; exact Undo survives restart', async t => {
  const { root, items, read, change, undo, history } = await fixture(t)
  const updated = await change(done)
  const status = originals.map(text => text.replace('"Active"', 'Done'))
  assert.deepEqual(await read(), status)
  assert.deepEqual(updated, items.map(({ id }, i) => ({ id, revision: planningRevision(status[i]) })))
  const scheduled = await change({ scheduledDay: '2027-04-10' }, updated)
  const expected = status.map((text, i) => i ? text.replace('2027-02-01', '2027-04-10') :
    text.replace('planner:', 'scheduledDay: 2027-04-10\r\nplanner:'))
  assert.deepEqual(await read(), expected)
  assert.deepEqual(await change(done, scheduled), scheduled, 'a no-op does not create another receipt')
  await recoverPlanning(root)
  const receipts = await history()
  assert.equal(receipts.length, 2)
  const [rollover, first] = receipts
  assert.match(rollover.label, /2027-04-10/)
  assert.match(first.label, /Done/)
  assert.deepEqual(first.ids, items.map(row => row.id))
  assert.deepEqual(await batchHistory(root, 'Machine'), [])
  await assert.rejects(undoBatch(root, 'Machine', first.batchId, first.revision, scheduled))
  await assert.rejects(undo({ ...first, batchId: '../' + first.batchId }, scheduled))
  await assert.rejects(undo(first, scheduled), /changed on disk/)
  assert.deepEqual(await undo(rollover, scheduled), updated)
  assert.deepEqual(await read(), status)
  await recoverPlanning(root)
  assert.deepEqual(await undo(first, updated), items)
  await assert.rejects(undo(first, updated))
  assert.deepEqual(await read(), originals)
  assert.deepEqual((await history()).map(row => row.undone), [true, true])
  assert.deepEqual(await listArchivedPlanning(root, 'Human'), [])
  assert.equal(await readFile(join(root, source), 'utf8'), 'Read only')
})

test('batch history supports legacy .md backups and keeps new revisions out of Markdown search', async t => {
  const { root, archive, change, history, undo, read } = await fixture(t)
  const updated = await change(done)
  const [receipt] = await history()
  const paths = (await readdir(archive)).map(name => join(archive, name))
  assert.equal(paths.length, originals.length)
  assert.ok(paths.every(path => path.endsWith('.md.txt')))
  const changed = await read()
  await copyFile(paths[0], paths[0].slice(0, -4))
  await assert.rejects(undo(receipt, updated), /needs attention/)
  assert.deepEqual(await read(), changed)
  await unlink(paths[0])
  for (const path of paths.slice(1)) await rename(path, path.slice(0, -4))
  await recoverPlanning(root)
  await undo(receipt, updated)
  assert.deepEqual(await read(), originals)
  assert.equal((await history())[0].undone, true)
  assert.equal((await readdir(archive)).filter(name => name.endsWith('.md.txt')).length, originals.length)
})

test('selection, links, invalid dates and DST gaps/folds are rejected before any card changes', async t => {
  const { root, change, items, read, paths, archive, history } = await fixture(t)
  for (const invalid of [[], [...items, items[0]], [...items, { ...items[1], id: '../Human' }],
    items.map((item, i) => i === 2 ? { ...item, revision: 'a'.repeat(64) } : item),
    Array.from({ length: 101 }, () => ({ ...items[0], id: randomUUID() }))]) await assert.rejects(change(done, invalid))
  for (const input of [{ status: 'Other' }, null, { ...done, scheduledDay: '2027-05-01' }, { due: '2027-03-14' },
    { scheduledDay: '2027-02-29' }]) await assert.rejects(change(input))
  for (const scheduledDay of ['2027-03-14', '2027-11-07']) await assert.rejects(change({ scheduledDay }), /time/)
  await assert.rejects(changeBatch(root, '../00 Human', items, done))
  assert.deepEqual(await read(), originals)
  const external = join(root, 'external.md')
  await writeFile(external, originals[2])
  for (const redirect of [link, symlink]) {
    await unlink(paths[2])
    await redirect(external, paths[2])
    await assert.rejects(change(done))
    assert.deepEqual(await read(), originals)
  }
  await assert.rejects(lstat(archive), { code: 'ENOENT' })
  assert.deepEqual(await history(), [])
})

test('a full 100-card Machine batch fits the journal and retains IDs', async t => {
  const { root, items } = await fixture(t, Array(100).fill(note))
  const base = join(root, '01 Machine/Planner')
  await rename(join(base, 'Human'), join(base, 'Machine'))
  const result = await changeBatch(root, 'Machine', items, done)
  assert.deepEqual(result.map(row => row.id), items.map(row => row.id))
  const [receipt] = await batchHistory(root, 'Machine')
  assert.equal(receipt.ids.length, 100)
  assert.deepEqual(await batchHistory(root, 'Human'), [])
  assert.deepEqual(await undoBatch(root, 'Machine', receipt.batchId, receipt.revision, result), items)
})

test('Undo checks every active revision and archive before restoring any card', async t => {
  const { root, paths, read, items, archive, history, change, undo } = await fixture(t)
  const records = await change(done)
  const changed = await read()
  const [receipt] = await history()
  const archived = join(archive, `${items[2].id}-${receipt.batchId}.md.txt`)
  await writeFile(paths[2], changed[2] + 'external')
  await assert.rejects(undo(receipt, records), /changed on disk/)
  assert.deepEqual(await read(), [changed[0], changed[1], changed[2] + 'external'])
  await writeFile(paths[2], changed[2])
  await writeFile(archived, originals[2] + 'external')
  await assert.rejects(undo(receipt, records), /changed on disk/)
  await unlink(archived)
  await symlink(join(root, source), archived)
  await assert.rejects(undo(receipt, records))
  assert.deepEqual(await read(), changed)
  assert.equal((await history())[0].undone, false)
  assert.equal((await readdir(archive)).length, 3)
})

test('Undo is bound to the exact previewed receipt and every indexed card revision', async t => {
  const { change, dir, history, undo, read, items, archive } = await fixture(t)
  const records = await change(done)
  const [receipt] = await history()
  const path = join(dir, `${receipt.batchId}.batch.json`)
  const original = await readFile(path, 'utf8')
  const changed = await read()
  assert.equal(receipt.revision, planningRevision(original))
  for (const index of [records.slice(0, -1), [...records, records[0]], [...records.slice(0, -1), items[2]]]) {
    await assert.rejects(undo(receipt, index), /changed on disk/)
  }
  await assert.rejects(undo({ ...receipt, revision: undefined }, records), /Invalid/)
  // Still a valid receipt with valid archives and a valid index, but now
  // different from what was shown in the confirmation dialog.
  const altered = JSON.parse(original)
  altered.rows.pop()
  await writeFile(path, JSON.stringify(altered))
  assert.notEqual((await history())[0].revision, receipt.revision)
  await assert.rejects(undo(receipt, records), /changed on disk/)
  assert.deepEqual(await read(), changed)
  assert.deepEqual(await readdir(dir), [`${receipt.batchId}.batch.json`])
  assert.equal((await readdir(archive)).length, 3)
})

test('one recurring card blocks the entire scheduled-day rollover, but not bulk status changes', async t => {
  const texts = [note, timed('09:00').replace('planner: true', 'planner: true\nrecurrence: { frequency: weekly }')]
  const { change, history, read, undo } = await fixture(t, texts)
  await assert.rejects(change({ scheduledDay: '2027-02-02' }), /editor.*recurring/)
  assert.deepEqual(await history(), [])
  assert.deepEqual(await read(), texts)
  const records = await change(done)
  assert.deepEqual(await read(), texts.map(text => text.replace('"Active"', 'Done')))
  await undo((await history())[0], records)
  assert.deepEqual(await read(), texts)
})

// Interrupt the real journal/rename/link protocol without production test hooks.
function interrupt({ root, paths, dir, items }, operation, point, receipt, records) {
  const module = new URL('../dist/main/electron/', import.meta.url)
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs/promises'
    import { syncBuiltinESMExports } from 'node:module'
    import { join } from 'node:path'
    import { changeBatch, undoBatch } from '${module.href}planner-batch.js'
    import { recoverPlanning } from '${module.href}planning.js'
    const { root, paths, dir, items, operation, point, receipt, records } = JSON.parse(process.argv[1])
    let injected = false
    for (const method of ['link', 'rename']) {
      const initial = fs[method]
      fs[method] = async (from, to) => {
        await initial(from, to)
        if ((point === 'pending' && to === join(dir, 'pending.json')) ||
            (point === 'second' && from === paths[1]) ||
            (point === 'linked' && to === paths[0]) ||
            (point === 'committed' && from === join(dir, 'pending.json'))) process.exit(75)
        if (point === 'race' && to === paths[0] && !injected) {
          injected = true
          await fs.appendFile(paths[1], 'external')
        }
      }
    }
    syncBuiltinESMExports()
    if (operation === 'recover') await recoverPlanning(root)
    else if (operation === 'undo') await undoBatch(root, 'Human', receipt.batchId, receipt.revision, records)
    else await changeBatch(root, 'Human', items, { status: 'Done' }).catch(error => {
      if (point === 'race' && /changed on disk/.test(error.message)) process.exit(75)
      throw error
    })
  `, JSON.stringify({ root, paths, dir, items, operation, point, receipt, records })], { encoding: 'utf8', timeout: 15_000 })
  assert.equal(child.status, 75, child.stderr || child.error?.message)
}

for (const point of ['pending', 'second', 'linked']) {
  test(`interrupted batch at ${point} blocks same-workspace mutations until idempotent recovery`, async t => {
    const vault = await fixture(t)
    const { root, paths, change, read, history } = vault
    interrupt(vault, 'change', point)
    await assert.rejects(change(done), /needs attention/)
    const draft = { title: 'Other', kind: 'Task', status: 'Planned', body: '', due: '', priority: '', source: '' }
    await assert.rejects(changePlanning(root, 'Human', draft, undefined, () => null), /needs attention/)
    await changePlanning(root, 'Machine', draft, undefined, () => null)
    if (point === 'second') interrupt(vault, 'recover', 'linked')
    await recoverPlanning(root)
    await recoverPlanning(root)
    assert.deepEqual(await history(), [])
    assert.deepEqual(await read(), originals)
    for (const path of paths) assert.equal((await lstat(path)).nlink, 1)
  })
}

test('a committed batch survives interruption; an interrupted Undo restores the changed state and remains retryable', async t => {
  const vault = await fixture(t)
  const { root, read, history, undo } = vault
  interrupt(vault, 'change', 'committed')
  await recoverPlanning(root)
  const changed = await read()
  const [receipt] = await history()
  const records = vault.items.map(({ id }, i) => ({ id, revision: planningRevision(changed[i]) }))
  interrupt(vault, 'undo', 'second', receipt, records)
  await recoverPlanning(root)
  assert.deepEqual(await read(), changed)
  assert.equal((await history())[0].undone, false)
  await undo(receipt, records)
  assert.deepEqual(await read(), originals)
})

for (const operation of ['change', 'undo']) {
  test(`recover an interrupted legacy batch ${operation} from .md archives`, async t => {
    const vault = await fixture(t)
    const { root, change, history, read, archive } = vault
    const records = operation === 'undo' ? await change(done) : undefined
    const prior = await read()
    interrupt(vault, operation, 'second', (await history())[0], records)
    for (const name of await readdir(archive)) {
      assert.match(name, /\.md\.txt$/)
      await rename(join(archive, name), join(archive, name.slice(0, -4)))
    }
    await recoverPlanning(root)
    await recoverPlanning(root)
    assert.deepEqual(await read(), prior)
    assert.equal((await history()).length, operation === 'undo' ? 1 : 0)
  })

  test(`interrupted ${operation} recovery verifies the exact transform for every displaced card before restoring any`, async t => {
    const vault = await fixture(t)
    const { root, dir, paths, archive } = vault
    if (operation === 'undo') {
      const records = await vault.change(done)
      interrupt(vault, operation, 'second', (await vault.history())[0], records)
    } else interrupt(vault, operation, 'second')
    const pending = join(dir, 'pending.json')
    const tx = JSON.parse(await readFile(pending, 'utf8'))
    const first = await readFile(paths[0], 'utf8')
    const row = tx.rows[1]
    const displaced = join(archive, `${row.id}-${tx.undoId ?? tx.batchId}.md.txt`)
    // Tamper with *both* the valid Markdown and its digest. In an interrupted
    // Undo, make the original receipt match as well. Hash checks alone pass.
    const altered = (await readFile(displaced, 'utf8')).replace('Follow up', 'Unrelated title')
    await writeFile(displaced, altered)
    row[tx.undoId ? 'after' : 'before'] = planningRevision(altered)
    if (tx.undoId) await writeFile(join(dir, `${tx.batchId}.batch.json`), JSON.stringify({ ...tx, undoId: null }))
    await writeFile(pending, JSON.stringify(tx))
    await assert.rejects(recoverPlanning(root), /needs attention/)
    assert.equal(await readFile(paths[0], 'utf8'), first)
    await assert.rejects(lstat(paths[1]), { code: 'ENOENT' })
    assert.equal(await readFile(displaced, 'utf8'), altered)
    assert.equal(await readFile(pending, 'utf8'), JSON.stringify(tx))
  })
}

test('an external change to a later card during publication rolls back earlier edits without replacing the external bytes', async t => {
  const vault = await fixture(t)
  interrupt(vault, 'change', 'race')
  await recoverPlanning(vault.root)
  assert.deepEqual(await vault.read(), [originals[0], originals[1] + 'external', originals[2]])
  assert.deepEqual(await vault.history(), [])
})

test('recovery never overwrites a recreated active file, nor rolls back a replayed or malformed receipt', async t => {
  const vault = await fixture(t)
  const { root, dir, paths, read } = vault
  interrupt(vault, 'change', 'second')
  await writeFile(paths[1], 'replacement')
  const conflicted = await read()
  await assert.rejects(recoverPlanning(root), /needs attention/)
  assert.deepEqual(await read(), conflicted)
  const second = await fixture(t)
  await second.change(done)
  const [{ batchId }] = await second.history()
  const changed = await second.read()
  const receipt = join(second.dir, `${batchId}.batch.json`)
  await copyFile(receipt, join(second.dir, 'pending.json'))
  await assert.rejects(recoverPlanning(second.root), /needs attention/)
  assert.deepEqual(await second.read(), changed)
  const pending = join(dir, 'pending.json')
  const bad = JSON.parse(await readFile(pending, 'utf8'))
  bad.rows[0].id = '../../00 Human/Ideas'
  await writeFile(pending, JSON.stringify(bad))
  await assert.rejects(recoverPlanning(root), /needs attention/)
  assert.equal(await readFile(join(root, source), 'utf8'), 'Read only')
})
