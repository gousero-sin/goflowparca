import { expect, it } from 'vitest';
import { itemCost, selectBuilds } from '../src/renderer/build-library';
import type { SavedBuild } from '../src/shared/contracts';

const ahri: SavedBuild = {
  id: '1', championId: 103, champion: 'Ahri', group: 'aram', position: null,
  opponent: null, opponentId: null, enemies: ['Lux', 'Zed'], enemyIds: [99, 238],
  plan: { champion: 'Ahri', items: [{ block: 'Core', items: [{ name: 'Cajado do Vazio' }] }] },
  patch: '16.20', note: 'Proteção', source: 'stats', favorite: true, createdAt: 1,
  lastUsedAt: 1, uses: 5, wins: 1, losses: 0,
};
const other: SavedBuild = { ...ahri, id: '2', group: 'normal', favorite: false, uses: 2, losses: 2, lastUsedAt: 3 };
it('combina termos de campos diferentes, modo e favoritas', () => {
  expect(selectBuilds([ahri, other], 'ZED  cajado protecao 16.20', null, true, 'recent')).toEqual([ahri]);
  expect(selectBuilds([ahri, other], 'Lux', 'normal', true, 'recent')).toEqual([]);
  expect(selectBuilds([ahri], 'Lux yasuo', null, false, 'recent')).toEqual([]);
});
it('ordena sem alterar o cache', () => {
  const rows = [ahri, other];
  expect(selectBuilds(rows, '', null, false, 'recent')[0]).toBe(other);
  expect(selectBuilds(rows, '', null, false, 'games')[0]).toBe(other);
  expect(selectBuilds(rows, '', null, false, 'uses')[0]).toBe(ahri);
  expect(rows[0]).toBe(ahri);
});
it('soma cópias e só exibe o custo completo', () => {
  const item = { name: 'Poção' };
  const table = { 1: { ...item, price: 50, icon: null } };
  expect(itemCost([item, item], table)).toBe(100);
  expect(itemCost([item, { name: 'Outro' }], table)).toBeNull();
  expect(itemCost([], table)).toBeNull();
});
