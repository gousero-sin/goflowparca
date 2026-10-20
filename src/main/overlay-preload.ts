import { contextBridge, ipcRenderer } from 'electron';
import type { LiveTip, OverlayApi } from '../shared/contracts';

// The overlay page only receives tips: no other IPC is reachable from it.
const api: OverlayApi = {
  onTip: callback => {
    const listener = (_event: Electron.IpcRendererEvent, tip: LiveTip, speak: unknown) => callback(tip, speak === true);
    ipcRenderer.on('overlay:tip', listener);
    return () => ipcRenderer.removeListener('overlay:tip', listener);
  },
  onDismiss: callback => {
    const listener = (_event: Electron.IpcRendererEvent, kind: LiveTip['kind']) => callback(kind);
    ipcRenderer.on('overlay:dismiss', listener);
    return () => ipcRenderer.removeListener('overlay:dismiss', listener);
  },
};

contextBridge.exposeInMainWorld('parcaOverlay', api);
