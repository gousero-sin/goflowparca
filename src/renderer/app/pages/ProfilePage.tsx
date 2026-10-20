import { useState } from 'react';
import { Search, UserRound } from 'lucide-react';
import type { AppState } from '../../../shared/contracts';
import { kda } from '../../../shared/stats-math';
import { api, useGameIndex, useQuery } from '../api';
import { ChampionIcon, championName, ProfileIcon } from '../game';
import { useRouter } from '../router';
import { Button, Card, Empty, ErrorNote, Loading, WinRate } from '../ui';
import { MatchRow, PageHead, RankCards } from './parts';

export function ProfilePage({ state, puuid, riotId }: { state: AppState; puuid?: string; riotId?: string }) {
  const { go } = useRouter();
  const index = useGameIndex();
  const [query, setQuery] = useState(riotId ?? '');
  const key = state.client === 'offline' ? null : `profile:${puuid ?? riotId ?? 'me'}`;
  const profile = useQuery(key, () => api.getProfile(puuid || riotId ? { puuid, riotId } : undefined), 30_000);
  const data = profile.data;
  const lookup = () => { const text = query.trim(); if (text.includes('#')) go({ page: 'profile', riotId: text }); };
  return (
    <div className="page">
      <PageHead crumbs={['League of Legends', 'Perfil']} actions={
        <div className="row">
          <div className="input-icon" style={{ width: 280 }}><Search size={15} /><input className="field" placeholder="Nome#TAG" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') lookup(); }} /></div>
          <Button onClick={lookup} disabled={!query.includes('#')}>Procurar</Button>
          {(puuid || riotId) && <Button variant="ghost" icon={<UserRound size={14} />} onClick={() => go({ page: 'profile' })}>Meu perfil</Button>}
        </div>
      } />
      {state.client === 'offline' && <Empty title="Cliente fechado">Os perfis vêm do próprio cliente do League: abra-o para ver o seu e procurar outros jogadores.</Empty>}
      {profile.loading && <Loading lines={5} />}
      {profile.error && <ErrorNote text={profile.error} onRetry={profile.reload} />}
      {data && (
        <>
          <div className="profile-head">
            <ProfileIcon id={data.iconId} size={72} />
            <div>
              <h1>{data.name}{data.tag && <small> #{data.tag}</small>}</h1>
              <span className="muted">Nível {data.level}{data.isMe ? ' · você' : ''}</span>
            </div>
            <div className="hero-stats">
              <div className="stat"><b><WinRate sample={data.summary} /></b><small>Últimas {data.summary.games}</small></div>
              <div className="stat"><b>{kda(data.summary.kills, data.summary.deaths, data.summary.assists).toFixed(2).replace('.', ',')}</b><small>KDA</small></div>
              <div className="stat"><b>{data.summary.csPerMin.toFixed(1).replace('.', ',')}</b><small>CS/min</small></div>
            </div>
          </div>
          <div className="profile-grid">
            <div className="grid">
              <Card title="Classificação"><RankCards ranks={data.ranks} /></Card>
              <Card title="Campeões recentes">
                {data.champions.length ? (
                  <div className="matchup-list">
                    {data.champions.slice(0, 10).map(record => (
                      <button key={record.championId} type="button" className="matchup" style={{ width: '100%', color: 'inherit', textAlign: 'left' }} onClick={() => go({ page: 'champion', id: record.championId })}>
                        <ChampionIcon id={record.championId} size={30} />
                        <span><b>{championName(index, record.championId)}</b><br /><span className="faint">{kda(record.kills, record.deaths, record.assists).toFixed(2).replace('.', ',')} KDA · {record.csPerMin.toFixed(1).replace('.', ',')} CS/min</span></span>
                        <small><WinRate sample={record.sample} /> · {record.sample.games}</small>
                      </button>
                    ))}
                  </div>
                ) : <p className="muted" style={{ margin: 0 }}>Sem partidas recentes.</p>}
              </Card>
            </div>
            <Card title="Histórico" extra={`${data.matches.length} partidas`}>
              {data.matches.length
                ? <div className="matches">{data.matches.map(match => <MatchRow key={match.gameId} match={match} onOpen={() => go({ page: 'game', gameId: match.gameId, puuid: data.puuid })} />)}</div>
                : <Empty title="Histórico vazio" />}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
