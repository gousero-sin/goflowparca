import { describe, expect, it } from 'vitest';
import { Assistant } from '../src/main/codex/assistant';
import { CodexRpc } from '../src/main/codex/rpc';

function fakeServer(fail = false, accountType = 'chatgpt', transientModelErrors = 0) {
  const messages: Array<{ method: string; params?: Record<string, unknown> }> = [];
  let rpc!: CodexRpc;
  rpc = new CodexRpc(line => {
    const request = JSON.parse(line) as { id?: number; method: string; params?: Record<string, unknown> };
    messages.push(request);
    if (request.id === undefined) return;
    let result: unknown = {};
    if (request.method === 'account/read') result = { account: { type: accountType } };
    if (request.method === 'model/list' && transientModelErrors > 0) {
      transientModelErrors--;
      queueMicrotask(() => rpc.feed(Buffer.from(`${JSON.stringify({ id: request.id, error: { code: -1, message: 'temporariamente indisponível' } })}\n`)));
      return;
    }
    if (request.method === 'model/list') result = { data: [{ model: 'gpt-6-luna', inputModalities: ['text', 'image'] }] };
    if (request.method === 'thread/start') result = { thread: { id: 'thread-1' } };
    if (request.method === 'turn/start') result = { turn: { id: 'turn-1' } };
    queueMicrotask(() => {
      rpc.feed(Buffer.from(`${JSON.stringify({ id: request.id, result })}\n`));
      if (request.method === 'turn/start') {
        if (!fail) rpc.feed(Buffer.from(JSON.stringify({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item: { type: 'agentMessage', text: 'Vamos revisar sua partida.' } } }) + '\n'));
        rpc.feed(Buffer.from(JSON.stringify({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id: 'turn-1', status: fail ? 'failed' : 'completed', error: fail ? { message: 'limite atingido' } : undefined } } }) + '\n'));
      }
    });
  });
  return { rpc, messages };
}

describe('Assistant', () => {
  it('uses Luna, sends a local image, and returns the completed answer', async () => {
    const server = fakeServer();
    const assistant = new Assistant(server.rpc, 'C:/LeagueParca');
    await expect(assistant.ask('Como fui?', 'C:/temp/match.png')).resolves.toBe('Vamos revisar sua partida.');
    expect(server.messages.find(m => m.method === 'thread/start')?.params?.model).toBe('gpt-6-luna');
    expect(server.messages.find(m => m.method === 'thread/start')?.params?.ephemeral).toBe(true);
    expect(server.messages.some(m => m.method === 'account/read')).toBe(true);
    expect(server.messages.find(m => m.method === 'turn/start')?.params?.input).toEqual([
      { type: 'text', text: 'Como fui?' },
      { type: 'localImage', path: 'C:/temp/match.png' },
    ]);
    expect(server.messages.some(m => m.method.includes('queue'))).toBe(false);
  });

  it('rejects a failed turn instead of returning a partial answer', async () => {
    const server = fakeServer(true);
    const assistant = new Assistant(server.rpc, 'C:/LeagueParca');
    await expect(assistant.ask('Oi')).rejects.toThrow('limite atingido');
  });

  it('refuses API-key authentication before creating a thread', async () => {
    const server = fakeServer(false, 'apiKey');
    await expect(new Assistant(server.rpc, 'C:/LeagueParca').ask('Oi')).rejects.toThrow('codex login');
    expect(server.messages.some(m => m.method === 'thread/start')).toBe(false);
  });

  it('retries setup errors without initializing the same connection twice', async () => {
    const server = fakeServer(false, 'chatgpt', 1);
    const assistant = new Assistant(server.rpc, 'C:/LeagueParca');
    await expect(assistant.ask('Oi')).rejects.toThrow('temporariamente indisponível');
    await expect(assistant.ask('Oi novamente')).resolves.toBe('Vamos revisar sua partida.');
    expect(server.messages.filter(m => m.method === 'initialize')).toHaveLength(1);
  });
});
