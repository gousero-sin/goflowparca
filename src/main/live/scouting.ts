import type { RankEntry, ScoutPlayer, ScoutReport } from '../../shared/contracts';
import { kda } from '../../shared/stats-math';
import type { ParsedGame } from '../lcu/match-history';

type Deps = {
  ranks(puuid: string): Promise<RankEntry[]>;
  history(puuid: string): Promise<ParsedGame[]>;
};
export type ScoutSlot = { puuid: string | null; championId: number | null; team: 'ally' | 'enemy'; isMe: boolean; name: string | null };
type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : {});
const validPuuid = (value: unknown): string | null => (typeof value === 'string' && /^[\w-]{20,100}$/.test(value) ? value : null);

/** Both teams of a running match from `/lol-gameflow/v1/session` (the loading screen knows them). */
export function gameflowSlots(raw: unknown, myPuuid: string | null): ScoutSlot[] {
  const data = record(record(raw).gameData);
  const teams = [data.teamOne, data.teamTwo].map(team => (Array.isArray(team) ? team.slice(0, 5).map(record) : []));
  const mine = teams.findIndex(team => team.some(player => myPuuid && player.puuid === myPuuid));
  return teams.flatMap((team, index) => team.map(player => {
    const puuid = validPuuid(player.puuid);
    const name = typeof player.gameName === 'string' && player.gameName ? `${player.gameName}${player.tagLine ? `#${player.tagLine}` : ''}` : typeof player.summonerName === 'string' && player.summonerName ? player.summonerName : null;
    const championId = Number.isSafeInteger(player.championId) && Number(player.championId) > 0 ? Number(player.championId) : null;
    return { puuid, championId, team: (mine === -1 ? index === 0 : index === mine) ? 'ally' as const : 'enemy' as const, isMe: Boolean(myPuuid && puuid === myPuuid), name };
  }));
}

/** One player's form: rank, their games with this champion and overall, from their own recent history. */
export async function scoutPlayer(slot: ScoutSlot, deps: Deps): Promise<ScoutPlayer> {
  const base: ScoutPlayer = { team: slot.team, isMe: slot.isMe, name: slot.name, championId: slot.championId, rank: null, champion: null, recent: null };
  if (!slot.puuid) return base;
  const [ranks, games] = await Promise.all([deps.ranks(slot.puuid).catch(() => []), deps.history(slot.puuid).catch(() => [] as ParsedGame[])]);
  const lines = games.filter(game => !game.remake).map(game => game.participants.find(player => player.puuid === slot.puuid) ?? game.participants[0]).filter(Boolean);
  const withChampion = lines.filter(line => line.championId === slot.championId);
  const sum = (key: 'kills' | 'deaths' | 'assists') => withChampion.reduce((total, line) => total + line[key], 0);
  return {
    ...base,
    rank: ranks.find(rank => rank.queue === 'solo') ?? ranks[0] ?? null,
    champion: withChampion.length ? { games: withChampion.length, wins: withChampion.filter(line => line.win).length, kda: Math.round(kda(sum('kills'), sum('deaths'), sum('assists')) * 10) / 10 } : null,
    recent: lines.length ? { games: lines.length, wins: lines.filter(line => line.win).length } : null,
  };
}

/** The report for these players, two at a time so the client is not flooded (about 20 requests per match). */
export async function scoutReport(key: string, slots: ScoutSlot[], deps: Deps, now = Date.now()): Promise<ScoutReport> {
  const players: ScoutPlayer[] = [];
  for (let index = 0; index < slots.length; index += 2) {
    players.push(...await Promise.all(slots.slice(index, index + 2).map(slot => scoutPlayer(slot, deps))));
  }
  return { key, at: now, players };
}
