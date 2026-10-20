import { describe, expect, it, vi } from 'vitest';
import { AppWorkflow, autoBuildPrompt } from '../src/main/workflow';
import type { QueueSnapshot } from '../src/main/lcu/queue-controller';
import { emptyDetails, type BuildPart, type ChampSelectInfo } from '../src/shared/contracts';

const block = (champion: string) => `Build pronta.\n\`\`\`leagueparca\n{"champion":"${champion}","runes":{"primary":["Eletrocutar"],"secondary":["Transcendência"],"shards":[]},"items":[{"block":"Core","items":["Eco de Luden"]}]}\n\`\`\``;

function fixture(options: { reply?: string; captureFails?: boolean; window?: string | null } = {}) {
  const calls: string[] = [];
  const efforts: string[] = [];
  let listener: (value: QueueSnapshot) => void = () => undefined;
  let release: () => void = () => undefined;
  let gate: Promise<void> | null = null;
  const queue = {
    snapshot: (): QueueSnapshot => ({ client: 'champ-select', queues: [], selectedQueueId: 420, autoaccept: false, error: null }),
    onChange: (callback: (value: QueueSnapshot) => void) => { listener = callback; return () => undefined; },
    startQueue: async () => undefined, cancelSearch: async () => undefined, respondReadyCheck: async () => undefined,
    leaveLobby: async () => undefined, clearError: () => undefined, setAutoaccept: () => undefined,
  };
  const assistant = {
    ask: async (text: string, image?: string, askOptions?: { effort?: string }) => {
      calls.push(`ask:${text.includes(autoBuildPrompt) ? 'auto' : 'user'}:${image ?? 'no-image'}`);
      if (text.includes(autoBuildPrompt)) efforts.push(askOptions?.effort ?? 'default');
      if (gate) await gate;
      return options.reply ?? block('Ahri');
    },
  };
  const builds = {
    catalogText: async () => null,
    apply: async (_plan: unknown, part: BuildPart) => { calls.push(`apply:${part}`); return `${part} ok`; },
  };
  const capture = async (id: string) => {
    calls.push(`capture:${id}`);
    if (options.captureFails) throw new Error('janela minimizada');
    return { path: 'C:/tmp/select.png', cleanup: async () => { calls.push('cleanup'); } };
  };
  const workflow = new AppWorkflow(queue, async () => assistant, capture, () => undefined, builds, async () => (options.window === undefined ? 'league' : options.window));
  const pick = (value: Partial<ChampSelectInfo>) => workflow.setDetails({
    ...emptyDetails(), phase: 'ChampSelect',
    champSelect: { champion: 'Ahri', position: 'Meio', allies: [], enemies: ['Zed'], complete: false, sessionKey: 'game-1', ...value },
  });
  return {
    workflow, calls, pick, efforts,
    hold: () => { gate = new Promise<void>(resolve => { release = resolve; }); },
    release: () => release(),
    emit: (client: QueueSnapshot['client']) => listener({ client, queues: [], selectedQueueId: 420, autoaccept: false, error: null }),
  };
}

const settled = (calls: string[], last: string) => vi.waitFor(() => expect(calls.at(-1)).toBe(last));

describe('automatic build in champion select', () => {
  it('waits for the locked lineup, then sends the screenshot and applies runes before items', async () => {
    const { workflow, calls, pick, efforts } = fixture();
    pick({ complete: false });
    expect(calls).toEqual([]);
    pick({ complete: true });
    await settled(calls, 'apply:items');
    expect(calls).toEqual(['capture:league', 'ask:auto:C:/tmp/select.png', 'cleanup', 'apply:runes', 'apply:items']);
    expect(efforts).toEqual(['low']);
    const messages = workflow.getState().messages;
    expect(messages[0]).toEqual({ role: 'notice', text: 'Seleção completa: pedindo runas e build de Ahri (Meio) contra Zed.' });
    expect(messages.slice(-2)).toEqual([{ role: 'notice', text: 'runes ok' }, { role: 'notice', text: 'items ok' }]);
  });

  it('sets runes and spells before items, since both lock when the game loads', async () => {
    const withSpells = 'Build pronta.\n```leagueparca\n{"champion":"Ahri","runes":{"primary":["Eletrocutar"],"secondary":["Transcendência"],"shards":[]},"items":[{"block":"Core","items":["Eco de Luden"]}],"spells":["Flash","Incendiar"]}\n```';
    const { calls, pick } = fixture({ reply: withSpells });
    pick({ complete: true });
    await settled(calls, 'apply:items');
    expect(calls.filter(call => call.startsWith('apply'))).toEqual(['apply:runes', 'apply:spells', 'apply:items']);
  });

  it('runs once per champion select and again in the next one', async () => {
    const { calls, pick } = fixture();
    pick({ complete: true });
    await settled(calls, 'apply:items');
    pick({ complete: true });
    pick({ complete: true });
    expect(calls.filter(call => call.startsWith('ask:'))).toHaveLength(1);
    pick({ complete: true, sessionKey: 'game-2' });
    await vi.waitFor(() => expect(calls.filter(call => call.startsWith('ask:'))).toHaveLength(2));
  });

  it('still asks with the lineup data when the screenshot fails or there is no window', async () => {
    const failing = fixture({ captureFails: true });
    failing.pick({ complete: true });
    await settled(failing.calls, 'apply:items');
    expect(failing.calls.slice(0, 2)).toEqual(['capture:league', 'ask:auto:no-image']);
    const noWindow = fixture({ window: null });
    noWindow.pick({ complete: true });
    await settled(noWindow.calls, 'apply:items');
    expect(noWindow.calls[0]).toBe('ask:auto:no-image');
  });

  it('waits for a running answer instead of skipping the game', async () => {
    const { workflow, calls, pick, hold, release } = fixture();
    hold();
    const answer = workflow.sendMessage('Oi');
    await vi.waitFor(() => expect(calls).toEqual(['ask:user:no-image']));
    pick({ complete: true });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(calls).toEqual(['ask:user:no-image']);
    release();
    await answer;
    pick({ complete: true });
    await settled(calls, 'apply:items');
    expect(calls.filter(call => call.startsWith('ask:auto'))).toHaveLength(1);
  });

  it('respects the settings', async () => {
    const off = fixture();
    off.workflow.setSettings({ ...off.workflow.getState().settings, autoBuildInChampSelect: false });
    off.pick({ complete: true });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(off.calls).toEqual([]);

    const manual = fixture();
    manual.workflow.setSettings({ ...manual.workflow.getState().settings, importRunes: false, importSpells: false, importItems: false });
    manual.pick({ complete: true });
    await settled(manual.calls, 'cleanup');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(manual.calls.some(call => call.startsWith('apply'))).toBe(false);
    expect(manual.workflow.getState().messages.at(-1)?.build?.champion).toBe('Ahri');
  });

  it('never applies a build of another champion, even when asked during champion select', async () => {
    const { workflow, calls, pick } = fixture({ reply: block('Yasuo') });
    pick({ complete: false });
    await workflow.sendMessage('E a build do Yasuo?');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(calls.some(call => call.startsWith('apply'))).toBe(false);
  });

  it('auto-applies a build for my champion that I asked for myself', async () => {
    const { workflow, calls, pick } = fixture();
    pick({ complete: false });
    await workflow.sendMessage('Build da Ahri?');
    await settled(calls, 'apply:items');
  });

  it('does not apply outside champion select', async () => {
    const { workflow, calls, emit } = fixture();
    emit('connected');
    await workflow.sendMessage('Build da Ahri?');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(calls.some(call => call.startsWith('apply'))).toBe(false);
  });
});
