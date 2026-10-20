import { Skull } from 'lucide-react';
import type { MatchDetail, MatchPlayer } from '../../../shared/contracts';
import { formatClock } from '../../../shared/format';
import { groupLabels, positionLabels } from '../../../shared/queues';
import { compact, kdaRatio, kdaText } from '../../view-model';
import { api, useGameIndex, useQuery } from '../api';
import { AugmentIcon, ChampionIcon, championName, ItemsRow, PerkIcon, SpellIcon } from '../game';
import { useRouter } from '../router';
import { Card, Empty, ErrorNote, Loading } from '../ui';
import { LineChart, PageHead } from './parts';

function TeamTable({ team, detail, maxDamage }: { team: MatchDetail['teams'][number]; detail: MatchDetail; maxDamage: number }) {
  const minutes = Math.max(1, detail.duration / 60);
  const mine = team.players.some(player => player.isMe);
  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className="team-head">
        <span className={team.win ? 'up' : 'down'}>{team.win ? 'Vitória' : 'Derrota'}</span>
        <span className="faint">{mine ? 'Seu time' : 'Time inimigo'} · {team.kills} abates · {compact(team.gold)} de ouro</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="table">
          <thead><tr><th>Jogador</th><th>KDA</th><th className="num">CS</th><th>Dano</th><th className="num">Ouro</th><th className="num">Visão</th><th>Itens</th></tr></thead>
          <tbody>
            {team.players.map(player => <PlayerRow key={player.participantId} player={player} minutes={minutes} maxDamage={maxDamage} />)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PlayerRow({ player, minutes, maxDamage }: { player: MatchPlayer; minutes: number; maxDamage: number }) {
  const index = useGameIndex();
  return (
    <tr className={player.isMe ? 'is-me' : undefined}>
      <td>
        <span className="row">
          <ChampionIcon id={player.championId} size={34} />
          <span className="grid" style={{ gap: 2 }}>
            <span className="row" style={{ gap: 3 }}>{player.spells.map((spell, slot) => <SpellIcon key={slot} id={spell} size={16} />)}{player.keystone && <PerkIcon id={player.keystone} size={16} />}</span>
            <span style={{ fontWeight: 650 }}>{player.name ?? championName(index, player.championId)}</span>
          </span>
          {player.badge && <span className="badge badge--gold">{player.badge}</span>}
        </span>
      </td>
      <td><b>{kdaText(player.kills, player.deaths, player.assists)}</b><br /><span className="faint">{kdaRatio(player.kills, player.deaths, player.assists)}</span></td>
      <td className="num">{player.cs}<br /><span className="faint">{(player.cs / minutes).toFixed(1).replace('.', ',')}/min</span></td>
      <td><span className="dmg-bar"><i style={{ width: `${Math.max(4, (player.damage / maxDamage) * 90)}px` }} />{compact(player.damage)}</span></td>
      <td className="num">{compact(player.gold)}</td>
      <td className="num">{player.vision}</td>
      <td><span className="row" style={{ gap: 4 }}><ItemsRow ids={player.items} size={22} trinket={player.trinket} />{player.augments.slice(0, 4).map(augment => <AugmentIcon key={augment} id={augment} size={20} />)}</span></td>
    </tr>
  );
}

export function MatchDetailContent({ detail }: { detail: MatchDetail }) {
  const index = useGameIndex();
  const me = detail.teams.flatMap(team => team.players).find(player => player.isMe) ?? null;
  const myTeam = detail.teams.find(team => team.players.some(player => player.isMe));
  const win = myTeam?.win ?? false;
  const maxDamage = Math.max(1, ...detail.teams.flatMap(team => team.players.map(player => player.damage)));
  return (
    <>
      <div className={`match-head${win ? ' is-win' : ''}`}>
        {me && <ChampionIcon id={me.championId} size={56} ring={win ? 'gold' : 'red'} />}
        <div>
          <h1>{detail.remake ? 'Partida refeita' : win ? 'Vitória' : 'Derrota'}{me && <span className="faint" style={{ fontWeight: 600, fontSize: 16 }}> · {championName(index, me.championId)}{me.position ? ` (${positionLabels[me.position]})` : ''}</span>}</h1>
          <span className="muted">{detail.queueName ?? groupLabels[detail.group]} · {formatClock(detail.duration)} · {new Date(detail.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{detail.patch ? ` · patch ${detail.patch}` : ''}</span>
        </div>
        {me && <div className="hero-stats" style={{ marginLeft: 'auto' }}>
          <div className="stat"><b>{kdaText(me.kills, me.deaths, me.assists)}</b><small>KDA</small></div>
          <div className="stat"><b>{me.cs}</b><small>CS</small></div>
          <div className="stat"><b>{compact(me.damage)}</b><small>Dano</small></div>
        </div>}
      </div>
      {detail.accolades.length > 0 && (
        <div className="accolades">{detail.accolades.map(item => <div key={item.key} className="accolade"><b>{item.title}</b><span>{item.text}</span></div>)}</div>
      )}
      <div className="scoreboard">{detail.teams.map(team => <TeamTable key={team.teamId} team={team} detail={detail} maxDamage={maxDamage} />)}</div>
      {detail.timeline && (
        <div className="build-grid" style={{ marginTop: 14 }}>
          <Card title="Ouro por minuto" extra={<span className="legend"><span><i style={{ background: 'var(--gold)' }} />Você</span>{detail.timeline.opponentGold && <span><i style={{ background: 'var(--red)' }} />Oponente de rota</span>}</span>}>
            <LineChart series={[{ values: detail.timeline.gold, className: 'me' }, ...(detail.timeline.opponentGold ? [{ values: detail.timeline.opponentGold, className: 'them' }] : [])]} />
          </Card>
          <Card title="Diferença de ouro do time" extra={<span className="legend"><span><i style={{ background: 'var(--turq)' }} />À frente</span><span><i style={{ background: 'var(--red)' }} />Atrás</span></span>}>
            <LineChart series={[]} area={detail.timeline.teamGoldDiff} />
          </Card>
        </div>
      )}
      <div className="build-grid" style={{ marginTop: 14 }}>
        <Card title={<span className="row"><Skull size={15} />Suas mortes</span>} extra={detail.deaths.length ? `${detail.deaths.length}` : undefined}>
          {detail.deaths.length ? (
            <div className="matchup-list">
              {detail.deaths.map((death, position) => (
                <div key={position} className="matchup">
                  <span className="badge">{formatClock(death.time)}</span>
                  {death.killer ? <><ChampionIcon id={death.killer} size={26} /><span>{championName(index, death.killer)}</span></> : <span className="muted">Torre ou tropa</span>}
                  {death.assists.length > 0 && <small>com {death.assists.map(id => championName(index, id)).join(', ')}</small>}
                </div>
              ))}
            </div>
          ) : <p className="muted" style={{ margin: 0 }}>{detail.timeline ? 'Nenhuma morte. Intocável!' : 'A linha do tempo desta partida não está disponível.'}</p>}
        </Card>
        <Card title="Benchmark" extra="média local do campeão">
          {detail.benchmarks.length ? (
            <div className="bench-cards">
              {detail.benchmarks.map(line => (
                <div key={line.label} className="bench-card">
                  <small>{line.label}</small>
                  <b className={line.average === null ? '' : line.value >= line.average ? 'up' : 'down'}>{compact(line.value)}</b>
                  <span>{line.average === null ? 'sem média ainda' : `média ${compact(line.average)} (${line.value - line.average >= 0 ? '+' : ''}${compact(line.value - line.average)})`}</span>
                </div>
              ))}
            </div>
          ) : <p className="muted" style={{ margin: 0 }}>Sem linha do tempo para comparar.</p>}
        </Card>
      </div>
    </>
  );
}

export function GamePage({ gameId, puuid }: { gameId: number; puuid?: string }) {
  const detail = useQuery(`game:${gameId}:${puuid ?? ''}`, () => api.getMatch(gameId, puuid), 300_000);
  const { back } = useRouter();
  return (
    <div className="page">
      <PageHead title="Detalhes da partida" crumbs={['Perfil', 'Partida']} />
      {detail.loading && <Loading lines={5} />}
      {detail.error && <><ErrorNote text={detail.error} onRetry={detail.reload} /><button type="button" className="btn btn--ghost" onClick={back}>Voltar</button></>}
      {detail.data && <MatchDetailContent detail={detail.data} />}
      {!detail.loading && !detail.error && !detail.data && <Empty title="Partida indisponível" />}
    </div>
  );
}
