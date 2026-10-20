import { initialState, type AppSettings, type AppState, type BuildPart, type BuildPlan, type BuildSuggestion, type ChampSelectInfo, type ChatMessage, type ClientDetails, type FlashKey, type GameInfo, type LiveTip, type LiveView, type ScoutReport, type StatsStatus } from '../shared/contracts';
import { normalize } from './lcu/build-importer';
import { extractBuildPlan } from './build-plan';
import type { QueueSnapshot } from './lcu/queue-controller';

type Queue = {
  snapshot(): QueueSnapshot;
  onChange(listener: (snapshot: QueueSnapshot) => void): () => void;
  startQueue(queueId: number): Promise<void>;
  cancelSearch(): Promise<void>;
  respondReadyCheck(accept: boolean): Promise<void>;
  leaveLobby(): Promise<void>;
  clearError(): void;
  setAutoaccept(enabled: boolean): void;
};
type Assistant = { ask(text: string, imagePath?: string, options?: { effort?: 'low' | 'medium' | 'high' }): Promise<string>; reset?(): void };
type Capture = (sourceId: string) => Promise<{ path: string; cleanup(): Promise<void> }>;
/** Validates a proposed build against the client's data and saves it there, for the map of `game`. */
type Builds = {
  catalogText(): Promise<string | null>;
  apply(plan: NonNullable<ChatMessage['build']>, part: BuildPart, game: GameInfo | null, flash?: FlashKey): Promise<string>;
  /** ARAM: Desordem augment names, sent once per conversation in that mode. */
  augmentText?(): Promise<string | null>;
};
/** Builds of champion select: statistics, Riot and the library of verified matchups. */
export type Suggestions = {
  forPick(pick: ChampSelectInfo, game: GameInfo | null): Promise<BuildSuggestion | null>;
  /** The numbers behind a build, for the assistant. */
  describe(suggestion: BuildSuggestion): string;
  withRunes(suggestion: BuildSuggestion, index: number): Promise<BuildSuggestion>;
  withCore(suggestion: BuildSuggestion, index: number): Promise<BuildSuggestion>;
  /** Saves the build the assistant verified for this lineup; returns its id in the library. */
  save(suggestion: BuildSuggestion, plan: BuildPlan, note: string | null): Promise<string | null>;
  recordOutcome(libraryId: string, win: boolean): Promise<void>;
  markUsed(libraryId: string): Promise<void>;
};
/** A finished match of mine: recorded in the statistics; its result, when the history has it. */
type Finished = (gameId: number) => Promise<{ win: boolean } | null>;
type Extras = { suggestions?: Suggestions; finished?: Finished };
const buildClients: ReadonlyArray<AppState['client']> = ['connected', 'queueing', 'ready-check', 'champ-select'];
/** Finds the League window to screenshot for the automatic champion-select request, if any. */
type FindCaptureWindow = () => Promise<string | null>;
/** Real stats of a finished match as text for the assistant, or null when unavailable. */
type PostGameText = (gameId: number) => Promise<string | null>;

export const reviewPrompt = 'Revise minha partida com esses dados: o que fiz bem, o que revisar (build, farm, lutas, mortes) e um foco para a próxima. Seja direto, em até 10 linhas.';
type AskOptions = { sourceId?: string; imageOptional?: boolean; shown?: ChatMessage; effort?: 'low' | 'medium' | 'high' };

/**
 * The automatic request sent when the lineup is locked. The statistics build is already imported, so
 * there is time for a quick web search; still short, since runes lock when the game loads.
 */
export const autoBuildPrompt = 'Todos os campeões desta seleção foram escolhidos. Pesquise rápido na web (uma ou duas fontes: comece pelo lolalytics e, se uma página não abrir, passe para op.gg, u.gg ou blitz.gg) a build atual do meu campeão neste modo e patch, confira com a build estatística do Parça, se vier, e ajuste aos aliados, aos inimigos e à imagem da seleção, se houver. Responda em até 8 linhas, diga as fontes e termine com o bloco leagueparca com runes, spells, skills e items.';
/** A champion swapped in after the check waits this long, so a quick series of swaps asks once. */
export const swapSettle = 4000;

