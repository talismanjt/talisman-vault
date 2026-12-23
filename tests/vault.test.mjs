import assert from 'node:assert/strict'
import { mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { knownNoteUri, scanVault } from '../dist/main/electron/vault.js'
import { createVault, fixtureNotes, humanPath, taskPath, taskTitle } from './fixture.mjs'

test('vault records use their own status and heading, with index order and deterministic fallback', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const { snapshot, notes, plannerProjects } = await scanVault(root)
  assert.deepEqual(snapshot.tasks.map(task => [task.title, task.status]), [
    [taskTitle, 'Now'], ['Other task', 'Now'], ['Waiting for review', 'Blocked'],
  ])
  assert.equal(snapshot.tasks[0].workflow, snapshot.workflows[0].path)
  assert.equal(snapshot.workflows[0].lastRun, '2026-12-22 — dry run')
  assert.equal(snapshot.brief.reviews[0].title, 'Review one thing')
  assert.ok(snapshot.humanNotes.some(note => note.path === humanPath))
  assert.ok(notes.has(taskPath))
  assert.ok(notes.has('01 Machine/Projects/Notebook/Context.md'))
  assert.deepEqual(plannerProjects, snapshot.plannerProjects)
  const notebook = plannerProjects.find(project => project.name === 'Notebook')
  assert.deepEqual(notebook.taskPaths, snapshot.tasks.map(task => task.path))
  assert.deepEqual(notebook.tasks, { now: [taskTitle, 'Other task'], next: [], blocked: ['Waiting for review'], done: [] })
  assert.equal(snapshot.tasks[0].indexStatus, 'Next')
  assert.equal(snapshot.tasks[0].indexAlias, 'Stale index alias')
  assert.equal(snapshot.tasks[2].unlisted, true)
  assert.ok(notebook.issues.some(issue => issue.kind === 'conflict' && issue.reason.includes('Next')))
  assert.ok(notebook.issues.some(issue => issue.kind === 'conflict' && issue.reason.includes('alias')))
  for (const [path, content] of Object.entries(fixtureNotes)) {
    assert.equal(await readFile(join(root, path), 'utf8'), content)
  }
})

test('refresh detects changed notes, rejects invalid tasks and ignores symlinks', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const waiting = '01 Machine/Projects/Notebook/Tasks/Waiting.md'
  await writeFile(join(root, waiting), '---\nkind: task\nstatus: curious\n---\n# Unknown status')
  const link = '00 Human/6 - Main Notes/Link.md'
  await symlink(join(root, taskPath), join(root, link))
  const scan = await scanVault(root)
  assert.equal(scan.snapshot.unavailable, 1)
  assert.ok(!scan.notes.has(link))
  assert.ok(scan.notes.has(waiting))
  assert.equal(scan.snapshot.machineNotes.find(note => note.path === waiting).title, 'Unknown status')
  assert.ok(scan.snapshot.diagnostics.some(issue => issue.path === waiting && issue.kind === 'invalid-metadata'))
  assert.equal(scan.snapshot.tasks.length, 2)
  await assert.rejects(knownNoteUri(await realpath(root), link))
})

test('Obsidian URI round-trips Unicode, literal # and % and rejects paths outside the root', async t => {
  const path = await createVault()
  t.after(() => rm(path, { recursive: true, force: true }))
  const root = await realpath(path)
  const uri = new URL(await knownNoteUri(root, taskPath))
  assert.equal(uri.protocol, 'obsidian:')
  assert.equal(uri.hostname, 'open')
  assert.equal(uri.searchParams.get('path'), join(root, taskPath))
  assert.match(uri.href, /%23/)
  assert.match(uri.href, /%25/)
  await assert.rejects(knownNoteUri(root, '01 Machine/../../../outside.md'))
})

