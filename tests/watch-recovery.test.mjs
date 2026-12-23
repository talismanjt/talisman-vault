import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { removeWatches, undoWatches, watchState } from '../dist/main/electron/watch-recovery.js'

const mac = (name, fn) => test(name, { skip: process.platform !== 'darwin' }, fn)
const moduleURL = new URL('../dist/main/electron/watch-recovery.js', import.meta.url).href
const first = '2026-04-22'
const second = '2026-04-23'
const id = 'aBcDe_fgH-1'
const other = 'otherWatch0'
const row = { title: 'A [lesson] #tag #tag2', topic: 'test-topic', note: '001 - Example.md', extra: { preserve: '元' } }
const budget = 'Latest API usage · 2026-04-22 Pacific · 1 / 30 local units'
const marker = 'WATCH_RECOVERY_VERSION = 1\nraise Exception("never execute")\n'
const read = path => readFile(path, 'utf8')

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'watch-recovery-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const machine = join(root, '01 Machine')
  const workflow = join(machine, 'Workflows/YouTube Import')
  const project = join(machine, 'Projects/YouTube Import')
  const scripts = join(machine, 'Scripts')
  const output = day => join(machine, 'Outputs', `${day} YouTube`)
  const history = day => join(output(day), 'history.json')
  const log = day => join(output(day), 'Watch Log.md')
  const lock = join(workflow, '.import.lock')
  const dir = join(workflow, '.recovery')
  const index = join(project, 'YouTube Index.md')
  const human = join(root, '00 Human')
  for (const path of [workflow, project, scripts, output(first), output(second), human]) await mkdir(path, { recursive: true })
  await writeFile(lock, '')
  for (const name of ['youtube_import.py', 'youtube_note.py']) await writeFile(join(scripts, name), marker)
  const sentinels = [join(workflow, 'usage.sqlite3'), join(project, 'Summary.md'), join(human, row.note)]
  for (const path of sentinels) await writeFile(path, 'unchanged')
  await writeFile(history(first), JSON.stringify({ [id]: row, [other]: { topic: 'log', title: 'Fun' } }))
  await writeFile(history(second), JSON.stringify({ [id]: { topic: row.topic, title: row.title } }))
  await writeFile(index, `# YouTube Index\n\n#youtube/index\n\n${budget}\n`)
  const state = () => watchState(root)
  const selection = async () => (await state()).entries.filter(e => e.day === first && e.id === id)
  return { root, machine, dir, index, log, scripts, history, sentinels, state, selection, lock, output }
}

