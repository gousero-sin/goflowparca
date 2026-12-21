import { describe, expect, it } from 'vitest';
import { AppWorkflow, clientContext } from '../src/main/workflow';
import { emptyDetails, initialState } from '../src/shared/contracts';
import type { QueueSnapshot } from '../src/main/lcu/queue-controller';

function fixture() {
  const calls: string[] = [];
  const prompts: string[] = [];
  let listener: (value: QueueSnapshot) => void = () => undefined;
  let releaseStart!: () => void;
  const startGate = new Promise<void>(resolve => { releaseStart = resolve; });
  let releaseAnswer!: () => void;
  const answerGate = new Promise<void>(resolve => { releaseAnswer = resolve; });
  const queue = {
    snapshot: (): QueueSnapshot => ({ client: 'connected', queues: [{ id: 420, name: 'Solo/Duo', available: true }], selectedQueueId: null, autoaccept: false, error: null }),
    onChange: (callback: (value: QueueSnapshot) => void) => { listener = callback; return () => undefined; },
    startQueue: async () => { calls.push('start'); await startGate; },
    cancelSearch: async () => { calls.push('cancel'); },
    respondReadyCheck: async (accept: boolean) => { calls.push(`ready:${accept}`); },
    leaveLobby: async () => { calls.push('leave'); },
    clearError: () => { calls.push('clear-error'); },
    setAutoaccept: () => undefined,
  };
  const assistant = {
    ask: async (text: string) => { prompts.push(text); await answerGate; return 'Resposta'; },
    reset: () => { calls.push('reset'); },
  };
  const workflow = new AppWorkflow(queue, async () => assistant, async () => { throw new Error('sem captura'); }, () => undefined);
  workflow.setSettings({ ...workflow.getState().settings, aiEnabled: true });
  return { workflow, calls, prompts, releaseStart, releaseAnswer, emit: (value: QueueSnapshot) => listener(value) };
}

describe('client controls in the workflow', () => {
  it('asks nothing while the assistant is off, as on a fresh install', async () => {
    const { workflow, prompts, releaseAnswer } = fixture();
    releaseAnswer();
    workflow.setSettings({ ...workflow.getState().settings, aiEnabled: false });
    await expect(workflow.sendMessage('Build da Ahri')).rejects.toThrow('IA do Parça está desligada');
    expect(await workflow.askLive('[Partida ao vivo] Morri.')).toBeNull();
    expect(prompts).toEqual([]);
    expect(workflow.getState()).toMatchObject({ busy: false, messages: [] });
  });

  it('keeps queue actions available while the assistant is answering', async () => {
    const { workflow, calls, releaseAnswer } = fixture();
    const answer = workflow.sendMessage('Build da Ahri');
    expect(workflow.getState()).toMatchObject({ busy: true, clientBusy: false });
    await workflow.cancelSearch();
    await workflow.respondReadyCheck(true);
    expect(calls).toEqual(['cancel', 'ready:true']);
    releaseAnswer();
    await answer;
  });

  it('keeps the chat available while a client action runs, and blocks a second action', async () => {
    const { workflow, releaseStart, releaseAnswer } = fixture();
    const start = workflow.startQueue(420);
    expect(workflow.getState().clientBusy).toBe(true);
    await expect(workflow.leaveLobby()).rejects.toThrow('Aguarde');
    releaseAnswer();
    await workflow.sendMessage('Oi');
    expect(workflow.getState().messages.at(-1)).toEqual({ role: 'assistant', text: 'Resposta' });
    releaseStart();
    await start;
    expect(workflow.getState().clientBusy).toBe(false);
  });

  it('rejects a non-boolean ready-check answer', async () => {
    const { workflow, calls } = fixture();
    await expect(workflow.respondReadyCheck('sim')).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('sends champion-select context with the question but shows only the question', async () => {
    const { workflow, prompts, releaseAnswer, emit } = fixture();
    releaseAnswer();
    emit({ client: 'champ-select', queues: [], selectedQueueId: 420, autoaccept: false, error: null });
    workflow.setDetails({ ...emptyDetails(), phase: 'ChampSelect', patch: '16.18', champSelect: { champion: 'Ahri', position: 'Meio', allies: ['Lee Sin'], enemies: ['Zed'], complete: false, sessionKey: null } });
    await workflow.sendMessage('Qual a build?');
    expect(prompts[0]).toContain('Meu campeão: Ahri');
    expect(prompts[0]).toContain('Inimigos: Zed');
    expect(prompts[0].endsWith('Qual a build?')).toBe(true);
    expect(workflow.getState().messages[0]).toEqual({ role: 'user', text: 'Qual a build?' });
  });

  it('starts a fresh conversation on request', async () => {
    const { workflow, calls, releaseAnswer } = fixture();
    releaseAnswer();
    await workflow.sendMessage('Oi');
    workflow.resetConversation();
    expect(workflow.getState().messages).toEqual([]);
    expect(calls).toContain('reset');
  });

  it('clears the controller error when the user dismisses it', () => {
    const { workflow, calls } = fixture();
    workflow.setError('Falhou');
    workflow.dismissError();
    expect(workflow.getState().error).toBeNull();
    expect(calls).toEqual(['clear-error']);
  });
});

describe('clientContext', () => {
  it('omits champion select facts outside champion select', () => {
    const state = { ...initialState(), client: 'connected' as const, patch: '16.18', champSelect: { champion: 'Ahri', position: null, allies: [], enemies: [], complete: false, sessionKey: null } };
    expect(clientContext(state)).toBe('[Contexto do cliente]\nPatch do cliente: 16.18');
    expect(clientContext(initialState())).toBeNull();
  });
});
