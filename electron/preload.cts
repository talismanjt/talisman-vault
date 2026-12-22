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
}

contextBridge.exposeInMainWorld('vault', vault)
