import type { AugmentStat, ChampionDetail, ChampionListEntry, ChampionRecord, GameIndex, MatchDetail, MatchSummary, Position, ProfileData, QueueGroup, SearchResult, TierList } from '../shared/contracts';
import { buildPool, hasAugments, hasPositions, queueGroup } from '../shared/queues';
import { kda, smoothedRate } from '../shared/stats-math';
import type { BuildAdvisor } from './builds/advisor';
import type { BuildLibrary } from './builds/library';
import type { GameData } from './data/game-data';
import { normalize } from './lcu/build-importer';
import type { MatchHistory, ParsedGame } from './lcu/match-history';
import type { Players } from './lcu/players';
import type { Benchmarks } from './live/live-view';
import { matchDetail } from './post-game/report';
import { augmentSamples, benchmarkCurve, matchups, minGamesFor, positionsOf, ranked, sampleOf, StatsIndex, synergies, tierList, type Curve } from './stats/aggregate';
import type { StatsStore } from './stats/store';

type Deps = {
  store: StatsStore;
  data: GameData;
  players: Players;
  history: MatchHistory;
  library: BuildLibrary;
  advisor: BuildAdvisor;
  /** Localized queue name, from the client's queue list. */
  queueName(queueId: number): string | null;
};

/** A player's line of a match from their history list. */
export function matchSummary(game: ParsedGame, puuid: string | null): MatchSummary | null {
  const line = game.participants.find(participant => puuid && participant.puuid === puuid) ?? (game.participants.length === 1 ? game.participants[0] : null);
  if (!line) return null;
  return {
    gameId: game.gameId, queueId: game.queueId, group: queueGroup(game.queueId, game.mode), queueName: null, at: game.createdAt, duration: game.duration, win: line.win, remake: game.remake,
    championId: line.championId, kills: line.kills, deaths: line.deaths, assists: line.assists, cs: line.cs, gold: line.gold, damage: line.damage, vision: line.vision, level: line.level,
    items: line.items, trinket: line.trinket, spells: line.spells, keystone: line.perks[0] ?? null, subStyle: line.subStyle, augments: line.augments, position: line.position,
  };
}

export function championRecords(matches: MatchSummary[]): ChampionRecord[] {
  const byChampion = new Map<number, MatchSummary[]>();
  for (const match of matches) if (!match.remake) byChampion.set(match.championId, [...(byChampion.get(match.championId) ?? []), match]);
  return [...byChampion].map(([championId, games]) => {
    const sum = (key: 'kills' | 'deaths' | 'assists' | 'cs') => games.reduce((total, game) => total + game[key], 0);
    const minutes = games.reduce((total, game) => total + game.duration / 60, 0);
    return { championId, sample: { games: games.length, wins: games.filter(game => game.win).length }, kills: sum('kills'), deaths: sum('deaths'), assists: sum('assists'), csPerMin: minutes ? sum('cs') / minutes : 0 };
  }).sort((a, b) => b.sample.games - a.sample.games);
}

/** What the pages ask for: profiles and matches from the client, statistics from the local store. */
export class DataService {
  private index: { version: number; value: StatsIndex } | null = null;

  constructor(private readonly deps: Deps) {}

  /** The statistics index, rebuilt when matches were added. */
  statsIndex(): StatsIndex {
    const version = this.deps.store.dataVersion();
    if (this.index?.version !== version) this.index = { version, value: new StatsIndex(this.deps.store.all()) };
    return this.index.value;
  }

  gameIndex(): Promise<GameIndex> { return this.deps.data.index(); }

