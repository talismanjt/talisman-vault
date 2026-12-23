import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { createBackup, storageReport } from '../dist/main/electron/storage.js'

const run = promisify(execFile)

async function fixture(t) {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'talisman-storage-test-')))
  t.after(() => rm(sandbox, { recursive: true, force: true }))
  const root = join(sandbox, 'Local vault')
  const destination = join(sandbox, 'Local vault backup folder')
  await Promise.all(['00 Human', '01 Machine'].map(side => mkdir(join(root, side), { recursive: true })))
  await mkdir(destination)
  const put = async (path, content = 'synthetic test content') => {
    const target = join(root, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
    return target
  }
  return { root, destination, sandbox, put }
}

test('reports the complete logical footprint but archives only eligible Human and Machine files', async t => {
  const { root, destination, sandbox, put } = await fixture(t)
  const contents = {
    '00 Human/Notes/[Week 1] — café.MD': '# Written in Human',
    '00 Human/Notes/Files/figure.PNG': Buffer.from([0, 1, 2, 3, 255]),
    '01 Machine/Plan.markdown': '# Working plan',
    '01 Machine/Workspace.canvas': '{}',
    '01 Machine/Empty.md': '',
    '01 Machine/Templates/Task.md': '# Template',
  }
  for (const [path, content] of Object.entries(contents)) await put(path, content)
  const notArchived = [
    'Root.md', '.obsidian/Settings.md', '00 Human/.env.md', '00 Human/.hidden/Inside.md',
    '00 Human/6 - Private/Personal.pdf', '00 Human/RecoveryCodes.txt',
    '01 Machine/API_KEYS.md', '01 Machine/OAuth credentials.txt', '01 Machine/ssh/id_rsa.txt',
    '01 Machine/graphify-out/Report.md', '01 Machine/GRAPH_REPORT.md', '01 Machine/node_modules/a/README.md',
    '01 Machine/__pycache__/README.md', '01 Machine/Archive.zip', '01 Machine/config.yaml', '01 Machine/server.ts',
    '00 Human/control\nname.md',
  ]
  const excludedContent = 'synthetic test content'
  for (const path of notArchived) await put(path, excludedContent)
  const outside = join(sandbox, 'outside.md')
  const aliasedContent = 'must not become backup data'
  await writeFile(outside, aliasedContent)
  await symlink(outside, join(root, '00 Human/Outside.md'))
  await symlink(sandbox, join(root, '01 Machine/Outside'))
  await link(outside, join(root, '01 Machine/Hardlinked.md'))

  const report = await storageReport(root)
  const groupFor = (name, eligibleCount, eligibleMarkdown) => {
    const others = notArchived.filter(path => path.startsWith(`${name}/`))
    return {
      name,
      bytes: Object.entries(contents).filter(([path]) => path.startsWith(`${name}/`))
        .reduce((bytes, [, content]) => bytes + Buffer.byteLength(content), others.length * Buffer.byteLength(excludedContent)),
      files: eligibleCount + others.length,
      markdown: eligibleMarkdown + others.filter(path => path.endsWith('.md')).length,
    }
  }
  const machine = groupFor('01 Machine', 4, 3)
  machine.files++
  machine.markdown++
  machine.bytes += Buffer.byteLength(aliasedContent)
  assert.deepEqual(report.groups, [
    groupFor('00 Human', 2, 1), machine,
    { name: '.obsidian', bytes: Buffer.byteLength(excludedContent), files: 1, markdown: 1 },
    { name: 'Other', bytes: Buffer.byteLength(excludedContent), files: 1, markdown: 1 },
  ])
  assert.equal(report.bytes, report.groups.reduce((sum, group) => sum + group.bytes, 0))
  assert.equal(report.files, Object.keys(contents).length + notArchived.length + 1)
  assert.equal(report.markdown, 4 + notArchived.filter(path => path.endsWith('.md')).length + 1)
  assert.equal(report.skipped, 2)
  assert.ok(report.freeBytes === null || report.freeBytes >= 0)
  assert.ok(Number.isFinite(Date.parse(report.scannedAt)))

  const backup = await createBackup(root, destination)
  const info = await lstat(backup.path)
  assert.equal(dirname(backup.path), destination)
  assert.ok(backup.bytes > 0)
  assert.equal(backup.bytes, info.size)
  assert.equal(info.mode & 0o777, 0o600)
  assert.ok(Number.isFinite(Date.parse(backup.createdAt)))
  assert.equal(backup.excludedEntries, notArchived.length - 2 + 3)
  assert.deepEqual(backup.contents, ['00 Human', '01 Machine'].map(name => {
    const included = Object.entries(contents).filter(([path]) => path.startsWith(`${name}/`))
    return {
      name,
      files: included.length,
      markdown: included.filter(([path]) => /\.m(?:d|arkdown)$/i.test(path)).length,
      bytes: included.reduce((total, [, content]) => total + Buffer.byteLength(content), 0),
    }
  }))
  await run('/usr/bin/unzip', ['-tqq', backup.path])
  const listing = (await run('/usr/bin/bsdtar', ['-tf', backup.path])).stdout.trim().split('\n')
  assert.deepEqual(listing.filter(path => !path.endsWith('/')).map(path => path.normalize('NFC')).sort(),
    Object.keys(contents).sort())
  const restore = join(sandbox, 'restore')
  await mkdir(restore)
  await run('/usr/bin/bsdtar', ['-xf', backup.path, '-C', restore])
  for (const [path, content] of Object.entries(contents)) {
    assert.deepEqual(await readFile(join(restore, path)), Buffer.from(content))
    assert.deepEqual(await readFile(join(root, path)), Buffer.from(content))
  }
  assert.deepEqual(await readdir(destination), [backup.path.slice(destination.length + 1)])
})

