import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cleanPreviousBundles, installBundle, installTarget, packagedApp, runningBundle, swapBundle } from '../dist/main/electron/updates.js'
import { newerVersion } from '../dist/main/shared/version.js'

const bundle = 'Talisman Vault.app'
const uuid = '00000000-0000-4000-8000-000000000000'

async function folder(t) {
  const path = await mkdtemp(join(tmpdir(), 'talisman-update-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}

test('the running bundle is resolved only from a real app path', () => {
  assert.equal(runningBundle('/Users/x/Applications/Talisman Vault.app/Contents/MacOS/Talisman Vault'),
    '/Users/x/Applications/Talisman Vault.app')
  assert.equal(runningBundle('/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), undefined)
  assert.match(installTarget(), /Applications\/Talisman Vault\.app$/)
  assert.equal(installTarget('/Users/x/Applications/Talisman Vault.app'), '/Users/x/Applications/Talisman Vault.app')
})

test('package lookup finds only the requested version and architecture directory', async t => {
  const repo = await folder(t)
  const app = join(repo, 'release', 'v1.2.3', 'Talisman Vault-darwin-arm64', bundle)
  await mkdir(app, { recursive: true })
  assert.equal(await packagedApp(repo, '1.2.3', 'arm64'), app)
  assert.equal(await packagedApp(repo, '1.2.4', 'arm64'), null)
  assert.equal(await packagedApp(repo, '1.2.3', 'x64'), null)
  await assert.rejects(packagedApp(repo, 'not-a-version', 'arm64'), /not valid/)
})

const expected = { version: '1.2.3', commit: 'a'.repeat(40) }
const info = {
  CFBundleIdentifier: 'com.talismantimpac.talisman-vault',
  CFBundleName: 'Talisman Vault',
  CFBundleShortVersionString: expected.version,
}
const manifest = {
  name: 'talisman-vault', productName: 'Talisman Vault', version: expected.version,
  sourceDirty: false, sourceCommit: expected.commit,
}

async function stagedUpdate(t, overrides = {}) {
  const root = await folder(t)
  const next = join(root, 'release', bundle)
  const target = join(root, 'Applications', bundle)
  await mkdir(target, { recursive: true })
  await writeFile(join(target, 'version.txt'), 'installed')
  let staged
  const io = {
    async copy(source, path) {
      assert.equal(source, next)
      assert.ok(path.startsWith(join(root, 'Applications', `.${bundle}.new-`)))
      staged = path
      await mkdir(path)
      await writeFile(join(path, 'version.txt'), 'update')
    },
    async verifySignature(path) {
      assert.equal(path, staged)
    },
    async readPlist(path) {
      assert.equal(path, join(staged, 'Contents', 'Info.plist'))
      return JSON.stringify(info)
    },
    async readManifest(path) {
      assert.equal(path, join(staged, 'Contents', 'Resources', 'app.asar', 'package.json'))
      return JSON.stringify(manifest)
    },
    ...overrides,
  }
  return { root, target, install: (build = expected) => installBundle(next, target, build, io) }
}

test('a matching clean staged build is installed with a rollback copy', async t => {
  const { target, install } = await stagedUpdate(t)
  const previous = await install()
  assert.equal(await readFile(join(target, 'version.txt'), 'utf8'), 'update')
  assert.equal(await readFile(join(previous, 'version.txt'), 'utf8'), 'installed')
})

const plistWith = fields => ({ readPlist: async () => JSON.stringify({ ...info, ...fields }) })
const packageWith = fields => ({ readManifest: async () => JSON.stringify({ ...manifest, ...fields }) })
for (const [problem, overrides, reason, build] of [
  ['invalid signature', { verifySignature: async () => { throw new Error('bad signature') } }, /bad signature/],
  ['wrong bundle identifier', plistWith({ CFBundleIdentifier: 'other.app' }), /identify/],
  ['wrong bundle name', plistWith({ CFBundleName: 'Other' }), /identify/],
  ['wrong package name', packageWith({ name: 'other' }), /identify/],
  ['wrong product name', packageWith({ productName: 'Other' }), /identify/],
  ['wrong bundle version', plistWith({ CFBundleShortVersionString: '1.2.2' }), /expected version/],
  ['wrong package version', packageWith({ version: '1.2.2' }), /expected version/],
  ['dirty checkout', packageWith({ sourceDirty: true }), /clean source/],
  ['missing clean flag', packageWith({ sourceDirty: undefined }), /clean source/],
  ['non-boolean clean flag', packageWith({ sourceDirty: 'false' }), /clean source/],
  ['missing commit', packageWith({ sourceCommit: undefined }), /clean source/],
  ['other commit', packageWith({ sourceCommit: 'b'.repeat(40) }), /clean source/],
  ['abbreviated commit', packageWith({ sourceCommit: expected.commit.slice(0, 7) }), /clean source/],
  ['invalid expected commit', packageWith({ sourceCommit: '' }), /invalid/, { ...expected, commit: '' }],
  ['missing plist', { readPlist: async () => { throw new Error('missing') } }, /metadata/],
  ['missing manifest', { readManifest: async () => { throw new Error('missing') } }, /metadata/],
  ['malformed manifest', { readManifest: async () => '{' }, /metadata/],
  ['null manifest', { readManifest: async () => 'null' }, /metadata/],
]) {
  test(`install rejects ${problem}, preserves the target and removes staging`, async t => {
    const { root, target, install } = await stagedUpdate(t, overrides)
    await assert.rejects(install(build), reason)
    assert.equal(await readFile(join(target, 'version.txt'), 'utf8'), 'installed')
    assert.deepEqual(await readdir(join(root, 'Applications')), [bundle])
  })
}

test('a staged bundle replaces the installed app and keeps the previous one', async t => {
  const root = await folder(t)
  const target = join(root, 'Applications', bundle)
  const first = join(root, 'first')
  await mkdir(first, { recursive: true })
  await writeFile(join(first, 'version.txt'), 'first')
  assert.equal(await swapBundle(first, target), undefined)
  assert.equal(await readFile(join(target, 'version.txt'), 'utf8'), 'first')

  const second = join(root, 'second')
  await mkdir(second, { recursive: true })
  await writeFile(join(second, 'version.txt'), 'second')
  const previous = await swapBundle(second, target)
  assert.ok(previous)
  assert.equal(await readFile(join(target, 'version.txt'), 'utf8'), 'second')
  assert.equal(await readFile(join(previous, 'version.txt'), 'utf8'), 'first')
})

test('a failed move restores the installed app', async t => {
  const root = await folder(t)
  const target = join(root, 'Applications', bundle)
  await mkdir(target, { recursive: true })
  await writeFile(join(target, 'version.txt'), 'installed')
  await assert.rejects(swapBundle(join(root, 'missing'), target))
  assert.equal(await readFile(join(target, 'version.txt'), 'utf8'), 'installed')
})

test('previous bundles are cleaned only while the installed app exists', async t => {
  const root = await folder(t)
  const target = join(root, 'Applications', bundle)
  await mkdir(target, { recursive: true })
  const old = join(root, 'Applications', `.${bundle}.old-${uuid}`)
  const staged = join(root, 'Applications', `.${bundle}.new-${uuid}`)
  const other = join(root, 'Applications', 'notes.txt')
  await mkdir(old, { recursive: true })
  await mkdir(staged, { recursive: true })
  await writeFile(other, 'keep')
  await cleanPreviousBundles(target)
  assert.deepEqual((await readdir(join(root, 'Applications'))).sort(), [`.${bundle}.new-${uuid}`, bundle, 'notes.txt'])

  await mkdir(old, { recursive: true })
  await rm(target, { recursive: true })
  await cleanPreviousBundles(target)
  assert.ok((await readdir(join(root, 'Applications'))).includes(`.${bundle}.old-${uuid}`))
})

test('version comparison handles numeric order and prereleases', () => {
  assert.equal(newerVersion('2.3.0', '2.2.0'), true)
  assert.equal(newerVersion('2.2.0', '2.2.0'), false)
  assert.equal(newerVersion('2.10.0', '2.9.0'), true)
  assert.equal(newerVersion('3.0.0-rc.1', '3.0.0'), false)
  assert.equal(newerVersion('3.0.0', '3.0.0-rc.1'), true)
  assert.equal(newerVersion('v2.3.0', '2.3.0'), false)
})
