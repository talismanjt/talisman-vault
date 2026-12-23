import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import {
  autoUpdatePreferences, type AppInfo, type AutoUpdatePreference, type BackupResult, type UpdateEvent,
} from '../shared/contracts.js'
import { newerVersion } from '../shared/version.js'
import { shouldCheck, shouldInstall } from './auto-update.js'
import { githubAccount, githubProfile, signIn } from './github.js'
import { connectSource, latestRelease, repositoryStatus, syncRepository } from './repository.js'
import { createBackup, recoverBackup, storageReport } from './storage.js'
import { buildPackage, cleanPreviousBundles, installBundle, installTarget, packagedApp, runningBundle } from './updates.js'

interface LocalSettings {
  repository?: string
  lastBackup?: BackupResult
  autoUpdate?: AutoUpdatePreference
  lastUpdateCheck?: number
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

  async function installedCommit() {
    if (!app.isPackaged) return undefined
    try {
      const manifest: unknown = JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8'))
      return manifest && typeof manifest === 'object' && 'sourceCommit' in manifest && typeof manifest.sourceCommit === 'string'
        ? manifest.sourceCommit : undefined
    } catch {
      return undefined
    }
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

  handlers('app-info', async (): Promise<AppInfo> => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    sourceCommit: await installedCommit(),
  }))
  handlers('open-about-link', async (_window, link) => {
    if (link === 'repository') return shell.openExternal(repositoryUrl)
    if (link === 'latest-release') return shell.openExternal(`${repositoryUrl}/releases/latest`)
    if (link === 'github-cli') return shell.openExternal('https://cli.github.com')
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
  handlers('update', window => exclusive(async () => {
    let repo = (await readSettings()).repository
    if (!repo) {
      const choice = await dialog.showOpenDialog(window, {
        title: 'Choose the Talisman Vault Git repository', properties: ['openDirectory'],
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      repo = await externalFolder(choice.filePaths[0], true)
      await saveSettings({ ...await readSettings(), repository: repo })
    }
    const path = await externalFolder(repo, true)
    const before = await repositoryStatus(path)
    const decision = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Update Talisman Vault?',
      detail: `${path}\nBranch ${before.branch} · ${before.head.slice(0, 10)}`
        + `${before.behind ? ` · ${before.behind} commit(s) behind` : ''}${before.dirty ? ' · Uncommitted changes' : ''}`
        + '\n\nGit fetches the official origin first. Only a clean checkout is fast-forwarded. A newer source version is then built and installed on this Mac after a second confirmation.',
      buttons: ['Cancel', 'Update'], cancelId: 0, defaultId: 0,
    })
    if (decision.response !== 1) return null
    const status = await syncRepository(path, true)
    const release = await latestRelease().catch(() => null)
    let installed: { version: string; path: string; restarting: boolean } | null = null
    if (app.isPackaged && !status.dirty && status.ahead === 0 && status.behind === 0) {
      const manifest: unknown = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'))
      const version = manifest && typeof manifest === 'object' && 'version' in manifest && typeof manifest.version === 'string'
        ? manifest.version : ''
      if (version && newerVersion(version, app.getVersion())) {
        const target = installTarget(runningBundle(process.execPath))
        const restarting = target === runningBundle(process.execPath)
        const confirm = await dialog.showMessageBox(window, {
          type: 'question',
          message: `Install Talisman Vault ${version}?`,
          detail: `The app is built from ${path} on this Mac and replaces:\n${target}\n\n`
            + `${restarting ? 'The app restarts afterwards.' : `Open it from ${dirname(target)} afterwards.`} The connected Obsidian vault is not changed.`,
          buttons: ['Cancel', 'Build & install'], cancelId: 0, defaultId: 0,
        })
        if (confirm.response === 1) {
          let next = await packagedApp(path, version)
          if (!next) {
            await buildPackage(path)
            next = await packagedApp(path, version)
          }
          if (!next) throw new Error('The build finished without a packaged app.')
          const built = await repositoryStatus(path)
          if (built.dirty || built.head !== status.head) throw new Error('The source changed during the build. Nothing was installed.')
          await installBundle(next, target)
          installed = { version, path: target, restarting }
          if (restarting) setTimeout(() => { app.relaunch(); app.exit(0) }, 1500)
        }
      }
    }
    return { repository: status, release, synced: status.head !== before.head, installed }
  }))
  handlers('github-account', () => githubAccount())
  handlers('github-profile', () => githubProfile())
  handlers('github-sign-in', window => exclusive(async () => signIn(progress => {
    if (!window.isDestroyed()) window.webContents.send('settings:source-progress', progress)
  })))
  handlers('connect-source', window => exclusive(async () => {
    const destination = join(app.getPath('userData'), 'source')
    const root = vaultRoot()
    if (root && (destination === root || destination.startsWith(`${root}${sep}`))) {
      throw new Error('Choose a source folder outside Obsidian.')
    }
    const status = await connectSource(destination, phase => {
      if (!window.isDestroyed()) window.webContents.send('settings:source-progress', { phase })
    })
    await saveSettings({ ...await readSettings(), repository: destination })
    return status
  }))
  handlers('auto-update', async () => (await readSettings()).autoUpdate ?? 'check')
  handlers('set-auto-update', async (_window, value) => {
    if (typeof value !== 'string' || !autoUpdatePreferences.includes(value as AutoUpdatePreference)) {
      throw new Error('Unknown update preference.')
    }
    const preference = value as AutoUpdatePreference
    await saveSettings({ ...await readSettings(), autoUpdate: preference })
    return preference
  })
  handlers('open-github-profile', async () => {
    const profile = await githubProfile()
    if (!profile) throw new Error('Sign in to GitHub first.')
    await shell.openExternal(`https://github.com/${profile.login}`)
  })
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

  const broadcast = (event: UpdateEvent) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('settings:update-event', event)
    }
  }

  let autoRunning = false
  async function autoUpdateCheck() {
    if (autoRunning) return
    autoRunning = true
    try {
      const settings = await readSettings()
      const repository = settings.repository
      if (!repository || !shouldCheck({
        preference: settings.autoUpdate ?? 'check', hasRepository: true,
        lastCheckedAt: settings.lastUpdateCheck ?? 0, now: Date.now(),
      })) return
      const path = await externalFolder(repository, true)
      const status = await syncRepository(path, false)
      const release = await latestRelease().catch(() => null)
      await saveSettings({ ...await readSettings(), lastUpdateCheck: Date.now() })
      broadcast({ kind: 'checked', behind: status.behind, release })
      if (active || !shouldInstall({
        preference: settings.autoUpdate ?? 'check', packaged: app.isPackaged,
        release, version: app.getVersion(), status,
      })) return
      const updated = status.behind > 0 ? await syncRepository(path, true) : status
      if (updated.dirty || updated.ahead > 0 || updated.behind > 0) return
      const manifest: unknown = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'))
      const version = manifest && typeof manifest === 'object' && 'version' in manifest && typeof manifest.version === 'string'
        ? manifest.version : ''
      if (!version || !newerVersion(version, app.getVersion())) return
      let next = await packagedApp(path, version)
      if (!next) {
        await buildPackage(path)
        next = await packagedApp(path, version)
      }
      if (!next) throw new Error('The build finished without a packaged app.')
      const target = installTarget(runningBundle(process.execPath))
      const restarting = target === runningBundle(process.execPath)
      await installBundle(next, target)
      broadcast({ kind: 'installed', version, restarting })
    } catch (error) {
      broadcast({ kind: 'failed', message: error instanceof Error ? error.message : 'The automatic update failed.' })
    } finally {
      autoRunning = false
    }
  }
  // The interval wakes hourly; shouldCheck limits real checks to once a day.
  const autoTimer = setInterval(() => void autoUpdateCheck(), 60 * 60_000)
  autoTimer.unref()
  const firstCheck = setTimeout(() => void autoUpdateCheck(), 5_000)
  firstCheck.unref()
  app.on('before-quit', () => { clearInterval(autoTimer); clearTimeout(firstCheck) })

  // Bundles from an earlier update are only removed once the installed app exists.
  if (app.isPackaged) void cleanPreviousBundles(installTarget(runningBundle(process.execPath)))
}
