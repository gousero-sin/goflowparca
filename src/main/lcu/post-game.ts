import { formatClock } from '../../shared/format';
import { remoteTimeout } from './transport';

type LcuClient = { request<T>(method: string, path: string, body?: unknown, options?: { timeout?: number }): Promise<T> };
type Stats = Record<string, unknown>;
type MatchGame = {
  gameId?: number;
  gameDuration?: number;
  participants?: Array<{ participantId?: number; teamId?: number; championId?: number; stats?: Stats }>;
  participantIdentities?: Array<{ participantId?: number; player?: { puuid?: string } }>;
};
/** Names the summary needs, from the client's game data. */
export type GameNames = { champions: Map<number, string>; items: Map<number, string> };

export type PostGameLine = {
  champion: string; level: number; kills: number; deaths: number; assists: number;
  cs: number; damage: number; gold: number; vision: number; items: string[];
};
export type PostGame = { gameId: number; win: boolean; duration: number; me: PostGameLine; allies: PostGameLine[]; enemies: PostGameLine[] };

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const thousands = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1).replace('.', ',')} mil` : String(value));

function line(participant: NonNullable<MatchGame['participants']>[number], names: GameNames): PostGameLine {
  const stats = participant.stats ?? {};
  const items = [0, 1, 2, 3, 4, 5].map(slot => names.items.get(number(stats[`item${slot}`]))).filter((name): name is string => Boolean(name));
  return {
    champion: names.champions.get(number(participant.championId)) ?? 'Campeão',
    level: number(stats.champLevel),
    kills: number(stats.kills), deaths: number(stats.deaths), assists: number(stats.assists),
    cs: number(stats.totalMinionsKilled) + number(stats.neutralMinionsKilled),
    damage: number(stats.totalDamageDealtToChampions), gold: number(stats.goldEarned), vision: number(stats.visionScore),
    items,
  };
}

/** My line, my team and theirs, from a match-history game; null when I am not in it. */
export function postGameSummary(game: MatchGame, puuid: string, names: GameNames): PostGame | null {
  const participants = Array.isArray(game.participants) ? game.participants.slice(0, 12) : [];
  const mine = game.participantIdentities?.find(identity => identity.player?.puuid === puuid)?.participantId;
  const me = participants.find(participant => participant.participantId === mine);
  if (!me || !Number.isSafeInteger(game.gameId)) return null;
  return {
    gameId: game.gameId!,
    win: me.stats?.win === true,
    duration: number(game.gameDuration),
    me: line(me, names),
    allies: participants.filter(participant => participant !== me && participant.teamId === me.teamId).map(participant => line(participant, names)),
    enemies: participants.filter(participant => participant.teamId !== me.teamId).map(participant => line(participant, names)),
  };
}

const kda = (player: PostGameLine) => `${player.kills}/${player.deaths}/${player.assists}`;

/** Compact text for the assistant (a few hundred characters, not the raw JSON). */
export function postGameText(summary: PostGame, mode: string | null): string {
  const me = summary.me;
  return [
    `[Pós-jogo] ${summary.win ? 'Vitória' : 'Derrota'} em ${formatClock(summary.duration)}${mode ? ` · ${mode}` : ''}`,
    `Eu: ${me.champion} nível ${me.level} · ${kda(me)} · ${me.cs} CS · ${thousands(me.damage)} de dano · ${thousands(me.gold)} de ouro · visão ${me.vision}${me.items.length ? ` · itens: ${me.items.join(', ')}` : ''}`,
    `Aliados: ${summary.allies.map(player => `${player.champion} ${kda(player)} (${thousands(player.damage)} de dano)`).join(' · ')}`,
    `Inimigos: ${summary.enemies.map(player => `${player.champion} ${kda(player)} (${thousands(player.damage)} de dano${player.items.length ? `; ${player.items.slice(0, 3).join(', ')}` : ''})`).join(' · ')}`,
  ].join('\n');
}

/** Reads a finished match; the match history can take a little while to have it. */
export class PostGameReader {
  constructor(private readonly lcu: LcuClient, private readonly wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))) {}

  async read(gameId: number, names: GameNames, attempts = 12): Promise<PostGame | null> {
    const summoner = await this.lcu.request<{ puuid?: string }>('GET', '/lol-summoner/v1/current-summoner');
    if (!summoner?.puuid) return null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        // A match that just ended comes from Riot's servers and can take seconds.
        const game = await this.lcu.request<MatchGame>('GET', `/lol-match-history/v1/games/${gameId}`, undefined, { timeout: remoteTimeout });
        const summary = game ? postGameSummary(game, summoner.puuid, names) : null;
        if (summary) return summary;
      } catch { /* Not in the match history yet. */ }
      await this.wait(5000);
    }
    return null;
  }
}
