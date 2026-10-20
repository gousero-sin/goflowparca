import { describe, expect, it } from 'vitest';
import { overlayBounds, parseWindowMode, parseWindowRect } from '../src/main/live/game-display';
import type { LiveTip } from '../src/shared/contracts';
import { TipBoard, tipChannels, tipExit, tipLifetime } from '../src/shared/tips';
import { windowModeNote } from '../src/renderer/view-model';

// Excerpt of a real Config/game.cfg.
const config = (mode: string) => `[General]\nRelativeTeamColors=0\nWindowMode=${mode}\nHeight=1080\nWidth=1920\nUserSetResolution=1\n[HUD]\nMinimapScale=1.0000\n`;

describe('game video mode', () => {
  it('reads WindowMode from game.cfg', () => {
    expect(parseWindowMode(config('0'))).toBe('fullscreen');
    expect(parseWindowMode(config('1'))).toBe('windowed');
    expect(parseWindowMode(config('2'))).toBe('borderless');
    expect(parseWindowMode(config('7'))).toBeNull();
    expect(parseWindowMode('[General]\nWidth=1920\n')).toBeNull();
  });

  it('never puts a window over a fullscreen game: the Parça speaks there instead', () => {
    expect(tipChannels('fullscreen', false)).toEqual({ window: false, voice: true });
    expect(tipChannels('borderless', false)).toEqual({ window: true, voice: false });
    expect(tipChannels('windowed', true)).toEqual({ window: true, voice: true });
    expect(tipChannels(null, false)).toEqual({ window: true, voice: false });
  });

  it('tells what to expect from the overlay', () => {
    expect(windowModeNote('fullscreen')).toContain('fala as dicas em voz alta');
    expect(windowModeNote('borderless')).toContain('aparecem por cima do jogo');
    expect(windowModeNote(null)).toContain('Sem bordas ou Janela');
  });

  it('keeps assistant tips on screen longer than the coach one-liners', () => {
    const tip = { id: 'a', title: 'x', text: 'y', time: 0 };
    expect(tipLifetime({ ...tip, kind: 'ai' })).toBeGreaterThan(tipLifetime({ ...tip, kind: 'item' }));
  });
});

describe('overlay placement', () => {
  it('reads the game window rectangle printed by the lookup', () => {
    expect(parseWindowRect('0 0 1920 1080\r\n')).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(parseWindowRect('-1920 1 0 1081')).toEqual({ x: -1920, y: 1, width: 1920, height: 1080 });
    // Minimized (fullscreen alt-tabbed), not found, or an error message: nowhere to show.
    expect(parseWindowRect('-32000 -32000 -31840 -31972')).toBeNull();
    expect(parseWindowRect('')).toBeNull();
    expect(parseWindowRect('Add-Type : falhou')).toBeNull();
  });

  it('puts the overlay on the right side of the game, on the game monitor', () => {
    const size = { width: 380, height: 460 };
    // The case that failed: game on the main monitor, mouse on the one to its left.
    expect(overlayBounds({ x: 0, y: 0, width: 1920, height: 1080 }, size)).toEqual({ x: 1522, y: 216, width: 380, height: 460 });
    expect(overlayBounds({ x: -1920, y: 1, width: 1920, height: 1080 }, size)).toEqual({ x: -398, y: 217, width: 380, height: 460 });
    // Windowed game: inside its window.
    expect(overlayBounds({ x: 200, y: 100, width: 1280, height: 720 }, size)).toEqual({ x: 1082, y: 244, width: 380, height: 460 });
  });
});

describe('TipBoard', () => {
  const tip = (id: string, kind: LiveTip['kind']): LiveTip => ({ id, kind, title: 't', text: 'x', time: 0 });

  it('says the overlay is empty once the last tip and its exit animation are over', () => {
    const board = new TipBoard();
    expect(board.emptyAt(1000)).toBe(1000);
    board.add(tip('a', 'ai'), 0);
    board.add(tip('b', 'item'), 5000);
    // The AI tip lives longer even though the item tip came later.
    expect(board.emptyAt(6000)).toBe(tipLifetime(tip('a', 'ai')) + tipExit);
    expect(board.emptyAt(20000)).toBe(20000);
  });

  it('lets a new status panel replace the old one and dismisses it early', () => {
    const board = new TipBoard();
    board.add(tip('s1', 'status'), 0);
    board.add(tip('s2', 'status'), 11000);
    expect(board.emptyAt(11000)).toBe(11000 + tipLifetime(tip('s2', 'status')) + tipExit);
    board.dismiss('status', 12000);
    expect(board.emptyAt(12000)).toBe(12000 + tipExit);
  });

  it('keeps only the three newest tips, like the overlay page', () => {
    const board = new TipBoard();
    board.add(tip('ai', 'ai'), 0);
    for (const id of ['1', '2', '3']) board.add(tip(id, 'item'), 1000);
    expect(board.emptyAt(1000)).toBe(1000 + tipLifetime(tip('1', 'item')) + tipExit);
  });
});
