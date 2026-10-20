import { useMemo, useState } from 'react';
import { BookMarked, ChevronDown, ChevronUp, Search, Star, Trash2 } from 'lucide-react';
import type { AppState, QueueGroup, SavedBuild } from '../../../shared/contracts';
import { groupLabels, positionLabels, statGroups } from '../../../shared/queues';
import { timeAgo } from '../../view-model';
import { api, invalidate, useQuery, useRun } from '../api';
import { BuildView, ChampionIcon } from '../game';
import { Button, Empty, ErrorNote, IconButton, Loading, Segmented, SourceBadge } from '../ui';
import { PageHead } from './parts';

const loose = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Saved({ build, state, onChanged }: { build: SavedBuild; state: AppState; onChanged(): void }) {
  const run = useRun();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const games = build.wins + build.losses;
  return (
    <article className="saved">
      <header>
        <ChampionIcon id={build.championId} size={44} ring={build.favorite ? 'gold' : undefined} />
        <div>
          <h3>{build.champion}<span className="faint" style={{ fontWeight: 600 }}> · {groupLabels[build.group]}{build.position ? ` · ${positionLabels[build.position]}` : ''}</span></h3>
          <p>{build.opponent ? `Contra ${build.opponent}` : build.enemies.length ? `Contra ${build.enemies.join(', ')}` : 'Build geral'} · {games ? `${build.wins}V ${build.losses}D` : 'ainda sem resultados'} · usada {build.uses}× · {timeAgo(build.lastUsedAt)}</p>
        </div>
        <span className="spacer" />
        <SourceBadge source={build.source} />
        <IconButton label={build.favorite ? 'Tirar dos favoritos' : 'Favoritar'} pressed={build.favorite} onClick={() => run(async () => { await api.favoriteSavedBuild(build.id, !build.favorite); onChanged(); })}><Star size={16} /></IconButton>
        {confirm
          ? <Button size="sm" variant="danger" onClick={() => run(async () => { await api.deleteSavedBuild(build.id); onChanged(); })}>Confirmar</Button>
          : <IconButton label="Excluir" onClick={() => setConfirm(true)}><Trash2 size={16} /></IconButton>}
        <IconButton label={open ? 'Recolher' : 'Ver build'} onClick={() => setOpen(value => !value)}>{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</IconButton>
      </header>
      {open && (
        <div className="saved-body">
          {build.note && <p className="saved-note">“{build.note}”</p>}
          <BuildView plan={build.plan} state={state} onApply={part => run(async () => { await api.applySavedBuild(build.id, part); onChanged(); })} />
        </div>
      )}
    </article>
  );
}

export function BuildsPage({ state }: { state: AppState }) {
  const [filter, setFilter] = useState('');
  const [group, setGroup] = useState<QueueGroup | null>(null);
  const library = useQuery('library', () => api.getLibrary(), 5_000);
  const builds = useMemo(() => {
    const wanted = loose(filter.trim());
    return (library.data ?? []).filter(build => (!group || build.group === group) && (!wanted || loose(build.champion).includes(wanted) || loose(build.opponent ?? '').includes(wanted)));
  }, [library.data, filter, group]);
  const changed = () => { invalidate('library'); invalidate('champion:'); library.reload(); };
  return (
    <div className="page">
      <PageHead crumbs={['League of Legends', 'Builds']} title="Biblioteca de builds" description="Builds de confronto que o Parça verificou na seleção de campeões (pesquisando as fontes e conferindo com as suas estatísticas). Voltam sozinhas quando o mesmo confronto aparece, e as que perdem muito deixam de ser usadas." />
      <div className="toolbar">
        <div className="input-icon"><Search size={15} /><input className="field" placeholder="Campeão ou oponente" value={filter} onChange={event => setFilter(event.target.value)} /></div>
        <Segmented<QueueGroup | null> items={[{ id: null, label: 'Todos os modos' }, ...statGroups.map(item => ({ id: item, label: groupLabels[item] }))]} value={group} onChange={setGroup} />
      </div>
      {library.loading && <Loading lines={4} />}
      {library.error && <ErrorNote text={library.error} onRetry={library.reload} />}
      {library.data && !library.data.length && <Empty icon={<BookMarked size={28} />} title="Nenhuma build salva ainda">Na próxima seleção de campeões, quando a escalação fechar, o Parça confere a build e ela fica aqui.</Empty>}
      {builds.length > 0 && <div className="library">{builds.map(build => <Saved key={build.id} build={build} state={state} onChanged={changed} />)}</div>}
    </div>
  );
}
