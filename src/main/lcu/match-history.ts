import { positions, type BasicSkill, type Position } from '../../shared/contracts';
import { patchOf, positionKey } from '../../shared/queues';
import { remoteTimeout } from './transport';

type LcuClient = { request<T>(method: string, path: string, body?: unknown, options?: { timeout?: number }): Promise<T> };
/** History calls are answered from Riot's servers and can take seconds. */
const slow = { timeout: remoteTimeout };
type Raw = Record<string, unknown>;

const record = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : {});
const list = (value: unknown, max = 400): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const id = (value: unknown): number | null => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null);
const str = (value: unknown, max = 60): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

export type ParsedParticipant = {
  participantId: number; teamId: number; championId: number;
  puuid: string | null; name: string | null; tag: string | null;
  win: boolean; position: Position | null;
  kills: number; deaths: number; assists: number; cs: number; gold: number; level: number;
  damage: number; damageTaken: number; mitigated: number; healing: number; teamHealing: number; vision: number; wards: number;
  turretDamage: number; ccTime: number; largestMultiKill: number; firstBlood: boolean;
  items: number[]; trinket: number | null; spells: [number, number];
  primaryStyle: number | null; subStyle: number | null; perks: number[]; shards: number[];
  augments: number[];
  /** Arena: final place of the player's duo. */
  placement: number | null;
};
export type ParsedGame = {
  gameId: number; queueId: number; mapId: number; mode: string; version: string | null; patch: string | null;
  createdAt: number; duration: number;
  /** Ended by an early surrender (remake): never counted in statistics. */
  remake: boolean;
  participants: ParsedParticipant[];
  bans: number[];
  teams: Array<{ teamId: number; win: boolean }>;
};

// ---------- games ----------

const lanes: Record<string, Position> = { TOP: 'TOP', MIDDLE: 'MIDDLE', MID: 'MIDDLE' };
const smite = 11;
const riftMap = 11;

/**
 * Position from the match's own fields; bottom lane pairs are told apart later. The client's lane
 * fields are loose (two "JUNGLE" players, one without Smite; roles "CARRY"/"SUPPORT"), so Smite decides
 * the jungler and a jungle lane without it stays open.
 */
function rawPosition(participant: Raw, stats: Raw): Position | 'BOT_PAIR' | null {
  const explicit = positionKey(str(stats.teamPosition) ?? str(participant.teamPosition) ?? str(stats.individualPosition));
  if (explicit) return explicit;
  if (num(participant.spell1Id) === smite || num(participant.spell2Id) === smite) return 'JUNGLE';
  const timeline = record(participant.timeline);
  const lane = (str(timeline.lane) ?? '').toUpperCase();
  const role = (str(timeline.role) ?? '').toUpperCase();
  if (lanes[lane]) return lanes[lane];
  if (lane === 'BOTTOM' || lane === 'BOT') return role.includes('SUPPORT') ? 'UTILITY' : role.includes('CARRY') ? 'BOTTOM' : 'BOT_PAIR';
  return null;
}

/**
 * Summoner's Rift lanes of one team. Bottom pairs without a role: the one with more minions is the
 * carry. Two players on one lane are both left open rather than guessed; a single open player takes
 * the single lane left. Open lanes may still be filled from the timeline (`lanesOf`).
 */
function settlePositions(team: Array<{ player: ParsedParticipant; raw: Position | 'BOT_PAIR' | null }>): void {
  const pair = team.filter(entry => entry.raw === 'BOT_PAIR');
  if (pair.length === 2) {
    const [a, b] = pair[0].player.cs >= pair[1].player.cs ? [pair[0], pair[1]] : [pair[1], pair[0]];
    a.raw = 'BOTTOM';
    b.raw = 'UTILITY';
  } else if (pair.length === 1) {
    const bottom = team.filter(entry => entry.raw === 'BOTTOM' || entry.raw === 'UTILITY');
    pair[0].raw = bottom.length === 1 ? (bottom[0].raw === 'BOTTOM' ? 'UTILITY' : 'BOTTOM') : null;
  }
  const count = (position: Position | 'BOT_PAIR' | null) => team.filter(entry => entry.raw === position).length;
  const settled = team.map(entry => (entry.raw && count(entry.raw) === 1 ? entry.raw as Position : null));
  const missing = positions.filter(position => !settled.includes(position));
  const open = settled.filter(position => position === null).length;
  team.forEach((entry, index) => {
    entry.player.position = settled[index] ?? (team.length === 5 && open === 1 && missing.length === 1 ? missing[0] : null);
  });
}

