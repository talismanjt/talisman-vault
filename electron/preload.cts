import { contextBridge, ipcRenderer } from 'electron'
import type { VaultApi } from '../shared/contracts.js' with { 'resolution-mode': 'import' }

const vault: VaultApi = {
  snapshot: () => ipcRenderer.invoke('vault:snapshot'),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  openNote: path => ipcRenderer.invoke('vault:open', path),
  openVideo: id => ipcRenderer.invoke('vault:open-video', id),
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
    syncRepository: apply => ipcRenderer.invoke('settings:sync-repository', apply),
    release: () => ipcRenderer.invoke('settings:release'),
    openReleases: () => ipcRenderer.invoke('settings:open-releases'),
    appInfo: () => ipcRenderer.invoke('settings:app-info'),
    openAboutLink: link => ipcRenderer.invoke('settings:open-about-link', link),
    notify: kind => ipcRenderer.invoke('settings:notify', kind),
  },
}

contextBridge.exposeInMainWorld('vault', vault)
