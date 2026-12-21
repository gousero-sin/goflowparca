import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, CaptureWindow, LeagueParcaApi } from '../shared/contracts';

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>;

const api: LeagueParcaApi = {
  getState: () => invoke<AppState>('app:get-state'),
  assetUrl: path => `parca://asset${encodeURI(path)}`,
  chooseLeagueDirectory: () => invoke('client:choose-directory'),
  listWindows: () => invoke<CaptureWindow[]>('capture:list-windows'),
  startQueue: queueId => invoke('queue:start', queueId),
  cancelSearch: () => invoke('queue:cancel'),
  respondReadyCheck: accept => invoke('queue:ready-check', accept),
  leaveLobby: () => invoke('lobby:leave'),
  setAutoaccept: enabled => invoke('queue:autoaccept', enabled),
  sendMessage: value => invoke('assistant:ask', value),
  analyzeScreen: (value, sourceId) => invoke('assistant:analyze', value, sourceId),
  resetConversation: () => invoke('assistant:reset'),
  getAiStatus: () => invoke('ai:status'),
  aiSignIn: provider => invoke('ai:sign-in', provider),
  aiInstallPage: provider => invoke('ai:install', provider),
  applyBuild: (messageIndex, part) => invoke('build:apply', messageIndex, part),
  applyPlan: (plan, part) => invoke('build:apply-plan', plan, part),
  applySuggestion: part => invoke('suggestion:apply', part),
  chooseSuggestion: choice => invoke('suggestion:choose', choice),
  verifySuggestion: () => invoke('suggestion:verify'),
  dismissError: () => invoke('app:dismiss-error'),
  setPinned: pinned => invoke('window:pin', pinned),
  setSetting: (key, value) => invoke('settings:set', key, value),
  testOverlay: () => invoke('overlay:test'),
  getGameIndex: () => invoke('data:index'),
  getProfile: target => invoke('data:profile', target ?? {}),
  getMatch: (gameId, puuid) => invoke('data:match', gameId, puuid),
  getChampions: group => invoke('data:champions', group),
  getChampion: (championId, group, position) => invoke('data:champion', championId, group, position),
  getTierList: (group, position) => invoke('data:tierlist', group, position),
  getPickSuggestions: () => invoke('data:picks'),
  getAugments: (group, championId) => invoke('data:augments', group, championId ?? null),
  getLibrary: () => invoke('library:list'),
  deleteSavedBuild: id => invoke('library:delete', id),
  favoriteSavedBuild: (id, favorite) => invoke('library:favorite', id, favorite),
  applySavedBuild: (id, part) => invoke('library:apply', id, part),
  search: query => invoke('data:search', query),
  clearStats: () => invoke('stats:clear'),
  onState: callback => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state);
    ipcRenderer.on('app:state', listener);
    return () => ipcRenderer.removeListener('app:state', listener);
  },
  onNavigate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, page: unknown) => { if (typeof page === 'string') callback(page); };
    ipcRenderer.on('app:navigate', listener);
    return () => ipcRenderer.removeListener('app:navigate', listener);
  },
};

contextBridge.exposeInMainWorld('leagueParca', api);
