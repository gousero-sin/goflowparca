import { describe, expect, it } from 'vitest';
import { isSettingKey, isSettingValue, parseSettings } from '../src/main/settings';
import { asciiUserAgent, keepOnTop, loginItem, shouldReveal } from '../src/main/window-policy';
import { defaultSettings } from '../src/shared/contracts';

describe('settings', () => {
  it('defaults to Blitz-like automation, with the assistant off: Autoaccept, instant builds and imports on', () => {
    expect(parseSettings(null)).toEqual({
      aiEnabled: false, aiProvider: 'codex',
      startWithWindows: true, showWhenLeagueOpens: true, openOnChampSelect: true, introVideo: true, theme: 'dark',
      autoaccept: true,
      instantBuild: true, autoBuildInChampSelect: true, reuseVerifiedBuilds: true, importRunes: true, importSpells: true, importItems: true, flashKey: 'keep',
      statsCollector: true, antiTilt: false,
      overlayEnabled: true, overlayAiTips: true, overlayObjectives: false, readAugments: true, overlayVoice: false, overlayBenchmarks: true, overlayScouting: true,
      autoReview: true,
    });
  });

  it('keeps valid saved values and ignores malformed ones', () => {
    expect(parseSettings('{"startWithWindows":false,"showWhenLeagueOpens":"sim","theme":"blue","flashKey":"G","extra":1}')).toEqual({ ...defaultSettings(), startWithWindows: false, theme: 'blue' });
    expect(parseSettings('{corrupt')).toEqual(defaultSettings());
  });

  it('carries over the 0.2 switch: builds applied by hand stay by hand', () => {
    expect(parseSettings('{"autoApplyBuilds":false,"surfaceTheme":true}')).toMatchObject({ importRunes: false, importSpells: false, importItems: false, theme: 'dark' });
    expect(parseSettings('{"autoApplyBuilds":false,"importItems":true}')).toMatchObject({ importRunes: true, importItems: true });
  });

  it('accepts only known setting keys and values of their kind', () => {
    expect(isSettingKey('startWithWindows')).toBe(true);
    expect(isSettingKey('__proto__')).toBe(false);
    expect(isSettingKey(1)).toBe(false);
    expect(isSettingValue('autoaccept', false)).toBe(true);
    expect(isSettingValue('autoaccept', 'false')).toBe(false);
    expect(isSettingValue('flashKey', 'F')).toBe(true);
    expect(isSettingValue('flashKey', true)).toBe(false);
    expect(isSettingValue('theme', 'surface')).toBe(false);
    expect(isSettingValue('aiProvider', 'claude')).toBe(true);
    expect(isSettingValue('aiProvider', 'outra')).toBe(false);
    expect(parseSettings('{"aiEnabled":true,"aiProvider":"gemini"}')).toMatchObject({ aiEnabled: true, aiProvider: 'gemini' });
    expect(parseSettings('{"aiProvider":"outra"}')).toMatchObject({ aiEnabled: false, aiProvider: 'codex' });
  });
});

describe('window policy', () => {
  const on = defaultSettings();
  const off = { ...on, showWhenLeagueOpens: false };

  it('reveals the window only when the client comes online', () => {
    expect(shouldReveal('offline', 'connected', on)).toBe(true);
    // Opened mid-match: stay in the tray instead of stealing the game's focus.
    expect(shouldReveal('offline', 'in-game', on)).toBe(false);
    expect(shouldReveal('connected', 'queueing', on)).toBe(false);
    expect(shouldReveal('offline', 'connected', off)).toBe(false);
  });

  it('never keeps a pinned window above the running game', () => {
    expect(keepOnTop(true, 'champ-select')).toBe(true);
    expect(keepOnTop(true, 'in-game')).toBe(false);
    expect(keepOnTop(false, 'connected')).toBe(false);
  });

  it('registers the installed app to start hidden', () => {
    expect(loginItem(on, 'C:/App/LeagueParca.exe')).toEqual({ openAtLogin: true, path: 'C:/App/LeagueParca.exe', args: ['--hidden'] });
    expect(loginItem({ ...on, startWithWindows: false }, 'x').openAtLogin).toBe(false);
  });

  it('keeps the user agent Latin-1 safe so parca:// icons load', () => {
    // The installed 0.3.0's real user agent: the "ç" at index 90 broke every icon request.
    const real = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) LeagueParça/0.3.0 Chrome/152.0.7977.130 Electron/44.4.3 Safari/537.36';
    const safe = asciiUserAgent(real);
    expect(safe).toBe(real.replace('LeagueParça', 'LeagueParca'));
    expect([...safe].every(char => char.charCodeAt(0) >= 0x20 && char.charCodeAt(0) <= 0x7e)).toBe(true);
  });
});
