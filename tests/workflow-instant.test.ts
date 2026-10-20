import { describe, expect, it, vi } from 'vitest';
import { AppWorkflow, autoBuildPrompt, mergePlans, type Suggestions } from '../src/main/workflow';
import type { QueueSnapshot } from '../src/main/lcu/queue-controller';
import { emptyDetails, type BuildPart, type BuildPlan, type BuildSuggestion, type ChampSelectInfo, type GameInfo } from '../src/shared/contracts';

const mayhem: GameInfo = { gameId: 777, queueId: 2400, queueName: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' };

function suggestionFor(champion: string, championId: number, key: string, extra: Partial<BuildSuggestion> = {}): BuildSuggestion {
  return {
    key, championId, champion, group: 'mayhem', position: null, opponent: null, opponentId: null, enemies: [], enemyIds: [],
    plan: {
      champion,
      runes: { primary: [{ name: 'Eletrocutar', id: 8112 }], secondary: [{ name: 'Transcendência', id: 8210 }], shards: [] },
      spells: [{ name: 'Flash', id: 4 }, { name: 'Marca', id: 32 }],
      items: [{ block: 'Core', items: [{ name: 'Eco de Luden', id: 6655 }] }],
      skills: { start: ['Q', 'E', 'W'], max: ['Q', 'E', 'W'] },
    },
    sources: { runes: 'stats', spells: 'stats', items: 'stats', skills: 'stats' },
    samples: { champion: { games: 120, wins: 66 } }, patch: '16.20', augments: [],
    alternatives: { runes: [], core: [], boots: [], starting: [], situational: [] },
    applied: {}, libraryId: null, verified: false, note: null,
    ...extra,
  };
}

function fixture(options: { reply?: string; suggestion?: (pick: ChampSelectInfo) => Partial<BuildSuggestion> } = {}) {
  const calls: string[] = [];
  const prompts: string[] = [];
  const saved: BuildPlan[] = [];
  const outcomes: Array<[string, boolean]> = [];
  let listener: (value: QueueSnapshot) => void = () => undefined;
  const queue = {
    snapshot: (): QueueSnapshot => ({ client: 'champ-select', queues: [], selectedQueueId: 2400, autoaccept: true, error: null }),
    onChange: (callback: (value: QueueSnapshot) => void) => { listener = callback; return () => undefined; },
    startQueue: async () => undefined, cancelSearch: async () => undefined, respondReadyCheck: async () => undefined,
    leaveLobby: async () => undefined, clearError: () => undefined, setAutoaccept: () => undefined,
  };
  const assistant = {
    ask: async (text: string) => {
      calls.push('ask');
      prompts.push(text);
      return options.reply ?? 'Confirmado pelas fontes.\n```leagueparca\n{"champion":"Ahri","items":[{"block":"Core","items":[{"name":"Ampulheta de Zhonya","id":3157}]}]}\n```';
    },
  };
  const builds = {
    catalogText: async () => null,
    apply: async (plan: BuildPlan, part: BuildPart) => { calls.push(`apply:${part}:${plan.champion}`); return `${part} ok`; },
  };
  const suggestions: Suggestions = {
    forPick: async pick => {
      calls.push(`suggest:${pick.champion}`);
      return suggestionFor(pick.champion!, pick.championId!, `${pick.sessionKey}:${pick.championId}`, options.suggestion?.(pick));
    },
    describe: suggestion => `[Build estatística do Parça — ${suggestion.champion}]`,
    withRunes: async (suggestion, index) => ({ ...suggestion, plan: { ...suggestion.plan, runes: { primary: [{ name: `Página ${index}` }], secondary: [], shards: [] } }, applied: { ...suggestion.applied, runes: false } }),
    withCore: async suggestion => suggestion,
    save: async (_suggestion, plan) => { saved.push(plan); return 'lib-1'; },
    recordOutcome: async (id, win) => { outcomes.push([id, win]); },
    markUsed: async () => undefined,
  };
  const workflow = new AppWorkflow(queue, async () => assistant, async () => { throw new Error('sem captura'); }, () => undefined, builds, async () => null, null, {
    suggestions,
    finished: async gameId => { calls.push(`finished:${gameId}`); return { win: true }; },
  });
  const pick = (value: Partial<ChampSelectInfo>) => workflow.setDetails({
    ...emptyDetails(), phase: 'ChampSelect', game: mayhem,
    champSelect: { champion: 'Ahri', championId: 103, position: null, allies: [], enemies: [], complete: false, sessionKey: '777', locked: true, ...value },
  });
  return { workflow, calls, prompts, saved, outcomes, pick, emit: (client: QueueSnapshot['client']) => listener({ client, queues: [], selectedQueueId: 2400, autoaccept: true, error: null }) };
}

describe('instant build in champion select', () => {
  it('imports the statistics build as soon as my champion is locked, runes and spells first', async () => {
    const { workflow, calls, pick } = fixture();
    pick({ locked: false });
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(calls).toEqual([]);
    pick({ locked: true });
    await vi.waitFor(() => expect(calls.at(-1)).toBe('apply:items:Ahri'));
    expect(calls).toEqual(['suggest:Ahri', 'apply:runes:Ahri', 'apply:spells:Ahri', 'apply:items:Ahri']);
    expect(workflow.getState().suggestion?.applied).toEqual({ runes: true, spells: true, items: true });
    expect(workflow.getState().messages[0]).toEqual({ role: 'notice', text: 'Build de Ahri pronta (estatística local, 120 partidas locais).' });
    expect(workflow.currentGamePlan()?.champion).toBe('Ahri');
    pick({ locked: true });
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(calls.filter(call => call.startsWith('suggest'))).toHaveLength(1);
  });

  it('respects the import settings', async () => {
    const { workflow, calls, pick } = fixture();
    workflow.setSettings({ ...workflow.getState().settings, importItems: false, importSpells: false });
    pick({});
    await vi.waitFor(() => expect(calls).toContain('apply:runes:Ahri'));
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(calls.filter(call => call.startsWith('apply'))).toEqual(['apply:runes:Ahri']);
    await workflow.applySuggestion('items');
    expect(calls.at(-1)).toBe('apply:items:Ahri');
  });

  it('when the lineup closes, the assistant checks it with the numbers; its build is imported and saved', async () => {
    const { workflow, calls, prompts, saved, pick } = fixture();
    pick({ complete: true });
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    await vi.waitFor(() => expect(calls.at(-1)).toBe('apply:items:Ahri'));
    expect(prompts[0]).toContain(autoBuildPrompt);
    expect(prompts[0]).toContain('[Build estatística do Parça — Ahri]');
    expect(calls).toEqual(['suggest:Ahri', 'apply:runes:Ahri', 'apply:spells:Ahri', 'apply:items:Ahri', 'ask', 'apply:items:Ahri']);
    const suggestion = workflow.getState().suggestion!;
    expect(suggestion).toMatchObject({ verified: true, libraryId: 'lib-1', sources: { runes: 'stats', items: 'luna' } });
    expect(suggestion.plan.items).toEqual([{ block: 'Core', items: [{ name: 'Ampulheta de Zhonya', id: 3157 }] }]);
    expect(saved[0].runes).toEqual(suggestion.plan.runes);
  });

  it('keeps a build already verified for this matchup without asking again', async () => {
    const { workflow, calls, pick } = fixture({ suggestion: () => ({ verified: true, libraryId: 'lib-7' }) });
    pick({ complete: true });
    await vi.waitFor(() => expect(workflow.getState().messages.some(message => message.text.includes('já verificada'))).toBe(true));
    expect(calls).not.toContain('ask');
  });

  it('scores the saved build with the result of the match', async () => {
    const { workflow, outcomes, pick, emit } = fixture({ suggestion: () => ({ libraryId: 'lib-9' }) });
    pick({});
    await vi.waitFor(() => expect(workflow.getState().suggestion?.libraryId).toBe('lib-9'));
    emit('connected');
    workflow.setDetails({ ...emptyDetails(), phase: 'EndOfGame', game: mayhem });
    await vi.waitFor(() => expect(outcomes).toEqual([['lib-9', true]]));
    expect(workflow.getState().lastGameId).toBe(777);
  });

  it('a swap in ARAM brings the new champion\'s build', async () => {
    const { calls, pick } = fixture();
    pick({});
    await vi.waitFor(() => expect(calls.at(-1)).toBe('apply:items:Ahri'));
    pick({ champion: 'Ashe', championId: 22 });
    await vi.waitFor(() => expect(calls.at(-1)).toBe('apply:items:Ashe'));
    expect(calls.filter(call => call.startsWith('suggest'))).toEqual(['suggest:Ahri', 'suggest:Ashe']);
  });

  it('lets me pick another rune page, imported right away', async () => {
    const { workflow, calls, pick } = fixture();
    pick({});
    await vi.waitFor(() => expect(calls.at(-1)).toBe('apply:items:Ahri'));
    await workflow.chooseSuggestion({ runes: 1 });
    expect(calls.at(-1)).toBe('apply:runes:Ahri');
    expect(workflow.getState().suggestion?.plan.runes?.primary[0].name).toBe('Página 1');
    await expect(workflow.chooseSuggestion({ nope: true })).rejects.toThrow('Escolha inválida');
  });

  it('only imports during champion select', async () => {
    const { workflow, pick, emit } = fixture();
    pick({});
    await vi.waitFor(() => expect(workflow.getState().suggestion).not.toBeNull());
    emit('in-game');
    await expect(workflow.applySuggestion('runes')).rejects.toThrow('seleção de campeões');
    await expect(workflow.applySuggestion('masteries')).rejects.toThrow('inválida');
  });
});

describe('mergePlans', () => {
  it('replaces only the parts the assistant gave and says which changed', () => {
    const base = suggestionFor('Ahri', 103, 'k').plan;
    const merged = mergePlans(base, { champion: 'Ahri', spells: base.spells, items: [{ block: 'Core', items: [{ name: 'Zhonya' }] }] });
    expect(merged.changed).toEqual(['items']);
    expect(merged.plan.runes).toBe(base.runes);
    expect(merged.skills).toBe(false);
  });
});
