import { initialState, type AppState, type ChatMessage } from '../shared/contracts';
import type { QueueSnapshot } from './lcu/queue-controller';

type Queue = {
  snapshot(): QueueSnapshot;
  onChange(listener: (snapshot: QueueSnapshot) => void): () => void;
  startQueue(queueId: number): Promise<void>;
  setAutoaccept(enabled: boolean): void;
};
type Assistant = { ask(text: string, imagePath?: string): Promise<string> };
type Capture = (sourceId: string) => Promise<{ path: string; cleanup(): Promise<void> }>;

export class AppWorkflow {
  private state: AppState;

  constructor(
    private readonly queue: Queue,
    private readonly assistant: () => Promise<Assistant>,
    private readonly capture: Capture,
    private readonly publish: (state: AppState) => void,
  ) {
    this.state = { ...initialState(), ...queue.snapshot() };
    queue.onChange(snapshot => this.setState({ ...this.state, ...snapshot }));
  }

  getState(): AppState {
    return structuredClone(this.state);
  }

  setError(message: string): void { this.setState({ ...this.state, error: message }); }

  async startQueue(queueId: number): Promise<void> {
    if (!Number.isSafeInteger(queueId) || queueId <= 0) throw new Error('Selecione uma fila válida.');
    if (this.state.busy) throw new Error('Aguarde a ação atual.');
    this.setState({ ...this.state, busy: true, error: null });
    try { await this.queue.startQueue(queueId); }
    catch (error) { this.setError(this.message(error)); throw error; }
    finally { this.setState({ ...this.state, busy: false }); }
  }

  setAutoaccept(enabled: boolean): void {
    if (typeof enabled !== 'boolean') throw new Error('Valor inválido para Autoaccept.');
    this.queue.setAutoaccept(enabled);
  }

  sendMessage(text: unknown): Promise<void> { return this.ask(text); }

  async analyzeScreen(text: unknown, sourceId: unknown): Promise<void> {
    this.assertCaptureAllowed();
    if (typeof sourceId !== 'string' || !sourceId) throw new Error('Selecione uma janela válida.');
    await this.ask(text, sourceId);
  }

  private async ask(value: unknown, sourceId?: string): Promise<void> {
    if (typeof value !== 'string' || !value.trim() || value.length > 4000) throw new Error('Escreva uma mensagem de até 4000 caracteres.');
    if (this.state.busy) throw new Error('Aguarde a resposta atual.');
    const text = value.trim();
    this.setState({ ...this.state, busy: true, error: null, messages: [...this.state.messages, { role: 'user', text }] });
    try {
      let response: string;
      if (sourceId === undefined) response = await (await this.assistant()).ask(text);
      else {
        const shot = await this.capture(sourceId);
        try {
          this.assertCaptureAllowed();
          const assistant = await this.assistant();
          this.assertCaptureAllowed();
          response = await assistant.ask(text, shot.path);
        }
        finally { await shot.cleanup(); }
      }
      this.append({ role: 'assistant', text: response });
    } catch (error) {
      const message = this.message(error);
      this.append({ role: 'error', text: message });
      this.setError(message);
    } finally { this.setState({ ...this.state, busy: false }); }
  }

  private append(message: ChatMessage): void { this.setState({ ...this.state, messages: [...this.state.messages, message] }); }
  private assertCaptureAllowed(): void {
    if (this.state.client === 'in-game') throw new Error('A análise de tela fica indisponível durante a partida.');
    if (!['connected', 'queueing', 'ready-check'].includes(this.state.client)) throw new Error('A análise de tela exige o cliente conectado.');
  }
  private message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
  private setState(state: AppState): void { this.state = state; this.publish(this.getState()); }
}
