import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LivePlan } from '../src/main/live/live-coach';
import type { LiveGame, LivePlayer } from '../src/main/live/live-game';
import { augmentPrompt, deathPrompt, liveSummary, LiveSession, screenPrompt, statusText, tipText } from '../src/main/live/live-session';
import { defaultSettings, type AppSettings, type BuildPlan, type LiveTip } from '../src/shared/contracts';

const player = (champion: string, team: string, extra: Partial<LivePlayer> = {}): LivePlayer => ({
  name: `${champion}#BR1`, champion, team, level: 9, dead: false, items: [], kills: 1, deaths: 2, assists: 3, cs: 80, vision: 0, position: null, ...extra,
});
const game = (extra: { time?: number; dead?: boolean; level?: number; mode?: string; map?: number } = {}): LiveGame => ({
  time: extra.time ?? 600, mode: extra.mode ?? 'CLASSIC', map: extra.map ?? 11,
  me: { ...player('Ryze', 'ORDER', { name: 'Gousero#BR1', dead: extra.dead ?? false, level: extra.level ?? 9, items: [{ id: 3070, name: 'Lágrima da Deusa' }] }), gold: 900, abilities: { Q: 4, W: 1, E: 3, R: 1 } },
  allies: [player('Lux', 'ORDER')],
  enemies: [player('Zed', 'CHAOS', { kills: 8, items: [{ id: 3142, name: 'Lâmina Fantasma de Youmuu' }] })],
  events: [],
});
const livePlan: LivePlan = {
  champion: 'Ryze', path: [{ id: 3089, name: 'Capuz da Morte de Rabadon' }], skills: null,
  book: new Map([[3089, { name: 'Capuz da Morte de Rabadon', price: 3500, from: [] }], [3070, { name: 'Lágrima da Deusa', price: 400, from: [] }]]),
};
const buildPlan: BuildPlan = { champion: 'Ryze', items: [{ block: 'Core', items: [{ name: 'Capuz da Morte de Rabadon' }] }] };

function fixture(options: { settings?: Partial<AppSettings>; reply?: string | null; plan?: BuildPlan | null; readsAugments?: boolean } = {}) {
  const tips: LiveTip[] = [];
  const asks: Array<{ prompt: string; sourceId?: string }> = [];
  const summaries: Array<string | null> = [];
  const champions: Array<string | null> = [];
  const loads: string[] = [];
  const session = new LiveSession({
    settings: () => ({ ...defaultSettings(), aiEnabled: true, ...options.settings }),
    gamePlan: () => (options.plan === undefined ? buildPlan : options.plan),
    livePlan: async () => livePlan,
    askLive: async (prompt, sourceId) => { asks.push({ prompt, sourceId }); return options.reply === undefined ? '**Compre Zhonya** e jogue com a onda.' : options.reply; },
    findGameWindow: async () => 'window:game',
    showTip: tip => tips.push(tip),
    setSummary: summary => summaries.push(summary),
    setChampion: champion => champions.push(champion),
    modeName: () => 'Ranqueada Solo/Duo',
    log: () => undefined,
    loadBuild: async champion => { loads.push(champion); return false; },
    readsAugments: () => options.readsAugments === true,
  });
  return { session, tips, asks, summaries, champions, loads };
}

afterEach(() => vi.useRealTimers());