const mapNames: Record<number, string> = { 11: "Summoner's Rift", 12: 'Howling Abyss', 30: 'Arena' };
const partNames: Record<BuildPart, string> = { runes: 'runas', spells: 'feitiços', items: 'itens' };
const importSetting: Record<BuildPart, keyof AppSettings> = { runes: 'importRunes', spells: 'importSpells', items: 'importItems' };
const sourceNames = { stats: 'estatística local', riot: 'Riot', library: 'biblioteca', luna: 'Parça', default: 'padrão' } as const;

/** "ARAM: Desordem (Howling Abyss)", or null when no lobby or game is known. */
export function gameModeText(game: GameInfo | null): string | null {
  const map = game?.mapId ? mapNames[game.mapId] ?? null : null;
  if (!game?.queueName) return map;
  return map ? `${game.queueName} (${map})` : game.queueName;
}

/** Client facts the assistant receives with each question, so "minha build" knows the champion. */
export function clientContext(state: AppState): string | null {
  const lines: string[] = [];
  if (state.patch) lines.push(`Patch do cliente: ${state.patch}`);
  const mode = state.client === 'offline' ? null : gameModeText(state.game);
  if (mode) lines.push(`Modo: ${mode}`);
  const pick = state.champSelect;
  if (state.client === 'champ-select' && pick) {
    lines.push('Fase: seleção de campeões');
    if (pick.champion) lines.push(`Meu campeão: ${pick.champion}`);
    if (pick.position) lines.push(`Minha posição: ${pick.position}`);
    if (pick.allies.length) lines.push(`Aliados: ${pick.allies.join(', ')}`);
    if (pick.enemies.length) lines.push(`Inimigos: ${pick.enemies.join(', ')}`);
  }
  return lines.length ? `[Contexto do cliente]\n${lines.join('\n')}` : null;
}

/** Parts of the assistant's build replace the suggestion's; the rest of the suggestion stays. */
export function mergePlans(base: BuildPlan, verified: BuildPlan): { plan: BuildPlan; changed: BuildPart[]; skills: boolean } {
  const plan: BuildPlan = { ...base };
  const changed: BuildPart[] = [];
  for (const part of ['runes', 'spells', 'items'] as const) {
    if (!verified[part]) continue;
    if (JSON.stringify(verified[part]) !== JSON.stringify(base[part])) changed.push(part);
    (plan as Record<string, unknown>)[part] = verified[part];
  }
  if (verified.skills) plan.skills = verified.skills;
  return { plan, changed, skills: Boolean(verified.skills) };
}

export class AppWorkflow {
  private state: AppState;
  private lastAssistant: Assistant | null = null;
  /** Conversation that already received the client's rune/item catalog. */
  private catalogSentTo: Assistant | null = null;
  /** Champion select (and champion) that already got its automatic build request. */
  private autoBuildSession: string | null = null;
  /** Conversation that already received the ARAM: Desordem augments. */
  private augmentsSentTo: Assistant | null = null;
  /** The last champion select: in a match the client no longer reports my champion. */
  private lastPick: ChampSelectInfo | null = null;
  /** Build of the current match: from champion select, then replaced by in-game answers (augments). */
  private gamePlan: BuildPlan | null = null;
  /** My state in the match, sent with questions asked during it. */
  private liveSummary: string | null = null;
  /** My champion as the running match reports it (there may have been no champion select, e.g. practice tool). */
  private liveChampion: string | null = null;
  /** Last finished match already sent for review, and its stats for questions on the end-of-game screen. */
  private reviewedGame: number | null = null;
  private postGameSummary: string | null = null;
  /** Champion select (session and champion) whose build was imported at lock-in, and whose lookup finished. */
  private instantKey: string | null = null;
  private instantDone: string | null = null;
  private suggestionRun = 0;
  /** Finished match whose result was already recorded. */
  private finishedGame: number | null = null;
  /** A champion swapped in after the check, waiting to settle; and the one that did. */
  private swapPending: string | null = null;
  private swapSettled: string | null = null;
  private swapTimer: NodeJS.Timeout | null = null;
  private readonly suggestions: Suggestions | null;
  private readonly finished: Finished | null;

