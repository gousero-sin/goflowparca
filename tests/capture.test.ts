import { describe, expect, it, vi } from 'vitest';
import { access } from 'node:fs/promises';
import { desktopCapturer } from 'electron';
import { captureSelectedWindow, listLeagueWindows } from '../src/main/capture';

vi.mock('electron', () => ({ desktopCapturer: { getSources: vi.fn() } }));

describe('captureSelectedWindow', () => {
  it('rejects when the selected window disappears', async () => {
    await expect(captureSelectedWindow('gone', async () => [])).rejects.toThrow('Janela não encontrada');
  });

  it('removes the temporary image after use', async () => {
    const shot = await captureSelectedWindow('window-1', async () => [
      { id: 'window-1', name: 'League of Legends', thumbnail: { isEmpty: () => false, toPNG: () => Buffer.from('fake-png') } },
    ]);
    await expect(access(shot.path)).resolves.toBeUndefined();
    await shot.cleanup();
    await expect(access(shot.path)).rejects.toThrow();
  });

  it('enumerates names without requesting window thumbnails', async () => {
    vi.mocked(desktopCapturer.getSources).mockResolvedValueOnce([
      { id: 'client', name: 'League of Legends' },
      { id: 'game', name: 'League of Legends (TM) Client' },
    ] as Awaited<ReturnType<typeof desktopCapturer.getSources>>);
    await expect(listLeagueWindows()).resolves.toEqual([{ id: 'client', name: 'League of Legends' }]);
    expect(desktopCapturer.getSources).toHaveBeenCalledWith({ types: ['window'], thumbnailSize: { width: 0, height: 0 } });
  });
});
