import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse, stringify } from 'yaml'
import { changePlanning, parsePlanningDraft } from '../dist/main/electron/planning.js'
import { scanVault } from '../dist/main/electron/vault.js'
import { isMissedPlanningGoal, matchesPlanningPreset, matchesPlanningTopics } from '../dist/main/shared/contracts.js'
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

test('new Planner files have title aliases; a rename keeps the ID and preserves user-managed aliases', async t => {
  const root = await createVault()
  t.after(() => rm(root, { force: true, recursive: true }))
  const scan = await scanVault(root)
  const metadata = async path => parse((await readFile(join(root, path), 'utf8')).split('---\n')[1])
  for (const area of ['Human', 'Machine']) {
    const initial = { ...draft, source: '', title: 'Trail #3: 晴れ' }
    const first = await changePlanning(scan.root, area, initial, undefined, scan.readPlanning)
    const { path } = first.record
    assert.deepEqual((await metadata(path)).aliases, [initial.title])
    const file = join(root, path)
    const commented = (await readFile(file, 'utf8')).replace(/^(  - .+)$/m, '$1 # local alias comment')
    await writeFile(file, commented)
    const previous = (await scanVault(root)).snapshot.planning[area][0]
    const renamed = await changePlanning(scan.root, area, { ...initial, title: 'Pack paper' }, previous, scan.readPlanning)
    assert.equal(renamed.id, first.id)
    assert.equal(renamed.record.path, path)
    assert.deepEqual((await metadata(path)).aliases, ['Pack paper'])
    assert.match(await readFile(file, 'utf8'), /# local alias comment/)
    const aliases = ['My field kit', 'Other title']
    await writeFile(join(root, path), `---\n${stringify({ ...await metadata(path), aliases })}---\n${draft.body}`)
    const updated = (await scanVault(root)).snapshot.planning[area][0]
    await changePlanning(scan.root, area, { ...initial, title: 'Check gear' }, updated, scan.readPlanning)
    assert.deepEqual((await metadata(path)).aliases, aliases)
  }
})

test('a single lane move and Undo preserve custom YAML, aliases, comments and CRLF', async t => {
  const root = await createVault()
  t.after(() => rm(root, { force: true, recursive: true }))
  for (const area of ['Human', 'Machine']) {
    const scan = await scanVault(root)
    const first = await changePlanning(scan.root, area, { ...draft, source: '' }, undefined, scan.readPlanning)
    const file = join(root, first.record.path)
    const text = (await readFile(file, 'utf8'))
      .replace('status: Planned', 'status: Planned # lane\nother: 1.00000000000000001 # keep precision')
      .replaceAll('\n', '\r\n')
    await writeFile(file, text)
    const [record] = (await scanVault(root)).snapshot.planning[area]
    const moved = await changePlanning(scan.root, area, { ...record, status: 'Done' }, record, scan.readPlanning)
    assert.equal(await readFile(file, 'utf8'), text.replace('status: Planned', 'status: Done'))
    await changePlanning(scan.root, area, record, moved.record, scan.readPlanning)
    assert.equal(await readFile(file, 'utf8'), text)
  }
})

test('a zoned appointment and estimate survive a scan and move, then clear without shifting the deadline', async t => {
  const root = await createVault()
  t.after(() => rm(root, { force: true, recursive: true }))
  const scan = await scanVault(root)
  const timing = { scheduledDay: '2027-01-12', scheduledTime: '08:05', timeZone: 'Asia/Manila', estimateMinutes: 55 }
  const appointment = { ...draft, ...timing }
  for (const [scheduledDay, scheduledTime] of [['2027-03-14', '02:15'], ['2027-11-07', '01:30']]) {
    assert.throws(() => parsePlanningDraft({ ...appointment, scheduledDay, scheduledTime, timeZone: 'America/New_York' }), /exactly once/)
  }
  for (const invalid of [{ scheduledTime: '24:00' }, { timeZone: 'Bad/TimeZone' }, { timeZone: undefined },
    { scheduledDay: undefined }, { estimateMinutes: 0 }, { estimateMinutes: 2.5 }, { estimateMinutes: 1441 }]) {
    assert.throws(() => parsePlanningDraft({ ...appointment, ...invalid }))
  }
  await changePlanning(scan.root, 'Human', appointment, undefined, scan.readPlanning)
  const [saved] = (await scanVault(root)).snapshot.planning.Human
  await changePlanning(scan.root, 'Human', { ...saved, status: 'Done' }, saved, scan.readPlanning)
  const [done] = (await scanVault(root)).snapshot.planning.Human
  for (const [key, value] of Object.entries(timing)) assert.equal(done[key], value)
  await changePlanning(scan.root, 'Human', draft, done, scan.readPlanning)
  const [cleared] = (await scanVault(root)).snapshot.planning.Human
  for (const key of Object.keys(timing)) assert.equal(cleared[key], undefined)
  assert.equal(cleared.due, draft.due)
  assert.equal(await readFile(join(root, humanPath), 'utf8'), fixtureNotes[humanPath])
})

test('project and passage links are distinct from source paths and can be cleared', async t => {
  const root = await createVault()
  t.after(() => rm(root, { force: true, recursive: true }))
  const scan = await scanVault(root)
  const linked = { ...draft, sourceFragment: '^verse', linkedProject: '01 Machine/Projects/Notebook' }
  await changePlanning(scan.root, 'Human', linked, undefined, scan.readPlanning)
  const [card] = (await scanVault(root)).snapshot.planning.Human
  assert.equal(card.sourceFragment, '^verse')
  assert.equal(card.linkedProject, linked.linkedProject)
  await changePlanning(scan.root, 'Human', draft, card, scan.readPlanning)
  const [cleared] = (await scanVault(root)).snapshot.planning.Human
  assert.equal(cleared.linkedProject, undefined)
  assert.equal(cleared.sourceFragment, undefined)
  assert.equal(cleared.source, humanPath)
  for (const linkedProject of ['00 Human/Books', '01 Machine/Projects/../Planner', '01 Machine/Projects/.hidden']) {
    assert.throws(() => parsePlanningDraft({ ...draft, linkedProject }), /project/)
  }
  assert.throws(() => parsePlanningDraft({ ...linked, source: '' }))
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

test('an older Human card accepts independent goal properties and keeps them after a fresh scan and status move', async t => {
  const fixture = await createVault()
  t.after(() => rm(fixture, { force: true, recursive: true }))
  const sourceFile = join(fixture, humanPath)
  const source = '---\ntags: [Music, "#rhythm"]\n---\n# Piano notes\n\nTry counting the beat aloud.\n'
  await writeFile(sourceFile, source)
  const directory = join(fixture, '01 Machine/Planner/Human')
  await mkdir(directory, { recursive: true })
  const path = join(directory, '11111111-2222-3333-4444-555555555555.md')
  const oldText = `---\nplanner: true\nkind: Goal\nstatus: Planned\ntitle: Practise piano\ndue: 2027-01-15\npriority: High\nsource: ${humanPath}\nlegacy_hint: keep me\n---\nA card from the old planner.`
  await writeFile(path, oldText)
  let scan = await scanVault(fixture)
  const [older] = scan.snapshot.planning.Human
  assert.ok(older)
  assert.equal(older.goalDate, undefined)
  assert.equal(older.horizon, undefined)
  assert.equal(older.topicTags, undefined)

  const input = parsePlanningDraft({
    ...older, horizon: 'Long-term', goalDate: '2026-12-23', topicTags: ['#Practice', 'practice', ' Music '],
  })
  await changePlanning(scan.root, 'Human', input, older, scan.readPlanning)
  scan = await scanVault(fixture)
  const [saved] = scan.snapshot.planning.Human
  assert.deepEqual(saved.topicTags, ['Practice', 'Music'])
  assert.equal(saved.horizon, 'Long-term')
  assert.equal(saved.goalDate, '2026-12-23')
  assert.equal(saved.due, older.due)
  const indexedSourceTags = scan.snapshot.humanNotes.find(note => note.path === saved.source)?.tags ?? []
  assert.equal(matchesPlanningTopics(saved.topicTags, indexedSourceTags, ['Practice', 'Rhythm']), true)
  assert.ok(!saved.topicTags.includes('rhythm'), 'linked tags must not be copied into the card')
  assert.match(await readFile(path, 'utf8'), /legacy_hint: keep me/)
  assert.ok(isMissedPlanningGoal(saved, '2026-12-24'))
  assert.equal(saved.goalDate, '2026-12-23', 'reading at rollover must not reschedule the card')

  const reschedule = parsePlanningDraft({ ...saved, goalDate: '2026-12-24', status: 'Active' })
  await changePlanning(scan.root, 'Human', reschedule, saved, scan.readPlanning)
  scan = await scanVault(fixture)
  const [active] = scan.snapshot.planning.Human
  assert.equal(active.status, 'Active')
  assert.equal(active.horizon, saved.horizon)
  assert.deepEqual(active.topicTags, saved.topicTags)
  assert.equal(active.goalDate, '2026-12-24')
  assert.equal(active.due, saved.due)

  const cleared = parsePlanningDraft({ ...active, horizon: undefined, goalDate: undefined, topicTags: [] })
  await changePlanning(scan.root, 'Human', cleared, active, scan.readPlanning)
  const [final] = (await scanVault(fixture)).snapshot.planning.Human
  assert.equal(final.horizon, undefined)
  assert.equal(final.goalDate, undefined)
  assert.equal(final.topicTags, undefined)
  assert.equal(final.due, saved.due)
  assert.doesNotMatch(await readFile(path, 'utf8'), /^(?:horizon|goalDate|topicTags):/m)
  assert.deepEqual(await readFile(sourceFile), Buffer.from(source))
})

test('planner presets combine with card and read-only source topics without conflating goal dates and deadlines', () => {
  const today = '2026-12-23'
  const card = parsePlanningDraft({ ...draft, horizon: 'Short-term', goalDate: today, topicTags: ['#Practice'] })
  const sourceTags = ['Music', '#rhythm']
  const matches = (preset, topics) => matchesPlanningPreset(card, preset, today)
    && matchesPlanningTopics(card.topicTags, sourceTags, topics)

  assert.equal(matches('Today', ['practice', 'MUSIC']), true)
  assert.equal(matches('Short-term', ['rhythm']), true)
  assert.equal(matches('Long-term', ['music']), false)
  assert.equal(matches('Short-term', ['practice', 'finance']), false)
  assert.equal(matchesPlanningPreset({ ...card, horizon: undefined }, 'Today', today), true)
  assert.equal(matchesPlanningPreset({ ...card, goalDate: undefined, due: today }, 'Today', today), false)
  assert.equal(matchesPlanningPreset(card, 'Today', '2026-12-24'), false)
  assert.equal(isMissedPlanningGoal({ ...card, status: 'Done' }, '2026-12-24'), false)
})

test('invalid goal properties are rejected and Machine writes cannot add Human properties', async t => {
  for (const invalid of [
    { horizon: 'Today' }, { goalDate: '2026-02-29' }, { goalDate: 20261223 }, { topicTags: '#practice' },
    { topicTags: ['line\nbreak'] }, { topicTags: [null] }, { topicTags: ['x'.repeat(97)] },
    { topicTags: Array.from({ length: 25 }, (_, i) => `topic-${i}`) },
  ]) {
    assert.throws(() => parsePlanningDraft({ ...draft, ...invalid }), /goal horizon, goal date and topic tags/)
  }
  const fixture = await createVault()
  t.after(() => rm(fixture, { force: true, recursive: true }))
  const scan = await scanVault(fixture)
  const input = parsePlanningDraft({ ...draft, horizon: 'Short-term', goalDate: '2026-12-23', topicTags: ['Practice'] })
  await assert.rejects(changePlanning(scan.root, 'Machine', input, undefined, scan.readPlanning), /Human planner only/)
  assert.deepEqual((await scanVault(fixture)).snapshot.planning.Machine, [])
})

test('blank optional goal properties edited in Obsidian do not hide the card', async t => {
  const fixture = await createVault()
  t.after(() => rm(fixture, { force: true, recursive: true }))
  const scan = await scanVault(fixture)
  const { record } = await changePlanning(scan.root, 'Human', draft, undefined, scan.readPlanning)
  const path = join(fixture, record.path)
  const note = await readFile(path, 'utf8')
  await writeFile(path, note.replace(/^---\n/, '---\nhorizon:\ngoalDate:\ntopicTags:\n'))
  const [reloaded] = (await scanVault(fixture)).snapshot.planning.Human
  assert.equal(reloaded.id, record.id)
  assert.equal(reloaded.horizon, undefined)
  assert.equal(reloaded.goalDate, undefined)
  assert.equal(reloaded.topicTags, undefined)
  assert.equal(reloaded.due, draft.due)
})
