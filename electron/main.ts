import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { knownNoteUri, scanVault, validateVault } from './vault.js'
import {
  changePlanning, isPlanningWorkspace, listArchivedPlanning, parsePlanningDraft, planningWorkspaces, recoverPlanning, restorePlanning,
} from './planning.js'
import type { PlanningWorkspace } from '../shared/contracts.js'
import { registerSettings } from './settings.js'

const renderer = fileURLToPath(new URL('../../renderer/index.html', import.meta.url))
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url))
type Scan = Awaited<ReturnType<typeof scanVault>>
let root: string | undefined
let current: Scan | undefined
let refresh: Promise<Scan> | undefined
let choosing = false
let savingPlanner = false

const settingsPath = () => join(app.getPath('userData'), 'vault-location.json')

async function loadLocation() {
  try {
    const saved: unknown = JSON.parse(await readFile(settingsPath(), 'utf8'))
    if (typeof saved === 'string') root = await validateVault(saved)
  } catch {
    // The app can open with no vault, including when iCloud has moved the folder.
  }
}

async function connect(path: string) {
  const validated = await validateVault(path)
  const blocked: Partial<Record<PlanningWorkspace, string>> = {}
  for (const workspace of planningWorkspaces) {
    try { await recoverPlanning(validated, workspace) } catch {
      blocked[workspace] = `${workspace} Planner is read-only. Check that the active cards, Archive and .recovery files in 01 Machine/Planner are downloaded and consistent, then refresh. Keep both copies if they differ.`
    }
  }
  const scan = await scanVault(validated)
  for (const workspace of planningWorkspaces) {
    const path = `01 Machine/Planner/${workspace}`
    const reason = blocked[workspace]
    if (reason) scan.snapshot.diagnostics?.push({ path, kind: 'conflict', reason })
    else if (scan.snapshot.diagnostics?.some(issue => issue.kind === 'limit' && issue.path.startsWith('01 Machine/Planner/'))) {
      blocked[workspace] = 'The Planner index is incomplete. Reduce its size and refresh before editing.'
    }
  }
  scan.snapshot.planningBlocked = blocked
  return scan
}

async function snapshot(force = false) {
  if (!root) return null
  if (savingPlanner || choosing) return current?.snapshot ?? null
  if (current && !force) return current.snapshot
  const pending = refresh ??= connect(root)
  try {
    const result = await pending
    if (refresh !== pending) return current?.snapshot ?? null
    current = result
    return result.snapshot
  } catch {
    if (refresh !== pending) return current?.snapshot ?? null
    throw new Error('The vault could not be read. Check that the folder is available and try again.')
  } finally {
    if (refresh === pending) refresh = undefined
  }
}

function configureWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#15130C',
    webPreferences: {
      preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  })
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  contents.on('will-attach-webview', event => event.preventDefault())
  contents.session.setPermissionRequestHandler((_webContents, _permission, respond) => respond(false))
  contents.session.setPermissionCheckHandler(() => false)
  void window.loadFile(renderer)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
  void app.whenReady().then(start)
}

