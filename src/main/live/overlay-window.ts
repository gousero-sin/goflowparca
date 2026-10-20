import { BrowserWindow, screen, type Rectangle } from 'electron';
import path from 'node:path';
import type { LiveTip } from '../../shared/contracts';
import { TipBoard } from '../../shared/tips';
import { overlayBounds } from './game-display';

const size = { width: 380, height: 460 };
/** While a tip is on screen, the game may raise itself above the overlay (it does when it gets focus): re-claim the top this often. */
const reclaimEvery = 1000;

/**
 * Transparent window for the floating tips. A separate, ordinary window: nothing is injected into
 * the game. It never takes focus or input (clicks go through to the game).
 *
 * It opens over the game window (on the game's monitor, not on whichever one the mouse is) and is on
 * screen only while a tip is, re-claiming the top of the z-order meanwhile (the game raises itself
 * when it gets focus). Over fullscreen the automatic tips are only spoken, since fighting a
 * fullscreen game makes it flicker; the window shows there only for the panel the player asks for
 * (Ctrl+Alt+P).
 */
export class OverlayWindow {
  private window: BrowserWindow | null = null;
  private loaded: Promise<void> = Promise.resolve();
  private readonly board = new TipBoard();
  private hideTimer: NodeJS.Timeout | null = null;
  private reclaimTimer: NodeJS.Timeout | null = null;
  /** Placed over the game window; false while it sits over the mouse's monitor (game window not found yet). */
  private overGame = false;

  /** `gameArea`: the game window's rectangle in screen DIPs, or null when it is not found. */
  constructor(private readonly directory: string, private readonly gameArea: () => Promise<Rectangle | null>) {}

  show(tip: LiveTip, channels: { window: boolean; voice: boolean }): void {
    const window = this.ensure();
    const placed = channels.window && (!window.isVisible() || !this.overGame) ? this.place(window) : Promise.resolve();
    void Promise.all([this.loaded, placed]).then(() => {
      if (window.isDestroyed()) return;
      window.webContents.send('overlay:tip', tip, channels.voice);
      if (!channels.window) return; // Over fullscreen only the voice speaks.
      this.board.add(tip, Date.now());
      if (!window.isVisible()) window.showInactive(); // Without activating: the game keeps focus and input.
      this.hideWhenEmpty();
      this.keepOnTop(window);
    });
  }

  /** Takes tips of this kind off the screen now (the hotkey pressed again). */
  dismiss(kind: LiveTip['kind']): void {
    if (!this.window || this.window.isDestroyed()) return;
    this.window.webContents.send('overlay:dismiss', kind);
    this.board.dismiss(kind, Date.now());
    if (this.window.isVisible()) this.hideWhenEmpty();
  }

  /** Nothing left on screen, or the match ended. */
  hide(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    if (this.reclaimTimer) clearInterval(this.reclaimTimer);
    this.hideTimer = null;
    this.reclaimTimer = null;
    this.board.clear();
    this.overGame = false;
    if (this.window && !this.window.isDestroyed()) this.window.hide();
  }

  destroy(): void {
    this.hide();
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }

  private async place(window: BrowserWindow): Promise<void> {
    const game = await this.gameArea().catch(() => null);
    if (window.isDestroyed()) return;
    this.overGame = game !== null;
    window.setBounds(overlayBounds(game ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, size));
  }

  private hideWhenEmpty(): void {
    const now = Date.now();
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), this.board.emptyAt(now) - now + 100);
  }

  private keepOnTop(window: BrowserWindow): void {
    const claim = () => {
      if (window.isDestroyed() || !window.isVisible()) {
        if (this.reclaimTimer) clearInterval(this.reclaimTimer);
        this.reclaimTimer = null;
        return;
      }
      window.setAlwaysOnTop(true, 'screen-saver');
      window.moveTop(); // Without activating: the game keeps focus and input.
    };
    claim();
    this.reclaimTimer ??= setInterval(claim, reclaimEvery);
  }

  private ensure(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const window = new BrowserWindow({
      ...size,
      transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      focusable: false, skipTaskbar: true, hasShadow: false, show: false, backgroundColor: '#00000000',
      title: 'LeagueParça ao vivo',
      webPreferences: {
        preload: path.join(this.directory, 'overlay-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
        // Hidden between tips: its timers and voice must keep running.
        backgroundThrottling: false,
      },
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setIgnoreMouseEvents(true);
    this.loaded = window.loadFile(path.join(this.directory, 'overlay.html')).catch(() => undefined);
    this.window = window;
    return window;
  }
}