  async profile(target: { puuid?: string; riotId?: string } = {}): Promise<ProfileData> {
    const me = await this.deps.players.me().catch(() => null);
    let player = me;
    if (target.puuid && target.puuid !== me?.puuid) player = await this.deps.players.byPuuid(target.puuid);
    else if (target.riotId) player = await this.deps.players.byRiotId(target.riotId);
    if (!player) throw new Error(target.riotId ? `Não encontrei “${target.riotId}”. Confira o nome e a tag (Nome#TAG).` : 'Abra o cliente do League para ver perfis.');
    const isMe = player.puuid === me?.puuid;
    const [ranks, games] = await Promise.all([
      this.deps.players.ranks(isMe ? null : player.puuid),
      (isMe ? this.deps.history.mine(0, 20) : this.deps.history.list(player.puuid, 0, 20)).catch(() => [] as ParsedGame[]),
    ]);
    const matches = games.map(game => matchSummary(game, player!.puuid)).filter((match): match is MatchSummary => match !== null)
      .map(match => ({ ...match, queueName: this.deps.queueName(match.queueId) })).sort((a, b) => b.at - a.at);
    const counted = matches.filter(match => !match.remake);
    const minutes = counted.reduce((total, match) => total + match.duration / 60, 0);
    const sum = (key: 'kills' | 'deaths' | 'assists' | 'cs') => counted.reduce((total, match) => total + match[key], 0);
    return {
      puuid: player.puuid, name: player.name, tag: player.tag, level: player.level, iconId: player.iconId, isMe,
      ranks, matches, champions: championRecords(matches),
      summary: { games: counted.length, wins: counted.filter(match => match.win).length, kills: sum('kills'), deaths: sum('deaths'), assists: sum('assists'), csPerMin: minutes ? sum('cs') / minutes : 0 },
    };
  }

  async match(gameId: number, puuid?: string): Promise<MatchDetail> {
    if (!Number.isSafeInteger(gameId) || gameId <= 0) throw new Error('Partida inválida.');
    const game = await this.deps.history.game(gameId);
    if (!game) throw new Error('Partida não encontrada no histórico do cliente.');
    const timeline = await this.deps.history.timeline(gameId).catch(() => null);
    const viewer = puuid ?? (await this.deps.players.me().catch(() => null))?.puuid ?? null;
    const mine = game.participants.find(participant => viewer && participant.puuid === viewer);
    const group = queueGroup(game.queueId, game.mode);
    const curve = mine ? this.curve(mine.championId, group, mine.position, false) : null;
    return { ...matchDetail(game, timeline, viewer, curve), queueName: this.deps.queueName(game.queueId) };
  }

