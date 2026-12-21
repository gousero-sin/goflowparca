import { useState } from 'react';
import { MessageSquare, Swords } from 'lucide-react';
import type { AppState, ChampionDetail, MatchupRow, Position, QueueGroup } from '../../../shared/contracts';
import { groupLabels, hasPositions, positionLabels } from '../../../shared/queues';
import { smoothedRate } from '../../../shared/stats-math';
import { roleLabels, sampleText } from '../../view-model';
import { api, assetSrc, useGameIndex, useQuery, useRun } from '../api';
import type { ChatRequest } from '../Chat';
import { BuildView, ChampionIcon, championName } from '../game';
import { useRouter } from '../router';
import { Badge, Button, Card, Empty, ErrorNote, Glass, Loading, Page, Segmented, SourceBadge, Tabs, TierBadge, WinRate } from '../ui';
import { GroupTabs, PageHead } from './parts';

type Tab = 'build' | 'counters' | 'abilities' | 'personal' | 'saved';

function Matchups({ title, rows }: { title: string; rows: MatchupRow[] }) {
  const index = useGameIndex();
  const { go } = useRouter();
  return (
    <Card title={title}>
      {rows.length ? (
        <div className="matchup-list">
          {rows.map(row => (
            <button key={row.championId} type="button" className="matchup" style={{ textAlign: 'left', color: 'inherit', width: '100%' }} onClick={() => go({ page: 'champion', id: row.championId })}>
              <ChampionIcon id={row.championId} size={30} />
              <b>{championName(index, row.championId)}</b>
              <small><WinRate sample={row.sample} /> · {row.sample.games} jogos</small>
            </button>
          ))}
        </div>
      ) : <p className="muted" style={{ margin: 0 }}>Poucas partidas para comparar ainda.</p>}
    </Card>
  );
}

function Abilities({ detail }: { detail: ChampionDetail }) {
  if (!detail.abilities.length) return <Empty title="Habilidades indisponíveis">Abra o cliente do League para carregar os textos deste campeão.</Empty>;
  return (
    <div className="abilities">
      {detail.abilities.map(ability => (
        <div key={ability.key} className="ability">
          {ability.icon ? <img src={assetSrc(ability.icon)!} alt="" /> : <span className="icon-fallback">{ability.key}</span>}
          <div><b><Badge tone="accent" style={{ marginRight: 8 }}>{ability.key === 'P' ? 'Passiva' : ability.key}</Badge>{ability.name}</b><p>{ability.description}</p></div>
        </div>
      ))}
    </div>
  );
}

