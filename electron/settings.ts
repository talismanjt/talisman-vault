import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import {
  autoUpdatePreferences, type AppInfo, type AutoUpdatePreference, type BackupResult, type ReleaseInfo, type UpdateEvent,
} from '../shared/contracts.js'
import { newerVersion } from '../shared/version.js'
import { shouldCheck, updatePreference } from './auto-update.js'
import { devicePage, githubAccount, signIn } from './github.js'
import { connectSource, latestRelease, releaseInfo, repositoryStatus, syncRepository, verifyReleaseSource, withReleaseBuild } from './repository.js'
import { createBackup, recoverBackup, storageReport } from './storage.js'
import { buildPackage, installBundle, installTarget, packagedApp, runningBundle } from './updates.js'

interface LocalSettings {
  repository?: string
  lastBackup?: BackupResult
  autoUpdate?: AutoUpdatePreference
  lastUpdateCheck?: number
  lastRelease?: ReleaseInfo
  checkPending?: boolean
}

const repositoryUrl = 'https://github.com/talismanjt/talisman-vault'

export function registerSettings(authorize: (event: Electron.IpcMainInvokeEvent) => BrowserWindow, vaultRoot: () => string | undefined) {
  const settingsPath = join(app.getPath('userData'), 'utility-settings.json')
  let active = false
  let pendingRestart: string | undefined
  let scheduled: Promise<ReleaseInfo | undefined> | undefined
  let lastNotification = 0
  const storageScans = new Map<string, ReturnType<typeof storageReport>>()
  const handlers = (name: string, handler: (window: BrowserWindow, value: unknown) => unknown) => {
    ipcMain.handle(`settings:${name}`, (event, value: unknown) => handler(authorize(event), value))
  }

  async function readSettings(): Promise<LocalSettings> {
    try {
      const saved = JSON.parse(await readFile(settingsPath, 'utf8')) as LocalSettings
      return { ...saved, autoUpdate: updatePreference(saved?.autoUpdate) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw new Error('Saved settings could not be read. Automatic checks are paused.', { cause: error })
    }
  }

  async function saveSettings(settings: LocalSettings) {
    const temporary = `${settingsPath}.tmp`
    await writeFile(temporary, JSON.stringify(settings), { mode: 0o600 })
    await rename(temporary, settingsPath)
  }

  async function exclusive<T>(action: () => Promise<T>) {
    // A background metadata check must not reject a user's preference change.
    if (scheduled) await scheduled.catch(() => undefined)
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

  handlers('app-info', async (): Promise<AppInfo> => {
    const info: AppInfo = {
      version: app.getVersion(), electron: process.versions.electron, platform: process.platform,
      arch: process.arch, packaged: app.isPackaged, sourceCommit: await installedCommit(), pendingRestart,
    }
    try {
      const { lastUpdateCheck, lastRelease } = await readSettings()
      if (lastRelease && typeof lastUpdateCheck === 'number' && lastUpdateCheck > 0 && lastUpdateCheck <= Date.now()) {
        return { ...info, lastUpdateCheck, lastRelease: releaseInfo(lastRelease.version, lastRelease.url) }
      }
    } catch { /* A missing or invalid cache must not hide installed app information. */ }
    return info
  })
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
    if (!repo) return null
    try {
      return await repositoryStatus(await externalFolder(repo, true))
    } catch {
      throw new Error('The saved source is unavailable. Choose an official clone or reconnect the public source.')
    }
  })
  async function chooseRepository(window: BrowserWindow) {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose the Talisman Vault Git repository', properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const path = await externalFolder(result.filePaths[0], true)
    const status = await repositoryStatus(path)
    await saveSettings({ ...await readSettings(), repository: path })
    return status
  }
  handlers('choose-repository', window => exclusive(() => chooseRepository(window)))
  handlers('update', window => exclusive(async () => {
    if (pendingRestart) throw new Error('Restart Talisman Vault to finish the previous update.')
    const repo = (await readSettings()).repository
    const before = repo ? await repositoryStatus(await externalFolder(repo, true)) : await chooseRepository(window)
    if (!before) return null
    const path = before.path
    const decision = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Update Talisman Vault?',
      detail: `${path}\nBranch ${before.branch} · ${before.head.slice(0, 10)}`
        + `${before.behind ? ` · ${before.behind} commit(s) behind` : ''}${before.dirty ? ' · Uncommitted changes' : ''}`
        + '\n\nGit fetches the public source and fast-forwards only a clean checkout. A newer stable release requires a second confirmation to build and install.',
      buttons: ['Cancel', 'Update'], cancelId: 0, defaultId: 0,
    })
    if (decision.response !== 1) return null
    const release = await checkRelease()
    const status = await syncRepository(await externalFolder(path, true), true)
    let installed: { version: string; path: string; restarting: boolean } | null = null
    if (app.isPackaged && !status.dirty && status.ahead === 0 && status.behind === 0 &&
        newerVersion(release.version, app.getVersion())) {
      const { commit, version } = await verifyReleaseSource(status, release)
      const target = installTarget(runningBundle(process.execPath))
      const running = target === runningBundle(process.execPath)
      const confirm = await dialog.showMessageBox(window, {
        type: 'question',
        message: `Install Talisman Vault ${version}?`,
        detail: `This Mac downloads a separate copy of ${release.version} at ${commit.slice(0, 10)}, builds it and replaces:\n${target}\n\n`
          + `${running ? 'You can restart now or later.' : `Open it from ${dirname(target)} afterwards.`} The connected Obsidian vault is not changed.`,
        buttons: ['Cancel', 'Build & install'], cancelId: 0, defaultId: 0,
      })
      if (confirm.response !== 1) return null
      const confirmed = await repositoryStatus(await externalFolder(path, true))
      if (confirmed.dirty || confirmed.head !== status.head) throw new Error('The source changed. Nothing was built or installed.')
      await withReleaseBuild(release, commit, buildPackage, async staging => {
        const next = await packagedApp(staging, version)
        if (!next) throw new Error('The build finished without a packaged app.')
        const built = await repositoryStatus(await externalFolder(path, true))
        if (built.dirty || built.head !== status.head) throw new Error('The source changed during the build. Nothing was installed.')
        await installBundle(next, target, { version, commit })
        if (running) pendingRestart = version
      })
      const restarting = running && !window.isDestroyed() && (await dialog.showMessageBox(window, {
        type: 'question', message: `Version ${version} is installed.`,
        detail: 'Restart to use the update. Choose Later if you have unsaved work.',
        buttons: ['Later', 'Restart now'], cancelId: 0, defaultId: 0,
      })).response === 1
      installed = { version, path: target, restarting }
      if (restarting) setTimeout(() => { app.relaunch(); app.exit(0) }, 1500)
    }
    return { repository: status, release, synced: status.head !== before.head, installed }
  }))
  // Device codes belong only to the initiating renderer and its current page.
  // This operation does not touch update settings or hold the public updater lock.
  let login: { owner: BrowserWindow; controller: AbortController; waiting: boolean } | undefined
  const audit = (event: string, result?: Awaited<ReturnType<typeof githubAccount>>) => {
    console.info('[github]', { event, state: result?.state, reason: result && result.state !== 'signed-in' ? result.reason : undefined })
  }
  handlers('github-account', async () => {
    const account = await githubAccount()
    audit('checked', account)
    return account
  })
  handlers('github-sign-in', async window => {
    if (login) throw new Error('A GitHub sign-in is already in progress.')
    const controller = new AbortController()
    const attempt = { owner: window, controller, waiting: false }
    login = attempt
    const cancel = () => controller.abort()
    const contents = window.webContents
    contents.once('destroyed', cancel)
    contents.once('render-process-gone', cancel)
    contents.once('did-start-loading', cancel)
    app.once('before-quit', cancel)
    audit('sign-in-started')
    try {
      const result = await signIn(progress => {
        if (controller.signal.aborted || contents.isDestroyed()) return
        attempt.waiting = !!progress.code
        contents.send('settings:source-progress', progress)
      }, url => shell.openExternal(url), controller.signal)
      audit('sign-in-ended', result)
      return result
    } finally {
      login = undefined
      contents.off('destroyed', cancel)
      contents.off('render-process-gone', cancel)
      contents.off('did-start-loading', cancel)
      app.off('before-quit', cancel)
    }
  })
  handlers('github-cancel', window => {
    if (login?.owner === window) login.controller.abort()
  })
  handlers('github-device', window => {
    if (login?.owner !== window || !login.waiting || login.controller.signal.aborted) {
      throw new Error('Start a new GitHub sign-in first.')
    }
    return shell.openExternal(devicePage)
  })
  handlers('connect-source', window => exclusive(async () => {
    const destination = join(await externalFolder(app.getPath('userData')), 'source')
    const root = vaultRoot()
    if (root && (destination === root || root.startsWith(`${destination}${sep}`))) {
      throw new Error('Choose a source folder outside Obsidian.')
    }
    const status = await connectSource(destination, phase => {
      if (!window.isDestroyed()) window.webContents.send('settings:source-progress', { phase })
    })
    await saveSettings({ ...await readSettings(), repository: await externalFolder(status.path, true) })
    return status
  }))
  handlers('auto-update', async () => (await readSettings()).autoUpdate ?? 'check')
  handlers('set-auto-update', async (_window, value) => {
    if (typeof value !== 'string' || !autoUpdatePreferences.includes(value as AutoUpdatePreference)) {
      throw new Error('Unknown update preference.')
    }
    const preference = value as AutoUpdatePreference
    const enabled = await exclusive(async () => {
      const settings = await readSettings()
      const checkPending = preference === 'check' && (settings.autoUpdate === 'off' || settings.checkPending === true)
      await saveSettings({ ...settings, autoUpdate: preference, checkPending })
      return checkPending
    })
    if (enabled) void autoUpdateCheck()
    return preference
  })
  handlers('open-github-profile', async (_window, expectedLogin) => {
    const account = await githubAccount()
    audit('profile-checked', account)
    if (account.state !== 'signed-in' || account.login !== expectedLogin) {
      throw new Error('GitHub account could not be verified. Refresh your profile and try again.')
    }
    await shell.openExternal(`https://github.com/${account.login}`)
  })
  handlers('release', async () => (await scheduled) ?? exclusive(checkRelease))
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

  async function checkRelease() {
    const release = await latestRelease()
    const settings = await readSettings()
    await saveSettings({ ...settings, lastUpdateCheck: Date.now(), lastRelease: release, checkPending: false })
    // Release metadata says nothing about the state of a checkout.
    broadcast({ kind: 'checked', behind: 0, release })
    return release
  }

  async function autoUpdateCheck() {
    if (active || scheduled) return
    scheduled = exclusive(async () => {
      const settings = await readSettings()
      if (!shouldCheck({
        preference: settings.autoUpdate ?? 'check',
        lastCheckedAt: settings.checkPending ? 0 : settings.lastUpdateCheck ?? 0, now: Date.now(),
      })) return
      return checkRelease()
    })
    try {
      await scheduled
    } catch (error) {
      broadcast({ kind: 'failed', message: error instanceof Error ? error.message : 'The automatic release check failed.' })
    } finally {
      scheduled = undefined
    }
  }
  // The interval wakes hourly; shouldCheck limits real checks to once a day.
  const autoTimer = setInterval(autoUpdateCheck, 60 * 60_000)
  autoTimer.unref()
  const firstCheck = setTimeout(autoUpdateCheck, 5_000)
  firstCheck.unref()
  app.on('before-quit', () => { clearInterval(autoTimer); clearTimeout(firstCheck) })

  // A process starting is insufficient evidence that the new UI works.
  // Keep the rollback bundle until the new version has a verified healthy launch.
}
