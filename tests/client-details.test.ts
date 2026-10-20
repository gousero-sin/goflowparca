import { describe, expect, it } from 'vitest';
import { champSelectInfo, ClientDetailsReader, gameInfo } from '../src/main/lcu/client-details';

const names = new Map([[103, 'Ahri'], [238, 'Zed'], [64, 'Lee Sin'], [157, 'Yasuo'], [22, 'Ashe'], [86, 'Garen']]);
const puuid = (name: string) => `${name}-puuid-0123456789abcdef`;

describe('champSelectInfo', () => {
  it('finds the local player, hover intent and visible enemies', () => {
    expect(champSelectInfo({
      localPlayerCellId: 2,
      myTeam: [{ cellId: 1, championId: 64 }, { cellId: 2, championId: 0, championPickIntent: 103, assignedPosition: 'middle' }],
      theirTeam: [{ championId: 238 }, { championId: 0 }],
    }, names)).toMatchObject({ champion: 'Ahri', position: 'Meio', allies: ['Lee Sin'], enemies: ['Zed'], complete: false, sessionKey: null, championId: 103, positionKey: 'MIDDLE' });
  });

  it('knows when the lineup is locked and which session it is', () => {
    const picks = (completed: boolean) => [[{ type: 'ban', completed: true }], [{ type: 'pick', completed: true }, { type: 'pick', completed }]];
    expect(champSelectInfo({ gameId: 99, actions: picks(false), timer: { phase: 'BAN_PICK' } }, names)).toMatchObject({ complete: false, sessionKey: '99' });
    expect(champSelectInfo({ gameId: 99, actions: picks(true) }, names).complete).toBe(true);
    expect(champSelectInfo({ id: 'abc', timer: { phase: 'FINALIZATION' } }, names)).toMatchObject({ complete: true, sessionKey: 'abc' });
  });

  it('tells when my pick is locked: my pick action in draft, any champion in ARAM', () => {
    const draft = (completed: boolean) => champSelectInfo({
      localPlayerCellId: 0, myTeam: [{ cellId: 0, championId: 103 }],
      actions: [[{ type: 'pick', actorCellId: 0, completed }], [{ type: 'pick', actorCellId: 5, completed: false }]],
    }, names);
    expect(draft(false).locked).toBe(false);
    expect(draft(true).locked).toBe(true);
    expect(champSelectInfo({ localPlayerCellId: 0, myTeam: [{ cellId: 0, championId: 157 }], actions: [] }, names).locked).toBe(true);
    expect(champSelectInfo({ localPlayerCellId: 0, myTeam: [{ cellId: 0, championId: 0 }], actions: [] }, names).locked).toBe(false);
  });

  it('lists both teams, the ARAM bench, bans and the time left, hiding names the client hides', () => {
    const info = champSelectInfo({
      localPlayerCellId: 0, gameId: 7,
      myTeam: [
        { cellId: 0, championId: 103, puuid: puuid('me'), gameName: 'Gousero', tagLine: 'BR1', spell1Id: 4, spell2Id: 32 },
        { cellId: 1, championId: 22, puuid: puuid('ally'), gameName: 'Oculto', nameVisibilityType: 'HIDDEN' },
      ],
      theirTeam: [{ cellId: 5, championId: 86, assignedPosition: 'top' }],
      benchChampions: [{ championId: 157 }, { championId: 238 }],
      bans: { myTeamBans: [64], theirTeamBans: [] },
      timer: { phase: 'FINALIZATION', adjustedTimeLeftInPhase: 25400 },
    }, names);
    expect(info.myTeam).toEqual([
      { cellId: 0, championId: 103, champion: 'Ahri', position: null, isMe: true, puuid: puuid('me'), name: 'Gousero#BR1', spells: [4, 32] },
      { cellId: 1, championId: 22, champion: 'Ashe', position: null, isMe: false, puuid: puuid('ally'), name: null, spells: null },
    ]);
    expect(info.theirTeam?.[0]).toMatchObject({ championId: 86, champion: 'Garen', position: 'TOP', isMe: false });
    expect(info).toMatchObject({ bench: [157, 238], bans: [64], timerPhase: 'FINALIZATION', timeLeft: 25 });
  });

  it('tolerates a session without teams', () => {
    expect(champSelectInfo({}, names)).toMatchObject({ champion: null, position: null, allies: [], enemies: [], complete: false, sessionKey: null, myTeam: [], theirTeam: [], bench: [], bans: [], locked: false });
  });
});

