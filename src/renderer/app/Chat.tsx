import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowUp, Camera, RotateCcw, X } from 'lucide-react';
import { FlowMotion } from 'goflow-core';
import type { AppState, CaptureWindow } from '../../shared/contracts';
import { buildClients, placeholders, quickPromptsFor, quickPromptText, type QuickPromptId } from '../view-model';
import { api, useRun } from './api';
import { brandAssets } from './assets';
import { Message } from './Message';
import { Badge, Button, IconButton, Spinner } from './ui';

function EmptyChat() {
  return (
    <div className="chat-empty">
      <img src={brandAssets.mark} alt="" />
      <strong>E aí, parça!</strong>
      <p>Peça dicas de matchup, composição, runas ou power spikes. As builds e a tier list vêm do OP.GG; eu ajudo a jogar com elas. Na seleção de campeões eu já sei quem você pegou.</p>
    </div>
  );
}

function useCaptureWindows() {
  const [windows, setWindows] = useState<CaptureWindow[]>([]);
  const [selected, setSelected] = useState('');
  const refresh = () => api.listWindows().then(list => {
    setWindows(list);
    setSelected(current => (list.some(item => item.id === current) ? current : list.length === 1 ? list[0].id : ''));
  }).catch(() => undefined);
  useEffect(() => { void refresh(); }, []);
  return { windows, selected, setSelected, refresh };
}

/** "Quick prompt" from another page (champion page, post-game): sent once the drawer opens. */
export type ChatRequest = { id: QuickPromptId | 'custom'; text?: string; at: number };

export function Chat({ state, onClose, request }: { state: AppState; onClose(): void; request: ChatRequest | null }) {
  const run = useRun();
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const capture = useCaptureWindows();
  const handled = useRef<number | null>(null);
  const pick = state.client === 'champ-select' ? state.champSelect : null;
  const canAnalyze = !state.busy && buildClients.includes(state.client);

  useLayoutEffect(() => {
    const node = input.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 140)}px`;
  }, [text]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [state.messages.length, state.busy]);

  const send = (value: string) => {
    const message = value.trim();
    if (!message) return;
    setText('');
    run(() => api.sendMessage(message));
  };
  const analyze = (value: string) => {
    const sourceId = capture.selected;
    if (!sourceId) { run(() => Promise.reject(new Error('Escolha a janela do cliente ao lado do ícone da câmera para analisar a tela.'))); return; }
    setText('');
    run(() => api.analyzeScreen(value.trim() || 'Analise esta tela do cliente ou do pós-jogo.', sourceId));
  };
  const quick = (id: QuickPromptId) => {
    const prompt = quickPromptText(id, state);
    // On the end-of-game screen the app already has the match's real stats; elsewhere, a screenshot.
    if (id === 'review') { if (state.phase === 'EndOfGame') send(prompt.text); else analyze(prompt.text); return; }
    if (prompt.complete) { send(prompt.text); return; }
    setText(prompt.text);
    // Select the placeholder so typing the champion (or augment) replaces it.
    requestAnimationFrame(() => {
      const node = input.current;
      const placeholder = placeholders.find(item => prompt.text.includes(item));
      if (!node || !placeholder) return;
      const start = prompt.text.indexOf(placeholder);
      node.focus();
      node.setSelectionRange(start, start + placeholder.length);
    });
  };

  useEffect(() => {
    if (!request || handled.current === request.at || state.busy) return;
    handled.current = request.at;
    if (request.id === 'custom') { if (request.text) send(request.text); }
    else quick(request.id);
  }, [request, state.busy]);

  const submit = (event: FormEvent) => { event.preventDefault(); send(text); };
  const keydown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(text); }
  };

  return (
    <FlowMotion as="aside" preset="panel" className="chat-drawer" aria-labelledby="chat-title">
      <header className="chat-header">
        <h2 id="chat-title">Parça</h2>
        <Badge tone="accent">GPT-6 Luna</Badge>
        {pick?.champion && <span className="context-chip" title="O Parça recebe este contexto junto com a pergunta.">{[pick.champion, pick.position].filter(Boolean).join(' · ')}</span>}
        <IconButton label="Nova conversa" disabled={state.busy || !state.messages.length} onClick={() => run(() => api.resetConversation())}><RotateCcw size={15} /></IconButton>
        <IconButton label="Fechar" onClick={onClose}><X size={16} /></IconButton>
      </header>

      <div ref={list} className="messages" role="log" aria-live="polite">
        {state.messages.length ? state.messages.map((message, index) => <Message key={index} message={message} index={index} state={state} />) : <EmptyChat />}
        {state.busy && <div className="message typing" aria-label="Parça está respondendo"><Spinner /><span>Parça está pesquisando e pensando…</span></div>}
      </div>

      <div className="quick-prompts" role="toolbar" aria-label="Pedidos rápidos">
        {quickPromptsFor(state).map(prompt => (
          <Button key={prompt.id} size="sm" className="chip" disabled={state.busy} onClick={() => quick(prompt.id)}>{prompt.label}</Button>
        ))}
      </div>

      <form className="composer" onSubmit={submit}>
        <textarea ref={input} rows={1} maxLength={4000} value={text} disabled={state.busy}
          placeholder={state.client === 'in-game' ? 'Pergunte sobre a partida ou diga o aprimoramento que pegou…' : 'Pergunte sobre matchup, composição, dicas…'}
          onChange={event => setText(event.target.value)} onKeyDown={keydown} />
        <div className="composer-bar">
          <label className="window-picker" title="Janela para analisar">
            <Camera size={15} />
            <select aria-label="Janela para analisar" value={capture.selected} disabled={!canAnalyze}
              onFocus={() => void capture.refresh()} onChange={event => capture.setSelected(event.target.value)}>
              <option value="">{capture.windows.length ? 'Janela do cliente' : 'Cliente não encontrado'}</option>
              {capture.windows.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <Button size="sm" disabled={!canAnalyze} onClick={() => analyze(text)}>Analisar tela</Button>
          <Button type="submit" variant="primary" size="sm" className="send" disabled={state.busy} title="Enviar (Enter)" aria-label="Enviar"><ArrowUp size={16} /></Button>
        </div>
      </form>
    </FlowMotion>
  );
}
