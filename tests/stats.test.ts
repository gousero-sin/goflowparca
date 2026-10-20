import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseGame, parseTimeline } from '../src/main/lcu/match-history';
import { augmentSamples, benchmarkCurve, best, curveAt, completedOrder, itemPaths, matchups, minGamesFor, ranked, runePages, sampleOf, skillOrders, spellPairs, startingSets, StatsIndex, synergies, tierList, type ItemInfo } from '../src/main/stats/aggregate';
import { toRecord, type StoredGame, type StoredPlayer } from '../src/main/stats/records';
import { StatsStore } from '../src/main/stats/store';
import { smoothedRate, tierAt } from '../src/shared/stats-math';
import { lcuGame, lcuTimeline, puuidOf, riftPlayers } from './fixtures/lcu';

const items: ItemInfo = new Map([
  [1056, { price: 400, to: [], boots: false, consumable: false, trinket: false }],
  [2003, { price: 50, to: [], boots: false, consumable: true, trinket: false }],
  [1001, { price: 300, to: [3020], boots: true, consumable: false, trinket: false }],
  [3020, { price: 1100, to: [], boots: true, consumable: false, trinket: false }],
  [1058, { price: 1200, to: [3089], boots: false, consumable: false, trinket: false }],
  [6655, { price: 2750, to: [], boots: false, consumable: false, trinket: false }],
  [3157, { price: 3250, to: [], boots: false, consumable: false, trinket: false }],
  [3089, { price: 3500, to: [], boots: false, consumable: false, trinket: false }],
  [4645, { price: 3000, to: [], boots: false, consumable: false, trinket: false }],
  [3340, { price: 0, to: [], boots: false, consumable: false, trinket: true }],
]);

const player = (extra: Partial<StoredPlayer> = {}): StoredPlayer => ({ c: 103, t: 100, w: 1, k: 5, d: 3, a: 7, cs: 180, g: 12000, dmg: 20000, lvl: 16, it: [], sp: [4, 14], ...extra });
const game = (id: number, players: StoredPlayer[], extra: Partial<StoredGame> = {}): StoredGame => ({ id, q: 420, mode: 'CLASSIC', m: 11, v: '16.20', at: 0, dur: 1800, p: players, ...extra });

describe('toRecord', () => {
  it('keeps the build and the result, never who played', () => {
    const raw = lcuGame({ gameId: 50, players: riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]) });
    raw.participants[2].stats = { ...raw.participants[2].stats, item0: 6655, perk0: 8112, perk1: 8139, perk2: 8138, perk3: 8106, perk4: 8226, perk5: 8210, perkPrimaryStyle: 8100, perkSubStyle: 8200 };
    const timeline = lcuTimeline({ minutes: 16, events: [
      { minute: 0, type: 'ITEM_PURCHASED', participantId: 3, itemId: 1056, timestamp: 10_000 },
      { minute: 0, type: 'ITEM_PURCHASED', participantId: 3, itemId: 2003, timestamp: 11_000 },
      { minute: 7, type: 'ITEM_PURCHASED', participantId: 3, itemId: 6655, timestamp: 420_000 },
      ...['Q', 'E', 'W'].map((key, index) => ({ minute: 1 + index, type: 'SKILL_LEVEL_UP', participantId: 3, skillSlot: ['Q', 'W', 'E'].indexOf(key) + 1, levelUpType: 'NORMAL', timestamp: (60 + index * 60) * 1000 })),
    ] });
    const record = toRecord(parseGame(raw)!, parseTimeline(timeline), puuidOf('p3'))!;
    expect(JSON.stringify(record)).not.toContain('Jogador');
    expect(JSON.stringify(record)).not.toContain(puuidOf('p3'));
    const ahri = record.p.find(item => item.c === 103)!;
    expect(ahri).toMatchObject({ me: 1, pos: 'MIDDLE', opp: 238, it: [6655], ps: 8100, ss: 8200, pk: [8112, 8139, 8138, 8106, 8226, 8210], st: [1056, 2003], pu: [6655], so: 'QEW' });
    expect(ahri.f).toEqual({ cs: [35, 70, 105], g: [2500, 4500, 6500] });
    expect(record.p.filter(item => item.me)).toHaveLength(1);
    expect(toRecord(parseGame(lcuGame({ gameId: 51, duration: 200, players: riftPlayers([1, 2, 3, 4, 5], [6, 7, 8, 9, 10]) }))!, null, null)).toBeNull();
  });
});

