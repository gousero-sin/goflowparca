import type { AugmentStat, ChampionDetail, ChampionListEntry, ChampionRecord, ChampSelectInfo, GameIndex, GameInfo, MatchDetail, MatchSummary, MatchupRow, PickSuggestion, PickSuggestions, Position, ProfileData, QueueGroup, Sample, SearchResult, Tier, TierList, TierListEntry } from '../shared/contracts';
import { buildPool, groupLabels, hasAugments, hasPositions, positionLabels, queueGroup } from '../shared/queues';
import { kda, percent, smoothedRate, winRate } from '../shared/stats-math';
import type { BuildAdvisor } from './builds/advisor';
import type { BuildLibrary } from './builds/library';
import type { OpggClient } from './builds/opgg';
import { guessLanes } from './builds/suggest';
import type { GameData } from './data/game-data';
import { normalize } from './lcu/build-importer';
import type { MatchHistory, ParsedGame } from './lcu/match-history';
import type { Players } from './lcu/players';
import { AugmentCatalog, type AugmentEvidence } from './live/augment-offer';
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
  /** OP.GG's tier lists, rates and counters; without it, the local statistics only. */
  opgg?: Pick<OpggClient, 'laneMeta' | 'aramTiers' | 'build'> & Partial<Pick<OpggClient, 'aramAugments'>>;
  /** Champions I can pick in this champion select (owned or free), when the client says. */
  pickable?(): Promise<number[] | null>;
};

