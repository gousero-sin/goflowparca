import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, Notification, protocol, screen, shell, Tray, type Rectangle } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { access, appendFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseBuildPlan } from './build-plan';
import { ClaudeAssistant, claudeEnv } from './ai/claude-cli';
import { GeminiAssistant, geminiRunner } from './ai/gemini-cli';
import { locateClaude, locateGemini } from './ai/locate';
import { aiProviders, AiProviders, isAiProvider, terminalCommand } from './ai/providers';
import { Assistant } from './codex/assistant';
import { locateCodex } from './codex/locate';
import { CodexRpc } from './codex/rpc';
import { captureSelectedWindow, findGameWindow, listLeagueWindows } from './capture';
import { clientChanges } from './client-changes';
import { BuildAdvisor } from './builds/advisor';
import { OpggClient } from './builds/opgg';
import { BuildLibrary } from './builds/library';
import { DataService } from './data-service';
import { AssetCache, assetPathOf, assetScheme, contentType } from './data/assets';
import { GameData } from './data/game-data';
import { BuildImporter, normalize } from './lcu/build-importer';
import { ClientDetailsReader } from './lcu/client-details';
import { MatchHistory } from './lcu/match-history';
import { Players } from './lcu/players';
import { PostGameReader, postGameText } from './lcu/post-game';
import { LcuTransport } from './lcu/transport';
import { readGameRect, readWindowMode } from './live/game-display';
import { AugmentWatch } from './live/augment-watch';
import { GameKeys, type GameKey } from './live/game-keys';
import type { ItemBook } from './live/live-coach';
import { readLiveGame } from './live/live-game';
import { LiveSession } from './live/live-session';
import { OfferWindow } from './live/offer-window';
import { OverlayWindow } from './live/overlay-window';
import { ScreenReader } from './live/screen-reader';
import { gameflowSlots, scoutReport, type ScoutSlot } from './live/scouting';
import { StatsCollector } from './stats/collector';
import { StatsStore } from './stats/store';
import type { AiProvider, AppSettings, AppState, BuildPart, LiveTip, Position, QueueGroup, ScoutReport } from '../shared/contracts';
import { queueGroup } from '../shared/queues';
import { tipChannels, tipLifetime } from '../shared/tips';
import { QueueController } from './lcu/queue-controller';
import { isSettingKey, isSettingValue, loadSettings, saveSettings } from './settings';
import { asciiUserAgent, keepOnTop, loginItem, shouldReveal } from './window-policy';
import { AppWorkflow } from './workflow';

// Icons of the game come through parca://asset/... (cached on disk): registered before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: assetScheme, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let leagueDirectory: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;
/** The running assistant: one provider at a time, started on the first question. */
type AiSession = { provider: AiProvider; assistant: { ask(text: string, imagePath?: string, options?: { effort?: 'low' | 'medium' | 'high' }): Promise<string>; reset?(): void }; stop(): void };
let aiSession: AiSession | null = null;
// Started by Windows at login: stay in the tray until the League client opens.
const startHidden = process.argv.includes('--hidden');

const statusNames: Record<AppState['client'], string> = {
  offline: 'Cliente desconectado', connected: 'Cliente conectado', queueing: 'Buscando partida',
  'ready-check': 'Partida encontrada', 'champ-select': 'Seleção de campeões', 'in-game': 'Em partida',
};

const userFile = (...parts: string[]) => path.join(app.getPath('userData'), ...parts);
const settingsFile = () => userFile('league-directory.json');
const preferencesFile = () => userFile('settings.json');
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
const details = new ClientDetailsReader(lcu);
const builds = new BuildImporter(lcu);
const history = new MatchHistory(lcu);
const players = new Players(lcu);
const gameData = new GameData(lcu, userFile('game-data'));
const store = new StatsStore(userFile('stats', 'games.ndjson'));
const library = new BuildLibrary(userFile('builds-library.json'));
const findClientWindow = async () => (await listLeagueWindows())[0]?.id ?? null;
const postGame = new PostGameReader(lcu);
const postGameStats = async (gameId: number) => {
  const summary = await postGame.read(gameId, await builds.names());
  return summary ? postGameText(summary, workflow.peek().game?.queueName ?? null) : null;
};
const queueName = (queueId: number) => workflow.peek().queues.find(queue => queue.id === queueId)?.name ?? null;
let data: DataService;
// OP.GG's ARAM tiers take one request per champion: kept on disk between runs.
const opggAramFile = userFile('opgg-aram.json');
const opgg = new OpggClient({ store: { read: () => readFile(opggAramFile, 'utf8').catch(() => null), write: text => writeFile(opggAramFile, text, 'utf8') } });
const advisor = new BuildAdvisor({ index: () => data.statsIndex(), data: gameData, players, library, opgg });
data = new DataService({
  store, data: gameData, players, history, library, advisor, queueName, opgg,
  pickable: async () => {
    const ids = await lcu.request('GET', '/lol-champ-select/v1/pickable-champion-ids');
    return Array.isArray(ids) ? ids.filter((id): id is number => Number.isSafeInteger(id) && id > 0) : null;
  },
});
// ARAM's tiers take a request per champion (~15 s the first time): fetched in the background, so the
// tier list and the bench swap are ready when needed. Kept on disk; a no-op while it is fresh or the client is closed.
const prefetchAram = () => void data.tierList('aram', null).catch(() => undefined);
setTimeout(prefetchAram, 20_000).unref();
setInterval(prefetchAram, 3 * 60 * 60_000).unref();
const collector = new StatsCollector({
  history, store,
  myPuuid: async () => (await players.me().catch(() => null))?.puuid ?? null,
  phase: () => controller.currentPhase(),
  patch: () => workflow.peek().patch,
  enabled: () => workflow.peek().settings.statsCollector,
  now: () => Date.now(),
  log: line => liveLog(line),
});

