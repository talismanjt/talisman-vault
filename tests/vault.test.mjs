import assert from 'node:assert/strict'
import { readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { knownNoteUri, scanVault } from '../dist/main/electron/vault.js'
import { createVault, fixtureNotes, humanPath, taskPath, taskTitle } from './fixture.mjs'

test('vault records use their own status and heading, with index order and deterministic fallback', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const { snapshot, notes } = await scanVault(root)
  assert.deepEqual(snapshot.tasks.map(task => [task.title, task.status]), [
    [taskTitle, 'Now'], ['Other task', 'Now'], ['Waiting for review', 'Blocked'],
  ])
  assert.equal(snapshot.tasks[0].workflow, snapshot.workflows[0].path)
  assert.equal(snapshot.workflows[0].lastRun, '2026-12-22 — dry run')
  assert.equal(snapshot.brief.reviews[0].title, 'Review one thing')
  assert.equal(snapshot.humanNotes[0].path, humanPath)
  assert.ok(notes.has(taskPath))
  assert.ok(!notes.has('01 Machine/Projects/Notebook/Context.md'))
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
  assert.ok(!scan.notes.has(waiting))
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
