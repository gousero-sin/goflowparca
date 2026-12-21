import type { AugmentOffer, AugmentOption, OfferMark, Sample, Tier } from '../../shared/contracts';
import { percent, smoothedRate, tierAt } from '../../shared/stats-math';

/** A line of text the screen reader found, in the game window's pixels. */
export type ScreenLine = { text: string; x: number; y: number; w: number; h: number };
export type ScreenText = { width: number; height: number; lines: ScreenLine[] };

/**
 * Where the augment cards' titles are: a band centred on the game window, `halfWidth` window heights
 * to each side (the game's interface scales with the height), from `top` down for `height` of it.
 * Measured on a 1920×1080 match: the three titles sit at 41% of the height, 0.34 heights apart, and
 * the cards end 0.49 heights from the centre. No wider than the cards: on a 16:9 screen the tips
 * window, which names the same augments, stays outside.
 */
export const augmentBand = { halfWidth: 0.5, top: 0.3, height: 0.26 };
/** Cards are 0.34 window heights apart: two titles closer than this are not two cards. */
const cardSpacing = 0.2;

/** "Eu, Rei!" → "eurei": what survives the recognizer's slips with accents, case and punctuation. */
export const nameKey = (text: string) => text.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/** Edits to turn `a` into `b`, giving up past `limit`. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      least = Math.min(least, row[j]);
    }
    if (least > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length];
}

export type AugmentName = { id: number; name: string };

/**
 * The augments' names as the client shows them. Arena and ARAM: Desordem have augments of the same
 * name under different ids: `weight` says which one this mode uses (the one players actually pick).
 */
export class AugmentCatalog {
  private readonly byKey = new Map<string, AugmentName>();

  constructor(augments: AugmentName[], weight: (id: number) => number = () => 0) {
    for (const augment of augments) {
      const key = nameKey(augment.name);
      if (!key) continue;
      const known = this.byKey.get(key);
      if (!known || weight(augment.id) > weight(known.id)) this.byKey.set(key, augment);
    }
  }

  get size(): number { return this.byKey.size; }

  /** The augment this text names: exactly, or within a slip or two of the recognizer on longer names. */
  match(text: string): AugmentName | null {
    const key = nameKey(text);
    if (key.length < 3) return null;
    const exact = this.byKey.get(key);
    if (exact) return exact;
    const limit = key.length >= 12 ? 2 : key.length >= 6 ? 1 : 0;
    if (!limit) return null;
    let best: AugmentName | null = null;
    let least = limit + 1;
    let tied = false;
    for (const [known, augment] of this.byKey) {
      const edits = distance(key, known, limit);
      if (edits < least) { least = edits; best = augment; tied = false; }
      else if (edits === least && edits <= limit) tied = true;
    }
    return tied ? null : best;
  }
}

/** An augment card on screen: its augment and where the title is (shares of the window). */
export type OfferedAugment = AugmentName & { x: number; top: number };

/**
 * The augments offered on screen: the titles of the cards, side by side. A lone match is not an
 * offer (a word of the chat or of a tooltip may name an augment), and the cards' descriptions never
 * are, since only whole lines count. Long titles wrap: two stacked lines are read as one too.
 */
export function findOffer(screen: ScreenText, catalog: AugmentCatalog): OfferedAugment[] {
  const { width, height } = screen;
  if (!width || !height) return [];
  const centre = (line: ScreenLine) => line.x + line.w / 2;
  const found: Array<OfferedAugment & { used: ScreenLine[] }> = [];
  for (const line of screen.lines) {
    const below = screen.lines.find(other => other !== line && other.y > line.y && other.y - (line.y + line.h) < line.h * 1.2 && Math.abs(centre(other) - centre(line)) < height * 0.03);
    const wrapped = below ? catalog.match(`${line.text} ${below.text}`) : null;
    const augment = wrapped ?? catalog.match(line.text);
    if (!augment) continue;
    // A wrapped title grows upwards: its last line is level with the other cards' titles.
    found.push({ ...augment, x: centre(line) / width, top: (wrapped ? below! : line).y / height, used: wrapped ? [line, below!] : [line] });
  }
  // The second line of a wrapped title is not a card of its own.
  const titles = found.filter(item => !found.some(other => other !== item && other.used.length > 1 && other.used[1] === item.used[0]));
  let row: typeof titles = [];
  for (const title of titles) {
    const level = titles.filter(other => Math.abs(other.top - title.top) < 0.025);
    if (level.length > row.length) row = level;
  }
  const cards: typeof row = [];
  for (const card of [...row].sort((a, b) => a.x - b.x)) {
    const near = cards.some(other => other.id === card.id || Math.abs(other.x - card.x) * width < cardSpacing * height);
    if (!near) cards.push(card);
  }
  return cards.length >= 2 ? cards.slice(0, 4).map(({ id, name, x, top }) => ({ id, name, x, top })) : [];
}

/** Same cards, whatever the order the reader found them in. */
export const offerKey = (offer: AugmentName[]) => offer.map(card => card.id).sort((a, b) => a - b).join(',');

// ---------- rating ----------

/**
 * What is known about the augments for a champion in ARAM: Desordem: everyone's games with each one,
 * the champion's, and OP.GG's tiers for the champion (its list has tiers 3 to 5 only: an augment
 * missing from it is in OP.GG's two best tiers, or too new for it).
 */
