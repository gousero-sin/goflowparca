import { describe, expect, it } from 'vitest';
import { AppWorkflow } from '../src/main/workflow';
import { queueControls } from '../src/renderer/view-model';
import type { QueueSnapshot } from '../src/main/lcu/queue-controller';

function fixture(fail = false, startError?: string) {
  const calls: string[] = [];
  let snapshot: QueueSnapshot = { client: 'offline', queues: [], selectedQueueId: null, autoaccept: false, error: null };
  let listener: (value: QueueSnapshot) => void = () => undefined;
  const queue = {
    snapshot: () => snapshot,
    onChange: (callback: (value: QueueSnapshot) => void) => { listener = callback; return () => undefined; },
    startQueue: async (id: number) => { calls.push(`queue:${id}`); if (startError) throw new Error(startError); },
    cancelSearch: async () => { calls.push('cancel'); },
    respondReadyCheck: async (accept: boolean) => { calls.push(`ready:${accept}`); },
    leaveLobby: async () => { calls.push('leave'); },
    clearError: () => { calls.push('clear-error'); },
    setAutoaccept: (value: boolean) => { calls.push(`autoaccept:${value}`); },
  };
  const assistant = { ask: async (_text: string, image?: string) => {
    calls.push(image ? `image:${image}` : 'chat');
    if (fail) throw new Error('limite atingido');
    return 'Vamos revisar sua partida.';
  } };
  const workflow = new AppWorkflow(queue, async () => assistant, async sourceId => {
    calls.push(`capture:${sourceId}`);
    if (sourceId === 'gone') throw new Error('Janela não encontrada.');
    return { path: 'C:/temp/screen.png', cleanup: async () => { calls.push('cleanup'); } };
  }, () => undefined);
  workflow.setSettings({ ...workflow.getState().settings, aiEnabled: true });
  return { workflow, calls, setQueue: (value: QueueSnapshot) => { snapshot = value; listener(value); } };
}

describe('integrated workflow', () => {
  it('gates queue controls and only starts the selected queue once per click', async () => {
    const { workflow, calls, setQueue } = fixture();
    expect(queueControls(workflow.getState(), 420).canStart).toBe(false);
    setQueue({ client: 'connected', queues: [{ id: 420, name: 'Ranqueada Solo/Duo', available: true }], selectedQueueId: null, autoaccept: false, error: null });
    expect(queueControls(workflow.getState(), 420).canStart).toBe(true);
    await workflow.startQueue(420);
    expect(calls).toEqual(['queue:420']);
  });

  it('mirrors the queue controller\'s Autoaccept, set from the saved preference', () => {
    const { workflow, setQueue } = fixture();
    expect(workflow.getState().autoaccept).toBe(false);
    setQueue({ client: 'connected', queues: [], selectedQueueId: null, autoaccept: true, error: null });
    expect(workflow.getState().autoaccept).toBe(true);
  });

  it('shows a failed Codex turn without changing queue state', async () => {
    const { workflow, calls, setQueue } = fixture(true);
    setQueue({ client: 'queueing', queues: [], selectedQueueId: 420, autoaccept: true, error: null });
    await workflow.sendMessage('Como fui?');
    expect(workflow.getState().messages.at(-1)).toEqual({ role: 'error', text: 'limite atingido' });
    expect(workflow.getState().autoaccept).toBe(true);
    expect(calls).toEqual(['chat']);
  });

  it('captures only on explicit analysis and always removes the image', async () => {
    const { workflow, calls, setQueue } = fixture();
    await workflow.sendMessage('Oi');
    expect(calls).toEqual(['chat']);
    setQueue({ client: 'connected', queues: [], selectedQueueId: null, autoaccept: false, error: null });
    await workflow.analyzeScreen('Como foi?', 'league');
    expect(calls).toEqual(['chat', 'capture:league', 'image:C:/temp/screen.png', 'cleanup']);
    await workflow.analyzeScreen('Veja', 'gone');
    expect(calls.at(-1)).toBe('capture:gone');
    expect(workflow.getState().messages.at(-1)).toEqual({ role: 'error', text: 'Janela não encontrada.' });
  });

  it('does not analyze the screen during a match', async () => {
    const { workflow, calls, setQueue } = fixture();
    setQueue({ client: 'in-game', queues: [], selectedQueueId: 420, autoaccept: false, error: null });
    await expect(workflow.analyzeScreen('Veja a tela', 'league')).rejects.toThrow('durante a partida');
    expect(calls).toEqual([]);
  });

  it('rejects analysis while offline after a match', async () => {
    const { workflow, calls, setQueue } = fixture();
    setQueue({ client: 'in-game', queues: [], selectedQueueId: 420, autoaccept: false, error: null });
    setQueue({ client: 'offline', queues: [], selectedQueueId: 420, autoaccept: false, error: null });
    await expect(workflow.analyzeScreen('Veja', 'league')).rejects.toThrow('cliente conectado');
    expect(calls).toEqual([]);
  });

  it('cleans a capture if the match starts before the image is sent', async () => {
    let release!: (value: { path: string; cleanup(): Promise<void> }) => void;
    const pending = new Promise<{ path: string; cleanup(): Promise<void> }>(resolve => { release = resolve; });
    const calls: string[] = [];
    let listener: (snapshot: QueueSnapshot) => void = () => undefined;
    const queue = {
      snapshot: () => ({ client: 'connected', queues: [], selectedQueueId: null, autoaccept: false, error: null } as QueueSnapshot),
      onChange: (callback: typeof listener) => { listener = callback; return () => undefined; },
      startQueue: async () => undefined,
      cancelSearch: async () => undefined,
      respondReadyCheck: async () => undefined,
      leaveLobby: async () => undefined,
      clearError: () => undefined,
      setAutoaccept: () => undefined,
    };
    const workflow = new AppWorkflow(queue, async () => ({ ask: async () => { calls.push('sent'); return 'reply'; } }), () => pending, () => undefined);
    workflow.setSettings({ ...workflow.getState().settings, aiEnabled: true });
    const analysis = workflow.analyzeScreen('Veja', 'league');
    listener({ client: 'in-game', queues: [], selectedQueueId: 420, autoaccept: false, error: null });
    release({ path: 'screen.png', cleanup: async () => { calls.push('cleanup'); } });
    await analysis;
    expect(calls).toEqual(['cleanup']);
    expect(workflow.getState().messages.at(-1)?.role).toBe('error');
  });

  it('surfaces a required-position error and never substitutes a queue', async () => {
    const message = 'Escolha a posição principal no cliente antes de iniciar esta fila.';
    const { workflow, calls } = fixture(false, message);
    await expect(workflow.startQueue(420)).rejects.toThrow(message);
    expect(workflow.getState().error).toBe(message);
    expect(calls).toEqual(['queue:420']);
  });
});
