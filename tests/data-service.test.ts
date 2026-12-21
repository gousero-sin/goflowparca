import { describe, expect, it } from 'vitest';
import type { BuildAdvisor } from '../src/main/builds/advisor';
import type { BuildLibrary } from '../src/main/builds/library';
import { championRecords, DataService, matchSummary } from '../src/main/data-service';
import type { GameData, GameDataFile } from '../src/main/data/game-data';
import { parseGame, parseTimeline, type MatchHistory } from '../src/main/lcu/match-history';
import type { Players } from '../src/main/lcu/players';
import type { StoredGame, StoredPlayer } from '../src/main/stats/records';
import type { StatsStore } from '../src/main/stats/store';
import { lcuGame, lcuTimeline, puuidOf, riftPlayers } from './fixtures/lcu';
import type { OpggBuild, OpggMetaEntry } from '../src/main/builds/opgg';
import type { ChampSelectInfo, GameInfo, Position, Tier } from '../src/shared/contracts';

const data = {
  patch: '16.20',
  champions: [{ id: 103, name: 'Ahri', alias: 'Ahri', roles: ['mage'] }, { id: 238, name: 'Zed', alias: 'Zed', roles: ['assassin'] }, { id: 22, name: 'Ashe', alias: 'Ashe', roles: ['marksman'] }],
  items: [], perks: [], styles: [], spells: [],
  augments: [{ id: 10, name: 'Tudo por Você', icon: '/lol-game-data/assets/a.png', rarity: 'kGold', nameId: 'ARAM_A' }],
} as GameDataFile;

const player = (extra: Partial<StoredPlayer>): StoredPlayer => ({ c: 103, t: 100, w: 1, k: 5, d: 2, a: 5, cs: 200, g: 12000, dmg: 20000, lvl: 16, it: [], sp: [4, 14], ...extra });
const stored: StoredGame[] = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1, q: 2400, mode: 'KIWI', m: 12, v: '16.20', at: 0, dur: 1200,
  p: [player({ w: index < 9 ? 1 : 0, au: [10], me: index < 4 ? 1 : undefined, f: { cs: [30, 60], g: [2000, 4000] } }), player({ c: 238, t: 200, w: index < 9 ? 0 : 1 }), player({ c: 22, t: 100, w: index < 9 ? 1 : 0 })],
}));

type Extra = Partial<ConstructorParameters<typeof DataService>[0]>;
function service(extra: Extra = {}) {
  const store = { dataVersion: () => 1, all: () => stored.values(), count: () => stored.length } as unknown as StatsStore;
  const gameData = { load: async () => data, current: () => data, index: async () => ({ patch: '16.20' }), champion: async () => null, championRoles: () => [] } as unknown as GameData;
  const me = { puuid: puuidOf('me'), name: 'Gousero', tag: 'BR1', level: 725, iconId: 29 };
  const players = {
    me: async () => me,
    byPuuid: async () => null,
    byRiotId: async (riotId: string) => (riotId === 'Sombra#BR1' ? { puuid: puuidOf('zed'), name: 'Sombra', tag: 'BR1', level: 100, iconId: 1 } : null),
    ranks: async () => [{ queue: 'solo', tier: 'GOLD', division: 'II', lp: 40, wins: 30, losses: 20 }],
  } as unknown as Players;
  const myGames = [1, 2, 3].map(gameId => parseGame(lcuGame({ gameId, queueId: 2400, mode: 'KIWI', mapId: 12, duration: 1200, createdAt: gameId * 1000, players: [{ championId: gameId === 3 ? 22 : 103, puuid: puuidOf('me'), win: gameId !== 2, kills: 6, deaths: 3, assists: 9, cs: 60 }] }))!);
  const full = parseGame(lcuGame({ gameId: 50, players: riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]).map((item, index) => (index === 2 ? { ...item, puuid: puuidOf('me') } : item)) }))!;
  const history = {
    mine: async () => myGames,
    list: async () => myGames.slice(0, 1),
    game: async (gameId: number) => (gameId === 50 ? full : null),
    timeline: async () => parseTimeline(lcuTimeline({ minutes: 12 })),
  } as unknown as MatchHistory;
  const library = { list: async () => [] } as unknown as BuildLibrary;
  const advisor = { forChampion: async () => null } as unknown as BuildAdvisor;
  return new DataService({ store, data: gameData, players, history, library, advisor, queueName: id => (id === 2400 ? 'ARAM: Desordem' : null), ...extra });
}

