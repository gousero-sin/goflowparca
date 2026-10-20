import { emptyDetails, type ChampSelectInfo, type ClientDetails, type GameInfo, type PickSlot, type QueueSearch, type ReadyCheckInfo, type Summoner } from '../../shared/contracts';
import { positionKey } from '../../shared/queues';

type LcuClient = { request<T>(method: string, path: string, body?: unknown): Promise<T> };
type GameflowSession = {
  map?: { id?: number; gameMode?: string };
  gameData?: { gameId?: number; queue?: { id?: number; name?: string; mapId?: number; gameMode?: string } };
};
type TeamMember = {
  cellId?: number; championId?: number; championPickIntent?: number; assignedPosition?: string;
  puuid?: string; gameName?: string; tagLine?: string; nameVisibilityType?: string; spell1Id?: number; spell2Id?: number;
};
type PickAction = { type?: string; completed?: boolean; actorCellId?: number; championId?: number };
type ChampSelectSession = {
  localPlayerCellId?: number; myTeam?: TeamMember[]; theirTeam?: TeamMember[];
  actions?: PickAction[][]; timer?: { phase?: string; adjustedTimeLeftInPhase?: number }; gameId?: number; id?: string;
  benchChampions?: Array<{ championId?: number }>; benchChampionIds?: number[]; benchEnabled?: boolean;
  bans?: { myTeamBans?: number[]; theirTeamBans?: number[] };
};

/** Finalization, or every pick action done: nobody can change champion anymore. */
function lineupComplete(session: ChampSelectSession): boolean {
  if (session.timer?.phase === 'FINALIZATION') return true;
  const picks = (Array.isArray(session.actions) ? session.actions.flat() : []).filter(action => action?.type === 'pick');
  return picks.length > 0 && picks.every(action => action.completed);
}

const positions: Record<string, string> = {
  top: 'Topo', jungle: 'Selva', middle: 'Meio', bottom: 'Atirador', utility: 'Suporte',
};

export function positionName(raw: string | undefined): string | null {
  return raw ? positions[raw.toLowerCase()] ?? null : null;
}

const validId = (value: unknown): number | null => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null);

function slot(member: TeamMember, isMe: boolean, names: Map<number, string>): PickSlot {
  const championId = validId(member.championId) ?? validId(member.championPickIntent);
  const hidden = member.nameVisibilityType === 'HIDDEN';
  const puuid = typeof member.puuid === 'string' && /^[\w-]{20,100}$/.test(member.puuid) ? member.puuid : null;
  const name = !hidden && member.gameName ? `${member.gameName}${member.tagLine ? `#${member.tagLine}` : ''}` : null;
  const spells = validId(member.spell1Id) && validId(member.spell2Id) ? [member.spell1Id!, member.spell2Id!] as [number, number] : null;
  return { cellId: Number(member.cellId ?? -1), championId, champion: championId ? names.get(championId) ?? null : null, position: positionKey(member.assignedPosition), isMe, puuid, name, spells };
}

/**
 * My pick is final when my pick action is done. Modes without pick actions (ARAM, ARAM: Desordem)
 * hand a champion out: it counts as mine as soon as there is one, and a swap changes it.
 */
function myPickLocked(session: ChampSelectSession, me: TeamMember | undefined): boolean {
  const mine = (Array.isArray(session.actions) ? session.actions.flat() : []).filter(action => action?.type === 'pick' && action.actorCellId === session.localPlayerCellId);
  if (mine.length) return mine.every(action => action.completed);
  const anyPick = (Array.isArray(session.actions) ? session.actions.flat() : []).some(action => action?.type === 'pick');
  return !anyPick && validId(me?.championId) !== null;
}

