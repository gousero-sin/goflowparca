import type { QueueGroup } from '../../shared/contracts';
import { comparePatch, queueGroup } from '../../shared/queues';
import type { ParsedGame, ParsedTimeline } from '../lcu/match-history';
import { toRecord, type StoredGame } from './records';

type History = {
  list(puuid: string, begin?: number, end?: number): Promise<ParsedGame[]>;
  mine(begin?: number, end?: number): Promise<ParsedGame[]>;
  game(gameId: number): Promise<ParsedGame | null>;
  timeline(gameId: number): Promise<ParsedTimeline | null>;
};
type Store = { has(gameId: number): boolean; get(gameId: number): StoredGame | null; put(game: StoredGame): Promise<void> };
export type CollectorDeps = {
  history: History;
  store: Store;
  /** The app's player (their copy of a match marks them). */
  myPuuid(): Promise<string | null>;
  /** Client gameflow phase; "Offline" when it is closed. */
  phase(): string;
  /** The client's patch, "16.20": older matches are skipped. */
  patch(): string | null;
  /** Other players' histories are read only while this is on; the app's own matches always are. */
  enabled(): boolean;
  now(): number;
  log?(line: string): void;
};
export type CollectorLimits = { spacing: number; perHour: number; perDay: number; maxAgeDays: number; rest: number };
export const defaultLimits: CollectorLimits = { spacing: 2500, perHour: 600, perDay: 5000, maxAgeDays: 30, rest: 1_800_000 };

/** Phases in which the client is idle enough: never during champion select or a match. */
const idlePhases = new Set(['None', 'Lobby', 'Matchmaking', 'EndOfGame']);
const collected: QueueGroup[] = ['ranked', 'normal', 'aram', 'mayhem', 'arena'];
const pauseText: Record<string, string> = { Offline: 'cliente fechado', ChampSelect: 'seleção de campeões', ReadyCheck: 'partida encontrada' };

/** `game`: fetch, store and walk on; `walk`: only meet its players (already stored); `timeline`: finish a stored match. */
type Task = { kind: 'game' | 'walk' | 'timeline'; gameId: number; own: boolean };

/**
 * Builds the local statistics from public match histories, through the client, one request at a time:
 * spaced out, with an hourly and a daily budget, and only while the client is idle. It starts from the
 * app's own recent matches and walks to the players met there. Nothing identifying is kept: the
 * players to visit live in memory only, and stored matches are anonymous.
 */
export class StatsCollector {
  private readonly tasks: Task[] = [];
  private readonly frontier: string[] = [];
  private readonly visited = new Set<string>();
  private readonly queued = new Set<string>();
  private readonly parsed = new Map<number, ParsedGame>();
  private readonly usual = new Map<QueueGroup, number>();
  private requests: number[] = [];
  private day = '';
  private today = 0;
  private lastRequest = -Infinity;
  private backoffUntil = 0;
  private failures = 0;
  private seeded = false;
  private restUntil = 0;
  private running = false;
  private lastAdded: number | null = null;
  private pause: string | null = null;
  private me: string | null = null;

  constructor(private readonly deps: CollectorDeps, private readonly limits: CollectorLimits = defaultLimits) {}

  status(): { collecting: boolean; paused: string | null; requestsToday: number; lastAdded: number | null } {
    return { collecting: this.pause === null && this.deps.enabled(), paused: this.pause, requestsToday: this.today, lastAdded: this.lastAdded };
  }

  /** A match of mine just ended: record it now, with its timeline (no budget, collector on or off). */
  ownMatch(gameId: number): void {
    this.enqueue({ kind: 'game', gameId, own: true }, true);
  }

  /** At most one request per call; call it every second or so. */
  async tick(): Promise<void> {
    if (this.running) return;
    const now = this.deps.now();
    const phase = this.deps.phase();
    if (!idlePhases.has(phase)) { this.pause = pauseText[phase] ?? 'partida em andamento'; return; }
    if (now < this.backoffUntil) { this.pause = 'aguardando o cliente'; return; }
    if (now - this.lastRequest < this.limits.spacing) return;
    const own = this.tasks.find(task => task.own) ?? null;
    if (!own) {
      if (this.seeded && !this.deps.enabled()) { this.pause = 'desligado'; return; }
      if (this.overBudget(now)) return;
      if (!this.tasks.length && !this.frontier.length && this.seeded && now < this.restUntil) { this.pause = 'sem jogadores novos por agora'; return; }
    }
    this.pause = null;
    this.running = true;
    try {
      await this.step(own);
      this.failures = 0;
    } catch (error) {
      this.failures++;
      this.backoffUntil = this.deps.now() + Math.min(600_000, 15_000 * 2 ** (this.failures - 1));
      this.deps.log?.(`coletor: ${error instanceof Error ? error.message : String(error)}`);
    } finally { this.running = false; }
  }