const metaEntry = (championId: number, position: Position, tier: Tier, games: number, wins: number): OpggMetaEntry => ({ championId, position, tier, rank: 1, games, wins, pickRate: 0.05, banRate: 0.02, roleRate: 0.9 });
const noBuild = { games: null, position: null, runes: null, spells: null, starting: null, core: null, boots: null, later: [], skills: null, summary: null, counters: { weak: [], strong: [] } };
function opggFake(meta: OpggMetaEntry[], builds: Record<number, Partial<OpggBuild>> = {}) {
  const asked: string[] = [];
  const opgg = {
    laneMeta: async () => meta,
    aramTiers: async () => [{ championId: 22, tier: 'S+' as const, rank: 1, games: 9000, winRate: 0.55, pickRate: 0.1, banRate: null }, { championId: 103, tier: 'A' as const, rank: 40, games: 8000, winRate: 0.5, pickRate: 0.1, banRate: null }],
    build: async (alias: string) => { asked.push(alias); const id = data.champions.find(champion => champion.alias === alias)?.id ?? 0; return builds[id] ? { ...noBuild, ...builds[id] } as OpggBuild : null; },
  };
  return { opgg, asked };
}
const riftPick = (extra: Partial<ChampSelectInfo> = {}): ChampSelectInfo => ({
  champion: null, position: 'Meio', allies: [], enemies: ['Zed'], complete: false, sessionKey: 's1', championId: null, locked: false, positionKey: 'MIDDLE',
  myTeam: [{ cellId: 0, championId: null, champion: null, position: 'MIDDLE', isMe: true, puuid: null, name: null, spells: null }],
  theirTeam: [{ cellId: 5, championId: 238, champion: 'Zed', position: 'MIDDLE', isMe: false, puuid: null, name: null, spells: null }],
  bans: [], ...extra,
});
const ranked: GameInfo = { gameId: 9, queueId: 420, queueName: 'Ranqueada Solo/Duo', mapId: 11, gameMode: 'CLASSIC' };