async function start() {
  await loadLocation()
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
  const authorize = (event: Electron.IpcMainInvokeEvent) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pathToFileURL(renderer).href || !window) {
      throw new Error('Unrecognized app window.')
    }
    return window
  }
  registerSettings(authorize, () => root)

  ipcMain.handle('vault:snapshot', event => {
    authorize(event)
    return snapshot()
  })
  ipcMain.handle('vault:refresh', event => {
    authorize(event)
    return snapshot(true)
  })
  ipcMain.handle('vault:choose', async event => {
    const window = authorize(event)
    if (choosing || savingPlanner) return current?.snapshot ?? null
    choosing = true
    try {
      const result = await dialog.showOpenDialog(window, {
        title: 'Connect your Obsidian vault',
        properties: ['openDirectory'],
        defaultPath: root,
      })
      if (result.canceled || !result.filePaths[0]) return current?.snapshot ?? null
      if (refresh) await refresh.catch(() => {})
      const connected = await connect(result.filePaths[0])
      const path = settingsPath()
      await writeFile(`${path}.tmp`, JSON.stringify(connected.root), { mode: 0o600 })
      await rename(`${path}.tmp`, path)
      root = connected.root
      current = connected
      refresh = undefined
      return connected.snapshot
    } catch {
      throw new Error('Could not connect. Choose the vault folder that contains 00 Human and 01 Machine.')
    } finally {
      choosing = false
    }
  })
  ipcMain.handle('vault:open', async (event, path: unknown, vaultId: unknown) => {
    authorize(event)
    if (!current || current.snapshot.vaultId !== vaultId || typeof path !== 'string' || !current.notes.has(path)) {
      throw new Error('That note is not in the current index. Refresh the vault and try again.')
    }
    try {
      const scan = current
      const uri = await knownNoteUri(scan.root, path)
      if (choosing || current?.root !== scan.root || !current.notes.has(path)) throw new Error()
      await shell.openExternal(uri)
    } catch {
      throw new Error('Could not open the note. Check that Obsidian is installed and the note is available.')
    }
  })
  ipcMain.handle('vault:open-root', async (event, vaultId: unknown) => {
    authorize(event)
    const scan = current
    if (!scan || scan.snapshot.vaultId !== vaultId) throw new Error('Check the connected vault.')
    // Only open an already registered vault. Names alone can select the wrong folder.
    try {
      const path = join(app.getPath('appData'), 'obsidian', 'obsidian.json')
      const info = await lstat(path)
      if (!info.isFile() || info.size > 1024 * 1024) throw new Error()
      const { vaults } = JSON.parse(await readFile(path, 'utf8'))
      for (const [id, value] of Object.entries(vaults)) {
        if (!/^[a-f0-9]{16}$/i.test(id) || !value || typeof value !== 'object' ||
          !('path' in value) || typeof value.path !== 'string') continue
        if (await realpath(value.path).catch(() => '') !== scan.root) continue
        if (choosing || current?.root !== scan.root) break
        return await shell.openExternal(`obsidian://open?vault=${id}`)
      }
    } catch { /* Avoid disclosing app settings or paths. */ }
    throw new Error('Open this folder as a vault in Obsidian first.')
  })
  ipcMain.handle('vault:projects', (event) => {
    authorize(event)
    return current?.plannerProjects ?? []
  })
  ipcMain.handle('vault:open-video', async (event, id: unknown) => {
    authorize(event)
    if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)
      || !current?.snapshot.videos.some(video => video.id === id)) {
      throw new Error('That video is not in the current vault index.')
    }
    await shell.openExternal(`https://www.youtube.com/watch?v=${id}`)
  })

  async function commitPlanning(scan: Scan, workspace: PlanningWorkspace,
    change: () => Promise<{ id: string; record: { revision: string } | null }>) {
    if (choosing || savingPlanner || current !== scan) throw new Error('Another vault change is in progress.')
    const reason = scan.snapshot.planningBlocked?.[workspace]
    if (reason) throw new Error(reason)
    savingPlanner = true
    // An earlier read must never replace the inventory built from the committed files.
    refresh = undefined
    try {
      const { id, record } = await change()
      try {
        current = await connect(scan.root)
        const actual = current.snapshot.planning[workspace].find(card => card.id === id)
        if (current.snapshot.planningBlocked?.[workspace] || actual?.revision !== record?.revision) throw new Error()
        return current.snapshot
      } catch {
        current = undefined
        throw new Error('The change was saved. Refresh the vault before making another change.')
      }
    } finally {
      savingPlanner = false
    }
  }
  async function mutatePlanning(workspace: unknown, vaultId: unknown, input: unknown, previous: unknown, removing: boolean) {
    if (!root || !current || current.snapshot.vaultId !== vaultId || !isPlanningWorkspace(workspace)) throw new Error('Check the connected vault.')
    if (choosing || savingPlanner) throw new Error('Another vault change is in progress.')
    const scan = current
    const { snapshot: indexed, readPlanning } = scan
    const draft = removing ? null : parsePlanningDraft(input)
    const existing = indexed.planning[workspace].find(record =>
      record.id === (previous as typeof record | null)?.id && record.revision === (previous as typeof record | null)?.revision)
    if (draft?.source && (draft.source !== existing?.source ||
        (draft.sourceFragment && draft.sourceFragment !== existing?.sourceFragment)) &&
        !indexed.humanNotes.some(note => note.path === draft.source)) {
      throw new Error('That Human source is not in the current vault.')
    }
    if (draft?.linkedProject && draft.linkedProject !== existing?.linkedProject &&
        !scan.plannerProjects.some(project => `01 Machine/Projects/${project.name}` === draft.linkedProject)) {
      throw new Error('That project is unavailable. Refresh the vault and choose an indexed project.')
    }
    if (previous !== undefined && !existing) {
      throw new Error('That planner record is no longer current. Refresh the vault and try again.')
    }
    return commitPlanning(scan, workspace, () => changePlanning(scan.root, workspace, draft, previous, readPlanning))
  }
  ipcMain.handle('vault:archived-planning', async (event, workspace: unknown, vaultId: unknown) => {
    authorize(event)
    const scan = current
    if (!scan || scan.snapshot.vaultId !== vaultId || !isPlanningWorkspace(workspace)) throw new Error('Check the connected vault.')
    const cards = await listArchivedPlanning(scan.root, workspace)
    if (current?.snapshot.vaultId !== vaultId) throw new Error('The connected vault changed.')
    return cards
  })
  ipcMain.handle('vault:restore-planning', (event, workspace: unknown, vaultId: unknown, archiveId: unknown) => {
    authorize(event)
    const scan = current
    if (!scan || scan.snapshot.vaultId !== vaultId || !isPlanningWorkspace(workspace) || typeof archiveId !== 'string') {
      throw new Error('Check the selected archive and connected vault.')
    }
    return commitPlanning(scan, workspace, () => restorePlanning(scan.root, workspace, archiveId))
  })
  ipcMain.handle('vault:save-planning', (event, workspace: unknown, vaultId: unknown, input: unknown, previous: unknown) => {
    authorize(event)
    return mutatePlanning(workspace, vaultId, input, previous, false)
  })
  ipcMain.handle('vault:remove-planning', (event, workspace: unknown, vaultId: unknown, previous: unknown) => {
    authorize(event)
    return mutatePlanning(workspace, vaultId, null, previous, true)
  })

  configureWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) configureWindow()
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
