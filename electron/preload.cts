import { contextBridge, ipcRenderer } from 'electron'
import type { VaultApi } from '../shared/contracts.js' with { 'resolution-mode': 'import' }

const vault: VaultApi = {
  attachment: (vaultId, sourcePath, target) => ipcRenderer.invoke('vault:attachment', vaultId, sourcePath, target),
  batchHistory: (workspace, vaultId) => ipcRenderer.invoke('vault:batch-history', workspace, vaultId),
  changeBatch: (workspace, vaultId, items, change) => ipcRenderer.invoke('vault:change-batch', workspace, vaultId, items, change),
  undoBatch: (workspace, vaultId, batchId, revision) => ipcRenderer.invoke('vault:undo-batch', workspace, vaultId, batchId, revision),
  watchState: vaultId => ipcRenderer.invoke('vault:watch-state', vaultId),
  removeWatches: (vaultId, entries) => ipcRenderer.invoke('vault:remove-watches', vaultId, entries),
  undoWatches: (vaultId, archiveId) => ipcRenderer.invoke('vault:undo-watches', vaultId, archiveId),
  setDesktopGlass: enabled => ipcRenderer.invoke('window:glass', enabled),
  onMaterialChange: handler => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof handler>[0]) => handler(state)
    ipcRenderer.on('window:material', listener)
    return () => ipcRenderer.removeListener('window:material', listener)
  },
  snapshot: () => ipcRenderer.invoke('vault:snapshot'),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  createStarter: () => ipcRenderer.invoke('vault:starter'),
  readMemory: (vaultId, workspace) => ipcRenderer.invoke('memory:read', vaultId, workspace),
  changeMemory: (vaultId, workspace, change) => ipcRenderer.invoke('memory:change', vaultId, workspace, change),
  sharedBriefs: vaultId => ipcRenderer.invoke('briefs:read', vaultId),
  changeBrief: (vaultId, change) => ipcRenderer.invoke('briefs:change', vaultId, change),
  reviewSharing: () => ipcRenderer.invoke('briefs:review'),
  stopSharing: (vaultId, id) => ipcRenderer.invoke('briefs:stop', vaultId, id),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  openNote: (path, vaultId) => ipcRenderer.invoke('vault:open', path, vaultId),
  openVault: vaultId => ipcRenderer.invoke('vault:open-root', vaultId),
  openVideo: id => ipcRenderer.invoke('vault:open-video', id),
  projects: () => ipcRenderer.invoke('vault:projects'),
  chooseCodeFolder: vaultId => ipcRenderer.invoke('vault:choose-code-folder', vaultId),
  addCodingProject: (vaultId, input) => ipcRenderer.invoke('vault:add-coding-project', vaultId, input),
  changeTask: (vaultId, input) => ipcRenderer.invoke('vault:change-task', vaultId, input),
  savePlanning: (workspace, vaultId, input, previous) => ipcRenderer.invoke('vault:save-planning', workspace, vaultId, input, previous),
  removePlanning: (workspace, vaultId, record) => ipcRenderer.invoke('vault:remove-planning', workspace, vaultId, record),
  archivedPlanning: (workspace, vaultId) => ipcRenderer.invoke('vault:archived-planning', workspace, vaultId),
  restorePlanning: (workspace, vaultId, archiveId) => ipcRenderer.invoke('vault:restore-planning', workspace, vaultId, archiveId),
  utilities: {
    storage: () => ipcRenderer.invoke('settings:storage'),
    memory: () => ipcRenderer.invoke('settings:memory'),
    backup: vaultId => ipcRenderer.invoke('settings:backup', vaultId),
    lastBackup: () => ipcRenderer.invoke('settings:last-backup'),
    backupStatus: () => ipcRenderer.invoke('settings:backup-status'),
    setBackupSchedule: request => ipcRenderer.invoke('settings:set-backup-schedule', request),
    onBackupChanged: change => {
      const listener = () => change()
      ipcRenderer.on('settings:backup-changed', listener)
      return () => ipcRenderer.removeListener('settings:backup-changed', listener)
    },
    revealBackup: reference => ipcRenderer.invoke('settings:reveal-backup', reference),
    recoverBackup: reference => ipcRenderer.invoke('settings:recover-backup', reference),
    repository: () => ipcRenderer.invoke('settings:repository'),
    chooseRepository: () => ipcRenderer.invoke('settings:choose-repository'),
    syncSource: () => ipcRenderer.invoke('settings:sync-source'),
    downloadUpdate: version => ipcRenderer.invoke('settings:download-update', version),
    cancelDownload: () => ipcRenderer.invoke('settings:cancel-download'),
    revealDownload: () => ipcRenderer.invoke('settings:reveal-download'),
    downloadState: () => ipcRenderer.invoke('settings:download-state'),
    onDownloadState: change => {
      const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof change>[0]) => change(state)
      ipcRenderer.on('settings:download-state', listener)
      return () => ipcRenderer.removeListener('settings:download-state', listener)
    },
    release: () => ipcRenderer.invoke('settings:release'),
    openReleases: () => ipcRenderer.invoke('settings:open-releases'),
    githubAccount: () => ipcRenderer.invoke('settings:github-account'),
    signIn: id => ipcRenderer.invoke('settings:github-sign-in', id),
    cancelSignIn: id => ipcRenderer.invoke('settings:github-cancel', id),
    openGitHubDevice: id => ipcRenderer.invoke('settings:github-device', id),
    connectSource: () => ipcRenderer.invoke('settings:connect-source'),
    onSourceProgress: change => {
      const listener = (_event: Electron.IpcRendererEvent, progress: Parameters<typeof change>[0]) => change(progress)
      ipcRenderer.on('settings:source-progress', listener)
      return () => ipcRenderer.removeListener('settings:source-progress', listener)
    },
    autoUpdate: () => ipcRenderer.invoke('settings:auto-update'),
    setAutoUpdate: value => ipcRenderer.invoke('settings:set-auto-update', value),
    onUpdateEvent: change => {
      const listener = (_event: Electron.IpcRendererEvent, update: Parameters<typeof change>[0]) => change(update)
      ipcRenderer.on('settings:update-event', listener)
      return () => ipcRenderer.removeListener('settings:update-event', listener)
    },
    openGitHubProfile: login => ipcRenderer.invoke('settings:open-github-profile', login),
    appInfo: () => ipcRenderer.invoke('settings:app-info'),
    openAboutLink: link => ipcRenderer.invoke('settings:open-about-link', link),
    notify: kind => ipcRenderer.invoke('settings:notify', kind),
  },
}

contextBridge.exposeInMainWorld('vault', vault)
