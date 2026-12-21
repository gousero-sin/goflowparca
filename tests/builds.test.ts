import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BuildLibrary, enemyProfile, matchupScore, type SaveInput } from '../src/main/builds/library';
import { composeSuggestion, contextFromPick, defaultSpells, describeSuggestion, guessLanes, Names, withCore, withRunes, type SuggestContext } from '../src/main/builds/suggest';
import type { GameDataFile } from '../src/main/data/game-data';
import { StatsIndex, type ItemInfo } from '../src/main/stats/aggregate';
import type { StoredGame, StoredPlayer } from '../src/main/stats/records';
import type { BuildPlan, ChampSelectInfo, SavedBuild } from '../src/shared/contracts';

const data: GameDataFile = {
  patch: '16.20',
  champions: [
    { id: 103, name: 'Ahri', alias: 'Ahri', roles: ['mage', 'assassin'] }, { id: 238, name: 'Zed', alias: 'Zed', roles: ['assassin'] },
    { id: 86, name: 'Garen', alias: 'Garen', roles: ['fighter', 'tank'] }, { id: 22, name: 'Ashe', alias: 'Ashe', roles: ['marksman', 'support'] },
    { id: 12, name: 'Alistar', alias: 'Alistar', roles: ['tank', 'support'] }, { id: 51, name: 'Caitlyn', alias: 'Caitlyn', roles: ['marksman'] },
  ],
  items: [
    { id: 1056, name: 'Anel de Doran', icon: null, price: 400, from: [], to: [], categories: [], inStore: true },
    { id: 2003, name: 'Poção de Vida', icon: null, price: 50, from: [], to: [], categories: ['Consumable'], inStore: true },
    { id: 3020, name: 'Sapatos do Feiticeiro', icon: null, price: 1100, from: [1001], to: [], categories: ['Boots'], inStore: true },
    { id: 6655, name: 'Eco de Luden', icon: null, price: 2750, from: [], to: [], categories: [], inStore: true },
    { id: 3157, name: 'Ampulheta de Zhonya', icon: null, price: 3250, from: [], to: [], categories: [], inStore: true },
    { id: 3089, name: 'Capuz da Morte de Rabadon', icon: null, price: 3500, from: [], to: [], categories: [], inStore: true },
    { id: 4645, name: 'Chama Sombria', icon: null, price: 3000, from: [], to: [], categories: [], inStore: true },
  ],
  perks: [[8112, 'Eletrocutar'], [8139, 'Gosto de Sangue'], [8138, 'Globos Oculares'], [8106, 'Caça Suprema'], [8226, 'Faixa de Fluxo de Mana'], [8210, 'Transcendência'], [5008, 'Força Adaptativa'], [5011, 'Vida'], [8229, 'Cometa Arcano'], [8224, 'Arcanista'], [8233, 'Foco Absoluto'], [8237, 'Chamuscar'], [8345, 'Entrega de Biscoitos'], [8347, 'Perspicácia Cósmica']]
    .map(([id, name]) => ({ id: id as number, name: name as string, icon: null, short: null })),
  styles: [{ id: 8100, name: 'Dominação', icon: null, slots: [], allowedSubStyles: [] }, { id: 8200, name: 'Feitiçaria', icon: null, slots: [], allowedSubStyles: [] }, { id: 8300, name: 'Inspiração', icon: null, slots: [], allowedSubStyles: [] }],
  spells: [{ id: 4, name: 'Flash', icon: null, modes: ['CLASSIC', 'ARAM', 'KIWI'] }, { id: 14, name: 'Incendiar', icon: null, modes: ['CLASSIC', 'ARAM', 'KIWI'] }, { id: 12, name: 'Teleporte', icon: null, modes: ['CLASSIC'] }, { id: 32, name: 'Marca', icon: null, modes: ['ARAM', 'KIWI'] }],
  augments: [{ id: 10, name: 'Tudo por Você', icon: null, rarity: 'kGold', nameId: 'ARAM_X' }, { id: 20, name: 'Arquimago', icon: null, rarity: 'kPrismatic', nameId: 'ARAM_Y' }],
};
const items: ItemInfo = new Map(data.items.map(item => [item.id, { price: item.price, to: item.to, boots: item.categories.includes('Boots'), consumable: item.categories.includes('Consumable'), trinket: false }]));
const roles = (id: number) => data.champions.find(champion => champion.id === id)?.roles ?? [];

