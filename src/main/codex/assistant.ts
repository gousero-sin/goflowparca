import type { CodexRpc } from './rpc';

type Model = { model?: string; inputModalities?: string[] };
type TurnEvent = { threadId?: string; turnId?: string; item?: { type?: string; text?: string }; turn?: { id?: string; status?: string; error?: { message?: string } } };

export class Assistant {
  private threadId: string | null = null;
  private initializing: Promise<string> | null = null;
  private initialized = false;
  private active = false;

  constructor(private readonly rpc: CodexRpc, private readonly cwd: string) {}

  async ask(text: string, imagePath?: string): Promise<string> {
    if (this.active) throw new Error('Aguarde a resposta atual antes de enviar outra pergunta.');
    this.active = true;
    try {
      const threadId = await this.ensureThread();
      const input: Array<{ type: 'text'; text: string } | { type: 'localImage'; path: string }> = [{ type: 'text', text }];
      if (imagePath) input.push({ type: 'localImage', path: imagePath });
      return await new Promise<string>((resolve, reject) => {
        const parts: string[] = [];
        let turnId: string | null = null;
        let completed = false;
        const finish = (error?: Error) => {
          if (completed) return;
          completed = true;
          unsubscribe();
          if (error) reject(error);
          else resolve(parts.join('\n').trim() || 'O Codex concluiu a resposta sem texto.');
        };
        const unsubscribe = this.rpc.onNotification((method, raw) => {
          const event = raw as TurnEvent;
          if (method === 'server/closed') { finish(new Error((raw as { message?: string })?.message || 'Codex desconectado.')); return; }
          if (event?.threadId !== threadId) return;
          if (turnId && event.turnId && event.turnId !== turnId) return;
          if (method === 'item/completed' && event.item?.type === 'agentMessage' && event.item.text) parts.push(event.item.text);
          if (method === 'turn/completed') {
            if (event.turn?.status === 'completed') finish();
            else finish(new Error(event.turn?.error?.message || 'O Codex não concluiu a resposta.'));
          }
        });
        void this.rpc.request('turn/start', { threadId, input }).then(result => {
          turnId = (result as { turn?: { id?: string } })?.turn?.id || null;
        }).catch(error => finish(error instanceof Error ? error : new Error(String(error))));
      });
    } finally { this.active = false; }
  }

  private async ensureThread(): Promise<string> {
    if (this.threadId) return this.threadId;
    if (!this.initializing) this.initializing = this.startThread();
    try { return await this.initializing; }
    finally { this.initializing = null; }
  }

  private async startThread(): Promise<string> {
    if (!this.initialized) {
      await this.rpc.request('initialize', { clientInfo: { name: 'league-parca', title: 'LeagueParça', version: '0.1.0' }, capabilities: { experimentalApi: true } });
      this.rpc.notify('initialized', {});
      this.initialized = true;
    }
    const account = await this.rpc.request('account/read', { refreshToken: false }) as { account?: { type?: string } | null };
    if (account?.account?.type !== 'chatgpt') throw new Error('Entre com sua conta ChatGPT usando codex login antes de conversar.');
    const models = await this.rpc.request('model/list', {}) as { data?: Model[] };
    const luna = models?.data?.find(model => model.model === 'gpt-6-luna');
    if (!luna || !luna.inputModalities?.includes('image')) throw new Error('GPT-6 Luna com entrada de imagem não está disponível nesta conta.');
    const response = await this.rpc.request('thread/start', {
      model: 'gpt-6-luna', cwd: this.cwd, sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true,
      baseInstructions: 'Você é o LeagueParça. Responda em português. Ajude somente com o cliente de League of Legends e análise pós-partida quando o usuário pedir. Não ofereça orientação durante uma partida. Você não controla filas nem o cliente.',
    }) as { thread?: { id?: string } };
    const id = response?.thread?.id;
    if (!id) throw new Error('O Codex não iniciou a conversa.');
    this.threadId = id;
    return id;
  }
}
