import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

export type LocateDeps = {
  env: Record<string, string | undefined>;
  isFile(file: string): Promise<boolean>;
  /** Subdirectories of `dir`, newest first; empty when it does not exist. */
  newestDirs(dir: string): Promise<string[]>;
};

export const defaultDeps: LocateDeps = {
  env: process.env,
  isFile: async file => {
    try { return (await stat(file)).isFile(); }
    catch { return false; }
  },
  newestDirs: async dir => {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      const dirs = await Promise.all(entries.filter(entry => entry.isDirectory()).map(async entry => {
        const full = path.join(dir, entry.name);
        return { full, time: (await stat(full)).mtimeMs };
      }));
      return dirs.sort((a, b) => b.time - a.time).map(item => item.full);
    } catch { return []; }
  },
};

/**
 * Finds the Codex CLI. The Codex desktop app does not put it on PATH: it ships it under
 * %LOCALAPPDATA%\OpenAI\Codex\bin\<build>\codex.exe, and the build folder changes on updates.
 * Only .exe files are accepted, since Node cannot spawn .cmd shims without a shell.
 */
export async function locateCodex(deps: LocateDeps = defaultDeps): Promise<string | null> {
  const { env } = deps;
  const candidates: string[] = [];
  if (env.LEAGUEPARCA_CODEX) candidates.push(env.LEAGUEPARCA_CODEX);
  for (const dir of (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)) {
    candidates.push(path.join(dir, 'codex.exe'));
  }
  if (env.LOCALAPPDATA) {
    for (const build of await deps.newestDirs(path.join(env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin'))) {
      candidates.push(path.join(build, 'codex.exe'));
    }
  }
  if (env.USERPROFILE) candidates.push(path.join(env.USERPROFILE, '.codex', 'plugins', '.plugin-appserver', 'codex.exe'));
  for (const candidate of candidates) {
    if (await deps.isFile(candidate)) return candidate;
  }
  return null;
}
