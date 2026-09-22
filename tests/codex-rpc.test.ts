import { describe, expect, it } from 'vitest';
import { CodexRpc } from '../src/main/codex/rpc';

describe('CodexRpc', () => {
  it('waits for a complete JSON line before resolving a request', async () => {
    let settled = false;
    const lines: string[] = [];
    const rpc = new CodexRpc(line => lines.push(line));
    const reply = rpc.request('model/list', {}).then(result => { settled = true; return result; });
    expect(JSON.parse(lines[0]).id).toBe(1);
    rpc.feed(Buffer.from('{"id":1,"result":{"ok":true'));
    expect(settled).toBe(false);
    rpc.feed(Buffer.from('}}\n'));
    await expect(reply).resolves.toEqual({ ok: true });
  });

  it('rejects a JSON-RPC error without resolving a response', async () => {
    const rpc = new CodexRpc(() => undefined);
    const reply = rpc.request('thread/start', {});
    rpc.feed(Buffer.from('{"id":1,"error":{"code":-1,"message":"model unavailable"}}\n'));
    await expect(reply).rejects.toThrow('model unavailable');
  });

  it('preserves UTF-8 characters split across stdout chunks', async () => {
    const rpc = new CodexRpc(() => undefined);
    const reply = rpc.request('model/list', {});
    const bytes = Buffer.from('{"id":1,"result":{"text":"Olá"}}\n');
    const cut = bytes.indexOf(Buffer.from('á')[0]) + 1;
    rpc.feed(bytes.subarray(0, cut));
    rpc.feed(bytes.subarray(cut));
    await expect(reply).resolves.toEqual({ text: 'Olá' });
  });
});
