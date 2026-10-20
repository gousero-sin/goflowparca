import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

export type GameKey = 'P' | 'O';

/**
 * Ctrl+Alt+P and Ctrl+Alt+O while League has the focus. The game blocks the global shortcuts Windows
 * offers apps (Electron's globalShortcut only fires with the game out of focus), so a small helper
 * (src/native/parca-keys.cs) reads the keyboard's raw input in the background and prints only those
 * two combinations: "ready" once it listens, then "P" or "O" per press. It runs only during a match.
 */
export class GameKeys {
  private child: ChildProcessByStdio<Writable, Readable, null> | null = null;

  /** `onLost`: the helper stopped by itself while listening. */
  constructor(
    private readonly command: string,
    private readonly onKey: (key: GameKey) => void,
    private readonly onLost: () => void,
    private readonly args: string[] = [],
  ) {}

  /** True once the helper listens; false when it cannot run (missing, blocked by the system). */
  start(): Promise<boolean> {
    if (this.child) return Promise.resolve(true);
    return new Promise(resolve => {
      const child = spawn(this.command, this.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      this.child = child;
      let listening = false;
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        const current = this.child === child;
        if (current) this.child = null;
        if (!listening) resolve(false);
        else if (current) this.onLost();
      };
      child.on('error', end);
      child.on('close', end);
      child.stdin.on('error', () => undefined); // Writing to a helper that already quit.
      createInterface({ input: child.stdout }).on('line', line => {
        if (line === 'ready') { listening = true; resolve(true); }
        else if (listening && (line === 'P' || line === 'O')) this.onKey(line);
      });
    });
  }

  /** The helper quits when its stdin closes; killed too, in case it hangs. */
  stop(): void {
    const child = this.child;
    this.child = null;
    child?.stdin.end();
    child?.kill();
  }
}