const ahri = (extra: Partial<StoredPlayer> = {}): StoredPlayer => ({
  c: 103, t: 100, w: 1, k: 8, d: 3, a: 6, cs: 200, g: 12000, dmg: 25000, lvl: 16, it: [], sp: [4, 14],
  ps: 8100, ss: 8200, pk: [8112, 8139, 8138, 8106, 8226, 8210], sh: [5008, 5008, 5011],
  st: [1056, 2003, 2003], pu: [6655, 3020, 3157, 3089, 4645], so: 'QEWQQRQEQEREEWWRWW', pos: 'MIDDLE', opp: 238, ...extra,
});
const games = (count: number, player: (index: number) => StoredPlayer, extra: Partial<StoredGame> = {}): StoredGame[] =>
  Array.from({ length: count }, (_, index) => ({ id: index + 1, q: 420, mode: 'CLASSIC', m: 11, v: '16.20', at: 0, dur: 1800, p: [player(index), { ...ahri({ c: 238, t: 200, w: player(index).w ? 0 : 1, pos: 'MIDDLE', opp: 103 }) }], ...extra }));
const context: SuggestContext = { key: 'g1:103', championId: 103, champion: 'Ahri', group: 'ranked', position: 'MIDDLE', mapId: 11, opponentId: 238, opponent: 'Zed', enemyIds: [238], enemies: ['Zed'] };
const inputs = (index: StatsIndex, extra: Partial<Parameters<typeof composeSuggestion>[1]> = {}) => ({ index, data, items, riot: [], library: null, minGames: 8, ...extra });