  constructor(
    private readonly queue: Queue,
    private readonly assistant: () => Promise<Assistant>,
    private readonly capture: Capture,
    private readonly publish: (state: AppState) => void,
    private readonly builds: Builds | null = null,
    private readonly findCaptureWindow: FindCaptureWindow | null = null,
    private readonly postGame: PostGameText | null = null,
    extras: Extras = {},
  ) {
    this.suggestions = extras.suggestions ?? null;
    this.finished = extras.finished ?? null;
    this.state = { ...initialState(), ...queue.snapshot() };
    queue.onChange(snapshot => this.setState({ ...this.state, ...snapshot }));
  }

  getState(): AppState {
    return structuredClone(this.state);
  }

  /** The state without a copy, for frequent reads that never change it. */
  peek(): Readonly<AppState> {
    return this.state;
  }

  setError(message: string): void { this.setState({ ...this.state, error: message }); }
  dismissError(): void {
    this.queue.clearError();
    this.setState({ ...this.state, error: null });
  }
  setPinned(pinned: boolean): void { this.setState({ ...this.state, pinned }); }
  setSettings(settings: AppSettings): void { this.setState({ ...this.state, settings: { ...settings } }); }
  setStats(stats: StatsStatus): void {
    if (JSON.stringify(stats) !== JSON.stringify(this.state.stats)) this.setState({ ...this.state, stats });
  }
  setLive(live: LiveView | null): void { this.setState({ ...this.state, live }); }
  setScouting(scouting: ScoutReport | null): void { this.setState({ ...this.state, scouting }); }

  setDetails(details: ClientDetails): void {
    const pick = details.champSelect;
    if (pick) {
      // A new champion select starts a new match: the last one's build no longer applies.
      if (pick.sessionKey !== this.lastPick?.sessionKey) {
        this.gamePlan = null;
        if (this.state.suggestion) this.state = { ...this.state, suggestion: null };
      }
      this.lastPick = pick;
    }
    this.setState({ ...this.state, ...details });
    this.maybeInstantBuild();
    this.maybeAutoBuild();
    this.maybeReview();
    this.maybeFinish();
  }

  /** Once per finished match: fetch its real stats and ask for a review (waits if a reply is running). */
  private maybeReview(): void {
    const gameId = this.state.game?.gameId;
    if (!this.postGame || !this.state.settings.autoReview || this.state.phase !== 'EndOfGame' || !gameId || gameId === this.reviewedGame) return;
    this.reviewedGame = gameId;
    const postGame = this.postGame;
    void (async () => {
      const summary = await postGame(gameId).catch(() => null);
      if (!summary) return;
      this.postGameSummary = summary;
      for (let waited = 0; this.state.busy && waited < 120; waited++) await new Promise(resolve => setTimeout(resolve, 500));
      if (this.state.busy) return;
      await this.ask(`${summary}\n\n${reviewPrompt}`, { shown: { role: 'notice', text: `${summary.split('\n')[0].replace('[Pós-jogo] ', 'Partida encerrada: ')} — pedindo a revisão ao Parça.` } }).catch(() => undefined);
    })();
  }

  /** Once per finished match: record it, and score the saved build used in it. */
  private maybeFinish(): void {
    const gameId = this.state.game?.gameId;
    if (this.state.phase !== 'EndOfGame' || !gameId || gameId === this.finishedGame) return;
    this.finishedGame = gameId;
    this.setState({ ...this.state, lastGameId: gameId });
    const suggestion = this.state.suggestion;
    const libraryId = suggestion?.libraryId && suggestion.key.startsWith(`${gameId}:`) ? suggestion.libraryId : null;
    const finished = this.finished;
    if (!finished) return;
    void (async () => {
      const result = await finished(gameId).catch(() => null);
      if (result && libraryId && this.suggestions) await this.suggestions.recordOutcome(libraryId, result.win).catch(() => undefined);
    })();
  }

