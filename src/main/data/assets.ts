import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const assetScheme = 'parca';
const prefix = '/lol-game-data/assets/';
const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };

/** Only image files under the client's game data, no "..", no query: nothing else can be read through the protocol. */
export function isSafeAssetPath(value: string): boolean {
  return value.startsWith(prefix) && value.length < 300 && !value.includes('..') && /^[\w\-./ %()'!]+$/.test(value) && /\.(png|jpe?g|webp|svg)$/i.test(value);
}

/** "parca://asset/lol-game-data/assets/v1/champion-icons/103.png" → the client path; null for anything else. */
export function assetPathOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== `${assetScheme}:` || parsed.hostname !== 'asset') return null;
    const route = decodeURIComponent(parsed.pathname);
    return isSafeAssetPath(route) ? route : null;
  } catch { return null; }
}

/** CommunityDragon mirrors the client's game data, lower case: icons still show with the client closed. */
export function communityDragonUrl(assetPath: string): string {
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${assetPath.slice(prefix.length).toLowerCase()}`;
}

export const contentType = (assetPath: string) => types[assetPath.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/**
 * Icons of the game, cached on disk: from the client when it runs, from CommunityDragon otherwise.
 * Each icon is fetched once; concurrent requests for the same icon share the download.
 */
export class AssetCache {
  private readonly pending = new Map<string, Promise<Buffer | null>>();

  constructor(
    private readonly directory: string,
    private readonly fromClient: (assetPath: string) => Promise<Buffer | null>,
    private readonly fromWeb: (url: string) => Promise<Buffer | null>,
  ) {}

  get(assetPath: string): Promise<Buffer | null> {
    if (!isSafeAssetPath(assetPath)) return Promise.resolve(null);
    const running = this.pending.get(assetPath);
    if (running) return running;
    const task = this.load(assetPath).finally(() => this.pending.delete(assetPath));
    this.pending.set(assetPath, task);
    return task;
  }

  private async load(assetPath: string): Promise<Buffer | null> {
    const file = path.join(this.directory, `${createHash('sha1').update(assetPath.toLowerCase()).digest('hex')}.${assetPath.split('.').pop()!.toLowerCase()}`);
    try { return await readFile(file); }
    catch { /* Not cached yet. */ }
    const body = await this.fromClient(assetPath).catch(() => null) ?? await this.fromWeb(communityDragonUrl(assetPath)).catch(() => null);
    if (body?.length) await mkdir(this.directory, { recursive: true }).then(() => writeFile(file, body)).catch(() => undefined);
    return body?.length ? body : null;
  }
}