function participant(raw: Raw, identity: Raw): { player: ParsedParticipant; raw: Position | 'BOT_PAIR' | null } {
  const stats = record(raw.stats);
  const player = record(identity.player);
  const items = [0, 1, 2, 3, 4, 5].map(slot => id(stats[`item${slot}`])).filter((value): value is number => value !== null);
  const perks = [0, 1, 2, 3, 4, 5].map(slot => id(stats[`perk${slot}`])).filter((value): value is number => value !== null);
  const shards = [0, 1, 2].map(slot => id(stats[`statPerk${slot}`])).filter((value): value is number => value !== null);
  const augments = [1, 2, 3, 4, 5, 6].map(slot => id(stats[`playerAugment${slot}`])).filter((value): value is number => value !== null);
  const parsed: ParsedParticipant = {
    participantId: num(raw.participantId), teamId: num(raw.teamId), championId: num(raw.championId),
    puuid: str(player.puuid, 100), name: str(player.gameName) ?? str(player.summonerName), tag: str(player.tagLine, 10),
    win: stats.win === true, position: null,
    kills: num(stats.kills), deaths: num(stats.deaths), assists: num(stats.assists),
    cs: num(stats.totalMinionsKilled) + num(stats.neutralMinionsKilled), gold: num(stats.goldEarned), level: num(stats.champLevel),
    damage: num(stats.totalDamageDealtToChampions), damageTaken: num(stats.totalDamageTaken), mitigated: num(stats.damageSelfMitigated),
    healing: num(stats.totalHeal), teamHealing: num(stats.totalHealsOnTeammates), vision: num(stats.visionScore), wards: num(stats.wardsPlaced),
    turretDamage: num(stats.damageDealtToTurrets), ccTime: num(stats.timeCCingOthers), largestMultiKill: num(stats.largestMultiKill),
    firstBlood: stats.firstBloodKill === true,
    items, trinket: id(stats.item6), spells: [num(raw.spell1Id), num(raw.spell2Id)],
    primaryStyle: id(stats.perkPrimaryStyle), subStyle: id(stats.perkSubStyle), perks, shards, augments,
    placement: id(stats.subteamPlacement),
  };
  return { player: parsed, raw: rawPosition(raw, stats) };
}

/** A match from the client's history (`/lol-match-history/v1/games/{id}` or one entry of a list). */
export function parseGame(raw: unknown): ParsedGame | null {
  const game = record(raw);
  const gameId = id(game.gameId);
  if (!gameId) return null;
  const identities = new Map(list(game.participantIdentities, 16).map(record).map(item => [num(item.participantId), item]));
  const entries = list(game.participants, 16).map(record).map(item => participant(item, identities.get(num(item.participantId)) ?? {}));
  if (!entries.length) return null;
  // Lanes only mean something on Summoner's Rift; ARAM players are all "MIDDLE" or nothing.
  if (num(game.mapId) === riftMap) for (const teamId of new Set(entries.map(entry => entry.player.teamId))) settlePositions(entries.filter(entry => entry.player.teamId === teamId));
  const players = entries.map(entry => entry.player).filter(player => player.championId > 0);
  const teams = list(game.teams, 4).map(record).map(team => ({ teamId: num(team.teamId), win: team.win === 'Win' || team.win === true }));
  const bans = list(game.teams, 4).flatMap(team => list(record(team).bans, 10).map(ban => id(record(ban).championId))).filter((value): value is number => value !== null);
  const version = str(game.gameVersion, 30);
  const statsOf = (value: unknown) => record(record(value).stats);
  const remake = list(game.participants, 16).some(item => statsOf(item).gameEndedInEarlySurrender === true) || (num(game.gameDuration) > 0 && num(game.gameDuration) < 240);
  return {
    gameId, queueId: num(game.queueId), mapId: num(game.mapId), mode: str(game.gameMode, 20) ?? '', version, patch: patchOf(version),
    createdAt: num(game.gameCreation), duration: num(game.gameDuration), remake,
    participants: players, bans, teams,
  };
}

/** Games of a match list (each entry has only the player whose history it is). */
export function parseMatchList(raw: unknown): ParsedGame[] {
  const games = record(record(raw).games).games;
  return list(games, 100).map(parseGame).filter((game): game is ParsedGame => game !== null);
}

// ---------- timelines ----------