describe('composeSuggestion', () => {
  it('builds the whole build from the local statistics, with names and ids the client knows', () => {
    const index = new StatsIndex(games(12, i => ahri({ w: i < 8 ? 1 : 0 })));
    const suggestion = composeSuggestion(context, inputs(index));
    expect(suggestion.sources).toEqual({ runes: 'stats', spells: 'stats', items: 'stats', skills: 'stats' });
    expect(suggestion.plan.runes).toEqual({
      primaryTree: 'Dominação', primary: [{ name: 'Eletrocutar', id: 8112 }, { name: 'Gosto de Sangue', id: 8139 }, { name: 'Globos Oculares', id: 8138 }, { name: 'Caça Suprema', id: 8106 }],
      secondaryTree: 'Feitiçaria', secondary: [{ name: 'Faixa de Fluxo de Mana', id: 8226 }, { name: 'Transcendência', id: 8210 }],
      shards: [{ name: 'Força Adaptativa', id: 5008 }, { name: 'Força Adaptativa', id: 5008 }, { name: 'Vida', id: 5011 }],
    });
    expect(suggestion.plan.spells).toEqual([{ name: 'Flash', id: 4 }, { name: 'Incendiar', id: 14 }]);
    expect(suggestion.plan.items?.map(block => [block.block, block.items.map(item => item.id)])).toEqual([
      ['Itens iniciais', [1056, 2003, 2003]], ['Core', [6655, 3157, 3089]], ['Botas', [3020]], ['Situacionais', [4645]],
    ]);
    expect(suggestion.plan.skills).toEqual({ start: ['Q', 'E', 'W'], max: ['Q', 'E', 'W'] });
    expect(suggestion.samples.champion).toEqual({ games: 12, wins: 8 });
    expect(suggestion.note).toBe('contra Zed: 12 partidas');
    expect(suggestion).toMatchObject({ opponentId: 238, enemyIds: [238], verified: false, libraryId: null, patch: '16.20' });
  });

  it('falls back to Riot\'s page and the mode\'s spells when the sample is small', () => {
    const index = new StatsIndex(games(2, () => ahri()));
    const riot = [{ primaryStyleId: 8200, subStyleId: 8300, perks: [8229, 8224, 8233, 8237, 8345, 8347, 5008, 5008, 5011], sample: null, source: 'riot' as const, spells: null }];
    const suggestion = composeSuggestion({ ...context, group: 'mayhem', position: null, mapId: 12 }, inputs(index, { riot }));
    expect(suggestion.sources).toMatchObject({ runes: 'riot', spells: 'default' });
    expect(suggestion.plan.runes?.primary[0]).toEqual({ name: 'Cometa Arcano', id: 8229 });
    expect(suggestion.plan.spells).toEqual([{ name: 'Flash', id: 4 }, { name: 'Marca', id: 32 }]);
    expect(suggestion.plan.items).toBeUndefined();
    expect(defaultSpells('ranked', 'JUNGLE')).toEqual([4, 11]);
    expect(defaultSpells('arena', null)).toBeNull();
  });

  it('lets a build verified for this matchup win, part by part', () => {
    const index = new StatsIndex(games(12, () => ahri()));
    const plan: BuildPlan = { champion: 'Ahri', items: [{ block: 'Core', items: [{ name: 'Ampulheta de Zhonya', id: 3157 }] }], skills: { start: ['Q', 'W', 'E'], max: ['W', 'Q', 'E'] } };
    const saved = { id: 'b1', plan, source: 'luna', wins: 3, losses: 1 } as SavedBuild;
    const suggestion = composeSuggestion(context, inputs(index, { library: { build: saved, score: 1 } }));
    expect(suggestion.sources).toEqual({ runes: 'stats', spells: 'stats', items: 'library', skills: 'library' });
    expect(suggestion.plan.items).toEqual(plan.items);
    expect(suggestion).toMatchObject({ libraryId: 'b1', verified: true });
    expect(suggestion.samples.items).toBeUndefined();
  });

  it('takes every part from OP.GG when it answers, over the local statistics', () => {
    const index = new StatsIndex(games(12, () => ahri()));
    const opgg = {
      games: 52000, position: 'MIDDLE' as const,
      runes: { primaryStyleId: 8200, subStyleId: 8300, perks: [8229, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5011], games: 9000, wins: 4700 },
      spells: { ids: [4, 12], games: 30000, wins: 15500 },
      starting: { ids: [1056, 2003, 2003], games: 20000, wins: 10200 },
      core: { ids: [6655, 4645, 3089], games: 4000, wins: 2200 },
      boots: { ids: [3020], games: 25000, wins: 13000 },
      later: [{ ids: [3157], games: 900, wins: 500 }],
      skills: { start: ['Q', 'W', 'E'] as Array<'Q' | 'W' | 'E'>, max: ['Q', 'W', 'E'] as Array<'Q' | 'W' | 'E'>, games: 30000, wins: 15600 },
      summary: null, counters: { weak: [], strong: [] },
    };
    const suggestion = composeSuggestion(context, inputs(index, { opgg }));
    expect(suggestion.sources).toEqual({ runes: 'opgg', spells: 'opgg', items: 'opgg', skills: 'opgg' });
    expect(suggestion.plan.runes?.primary.map(ref => ref.name)).toEqual(['Cometa Arcano', 'Faixa de Fluxo de Mana', 'Transcendência', 'Chamuscar']);
    expect(suggestion.plan.spells?.map(ref => ref.name)).toEqual(['Flash', 'Teleporte']);
    expect(suggestion.plan.items?.map(block => [block.block, block.items.map(ref => ref.id)])).toEqual([
      ['Itens iniciais', [1056, 2003, 2003]], ['Core', [6655, 4645, 3089]], ['Botas', [3020]], ['Situacionais', [3157]],
    ]);
    expect(suggestion.plan.skills).toEqual({ start: ['Q', 'W', 'E'], max: ['Q', 'W', 'E'] });
    expect(suggestion.samples.items).toEqual({ games: 4000, wins: 2200 });
    expect(suggestion.alternatives.runes[0]).toMatchObject({ source: 'opgg', primaryStyleId: 8200 });
    expect(suggestion.alternatives.runes[1]).toMatchObject({ source: 'stats', primaryStyleId: 8100 }); // Local stats stay as an option.
    expect(suggestion.alternatives.core[0].items).toEqual([6655, 4645, 3089]);
    expect(suggestion.note).toContain('OP.GG: 52.000 partidas');
  });

  it('ranks the champion\'s augments in ARAM: Desordem', () => {
    const index = new StatsIndex(games(10, i => ahri({ au: i < 7 ? [10] : [20], w: i < 6 ? 1 : 0, pos: undefined, opp: undefined }), { q: 2400, mode: 'KIWI', m: 12 }));
    const suggestion = composeSuggestion({ ...context, group: 'mayhem', position: null, opponentId: null }, inputs(index));
    expect(suggestion.augments.map(augment => [augment.name, augment.sample.games, augment.tier])).toEqual([['Tudo por Você', 7, 'S+'], ['Arquimago', 3, 'D']]);
  });

  it('swaps a rune page or a core path for one of the alternatives', () => {
    const index = new StatsIndex(games(12, i => ahri(i < 3 ? { pu: [3089, 6655, 3157] } : {})));
    const names = new Names(data);
    const suggestion = { ...composeSuggestion(context, inputs(index)), applied: { runes: true, items: true } };
    const riot = { primaryStyleId: 8200, subStyleId: 8300, perks: [8229, 8224, 8233, 8237, 8345, 8347, 5008, 5008, 5011], sample: null, source: 'riot' as const };
    expect(withRunes(suggestion, riot, names)).toMatchObject({ sources: { runes: 'riot' }, applied: { runes: false, items: true } });
    const other = suggestion.alternatives.core.find(option => option.items[0] === 3089)!;
    const swapped = withCore(suggestion, other, names);
    expect(swapped.plan.items?.map(block => block.block)).toEqual(['Itens iniciais', 'Core', 'Botas', 'Situacionais']);
    expect(swapped.plan.items?.[1].items.map(item => item.id)).toEqual([3089, 6655, 3157]);
    expect(swapped.applied.items).toBe(false);
  });

  it('tells the assistant the numbers behind the build', () => {
    const index = new StatsIndex(games(12, () => ahri()));
    const text = describeSuggestion(composeSuggestion(context, inputs(index)));
    expect(text).toContain('[Build do Parça — Ahri em Ranqueada (MIDDLE), 12 partidas locais, 100% de vitória, patch 16.20]');
    expect(text).toContain('Runas — estatística local (12 jogos, 100%): Eletrocutar, Gosto de Sangue');
    expect(text).toContain('Itens — estatística local (12 jogos, 100%): Itens iniciais: Anel de Doran → Poção de Vida → Poção de Vida; Core: Eco de Luden → Ampulheta de Zhonya → Capuz da Morte de Rabadon');
    expect(text).toContain('não a troque');
  });
});

