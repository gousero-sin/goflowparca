import type { ClientState, QueueOption } from '../../shared/contracts';

type LcuClient = { request<T>(method: string, path: string, body?: unknown): Promise<T> };
type LobbyMember = { puuid?: string; summonerId?: number; isLeader?: boolean };
type Lobby = { gameConfig?: { queueId?: number }; localMember?: LobbyMember; members?: LobbyMember[] };
export type QueueSnapshot = {
  client: ClientState;
  queues: QueueOption[];
  selectedQueueId: number | null;
  autoaccept: boolean;
  error: string | null;
};

function clientState(phase: string): ClientState {
  if (['None', 'Lobby', 'EndOfGame'].includes(phase)) return 'connected';
  if (phase === 'Matchmaking') return 'queueing';
  if (phase === 'ReadyCheck') return 'ready-check';
  if (phase === 'ChampSelect') return 'champ-select';
  if (['GameStart', 'InProgress', 'WaitingForStats', 'PreEndOfGame'].includes(phase)) return 'in-game';
  throw new Error(`Fase desconhecida do cliente: ${phase}`);
}

function queueOptions(raw: unknown): QueueOption[] {
  if (!Array.isArray(raw)) throw new Error('Lista de filas inválida.');
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .filter(item => Number.isSafeInteger(item.id) && Number(item.id) > 0 && typeof item.name === 'string')
    .map(item => ({ id: Number(item.id), name: String(item.name), available: item.queueAvailability === 'Available' && item.enabled !== false && item.isAvailable !== false }));
}

/**
 * Queue actions on the user's request, plus Autoaccept: a saved preference (on by default) that
 * accepts each ready check once, whether the search started in the app or in the client. A ready
 * check the user declined is never accepted.
 */
export class QueueController {
  private phase = 'None';
  private current: QueueSnapshot;
  private readonly listeners = new Set<(snapshot: QueueSnapshot) => void>();
  private pendingRefresh: Promise<QueueSnapshot> | null = null;
  private pendingStart: Promise<void> | null = null;
  private pendingQueueId: number | null = null;
  private pendingAction: Promise<void> | null = null;
  private acceptedThisReadyCheck = false;
  private stopped = false;

  constructor(private readonly lcu: LcuClient, autoaccept = false) {
    this.current = { client: 'offline', queues: [], selectedQueueId: null, autoaccept, error: null };
  }

  snapshot(): QueueSnapshot { return { ...this.current, queues: [...this.current.queues] }; }

  /** Raw gameflow phase from the last refresh ('Offline' when the client is unreachable). */
  currentPhase(): string { return this.phase; }

