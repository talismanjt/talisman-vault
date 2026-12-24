import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, powerMonitor, shell } from 'electron'
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { knownNoteUri, scanVault, validateVault } from './vault.js'
import {
  changePlanning, isPlanningWorkspace, listArchivedPlanning, parsePlanningDraft, planningRevision, planningWorkspaces, recoverPlanning, restorePlanning,
} from './planning.js'
import { planningStatuses, type PlanningWorkspace, type PlanningBatchItem, type WatchSelection } from '../shared/contracts.js'
import { changeBatch, batchHistory, undoBatch } from './planner-batch.js'
import { watchState, removeWatches, undoWatches } from './watch-recovery.js'
import { pending as pendingWatch } from './watch-files.js'
import { registerSettings } from './settings.js'
import { validateLinks } from '../shared/planning-details.js'
import { readAttachment } from './attachments.js'
import { CodingProjects } from './coding-projects.js'
import { ProjectTasks } from './project-tasks.js'
import { recoverTasks } from './task-journal.js'
import { createStarterVault, StarterError } from './starter.js'
import { ProfileMemory } from './profile-memory.js'
import { ProjectBriefs } from './briefs.js'
import type { BriefChange, MemoryChange } from '../shared/memory.js'

const renderer = fileURLToPath(new URL('../../renderer/index.html', import.meta.url))
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url))
type Scan = Awaited<ReturnType<typeof scanVault>>
let root: string | undefined
let current: Scan | undefined
let refresh: Promise<Scan> | undefined
let choosing = false
let changingVault = false
let historyReads = Promise.resolve()
function readHistory<T>(read: () => Promise<T>) {
  const request = historyReads.then(read)
  historyReads = request.then(() => {}, () => {})
  return request
}

const settingsPath = () => join(app.getPath('userData'), 'vault-location.json')
const codingProjects = new CodingProjects(app.getPath('userData'))
const projectTasks = new ProjectTasks(app.getPath('userData'))
const memory = new ProfileMemory(app.getPath('userData'))
const resources = app.isPackaged ? process.resourcesPath : app.getAppPath()
const briefs = new ProjectBriefs(memory, join(resources, app.isPackaged ? '' : 'integrations', 'talisman-briefs.mjs'),
  text => clipboard.writeText(text))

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
  // An interrupted transaction may have changed history before publishing its log.
  const pending = await lstat(join(validated, pendingWatch)).catch(error => error.code === 'ENOENT' ? null : true)
  let watchConflict = false
  if (pending) {
    try { await watchState(validated) } catch { watchConflict = true }
  }
  let taskConflict = false
  try { await recoverTasks(validated, app.getPath('userData')) } catch { taskConflict = true }
  return finishScan(await scanVault(validated), blocked, watchConflict, taskConflict)
}

