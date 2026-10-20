import { Bot, Clock3, Keyboard, MessageSquare, Radar, ShieldCheck, Sparkles, Swords, Zap } from 'lucide-react';
import type { AppState, LivePlayerView, PickSlot, ScoutPlayer, TierListEntry } from '../../../shared/contracts';
import { formatClock } from '../../../shared/format';
import { groupLabels, positionLabels, queueGroup } from '../../../shared/queues';
import { compact, kdaText, pickHint, rankText, sampleText } from '../../view-model';
import { api, useGameIndex, useQuery, useRun } from '../api';
import type { ChatRequest } from '../Chat';
import { BuildView, ChampionIcon, championName, ItemsRow } from '../game';
import { QueuePanel } from '../QueuePanel';
import { useRouter } from '../router';
import { Button, Card, Empty, ErrorNote, Loading, SourceBadge, TierBadge, WinRate } from '../ui';
import { MatchDetailContent } from './MatchDetailView';
import { PageHead } from './parts';

type Ask = (request: Omit<ChatRequest, 'at'>) => void;
const tierOrder = ['S+', 'S', 'A', 'B', 'C', 'D'];

function Slot({ slot, tier, scout, antiTilt, side }: { slot: PickSlot; tier: TierListEntry | undefined; scout: ScoutPlayer | undefined; antiTilt: boolean; side: 'ally' | 'enemy' }) {
  return (
    <div className={`slot${slot.isMe ? ' is-me' : ''}`}>
      <ChampionIcon id={slot.championId} size={42} ring={slot.isMe ? 'gold' : side === 'enemy' ? 'red' : undefined} />
      <div className="slot-text">
        <b>{slot.champion ?? (side === 'enemy' ? 'Oculto' : 'Escolhendo…')}</b>
        <small>{[slot.position ? positionLabels[slot.position] : null, slot.isMe ? 'Você' : antiTilt ? null : slot.name ?? (side === 'ally' ? 'Nome oculto' : null)].filter(Boolean).join(' · ') || '—'}</small>
      </div>
      <div className="slot-side">
        {tier && <TierBadge tier={tier.tier} />}
        {!antiTilt && !slot.isMe && scout?.rank && <span className={`rank rank--${scout.rank.tier}`}>{rankText(scout.rank).split(' · ')[0]}</span>}
        {!antiTilt && !slot.isMe && scout?.champion && <span title="Partidas recentes com este campeão"><WinRate sample={scout.champion} /> · {scout.champion.games}j</span>}
      </div>
    </div>
  );
}

