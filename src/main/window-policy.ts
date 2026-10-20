import type { AppSettings, ClientState } from '../shared/contracts';

/** Show the window once when the League client comes online, if the user wants it; never over a running match (it would take the focus). */
export function shouldReveal(previous: ClientState, next: ClientState, settings: AppSettings): boolean {
  return settings.showWhenLeagueOpens && previous === 'offline' && next !== 'offline' && next !== 'in-game';
}

/** A pinned window never stays above the running game. */
export function keepOnTop(pinned: boolean, client: ClientState): boolean {
  return pinned && client !== 'in-game';
}

/** Windows login item for the installed app; it starts hidden in the tray. */
export function loginItem(settings: AppSettings, executable: string): { openAtLogin: boolean; path: string; args: string[] } {
  return { openAtLogin: settings.startWithWindows, path: executable, args: ['--hidden'] };
}

/**
 * Electron's user agent carries the product name, "LeagueParça". Request headers must be Latin-1
 * byte strings, and the "ç" arrives broken where Electron rebuilds a request for a custom protocol:
 * every parca:// icon failed with ERR_UNEXPECTED. Accents go, the rest stays.
 */
export function asciiUserAgent(userAgent: string): string {
  return userAgent.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');
}
