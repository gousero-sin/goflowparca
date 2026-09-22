import { app, BrowserWindow, ipcMain, Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';
import { initialState, type AppState } from '../shared/contracts';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let state: AppState = initialState();

function publishState(): void {
  mainWindow?.webContents.send('app:state', structuredClone(state));
}

function makeWindow(): void {
  mainWindow = new BrowserWindow({
    width: 460, height: 740, minWidth: 420, minHeight: 600,
    title: 'LeagueParça', backgroundColor: '#111720', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('close', event => {
    if (!quitting) { event.preventDefault(); mainWindow?.hide(); }
  });
  mainWindow.webContents.on('did-finish-load', publishState);
}

function makeTray(): void {
  const icon = nativeImage.createFromDataURL('data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" rx="4" fill="#28cbb6"/><path d="M4 4h4a4 4 0 010 8H4z" fill="#10212b"/></svg>'));
  tray = new Tray(icon);
  tray.setToolTip('LeagueParça');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar', click: () => mainWindow?.show() },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('double-click', () => mainWindow?.show());
}

function bindIpc(): void {
  ipcMain.handle('app:get-state', () => structuredClone(state));
  ipcMain.handle('client:choose-directory', () => undefined);
  ipcMain.handle('capture:list-windows', () => []);
  ipcMain.handle('queue:start', () => { throw new Error('Cliente do LoL ainda não conectado.'); });
  ipcMain.handle('queue:autoaccept', () => { state = { ...state, autoaccept: false }; publishState(); });
  ipcMain.handle('assistant:ask', () => { throw new Error('Assistente ainda não conectado.'); });
  ipcMain.handle('assistant:analyze', () => { throw new Error('Assistente ainda não conectado.'); });
}

app.whenReady().then(() => { bindIpc(); makeWindow(); makeTray(); });
app.on('before-quit', () => { quitting = true; });
