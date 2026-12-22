import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { knownNoteUri, scanVault, validateVault } from './vault.js'

const renderer = fileURLToPath(new URL('../../renderer/index.html', import.meta.url))
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url))
type Scan = Awaited<ReturnType<typeof scanVault>>
let root: string | undefined
let current: Scan | undefined
let refresh: Promise<Scan> | undefined
let choosing = false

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
    if (choosing) return current?.snapshot ?? null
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

  configureWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) configureWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
