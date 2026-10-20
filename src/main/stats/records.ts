import type { Position, QueueGroup } from '../../shared/contracts';
import { queueGroup } from '../../shared/queues';
import { lanesOf, type ParsedGame, type ParsedTimeline } from '../lcu/match-history';

/**
 * One player of a stored match. Short keys: the file holds thousands of matches. Anonymous on
 * purpose: champion, build and result only, never a name or an id of the player.
 */
export type StoredPlayer = {
  /** Champion id. */ c: number;
  /** Team: 100 or 200 (Arena subteams also go here). */ t: number;
  w: 0 | 1;
  pos?: Position;
  k: number; d: number; a: number; cs: number; g: number; dmg: number; lvl: number;
  /** Final items (trinket left out). */ it: number[];
  sp: [number, number];
  /** Primary and secondary rune styles, the six runes and the three shards. */
  ps?: number; ss?: number; pk?: number[]; sh?: number[];
  au?: number[];
  /** Skill letters in level-up order. */ so?: string;
  /** Items bought in the first 90 s, then everything bought after, in order. */
  st?: number[]; pu?: number[];
  /** CS and total gold at 5, 10, 15, 20, 25 and 30 minutes. */
  f?: { cs: number[]; g: number[] };
  /** Arena place. */ pl?: number;
  /** The app's own player. */ me?: 1;
  /** Lane opponent's champion (Summoner's Rift with known lanes). */ opp?: number;
};
export type StoredGame = {
  id: number; q: number; mode: string; m: number;
  /** Patch, "16.20". */ v: string | null;
  at: number; dur: number;
  bans?: number[];
  p: StoredPlayer[];
};

export const frameMinutes = [5, 10, 15, 20, 25, 30];
const startWindow = 90;

export const groupOf = (game: Pick<StoredGame, 'q' | 'mode'>): QueueGroup => queueGroup(game.q, game.mode);

/** Compact record of a match for the statistics; null for remakes and games that teach nothing. */
export function toRecord(game: ParsedGame, timeline: ParsedTimeline | null, myPuuid: string | null): StoredGame | null {
  if (game.remake || game.participants.length < 2 || game.duration < 300) return null;
  // The client's lane fields leave lanes open; where players stood early in the match fills some.
  const lanes = lanesOf(game, timeline);
  const opponents = new Map<string, number>();
  for (const player of game.participants) {
    const lane = lanes.get(player.participantId);
    if (lane) opponents.set(`${player.teamId}:${lane}`, player.championId);
  }
  const players = game.participants.map(player => {
    const stored: StoredPlayer = {
      c: player.championId, t: player.teamId, w: player.win ? 1 : 0,
      k: player.kills, d: player.deaths, a: player.assists, cs: player.cs, g: player.gold, dmg: player.damage, lvl: player.level,
      it: player.items.slice(0, 6), sp: player.spells,
    };
    const lane = lanes.get(player.participantId);
    if (lane) {
      stored.pos = lane;
      const opponent = [...opponents].find(([key]) => key.endsWith(`:${lane}`) && !key.startsWith(`${player.teamId}:`))?.[1];
      if (opponent) stored.opp = opponent;
    }
    if (player.primaryStyle && player.subStyle && player.perks.length === 6) {
      stored.ps = player.primaryStyle;
      stored.ss = player.subStyle;
      stored.pk = player.perks;
      if (player.shards.length === 3) stored.sh = player.shards;
    }
    if (player.augments.length) stored.au = player.augments.slice(0, 6);
    if (player.placement) stored.pl = player.placement;
    if (myPuuid && player.puuid === myPuuid) stored.me = 1;
    if (timeline) {
      const skills = timeline.skills.get(player.participantId);
      if (skills) stored.so = skills.slice(0, 18);
      const bought = timeline.purchases.get(player.participantId) ?? [];
      if (bought.length) {
        stored.st = bought.filter(entry => entry.t <= startWindow).map(entry => entry.id).slice(0, 8);
        stored.pu = bought.filter(entry => entry.t > startWindow).map(entry => entry.id).slice(0, 40);
      }
      const gold = timeline.gold.get(player.participantId);
      const cs = timeline.cs.get(player.participantId);
      if (gold && cs) {
        const at = (values: number[]) => frameMinutes.filter(minute => minute < values.length).map(minute => values[minute]);
        stored.f = { cs: at(cs), g: at(gold) };
      }
    }
    return stored;
  });
  const record: StoredGame = { id: game.gameId, q: game.queueId, mode: game.mode, m: game.mapId, v: game.patch, at: game.createdAt, dur: game.duration, p: players };
  if (game.bans.length) record.bans = game.bans.slice(0, 10);
  return record;
}

/** Shapes a line of the statistics file; null when it is not a match record. */
export function readRecord(raw: unknown): StoredGame | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const game = raw as Partial<StoredGame>;
  if (!Number.isSafeInteger(game.id) || !Number.isSafeInteger(game.q) || !Array.isArray(game.p) || !game.p.length) return null;
  if (!game.p.every(player => player && Number.isSafeInteger(player.c) && Array.isArray(player.it) && Array.isArray(player.sp))) return null;
  return game as StoredGame;
}
