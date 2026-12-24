import assert from 'node:assert/strict'
import fs, { copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { createStarterVault, starterFiles } from '../dist/main/electron/starter.js'
import { scanVault } from '../dist/main/electron/vault.js'
import { buildGraph } from '../dist/main/shared/graph.js'

const source = resolve(import.meta.dirname, '../starter-vault')
const child = 'Talisman Starter'
const start = '00 Human/Start here.md'

async function sandbox(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'starter-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

async function fixture(parent) {
  const folder = join(parent, 'examples')
  for (const path of starterFiles) {
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await copyFile(join(source, path), join(folder, path))
  }
  return folder
}

test('a private copy indexes both workspaces, a linked reading session and a movable task pair', async t => {
  const parent = await sandbox(t)
  const examples = await fixture(parent)
  await writeFile(join(examples, '00 Human/Unlisted.md'), 'local addition')
  await mkdir(join(examples, '.obsidian'))
  await writeFile(join(examples, '.obsidian/local.json'), '{}')
  const root = await createStarterVault(parent, examples)
  assert.equal(root, join(parent, child))
  const paths = new Set()
  for (const path of ['', ...await readdir(root, { recursive: true })]) {
    const info = await lstat(join(root, path))
    assert.equal(info.mode & 0o777, info.isDirectory() ? 0o700 : 0o600)
    if (info.isDirectory()) continue
    paths.add(path)
    assert.equal(info.nlink, 1)
    assert.deepEqual(await readFile(join(root, path)), await readFile(join(source, path)))
  }
  assert.deepEqual(paths, new Set(starterFiles))
  assert.deepEqual((await readdir(root)).sort(), ['00 Human', '01 Machine'])
  const { snapshot, notes } = await scanVault(root)
  assert.deepEqual(snapshot.diagnostics, [])
  assert.deepEqual(notes, paths)
  for (const workspace of ['Human', 'Machine']) {
    const graph = buildGraph(snapshot, workspace)
    assert.equal(graph.unresolved, 0)
    assert.equal(graph.adjacent.size, graph.notes.size)
  }
  assert.ok(snapshot.humanNotes.some(note => note.path === start && note.title === 'Start here'))
  const phrase = 'amber sundials'
  const hits = [...snapshot.humanNotes, ...snapshot.machineNotes].filter(note => {
    assert.ok(!`${note.path} ${note.title}`.toLowerCase().includes(phrase))
    return note.body.includes(phrase)
  })
  assert.deepEqual(hits.map(note => note.path), ['00 Human/6 - Main Notes/West wall at dusk.md'])
  assert.equal(snapshot.books.length, 1)
  assert.equal(snapshot.books[0].status, 'Reading')
  assert.equal(snapshot.readingLogs.length, 1)
  const [log] = snapshot.readingLogs
  assert.equal(log.match, 'link')
  assert.equal(log.bookPath, snapshot.books[0].path)
  assert.equal(log.pages, '12–18')
  assert.equal(log.date, '2026-06-15')
  assert.deepEqual(snapshot.plannerProjects.map(item => item.name), ['Lantern Bay'])
  const [project] = snapshot.plannerProjects
  assert.match(project.purpose, /net loft windows/)
  assert.ok(project.indexRevision)
  assert.deepEqual(snapshot.tasks.map(task => task.status), ['Now', 'Blocked'])
  for (const task of snapshot.tasks) {
    assert.equal(task.indexStatus, task.status)
    assert.ok(task.revision)
  }
})

test('changed, missing, hard-linked or symlinked examples never reach the destination', async t => {
  const parent = await sandbox(t)
  const folder = await fixture(parent)
  const path = join(folder, start)
  const sentinel = join(parent, 'sentinel')
  await copyFile(path, sentinel)
  const original = await readFile(sentinel)
  const reject = async (from = folder) => {
    await assert.rejects(createStarterVault(parent, from), /starter notes/)
    assert.ok(!(await readdir(parent)).includes(child))
    assert.deepEqual(await readFile(sentinel), original)
  }
  await writeFile(path, 'personal edit')
  await reject()
  await rm(path)
  await reject()
  await link(sentinel, path)
  await reject()
  await rm(path)
  await symlink(sentinel, path)
  await reject()
  await rm(dirname(path), { recursive: true })
  await symlink(join(source, '00 Human'), dirname(path))
  await reject()
  await symlink(source, join(parent, 'alias'))
  await reject(join(parent, 'alias'))
})

test('no merge, including empty directories, files, symlinks and simultaneous attempts', async t => {
  const parent = await sandbox(t)
  const root = join(parent, child)
  const reject = () => assert.rejects(createStarterVault(parent, source), /already exists/)
  await mkdir(root)
  await reject()
  assert.deepEqual(await readdir(root), [])
  await rm(root, { recursive: true })
  await writeFile(root, 'keep')
  await reject()
  assert.equal(await readFile(root, 'utf8'), 'keep')
  await rm(root)
  const outside = join(parent, 'outside')
  await mkdir(outside)
  await symlink(outside, root)
  await reject()
  assert.deepEqual(await readdir(outside), [])
  await rm(root)
  const attempts = await Promise.allSettled([createStarterVault(parent, source), createStarterVault(parent, source)])
  assert.deepEqual(attempts.map(item => item.status).sort(), ['fulfilled', 'rejected'])
  await writeFile(join(root, start), 'my note')
  await reject()
  assert.equal(await readFile(join(root, start), 'utf8'), 'my note')
})

test('reject vault ancestors, lone workspace boundaries, dangling markers and linked parents', async t => {
  const root = await sandbox(t)
  const parent = join(root, 'outer', 'inner')
  await mkdir(parent, { recursive: true })
  const reject = path => assert.rejects(createStarterVault(path, source), /outside any vault/)
  for (const marker of ['.obsidian', '00 Human', '01 Machine']) {
    const path = join(root, marker)
    await mkdir(path)
    await reject(parent)
    await rm(path, { recursive: true })
  }
  await symlink(join(root, 'outer'), join(root, 'alias'))
  await reject(join(root, 'alias', 'inner'))
  await symlink(join(root, 'missing'), join(root, '.obsidian'))
  await reject(parent)
  assert.deepEqual(await readdir(parent), [])
})

test('an interrupted write rolls back only owned entries and preserves an intervening file', async t => {
  const parent = await sandbox(t)
  const root = join(parent, child)
  const original = fs.open
  const collision = join(root, starterFiles[1])
  const mock = t.mock.method(fs, 'open', async (path, flags, mode) => {
    if (path === collision && flags === 'wx') await writeFile(path, 'keep this', { flag: 'wx' })
    return original(path, flags, mode)
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(createStarterVault(parent, source), /partial folder/)
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(await readFile(collision, 'utf8'), 'keep this')
  assert.deepEqual((await readdir(root, { recursive: true })).filter(path => path.endsWith('.md')), [starterFiles[1]])
})

test('an in-place edit to a newly created example survives a later copy failure', async t => {
  const parent = await sandbox(t)
  const root = join(parent, child)
  const original = fs.open
  const edited = join(root, start)
  const mock = t.mock.method(fs, 'open', async (path, flags, mode) => {
    if (path === join(root, starterFiles.at(-1)) && flags === 'wx') {
      await writeFile(edited, 'My early edit.')
      throw new Error('Interrupted copy')
    }
    return original(path, flags, mode)
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(createStarterVault(parent, source), /partial folder/)
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(await readFile(edited, 'utf8'), 'My early edit.')
  assert.deepEqual((await readdir(root, { recursive: true })).filter(path => path.endsWith('.md')), [start])
})