test('insights combine dated watch entries and video notes without inventing missing metadata', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const recent = '01 Machine/Outputs/2026-12-22 YouTube'
  const prior = '01 Machine/Outputs/2026-12-21 YouTube'
  const summaries = '01 Machine/Projects/Video Summary/Summaries'
  const imported = `${prior}/Practice notes - A1b2C3d4E5F.md`
  const summaryPath = `${summaries}/2026-12-23 0915 Practice notes - A1b2C3d4E5F.md`
  const standalone = `${summaries}/2026-12-20 1200 Standalone - C1d2E3f4G5H.md`
  const badLink = `${summaries}/2026-12-23 1015 Foreign - D1e2F3g4H5I.md`
  const makeVideo = (id, date, tags, body) =>
    `---\nvideo_id: '${id}'\nwatched: ${date}\ntags: [${tags}]\n---\n${body}`
  const contents = {
    [`${prior}/Watch Log.md`]: `# YouTube · 2026-12-21\n\n- [[${imported.slice(0, -3)}|Practice notes]] · #youtube/vocal-practice`,
    [`${recent}/Watch Log.md`]: `# YouTube · 2026-12-22\n\n- [[${imported.slice(0, -3)}|Practice notes]] · #youtube/vocal-practice\n- [Title only](https://youtu.be/B1c2D3e4F5G) · #youtube/log\n- [Pending lookup](https://youtu.be/D1e2F3g4H5I)\n- [Wrong host](https://not-youtube.example/D1e2F3g4H5I) · #youtube/log`,
    [imported]: makeVideo('A1b2C3d4E5F', '2026-12-21', 'youtube, youtube/vocal-practice, limited-evidence',
      '# Imported\n\n## Summary\nOriginal summary.'),
    [summaryPath]: makeVideo('A1b2C3d4E5F', '2026-12-23', 'video, video/summary, video/ear-training',
      '# Practice the transition\n\nSample Creator · [Watch on YouTube](https://youtu.be/A1b2C3d4E5F) · 10:42\n\n**Source coverage:** Creator description and chapter list.\n\n## Summary\nFirst paragraph.\n\nSecond paragraph.\n\n## Key insight\nCompare two transitions.\n\n## What could I try?\nRepeat slowly.\n\n## Chapters\nThis should not appear in practice.'),
    [standalone]: makeVideo('C1d2E3f4G5H', '2026-12-20', 'video, video/summary',
      '# On-demand summary\n\n## Summary\nNo watch log required.'),
  }
  for (const [path, content] of Object.entries(contents)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
  await symlink(join(root, summaryPath), join(root, badLink))
  const { snapshot, notes } = await scanVault(root)
  assert.deepEqual(snapshot.videos.filter(video => video.id !== '0123456789A'), [
    {
      id: 'A1b2C3d4E5F', title: 'Practice the transition', creator: 'Sample Creator', watched: '2026-12-22',
      url: 'https://youtu.be/A1b2C3d4E5F', summary: 'First paragraph.\n\nSecond paragraph.',
      insight: 'Compare two transitions.', practice: 'Repeat slowly.', coverage: 'Creator description and chapter list.',
      topics: ['vocal-practice', 'ear-training'], path: summaryPath,
      watchDates: ['2026-12-22', '2026-12-21'], sourcePaths: [summaryPath, imported], summaryPath,
    },
    {
      id: 'B1c2D3e4F5G', title: 'Title only', creator: '', watched: '2026-12-22', url: 'https://youtu.be/B1c2D3e4F5G',
      summary: '', insight: '', practice: '', coverage: '', topics: [], watchDates: ['2026-12-22'],
    },
    {
      id: 'C1d2E3f4G5H', title: 'On-demand summary', creator: '', watched: '2026-12-20', url: 'https://youtu.be/C1d2E3f4G5H',
      summary: 'No watch log required.', insight: '', practice: '', coverage: '', topics: [], path: standalone,
      watchDates: [], sourcePaths: [standalone], summaryPath: standalone,
    },
  ])
  assert.ok(notes.has(summaryPath))
  assert.ok(notes.has(standalone))
  assert.ok(!notes.has(badLink))
  assert.ok(notes.has(`${recent}/Watch Log.md`))
  const humanVideo = snapshot.videos.find(video => video.id === '0123456789A')
  assert.deepEqual(humanVideo.topics, ['Music', 'Practice'])
  assert.equal(humanVideo.summaryPath, humanVideo.path)
})

