import path from 'node:path';
import { defaultDeps, type LocateDeps } from '../codex/locate';

const pathDirs = (env: LocateDeps['env']) => (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);

async function firstFile(candidates: string[], deps: LocateDeps): Promise<string | null> {
  for (const candidate of candidates) {
    if (await deps.isFile(candidate)) return candidate;
  }
  return null;
}

/**
 * Finds Claude Code, the program whose sign-in the Parça uses for Claude: on PATH, where its own
 * installer puts it (%USERPROFILE%\.local\bin), or the copy the Claude desktop app keeps under
 * %APPDATA%\Claude\claude-code\<version>, directly or one folder down (<version>\<build>), as newer
 * desktop apps do. The desktop app itself is also a claude.exe, under WindowsApps: that one is the
 * app, not the command line, so it is skipped.
 */
export async function locateClaude(deps: LocateDeps = defaultDeps): Promise<string | null> {
  const { env } = deps;
  const candidates: string[] = [];
  if (env.LEAGUEPARCA_CLAUDE) candidates.push(env.LEAGUEPARCA_CLAUDE);
  for (const dir of pathDirs(env)) {
    if (!/[\\/]WindowsApps([\\/]|$)/i.test(dir)) candidates.push(path.join(dir, 'claude.exe'));
  }
  if (env.USERPROFILE) candidates.push(path.join(env.USERPROFILE, '.local', 'bin', 'claude.exe'));
  if (env.APPDATA) {
    for (const version of await deps.newestDirs(path.join(env.APPDATA, 'Claude', 'claude-code'))) {
      candidates.push(path.join(version, 'claude.exe'));
      for (const build of await deps.newestDirs(version)) candidates.push(path.join(build, 'claude.exe'));
    }
  }
  return firstFile(candidates, deps);
}

/** Finds the Gemini CLI: npm installs it as a gemini.cmd shim, on PATH or under %APPDATA%\npm. */
export async function locateGemini(deps: LocateDeps = defaultDeps): Promise<string | null> {
  const { env } = deps;
  const candidates: string[] = [];
  if (env.LEAGUEPARCA_GEMINI) candidates.push(env.LEAGUEPARCA_GEMINI);
  for (const dir of pathDirs(env)) candidates.push(path.join(dir, 'gemini.exe'), path.join(dir, 'gemini.cmd'));
  if (env.APPDATA) candidates.push(path.join(env.APPDATA, 'npm', 'gemini.cmd'));
  return firstFile(candidates, deps);
}
