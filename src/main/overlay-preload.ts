import { contextBridge, ipcRenderer } from 'electron';
import type { LiveTip, OfferMark, OverlayApi } from '../shared/contracts';

// The overlay pages only receive tips and augment marks: no other IPC is reachable from them.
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
  onOffer: callback => {
    const listener = (_event: Electron.IpcRendererEvent, marks: OfferMark[] | null) => callback(marks);
    ipcRenderer.on('overlay:offer', listener);
    return () => ipcRenderer.removeListener('overlay:offer', listener);
  },
};

contextBridge.exposeInMainWorld('parcaOverlay', api);