  /** Build the in-game coach follows, if the assistant gave one for my champion. */
  currentGamePlan(): BuildPlan | null { return this.gamePlan; }
  /** My champion: in a match the game itself says; otherwise champion select. */
  myChampion(): string | null {
    if (this.state.client === 'in-game' && this.liveChampion) return this.liveChampion;
    return this.state.champSelect?.champion ?? this.lastPick?.champion ?? null;
  }
  /** The last champion select (in a match the client no longer has it). */
  lastChampSelect(): ChampSelectInfo | null { return this.lastPick; }

  setLiveSummary(summary: string | null): void { this.liveSummary = summary; }
  setLiveChampion(champion: string | null): void { this.liveChampion = champion; }
  setGameWindowMode(mode: AppState['gameWindowMode']): void {
    if (mode !== this.state.gameWindowMode) this.setState({ ...this.state, gameWindowMode: mode });
  }
  addLiveTip(tip: LiveTip): void { this.setState({ ...this.state, liveTips: [...this.state.liveTips, tip].slice(-12) }); }
  /** A new match: forget the previous one's tips. */
  clearLive(): void {
    this.liveSummary = null;
    this.liveChampion = null;
    this.setState({ ...this.state, liveTips: [], live: null });
  }

  /**
   * A short request during the match (overlay tips, augments): not shown in the chat, skipped while
   * the assistant is busy. A build for my champion in the reply becomes this match's build.
   */
  async askLive(prompt: string, sourceId?: string): Promise<string | null> {
    if (this.state.busy) return null;
    this.setState({ ...this.state, busy: true });
    try {
      const shot = sourceId ? await this.capture(sourceId).catch(() => null) : null;
      try {
        const assistant = await this.getAssistant();
        const { text, build } = extractBuildPlan(await assistant.ask(await this.prompt(prompt, assistant), shot?.path, { effort: 'low' }));
        if (build && this.isMine(build)) this.gamePlan = build;
        return text;
      } finally { await shot?.cleanup(); }
    } catch { return null; }
    finally { this.setState({ ...this.state, busy: false }); }
  }

  private isMine(build: BuildPlan): boolean {
    const mine = this.myChampion();
    return Boolean(mine) && ['champ-select', 'in-game'].includes(this.state.client) && normalize(mine!) === normalize(build.champion);
  }

  // ---------- champion select builds ----------

  /**
   * As soon as my champion is locked (or swapped in, in ARAM): the build from the statistics, Riot's
   * pages and the library, imported right away like Blitz does, without waiting for the assistant.
   */
  private maybeInstantBuild(): void {
    const pick = this.state.champSelect;
    if (!this.suggestions || !this.state.settings.instantBuild || this.state.client !== 'champ-select') return;
    if (!pick?.championId || !pick.champion || !pick.locked) return;
    const key = `${pick.sessionKey ?? 'pick'}:${pick.championId}`;
    if (key === this.instantKey) return;
    this.instantKey = key;
    const run = ++this.suggestionRun;
    const suggestions = this.suggestions;
    void (async () => {
      const suggestion = await suggestions.forPick(pick, this.state.game).catch(() => null);
      if (run === this.suggestionRun) this.instantDone = key;
      if (!suggestion || run !== this.suggestionRun || this.state.client !== 'champ-select') {
        this.maybeAutoBuild(); // The check no longer waits for numbers that will not come.
        return;
      }
      this.setState({ ...this.state, suggestion });
      this.gamePlan = suggestion.plan;
      if (suggestion.libraryId) void suggestions.markUsed(suggestion.libraryId);
      this.append({ role: 'notice', text: this.suggestionNotice(suggestion) });
      await this.importSuggestion(this.autoParts(), run);
      this.maybeAutoBuild();
    })();
  }