export type AugmentEvidence = {
  all: Map<number, Sample>;
  champion: Map<number, Sample>;
  /** Players counted in `all` and in `champion`. */
  players: number;
  championPlayers: number;
  /** Mean win rate of the players counted. */
  baseline: number;
  opgg: Map<number, number> | null;
};

const none: Sample = { games: 0, wins: 0 };
const opggPenalty: Record<number, number> = { 3: 0.01, 4: 0.03, 5: 0.05 };

/**
 * How good an augment is for the champion, around the win rate (0.5 = average):
 * - the champion's win rate with it, pulled to everyone's win rate with it (few games per champion);
 * - how much more this champion's players pick it than players in general do: what fits the kit;
 * - less for what OP.GG places in its lower tiers for the champion.
 */
export function augmentScore(id: number, evidence: AugmentEvidence): number {
  const all = evidence.all.get(id) ?? none;
  const mine = evidence.champion.get(id) ?? none;
  const general = smoothedRate(all, evidence.baseline, 40);
  const rate = smoothedRate(mine, general, 30);
  let fit = 0;
  if (evidence.players > 0 && all.games > 0) {
    const share = all.games / evidence.players;
    // 60 virtual players picking it as often as everyone: a champion with few games stays near 1.
    const lift = ((mine.games + 60 * share) / (evidence.championPlayers + 60)) / share;
    fit = Math.max(-0.06, Math.min(0.06, 0.02 * Math.log2(lift)));
  }
  const tier = evidence.opgg?.get(id);
  return rate + fit - (tier !== undefined ? opggPenalty[tier] ?? 0 : 0);
}

/** Augments with fewer games than this only enter the ranking when they are on screen. */
const rankedFrom = 20;

/** The offer rated: each card's tier among all the augments of the mode for this champion, the best one marked. */
export function rateOffer(offer: OfferedAugment[], evidence: AugmentEvidence): AugmentOffer {
  const offered = new Set(offer.map(card => card.id));
  const pool = new Set([...offered, ...[...evidence.all].filter(([, sample]) => sample.games >= rankedFrom).map(([id]) => id)]);
  const scores = new Map([...pool].map(id => [id, augmentScore(id, evidence)]));
  const ranking = [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const top = Math.max(...offer.map(card => scores.get(card.id)!));
  // Without a single game or OP.GG tier to tell them apart, none is "the best".
  const informed = offer.some(card => scores.get(card.id)! !== top);
  const best = informed ? offer.find(card => scores.get(card.id) === top)!.id : null;
  const options: AugmentOption[] = offer.map(card => ({
    id: card.id, name: card.name, x: card.x, best: card.id === best,
    tier: informed ? tierAt(ranking.indexOf(card.id), ranking.length) : ('B' satisfies Tier),
    sample: evidence.all.get(card.id) ?? none, champion: evidence.champion.get(card.id) ?? none,
    opggTier: evidence.opgg?.get(card.id) ?? null,
  }));
  return { options, top: Math.min(...offer.map(card => card.top)) };
}

/** "50,2% em 319 jogos": everyone's games with the augment. */
export function sampleText(sample: Sample): string {
  return sample.games > 0 ? `${percent(sample.wins / sample.games)} em ${sample.games} jogo${sample.games > 1 ? 's' : ''}` : 'sem jogos locais';
}

/** The tip's sentence: what to take and why, in a line the voice can read. */
export function offerText(offer: AugmentOffer, champion: string | null): string {
  const best = offer.options.find(option => option.best);
  if (!best) return 'Ainda não tenho jogos nem tier do OP.GG para comparar estas opções.';
  const reasons = [sampleText(best.sample)];
  if (best.champion.games >= 3 && champion) reasons.push(`com ${champion}: ${best.champion.wins}V em ${best.champion.games}`);
  const weak = offer.options.filter(option => !option.best && option.opggTier !== null && option.opggTier >= 4).map(option => option.name);
  return `Pegue ${best.name} (${best.tier}): ${reasons.join(' · ')}.${weak.length ? ` OP.GG põe ${weak.join(' e ')} entre os fracos aqui.` : ''}`;
}

// ---------- the marks over the cards ----------

type Rect = { x: number; y: number; width: number; height: number };

/**
 * The cards of ARAM: Desordem, in shares of the game window's height (measured on a 1920×1080 match):
 * a card's top edge is `cardTop` above its title, and a card is `cardWidth` wide.
 */
const cardTop = 0.225;
const cardWidth = 0.296;
const stripHeight = 0.062;
const stripGap = 0.01;
/** The strip right above the cards, in the same units as `game`, and each card's centre along it. */
export function marksLayout(offer: AugmentOffer, game: Rect): { bounds: Rect; marks: OfferMark[] } {
  const centres = offer.options.map(option => option.x * game.width);
  const left = Math.max(0, Math.min(...centres) - (cardWidth / 2) * game.height);
  const right = Math.min(game.width, Math.max(...centres) + (cardWidth / 2) * game.height);
  const top = Math.max(0, (offer.top - cardTop - stripGap - stripHeight) * game.height);
  const bounds = { x: Math.round(game.x + left), y: Math.round(game.y + top), width: Math.max(1, Math.round(right - left)), height: Math.max(1, Math.round(stripHeight * game.height)) };
  return { bounds, marks: offer.options.map((option, index) => ({ ...option, left: (centres[index] - left) / Math.max(1, right - left) })) };
}
