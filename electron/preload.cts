import { contextBridge, ipcRenderer } from 'electron'
import type { VaultApi } from '../shared/contracts.js' with { 'resolution-mode': 'import' }

const vault: VaultApi = {
  snapshot: () => ipcRenderer.invoke('vault:snapshot'),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  openNote: path => ipcRenderer.invoke('vault:open', path),
  openVideo: id => ipcRenderer.invoke('vault:open-video', id),
  projects: () => ipcRenderer.invoke('vault:projects'),
  savePlanning: (workspace, input, previous) => ipcRenderer.invoke('vault:save-planning', workspace, input, previous),
  removePlanning: (workspace, record) => ipcRenderer.invoke('vault:remove-planning', workspace, record),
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
    githubProfile: () => ipcRenderer.invoke('settings:github-profile'),
    signIn: () => ipcRenderer.invoke('settings:github-sign-in'),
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
    openGitHubProfile: () => ipcRenderer.invoke('settings:open-github-profile'),
    appInfo: () => ipcRenderer.invoke('settings:app-info'),
    openAboutLink: link => ipcRenderer.invoke('settings:open-about-link', link),
    notify: kind => ipcRenderer.invoke('settings:notify', kind),
  },
}

contextBridge.exposeInMainWorld('vault', vault)