  private suggestionNotice(suggestion: BuildSuggestion): string {
    const parts = (['runes', 'spells', 'items', 'skills'] as const).filter(part => suggestion.sources[part]);
    const from = [...new Set(parts.map(part => sourceNames[suggestion.sources[part]!]))].join(' + ');
    const games = suggestion.samples.champion?.games ?? 0;
    return `Build de ${suggestion.champion} pronta (${from || 'sem dados'}${games ? `, ${games} partidas locais` : ''})${suggestion.note ? ` — ${suggestion.note}` : ''}.`;
  }

  /** Parts imported without a click, by the settings. */
  private autoParts(): BuildPart[] {
    return (['runes', 'spells', 'items'] as const).filter(part => this.state.settings[importSetting[part]]);
  }

  /** Imports parts of the suggestion, runes and spells first (they lock when the game loads). */
  private async importSuggestion(parts: BuildPart[], run = this.suggestionRun, explicit = false): Promise<void> {
    if (!this.builds) return;
    for (const part of (['runes', 'spells', 'items'] as const).filter(item => parts.includes(item))) {
      const suggestion = this.state.suggestion;
      if (!suggestion?.plan[part] || run !== this.suggestionRun || this.state.client !== 'champ-select') return;
      if (suggestion.applied[part] && !explicit) continue;
      if (part === 'items' && this.state.game?.mapId === 30) continue;
      try {
        const text = await this.builds.apply(suggestion.plan, part, this.state.game, this.state.settings.flashKey);
        if (run !== this.suggestionRun || this.state.suggestion?.key !== suggestion.key) return;
        this.setState({ ...this.state, suggestion: { ...this.state.suggestion, applied: { ...this.state.suggestion.applied, [part]: true } } });
        this.append({ role: 'notice', text });
      } catch (error) {
        this.append({ role: 'error', text: `${partNames[part]}: ${this.message(error)}` });
        if (explicit) throw error;
      }
    }
  }

  /** The user's click on a part of the suggestion. */
  async applySuggestion(part: unknown): Promise<void> {
    if (part !== 'runes' && part !== 'items' && part !== 'spells') throw new Error('Parte da build inválida.');
    if (!this.state.suggestion?.plan[part]) throw new Error('Não há build desta parte para importar.');
    if (this.state.client !== 'champ-select') throw new Error('Importe a build durante a seleção de campeões.');
    await this.clientAction(() => this.importSuggestion([part], this.suggestionRun, true));
  }

  /** Another rune page or core path of the suggestion; imported right away in champion select. */
  async chooseSuggestion(choice: unknown): Promise<void> {
    const suggestion = this.state.suggestion;
    if (!this.suggestions || !suggestion) throw new Error('Não há build de seleção para trocar.');
    const raw = (typeof choice === 'object' && choice !== null ? choice : {}) as { runes?: unknown; core?: unknown };
    let next: BuildSuggestion;
    let part: BuildPart;
    if (Number.isSafeInteger(raw.runes)) { next = await this.suggestions.withRunes(suggestion, raw.runes as number); part = 'runes'; }
    else if (Number.isSafeInteger(raw.core)) { next = await this.suggestions.withCore(suggestion, raw.core as number); part = 'items'; }
    else throw new Error('Escolha inválida.');
    this.setState({ ...this.state, suggestion: next });
    this.gamePlan = next.plan;
    if (this.state.client === 'champ-select') await this.clientAction(() => this.importSuggestion([part], this.suggestionRun, true));
  }

  /** Asks the assistant now to check the build against this lineup. */
  async verifySuggestion(): Promise<void> {
    const suggestion = this.state.suggestion;
    if (!suggestion) throw new Error('Não há build de seleção para conferir.');
    await this.ask(this.verifyPrompt(suggestion), { shown: { role: 'notice', text: `Pedindo ao Parça para conferir a build de ${suggestion.champion} contra esta escalação.` }, effort: 'low' });
  }

