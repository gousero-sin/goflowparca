import type { BasicSkill, Position, QueueGroup, Tier } from '../../shared/contracts';

/**
 * OP.GG's official public API (the MCP server at mcp-api.op.gg), for champion builds: runes, spells,
 * items and skill order by mode and lane. OP.GG's terms allow personal, non-commercial use only; the app
 * reads this endpoint and never the op.gg website.
 */
export const opggEndpoint = 'https://mcp-api.op.gg/mcp';

export type OpggPick = { ids: number[]; games: number; wins: number };
export type OpggRunes = { primaryStyleId: number; subStyleId: number; perks: number[]; games: number; wins: number };
export type OpggBuild = {
  /** The champion's games in this mode and lane on OP.GG. */
  games: number | null;
  position: Position | null;
  runes: OpggRunes | null;
  spells: OpggPick | null;
  starting: OpggPick | null;
  core: OpggPick | null;
  boots: OpggPick | null;
  /** 4th, 5th and 6th item choices, most played first, without repeats. */
  later: OpggPick[];
  skills: { start: BasicSkill[]; max: BasicSkill[]; games: number; wins: number } | null;
  /** The champion's tier and rates in this mode and lane. */
  summary: OpggSummary | null;
  /** Lane opponents: `weak` beat this champion, `strong` lose to it. Wins are this champion's. */
  counters: { weak: OpggMatchup[]; strong: OpggMatchup[] };
};
export type OpggSummary = { tier: Tier | null; rank: number | null; games: number; winRate: number | null; pickRate: number | null; banRate: number | null };
export type OpggMatchup = { championId: number; games: number; wins: number };
/** A champion in a lane of OP.GG's tier list (Summoner's Rift, ranked). */
export type OpggMetaEntry = { championId: number; position: Position; tier: Tier; rank: number; games: number; wins: number; pickRate: number; banRate: number; roleRate: number };
/** A champion's ARAM tier on OP.GG. */
export type OpggAramEntry = { championId: number; tier: Tier | null; rank: number | null; games: number; winRate: number | null; pickRate: number | null; banRate: number | null };

/** OP.GG's tiers (1 = OP … 5 = weak; 0 = OP in some lists) on the app's scale. */
export function opggTier(value: unknown, rip = false): Tier | null {
  if (rip) return 'D';
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return (['S+', 'S+', 'S', 'A', 'B', 'C'] as const)[Math.max(0, Math.min(5, Math.round(value)))];
}

// ---------- the response format ----------
// The server answers in a compact positional notation, not JSON:
//   class CoreItems: ids,play,win
//   ...
//   LolGetChampionAnalysis("Wukong",Data(CoreItems([3078,3071,6333],507,296),...))
// Each `Name(...)` is an object whose fields the matching `class` line names, in order.

type Value = string | number | boolean | null | Value[] | { [key: string]: Value };

class Reader {
  private at = 0;
  constructor(private readonly text: string, private readonly classes: Map<string, string[]>) {}

  read(): Value {
    const value = this.value();
    this.space();
    if (this.at < this.text.length) throw new Error('OP.GG: resposta com texto a mais.');
    return value;
  }

  private space(): void { while (/\s/.test(this.text[this.at] ?? '')) this.at++; }

  private value(): Value {
    this.space();
    const char = this.text[this.at];
    if (char === '"') return this.string();
    if (char === '[') return this.list(']');
    if (char === '-' || /\d/.test(char ?? '')) return this.number();
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.text.slice(this.at))?.[0];
    if (!name) throw new Error('OP.GG: resposta em formato inesperado.');
    this.at += name.length;
    if (this.text[this.at] !== '(') {
      if (name === 'null' || name === 'None') return null;
      if (name === 'true' || name === 'True') return true;
      if (name === 'false' || name === 'False') return false;
      throw new Error('OP.GG: resposta em formato inesperado.');
    }
    const args = this.list(')');
    const fields = this.classes.get(name);
    if (!fields) return args;
    return Object.fromEntries(fields.map((field, index) => [field, args[index] ?? null]));
  }

  private list(end: ']' | ')'): Value[] {
    this.at++; // [ or (
    const items: Value[] = [];
    this.space();
    if (this.text[this.at] === end) { this.at++; return items; }
    for (;;) {
      items.push(this.value());
      this.space();
      const char = this.text[this.at++];
      if (char === end) return items;
      if (char !== ',') throw new Error('OP.GG: resposta em formato inesperado.');
    }
  }

  private string(): string {
    const match = /^"(?:[^"\\]|\\.)*"/.exec(this.text.slice(this.at));
    if (!match) throw new Error('OP.GG: texto sem fim na resposta.');
    this.at += match[0].length;
    return JSON.parse(match[0]) as string;
  }

  private number(): number {
    const match = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.text.slice(this.at));
    if (!match) throw new Error('OP.GG: número inválido na resposta.');
    this.at += match[0].length;
    return Number(match[0]);
  }
}

