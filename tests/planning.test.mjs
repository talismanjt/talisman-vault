import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { changePlanning, parsePlanningDraft } from '../dist/main/electron/planning.js'
import { scanVault } from '../dist/main/electron/vault.js'
import { createVault, fixtureNotes, humanPath } from './fixture.mjs'

const draft = parsePlanningDraft({
  kind: 'Goal', status: 'Planned', title: 'Practise piano', body: '## First milestone\n\nLearn the left-hand part.',
  due: '2027-01-15', priority: 'High', source: humanPath,
})

test('planner Markdown round trips, rejects stale writes, and archives without editing Human', async t => {
  const fixture = await createVault()
  t.after(() => rm(fixture, { force: true, recursive: true }))
  let scan = await scanVault(fixture)
  await changePlanning(scan.root, 'Human', draft, undefined, scan.readPlanning)
  scan = await scanVault(fixture)
  assert.equal(scan.snapshot.planning.Machine.length, 0)
  const [original] = scan.snapshot.planning.Human
  assert.equal(original.title, draft.title)
  assert.equal(original.body, draft.body)
  assert.ok(scan.notes.has(original.path))
  await changePlanning(scan.root, 'Human', { ...draft, status: 'Active' }, original, scan.readPlanning)
  await assert.rejects(changePlanning(scan.root, 'Human', null, original, scan.readPlanning), /changed on disk/)
  scan = await scanVault(fixture)
  const [updated] = scan.snapshot.planning.Human
  assert.equal(updated.status, 'Active')
  await changePlanning(scan.root, 'Human', null, updated, scan.readPlanning)
  assert.equal((await scanVault(fixture)).snapshot.planning.Human.length, 0)
  const archive = join(fixture, '01 Machine/Planner/Archive/Human')
  const archived = await Promise.all((await readdir(archive)).map(file => readFile(join(archive, file), 'utf8')))
  assert.ok(archived.some(text => /status: Active/.test(text)))
  assert.ok(archived.some(text => /status: Planned/.test(text)))
  for (const [path, content] of Object.entries(fixtureNotes)) {
    assert.equal(await readFile(join(fixture, path), 'utf8'), content)
  }
})

test('planner rejects a redirected directory and exposes Human checkboxes only as sources', async t => {
  const fixture = await createVault()
  t.after(() => rm(fixture, { force: true, recursive: true }))
  await writeFile(join(fixture, humanPath), '# Practice\n\n- [ ] Try a scale\n\n```\n- [ ] Example only\n```')
  const scan = await scanVault(fixture)
  assert.deepEqual(scan.snapshot.planningSources.map(item => item.title), ['Try a scale'])
  const base = join(fixture, '01 Machine/Planner')
  await mkdir(base)
  const humanDirectory = join(fixture, '00 Human/6 - Main Notes')
  await symlink(humanDirectory, join(base, 'Human'))
  await assert.rejects(changePlanning(scan.root, 'Human', draft, undefined, scan.readPlanning), /regular directory/)
  assert.deepEqual(await readdir(humanDirectory), ['Practice.md'])
  assert.throws(() => parsePlanningDraft({ ...draft, due: '2027-02-30' }))
})

test('planner preserves an Obsidian change made just before an update or removal', async t => {
  const fixture = await createVault()
  t.after(() => rm(fixture, { force: true, recursive: true }))
  let scan = await scanVault(fixture)
  await changePlanning(scan.root, 'Machine', draft, undefined, scan.readPlanning)
  for (const next of [{ ...draft, status: 'Done' }, null]) {
    scan = await scanVault(fixture)
    const [record] = scan.snapshot.planning.Machine
    const target = join(scan.root, record.path)
    const old = await readFile(target, 'utf8')
    const external = `${old}\nManual Obsidian edit.`
    await assert.rejects(changePlanning(scan.root, 'Machine', next, record, async path => {
      const contents = await scan.readPlanning(path)
      if (path === record.path) await writeFile(target, external)
      return contents
    }), /changed on disk/)
    assert.equal(await readFile(target, 'utf8'), external)
  }
})