export function champSelectInfo(session: ChampSelectSession, names: Map<number, string>): ChampSelectInfo {
  const name = (id: number | undefined) => (id && id > 0 ? names.get(id) ?? null : null);
  const myTeam = Array.isArray(session.myTeam) ? session.myTeam : [];
  const theirTeam = Array.isArray(session.theirTeam) ? session.theirTeam : [];
  const me = myTeam.find(member => member.cellId === session.localPlayerCellId);
  const allies = myTeam
    .filter(member => member !== me)
    .map(member => name(member.championId))
    .filter((value): value is string => value !== null);
  const enemies = theirTeam.map(member => name(member.championId)).filter((value): value is string => value !== null);
  const bench = [
    ...(Array.isArray(session.benchChampions) ? session.benchChampions.map(item => validId(item?.championId)) : []),
    ...(Array.isArray(session.benchChampionIds) ? session.benchChampionIds.map(validId) : []),
  ].filter((value): value is number => value !== null);
  const banActions = (Array.isArray(session.actions) ? session.actions.flat() : []).filter(action => action?.type === 'ban' && action.completed).map(action => validId(action.championId));
  const bans = [...new Set([...(session.bans?.myTeamBans ?? []), ...(session.bans?.theirTeamBans ?? []), ...banActions].map(validId).filter((value): value is number => value !== null))];
  const timeLeft = session.timer?.adjustedTimeLeftInPhase;
  return {
    champion: name(me?.championId) ?? name(me?.championPickIntent),
    position: positionName(me?.assignedPosition),
    allies,
    enemies,
    complete: lineupComplete(session),
    sessionKey: session.gameId ? String(session.gameId) : session.id ?? null,
    championId: validId(me?.championId) ?? validId(me?.championPickIntent),
    locked: myPickLocked(session, me),
    positionKey: positionKey(me?.assignedPosition),
    myTeam: myTeam.slice(0, 5).map(member => slot(member, member === me, names)),
    theirTeam: theirTeam.slice(0, 5).map(member => slot(member, false, names)),
    bench: [...new Set(bench)].slice(0, 12),
    bans,
    timerPhase: typeof session.timer?.phase === 'string' ? session.timer.phase : null,
    timeLeft: typeof timeLeft === 'number' && Number.isFinite(timeLeft) ? Math.max(0, Math.round(timeLeft / 1000)) : null,
  };
}

/** Queue, map and mode of the current lobby or game; null when the client reports none. */
export function gameInfo(session: GameflowSession | null | undefined): GameInfo | null {
  const id = (value: unknown) => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null);
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const queue = session?.gameData?.queue;
  const info: GameInfo = {
    gameId: id(session?.gameData?.gameId),
    queueId: id(queue?.id),
    queueName: text(queue?.name),
    mapId: id(session?.map?.id) ?? id(queue?.mapId),
    gameMode: text(session?.map?.gameMode) ?? text(queue?.gameMode),
  };
  return info.queueId !== null || info.mapId !== null ? info : null;
}

/**
 * Read-only view of the League client used to enrich the interface and the assistant context.
 * Every read is best-effort: a failing endpoint yields `null` and never affects queue control.
 */
export class ClientDetailsReader {
  private summoner: Summoner | null = null;
  private patch: string | null = null;
  private champions: Map<number, string> | null = null;

  constructor(private readonly lcu: LcuClient) {}

  async read(phase: string): Promise<ClientDetails> {
    if (phase === 'Offline') {
      this.summoner = null;
      this.patch = null;
      return emptyDetails();
    }
    this.summoner ??= await this.safe(() => this.readSummoner());
    this.patch ??= await this.safe(() => this.readPatch());
    return {
      phase,
      summoner: this.summoner,
      patch: this.patch,
      lobbyQueueId: phase === 'Lobby' ? await this.safe(() => this.readLobbyQueue()) : null,
      search: phase === 'Matchmaking' ? await this.safe(() => this.readSearch()) : null,
      readyCheck: phase === 'ReadyCheck' ? await this.safe(() => this.readReadyCheck()) : null,
      champSelect: phase === 'ChampSelect' ? await this.safe(() => this.readChampSelect()) : null,
      game: phase === 'None' ? null : await this.safe(() => this.readGame()),
    };
  }