describe('DataService', () => {
  it('builds my profile from the client: rank, recent matches, champions and summary', async () => {
    const profile = await service().profile();
    expect(profile).toMatchObject({ name: 'Gousero', tag: 'BR1', isMe: true, ranks: [{ tier: 'GOLD' }], summary: { games: 3, wins: 2, kills: 18, deaths: 9, assists: 27 } });
    expect(profile.matches.map(match => [match.gameId, match.queueName, match.win])).toEqual([[3, 'ARAM: Desordem', true], [2, 'ARAM: Desordem', false], [1, 'ARAM: Desordem', true]]);
    expect(profile.champions.map(record => [record.championId, record.sample.games])).toEqual([[103, 2], [22, 1]]);
    expect(profile.summary.csPerMin).toBeCloseTo(3);
  });

  it('finds another player by Riot ID, and says so when it cannot', async () => {
    expect((await service().profile({ riotId: 'Sombra#BR1' })).isMe).toBe(false);
    await expect(service().profile({ riotId: 'Ninguém#BR1' })).rejects.toThrow('Não encontrei');
  });

  it('opens a match with my point of view and its queue name', async () => {
    const detail = await service().match(50);
    expect(detail.me).toBe(3);
    expect(detail.teams[0].teamId).toBe(100);
    expect(detail.timeline?.minutes).toHaveLength(13);
    await expect(service().match(-1)).rejects.toThrow('inválida');
    await expect(service().match(51)).rejects.toThrow('não encontrada');
  });

  it('ranks champions and augments of a mode from the local statistics', async () => {
    const data = service();
    const tiers = await data.tierList('mayhem', null);
    expect(tiers).toMatchObject({ group: 'mayhem', games: 12, patch: '16.20', source: 'local' });
    expect(tiers.entries.map(entry => entry.championId)).toEqual([103, 22, 238]);
    const champions = await data.champions('mayhem');
    expect(champions.find(champion => champion.id === 103)).toMatchObject({ sample: { games: 12, wins: 9 }, tier: 'S+' });
    expect(await data.augments('mayhem')).toMatchObject([{ id: 10, name: 'Tudo por Você', sample: { games: 12, wins: 9 } }]);
    expect(await data.augments('ranked')).toEqual([]);
  });

  it('gathers what rates the augment cards: local games, the champion\'s and OP.GG\'s tiers', async () => {
    const asked: number[] = [];
    const { opgg } = opggFake([]);
    const data = service({ opgg: { ...opgg, aramAugments: async id => { asked.push(id); return new Map([[10, 4]]); } } });
    const evidence = await data.augmentEvidence(103);
    expect(evidence).toMatchObject({ players: 12, championPlayers: 12, baseline: 0.75 });
    expect(evidence.all.get(10)).toEqual({ games: 12, wins: 9 });
    expect(evidence.champion.get(10)).toEqual({ games: 12, wins: 9 });
    expect(evidence.opgg?.get(10)).toBe(4);
    // Another champion, or none known yet: everyone's games only.
    expect((await data.augmentEvidence(22)).championPlayers).toBe(0);
    expect(await service().augmentEvidence(null)).toMatchObject({ players: 12, championPlayers: 0, opgg: null });
    expect(asked).toEqual([103, 22]);
    const catalog = await data.augmentCatalog();
    expect(catalog?.match('tudo por voce')?.id).toBe(10);
  });

  it('searches champions by name and players by Riot ID', async () => {
    expect(await service().search('ah')).toEqual({ champions: [{ id: 103, name: 'Ahri' }], player: null });
    expect((await service().search('Sombra#BR1')).player).toEqual({ puuid: puuidOf('zed'), name: 'Sombra', tag: 'BR1' });
    expect(await service().search('   ')).toEqual({ champions: [], player: null });
  });

  it('gives the in-game coach the champion\'s curve and mine', async () => {
    const benchmarks = await service().benchmarks('Ahri', 'mayhem', null);
    expect(benchmarks.all?.cs.slice(0, 2)).toEqual([30, 60]);
    expect(benchmarks.mine?.cs.slice(0, 2)).toEqual([30, 60]);
    expect(await service().benchmarks('Ninguém', 'mayhem', null)).toEqual({ all: null, mine: null });
  });

  it('takes the tier lists from OP.GG: every lane on the Rift, ARAM\'s for ARAM: Desordem, local for Arena', async () => {
    const { opgg } = opggFake([metaEntry(22, 'BOTTOM', 'S', 1000, 520), metaEntry(103, 'MIDDLE', 'S+', 2000, 1060), metaEntry(103, 'TOP', 'C', 50, 22)]);
    const data = service({ opgg });
    const rift = await data.tierList('ranked', null);
    expect(rift).toMatchObject({ source: 'opgg', note: null });
    expect(rift.entries.map(entry => [entry.championId, entry.position, entry.tier])).toEqual([[103, 'MIDDLE', 'S+'], [22, 'BOTTOM', 'S'], [103, 'TOP', 'C']]);
    expect((await data.tierList('normal', 'MIDDLE')).entries.map(entry => entry.championId)).toEqual([103]);
    const mayhem = await data.tierList('mayhem', 'TOP');
    expect(mayhem).toMatchObject({ source: 'opgg', position: null });
    expect(mayhem.note).toContain('ARAM');
    expect(mayhem.entries.map(entry => [entry.championId, entry.tier, entry.sample.games])).toEqual([[22, 'S+', 9000], [103, 'A', 8000]]);
    expect((await data.tierList('arena', null)).source).toBe('local');
    const champions = await data.champions('ranked');
    expect(champions.find(champion => champion.id === 103)).toMatchObject({ tier: 'S+', positions: ['MIDDLE', 'TOP'], sample: { games: 2050, wins: 1082 } });
  });

  it('falls back to the local tier list when OP.GG does not answer', async () => {
    const data = service({ opgg: { laneMeta: async () => [], aramTiers: async () => [], build: async () => null } });
    expect(await data.tierList('mayhem', null)).toMatchObject({ source: 'local', games: 12 });
  });

  it('shows OP.GG\'s tier, rates and counters on the champion page', async () => {
    const { opgg } = opggFake([metaEntry(103, 'MIDDLE', 'S+', 2000, 1060)], {
      103: { summary: { tier: 'S', rank: 3, games: 97957, winRate: 0.51, pickRate: 0.1, banRate: 0.05 }, counters: { weak: [{ championId: 238, games: 900, wins: 400 }], strong: [{ championId: 22, games: 300, wins: 180 }] } },
    });
    const detail = await service({ opgg }).champion(103, 'ranked', null);
    expect(detail).toMatchObject({ source: 'opgg', tier: 'S', pickRate: 0.1, sample: { games: 97957, wins: 49958 }, positions: [{ position: 'MIDDLE', games: 2000 }] });
    expect(detail.counters).toEqual([{ championId: 238, sample: { games: 900, wins: 400 } }, { championId: 22, sample: { games: 300, wins: 180 } }]);
  });

  it('suggests picks for my lane: OP.GG\'s strongest, what beats my lane opponent, never what is taken or not mine', async () => {
    // In Zed's counters, Ashe beats him: Zed won 40 of 100.
    const { opgg, asked } = opggFake([metaEntry(103, 'MIDDLE', 'S', 5000, 2600), metaEntry(22, 'MIDDLE', 'B', 800, 400), metaEntry(238, 'MIDDLE', 'S+', 9000, 4700)], {
      238: { counters: { weak: [{ championId: 22, games: 100, wins: 40 }], strong: [] } },
    });
    const data = service({ opgg, pickable: async () => [103, 22, 238] });
    const picks = await data.picks(riftPick(), ranked);
    expect(asked).toEqual(['Zed']);
    expect(picks).toMatchObject({ position: 'MIDDLE', opponentId: 238, source: 'opgg', note: null });
    // A counter of my opponent beats a stronger generic pick; Zed himself is the enemy's.
    expect(picks!.picks.map(item => item.championId)).toEqual([22, 103]);
    expect(picks!.picks[0].reasons).toEqual(['Tier B no Meio (OP.GG, 50%)', 'Bom contra Zed: 60% em 100 jogos']);
    expect((await data.picks(riftPick({ bans: [103] }), ranked))!.picks.map(item => item.championId)).toEqual([22]);
    expect((await service({ opgg, pickable: async () => [22] }).picks(riftPick(), ranked))!.picks.map(item => item.championId)).toEqual([22]);
    expect(await data.picks(riftPick(), { ...ranked, queueId: 2400, gameMode: 'KIWI', mapId: 12 })).toBeNull();
  });

  it('turns history entries into match lines and champion records', () => {
    const game = parseGame(lcuGame({ gameId: 9, players: [{ championId: 103, puuid: puuidOf('me') }] }))!;
    expect(matchSummary(game, puuidOf('me'))).toMatchObject({ gameId: 9, championId: 103, group: 'ranked' });
    expect(championRecords([])).toEqual([]);
  });
});