mac('read-only scan, batch removal, durable Undo and a later same-day import', async t => {
  const { root, state, history, log, index, sentinels, dir } = await fixture(t)
  const { entries } = await state()
  assert.equal(entries.length, 3)
  assert.deepEqual(Object.keys(entries[0]).sort(), ['day', 'id', 'revision', 'title'])
  await assert.rejects(readdir(dir), { code: 'ENOENT' })
  await removeWatches(root, entries.filter(e => e.day === first))
  const result = await state()
  assert.deepEqual(result.entries, [entries[0]])
  const [{ archiveId, entries: removed }] = result.removed
  assert.equal(removed.length, 2)
  assert.deepEqual(Object.keys(removed[0]).sort(), ['day', 'id', 'title'])
  assert.deepEqual(JSON.parse(await read(history(first))), {})
  assert.doesNotMatch(await read(log(first)), /lesson|Fun/)
  assert.match(await read(log(second)), /001 - Example\|A lesson\]\]/)
  assert.match(await read(index), /001 - Example\|A lesson\]\]/)
  assert.ok((await read(index)).includes(budget))
  const later = { thirdVideo3: { topic: 'log' } }
  await writeFile(history(first), JSON.stringify(later))
  const undo = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { undoWatches } from '${moduleURL}'; await undoWatches(process.argv[1], process.argv[2])`, root, archiveId])
  assert.equal(undo.status, 0, String(undo.stderr))
  assert.deepEqual(JSON.parse(await read(history(first))), { [id]: row, [other]: { topic: 'log', title: 'Fun' }, ...later })
  assert.match(await read(log(first)), /Pending lookup/)
  assert.equal((await state()).removed.length, 0)
  await assert.rejects(undoWatches(root, archiveId))
  for (const path of sentinels) assert.equal(await read(path), 'unchanged')
})

mac('reject malformed input, mismatched days/IDs, stale revisions and unsupported importer versions', async t => {
  const { root, selection, scripts, history, dir } = await fixture(t)
  const [entry] = await selection()
  for (const input of [[], [entry, entry], [entry, { ...entry, id: other }], [{ ...entry, day: second }],
    [{ ...entry, day: '2026-02-30' }], [{ ...entry, id: '../unsafe00' }], [null], {}, new Array(1001).fill(entry)]) {
    await assert.rejects(removeWatches(root, input))
  }
  await assert.rejects(undoWatches(root, '../history.json'))
  await writeFile(history(first), JSON.stringify({ [id]: { ...row, title: 'Changed!' } }))
  await assert.rejects(removeWatches(root, [entry]), /changed/)
  const current = await selection()
  for (const name of ['youtube_import.py', 'youtube_note.py']) {
    await writeFile(join(scripts, name), 'WATCH_RECOVERY_VERSION = 2')
    await assert.rejects(removeWatches(root, current), /compatible/)
    await writeFile(join(scripts, name), marker)
  }
  await assert.rejects(readdir(dir), { code: 'ENOENT' })
  assert.match(await read(history(first)), /Changed!/)
})

mac('reject malformed and lossy histories, injected note paths and duplicate video keys', async t => {
  const { state, history } = await fixture(t)
  for (const text of ['not-json', '{"aBcDe_fgH-1":{"topic":"log"},"aBcDe_fgH-1":{"topic":"log"}}',
    JSON.stringify({ [id]: { ...row, video_id: other } }), JSON.stringify({ [id]: { ...row, note: '../X.md' } }),
    JSON.stringify({ [id]: { ...row, note: 'a]]|X.md' } }), '{"aBcDe_fgH-1":{"topic":"log","n":9007199254740993}}']) {
    await writeFile(history(first), text)
    await assert.rejects(state())
  }
})

mac('reject unexpected prose in generated files before the first mutation', async t => {
  const { root, selection, dir, history, log, index } = await fixture(t)
  const requested = await selection()
  const original = await read(history(first))
  await writeFile(log(first), `# YouTube · ${first}\n\n[[YouTube Index]] · #youtube/history\n\nOwner comments\n`)
  await assert.rejects(removeWatches(root, requested))
  await unlink(log(first))
  await writeFile(index, `${await read(index)}\nOwner comments\n`)
  await assert.rejects(removeWatches(root, requested))
  assert.equal(await read(history(first)), original)
  await assert.rejects(readdir(dir), { code: 'ENOENT' })
})

mac('1,000 distinct daily selections in one archive round-trip without rewriting the other day', async t => {
  const { root, state, history } = await fixture(t)
  const batch = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [
    String(i).padStart(11, '0'), { topic: 'log', title: `Video ${i}` },
  ]))
  await writeFile(history(first), JSON.stringify(batch))
  const otherDay = await read(history(second))
  const { entries } = await state()
  await removeWatches(root, entries.filter(item => item.day === first))
  const [receipt] = (await state()).removed
  assert.equal(receipt.entries.length, 1000)
  await undoWatches(root, receipt.archiveId)
  assert.deepEqual(JSON.parse(await read(history(first))), batch)
  assert.equal(await read(history(second)), otherDay)
})

mac('reject symlinked ancestors, targets, locks and hard links before changing history', async t => {
  const { root, output, history, sentinels, selection, lock, index, log, dir } = await fixture(t)
  const before = await read(history(first))
  const requested = await selection()
  for (const path of [lock, output(first), history(first), index]) {
    await rename(path, `${path}.old`)
    await symlink(`${path}.old`, path)
    await assert.rejects(removeWatches(root, requested))
    await unlink(path)
    await rename(`${path}.old`, path)
  }
  await link(sentinels[2], log(first))
  await assert.rejects(removeWatches(root, requested))
  await unlink(log(first))
  await symlink(output(first), dir)
  await assert.rejects(removeWatches(root, requested))
  assert.equal(await read(history(first)), before)
  assert.equal(await read(sentinels[2]), 'unchanged')
})

