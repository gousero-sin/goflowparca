import type { GameWindowMode, LiveTip } from './contracts';

/** How long a tip stays on the overlay: assistant answers, scouting and the status panel take longer to read than the coach's one-liners. */
export const tipLifetime = (tip: LiveTip) => (tip.kind === 'ai' || tip.kind === 'augment' || tip.kind === 'scouting' ? 16000 : tip.kind === 'status' || tip.kind === 'benchmark' ? 12000 : 9000);
/** Exit animation after the lifetime ends. */
export const tipExit = 450;

/**
 * How tips reach the player. Over League's fullscreen a window cannot stay on top without fighting
 * the game for the top of the screen, which makes the game flicker; there the Parça speaks instead.
 * In borderless or windowed mode the overlay shows, and speaks too if the voice is on.
 */
export function tipChannels(mode: GameWindowMode | null, voice: boolean): { window: boolean; voice: boolean } {
  const fullscreen = mode === 'fullscreen';
  return { window: !fullscreen, voice: voice || fullscreen };
}

/**
 * The tips on the overlay and until when, by the overlay page's rules (a tip with the same id or a new
 * status panel replaces the old one, at most 3), so the window hides as soon as it is empty: a window
 * left over the game, even empty and transparent, keeps Windows composing the game's frames instead
 * of handing the screen straight to it.
 */
export class TipBoard {
  private shown: Array<{ id: string; kind: LiveTip['kind']; until: number }> = [];

  add(tip: LiveTip, now: number): void {
    const others = this.shown.filter(item => item.id !== tip.id && !(tip.kind === 'status' && item.kind === 'status'));
    this.shown = [...others, { id: tip.id, kind: tip.kind, until: now + tipLifetime(tip) + tipExit }].slice(-3);
  }

  /** Tips of this kind leave now (their exit animation still plays). */
  dismiss(kind: LiveTip['kind'], now: number): void {
    for (const item of this.shown) if (item.kind === kind) item.until = Math.min(item.until, now + tipExit);
  }

  /** When the last tip is off the screen; `now` when nothing is on it. */
  emptyAt(now: number): number {
    this.shown = this.shown.filter(item => item.until > now);
    return Math.max(now, ...this.shown.map(item => item.until));
  }

  clear(): void {
    this.shown = [];
  }
}
