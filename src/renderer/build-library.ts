import type { BuildRef, GameIndex, QueueGroup, SavedBuild } from '../shared/contracts';
import { groupLabels, positionLabels } from '../shared/queues';
import { refId } from './view-model';

export type LibraryOrder = 'recent' | 'uses' | 'games' | 'champion';
const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function selectBuilds(rows: SavedBuild[], query: string, group: QueueGroup | null, favorites: boolean, order: LibraryOrder) {
  const words = normalize(query.trim()).split(/\s+/);
  return rows.filter(b => {
    if ((favorites && !b.favorite) || (group && group !== b.group)) return false;
    if (!words[0]) return true;
    const { runes, spells, items } = b.plan;
    const refs = [...(runes?.primary ?? []), ...(runes?.secondary ?? []), ...(runes?.shards ?? []),
      ...(spells ?? []), ...(items?.flatMap(block => block.items) ?? [])];
    const text = normalize([b.champion, b.opponent, ...b.enemies, b.patch, b.note, groupLabels[b.group],
      b.position && positionLabels[b.position], runes?.primaryTree, runes?.secondaryTree, ...refs.map(r => r.name)].join(' '));
    return words.every(word => text.includes(word));
  }).sort((a, b) => {
    const diff = order === 'uses' ? b.uses - a.uses
      : order === 'games' ? b.wins + b.losses - a.wins - a.losses
      : order === 'champion' ? a.champion.localeCompare(b.champion, 'pt-BR') : 0;
    return diff || b.lastUsedAt - a.lastUsedAt;
  });
}

export function itemCost(refs: BuildRef[], table: GameIndex['items']) {
  let total = 0;
  for (const ref of refs) {
    const id = refId(ref, table);
    const price = id && table[id]?.price;
    if (!price || price < 0) return null;
    total += price;
  }
  return total || null;
}
