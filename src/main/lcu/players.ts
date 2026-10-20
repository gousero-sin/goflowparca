import type { Position, RankEntry, RuneOption } from '../../shared/contracts';
import { remoteTimeout } from './transport';

type LcuClient = { request<T>(method: string, path: string, body?: unknown, options?: { timeout?: number }): Promise<T> };
/** Other players' summoners and ranks come from Riot's servers. */
const slow = { timeout: remoteTimeout };
type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : {});
const list = (value: unknown, max = 20): Raw[] => (Array.isArray(value) ? value.slice(0, max).map(record) : []);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const text = (value: unknown, max = 60) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const validPuuid = (puuid: string) => /^[\w-]{20,100}$/.test(puuid);

export type PlayerInfo = { puuid: string; name: string; tag: string | null; level: number; iconId: number | null };

export function parsePlayer(raw: unknown): PlayerInfo | null {
  const data = record(raw);
  const puuid = text(data.puuid, 100);
  const name = text(data.gameName) ?? text(data.displayName) ?? text(data.internalName);
  if (!puuid || !name) return null;
  return { puuid, name, tag: text(data.tagLine, 10), level: num(data.summonerLevel), iconId: Number.isSafeInteger(data.profileIconId) ? num(data.profileIconId) : null };
}

const queues: Record<string, RankEntry['queue']> = { RANKED_SOLO_5x5: 'solo', RANKED_FLEX_SR: 'flex' };
const tiers = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];

/** Solo/Duo and Flex ranks from `/lol-ranked/v1/(current-)ranked-stats`; unranked queues are left out. */
export function parseRanks(raw: unknown): RankEntry[] {
  return list(record(raw).queues, 12).flatMap(entry => {
    const queue = queues[text(entry.queueType, 30) ?? ''];
    const tier = (text(entry.tier, 20) ?? '').toUpperCase();
    if (!queue || !tiers.includes(tier)) return [];
    const division = text(entry.division, 4);
    return [{ queue, tier, division: division && division !== 'NA' ? division : null, lp: num(entry.leaguePoints), wins: num(entry.wins), losses: num(entry.losses) }];
  }).sort((a, b) => (a.queue === 'solo' ? -1 : 1) - (b.queue === 'solo' ? -1 : 1));
}

/** Riot's own recommended rune pages (the client's "Recomendadas"), with their summoner spells when given. */
export function parseRecommended(raw: unknown): Array<RuneOption & { spells: [number, number] | null; isDefault: boolean }> {
  return list(raw, 8).flatMap(page => {
    const primaryStyleId = num(page.primaryPerkStyleId);
    const subStyleId = num(page.secondaryPerkStyleId);
    const perks = list(page.perks, 12).map(perk => num(perk.id)).filter(id => id > 0);
    if (!primaryStyleId || !subStyleId || perks.length < 6) return [];
    const spells = (Array.isArray(page.summonerSpellIds) ? page.summonerSpellIds : []).filter((id): id is number => Number.isSafeInteger(id) && id > 0);
    return [{ primaryStyleId, subStyleId, perks: perks.slice(0, 9), sample: null, source: 'riot' as const, spells: spells.length === 2 ? [spells[0], spells[1]] as [number, number] : null, isDefault: page.isDefault === true }];
  }).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

/** Player lookups through the client: profiles, ranks and Riot's recommended runes. */
export class Players {
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly lcu: LcuClient, private readonly now: () => number = Date.now) {}

  async me(): Promise<PlayerInfo | null> {
    return this.cached('me', 60_000, async () => parsePlayer(await this.lcu.request('GET', '/lol-summoner/v1/current-summoner')));
  }

  async byPuuid(puuid: string): Promise<PlayerInfo | null> {
    if (!validPuuid(puuid)) return null;
    return this.cached(`player:${puuid}`, 600_000, async () => parsePlayer(await this.lcu.request('GET', `/lol-summoner/v2/summoners/puuid/${puuid}`, undefined, slow))).catch(() => null);
  }

  /** "Nome#TAG": the client's Riot ID lookup, then the older name search. */
  async byRiotId(riotId: string): Promise<PlayerInfo | null> {
    const [gameName, tagLine] = riotId.split('#').map(part => part?.trim() ?? '');
    if (!gameName || gameName.length > 30 || (tagLine?.length ?? 0) > 6) return null;
    const lookups = [
      () => this.lcu.request<unknown>('GET', `/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(gameName)}&tagLine=${encodeURIComponent(tagLine ?? '')}`, undefined, slow),
      () => this.lcu.request<unknown>('GET', `/lol-summoner/v1/summoners?name=${encodeURIComponent(tagLine ? `${gameName}#${tagLine}` : gameName)}`, undefined, slow),
    ];
    for (const lookup of lookups) {
      try {
        const raw = record(await lookup());
        const found = parsePlayer(raw) ?? (text(raw.puuid, 100) ? await this.byPuuid(text(raw.puuid, 100)!) : null);
        if (found) return found;
      } catch { /* Try the next lookup. */ }
    }
    return null;
  }

  async ranks(puuid: string | null): Promise<RankEntry[]> {
    if (puuid !== null && !validPuuid(puuid)) return [];
    const route = puuid ? `/lol-ranked/v1/ranked-stats/${puuid}` : '/lol-ranked/v1/current-ranked-stats';
    return this.cached(`ranks:${puuid ?? 'me'}`, 300_000, async () => parseRanks(await this.lcu.request('GET', route, undefined, slow))).catch(() => []);
  }

  /** Riot's recommended pages; ARAM-like modes have no lanes ("NONE"). Empty when the client has none. */
  async recommended(championId: number, position: Position | null, mapId: number | null): Promise<ReturnType<typeof parseRecommended>> {
    if (!Number.isSafeInteger(championId) || championId <= 0) return [];
    const route = `/lol-perks/v1/recommended-pages/champion/${championId}/position/${position ?? 'NONE'}/map/${mapId ?? 11}`;
    return this.cached(`recommended:${route}`, 3_600_000, async () => parseRecommended(await this.lcu.request('GET', route))).catch(() => []);
  }

  private async cached<T>(key: string, ttl: number, read: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < ttl) return hit.value as T;
    const value = await read();
    this.cache.set(key, { at: this.now(), value });
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value as string);
    return value;
  }
}
