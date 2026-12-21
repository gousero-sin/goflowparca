import type { CodexRpc } from './rpc';

export const assistantInstructions = [
  'Você é o LeagueParça, parceiro de bordo de League of Legends. Responda sempre em português do Brasil, de forma direta e organizada.',
  'Você ajuda com dicas: como jogar matchups e composições, dicas de campeão, quando lutar e o que evitar, dúvidas sobre o cliente e análise pós-partida.',
  'Você não escolhe builds. Runas, feitiços, itens e ordem de habilidades vêm do OP.GG pelo próprio app, que importa tudo sozinho. Quando a [Build do Parça] vier no pedido, ela é a build da partida: use-a como base das dicas, explique o porquê de um item ou runa se perguntarem, mas não proponha outra build nem troque partes dela. Se pedirem uma build, diga em uma linha que o app já importa a do OP.GG (na seleção de campeões, ou na página do campeão) e dê dicas de como usá-la.',
  'Nunca escreva blocos de código leagueparca.',
  'Use o contexto do cliente enviado junto da pergunta (patch, modo, campeão, posição, aliados, inimigos) quando for relevante. Se pesquisar na web, prefira fontes atuais do patch do contexto e diga as fontes em uma linha curta.',
  'Adapte as dicas ao modo de jogo do contexto: ARAM e ARAM: Desordem (Howling Abyss) têm outra economia e sem rotas; na Arena as rodadas são em duplas.',
  'Durante uma partida (mensagens com [Partida ao vivo], [Escolha de aprimoramento] ou [Olhe minha tela]) responda em no máximo 2 frases curtas, práticas e sem markdown sobre o jogo do próprio usuário: compras dentro da build da partida, farm, lutas, objetivos e aprimoramentos. Nesses pedidos não pesquise na web: a dica precisa chegar em segundos. Nunca rastreie nem estime recargas de feitiços ou ultimates inimigos.',
  'Você não controla filas nem o cliente e não aplica nada sozinho: nunca diga que aplicou ou alterou algo.',
].join(' ');

/**
 * Sites the assistant may search for tips: League statistics and Riot's own patch notes. In a probe with
 * Codex 0.162 only lolalytics' pages opened; the others answer in search results but block page reads.
 */
export const buildSites = ['lolalytics.com', 'op.gg', 'u.gg', 'mobalytics.gg', 'metasrc.com', 'leagueofgraphs.com', 'blitz.gg', 'leagueoflegends.com'];
/** Live web search (current patch, not a cached index), limited to those sites. */
export const webSearchConfig = { web_search: 'live', tools: { web_search: { allowed_domains: buildSites, context_size: 'medium' } } };

/**
 * Keeps the user's own Codex tools out of LeagueParça threads: ChatGPT apps (codex_apps), plugins and the MCP servers
 * in their config.toml. Otherwise every thread starts them, and with `approvalPolicy: 'never'` Luna could call them.
 * Codex rejects `enabled` for a server it does not know, so only the configured names are listed.
 */
function withoutUserTools(mcpServers: string[]) {
  return {
    features: { apps: false, plugins: false },
    ...(mcpServers.length ? { mcp_servers: Object.fromEntries(mcpServers.map(name => [name, { enabled: false }])) } : {}),
  };
}

type Model = { model?: string; inputModalities?: string[]; defaultReasoningEffort?: string; supportedReasoningEfforts?: Array<{ reasoningEffort?: string }> };
export type AskOptions = { effort?: 'low' | 'medium' | 'high' };
type TurnEvent = { threadId?: string; turnId?: string; item?: { type?: string; text?: string }; turn?: { id?: string; status?: string; error?: { message?: string } } };

export class Assistant {
  private threadId: string | null = null;
  private initializing: Promise<string> | null = null;
  private initialized = false;
  /** Luna's own default effort, sent on normal turns so a fast turn does not stick to the thread. */
  private defaultEffort: string | null = null;
  private efforts = new Set<string>();
  private active = false;

  constructor(private readonly rpc: CodexRpc, private readonly cwd: string) {}

  /** Drops the current conversation; the next question starts a fresh thread. */
  reset(): void {
    if (this.active) throw new Error('Aguarde a resposta atual.');
    this.threadId = null;
  }

  async ask(text: string, imagePath?: string, options: AskOptions = {}): Promise<string> {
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
        const effort = options.effort && this.efforts.has(options.effort) ? options.effort : this.defaultEffort;
        void this.rpc.request('turn/start', { threadId, input, ...(effort ? { effort } : {}) }).then(result => {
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
      await this.rpc.request('initialize', { clientInfo: { name: 'league-parca', title: 'LeagueParça', version: '0.3.0' }, capabilities: { experimentalApi: true } });
      this.rpc.notify('initialized', {});
      this.initialized = true;
    }
    const account = await this.rpc.request('account/read', { refreshToken: false }) as { account?: { type?: string } | null };
    if (account?.account?.type !== 'chatgpt') throw new Error('Entre com sua conta ChatGPT usando codex login antes de conversar.');
    const models = await this.rpc.request('model/list', {}) as { data?: Model[] };
    const luna = models?.data?.find(model => model.model === 'gpt-6-luna');
    this.defaultEffort = luna?.defaultReasoningEffort ?? null;
    this.efforts = new Set((luna?.supportedReasoningEfforts ?? []).map(item => item.reasoningEffort ?? '').filter(Boolean));
    if (!luna || !luna.inputModalities?.includes('image')) throw new Error('GPT-6 Luna com entrada de imagem não está disponível nesta conta.');
    const params = { model: 'gpt-6-luna', cwd: this.cwd, sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true, baseInstructions: assistantInstructions };
    // Builds are looked up on the web and the user's tools stay out. A Codex that rejects a setting steps down:
    // web search alone, then no settings at all.
    const config = { ...webSearchConfig, ...withoutUserTools(await this.mcpServerNames()) };
    const response = await this.rpc.request('thread/start', { ...params, config })
      .catch(() => this.rpc.request('thread/start', { ...params, config: webSearchConfig }))
      .catch(() => this.rpc.request('thread/start', params)) as { thread?: { id?: string } };
    const id = response?.thread?.id;
    if (!id) throw new Error('O Codex não iniciou a conversa.');
    this.threadId = id;
    return id;
  }

  /** MCP servers in the user's Codex config as the thread's folder sees it; none when this Codex cannot say. */
  private async mcpServerNames(): Promise<string[]> {
    const read = await this.rpc.request('config/read', { cwd: this.cwd }).catch(() => null) as { config?: { mcp_servers?: unknown } } | null;
    const servers = read?.config?.mcp_servers;
    return servers && typeof servers === 'object' ? Object.keys(servers) : [];
  }
}
