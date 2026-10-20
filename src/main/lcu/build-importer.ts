import { randomUUID } from 'node:crypto';
import type { BuildPart, BuildPlan, BuildRef, FlashKey, GameInfo } from '../../shared/contracts';
import type { ItemBook, LivePlan } from '../live/live-coach';

type LcuClient = { request<T>(method: string, path: string, body?: unknown): Promise<T> };

export type Perk = { id: number; name: string };
export type RuneStyle = { id: number; name: string; allowedSubStyles: number[]; slots: Array<{ type: string; perks: number[] }> };
export type CatalogItem = { id: number; name: string };
/** A summoner spell and the game modes it can be picked in (CLASSIC, ARAM, KIWI...). */
export type CatalogSpell = { id: number; name: string; modes: string[] };
export type Catalog = {
  styles: RuneStyle[]; perks: Map<number, string>; items: CatalogItem[]; champions: Map<number, string>; spells: CatalogSpell[];
  /** Every item with its total price and recipe, for the in-game coach; consumables are left out. */
  book: ItemBook;
};
export type RunePage = { primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; notes: string[] };
export type ItemBlocks = { blocks: Array<{ type: string; items: Array<{ id: string; count: number }> }>; notes: string[] };

export const pagePrefix = 'Parça';

// ---------- name matching ----------

export function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function bigrams(value: string): string[] {
  const compact = value.replace(/ /g, '');
  const grams: string[] = [];
  for (let i = 0; i < compact.length - 1; i++) grams.push(compact.slice(i, i + 2));
  return grams;
}

