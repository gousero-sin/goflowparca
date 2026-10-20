import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { BuildPlan, BuildSource, Position, QueueGroup, SavedBuild } from '../../shared/contracts';
import { hasPositions } from '../../shared/queues';

/** The matchup a build is for. Without lanes (ARAM, Arena) it is the enemy team. */
export type MatchupContext = {
  championId: number;
  group: QueueGroup;
  position: Position | null;
  opponentId: number | null;
  enemyIds: number[];
};
type Roles = (championId: number) => string[];

const roleAxes = ['assassin', 'fighter', 'mage', 'marksman', 'support', 'tank'];
const maxBuilds = 400;

/** How the enemy team plays: how many of each class, from the client's champion roles. */
export function enemyProfile(enemyIds: number[], roles: Roles): number[] {
  const vector = roleAxes.map(() => 0);
  for (const id of enemyIds) for (const role of roles(id)) { const axis = roleAxes.indexOf(role); if (axis >= 0) vector[axis]++; }
  return vector;
}

function cosine(a: number[], b: number[]): number {
  const dot = a.reduce((sum, value, index) => sum + value * b[index], 0);
  const norm = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0)) * Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
  return norm ? dot / norm : 0;
}

function overlap(a: number[], b: number[]): number {
  const union = new Set([...a, ...b]);
  return union.size ? a.filter(id => b.includes(id)).length / union.size : 0;
}

/**
 * 0 to 1: how close a saved build's matchup is to this one. Same champion and mode are required;
 * on Summoner's Rift the lane opponent decides; elsewhere the enemy team (same champions, same classes).
 */
export function matchupScore(build: Pick<SavedBuild, 'championId' | 'group' | 'position' | 'opponentId' | 'enemyIds'>, context: MatchupContext, roles: Roles): number {
  if (build.championId !== context.championId || build.group !== context.group) return 0;
  if (hasPositions(context.group)) {
    if (build.position && context.position && build.position !== context.position) return 0;
    if (build.opponentId && context.opponentId) return build.opponentId === context.opponentId ? 1 : 0.2;
  }
  if (!build.enemyIds.length || !context.enemyIds.length) return 0.3;
  // The classes weigh more than the exact champions: a build answers tanks, assassins, healers…
  return 0.3 * overlap(build.enemyIds, context.enemyIds) + 0.7 * cosine(enemyProfile(build.enemyIds, roles), enemyProfile(context.enemyIds, roles));
}

/** Results weigh in: a build that keeps losing stops being reused. */
const reliable = (build: SavedBuild) => build.losses <= build.wins + 1;
const coreKey = (plan: BuildPlan) => (plan.items ?? []).filter(block => !/inici|start/i.test(block.block)).flatMap(block => block.items).slice(0, 3).map(item => item.id ?? item.name).join(',');

export type SaveInput = MatchupContext & { champion: string; opponent: string | null; enemies: string[]; plan: BuildPlan; source: BuildSource; note: string | null; patch: string | null };

/** Builds the Parça verified for a matchup, kept on disk, reused when the matchup comes back and scored by results. */
export class BuildLibrary {
  private builds: SavedBuild[] = [];
  private loaded: Promise<void> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, private readonly now: () => number = Date.now) {}

  load(): Promise<void> {
    this.loaded ??= readFile(this.file, 'utf8').then(raw => {
      const data = JSON.parse(raw) as { builds?: SavedBuild[] };
      this.builds = (Array.isArray(data.builds) ? data.builds : []).filter(build => build && typeof build.id === 'string' && Number.isSafeInteger(build.championId) && build.plan?.champion);
    }).catch(() => { this.builds = []; });
    return this.loaded;
  }

  async list(): Promise<SavedBuild[]> {
    await this.load();
    return [...this.builds].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.lastUsedAt - a.lastUsedAt);
  }

  async get(id: string): Promise<SavedBuild | null> {
    await this.load();
    return this.builds.find(build => build.id === id) ?? null;
  }

  /** The best saved build for this matchup, if close enough and not a loser. */
  async match(context: MatchupContext, roles: Roles, threshold = 0.75): Promise<{ build: SavedBuild; score: number } | null> {
    await this.load();
    let found: { build: SavedBuild; score: number } | null = null;
    for (const build of this.builds) {
      if (!reliable(build)) continue;
      const score = matchupScore(build, context, roles) + (build.favorite ? 0.05 : 0) + Math.min(0.05, (build.wins - build.losses) * 0.01);
      if (score >= threshold && (!found || score > found.score)) found = { build, score };
    }
    return found;
  }

  /** Saves a build; the same matchup with the same core updates the saved one instead of adding another. */
  async save(input: SaveInput, roles: Roles): Promise<SavedBuild> {
    await this.load();
    const now = this.now();
    const same = this.builds.find(build => matchupScore(build, input, roles) >= 0.92 && coreKey(build.plan) === coreKey(input.plan));
    if (same) {
      Object.assign(same, { plan: input.plan, note: input.note ?? same.note, source: input.source, patch: input.patch ?? same.patch, lastUsedAt: now });
      await this.persist();
      return same;
    }
    const build: SavedBuild = {
      id: randomUUID(), championId: input.championId, champion: input.champion, group: input.group, position: input.position,
      opponentId: input.opponentId, opponent: input.opponent, enemyIds: input.enemyIds.slice(0, 5), enemies: input.enemies.slice(0, 5),
      plan: input.plan, source: input.source, note: input.note, patch: input.patch,
      createdAt: now, lastUsedAt: now, uses: 0, wins: 0, losses: 0, favorite: false,
    };
    this.builds.unshift(build);
    if (this.builds.length > maxBuilds) {
      const evict = [...this.builds].filter(item => !item.favorite).sort((a, b) => a.lastUsedAt - b.lastUsedAt)[0];
      if (evict) this.builds.splice(this.builds.indexOf(evict), 1);
    }
    await this.persist();
    return build;
  }

  async markUsed(id: string): Promise<void> {
    await this.update(id, build => { build.uses++; build.lastUsedAt = this.now(); });
  }

  async recordOutcome(id: string, win: boolean): Promise<void> {
    await this.update(id, build => { if (win) build.wins++; else build.losses++; });
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.update(id, build => { build.favorite = favorite; });
  }

  async remove(id: string): Promise<void> {
    await this.load();
    const before = this.builds.length;
    this.builds = this.builds.filter(build => build.id !== id);
    if (this.builds.length !== before) await this.persist();
  }

  private async update(id: string, change: (build: SavedBuild) => void): Promise<void> {
    await this.load();
    const build = this.builds.find(item => item.id === id);
    if (!build) throw new Error('Build não encontrada na biblioteca.');
    change(build);
    await this.persist();
  }

  private persist(): Promise<void> {
    const body = JSON.stringify({ version: 1, builds: this.builds });
    const next = this.writing.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      await writeFile(`${this.file}.tmp`, body, 'utf8');
      await rename(`${this.file}.tmp`, this.file);
    });
    this.writing = next.catch(() => undefined);
    return next;
  }
}