/** A finished match of mine: into the statistics now, and its result once the history has it. */
async function finished(gameId: number): Promise<{ win: boolean } | null> {
  collector.ownMatch(gameId);
  const me = (await players.me().catch(() => null))?.puuid;
  for (let attempt = 0; attempt < 12 && me; attempt++) {
    const game = await history.game(gameId).catch(() => null);
    const mine = game?.participants.find(participant => participant.puuid === me);
    if (mine) return { win: mine.win };
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  return null;
}

const workflow = new AppWorkflow(controller, getAssistant, captureSelectedWindow, publishState, builds, findClientWindow, postGameStats, {
  suggestions: {
    forPick: (pick, game) => advisor.forPick(pick, game),
    describe: suggestion => advisor.describe(suggestion),
    withRunes: (suggestion, index) => advisor.withRunes(suggestion, index),
    withCore: (suggestion, index) => advisor.withCore(suggestion, index),
    recordOutcome: (id, win) => advisor.recordOutcome(id, win),
    markUsed: id => advisor.markUsed(id),
  },
  finished,
});

/** The current mode as statistics see it, and my lane from champion select. */
function currentGroup(): { group: QueueGroup; position: Position | null } {
  const state = workflow.peek();
  return { group: queueGroup(state.game?.queueId, state.game?.gameMode), position: workflow.lastChampSelect()?.positionKey ?? null };
}

let itemBook: { patch: string; book: ItemBook } | null = null;
async function liveItemBook(): Promise<ItemBook | null> {
  const loaded = await gameData.load();
  if (!loaded) return null;
  if (itemBook?.patch !== loaded.patch) itemBook = { patch: loaded.patch, book: new Map(loaded.items.filter(item => !item.categories.includes('Consumable')).map(item => [item.id, { name: item.name, price: item.price, from: item.from }])) };
  return itemBook.book;
}

let scouting: ScoutReport | null = null;
// In-game: official Live Client Data API → coach → floating tips. Only while a match runs.
const overlay = new OverlayWindow(__dirname, gameArea);
const live = new LiveSession({
  settings: () => workflow.peek().settings,
  gamePlan: () => workflow.currentGamePlan(),
  loadBuild: async champion => {
    const loaded = await gameData.load();
    const id = loaded?.champions.find(item => normalize(item.name) === normalize(champion) || normalize(item.alias) === normalize(champion))?.id;
    if (!id) return false;
    const { group, position } = currentGroup();
    const suggestion = await advisor.forChampion(id, group, position);
    if (!suggestion?.plan.items && !suggestion?.plan.skills) return false;
    workflow.setGamePlan(suggestion.plan);
    return true;
  },
  livePlan: plan => builds.livePlan(plan),
  askLive: (prompt, sourceId) => workflow.askLive(prompt, sourceId),
  findGameWindow: () => findGameWindow(),
  showTip: tip => { workflow.addLiveTip(tip); void deliverTip(tip); },
  setSummary: summary => workflow.setLiveSummary(summary),
  setChampion: champion => workflow.setLiveChampion(champion),
  modeName: () => workflow.peek().game?.queueName ?? null,
  log: line => liveLog(line),
  itemBook: liveItemBook,
  benchmarks: champion => { const { group, position } = currentGroup(); return data.benchmarks(champion, group, position); },
  setView: view => workflow.setLive(view),
  scouting: () => scouting,
  championName: id => gameData.championName(id),
  readsAugments: () => eyes.available,
});

// ARAM: Desordem: the augment cards are read off the game window (Windows' text recognition, in a
// helper next to main.cjs) and rated as they appear; their tiers show right above the cards.
const helperPath = (name: string) => (app.isPackaged ? path.join(process.resourcesPath, name) : path.join(__dirname, name));
const eyes = new ScreenReader(helperPath('parca-eyes.exe'));
const offerMarks = new OfferWindow(__dirname, gameArea);
let offerCount = 0;
const augmentWatch = new AugmentWatch({
  scan: band => eyes.scan(band),
  catalog: () => data.augmentCatalog(),
  champion: () => {
    const name = workflow.myChampion();
    const champion = name ? gameData.current()?.champions.find(item => normalize(item.name) === normalize(name) || normalize(item.alias) === normalize(name)) : null;
    return champion ? { id: champion.id, name: champion.name } : null;
  },
  evidence: championId => data.augmentEvidence(championId),
  show: (offer, text) => {
    overlay.dismiss('augment'); // A rerolled card: the new rating replaces the old one.
    const tip: LiveTip = { id: `augment-offer-${offerCount++}`, kind: 'augment', title: 'Aprimoramento', text, time: live.clock, offer };
    workflow.addLiveTip(tip);
    void deliverTip(tip).then(() => {
      const state = workflow.peek();
      if (state.client === 'in-game' && tipChannels(state.gameWindowMode, state.settings.overlayVoice).window) offerMarks.show(offer);
    });
  },
  clear: () => { overlay.dismiss('augment'); offerMarks.hide(); },
  log: line => liveLog(line),
});
let augmentTimer: NodeJS.Timeout | null = null;
/** About once a second during a match of ARAM: Desordem: are the augment cards on screen? */
function watchAugments(): void {
  const state = workflow.peek();
  if (state.client !== 'in-game' || !state.settings.overlayEnabled || !state.settings.readAugments || !eyes.available) return;
  if (queueGroup(state.game?.queueId, state.game?.gameMode) !== 'mayhem' && live.mode !== 'KIWI') return;
  void augmentWatch.tick().catch(error => liveLog(`erro ao ler aprimoramentos: ${error instanceof Error ? error.message : String(error)}`));
}
// Only during a match, so they never take these keys from other programs.
const hotkeys: Array<{ key: GameKey; keys: string; label: string; action(): void }> = [
  { key: 'P', keys: 'Control+Alt+P', label: 'Ctrl+Alt+P', action: () => toggleStatus() },
  { key: 'O', keys: 'Control+Alt+O', label: 'Ctrl+Alt+O', action: () => { liveLog('Ctrl+Alt+O: olhar a tela'); void live.lookAtScreen(); } },
];
// The keyboard helper, next to main.cjs; packaged, in resources/ (outside the asar archive, so it can run).
const gameKeys = new GameKeys(
  helperPath('parca-keys.exe'),
  key => hotkeys.find(hotkey => hotkey.key === key)?.action(),
  () => {
    if (workflow.peek().client !== 'in-game') return;
    liveLog('leitor de teclado parou: atalhos só com o jogo fora de foco');
    registerShortcuts();
  },
);

/** What the overlay did in the last matches, to diagnose it: %APPDATA%\LeagueParça\live.log (kept small). */
function liveLog(line: string): void {
  const file = userFile('live.log');
  void stat(file)
    .then(info => (info.size > 256 * 1024 ? rename(file, `${file}.old`) : undefined))
    .catch(() => undefined)
    .then(() => appendFile(file, `${new Date().toISOString()} ${line}\n`, 'utf8'))
    .catch(() => undefined);
}

/**
 * Where the game window is (screen DIPs), looked up once per match: the overlay opens over the game,
 * not on whichever monitor the mouse is on (with two monitors it could land on the other one).
 */
let gameLookup: Promise<Rectangle | null> | null = null;
function gameArea(): Promise<Rectangle | null> {
  if (workflow.peek().client !== 'in-game') return Promise.resolve(null);
  gameLookup ??= readGameRect().then(rect => {
    const area = rect && screen.screenToDipRect(null, rect);
    liveLog(area ? `overlay sobre a janela do jogo: ${area.x},${area.y} ${area.width}x${area.height}` : 'janela do jogo não encontrada: overlay no monitor do mouse');
    if (!area) gameLookup = null; // Look again for the next tip.
    return area;
  });
  return gameLookup;
}

/** Overlay over borderless/windowed games, voice over fullscreen: the video mode is read again, it can change in-game. */
async function deliverTip(tip: LiveTip): Promise<void> {
  await refreshWindowMode();
  const state = workflow.peek();
  const channels = tipChannels(state.gameWindowMode, state.settings.overlayVoice);
  liveLog(`dica ${tip.kind} (${channels.window ? 'tela' : ''}${channels.voice ? ' voz' : ''}): ${tip.text.replace(/\s+/g, ' ')}`);
  overlay.show(tip, channels);
}

/** Ctrl+Alt+P: show the status panel now; pressed again while it is up, close it. */
let statusUntil = 0;
function toggleStatus(): void {
  if (Date.now() < statusUntil) {
    statusUntil = 0;
    overlay.dismiss('status');
    liveLog('Ctrl+Alt+P: painel fechado');
    return;
  }
  const tip: LiveTip = live.statusTip() ?? { id: `status-${Date.now()}`, kind: 'status', title: 'Parça ao vivo', text: 'Esperando os dados da partida…', time: 0 };
  statusUntil = Date.now() + tipLifetime(tip);
  // Asked for, it shows even over fullscreen.
  overlay.show(tip, { window: true, voice: false });
  liveLog(`Ctrl+Alt+P: painel mostrado — ${tip.text.replace(/\s+/g, ' ')}`);
}

let polling: Promise<void> | null = null;
let pollCount = 0;
function pollClient(): Promise<void> {
  polling ??= (async () => {
    await controller.refresh();
    workflow.setDetails(await details.read(controller.currentPhase()));
    const state = workflow.peek();
    // Every other second: the game serializes its whole state for each read.
    if (state.client === 'in-game' && state.settings.overlayEnabled && pollCount++ % 2 === 0) {
      const game = await readLiveGame();
      // A failure here must never take the client connection down with it.
      if (game) await live.update(game).catch(error => liveLog(`erro na partida ao vivo: ${error instanceof Error ? error.stack ?? error.message : String(error)}`));
    }
    if (state.client === 'champ-select') void scoutChampSelect();
    if (state.client !== 'offline' && state.patch) void gameData.load(state.patch).catch(() => undefined);
    void collector.tick();
    publishStats();
  })().finally(() => { polling = null; });
  return polling;
}

let statsCounts: { version: number; byGroup: Partial<Record<QueueGroup, number>>; patch: string | null } | null = null;
function publishStats(): void {
  const version = store.dataVersion();
  if (statsCounts?.version !== version) statsCounts = { version, byGroup: store.countByGroup(), patch: store.latestPatch() };
  const status = collector.status();
  workflow.setStats({
    enabled: workflow.peek().settings.statsCollector, games: store.count(), byGroup: statsCounts.byGroup,
    collecting: status.collecting, paused: status.paused, requestsToday: status.requestsToday, lastAdded: status.lastAdded, patch: statsCounts.patch,
  });
}

/** Ranks and form of the players: my team in champion select, both teams once the match starts. */
let scoutKey: string | null = null;
async function scout(key: string, slots: ScoutSlot[]): Promise<void> {
  if (scoutKey === key || workflow.peek().settings.antiTilt) return;
  scoutKey = key;
  const others = slots.filter(slot => !slot.isMe && slot.puuid);
  if (!others.length) return;
  try {
    const report = await scoutReport(key, slots, { ranks: puuid => players.ranks(puuid), history: puuid => history.list(puuid, 0, 20) });
    if (scoutKey !== key) return;
    scouting = report;
    workflow.setScouting(report);
  } catch (error) { liveLog(`scouting: ${error instanceof Error ? error.message : String(error)}`); }
}

async function scoutChampSelect(): Promise<void> {
  const pick = workflow.peek().champSelect;
  const team = pick?.myTeam ?? [];
  if (!pick?.sessionKey || !team.some(slot => slot.puuid && !slot.isMe)) return;
  await scout(`select:${pick.sessionKey}`, team.map(slot => ({ puuid: slot.puuid, championId: slot.championId, team: 'ally', isMe: slot.isMe, name: slot.name })));
}

async function scoutMatch(): Promise<void> {
  const session = await lcu.request<unknown>('GET', '/lol-gameflow/v1/session').catch(() => null);
  const me = (await players.me().catch(() => null))?.puuid ?? null;
  const slots = gameflowSlots(session, me);
  const gameId = workflow.peek().game?.gameId ?? 'game';
  if (slots.length) await scout(`match:${gameId}`, slots);
}

/** The game's video mode, to say whether the overlay can show above it. */
async function refreshWindowMode(): Promise<void> {
  const directory = await locateLeagueDirectory();
  if (directory) workflow.setGameWindowMode(await readWindowMode(directory));
}

function matchStarted(state: AppState): void {
  workflow.clearLive();
  live.reset();
  gameLookup = null;
  void refreshWindowMode().then(() => liveLog(`partida começou · vídeo: ${workflow.peek().gameWindowMode ?? 'desconhecido'} · overlay ${state.settings.overlayEnabled ? 'ligado' : 'desligado'}`));
  if (state.settings.overlayEnabled) void listenKeys();
  augmentWatch.reset();
  if (augmentTimer) clearInterval(augmentTimer);
  augmentTimer = setInterval(watchAugments, 1000);
  void scoutMatch();
}

/** In-game shortcuts through the keyboard helper, which works with the game in focus; Windows' shortcuts if it cannot run. */
async function listenKeys(): Promise<void> {
  const listening = await gameKeys.start();
  const state = workflow.peek();
  if (state.client !== 'in-game' || !state.settings.overlayEnabled) { gameKeys.stop(); return; } // The match ended meanwhile.
  liveLog(listening ? 'atalhos Ctrl+Alt+P e Ctrl+Alt+O: ativos, também com o jogo em foco' : 'leitor de teclado indisponível: atalhos só com o jogo fora de foco');
  if (!listening) registerShortcuts();
}

/** Windows' global shortcuts: the game blocks them while it has the focus. Only when the keyboard helper cannot run. */
function registerShortcuts(): void {
  for (const hotkey of hotkeys) {
    if (globalShortcut.isRegistered(hotkey.keys)) continue;
    const registered = globalShortcut.register(hotkey.keys, hotkey.action);
    liveLog(`atalho ${hotkey.label}: ${registered ? 'ativo com o jogo fora de foco' : 'indisponível (outro programa usa)'}`);
    if (!registered) workflow.addLiveTip({ id: `hotkey-${hotkey.keys}`, kind: 'status', title: 'Atalho', text: `${hotkey.label} está em uso por outro programa neste PC.`, time: 0 });
  }
}

function matchEnded(): void {
  live.reset();
  if (augmentTimer) clearInterval(augmentTimer);
  augmentTimer = null;
  augmentWatch.reset();
  offerMarks.hide();
  eyes.stop();
  overlay.hide();
  gameLookup = null;
  statusUntil = 0;
  gameKeys.stop();
  for (const hotkey of hotkeys) if (globalShortcut.isRegistered(hotkey.keys)) globalShortcut.unregister(hotkey.keys);
  liveLog('partida terminou');
}

// Reactions to a change update the state again (clearLive...): see clientChanges.
const trackClient = clientChanges((_client, previous) => onClientChange(workflow.peek(), previous));

/** Sends the state to the window only when it changed: the poll runs every second. */
let lastSent = '';
function publishState(state: AppState): void {
  const json = JSON.stringify(state);
  if (json !== lastSent && mainWindow && !mainWindow.isDestroyed()) {
    lastSent = json;
    mainWindow.webContents.send('app:state', state);
  }
  trackClient(state.client);
}

function onClientChange(state: AppState, previous: AppState['client']): void {
  tray?.setToolTip(`LeagueParça — ${statusNames[state.client]}`);
  if (state.client === 'offline') builds.reset();
  if (state.client === 'in-game') matchStarted(state);
  else if (previous === 'in-game') matchEnded();
  if (state.client === 'champ-select') { scouting = null; workflow.setScouting(null); }
  // Video settings change inside the game: read them again when the client comes back.
  if (previous === 'offline' || previous === 'in-game') void refreshWindowMode();
  mainWindow?.setAlwaysOnTop(keepOnTop(state.pinned, state.client), 'floating');
  if (shouldReveal(previous, state.client, state.settings) && !mainWindow?.isVisible()) showWindow();
  // Like Blitz: champion select brings the window up on the match page.
  if (state.client === 'champ-select' && state.settings.openOnChampSelect) { showWindow(); navigate('match'); }
  if (previous === 'in-game' && state.client === 'connected') navigate('match');
  const away = !mainWindow?.isVisible() || !mainWindow.isFocused();
  if (state.client === 'ready-check' && away && Notification.isSupported()) {
    const notice = new Notification({
      title: 'Partida encontrada!',
      body: state.autoaccept ? 'Autoaccept ligado: aceitando a partida.' : 'Abra o LeagueParça ou o cliente para aceitar.',
    });
    notice.on('click', () => { mainWindow?.show(); mainWindow?.focus(); });
    notice.show();
  }
}

function navigate(page: string): void {
  mainWindow?.webContents.send('app:navigate', page);
}

const aiLocate = { codex: () => locateCodex(), claude: () => locateClaude(), gemini: () => locateGemini() };
const ai = new AiProviders({
  locate: aiLocate,
  run: (command, args) => new Promise((resolve, reject) => {
    execFile(command, args, { env: claudeEnv(), windowsHide: true, timeout: 15_000, shell: /\.(cmd|bat)$/i.test(command) }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ code: typeof error?.code === 'number' ? error.code : 0, output: `${stdout}\n${stderr}` });
    });
  }),
  exists: file => access(file).then(() => true, () => false),
  home: app.getPath('home'),
  openTerminal: (command, args) => {
    spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', terminalCommand(command, args)], { env: claudeEnv(), windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref();
  },
  openExternal: url => shell.openExternal(url),
});

