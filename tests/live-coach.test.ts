import { describe, expect, it } from 'vitest';
import { LiveCoach, nextItem, nextSkill, remainingCost, waysToGold, type ItemBook, type LivePlan } from '../src/main/live/live-coach';
import { parseLiveGame, readLiveGame, type LiveGame } from '../src/main/live/live-game';

// Prices and recipes as the client reports them (pt-BR names).
const book: ItemBook = new Map([
  [1058, { name: 'Bastão Desnecessariamente Grande', price: 1200, from: [] }],
  [3089, { name: 'Capuz da Morte de Rabadon', price: 3500, from: [1058, 1058] }],
  [2420, { name: 'Relógio Parado', price: 750, from: [] }],
  [3157, { name: 'Ampulheta de Zhonya', price: 3250, from: [1058, 2420] }],
  [3070, { name: 'Lágrima da Deusa', price: 400, from: [] }],
  [3003, { name: 'Cajado do Arcanjo', price: 2900, from: [3070, 1058] }],
]);
const plan: LivePlan = {
  champion: 'Ryze',
  path: [{ id: 3070, name: 'Lágrima da Deusa' }, { id: 3003, name: 'Cajado do Arcanjo' }, { id: 3089, name: 'Capuz da Morte de Rabadon' }],
  skills: { start: ['Q', 'E', 'W'], max: ['Q', 'E', 'W'] },
  book,
};

const rawGame = (overrides: { time?: number; level?: number; gold?: number; dead?: boolean; items?: number[]; events?: unknown[]; abilities?: [number, number, number, number]; mode?: string; map?: number } = {}) => {
  const [q, w, e, r] = overrides.abilities ?? [1, 0, 0, 0];
  return {
    activePlayer: {
      riotId: 'Gousero#BR1', currentGold: overrides.gold ?? 500.7, level: overrides.level ?? 1,
      abilities: { Q: { abilityLevel: q }, W: { abilityLevel: w }, E: { abilityLevel: e }, R: { abilityLevel: r }, Passive: {} },
    },
    allPlayers: [
      { riotId: 'Gousero#BR1', championName: 'Ryze', team: 'ORDER', level: overrides.level ?? 1, isDead: overrides.dead ?? false,
        items: (overrides.items ?? []).map((id, slot) => ({ itemID: id, displayName: book.get(id)?.name ?? `Item ${id}`, slot })),
        scores: { kills: 3, deaths: 5, assists: 7, creepScore: 120 } },
      { riotId: 'Aliado#BR1', championName: 'Lux', team: 'ORDER', level: 10, isDead: false, items: [], scores: {} },
      { riotId: 'Sombra#BR1', championName: 'Zed', team: 'CHAOS', level: 12, isDead: false, items: [{ itemID: 3142, displayName: 'Lâmina Fantasma de Youmuu' }], scores: { kills: 8, deaths: 2, assists: 3 } },
    ],
    events: { Events: overrides.events ?? [{ EventID: 0, EventName: 'GameStart', EventTime: 0.04 }] },
    gameData: { gameMode: overrides.mode ?? 'CLASSIC', gameTime: overrides.time ?? 600, mapNumber: overrides.map ?? 11 },
  };
};
const game = (overrides: Parameters<typeof rawGame>[0] = {}) => parseLiveGame(rawGame(overrides)) as LiveGame;

describe('parseLiveGame', () => {
  it('finds me by Riot ID and splits allies and enemies', () => {
    const parsed = game({ gold: 1234.9, items: [3070], level: 7 });
    expect(parsed.me).toMatchObject({ name: 'Gousero#BR1', champion: 'Ryze', gold: 1234, level: 7, kills: 3, deaths: 5, assists: 7, cs: 120, items: [{ id: 3070, name: 'Lágrima da Deusa' }] });
    expect(parsed.allies.map(player => player.champion)).toEqual(['Lux']);
    expect(parsed.enemies.map(player => player.champion)).toEqual(['Zed']);
    expect(parsed).toMatchObject({ time: 600, mode: 'CLASSIC', map: 11 });
  });

  it('returns null while loading or for anything unexpected', () => {
    expect(parseLiveGame({})).toBeNull();
    expect(parseLiveGame('oops')).toBeNull();
    expect(parseLiveGame({ ...rawGame(), activePlayer: { riotId: 'Outro#BR1' } })).toBeNull();
  });

  it('reads only the loopback endpoint and treats errors as no game', async () => {
    const urls: string[] = [];
    const answer = await readLiveGame(async request => { urls.push(request.url); return { status: 200, body: JSON.stringify(rawGame()) }; });
    expect(urls).toEqual(['https://127.0.0.1:2999/liveclientdata/allgamedata']);
    expect(answer?.me.champion).toBe('Ryze');
    expect(await readLiveGame(async () => { throw new Error('ECONNREFUSED'); })).toBeNull();
    expect(await readLiveGame(async () => ({ status: 404, body: '' }))).toBeNull();
  });
});

describe('item math', () => {
  it('discounts the components I already own', () => {
    expect(remainingCost(3089, [], book)).toBe(3500);
    expect(remainingCost(3089, [1058], book)).toBe(2300);
    expect(remainingCost(3089, [1058, 1058], book)).toBe(1100);
    expect(remainingCost(3157, [1058, 3070], book)).toBe(2050);
  });

  it('skips items I have or already turned into something bigger', () => {
    expect(nextItem(plan, [])?.id).toBe(3070);
    expect(nextItem(plan, [3003])?.id).toBe(3089);
    expect(nextItem(plan, [3003, 3089])).toBeNull();
  });

  it('says how to get the missing gold', () => {
    expect(waysToGold(850, 600, 11)).toBe('~43 CS (~7 waves) ou 3 abates');
    expect(waysToGold(850, 600, 12)).toBe('~43 CS ou 3 abates');
    expect(waysToGold(120, 1200, 11)).toBe('~6 CS (~1 wave) ou 1 abate');
  });
});

