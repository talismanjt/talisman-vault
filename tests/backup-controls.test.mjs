import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// Real settings IPC with disposable profiles, no Electron, timers, actual archives or Finder.
const stub = `data:text/javascript,${encodeURIComponent(`
  export const app = { on() {} }, BrowserWindow = {}, ipcMain = {}, dialog = {}, Notification = {}, shell = {}
  export const storageReport = () => {}, storage = {}
  export const createBackup = (...args) => storage.create(...args)
  export const recoverBackup = (...args) => storage.recover(...args)
`)}`
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'electron' || specifier === './storage.js'
      ? { url: stub, shortCircuit: true } : next(specifier, context)
  },
})
const { app, BrowserWindow, ipcMain, dialog, shell, storage } = await import(stub)
const { registerSettings } = await import('../dist/main/electron/settings.js')
hooks.deregister()

const hash = path => createHash('sha256').update(path).digest('hex')
async function fixture(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'backup-controls-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'utility-settings.json')
  const root = join(dir, 'A', 'Vault')
  const other = join(dir, 'B', 'Vault')
  for (const vault of [root, other]) {
    for (const side of ['00 Human', '01 Machine']) await mkdir(join(vault, side), { recursive: true })
  }
  const folder = join(dir, 'Chosen')
  const alternate = join(dir, 'Other')
  await mkdir(folder)
  await mkdir(alternate)
  const current = { root, folder, open: true, now: Date.now() }
  t.mock.method(Date, 'now', () => current.now)
  const handlers = new Map()
  const timers = new Map()
  const window = { isDestroyed: () => false, webContents: { send: t.mock.fn() } }
  BrowserWindow.getAllWindows = () => current.open ? [window] : []
  app.getPath = () => dir
  ipcMain.handle = (channel, callback) => handlers.set(channel, callback)
  dialog.showOpenDialog = async () => ({ canceled: !current.folder, filePaths: [current.folder] })
  dialog.showMessageBox = t.mock.fn(async () => ({ response: 1 }))
  shell.showItemInFolder = t.mock.fn()
  storage.create = t.mock.fn(async (root, destination) => {
    assert.ok([folder, alternate].includes(destination))
    const createdAt = new Date(++current.now).toISOString()
    const path = join(destination, `Talisman-Vault-${createdAt.replace(/[:.]/g, '-')}-${randomUUID()}.zip`)
    await writeFile(path, 'stub', { flag: 'wx' })
    const contents = ['00 Human', '01 Machine'].map(name => ({ name, files: 1, markdown: 1, bytes: 5 }))
    return { path, bytes: 4, createdAt, contents, excludedEntries: 1 }
  })
  storage.recover = t.mock.fn(async (_root, record, folder) => ({ archive: record.path, path: folder }))
  function register() {
    const capture = key => callback => {
      if (!timers.has(key)) timers.set(key, callback)
      return { unref() {} }
    }
    timers.clear()
    const timeout = t.mock.method(globalThis, 'setTimeout', capture('launch'))
    const interval = t.mock.method(globalThis, 'setInterval', capture('hourly'))
    try { registerSettings(() => window, () => current.root) } finally { timeout.mock.restore(); interval.mock.restore() }
  }
  register()
  const invoke = (name, value) => handlers.get(`settings:${name}`)({}, value)
  const vaultId = hash(root)
  const reference = backup => ({ vaultId, createdAt: backup.createdAt })
  return {
    root, other, folder, alternate, current, invoke, register, path, vaultId, reference,
    manual: () => invoke('backup', vaultId), status: () => invoke('backup-status'),
    set: (backup, frequency = 'daily') => invoke('set-backup-schedule', { ...reference(backup), frequency }),
    tick: (key = 'hourly') => timers.get(key)(),
  }
}

test('manual backup, offline preview and historic reveal/recovery stay bound to the selected vault', async t => {
  const f = await fixture(t)
  assert.equal((await f.status()).frequency, 'off')
  f.current.folder = undefined
  assert.equal(await f.manual(), null)
  f.current.folder = f.folder
  const first = await f.manual()
  const latest = await f.manual()
  assert.equal(dialog.showMessageBox.mock.callCount(), 0)
  assert.deepEqual((await f.status()).history, [latest, first])
  f.current.root = undefined
  assert.deepEqual(await f.invoke('last-backup'), latest)
  f.current.root = f.other
  assert.deepEqual((await f.status()).history, [])
  await assert.rejects(f.manual(), /vault or backup folder changed/)
  await assert.rejects(f.invoke('reveal-backup', f.reference(first)))
  f.current.root = f.root
  await assert.rejects(f.invoke('reveal-backup', first.path))
  await f.invoke('reveal-backup', f.reference(first))
  assert.deepEqual(shell.showItemInFolder.mock.calls[0].arguments, [first.path])
  f.current.folder = f.alternate
  const recovery = await f.invoke('recover-backup', f.reference(first))
  assert.deepEqual(recovery, { archive: first.path, path: f.alternate })
  await rename(first.path, `${first.path}.old`)
  await symlink(`${first.path}.old`, first.path)
  await assert.rejects(f.invoke('reveal-backup', f.reference(first)), /unavailable/)
  await assert.rejects(f.invoke('recover-backup', f.reference(first)), /unavailable/)
  assert.equal(storage.recover.mock.callCount(), 1)
})