async function finishScan(scan: Scan, blocked: Partial<Record<PlanningWorkspace, string>>, watchConflict: boolean, taskConflict = false) {
  await codingProjects.restore(scan)
  if (taskConflict) {
    for (const project of scan.plannerProjects) delete project.indexRevision
    scan.snapshot.diagnostics?.push({ path: '01 Machine/Projects', kind: 'conflict',
      reason: 'Project editing is paused. Keep the task, Tasks.md and hidden .talisman files together. Review external changes and refresh.' })
  }
  if (watchConflict) scan.snapshot.diagnostics?.push({ path: '01 Machine/Workflows/YouTube Import',
    kind: 'conflict', reason: 'Watch history may be incomplete. Check the importer and recovery files, then refresh.' })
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
  if (changingVault || choosing) return current?.snapshot ?? null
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

const glassRequests = new WeakMap<BrowserWindow, boolean>()
function applyMaterial(window: BrowserWindow) {
  const reduceTransparency = nativeTheme.prefersReducedTransparency || nativeTheme.shouldUseHighContrastColors
  let desktop = process.platform === 'darwin' && !reduceTransparency && glassRequests.get(window) === true
  if (process.platform === 'darwin') {
    try { window.setVibrancy(desktop ? 'under-window' : null) }
    catch { desktop = false }
  }
  window.setBackgroundColor(desktop ? '#00000000' : '#15130c')
  return { desktop, reduceTransparency, onBattery: powerMonitor.isOnBatteryPower() }
}

function configureWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#15130C',
    visualEffectState: 'followWindow',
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
  const refreshMaterial = () => {
    if (!window.isDestroyed() && !contents.isDestroyed()) contents.send('window:material', applyMaterial(window))
  }
  nativeTheme.on('updated', refreshMaterial)
  powerMonitor.on('on-battery', refreshMaterial)
  powerMonitor.on('on-ac', refreshMaterial)
  window.on('closed', () => {
    nativeTheme.off('updated', refreshMaterial)
    powerMonitor.off('on-battery', refreshMaterial)
    powerMonitor.off('on-ac', refreshMaterial)
  })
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
  ipcMain.handle('window:glass', (event, enabled: unknown) => {
    const window = authorize(event)
    if (typeof enabled !== 'boolean') throw new Error('Invalid appearance setting.')
    glassRequests.set(window, enabled)
    return applyMaterial(window)
  })

  ipcMain.handle('vault:snapshot', event => {
    authorize(event)
    return snapshot()
  })
  ipcMain.handle('vault:refresh', event => {
    authorize(event)
    return snapshot(true)
  })
  async function choose(event: Electron.IpcMainInvokeEvent, starter: boolean) {
    const window = authorize(event)
    if (choosing || changingVault) return current?.snapshot ?? null
    choosing = true
    let created = false
    try {
      const result = await dialog.showOpenDialog(window, {
        title: starter ? 'Create Talisman Starter outside your vault' : 'Connect your Obsidian vault',
        ...(starter && { buttonLabel: 'Create starter here', message: 'Create a new Talisman Starter folder with fictional notes here.' }),
        properties: ['openDirectory'],
        defaultPath: starter ? undefined : root,
      })
      if (result.canceled || !result.filePaths[0] || window.isDestroyed()) return current?.snapshot ?? null
      if (refresh) await refresh.catch(() => {})
      const selected = starter ? await createStarterVault(result.filePaths[0], join(resources, 'starter-vault')) : result.filePaths[0]
      created = starter
      const connected = await connect(selected)
      const path = settingsPath()
      await writeFile(`${path}.tmp`, JSON.stringify(connected.root), { mode: 0o600 })
      await rename(`${path}.tmp`, path)
      root = connected.root
      codingProjects.clear()
      projectTasks.clear()
      current = connected
      refresh = undefined
      return connected.snapshot
    } catch (error) {
      if (created) return { starterError: 'connect' }
      if (starter) return { starterError: error instanceof StarterError ? error.code : 'destination' }
      throw new Error('Could not connect. Choose the vault folder that contains 00 Human and 01 Machine.', { cause: error })
    } finally {
      choosing = false
    }
  }
  ipcMain.handle('vault:choose', event => choose(event, false))
  ipcMain.handle('vault:starter', event => choose(event, true))
  ipcMain.handle('vault:attachment', async (event, vaultId: unknown, path: unknown, target: unknown) => {
    authorize(event)
    const scan = current
    if (!scan || scan.snapshot.vaultId !== vaultId || choosing || typeof path !== 'string' || !/\.md$/i.test(path)
      || typeof target !== 'string' || !target || target.length > 1024) throw new Error('Check the selected note.')
    const notes = path.startsWith('00 Human/') ? scan.snapshot.humanNotes : scan.snapshot.machineNotes
    const source = notes?.find(note => note.path === path)
    if (!source) throw new Error('Refresh the selected note.')
    try {
      const data = await readAttachment(scan.root, source.path, source.body, target)
      if (choosing || current !== scan) throw new Error()
      return data
    } catch { throw new Error('Image unavailable. Check the original in Obsidian.') }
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
  function projectTarget(vaultId: unknown) {
    if (!current || current.root !== root || current.snapshot.vaultId !== vaultId) throw new Error('Check the connected vault.')
    if (choosing || changingVault) throw new Error('Another vault change is in progress.')
    return current
  }
  ipcMain.handle('memory:read', async (event, vaultId: string, workspace: PlanningWorkspace) => {
    authorize(event)
    projectTarget(vaultId)
    const state = await memory.read(vaultId, workspace)
    if (current?.snapshot.vaultId !== vaultId) throw new Error('Check the connected vault.')
    return state
  })
  ipcMain.handle('memory:change', async (event, vaultId: string, workspace: PlanningWorkspace, input: MemoryChange) => {
    authorize(event)
    const { snapshot } = projectTarget(vaultId)
    if (input?.kind === 'add' && input.source) {
      const notes = workspace === 'Human' ? snapshot.humanNotes : snapshot.machineNotes
      if (!notes?.some(note => note.path === input.source?.path)) throw new Error('Refresh this source before saving it.')
    }
    changingVault = true
    try { return await memory.change(vaultId, workspace, input) }
    finally { changingVault = false }
  })
  ipcMain.handle('briefs:read', async (event, vaultId: string) => {
    authorize(event)
    projectTarget(vaultId)
    const state = await briefs.read(vaultId)
    if (current?.snapshot.vaultId !== vaultId) throw new Error('Check the connected vault.')
    return state
  })
  ipcMain.handle('briefs:review', event => {
    authorize(event)
    return memory.reviewSharing()
  })
  ipcMain.handle('briefs:stop', async (event, vaultId: string, id: string) => {
    authorize(event)
    await memory.revoke(vaultId, id)
  })
  ipcMain.handle('briefs:change', async (event, vaultId: string, input: BriefChange) => {
    const window = authorize(event)
    const scan = projectTarget(vaultId)
    changingVault = true
    try {
      return await briefs.change(scan, input, async (project, markdown) => {
        const answer = await dialog.showMessageBox(window, {
          type: 'question', message: `Share this snapshot of ${project} with MCP?`,
          detail: `This replaces any earlier snapshot for this project. Connected clients can read all shared briefs for this vault and may send them to a model provider.\n\n${markdown}`,
          buttons: ['Share with MCP', 'Cancel'], defaultId: 1, cancelId: 1,
        })
        return answer.response === 0 && !window.isDestroyed()
      })
    } finally { changingVault = false }
  })
  function finishProject(scan: Scan, result: Scan) {
    // Project writes never run unrelated recovery or clear other edit locks.
    const conflicted = (path: string) => !!scan.snapshot.diagnostics?.some(issue => issue.kind === 'conflict' && issue.path === path)
    return finishScan(result, { ...scan.snapshot.planningBlocked }, conflicted('01 Machine/Workflows/YouTube Import'), conflicted('01 Machine/Projects'))
  }
  ipcMain.handle('vault:change-task', async (event, vaultId: unknown, input: unknown) => {
    authorize(event)
    const scan = projectTarget(vaultId)
    changingVault = true
    const priorScan = refresh
    refresh = undefined
    try {
      await priorScan?.catch(() => {})
      const { result, receipt } = await projectTasks.change(scan, input)
      current = await finishProject(scan, result)
      return { snapshot: current.snapshot, receipt }
    } finally { changingVault = false }
  })
  ipcMain.handle('vault:choose-code-folder', async (event, vaultId: unknown) => {
    const window = authorize(event)
    const scan = projectTarget(vaultId)
    choosing = true
    try {
      const result = await dialog.showOpenDialog(window, {
        title: 'Choose a local code folder for context only', properties: ['openDirectory'],
      })
      if (result.canceled || window.isDestroyed()) return null
      return await codingProjects.choose(scan, result.filePaths[0])
    } catch {
      throw new Error('Choose a local code folder outside the vault.')
    } finally { choosing = false }
  })
  ipcMain.handle('vault:add-coding-project', async (event, vaultId: unknown, input: unknown) => {
    const window = authorize(event)
    const scan = projectTarget(vaultId)
    changingVault = true
    const priorScan = refresh
    refresh = undefined
    try {
      await priorScan?.catch(() => {})
      const result = await codingProjects.add(scan, input, async detail => {
        const decision = await dialog.showMessageBox(window, {
          type: 'question', message: 'Add this coding project?', detail,
          buttons: ['Add project', 'Cancel'], defaultId: 1, cancelId: 1,
        })
        return decision.response === 0 && !window.isDestroyed()
      })
      current = await finishProject(scan, result)
      return current.snapshot
    } finally { changingVault = false }
  })
  ipcMain.handle('vault:open-video', async (event, id: unknown) => {
    authorize(event)
    if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)
      || !current?.snapshot.videos.some(video => video.id === id)) {
      throw new Error('That video is not in the current vault index.')
    }
    await shell.openExternal(`https://www.youtube.com/watch?v=${id}`)
  })

  async function withWatchStore<T>(event: Electron.IpcMainInvokeEvent, vaultId: unknown, action: (path: string) => Promise<T>) {
    authorize(event)
    const scan = current
    if (!scan || scan.snapshot.vaultId !== vaultId || scan.root !== root) throw new Error('Check the connected vault.')
    if (choosing || changingVault) throw new Error('Another vault change is in progress.')
    changingVault = true
    try {
      if (refresh) await refresh.catch(() => {})
      if (current?.root !== scan.root || await validateVault(scan.root) !== scan.root) throw new Error('Check the connected vault.')
      return await action(scan.root)
    } finally {
      changingVault = false
    }
  }
  ipcMain.handle('vault:watch-state', (event, vaultId: unknown) => withWatchStore(event, vaultId, watchState))
  ipcMain.handle('vault:remove-watches', (event, vaultId: unknown, rows: unknown) =>
    withWatchStore(event, vaultId, path => {
      if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw new Error('Choose 1 to 1,000 watch records.')
      const seen = new Set<string>()
      const selection = rows.map((row): WatchSelection => {
        if (!row || typeof row !== 'object') throw new Error('Invalid watch selection.')
        const { id, day, revision } = row
        if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id) ||
            typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
            new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) !== day ||
            typeof revision !== 'string' || !revision || revision.length > 160 ||
            seen.has(`${day}:${id}`)) throw new Error('Invalid watch selection.')
        seen.add(`${day}:${id}`)
        return { id, day, revision }
      })
      return removeWatches(path, selection)
    }))
  ipcMain.handle('vault:undo-watches', (event, vaultId: unknown, archiveId: unknown) =>
    withWatchStore(event, vaultId, path => {
      if (typeof archiveId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(archiveId)) throw new Error('Invalid watch archive.')
      return undoWatches(path, archiveId)
    }))

  async function commitPlanning(scan: Scan, workspace: PlanningWorkspace,
    change: () => Promise<{ id: string; record: { revision: string } | null } | PlanningBatchItem[]>) {
    if (choosing || changingVault || current !== scan) throw new Error('Another vault change is in progress.')
    const reason = scan.snapshot.planningBlocked?.[workspace]
    if (reason) throw new Error(reason)
    changingVault = true
    // An earlier read must never replace the inventory built from the committed files.
    const priorScan = refresh
    refresh = undefined
    try {
      await priorScan?.catch(() => {})
      await historyReads
      const result = await change()
      try {
        current = await connect(scan.root)
        const actual = new Map(current.snapshot.planning[workspace].map(card => [card.id, card.revision]))
        const expected = Array.isArray(result) ? result : [{ id: result.id, revision: result.record?.revision }]
        if (current.snapshot.planningBlocked?.[workspace] || expected.some(item => actual.get(item.id) !== item.revision)) throw new Error()
        return !Array.isArray(result) && result.record
          ? { ...current.snapshot, savedCardId: result.id } : current.snapshot
      } catch {
        current = undefined
        throw new Error('The change was saved. Refresh the vault before making another change.')
      }
    } finally {
      changingVault = false
    }
  }
  function batchTarget(event: Electron.IpcMainInvokeEvent, vaultId: unknown, workspace: unknown) {
    authorize(event)
    if (!current || current.snapshot.vaultId !== vaultId || !isPlanningWorkspace(workspace)) throw new Error('Check the connected vault.')
    return { scan: current, workspace }
  }
  ipcMain.handle('vault:batch-history', async (event, area: unknown, vaultId: unknown) => {
    const { scan, workspace } = batchTarget(event, vaultId, area)
    const receipts = await readHistory(() => batchHistory(scan.root, workspace))
    if (current?.root !== scan.root) throw new Error('The connected vault changed.')
    return receipts
  })
  ipcMain.handle('vault:change-batch', (event, area: unknown, vaultId: unknown, rows: unknown, input: unknown) => {
    const { scan, workspace } = batchTarget(event, vaultId, area)
    if (!Array.isArray(rows) || !rows.length || rows.length > 100 || !input || typeof input !== 'object' ||
        Object.keys(input).length !== 1) throw new Error('Check the selected cards and action.')
    const action = 'status' in input ? planningStatuses.find(status => status === input.status) : undefined
    const day = 'scheduledDay' in input ? input.scheduledDay : null
    if (!action && (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))) throw new Error('Invalid planner change.')
    const revisions = new Map(scan.snapshot.planning[workspace].map(card => [card.id, card.revision]))
    const items = rows.map((row): PlanningBatchItem => {
      if (!row || typeof row.id !== 'string' || typeof row.revision !== 'string' || revisions.get(row.id) !== row.revision) {
        throw new Error('A selected card changed. Refresh and review your selection.')
      }
      revisions.delete(row.id)
      return { id: row.id, revision: row.revision }
    })
    return commitPlanning(scan, workspace, () => changeBatch(scan.root, workspace, items,
      action ? { status: action } : { scheduledDay: String(day) }))
  })
  ipcMain.handle('vault:undo-batch', (event, area: unknown, vaultId: unknown, id: unknown, revision: unknown) => {
    const { scan, workspace } = batchTarget(event, vaultId, area)
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid batch.')
    if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) throw new Error('Refresh the batch preview.')
    return commitPlanning(scan, workspace, () => undoBatch(scan.root, workspace, id, revision, scan.snapshot.planning[workspace]))
  })
  async function mutatePlanning(workspace: unknown, vaultId: unknown, input: unknown, previous: unknown, removing: boolean) {
    if (!root || !current || current.snapshot.vaultId !== vaultId || !isPlanningWorkspace(workspace)) throw new Error('Check the connected vault.')
    if (choosing || changingVault) throw new Error('Another vault change is in progress.')
    const scan = current
    const { snapshot: indexed, readPlanning } = scan
    const draft = removing ? null : parsePlanningDraft(input)
    const existing = indexed.planning[workspace].find(record =>
      record.id === (previous as typeof record | null)?.id && record.revision === (previous as typeof record | null)?.revision)
    if (draft?.source && (draft.source !== existing?.source ||
        (draft.sourceFragment && draft.sourceFragment !== existing?.sourceFragment)) &&
        !(workspace === 'Human' ? indexed.humanNotes : indexed.machineNotes)?.some(note => note.path === draft.source)) {
      throw new Error(`That ${workspace} source is not in the current vault.`)
    }
    if (draft?.linkedProject && draft.linkedProject !== existing?.linkedProject &&
        !scan.plannerProjects.some(project => `01 Machine/Projects/${project.name}` === draft.linkedProject)) {
      throw new Error('That project is unavailable. Refresh the vault and choose an indexed project.')
    }
    if (previous !== undefined && !existing) {
      throw new Error('That planner record is no longer current. Refresh the vault and try again.')
    }
    return commitPlanning(scan, workspace, async () => {
      if (draft) {
        for (const dependency of validateLinks(indexed.planning[workspace], draft, existing)) {
          const text = await readPlanning(dependency.path)
          if (text === null || planningRevision(text) !== dependency.revision) throw new Error('A dependency changed. Refresh the planner.')
        }
      }
      return changePlanning(scan.root, workspace, draft, previous, readPlanning)
    })
  }
  ipcMain.handle('vault:archived-planning', async (event, workspace: unknown, vaultId: unknown) => {
    authorize(event)
    const scan = current
    if (!scan || scan.snapshot.vaultId !== vaultId || !isPlanningWorkspace(workspace)) throw new Error('Check the connected vault.')
    const cards = await readHistory(() => listArchivedPlanning(scan.root, workspace))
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
