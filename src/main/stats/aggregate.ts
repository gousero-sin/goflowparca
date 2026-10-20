import type { BasicSkill, ItemPathOption, MatchupRow, Position, QueueGroup, RuneOption, Sample, Tier, TierListEntry } from '../../shared/contracts';
import { comparePatch } from '../../shared/queues';
import { smoothedRate, tierAt } from '../../shared/stats-math';
import { skillOrder } from '../lcu/match-history';
import { frameMinutes, groupOf, type StoredGame, type StoredPlayer } from './records';

/** What the aggregates need to know about an item, from the client's items.json. */
export type ItemMeta = { price: number; to: number[]; boots: boolean; consumable: boolean; trinket: boolean };
export type ItemInfo = Map<number, ItemMeta>;
export type Entry = { game: StoredGame; player: StoredPlayer; group: QueueGroup };
export type Slice = { pool: QueueGroup[]; position?: Position | null; opponent?: number | null; mine?: boolean; patches?: string[] | null };

const newSample = (): Sample => ({ games: 0, wins: 0 });
const count = (sample: Sample, win: boolean | 0 | 1) => { sample.games++; if (win) sample.wins++; };

/** The stored matches by champion and by mode; rebuilt when the store changes. */
export class StatsIndex {
  readonly byChampion = new Map<number, Entry[]>();
  readonly gamesByGroup = new Map<QueueGroup, StoredGame[]>();

  constructor(games: Iterable<StoredGame>) {
    for (const game of games) {
      const group = groupOf(game);
      const forGroup = this.gamesByGroup.get(group) ?? [];
      forGroup.push(game);
      this.gamesByGroup.set(group, forGroup);
      for (const player of game.p) {
        const entries = this.byChampion.get(player.c) ?? [];
        entries.push({ game, player, group });
        this.byChampion.set(player.c, entries);
      }
    }
  }

  games(pool: QueueGroup[], patches: string[] | null = null): StoredGame[] {
    return pool.flatMap(group => this.gamesByGroup.get(group) ?? []).filter(game => !patches || (game.v !== null && patches.includes(game.v)));
  }

  /** The two newest patches with games in these modes: builds of the current patch, helped by the previous one. */
  patchWindow(pool: QueueGroup[]): string[] {
    const patches = new Set<string>();
    for (const group of pool) for (const game of this.gamesByGroup.get(group) ?? []) if (game.v) patches.add(game.v);
    return [...patches].sort(comparePatch).reverse().slice(0, 2);
  }

  entries(championId: number, slice: Slice): Entry[] {
    const patches = slice.patches === undefined ? this.patchWindow(slice.pool) : slice.patches;
    return (this.byChampion.get(championId) ?? []).filter(({ game, player, group }) =>
      slice.pool.includes(group)
      && (!patches?.length || (game.v !== null && patches.includes(game.v)))
      && (!slice.position || player.pos === slice.position)
      && (!slice.opponent || player.opp === slice.opponent)
      && (!slice.mine || player.me === 1));
  }
}

export const sampleOf = (entries: Entry[]): Sample => {
  const sample = newSample();
  for (const { player } of entries) count(sample, player.w);
  return sample;
};

/**
 * Best of the options: among those with a fair share of the games (at least `share` of the most
 * played one), the highest smoothed win rate. Popular and good, not lucky in three games.
 */
export function best<T extends { sample: Sample }>(options: T[], share = 0.15): T | null {
  if (!options.length) return null;
  const top = Math.max(...options.map(option => option.sample.games));
  const fair = options.filter(option => option.sample.games >= Math.max(2, top * share));
  return [...(fair.length ? fair : options)].sort((a, b) => smoothedRate(b.sample) - smoothedRate(a.sample))[0];
}

const byGames = <T extends { sample: Sample }>(a: T, b: T) => b.sample.games - a.sample.games || smoothedRate(b.sample) - smoothedRate(a.sample);

/** Most frequent value of `pick` among the entries, with its sample. */
function mode<T>(entries: Entry[], pick: (player: StoredPlayer) => T | null, key: (value: T) => string): Array<{ value: T; sample: Sample }> {
  const groups = new Map<string, { value: T; sample: Sample }>();
  for (const { player } of entries) {
    const value = pick(player);
    if (value === null) continue;
    const id = key(value);
    const group = groups.get(id) ?? { value, sample: newSample() };
    count(group.sample, player.w);
    groups.set(id, group);
  }
  return [...groups.values()].sort(byGames);
}

// ---------- runes ----------

/**
 * Rune pages. Full pages split the games into many small variants, so each page is built around a
 * keystone (primary and secondary styles included): its most picked rune in each primary row, its most
 * picked secondary pair and shard row. The sample is the keystone's.
 */