describe('StatsStore', () => {
  let directory = '';
  afterEach(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

  it('appends matches, keeps the last copy of each and drops old patches', async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'parca-stats-'));
    const file = path.join(directory, 'games.ndjson');
    const store = new StatsStore(file);
    await store.put(game(1, [player()], { v: '16.17' }));
    await store.put(game(2, [player()], { v: '16.18', q: 2400, mode: 'KIWI' }));
    await store.put(game(2, [player({ me: 1 })], { v: '16.18', q: 2400, mode: 'KIWI' }));
    for (const [index, patch] of ['16.19', '16.20', '16.21'].entries()) await store.put(game(10 + index, [player()], { v: patch }));
    expect(store.count()).toBe(5);
    expect(store.countByGroup()).toEqual({ ranked: 4, mayhem: 1 });
    expect(store.latestPatch()).toBe('16.21');

    const reloaded = new StatsStore(file);
    await reloaded.load();
    // 16.17 is the fifth patch: gone. The repeated match keeps its last copy (with my player).
    expect([...reloaded.all()].map(item => item.id).sort((a, b) => a - b)).toEqual([2, 10, 11, 12]);
    expect(reloaded.get(2)!.p[0].me).toBe(1);
    expect((await readFile(file, 'utf8')).trim().split('\n')).toHaveLength(4);
  });

  it('skips torn or foreign lines', async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'parca-stats-'));
    const file = path.join(directory, 'games.ndjson');
    await writeFile(file, `${JSON.stringify(game(7, [player()]))}\n{"id":8,"q":420\n{"hello":1}\n`, 'utf8');
    const store = new StatsStore(file);
    await store.load();
    expect(store.count()).toBe(1);
    await store.clear();
    expect(store.count()).toBe(0);
  });
});