describe('gameInfo', () => {
  it('reads the queue, map and mode of an ARAM: Desordem lobby', () => {
    expect(gameInfo({
      map: { id: 12, gameMode: 'KIWI' },
      gameData: { gameId: 0, queue: { id: 2400, name: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' } },
    })).toEqual({ gameId: null, queueId: 2400, queueName: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' });
  });

  it('falls back to the queue map and ignores empty sessions', () => {
    expect(gameInfo({ gameData: { gameId: 77, queue: { id: 420, name: 'Ranqueada Solo/Duo', mapId: 11, gameMode: 'CLASSIC' } } }))
      .toEqual({ gameId: 77, queueId: 420, queueName: 'Ranqueada Solo/Duo', mapId: 11, gameMode: 'CLASSIC' });
    expect(gameInfo({ gameData: { queue: { id: -1 } }, map: {} })).toBeNull();
    expect(gameInfo(null)).toBeNull();
  });
});

describe('ClientDetailsReader', () => {
  function fake(fail: string[] = []) {
    const calls: string[] = [];
    const client = {
      request: async <T>(_method: string, path: string): Promise<T> => {
        calls.push(path);
        if (fail.includes(path)) throw new Error('404');
        if (path === '/lol-summoner/v1/current-summoner') return { gameName: 'Parça', tagLine: 'BR1', summonerLevel: 312, puuid: puuid('me'), profileIconId: 29 } as T;
        if (path === '/lol-patch/v1/game-version') return '16.18.715.1234' as T;
        if (path === '/lol-lobby/v2/lobby') return { gameConfig: { queueId: 440 } } as T;
        if (path === '/lol-matchmaking/v1/search') return { timeInQueue: 83.6, estimatedQueueTime: 120.2 } as T;
        if (path === '/lol-matchmaking/v1/ready-check') return { playerResponse: 'Accepted', timer: 3.4 } as T;
        if (path === '/lol-game-data/assets/v1/champion-summary.json') return [{ id: -1, name: 'None' }, { id: 157, name: 'Yasuo' }] as T;
        if (path === '/lol-champ-select/v1/session') return { localPlayerCellId: 0, myTeam: [{ cellId: 0, championId: 157, assignedPosition: 'top' }], theirTeam: [] } as T;
        if (path === '/lol-gameflow/v1/session') return { map: { id: 11, gameMode: 'CLASSIC' }, gameData: { gameId: 0, queue: { id: 440, name: 'Ranqueada Flexível', mapId: 11, gameMode: 'CLASSIC' } } } as T;
        throw new Error(`Unexpected ${path}`);
      },
    };
    return { client, calls };
  }

  it('reads phase-specific details and caches the summoner and patch', async () => {
    const { client, calls } = fake();
    const reader = new ClientDetailsReader(client);
    expect(await reader.read('Matchmaking')).toMatchObject({
      summoner: { name: 'Parça', tag: 'BR1', level: 312, puuid: puuid('me'), iconId: 29 }, patch: '16.18',
      search: { timeInQueue: 83, estimatedTime: 120 }, readyCheck: null, champSelect: null,
    });
    expect(await reader.read('Lobby')).toMatchObject({ lobbyQueueId: 440, search: null, game: { queueId: 440, queueName: 'Ranqueada Flexível', mapId: 11 } });
    expect((await reader.read('None')).game).toBeNull();
    expect((await reader.read('ReadyCheck')).readyCheck).toEqual({ response: 'accepted', timer: 3 });
    expect((await reader.read('ChampSelect')).champSelect).toMatchObject({ champion: 'Yasuo', position: 'Topo', allies: [], enemies: [], complete: false, sessionKey: null, locked: true });
    expect(calls.filter(path => path === '/lol-summoner/v1/current-summoner')).toHaveLength(1);
  });

  it('turns failing endpoints into empty details and resets when offline', async () => {
    const { client } = fake(['/lol-summoner/v1/current-summoner', '/lol-matchmaking/v1/search']);
    const reader = new ClientDetailsReader(client);
    expect(await reader.read('Matchmaking')).toMatchObject({ summoner: null, search: null, patch: '16.18' });
    expect(await reader.read('Offline')).toEqual({ phase: null, summoner: null, patch: null, lobbyQueueId: null, search: null, readyCheck: null, champSelect: null, game: null });
  });
});