/** The tool's text answer as plain objects. */
export function parseOpggText(text: string): Value {
  const lines = text.split('\n');
  const classes = new Map<string, string[]>();
  let start = 0;
  for (; start < lines.length; start++) {
    const line = lines[start].trim();
    if (!line) continue;
    const header = /^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
    if (!header) break;
    classes.set(header[1], header[2].split(',').map(field => field.trim()).filter(Boolean));
  }
  return new Reader(lines.slice(start).join('\n'), classes).read();
}

// ---------- the build ----------

type Obj = { [key: string]: Value };
const obj = (value: Value | undefined): Obj | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null);
const count = (value: Value | undefined): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
const ids = (value: Value | undefined): number[] =>
  Array.isArray(value) ? value.filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0) : [];
const keys = (value: Value | undefined): BasicSkill[] =>
  Array.isArray(value) ? value.filter((key): key is BasicSkill => key === 'Q' || key === 'W' || key === 'E') : [];

function pick(value: Value | undefined): OpggPick | null {
  const raw = obj(value);
  const list = ids(raw?.ids);
  return raw && list.length ? { ids: list, games: count(raw.play), wins: count(raw.win) } : null;
}

const lanes: Record<string, Position> = { TOP: 'TOP', JUNGLE: 'JUNGLE', MID: 'MIDDLE', MIDDLE: 'MIDDLE', ADC: 'BOTTOM', BOTTOM: 'BOTTOM', SUPPORT: 'UTILITY', UTILITY: 'UTILITY' };

/** The lanes OP.GG has for the champion, most played first. */
export function opggLanes(parsed: Value): Position[] {
  const summary = obj(obj(obj(parsed)?.data)?.summary);
  const list = Array.isArray(summary?.positions) ? summary.positions.map(obj).filter((item): item is Obj => item !== null) : [];
  return list
    .map(item => ({ lane: typeof item.name === 'string' ? lanes[item.name.toUpperCase()] : undefined, share: Number(obj(item.stats)?.role_rate ?? 0) }))
    .filter((item): item is { lane: Position; share: number } => Boolean(item.lane))
    .sort((a, b) => b.share - a.share)
    .map(item => item.lane);
}

export function opggBuild(parsed: Value, position: Position | null): OpggBuild | null {
  const data = obj(obj(parsed)?.data);
  if (!data) return null;
  const rawRunes = obj(data.runes);
  const primary = ids(rawRunes?.primary_rune_ids);
  const secondary = ids(rawRunes?.secondary_rune_ids);
  const shards = ids(rawRunes?.stat_mod_ids);
  const runes: OpggRunes | null = rawRunes && primary.length === 4 && secondary.length === 2 && shards.length === 3
    ? { primaryStyleId: count(rawRunes.primary_page_id), subStyleId: count(rawRunes.secondary_page_id), perks: [...primary, ...secondary, ...shards], games: count(rawRunes.play), wins: count(rawRunes.win) }
    : null;

  const core = pick(data.core_items);
  const boots = pick(data.boots);
  const taken = new Set([...(core?.ids ?? []), ...(boots?.ids ?? [])]);
  const later: OpggPick[] = [];
  for (const field of ['fourth_items', 'fifth_items', 'sixth_items']) {
    const options = (Array.isArray(data[field]) ? data[field] as Value[] : []).map(pick).filter((item): item is OpggPick => item !== null);
    for (const option of options) {
      if (option.ids.length !== 1 || taken.has(option.ids[0])) continue;
      taken.add(option.ids[0]);
      later.push(option);
    }
  }

  const order = obj(data.skills);
  const mastery = obj(data.skill_masteries);
  const max = [...new Set(keys(mastery?.ids))];
  const start = keys(order?.order).slice(0, 3);
  const skills = max.length === 3 && start.length === 3
    ? { start, max, games: count(mastery?.play ?? order?.play), wins: count(mastery?.win ?? order?.win) }
    : null;

  const average = obj(obj(data.summary)?.average_stats);
  const games = average?.play;
  const build: OpggBuild = {
    games: typeof games === 'number' ? count(games) : null, position,
    runes, spells: pick(data.summoner_spells), starting: pick(data.starter_items), core, boots, later, skills,
    summary: summaryOf(average), counters: { weak: matchupsOf(data.weak_counters), strong: matchupsOf(data.strong_counters) },
  };
  return build.runes || build.core || build.spells || build.skills ? build : null;
}