  /** Champion names by id, once per client run. */
  async championNames(): Promise<Map<number, string>> {
    if (!this.champions) {
      const list = await this.lcu.request<Array<{ id?: number; name?: string }>>('GET', '/lol-game-data/assets/v1/champion-summary.json');
      if (!Array.isArray(list)) return new Map();
      this.champions = new Map(list.filter(item => typeof item.id === 'number' && item.id > 0 && item.name).map(item => [item.id!, item.name!]));
    }
    return this.champions;
  }

  private async readGame(): Promise<GameInfo | null> {
    return gameInfo(await this.lcu.request<GameflowSession>('GET', '/lol-gameflow/v1/session'));
  }

  private async readSummoner(): Promise<Summoner | null> {
    const raw = await this.lcu.request<{ gameName?: string; tagLine?: string; displayName?: string; summonerLevel?: number; puuid?: string; profileIconId?: number }>('GET', '/lol-summoner/v1/current-summoner');
    const name = raw?.gameName || raw?.displayName;
    if (!name) return null;
    const summoner: Summoner = { name, tag: raw.tagLine || null, level: Number.isSafeInteger(raw.summonerLevel) ? Number(raw.summonerLevel) : 0 };
    if (typeof raw.puuid === 'string' && raw.puuid) summoner.puuid = raw.puuid;
    if (Number.isSafeInteger(raw.profileIconId)) summoner.iconId = Number(raw.profileIconId);
    return summoner;
  }

  private async readPatch(): Promise<string | null> {
    const raw = await this.lcu.request<unknown>('GET', '/lol-patch/v1/game-version');
    if (typeof raw !== 'string') return null;
    const match = /^(\d+)\.(\d+)/.exec(raw);
    return match ? `${match[1]}.${match[2]}` : null;
  }

  private async readLobbyQueue(): Promise<number | null> {
    const raw = await this.lcu.request<{ gameConfig?: { queueId?: number } }>('GET', '/lol-lobby/v2/lobby');
    const id = raw?.gameConfig?.queueId;
    return Number.isSafeInteger(id) && Number(id) > 0 ? Number(id) : null;
  }

  private async readSearch(): Promise<QueueSearch | null> {
    const raw = await this.lcu.request<{ timeInQueue?: number; estimatedQueueTime?: number }>('GET', '/lol-matchmaking/v1/search');
    if (typeof raw?.timeInQueue !== 'number') return null;
    const estimate = raw.estimatedQueueTime;
    return { timeInQueue: Math.max(0, Math.floor(raw.timeInQueue)), estimatedTime: typeof estimate === 'number' && estimate > 0 ? Math.round(estimate) : null };
  }

  private async readReadyCheck(): Promise<ReadyCheckInfo | null> {
    const raw = await this.lcu.request<{ playerResponse?: string; timer?: number }>('GET', '/lol-matchmaking/v1/ready-check');
    const response = raw?.playerResponse === 'Accepted' ? 'accepted' : raw?.playerResponse === 'Declined' ? 'declined' : 'none';
    const info: ReadyCheckInfo = { response };
    if (typeof raw?.timer === 'number' && Number.isFinite(raw.timer)) info.timer = Math.max(0, Math.round(raw.timer));
    return info;
  }

  private async readChampSelect(): Promise<ChampSelectInfo | null> {
    const champions = await this.championNames();
    if (!champions.size) return null;
    const session = await this.lcu.request<ChampSelectSession>('GET', '/lol-champ-select/v1/session');
    return session ? champSelectInfo(session, champions) : null;
  }

  private async safe<T>(read: () => Promise<T | null>): Promise<T | null> {
    try { return await read(); }
    catch { return null; }
  }
}