function stopAi(): void {
  const session = aiSession;
  aiSession = null;
  session?.stop();
}

/** The assistant of the provider chosen in “Conectar o Parça”; a change of provider starts a new conversation. */
async function getAssistant(): Promise<AiSession['assistant']> {
  const provider = workflow.peek().settings.aiProvider;
  if (aiSession?.provider === provider) return aiSession.assistant;
  stopAi();
  const cwd = userFile('assistant');
  await mkdir(cwd, { recursive: true });
  const command = await aiLocate[provider]();
  const { name, signInWith } = aiProviders[provider];
  if (!command) throw new Error(`${name} não foi encontrado neste PC. Abra “Conectar o Parça” para instalar e entrar com a sua ${signInWith}.`);
  const closed = (session: AiSession) => { if (aiSession === session) aiSession = null; };
  let session: AiSession;
  if (provider === 'claude') {
    const claude = new ClaudeAssistant(command, cwd, () => closed(session));
    session = { provider, assistant: claude, stop: () => claude.stop() };
  } else if (provider === 'gemini') {
    session = { provider, assistant: new GeminiAssistant(geminiRunner(command, cwd), cwd), stop: () => undefined };
  } else {
    const child = spawn(command, ['app-server'], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const rpc = new CodexRpc(line => child.stdin.write(line));
    child.stdout.on('data', (data: Buffer) => rpc.feed(data));
    child.on('error', error => { closed(session); rpc.failAll(new Error(`Não foi possível iniciar o Codex: ${error.message}`)); });
    child.on('exit', () => { closed(session); rpc.failAll(new Error('O processo do Codex foi encerrado.')); });
    session = { provider, assistant: new Assistant(rpc, cwd), stop: () => { child.kill(); } };
  }
  aiSession = session;
  return session.assistant;
}

/** The page's background and the native window buttons, per theme. */
function windowColors(settings: AppSettings): { background: string; color: string; symbolColor: string } {
  return settings.theme === 'blue'
    ? { background: '#06081A', color: '#0C1030', symbolColor: '#C3C8F0' }
    : { background: '#0A0613', color: '#120A22', symbolColor: '#CFC3EC' };
}

function showWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function makeWindow(): void {
  const colors = windowColors(workflow.peek().settings);
  const area = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1360, area.width), height: Math.min(860, area.height), minWidth: 980, minHeight: 640, show: !startHidden,
    icon: path.join(__dirname, 'icon.png'),
    title: 'LeagueParça', backgroundColor: colors.background, autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: colors.color, symbolColor: colors.symbolColor, height: 44 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'https://support.riotgames.com/en-us/riot/events/third-party-applications') void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('close', event => {
    if (!quitting) { event.preventDefault(); mainWindow?.hide(); }
  });
  mainWindow.webContents.on('did-finish-load', () => { lastSent = ''; publishState(workflow.getState()); });
}