function ChampSelectView({ state, ask }: { state: AppState; ask: Ask }) {
  const run = useRun();
  const { go } = useRouter();
  const index = useGameIndex();
  const pick = state.champSelect;
  const group = queueGroup(state.game?.queueId, state.game?.gameMode);
  const tiers = useQuery(`tierlist:${group}:`, () => api.getTierList(group, null), 300_000);
  const tierOf = (championId: number | null) => (championId ? tiers.data?.entries.find(entry => entry.championId === championId) : undefined);
  const scoutOf = (slot: PickSlot) => state.scouting?.players.find(player => player.championId === slot.championId && player.team === 'ally');
  const suggestion = state.suggestion;
  const myTier = tierOf(pick?.championId ?? null);
  const bench = (pick?.bench ?? []).map(id => ({ id, tier: tierOf(id) }));
  const bestSwap = bench.filter(item => item.tier && (!myTier || tierOrder.indexOf(item.tier.tier) < tierOrder.indexOf(myTier.tier))).sort((a, b) => tierOrder.indexOf(a.tier!.tier) - tierOrder.indexOf(b.tier!.tier))[0];
  const antiTilt = state.settings.antiTilt;
  return (
    <>
      <div className="select-banner">
        <Swords size={22} color="var(--blue)" />
        <div>
          <h1>Seleção de campeões</h1>
          <span className="muted">{state.game?.queueName ?? groupLabels[group]}{pick?.timerPhase === 'FINALIZATION' ? ' · escalação fechada' : pick?.complete ? ' · todos escolheram' : ''}</span>
        </div>
        {pick?.timeLeft != null && <span className="timer-big">{pick.timeLeft}s</span>}
      </div>
      <div className="select-layout">
        <div className="team team--ally">
          <h3>Seu time</h3>
          {(pick?.myTeam ?? []).map(slot => <Slot key={slot.cellId} slot={slot} tier={tierOf(slot.championId)} scout={scoutOf(slot)} antiTilt={antiTilt} side="ally" />)}
          {bench.length > 0 && (
            <div className="card card-pad" style={{ marginTop: 6 }}>
              <span className="eyebrow">Banco</span>
              <div className="bench" style={{ marginTop: 10 }}>
                {bench.map(item => (
                  <span key={item.id} className="bench-pick" title={item.tier ? `${championName(index, item.id)} · ${sampleText(item.tier.sample)}` : championName(index, item.id)}>
                    <ChampionIcon id={item.id} size={40} ring={bestSwap?.id === item.id ? 'gold' : undefined} />
                    {item.tier && <TierBadge tier={item.tier.tier} />}
                  </span>
                ))}
              </div>
              {bestSwap && <p className="muted" style={{ margin: '10px 0 0', fontSize: 12 }}>Troca sugerida: <b>{championName(index, bestSwap.id)}</b> (tier {bestSwap.tier!.tier} no modo, {sampleText(bestSwap.tier!.sample)}).</p>}
            </div>
          )}
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {suggestion ? (
            <section className="card card-pad">
              <div className="build-head" style={{ marginBottom: 14 }}>
                <ChampionIcon id={suggestion.championId} size={64} ring="gold" />
                <div>
                  <h2>{suggestion.champion}</h2>
                  <p>{groupLabels[suggestion.group]}{suggestion.position ? ` · ${positionLabels[suggestion.position]}` : ''}{suggestion.opponent ? ` · contra ${suggestion.opponent}` : suggestion.enemies.length ? ` · contra ${suggestion.enemies.join(', ')}` : ''}</p>
                  <div className="build-sources">
                    {suggestion.verified && <span className="badge badge--gold"><ShieldCheck size={12} />Verificada pelo Parça</span>}
                    {suggestion.libraryId && <span className="badge badge--purple">Na biblioteca</span>}
                    {suggestion.samples.champion?.games ? <span className="badge">{sampleText(suggestion.samples.champion)}</span> : <span className="badge">poucas partidas locais</span>}
                    {myTier && <span className="badge">Tier {myTier.tier} no modo</span>}
                  </div>
                </div>
                <div className="page-head-actions">
                  <Button size="sm" variant="ghost" icon={<MessageSquare size={14} />} onClick={() => ask({ id: 'matchup' })}>Matchup</Button>
                  <Button size="sm" variant="ghost" onClick={() => go({ page: 'champion', id: suggestion.championId, group, position: suggestion.position })}>Página do campeão</Button>
                </div>
              </div>
              {suggestion.note && <div className="note" style={{ marginBottom: 14 }}>{suggestion.note}</div>}
              <BuildView plan={suggestion.plan} suggestion={suggestion} state={state} applied={suggestion.applied}
                onApply={part => run(() => api.applySuggestion(part))}
                onChooseRunes={index => run(() => api.chooseSuggestion({ runes: index }))}
                onChooseCore={index => run(() => api.chooseSuggestion({ core: index }))}
                onVerify={() => run(() => api.verifySuggestion())} />
            </section>
          ) : (
            <section className="card">
              {pick?.championId && pick.locked
                ? <Empty icon={<span className="spinner" />} title={`Montando a build de ${pick.champion ?? 'seu campeão'}…`}>Estatística local, páginas da Riot e a sua biblioteca. Em seguida o Parça confere tudo pesquisando as fontes atuais.</Empty>
                : <Empty icon={<Zap size={28} />} title={pick?.champion ? `${pick.champion} em foco` : 'Escolha seu campeão'}>{pickHint(state)}</Empty>}
              {pick?.championId && !pick.locked && myTier && <p className="muted" style={{ textAlign: 'center', margin: '-16px 0 20px' }}>Tier {myTier.tier} em {groupLabels[group]} · {sampleText(myTier.sample)}</p>}
            </section>
          )}
          {tiers.error && <ErrorNote text={tiers.error} />}
        </div>
        <div className="team team--enemy">
          <h3>Inimigos</h3>
          {(pick?.theirTeam ?? []).length
            ? pick!.theirTeam!.map(slot => <Slot key={slot.cellId} slot={slot} tier={tierOf(slot.championId)} scout={undefined} antiTilt={antiTilt} side="enemy" />)
            : <div className="card card-pad muted">Os inimigos aparecem quando o cliente mostrar (no ARAM, só no carregamento).</div>}
        </div>
      </div>
    </>
  );
}