describe('champion select context', () => {
  it('guesses the enemy lanes from the statistics and finds my lane opponent', () => {
    const stored: StoredGame[] = [
      ...games(6, () => ahri({ c: 238, pos: 'MIDDLE' })),
      ...games(6, () => ahri({ c: 86, pos: 'TOP' })).map(game => ({ ...game, id: game.id + 100 })),
    ];
    const index = new StatsIndex(stored);
    expect([...guessLanes([238, 86], index, ['ranked', 'normal'])]).toEqual([[238, 'MIDDLE'], [86, 'TOP']]);
    const pick: ChampSelectInfo = {
      champion: 'Ahri', position: 'Meio', allies: [], enemies: ['Zed', 'Garen'], complete: false, sessionKey: '77', championId: 103, locked: true, positionKey: 'MIDDLE',
      theirTeam: [{ cellId: 5, championId: 238, champion: 'Zed', position: null, isMe: false, puuid: null, name: null, spells: null }, { cellId: 6, championId: 86, champion: 'Garen', position: null, isMe: false, puuid: null, name: null, spells: null }],
    };
    expect(contextFromPick(pick, { gameId: 77, queueId: 420, queueName: 'Ranqueada', mapId: 11, gameMode: 'CLASSIC' }, index, new Names(data))).toEqual({
      key: '77:103', championId: 103, champion: 'Ahri', group: 'ranked', position: 'MIDDLE', mapId: 11, opponentId: 238, opponent: 'Zed', enemyIds: [238, 86], enemies: ['Zed', 'Garen'],
    });
  });
});

