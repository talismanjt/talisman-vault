import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { knownNoteUri, scanVault } from '../dist/main/electron/vault.js'
import { createVault, humanPath, taskPath } from './fixture.mjs'

async function put(root, path, content = '# Example') {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), content)
}

test('reading inventory retains uppercase Markdown and the original page locator', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const books = '00 Human/2 - Source Material/Books'
  const book = `${books}/003 - Field guide.MD`
  const path = `${books}/Reading Logs/Field guide/002 - Session.MD`
  await put(root, book, '# Guide')
  await put(root, path, '---\npages: 007\ndate: 2026-11-30\n---\n[[003 - Field guide|Guide]] · evening')
  const { snapshot } = await scanVault(root)
  assert.deepEqual(snapshot.readingLogs.find(log => log.path === path), {
    path, bookPath: book, match: 'link', pages: '007', date: '2026-11-30',
  })
})

test('one readable document inventory includes isolates, Bases and active cards but never credentials, archives or linked files', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const id = '11111111-2222-3333-4444-555555555555'
  const card = `01 Machine/Planner/Human/${id}.md`
  const archived = `01 Machine/Planner/Archive/Human/${id}-${id}.md`
  const base = '00 Human/Collection.base'
  const included = [base, '00 Human/Alone.md', '01 Machine/Daily/Today.md', '01 Machine/Outputs/Example.md',
    '01 Machine/Workflows/Read/Steps.md', '01 Machine/Projects/Notebook/Profile.base', '01 Machine/Isolated.md']
  const excluded = [
    '00 Human/8 - Templates/Book.md', '00 Human/.hidden.md', '00 Human/.settings/Note.md',
    '01 Machine/Projects/Notebook/graphify-out/Evidence.md', '01 Machine/AGENTS.md',
    '01 Machine/Automation/State.md', '01 Machine/Workflows/Automation/README.md',
    '01 Machine/Projects/Notebook/Recovery/Old.md', '01 Machine/Projects/Notebook/Archives/History.md',
    '01 Machine/Planner/.recovery/Journal.md', '01 Machine/Planner/Machine/Not an active card.md', archived,
    '00 Human/credentials.base', '01 Machine/API Keys.md', '01 Machine/Saved_Passwords.md',
    '01 Machine/outputs/access-token.md', '01 Machine/Secrets/Hidden.md', '01 Machine/Scripts/run.js',
  ]
  for (const path of included) await put(root, path, path.endsWith('.base') ? 'views: []' : '# Isolated')
  for (const path of excluded) await put(root, path, 'SYNTHETIC-EXCLUDED-MARKER')
  await put(root, card, '---\nplanner: true\nkind: Task\nstatus: Planned\ntitle: One card\ndue: ""\npriority: Low\nsource: "00 Human/Missing.md"\n---\nBody')
  const humanBefore = await readFile(join(root, base))
  await put(root, 'Outside.md', 'SYNTHETIC-EXCLUDED-MARKER')
  await link(join(root, 'Outside.md'), join(root, '00 Human/Hard link.md'))
  await symlink(join(root, '01 Machine/Secrets'), join(root, '00 Human/Linked'))
  const scan = await scanVault(root)
  const documents = [...scan.snapshot.humanNotes, ...scan.snapshot.machineNotes]
  assert.deepEqual(scan.notes, new Set(documents.map(note => note.path)))
  assert.equal(scan.notes.size, documents.length)
  for (const path of [...included, card]) {
    assert.ok(scan.notes.has(path), path)
    assert.equal(new URL(await knownNoteUri(scan.root, path)).searchParams.get('path'), join(scan.root, path))
  }
  for (const path of [...excluded, '00 Human/Hard link.md', '00 Human/Linked/Hidden.md', '00 Human/../Outside.md']) {
    assert.ok(!scan.notes.has(path), path)
    await assert.rejects(knownNoteUri(scan.root, path))
  }
  assert.equal(scan.snapshot.planning.Human[0].path, card)
  assert.equal(scan.snapshot.machineNotes.find(note => note.path === card).title, 'One card')
  assert.ok(scan.snapshot.diagnostics.some(issue => issue.path === card && issue.kind === 'unresolved'))
  assert.equal(await scan.readPlanning(archived), null)
  assert.equal(await scan.readPlanning(humanPath), null)
  assert.ok(!JSON.stringify(scan.snapshot).includes('SYNTHETIC-EXCLUDED-MARKER'))
  assert.deepEqual(await readFile(join(root, base)), humanBefore)
})