test('older unbound metadata remains previewable, but cannot enable scheduling', async t => {
  const f = await fixture(t)
  const legacy = await storage.create(f.root, f.folder)
  await writeFile(f.path, JSON.stringify({ lastBackup: legacy }))
  assert.equal((await f.status()).legacy, true)
  assert.deepEqual(await f.invoke('last-backup'), legacy)
  await assert.rejects(f.set(legacy))
  assert.equal(dialog.showMessageBox.mock.callCount(), 0)
})

test('opt-in must confirm exact destination; only an open app with the correct vault catches up once', async t => {
  const f = await fixture(t)
  const first = await f.manual()
  await assert.rejects(f.set(first, 'hourly'))
  await assert.rejects(f.set({ ...first, createdAt: 'other' }))
  assert.equal(dialog.showMessageBox.mock.callCount(), 0)
  dialog.showMessageBox.mock.mockImplementationOnce(async () => ({ response: 0 }))
  assert.equal(await f.set(first), null)
  assert.equal((await f.status()).frequency, 'off')
  const enabled = await f.set(first, 'weekly')
  assert.equal(enabled.frequency, 'weekly')
  const prompt = dialog.showMessageBox.mock.calls[1].arguments[1]
  assert.equal(prompt.defaultId, 0)
  assert.ok(prompt.detail.includes(f.folder) && prompt.detail.includes(f.root) && prompt.detail.includes('unencrypted'))
  assert.equal(Date.parse(enabled.nextAt) - f.current.now, 7 * 86_400_000)
  await f.tick()
  f.current.now += 20 * 86_400_000
  f.current.open = false
  await f.tick()
  f.current.open = true
  f.current.root = f.other
  await f.tick()
  assert.equal(storage.create.mock.callCount(), 1)
  f.current.root = f.root
  f.register()
  await Promise.all([f.tick('launch'), f.tick()])
  await f.tick()
  assert.equal(storage.create.mock.callCount(), 2)
  assert.deepEqual(storage.create.mock.calls[1].arguments, [f.root, f.folder])
  assert.equal((await f.status()).frequency, 'weekly')
  f.current.folder = f.alternate
  await f.manual()
  assert.equal((await f.status()).frequency, 'off')
  assert.equal((await f.status()).destination, f.alternate)
})

test('Off works without the drive; destination and vault replacements fail closed', async t => {
  const f = await fixture(t)
  const first = await f.manual()
  await f.set(first)
  await rename(f.folder, `${f.folder}.old`)
  assert.equal((await f.set(first, 'off')).frequency, 'off')
  assert.deepEqual(await f.invoke('last-backup'), first)
  await rename(`${f.folder}.old`, f.folder)
  await f.set(first)
  await rename(f.folder, `${f.folder}.old`)
  await mkdir(f.folder)
  f.current.now += 86_400_000
  await f.tick()
  assert.equal((await f.status()).frequency, 'off')
  assert.ok((await f.status()).failedAt)
  const next = await f.manual()
  await f.set(next)
  await rename(f.root, `${f.root}.old`)
  await rename(f.other, f.root)
  f.current.now += 86_400_000
  await f.tick()
  assert.equal(storage.create.mock.callCount(), 2)
  assert.equal((await f.status()).frequency, 'off')
})

test('reject unsafe picks, stale native confirmations and redirected settings', async t => {
  const f = await fixture(t)
  f.current.folder = join(f.root, '00 Human')
  await assert.rejects(f.manual(), /outside Obsidian/)
  f.current.folder = f.folder
  const first = await f.manual()
  dialog.showMessageBox.mock.mockImplementationOnce(async () => {
    f.current.root = f.other
    return { response: 1 }
  })
  await assert.rejects(f.set(first))
  f.current.root = f.root
  assert.equal((await f.status()).frequency, 'off')
  await f.set(first)
  const settings = JSON.parse(await readFile(f.path, 'utf8'))
  settings.backups[f.vaultId].history[0].record.path = first.path.replace(f.folder, f.alternate)
  await writeFile(f.path, JSON.stringify(settings))
  f.current.now += 86_400_000
  await f.tick()
  assert.equal(storage.create.mock.callCount(), 1)
  assert.equal((await f.status()).frequency, 'off')
})

test('history retention limits metadata, never the ZIP files', async t => {
  const f = await fixture(t)
  const { retention } = await f.status()
  const first = await f.manual()
  for (let i = 0; i < retention; i++) await f.manual()
  assert.equal((await f.status()).history.length, retention)
  assert.equal((await readdir(f.folder)).length, retention + 1)
  await assert.rejects(f.invoke('reveal-backup', f.reference(first)))
})

test('an interrupted or failed copy stays disarmed on restart and preserves the previous record', async t => {
  const f = await fixture(t)
  const first = await f.manual()
  await f.set(first)
  f.current.now += 86_400_000
  let savedDuringCopy
  storage.create.mock.mockImplementationOnce(async () => {
    savedDuringCopy = await f.status()
    throw new Error('Simulated disk full')
  })
  await f.tick()
  assert.equal(savedDuringCopy.frequency, 'off')
  assert.ok(savedDuringCopy.failedAt)
  f.register()
  await f.tick('launch')
  assert.equal(storage.create.mock.callCount(), 2)
  assert.deepEqual((await f.status()).history, [first])
  assert.equal((await f.status()).frequency, 'off')
})