/** 1 for the same name, lower for looser matches (Dice coefficient on letter pairs). */
export function similarity(a: string, b: string): number {
  const x = normalize(a), y = normalize(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  // "Botas" is inside "Botas do Feiticeiro" but is another item: containment only counts for similar lengths.
  const ratio = Math.min(x.length, y.length) / Math.max(x.length, y.length);
  if (ratio >= 0.6 && (x.includes(y) || y.includes(x))) return 0.9;
  const gx = bigrams(x), gy = bigrams(y);
  const pool = [...gy];
  let hits = 0;
  for (const gram of gx) {
    const index = pool.indexOf(gram);
    if (index >= 0) { hits++; pool.splice(index, 1); }
  }
  return (2 * hits) / (gx.length + gy.length || 1);
}

/**
 * Long words of the wanted name that only one candidate has ("rabadon", "feiticeiro") vote for it,
 * so "Chapéu Mortal de Rabadon" still finds "Capuz da Morte de Rabadon". Ties give no answer.
 */
function distinctiveMatch<T extends { id: number; name: string }>(wanted: string, candidates: T[]): T | null {
  const words = (value: string) => new Set(normalize(value).split(' ').filter(word => word.length >= 5));
  const votes = new Map<T, number>();
  for (const word of words(wanted)) {
    const owners = candidates.filter(candidate => words(candidate.name).has(word));
    if (owners.length === 1) votes.set(owners[0], (votes.get(owners[0]) ?? 0) + word.length);
  }
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  return ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : null;
}

/** Best candidate for a reference: exact name, then a valid id, then the closest name above `threshold`. */
function match<T extends { id: number; name: string }>(wanted: BuildRef, candidates: T[], threshold: number, distinctive = false): T | null {
  const exact = candidates.find(candidate => normalize(candidate.name) === normalize(wanted.name));
  if (exact) return exact;
  if (wanted.id !== undefined) {
    const byId = candidates.find(candidate => candidate.id === wanted.id);
    if (byId) return byId;
  }
  let best: T | null = null;
  let score = threshold;
  for (const candidate of candidates) {
    const value = similarity(wanted.name, candidate.name);
    if (value >= score) { best = candidate; score = value; }
  }
  return best ?? (distinctive ? distinctiveMatch(wanted.name, candidates) : null);
}

// ---------- runes ----------

/** Rune rows offer three or four very different names, so a looser match is still unambiguous. */
const runeThreshold = 0.62;

function slotPerks(style: RuneStyle, index: number, perks: Map<number, string>): Perk[] {
  return (style.slots[index]?.perks ?? []).map(id => ({ id, name: perks.get(id) ?? '' }));
}

function styleByName(name: string | undefined, styles: RuneStyle[]): RuneStyle | null {
  return name ? match({ name }, styles, 0.7) : null;
}

/** Style whose slots contain any of the wanted runes (used when the tree name is missing or wrong). */
function styleWithPerks(wanted: BuildRef[], styles: RuneStyle[], perks: Map<number, string>, fromSlot: number): RuneStyle | null {
  let best: RuneStyle | null = null;
  let hits = 0;
  for (const style of styles) {
    const pool = style.slots.slice(fromSlot).filter(slot => slot.type !== 'kStatMod').flatMap(slot => slot.perks).map(id => ({ id, name: perks.get(id) ?? '' }));
    const count = wanted.filter(ref => match(ref, pool, runeThreshold)).length;
    if (count > hits) { best = style; hits = count; }
  }
  return best;
}

export function resolveRunes(runes: NonNullable<BuildPlan['runes']>, catalog: Catalog): RunePage {
  const { styles, perks } = catalog;
  const notes: string[] = [];
  const primary = styleWithPerks(runes.primary.slice(0, 1), styles, perks, 0) ?? styleByName(runes.primaryTree, styles);
  if (!primary) throw new Error('Não reconheci a árvore principal das runas.');

  const selected: number[] = [];
  for (let slot = 0; slot < 4; slot++) {
    const options = slotPerks(primary, slot, perks);
    const found = runes.primary.map(ref => match(ref, options, runeThreshold)).find(Boolean);
    if (!found && slot === 0) throw new Error(`Pedra angular de ${primary.name} não reconhecida (${runes.primary[0]?.name || 'faltando'}).`);
    // A wrong rune in a minor row should not sink the whole page: use the row's first option and say so.
    if (!found) notes.push(`${primary.name} linha ${slot}: usei ${options[0].name}`);
    selected.push((found ?? options[0]).id);
  }

  const subCandidates = styles.filter(style => style.id !== primary.id && (!primary.allowedSubStyles.length || primary.allowedSubStyles.includes(style.id)));
  const secondary = styleWithPerks(runes.secondary, subCandidates, perks, 1) ?? styleByName(runes.secondaryTree, subCandidates);
  if (!secondary) throw new Error('Não reconheci a árvore secundária das runas.');
  const usedRows = new Set<number>();
  const minorRows = secondary.slots.map((slot, index) => ({ slot, index })).filter(({ slot, index }) => index > 0 && slot.type !== 'kStatMod').map(({ index }) => index);
  for (const ref of runes.secondary) {
    for (const slot of minorRows) {
      if (usedRows.has(slot)) continue;
      const found = match(ref, slotPerks(secondary, slot, perks), runeThreshold);
      if (found) { selected.push(found.id); usedRows.add(slot); break; }
    }
  }
  for (const slot of minorRows) {
    if (usedRows.size >= 2) break;
    if (usedRows.has(slot)) continue;
    const fallback = slotPerks(secondary, slot, perks)[0];
    notes.push(`${secondary.name}: usei ${fallback.name}`);
    selected.push(fallback.id);
    usedRows.add(slot);
  }

  const shardRows = primary.slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.type === 'kStatMod');
  shardRows.forEach(({ index }, row) => {
    const options = slotPerks(primary, index, perks);
    const wanted = runes.shards[row];
    const found = wanted ? match(wanted, options, runeThreshold) : null;
    if (!found) notes.push(`fragmento ${row + 1}: usei ${options[0]?.name ?? 'o padrão'}`);
    selected.push((found ?? options[0]).id);
  });

  return { primaryStyleId: primary.id, subStyleId: secondary.id, selectedPerkIds: selected, notes };
}

// ---------- items ----------

export function resolveItems(blocks: NonNullable<BuildPlan['items']>, catalog: Catalog): ItemBlocks {
  const notes: string[] = [];
  const resolved = blocks.map(block => {
    const items: Array<{ id: string; count: number }> = [];
    for (const ref of block.items) {
      const found = match(ref, catalog.items, 0.72, true);
      if (!found) { notes.push(`não encontrei “${ref.name || ref.id}”`); continue; }
      const last = items[items.length - 1];
      if (last?.id === String(found.id)) last.count++;
      else items.push({ id: String(found.id), count: 1 });
    }
    return { type: block.block, items };
  }).filter(block => block.items.length);
  if (!resolved.length) throw new Error('Nenhum item da build foi reconhecido no cliente.');
  return { blocks: resolved, notes };
}

// ---------- summoner spells ----------

