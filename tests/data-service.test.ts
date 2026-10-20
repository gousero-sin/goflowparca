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

function service() {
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
  return new DataService({ store, data: gameData, players, history, library, advisor, queueName: id => (id === 2400 ? 'ARAM: Desordem' : null) });
}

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
    const tiers = data.tierList('mayhem', null);
    expect(tiers).toMatchObject({ group: 'mayhem', games: 12, patch: '16.20' });
    expect(tiers.entries.map(entry => entry.championId)).toEqual([103, 22, 238]);
    const champions = await data.champions('mayhem');
    expect(champions.find(champion => champion.id === 103)).toMatchObject({ sample: { games: 12, wins: 9 }, tier: 'S+' });
    expect(await data.augments('mayhem')).toMatchObject([{ id: 10, name: 'Tudo por Você', sample: { games: 12, wins: 9 } }]);
    expect(await data.augments('ranked')).toEqual([]);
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

  it('turns history entries into match lines and champion records', () => {
    const game = parseGame(lcuGame({ gameId: 9, players: [{ championId: 103, puuid: puuidOf('me') }] }))!;
    expect(matchSummary(game, puuidOf('me'))).toMatchObject({ gameId: 9, championId: 103, group: 'ranked' });
    expect(championRecords([])).toEqual([]);
  });
});
