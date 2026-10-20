import { describe, expect, it } from 'vitest';
import { benchmarkText, LiveCoach, type ItemBook } from '../src/main/live/live-coach';
import type { LiveGame, LivePlayer } from '../src/main/live/live-game';
import { scoutingText } from '../src/main/live/live-session';
import { benchmarkLines, itemValue, laneOpponent, liveView } from '../src/main/live/live-view';
import { objectiveReminders, objectiveTimers } from '../src/main/live/objectives';
import { gameflowSlots, scoutPlayer, scoutReport } from '../src/main/live/scouting';
import { parseGame } from '../src/main/lcu/match-history';
import { lcuGame, puuidOf } from './fixtures/lcu';

const book: ItemBook = new Map([[6655, { name: 'Eco de Luden', price: 2750, from: [] }], [3157, { name: 'Ampulheta de Zhonya', price: 3250, from: [] }], [1056, { name: 'Anel de Doran', price: 400, from: [] }]]);
const player = (champion: string, team: string, extra: Partial<LivePlayer> = {}): LivePlayer => ({
  name: `${champion}#BR1`, champion, team, level: 9, dead: false, items: [], kills: 1, deaths: 2, assists: 3, cs: 80, vision: 12, position: null, ...extra,
});
const game = (extra: Partial<LiveGame> = {}): LiveGame => ({
  time: 600, mode: 'CLASSIC', map: 11,
  me: { ...player('Ahri', 'ORDER', { name: 'Gousero#BR1', position: 'MIDDLE', items: [{ id: 6655, name: 'Eco de Luden' }], kills: 4, assists: 2 }), gold: 700, abilities: { Q: 3, W: 1, E: 1, R: 1 } },
  allies: [player('Lux', 'ORDER', { kills: 2 }), player('Garen', 'ORDER', { kills: 4, position: 'TOP' })],
  enemies: [player('Zed', 'CHAOS', { position: 'MIDDLE', items: [{ id: 1056, name: 'Anel de Doran' }] }), player('Darius', 'CHAOS', { items: [{ id: 3157, name: 'Ampulheta de Zhonya' }] })],
  events: [],
  ...extra,
});
const event = (id: number, name: string, time: number, extra: Partial<LiveGame['events'][number]> = {}) => ({ id, name, time, killer: null, victim: null, dragonType: null, inhibitor: null, ...extra });

describe('objective timers', () => {
  it('shows the first dragon, then what the events announce, Elder after a soul, and inhibitors', () => {
    expect(objectiveTimers(game({ time: 120 }))).toEqual([{ key: 'dragon', label: 'Dragão', at: 300, fromEvent: false }]);
    const dragons = [1, 2, 3, 4].map(n => event(n, 'DragonKill', 300 * n, { killer: 'Lux', dragonType: 'Fire' }));
    const timers = objectiveTimers(game({ time: 1300, events: [...dragons, event(9, 'BaronKill', 1250, { killer: 'Zed' }), event(10, 'InhibKilled', 1280, { inhibitor: 'Barracks_T2_L1' })] }));
    expect(timers).toEqual([
      { key: 'inhib-Barracks_T2_L1', label: 'Inibidor topo inimigo', at: 1580, fromEvent: true },
      { key: 'dragon', label: 'Dragão Ancião', at: 1560, fromEvent: true },
      { key: 'baron', label: 'Barão', at: 1610, fromEvent: true },
    ].sort((a, b) => a.at - b.at));
    const respawned = objectiveTimers(game({ time: 1300, events: [event(10, 'InhibKilled', 1280, { inhibitor: 'Barracks_T1_C1' }), event(11, 'InhibRespawned', 1290, { inhibitor: 'Barracks_T1_C1' })] }));
    expect(respawned.some(timer => timer.key.startsWith('inhib'))).toBe(false);
    expect(objectiveTimers(game({ map: 12 }))).toEqual([]);
  });

  it('reminds each respawn once, a minute before', () => {
    const reminded = new Set<string>();
    const events = [event(1, 'InhibKilled', 600, { inhibitor: 'Barracks_T1_R1' })];
    expect(objectiveReminders(game({ time: 830, events }), reminded)).toEqual([]);
    expect(objectiveReminders(game({ time: 845, events }), reminded)).toEqual(['Inibidor inferior aliado renasce em 1 min — prepare a visão e a rota.']);
    expect(objectiveReminders(game({ time: 850, events }), reminded)).toEqual([]);
  });
});

