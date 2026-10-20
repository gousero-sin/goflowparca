import { describe, expect, it } from 'vitest';
import { parseGame, type ParsedGame } from '../src/main/lcu/match-history';
import { StatsCollector, type CollectorLimits } from '../src/main/stats/collector';
import type { StoredGame } from '../src/main/stats/records';
import { lcuGame, puuidOf, riftPlayers } from './fixtures/lcu';

const now0 = Date.UTC(2026, 9, 19, 12);
/** A match of ten players; in mine, the first player is me. */
const ten = (gameId: number, queueId: number, mine: boolean) => parseGame(lcuGame({ gameId, queueId, mode: queueId === 2400 ? 'KIWI' : 'ARAM', mapId: 12, createdAt: now0 - 86_400_000, players: riftPlayers([1, 2, 3, 4, 5], [6, 7, 8, 9, 10]).map((player, index) => ({ ...player, puuid: mine && index === 0 ? puuidOf('me') : puuidOf(`g${gameId}-p${index}`) })) }))!;
const summary = (game: ParsedGame, puuid: string): ParsedGame => ({ ...game, participants: game.participants.filter(player => player.puuid === puuid) });

function fixture(options: { enabled?: boolean; phase?: string; limits?: Partial<CollectorLimits> } = {}) {
  let clock = now0;
  let phase = options.phase ?? 'None';
  let enabled = options.enabled ?? true;
  const requests: string[] = [];
  const stored = new Map<number, StoredGame>();
  const games = new Map([101, 102, 103, 201, 202, 203].map(id => [id, ten(id, id === 203 ? 450 : 2400, id < 200)]));
  const collector = new StatsCollector({
    history: {
      mine: async () => { requests.push('mine'); return [summary(games.get(101)!, puuidOf('me')), summary(games.get(102)!, puuidOf('me'))]; },
      list: async puuid => { requests.push(`list:${puuid.slice(0, 8)}`); return puuid === puuidOf('g101-p1') ? [201, 202, 203].map(id => summary(games.get(id)!, puuidOf(`g${id}-p1`))) : []; },
      game: async id => { requests.push(`game:${id}`); return games.get(id) ?? null; },
      timeline: async id => { requests.push(`timeline:${id}`); return null; },
    },
    store: { has: id => stored.has(id), get: id => stored.get(id) ?? null, put: async game => { stored.set(game.id, game); } },
    myPuuid: async () => puuidOf('me'),
    phase: () => phase,
    patch: () => '16.20',
    enabled: () => enabled,
    now: () => clock,
  }, { spacing: 1000, perHour: 100, perDay: 1000, maxAgeDays: 30, rest: 600_000, ...options.limits });
  const run = async (ticks: number) => { for (let index = 0; index < ticks; index++) { clock += 1000; await collector.tick(); } };
  return { collector, requests, stored, run, setPhase: (value: string) => { phase = value; }, setEnabled: (value: boolean) => { enabled = value; }, advance: (ms: number) => { clock += ms; } };
}

describe('StatsCollector', () => {
  it('starts from my matches, records them as mine, then walks to the players met there', async () => {
    const { requests, stored, run } = fixture();
    await run(30);
    expect(requests.slice(0, 5)).toEqual(['mine', 'game:101', 'timeline:101', 'game:102', 'timeline:102']);
    expect(stored.get(101)!.p.filter(player => player.me)).toHaveLength(1);
    // The players of my ARAM: Desordem match come first; the ARAM match of another queue family is kept too.
    expect(requests).toContain(`list:${puuidOf('g101-p1').slice(0, 8)}`);
    expect([...stored.keys()].sort()).toEqual([101, 102, 201, 202, 203]);
    expect(stored.get(201)!.p.some(player => player.me)).toBe(false);
  });

  it('waits during champion select and matches, and spaces its requests', async () => {
    const { requests, collector, run, setPhase } = fixture({ phase: 'ChampSelect' });
    await run(5);
    expect(requests).toEqual([]);
    expect(collector.status()).toMatchObject({ collecting: false, paused: 'seleção de campeões' });
    setPhase('InProgress');
    await run(2);
    expect(collector.status().paused).toBe('partida em andamento');
    setPhase('Lobby');
    await collector.tick();
    await collector.tick();
    expect(requests).toHaveLength(1);
  });

  it('records only my matches when collecting is off', async () => {
    const { requests, stored, run, collector } = fixture({ enabled: false });
    await run(20);
    expect([...stored.keys()].sort()).toEqual([101, 102]);
    expect(requests.some(request => request.startsWith('list:'))).toBe(false);
    expect(collector.status().paused).toBe('desligado');
  });

  it('stops at the hourly budget, but my matches still go in', async () => {
    const { requests, run, collector, stored } = fixture({ limits: { perHour: 3 } });
    await run(10);
    // My two matches (and the list of them) are not held back by the budget; the walk is.
    expect(requests).toEqual(['mine', 'game:101', 'timeline:101', 'game:102', 'timeline:102']);
    expect(collector.status().paused).toBe('limite por hora');
    collector.ownMatch(103);
    await run(3);
    expect(requests.slice(5)).toEqual(['game:103', 'timeline:103']);
    expect(stored.get(103)!.p.some(player => player.me)).toBe(true);
  });

  it('rests once there is nobody new to visit, instead of asking again every few seconds', async () => {
    const { requests, run, advance } = fixture();
    await run(80);
    const count = requests.length;
    await run(20);
    expect(requests).toHaveLength(count);
    advance(700_000);
    await run(1);
    expect(requests.at(-1)).toBe('mine');
  });
});