describe('nextSkill', () => {
  const skills = plan.skills;
  it('follows the opening, levels R when possible, then the max order', () => {
    expect(nextSkill(1, { Q: 0, W: 0, E: 0, R: 0 }, skills)).toBe('Q');
    expect(nextSkill(2, { Q: 1, W: 0, E: 0, R: 0 }, skills)).toBe('E');
    expect(nextSkill(6, { Q: 3, W: 1, E: 1, R: 0 }, skills)).toBe('R');
    expect(nextSkill(8, { Q: 4, W: 1, E: 2, R: 1 }, skills)).toBe('E');
    expect(nextSkill(4, { Q: 2, W: 1, E: 0, R: 0 }, null)).toBeNull();
    expect(nextSkill(11, { Q: 5, W: 2, E: 3, R: 1 }, null)).toBe('R');
  });
});

describe('LiveCoach', () => {
  it('on death says what to buy, or how far the next item is', () => {
    const coach = new LiveCoach();
    coach.update(game({ gold: 3000, items: [3070] }), plan, { objectives: false });
    const died = coach.update(game({ gold: 3000, items: [3070], dead: true, events: [{ EventID: 9, EventName: 'ChampionKill', EventTime: 590, KillerName: 'Sombra', VictimName: 'Gousero' }] }), plan, { objectives: false });
    expect(died.tips.map(tip => tip.text)).toEqual(['Dá pra fechar Cajado do Arcanjo (sobram 500 de ouro).']);
    expect(died.death).toEqual({ killer: 'Zed' });
    coach.update(game({ gold: 100, items: [3003] }), plan, { objectives: false });
    const again = coach.update(game({ gold: 100, items: [3003], dead: true }), plan, { objectives: false });
    expect(again.tips[0].text).toBe('Capuz da Morte de Rabadon: faltam 3400 de ouro — ~170 CS (~27 waves) ou 12 abates.');
  });

  it('tells once when the gold for the next item is there', () => {
    const coach = new LiveCoach();
    expect(coach.update(game({ time: 100, gold: 100, items: [3070] }), plan, { objectives: false }).tips).toEqual([]);
    expect(coach.update(game({ time: 110, gold: 2600, items: [3070] }), plan, { objectives: false }).tips[0]).toMatchObject({ kind: 'item', title: 'Ouro pronto' });
    expect(coach.update(game({ time: 115, gold: 2700, items: [3070] }), plan, { objectives: false }).tips).toEqual([]);
  });

  it('shows the way to the next item every few minutes while alive', () => {
    const coach = new LiveCoach();
    const at = (time: number) => coach.update(game({ time, gold: 500, items: [3070] }), plan, { objectives: false }).tips.map(tip => tip.title);
    expect(at(100)).toEqual([]);
    expect(at(200)).toEqual(['Rumo ao item']);
    expect(at(300)).toEqual([]);
    expect(at(380)).toEqual(['Rumo ao item']);
  });

  it('reminds the skill to level on level up', () => {
    const coach = new LiveCoach();
    coach.update(game({ level: 5, abilities: [3, 1, 1, 0] }), plan, { objectives: false });
    const tip = coach.update(game({ level: 6, abilities: [3, 1, 1, 0] }), plan, { objectives: false }).tips[0];
    expect(tip).toMatchObject({ kind: 'skill', text: 'Nível 6: suba R (ultimate).' });
    expect(coach.update(game({ level: 7, abilities: [4, 1, 1, 1] }), plan, { objectives: false }).tips).toEqual([]);
  });

  it('flags ARAM: Desordem augment moments once: start and levels 7, 11, 15', () => {
    const coach = new LiveCoach();
    const kiwi = (level: number, time: number) => coach.update(game({ mode: 'KIWI', map: 12, level, time, abilities: [level, 0, 0, 0] }), null, { objectives: false }).augment;
    expect(kiwi(1, 20)).toBe(true);
    expect(kiwi(1, 25)).toBe(false);
    expect(kiwi(6, 300)).toBe(false);
    expect(kiwi(7, 320)).toBe(true);
    expect(kiwi(7, 330)).toBe(false);
    expect(kiwi(12, 700)).toBe(true);
  });

  it('reminds dragon, Elder and Baron a minute before they respawn, only when asked', () => {
    const dragons = [1, 2, 3, 4].map(n => ({ EventID: 10 + n, EventName: 'DragonKill', EventTime: 300 * n, DragonType: 'Fire', KillerName: 'Aliado' }));
    const events = [...dragons, { EventID: 20, EventName: 'BaronKill', EventTime: 1500, KillerName: 'Sombra' }];
    const coach = new LiveCoach();
    const texts = (time: number, objectives = true) => coach.update(game({ time, events }), null, { objectives }).tips.map(tip => tip.text);
    expect(texts(1505, false)).toEqual([]);
    // Fourth dragon at 20:00 gives the soul: the Elder comes at 26:00, reminded at 25:00.
    expect(texts(1510)).toEqual(['Dragão Ancião renasce em 1 min — prepare a visão e a rota.']);
    expect(texts(1520)).toEqual([]);
    expect(texts(1805)).toEqual(['Barão renasce em 1 min — prepare a visão e a rota.']);
    expect(texts(1810)).toEqual([]);
  });
});
