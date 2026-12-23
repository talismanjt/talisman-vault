import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { knownNoteUri, scanVault, validateVault } from './vault.js'
import { changePlanning, isPlanningWorkspace, parsePlanningDraft } from './planning.js'
import { scanProjects } from './projects.js'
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

async function snapshot(force = false) {
  if (!root) return null
  if (current && !force) return current.snapshot
  const pending = refresh ??= scanVault(root)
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

void app.whenReady().then(async () => {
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
      const connected = await scanVault(result.filePaths[0])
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
  ipcMain.handle('vault:open', async (event, path: unknown) => {
    authorize(event)
    if (!current || typeof path !== 'string' || !current.notes.has(path)) {
      throw new Error('That note is not in the current index. Refresh the vault and try again.')
    }
    try {
      const uri = await knownNoteUri(current.root, path)
      await shell.openExternal(uri)
    } catch {
      throw new Error('Could not open the note. Check that Obsidian is installed and the note is available.')
    }
  })
  ipcMain.handle('vault:projects', (event) => {
    authorize(event)
    return root ? scanProjects(root) : []
  })
  ipcMain.handle('vault:open-video', async (event, id: unknown) => {
    authorize(event)
    if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)
      || !current?.snapshot.videos.some(video => video.id === id)) {
      throw new Error('That video is not in the current vault index.')
    }
    await shell.openExternal(`https://www.youtube.com/watch?v=${id}`)
  })

  async function mutatePlanning(workspace: unknown, input: unknown, previous: unknown, removing: boolean) {
    if (!root || !current || !isPlanningWorkspace(workspace)) throw new Error('Connect a vault first.')
    if (choosing || savingPlanner) throw new Error('Another vault change is in progress.')
    const scan = current
    const { snapshot: indexed, readPlanning } = scan
    const draft = removing ? null : parsePlanningDraft(input)
    if (draft?.source && !indexed.humanNotes.some(note => note.path === draft.source)) {
      throw new Error('That Human source is not in the current vault.')
    }
    if (previous !== undefined && !indexed.planning[workspace].some(record =>
      record.id === (previous as typeof record | null)?.id && record.revision === (previous as typeof record | null)?.revision)) {
      throw new Error('That planner record is no longer current. Refresh the vault and try again.')
    }
    savingPlanner = true
    try {
      const { id, record } = await changePlanning(root, workspace, draft, previous, readPlanning)
      const original = indexed.planning[workspace].find(item => item.id === id)
      const records = indexed.planning[workspace].filter(item => item.id !== id)
      if (record) records.push(record)
      if (original) scan.notes.delete(original.path)
      if (record) scan.notes.add(record.path)
      refresh = undefined
      scan.snapshot = { ...indexed, planning: { ...indexed.planning, [workspace]: records } }
      current = scan
      return scan.snapshot
    } finally {
      savingPlanner = false
    }
  }
  ipcMain.handle('vault:save-planning', (event, workspace: unknown, input: unknown, previous: unknown) => {
    authorize(event)
    return mutatePlanning(workspace, input, previous, false)
  })
  ipcMain.handle('vault:remove-planning', (event, workspace: unknown, previous: unknown) => {
    authorize(event)
    return mutatePlanning(workspace, null, previous, true)
  })

  configureWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) configureWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