mac('never overwrite conflicting rows or accept a modified removal archive', async t => {
  const { root, selection, state, history, dir } = await fixture(t)
  await removeWatches(root, await selection())
  const [{ archiveId }] = (await state()).removed
  const old = await read(history(first))
  const updated = JSON.stringify({ [id]: { ...row, title: 'Different' } })
  await writeFile(history(first), updated)
  await assert.rejects(undoWatches(root, archiveId))
  assert.equal(await read(history(first)), updated)
  await writeFile(history(first), old)
  const path = join(dir, `${archiveId}.removed.json`)
  await writeFile(path, (await read(path)).replace('lesson', 'edited'))
  await assert.rejects(undoWatches(root, archiveId))
  assert.equal(await read(history(first)), old)
})

mac('Darwin O_EXLOCK defers to the Python importer flock', async t => {
  const { root, selection, lock } = await fixture(t)
  const selected = await selection()
  const child = spawn('python3', ['-I', '-B', '-c', [
    'import fcntl,sys', 'f=open(sys.argv[1],"r+")', 'fcntl.flock(f,fcntl.LOCK_EX)', 'print("ready",flush=True)', 'sys.stdin.read()',
  ].join('\n'), lock])
  t.after(() => child.kill())
  assert.equal(String((await once(child.stdout, 'data'))[0]).trim(), 'ready')
  await assert.rejects(removeWatches(root, selected), /busy/)
  const done = once(child, 'exit')
  child.stdin.end()
  await done
  await removeWatches(root, selected)
})

// Crash the real writer after an atomic rename, without production test hooks.
function interrupt(root, suffix, receipt = '') {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs/promises'
    import { syncBuiltinESMExports } from 'node:module'
    const [, root, suffix, receipt] = process.argv
    const rename = fs.rename
    fs.rename = async (source, target) => {
      await rename(source, target)
      if (target.endsWith(suffix)) process.exit(43)
    }
    syncBuiltinESMExports()
    const { watchState, removeWatches, undoWatches } = await import('${moduleURL}')
    if (receipt) await undoWatches(root, receipt)
    else await removeWatches(root, (await watchState(root)).entries)
  `, root, suffix, receipt])
  assert.equal(result.status, 43, String(result.stderr))
}

mac('restart rolls back partial multi-day history and regenerated files; completes committed removal and interrupted Undo', async t => {
  const { root, state, history, log, dir } = await fixture(t)
  const original = await state()
  const before = await read(history(first))
  interrupt(root, 'YouTube Index.md')
  assert.equal(await read(history(first)), '{}')
  assert.deepEqual(await state(), original)
  assert.equal(await read(history(first)), before)
  await assert.rejects(read(log(second)), { code: 'ENOENT' })
  interrupt(root, '.removed.json')
  const current = await state()
  assert.equal(current.entries.length, 0)
  interrupt(root, 'history.json', current.removed[0].archiveId)
  const result = await state()
  assert.equal(result.entries.length, original.entries.length)
  assert.deepEqual(result.removed, [])
  assert.deepEqual(JSON.parse(await read(history(first))), JSON.parse(before))
  assert.ok(!(await readdir(dir)).includes('pending.json'))
})

mac('recovery blocks an intervening edit and fails closed on a forged journal path', async t => {
  const { root, state, history, dir, sentinels } = await fixture(t)
  interrupt(root, 'history.json')
  const intervening = JSON.stringify({ [other]: row })
  await writeFile(history(second), intervening)
  await assert.rejects(state(), /changed/)
  assert.equal(await read(history(second)), intervening)
  const path = join(dir, 'pending.json')
  const tx = JSON.parse(await read(path))
  tx.changes[0].key = sentinels[2]
  await writeFile(path, JSON.stringify(tx))
  await assert.rejects(state())
  assert.equal(await read(sentinels[2]), 'unchanged')
})
