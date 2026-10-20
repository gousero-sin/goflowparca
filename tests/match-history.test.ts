import { describe, expect, it } from 'vitest';
import { lanesOf, MatchHistory, parseGame, parseMatchList, parseTimeline, skillOrder } from '../src/main/lcu/match-history';
import { toRecord } from '../src/main/stats/records';
import { lcuGame, lcuTimeline, puuidOf, riftPlayers } from './fixtures/lcu';

describe('parseGame', () => {
  it('reads players, builds, runes and lanes of a Summoner\'s Rift match', () => {
    const raw = lcuGame({ gameId: 10, players: riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]), bans: [157, 555] });
    raw.participants[2].stats = { ...raw.participants[2].stats, item0: 6655, item1: 3020, item2: 3157, perk0: 8112, perk1: 8139, perk2: 8138, perk3: 8106, perk4: 8226, perk5: 8210, perkPrimaryStyle: 8100, perkSubStyle: 8200, statPerk0: 5008, statPerk1: 5008, statPerk2: 5011 };
    const game = parseGame(raw)!;
    expect(game).toMatchObject({ gameId: 10, queueId: 420, mapId: 11, mode: 'CLASSIC', patch: '16.20', remake: false, bans: [157, 555] });
    expect(game.participants).toHaveLength(10);
    const ahri = game.participants.find(player => player.championId === 103)!;
    expect(ahri).toMatchObject({
      puuid: puuidOf('p3'), name: 'Jogador3', tag: 'BR1', win: true, position: 'MIDDLE',
      items: [6655, 3020, 3157], trinket: 3340, spells: [4, 14],
      primaryStyle: 8100, subStyle: 8200, perks: [8112, 8139, 8138, 8106, 8226, 8210], shards: [5008, 5008, 5011],
    });
    expect(game.participants.map(player => player.position)).toEqual(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', 'TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']);
    expect(game.teams).toEqual([{ teamId: 100, win: true }, { teamId: 200, win: false }]);
  });

  it('tells the bottom pair apart by minions, and leaves two players on one lane open', () => {
    const players = riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]);
    players[3] = { ...players[3], role: 'DUO', cs: 40 };
    players[4] = { ...players[4], role: 'DUO', cs: 210 };
    players[6] = { ...players[6], lane: 'MIDDLE', role: 'SOLO' }; // Two mid players on red, nobody with Smite.
    const game = parseGame(lcuGame({ gameId: 11, players }))!;
    expect(game.participants.slice(3, 5).map(player => [player.championId, player.position])).toEqual([[22, 'UTILITY'], [412, 'BOTTOM']]);
    expect(game.participants.slice(5).map(player => player.position)).toEqual(['TOP', null, null, 'BOTTOM', 'UTILITY']);
  });

  it('reads the loose lane fields of the real client', () => {
    // As a live ranked game came: two "JUNGLE" players (only one with Smite) and roles CARRY/SUPPORT.
    const players = riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]);
    players[0] = { ...players[0], lane: 'JUNGLE', role: 'NONE', cs: 292 };
    players[1] = { ...players[1], lane: 'JUNGLE', role: 'NONE', spells: [4, 11] };
    players[2] = { ...players[2], lane: 'TOP', role: 'SOLO' };
    players[3] = { ...players[3], role: 'CARRY' };
    players[4] = { ...players[4], role: 'SUPPORT' };
    const game = parseGame(lcuGame({ gameId: 15, players }))!;
    expect(game.participants.slice(0, 5).map(player => player.position)).toEqual(['MIDDLE', 'JUNGLE', 'TOP', 'BOTTOM', 'UTILITY']);
  });

  it('gives no lanes outside Summoner\'s Rift', () => {
    const game = parseGame(lcuGame({ gameId: 16, queueId: 450, mapId: 12, mode: 'ARAM', players: riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]) }))!;
    expect(game.participants.every(player => player.position === null)).toBe(true);
  });

  it('keeps ARAM: Desordem augments, flags remakes and rejects junk', () => {
    const players = Array.from({ length: 10 }, (_, index) => ({ championId: 100 + index, augments: index === 0 ? [1205, 1310, 1402] : [] }));
    const game = parseGame(lcuGame({ gameId: 12, queueId: 2400, mapId: 12, mode: 'KIWI', players }))!;
    expect(game.participants[0].augments).toEqual([1205, 1310, 1402]);
    expect(game.participants.every(player => player.position === null)).toBe(true);
    expect(parseGame(lcuGame({ gameId: 13, duration: 200, players }))!.remake).toBe(true);
    expect(parseGame(lcuGame({ gameId: 14, players: [{ championId: 1, earlySurrender: true }, { championId: 2 }] }))!.remake).toBe(true);
    expect(parseGame({})).toBeNull();
    expect(parseGame({ gameId: 'x', participants: [] })).toBeNull();
  });

  it('reads a match list (one player per entry)', () => {
    const list = { games: { games: [lcuGame({ gameId: 1, players: [{ championId: 103 }] }), { nope: true }, lcuGame({ gameId: 2, queueId: 450, mode: 'ARAM', mapId: 12, players: [{ championId: 22 }] })] } };
    expect(parseMatchList(list).map(game => [game.gameId, game.participants.length])).toEqual([[1, 1], [2, 1]]);
    expect(parseMatchList(null)).toEqual([]);
  });
});