function makeTray(): void {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray.png'));
  if (icon.isEmpty()) throw new Error('O ícone da bandeja não carregou.');
  tray = new Tray(icon);
  tray.setToolTip('LeagueParça');
  updateTrayMenu();
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

function updateTrayMenu(): void {
  const settings = workflow.peek().settings;
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar', click: showWindow },
    { type: 'separator' },
    { label: 'Autoaccept', type: 'checkbox', checked: settings.autoaccept, click: item => void changeSetting('autoaccept', item.checked) },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: settings.startWithWindows, enabled: app.isPackaged, click: item => void changeSetting('startWithWindows', item.checked) },
    { label: 'Abrir quando o League abrir', type: 'checkbox', checked: settings.showWhenLeagueOpens, click: item => void changeSetting('showWhenLeagueOpens', item.checked) },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]));
}

/** Login items only make sense for the installed app; a dev run would register electron.exe. */
function applyLoginItem(settings: AppSettings): void {
  if (app.isPackaged) app.setLoginItemSettings(loginItem(settings, process.execPath));
}

async function changeSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  const settings = { ...workflow.peek().settings, [key]: value };
  await saveSettings(preferencesFile(), settings);
  workflow.setSettings(settings);
  applyLoginItem(settings);
  updateTrayMenu();
  if (key === 'autoaccept') controller.setAutoaccept(value as boolean);
  // Off, or another provider: the running one ends, and the next question starts a new conversation.
  if (key === 'aiEnabled' || key === 'aiProvider') stopAi();
  if (key === 'theme' && mainWindow) {
    const colors = windowColors(settings);
    mainWindow.setBackgroundColor(colors.background);
    mainWindow.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor, height: 44 });
  }
  if (key === 'overlayEnabled' && workflow.peek().client === 'in-game') {
    if (value) matchStarted(workflow.getState());
    else matchEnded();
  }
}

