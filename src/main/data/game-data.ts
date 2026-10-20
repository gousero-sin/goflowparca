import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Ability, GameIndex } from '../../shared/contracts';
import { comparePatch } from '../../shared/queues';
import type { ItemInfo } from '../stats/aggregate';

type LcuClient = { request<T>(method: string, path: string, body?: unknown): Promise<T> };
type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : {});
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(record) : []);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const ids = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is number => Number.isSafeInteger(item) && item > 0) : []);
const text = (value: unknown, max = 120) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
/** Client asset paths only: they become parca:// URLs in the interface. */
const asset = (value: unknown) => {
  const raw = text(value, 300);
  return raw && raw.startsWith('/lol-game-data/assets/') ? raw : null;
};

/** Plain text from the client's tooltip markup (<magicDamage>, <br>...). */
export function plainText(markup: string | null, max = 600): string {
  if (!markup) return '';
  return markup.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

export type DataItem = { id: number; name: string; icon: string | null; price: number; from: number[]; to: number[]; categories: string[]; inStore: boolean };
export type ChampionStatic = { id: number; name: string; alias: string; title: string; roles: string[]; damageType: string | null; difficulty: number | null; abilities: Ability[] };
/** Everything cached for one patch. */
export type GameDataFile = {
  patch: string;
  champions: Array<{ id: number; name: string; alias: string; roles: string[] }>;
  items: DataItem[];
  perks: Array<{ id: number; name: string; icon: string | null; short: string | null }>;
  styles: Array<{ id: number; name: string; icon: string | null; slots: Array<{ type: string; perks: number[] }>; allowedSubStyles: number[] }>;
  spells: Array<{ id: number; name: string; icon: string | null; modes: string[] }>;
  augments: Array<{ id: number; name: string; icon: string | null; rarity: string | null; nameId: string | null }>;
};

export function parseGameData(patch: string, raw: { champions: unknown; items: unknown; perks: unknown; styles: unknown; spells: unknown; augments: unknown }): GameDataFile {
  return {
    patch,
    champions: list(raw.champions).filter(item => num(item.id) > 0 && text(item.name)).map(item => ({
      id: num(item.id), name: text(item.name)!, alias: text(item.alias) ?? text(item.name)!, roles: (Array.isArray(item.roles) ? item.roles : []).filter((role): role is string => typeof role === 'string'),
    })),
    items: list(raw.items).filter(item => num(item.id) > 0 && text(item.name)).map(item => ({
      id: num(item.id), name: text(item.name)!, icon: asset(item.iconPath), price: num(item.priceTotal), from: ids(item.from), to: ids(item.to),
      categories: (Array.isArray(item.categories) ? item.categories : []).filter((category): category is string => typeof category === 'string'),
      inStore: item.inStore !== false,
    })),
    perks: list(raw.perks).filter(item => num(item.id) > 0 && text(item.name)).map(item => ({ id: num(item.id), name: text(item.name)!, icon: asset(item.iconPath), short: plainText(text(item.shortDesc, 800), 240) || null })),
    styles: list(raw.styles).filter(item => num(item.id) > 0 && text(item.name)).map(item => ({
      id: num(item.id), name: text(item.name)!, icon: asset(item.iconPath), allowedSubStyles: ids(item.allowedSubStyles),
      slots: list(item.slots).map(slot => ({ type: text(slot.type) ?? '', perks: ids(slot.perks) })),
    })),
    spells: list(raw.spells).filter(item => num(item.id) > 0 && text(item.name)).map(item => ({
      id: num(item.id), name: text(item.name)!, icon: asset(item.iconPath), modes: (Array.isArray(item.gameModes) ? item.gameModes : []).filter((mode): mode is string => typeof mode === 'string'),
    })),
    augments: list(raw.augments).filter(item => num(item.id) > 0 && text(item.nameTRA)).map(item => ({
      id: num(item.id), name: text(item.nameTRA)!, icon: asset(item.augmentSmallIconPath), rarity: text(item.rarity, 20), nameId: text(item.augmentNameId),
    })),
  };
}

export function itemInfo(data: GameDataFile): ItemInfo {
  return new Map(data.items.map(item => [item.id, {
    price: item.price, to: item.to, boots: item.categories.includes('Boots'),
    consumable: item.categories.includes('Consumable'), trinket: item.categories.includes('Trinket') || (item.categories.includes('Vision') && item.price === 0),
  }]));
}

export function gameIndex(data: GameDataFile | null): GameIndex {
  if (!data) return { patch: null, champions: [], items: {}, perks: {}, styles: {}, spells: {}, augments: {} };
  return {
    patch: data.patch,
    champions: data.champions.map(({ id, name, alias, roles }) => ({ id, name, alias, roles })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    items: Object.fromEntries(data.items.map(item => [item.id, { name: item.name, icon: item.icon, price: item.price }])),
    perks: Object.fromEntries(data.perks.map(perk => [perk.id, { name: perk.name, icon: perk.icon, short: perk.short }])),
    styles: Object.fromEntries(data.styles.map(style => [style.id, { name: style.name, icon: style.icon, slots: style.slots.map(slot => slot.perks) }])),
    spells: Object.fromEntries(data.spells.map(spell => [spell.id, { name: spell.name, icon: spell.icon }])),
    augments: Object.fromEntries(data.augments.map(augment => [augment.id, { name: augment.name, icon: augment.icon, rarity: augment.rarity }])),
  };
}

const abilityKeys = ['Q', 'W', 'E', 'R'] as const;

export function parseChampion(raw: unknown): ChampionStatic | null {
  const data = record(raw);
  if (!num(data.id) || !text(data.name)) return null;
  const tactical = record(data.tacticalInfo);
  const passive = record(data.passive);
  const spells = list(data.spells);
  const abilities: Ability[] = [
    { key: 'P', name: text(passive.name) ?? 'Passiva', icon: asset(passive.abilityIconPath), description: plainText(text(passive.description, 1200)) },
    ...abilityKeys.map((key, index) => {
      const spell = spells.find(item => text(item.spellKey)?.toUpperCase() === key) ?? spells[index] ?? {};
      return { key, name: text(spell.name) ?? key, icon: asset(spell.abilityIconPath), description: plainText(text(spell.description, 1200) ?? text(spell.dynamicDescription, 1200)) };
    }),
  ];
  return {
    id: num(data.id), name: text(data.name)!, alias: text(data.alias) ?? text(data.name)!, title: text(data.title) ?? '',
    roles: (Array.isArray(data.roles) ? data.roles : []).filter((role): role is string => typeof role === 'string'),
    damageType: text(tactical.damageType, 20), difficulty: Number.isFinite(tactical.difficulty) ? num(tactical.difficulty) : null,
    abilities,
  };
}

/**
 * The game's data as the client has it (Brazilian names), cached on disk per patch so the pages work
 * with the client closed. A new patch is fetched once, when the client reports it.
 */
export class GameData {
  private data: GameDataFile | null = null;
  private loading: Promise<GameDataFile | null> | null = null;
  private readonly champions = new Map<number, ChampionStatic>();

  constructor(private readonly lcu: LcuClient, private readonly directory: string) {}

  /** The loaded data; `patch` is the client's, when known: another patch is fetched again. */
  load(patch: string | null = null): Promise<GameDataFile | null> {
    if (this.data && (!patch || this.data.patch === patch)) return Promise.resolve(this.data);
    this.loading ??= this.fetch(patch).finally(() => { this.loading = null; });
    return this.loading;
  }

  current(): GameDataFile | null { return this.data; }

  async index(): Promise<GameIndex> { return gameIndex(await this.load()); }

  async items(): Promise<ItemInfo> {
    const data = await this.load();
    return data ? itemInfo(data) : new Map();
  }

  championName(id: number | null | undefined): string | null {
    return id ? this.data?.champions.find(champion => champion.id === id)?.name ?? null : null;
  }

  championRoles(id: number): string[] {
    return this.data?.champions.find(champion => champion.id === id)?.roles ?? [];
  }

  async champion(id: number): Promise<ChampionStatic | null> {
    const cached = this.champions.get(id);
    if (cached) return cached;
    const data = await this.load();
    const file = data ? path.join(this.directory, data.patch, `champion-${id}.json`) : null;
    let parsed: ChampionStatic | null = null;
    if (file) { try { parsed = parseChampion(JSON.parse(await readFile(file, 'utf8'))); } catch { parsed = null; } }
    if (!parsed) {
      try {
        const raw = await this.lcu.request<unknown>('GET', `/lol-game-data/assets/v1/champions/${id}.json`);
        parsed = parseChampion(raw);
        if (parsed && file) await mkdir(path.dirname(file), { recursive: true }).then(() => writeFile(file, JSON.stringify(raw), 'utf8')).catch(() => undefined);
      } catch { parsed = null; }
    }
    if (parsed) this.champions.set(id, parsed);
    return parsed;
  }

  private async fetch(patch: string | null): Promise<GameDataFile | null> {
    const clientPatch = patch ?? await this.lcu.request<unknown>('GET', '/lol-patch/v1/game-version').then(raw => (typeof raw === 'string' ? /^(\d+)\.(\d+)/.exec(raw) : null), () => null).then(match => (match ? `${Number(match[1])}.${Number(match[2])}` : null));
    if (clientPatch) {
      const cached = await this.read(clientPatch);
      if (cached) return this.use(cached);
      try {
        const get = (route: string) => this.lcu.request<unknown>('GET', route);
        const [champions, items, perks, styles, spells, augments] = await Promise.all([
          get('/lol-game-data/assets/v1/champion-summary.json'), get('/lol-game-data/assets/v1/items.json'),
          get('/lol-perks/v1/perks'), get('/lol-perks/v1/styles'),
          get('/lol-game-data/assets/v1/summoner-spells.json').catch(() => []), get('/lol-game-data/assets/v1/cherry-augments.json').catch(() => []),
        ]);
        const data = parseGameData(clientPatch, { champions, items, perks, styles, spells, augments });
        if (data.champions.length && data.items.length) {
          await mkdir(this.directory, { recursive: true });
          await writeFile(path.join(this.directory, `${clientPatch}.json`), JSON.stringify(data), 'utf8').catch(() => undefined);
          return this.use(data);
        }
      } catch { /* Client gone mid-way: fall back to the newest cached patch. */ }
    }
    if (this.data) return this.data;
    return this.use(await this.newestCached());
  }

  private use(data: GameDataFile | null): GameDataFile | null {
    if (data && data.patch !== this.data?.patch) this.champions.clear();
    if (data) this.data = data;
    return this.data;
  }

  private async read(patch: string): Promise<GameDataFile | null> {
    try {
      const data = JSON.parse(await readFile(path.join(this.directory, `${patch}.json`), 'utf8')) as GameDataFile;
      return data?.patch === patch && Array.isArray(data.champions) && Array.isArray(data.items) ? data : null;
    } catch { return null; }
  }

  private async newestCached(): Promise<GameDataFile | null> {
    try {
      const patches = (await readdir(this.directory)).map(name => /^(\d+\.\d+)\.json$/.exec(name)?.[1]).filter((value): value is string => Boolean(value)).sort(comparePatch);
      return patches.length ? this.read(patches.at(-1)!) : null;
    } catch { return null; }
  }
}