describe('LiveSession', () => {
  it('says which build it follows, once', async () => {
    const { session, tips, champions } = fixture();
    await session.update(game({ time: 20 }));
    await session.update(game({ time: 22 }));
    expect(tips.map(tip => [tip.title, tip.text])).toEqual([['Build da partida', 'Capuz da Morte de Rabadon']]);
    expect(champions.at(-1)).toBe('Ryze');
  });

  it('never follows another champion\'s build: it loads OP.GG\'s for the champion being played, never the assistant\'s', async () => {
    const { session, tips, asks, loads } = fixture({ plan: { ...buildPlan, champion: 'Ahri' } });
    await session.update(game({ time: 20 }));
    await vi.waitFor(() => expect(loads).toEqual(['Ryze']));
    expect(asks).toEqual([]);
    expect(tips).toEqual([]);
    await session.update(game({ time: 40 }));
    expect(loads).toHaveLength(1); // One attempt a minute at most.
    await session.update(game({ time: 90 }));
    await vi.waitFor(() => expect(loads).toHaveLength(2));
  });

  it('on death shows the item tip and one assistant tip, then waits two minutes', async () => {
    const { session, tips, asks } = fixture();
    await session.update(game({ time: 100 }));
    await session.update(game({ time: 110, dead: true }));
    await vi.waitFor(() => expect(tips.map(tip => tip.kind)).toEqual(['item', 'item', 'ai']));
    expect(asks).toEqual([{ prompt: deathPrompt(null), sourceId: undefined }]);
    expect(tips[2]).toMatchObject({ title: 'Parça', text: 'Compre Zhonya e jogue com a onda.' });
    await session.update(game({ time: 140 }));
    await session.update(game({ time: 150, dead: true }));
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(asks).toHaveLength(1);
    await session.update(game({ time: 240 }));
    await session.update(game({ time: 250, dead: true }));
    await vi.waitFor(() => expect(asks).toHaveLength(2));
  });

  it('asks the assistant nothing while it is off, and says so on the hotkey', async () => {
    const { session, asks, tips } = fixture({ settings: { aiEnabled: false }, readsAugments: false });
    await session.update(game({ time: 600 }));
    await session.update(game({ time: 610, dead: true }));
    await session.lookAtScreen();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(asks).toEqual([]);
    expect(tips.at(-1)?.text).toContain('IA está desligada');
  });

  it('respects the settings for assistant tips', async () => {
    const { session, asks } = fixture({ settings: { overlayAiTips: false } });
    await session.update(game({ time: 600 }));
    await session.update(game({ time: 610, dead: true }));
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(asks).toEqual([]);
  });

  it('leaves the augments to the screen reader when it runs', async () => {
    vi.useFakeTimers();
    const { session, asks } = fixture({ readsAugments: true });
    await session.update(game({ time: 20, mode: 'KIWI', map: 12, level: 1 }));
    await vi.advanceTimersByTimeAsync(1300);
    expect(asks).toEqual([]);
    expect(session.mode).toBe('KIWI');
    expect(session.clock).toBe(20);
  });

  it('screenshots the game when ARAM: Desordem offers augments and the screen reader cannot run', async () => {
    vi.useFakeTimers();
    const { session, tips, asks } = fixture({ reply: 'Pegue Tudo por Você: combina com o Rabadon.' });
    await session.update(game({ time: 20, mode: 'KIWI', map: 12, level: 1 }));
    await vi.advanceTimersByTimeAsync(1300);
    expect(asks).toEqual([{ prompt: augmentPrompt, sourceId: 'window:game' }]);
    expect(tips.at(-1)).toMatchObject({ kind: 'augment', title: 'Aprimoramento', text: 'Pegue Tudo por Você: combina com o Rabadon.' });
  });

  it('looks at the screen on the hotkey and says so when it cannot', async () => {
    vi.useFakeTimers();
    const { session, tips, asks } = fixture({ reply: null });
    await session.update(game({ time: 100 }));
    const look = session.lookAtScreen();
    await vi.advanceTimersByTimeAsync(1300);
    await look;
    expect(asks.at(-1)).toEqual({ prompt: screenPrompt, sourceId: 'window:game' });
    expect(tips.map(tip => tip.text).slice(-2)).toEqual(['Olhando sua tela…', 'Não consegui agora: estou respondendo outra coisa ou a tela do jogo não está visível.']);
  });

  it('shows the status panel on demand, and nothing before the match data arrives', async () => {
    const { session } = fixture();
    expect(session.statusTip()).toBeNull();
    await session.update(game({ time: 100 }));
    expect(session.statusTip()).toMatchObject({ kind: 'status', title: 'Parça ao vivo', time: 100 });
    expect(session.statusTip()?.text).toContain('Próximo: Capuz da Morte de Rabadon — faltam 2600 de ouro');
  });

  it('keeps the assistant informed with a summary of the match', async () => {
    const { session, summaries } = fixture();
    await session.update(game());
    expect(summaries.at(-1)).toBe([
      '[Partida ao vivo — 10:00 · Ranqueada Solo/Duo]',
      'Eu: Ryze nível 9 · 1/2/3 · 80 CS · 900 de ouro · itens: Lágrima da Deusa',
      'Próximo item da build: Capuz da Morte de Rabadon (faltam 2600 de ouro)',
      'Aliados: Lux 1/2/3',
      'Inimigos: Zed 8/2/3 (Lâmina Fantasma de Youmuu)',
      'Valor em itens: meu time 400 × 0 do time inimigo',
    ].join('\n'));
    session.reset();
    expect(summaries.at(-1)).toBeNull();
  });

  it('feeds the match page: scoreboard, item values, my benchmark and the next item', async () => {
    const views: unknown[] = [];
    const session = new LiveSession({
      settings: () => defaultSettings(), gamePlan: () => buildPlan, livePlan: async () => livePlan,
      askLive: async () => null, findGameWindow: async () => null, showTip: () => undefined, setSummary: () => undefined, setChampion: () => undefined,
      modeName: () => null, log: () => undefined,
      benchmarks: async () => ({ all: { minutes: [5, 10, 15, 20, 25, 30], cs: [40, 90, 140, null, null, null], gold: [2000, 4000, 6000, null, null, null] }, mine: null }),
      setView: view => views.push(view),
    });
    await session.update(game());
    await new Promise(resolve => setTimeout(resolve, 0));
    await session.update(game({ time: 602 }));
    expect(views.at(-1)).toMatchObject({
      time: 602,
      myTeam: [{ champion: 'Ryze', isMe: true, itemValue: 400 }, { champion: 'Lux', itemValue: 0 }],
      enemyTeam: [{ champion: 'Zed' }],
      itemDiff: { team: 400, enemy: 0 },
      nextItem: { name: 'Capuz da Morte de Rabadon', missing: 2600 },
    });
    const cs = (views.at(-1) as { benchmarks: Array<{ key: string; value: number; average: number | null }> }).benchmarks.find(line => line.key === 'cs');
    expect(cs).toMatchObject({ value: 80, average: 90 });
  });
});

