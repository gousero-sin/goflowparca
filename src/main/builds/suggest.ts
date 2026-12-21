import { positions, type AugmentStat, type BuildPlan, type BuildRef, type BuildSource, type BuildSuggestion, type ChampSelectInfo, type GameInfo, type ItemPathOption, type Position, type QueueGroup, type RuneOption, type Sample, type SavedBuild, type SuggestionPart } from '../../shared/contracts';
import { buildPool, groupLabels, hasAugments, hasPositions, positionLabels, queueGroup } from '../../shared/queues';
import { percent, winRate } from '../../shared/stats-math';
import type { GameDataFile } from '../data/game-data';
import type { OpggBuild, OpggPick } from './opgg';
import { augmentSamples, best, itemPaths, ranked, runePages, sampleOf, skillOrders, spellPairs, startingSets, type Entry, type ItemInfo, type StatsIndex } from '../stats/aggregate';

export type SuggestContext = {
  key: string;
  championId: number;
  champion: string;
  group: QueueGroup;
  position: Position | null;
  mapId: number | null;
  opponentId: number | null;
  opponent: string | null;
  enemyIds: number[];
  enemies: string[];
};
export type RiotPage = RuneOption & { spells: [number, number] | null };
export type SuggestInputs = {
  index: StatsIndex;
  data: GameDataFile;
  items: ItemInfo;
  riot: RiotPage[];
  library: { build: SavedBuild; score: number } | null;
  minGames: number;
  /** OP.GG's build for this champion, mode and lane: the main source when it answers. */
  opgg?: OpggBuild | null;
};

const flash = 4;
/** Spells when nothing else says: Flash and the lane's usual pick; the snowball in ARAM. */
export function defaultSpells(group: QueueGroup, position: Position | null): [number, number] | null {
  if (group === 'arena' || group === 'other') return null;
  if (group === 'aram' || group === 'mayhem') return [flash, 32];
  const second: Record<Position, number> = { TOP: 12, JUNGLE: 11, MIDDLE: 14, BOTTOM: 7, UTILITY: 14 };
  return [flash, position ? second[position] : 14];
}

export class Names {
  private readonly perks: Map<number, string>;
  private readonly styles: Map<number, string>;
  private readonly items: Map<number, string>;
  private readonly spells: Map<number, string>;
  private readonly augments: Map<number, GameDataFile['augments'][number]>;
  private readonly champions: Map<number, string>;

  constructor(data: GameDataFile) {
    this.perks = new Map(data.perks.map(perk => [perk.id, perk.name]));
    this.styles = new Map(data.styles.map(style => [style.id, style.name]));
    this.items = new Map(data.items.map(item => [item.id, item.name]));
    this.spells = new Map(data.spells.map(spell => [spell.id, spell.name]));
    this.augments = new Map(data.augments.map(augment => [augment.id, augment]));
    this.champions = new Map(data.champions.map(champion => [champion.id, champion.name]));
  }

  perk = (id: number): BuildRef => ({ name: this.perks.get(id) ?? String(id), id });
  item = (id: number): BuildRef => ({ name: this.items.get(id) ?? String(id), id });
  spell = (id: number): BuildRef => ({ name: this.spells.get(id) ?? String(id), id });
  style = (id: number) => this.styles.get(id);
  champion = (id: number) => this.champions.get(id) ?? null;
  augment = (id: number) => this.augments.get(id) ?? null;
  itemName = (id: number) => this.items.get(id) ?? String(id);
  perkName = (id: number) => this.perks.get(id) ?? String(id);
  spellName = (id: number) => this.spells.get(id) ?? String(id);
}

export function runesPlan(option: RuneOption, names: Names): NonNullable<BuildPlan['runes']> {
  return {
    primaryTree: names.style(option.primaryStyleId), primary: option.perks.slice(0, 4).map(names.perk),
    secondaryTree: names.style(option.subStyleId), secondary: option.perks.slice(4, 6).map(names.perk),
    shards: option.perks.slice(6, 9).map(names.perk),
  };
}

function itemBlocks(paths: { starting: ItemPathOption | null; core: ItemPathOption | null; boots: ItemPathOption | null; situational: ItemPathOption[] }, names: Names): NonNullable<BuildPlan['items']> {
  const blocks: NonNullable<BuildPlan['items']> = [];
  if (paths.starting) blocks.push({ block: 'Itens iniciais', items: paths.starting.items.map(names.item) });
  if (paths.core) blocks.push({ block: 'Core', items: paths.core.items.map(names.item) });
  if (paths.boots) blocks.push({ block: 'Botas', items: paths.boots.items.map(names.item) });
  if (paths.situational.length) blocks.push({ block: 'Situacionais', items: paths.situational.map(option => names.item(option.items[0])) });
  return blocks;
}