describe('parseTimeline', () => {
  it('reads skills, purchases (with undo), gold, CS and kills', () => {
    const timeline = parseTimeline(lcuTimeline({
      minutes: 3,
      events: [
        { minute: 0, type: 'ITEM_PURCHASED', participantId: 1, itemId: 1056, timestamp: 5_000 },
        { minute: 0, type: 'ITEM_PURCHASED', participantId: 1, itemId: 2003, timestamp: 6_000 },
        { minute: 1, type: 'SKILL_LEVEL_UP', participantId: 1, skillSlot: 1, levelUpType: 'NORMAL', timestamp: 70_000 },
        { minute: 2, type: 'SKILL_LEVEL_UP', participantId: 1, skillSlot: 3, levelUpType: 'NORMAL', timestamp: 130_000 },
        { minute: 2, type: 'SKILL_LEVEL_UP', participantId: 1, skillSlot: 1, levelUpType: 'EVOLVE', timestamp: 131_000 },
        { minute: 2, type: 'ITEM_PURCHASED', participantId: 1, itemId: 1052, timestamp: 150_000 },
        { minute: 2, type: 'ITEM_UNDO', participantId: 1, beforeId: 1052, afterId: 0, timestamp: 151_000 },
        { minute: 3, type: 'CHAMPION_KILL', killerId: 6, victimId: 1, assistingParticipantIds: [7, 8], timestamp: 190_000 },
      ],
    }))!;
    expect(timeline.skills.get(1)).toBe('QE');
    expect(timeline.purchases.get(1)).toEqual([{ id: 1056, t: 5 }, { id: 2003, t: 6 }]);
    expect(timeline.gold.get(1)).toEqual([500, 900, 1300, 1700]);
    expect(timeline.cs.get(2)).toEqual([0, 7, 14, 21]);
    expect(timeline.kills).toEqual([{ t: 190, killer: 6, victim: 1, assists: [7, 8] }]);
    expect(parseTimeline({})).toBeNull();
  });
});

describe('lanesOf', () => {
  // Spots on Summoner's Rift: the top lane runs along the top-left edges, mid along the diagonal.
  const topLane = { x: 1500, y: 11000 };
  const midLane = { x: 7000, y: 7400 };
  const twoMids = () => {
    const players = riftPlayers([86, 64, 103, 22, 412], [122, 121, 238, 51, 12]);
    players[0] = { ...players[0], lane: 'MIDDLE', role: 'DUO' }; // Really the top laner.
    players[1] = { ...players[1], spells: [4, 11] };
    players[2] = { ...players[2], lane: 'MIDDLE', role: 'DUO' };
    return parseGame(lcuGame({ gameId: 17, players }))!;
  };

  it('fills open lanes from where the players stood in the first minutes', () => {
    const game = twoMids();
    expect(game.participants.slice(0, 5).map(player => player.position)).toEqual([null, 'JUNGLE', null, 'BOTTOM', 'UTILITY']);
    const timeline = parseTimeline(lcuTimeline({ minutes: 12, position: participantId => (participantId === 1 ? topLane : midLane) }))!;
    expect(timeline.lean.get(1)).toBe(9500);
    const lanes = lanesOf(game, timeline);
    expect([1, 2, 3, 4, 5].map(id => lanes.get(id))).toEqual(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']);
    // The stored match gets the lanes and the lane opponents.
    const stored = toRecord(game, timeline, null)!;
    expect(stored.p.slice(0, 5).map(player => player.pos)).toEqual(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']);
    expect(stored.p[0].opp).toBe(122);
  });

  it('guesses nothing when the spots are too close or there is no timeline', () => {
    const game = twoMids();
    const close = lanesOf(game, parseTimeline(lcuTimeline({ minutes: 12, position: () => midLane })));
    expect([close.get(1), close.get(3)]).toEqual([null, null]);
    expect(lanesOf(game, null).get(1)).toBeNull();
  });
});

describe('skillOrder', () => {
  it('finds the opening and the max order', () => {
    expect(skillOrder('QEWQQRQEQEREEWWRWW')).toEqual({ start: ['Q', 'E', 'W'], max: ['Q', 'E', 'W'] });
    // A short game: nothing maxed but Q; then the most points.
    expect(skillOrder('QWEQWQRQ')).toEqual({ start: ['Q', 'W', 'E'], max: ['Q', 'W', 'E'] });
    expect(skillOrder('QWE')).toBeNull();
  });
});

describe('MatchHistory', () => {
  it('reads histories by puuid and caches matches', async () => {
    const paths: string[] = [];
    const client = {
      request: async <T>(_method: string, path: string): Promise<T> => {
        paths.push(path);
        if (path.startsWith('/lol-match-history/v1/products/lol/')) return { games: { games: [lcuGame({ gameId: 5, players: [{ championId: 1 }] })] } } as T;
        if (path === '/lol-match-history/v1/games/5') return lcuGame({ gameId: 5, players: [{ championId: 1 }, { championId: 2 }] }) as T;
        throw new Error(path);
      },
    };
    const history = new MatchHistory(client);
    expect((await history.list(puuidOf('x'), 0, 20))[0].gameId).toBe(5);
    await expect(history.list('../../lol-login', 0, 20)).rejects.toThrow('Jogador inválido');
    await history.game(5);
    await history.game(5);
    expect(paths.filter(path => path === '/lol-match-history/v1/games/5')).toHaveLength(1);
    expect(paths[0]).toBe(`/lol-match-history/v1/products/lol/${puuidOf('x')}/matches?begIndex=0&endIndex=20`);
  });
});
