import { app, dialog, ipcMain, Notification, shell, type BrowserWindow } from 'electron'
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import type { AppInfo, BackupResult } from '../shared/contracts.js'
import { latestRelease, repositoryStatus, syncRepository } from './repository.js'
import { createBackup, recoverBackup, storageReport } from './storage.js'

interface LocalSettings {
  repository?: string
  lastBackup?: BackupResult
}

const repositoryUrl = 'https://github.com/talismanjt/talisman-vault'

export function registerSettings(authorize: (event: Electron.IpcMainInvokeEvent) => BrowserWindow, vaultRoot: () => string | undefined) {
  const settingsPath = join(app.getPath('userData'), 'utility-settings.json')
  let active = false
  let lastNotification = 0
  const storageScans = new Map<string, ReturnType<typeof storageReport>>()
  const handlers = (name: string, handler: (window: BrowserWindow, value: unknown) => unknown) => {
    ipcMain.handle(`settings:${name}`, (event, value: unknown) => handler(authorize(event), value))
  }

  async function readSettings(): Promise<LocalSettings> {
    try {
      return JSON.parse(await readFile(settingsPath, 'utf8')) as LocalSettings
    } catch {
      return {}
    }
  }

  async function saveSettings(settings: LocalSettings) {
    const temporary = `${settingsPath}.tmp`
    await writeFile(temporary, JSON.stringify(settings), { mode: 0o600 })
    await rename(temporary, settingsPath)
  }

  async function exclusive<T>(action: () => Promise<T>) {
    if (active) throw new Error('Finish the current settings operation first.')
    active = true
    try { return await action() } finally { active = false }
  }

  function connectedVault() {
    const root = vaultRoot()
    if (!root) throw new Error('Connect an Obsidian vault first.')
    return root
  }

  async function externalFolder(path: string, repository = false) {
    const resolved = await realpath(path)
    const root = vaultRoot()
    if (resolved.split(sep).some(segment => segment.toLowerCase() === '00 human')
      || root && (resolved === root || resolved.startsWith(`${root}${sep}`) || repository && root.startsWith(`${resolved}${sep}`))) {
      throw new Error('Choose a folder outside Obsidian.')
    }
    return resolved
  }

  handlers('app-info', (): AppInfo => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
  }))
  handlers('open-about-link', async (_window, link) => {
    if (link === 'repository') return shell.openExternal(repositoryUrl)
    if (link === 'latest-release') return shell.openExternal(`${repositoryUrl}/releases/latest`)
    if (link !== 'dependencies' && link !== 'electron' && link !== 'chromium') {
      throw new Error('Unknown About link.')
    }
    const files = { dependencies: 'Dependencies.txt', electron: 'Electron.txt', chromium: 'Chromium.html' }
    const path = app.isPackaged
      ? join(process.resourcesPath, 'Licenses', files[link])
      : link === 'chromium' ? join(app.getAppPath(), 'node_modules', 'electron', 'dist', 'LICENSES.chromium.html') : undefined
    if (!path || !await lstat(path).then(info => info.isFile(), () => false)) {
      throw new Error('This notice is not present in this build.')
    }
    if (await shell.openPath(path)) throw new Error('macOS could not open the notice.')
  })
  handlers('storage', () => {
    const root = connectedVault()
    const existing = storageScans.get(root)
    if (existing) return existing
    const pending = storageReport(root).finally(() => storageScans.delete(root))
    storageScans.set(root, pending)
    return pending
  })
  handlers('memory', () => app.getAppMetrics().map(process => ({
    name: process.type === 'Browser' ? 'Main' : process.type,
    bytes: process.memory.workingSetSize * 1024,
  })))
  handlers('backup', window => exclusive(async () => {
    const root = connectedVault()
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a destination outside the vault', properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const destination = await externalFolder(result.filePaths[0])
    if (vaultRoot() !== root) throw new Error('The connected vault changed. Try again.')
    const backup = await createBackup(root, destination)
    await saveSettings({ ...await readSettings(), lastBackup: backup }).catch(() => undefined)
    return backup
  }))
  handlers('last-backup', async () => (await readSettings()).lastBackup ?? null)
  handlers('reveal-backup', async () => {
    const backup = (await readSettings()).lastBackup
    if (backup) shell.showItemInFolder(await externalFolder(backup.path))
  })
  handlers('recover-backup', window => exclusive(async () => {
    const root = connectedVault()
    const backup = (await readSettings()).lastBackup
    if (!backup) throw new Error('Create a backup first.')
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a recovery folder outside the vault', properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const destination = await externalFolder(result.filePaths[0])
    if (vaultRoot() !== root) throw new Error('The connected vault changed. Try again.')
    const decision = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Recover the last backup?',
      detail: `${basename(backup.path)}\nInto: ${destination}\n\nA new folder is created there and the connected vault is not changed.`,
      buttons: ['Cancel', 'Recover backup'], cancelId: 0, defaultId: 0,
    })
    if (decision.response !== 1) return null
    return recoverBackup(root, backup, destination)
  }))
  handlers('repository', async () => {
    const repo = (await readSettings()).repository
    return repo ? repositoryStatus(await externalFolder(repo, true)) : null
  })
  handlers('choose-repository', window => exclusive(async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose the Talisman Vault Git repository', properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const path = await externalFolder(result.filePaths[0], true)
    const status = await repositoryStatus(path)
    await saveSettings({ ...await readSettings(), repository: path })
    return status
  }))
  handlers('sync-repository', (window, apply) => exclusive(async () => {
    if (typeof apply !== 'boolean') throw new Error('Choose Fetch or Sync.')
    const repo = (await readSettings()).repository
    if (!repo) throw new Error('Choose the local Talisman Vault repository first.')
    const path = await externalFolder(repo, true)
    if (apply) {
      const current = await repositoryStatus(path)
      const decision = await dialog.showMessageBox(window, {
        type: 'question', message: 'Sync the local source repository?',
        detail: `${current.path}\nBranch: ${current.branch}\n\nGit will fetch first. Only a clean checkout can be fast-forwarded.`,
        buttons: ['Cancel', 'Sync source'], cancelId: 0, defaultId: 0,
      })
      if (decision.response !== 1) return null
    }
    return syncRepository(await externalFolder(path, true), apply)
  }))
  handlers('release', () => latestRelease())
  handlers('open-releases', () => shell.openExternal(`${repositoryUrl}/releases`))
  handlers('notify', (_window, kind) => {
    if (!Notification.isSupported()) return false
    if (Date.now() - lastNotification < 1200) return false
    const messages = {
      test: 'Desktop notifications are available.',
      due: 'You have planner items due. Open Talisman Vault to review them.',
      health: 'A recorded health check needs attention. Open Talisman Vault to review it.',
    }
    if (kind !== 'test' && kind !== 'due' && kind !== 'health') return false
    lastNotification = Date.now()
    new Notification({ title: 'Talisman Vault', body: messages[kind] }).show()
    return true
  })
}