const rate = (value: Value | undefined): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null);

function summaryOf(average: Obj | null): OpggSummary | null {
  if (!average) return null;
  const rank = typeof average.rank === 'number' && average.rank > 0 ? Math.round(average.rank) : null;
  return { tier: opggTier(average.tier), rank, games: count(average.play), winRate: rate(average.win_rate), pickRate: rate(average.pick_rate), banRate: rate(average.ban_rate) };
}

function matchupsOf(value: Value | undefined): OpggMatchup[] {
  return (Array.isArray(value) ? value : []).map(obj).filter((item): item is Obj => item !== null).flatMap(item => {
    const championId = count(item.champion_id);
    const games = count(item.play);
    const myRate = rate(item.my_win_rate) ?? rate(item.win_rate);
    const wins = typeof item.win === 'number' ? count(item.win) : myRate !== null ? Math.round(games * myRate) : null;
    return championId && games && wins !== null ? [{ championId, games, wins: Math.min(wins, games) }] : [];
  });
}

/** "Dr. Mundo", "Nunu & Willump" → keys to match OP.GG's names and the client's aliases. */
const key = (text: string) => text.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/** The lane tier lists of lol_list_lane_meta_champions, with champion ids from lol_list_champions. */
export function opggMeta(parsed: Value, champions: Value): OpggMetaEntry[] {
  const ids = new Map<string, number>();
  const list = obj(obj(champions)?.data)?.champions;
  for (const item of (Array.isArray(list) ? list : []).map(obj)) {
    const id = count(item?.champion_id);
    // The list also has special variants with the same names ("Jade_Annie", 60001): real champions come first.
    if (!id || id >= 10000) continue;
    for (const name of [item?.key, item?.name]) if (typeof name === 'string' && !ids.has(key(name))) ids.set(key(name), id);
  }
  const byLane = obj(obj(obj(parsed)?.data)?.positions);
  const entries: OpggMetaEntry[] = [];
  for (const [field, rows] of Object.entries(byLane ?? {})) {
    const position = lanes[field.toUpperCase()];
    if (!position || !Array.isArray(rows)) continue;
    for (const row of rows.map(obj)) {
      const championId = typeof row?.champion === 'string' ? ids.get(key(row.champion)) : undefined;
      const tier = opggTier(row?.tier, row?.is_rip === true);
      if (!row || !championId || !tier) continue;
      const games = count(row.play);
      const winRate = rate(row.win_rate) ?? 0;
      entries.push({
        championId, position, tier, rank: count(row.rank), games, wins: typeof row.win === 'number' ? Math.min(count(row.win), games) : Math.round(games * winRate),
        pickRate: rate(row.pick_rate) ?? 0, banRate: rate(row.ban_rate) ?? 0, roleRate: rate(row.role_rate) ?? 0,
      });
    }
  }
  return entries;
}

/**
 * OP.GG's tiers of the ARAM: Desordem augments for a champion, by augment id (the client's ids).
 * Its list has tiers 3 to 5 only: an augment missing from it is in OP.GG's two best tiers, or unknown to it.
 */
export function opggAugments(parsed: Value): Map<number, number> {
  const list = obj(obj(parsed)?.data)?.augments;
  const tiers = new Map<number, number>();
  for (const item of (Array.isArray(list) ? list : []).map(obj)) {
    const id = count(item?.id);
    const tier = item?.tier;
    if (id && typeof tier === 'number' && Number.isInteger(tier) && tier >= 1 && tier <= 5) tiers.set(id, tier);
  }
  return tiers;
}

// ---------- the client ----------

/** OP.GG's game mode for a queue family; null where OP.GG has no builds (Arena, rotating modes). */
export function opggMode(group: QueueGroup): 'ranked' | 'aram' | null {
  if (group === 'ranked' || group === 'normal') return 'ranked';
  // ARAM: Desordem has no page of its own: ARAM's items and runes are the closest.
  if (group === 'aram' || group === 'mayhem') return 'aram';
  return null;
}

const opggPositions: Record<Position, string> = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'adc', UTILITY: 'support' };

/** "MonkeyKing" → "MONKEYKING": OP.GG ignores underscores, and the client's alias is its key. */
export const opggChampion = (alias: string) => alias.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

