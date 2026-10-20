import type { Sample, Tier } from './contracts';

export const winRate = (sample: Sample | null | undefined): number | null => (sample && sample.games > 0 ? sample.wins / sample.games : null);

/**
 * Win rate pulled toward `prior` by `weight` virtual games, so 3 wins in 3 games do not top a list
 * over 58% in 120 games. Every ranking of the app sorts by this.
 */
export function smoothedRate(sample: Sample, prior = 0.5, weight = 20): number {
  return (sample.wins + prior * weight) / (sample.games + weight);
}

/** "54,3%" (Brazilian decimal comma). */
export function percent(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits).replace('.', ',')}%`;
}

/** Share of each tier, best first: the top 5% are S+, the next 12% S... */
const tierShares: Array<[Tier, number]> = [['S+', 0.05], ['S', 0.17], ['A', 0.4], ['B', 0.7], ['C', 0.9], ['D', 1]];

/** Tier of the entry at `rank` (0 = best) out of `count`, by position in the ranking. */
export function tierAt(rank: number, count: number): Tier {
  const share = count <= 1 ? 0 : rank / (count - 1);
  return tierShares.find(([, limit]) => share <= limit)?.[0] ?? 'D';
}

/** (kills + assists) / deaths, deaths counted as at least one. */
export const kda = (kills: number, deaths: number, assists: number) => (kills + assists) / Math.max(1, deaths);

export const addSample = (target: Sample, win: boolean) => { target.games++; if (win) target.wins++; };
