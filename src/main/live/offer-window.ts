import { BrowserWindow, type Rectangle } from 'electron';
import path from 'node:path';
import type { AugmentOffer } from '../../shared/contracts';
import { marksLayout } from './augment-offer';

/** The cards may stay up for as long as the player takes; the marks do not outlive a forgotten offer. */
const longest = 120_000;
const reclaimEvery = 1000;

/**
 * The tier of each augment card, shown right above it: a separate, transparent window that never
 * takes focus or input, like the tips'. On screen only while the cards are.
 */
export class OfferWindow {
  private window: BrowserWindow | null = null;
  private loaded: Promise<void> = Promise.resolve();
  private hideTimer: NodeJS.Timeout | null = null;
  private reclaimTimer: NodeJS.Timeout | null = null;

  /** `gameArea`: the game window's rectangle in screen DIPs, or null when it is not found. */
  constructor(private readonly directory: string, private readonly gameArea: () => Promise<Rectangle | null>) {}

  show(offer: AugmentOffer): void {
    const window = this.ensure();
    void Promise.all([this.loaded, this.gameArea().catch(() => null)]).then(([, game]) => {
      if (window.isDestroyed() || !game) return;
      const { bounds, marks } = marksLayout(offer, game);
      window.setBounds(bounds);
      window.webContents.send('overlay:offer', marks);
      if (!window.isVisible()) window.showInactive(); // Without activating: the game keeps focus and input.
      const claim = () => {
        if (window.isDestroyed() || !window.isVisible()) return;
        window.setAlwaysOnTop(true, 'screen-saver');
        window.moveTop();
      };
      claim();
      this.reclaimTimer ??= setInterval(claim, reclaimEvery);
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => this.hide(), longest);
    });
  }

  hide(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    if (this.reclaimTimer) clearInterval(this.reclaimTimer);
    this.hideTimer = null;
    this.reclaimTimer = null;
    if (!this.window || this.window.isDestroyed()) return;
    this.window.webContents.send('overlay:offer', null);
    this.window.hide();
  }

  destroy(): void {
    this.hide();
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }

  private ensure(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const window = new BrowserWindow({
      width: 900, height: 70,
      transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      focusable: false, skipTaskbar: true, hasShadow: false, show: false, backgroundColor: '#00000000',
      title: 'LeagueParça aprimoramentos',
      webPreferences: { preload: path.join(this.directory, 'overlay-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setIgnoreMouseEvents(true);
    this.loaded = window.loadFile(path.join(this.directory, 'overlay.html'), { hash: 'offer' }).catch(() => undefined);
    this.window = window;
    return window;
  }
}