const buildFields = [
  'data.summary.average_stats.{play}',
  'data.runes.{primary_page_id,primary_rune_ids[],secondary_page_id,secondary_rune_ids[],stat_mod_ids[],play,win}',
  'data.summoner_spells.{ids[],play,win}',
  'data.starter_items.{ids[],play,win}',
  'data.core_items.{ids[],play,win}',
  'data.boots.{ids[],play,win}',
  'data.fourth_items[].{ids[],play,win}',
  'data.fifth_items[].{ids[],play,win}',
  'data.sixth_items[].{ids[],play,win}',
  'data.skills.{order[],play,win}',
  'data.skill_masteries.{ids[],play,win}',
  'data.summary.average_stats.{play,win_rate,pick_rate,ban_rate,tier,rank}',
  'data.weak_counters[].{champion_id,play,win,my_win_rate}',
  'data.strong_counters[].{champion_id,play,win,my_win_rate}',
];
const metaLanes = ['top', 'jungle', 'mid', 'adc', 'support'];
const metaFields = metaLanes.map(lane => `data.positions.${lane}[].{champion,is_rip,play,win,win_rate,pick_rate,ban_rate,role_rate,tier,rank}`);
const aramFields = ['data.summary.average_stats.{play,win_rate,pick_rate,ban_rate,tier,rank}'];
const laneFields = ['data.summary.positions[].name', 'data.summary.positions[].stats.{role_rate}'];

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
/** Where the ARAM tiers are kept between runs: they take one request per champion. */
export type OpggStore = { read(): Promise<string | null>; write(text: string): Promise<void> };
type Options = { fetch?: Fetch; now?: () => number; timeoutMs?: number; ttlMs?: number; store?: OpggStore; concurrency?: number };

/** Builds from OP.GG, kept for a few hours: the numbers move with the patch, not by the minute. */
export class OpggClient {
  private readonly cache = new Map<string, { at: number; value: Promise<OpggBuild | null> }>();
  private readonly fetch: Fetch;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly ttlMs: number;
  private readonly store: OpggStore | null;
  private readonly concurrency: number;
  private id = 0;
  private meta: { at: number; value: Promise<OpggMetaEntry[]> } | null = null;
  private aram: { at: number; entries: Map<number, OpggAramEntry> } | null = null;
  private aramLoading: Promise<OpggAramEntry[]> | null = null;
  private readonly augments = new Map<number, { at: number; value: Promise<Map<number, number> | null> }>();

  constructor(options: Options = {}) {
    this.fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.ttlMs = options.ttlMs ?? 6 * 60 * 60 * 1000;
    this.store = options.store ?? null;
    this.concurrency = options.concurrency ?? 6;
  }

  /** OP.GG's tier list of every lane (ranked, Summoner's Rift). Empty when OP.GG does not answer. */
  laneMeta(): Promise<OpggMetaEntry[]> {
    if (this.meta && this.now() - this.meta.at < this.ttlMs) return this.meta.value;
    const value = Promise.all([
      this.call('lol_list_lane_meta_champions', { position: 'all', desired_output_fields: metaFields }),
      this.call('lol_list_champions', { desired_output_fields: ['data.champions[].{champion_id,key,name}'] }),
    ]).then(([meta, champions]) => opggMeta(meta, champions)).catch(() => [] as OpggMetaEntry[]);
    const entry = { at: this.now(), value };
    this.meta = entry;
    void value.then(result => { if (!result.length && this.meta === entry) this.meta = null; });
    return value;
  }

  /**
   * Every champion's ARAM tier: OP.GG has no ARAM tier list, so one light request per champion, a few at
   * a time, kept on disk for twice the usual time. Champions OP.GG does not answer for are left out.
   */
  async aramTiers(champions: Array<{ id: number; alias: string }>): Promise<OpggAramEntry[]> {
    const ttl = this.ttlMs * 2;
    if (!this.aram && this.store) {
      const saved = await this.store.read().catch(() => null);
      try {
        const parsed = saved ? JSON.parse(saved) as { at?: unknown; entries?: unknown } : null;
        if (parsed && typeof parsed.at === 'number' && Array.isArray(parsed.entries)) {
          this.aram = { at: parsed.at, entries: new Map((parsed.entries as OpggAramEntry[]).filter(item => Number.isSafeInteger(item?.championId)).map(item => [item.championId, item])) };
        }
      } catch { /* A broken file is fetched again. */ }
    }
    if (this.aram && this.now() - this.aram.at < ttl && this.aram.entries.size >= champions.length * 0.8) return [...this.aram.entries.values()];
    this.aramLoading ??= this.loadAram(champions).finally(() => { this.aramLoading = null; });
    return this.aramLoading;
  }

