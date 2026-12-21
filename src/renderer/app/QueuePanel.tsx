import { useEffect, useState } from 'react';
import { Check, FolderOpen, Play, Swords, X } from 'lucide-react';
import { FlowMotion, NCProgress } from 'goflow-core';
import type { AppState } from '../../shared/contracts';
import { dockDetail, dockTitle, queueControls, queueProgress, readyCheckText, startLabel } from '../view-model';
import { api, readStorage, useRun, writeStorage } from './api';
import { useRouter } from './router';
import { Button, Glass, Toggle } from './ui';

const policyUrl = 'https://support.riotgames.com/en-us/riot/events/third-party-applications';

function QueuePicker({ state }: { state: AppState }) {
  const run = useRun();
  const available = state.queues.filter(queue => queue.available);
  const [chosen, setChosen] = useState(() => readStorage('lastQueueId') ?? '');
  // In a lobby, the picker follows the lobby's own queue whenever it changes.
  useEffect(() => { if (state.lobbyQueueId !== null) setChosen(String(state.lobbyQueueId)); }, [state.lobbyQueueId]);
  const value = available.some(queue => String(queue.id) === chosen) ? chosen : '';
  const controls = queueControls(state, value ? Number(value) : null);
  const label = startLabel(state, value);
  return (
    <div className="grid" style={{ gap: 8 }}>
      <div className="queue-row">
        <select className="field" aria-label="Modo de jogo" value={value} disabled={!controls.canChoose}
          onChange={event => { setChosen(event.target.value); if (event.target.value) writeStorage('lastQueueId', event.target.value); }}>
          <option value="">{available.length ? 'Escolha um modo' : 'Nenhuma fila disponível'}</option>
          {available.map(queue => <option key={queue.id} value={queue.id}>{queue.name}</option>)}
        </select>
        <Button variant="primary" icon={<Play size={15} />} disabled={!controls.canStart} title={label.title} onClick={() => run(() => api.startQueue(Number(value)))}>{label.text}</Button>
      </div>
      {state.phase === 'Lobby' && <Button variant="ghost" size="sm" style={{ justifySelf: 'start' }} disabled={state.clientBusy} onClick={() => run(() => api.leaveLobby())}>Sair do lobby</Button>}
    </div>
  );
}

function Searching({ state }: { state: AppState }) {
  const run = useRun();
  const progress = queueProgress(state);
  return (
    <div className="grid" style={{ gap: 10 }}>
      <div className="timer-line"><b>{progress.elapsed}</b>{progress.estimate && <span className="muted">estimado {progress.estimate}</span>}</div>
      <NCProgress className={`progress${progress.overtime ? ' is-over' : ''}`} label="Tempo na fila" value={progress.percent} showValue={false} />
      <Button size="sm" icon={<X size={14} />} style={{ justifySelf: 'start' }} disabled={state.clientBusy} onClick={() => run(() => api.cancelSearch())}>Cancelar busca</Button>
    </div>
  );
}

function ReadyButtons({ state }: { state: AppState }) {
  const run = useRun();
  const response = state.readyCheck?.response ?? 'none';
  return (
    <div className="modal-actions">
      <Button size="lg" variant="accept" icon={<Check size={18} />} disabled={state.clientBusy || response !== 'none'} onClick={() => run(() => api.respondReadyCheck(true))}>Aceitar</Button>
      <Button size="lg" variant="danger" disabled={state.clientBusy || response === 'declined'} onClick={() => run(() => api.respondReadyCheck(false))}>Recusar</Button>
    </div>
  );
}

/** What the client allows right now: pick a queue, wait in it, answer the match, or follow the game. */
export function QueuePanel({ state }: { state: AppState }) {
  const run = useRun();
  const { go } = useRouter();
  return (
    <Glass className="play-card" interactive>
      <h2>{dockTitle(state)}</h2>
      <p className="status-line">{dockDetail(state)}</p>
      {state.client === 'offline' && <Button icon={<FolderOpen size={15} />} onClick={() => run(() => api.chooseLeagueDirectory())}>Escolher pasta do League</Button>}
      {state.client === 'connected' && <QueuePicker state={state} />}
      {state.client === 'queueing' && <Searching state={state} />}
      {state.client === 'ready-check' && <><ReadyButtons state={state} />{readyCheckText(state) && <p className="muted">{readyCheckText(state)}</p>}</>}
      {(state.client === 'champ-select' || state.client === 'in-game') && <Button variant="primary" icon={<Swords size={15} />} onClick={() => go({ page: 'match' })}>Abrir a partida</Button>}
      <div className="autoaccept-box">
        <Toggle checked={state.autoaccept} onChange={value => run(() => api.setAutoaccept(value))} label="Autoaccept"
          description="Aceita toda partida encontrada, com a fila iniciada aqui ou no cliente. Fica salvo; uma partida recusada nunca é aceita." />
      </div>
      <p className="policy">Automação pode contrariar as <a href={policyUrl} target="_blank" rel="noreferrer">regras da Riot para apps de terceiros</a>.</p>
    </Glass>
  );
}

/** Ready check: a big glass popup over everything, with the time left. */
export function ReadyCheckModal({ state }: { state: AppState }) {
  if (state.client !== 'ready-check') return null;
  const elapsed = state.readyCheck?.timer ?? 0;
  const total = 12;
  const left = Math.max(0, total - elapsed);
  const circumference = 2 * Math.PI * 42;
  const response = state.readyCheck?.response ?? 'none';
  return (
    <FlowMotion preset="fade" className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ready-title">
      <FlowMotion preset="dialog"><Glass className="modal" interactive>
        <div className="ring">
          <svg viewBox="0 0 96 96"><circle className="track" cx="48" cy="48" r="42" /><circle className="fill" cx="48" cy="48" r="42" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - left / total)} /></svg>
          <b>{Math.ceil(left)}</b>
        </div>
        <h2 id="ready-title">Partida encontrada!</h2>
        <p>{response === 'accepted' ? 'Você aceitou. Aguardando os outros jogadores…' : response === 'declined' ? 'Você recusou esta partida.' : state.autoaccept ? 'Autoaccept ligado: aceitando para você.' : state.game?.queueName ?? 'Aceite antes que o tempo acabe.'}</p>
        <ReadyButtons state={state} />
      </Glass></FlowMotion>
    </FlowMotion>
  );
}