describe('BuildLibrary', () => {
  let directory = '';
  afterEach(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });
  const input = (extra: Partial<SaveInput> = {}): SaveInput => ({
    championId: 103, champion: 'Ahri', group: 'ranked', position: 'MIDDLE', opponentId: 238, opponent: 'Zed', enemyIds: [238], enemies: ['Zed'],
    plan: { champion: 'Ahri', items: [{ block: 'Core', items: [{ name: 'Eco de Luden', id: 6655 }] }] }, source: 'luna', note: 'Zhonya cedo.', patch: '16.20', ...extra,
  });

  it('matches the same lane opponent on the Rift, and similar enemy teams elsewhere', () => {
    const build = { championId: 103, group: 'ranked' as const, position: 'MIDDLE' as const, opponentId: 238, enemyIds: [238] };
    expect(matchupScore(build, { ...build }, roles)).toBe(1);
    expect(matchupScore(build, { ...build, opponentId: 86 }, roles)).toBe(0.2);
    expect(matchupScore(build, { ...build, position: 'TOP' }, roles)).toBe(0);
    expect(matchupScore(build, { ...build, championId: 22 }, roles)).toBe(0);
    const aram = { championId: 103, group: 'mayhem' as const, position: null, opponentId: null, enemyIds: [238, 86, 51] };
    expect(matchupScore(aram, { ...aram }, roles)).toBeCloseTo(1);
    expect(matchupScore(aram, { ...aram, enemyIds: [238, 86, 22] }, roles)).toBeGreaterThan(0.75);
    expect(matchupScore(aram, { ...aram, enemyIds: [12] }, roles)).toBeLessThan(0.5);
    expect(enemyProfile([86, 12], roles)).toEqual([0, 1, 0, 0, 1, 2]);
  });

  it('saves, reuses, scores by results and survives a restart', async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'parca-library-'));
    const file = path.join(directory, 'library.json');
    let clock = 1000;
    const library = new BuildLibrary(file, () => clock);
    const saved = await library.save(input(), roles);
    clock = 2000;
    const again = await library.save(input({ note: 'Atualizada.' }), roles);
    expect(again.id).toBe(saved.id);
    expect((await library.list())).toHaveLength(1);
    const context = { championId: 103, group: 'ranked' as const, position: 'MIDDLE' as const, opponentId: 238, enemyIds: [238] };
    expect((await library.match(context, roles))?.build.id).toBe(saved.id);
    await library.recordOutcome(saved.id, false);
    await library.recordOutcome(saved.id, false);
    await library.recordOutcome(saved.id, false);
    expect(await library.match(context, roles)).toBeNull();
    await library.setFavorite(saved.id, true);
    const reloaded = new BuildLibrary(file);
    expect((await reloaded.list())[0]).toMatchObject({ id: saved.id, losses: 3, favorite: true, note: 'Atualizada.' });
    await reloaded.remove(saved.id);
    expect(await reloaded.list()).toEqual([]);
    await expect(reloaded.recordOutcome('nope', true)).rejects.toThrow('não encontrada');
  });
});