  private async loadAram(champions: Array<{ id: number; alias: string }>): Promise<OpggAramEntry[]> {
    const entries = new Map<number, OpggAramEntry>();
    const queue = [...champions];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const champion = next;
        const parsed = await this.call('lol_get_champion_analysis', { champion: opggChampion(champion.alias), game_mode: 'aram', position: 'mid', desired_output_fields: aramFields }).catch(() => null);
        const summary = parsed ? summaryOf(obj(obj(obj(obj(parsed)?.data)?.summary)?.average_stats)) : null;
        if (summary?.games) entries.set(champion.id, { championId: champion.id, ...summary });
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, champions.length) }, worker));
    if (!entries.size) return this.aram ? [...this.aram.entries.values()] : [];
    this.aram = { at: this.now(), entries };
    await this.store?.write(JSON.stringify({ at: this.aram.at, entries: [...entries.values()] })).catch(() => undefined);
    return [...entries.values()];
  }

  /** OP.GG's augment tiers for a champion in ARAM: Desordem (see `opggAugments`); null when OP.GG does not answer. */
  aramAugments(championId: number): Promise<Map<number, number> | null> {
    const cached = this.augments.get(championId);
    if (cached && this.now() - cached.at < this.ttlMs) return cached.value;
    const value = this.call('lol_list_aram_augments', { champion_id: championId, desired_output_fields: ['data.augments[].{id,tier}'] })
      .then(parsed => { const tiers = opggAugments(parsed); return tiers.size ? tiers : null; }).catch(() => null);
    const entry = { at: this.now(), value };
    this.augments.set(championId, entry);
    void value.then(result => { if (!result && this.augments.get(championId) === entry) this.augments.delete(championId); });
    return value;
  }

  /**
   * The build of a champion (by its client alias) in a mode and lane. Without a lane on Summoner's
   * Rift, the champion's main lane on OP.GG. Null when OP.GG has no build for it or does not answer.
   */
  build(alias: string, group: QueueGroup, position: Position | null): Promise<OpggBuild | null> {
    const mode = opggMode(group);
    if (!mode || !alias) return Promise.resolve(null);
    const lane = mode === 'ranked' ? position : null;
    const key = `${opggChampion(alias)}:${mode}:${lane ?? ''}`;
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < this.ttlMs) return cached.value;
    const value = this.load(opggChampion(alias), mode, lane).catch(() => null);
    this.cache.set(key, { at: this.now(), value });
    // A failure is not kept: the next champion select tries again.
    void value.then(result => { if (!result && this.cache.get(key)?.value === value) this.cache.delete(key); });
    return value;
  }

  private async load(champion: string, mode: 'ranked' | 'aram', position: Position | null): Promise<OpggBuild | null> {
    // OP.GG asks for a lane even in ARAM, where it is ignored.
    if (mode === 'aram') return opggBuild(await this.analysis(champion, mode, 'mid', buildFields), null);
    if (position) return opggBuild(await this.analysis(champion, mode, opggPositions[position], buildFields), position);
    const first = await this.analysis(champion, mode, 'mid', [...laneFields, ...buildFields]);
    const main = opggLanes(first)[0] ?? 'MIDDLE';
    if (main === 'MIDDLE') return opggBuild(first, main);
    return opggBuild(await this.analysis(champion, mode, opggPositions[main], buildFields), main);
  }

  private analysis(champion: string, mode: string, position: string, fields: string[]): Promise<Value> {
    return this.call('lol_get_champion_analysis', { champion, game_mode: mode, position, desired_output_fields: fields });
  }

  private async call(tool: string, args: Record<string, unknown>): Promise<Value> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetch(opggEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0', id: ++this.id, method: 'tools/call',
          params: { name: tool, arguments: { ...args, client_app: 'LeagueParca' } },
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`OP.GG respondeu ${response.status}.`);
      const body = await response.text();
      // Streamable HTTP may answer as server-sent events: the JSON is on the data line.
      const json = body.trimStart().startsWith('{') ? body : body.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).pop() ?? '';
      const message = JSON.parse(json) as { error?: { message?: string }; result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean } };
      if (message.error) throw new Error(`OP.GG: ${message.error.message ?? 'erro'}`);
      const text = message.result?.content?.find(part => part.type === 'text')?.text;
      if (!text || message.result?.isError) throw new Error('OP.GG não devolveu a build.');
      return parseOpggText(text);
    } finally { clearTimeout(timer); }
  }
}