  async champions(group: QueueGroup): Promise<ChampionListEntry[]> {
    const data = await this.deps.data.load();
    if (!data) return [];
    const index = this.statsIndex();
    const pool = [group];
    const games = index.games(pool, index.patchWindow(pool)).length;
    const tiers = new Map(tierList(index, pool, null, minGamesFor(games)).entries.map(entry => [entry.championId, entry]));
    return data.champions.map(champion => {
      const entries = index.entries(champion.id, { pool });
      const tier = tiers.get(champion.id);
      return {
        id: champion.id, name: champion.name, alias: champion.alias, roles: champion.roles,
        sample: entries.length ? sampleOf(entries) : null, pickRate: tier?.pickRate ?? (games ? entries.length / games : null), tier: tier?.tier ?? null,
        positions: positionsOf(entries).map(item => item.position).slice(0, 2),
      };
    }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  async champion(championId: number, group: QueueGroup, position: Position | null): Promise<ChampionDetail> {
    const statics = await this.deps.data.champion(championId);
    const listed = this.deps.data.current()?.champions.find(champion => champion.id === championId);
    if (!statics && !listed) throw new Error('Campeão não encontrado nos dados do jogo.');
    const index = this.statsIndex();
    const pool = buildPool(group);
    const lane = hasPositions(group) ? position : null;
    const all = index.entries(championId, { pool });
    const entries = lane ? index.entries(championId, { pool, position: lane }) : all;
    const games = index.games(pool, index.patchWindow(pool)).length;
    const tier = tierList(index, pool, lane, minGamesFor(games)).entries.find(entry => entry.championId === championId) ?? null;
    const byLane = Boolean(lane) && entries.some(entry => entry.player.opp);
    const counters = matchups(entries, byLane).filter(row => row.sample.games >= 2).sort((a, b) => smoothedRate(a.sample) - smoothedRate(b.sample)).slice(0, 10);
    const best = matchups(entries, byLane).filter(row => row.sample.games >= 2).sort((a, b) => smoothedRate(b.sample) - smoothedRate(a.sample)).slice(0, 10);
    const allies = synergies(entries).filter(row => row.sample.games >= 2).sort((a, b) => smoothedRate(b.sample) - smoothedRate(a.sample)).slice(0, 8);
    const mine = index.entries(championId, { pool, mine: true, patches: null });
    const minutes = mine.reduce((total, entry) => total + entry.game.dur / 60, 0);
    const sum = (key: 'k' | 'd' | 'a' | 'cs') => mine.reduce((total, entry) => total + entry.player[key], 0);
    const [suggestion, library] = await Promise.all([
      this.deps.advisor.forChampion(championId, group, lane).catch(() => null),
      this.deps.library.list().then(builds => builds.filter(build => build.championId === championId)),
    ]);
    return {
      id: championId, name: statics?.name ?? listed!.name, alias: statics?.alias ?? listed!.alias, title: statics?.title ?? '', roles: statics?.roles ?? listed?.roles ?? [],
      damageType: statics?.damageType ?? null, difficulty: statics?.difficulty ?? null, abilities: statics?.abilities ?? [],
      group, position: lane, positions: positionsOf(all),
      sample: entries.length ? sampleOf(entries) : null, pickRate: tier?.pickRate ?? null, tier: tier?.tier ?? null,
      suggestion, riot: suggestion?.alternatives.runes.filter(option => option.source === 'riot') ?? [],
      counters: [...counters, ...best.filter(row => !counters.includes(row))],
      synergies: allies,
      personal: mine.length ? { ...sampleOf(mine), kda: kda(sum('k'), sum('d'), sum('a')), csPerMin: minutes ? sum('cs') / minutes : 0 } : null,
      library, patch: index.patchWindow(pool)[0] ?? this.deps.data.current()?.patch ?? null,
    };
  }

  tierList(group: QueueGroup, position: Position | null): TierList {
    const index = this.statsIndex();
    const pool = [group];
    const lane = hasPositions(group) ? position : null;
    const games = index.games(pool, index.patchWindow(pool)).length;
    const minGames = minGamesFor(games);
    const list = tierList(index, pool, lane, minGames);
    return { group, position: lane, patch: list.patches[0] ?? null, games: list.games, minGames, entries: list.entries };
  }

  async augments(group: QueueGroup, championId: number | null = null): Promise<AugmentStat[]> {
    if (!hasAugments(group)) return [];
    const data = await this.deps.data.load();
    const index = this.statsIndex();
    const pool = [group];
    const entries = championId
      ? index.entries(championId, { pool })
      : index.games(pool, index.patchWindow(pool)).flatMap(game => game.p.map(player => ({ game, player, group })));
    const names = new Map((data?.augments ?? []).map(augment => [augment.id, augment]));
    return ranked(augmentSamples(entries), championId ? 3 : 8).map(row => {
      const augment = names.get(row.id);
      return { id: row.id, name: augment?.name ?? `Aprimoramento ${row.id}`, rarity: augment?.rarity ?? null, icon: augment?.icon ?? null, sample: row.sample, tier: row.tier };
    });
  }

  async search(query: string): Promise<SearchResult> {
    const text = typeof query === 'string' ? query.trim().slice(0, 40) : '';
    if (!text) return { champions: [], player: null };
    const data = await this.deps.data.load();
    const wanted = normalize(text);
    const champions = (data?.champions ?? [])
      .map(champion => ({ champion, at: normalize(champion.name).indexOf(wanted) }))
      .filter(item => item.at >= 0 || normalize(item.champion.alias).includes(wanted))
      .sort((a, b) => (a.at === -1 ? 99 : a.at) - (b.at === -1 ? 99 : b.at) || a.champion.name.localeCompare(b.champion.name, 'pt-BR'))
      .slice(0, 8).map(({ champion }) => ({ id: champion.id, name: champion.name }));
    const player = text.includes('#') ? await this.deps.players.byRiotId(text).catch(() => null) : null;
    return { champions, player: player ? { puuid: player.puuid, name: player.name, tag: player.tag } : null };
  }

  /** CS and gold by minute: everyone's with this champion (in this lane when known) or my own games. */
  curve(championId: number, group: QueueGroup, position: Position | null, mine: boolean): Curve | null {
    const index = this.statsIndex();
    const pool = buildPool(group);
    const lane = hasPositions(group) ? position : null;
    const entries = index.entries(championId, { pool, position: lane, mine, patches: mine ? null : undefined });
    const curve = benchmarkCurve(entries.length >= 8 || mine ? entries : index.entries(championId, { pool, mine }));
    return curve.cs.some(value => value !== null) ? curve : null;
  }

  /** Benchmarks for the in-game coach: by champion name, as the live data reports it. */
  async benchmarks(champion: string, group: QueueGroup, position: Position | null): Promise<Benchmarks> {
    const data = await this.deps.data.load();
    const id = data?.champions.find(item => normalize(item.name) === normalize(champion))?.id;
    if (!id) return { all: null, mine: null };
    return { all: this.curve(id, group, position, false), mine: this.curve(id, group, position, true) };
  }
}
