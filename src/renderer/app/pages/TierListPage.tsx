import { useState } from 'react';
import { BarChart3, Search } from 'lucide-react';
import type { AppState, Position, QueueGroup, Tier } from '../../../shared/contracts';
import { groupLabels, hasPositions, positionLabels } from '../../../shared/queues';
import { percent, winRate } from '../../../shared/stats-math';
import { wrClass } from '../../view-model';
import { api, useGameIndex, useQuery } from '../api';
import { ChampionIcon, championName } from '../game';
import { useRouter } from '../router';
import { Empty, ErrorNote, Loading, TierBadge } from '../ui';
import { GroupTabs, PageHead, PositionPicker } from './parts';

const tiers: Tier[] = ['S+', 'S', 'A', 'B', 'C', 'D'];
const loose = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The tier rows of a mode (also used by the ARAM: Desordem and Arena pages). */
export function TierListContent({ group, position, state }: { group: QueueGroup; position: Position | null; state: AppState }) {
  const { go } = useRouter();
  const index = useGameIndex();
  const [filter, setFilter] = useState('');
  const list = useQuery(`tierlist:${group}:${position ?? ''}:${state.stats.games}`, () => api.getTierList(group, position), 120_000);
  if (list.loading) return <Loading lines={4} />;
  if (list.error) return <ErrorNote text={list.error} onRetry={list.reload} />;
  const data = list.data;
  if (!data || !data.entries.length) {
    return (
      <Empty icon={<BarChart3 size={28} />} title={`Ainda sem partidas suficientes de ${groupLabels[group]}`}>
        A tier list sai das partidas que o seu cliente lê em segundo plano ({data?.games ?? 0} até agora neste modo). Com o cliente aberto e parado, ela enche sozinha; as suas próprias partidas entram sempre.
      </Empty>
    );
  }
  const wanted = loose(filter.trim());
  const entries = data.entries.filter(entry => !wanted || loose(championName(index, entry.championId)).includes(wanted));
  return (
    <>
      <div className="toolbar">
        <div className="input-icon"><Search size={15} /><input className="field" placeholder="Filtrar campeões" value={filter} onChange={event => setFilter(event.target.value)} /></div>
        <span className="faint">{data.games.toLocaleString('pt-BR')} partidas{data.patch ? ` · patch ${data.patch}` : ''} · mínimo de {data.minGames} por campeão</span>
      </div>
      <div className="tier-rows">
        {tiers.map(tier => {
          const rows = entries.filter(entry => entry.tier === tier);
          if (!rows.length) return null;
          return (
            <div key={tier} className={`tier-row tier-row--${tier}`}>
              <div className="tier-side"><TierBadge tier={tier} /></div>
              <div className="tier-tiles">
                {rows.map(entry => {
                  const rate = winRate(entry.sample);
                  return (
                    <button key={`${entry.championId}-${entry.position ?? ''}`} type="button" className="tile" onClick={() => go({ page: 'champion', id: entry.championId, group, position })}>
                      <ChampionIcon id={entry.championId} size={40} ring={tier === 'S+' || tier === 'S' ? 'gold' : undefined} />
                      <span>
                        <b>{championName(index, entry.championId)}</b>
                        <small><span className={wrClass(rate)}>{percent(rate)}</span> · {entry.sample.games} jogos{entry.banRate >= 0.05 ? ` · ban ${percent(entry.banRate, 0)}` : ''}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="faint" style={{ marginTop: 14, fontSize: 12 }}>Tiers por taxa de vitória suavizada (poucas partidas puxam para 50%) e posição no ranking do modo{position ? `, na rota ${positionLabels[position]}` : ''}. Dados do seu próprio cliente: o mesmo tipo de partida que você joga.</p>
    </>
  );
}

export function TierListPage({ state, initialGroup, initialPosition }: { state: AppState; initialGroup?: QueueGroup; initialPosition?: Position | null }) {
  const [group, setGroup] = useState<QueueGroup>(initialGroup ?? 'mayhem');
  const [position, setPosition] = useState<Position | null>(initialPosition ?? null);
  return (
    <div className="page">
      <PageHead crumbs={['League of Legends', 'Tier List']} title={`Tier List — ${groupLabels[group]}`} description="Os campeões mais fortes de cada modo nas partidas que o seu cliente leu: taxa de vitória, presença e banimentos, com o tamanho da amostra à vista." />
      <GroupTabs value={group} onChange={next => { setGroup(next); if (!hasPositions(next)) setPosition(null); }} />
      {hasPositions(group) && <div className="toolbar"><PositionPicker value={position} onChange={setPosition} /></div>}
      <TierListContent group={group} position={hasPositions(group) ? position : null} state={state} />
    </div>
  );
}
