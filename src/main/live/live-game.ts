import type { Position } from '../../shared/contracts';
import { positionKey } from '../../shared/queues';
import { sendLocalRequest, type SendLcuRequest } from '../lcu/transport';

// Riot's official Live Client Data API: served by the game on the player's own machine during a match.
export const liveGameUrl = 'https://127.0.0.1:2999/liveclientdata/allgamedata';

export type AbilityKey = 'Q' | 'W' | 'E' | 'R';
export type LiveItem = { id: number; name: string };
export type LivePlayer = {
  name: string;
  champion: string;
  team: string;
  level: number;
  dead: boolean;
  items: LiveItem[];
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  /** Ward score of the scoreboard. */
  vision: number;
  /** Lane, when the game reports it (matchmade Summoner's Rift). */
  position: Position | null;
};
export type LiveEvent = { id: number; name: string; time: number; killer: string | null; victim: string | null; dragonType: string | null; inhibitor: string | null };
export type LiveGame = {
  /** Game clock, in seconds. */
  time: number;
  /** CLASSIC, ARAM, KIWI (ARAM: Desordem)... */
  mode: string;
  /** 11 Summoner's Rift, 12 Howling Abyss. */
  map: number;
  me: LivePlayer & { gold: number; abilities: Record<AbilityKey, number> };
  allies: LivePlayer[];
  enemies: LivePlayer[];
  events: LiveEvent[];
};

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (typeof value === 'object' && value !== null ? value as Raw : {});
const list = (value: unknown, max: number): Raw[] => (Array.isArray(value) ? value.slice(0, max).map(record) : []);
const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const text = (value: unknown, max = 60): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** "Name#TAG" and "Name" both identify the same player. */
export const playerKey = (name: string) => name.split('#')[0].trim().toLowerCase();

function player(raw: Raw): LivePlayer {
  const scores = record(raw.scores);
  return {
    name: text(raw.riotId) || text(raw.summonerName),
    champion: text(raw.championName, 40),
    team: text(raw.team, 10),
    level: number(raw.level),
    dead: raw.isDead === true,
    items: list(raw.items, 7).map(item => ({ id: number(item.itemID), name: text(item.displayName) })).filter(item => item.id > 0),
    kills: number(scores.kills), deaths: number(scores.deaths), assists: number(scores.assists), cs: number(scores.creepScore),
    vision: number(scores.wardScore), position: positionKey(text(raw.position, 12)),
  };
}

/** Shapes and bounds the untrusted JSON; null while the game is loading or for spectators. */
export function parseLiveGame(raw: unknown): LiveGame | null {
  const data = record(raw);
  const active = record(data.activePlayer);
  const players = list(data.allPlayers, 12).map(player);
  const myName = text(active.riotId) || text(active.summonerName);
  const me = myName ? players.find(candidate => playerKey(candidate.name) === playerKey(myName)) : undefined;
  if (!me) return null;
  const abilities = record(active.abilities);
  const level = (key: AbilityKey) => number(record(abilities[key]).abilityLevel);
  const gameData = record(data.gameData);
  const events = list(record(data.events).Events, 400).map(event => ({
    id: number(event.EventID), name: text(event.EventName, 30), time: number(event.EventTime),
    killer: text(event.KillerName) || null, victim: text(event.VictimName) || null, dragonType: text(event.DragonType, 20) || null,
    inhibitor: text(event.InhibKilled, 40) || text(event.InhibRespawned, 40) || null,
  }));
  return {
    time: number(gameData.gameTime),
    mode: text(gameData.gameMode, 20),
    map: number(gameData.mapNumber),
    me: { ...me, gold: Math.floor(number(active.currentGold)), abilities: { Q: level('Q'), W: level('W'), E: level('E'), R: level('R') } },
    allies: players.filter(candidate => candidate !== me && candidate.team === me.team),
    enemies: players.filter(candidate => candidate.team !== me.team),
    events,
  };
}

/** The current match, or null when no game is running (the API only answers in a match). */
export async function readLiveGame(send: SendLcuRequest = sendLocalRequest): Promise<LiveGame | null> {
  try {
    const response = await send({ url: liveGameUrl, method: 'GET', headers: { Accept: 'application/json' } });
    return response.status === 200 ? parseLiveGame(JSON.parse(response.body)) : null;
  } catch { return null; }
}