const part = (value: unknown): BuildPart => {
  if (value !== 'runes' && value !== 'items' && value !== 'spells') throw new Error('Parte da build inválida.');
  return value;
};
const group = (value: unknown): QueueGroup => {
  if (!['ranked', 'normal', 'aram', 'mayhem', 'arena', 'other'].includes(String(value))) throw new Error('Modo inválido.');
  return value as QueueGroup;
};
const position = (value: unknown): Position | null => (['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'].includes(String(value)) ? value as Position : null);
const id = (value: unknown): number => {
  if (!Number.isSafeInteger(value) || Number(value) <= 0) throw new Error('Identificador inválido.');
  return Number(value);
};

function bindIpc(): void {
  ipcMain.handle('app:get-state', () => workflow.getState());
  ipcMain.handle('client:choose-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'], title: 'Selecione a pasta League of Legends' });
    if (result.canceled || !result.filePaths[0]) return;
    leagueDirectory = result.filePaths[0];
    await writeFile(settingsFile(), JSON.stringify({ directory: leagueDirectory }), 'utf8');
    await pollClient();
    if (workflow.peek().client === 'offline') workflow.setError('Não foi possível conectar à pasta escolhida.');
  });
  ipcMain.handle('capture:list-windows', () => listLeagueWindows());
  ipcMain.handle('queue:start', (_event, queueId: number) => workflow.startQueue(queueId));
  ipcMain.handle('queue:cancel', () => workflow.cancelSearch());
  ipcMain.handle('queue:ready-check', (_event, accept: unknown) => workflow.respondReadyCheck(accept));
  ipcMain.handle('lobby:leave', () => workflow.leaveLobby());
  ipcMain.handle('queue:autoaccept', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error('Valor inválido para Autoaccept.');
    return changeSetting('autoaccept', enabled);
  });
  ipcMain.handle('assistant:ask', (_event, text: unknown) => workflow.sendMessage(text));
  ipcMain.handle('assistant:analyze', (_event, text: unknown, sourceId: unknown) => workflow.analyzeScreen(text, sourceId));
  ipcMain.handle('assistant:reset', () => workflow.resetConversation());
  ipcMain.handle('ai:status', () => ai.status());
  ipcMain.handle('ai:sign-in', (_event, provider: unknown) => {
    if (!isAiProvider(provider)) throw new Error('Assistente inválido.');
    return ai.signIn(provider);
  });
  ipcMain.handle('ai:install', (_event, provider: unknown) => {
    if (!isAiProvider(provider)) throw new Error('Assistente inválido.');
    return ai.installPage(provider);
  });
  ipcMain.handle('build:apply', (_event, index: unknown, buildPart: unknown) => workflow.applyBuild(index, buildPart));
  // A plan from the page is untrusted input: shaped and bounded like the assistant's, then checked against the client.
  ipcMain.handle('build:apply-plan', (_event, plan: unknown, buildPart: unknown) => workflow.applyPlan(parseBuildPlan(plan) ?? undefined, part(buildPart)));
  ipcMain.handle('suggestion:apply', (_event, buildPart: unknown) => workflow.applySuggestion(buildPart));
  ipcMain.handle('suggestion:choose', (_event, choice: unknown) => workflow.chooseSuggestion(choice));
  ipcMain.handle('suggestion:verify', () => workflow.verifySuggestion());
  ipcMain.handle('app:dismiss-error', () => workflow.dismissError());
  ipcMain.handle('window:pin', (_event, pinned: unknown) => {
    if (typeof pinned !== 'boolean') throw new Error('Valor inválido.');
    workflow.setPinned(pinned);
    mainWindow?.setAlwaysOnTop(keepOnTop(pinned, workflow.peek().client), 'floating');
  });
  ipcMain.handle('settings:set', (_event, key: unknown, value: unknown) => {
    if (!isSettingKey(key) || !isSettingValue(key, value)) throw new Error('Configuração inválida.');
    return changeSetting(key, value);
  });
  ipcMain.handle('overlay:test', async () => {
    await refreshWindowMode();
    const channels = tipChannels(workflow.peek().gameWindowMode, workflow.peek().settings.overlayVoice);
    const text = channels.window ? 'É assim que o Parça aparece na partida, por cima do jogo.' : 'Seu jogo está em tela cheia: durante a partida, é assim que o Parça fala as dicas.';
    const tip: LiveTip = { id: `test-${Date.now()}`, kind: 'item', title: 'Teste do overlay', text, time: 0 };
    overlay.show(tip, channels);
  });
  ipcMain.handle('data:index', () => data.gameIndex());
  ipcMain.handle('data:profile', (_event, target: unknown) => {
    const raw = (typeof target === 'object' && target !== null ? target : {}) as { puuid?: unknown; riotId?: unknown };
    return data.profile({ puuid: typeof raw.puuid === 'string' ? raw.puuid : undefined, riotId: typeof raw.riotId === 'string' ? raw.riotId.slice(0, 40) : undefined });
  });
  ipcMain.handle('data:match', (_event, gameId: unknown, puuid: unknown) => data.match(id(gameId), typeof puuid === 'string' ? puuid : undefined));
  ipcMain.handle('data:champions', (_event, mode: unknown) => data.champions(group(mode)));
  ipcMain.handle('data:champion', (_event, championId: unknown, mode: unknown, lane: unknown) => data.champion(id(championId), group(mode), position(lane)));
  ipcMain.handle('data:tierlist', (_event, mode: unknown, lane: unknown) => data.tierList(group(mode), position(lane)));
  ipcMain.handle('data:picks', () => { const state = workflow.peek(); return data.picks(state.champSelect, state.game); });
  ipcMain.handle('data:augments', (_event, mode: unknown, championId: unknown) => data.augments(group(mode), championId == null ? null : id(championId)));
  ipcMain.handle('data:search', (_event, query: unknown) => data.search(typeof query === 'string' ? query : ''));
  ipcMain.handle('library:list', () => library.list());
  ipcMain.handle('library:delete', (_event, buildId: unknown) => library.remove(String(buildId)));
  ipcMain.handle('library:favorite', (_event, buildId: unknown, favorite: unknown) => library.setFavorite(String(buildId), favorite === true));
  ipcMain.handle('library:apply', async (_event, buildId: unknown, buildPart: unknown) => {
    const saved = await library.get(String(buildId));
    if (!saved) throw new Error('Build não encontrada na biblioteca.');
    await workflow.applyPlan(saved.plan, part(buildPart));
    await library.markUsed(saved.id);
  });
  ipcMain.handle('stats:clear', async () => { await store.clear(); publishStats(); });
}

