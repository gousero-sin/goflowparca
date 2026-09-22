import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, CaptureWindow, LeagueParcaApi } from '../shared/contracts';

const api: LeagueParcaApi = {
  getState: () => ipcRenderer.invoke('app:get-state') as Promise<AppState>,
  chooseLeagueDirectory: () => ipcRenderer.invoke('client:choose-directory') as Promise<void>,
  listWindows: () => ipcRenderer.invoke('capture:list-windows') as Promise<CaptureWindow[]>,
  startQueue: (queueId) => ipcRenderer.invoke('queue:start', queueId) as Promise<void>,
  setAutoaccept: (enabled) => ipcRenderer.invoke('queue:autoaccept', enabled) as Promise<void>,
  sendMessage: (value) => ipcRenderer.invoke('assistant:ask', value) as Promise<void>,
  analyzeScreen: (value, sourceId) => ipcRenderer.invoke('assistant:analyze', value, sourceId) as Promise<void>,
  onState: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state);
    ipcRenderer.on('app:state', listener);
    return () => ipcRenderer.removeListener('app:state', listener);
  },
};

contextBridge.exposeInMainWorld('leagueParca', api);
