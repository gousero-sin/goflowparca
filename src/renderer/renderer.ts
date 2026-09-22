import type { AppState, CaptureWindow, LeagueParcaApi } from '../shared/contracts';
import { queueControls } from './view-model';

declare global { interface Window { leagueParca: LeagueParcaApi } }

const api = window.leagueParca;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const status = $<HTMLSpanElement>('client-status');
const dot = $<HTMLDivElement>('connection-dot');
const detail = $<HTMLParagraphElement>('client-detail');
const queueSelect = $<HTMLSelectElement>('queue-select');
const startButton = $<HTMLButtonElement>('start-queue');
const autoaccept = $<HTMLInputElement>('autoaccept');
const windowSelect = $<HTMLSelectElement>('window-select');
const messages = $<HTMLDivElement>('messages');
const input = $<HTMLInputElement>('chat-input');
const sendButton = $<HTMLButtonElement>('send-button');
const analyzeButton = $<HTMLButtonElement>('analyze-screen');
const errorBanner = $<HTMLParagraphElement>('app-error');
let currentState: AppState | null = null;

const names: Record<AppState['client'], string> = {
  offline: 'Desconectado', connected: 'Conectado', queueing: 'Buscando partida',
  'ready-check': 'Partida encontrada', 'in-game': 'Em partida',
};

function render(state: AppState): void {
  currentState = state;
  status.textContent = names[state.client];
  status.dataset.state = state.client;
  dot.dataset.state = state.client;
  detail.textContent = state.client === 'offline' ? 'Abra o cliente do League para conectar.' : 'Cliente pronto para acompanhar sua fila.';
  const previous = queueSelect.value || String(state.selectedQueueId ?? '');
  queueSelect.replaceChildren(new Option(state.queues.length ? 'Escolha uma fila' : 'Nenhuma fila disponível', ''));
  for (const queue of state.queues) {
    const option = new Option(queue.name, String(queue.id));
    option.disabled = !queue.available;
    queueSelect.add(option);
  }
  queueSelect.value = state.queues.some(q => String(q.id) === previous) ? previous : '';
  const controls = queueControls(state, queueSelect.value ? Number(queueSelect.value) : null);
  queueSelect.disabled = !controls.canChoose;
  startButton.disabled = !controls.canStart;
  autoaccept.checked = state.autoaccept;
  autoaccept.disabled = !controls.canAutoaccept;
  input.disabled = state.busy;
  sendButton.disabled = state.busy;
  analyzeButton.disabled = state.busy || !['connected', 'queueing', 'ready-check'].includes(state.client);
  windowSelect.disabled = analyzeButton.disabled;
  messages.replaceChildren();
  if (!state.messages.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-chat';
    empty.textContent = 'Pergunte sobre o cliente ou peça uma análise depois da partida.';
    messages.append(empty);
  }
  for (const message of state.messages) {
    const bubble = document.createElement('p');
    bubble.className = `message ${message.role}`;
    bubble.textContent = message.text;
    messages.append(bubble);
  }
  messages.scrollTop = messages.scrollHeight;
  errorBanner.hidden = !state.error;
  errorBanner.textContent = state.error ?? '';
}

async function refreshWindows(): Promise<void> {
  const sources: CaptureWindow[] = await api.listWindows();
  const selected = windowSelect.value;
  windowSelect.replaceChildren(new Option('Selecione uma janela', ''));
  for (const source of sources) windowSelect.add(new Option(source.name, source.id));
  if (sources.some(source => source.id === selected)) windowSelect.value = selected;
}

async function run(action: () => Promise<void>): Promise<void> {
  try { await action(); }
  catch (error) { errorBanner.hidden = false; errorBanner.textContent = String(error); }
}

api.onState(render);
api.getState().then(render).catch(error => { errorBanner.hidden = false; errorBanner.textContent = String(error); });
refreshWindows().catch(() => undefined);
$<HTMLButtonElement>('choose-directory').addEventListener('click', () => run(() => api.chooseLeagueDirectory()));
queueSelect.addEventListener('change', () => {
  if (currentState) startButton.disabled = !queueControls(currentState, queueSelect.value ? Number(queueSelect.value) : null).canStart;
});
startButton.addEventListener('click', () => run(() => api.startQueue(Number(queueSelect.value))));
autoaccept.addEventListener('change', () => run(() => api.setAutoaccept(autoaccept.checked)));
windowSelect.addEventListener('focus', () => refreshWindows().catch(() => undefined));
$<HTMLFormElement>('chat-form').addEventListener('submit', event => {
  event.preventDefault();
  const value = input.value.trim();
  if (!value) return;
  input.value = '';
  void run(() => api.sendMessage(value));
});
analyzeButton.addEventListener('click', () => {
  const sourceId = windowSelect.value;
  if (!sourceId) { errorBanner.hidden = false; errorBanner.textContent = 'Selecione uma janela para analisar.'; return; }
  const value = input.value.trim() || 'Analise esta tela do cliente ou do pós-jogo.';
  input.value = '';
  void run(() => api.analyzeScreen(value, sourceId));
});