/** parca://asset/<client path>: icons from the cache, the client, or CommunityDragon. */
function serveAssets(): void {
  const cache = new AssetCache(
    userFile('asset-cache'),
    assetPath => lcu.binary(assetPath),
    async url => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await net.fetch(url, { signal: controller.signal });
        return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
      } finally { clearTimeout(timer); }
    },
  );
  protocol.handle(assetScheme, async request => {
    const assetPath = assetPathOf(request.url);
    const body = assetPath ? await cache.get(assetPath) : null;
    return body
      ? new Response(new Uint8Array(body), { headers: { 'content-type': contentType(assetPath!), 'cache-control': 'max-age=604800' } })
      : new Response(null, { status: 404 });
  });
}

// One LeagueParça at a time: opening it again (Start menu, shortcut) brings the existing window up.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.setAppUserModelId('com.leagueparca.app');
  app.whenReady().then(async () => {
    const settings = await loadSettings(preferencesFile());
    workflow.setSettings(settings);
    controller.setAutoaccept(settings.autoaccept);
    applyLoginItem(settings);
    // Before any window: the "ç" of the default user agent breaks the parca:// requests.
    app.userAgentFallback = asciiUserAgent(app.userAgentFallback);
    serveAssets();
    bindIpc(); makeWindow(); makeTray();
    void store.load().catch(error => liveLog(`estatísticas: ${error instanceof Error ? error.message : String(error)}`));
    void library.load();
    void gameData.load().catch(() => undefined);
    void pollClient();
    pollTimer = setInterval(() => { void pollClient(); }, 1000);
  });
}
app.on('before-quit', () => {
  quitting = true;
  if (pollTimer) clearInterval(pollTimer);
  controller.stop();
  globalShortcut.unregisterAll();
  gameKeys.stop();
  eyes.stop();
  offerMarks.destroy();
  overlay.destroy();
  stopAi();
});