  private verifyPrompt(suggestion: BuildSuggestion | null): string {
    return suggestion && this.suggestions ? `${autoBuildPrompt}\n\n${this.suggestions.describe(suggestion)}` : autoBuildPrompt;
  }

  /** Once per champion select (and per champion, after swaps), when every pick is locked, ask for this game's build. */
  private maybeAutoBuild(): void {
    const pick = this.state.champSelect;
    if (!this.state.settings.autoBuildInChampSelect || this.state.client !== 'champ-select') return;
    if (!pick?.complete || !pick.champion || !pick.sessionKey) return;
    const key = `${pick.sessionKey}:${pick.champion}`;
    if (key === this.autoBuildSession) return;
    if (this.state.busy) return; // Retried on the next poll once the current answer arrives.
    const suggestion = this.state.suggestion;
    // This champion's statistics build is on its way: the check goes with its numbers.
    const instant = `${pick.sessionKey}:${pick.championId}`;
    if (this.suggestions && this.state.settings.instantBuild && pick.locked && this.instantKey === instant && this.instantDone !== instant) return;
    const swapped = this.autoBuildSession?.startsWith(`${pick.sessionKey}:`) ?? false;
    if (swapped && this.swapSettled !== key) {
      // A swap after the check: ask once the champion stays for a moment.
      if (this.swapPending !== key) {
        this.swapPending = key;
        if (this.swapTimer) clearTimeout(this.swapTimer);
        this.swapTimer = setTimeout(() => { this.swapTimer = null; this.swapSettled = this.swapPending; this.maybeAutoBuild(); }, swapSettle);
      }
      return;
    }
    this.autoBuildSession = key;
    if (suggestion && this.state.settings.reuseVerifiedBuilds && suggestion.verified && suggestion.championId === pick.championId) {
      this.append({ role: 'notice', text: `Build de ${suggestion.champion} já verificada pelo Parça para um confronto parecido: mantida sem nova consulta.` });
      return;
    }
    const against = pick.enemies.length ? ` contra ${pick.enemies.join(', ')}` : '';
    const shown: ChatMessage = { role: 'notice', text: `Seleção completa: pedindo runas e build de ${pick.champion}${pick.position ? ` (${pick.position})` : ''}${against}.` };
    void (async () => {
      let sourceId: string | undefined;
      try { sourceId = (await this.findCaptureWindow?.()) ?? undefined; }
      catch { sourceId = undefined; }
      // Low reasoning effort answers in ~4s instead of ~20s: runes must be set before the game loads.
      await this.ask(this.verifyPrompt(suggestion), { sourceId, imageOptional: true, shown, effort: 'low' }).catch(() => undefined);
    })();
  }

  /** The assistant's build for my champion in champion select: it replaces the suggestion and goes to the library. */
  private async adoptVerified(build: BuildPlan, reply: string): Promise<void> {
    const suggestion = this.state.suggestion;
    if (!suggestion || !this.suggestions) return;
    const { plan, changed } = mergePlans(suggestion.plan, build);
    const sources = { ...suggestion.sources };
    for (const part of ['runes', 'spells', 'items', 'skills'] as const) if (build[part]) sources[part] = 'luna';
    const applied = { ...suggestion.applied };
    for (const part of changed) applied[part] = false;
    const next: BuildSuggestion = { ...suggestion, plan, sources, applied, verified: true };
    this.setState({ ...this.state, suggestion: next });
    this.gamePlan = plan;
    const note = reply.replace(/\s+/g, ' ').trim().slice(0, 400) || null;
    const libraryId = await this.suggestions.save(next, plan, note).catch(() => null);
    if (libraryId && this.state.suggestion?.key === next.key) this.setState({ ...this.state, suggestion: { ...this.state.suggestion, libraryId } });
    // Parts already imported and unchanged are skipped.
    await this.importSuggestion(this.autoParts());
  }