  private overBudget(now: number): boolean {
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day) { this.day = day; this.today = 0; }
    this.requests = this.requests.filter(at => now - at < 3_600_000);
    if (this.today >= this.limits.perDay) { this.pause = 'limite diário'; return true; }
    if (this.requests.length >= this.limits.perHour) { this.pause = 'limite por hora'; return true; }
    return false;
  }

  private count(): void {
    const now = this.deps.now();
    this.lastRequest = now;
    this.requests.push(now);
    this.today++;
  }

  private async step(own: Task | null): Promise<void> {
    if (own) this.tasks.splice(this.tasks.indexOf(own), 1);
    const task = own ?? this.tasks.shift() ?? null;
    if (task) return this.run(task);
    if (!this.seeded || this.deps.now() >= this.restUntil) return this.seed();
    const puuid = this.frontier.shift();
    if (puuid) return this.explore(puuid);
  }

  /** My recent matches: recorded as mine, and the players in them are where the walk starts. */
  private async seed(): Promise<void> {
    this.count();
    const games = await this.deps.history.mine(0, 20);
    this.me = await this.deps.myPuuid().catch(() => null);
    this.seeded = true;
    this.restUntil = this.deps.now() + this.limits.rest;
    for (const game of games) {
      const group = queueGroup(game.queueId, game.mode);
      this.usual.set(group, (this.usual.get(group) ?? 0) + 1);
      if (!this.wanted(game)) continue;
      const mine = this.deps.store.get(game.gameId)?.p.some(player => player.me) ?? false;
      if (!mine) this.enqueue({ kind: 'game', gameId: game.gameId, own: true });
      else if (this.deps.enabled()) this.enqueue({ kind: 'walk', gameId: game.gameId, own: false });
    }
  }

  private async explore(puuid: string): Promise<void> {
    this.count();
    const games = await this.deps.history.list(puuid, 0, 20);
    for (const game of games) if (this.wanted(game) && !this.deps.store.has(game.gameId)) this.enqueue({ kind: 'game', gameId: game.gameId, own: false });
  }

  private async run(task: Task): Promise<void> {
    if (task.kind === 'timeline') return this.finish(task);
    const stored = this.deps.store.get(task.gameId);
    if (task.kind === 'game' && stored && (!task.own || stored.p.some(player => player.me))) return;
    this.count();
    const game = await this.deps.history.game(task.gameId);
    if (!game || game.remake) return;
    this.walkFrom(game);
    if (task.kind === 'walk') return;
    this.parsed.set(game.gameId, game);
    this.enqueue({ kind: 'timeline', gameId: game.gameId, own: task.own }, task.own);
  }

  private async finish(task: Task): Promise<void> {
    const game = this.parsed.get(task.gameId);
    this.parsed.delete(task.gameId);
    if (!game) return;
    this.count();
    const timeline = await this.deps.history.timeline(task.gameId).catch(() => null);
    const record = toRecord(game, timeline, await this.deps.myPuuid());
    if (!record) return;
    await this.deps.store.put(record);
    this.lastAdded = this.deps.now();
  }

  /** Players of a match go on the list to visit; those of my usual modes first. */
  private walkFrom(game: ParsedGame): void {
    if (!this.deps.enabled()) return;
    const usual = (this.usual.get(queueGroup(game.queueId, game.mode)) ?? 0) > 0;
    for (const player of game.participants) {
      if (!player.puuid || player.puuid === this.me || this.visited.has(player.puuid)) continue;
      this.visited.add(player.puuid);
      if (usual) this.frontier.unshift(player.puuid);
      else this.frontier.push(player.puuid);
    }
    if (this.frontier.length > 400) this.frontier.length = 400;
    if (this.visited.size > 20_000) this.visited.clear();
  }

  /** Regular modes, a recent patch, the last month. */
  private wanted(game: ParsedGame): boolean {
    if (game.remake || !collected.includes(queueGroup(game.queueId, game.mode))) return false;
    if (game.createdAt && this.deps.now() - game.createdAt > this.limits.maxAgeDays * 86_400_000) return false;
    const patch = this.deps.patch();
    return !patch || !game.patch || comparePatch(game.patch, patch) >= -1;
  }

  private enqueue(task: Task, first = false): void {
    const key = `${task.kind}:${task.gameId}:${task.own ? 'own' : ''}`;
    if (this.queued.has(key)) return;
    this.queued.add(key);
    if (this.queued.size > 5000) this.queued.clear();
    if (first) this.tasks.unshift(task);
    else this.tasks.push(task);
    if (this.tasks.length > 300) this.tasks.length = 300;
  }
}
