import { app, BrowserWindow, dialog, shell } from 'electron'
import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, sep } from 'node:path'
import type { BackupFrequency, BackupResult, BackupStatus } from '../shared/contracts.js'
import { createBackup, recoverBackup } from './storage.js'

const retention = 10
const day = 86_400_000
const periods = { daily: day, weekly: 7 * day }
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const changed = () => new Error('The vault or backup folder changed. Select the vault and use Backup now again.')
const unavailable = () => new Error('The recorded ZIP changed or is unavailable. Check the backup folder in Finder.')
const invalid = () => new Error('Backup history could not be verified. Automatic backups are paused.')
const archiveName = /^Talisman-Vault-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.zip$/
const digest = /^[a-f0-9]{64}$/
const timestamp = (v: string) => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v
const count = (v: number) => Number.isSafeInteger(v) && v >= 0

type Entry = { record: BackupResult; binding: string; fileId: string }
type Schedule = { frequency: Exclude<BackupFrequency, 'off'>; consent: string; nextAt: string }
type Profile = { history: Entry[]; schedule?: Schedule; failedAt?: string }
export interface BackupSettings {
  lastBackup?: BackupResult // Earlier versions did not record the originating vault.
  lastBackupVault?: string
  backups?: Record<string, Profile>
}

function validRecord(record: BackupResult) {
  return record && typeof record.path === 'string' && isAbsolute(record.path) && archiveName.test(basename(record.path))
    && count(record.bytes) && record.bytes > 0 && timestamp(record.createdAt)
    && (record.excludedEntries === undefined || count(record.excludedEntries))
    && (record.contents === undefined || Array.isArray(record.contents) && record.contents.length === 2
      && record.contents.every((g, i) => g?.name === ['00 Human', '01 Machine'][i]
        && count(g.bytes) && count(g.files) && count(g.markdown) && g.markdown <= g.files))
}

function profileFor(settings: BackupSettings, id: string) {
  const profile = settings.backups?.[id]
  if (profile === undefined) return undefined
  if (!Array.isArray(profile?.history) || !profile.history.length || profile.history.length > retention
    || !profile.history.every(e => validRecord(e?.record) && typeof e.binding === 'string' && digest.test(e.binding)
      && typeof e.fileId === 'string' && digest.test(e.fileId))
    || (profile.failedAt !== undefined && !timestamp(profile.failedAt))) throw invalid()
  const schedule = profile.schedule
  if (schedule !== undefined && (!schedule || !timestamp(schedule.nextAt)
    || (schedule.frequency !== 'daily' && schedule.frequency !== 'weekly')
    || schedule.consent !== hash(`${profile.history[0].binding}:${schedule.frequency}`))) throw invalid()
  return profile
}

// Reading the preview never requires the ZIP, external drive or vault to be mounted.
function status(settings: BackupSettings, root?: string): BackupStatus {
  const vaultId = root ? hash(root) : undefined
  const id = vaultId ?? settings.lastBackupVault
  const profile = id ? profileFor(settings, id) : undefined
  const legacy = !profile && !settings.lastBackupVault && settings.lastBackup
  if (legacy && !validRecord(legacy)) throw invalid()
  const history = profile ? profile.history.map(e => e.record) : legacy ? [legacy] : []
  return {
    vaultId, history, legacy: !!legacy, retention,
    destination: profile && dirname(history[0].path),
    frequency: profile?.schedule?.frequency ?? 'off', nextAt: profile?.schedule?.nextAt, failedAt: profile?.failedAt,
  }
}