  // ---------- queue ----------

  async startQueue(queueId: number): Promise<void> {
    if (!Number.isSafeInteger(queueId) || queueId <= 0) throw new Error('Selecione uma fila válida.');
    await this.clientAction(() => this.queue.startQueue(queueId));
  }

  cancelSearch(): Promise<void> { return this.clientAction(() => this.queue.cancelSearch()); }
  leaveLobby(): Promise<void> { return this.clientAction(() => this.queue.leaveLobby()); }

  respondReadyCheck(accept: unknown): Promise<void> {
    if (typeof accept !== 'boolean') return Promise.reject(new Error('Resposta inválida para a partida.'));
    return this.clientAction(() => this.queue.respondReadyCheck(accept));
  }

  setAutoaccept(enabled: boolean): void {
    if (typeof enabled !== 'boolean') throw new Error('Valor inválido para Autoaccept.');
    this.queue.setAutoaccept(enabled);
  }

  // ---------- chat ----------

  sendMessage(text: unknown): Promise<void> { return this.ask(text); }

  async analyzeScreen(text: unknown, sourceId: unknown): Promise<void> {
    this.assertCaptureAllowed();
    if (typeof sourceId !== 'string' || !sourceId) throw new Error('Selecione uma janela válida.');
    await this.ask(text, { sourceId });
  }

  resetConversation(): void {
    if (this.state.busy) throw new Error('Aguarde a resposta atual.');
    this.lastAssistant?.reset?.();
    this.catalogSentTo = null;
    this.augmentsSentTo = null;
    this.setState({ ...this.state, messages: [] });
  }

  /** Applies the runes or items of an assistant reply: on the user's click, or automatically for their pick. */
  async applyBuild(messageIndex: unknown, part: unknown): Promise<void> {
    const plan = Number.isSafeInteger(messageIndex) ? this.state.messages[messageIndex as number]?.build : undefined;
    if (!plan && (part === 'runes' || part === 'items' || part === 'spells')) throw new Error('Esta mensagem não tem uma build para aplicar.');
    return this.applyPlan(plan, part);
  }

  /** Applies a part of any build (a saved one, a message's) to the client. */
  async applyPlan(plan: BuildPlan | undefined, part: unknown): Promise<void> {
    if (!this.builds) throw new Error('Aplicar builds não está disponível.');
    if (part !== 'runes' && part !== 'items' && part !== 'spells') throw new Error('Parte da build inválida.');
    if (!plan) throw new Error('Esta mensagem não tem uma build para aplicar.');
    if (this.state.client === 'in-game') throw new Error('Não dá para mudar runas ou itens durante a partida.');
    if (!buildClients.includes(this.state.client)) throw new Error('Abra o cliente do League para aplicar a build.');
    if (part === 'spells' && this.state.client !== 'champ-select') throw new Error('Feitiços só podem ser trocados na seleção de campeões.');
    const builds = this.builds;
    await this.clientAction(async () => {
      try { this.append({ role: 'notice', text: await builds.apply(plan, part, this.state.game, this.state.settings.flashKey) }); }
      catch (error) { this.append({ role: 'error', text: this.message(error) }); throw error; }
    });
  }

  private async clientAction(action: () => Promise<void>): Promise<void> {
    if (this.state.clientBusy) throw new Error('Aguarde a ação atual.');
    this.setState({ ...this.state, clientBusy: true, error: null });
    try { await action(); }
    catch (error) { this.setError(this.message(error)); throw error; }
    finally { this.setState({ ...this.state, clientBusy: false }); }
  }