export function runePages(entries: Entry[], limit = 3): RuneOption[] {
  const valid = entries.filter(({ player }) => player.ps && player.ss && player.pk?.length === 6);
  const keystones = mode(valid, player => `${player.ps}|${player.pk![0]}|${player.ss}`, value => value);
  const chosen = best(keystones);
  const ordered = chosen ? [chosen, ...keystones.filter(item => item !== chosen)] : keystones;
  return ordered.slice(0, limit).map(({ value, sample }) => {
    const group = valid.filter(({ player }) => `${player.ps}|${player.pk![0]}|${player.ss}` === value);
    const [primaryStyleId, keystone, subStyleId] = value.split('|').map(Number);
    const row = (index: number) => mode(group, player => player.pk![index], String)[0]?.value ?? group[0].player.pk![index];
    const pair = mode(group, player => [player.pk![4], player.pk![5]] as const, pair => [...pair].sort().join(','))[0]?.value ?? [group[0].player.pk![4], group[0].player.pk![5]];
    const shards = mode(group, player => (player.sh?.length === 3 ? player.sh : null), shards => shards.join(','))[0]?.value ?? [];
    return { primaryStyleId, subStyleId, perks: [keystone, row(1), row(2), row(3), pair[0], pair[1], ...shards], sample, source: 'stats' as const };
  });
}

// ---------- spells, starting items, items ----------

export function spellPairs(entries: Entry[]): Array<{ spells: [number, number]; sample: Sample }> {
  return mode(entries, player => (player.sp[0] && player.sp[1] ? player.sp : null), pair => [...pair].sort((a, b) => a - b).join(','))
    .map(({ value, sample }) => ({ spells: value, sample }));
}

export function startingSets(entries: Entry[]): ItemPathOption[] {
  return mode(entries, player => (player.st?.length ? [...player.st].sort((a, b) => a - b) : null), items => items.join(','))
    .map(({ value, sample }) => ({ items: value, sample }));
}

/** A finished item: not a component, consumable, trinket or boots. */
export function isCompleted(meta: ItemMeta | undefined): boolean {
  if (!meta || meta.consumable || meta.trinket || meta.boots) return false;
  return meta.price >= 1000 && (meta.to.length === 0 || meta.price >= 2500);
}
const isBoots = (meta: ItemMeta | undefined) => Boolean(meta?.boots && meta.price >= 700);

/** Finished items in the order they were bought (from the timeline; the final inventory otherwise). */
export function completedOrder(player: StoredPlayer, items: ItemInfo): number[] {
  const order: number[] = [];
  for (const id of [...(player.pu?.length ? player.pu : []), ...player.it]) if (isCompleted(items.get(id)) && !order.includes(id)) order.push(id);
  return order;
}

export function itemPaths(entries: Entry[], items: ItemInfo): { core: ItemPathOption[]; boots: ItemPathOption[]; situational: ItemPathOption[] } {
  const core = mode(entries, player => {
    const order = completedOrder(player, items);
    return order.length >= 3 ? order.slice(0, 3) : null;
  }, path => path.join(',')).map(({ value, sample }) => ({ items: value, sample }));
  const boots = mode(entries, player => {
    const id = [...(player.pu ?? []), ...player.it].find(item => isBoots(items.get(item)));
    return id ? [id] : null;
  }, path => path.join(',')).map(({ value, sample }) => ({ items: value, sample }));
  // Later items: how often each one shows up after the first three, and how those games went.
  const later = new Map<number, Sample>();
  for (const { player } of entries) {
    for (const id of completedOrder(player, items).slice(3, 6)) {
      const sample = later.get(id) ?? newSample();
      count(sample, player.w);
      later.set(id, sample);
    }
  }
  const situational = [...later].map(([id, sample]) => ({ items: [id], sample })).sort(byGames);
  return { core, boots, situational };
}

// ---------- skills and augments ----------

export function skillOrders(entries: Entry[]): Array<{ start: BasicSkill[]; max: BasicSkill[]; sample: Sample }> {
  const orders = entries.map(entry => ({ entry, order: entry.player.so ? skillOrder(entry.player.so) : null })).filter(item => item.order);
  const byMax = new Map<string, { max: BasicSkill[]; starts: Map<string, number>; sample: Sample }>();
  for (const { entry, order } of orders) {
    const key = order!.max.join('');
    const group = byMax.get(key) ?? { max: order!.max, starts: new Map(), sample: newSample() };
    count(group.sample, entry.player.w);
    const start = order!.start.join('');
    group.starts.set(start, (group.starts.get(start) ?? 0) + 1);
    byMax.set(key, group);
  }
  return [...byMax.values()].map(group => {
    const start = [...group.starts].sort((a, b) => b[1] - a[1])[0][0];
    return { start: [...start] as BasicSkill[], max: group.max, sample: group.sample };
  }).sort(byGames);
}

export function augmentSamples(entries: Entry[]): Array<{ id: number; sample: Sample }> {
  const augments = new Map<number, Sample>();
  for (const { player } of entries) {
    for (const id of new Set(player.au ?? [])) {
      const sample = augments.get(id) ?? newSample();
      count(sample, player.w);
      augments.set(id, sample);
    }
  }
  return [...augments].map(([id, sample]) => ({ id, sample }));
}