const same = (a: RuneOption, b: RuneOption) => a.primaryStyleId === b.primaryStyleId && a.subStyleId === b.subStyleId && a.perks[0] === b.perks[0];

const sampleOfPick = (pick: { games: number; wins: number }): Sample => ({ games: pick.games, wins: pick.wins });
const pathOf = (pick: OpggPick): ItemPathOption => ({ items: pick.ids, sample: sampleOfPick(pick) });

/**
 * The build for a champion in this matchup: OP.GG's build for the mode and lane first; where OP.GG has
 * nothing (no answer, Arena), statistics of the champion from local games (in this lane, against this
 * opponent when there are enough games), then Riot's recommended pages, then the mode's defaults.
 * A saved build for this matchup, when given, wins part by part.
 */
export function composeSuggestion(context: SuggestContext, inputs: SuggestInputs): BuildSuggestion {
  const { index, data, items, riot, library, minGames } = inputs;
  const opgg = inputs.opgg ?? null;
  const names = new Names(data);
  const pool = buildPool(context.group);
  const lane = hasPositions(context.group) ? context.position : null;
  const all = index.entries(context.championId, { pool });
  const inLane = lane ? index.entries(context.championId, { pool, position: lane }) : all;
  const base = inLane.length >= minGames ? inLane : all;
  const versus = lane && context.opponentId ? index.entries(context.championId, { pool, position: lane, opponent: context.opponentId }) : [];
  const focused: Entry[] = versus.length >= minGames ? versus : base;

  const sources: BuildSuggestion['sources'] = {};
  const samples: BuildSuggestion['samples'] = { champion: sampleOf(base) };
  const plan: BuildPlan = { champion: context.champion };
  const notes: string[] = [];
  if (opgg?.games) notes.push(`OP.GG${opgg.position && opgg.position !== lane ? ` (${positionLabels[opgg.position]})` : ''}: ${opgg.games.toLocaleString('pt-BR')} partidas`);
  if (focused === versus && context.opponent) notes.push(`contra ${context.opponent}: ${versus.length} partidas`);

  // Runes
  const opggRunes: RuneOption | null = opgg?.runes
    ? { primaryStyleId: opgg.runes.primaryStyleId, subStyleId: opgg.runes.subStyleId, perks: opgg.runes.perks, sample: sampleOfPick(opgg.runes), source: 'opgg' }
    : null;
  const statRunes = runePages(focused).filter(option => !opggRunes || !same(option, opggRunes));
  const riotRunes = riot.filter(page => !statRunes.some(option => same(option, page)) && (!opggRunes || !same(opggRunes, page)));
  const runeChoice = statRunes[0] && statRunes[0].sample!.games >= minGames ? statRunes[0] : null;
  if (opggRunes) { plan.runes = runesPlan(opggRunes, names); sources.runes = 'opgg'; samples.runes = opggRunes.sample!; }
  else if (runeChoice) { plan.runes = runesPlan(runeChoice, names); sources.runes = 'stats'; samples.runes = runeChoice.sample!; }
  else if (riot[0]) { plan.runes = runesPlan(riot[0], names); sources.runes = 'riot'; }

  // Spells
  const pairs = spellPairs(focused);
  const pair = best(pairs);
  if (opgg?.spells && opgg.spells.ids.length === 2) { plan.spells = opgg.spells.ids.map(names.spell); sources.spells = 'opgg'; samples.spells = sampleOfPick(opgg.spells); }
  else if (pair && pair.sample.games >= minGames) { plan.spells = pair.spells.map(names.spell); sources.spells = 'stats'; samples.spells = pair.sample; }
  else if (riot.find(page => page.spells)?.spells) { plan.spells = riot.find(page => page.spells)!.spells!.map(names.spell); sources.spells = 'riot'; }
  else {
    const fallback = defaultSpells(context.group, lane);
    if (fallback) { plan.spells = fallback.map(names.spell); sources.spells = 'default'; }
  }

  // Items
  const paths = itemPaths(focused, items);
  const starting = startingSets(focused);
  const enough = Math.max(3, Math.ceil(minGames / 2));
  const core = best(paths.core);
  const coreChoice = core && core.sample.games >= enough ? core : null;
  if (opgg?.core) {
    const situational = opgg.later.slice(0, 5).map(pathOf);
    plan.items = itemBlocks({ starting: opgg.starting ? pathOf(opgg.starting) : null, core: pathOf(opgg.core), boots: opgg.boots ? pathOf(opgg.boots) : null, situational }, names);
    sources.items = 'opgg';
    samples.items = sampleOfPick(opgg.core);
  } else if (coreChoice) {
    const startChoice = best(starting);
    const bootsChoice = paths.boots[0] && paths.boots[0].sample.games >= Math.max(2, focused.length * 0.25) ? paths.boots[0] : null;
    const situational = paths.situational.filter(option => !coreChoice.items.includes(option.items[0]) && option.sample.games >= 2).slice(0, 4);
    plan.items = itemBlocks({ starting: startChoice && startChoice.sample.games >= 2 ? startChoice : null, core: coreChoice, boots: bootsChoice, situational }, names);
    sources.items = 'stats';
    samples.items = coreChoice.sample;
  }

  // Skills
  const order = skillOrders(focused)[0];
  if (opgg?.skills) { plan.skills = { start: opgg.skills.start, max: opgg.skills.max }; sources.skills = 'opgg'; samples.skills = sampleOfPick(opgg.skills); }
  else if (order && order.sample.games >= enough) { plan.skills = { start: order.start, max: order.max }; sources.skills = 'stats'; samples.skills = order.sample; }

  // A build verified for this matchup wins, part by part.
  let libraryId: string | null = null;
  let verified = false;
  if (library) {
    const saved = library.build.plan;
    const parts: Array<[SuggestionPart, keyof BuildPlan]> = [['runes', 'runes'], ['spells', 'spells'], ['items', 'items'], ['skills', 'skills']];
    for (const [part, key] of parts) {
      if (!saved[key]) continue;
      (plan as Record<string, unknown>)[key] = saved[key];
      sources[part] = 'library';
      delete samples[part];
    }
    libraryId = library.build.id;
    verified = library.build.source === 'luna';
    notes.push(`build salva para este confronto (${library.build.wins}V ${library.build.losses}D)`);
  }

  const augments: AugmentStat[] = hasAugments(context.group)
    ? ranked(augmentSamples(base), 3).slice(0, 12).map(row => {
      const augment = names.augment(row.id);
      return { id: row.id, name: augment?.name ?? String(row.id), rarity: augment?.rarity ?? null, icon: augment?.icon ?? null, sample: row.sample, tier: row.tier };
    })
    : [];

  return {
    key: context.key, championId: context.championId, champion: context.champion, group: context.group, position: lane,
    opponent: context.opponent, opponentId: context.opponentId, enemies: context.enemies, enemyIds: context.enemyIds,
    plan, sources, samples, patch: index.patchWindow(pool)[0] ?? data.patch,
    augments,
    alternatives: {
      runes: [...(opggRunes ? [opggRunes] : []), ...statRunes, ...riotRunes.slice(0, 2)],
      core: [...(opgg?.core ? [pathOf(opgg.core)] : []), ...paths.core.filter(option => !opgg?.core || option.items.join() !== opgg.core.ids.join())].slice(0, 4),
      boots: paths.boots.slice(0, 3),
      starting: starting.slice(0, 3),
      situational: paths.situational.slice(0, 8),
    },
    applied: {}, libraryId, verified,
    note: notes.length ? notes.join(' · ') : null,
  };
}