const flashId = 4;
const regularModes = ['CLASSIC', 'ARAM', 'KIWI'];

/** Spells of Summoner's Rift and ARAM, one per name (Arena and event copies share names). */
export function regularSpells(spells: CatalogSpell[]): CatalogSpell[] {
  const byName = new Map<string, CatalogSpell>();
  for (const spell of spells) {
    if (!spell.modes.some(mode => regularModes.includes(mode))) continue;
    const previous = byName.get(normalize(spell.name));
    if (!previous || spell.modes.length > previous.modes.length) byName.set(normalize(spell.name), spell);
  }
  return [...byName.values()];
}

/**
 * The two spells to set, from the assistant's names, among those allowed in `gameMode`.
 * Flash stays in the slot (D or F) the player already has it in, or goes where `flash` says.
 */
export function resolveSpells(wanted: BuildRef[], spells: CatalogSpell[], gameMode: string | null, current: [number, number], flash: FlashKey = 'keep'): [number, number] {
  const allowed = regularSpells(spells).filter(spell => spell.modes.includes(gameMode ?? 'CLASSIC'));
  const pool = allowed.length ? allowed : regularSpells(spells);
  const found: CatalogSpell[] = [];
  for (const ref of wanted) {
    const spell = match(ref, pool.filter(candidate => !found.includes(candidate)), 0.7);
    if (spell) found.push(spell);
  }
  if (found.length < 2) throw new Error(`Não reconheci os feitiços ${wanted.map(ref => `“${ref.name}”`).join(' e ')} neste modo.`);
  const pair: [number, number] = [found[0].id, found[1].id];
  if (!pair.includes(flashId)) return pair;
  const flashSlot = flash === 'D' ? 0 : flash === 'F' ? 1 : current.indexOf(flashId);
  if (flashSlot >= 0 && pair[flashSlot] !== flashId) pair.reverse();
  return pair;
}

// ---------- catalog text for the assistant ----------

export function catalogText(catalog: Catalog): string {
  const trees = catalog.styles.map(style => {
    const rows = style.slots.filter(slot => slot.type !== 'kStatMod')
      .map((slot, index) => `${index === 0 ? 'Pedra angular' : `Linha ${index}`}: ${slot.perks.map(id => `${catalog.perks.get(id)} (${id})`).join(', ')}`);
    return `${style.name} (${style.id}) — ${rows.join('; ')}`;
  });
  const shardStyle = catalog.styles[0];
  const shards = shardStyle ? shardStyle.slots.filter(slot => slot.type === 'kStatMod')
    .map((slot, index) => `Fragmento ${index + 1}: ${slot.perks.map(id => `${catalog.perks.get(id)} (${id})`).join(', ')}`) : [];
  const items = catalog.items.map(item => `${item.name} (${item.id})`).join(', ');
  const only = (spell: CatalogSpell) => {
    const rift = spell.modes.includes('CLASSIC');
    const aram = spell.modes.includes('ARAM') || spell.modes.includes('KIWI');
    return rift && !aram ? ", só Summoner's Rift" : aram && !rift ? ', só ARAM' : '';
  };
  const spells = regularSpells(catalog.spells).map(spell => `${spell.name} (${spell.id}${only(spell)})`).join(', ');
  return [
    '[Catálogo do cliente — use exatamente estes nomes e ids nos blocos leagueparca]',
    'Runas:', ...trees, ...shards,
    `Itens: ${items}`,
    ...(spells ? [`Feitiços: ${spells}`] : []),
  ].join('\n');
}

// ---------- item set maps ----------

const mapNames: Record<number, string> = { 11: "Summoner's Rift", 12: 'Howling Abyss' };

/**
 * Maps an item set is shown on: the map of this lobby or game, or every map when unknown.
 * The shop hides a set whose maps do not include the current one (an ARAM game ignores SR sets).
 */
export function itemSetMaps(mapId: number | null | undefined): number[] {
  if (mapId === 30) throw new Error('A Arena não usa conjuntos de itens: a loja dela é outra.');
  return mapId === 11 || mapId === 12 ? [mapId] : [];
}

const sameMaps = (a: number[], b: number[]) => a.length === b.length && a.every(map => b.includes(map));

// ---------- applying to the client ----------

type LcuStyle = { id?: number; name?: string; allowedSubStyles?: number[]; slots?: Array<{ type?: string; perks?: number[] }> };
type LcuItem = { id?: number; name?: string; inStore?: boolean; displayInItemSets?: boolean; requiredChampion?: string; priceTotal?: number; from?: number[]; categories?: string[] };

