import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { GameWindowMode } from '../../shared/contracts';

const modes: Record<string, GameWindowMode> = { 0: 'fullscreen', 1: 'windowed', 2: 'borderless' };

/** Display mode the player chose in the game's video settings (`WindowMode` in Config/game.cfg). */
export function parseWindowMode(config: string): GameWindowMode | null {
  const value = /^\s*WindowMode\s*=\s*(\d)\s*$/m.exec(config)?.[1];
  return value !== undefined ? modes[value] ?? null : null;
}

export async function readWindowMode(leagueDirectory: string): Promise<GameWindowMode | null> {
  try { return parseWindowMode(await readFile(path.join(leagueDirectory, 'Config', 'game.cfg'), 'utf8')); }
  catch { return null; }
}

export interface ScreenRect { x: number; y: number; width: number; height: number }

/** `left top right bottom` printed by the lookup below. A minimized window sits at -32000: not a place to show anything. */
export function parseWindowRect(output: string): ScreenRect | null {
  const match = /^(-?\d+) (-?\d+) (-?\d+) (-?\d+)$/m.exec(output.replace(/\r/g, ''));
  if (!match) return null;
  const [left, top, right, bottom] = match.slice(1).map(Number) as [number, number, number, number];
  if (left <= -32000 || top <= -32000 || right - left < 320 || bottom - top < 240) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Where the overlay goes over the game: its right side, between the scoreboard and the minimap. */
export function overlayBounds(game: ScreenRect, size: { width: number; height: number }): ScreenRect {
  return {
    x: Math.round(game.x + game.width - size.width - 18),
    y: Math.round(game.y + game.height * 0.2),
    width: size.width, height: size.height,
  };
}

// user32 FindWindow/GetWindowRect on the game's window, in physical pixels. Only the window's
// position is read: nothing is sent to the game or its process. One line: PowerShell reads stdin line by line.
const lookup = [
  "Add-Type -Namespace LeagueParca -Name GameWindow -MemberDefinition '",
  '[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string windowClass, string title);',
  '[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);',
  '[DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);',
  'struct Rect { public int Left, Top, Right, Bottom; }',
  'public static string Locate(string title) {',
  'SetThreadDpiAwarenessContext(new IntPtr(-4));',
  'IntPtr window = FindWindow(null, title); Rect rect;',
  'if (window == IntPtr.Zero || !GetWindowRect(window, out rect)) return "";',
  'return rect.Left + " " + rect.Top + " " + rect.Right + " " + rect.Bottom; }',
  "'; [LeagueParca.GameWindow]::Locate('League of Legends (TM) Client')",
].join(' ');

/** The game window's rectangle in physical pixels, or null when the game has no window on screen. */
export function readGameRect(): Promise<ScreenRect | null> {
  const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise(resolve => {
    const child = spawn(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { output += chunk; });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', () => { clearTimeout(timer); resolve(parseWindowRect(output)); });
    child.stdin.end(`${lookup}\n`);
  });
}