async function folderId(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isDirectory() || await realpath(path) !== path || /[\p{Cc}\p{Bidi_Control}]/u.test(path)) throw changed()
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`
}

async function vaultKey(root: string) {
  return hash(JSON.stringify([root, await folderId(root), await folderId(join(root, '00 Human')), await folderId(join(root, '01 Machine'))]))
}

async function binding(root: string, destination: string) {
  if (!isAbsolute(destination) || destination === root || destination.startsWith(`${root}${sep}`)
    || destination.split(sep).some(part => /^(?:00 human|01 machine|\.obsidian)$/iu.test(part))) {
    throw new Error('Choose a backup folder outside Obsidian.')
  }
  return hash(JSON.stringify([await vaultKey(root), destination, await folderId(destination)]))
}

async function fileId(record: BackupResult) {
  const info = await lstat(record.path, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n || info.size !== BigInt(record.bytes)
    || await realpath(record.path) !== record.path) throw unavailable()
  return hash(`${record.path}:${info.dev}:${info.ino}:${info.birthtimeNs}:${info.mtimeNs}`)
}

async function selectedFolder(window: BrowserWindow, title: string) {
  const result = await dialog.showOpenDialog(window, { title, properties: ['openDirectory'] })
  if (result.canceled || !result.filePaths[0]) return null
  if (!(await lstat(result.filePaths[0])).isDirectory()) throw changed()
  return realpath(result.filePaths[0])
}

export function registerBackupControls(
  handlers: (name: string, action: (window: BrowserWindow, value: unknown) => unknown) => void,
  vaultRoot: () => string | undefined,
  exclusive: <T>(action: () => Promise<T>) => Promise<T>,
  read: () => Promise<BackupSettings>,
  save: (value: BackupSettings) => Promise<void>,
) {
  let quitting = false
  function connected(id: unknown) {
    const root = vaultRoot()
    if (quitting || !root || id !== hash(root)) throw changed()
    return root
  }

  async function selected(value: unknown) {
    if (!value || typeof value !== 'object' || !('vaultId' in value) || !('createdAt' in value)) throw unavailable()
    const root = connected(value.vaultId)
    const settings = await read()
    const id = hash(root)
    const profile = profileFor(settings, id)
    const entry = profile?.history.find(e => e.record.createdAt === value.createdAt)
    const record = status(settings, root).history.find(e => e.createdAt === value.createdAt)
    if (!record) throw unavailable()
    const verify = async () => {
      const key = await binding(root, dirname(record.path))
      const file = await fileId(record).catch(() => { throw unavailable() })
      if (entry && (key !== entry.binding || file !== entry.fileId)) throw unavailable()
      connected(id)
      return key
    }
    return { root, id, record, entry, profile, settings, verify }
  }

  async function publish(root: string, destination: string, expected: string, settings: BackupSettings, automatic = false) {
    const id = hash(root)
    const prior = profileFor(settings, id)
    if (await binding(root, destination) !== expected) throw changed()
    connected(id)
    if (automatic && !isOpen()) throw changed()
    const record = await createBackup(root, destination)
    // A one-off manual backup to another folder must never redirect an existing schedule.
    const previous = prior?.history[0].binding === expected ? prior.schedule : undefined
    const schedule = previous && { ...previous, nextAt: new Date(Date.now() + periods[previous.frequency]).toISOString() }
    try {
      if (dirname(record.path) !== destination || await binding(root, destination) !== expected) throw changed()
      const entry = { record, binding: expected, fileId: await fileId(record) }
      const history = [entry, ...(prior?.history ?? [])].slice(0, retention)
      await save({ backups: { ...settings.backups, [id]: { history, schedule } }, lastBackupVault: id })
    } catch (cause) {
      throw new Error('The ZIP was created but its history could not be saved. Check the destination in Finder.', { cause })
    }
    if (!automatic) connected(id)
    return record
  }

  handlers('backup-status', async () => status(await read(), vaultRoot()))
  handlers('last-backup', async () => status(await read(), vaultRoot()).history[0] ?? null)
  handlers('backup', (window, id) => exclusive(async () => {
    const root = connected(id)
    const before = await vaultKey(root)
    const destination = await selectedFolder(window, 'Choose a destination outside the vault')
    if (!destination) return null
    const key = await binding(root, destination)
    if (before !== await vaultKey(root)) throw changed()
    return publish(root, destination, key, await read())
  }))
  handlers('reveal-backup', async (_window, value) => {
    const { record, verify } = await selected(value)
    await verify()
    shell.showItemInFolder(record.path)
  })
  handlers('recover-backup', (window, value) => exclusive(async () => {
    const { root, record, verify } = await selected(value)
    const key = await verify()
    const destination = await selectedFolder(window, 'Choose a recovery folder outside the vault')
    if (!destination) return null
    const target = await binding(root, destination)
    const decision = await dialog.showMessageBox(window, {
      type: 'question', message: 'Recover the selected backup?',
      detail: `${record.path}\nInto: ${destination}\n\nA new folder is created there and the connected vault is not changed.`,
      buttons: ['Cancel', 'Recover backup'], cancelId: 0, defaultId: 0,
    })
    if (decision.response !== 1 || window.isDestroyed()) return null
    if (target !== await binding(root, destination) || key !== await verify()) throw changed()
    return recoverBackup(root, record, destination)
  }))
  handlers('set-backup-schedule', (window, value) => exclusive(async () => {
    if (!value || typeof value !== 'object' || !('frequency' in value)) throw invalid()
    const { frequency } = value
    if (frequency !== 'off' && frequency !== 'daily' && frequency !== 'weekly') throw invalid()
    const { root, id, profile, entry, settings, record, verify } = await selected(value)
    if (!profile || entry !== profile.history[0]) throw changed()
    let schedule: Schedule | undefined
    // Off must still work if the drive is disconnected or the last ZIP is gone.
    if (frequency !== 'off') {
      await verify()
      const decision = await dialog.showMessageBox(window, {
        type: 'question', message: `Enable ${frequency} backups while Talisman Vault is open?`,
        detail: `Vault: ${root}\nDestination: ${dirname(record.path)}\n\nEligible Human and Machine files are copied into unencrypted ZIPs. Hidden, credential-like and generated cache paths are excluded. No ZIP is deleted automatically.`,
        buttons: ['Cancel', 'Enable backups'], cancelId: 0, defaultId: 0,
      })
      if (decision.response !== 1 || window.isDestroyed()) return null
      await verify()
      schedule = { frequency, consent: hash(`${entry.binding}:${frequency}`), nextAt: new Date(Date.now() + periods[frequency]).toISOString() }
    }
    connected(id)
    const backups = { ...settings.backups, [id]: { history: profile.history, schedule } }
    await save({ backups })
    return status({ backups }, root)
  }))

  const isOpen = () => !quitting && BrowserWindow.getAllWindows().some(w => !w.isDestroyed())
  async function check() {
    if (!isOpen()) return
    try {
      // The release timer may fire on the same tick. Don't take the shared
      // settings lock unless a backup is actually due; re-read under the lock.
      const root = vaultRoot()
      if (!root) return
      const id = hash(root)
      const due = profileFor(await read(), id)?.schedule
      if (!due || Date.parse(due.nextAt) > Date.now()) return
      await exclusive(async () => {
        const settings = await read()
        const profile = profileFor(settings, id)
        if (!profile?.schedule || Date.parse(profile.schedule.nextAt) > Date.now() || !isOpen()) return
        connected(id)
        const last = profile.history[0]
        // Disarm before copying. An interrupted run or failed metadata write
        // cannot repeatedly publish new ZIPs on every hourly wake or restart.
        await save({ backups: { ...settings.backups, [id]: { history: profile.history, failedAt: new Date().toISOString() } } })
        try {
          await publish(root, dirname(last.record.path), last.binding, settings, true)
        } catch {
          // Keep the schedule disarmed and show the failed attempt in Settings.
        }
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('settings:backup-changed')
        }
      })
    } catch { /* Settings busy or unreadable: never create an archive from stale preferences. */ }
  }

  const launch = setTimeout(check, 15_000)
  const hourly = setInterval(check, 3_600_000)
  launch.unref()
  hourly.unref()
  app.on('before-quit', () => { quitting = true; clearTimeout(launch); clearInterval(hourly) })
}
