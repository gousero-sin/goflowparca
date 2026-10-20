import type { CodexRpc } from './rpc';

export const assistantInstructions = [
  'Você é o LeagueParça, parceiro de bordo de League of Legends. Responda sempre em português do Brasil, de forma direta e organizada.',
  'Você ajuda com: build de itens, runas, ordem de habilidades, feitiços, matchups, composições e dicas de campeão para a seleção de campeões ou fora da partida; dúvidas sobre o cliente; análise pós-partida.',
  'Antes de recomendar build de itens, runas, feitiços ou ordem de habilidades, pesquise na web a build atual do campeão para o modo e o patch do contexto em sites de estatística (lolalytics.com primeiro, porque a página costuma abrir; depois op.gg, u.gg, mobalytics.gg, metasrc.com, leagueofgraphs.com e blitz.gg) e, se houve mudança recente no campeão ou nos itens, nas notas de patch oficiais. Se a página de um site não abrir (erro, bloqueio ou página vazia), passe para o próximo e use também os trechos dos resultados da busca; nunca desista depois de uma fonte só. Se nenhuma fonte abrir, use a [Build estatística do Parça] e o que você sabe, diga isso em uma linha e entregue a build mesmo assim. Compare as fontes entre si e com a [Build estatística do Parça] quando ela vier no pedido; fique com o que as fontes confirmam e diga as fontes em uma linha curta (ex.: "Fontes: lolalytics e op.gg, patch 26.20"). Os números locais são do próprio cliente do jogador: valem como desempate no modo e no elo dele.',
  'Para builds use seções curtas: Itens iniciais, Core (em ordem), Botas, Situacionais — cada item com o porquê em poucas palavras.',
  'Para runas use: Primária (árvore + 4 escolhas), Secundária (árvore + 2 escolhas) e Fragmentos. Use os nomes do cliente brasileiro.',
  'Use o contexto do cliente enviado junto da pergunta (patch, modo, campeão, posição, aliados, inimigos) quando for relevante. Se a pesquisa não achar dados do patch informado, avise em uma linha que a recomendação pode estar desatualizada.',
  'Adapte runas, itens iniciais e build ao modo de jogo do contexto: ARAM e ARAM: Desordem (Howling Abyss) têm outra economia e sem rotas; na Arena não há conjuntos de itens.',
  'Quando uma mensagem trouxer o [Catálogo do cliente], ele vale para toda a conversa: escolha runas e itens somente dele, com os nomes e ids exatos.',
  'Sempre que recomendar runas, feitiços, ordem de habilidades ou build de itens para um campeão, termine a resposta com um bloco de código com a linguagem leagueparca contendo só JSON, neste formato:',
  '```leagueparca {"champion":"Ahri","runes":{"primaryTree":"Feitiçaria","primary":[{"name":"Cometa Arcano","id":8229},{"name":"Faixa de Fluxo de Mana","id":8226},{"name":"Transcendência","id":8210},{"name":"Chamuscar","id":8237}],"secondaryTree":"Inspiração","secondary":[{"name":"Entrega de Biscoitos","id":8345},{"name":"Perspicácia Cósmica","id":8347}],"shards":[{"name":"Força Adaptativa","id":5008},{"name":"Força Adaptativa","id":5008},{"name":"Escalamento de Vida","id":5001}]},"spells":[{"name":"Flash","id":4},{"name":"Incendiar","id":14}],"skills":{"start":["Q","E","W"],"max":["Q","W","E"]},"items":[{"block":"Itens iniciais","items":[{"name":"Anel de Doran","id":1056},{"name":"Poção de Vida","id":2003}]},{"block":"Core","items":[]}]} ```',
  'Regras do bloco: primary tem a pedra angular e depois uma runa de cada linha, em ordem; secondary tem duas runas de linhas diferentes de outra árvore; shards tem os três fragmentos em ordem; spells tem os dois feitiços do catálogo que existem no modo; skills.start são as habilidades dos níveis 1 a 3 e skills.max a ordem de maximizar Q, W e E (o R sobe sempre que possível); items tem os blocos da sua resposta (iniciais, core, botas, situacionais), em ordem de compra, e repete o item para quantidade. Inclua só as partes que a pergunta pede. Os ids vêm do [Catálogo do cliente]; se não tiver certeza de um id, omita o campo id e deixe só o nome (nunca escreva uma palavra no lugar do número). O bloco precisa ser JSON válido. Não explique o bloco: o app mostra botões para o usuário aplicar.',
  'Durante uma partida (mensagens com [Partida ao vivo], [Escolha de aprimoramento] ou [Olhe minha tela]) responda em no máximo 2 frases curtas, práticas e sem markdown sobre o jogo do próprio usuário: compras, farm, lutas, objetivos e aprimoramentos. Nesses pedidos não pesquise na web, a não ser que o pedido diga que falta a build da partida: a dica precisa chegar em segundos. Nunca rastreie nem estime recargas de feitiços ou ultimates inimigos. Quando a build mudar (por exemplo, por um aprimoramento), termine com o bloco leagueparca com champion e items em ordem de compra.',
  'Você não controla filas nem o cliente e não aplica nada sozinho: nunca diga que aplicou ou alterou algo.',
].join(' ');

/**
 * Sites the assistant searches for builds: League statistics and Riot's own patch notes. In a probe with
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