test('Human video notes are discoverable without a watch log or fabricated dates', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = '00 Human/2 - Source Material/Videos/YouTube/Read later.md'
  await writeFile(join(root, path), '# Read later\n\nTags: [[Videos]], [[Topics/Finance|Finance]]\n**Video link:** https://youtu.be/Z1b2C3d4E5F\n\n## What stood out?\n\nAdd a timestamp and explain the idea in your own words.\n%%\nThis comment is hidden.\nTags: [[Private tag]]\n%%\n```\nThis example is not a written takeaway.\n```')
  const { snapshot } = await scanVault(root)
  const video = snapshot.videos.find(item => item.path === path)
  assert.ok(video)
  assert.deepEqual(video.topics, ['Finance'])
  assert.deepEqual(video.watchDates, [])
  assert.equal(video.summary, '')
})

test('insights expose sourced health and the brief’s structured review cards', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const intelligence = '01 Machine/Projects/Machine Intelligence'
  const health = `${intelligence}/Health/2026-12-22.md`
  const run = `${intelligence}/Runs/2026-12-22.md`
  const review = `${intelligence}/Cards/First.md`
  const undated = '01 Machine/Workflows/Draft/README.md'
  const recorded = '01 Machine/Workflows/Published Notes/README.md'
  const contents = {
    [health]: `---\nproject: Machine Intelligence\nkind: health\ndate: 2026-12-22\n---\n# System health

- Human baseline: matches. modified: 0 · deleted: 0
- Not a health result: this incidental bullet is not a check.
- Talisman Tests: project graph verified.
- Link scan: 1 missing explicit Machine targets in project notes (short wikilinks are outside this check).

## Needs attention
- Migration recovery archive missing or invalid.
- Stale Tests: graph verification failed or is stale.
- Missing link: \`Synthetic example\``,
    [`${intelligence}/Health/2026-12-23.md`]: '---\nproject: Machine Intelligence\nkind: health\ndate: 2026-12-21\n---\n- Human baseline: check failed.',
    [run]: '---\nproject: Machine Intelligence\nkind: index\ndate: 2026-12-22\n---\n# Machine Intelligence run — 2026-12-22\n\nLocal run completed. Graphify failed; see health checks.',
    [review]: `# Review one thing\n\n[[${intelligence}/Cards/Index|Cards index]] · Source: [[${humanPath.slice(0, -3)}|Practice]] · [[${taskPath.slice(0, -3)}|Task]]\n\n> [!question]- Reveal answer\n> Recall the prior result.\n>\n> Then verify it.\n\n## Reviews\n- Not part of the answer.`,
    [undated]: '# Draft workflow\n\n- **Status:** Verified manually on 2026-12-22',
    [recorded]: '# Published Notes\n\n- **Last run:** 2026-12-22 — 4 notes, 1 request.',
  }
  for (const [path, content] of Object.entries(contents)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
  const { snapshot, notes } = await scanVault(root)
  assert.deepEqual(snapshot.health.map(({ name, status, date }) => [name, status, date]), [
    ['Human baseline', 'passed', '2026-12-22'],
    ['Talisman Tests project graph', 'passed', '2026-12-22'],
    ['Link scan', 'warning', '2026-12-22'],
    ['Recovery archive', 'failed', '2026-12-22'],
    ['Stale Tests project graph', 'failed', '2026-12-22'],
    ['Missing link', 'warning', '2026-12-22'],
    ['Machine Intelligence', 'failed', '2026-12-22'],
    ['Notebook workflow', 'warning', '2026-12-22'],
    ['Published Notes', 'unknown', '2026-12-22'],
  ])
  assert.ok(snapshot.health.filter(check => check.path === health).every(check => check.detail.length > 0))
  assert.ok(notes.has(health))
  assert.ok(notes.has(run))
  assert.ok(notes.has(`${intelligence}/Health/2026-12-23.md`))
  assert.deepEqual(snapshot.reviews, [{
    path: review, question: 'Review one thing', answer: 'Recall the prior result.\n\nThen verify it.', evidence: [humanPath, taskPath],
  }])
  assert.ok(notes.has(review))
})
