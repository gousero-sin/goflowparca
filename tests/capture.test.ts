import { describe, expect, it } from 'vitest';
import { access } from 'node:fs/promises';
import { captureSelectedWindow } from '../src/main/capture';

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
});
