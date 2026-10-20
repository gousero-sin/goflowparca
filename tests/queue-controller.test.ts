import { describe, expect, it } from 'vitest';
import { QueueController } from '../src/main/lcu/queue-controller';

type Call = { method: string; path: string; body?: unknown };

function fakeClient() {
  let phase = 'None';
  let lobbyId: number | null = null;
  let lobbyMembers: Array<{ puuid: string; isLeader: boolean }> = [];
  let localPuuid = 'me';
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
      if (path === '/lol-lobby/v2/lobby' && method === 'GET') return {
        gameConfig: { queueId: lobbyId },
        localMember: lobbyMembers.find(member => member.puuid === localPuuid) ?? { puuid: localPuuid, isLeader: true },
        members: lobbyMembers,
      } as T;
      if (path === '/lol-lobby/v2/lobby' && method === 'POST') {
        lobbyId = (body as { queueId: number }).queueId;
        phase = 'Lobby';
        return undefined as T;
      }
      if (path === '/lol-lobby/v2/lobby' && method === 'DELETE') { lobbyId = null; phase = 'None'; return undefined as T; }
      if (path === '/lol-lobby/v2/lobby/matchmaking/search' && method === 'DELETE') { phase = 'Lobby'; return undefined as T; }
      if (path === '/lol-lobby/v2/lobby/matchmaking/search') { phase = 'Matchmaking'; return undefined as T; }
      if (path === '/lol-matchmaking/v1/ready-check/decline' && method === 'POST') return undefined as T;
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
    setLobbyQueue: (value: number | null) => { lobbyId = value; },
    setLobbyMembers: (members: Array<{ puuid: string; isLeader: boolean }>, local = 'me') => { lobbyMembers = members; localPuuid = local; },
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

  it('keeps Autoaccept on through matches and disconnects: it is a saved preference', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client, true);
    await controller.refresh();
    await controller.startQueue(420);
    fake.setPhase('InProgress');
    await controller.refresh();
    expect(controller.snapshot().autoaccept).toBe(true);
    fake.disconnect();
    await controller.refresh();
    expect(controller.snapshot()).toMatchObject({ client: 'offline', autoaccept: true });
  });

  it('accepts a ready check of a search started in the client, with no click in the app', async () => {
    const fake = fakeClient();
    fake.setPhase('ReadyCheck');
    fake.setLobbyQueue(430);
    const controller = new QueueController(fake.client, true);
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
    expect(fake.calls.filter(c => c.method === 'POST' && c.path === '/lol-lobby/v2/lobby')).toHaveLength(0);
  });

  it('accepts the next ready check after leaving the queue', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client, true);
    await controller.refresh();
    await controller.startQueue(420);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    fake.setPhase('None');
    await controller.refresh();
    expect(controller.snapshot().autoaccept).toBe(true);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(2);
  });

  it('never accepts while the preference is off', async () => {
    const fake = fakeClient();
    fake.setPhase('ReadyCheck');
    fake.setLobbyQueue(420);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(0);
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

  it('closes a solo lobby of another queue and starts the chosen one', async () => {
    const fake = fakeClient();
    fake.setPhase('Lobby');
    fake.setLobbyQueue(430);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    expect(fake.calls.filter(c => c.method !== 'GET')).toEqual([
      { method: 'DELETE', path: '/lol-lobby/v2/lobby', body: undefined },
      { method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId: 420 } },
      { method: 'POST', path: '/lol-lobby/v2/lobby/matchmaking/search', body: undefined },
    ]);
    expect(controller.snapshot()).toMatchObject({ client: 'queueing', selectedQueueId: 420, error: null });
  });

  it('keeps the group together: the leader switches the lobby mode without closing it', async () => {
    const fake = fakeClient();
    fake.setPhase('Lobby');
    fake.setLobbyQueue(430);
    fake.setLobbyMembers([{ puuid: 'me', isLeader: true }, { puuid: 'friend', isLeader: false }]);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    expect(fake.calls.filter(c => c.method === 'DELETE')).toHaveLength(0);
    expect(fake.calls.filter(c => c.method === 'POST').map(c => c.path)).toEqual(['/lol-lobby/v2/lobby', '/lol-lobby/v2/lobby/matchmaking/search']);
  });

  it('does not touch a group lobby when the player is not the leader', async () => {
    const fake = fakeClient();
    fake.setPhase('Lobby');
    fake.setLobbyQueue(430);
    fake.setLobbyMembers([{ puuid: 'friend', isLeader: true }, { puuid: 'me', isLeader: false }]);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await expect(controller.startQueue(420)).rejects.toThrow('Só o líder do grupo');
    expect(fake.calls.filter(c => c.method !== 'GET')).toHaveLength(0);
    await controller.refresh();
    expect(controller.snapshot().error).toBe('Só o líder do grupo pode trocar a fila do lobby.');
    fake.setPhase('None');
    await controller.refresh();
    expect(controller.snapshot().error).toBeNull();
  });

  it('searches directly when the lobby already belongs to the chosen queue', async () => {
    const fake = fakeClient();
    fake.setPhase('Lobby');
    fake.setLobbyQueue(420);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    expect(fake.calls.filter(c => c.method !== 'GET').map(c => `${c.method} ${c.path}`)).toEqual(['POST /lol-lobby/v2/lobby/matchmaking/search']);
  });

  it('cancels the search on request and keeps the Autoaccept preference', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    await controller.cancelSearch();
    expect(fake.calls.filter(c => c.method === 'DELETE').map(c => c.path)).toEqual(['/lol-lobby/v2/lobby/matchmaking/search']);
    expect(controller.snapshot()).toMatchObject({ client: 'connected', autoaccept: true });
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/matchmaking/search') && c.method === 'POST')).toHaveLength(1);
  });

  it('refuses to cancel when no search is running', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await expect(controller.cancelSearch()).rejects.toThrow('Não há busca');
    expect(fake.calls.filter(c => c.method === 'DELETE')).toHaveLength(0);
  });

  it('does not accept twice when the user and Autoaccept both answer', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    await controller.respondReadyCheck(true);
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
  });

  it('declines on request and never accepts that ready check, but accepts the next one', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    controller.setAutoaccept(true);
    await controller.respondReadyCheck(false);
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/decline'))).toHaveLength(1);
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(0);
    expect(controller.snapshot().autoaccept).toBe(true);
    fake.setPhase('Matchmaking');
    await controller.refresh();
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
  });

  it('rejects a ready-check answer outside ReadyCheck', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await expect(controller.respondReadyCheck(true)).rejects.toThrow('Nenhuma partida');
    expect(fake.calls.filter(c => c.method === 'POST')).toHaveLength(0);
  });

  it('leaves an idle lobby only on request', async () => {
    const fake = fakeClient();
    fake.setPhase('Lobby');
    fake.setLobbyQueue(430);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.leaveLobby();
    expect(fake.calls.filter(c => c.method === 'DELETE').map(c => c.path)).toEqual(['/lol-lobby/v2/lobby']);
    await controller.refresh();
    expect(controller.currentPhase()).toBe('None');
  });

  it('reports champion select separately', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    fake.setPhase('ChampSelect');
    await controller.refresh();
    expect(controller.snapshot()).toMatchObject({ client: 'champ-select', autoaccept: true });
  });

  it('adopts a search started from the League client so Autoaccept can be armed', async () => {
    const fake = fakeClient();
    fake.setPhase('Matchmaking');
    fake.setLobbyQueue(430);
    const controller = new QueueController(fake.client);
    await controller.refresh();
    expect(controller.snapshot()).toMatchObject({ client: 'queueing', selectedQueueId: 430 });
    controller.setAutoaccept(true);
    fake.setPhase('ReadyCheck');
    await controller.refresh();
    expect(fake.calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
    expect(fake.calls.filter(c => c.path.endsWith('/matchmaking/search'))).toHaveLength(0);
  });

  it('follows the lobby when its queue switches, without going offline', async () => {
    const fake = fakeClient();
    const controller = new QueueController(fake.client);
    await controller.refresh();
    await controller.startQueue(420);
    controller.setAutoaccept(true);
    fake.setLobbyQueue(430);
    await controller.refresh();
    expect(controller.snapshot()).toMatchObject({ client: 'queueing', selectedQueueId: 430, autoaccept: true, error: null });
  });
});