test('safe diagnostics distinguish oversized, unavailable and invalid files; a retry clears recovered entries', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const big = '00 Human/Big.md'
  const invalid = '01 Machine/Projects/Notebook/Tasks/Broken.md'
  const offline = '01 Machine/Offline.base'
  await put(root, big, 'x'.repeat(512 * 1024 + 1))
  await put(root, invalid, '---\r\nstatus: [Now\r\n---\r\n# Still readable')
  await put(root, '01 Machine/.Offline.base.icloud')
  await put(root, '01 Machine/.passwords.md.icloud')
  const scan = await scanVault(root)
  for (const [path, kind] of [[big, 'oversized'], [invalid, 'invalid-metadata'], [offline, 'unavailable']]) {
    assert.ok(scan.snapshot.diagnostics.some(item => item.path === path && item.kind === kind && item.reason))
  }
  assert.ok(scan.snapshot.diagnostics.every(item => !item.path.startsWith('/') && !item.path.includes('.icloud') && !item.path.includes('passwords')))
  assert.equal(scan.snapshot.unavailable, 3)
  assert.equal(scan.snapshot.machineNotes.find(note => note.path === invalid).body, '# Still readable')
  assert.ok(scan.notes.has(invalid) && !scan.notes.has(big) && !scan.notes.has(offline))
  await assert.rejects(knownNoteUri(scan.root, big))
  await put(root, big, 'x'.repeat(512 * 1024))
  await put(root, invalid, '---\nproject: Notebook\nkind: task\nstatus: Next\n---\n# Fixed')
  await rename(join(root, '01 Machine/.Offline.base.icloud'), join(root, offline))
  const retry = await scanVault(root)
  assert.equal(retry.snapshot.unavailable, 0)
  assert.ok(retry.notes.has(big) && retry.notes.has(offline))
  assert.ok(retry.snapshot.tasks.some(task => task.path === invalid))
})

test('same-name vaults stay isolated; refresh detects same-size edits, deletion and a replaced directory', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'talisman-inventory-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const first = join(parent, 'first', 'Vault')
  const second = join(parent, 'second', 'Vault')
  for (const [root, title] of [[first, 'A'], [second, 'B']]) {
    await put(root, humanPath, `# ${title}`)
    await put(root, '01 Machine/X.md')
  }
  const one = await scanVault(first)
  const two = await scanVault(second)
  assert.equal(one.snapshot.vaultName, two.snapshot.vaultName)
  assert.notEqual(one.snapshot.vaultId, two.snapshot.vaultId)
  assert.equal(one.snapshot.humanNotes[0].title, 'A')
  assert.equal(two.snapshot.humanNotes[0].title, 'B')
  await put(second, humanPath, '# C')
  await rm(join(second, '01 Machine/X.md'))
  const changed = await scanVault(second)
  assert.equal(changed.snapshot.humanNotes[0].title, 'C')
  assert.ok(!changed.notes.has('01 Machine/X.md'))
  await rm(dirname(join(second, humanPath)), { recursive: true })
  await symlink(dirname(join(first, humanPath)), dirname(join(second, humanPath)))
  await assert.rejects(knownNoteUri(changed.root, humanPath))
  assert.ok(!(await scanVault(second)).notes.has(humanPath))
})

test('explicit unresolved references report only their source and clear when a target appears', async t => {
  const root = await createVault()
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = '01 Machine/Daily/Links.md'
  const target = '00 Human/Missing target.md'
  await put(root, source, [
    `[[${taskPath.slice(0, -3)}|Literal hash]]`, `[[${humanPath}#Section]]`, `[[${target}]]`,
    '`[[00 Human/Code example]]`', '%%[[01 Machine/Comment]]%%', '![[00 Human/Cover.png]]',
  ].join('\n'))
  const scan = await scanVault(root)
  const issues = scan.snapshot.diagnostics.filter(item => item.path === source)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].kind, 'unresolved')
  assert.match(issues[0].reason, /^1 explicit/)
  assert.ok(!issues[0].reason.includes(target))
  await put(root, target)
  assert.ok(!(await scanVault(root)).snapshot.diagnostics.some(item => item.path === source))
})