/** Uses another rune page of the alternatives. */
export function withRunes(suggestion: BuildSuggestion, option: RuneOption, names: Names): BuildSuggestion {
  return {
    ...suggestion, plan: { ...suggestion.plan, runes: runesPlan(option, names) },
    sources: { ...suggestion.sources, runes: option.source }, samples: { ...suggestion.samples, ...(option.sample ? { runes: option.sample } : {}) },
    applied: { ...suggestion.applied, runes: false },
  };
}

/** Uses another core path; starting items, boots and later items stay. */
export function withCore(suggestion: BuildSuggestion, option: ItemPathOption, names: Names): BuildSuggestion {
  const blocks = (suggestion.plan.items ?? []).filter(block => block.block !== 'Core');
  const after = blocks.findIndex(block => block.block !== 'Itens iniciais');
  blocks.splice(after === -1 ? blocks.length : after, 0, { block: 'Core', items: option.items.map(names.item) });
  return {
    ...suggestion, plan: { ...suggestion.plan, items: blocks },
    sources: { ...suggestion.sources, items: 'stats' }, samples: { ...suggestion.samples, items: option.sample },
    applied: { ...suggestion.applied, items: false },
  };
}

const sampleText = (sample: Sample | undefined) => (sample ? ` (${sample.games} jogos, ${percent(winRate(sample), 0)})` : '');
const sourceText: Record<BuildSource, string> = { opgg: 'OP.GG', stats: 'estatística local', riot: 'recomendação da Riot', library: 'biblioteca do Parça', luna: 'verificada pelo Parça', default: 'padrão do modo' };

