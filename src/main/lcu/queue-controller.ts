import type { ClientState, QueueOption } from '../../shared/contracts';

type LcuClient = { request<T>(method: string, path: string, body?: unknown): Promise<T> };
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
  if (['ChampSelect', 'GameStart', 'InProgress', 'WaitingForStats', 'PreEndOfGame'].includes(phase)) return 'in-game';
  throw new Error(`Fase desconhecida do cliente: ${phase}`);
}

function queueOptions(raw: unknown): QueueOption[] {
  if (!Array.isArray(raw)) throw new Error('Lista de filas inválida.');
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .filter(item => Number.isSafeInteger(item.id) && Number(item.id) > 0 && typeof item.name === 'string')
    .map(item => ({ id: Number(item.id), name: String(item.name), available: item.queueAvailability === 'Available' && item.enabled !== false && item.isAvailable !== false }));
}

export class QueueController {
  private phase = 'None';
  private current: QueueSnapshot = { client: 'offline', queues: [], selectedQueueId: null, autoaccept: false, error: null };
  private readonly listeners = new Set<(snapshot: QueueSnapshot) => void>();
  private pendingRefresh: Promise<QueueSnapshot> | null = null;
  private pendingStart: Promise<void> | null = null;
  private pendingQueueId: number | null = null;
  private acceptedThisReadyCheck = false;
  private stopped = false;

  constructor(private readonly lcu: LcuClient) {}

  snapshot(): QueueSnapshot { return { ...this.current, queues: [...this.current.queues] }; }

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
    if (enabled && (this.current.selectedQueueId === null || !['queueing', 'ready-check'].includes(this.current.client))) {
      throw new Error('Inicie uma fila antes de ligar o Autoaccept.');
    }
    this.current.autoaccept = enabled;
    this.publish();
  }

  stop(): void {
    this.stopped = true;
    this.current.autoaccept = false;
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
    if (this.pendingRefresh) await this.pendingRefresh;
    if (this.stopped) throw new Error('Controlador de fila encerrado.');
    if (this.current.client === 'queueing' && this.current.selectedQueueId === queueId) return;
    if (this.current.client !== 'connected') {
      this.current.autoaccept = false;
      throw new Error('O cliente não está pronto para iniciar outra fila.');
    }
    if (!this.current.queues.some(queue => queue.id === queueId && queue.available)) throw new Error('Fila indisponível no cliente.');
    if (!['None', 'Lobby', 'EndOfGame'].includes(this.phase)) throw new Error('Fase do cliente incompatível com nova fila.');
    try {
      if (this.phase === 'Lobby') {
        const lobby = await this.lcu.request<{ gameConfig?: { queueId?: number } }>('GET', '/lol-lobby/v2/lobby');
        if (lobby.gameConfig?.queueId !== queueId) throw new Error('O lobby atual pertence a outra fila.');
      } else {
        await this.lcu.request('POST', '/lol-lobby/v2/lobby', { queueId });
      }
      await this.lcu.request('POST', '/lol-lobby/v2/lobby/matchmaking/search');
      this.phase = 'Matchmaking';
      this.current = { ...this.current, client: 'queueing', selectedQueueId: queueId, autoaccept: false, error: null };
      this.publish();
    } catch (error) {
      this.current.autoaccept = false;
      this.current.error = String(error);
      this.publish();
      throw error;
    }
  }

  refresh(): Promise<QueueSnapshot> {
    if (this.pendingRefresh) return this.pendingRefresh;
    const pending = (async () => {
      if (this.pendingStart) await this.pendingStart.catch(() => undefined);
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
      if (client === 'in-game' || (['queueing', 'ready-check'].includes(this.current.client) && client === 'connected')) {
        this.current.autoaccept = false;
      }
      if (this.current.selectedQueueId !== null && ['Matchmaking', 'ReadyCheck'].includes(phase)) {
        const lobby = await this.lcu.request<{ gameConfig?: { queueId?: number } }>('GET', '/lol-lobby/v2/lobby');
        if (lobby.gameConfig?.queueId !== this.current.selectedQueueId) {
          this.current.autoaccept = false;
          throw new Error('A fila do lobby mudou; Autoaccept desligado.');
        }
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
      this.current = { ...this.current, client: 'offline', autoaccept: false, error: visibleError };
      return this.publish();
    }
  }
}
