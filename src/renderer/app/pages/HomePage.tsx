import { BarChart3, BookMarked, Database } from 'lucide-react';
import type { AppState } from '../../../shared/contracts';
import { groupLabels, statGroups } from '../../../shared/queues';
import { timeAgo } from '../../view-model';
import { api, useQuery } from '../api';
import { ChampionIcon, ProfileIcon } from '../game';
import { QueuePanel } from '../QueuePanel';
import { useRouter } from '../router';
import { Button, Card, Empty, ErrorNote, Loading, SourceBadge, WinRate } from '../ui';
import { MatchRow, PageHead, RankCards } from './parts';

export function StatsCard({ state }: { state: AppState }) {
  const { go } = useRouter();
  const stats = state.stats;
  return (
    <Card title={<span className="row"><Database size={15} />Estatísticas locais</span>} extra={stats.patch ? `patch ${stats.patch}` : undefined}>
      <div className="collector">
        <div className="collector-row"><span>Partidas analisadas</span><b>{stats.games.toLocaleString('pt-BR')}</b></div>
        {statGroups.map(group => (stats.byGroup[group] ? <div key={group} className="collector-row"><span>{groupLabels[group]}</span><b>{stats.byGroup[group]!.toLocaleString('pt-BR')}</b></div> : null))}
        <div className="collector-row"><span>Coleta</span><b className={stats.collecting ? 'up' : 'faint'}>{!stats.enabled ? 'desligada' : stats.collecting ? 'coletando' : stats.paused ?? 'aguardando'}</b></div>
        {stats.lastAdded && <div className="collector-row"><span>Última partida</span><b>{timeAgo(stats.lastAdded)}</b></div>}
        <p className="faint" style={{ margin: '4px 0 0', fontSize: 12 }}>Partidas públicas lidas pelo seu cliente, devagar e só com ele parado. Guardamos campeão, build e resultado, sem nomes.</p>
        <Button size="sm" icon={<BarChart3 size={14} />} style={{ justifySelf: 'start' }} onClick={() => go({ page: 'tierlist' })}>Ver a tier list</Button>
      </div>
    </Card>
  );
}

function RecentBuilds() {
  const { go } = useRouter();
  const library = useQuery('library', () => api.getLibrary(), 10_000);
  const builds = library.data?.slice(0, 4) ?? [];
  return (
    <Card title={<span className="row"><BookMarked size={15} />Builds salvas</span>} extra={library.data ? `${library.data.length}` : undefined}>
      {builds.length ? (
        <div className="grid" style={{ gap: 6 }}>
          {builds.map(build => (
            <button key={build.id} type="button" className="search-item" onClick={() => go({ page: 'builds' })}>
              <ChampionIcon id={build.championId} size={30} />
              <span className="grid" style={{ gap: 0 }}><b>{build.champion}</b><small className="faint" style={{ marginLeft: 0 }}>{groupLabels[build.group]}{build.opponent ? ` · vs ${build.opponent}` : ''}</small></span>
              <small><SourceBadge source={build.source} /> {build.wins}V {build.losses}D</small>
            </button>
          ))}
        </div>
      ) : <p className="muted" style={{ margin: 0 }}>As builds que o Parça verificar na seleção de campeões ficam aqui e voltam sozinhas no mesmo confronto.</p>}
    </Card>
  );
}

export function HomePage({ state }: { state: AppState }) {
  const { go } = useRouter();
  const online = state.client !== 'offline';
  const profile = useQuery(online ? 'profile:me' : null, () => api.getProfile(), 30_000);
  return (
    <div className="page">
      <PageHead title={state.summoner ? `E aí, ${state.summoner.name}!` : 'LeagueParça'} description="Builds na hora, Autoaccept, Parça ao vivo em partida e revisão no fim — com estatísticas do seu próprio cliente e a IA pesquisando as fontes atuais." />
      <div className="home-grid">
        <div className="grid">
          <QueuePanel state={state} />
          <Card title="Partidas recentes" extra={profile.data ? <button type="button" className="btn btn--ghost btn--sm" onClick={() => go({ page: 'profile' })}>Ver perfil</button> : undefined}>
            {!online && <Empty title="Cliente fechado">Abra o League para ver suas partidas.</Empty>}
            {online && profile.loading && <Loading lines={4} />}
            {online && profile.error && <ErrorNote text={profile.error} onRetry={profile.reload} />}
            {profile.data && (profile.data.matches.length
              ? <div className="matches">{profile.data.matches.slice(0, 8).map(match => <MatchRow key={match.gameId} match={match} onOpen={() => go({ page: 'game', gameId: match.gameId })} />)}</div>
              : <Empty title="Nenhuma partida recente" />)}
          </Card>
        </div>
        <div className="grid">
          {profile.data && (
            <Card>
              <div className="grid">
                <div className="profile-mini">
                  <ProfileIcon id={profile.data.iconId} size={56} />
                  <div>
                    <h3>{profile.data.name}{profile.data.tag && <span className="faint"> #{profile.data.tag}</span>}</h3>
                    <span className="muted">Nível {profile.data.level} · <WinRate sample={profile.data.summary} /> nas últimas {profile.data.summary.games}</span>
                  </div>
                </div>
                <RankCards ranks={profile.data.ranks} />
              </div>
            </Card>
          )}
          <StatsCard state={state} />
          <RecentBuilds />
        </div>
      </div>
    </div>
  );
}
