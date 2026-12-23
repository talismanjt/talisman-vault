import { contextBridge, ipcRenderer } from 'electron'
import type { VaultApi } from '../shared/contracts.js' with { 'resolution-mode': 'import' }

const vault: VaultApi = {
  snapshot: () => ipcRenderer.invoke('vault:snapshot'),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  openNote: (path, vaultId) => ipcRenderer.invoke('vault:open', path, vaultId),
  openVault: vaultId => ipcRenderer.invoke('vault:open-root', vaultId),
  openVideo: id => ipcRenderer.invoke('vault:open-video', id),
  projects: () => ipcRenderer.invoke('vault:projects'),
  savePlanning: (workspace, vaultId, input, previous) => ipcRenderer.invoke('vault:save-planning', workspace, vaultId, input, previous),
  removePlanning: (workspace, vaultId, record) => ipcRenderer.invoke('vault:remove-planning', workspace, vaultId, record),
  archivedPlanning: (workspace, vaultId) => ipcRenderer.invoke('vault:archived-planning', workspace, vaultId),
  restorePlanning: (workspace, vaultId, archiveId) => ipcRenderer.invoke('vault:restore-planning', workspace, vaultId, archiveId),
  utilities: {
    storage: () => ipcRenderer.invoke('settings:storage'),
    memory: () => ipcRenderer.invoke('settings:memory'),
    backup: () => ipcRenderer.invoke('settings:backup'),
    lastBackup: () => ipcRenderer.invoke('settings:last-backup'),
    revealBackup: () => ipcRenderer.invoke('settings:reveal-backup'),
    recoverBackup: () => ipcRenderer.invoke('settings:recover-backup'),
    repository: () => ipcRenderer.invoke('settings:repository'),
    chooseRepository: () => ipcRenderer.invoke('settings:choose-repository'),
    update: () => ipcRenderer.invoke('settings:update'),
    release: () => ipcRenderer.invoke('settings:release'),
    openReleases: () => ipcRenderer.invoke('settings:open-releases'),
    githubAccount: () => ipcRenderer.invoke('settings:github-account'),
    signIn: () => ipcRenderer.invoke('settings:github-sign-in'),
    cancelSignIn: () => ipcRenderer.invoke('settings:github-cancel'),
    openGitHubDevice: () => ipcRenderer.invoke('settings:github-device'),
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
