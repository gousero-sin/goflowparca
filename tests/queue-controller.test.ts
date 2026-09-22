import { describe, expect, it } from 'vitest';
import { QueueController } from '../src/main/lcu/queue-controller';

type Call = { method: string; path: string; body?: unknown };

function fakeClient() {
  let phase = 'None';
  let lobbyId: number | null = null;
  let disconnected = false;
  let acceptGate: Promise<void> | null = null;
  let acceptStarted!: () => void;
  const acceptStartedPromise = new Promise<void>(resolve => { acceptStarted = resolve; });
  const calls: Call[] = [];
  const client = {
    request: async <T>(method: string, path: string, body?: unknown): Promise<T> => {
      calls.push({ method, path, body });
      if (disconnected) throw new Error('offline');
      if (path === '/lol-gameflow/v1/gameflow-phase') return phase as T;
      if (path === '/lol-game-queues/v1/queues') return [
        { id: 420, name: 'Ranqueada Solo/Duo', queueAvailability: 'Available' },
        { id: 430, name: 'Normal', queueAvailability: 'Available' },
        { id: 450, name: 'ARAM', queueAvailability: 'PlatformDisabled' },
      ] as T;
      if (path === '/lol-lobby/v2/lobby' && method === 'GET') return { gameConfig: { queueId: lobbyId } } as T;
      if (path === '/lol-lobby/v2/lobby' && method === 'POST') {
        lobbyId = (body as { queueId: number }).queueId;
        phase = 'Lobby';
        return undefined as T;
      }
      if (path === '/lol-lobby/v2/lobby/matchmaking/search') { phase = 'Matchmaking'; return undefined as T; }
      if (path === '/lol-matchmaking/v1/ready-check' && method === 'GET') return { state: 'InProgress' } as T;
      if (path === '/lol-matchmaking/v1/ready-check/accept' && method === 'POST') {
        acceptStarted();
        if (acceptGate) await acceptGate;
        return undefined as T;
      }
      throw new Error(`Unexpected request: ${method} ${path}`);
    },
  };
  return {
    client, calls,
    setPhase: (value: string) => { phase = value; },
    disconnect: () => { disconnected = true; },
    setAcceptGate: (value: Promise<void>) => { acceptGate = value; },
    waitForAcceptStart: () => acceptStartedPromise,
  };
}

describe('QueueController', () => {
  it('starts the chosen queue once and never requeues after a game', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    await controller.startQueue(420);
    expect(fake.calls.filter(c => c.path === '/lol-lobby/v2/lobby' && c.method === 'POST')).toEqual([
      { method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId: 420 } },
    ]);
    expect(fake.calls.filter(c => c.path.endsWith('/matchmaking/search'))).toHaveLength(1);
    fake.setPhase('InProgress');
    await controller.refresh();
    fake.setPhase('EndOfGame');
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/matchmaking/search'))).toHaveLength(1);
  });

  it('accepts each ReadyCheck occurrence at most once', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
    fake.setPhase('Matchmaking');
    await controller.refresh();
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(2);
  });

  it('does not accept again after the user disables automation during a pending accept', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    let release!: () => void;
    fake.setAcceptGate(new Promise<void>(resolve => { release = resolve; }));
    fake.setPhase('ReadyCheck');
    const pending = controller.refresh();
    await fake.waitForAcceptStart();
    controller.setAutoaccept(false);
    release();
    await pending;
    fake.setPhase('Matchmaking');
    await controller.refresh();
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
    expect(controller.snapshot().autoaccept).toBe(false);
  });

  it('disarms on game entry and disconnect', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    fake.setPhase('InProgress');
    await controller.refresh();
    expect(controller.snapshot().autoaccept).toBe(false);
    fake.disconnect();
    await controller.refresh();
    expect(controller.snapshot().client).toBe('offline');
  });

  it('disarms when the player leaves the queue after a ready check', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    fake.setPhase('None');
    await controller.refresh();
    expect(controller.snapshot().autoaccept).toBe(false);
  });

  it('refuses an unavailable queue without touching the lobby', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await expect(controller.startQueue(999)).rejects.toThrow();
    expect(controller.snapshot().queues.find(q => q.id === 450)?.available).toBe(false);
    await expect(controller.startQueue(450)).rejects.toThrow();
    expect(fake.calls.filter(c => c.method === 'POST')).toHaveLength(0);
  });

  it('serializes concurrent queue starts and refreshes', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const fake = fakeClient();
    const original = fake.client.request;
    fake.client.request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
      if (method === 'POST' && path === '/lol-lobby/v2/lobby') await gate;
      return original<T>(method, path, body);
    };
    const controller = new QueueController(fake.client);
    await controller.refresh();
    const first = controller.startQueue(420);
    const second = controller.startQueue(420);
    const during = controller.refresh();
    release();
    await Promise.all([first, second, during]);
    expect(fake.calls.filter(c => c.method === 'POST' && c.path === '/lol-lobby/v2/lobby')).toHaveLength(1);
    expect(fake.calls.filter(c => c.path.endsWith('/matchmaking/search'))).toHaveLength(1);
    expect(controller.snapshot().client).toBe('queueing');
  });

  it('keeps a lobby error visible until the client phase changes', async () => {
    const fake = fakeClient();
    fake.setPhase('Lobby');
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await expect(controller.startQueue(420)).rejects.toThrow('lobby atual pertence a outra fila');
    await controller.refresh();
    expect(controller.snapshot().error).toContain('lobby atual pertence a outra fila');
    fake.setPhase('None');
    await controller.refresh();
    expect(controller.snapshot().error).toBeNull();
  });
});