const wr = (sample: Sample | null | undefined) => winRate(sample) ?? 0.5;
const tierOrder: Tier[] = ['S+', 'S', 'A', 'B', 'C', 'D'];
const tierPoints: Record<Tier, number> = { 'S+': 5, S: 4, A: 3, B: 2, C: 1, D: 0 };
const byTier = (a: TierListEntry, b: TierListEntry) => tierOrder.indexOf(a.tier) - tierOrder.indexOf(b.tier) || wr(b.sample) - wr(a.sample);
/** OP.GG has builds and tiers for these; Arena and rotating modes stay local. */
const opggGroup = (group: QueueGroup) => group === 'ranked' || group === 'normal' || group === 'aram' || group === 'mayhem';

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
  private mayhemAugments: { version: number; all: Map<number, Sample>; players: number; baseline: number } | null = null;
  private catalog: { version: number; patch: string; value: AugmentCatalog } | null = null;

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
    const opgg = await this.opggTiers(group).catch(() => null);
    if (opgg?.length) {
      const rows = new Map<number, TierListEntry[]>();
      for (const entry of opgg) rows.set(entry.championId, [...(rows.get(entry.championId) ?? []), entry]);
      return data.champions.map(champion => {
        const lanes = [...(rows.get(champion.id) ?? [])].sort((a, b) => b.sample.games - a.sample.games);
        const best = [...lanes].sort(byTier)[0];
        const sample = lanes.length ? { games: lanes.reduce((sum, row) => sum + row.sample.games, 0), wins: lanes.reduce((sum, row) => sum + row.sample.wins, 0) } : null;
        return {
          id: champion.id, name: champion.name, alias: champion.alias, roles: champion.roles, sample,
          pickRate: lanes.length ? lanes.reduce((sum, row) => sum + row.pickRate, 0) : null, tier: best?.tier ?? null,
          positions: lanes.map(row => row.position).filter((position): position is Position => position !== null).slice(0, 2),
        };
      }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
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
    const alias = statics?.alias ?? listed?.alias ?? null;
    const [suggestion, library, opgg] = await Promise.all([
      this.deps.advisor.forChampion(championId, group, lane).catch(() => null),
      this.deps.library.list().then(builds => builds.filter(build => build.championId === championId)),
      // The same request the build made: OP.GG's answer is cached.
      alias && this.deps.opgg && opggGroup(group) ? this.deps.opgg.build(alias, group, lane).catch(() => null) : Promise.resolve(null),
    ]);
    const summary = opgg?.summary?.games ? opgg.summary : null;
    const opggCounters: MatchupRow[] = [...(opgg?.counters.weak ?? []), ...(opgg?.counters.strong ?? [])].map(row => ({ championId: row.championId, sample: { games: row.games, wins: row.wins } }));
    if (summary) {
      const lanes = hasPositions(group) ? (await this.opggTiers(group).catch(() => null) ?? []).filter(entry => entry.championId === championId && entry.position) : [];
      return {
        id: championId, name: statics?.name ?? listed!.name, alias: statics?.alias ?? listed!.alias, title: statics?.title ?? '', roles: statics?.roles ?? listed?.roles ?? [],
        damageType: statics?.damageType ?? null, difficulty: statics?.difficulty ?? null, abilities: statics?.abilities ?? [],
        group, position: lane, positions: lanes.length ? lanes.map(entry => ({ position: entry.position!, games: entry.sample.games })).sort((a, b) => b.games - a.games) : positionsOf(all),
        sample: { games: summary.games, wins: Math.round(summary.games * (summary.winRate ?? 0.5)) }, pickRate: summary.pickRate, tier: summary.tier,
        suggestion, riot: suggestion?.alternatives.runes.filter(option => option.source === 'riot') ?? [],
        counters: opggCounters.length ? opggCounters : [...counters, ...best.filter(row => !counters.includes(row))],
        synergies: allies,
        personal: mine.length ? { ...sampleOf(mine), kda: kda(sum('k'), sum('d'), sum('a')), csPerMin: minutes ? sum('cs') / minutes : 0 } : null,
        library, patch: this.deps.data.current()?.patch ?? index.patchWindow(pool)[0] ?? null, source: 'opgg',
      };
    }
    return {
      id: championId, name: statics?.name ?? listed!.name, alias: statics?.alias ?? listed!.alias, title: statics?.title ?? '', roles: statics?.roles ?? listed?.roles ?? [],
      damageType: statics?.damageType ?? null, difficulty: statics?.difficulty ?? null, abilities: statics?.abilities ?? [],
      group, position: lane, positions: positionsOf(all),
      sample: entries.length ? sampleOf(entries) : null, pickRate: tier?.pickRate ?? null, tier: tier?.tier ?? null,
      suggestion, riot: suggestion?.alternatives.runes.filter(option => option.source === 'riot') ?? [],
      counters: [...counters, ...best.filter(row => !counters.includes(row))],
      synergies: allies,
      personal: mine.length ? { ...sampleOf(mine), kda: kda(sum('k'), sum('d'), sum('a')), csPerMin: minutes ? sum('cs') / minutes : 0 } : null,
      library, patch: index.patchWindow(pool)[0] ?? this.deps.data.current()?.patch ?? null, source: 'local',
    };
  }

  /** OP.GG's tiers of a mode, best first: every lane on the Rift; ARAM's for ARAM: Desordem. Null where OP.GG has none. */
  private async opggTiers(group: QueueGroup): Promise<TierListEntry[] | null> {
    const opgg = this.deps.opgg;
    if (!opgg || !opggGroup(group)) return null;
    if (hasPositions(group)) {
      const meta = await opgg.laneMeta();
      return meta.length ? meta.map(entry => ({
        championId: entry.championId, position: entry.position, sample: { games: entry.games, wins: entry.wins }, pickRate: entry.pickRate, banRate: entry.banRate, tier: entry.tier,
      })).sort(byTier) : null;
    }
    const data = await this.deps.data.load();
    if (!data) return null;
    const aram = await opgg.aramTiers(data.champions.map(champion => ({ id: champion.id, alias: champion.alias })));
    const entries = aram.flatMap(entry => entry.tier ? [{
      championId: entry.championId, position: null, sample: { games: entry.games, wins: Math.round(entry.games * (entry.winRate ?? 0.5)) },
      pickRate: entry.pickRate ?? 0, banRate: entry.banRate ?? 0, tier: entry.tier,
    }] : []);
    return entries.length ? entries.sort(byTier) : null;
  }

  async tierList(group: QueueGroup, position: Position | null): Promise<TierList> {
    const lane = hasPositions(group) ? position : null;
    const opgg = await this.opggTiers(group).catch(() => null);
    if (opgg) {
      return {
        group, position: lane, patch: this.deps.data.current()?.patch ?? null, games: 0, minGames: 0, source: 'opgg',
        entries: lane ? opgg.filter(entry => entry.position === lane) : opgg,
        note: group === 'mayhem' ? 'O OP.GG não tem o ARAM: Desordem: estes são os tiers do ARAM.' : null,
      };
    }
    const index = this.statsIndex();
    const pool = [group];
    const games = index.games(pool, index.patchWindow(pool)).length;
    const minGames = minGamesFor(games);
    const list = tierList(index, pool, lane, minGames);
    return { group, position: lane, patch: list.patches[0] ?? null, games: list.games, minGames, entries: list.entries, source: 'local', note: null };
  }

  /**
   * Champions to pick on the Rift: OP.GG's strongest in my lane, what beats my lane opponent, and my own
   * results, without champions taken, banned or that I cannot pick. Null outside the Rift (ARAM has the bench).
   */
  async picks(pick: ChampSelectInfo | null, game: GameInfo | null): Promise<PickSuggestions | null> {
    const group = queueGroup(game?.queueId, game?.gameMode);
    if (!pick || !hasPositions(group)) return null;
    const data = await this.deps.data.load();
    if (!data) return null;
    const index = this.statsIndex();
    const pool = buildPool(group);
    const mineByLane = new Map<Position, number>();
    for (const champion of data.champions) for (const entry of index.entries(champion.id, { pool, mine: true, patches: null })) if (entry.player.pos) mineByLane.set(entry.player.pos, (mineByLane.get(entry.player.pos) ?? 0) + 1);
    const lane = pick.positionKey ?? [...mineByLane].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const slots = [...(pick.myTeam ?? []), ...(pick.theirTeam ?? [])];
    const taken = new Set<number>([...(pick.bans ?? []), ...slots.filter(slot => !slot.isMe && slot.championId).map(slot => slot.championId!)]);
    const enemies = (pick.theirTeam ?? []).filter(slot => slot.championId);
    let opponentId = lane ? enemies.find(slot => slot.position === lane)?.championId ?? null : null;
    if (lane && !opponentId) for (const [id, guess] of guessLanes(enemies.map(slot => slot.championId!), index, pool)) if (guess === lane) opponentId = id;
    const name = (id: number) => data.champions.find(champion => champion.id === id)?.name ?? String(id);
    const key = `${pick.sessionKey ?? ''}:${lane ?? ''}:${opponentId ?? ''}:${[...taken].sort((a, b) => a - b).join(',')}`;

    const [meta, pickable, opponent] = await Promise.all([
      this.opggTiers(group).catch(() => null),
      this.deps.pickable?.().catch(() => null) ?? Promise.resolve(null),
      opponentId && lane && this.deps.opgg ? this.deps.opgg.build(data.champions.find(champion => champion.id === opponentId)?.alias ?? '', group, lane).catch(() => null) : Promise.resolve(null),
    ]);
    const source = meta ? 'opgg' as const : 'local' as const;
    const tiers = meta ?? tierList(index, pool, lane, minGamesFor(index.games(pool, index.patchWindow(pool)).length)).entries;
    const inLane = tiers.filter(entry => !lane || entry.position === lane || entry.position === null);
    // Lane opponents that beat my opponent: in its counters, its wins are their losses.
    const beats = new Map((opponent?.counters.weak ?? []).map(row => [row.championId, { games: row.games, wins: row.games - row.wins }]));
    const candidates = new Set<number>([...inLane.map(entry => entry.championId), ...beats.keys()]);
    const can = pickable && pickable.length ? new Set(pickable) : null;
    const picks: PickSuggestion[] = [];
    for (const championId of candidates) {
      if (taken.has(championId) || championId === opponentId || (can && !can.has(championId))) continue;
      const entry = inLane.find(row => row.championId === championId) ?? null;
      if (entry?.tier === 'D') continue;
      const reasons: string[] = [];
      let score = 0;
      if (entry) {
        score += tierPoints[entry.tier] * 10 + (wr(entry.sample) - 0.5) * 100;
        reasons.push(`Tier ${entry.tier}${lane ? ` no ${positionLabels[lane]}` : ` em ${groupLabels[group]}`} (${source === 'opgg' ? 'OP.GG' : 'local'}, ${percent(wr(entry.sample), 0)})`);
      }
      const counter = beats.get(championId);
      if (counter && opponentId) {
        // Pulled toward 50% by the sample, so a few lucky games do not top a meta pick.
        score += 15 + (smoothedRate(counter, 0.5, 50) - 0.5) * 200;
        reasons.push(`Bom contra ${name(opponentId)}: ${percent(wr(counter), 0)} em ${counter.games.toLocaleString('pt-BR')} jogos`);
      }
      const mine = index.entries(championId, { pool, mine: true, patches: null });
      if (mine.length >= 3) {
        const sample = sampleOf(mine);
        score += 5 + (wr(sample) - 0.5) * 30 + Math.min(mine.length, 20) / 4;
        reasons.push(`Você: ${percent(wr(sample), 0)} em ${mine.length} jogos`);
      }
      if (!reasons.length) continue;
      picks.push({ championId, position: lane, tier: entry?.tier ?? null, sample: entry?.sample ?? counter ?? null, reasons, score });
    }
    picks.sort((a, b) => b.score - a.score);
    const note = !lane ? 'Sem rota definida: sugestões de todas as rotas.' : !pick.positionKey ? `Rota ${positionLabels[lane]}, a que você mais joga.` : null;
    return { key, position: lane, opponentId, source, picks: picks.slice(0, 6), note };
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

  /** Everyone's games with each augment of ARAM: Desordem in the current patches. */
  private mayhemSamples(): { all: Map<number, Sample>; players: number; baseline: number } {
    const version = this.deps.store.dataVersion();
    if (this.mayhemAugments?.version === version) return this.mayhemAugments;
    const index = this.statsIndex();
    const pool: QueueGroup[] = ['mayhem'];
    const patches = index.patchWindow(pool);
    const entries = index.games(pool, patches.length ? patches : null).flatMap(game => game.p.filter(player => player.au?.length).map(player => ({ game, player, group: 'mayhem' as const })));
    const wins = entries.reduce((total, entry) => total + entry.player.w, 0);
    this.mayhemAugments = { version, all: new Map(augmentSamples(entries).map(row => [row.id, row.sample])), players: entries.length, baseline: entries.length ? wins / entries.length : 0.5 };
    return this.mayhemAugments;
  }

  /** What rates the augment cards offered in a match of ARAM: Desordem: local games and OP.GG's tiers for the champion. */
  async augmentEvidence(championId: number | null): Promise<AugmentEvidence> {
    const { all, players, baseline } = this.mayhemSamples();
    const mine = championId ? this.statsIndex().entries(championId, { pool: ['mayhem'] }).filter(entry => entry.player.au?.length) : [];
    const opgg = championId ? await this.deps.opgg?.aramAugments?.(championId).catch(() => null) ?? null : null;
    return { all, players, baseline, champion: new Map(augmentSamples(mine).map(row => [row.id, row.sample])), championPlayers: mine.length, opgg };
  }

  /**
   * The augment names to look for on the cards. Arena and ARAM: Desordem repeat names under different
   * ids: the id players pick in this mode wins, then the mode's own (ARAM_ names, Kiwi icons).
   */
  async augmentCatalog(): Promise<AugmentCatalog | null> {
    const data = await this.deps.data.load();
    if (!data?.augments.length) return null;
    const version = this.deps.store.dataVersion();
    if (this.catalog?.version === version && this.catalog.patch === data.patch) return this.catalog.value;
    const { all } = this.mayhemSamples();
    const own = new Set(data.augments.filter(augment => /^ARAM_/i.test(augment.nameId ?? '') || /\/Kiwi\//i.test(augment.icon ?? '')).map(augment => augment.id));
    const value = new AugmentCatalog(data.augments, id => (all.get(id)?.games ?? 0) * 2 + (own.has(id) ? 1 : 0));
    this.catalog = { version, patch: data.patch, value };
    return value;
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