describe('live view', () => {
  it('sums item values, finds my lane opponent and reads the benchmark', () => {
    const current = game();
    expect(itemValue(current.me, book)).toBe(2750);
    expect(laneOpponent(current)?.champion).toBe('Zed');
    const curve = { minutes: [5, 10, 15, 20, 25, 30], cs: [35, 75, 120, null, null, null], gold: [2000, 3800, 5600, null, null, null] };
    const lines = benchmarkLines(current, book, { all: curve, mine: { ...curve, cs: [30, 70, 110, null, null, null] } });
    expect(lines.find(line => line.key === 'cs')).toEqual({ key: 'cs', label: 'CS', value: 80, average: 75, mine: 70 });
    expect(lines.find(line => line.key === 'gold')).toMatchObject({ value: 3450, average: 3800 });
    expect(lines.find(line => line.key === 'kp')?.value).toBe(60);
    const view = liveView(current, null, book, { all: null, mine: null });
    expect(view.itemDiff).toEqual({ team: 2750, enemy: 3650, opponent: 'Zed', mine: 2750, theirs: 400 });
    expect(view.myTeam[0]).toMatchObject({ champion: 'Ahri', isMe: true, items: [6655], itemValue: 2750 });
    expect(view.nextItem).toBeNull();
  });

  it('compares CS at 10 minutes once, when there is an average', () => {
    const lines = [{ key: 'cs' as const, label: 'CS', value: 62, average: 81, mine: null }, { key: 'gold' as const, label: 'Ouro', value: 3500, average: 3900, mine: null }];
    expect(benchmarkText(10, lines)).toBe('10 min: 62 CS, 19 abaixo da média local (81) · ouro -400 — priorize o farm nas próximas waves.');
    expect(benchmarkText(10, [{ ...lines[0], average: null }])).toBeNull();
    const coach = new LiveCoach();
    coach.update(game({ time: 590 }), null, { objectives: false, benchmarks: lines });
    expect(coach.update(game({ time: 602 }), null, { objectives: false, benchmarks: lines }).tips.map(tip => tip.kind)).toEqual(['benchmark']);
    expect(coach.update(game({ time: 604 }), null, { objectives: false, benchmarks: lines }).tips).toEqual([]);
  });
});

describe('scouting', () => {
  it('reads both teams of the match, me included, from the gameflow session', () => {
    const slots = gameflowSlots({ gameData: {
      teamOne: [{ puuid: puuidOf('enemy'), championId: 238, gameName: 'Sombra', tagLine: 'BR1' }],
      teamTwo: [{ puuid: puuidOf('me'), championId: 103, summonerName: 'Gousero' }, { puuid: 'bad id', championId: 22 }],
    } }, puuidOf('me'));
    expect(slots).toEqual([
      { puuid: puuidOf('enemy'), championId: 238, team: 'enemy', isMe: false, name: 'Sombra#BR1' },
      { puuid: puuidOf('me'), championId: 103, team: 'ally', isMe: true, name: 'Gousero' },
      { puuid: null, championId: 22, team: 'ally', isMe: false, name: null },
    ]);
  });

  it('sums up a player\'s rank and recent form with the champion', async () => {
    const history = [1, 2, 3, 4].map(gameId => parseGame(lcuGame({ gameId, players: [{ championId: gameId < 4 ? 238 : 1, puuid: puuidOf('enemy'), win: gameId !== 2, kills: 10, deaths: 2, assists: 4 }] }))!);
    const deps = { ranks: async () => [{ queue: 'solo' as const, tier: 'GOLD', division: 'II', lp: 40, wins: 30, losses: 20 }], history: async () => history };
    const scout = await scoutPlayer({ puuid: puuidOf('enemy'), championId: 238, team: 'enemy', isMe: false, name: 'Sombra#BR1' }, deps);
    expect(scout).toEqual({ team: 'enemy', isMe: false, name: 'Sombra#BR1', championId: 238, rank: { queue: 'solo', tier: 'GOLD', division: 'II', lp: 40, wins: 30, losses: 20 }, champion: { games: 3, wins: 2, kda: 7 }, recent: { games: 4, wins: 3 } });
    const report = await scoutReport('m1', [{ puuid: null, championId: 1, team: 'ally', isMe: true, name: null }, { puuid: puuidOf('enemy'), championId: 238, team: 'enemy', isMe: false, name: null }], deps, 5);
    expect(report).toMatchObject({ key: 'm1', at: 5, players: [{ isMe: true, rank: null }, { championId: 238, champion: { games: 3 } }] });
    expect(scoutingText({ key: 'x', at: 0, players: [{ ...scout, champion: { games: 6, wins: 5, kda: 4 } }] }, id => (id === 238 ? 'Zed' : null))).toBe('Zed vem forte: 5V 1D com o campeão.');
  });
});
