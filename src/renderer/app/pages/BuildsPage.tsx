import { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, X, BookMarked, ChevronDown, ChevronUp, Star, Trash2 } from 'lucide-react';
import { FlowCollapse, FlowMotion } from 'goflow-core';
import type { AppState, QueueGroup, SavedBuild } from '../../../shared/contracts';
import { groupLabels, positionLabels, statGroups } from '../../../shared/queues';
import { itemCost, selectBuilds, type LibraryOrder } from '../../build-library';
import { refId, timeAgo } from '../../view-model';
import { api, invalidate, useGameIndex, useQuery, useRun } from '../api';
import { BuildView, ChampionIcon, ItemIcon, PerkIcon, SpellIcon } from '../game';
import { Badge, Button, Card, Empty, ErrorNote, IconButton, Loading, Page, SearchField, Segmented, SourceBadge, WinRate } from '../ui';
import { PageHead } from './parts';

function Snapshot({ build, detailed = false }: { build: SavedBuild; detailed?: boolean }) {
  const index = useGameIndex();
  const { items, runes, spells, skills } = build.plan;
  const core = items?.find(b => b.block === 'Core')?.items ?? [];
  const cost = itemCost(core, index.items);
  const key = runes?.primary[0];
  const games = build.wins + build.losses;
  return (
    <div className="loadout">
      {!!core.length && <div className="row wrap">
        {core.map((item, i) => <ItemIcon key={i} id={refId(item, index.items)} size={32} />)}
        {cost && <strong>{cost.toLocaleString('pt-BR')} ouro</strong>}
      </div>}
      {key && <div className="row"><PerkIcon id={refId(key, index.perks)} keystone size={32} />{key.name}</div>}
      {!!spells?.length && <div className="row">{spells.map((spell, i) => <SpellIcon key={i} id={refId(spell, index.spells)} size={26} />)}</div>}
      {skills && <b title="Prioridade de habilidades">{skills.max.join(' › ')}</b>}
      <div className="record">{games ? <><WinRate sample={{ games, wins: build.wins }} /> {build.wins}V · {build.losses}D</> : 'Sem resultados'}</div>
      {detailed && <dl>
        {items?.map((block, i) => <div key={i}><dt>{block.block}</dt><dd>{block.items.map(item => item.name).join(' → ')}</dd></div>)}
        {runes && <><dt>Runas</dt><dd>{[...runes.primary, ...runes.secondary, ...runes.shards].map(r => r.name).join(' · ')}</dd></>}
        {spells && <><dt>Feitiços</dt><dd>{spells.map(r => r.name).join(' + ')}</dd></>}
        {skills && <><dt>Primeiros níveis</dt><dd>{skills.start.join(' → ')}</dd></>}
        {build.note && <><dt>Nota do Parça</dt><dd>{build.note}</dd></>}
      </dl>}
    </div>
  );
}

