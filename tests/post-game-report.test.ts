import { describe, expect, it } from 'vitest';
import { parseGame, parseTimeline } from '../src/main/lcu/match-history';
import { accolades, matchDetail } from '../src/main/post-game/report';
import { lcuGame, lcuTimeline, puuidOf, riftPlayers } from './fixtures/lcu';

function match() {
  const players = riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12], false);
  // I play Ahri (blue mid): no deaths, most of my team's damage.
  players[2] = { ...players[2], puuid: puuidOf('me'), deaths: 0, kills: 12, assists: 12, damage: 42000, extra: { largestMultiKill: 3, firstBloodKill: true } };
  return parseGame(lcuGame({ gameId: 900, duration: 1500, players }))!;
}

describe('post-game report', () => {
  it('puts my team first, gives one badge per player and lists my highlights', () => {
    const detail = matchDetail(match(), null, puuidOf('me'), null);
    expect(detail.teams.map(team => [team.teamId, team.win])).toEqual([[100, false], [200, true]]);
    expect(detail.me).toBe(3);
    const me = detail.teams[0].players.find(player => player.isMe)!;
    expect(me).toMatchObject({ championId: 103, kills: 12, deaths: 0, badge: 'Mais dano' });
    expect(detail.accolades.map(item => item.key)).toEqual(['untouchable', 'carry', 'participation', 'multikill', 'first-blood']);
    const badges = detail.teams.flatMap(team => team.players.map(player => player.badge)).filter(Boolean);
    expect(new Set(badges).size).toBe(badges.length);
    expect(detail.timeline).toBeNull();
  });

  it('charts gold and CS against my lane opponent, lists my deaths and the benchmark', () => {
    const timeline = parseTimeline(lcuTimeline({
      minutes: 16,
      gold: (participant, minute) => 500 + minute * (participant === 3 ? 450 : 400),
      events: [{ minute: 12, type: 'CHAMPION_KILL', killerId: 8, victimId: 3, assistingParticipantIds: [7], timestamp: 725_000 }],
    }));
    const curve = { minutes: [5, 10, 15, 20, 25, 30], cs: [30, 70, 100, null, null, null], gold: [2400, 4600, 6800, null, null, null] };
    const detail = matchDetail(match(), timeline, puuidOf('me'), curve);
    expect(detail.timeline?.gold[10]).toBe(5000);
    expect(detail.timeline?.opponentGold?.[10]).toBe(4500);
    expect(detail.timeline?.teamGoldDiff[10]).toBe(500);
    expect(detail.deaths).toEqual([{ time: 725, killer: 238, assists: [121] }]);
    expect(detail.benchmarks).toEqual([
      { key: 'cs', label: 'CS aos 10 min', value: 70, average: 70, mine: null },
      { key: 'gold', label: 'Ouro aos 10 min', value: 5000, average: 4600, mine: null },
      { key: 'cs', label: 'CS aos 15 min', value: 105, average: 100, mine: null },
      { key: 'gold', label: 'Ouro aos 15 min', value: 7250, average: 6800, mine: null },
    ]);
  });

  it('works for a match without me (another player\'s profile)', () => {
    const detail = matchDetail(match(), null, puuidOf('someone-else'), null);
    expect(detail.me).toBeNull();
    expect(detail.accolades).toEqual([]);
    expect(accolades(match(), match().participants[0]).every(item => item.title)).toBe(true);
  });
});
