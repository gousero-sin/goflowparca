import { describe, expect, it } from 'vitest';
import { AppWorkflow, clientContext } from '../src/main/workflow';
import type { QueueSnapshot } from '../src/main/lcu/queue-controller';
import { emptyDetails, initialState, type BuildPart, type BuildPlan, type GameInfo } from '../src/shared/contracts';

const aram: GameInfo = { gameId: null, queueId: 2400, queueName: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' };

const reply = 'Vai de Luden.\n```leagueparca\n{"champion":"Ahri","items":[{"block":"Core","items":["Eco de Luden"]}]}\n```';

function fixture(client: QueueSnapshot['client'] = 'champ-select') {
  const prompts: string[] = [];
  const applied: Array<{ plan: BuildPlan; part: BuildPart; game?: GameInfo | null }> = [];
  let listener: (value: QueueSnapshot) => void = () => undefined;
  const queue = {
    snapshot: (): QueueSnapshot => ({ client, queues: [], selectedQueueId: null, autoaccept: false, error: null }),
    onChange: (callback: (value: QueueSnapshot) => void) => { listener = callback; return () => undefined; },
    startQueue: async () => undefined, cancelSearch: async () => undefined, respondReadyCheck: async () => undefined,
    leaveLobby: async () => undefined, clearError: () => undefined, setAutoaccept: () => undefined,
  };
  let assistant = { ask: async (text: string) => { prompts.push(text); return reply; }, reset: () => undefined };
  const builds = {
    catalogText: async () => '[Catálogo do cliente]',
    apply: async (plan: BuildPlan, part: BuildPart, game: GameInfo | null) => { applied.push(game ? { plan, part, game } : { plan, part }); return 'Conjunto salvo.'; },
  };
  const workflow = new AppWorkflow(queue, async () => assistant, async () => { throw new Error('sem captura'); }, () => undefined, builds);
  workflow.setSettings({ ...workflow.getState().settings, aiEnabled: true });
  return {
    workflow, prompts, applied,
    emit: (value: QueueSnapshot['client']) => listener({ client: value, queues: [], selectedQueueId: null, autoaccept: false, error: null }),
    newAssistant: () => { assistant = { ...assistant, ask: async (text: string) => { prompts.push(text); return reply; } }; },
  };
}

describe('builds in the chat', () => {
  it('shows the reply without the block and keeps the plan on the message', async () => {
    const { workflow } = fixture();
    await workflow.sendMessage('Build da Ahri');
    expect(workflow.getState().messages[1]).toEqual({
      role: 'assistant', text: 'Vai de Luden.',
      build: { champion: 'Ahri', items: [{ block: 'Core', items: [{ name: 'Eco de Luden' }] }] },
    });
  });

  it('sends the client catalog once per conversation', async () => {
    const { workflow, prompts, newAssistant } = fixture();
    await workflow.sendMessage('Build da Ahri');
    await workflow.sendMessage('E runas?');
    expect(prompts[0].startsWith('[Catálogo do cliente]')).toBe(true);
    expect(prompts[1]).not.toContain('[Catálogo do cliente]');
    workflow.resetConversation();
    await workflow.sendMessage('Build do Yasuo');
    expect(prompts[2]).toContain('[Catálogo do cliente]');
    newAssistant();
    await workflow.sendMessage('De novo');
    expect(prompts[3]).toContain('[Catálogo do cliente]');
  });

  it('applies only the stored plan of the chosen message, on request', async () => {
    const { workflow, applied } = fixture();
    await workflow.sendMessage('Build da Ahri');
    expect(applied).toEqual([]);
    await workflow.applyBuild(1, 'items');
    expect(applied).toEqual([{ plan: workflow.getState().messages[1].build, part: 'items' }]);
    expect(workflow.getState().messages.at(-1)).toEqual({ role: 'notice', text: 'Conjunto salvo.' });
    await expect(workflow.applyBuild(0, 'items')).rejects.toThrow('não tem uma build');
    await expect(workflow.applyBuild(1, 'masteries')).rejects.toThrow('inválida');
    await expect(workflow.applyBuild('1', 'items')).rejects.toThrow('não tem uma build');
  });

  it('applies items for the map of the current lobby or game', async () => {
    const { workflow, applied } = fixture();
    workflow.setDetails({ ...emptyDetails(), phase: 'ChampSelect', game: aram });
    await workflow.sendMessage('Build da Ahri');
    await workflow.applyBuild(1, 'items');
    expect(applied.at(-1)?.game).toEqual(aram);
  });

  it('tells the assistant which mode is being played', () => {
    const state = { ...initialState(), client: 'champ-select' as const, patch: '16.19', game: aram };
    expect(clientContext(state)).toBe('[Contexto do cliente]\nPatch do cliente: 16.19\nModo: ARAM: Desordem (Howling Abyss)');
    expect(clientContext({ ...state, client: 'offline' })).toBe('[Contexto do cliente]\nPatch do cliente: 16.19');
  });

  it('changes spells only in champion select', async () => {
    const { workflow, applied, emit } = fixture();
    await workflow.sendMessage('Build da Ahri');
    await workflow.applyBuild(1, 'spells');
    expect(applied.at(-1)?.part).toBe('spells');
    emit('connected');
    await expect(workflow.applyBuild(1, 'spells')).rejects.toThrow('seleção de campeões');
    expect(applied).toHaveLength(1);
  });

  it('a build in the assistant\'s reply never becomes the build of the match; a new champion select clears it', async () => {
    const { workflow, emit, prompts } = fixture();
    const pick = (champion: string, sessionKey: string) => workflow.setDetails({ ...emptyDetails(), phase: 'ChampSelect', champSelect: { champion, position: null, allies: [], enemies: [], complete: false, sessionKey } });
    pick('Ahri', 's1');
    await workflow.sendMessage('Build da Ahri');
    expect(workflow.currentGamePlan()).toBeNull();
    workflow.setGamePlan({ champion: 'Ahri', items: [{ block: 'Core', items: [{ name: 'Eco de Luden' }] }] });
    expect(workflow.currentGamePlan()?.champion).toBe('Ahri');
    emit('in-game');
    workflow.setDetails({ ...emptyDetails(), phase: 'InProgress', game: aram });
    expect(workflow.myChampion()).toBe('Ahri');

    workflow.setLiveSummary('[Partida ao vivo — 05:00]\nEu: Ahri nível 6');
    const shown = workflow.getState().messages.length;
    expect(await workflow.askLive('[Partida ao vivo] E agora?')).toBe('Vai de Luden.');
    expect(prompts.at(-1)).toContain('[Partida ao vivo — 05:00]');
    expect(workflow.getState().messages).toHaveLength(shown);
    expect(workflow.currentGamePlan()?.items?.[0].items[0].name).toBe('Eco de Luden');

    emit('champ-select');
    pick('Yasuo', 's2');
    expect(workflow.currentGamePlan()).toBeNull();
  });

  it('in a match, my champion is the one the game reports (practice tool has no champion select)', async () => {
    const { workflow, emit } = fixture();
    workflow.setDetails({ ...emptyDetails(), phase: 'ChampSelect', champSelect: { champion: 'Ahri', position: null, allies: [], enemies: [], complete: false, sessionKey: 'old' } });
    emit('in-game');
    workflow.setLiveChampion('Mel');
    expect(workflow.myChampion()).toBe('Mel');
    workflow.setGamePlan({ champion: 'Ahri' }); // Another champion's build is never the match's.
    expect(workflow.currentGamePlan()).toBeNull();
    workflow.setLiveChampion('Ahri');
    await workflow.askLive('[Partida ao vivo] Build?'); // The fixture answers with an Ahri build: tips only.
    expect(workflow.currentGamePlan()).toBeNull();
    workflow.setGamePlan({ champion: 'Ahri' });
    expect(workflow.currentGamePlan()?.champion).toBe('Ahri');
  });

  it('skips a live request while the assistant is answering', async () => {
    const { workflow } = fixture();
    const first = workflow.askLive('[Partida ao vivo] Um');
    expect(await workflow.askLive('[Partida ao vivo] Dois')).toBeNull();
    expect(await first).toBe('Vai de Luden.');
    expect(workflow.getState().busy).toBe(false);
  });

  it('refuses to change runes or items during a match or while offline', async () => {
    const { workflow, applied, emit } = fixture();
    await workflow.sendMessage('Build da Ahri');
    emit('in-game');
    await expect(workflow.applyBuild(1, 'runes')).rejects.toThrow('durante a partida');
    emit('offline');
    await expect(workflow.applyBuild(1, 'runes')).rejects.toThrow('Abra o cliente');
    expect(applied).toEqual([]);
  });
});