function Saved({ build, state, onChanged, selected, toggle, full }: {
  build: SavedBuild; state: AppState; onChanged(): void; selected: boolean; toggle(): void; full: boolean;
}) {
  const run = useRun();
  const [open, setOpen] = useState(false);
  // The build is only rendered once opened; from then on it stays, so it can fold and unfold.
  const [mounted, setMounted] = useState(false);
  const toggleOpen = () => {
    if (mounted) { setOpen(value => !value); return; }
    setMounted(true);
    requestAnimationFrame(() => setOpen(true));
  };
  const [confirm, setConfirm] = useState(false);
  return (
    <Card as="article" className="saved vault-entry" data-selected={selected}>
      <header>
        <ChampionIcon id={build.championId} size={52} ring={build.favorite ? 'gold' : undefined} />
        <div>
          <h3>{build.champion}<span className="faint" style={{ fontWeight: 600 }}> · {groupLabels[build.group]}{build.position ? ` · ${positionLabels[build.position]}` : ''}</span></h3>
          <p>{build.opponent ? `Contra ${build.opponent}` : build.enemies.length ? `Contra ${build.enemies.join(', ')}` : 'Build geral'} · usada {build.uses}× · {timeAgo(build.lastUsedAt)}</p>
        </div>
        <span className="spacer" />
        {build.patch && <Badge>Patch {build.patch}</Badge>}
        <SourceBadge source={build.source} />
        <IconButton label={build.favorite ? 'Tirar dos favoritos' : 'Favoritar'} pressed={build.favorite} onClick={() => run(async () => { await api.favoriteSavedBuild(build.id, !build.favorite); onChanged(); })}><Star size={16} /></IconButton>
        <Button size="sm" icon={<Columns2 size={14} />} aria-pressed={selected} disabled={full && !selected} onClick={toggle}>{selected ? 'Remover da comparação' : 'Comparar'}</Button>
        {confirm && <Button size="sm" onClick={() => setConfirm(false)}>Cancelar</Button>}
        {confirm
          ? <Button size="sm" variant="danger" onClick={() => run(async () => { await api.deleteSavedBuild(build.id); onChanged(); })}>Confirmar</Button>
          : <IconButton label="Excluir" onClick={() => setConfirm(true)}><Trash2 size={16} /></IconButton>}
        <IconButton label={open ? 'Recolher' : 'Ver build'} aria-expanded={open} onClick={toggleOpen}>{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</IconButton>
      </header>
      <Snapshot build={build} />
      <FlowCollapse open={open}>
        {mounted && (
          <div className="saved-body">
            {build.note && <p className="saved-note">“{build.note}”</p>}
            <BuildView plan={build.plan} state={state} onApply={part => run(async () => { await api.applySavedBuild(build.id, part); onChanged(); })} />
          </div>
        )}
      </FlowCollapse>
    </Card>
  );
}

export function BuildsPage({ state }: { state: AppState }) {
  const [filter, setFilter] = useState('');
  const [group, setGroup] = useState<QueueGroup | null>(null);
  const library = useQuery('library', () => api.getLibrary(), 5_000);
  const [favorites, setFavorites] = useState(false);
  const [order, setOrder] = useState<LibraryOrder>('recent');
  const [selection, setSelection] = useState<string[]>([]);
  const builds = useMemo(() => selectBuilds(library.data ?? [], filter, group, favorites, order), [library.data, filter, group, favorites, order]);
  const selected = selection.flatMap(id => library.data?.filter(b => b.id === id) ?? []);
  const comparison = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected.length === 2) comparison.current?.scrollIntoView({ block: 'start' });
  }, [selected.length]);
  const toggle = (id: string) => setSelection(previous => {
    const ids = previous.filter(key => library.data?.some(build => build.id === key));
    if (ids.includes(id)) return ids.filter(key => key !== id);
    return ids.length < 2 ? [...ids, id] : ids;
  });
  const changed = () => { invalidate('library'); invalidate('champion:'); library.reload(); };
  return (
    <Page>
      <PageHead crumbs={['League of Legends', 'Builds']} title="Biblioteca de builds" description="Compare suas escolhas e importe a build que combina com o confronto." />
      <div className="toolbar">
        <SearchField aria-label="Buscar builds" placeholder="Campeão, inimigo, item, runa ou patch" value={filter} onChange={event => setFilter(event.target.value)} />
        <Segmented<QueueGroup | null> items={[{ id: null, label: 'Todos os modos' }, ...statGroups.map(item => ({ id: item, label: groupLabels[item] }))]} value={group} onChange={setGroup} />
      </div>
      <div className="toolbar">
        <b>{builds.length} de {library.data?.length ?? 0} builds</b>
        <Button size="sm" variant={favorites ? 'accent-outline' : 'default'} aria-pressed={favorites} icon={<Star size={14} />} onClick={() => setFavorites(!favorites)}>Favoritas</Button>
        {(filter || group || favorites) && <Button size="sm" variant="ghost" onClick={() => { setFilter(''); setGroup(null); setFavorites(false); }}>Limpar filtros</Button>}
        <span className="spacer" />
        <select aria-label="Ordenar builds" className="field" value={order} onChange={e => setOrder(e.target.value as LibraryOrder)}>
          <option value="recent">Último uso</option><option value="uses">Mais usadas</option>
          <option value="games">Mais partidas</option><option value="champion">Campeão A–Z</option>
        </select>
      </div>
      {selected.length > 0 && <FlowMotion as="section" preset="rise" ref={comparison} className="comparison">
        <div className="row"><b>Comparação · {selected.length}/2</b><span className="spacer" /><Button size="sm" onClick={() => setSelection([])}>Encerrar</Button></div>
        <div className="compare-columns">
          {selected.map(b => <article key={b.id}>
            <div className="row"><ChampionIcon id={b.championId} /><div><b>{b.champion} · {groupLabels[b.group]} · {b.patch ?? 'Sem patch'}</b>
              <p>{b.opponent ?? (b.enemies.join(', ') || 'Build geral')}</p></div>
              <span className="spacer" /><IconButton label={'Remover ' + b.champion} onClick={() => toggle(b.id)}><X size={15} /></IconButton></div>
            <Snapshot build={b} detailed />
          </article>)}
          {selected.length === 1 && <p>Escolha outra build para comparar. Você pode mudar os filtros.</p>}
        </div>
      </FlowMotion>}
      {library.loading && <Loading lines={4} />}
      {library.error && <ErrorNote text={library.error} onRetry={library.reload} />}
      {library.data && !library.data.length && <Empty icon={<BookMarked size={28} />} title="Nenhuma build salva ainda">Na próxima seleção de campeões, quando a escalação fechar, o Parça confere a build e ela fica aqui.</Empty>}
      {!!library.data?.length && !builds.length && <Empty title="Nenhum resultado">Remova um filtro ou tente outro termo.</Empty>}
      {builds.length > 0 && <div className="library">{builds.map(build => <Saved key={build.id} build={build} state={state} onChanged={changed} selected={selection.includes(build.id)} full={selected.length === 2} toggle={() => toggle(build.id)} />)}</div>}
    </Page>
  );
}