const skillKeys = ['Q', 'W', 'E', 'R'] as const;
export type ParsedTimeline = {
  /** Per participant: skill letters in level-up order ("QEWQQRQ..."). */
  skills: Map<number, string>;
  /** Per participant: items bought, in order, with undone purchases removed; `t` in seconds. */
  purchases: Map<number, Array<{ id: number; t: number }>>;
  /** Per participant, per minute: total gold and minions + monsters. */
  gold: Map<number, number[]>;
  cs: Map<number, number[]>;
  kills: Array<{ t: number; killer: number | null; victim: number; assists: number[] }>;
  /**
   * Per participant: mean of (y − x) on the map from minute 2 to 10. Summoner's Rift's top lane runs
   * along the top-left edges (large positive), mid along the diagonal (near 0), bottom along the
   * bottom-right edges (large negative).
   */
  lean: Map<number, number>;
};

const leanMinutes = { from: 2, to: 10 };

function frameParticipants(frame: Raw): Array<[number, Raw]> {
  const raw = frame.participantFrames;
  if (Array.isArray(raw)) return raw.slice(0, 16).map(record).map(item => [num(item.participantId), item]);
  return Object.entries(record(raw)).slice(0, 16).map(([key, value]) => [num(record(value).participantId) || Number(key), record(value)]);
}

export function parseTimeline(raw: unknown): ParsedTimeline | null {
  const frames = list(record(raw).frames, 120).map(record);
  if (!frames.length) return null;
  const timeline: ParsedTimeline = { skills: new Map(), purchases: new Map(), gold: new Map(), cs: new Map(), kills: [], lean: new Map() };
  const leans = new Map<number, number[]>();
  for (const frame of frames) {
    const minute = Math.round(num(frame.timestamp) / 60_000);
    for (const [participantId, data] of frameParticipants(frame)) {
      if (!participantId) continue;
      const gold = timeline.gold.get(participantId) ?? [];
      const cs = timeline.cs.get(participantId) ?? [];
      gold.push(num(data.totalGold));
      cs.push(num(data.minionsKilled) + num(data.jungleMinionsKilled));
      timeline.gold.set(participantId, gold);
      timeline.cs.set(participantId, cs);
      const position = record(data.position);
      if (minute >= leanMinutes.from && minute <= leanMinutes.to && typeof position.x === 'number' && typeof position.y === 'number') {
        leans.set(participantId, [...(leans.get(participantId) ?? []), num(position.y) - num(position.x)]);
      }
    }
    for (const event of list(frame.events, 600).map(record)) {
      const participantId = num(event.participantId);
      const t = Math.round(num(event.timestamp) / 1000);
      switch (event.type) {
        case 'SKILL_LEVEL_UP': {
          const key = skillKeys[num(event.skillSlot) - 1];
          if (key && event.levelUpType !== 'EVOLVE') timeline.skills.set(participantId, (timeline.skills.get(participantId) ?? '') + key);
          break;
        }
        case 'ITEM_PURCHASED': {
          const item = id(event.itemId);
          if (item) timeline.purchases.set(participantId, [...(timeline.purchases.get(participantId) ?? []), { id: item, t }]);
          break;
        }
        case 'ITEM_UNDO': {
          // Undoing a purchase: `beforeId` is the item that was bought.
          const undone = id(event.beforeId);
          const bought = timeline.purchases.get(participantId);
          if (undone && !id(event.afterId) && bought) {
            const index = bought.map(entry => entry.id).lastIndexOf(undone);
            if (index >= 0) bought.splice(index, 1);
          }
          break;
        }
        case 'CHAMPION_KILL': {
          const victim = num(event.victimId);
          if (victim) timeline.kills.push({ t, killer: id(event.killerId), victim, assists: list(event.assistingParticipantIds, 10).map(num).filter(Boolean) });
          break;
        }
      }
    }
  }
  for (const [participantId, values] of leans) timeline.lean.set(participantId, values.reduce((sum, value) => sum + value, 0) / values.length);
  return timeline;
}

/** Below this many map units apart, two players' spots do not tell their lanes apart. */
const leanGap = 1500;

/**
 * Summoner's Rift lanes the match fields left open, filled from where each player stood between
 * minutes 2 and 10: the open player most to the top-left takes the open lane highest on the map.
 * A bottom pair is told apart by minions. Nothing is guessed when the spots are too close.
 */
