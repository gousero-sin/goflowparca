import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import type { ScreenLine, ScreenText } from './augment-offer';

/** What the helper answers to a scan, shaped; null for anything else (an error, a stray line). */
export function parseScreenText(line: string): ScreenText | null {
  let raw: unknown;
  try { raw = JSON.parse(line); } catch { return null; }
  if (typeof raw !== 'object' || raw === null) return null;
  const { width, height, lines } = raw as { width?: unknown; height?: unknown; lines?: unknown };
  if (typeof width !== 'number' || typeof height !== 'number' || width <= 0 || height <= 0 || !Array.isArray(lines)) return null;
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const shaped: ScreenLine[] = [];
  for (const item of lines as Array<Partial<Record<keyof ScreenLine, unknown>> | null>) {
    const [x, y, w, h] = [number(item?.x), number(item?.y), number(item?.w), number(item?.h)];
    if (typeof item?.text !== 'string' || x === null || y === null || w === null || h === null) continue;
    shaped.push({ text: item.text.slice(0, 200), x, y, w, h });
  }
  return { width, height, lines: shaped };
}

/**
 * Reads text off the game window through a small helper (src/native/parca-eyes.cs): it copies a band
 * of the screen where the game is and runs Windows' own text recognition on it. Nothing is injected
 * into the game and the image never leaves the helper. It runs only while something asks for scans,
 * one at a time.
 */
export class ScreenReader {
  private child: ChildProcessByStdio<Writable, Readable, null> | null = null;
  private starting: Promise<boolean> | null = null;
  private waiting: ((line: string | null) => void) | null = null;
  /** The helper could not run (missing, blocked, no recognizer installed): not tried again this session. */
  private broken = false;

  constructor(private readonly command: string, private readonly args: string[] = [], private readonly timeoutMs = 4000) {}

  /** False once the helper proved it cannot run here. */
  get available(): boolean { return !this.broken; }

  /** The text in the band (see `augmentBand`); null when the game has no window, the helper is busy or cannot run. */
  async scan(band: { halfWidth: number; top: number; height: number }): Promise<ScreenText | null> {
    if (this.broken || this.waiting || !(await this.start())) return null;
    const child = this.child;
    if (!child || this.waiting) return null;
    const answer = await new Promise<string | null>(resolve => {
      const timer = setTimeout(() => { if (this.waiting === done) { this.waiting = null; this.stop(); } resolve(null); }, this.timeoutMs);
      const done = (line: string | null) => { clearTimeout(timer); resolve(line); };
      this.waiting = done;
      child.stdin.write(`scan ${band.halfWidth} ${band.top} ${band.height}\n`);
    });
    return answer ? parseScreenText(answer) : null;
  }

  /** The helper quits when its stdin closes; killed too, in case it hangs. */
  stop(): void {
    const child = this.child;
    this.child = null;
    this.starting = null;
    this.waiting?.(null);
    this.waiting = null;
    child?.stdin.end();
    child?.kill();
  }

  private start(): Promise<boolean> {
    if (this.child) return this.starting ?? Promise.resolve(true);
    this.starting = new Promise(resolve => {
      const child = spawn(this.command, this.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      this.child = child;
      let ready = false;
      const end = () => {
        if (this.child === child) { this.child = null; this.starting = null; }
        if (!ready) { this.broken = true; resolve(false); }
        const waiting = this.waiting;
        if (waiting && this.child === null) { this.waiting = null; waiting(null); }
      };
      child.on('error', end);
      child.on('close', end);
      child.stdin.on('error', () => undefined); // Writing to a helper that already quit.
      createInterface({ input: child.stdout }).on('line', line => {
        if (!ready) { if (line === 'ready') { ready = true; resolve(true); } return; }
        const waiting = this.waiting;
        this.waiting = null;
        waiting?.(line);
      });
    });
    return this.starting;
  }
}
