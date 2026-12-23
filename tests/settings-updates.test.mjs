import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// Exercise the real settings IPC handlers without starting Electron, Git or a browser.
const stub = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => '1.0.0', on() {} }
  export const BrowserWindow = { getAllWindows: () => [] }
  export const ipcMain = {}
  export const dialog = {}, Notification = {}, shell = {}
`)}`
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'electron' ? { url: stub, shortCircuit: true } : next(specifier, context)
  },
})
const { app, ipcMain } = await import(stub)
const { registerSettings } = await import('../dist/main/electron/settings.js')
hooks.deregister()

const release = { version: 'v2.1.0', url: 'https://github.com/talismanjt/talisman-vault/releases/tag/v2.1.0' }
const success = () => Response.json({ tag_name: release.version, html_url: release.url, draft: false, prerelease: false })

async function fixture(t, settings) {
  const dir = await mkdtemp(join(tmpdir(), 'talisman-public-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'utility-settings.json')
  if (settings) await writeFile(path, JSON.stringify(settings))
  const handlers = new Map()
  app.getPath = () => dir
  ipcMain.handle = (channel, callback) => handlers.set(channel, callback)
  const fetch = t.mock.method(globalThis, 'fetch', async () => success())
  const timers = {}
  const capture = key => callback => { timers[key] = callback; return { unref() {} } }
  const timeout = t.mock.method(globalThis, 'setTimeout', capture('launch'))
  const interval = t.mock.method(globalThis, 'setInterval', capture('hourly'))
  try {
    registerSettings(() => ({}), () => { throw new Error('Checking a release must not inspect the vault.') })
  } finally {
    timeout.mock.restore()
    interval.mock.restore()
  }
  return {
    ...timers, fetch,
    saved: async () => JSON.parse(await readFile(path, 'utf8')),
    invoke: (name, value) => handlers.get(`settings:${name}`)({}, value),
  }
}

test('disconnected launch checks by default, coalesces a manual check, and remembers success without syncing', async t => {
  const { invoke, launch, hourly, fetch, saved } = await fixture(t)
  assert.equal(await invoke('auto-update'), 'check')
  const checking = launch()
  assert.deepEqual(await invoke('release'), release)
  await checking
  await hourly()
  assert.equal(fetch.mock.callCount(), 1)
  const info = await invoke('app-info')
  assert.deepEqual(info.lastRelease, release)
  assert.equal(info.lastUpdateCheck, (await saved()).lastUpdateCheck)
  assert.ok(info.lastUpdateCheck > 0)
  assert.equal(await invoke('repository'), null)
})

test('Off survives manual checks without a checkout; enabling checks immediately, then retries a failure', async t => {
  const { invoke, launch, hourly, fetch, saved } = await fixture(t, { autoUpdate: 'off' })
  await launch()
  await hourly()
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(await invoke('release'), release)
  assert.equal((await saved()).autoUpdate, 'off')
  const previous = (await saved()).lastUpdateCheck
  fetch.mock.mockImplementationOnce(async () => { throw new Error('offline') })
  assert.equal(await invoke('set-auto-update', 'check'), 'check')
  await assert.rejects(invoke('release'), /Check your connection/)
  assert.equal((await saved()).lastUpdateCheck, previous)
  await hourly()
  assert.equal(fetch.mock.callCount(), 3)
  assert.equal((await saved()).checkPending, false)
  await assert.rejects(invoke('set-auto-update', 'install'), /Unknown update preference/)
})

test('Off requested during a scheduled check is not dropped or overwritten', async t => {
  const { invoke, launch, hourly, fetch, saved } = await fixture(t, { autoUpdate: 'install', repository: '/missing' })
  const checking = launch()
  assert.equal(await invoke('set-auto-update', 'off'), 'off')
  await checking
  await hourly()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal((await saved()).autoUpdate, 'off')
  assert.deepEqual((await saved()).lastRelease, release)
})