export function lanesOf(game: ParsedGame, timeline: ParsedTimeline | null): Map<number, Position | null> {
  const lanes = new Map(game.participants.map(player => [player.participantId, player.position]));
  if (game.mapId !== riftMap || !timeline) return lanes;
  for (const teamId of new Set(game.participants.map(player => player.teamId))) {
    const team = game.participants.filter(player => player.teamId === teamId);
    const open = team.filter(player => !player.position);
    const missing = positions.filter(position => !team.some(player => player.position === position));
    if (team.length !== 5 || !open.length || open.length !== missing.length || open.some(player => !timeline.lean.has(player.participantId))) continue;
    const ranked = [...open].sort((a, b) => timeline.lean.get(b.participantId)! - timeline.lean.get(a.participantId)!);
    const bottomLane = (position: Position) => position === 'BOTTOM' || position === 'UTILITY';
    const clear = ranked.every((player, index) => {
      const next = ranked[index + 1];
      if (!next || (bottomLane(missing[index]) && bottomLane(missing[index + 1]))) return true;
      return timeline.lean.get(player.participantId)! - timeline.lean.get(next.participantId)! >= leanGap;
    });
    if (!clear) continue;
    ranked.forEach((player, index) => lanes.set(player.participantId, missing[index]));
    const carry = ranked.find(player => lanes.get(player.participantId) === 'BOTTOM');
    const support = ranked.find(player => lanes.get(player.participantId) === 'UTILITY');
    if (carry && support && support.cs > carry.cs) {
      lanes.set(carry.participantId, 'UTILITY');
      lanes.set(support.participantId, 'BOTTOM');
    }
  }
  return lanes;
}

/** First three levels and the order in which Q, W and E were maxed (or, in a short game, had the most points). */
export function skillOrder(letters: string): { start: BasicSkill[]; max: BasicSkill[] } | null {
  const basics = [...letters].filter((key): key is BasicSkill => key === 'Q' || key === 'W' || key === 'E');
  if (basics.length < 6) return null;
  const counts: Record<BasicSkill, number> = { Q: 0, W: 0, E: 0 };
  const maxedAt: Partial<Record<BasicSkill, number>> = {};
  basics.forEach((key, index) => { counts[key]++; if (counts[key] === 5) maxedAt[key] = index; });
  const keys: BasicSkill[] = ['Q', 'W', 'E'];
  const firstPoint = (key: BasicSkill) => basics.indexOf(key) === -1 ? Infinity : basics.indexOf(key);
  const max = [...keys].sort((a, b) => (maxedAt[a] ?? Infinity) - (maxedAt[b] ?? Infinity) || counts[b] - counts[a] || firstPoint(a) - firstPoint(b));
  return { start: basics.slice(0, 3), max };
}

// ---------- reading from the client ----------

/** Cached reads of the client's match history; other players' histories are public in the client too. */
export class MatchHistory {
  private readonly games = new Map<number, ParsedGame>();
  private readonly timelines = new Map<number, ParsedTimeline | null>();

  constructor(private readonly lcu: LcuClient) {}

  async list(puuid: string, begin = 0, end = 20): Promise<ParsedGame[]> {
    if (!/^[\w-]{20,100}$/.test(puuid)) throw new Error('Jogador inválido.');
    return parseMatchList(await this.lcu.request('GET', `/lol-match-history/v1/products/lol/${puuid}/matches?begIndex=${begin}&endIndex=${end}`, undefined, slow));
  }

  async mine(begin = 0, end = 20): Promise<ParsedGame[]> {
    return parseMatchList(await this.lcu.request('GET', `/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=${begin}&endIndex=${end}`, undefined, slow));
  }

  async game(gameId: number): Promise<ParsedGame | null> {
    const cached = this.games.get(gameId);
    if (cached) return cached;
    const parsed = parseGame(await this.lcu.request('GET', `/lol-match-history/v1/games/${gameId}`, undefined, slow));
    if (parsed) remember(this.games, gameId, parsed);
    return parsed;
  }

  async timeline(gameId: number): Promise<ParsedTimeline | null> {
    if (this.timelines.has(gameId)) return this.timelines.get(gameId) ?? null;
    const parsed = parseTimeline(await this.lcu.request('GET', `/lol-match-history/v1/game-timelines/${gameId}`, undefined, slow));
    remember(this.timelines, gameId, parsed);
    return parsed;
  }
}

/** Small bounded caches: the oldest entry leaves first. */
function remember<K, V>(map: Map<K, V>, key: K, value: V, max = 120): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value as K);
}