describe('aggregates', () => {
  const page = (keystone: number, secondary: [number, number], shards = [5008, 5008, 5011]) => ({ ps: 8100, ss: 8200, pk: [keystone, 8139, 8138, 8106, ...secondary], sh: shards });

  it('builds each rune page around a keystone, with its most picked runes and the keystone\'s sample', () => {
    const entries = [
      ...Array.from({ length: 6 }, (_, index) => player({ ...page(8112, [8226, 8210]), w: index < 4 ? 1 : 0 })),
      player({ ...page(8112, [8210, 8226]), w: 1 }),
      player({ ...page(8112, [8233, 8210], [5005, 5008, 5011]) }),
      ...Array.from({ length: 2 }, () => player({ ...page(8128, [8226, 8210]), w: 0 })),
    ].map(item => ({ game: game(1, [item]), player: item, group: 'ranked' as const }));
    const [first, second] = runePages(entries);
    expect(first).toMatchObject({ primaryStyleId: 8100, subStyleId: 8200, perks: [8112, 8139, 8138, 8106, 8226, 8210, 5008, 5008, 5011], sample: { games: 8, wins: 6 }, source: 'stats' });
    expect(second).toMatchObject({ perks: [8128, 8139, 8138, 8106, 8226, 8210, 5008, 5008, 5011], sample: { games: 2, wins: 0 } });
  });

  it('prefers the popular and good option over a lucky one', () => {
    expect(best([{ sample: { games: 300, wins: 165 } }, { sample: { games: 3, wins: 3 } }, { sample: { games: 120, wins: 70 } }])?.sample.games).toBe(120);
    expect(smoothedRate({ games: 3, wins: 3 })).toBeLessThan(smoothedRate({ games: 120, wins: 70 }));
    expect([0, 1, 4, 8, 16, 19].map(rank => tierAt(rank, 20))).toEqual(['S+', 'S', 'A', 'B', 'C', 'D']);
  });

  it('reads spells, starting items, the core path, boots, later items and skills', () => {
    const builds = [
      player({ sp: [14, 4], st: [2003, 1056, 2003], pu: [1001, 6655, 3020, 3157, 3089, 4645], so: 'QEWQQRQEQERE' }),
      player({ sp: [4, 14], st: [1056, 2003, 2003], pu: [6655, 1001, 3020, 3157, 3089], so: 'QEWQQRQEQERE' }),
      player({ sp: [4, 12], st: [1056], pu: [6655, 3089, 3157], so: 'QWEQQRQWQWRW', w: 0 }),
      player({ sp: [4, 14], it: [6655, 3157, 3089, 3020] }),
    ].map(item => ({ game: game(1, [item]), player: item, group: 'ranked' as const }));
    expect(spellPairs(builds)[0]).toEqual({ spells: [14, 4], sample: { games: 3, wins: 3 } });
    expect(startingSets(builds)[0]).toEqual({ items: [1056, 2003, 2003], sample: { games: 2, wins: 2 } });
    const paths = itemPaths(builds, items);
    expect(paths.core[0]).toEqual({ items: [6655, 3157, 3089], sample: { games: 3, wins: 3 } });
    expect(paths.boots[0]).toEqual({ items: [3020], sample: { games: 3, wins: 3 } });
    expect(paths.situational).toEqual([{ items: [4645], sample: { games: 1, wins: 1 } }]);
    expect(completedOrder(builds[0].player, items)).toEqual([6655, 3157, 3089, 4645]);
    expect(skillOrders(builds)[0]).toMatchObject({ start: ['Q', 'E', 'W'], max: ['Q', 'E', 'W'], sample: { games: 2, wins: 2 } });
  });

  it('ranks augments, lane matchups, enemies met and allies', () => {
    const lane = (opp: number, w: 0 | 1) => player({ pos: 'MIDDLE', opp, w, au: [10, 20] });
    const games = [lane(238, 0), lane(238, 0), lane(238, 1), lane(7, 1), lane(7, 1)].map((item, index) => game(index, [item, player({ c: 238, t: 200, w: item.w ? 0 : 1 }), player({ c: 64, t: 100, w: item.w })]));
    const entries = games.map(item => ({ game: item, player: item.p[0], group: 'ranked' as const }));
    expect(matchups(entries, true)).toEqual([{ championId: 238, sample: { games: 3, wins: 1 } }, { championId: 7, sample: { games: 2, wins: 2 } }]);
    expect(matchups(entries, false)).toEqual([{ championId: 238, sample: { games: 5, wins: 3 } }]);
    expect(synergies(entries)).toEqual([{ championId: 64, sample: { games: 5, wins: 3 } }]);
    expect(ranked(augmentSamples(entries), 3).map(row => [row.id, row.sample.games, row.tier])).toEqual([[10, 5, 'S+'], [20, 5, 'D']]);
    expect(sampleOf(entries)).toEqual({ games: 5, wins: 3 });
  });

  it('averages CS and gold by minute and reads the curve between its points', () => {
    const entries = [100, 120, 140].map(cs => player({ f: { cs: [30, cs, cs + 50], g: [2000, 4000, 6000] } })).map(item => ({ game: game(1, [item]), player: item, group: 'ranked' as const }));
    const curve = benchmarkCurve(entries);
    expect(curve.cs.slice(0, 3)).toEqual([30, 120, 170]);
    expect(curve.cs[3]).toBeNull();
    expect(curveAt(curve, curve.cs, 7.5)).toBe(75);
    expect(curveAt(curve, curve.cs, 2.5)).toBe(15);
    expect(curveAt(curve, curve.cs, 25)).toBeNull();
  });

  it('makes a tier list of the newest patches, with pick and ban rates', () => {
    const games: StoredGame[] = [];
    for (let index = 0; index < 20; index++) {
      games.push(game(index, [player({ c: 1, w: index < 14 ? 1 : 0, pos: 'TOP' }), player({ c: 2, t: 200, w: index < 14 ? 0 : 1, pos: 'TOP' }), player({ c: 3, w: 1, pos: 'MIDDLE' })], { bans: index < 5 ? [9] : [] }));
    }
    games.push(game(99, [player({ c: 5 })], { v: '16.10' }));
    const index = new StatsIndex(games);
    expect(index.patchWindow(['ranked'])).toEqual(['16.20', '16.10']);
    const top = tierList(index, ['ranked'], 'TOP', 5);
    expect(top.entries.map(entry => [entry.championId, entry.tier])).toEqual([[1, 'S+'], [2, 'D']]);
    expect(top.entries[0]).toMatchObject({ pickRate: 20 / 21, banRate: 0 });
    expect(tierList(index, ['ranked'], null, 5).games).toBe(21);
    expect(index.entries(1, { pool: ['ranked'], position: 'TOP' })).toHaveLength(20);
    expect(index.entries(1, { pool: ['mayhem'] })).toHaveLength(0);
    expect(minGamesFor(0)).toBe(3);
    expect(minGamesFor(10_000)).toBe(20);
  });
});