describe('statusText', () => {
  it('sums up where I stand: stats, next item, skill to level and the last tip', () => {
    // A point to spend at level 10: without build skills only R is suggested, and R cannot level at 10.
    const levelUp = { ...game(), me: { ...game().me, level: 10 } };
    expect(statusText(game(), livePlan, 'Jogue com a onda.', false)).toBe([
      'Ryze nível 9 · 1/2/3 · 80 CS · 900 de ouro',
      'Próximo: Capuz da Morte de Rabadon — faltam 2600 de ouro (~130 CS (~21 waves) ou 9 abates).',
      'Última dica: Jogue com a onda.',
    ].join('\n'));
    expect(statusText(levelUp, null, null, true)).toBe('Ryze nível 10 · 1/2/3 · 80 CS · 900 de ouro\nBuscando a build desta partida no OP.GG…');
    expect(statusText(game(), null, null, false)).toContain('Sem build desta partida: o OP.GG não respondeu.');
    const rich = { ...game(), me: { ...game().me, gold: 4000 } };
    expect(statusText(rich, livePlan, null, false)).toContain('Dá pra fechar Capuz da Morte de Rabadon (sobram 500 de ouro).');
  });
});

describe('tipText', () => {
  it('turns an answer into one plain, short line', () => {
    expect(tipText('## Dica\n- **Farme** duas waves\n```leagueparca\n{}\n```')).toBe('Dica Farme duas waves');
    expect(tipText('x'.repeat(300))).toHaveLength(238);
  });
});

describe('liveSummary', () => {
  it('works without a build', () => {
    expect(liveSummary(game(), null, null).split('\n')[0]).toBe('[Partida ao vivo — 10:00]');
  });
});
