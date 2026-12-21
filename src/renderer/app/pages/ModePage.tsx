import { useState } from 'react';
import { Sparkles, Trophy } from 'lucide-react';
import type { AppState, AugmentStat, Tier } from '../../../shared/contracts';
import { groupLabels } from '../../../shared/queues';
import { percent, winRate } from '../../../shared/stats-math';
import { rarityLabels, wrClass } from '../../view-model';
import { api, useQuery } from '../api';
import { AugmentIcon } from '../game';
import { useRouter } from '../router';
import { Empty, ErrorNote, Loading, Page, Segmented, Tabs, TierBadge, WinRate } from '../ui';
import { MatchRow, PageHead } from './parts';
import { TierListContent } from './TierListPage';

const tiers: Tier[] = ['S+', 'S', 'A', 'B', 'C', 'D'];
const descriptions = {
  mayhem: 'ARAM com aprimoramentos: escolhas no início e nos níveis 7, 11 e 15. Os campeões e aprimoramentos que mais vencem nas partidas que o seu cliente leu.',
  arena: 'Duplas com aprimoramentos e itens próprios. Os campeões e aprimoramentos que mais vencem nas partidas que o seu cliente leu.',
};

function AugmentTiers({ group, state }: { group: 'mayhem' | 'arena'; state: AppState }) {
  const [rarity, setRarity] = useState<string | null>(null);
  const list = useQuery(`augments:${group}:${state.stats.games}`, () => api.getAugments(group), 120_000);
  if (list.loading) return <Loading lines={4} />;
  if (list.error) return <ErrorNote text={list.error} onRetry={list.reload} />;
  const augments = (list.data ?? []).filter(augment => !rarity || augment.rarity === rarity);
  if (!list.data?.length) return <Empty icon={<Sparkles size={28} />} title="Ainda sem aprimoramentos nas estatísticas">Eles entram com as partidas do modo que o seu cliente lê. No jogo, o Parça também olha a tela quando os aprimoramentos aparecem.</Empty>;
  const row = (augment: AugmentStat) => {
    const rate = winRate(augment.sample);
    return (
      <div key={augment.id} className="tile" style={{ cursor: 'default' }}>
        <AugmentIcon id={augment.id} rarity={augment.rarity} size={38} />
        <span><b>{augment.name}</b><small><span className={wrClass(rate)}>{percent(rate)}</span> · {augment.sample.games} jogos{augment.rarity ? ` · ${rarityLabels[augment.rarity] ?? augment.rarity}` : ''}</small></span>
      </div>
    );
  };
  return (
    <>
      <div className="toolbar"><Segmented items={[{ id: null, label: 'Todas' }, { id: 'kSilver', label: 'Prata' }, { id: 'kGold', label: 'Ouro' }, { id: 'kPrismatic', label: 'Prismático' }]} value={rarity} onChange={setRarity} /></div>
      <div className="tier-rows">
        {tiers.map(tier => {
          const rows = augments.filter(augment => augment.tier === tier);
          return rows.length ? <div key={tier} className={`tier-row tier-row--${tier}`}><div className="tier-side"><TierBadge tier={tier} /></div><div className="tier-tiles">{rows.map(row)}</div></div> : null;
        })}
      </div>
    </>
  );
}

function MyGames({ group, state }: { group: 'mayhem' | 'arena'; state: AppState }) {
  const { go } = useRouter();
  const profile = useQuery(state.client !== 'offline' ? 'profile:me' : null, () => api.getProfile(), 30_000);
  if (state.client === 'offline') return <Empty title="Cliente fechado">Abra o League para ver suas partidas.</Empty>;
  if (profile.loading) return <Loading lines={3} />;
  if (profile.error) return <ErrorNote text={profile.error} onRetry={profile.reload} />;
  const matches = (profile.data?.matches ?? []).filter(match => match.group === group);
  if (!matches.length) return <Empty title={`Nenhuma partida recente de ${groupLabels[group]}`} />;
  const sample = { games: matches.filter(match => !match.remake).length, wins: matches.filter(match => match.win).length };
  return (
    <div className="grid">
      <div className="bench-cards">
        <div className="bench-card"><small>Partidas recentes</small><b>{sample.games}</b><span>{groupLabels[group]}</span></div>
        <div className="bench-card"><small>Vitória</small><b><WinRate sample={sample} /></b><span>{sample.wins}V {sample.games - sample.wins}D</span></div>
      </div>
      <div className="matches">{matches.map(match => <MatchRow key={match.gameId} match={match} onOpen={() => go({ page: 'game', gameId: match.gameId })} />)}</div>
    </div>
  );
}

export function ModePage({ state, group }: { state: AppState; group: 'mayhem' | 'arena' }) {
  const [tab, setTab] = useState<'champions' | 'augments' | 'games'>('champions');
  return (
    <Page>
      <PageHead crumbs={['League of Legends', groupLabels[group]]} title={groupLabels[group]} description={descriptions[group]} icon={group === 'mayhem' ? <Sparkles size={34} color="var(--accent)" /> : <Trophy size={34} color="var(--accent)" />} />
      <Tabs<'champions' | 'augments' | 'games'> items={[{ id: 'champions', label: 'Campeões' }, { id: 'augments', label: 'Aprimoramentos' }, { id: 'games', label: 'Suas partidas' }]} value={tab} onChange={setTab}>
        {tab === 'champions' && <TierListContent group={group} position={null} state={state} />}
        {tab === 'augments' && <AugmentTiers group={group} state={state} />}
        {tab === 'games' && <MyGames group={group} state={state} />}
      </Tabs>
    </Page>
  );
}
