import type { AugmentOffer } from '../../shared/contracts';
import { augmentBand, findOffer, offerKey, offerText, rateOffer, type AugmentCatalog, type AugmentEvidence, type OfferedAugment, type ScreenText } from './augment-offer';

type Deps = {
  /** The text on the band of the game window where the cards' titles are; null when it cannot be read now. */
  scan(band: typeof augmentBand): Promise<ScreenText | null>;
  /** The mode's augment names; null while the game data is not loaded. */
  catalog(): Promise<AugmentCatalog | null>;
  /** My champion in this match, when known. */
  champion(): { id: number; name: string } | null;
  /** Games and OP.GG tiers of the augments for the champion (null: everyone's games only). */
  evidence(championId: number | null): Promise<AugmentEvidence>;
  /** New cards on screen, rated. */
  show(offer: AugmentOffer, text: string): void;
  /** The cards left the screen. */
  clear(): void;
  log(line: string): void;
};

/** Scans without cards before the offer counts as gone: the reader may miss a frame of an animation. */
const goneAfter = 2;

/**
 * ARAM: Desordem: watches the game window for the augment cards and rates them the moment they
 * appear, again when a card is rerolled, and clears the marks when one is taken. `tick` is called
 * about once a second during the match; overlapping calls are skipped.
 */
export class AugmentWatch {
  private busy = false;
  private shown: string | null = null;
  /** Fewer than three cards read: wait for the next scan to agree before rating them. */
  private pending: string | null = null;
  private misses = 0;

  constructor(private readonly deps: Deps) {}

  /** A new match, or none. */
  reset(): void {
    if (this.shown !== null) this.deps.clear();
    this.shown = null;
    this.pending = null;
    this.misses = 0;
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const catalog = await this.deps.catalog();
      if (!catalog?.size) return;
      const screen = await this.deps.scan(augmentBand);
      if (!screen) return;
      const offer = findOffer(screen, catalog);
      if (!offer.length) {
        this.pending = null;
        if (this.shown !== null && ++this.misses >= goneAfter) {
          this.shown = null;
          this.deps.log('aprimoramentos: cartas saíram da tela');
          this.deps.clear();
        }
        return;
      }
      this.misses = 0;
      const key = offerKey(offer);
      if (key === this.shown) return;
      // Cards still turning: two of three read. Rate them once the next scan reads the same.
      if (offer.length < 3 && this.pending !== key) { this.pending = key; return; }
      this.pending = null;
      await this.rate(offer, key);
    } finally { this.busy = false; }
  }

  private async rate(offer: OfferedAugment[], key: string): Promise<void> {
    const champion = this.deps.champion();
    const rated = rateOffer(offer, await this.deps.evidence(champion?.id ?? null));
    this.shown = key;
    const text = offerText(rated, champion?.name ?? null);
    this.deps.log(`aprimoramentos na tela: ${rated.options.map(option => `${option.name} ${option.tier}${option.best ? '*' : ''}`).join(' · ')}`);
    this.deps.show(rated, text);
  }
}