export function ChampionPage({ state, id, initialGroup, initialPosition, ask }: { state: AppState; id: number; initialGroup?: QueueGroup; initialPosition?: Position | null; ask(request: Omit<ChatRequest, 'at'>): void }) {
  const run = useRun();
  const [group, setGroup] = useState<QueueGroup>(initialGroup ?? 'mayhem');
  const [position, setPosition] = useState<Position | null>(initialPosition ?? null);
  const [tab, setTab] = useState<Tab>('build');
  const lane = hasPositions(group) ? position : null;
  const detail = useQuery(`champion:${id}:${group}:${lane ?? ''}:${state.stats.games}`, () => api.getChampion(id, group, lane), 120_000);
  const data = detail.data;
  const counters = data ? [...data.counters].sort((a, b) => smoothedRate(a.sample) - smoothedRate(b.sample)) : [];
  const hardest = counters.filter(row => row.sample.wins / row.sample.games < 0.5);
  const easiest = [...counters].reverse().filter(row => row.sample.wins / row.sample.games >= 0.5);
  const fromOpgg = data?.source === 'opgg';
  const positionsTabs = data?.positions.length ? data.positions : [];
  return (
    <Page>
      <PageHead crumbs={['League of Legends', 'Campeões', data?.name ?? '…']} />
      {detail.loading && <Loading lines={5} />}
      {detail.error && <ErrorNote text={detail.error} onRetry={detail.reload} />}
      {data && (
        <>
          <Glass className="champ-hero" interactive>
            <ChampionIcon id={data.id} size={88} ring="gold" />
            <div>
              <h1>{data.name}</h1>
              <p>{data.title}</p>
              <div className="row wrap">
                {data.roles.map(role => <Badge key={role}>{roleLabels[role] ?? role}</Badge>)}
                {data.tier && <span className="row" style={{ gap: 6 }}><TierBadge tier={data.tier} /><span className="faint">em {groupLabels[group]}{fromOpgg ? ' · OP.GG' : ''}</span></span>}
              </div>
            </div>
            <div className="hero-stats">
              <div className="stat"><b><WinRate sample={data.sample} /></b><small>Vitória</small></div>
              <div className="stat"><b>{(data.sample?.games ?? 0).toLocaleString('pt-BR')}</b><small>{fromOpgg ? 'Partidas no OP.GG' : 'Partidas'}</small></div>
              <div className="stat"><b>{data.pickRate !== null ? `${(data.pickRate * 100).toFixed(1).replace('.', ',')}%` : '—'}</b><small>Presença</small></div>
            </div>
          </Glass>
          <GroupTabs value={group} onChange={next => { setGroup(next); if (!hasPositions(next)) setPosition(null); }} />
          {hasPositions(group) && (
            <div className="toolbar">
              <Segmented<Position | null> items={[{ id: null, label: 'Todas as rotas' }, ...positionsTabs.map(item => ({ id: item.position, label: `${positionLabels[item.position]} (${item.games})` }))]} value={lane} onChange={setPosition} />
            </div>
          )}
          <Tabs<Tab> items={[
            { id: 'build', label: 'Build' }, { id: 'counters', label: 'Counters' }, { id: 'abilities', label: 'Habilidades' },
            { id: 'personal', label: 'Seu desempenho' }, { id: 'saved', label: 'Builds salvas', badge: data.library.length ? <Badge>{data.library.length}</Badge> : undefined },
          ]} value={tab} onChange={setTab}>
          {tab === 'build' && (data.suggestion ? (
            <div className="grid">
              <div className="row wrap">
                <span className="muted">{data.suggestion.sources.items === 'opgg' ? `Build do OP.GG em ${groupLabels[group]}${data.suggestion.note ? ` (${data.suggestion.note.replace(/^OP\.GG:? ?/, '')})` : ''}${data.patch ? `, patch ${data.patch}` : ''}.` : data.suggestion.samples.champion?.games ? `Build de ${sampleText(data.suggestion.samples.champion)} em ${groupLabels[group]}${data.patch ? `, patch ${data.patch}` : ''}.` : 'Poucas partidas locais: runas da Riot e padrões do modo.'}</span>
                <span className="spacer" />
                <Button size="sm" variant="accent-outline" icon={<MessageSquare size={14} />} disabled={state.busy}
                  onClick={() => ask({ id: 'custom', text: `Me dê dicas de como jogar de ${data.name} em ${groupLabels[group]}${lane ? ` (${positionLabels[lane]})` : ''}: pontos fortes, fracos, power spikes e como usar a build.` })}>Dicas com o Parça</Button>
              </div>
              <BuildView plan={data.suggestion.plan} suggestion={data.suggestion} state={state} onApply={part => run(() => api.applyPlan(data.suggestion!.plan, part))} />
            </div>
          ) : <Empty icon={<Swords size={28} />} title="Sem build ainda">Abra o cliente do League para carregar os dados do jogo.</Empty>)}
          {tab === 'counters' && (
            <div className="build-grid">
              {/* OP.GG has lane counters only on the Rift; ARAM's come from the local games. */}
              <Matchups title={fromOpgg && hasPositions(group) ? 'Mais difíceis · OP.GG' : 'Mais difíceis'} rows={hardest.slice(0, 8)} />
              <Matchups title={fromOpgg && hasPositions(group) ? 'Mais fáceis · OP.GG' : 'Mais fáceis'} rows={easiest.slice(0, 8)} />
              <Matchups title="Melhores aliados" rows={data.synergies} />
            </div>
          )}
          {tab === 'abilities' && <Abilities detail={data} />}
          {tab === 'personal' && (data.personal ? (
            <div className="bench-cards">
              <div className="bench-card"><small>Partidas</small><b>{data.personal.games}</b><span>{groupLabels[group]}</span></div>
              <div className="bench-card"><small>Vitória</small><b><WinRate sample={data.personal} /></b><span>{data.personal.wins}V {data.personal.games - data.personal.wins}D</span></div>
              <div className="bench-card"><small>KDA</small><b>{data.personal.kda.toFixed(2).replace('.', ',')}</b><span>média</span></div>
              <div className="bench-card"><small>CS por minuto</small><b>{data.personal.csPerMin.toFixed(1).replace('.', ',')}</b><span>média</span></div>
            </div>
          ) : <Empty title={`Você ainda não jogou de ${data.name} aqui`}>As suas partidas entram sozinhas nas estatísticas quando terminam.</Empty>)}
          {tab === 'saved' && (data.library.length ? (
            <div className="library">
              {data.library.map(build => (
                <div key={build.id} className="saved">
                  <header>
                    <ChampionIcon id={build.championId} size={36} />
                    <div><h3>{groupLabels[build.group]}{build.opponent ? ` · contra ${build.opponent}` : build.enemies.length ? ` · contra ${build.enemies.slice(0, 5).join(', ')}` : ''}</h3><p>{build.wins}V {build.losses}D · salva em {new Date(build.createdAt).toLocaleDateString('pt-BR')}</p></div>
                    <span className="spacer" /><SourceBadge source={build.source} />
                  </header>
                  <div className="saved-body">{build.note && <p className="saved-note">“{build.note}”</p>}<BuildView plan={build.plan} state={state} onApply={part => run(() => api.applySavedBuild(build.id, part))} /></div>
                </div>
              ))}
            </div>
          ) : <Empty title="Nenhuma build salva deste campeão">As builds que o Parça verificar na seleção de campeões ficam aqui.</Empty>)}
          </Tabs>
        </>
      )}
    </Page>
  );
}
