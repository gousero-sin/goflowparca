// Matches in the shape the client's match history returns (`/lol-match-history/v1/games/{id}`).

export type FakePlayer = {
  championId: number;
  teamId?: number;
  win?: boolean;
  puuid?: string;
  name?: string;
  lane?: string;
  role?: string;
  kills?: number; deaths?: number; assists?: number; cs?: number; gold?: number; damage?: number; level?: number;
  items?: number[];
  trinket?: number;
  spells?: [number, number];
  perks?: number[];
  primaryStyle?: number;
  subStyle?: number;
  shards?: number[];
  augments?: number[];
  earlySurrender?: boolean;
  extra?: Record<string, unknown>;
};

export const puuidOf = (name: string) => `${name}-0000-1111-2222-333344445555`;

export function lcuGame(options: { gameId: number; queueId?: number; mapId?: number; mode?: string; version?: string; duration?: number; createdAt?: number; players: FakePlayer[]; bans?: number[] }) {
  const players = options.players.map((player, index) => ({ ...player, participantId: index + 1, teamId: player.teamId ?? (index < 5 ? 100 : 200) }));
  return {
    gameId: options.gameId,
    queueId: options.queueId ?? 420,
    mapId: options.mapId ?? 11,
    gameMode: options.mode ?? 'CLASSIC',
    gameVersion: options.version ?? '16.20.712.1234',
    gameDuration: options.duration ?? 1800,
    gameCreation: options.createdAt ?? Date.UTC(2026, 9, 18, 20),
    participantIdentities: players.map(player => ({ participantId: player.participantId, player: { puuid: player.puuid ?? puuidOf(`p${player.participantId}`), gameName: player.name ?? `Jogador${player.participantId}`, tagLine: 'BR1' } })),
    participants: players.map(player => {
      const items = player.items ?? [];
      const perks = player.perks ?? [];
      const stats: Record<string, unknown> = {
        win: player.win ?? player.teamId === 100,
        kills: player.kills ?? 5, deaths: player.deaths ?? 5, assists: player.assists ?? 5,
        totalMinionsKilled: player.cs ?? 150, neutralMinionsKilled: 0, goldEarned: player.gold ?? 11000,
        totalDamageDealtToChampions: player.damage ?? 15000, champLevel: player.level ?? 15,
        totalDamageTaken: 18000, damageSelfMitigated: 9000, totalHeal: 2000, visionScore: 20, wardsPlaced: 8,
        damageDealtToTurrets: 2000, timeCCingOthers: 10, largestMultiKill: 1, firstBloodKill: false,
        item6: player.trinket ?? 3340,
        perkPrimaryStyle: player.primaryStyle ?? 0, perkSubStyle: player.subStyle ?? 0,
        gameEndedInEarlySurrender: player.earlySurrender ?? false,
        ...player.extra,
      };
      items.forEach((item, slot) => { stats[`item${slot}`] = item; });
      perks.forEach((perk, slot) => { stats[`perk${slot}`] = perk; });
      (player.shards ?? []).forEach((perk, slot) => { stats[`statPerk${slot}`] = perk; });
      (player.augments ?? []).forEach((augment, slot) => { stats[`playerAugment${slot + 1}`] = augment; });
      return {
        participantId: player.participantId, teamId: player.teamId, championId: player.championId,
        spell1Id: player.spells?.[0] ?? 4, spell2Id: player.spells?.[1] ?? 14,
        stats,
        timeline: { lane: player.lane ?? 'NONE', role: player.role ?? 'NONE' },
      };
    }),
    teams: [100, 200].map(teamId => ({
      teamId,
      win: players.some(player => player.teamId === teamId && (player.win ?? teamId === 100)) ? 'Win' : 'Fail',
      bans: teamId === 100 ? (options.bans ?? []).map(championId => ({ championId, pickTurn: 1 })) : [],
    })),
  };
}

/** Ten players of a Summoner's Rift game with one champion per lane on each side. */
export function riftPlayers(blue: number[], red: number[], blueWins = true): FakePlayer[] {
  const lanes: Array<[string, string]> = [['TOP', 'SOLO'], ['JUNGLE', 'NONE'], ['MIDDLE', 'SOLO'], ['BOTTOM', 'DUO_CARRY'], ['BOTTOM', 'DUO_SUPPORT']];
  return [
    ...blue.map((championId, index) => ({ championId, teamId: 100, win: blueWins, lane: lanes[index][0], role: lanes[index][1] })),
    ...red.map((championId, index) => ({ championId, teamId: 200, win: !blueWins, lane: lanes[index][0], role: lanes[index][1] })),
  ];
}

/**
 * A timeline in the client's shape: per-minute frames with participant frames and events. The real
 * client sends only kill, building and monster events: no purchases or skill level-ups.
 */
export function lcuTimeline(options: { minutes: number; gold?: (participantId: number, minute: number) => number; cs?: (participantId: number, minute: number) => number; position?: (participantId: number, minute: number) => { x: number; y: number }; events?: Array<Record<string, unknown> & { minute?: number }>; players?: number }) {
  const count = options.players ?? 10;
  const frames = Array.from({ length: options.minutes + 1 }, (_, minute) => ({
    timestamp: minute * 60_000,
    participantFrames: Object.fromEntries(Array.from({ length: count }, (_, index) => {
      const participantId = index + 1;
      return [String(participantId), { participantId, totalGold: options.gold?.(participantId, minute) ?? 500 + minute * 400, minionsKilled: options.cs?.(participantId, minute) ?? minute * 7, jungleMinionsKilled: 0, level: 1 + Math.floor(minute / 2), position: options.position?.(participantId, minute) ?? { x: 7400, y: 7400 } }];
    })),
    events: (options.events ?? []).filter(event => (event.minute ?? 0) === minute).map(({ minute: _minute, ...event }) => event),
  }));
  return { frames, frameInterval: 60_000 };
}