test('rejects the vault, its descendants and symlink aliases into (or selected from inside) the vault', async t => {
  const { root, destination, sandbox } = await fixture(t)
  const nested = join(root, '00 Human')
  const aliasIn = join(sandbox, 'alias in')
  const aliasOut = join(nested, 'alias out')
  await symlink(nested, aliasIn)
  await symlink(destination, aliasOut)
  for (const candidate of [root, nested, aliasIn, aliasOut]) {
    await assert.rejects(createBackup(root, candidate), /outside the connected vault/)
  }
  const caseAlias = join(sandbox, 'LOCAL VAULT', '00 Human')
  if (await realpath(caseAlias).catch(() => null)) {
    await assert.rejects(createBackup(root, caseAlias), /outside the connected vault/)
  }
  assert.deepEqual(await readdir(destination), [])
})

test('empty sides produce a verified ZIP; repeated backups do not replace one another', async t => {
  const { root, destination } = await fixture(t)
  const archives = await Promise.all([createBackup(root, destination), createBackup(root, destination)])
  assert.notEqual(archives[0].path, archives[1].path)
  for (const archive of archives) {
    const listing = (await run('/usr/bin/bsdtar', ['-tf', archive.path])).stdout.trim().split('\n')
    assert.deepEqual(listing.sort(), ['00 Human/', '01 Machine/'])
  }
  assert.equal((await readdir(destination)).length, 2)
})

test('missing side or incomplete read fails without publishing or replacing a prior ZIP', async t => {
  const { root, destination, put } = await fixture(t)
  const file = await put('00 Human/Readable.md')
  const prior = await createBackup(root, destination)
  const previousContents = await readFile(prior.path)
  const previousNames = await readdir(destination)
  if (process.getuid?.() !== 0) {
    await chmod(file, 0o000)
    try {
      await assert.rejects(createBackup(root, destination), /No new ZIP was published/)
      assert.deepEqual(await readdir(destination), previousNames)
    } finally {
      await chmod(file, 0o600)
    }
  }
  await rm(join(root, '01 Machine'), { recursive: true })
  await assert.rejects(createBackup(root, destination), /No new ZIP was published/)
  assert.deepEqual(await readdir(destination), previousNames)
  assert.deepEqual(await readFile(prior.path), previousContents)
})