  onChange(listener: (snapshot: QueueSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private publish(): QueueSnapshot {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
    return snapshot;
  }

  setAutoaccept(enabled: boolean): void {
    if (this.current.autoaccept === enabled) return;
    this.current.autoaccept = enabled;
    this.publish();
  }

  clearError(): void {
    this.current.error = null;
    this.publish();
  }

  stop(): void {
    this.stopped = true;
    this.listeners.clear();
  }

  startQueue(queueId: number): Promise<void> {
    if (this.pendingStart) {
      if (this.pendingQueueId === queueId) return this.pendingStart;
      return Promise.reject(new Error('Aguarde o início da fila atual.'));
    }
    this.pendingQueueId = queueId;
    const pending = this.doStartQueue(queueId).finally(() => { this.pendingStart = null; this.pendingQueueId = null; });
    this.pendingStart = pending;
    return pending;
  }

  private async doStartQueue(queueId: number): Promise<void> {
    if (this.pendingAction) throw new Error('Aguarde a ação atual.');
    if (this.pendingRefresh) await this.pendingRefresh;
    if (this.stopped) throw new Error('Controlador de fila encerrado.');
    if (this.current.client === 'queueing' && this.current.selectedQueueId === queueId) return;
    if (this.current.client !== 'connected') throw new Error('O cliente não está pronto para iniciar outra fila.');
    if (!this.current.queues.some(queue => queue.id === queueId && queue.available)) throw new Error('Fila indisponível no cliente.');
    if (!['None', 'Lobby', 'EndOfGame'].includes(this.phase)) throw new Error('Fase do cliente incompatível com nova fila.');
    try {
      if (this.phase === 'Lobby') {
        const lobby = await this.lcu.request<Lobby>('GET', '/lol-lobby/v2/lobby');
        if (lobby?.gameConfig?.queueId !== queueId) await this.switchLobby(lobby, queueId);
      } else {
        await this.lcu.request('POST', '/lol-lobby/v2/lobby', { queueId });
      }
      await this.lcu.request('POST', '/lol-lobby/v2/lobby/matchmaking/search');
      this.phase = 'Matchmaking';
      this.current = { ...this.current, client: 'queueing', selectedQueueId: queueId, error: null };
      this.publish();
    } catch (error) {
      this.current.error = error instanceof Error ? error.message : String(error);
      this.publish();
      throw error;
    }
  }

  /**
   * Moves the player from a lobby of another queue to the chosen one.
   * Alone: the current lobby is closed and a new one created. In a group, closing would drop
   * the friends, so the leader switches the lobby's mode instead and the group stays together.
   */
  private async switchLobby(lobby: Lobby, queueId: number): Promise<void> {
    const me = lobby?.localMember;
    const same = (member: LobbyMember) => (me?.puuid ? member.puuid === me.puuid : member.summonerId === me?.summonerId);
    const others = (Array.isArray(lobby?.members) ? lobby.members : []).filter(member => !same(member));
    if (others.length) {
      if (!me?.isLeader) throw new Error('Só o líder do grupo pode trocar a fila do lobby.');
    } else {
      await this.lcu.request('DELETE', '/lol-lobby/v2/lobby');
    }
    await this.lcu.request('POST', '/lol-lobby/v2/lobby', { queueId });
    this.phase = 'Lobby';
  }

  /** Leaves the current matchmaking search. */
  cancelSearch(): Promise<void> {
    return this.exclusive(async () => {
      if (this.phase !== 'Matchmaking') throw new Error('Não há busca em andamento para cancelar.');
      await this.lcu.request('DELETE', '/lol-lobby/v2/lobby/matchmaking/search');
      this.phase = 'Lobby';
      this.current = { ...this.current, client: 'connected', error: null };
    });
  }

  /** Answers the current ready check on the user's explicit request; a declined one is never accepted afterwards. */
  respondReadyCheck(accept: boolean): Promise<void> {
    return this.exclusive(async () => {
      if (this.phase !== 'ReadyCheck') throw new Error('Nenhuma partida aguardando confirmação.');
      if (accept && this.acceptedThisReadyCheck) return;
      this.acceptedThisReadyCheck = true;
      await this.lcu.request('POST', `/lol-matchmaking/v1/ready-check/${accept ? 'accept' : 'decline'}`);
    });
  }

  /** Leaves an idle lobby (no search running). */
  leaveLobby(): Promise<void> {
    return this.exclusive(async () => {
      if (this.phase !== 'Lobby') throw new Error('Você não está em um lobby.');
      await this.lcu.request('DELETE', '/lol-lobby/v2/lobby');
      this.phase = 'None';
      this.current = { ...this.current, client: 'connected', error: null };
    });
  }

  private exclusive(action: () => Promise<void>): Promise<void> {
    if (this.pendingAction || this.pendingStart) return Promise.reject(new Error('Aguarde a ação atual.'));
    const pending = (async () => {
      if (this.pendingRefresh) await this.pendingRefresh;
      if (this.stopped) throw new Error('Controlador de fila encerrado.');
      try { await action(); }
      catch (error) { this.current.error = error instanceof Error ? error.message : String(error); throw error; }
      finally { this.publish(); }
    })().finally(() => { this.pendingAction = null; });
    this.pendingAction = pending;
    return pending;
  }

  refresh(): Promise<QueueSnapshot> {
    if (this.pendingRefresh) return this.pendingRefresh;
    const pending = (async () => {
      if (this.pendingStart) await this.pendingStart.catch(() => undefined);
      if (this.pendingAction) await this.pendingAction.catch(() => undefined);
      return this.doRefresh();
    })().finally(() => { this.pendingRefresh = null; });
    this.pendingRefresh = pending;
    return pending;
  }

  private async doRefresh(): Promise<QueueSnapshot> {
    if (this.stopped) return this.snapshot();
    try {
      const phase = await this.lcu.request<unknown>('GET', '/lol-gameflow/v1/gameflow-phase');
      if (typeof phase !== 'string') throw new Error('Fase inválida do cliente.');
      const client = clientState(phase);
      const queues = queueOptions(await this.lcu.request<unknown>('GET', '/lol-game-queues/v1/queues'));

      if (phase !== 'ReadyCheck') this.acceptedThisReadyCheck = false;
      if (['Matchmaking', 'ReadyCheck'].includes(phase)) {
        // A search started from the League client itself is adopted: the dock shows its queue.
        const lobby = await this.lcu.request<{ gameConfig?: { queueId?: number } }>('GET', '/lol-lobby/v2/lobby');
        const lobbyQueueId = lobby?.gameConfig?.queueId;
        if (!Number.isSafeInteger(lobbyQueueId) || Number(lobbyQueueId) <= 0) throw new Error('Lobby inválido no cliente.');
        this.current.selectedQueueId = Number(lobbyQueueId);
      }

      const phaseChanged = phase !== this.phase;
      this.phase = phase;
      this.current = { ...this.current, client, queues, error: phaseChanged ? null : this.current.error };
      this.publish();
      if (phase === 'ReadyCheck' && this.current.autoaccept && !this.acceptedThisReadyCheck) {
        const ready = await this.lcu.request<{ state?: string }>('GET', '/lol-matchmaking/v1/ready-check');
        if (ready.state === 'InProgress' && this.current.autoaccept && !this.acceptedThisReadyCheck) {
          this.acceptedThisReadyCheck = true;
          await this.lcu.request('POST', '/lol-matchmaking/v1/ready-check/accept');
        }
      }
      return this.snapshot();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const unavailable = /Pasta do League não encontrada|ENOENT|ECONNREFUSED|Cliente do LoL não respondeu/.test(message);
      const visibleError = unavailable ? (this.current.client === 'offline' ? null : 'Conexão com o cliente perdida.') : message;
      this.phase = 'Offline';
      this.current = { ...this.current, client: 'offline', error: visibleError };
      return this.publish();
    }
  }
}
