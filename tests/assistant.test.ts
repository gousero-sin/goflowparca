import { describe, expect, it } from 'vitest';
import { Assistant, webSearchConfig } from '../src/main/codex/assistant';
import { CodexRpc } from '../src/main/codex/rpc';

/**
 * What the fake Codex knows: the user's MCP servers, whether config/read exists, and which thread/start settings it
 * rejects (only the tool switches, or any `config`).
 */
type FakeCodex = { mcpServers?: Record<string, unknown> | null; noConfigRead?: boolean; rejects?: 'userTools' | 'config' };

function fakeServer(fail = false, accountType = 'chatgpt', transientModelErrors = 0, codex: FakeCodex = {}) {
  const messages: Array<{ method: string; params?: Record<string, unknown> }> = [];
  let rpc!: CodexRpc;
  const error = (id: number, message: string) => queueMicrotask(() => rpc.feed(Buffer.from(`${JSON.stringify({ id, error: { code: -1, message } })}\n`)));
  rpc = new CodexRpc(line => {
    const request = JSON.parse(line) as { id?: number; method: string; params?: Record<string, unknown> };
    messages.push(request);
    if (request.id === undefined) return;
    let result: unknown = {};
    if (request.method === 'account/read') result = { account: { type: accountType } };
    if (request.method === 'model/list' && transientModelErrors > 0) {
      transientModelErrors--;
      error(request.id, 'temporariamente indisponível');
      return;
    }
    if (request.method === 'config/read' && codex.noConfigRead) { error(request.id, 'Invalid request: unknown variant `config/read`'); return; }
    const config = request.params?.config as Record<string, unknown> | undefined;
    if (request.method === 'thread/start' && config && (codex.rejects === 'config' || (codex.rejects === 'userTools' && ('features' in config || 'mcp_servers' in config)))) {
      error(request.id, 'failed to load configuration: unknown field');
      return;
    }
    if (request.method === 'config/read') result = { config: { model: 'gpt-6-luna', mcp_servers: codex.mcpServers ?? null } };
    if (request.method === 'model/list') result = { data: [{ model: 'gpt-6-luna', inputModalities: ['text', 'image'], defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }] }] };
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

  it('sends Luna default effort on normal turns and a faster one only when asked', async () => {
    const server = fakeServer();
    const assistant = new Assistant(server.rpc, 'C:/LeagueParca');
    await assistant.ask('Build?', undefined, { effort: 'low' });
    await assistant.ask('E agora?');
    await assistant.ask('Outra', undefined, { effort: 'high' });
    expect(server.messages.filter(m => m.method === 'turn/start').map(m => m.params?.effort)).toEqual(['low', 'medium', 'medium']);
  });

  it('starts threads with web search and without the user apps, plugins and MCP servers', async () => {
    const server = fakeServer(false, 'chatgpt', 0, { mcpServers: { rea: { command: 'node', enabled: true }, node_repl: { command: 'node_repl.exe' } } });
    await new Assistant(server.rpc, 'C:/LeagueParca').ask('Build da Ahri?');
    expect(server.messages.find(m => m.method === 'config/read')?.params).toEqual({ cwd: 'C:/LeagueParca' });
    const starts = server.messages.filter(m => m.method === 'thread/start');
    expect(starts).toHaveLength(1);
    expect(starts[0].params?.config).toEqual({
      ...webSearchConfig,
      features: { apps: false, plugins: false },
      mcp_servers: { rea: { enabled: false }, node_repl: { enabled: false } },
    });
  });

  it('leaves mcp_servers out when the user has none or this Codex cannot read its config', async () => {
    for (const codex of [{ mcpServers: null }, { mcpServers: {} }, { noConfigRead: true }]) {
      const server = fakeServer(false, 'chatgpt', 0, codex);
      await expect(new Assistant(server.rpc, 'C:/LeagueParca').ask('Oi')).resolves.toBe('Vamos revisar sua partida.');
      expect(server.messages.find(m => m.method === 'thread/start')?.params?.config).toEqual({ ...webSearchConfig, features: { apps: false, plugins: false } });
    }
  });

  it('keeps web search when this Codex rejects only the tool switches', async () => {
    const server = fakeServer(false, 'chatgpt', 0, { mcpServers: { rea: { command: 'node' } }, rejects: 'userTools' });
    await expect(new Assistant(server.rpc, 'C:/LeagueParca').ask('Oi')).resolves.toBe('Vamos revisar sua partida.');
    const starts = server.messages.filter(m => m.method === 'thread/start');
    expect(starts.map(m => m.params?.config)).toEqual([
      { ...webSearchConfig, features: { apps: false, plugins: false }, mcp_servers: { rea: { enabled: false } } },
      webSearchConfig,
    ]);
  });

  it('steps down to plain params when this Codex rejects any thread config', async () => {
    const server = fakeServer(false, 'chatgpt', 0, { mcpServers: { rea: { command: 'node' } }, rejects: 'config' });
    await expect(new Assistant(server.rpc, 'C:/LeagueParca').ask('Oi')).resolves.toBe('Vamos revisar sua partida.');
    const starts = server.messages.filter(m => m.method === 'thread/start');
    expect(starts).toHaveLength(3);
    expect(starts[0].params?.config).toHaveProperty('mcp_servers');
    expect(starts[1].params?.config).toEqual(webSearchConfig);
    expect(starts[2].params).not.toHaveProperty('config');
    expect(starts[2].params).toMatchObject({ model: 'gpt-6-luna', sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true });
  });

  it('reads the MCP servers again for each new thread', async () => {
    const server = fakeServer(false, 'chatgpt', 0, { mcpServers: { rea: { command: 'node' } } });
    const assistant = new Assistant(server.rpc, 'C:/LeagueParca');
    await assistant.ask('Oi');
    assistant.reset();
    await assistant.ask('Nova conversa');
    expect(server.messages.filter(m => m.method === 'config/read')).toHaveLength(2);
    expect(server.messages.filter(m => m.method === 'thread/start').map(m => (m.params?.config as { mcp_servers?: unknown }).mcp_servers))
      .toEqual([{ rea: { enabled: false } }, { rea: { enabled: false } }]);
  });
});