/** Loading-screen scouting next to a live player: rank and recent form on the champion. */
function ScoutLine({ scout }: { scout: ScoutPlayer }) {
  return (
    <>
      {scout.rank && <> · <span className={`rank rank--${scout.rank.tier}`}>{rankText(scout.rank).split(' · ')[0]}</span></>}
      {scout.champion && scout.champion.games > 0 && <> · <span title="Partidas recentes com este campeão"><WinRate sample={scout.champion} /> em {scout.champion.games}</span></>}
    </>
  );
}

function ScoreTable({ title, players, opponent, scouts, antiTilt }: { title: string; players: LivePlayerView[]; opponent: string | null; scouts: ScoutPlayer[]; antiTilt: boolean }) {
  const index = useGameIndex();
  const idOf = (name: string) => index.champions.find(champion => champion.name === name)?.id ?? null;
  const scoutOf = (player: LivePlayerView) => (player.isMe || antiTilt ? undefined : scouts.find(scout => scout.championId !== null && scout.championId === idOf(player.champion)));
  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className="team-head" style={{ padding: '12px 14px 0', fontWeight: 800 }}>{title}</div>
      <table className="table">
        <thead><tr><th>Campeão</th><th>KDA</th><th className="num">CS</th><th>Itens</th><th className="num">Valor</th></tr></thead>
        <tbody>
          {players.map(player => {
            const scout = scoutOf(player);
            return (
            <tr key={player.name} className={player.isMe ? 'is-me' : player.champion === opponent ? 'is-opponent' : undefined}>
              <td><span className="row"><ChampionIcon id={idOf(player.champion)} size={30} dim={player.dead} /><span><b>{player.champion}</b><br /><span className="faint" style={{ fontSize: 12 }}>nível {player.level}{scout && <ScoutLine scout={scout} />}</span></span></span></td>
              <td style={{ whiteSpace: 'nowrap' }}>{kdaText(player.kills, player.deaths, player.assists)}</td>
              <td className="num">{player.cs}</td>
              <td><ItemsRow ids={player.items.filter(id => id < 3340 || id > 3364)} size={22} /></td>
              <td className="num">{compact(player.itemValue)}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function LiveGameView({ state, ask }: { state: AppState; ask: Ask }) {
  const live = state.live;
  const tips = [...state.liveTips].reverse();
  const scouts = state.scouting?.players ?? [];
  if (!state.settings.overlayEnabled) return <Empty icon={<Radar size={28} />} title="Parça ao vivo desligado">Ligue em Overlays para acompanhar a partida aqui e por cima do jogo.</Empty>;
  return (
    <>
      <div className="select-banner" style={{ background: 'linear-gradient(90deg, rgba(255, 77, 141, .14), var(--card) 55%)' }}>
        <Radar size={22} color="var(--pink)" />
        <div><h1>Partida ao vivo</h1><span className="muted">{state.game?.queueName ?? 'Em partida'} · dados oficiais da Live Client API</span></div>
        {live && <span className="timer-big">{formatClock(live.time)}</span>}
      </div>
      {!live ? <Loading lines={3} /> : (
        <div className="grid">
          <div className="bench-cards">
            {live.benchmarks.map(line => (
              <div key={line.key} className="bench-card">
                <small>{line.label}</small>
                <b className={line.average === null ? '' : line.value >= line.average ? 'up' : 'down'}>{line.key === 'kp' ? `${line.value}%` : line.key === 'gold' ? compact(line.value) : String(line.value).replace('.', ',')}</b>
                <span>{line.average !== null ? `média ${line.key === 'gold' ? compact(line.average) : line.average}` : line.key === 'cs' || line.key === 'gold' ? 'sem média local ainda' : ' '}{line.mine !== null ? ` · sua ${line.key === 'gold' ? compact(line.mine) : line.mine}` : ''}</span>
              </div>
            ))}
          </div>
          <div className="build-grid">
            <Card title={<span className="row"><Clock3 size={15} />Objetivos</span>}>
              {live.timers.length ? <div className="timers">{live.timers.map(timer => <span key={timer.key} className="timer-chip">{timer.label}<time>{formatClock(timer.at)}</time></span>)}</div>
                : <p className="muted" style={{ margin: 0 }}>{live.map === 11 ? 'Os renascimentos aparecem quando o jogo anunciar abates de dragão, barão e inibidores.' : 'Sem objetivos com tempo neste mapa.'}</p>}
            </Card>
            <Card title={<span className="row"><Sparkles size={15} />Sua build agora</span>}>
              <div className="grid" style={{ gap: 6 }}>
                <span>{live.nextItem ? <>Próximo: <b>{live.nextItem.name}</b> — {live.nextItem.missing ? `faltam ${live.nextItem.missing} de ouro` : 'dá pra fechar agora'}</> : 'Sem build desta partida ou build completa.'}</span>
                {live.skill && <span>Suba <b>{live.skill}</b>{live.skill === 'R' ? ' (ultimate)' : ''}.</span>}
                <span className="muted">Itens: seu time {compact(live.itemDiff.team)} × {compact(live.itemDiff.enemy)}{live.itemDiff.opponent && live.itemDiff.theirs !== null ? ` · você ${compact(live.itemDiff.mine)} × ${compact(live.itemDiff.theirs)} de ${live.itemDiff.opponent}` : ''}</span>
                <Button size="sm" variant="gold-outline" icon={<Bot size={14} />} style={{ justifySelf: 'start' }} disabled={state.busy} onClick={() => ask({ id: 'live' })}>O que faço agora?</Button>
              </div>
            </Card>
          </div>
          <div className="build-grid score-grid">
            <ScoreTable title="Seu time" players={live.myTeam} opponent={live.itemDiff.opponent} scouts={scouts.filter(scout => scout.team === 'ally')} antiTilt={state.settings.antiTilt} />
            <ScoreTable title="Time inimigo" players={live.enemyTeam} opponent={live.itemDiff.opponent} scouts={scouts.filter(scout => scout.team === 'enemy')} antiTilt={state.settings.antiTilt} />
          </div>
        </div>
      )}
      <div className="section-title">Avisos do Parça <small><Keyboard size={12} /> Ctrl+Alt+P mostra o painel na tela · Ctrl+Alt+O ele olha sua tela</small></div>
      {tips.length ? <ul className="live-feed">{tips.map(tip => <li key={tip.id} className={`live-tip live-tip--${tip.kind}`}><span className="eyebrow">{tip.title}{tip.time > 0 ? ` · ${formatClock(tip.time)}` : ''}</span><p>{tip.text}</p></li>)}</ul>
        : <p className="muted">Próximo item, habilidade no level up, benchmark aos 10/15/20 min, objetivos e uma dica da IA quando você morrer.</p>}
    </>
  );
}

function PostGameView({ state, ask }: { state: AppState; ask: Ask }) {
  const gameId = state.lastGameId!;
  const detail = useQuery(`game:${gameId}:`, () => api.getMatch(gameId), 300_000);
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="eyebrow">Última partida</span>
        <span className="spacer" />
        <Button size="sm" variant="gold-outline" icon={<MessageSquare size={14} />} disabled={state.busy} onClick={() => ask({ id: 'review' })}>Pedir revisão ao Parça</Button>
      </div>
      {detail.loading && <Loading lines={4} />}
      {detail.error && <ErrorNote text={detail.error} onRetry={detail.reload} />}
      {detail.data && <MatchDetailContent detail={detail.data} />}
    </>
  );
}

export function MatchPage({ state, ask }: { state: AppState; ask: Ask }) {
  if (state.client === 'champ-select') return <div className="page"><ChampSelectView state={state} ask={ask} /></div>;
  if (state.client === 'in-game') return <div className="page"><LiveGameView state={state} ask={ask} /></div>;
  return (
    <div className="page">
      <PageHead title="Partida" description="Na seleção de campeões a build entra na hora e o Parça confere pesquisando as fontes atuais; em partida, ele acompanha pelo overlay; no fim, revisa com os seus números." />
      <div className="home-grid">
        <div className="grid">
          {state.lastGameId && state.client !== 'offline' ? <PostGameView state={state} ask={ask} /> : (
            <Card title="Como o Parça joga com você">
              <div className="grid" style={{ gap: 10 }}>
                <span className="row"><Zap size={16} color="var(--gold)" /><span><b>Build na hora do lock</b> — estatística local do seu modo, runas da Riot e builds verificadas da biblioteca, importadas antes de você piscar.</span></span>
                <span className="row"><ShieldCheck size={16} color="var(--gold)" /><span><b>Conferida pelo Parça</b> — quando a escalação fecha, a Luna pesquisa lolalytics, op.gg, u.gg e blitz.gg e ajusta ao confronto. A build fica salva para a próxima.</span></span>
                <span className="row"><Radar size={16} color="var(--gold)" /><span><b>Ao vivo</b> — próximo item, benchmark de CS e ouro, objetivos e dicas por cima do jogo.</span></span>
                <span className="row"><SourceBadge source="stats" /><SourceBadge source="riot" /><SourceBadge source="library" /><SourceBadge source="luna" /></span>
              </div>
            </Card>
          )}
        </div>
        <QueuePanel state={state} />
      </div>
    </div>
  );
}
