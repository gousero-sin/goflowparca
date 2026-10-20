import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { locateCodex, type LocateDeps } from '../src/main/codex/locate';

function deps(files: string[], env: Record<string, string>, builds: string[] = []): LocateDeps {
  const existing = new Set(files.map(file => path.normalize(file)));
  return {
    env,
    isFile: async file => existing.has(path.normalize(file)),
    newestDirs: async dir => builds.map(build => path.join(dir, build)),
  };
}

const appData = 'C:/Users/me/AppData/Local';
const home = 'C:/Users/me';

describe('locateCodex', () => {
  it('prefers a codex.exe on PATH', async () => {
    const onPath = path.join('C:/tools', 'codex.exe');
    expect(await locateCodex(deps([onPath, `${appData}/OpenAI/Codex/bin/abc/codex.exe`], { PATH: `C:/other${path.delimiter}C:/tools`, LOCALAPPDATA: appData }, ['abc']))).toBe(onPath);
  });

  it('finds the CLI bundled with the Codex app, newest build first', async () => {
    const newest = path.join(appData, 'OpenAI', 'Codex', 'bin', 'new', 'codex.exe');
    const older = path.join(appData, 'OpenAI', 'Codex', 'bin', 'old', 'codex.exe');
    expect(await locateCodex(deps([older, newest], { PATH: 'C:/tools', LOCALAPPDATA: appData }, ['new', 'old']))).toBe(newest);
  });

  it('skips a build folder without codex.exe', async () => {
    const older = path.join(appData, 'OpenAI', 'Codex', 'bin', 'old', 'codex.exe');
    expect(await locateCodex(deps([older], { LOCALAPPDATA: appData }, ['new', 'old']))).toBe(older);
  });

  it('falls back to the plugin app-server copy and honors an explicit override', async () => {
    const plugin = path.join(home, '.codex', 'plugins', '.plugin-appserver', 'codex.exe');
    expect(await locateCodex(deps([plugin], { USERPROFILE: home }))).toBe(plugin);
    expect(await locateCodex(deps(['D:/codex/codex.exe', plugin], { USERPROFILE: home, LEAGUEPARCA_CODEX: 'D:/codex/codex.exe' }))).toBe('D:/codex/codex.exe');
  });

  it('returns null when Codex is not installed', async () => {
    expect(await locateCodex(deps([], { PATH: 'C:/tools', LOCALAPPDATA: appData, USERPROFILE: home }))).toBeNull();
  });
});