/** Total price and recipe of each item; consumables (potions, elixirs) never become "the next item". */
export function itemBook(raw: LcuItem[]): ItemBook {
  const book: ItemBook = new Map();
  for (const item of raw) {
    if (!Number.isSafeInteger(item.id) || !item.name || item.categories?.includes('Consumable')) continue;
    book.set(item.id!, { name: item.name, price: Number.isFinite(item.priceTotal) ? Number(item.priceTotal) : 0, from: (item.from ?? []).filter(Number.isSafeInteger) });
  }
  return book;
}
type LcuPage = { id: number; name: string; current?: boolean; isEditable?: boolean; isValid?: boolean };
type ItemSetFile = { accountId?: number; itemSets?: Array<Record<string, unknown> & { title?: string; associatedChampions?: number[]; associatedMaps?: number[] }>; timestamp?: number };

/** Summoner's Rift items that can be bought and shown in item sets, one entry per name. */
export function purchasableItems(raw: LcuItem[]): CatalogItem[] {
  const byName = new Map<string, CatalogItem>();
  for (const item of raw) {
    if (!Number.isSafeInteger(item.id) || !item.name || !item.inStore || !item.displayInItemSets || item.requiredChampion) continue;
    const key = normalize(item.name);
    const previous = byName.get(key);
    if (!previous || item.id! < previous.id) byName.set(key, { id: item.id!, name: item.name });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export class BuildImporter {
  private catalog: Catalog | null = null;
  private augments: string | null = null;

  constructor(private readonly lcu: LcuClient) {}

  /** Forget cached game data (new patch or client restart). */
  reset(): void { this.catalog = null; this.augments = null; }

  async loadCatalog(): Promise<Catalog> {
    if (this.catalog) return this.catalog;
    const [styles, perks, items, champions, spells] = await Promise.all([
      this.lcu.request<LcuStyle[]>('GET', '/lol-perks/v1/styles'),
      this.lcu.request<Perk[]>('GET', '/lol-perks/v1/perks'),
      this.lcu.request<LcuItem[]>('GET', '/lol-game-data/assets/v1/items.json'),
      this.lcu.request<Array<{ id?: number; name?: string }>>('GET', '/lol-game-data/assets/v1/champion-summary.json'),
      // Spells only add a button: runes and items still work without them.
      this.lcu.request<Array<{ id?: number; name?: string; gameModes?: string[] }>>('GET', '/lol-game-data/assets/v1/summoner-spells.json').catch(() => []),
    ]);
    if (!Array.isArray(styles) || !Array.isArray(perks) || !Array.isArray(items) || !Array.isArray(champions)) throw new Error('Dados de runas e itens indisponíveis no cliente.');
    this.catalog = {
      styles: styles.filter(style => Number.isSafeInteger(style.id) && style.name && Array.isArray(style.slots)).map(style => ({
        id: style.id!, name: style.name!, allowedSubStyles: style.allowedSubStyles ?? [],
        slots: style.slots!.map(slot => ({ type: slot.type ?? '', perks: slot.perks ?? [] })),
      })),
      perks: new Map(perks.filter(perk => Number.isSafeInteger(perk.id) && perk.name).map(perk => [perk.id, perk.name])),
      items: purchasableItems(items),
      champions: new Map(champions.filter(item => typeof item.id === 'number' && item.id > 0 && item.name).map(item => [item.id!, item.name!])),
      spells: (Array.isArray(spells) ? spells : [])
        .filter(spell => Number.isSafeInteger(spell.id) && spell.id! > 0 && spell.name && Array.isArray(spell.gameModes))
        .map(spell => ({ id: spell.id!, name: spell.name!, modes: spell.gameModes!.filter(mode => typeof mode === 'string') })),
      book: itemBook(items),
    };
    return this.catalog;
  }

  /** Champion and item names, to describe a finished match. */
  async names(): Promise<{ champions: Map<number, string>; items: Map<number, string> }> {
    const catalog = await this.loadCatalog();
    return { champions: catalog.champions, items: new Map([...catalog.book].map(([id, item]) => [id, item.name])) };
  }

  /** The build of a match for the in-game coach: items to buy in order (no starting items) and the skill order. */
  async livePlan(plan: BuildPlan): Promise<LivePlan> {
    const catalog = await this.loadCatalog();
    const blocks = (plan.items ?? []).filter((block, index) => !(index === 0 && /inici|start|comec/.test(normalize(block.block))));
    let resolved: ItemBlocks['blocks'] = [];
    try { resolved = blocks.length ? resolveItems(blocks, catalog).blocks : []; }
    catch { resolved = []; }
    const path: LivePlan['path'] = [];
    for (const item of resolved.flatMap(block => block.items)) {
      const id = Number(item.id);
      const entry = catalog.book.get(id);
      if (entry && entry.price > 0 && !path.some(step => step.id === id)) path.push({ id, name: entry.name });
    }
    return { champion: plan.champion, path, skills: plan.skills ?? null, book: catalog.book };
  }

  /** ARAM: Desordem augments the client knows, by rarity, so the assistant uses their exact names. */
  async augmentText(): Promise<string | null> {
    if (this.augments) return this.augments;
    try {
      const raw = await this.lcu.request<Array<{ augmentNameId?: string; nameTRA?: string; rarity?: string }>>('GET', '/lol-game-data/assets/v1/cherry-augments.json');
      const aram = (Array.isArray(raw) ? raw : []).filter(augment => /^ARAM_/i.test(augment.augmentNameId ?? '') && augment.nameTRA);
      if (!aram.length) return null;
      const tiers: Array<[string, string]> = [['kSilver', 'Prata'], ['kGold', 'Ouro'], ['kPrismatic', 'Prismático']];
      const lines = tiers.map(([rarity, label]) => `${label}: ${aram.filter(augment => augment.rarity === rarity).map(augment => augment.nameTRA).join(', ')}`);
      this.augments = ['[Aprimoramentos do ARAM: Desordem no cliente — use estes nomes]', ...lines].join('\n');
      return this.augments;
    } catch { return null; }
  }

  async catalogText(): Promise<string | null> {
    try { return catalogText(await this.loadCatalog()); }
    catch { return null; }
  }

  /**
   * `game` is the lobby or match the build is for: its map decides where the item set shows up, its mode which spells exist.
   * `flash`: where Flash goes when the spells are set.
   */
  async apply(plan: BuildPlan, part: BuildPart, game: Partial<Pick<GameInfo, 'mapId' | 'gameMode'>> | null = null, flash: FlashKey = 'keep'): Promise<string> {
    const catalog = await this.loadCatalog();
    if (part === 'runes') return this.applyRunes(plan, catalog);
    if (part === 'spells') return this.applySpells(plan, catalog, game?.gameMode ?? null, flash);
    return this.applyItems(plan, catalog, itemSetMaps(game?.mapId));
  }

  private async applySpells(plan: BuildPlan, catalog: Catalog, gameMode: string | null, flash: FlashKey): Promise<string> {
    if (!plan.spells) throw new Error('Esta resposta não tem feitiços para aplicar.');
    type Member = { cellId?: number; spell1Id?: number; spell2Id?: number };
    const session = await this.lcu.request<{ localPlayerCellId?: number; myTeam?: Member[] }>('GET', '/lol-champ-select/v1/session');
    const me = (Array.isArray(session?.myTeam) ? session.myTeam : []).find(member => member.cellId === session.localPlayerCellId);
    if (!me) throw new Error('Feitiços só podem ser trocados na seleção de campeões.');
    const [spell1Id, spell2Id] = resolveSpells(plan.spells, catalog.spells, gameMode, [me.spell1Id ?? 0, me.spell2Id ?? 0], flash);
    await this.lcu.request('PATCH', '/lol-champ-select/v1/session/my-selection', { spell1Id, spell2Id });
    const name = (id: number) => catalog.spells.find(spell => spell.id === id)?.name ?? String(id);
    const where = flash === 'D' ? ' (Flash no D)' : flash === 'F' ? ' (Flash no F)'
      : [me.spell1Id, me.spell2Id].includes(flashId) && [spell1Id, spell2Id].includes(flashId) ? ' (Flash na mesma tecla de antes)' : '';
    return `Feitiços aplicados: ${name(spell1Id)} e ${name(spell2Id)}${where}.`;
  }

  private pageName(plan: BuildPlan): string {
    return `${pagePrefix}: ${plan.champion}`.slice(0, 25);
  }

  private async applyRunes(plan: BuildPlan, catalog: Catalog): Promise<string> {
    if (!plan.runes) throw new Error('Esta resposta não tem runas para aplicar.');
    const page = resolveRunes(plan.runes, catalog);
    const body = { name: this.pageName(plan), primaryStyleId: page.primaryStyleId, subStyleId: page.subStyleId, selectedPerkIds: page.selectedPerkIds, current: true };
    const pages = await this.lcu.request<LcuPage[]>('GET', '/lol-perks/v1/pages');
    const inventory = await this.lcu.request<{ canAddCustomPage?: boolean }>('GET', '/lol-perks/v1/inventory');
    const editable = (Array.isArray(pages) ? pages : []).filter(item => item.isEditable);
    // Reuse the page LeagueParça made before; otherwise add one; with no free slot, overwrite the current page.
    const own = editable.find(item => item.name.startsWith(pagePrefix));
    const current = editable.find(item => item.current);
    let saved: LcuPage;
    let replaced: string | null = null;
    if (own) saved = await this.lcu.request<LcuPage>('PUT', `/lol-perks/v1/pages/${own.id}`, { ...body, id: own.id });
    else if (inventory?.canAddCustomPage) saved = await this.lcu.request<LcuPage>('POST', '/lol-perks/v1/pages', body);
    else if (current) { replaced = current.name; saved = await this.lcu.request<LcuPage>('PUT', `/lol-perks/v1/pages/${current.id}`, { ...body, id: current.id }); }
    else throw new Error('Sem espaço para uma nova página de runas. Apague uma página no cliente e tente de novo.');
    if (saved && saved.id && !saved.current) await this.lcu.request('PUT', '/lol-perks/v1/currentpage', saved.id);
    if (saved && saved.isValid === false) throw new Error('O cliente recusou a combinação de runas. Peça outra sugestão ao Parça.');
    const names = page.selectedPerkIds.slice(0, 4).map(id => catalog.perks.get(id)).join(', ');
    const notes = [replaced ? `substituiu a página “${replaced}”` : null, ...page.notes].filter(Boolean);
    return `Runas aplicadas na página “${body.name}”: ${names}.${notes.length ? ` (${notes.join('; ')})` : ''}`;
  }

  private async applyItems(plan: BuildPlan, catalog: Catalog, maps: number[]): Promise<string> {
    if (!plan.items) throw new Error('Esta resposta não tem itens para aplicar.');
    const resolved = resolveItems(plan.items, catalog);
    const championId = match({ name: plan.champion }, [...catalog.champions].map(([id, name]) => ({ id, name })), 0.8)?.id;
    if (!championId) throw new Error(`Campeão “${plan.champion}” não encontrado no cliente.`);
    const summoner = await this.lcu.request<{ summonerId?: number }>('GET', '/lol-summoner/v1/current-summoner');
    if (!Number.isSafeInteger(summoner?.summonerId)) throw new Error('Invocador indisponível no cliente.');
    const path = `/lol-item-sets/v1/item-sets/${summoner.summonerId}/sets`;
    const file = await this.lcu.request<ItemSetFile>('GET', path);
    const title = `${pagePrefix}: ${catalog.champions.get(championId)}${maps[0] === 12 ? ' · ARAM' : ''}`;
    // One LeagueParça set per champion and map: an ARAM build does not replace the Summoner's Rift one.
    const others = (file?.itemSets ?? []).filter(set => !(set.title?.startsWith(pagePrefix) && set.associatedChampions?.includes(championId) && sameMaps(set.associatedMaps ?? [], maps)));
    const set = {
      title, type: 'custom', map: 'any', mode: 'any', sortrank: 0, startedFrom: 'blank', uid: randomUUID(),
      associatedChampions: [championId], associatedMaps: maps, preferredItemSlots: [],
      blocks: resolved.blocks.map(block => ({ type: block.type, items: block.items, hideIfSummonerSpell: '', showIfSummonerSpell: '' })),
    };
    await this.lcu.request('PUT', path, { ...file, itemSets: [set, ...others], timestamp: Date.now() });
    const count = resolved.blocks.reduce((total, block) => total + block.items.length, 0);
    const where = maps.length ? `do ${mapNames[maps[0]]}` : 'de qualquer mapa';
    return `Conjunto “${title}” salvo com ${count} itens — aparece na loja ${where} durante a partida.${resolved.notes.length ? ` (${resolved.notes.join('; ')})` : ''}`;
  }
}
