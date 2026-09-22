import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Tray } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { initialState, type AppState } from '../shared/contracts';
import { Assistant } from './codex/assistant';
import { CodexRpc } from './codex/rpc';
import { captureSelectedWindow, listLeagueWindows } from './capture';
import { LcuTransport } from './lcu/transport';
import { QueueController } from './lcu/queue-controller';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let state: AppState = initialState();
let leagueDirectory: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let codexProcess: ChildProcessWithoutNullStreams | null = null;
let assistant: Assistant | null = null;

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

async function getAssistant(): Promise<Assistant> {
  if (assistant) return assistant;
  const cwd = path.join(app.getPath('userData'), 'assistant');
  await mkdir(cwd, { recursive: true });
  const child = spawn('codex', ['app-server'], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const rpc = new CodexRpc(line => child.stdin.write(line));
  child.stdout.on('data', (data: Buffer) => rpc.feed(data));
  child.on('error', error => { assistant = null; codexProcess = null; rpc.failAll(new Error(`Não foi possível iniciar o Codex: ${error.message}`)); });
  child.on('exit', () => { assistant = null; codexProcess = null; rpc.failAll(new Error('O processo do Codex foi encerrado.')); });
  codexProcess = child;
  assistant = new Assistant(rpc, cwd);
  return assistant;
}

async function askAssistant(value: unknown, sourceId?: unknown): Promise<void> {
  if (typeof value !== 'string' || !value.trim() || value.length > 4000) throw new Error('Escreva uma mensagem de até 4000 caracteres.');
  if (sourceId !== undefined && (typeof sourceId !== 'string' || !sourceId)) throw new Error('Selecione uma janela válida.');
  if (state.busy) throw new Error('Aguarde a resposta atual.');
  const text = value.trim();
  state = { ...state, busy: true, error: null, messages: [...state.messages, { role: 'user', text }] };
  publishState();
  try {
    let response: string;
    if (sourceId === undefined) response = await (await getAssistant()).ask(text);
    else {
      const shot = await captureSelectedWindow(sourceId as string);
      try { response = await (await getAssistant()).ask(text, shot.path); }
      finally { await shot.cleanup(); }
    }
    state = { ...state, messages: [...state.messages, { role: 'assistant', text: response }] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state = { ...state, error: message, messages: [...state.messages, { role: 'error', text: message }] };
  } finally {
    state = { ...state, busy: false };
    publishState();
  }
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
  ipcMain.handle('capture:list-windows', () => listLeagueWindows());
  ipcMain.handle('queue:start', async (_event, queueId: number) => {
    if (!Number.isSafeInteger(queueId)) throw new Error('Selecione uma fila válida.');
    await controller.startQueue(queueId);
  });
  ipcMain.handle('queue:autoaccept', (_event, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new Error('Valor inválido para Autoaccept.');
    controller.setAutoaccept(enabled);
  });
  ipcMain.handle('assistant:ask', (_event, text: unknown) => askAssistant(text));
  ipcMain.handle('assistant:analyze', (_event, text: unknown, sourceId: unknown) => askAssistant(text, sourceId));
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
  codexProcess?.kill();
});
