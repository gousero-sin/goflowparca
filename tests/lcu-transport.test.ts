import { describe, expect, it, vi } from 'vitest';
import { LcuTransport, parseLockfile } from '../src/main/lcu/transport';

const lockfile = 'LeagueClient:12:54321:secret:https';

describe('parseLockfile', () => {
  it('reads the port and credential from a valid client lockfile', () => {
    expect(parseLockfile(lockfile)).toEqual({ pid: 12, port: 54321, password: 'secret' });
  });

  it.each([
    'LeagueClient:bad:1:x:https',
    'LeagueClient:12:0:x:http',
    'LeagueClient:12:99999:x:https',
    'LeagueClient:12:54321::https',
  ])('rejects a malformed lockfile: %s', raw => {
    expect(() => parseLockfile(raw)).toThrow();
  });
});

describe('LcuTransport', () => {
  it('sends requests only to loopback and authenticates as riot', async () => {
    const request = vi.fn(async () => ({ status: 200, body: '"Lobby"' }));
    const lcu = new LcuTransport(async () => lockfile, request);
    expect(await lcu.request<string>('GET', '/lol-gameflow/v1/gameflow-phase')).toBe('Lobby');
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://127.0.0.1:54321/lol-gameflow/v1/gameflow-phase',
      headers: expect.objectContaining({ Authorization: 'Basic cmlvdDpzZWNyZXQ=' }),
    }));
    await expect(lcu.request('GET', 'https://evil.example')).rejects.toThrow();
    await expect(lcu.request('GET', '//evil.example')).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('treats a stale lockfile as offline', async () => {
    const request = vi.fn(async () => { throw new Error('connection refused'); });
    const lcu = new LcuTransport(async () => lockfile, request);
    await expect(lcu.probe()).resolves.toBe(false);
  });
});
