import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AppState, QueueGroup } from '../../../shared/contracts';
import { groupLabels } from '../../../shared/queues';
import { roleLabels } from '../../view-model';
import { api, useQuery } from '../api';
import { ChampionIcon } from '../game';
import { useRouter } from '../router';
import { Empty, ErrorNote, Loading, Segmented, TierBadge, WinRate } from '../ui';
import { GroupTabs, PageHead } from './parts';

const loose = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
type Sort = 'name' | 'tier' | 'games';

export function ChampionsPage({ state, initialGroup }: { state: AppState; initialGroup?: QueueGroup }) {
  const { go } = useRouter();
  const [group, setGroup] = useState<QueueGroup>(initialGroup ?? 'mayhem');
  const [role, setRole] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const list = useQuery(`champions:${group}:${state.stats.games}`, () => api.getChampions(group), 120_000);
  const order = ['S+', 'S', 'A', 'B', 'C', 'D'];
  const shown = useMemo(() => {
    const wanted = loose(filter.trim());
    const items = (list.data ?? []).filter(champion => (!role || champion.roles.includes(role)) && (!wanted || loose(champion.name).includes(wanted) || loose(champion.alias).includes(wanted)));
    if (sort === 'tier') return [...items].sort((a, b) => (a.tier ? order.indexOf(a.tier) : 9) - (b.tier ? order.indexOf(b.tier) : 9) || a.name.localeCompare(b.name, 'pt-BR'));
    if (sort === 'games') return [...items].sort((a, b) => (b.sample?.games ?? 0) - (a.sample?.games ?? 0));
    return items;
  }, [list.data, role, filter, sort]);
  return (
    <div className="page">
      <PageHead crumbs={['League of Legends', 'Campeões']} title="Campeões" description={`Builds, counters e habilidades de cada campeão, com as estatísticas de ${groupLabels[group]} do seu cliente.`} />
      <GroupTabs value={group} onChange={setGroup} />
      <div className="toolbar">
        <div className="input-icon"><Search size={15} /><input className="field" placeholder="Buscar campeão" value={filter} onChange={event => setFilter(event.target.value)} /></div>
        <Segmented items={[{ id: null, label: 'Todos' }, ...Object.entries(roleLabels).map(([id, label]) => ({ id, label }))]} value={role} onChange={setRole} />
        <Segmented<Sort> items={[{ id: 'name', label: 'A–Z' }, { id: 'tier', label: 'Tier' }, { id: 'games', label: 'Mais jogados' }]} value={sort} onChange={setSort} />
      </div>
      {list.loading && <Loading lines={4} />}
      {list.error && <ErrorNote text={list.error} onRetry={list.reload} />}
      {list.data && !list.data.length && <Empty title="Dados do jogo indisponíveis">Abra o cliente do League uma vez: os campeões ficam guardados para usar com ele fechado.</Empty>}
      {shown.length > 0 && (
        <div className="champ-grid">
          {shown.map(champion => (
            <button key={champion.id} type="button" className="champ-card" onClick={() => go({ page: 'champion', id: champion.id, group, position: champion.positions[0] ?? null })}>
              <TierBadge tier={champion.tier} />
              <ChampionIcon id={champion.id} size={56} />
              <b>{champion.name}</b>
              <small>{champion.sample ? <WinRate sample={champion.sample} games /> : <span className="faint">sem jogos</span>}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
