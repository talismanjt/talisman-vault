import { contextBridge, ipcRenderer } from 'electron'
import type { VaultApi } from '../shared/contracts.js' with { 'resolution-mode': 'import' }

const vault: VaultApi = {
  snapshot: () => ipcRenderer.invoke('vault:snapshot'),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  openNote: path => ipcRenderer.invoke('vault:open', path),
}

contextBridge.exposeInMainWorld('vault', vault)