  private async ask(value: unknown, options: AskOptions = {}): Promise<void> {
    if (typeof value !== 'string' || !value.trim() || value.length > 4000) throw new Error('Escreva uma mensagem de até 4000 caracteres.');
    if (this.state.busy) throw new Error('Aguarde a resposta atual.');
    const text = value.trim();
    const { sourceId, imageOptional = false } = options;
    this.setState({ ...this.state, busy: true, error: null, messages: [...this.state.messages, options.shown ?? { role: 'user', text }] });
    try {
      let response: string;
      const shot = sourceId === undefined ? null : await this.capture(sourceId).catch(error => {
        if (imageOptional) return null; // The lineup data is enough; the screenshot only adds detail.
        throw error;
      });
      try {
        if (shot) this.assertCaptureAllowed();
        const assistant = await this.getAssistant();
        if (shot) this.assertCaptureAllowed();
        response = await assistant.ask(await this.prompt(text, assistant), shot?.path, options.effort ? { effort: options.effort } : undefined);
      }
      finally { await shot?.cleanup(); }
      const { text: shown, build } = extractBuildPlan(response);
      this.append(build ? { role: 'assistant', text: shown, build } : { role: 'assistant', text: shown });
      if (build && this.isMine(build)) this.gamePlan = build;
      const suggestion = this.state.suggestion;
      if (build && this.suggestions && suggestion && this.state.client === 'champ-select' && normalize(suggestion.champion) === normalize(build.champion)) void this.adoptVerified(build, shown);
      else if (build && this.shouldAutoApply(build)) void this.autoApply(this.state.messages.length - 1);
    } catch (error) {
      const message = this.message(error);
      this.append({ role: 'error', text: message });
    } finally { this.setState({ ...this.state, busy: false }); }
  }

  /**
   * Question plus client context. The first question of a conversation also carries the rune/item catalog,
   * and in ARAM: Desordem the augment names; during a match, my live state goes along.
   */
  private async prompt(text: string, assistant: Assistant): Promise<string> {
    const parts: string[] = [];
    if (this.builds && this.catalogSentTo !== assistant && buildClients.includes(this.state.client)) {
      const catalog = await this.builds.catalogText();
      if (catalog) { parts.push(catalog); this.catalogSentTo = assistant; }
    }
    if (this.builds?.augmentText && this.augmentsSentTo !== assistant && this.state.game?.gameMode === 'KIWI') {
      const augments = await this.builds.augmentText();
      if (augments) { parts.push(augments); this.augmentsSentTo = assistant; }
    }
    const context = clientContext(this.state);
    if (context) parts.push(context);
    if (this.state.client === 'in-game' && this.liveSummary) parts.push(this.liveSummary);
    // On the end-of-game screen, "como fui?" gets the real stats of the match.
    if (this.state.phase === 'EndOfGame' && this.postGameSummary && !text.includes('[Pós-jogo]')) parts.push(this.postGameSummary);
    parts.push(text);
    return parts.join('\n\n');
  }

  /** Only a build for the champion I locked, during champion select: another champion's build never changes my page. */
  private shouldAutoApply(build: BuildPlan): boolean {
    const mine = this.state.champSelect?.champion;
    return Boolean(this.builds && this.autoParts().length && this.state.client === 'champ-select' && mine && normalize(mine) === normalize(build.champion));
  }

  /** Runes and spells first: they lock when the game loads. */
  private async autoApply(index: number): Promise<void> {
    const build = this.state.messages[index]?.build;
    if (!build) return;
    for (const part of this.autoParts()) {
      if (!build[part]) continue;
      await this.applyBuild(index, part).catch(() => undefined); // Failures are shown as chat messages.
    }
  }

  private async getAssistant(): Promise<Assistant> {
    this.lastAssistant = await this.assistant();
    return this.lastAssistant;
  }

  private append(message: ChatMessage): void { this.setState({ ...this.state, messages: [...this.state.messages, message] }); }
  private assertCaptureAllowed(): void {
    if (this.state.client === 'in-game') throw new Error('A análise de tela fica indisponível durante a partida.');
    if (!['connected', 'queueing', 'ready-check', 'champ-select'].includes(this.state.client)) throw new Error('A análise de tela exige o cliente conectado.');
  }
  private message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
  private setState(state: AppState): void { this.state = state; this.publish(this.getState()); }
}
