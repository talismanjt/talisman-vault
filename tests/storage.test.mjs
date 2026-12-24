import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { crc32 } from 'node:zlib'
import { createBackup, recoverBackup, storageReport } from '../dist/main/electron/storage.js'

const run = promisify(execFile)

function storedZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const { name, data = '', mode = 0o100644 } of entries) {
    const nameBytes = Buffer.from(name)
    const body = Buffer.from(data)
    const crc = crc32(body)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(body.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    locals.push(local, nameBytes, body)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE((3 << 8) | 20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(body.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE((mode << 16) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBytes)
    offset += 30 + nameBytes.length + body.length
  }
  const directory = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(directory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, eocd])
}

const archiveName = 'Talisman-Vault-2026-12-23T00-00-00-000Z-00000000-0000-4000-8000-000000000000.zip'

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

test('recovers a verified backup into a new folder without changing the vault or archive', async t => {
  const { root, destination, sandbox, put } = await fixture(t)
  const contents = {
    '00 Human/Notes/café.md': '# Written in Human',
    '00 Human/Notes/Files/figure.PNG': Buffer.from([0, 1, 2, 3, 255]),
    '01 Machine/Plan.md': '# Working plan',
    '01 Machine/Empty.md': '',
    '01 Machine/Planner/Archive/Human/card-revision.md.txt': '---\naliases: [Sketch the trail]\n---\nOriginal draft.',
  }
  for (const [path, content] of Object.entries(contents)) await put(path, content)
  const backup = await createBackup(root, destination)
  const archive = await readFile(backup.path)
  const recoveryDestination = join(sandbox, 'Recovered copies')
  await mkdir(recoveryDestination)

  const result = await recoverBackup(root, backup, recoveryDestination)
  assert.equal(dirname(result.path), recoveryDestination)
  assert.equal(result.archive, backup.path)
  assert.equal(result.files, Object.keys(contents).length)
  assert.equal(result.markdown, 3)
  assert.deepEqual(result.contents, backup.contents)
  assert.ok(Number.isFinite(Date.parse(result.recoveredAt)))
  assert.deepEqual(await readdir(recoveryDestination), [basename(result.path)])
  for (const [path, content] of Object.entries(contents)) {
    assert.deepEqual(await readFile(join(result.path, path)), Buffer.from(content))
    assert.deepEqual(await readFile(join(root, path)), Buffer.from(content))
  }
  assert.deepEqual(await readFile(backup.path), archive)

  const second = await recoverBackup(root, backup, recoveryDestination)
  assert.notEqual(second.path, result.path)
  assert.equal((await readdir(recoveryDestination)).length, 2)
})

test('recovery refuses the vault, its descendants and symlink aliases', async t => {
  const { root, destination, sandbox } = await fixture(t)
  const backup = await createBackup(root, destination)
  const alias = join(sandbox, 'alias into vault')
  await symlink(join(root, '00 Human'), alias)
  for (const candidate of [root, join(root, '00 Human'), alias]) {
    await assert.rejects(recoverBackup(root, backup, candidate), /outside the connected vault/)
  }
})

test('recovery refuses an unavailable archive, a changed record and a tampered ZIP', async t => {
  const { root, destination, sandbox, put } = await fixture(t)
  await put('00 Human/Note.md')
  const backup = await createBackup(root, destination)
  const recoveryDestination = join(sandbox, 'Recovered')
  await mkdir(recoveryDestination)
  await assert.rejects(recoverBackup(root, { ...backup, bytes: backup.bytes + 1 }, recoveryDestination), /changed or is unavailable/)

  const unsigned = join(sandbox, 'Backup copy.zip')
  await rename(backup.path, unsigned)
  await assert.rejects(recoverBackup(root, { ...backup, path: unsigned }, recoveryDestination), /not available/)

  const tamperedFolder = join(sandbox, 'Tampered')
  await mkdir(tamperedFolder)
  const tampered = join(tamperedFolder, basename(backup.path))
  const bytes = await readFile(unsigned)
  bytes[Math.floor(bytes.length / 2)] ^= 0xff
  await writeFile(tampered, bytes)
  await assert.rejects(recoverBackup(root, { ...backup, path: tampered }, recoveryDestination), /not a complete|Recovery failed/)
  assert.deepEqual(await readdir(recoveryDestination), [])
})

test('recovery refuses symlinked and traversing archive entries without publishing a folder', async t => {
  const { root, destination, sandbox } = await fixture(t)
  await createBackup(root, destination)
  const recoveryDestination = join(sandbox, 'Recovered')
  await mkdir(recoveryDestination)
  const sides = [{ name: '00 Human/', mode: 0o040755 }, { name: '01 Machine/', mode: 0o040755 }]
  const cases = [
    [...sides, { name: '00 Human/link.md', data: 'target', mode: 0o120755 }],
    [...sides, { name: '../Outside.md', data: 'escape' }],
    [...sides, { name: '00 Human/Note.md', data: 'first' }, { name: '00 human/note.md', data: 'second' }],
  ]
  for (const entries of cases) {
    const folder = await mkdtemp(join(sandbox, 'archive-'))
    const path = join(folder, archiveName)
    const zip = storedZip(entries)
    await writeFile(path, zip)
    await assert.rejects(recoverBackup(root, { path, bytes: zip.length, createdAt: new Date().toISOString() }, recoveryDestination),
      /not a complete|Recovery failed/)
    assert.deepEqual(await readdir(recoveryDestination), [])
  }
})
