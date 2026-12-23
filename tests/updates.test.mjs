import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cleanPreviousBundles, installTarget, packagedApp, runningBundle, swapBundle } from '../dist/main/electron/updates.js'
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

test('only the exact packaged version is installed', async t => {
  const repo = await folder(t)
  const app = join(repo, 'release', 'v1.2.3', 'Talisman Vault-darwin-arm64', bundle)
  await mkdir(app, { recursive: true })
  assert.equal(await packagedApp(repo, '1.2.3', 'arm64'), app)
  assert.equal(await packagedApp(repo, '1.2.4', 'arm64'), null)
  assert.equal(await packagedApp(repo, '1.2.3', 'x64'), null)
  await assert.rejects(packagedApp(repo, 'not-a-version', 'arm64'), /not valid/)
})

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
