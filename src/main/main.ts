import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Tray } from 'electron';
import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { initialState, type AppState } from '../shared/contracts';
import { LcuTransport } from './lcu/transport';
import { QueueController } from './lcu/queue-controller';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let state: AppState = initialState();
let leagueDirectory: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;

const settingsFile = () => path.join(app.getPath('userData'), 'league-directory.json');
const defaultDirectories = [
  'C:\\Riot Games\\League of Legends',
  'C:\\Program Files\\Riot Games\\League of Legends',
];

async function locateLeagueDirectory(): Promise<string | null> {
  if (leagueDirectory) return leagueDirectory;
  try {
    const saved = JSON.parse(await readFile(settingsFile(), 'utf8')) as { directory?: string };
    if (saved.directory) { leagueDirectory = saved.directory; return leagueDirectory; }
  } catch { /* No saved directory. */ }
  for (const directory of defaultDirectories) {
    try { await access(path.join(directory, 'lockfile')); leagueDirectory = directory; return directory; }
    catch { /* Try the next location. */ }
  }
  return null;
}

const lcu = new LcuTransport(async () => {
  const directory = await locateLeagueDirectory();
  if (!directory) throw new Error('Pasta do League não encontrada.');
  return readFile(path.join(directory, 'lockfile'), 'utf8');
});

const controller = new QueueController(lcu);
controller.onChange(snapshot => {
  state = { ...state, ...snapshot };
  publishState();
});

async function pollClient(): Promise<void> { await controller.refresh(); }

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
  ipcMain.handle('client:choose-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'], title: 'Selecione a pasta League of Legends' });
    if (result.canceled || !result.filePaths[0]) return;
    leagueDirectory = result.filePaths[0];
    await writeFile(settingsFile(), JSON.stringify({ directory: leagueDirectory }), 'utf8');
    await pollClient();
    if (state.client === 'offline') { state = { ...state, error: 'Não foi possível conectar à pasta escolhida.' }; publishState(); }
  });
  ipcMain.handle('capture:list-windows', () => []);
  ipcMain.handle('queue:start', async (_event, queueId: number) => {
    if (!Number.isSafeInteger(queueId)) throw new Error('Selecione uma fila válida.');
    await controller.startQueue(queueId);
  });
  ipcMain.handle('queue:autoaccept', (_event, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new Error('Valor inválido para Autoaccept.');
    controller.setAutoaccept(enabled);
  });
  ipcMain.handle('assistant:ask', () => { throw new Error('Assistente ainda não conectado.'); });
  ipcMain.handle('assistant:analyze', () => { throw new Error('Assistente ainda não conectado.'); });
}

app.whenReady().then(() => {
  bindIpc(); makeWindow(); makeTray();
  void pollClient();
  pollTimer = setInterval(() => { void pollClient(); }, 1000);
});
app.on('before-quit', () => {
  quitting = true;
  if (pollTimer) clearInterval(pollTimer);
  controller.stop();
});
