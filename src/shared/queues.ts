import type { Position, QueueGroup } from './contracts';

export const groupLabels: Record<QueueGroup, string> = {
  ranked: 'Ranqueada', normal: 'Normal', aram: 'ARAM', mayhem: 'ARAM: Desordem', arena: 'Arena', other: 'Outros modos',
};
/** Modes the statistics pages offer, in the order of the tabs. */
export const statGroups: QueueGroup[] = ['ranked', 'normal', 'mayhem', 'aram', 'arena'];
export const positionLabels: Record<Position, string> = { TOP: 'Topo', JUNGLE: 'Selva', MIDDLE: 'Meio', BOTTOM: 'Atirador', UTILITY: 'Suporte' };

const ranked = new Set([420, 440]);
// Draft, blind, Swiftplay, Quickplay and Clash on Summoner's Rift.
const normal = new Set([400, 430, 480, 490, 700]);
const aram = new Set([100, 450, 720]);
const arena = new Set([1700, 1710]);

/**
 * Which family a queue belongs to. Bots, custom games, URF and other rotating modes are "other":
 * their games would only blur the builds of the regular queues.
 */
export function queueGroup(queueId: number | null | undefined, gameMode?: string | null): QueueGroup {
  const mode = gameMode?.toUpperCase() ?? '';
  if (mode === 'KIWI' || queueId === 2400) return 'mayhem';
  if (mode === 'CHERRY' || (queueId != null && arena.has(queueId))) return 'arena';
  if (queueId != null && aram.has(queueId)) return 'aram';
  if (queueId != null && ranked.has(queueId)) return 'ranked';
  if (queueId != null && normal.has(queueId)) return 'normal';
  if (mode === 'ARAM' && (queueId ?? 0) > 0) return 'aram';
  return 'other';
}

/** Groups whose games feed the builds of `group`: the Summoner's Rift queues share theirs. */
export function buildPool(group: QueueGroup): QueueGroup[] {
  return group === 'ranked' || group === 'normal' ? ['ranked', 'normal'] : [group];
}

/** Lanes only exist on Summoner's Rift. */
export const hasPositions = (group: QueueGroup) => group === 'ranked' || group === 'normal';
/** Augments are part of these modes. */
export const hasAugments = (group: QueueGroup) => group === 'mayhem' || group === 'arena';

/** "16.20.712.1234" → "16.20". */
export function patchOf(version: string | null | undefined): string | null {
  const match = /^(\d+)\.(\d+)/.exec(version ?? '');
  return match ? `${Number(match[1])}.${Number(match[2])}` : null;
}

/** Orders patches: negative when `a` is older. */
export function comparePatch(a: string, b: string): number {
  const [am, an] = a.split('.').map(Number);
  const [bm, bn] = b.split('.').map(Number);
  return am - bm || an - bn;
}

/** Client position names (lower case in champion select) → TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY. */
export function positionKey(raw: string | null | undefined): Position | null {
  switch ((raw ?? '').toUpperCase()) {
    case 'TOP': return 'TOP';
    case 'JUNGLE': return 'JUNGLE';
    case 'MIDDLE': case 'MID': return 'MIDDLE';
    case 'BOTTOM': case 'BOT': case 'ADC': return 'BOTTOM';
    case 'UTILITY': case 'SUPPORT': return 'UTILITY';
    default: return null;
  }
}