/** Ranks with tiers, best first, by smoothed win rate; entries below `minGames` are left out. */
export function ranked<T extends { sample: Sample }>(items: T[], minGames: number, prior = 0.5): Array<T & { tier: Tier }> {
  const eligible = items.filter(item => item.sample.games >= minGames).sort((a, b) => smoothedRate(b.sample, prior) - smoothedRate(a.sample, prior));
  return eligible.map((item, index) => ({ ...item, tier: tierAt(index, eligible.length) }));
}

// ---------- matchups ----------

/** Lane opponents (Summoner's Rift) or, without lanes, every enemy in the match. */
export function matchups(entries: Entry[], byLane: boolean): MatchupRow[] {
  const rows = new Map<number, Sample>();
  for (const { game, player } of entries) {
    const enemies = byLane ? (player.opp ? [player.opp] : []) : game.p.filter(other => other.t !== player.t).map(other => other.c);
    for (const enemy of new Set(enemies)) {
      const sample = rows.get(enemy) ?? newSample();
      count(sample, player.w);
      rows.set(enemy, sample);
    }
  }
  return [...rows].map(([championId, sample]) => ({ championId, sample }));
}

export function synergies(entries: Entry[]): MatchupRow[] {
  const rows = new Map<number, Sample>();
  for (const { game, player } of entries) {
    for (const ally of new Set(game.p.filter(other => other !== player && other.t === player.t).map(other => other.c))) {
      const sample = rows.get(ally) ?? newSample();
      count(sample, player.w);
      rows.set(ally, sample);
    }
  }
  return [...rows].map(([championId, sample]) => ({ championId, sample }));
}

// ---------- benchmarks ----------

export type Curve = { minutes: number[]; cs: Array<number | null>; gold: Array<number | null> };

/** Average CS and gold at 5, 10, 15... minutes, over the games that lasted that long. */
export function benchmarkCurve(entries: Entry[]): Curve {
  const sums = frameMinutes.map(() => ({ cs: 0, gold: 0, games: 0 }));
  for (const { player } of entries) {
    if (!player.f) continue;
    player.f.cs.forEach((value, index) => { if (sums[index]) { sums[index].cs += value; sums[index].gold += player.f!.g[index] ?? 0; sums[index].games++; } });
  }
  return {
    minutes: frameMinutes,
    cs: sums.map(sum => (sum.games >= 3 ? sum.cs / sum.games : null)),
    gold: sums.map(sum => (sum.games >= 3 ? sum.gold / sum.games : null)),
  };
}

/** The curve's value at `minute`, between its points; null outside them or without data there. */
export function curveAt(curve: Curve, values: Array<number | null>, minute: number): number | null {
  const points = curve.minutes.map((at, index) => ({ at, value: values[index] })).filter((point): point is { at: number; value: number } => point.value !== null);
  if (!points.length || minute < 1) return null;
  // Before the first point the average grows from zero at minute 0.
  const lower = [{ at: 0, value: 0 }, ...points].filter(point => point.at <= minute).at(-1)!;
  const upper = points.find(point => point.at >= minute);
  if (!upper) return minute - lower.at <= 3 ? lower.value : null;
  if (upper.at === lower.at) return upper.value;
  return lower.value + ((upper.value - lower.value) * (minute - lower.at)) / (upper.at - lower.at);
}

// ---------- tier list ----------

export function tierList(index: StatsIndex, pool: QueueGroup[], position: Position | null, minGames: number): { games: number; patches: string[]; entries: TierListEntry[] } {
  const patches = index.patchWindow(pool);
  const games = index.games(pool, patches.length ? patches : null);
  const bans = new Map<number, number>();
  for (const game of games) for (const ban of new Set(game.bans ?? [])) bans.set(ban, (bans.get(ban) ?? 0) + 1);
  const rows = new Map<number, Sample>();
  let wins = 0;
  let total = 0;
  for (const game of games) {
    for (const player of game.p) {
      if (position && player.pos !== position) continue;
      const sample = rows.get(player.c) ?? newSample();
      count(sample, player.w);
      rows.set(player.c, sample);
      total++;
      wins += player.w;
    }
  }
  const prior = total ? wins / total : 0.5;
  const entries = ranked([...rows].map(([championId, sample]) => ({ championId, sample })), minGames, prior).map(row => ({
    championId: row.championId, position, sample: row.sample, tier: row.tier,
    pickRate: games.length ? row.sample.games / games.length : 0,
    banRate: games.length ? (bans.get(row.championId) ?? 0) / games.length : 0,
  }));
  return { games: games.length, patches, entries };
}

/** Fewer games needed per champion while the local statistics are small. */
export function minGamesFor(totalGames: number): number {
  return Math.max(3, Math.min(20, Math.round(totalGames / 150)));
}

/** Positions a champion was played in, most played first. */
export function positionsOf(entries: Entry[]): Array<{ position: Position; games: number }> {
  const counts = new Map<Position, number>();
  for (const { player } of entries) if (player.pos) counts.set(player.pos, (counts.get(player.pos) ?? 0) + 1);
  return [...counts].map(([position, games]) => ({ position, games })).sort((a, b) => b.games - a.games);
}
