import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { QueueGroup } from '../../shared/contracts';
import { comparePatch } from '../../shared/queues';
import { groupOf, readRecord, type StoredGame } from './records';

/** How many patches of games are kept: older builds no longer apply. */
const keptPatches = 4;

/**
 * The local statistics: one match per line (NDJSON). Writes append; the file is rewritten only to drop
 * old patches or repeated matches. A later line of the same match replaces the earlier one.
 */
export class StatsStore {
  private games = new Map<number, StoredGame>();
  private version = 0;
  private writing: Promise<void> = Promise.resolve();
  private loaded: Promise<void> | null = null;
  private stale = false;

  constructor(private readonly file: string) {}

  load(): Promise<void> {
    this.loaded ??= (async () => {
      let raw = '';
      try { raw = await readFile(this.file, 'utf8'); }
      catch { return; }
      let lines = 0;
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        lines++;
        try {
          const game = readRecord(JSON.parse(line));
          if (game) this.games.set(game.id, game);
        } catch { /* A torn last line (app closed mid-write): skip it. */ }
      }
      this.version++;
      this.stale = lines > this.games.size;
      await this.prune();
    })();
    return this.loaded;
  }

  /** Changes whenever matches are added: aggregates computed for an older version are stale. */
  dataVersion(): number { return this.version; }
  has(gameId: number): boolean { return this.games.has(gameId); }
  get(gameId: number): StoredGame | null { return this.games.get(gameId) ?? null; }
  count(): number { return this.games.size; }
  all(): IterableIterator<StoredGame> { return this.games.values(); }

  countByGroup(): Partial<Record<QueueGroup, number>> {
    const counts: Partial<Record<QueueGroup, number>> = {};
    for (const game of this.games.values()) { const group = groupOf(game); counts[group] = (counts[group] ?? 0) + 1; }
    return counts;
  }

  /** Newest patch with games, "16.20". */
  latestPatch(): string | null {
    let latest: string | null = null;
    for (const game of this.games.values()) if (game.v && (!latest || comparePatch(game.v, latest) > 0)) latest = game.v;
    return latest;
  }

  /** Adds or replaces a match (the app's own copy of a match marks its player). */
  async put(game: StoredGame): Promise<void> {
    await this.load();
    if (this.games.has(game.id)) this.stale = true;
    this.games.set(game.id, game);
    this.version++;
    await this.queue(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      await appendFile(this.file, `${JSON.stringify(game)}\n`, 'utf8');
    });
  }

  /** Drops matches older than the kept patches, and repeated lines; rewrites the file only when needed. */
  async prune(): Promise<void> {
    const patches = [...new Set([...this.games.values()].map(game => game.v).filter((value): value is string => Boolean(value)))].sort(comparePatch).reverse();
    const keep = new Set(patches.slice(0, keptPatches));
    let removed = 0;
    if (patches.length > keptPatches) {
      for (const [id, game] of this.games) if (!game.v || !keep.has(game.v)) { this.games.delete(id); removed++; }
    }
    if (!removed && !this.stale) return;
    this.stale = false;
    this.version++;
    await this.rewrite();
  }

  async clear(): Promise<void> {
    await this.load();
    this.games.clear();
    this.version++;
    await this.rewrite();
  }

  private rewrite(): Promise<void> {
    const lines = [...this.games.values()].map(game => JSON.stringify(game)).join('\n');
    return this.queue(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      await writeFile(temporary, lines ? `${lines}\n` : '', 'utf8');
      await rename(temporary, this.file);
    });
  }

  private queue(task: () => Promise<void>): Promise<void> {
    const next = this.writing.then(task, task);
    this.writing = next.catch(() => undefined);
    return next;
  }
}