/** What the assistant gets with the lineup: the build in use and the numbers behind it, as context for tips. */
export function describeSuggestion(suggestion: BuildSuggestion): string {
  const plan = suggestion.plan;
  const champion = suggestion.samples.champion;
  const lines = [`[Build do Parça — ${suggestion.champion} em ${groupLabels[suggestion.group]}${suggestion.position ? ` (${suggestion.position})` : ''}${champion?.games ? `, ${champion.games} partidas locais, ${percent(winRate(champion), 0)} de vitória` : ', poucas partidas locais'}${suggestion.patch ? `, patch ${suggestion.patch}` : ''}]`];
  if (plan.runes) lines.push(`Runas — ${sourceText[suggestion.sources.runes ?? 'stats']}${sampleText(suggestion.samples.runes)}: ${[...plan.runes.primary, ...plan.runes.secondary].map(ref => ref.name).join(', ')}`);
  if (plan.spells) lines.push(`Feitiços — ${sourceText[suggestion.sources.spells ?? 'stats']}${sampleText(suggestion.samples.spells)}: ${plan.spells.map(ref => ref.name).join(' + ')}`);
  if (plan.items) lines.push(`Itens — ${sourceText[suggestion.sources.items ?? 'stats']}${sampleText(suggestion.samples.items)}: ${plan.items.map(block => `${block.block}: ${block.items.map(ref => ref.name).join(' → ')}`).join('; ')}`);
  if (plan.skills) lines.push(`Habilidades — ${sourceText[suggestion.sources.skills ?? 'stats']}${sampleText(suggestion.samples.skills)}: máx. ${['R', ...plan.skills.max].join(' > ')}, início ${plan.skills.start.join(', ')}`);
  if (suggestion.augments.length) lines.push(`Aprimoramentos mais fortes com ${suggestion.champion}: ${suggestion.augments.slice(0, 6).map(augment => `${augment.name}${sampleText(augment.sample)}`).join('; ')}`);
  if (suggestion.note) lines.push(`Nota: ${suggestion.note}`);
  lines.push('Esta build já foi importada e é a da partida: não a troque; use-a como base das dicas.');
  return lines.join('\n');
}

// ---------- context from champion select ----------

/**
 * Likely lane of each enemy, when the client hides it: the lane each champion is played in most in
 * the local statistics, assigned greedily so no two enemies share a lane.
 */
export function guessLanes(enemyIds: number[], index: StatsIndex, pool: QueueGroup[]): Map<number, Position> {
  const guesses = new Map<number, Position>();
  const options = enemyIds.flatMap(id => {
    const counts = new Map<Position, number>();
    for (const { player } of index.entries(id, { pool, patches: null })) if (player.pos) counts.set(player.pos, (counts.get(player.pos) ?? 0) + 1);
    const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
    return [...counts].map(([position, games]) => ({ id, position, share: total ? games / total : 0 }));
  }).sort((a, b) => b.share - a.share);
  const taken = new Set<Position>();
  for (const option of options) {
    if (guesses.has(option.id) || taken.has(option.position) || option.share < 0.25) continue;
    guesses.set(option.id, option.position);
    taken.add(option.position);
  }
  return guesses;
}

export function contextFromPick(pick: ChampSelectInfo, game: GameInfo | null, index: StatsIndex, names: Names): SuggestContext | null {
  if (!pick.championId || !pick.champion) return null;
  const group = queueGroup(game?.queueId, game?.gameMode);
  const enemies = (pick.theirTeam ?? []).filter(slot => slot.championId);
  const enemyIds = enemies.map(slot => slot.championId!);
  let opponentId: number | null = null;
  if (hasPositions(group) && pick.positionKey) {
    opponentId = enemies.find(slot => slot.position === pick.positionKey)?.championId ?? null;
    if (!opponentId) for (const [id, lane] of guessLanes(enemyIds, index, buildPool(group))) if (lane === pick.positionKey) opponentId = id;
  }
  return {
    key: `${pick.sessionKey ?? 'pick'}:${pick.championId}`, championId: pick.championId, champion: pick.champion, group,
    position: hasPositions(group) && pick.positionKey && positions.includes(pick.positionKey) ? pick.positionKey : null,
    mapId: game?.mapId ?? null, opponentId, opponent: opponentId ? names.champion(opponentId) : null,
    enemyIds, enemies: enemyIds.map(id => names.champion(id) ?? String(id)),
  };
}
