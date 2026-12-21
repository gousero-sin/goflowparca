import type { AppSettings, BuildPlan, LiveTip, LiveView, ScoutReport } from '../../shared/contracts';
import { formatClock } from '../../shared/format';
import { normalize } from '../lcu/build-importer';
import { LiveCoach, nextItem, nextSkill, remainingCost, waysToGold, type ItemBook, type LivePlan } from './live-coach';
import type { LiveGame, LivePlayer } from './live-game';
import { liveView, type Benchmarks } from './live-view';

type Deps = {
  settings(): AppSettings;
  /** Build of this match: champion select's, or one loaded by `loadBuild`. */
  gamePlan(): BuildPlan | null;
  /** The match started without a build: load OP.GG's for my champion; false when there is none. */
  loadBuild?(champion: string): Promise<boolean>;
  livePlan(plan: BuildPlan): Promise<LivePlan>;
  /** Short assistant request with my live state; null when it is busy or fails. */
  askLive(prompt: string, sourceId?: string): Promise<string | null>;
  findGameWindow(): Promise<string | null>;
  showTip(tip: LiveTip): void;
  setSummary(summary: string | null): void;
  /** My champion in this match, from the game itself (champion select may not have happened). */
  setChampion(champion: string | null): void;
  /** "ARAM: Desordem", when the client knows the queue. */
  modeName(): string | null;
  /** Local diagnostics (live.log). */
  log(line: string): void;
  /** Item prices, for item values without a build. */
  itemBook?(): Promise<ItemBook | null>;
  /** Local averages of my champion in this mode, once per match. */
  benchmarks?(champion: string, mode: string): Promise<Benchmarks>;
  /** The match page's view of each snapshot. */
  setView?(view: LiveView | null): void;
  /** Players of this match, when the scouting is ready. */
  scouting?(): ScoutReport | null;
  /** Champion names by id, for the scouting tip. */
  championName?(id: number | null): string | null;
  /** The augment cards are read off the screen as they appear: no guessing the moment for the assistant. */
  readsAugments?(): boolean;
};

/** Game seconds between two assistant tips after deaths. */
export const aiTipCooldown = 120;
/** Game seconds between two attempts to get a build when the match started without one. */
const buildRetry = 60;

export const deathPrompt = (killer: string | null) =>
  `[Partida ao vivo] Acabei de morrer${killer ? ` para ${killer}` : ''}. Em até 2 frases curtas, sem markdown: o que eu faço agora — compras, farm ou lutas?`;
export const augmentPrompt = '[Escolha de aprimoramento] A imagem é a tela do meu jogo agora. Se houver aprimoramentos oferecidos, diga em até 2 frases qual combina com a minha build e por quê.';
export const screenPrompt = '[Olhe minha tela] A imagem é a tela do meu jogo agora. Me dê uma dica útil para este momento (aprimoramentos, se houver). Até 2 frases, sem markdown.';

const kda = (player: LivePlayer) => `${player.kills}/${player.deaths}/${player.assists}`;
const itemNames = (player: LivePlayer) => player.items.map(item => item.name).filter(Boolean).join(', ');
const thousands = (value: number) => (Math.abs(value) >= 1000 ? `${(value / 1000).toFixed(1).replace('.', ',')} mil` : String(value));

/** Compact state of the match for the assistant: mine, the next item, allies and what enemies built. */
export function liveSummary(game: LiveGame, plan: LivePlan | null, mode: string | null, view: LiveView | null = null): string {
  const me = game.me;
  const owned = me.items.map(item => item.id);
  const next = plan ? nextItem(plan, owned) : null;
  const lines = [
    `[Partida ao vivo — ${formatClock(game.time)}${mode ? ` · ${mode}` : ''}]`,
    `Eu: ${me.champion} nível ${me.level} · ${kda(me)} · ${me.cs} CS · ${me.gold} de ouro${me.items.length ? ` · itens: ${itemNames(me)}` : ''}`,
  ];
  const cs = view?.benchmarks.find(line => line.key === 'cs');
  if (cs?.average !== null && cs?.average !== undefined) lines.push(`Média local de CS de ${me.champion} neste minuto: ${cs.average}`);
  if (next && plan) lines.push(`Próximo item da build: ${next.name} (faltam ${Math.max(0, remainingCost(next.id, owned, plan.book) - me.gold)} de ouro)`);
  if (game.allies.length) lines.push(`Aliados: ${game.allies.map(player => `${player.champion} ${kda(player)}`).join(' · ')}`);
  if (game.enemies.length) lines.push(`Inimigos: ${game.enemies.map(player => `${player.champion} ${kda(player)}${player.items.length ? ` (${itemNames(player)})` : ''}`).join(' · ')}`);
  if (view) lines.push(`Valor em itens: meu time ${thousands(view.itemDiff.team)} × ${thousands(view.itemDiff.enemy)} do time inimigo`);
  return lines.join('\n');
}

/** The Ctrl+Alt+P panel: where I stand right now, straight from the live data (no assistant, instant). */
export function statusText(game: LiveGame, plan: LivePlan | null, lastTip: string | null, buildPending: boolean, view: LiveView | null = null): string {
  const me = game.me;
  const lines = [`${me.champion} nível ${me.level} · ${kda(me)} · ${me.cs} CS · ${me.gold} de ouro`];
  const cs = view?.benchmarks.find(line => line.key === 'cs');
  if (cs && cs.average !== null) lines.push(`CS: ${cs.value} × média ${cs.average}${cs.mine !== null ? ` · sua média ${cs.mine}` : ''}.`);
  const owned = me.items.map(item => item.id);
  const next = plan ? nextItem(plan, owned) : null;
  if (plan && next) {
    const missing = remainingCost(next.id, owned, plan.book) - me.gold;
    lines.push(missing <= 0 ? `Dá pra fechar ${next.name} (sobram ${-missing} de ouro).` : `Próximo: ${next.name} — faltam ${missing} de ouro (${waysToGold(missing, game.time, game.map)}).`);
  } else if (plan) lines.push('Build da partida completa.');
  else lines.push(buildPending ? 'Buscando a build desta partida no OP.GG…' : 'Sem build desta partida: o OP.GG não respondeu.');
  const unspent = me.level - (me.abilities.Q + me.abilities.W + me.abilities.E + me.abilities.R);
  const skill = unspent > 0 ? nextSkill(me.level, me.abilities, plan?.skills ?? null) : null;
  if (skill) lines.push(`Suba ${skill}${skill === 'R' ? ' (ultimate)' : ''}.`);
  if (view) {
    const diff = view.itemDiff.theirs !== null && view.itemDiff.opponent ? view.itemDiff.mine - view.itemDiff.theirs : view.itemDiff.team - view.itemDiff.enemy;
    const against = view.itemDiff.theirs !== null && view.itemDiff.opponent ? `vs ${view.itemDiff.opponent}` : 'do time vs inimigos';
    lines.push(`Itens: ${diff >= 0 ? '+' : ''}${thousands(diff)} ${against}.`);
    const timers = view.timers.slice(0, 3).map(timer => `${timer.label} ${formatClock(timer.at)}`);
    if (timers.length) lines.push(`Timers: ${timers.join(' · ')}.`);
  }
  if (lastTip) lines.push(`Última dica: ${lastTip}`);
  return lines.join('\n');
}

/** Assistant text as one short overlay line: no markdown, bounded. */
export function tipText(reply: string): string {
  const plain = reply.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>|]/g, '').replace(/^\s*[-•\d.)]+\s+/gm, '').replace(/\s+/g, ' ').trim();
  return plain.length > 240 ? `${plain.slice(0, 237).trimEnd()}…` : plain;
}

/** The scouting tip at the start: the enemy in the best form with their champion, and my team's. */
export function scoutingText(report: ScoutReport, name: (id: number | null) => string | null): string | null {
  const rate = (player: ScoutReport['players'][number]) => (player.champion && player.champion.games >= 3 ? player.champion.wins / player.champion.games : null);
  const enemies = report.players.filter(player => player.team === 'enemy' && rate(player) !== null).sort((a, b) => rate(b)! - rate(a)!);
  const parts: string[] = [];
  const top = enemies[0];
  if (top && rate(top)! >= 0.55) parts.push(`${name(top.championId) ?? 'Um inimigo'} vem forte: ${top.champion!.wins}V ${top.champion!.games - top.champion!.wins}D com o campeão`);
  const mains = report.players.filter(player => player.team === 'enemy' && player.champion && player.champion.games >= 10).map(player => name(player.championId)).filter(Boolean);
  if (mains.length && !parts.length) parts.push(`Mono${mains.length > 1 ? 's' : ''} no time inimigo: ${mains.join(', ')}`);
  return parts.length ? `${parts.join('. ')}.` : null;
}

/** One match: feeds the coach, shows its tips and asks the assistant at the right moments. */
export class LiveSession {
  private coach = new LiveCoach();
  private resolved: { source: BuildPlan; plan: LivePlan | null } | null = null;
  private announced: BuildPlan | null = null;
  private lastGame: LiveGame | null = null;
  private lastView: LiveView | null = null;
  private lastAiTip = -Infinity;
  private lastAiText: string | null = null;
  private buildAskedAt = -Infinity;
  private buildPending = false;
  private lastTime = -1;
  private counter = 0;
  private updating = false;
  private book: ItemBook | null = null;
  private benchmarks: { champion: string; value: Benchmarks } | null = null;
  private scouted = false;

  constructor(private readonly deps: Deps) {}

  /** A new match, or none: start over. */
  reset(): void {
    this.coach = new LiveCoach();
    this.resolved = null;
    this.announced = null;
    this.lastGame = null;
    this.lastView = null;
    this.lastAiTip = -Infinity;
    this.lastAiText = null;
    this.buildAskedAt = -Infinity;
    this.buildPending = false;
    this.lastTime = -1;
    this.benchmarks = null;
    this.scouted = false;
    this.deps.setSummary(null);
    this.deps.setChampion(null);
    this.deps.setView?.(null);
  }

  async update(game: LiveGame): Promise<void> {
    if (this.updating) return; // The next poll brings a newer snapshot anyway.
    this.updating = true;
    try {
      if (game.time + 5 < this.lastTime) { this.deps.log('partida reiniciada'); this.reset(); } // Practice tool restart or a new match.
      if (this.lastTime < 0) this.deps.log(`partida: ${game.me.champion} · ${game.mode} · mapa ${game.map} · ${formatClock(game.time)}`);
      this.lastTime = game.time;
      this.lastGame = game;
      this.deps.setChampion(game.me.champion);
      const settings = this.deps.settings();
      const plan = await this.plan(game);
      this.announce(plan, game);
      const view = await this.view(game, plan);
      this.deps.setSummary(liveSummary(game, plan, this.deps.modeName(), view));
      const result = this.coach.update(game, plan, { objectives: settings.overlayObjectives, benchmarks: settings.overlayBenchmarks ? view?.benchmarks ?? null : null });
      for (const tip of result.tips) this.deps.showTip(tip);
      this.scout(game, settings);
      if (!plan && this.deps.loadBuild && !this.buildPending && game.time >= 5 && game.time - this.buildAskedAt >= buildRetry) void this.loadBuild(game);
      if (result.death && settings.aiEnabled && settings.overlayAiTips && game.time - this.lastAiTip >= aiTipCooldown) {
        this.lastAiTip = game.time;
        void this.askTip(deathPrompt(result.death.killer), game.time, false);
      }
      // Without the screen reader, the assistant looks at the screen at the levels augments come.
      if (result.augment && settings.aiEnabled && settings.readAugments && !this.deps.readsAugments?.()) void this.askTip(augmentPrompt, game.time, true);
    } finally { this.updating = false; }
  }

  /** The running match's mode (KIWI is ARAM: Desordem) and clock; null and 0 before its first snapshot. */
  get mode(): string | null { return this.lastGame?.mode ?? null; }
  get clock(): number { return Math.max(0, this.lastTime); }

  /** Ctrl+Alt+P: the status panel, or null outside a match. */
  statusTip(): LiveTip | null {
    const game = this.lastGame;
    if (!game) return null;
    const plan = this.resolved && this.matches(this.resolved.source, game) ? this.resolved.plan : null;
    return { id: `status-${this.counter++}`, kind: 'status', title: 'Parça ao vivo', text: statusText(game, plan, this.lastAiText, this.buildPending, this.lastView), time: game.time };
  }

  /** Ctrl+Alt+O: the assistant looks at the game screen (augments picked, or anything else). */
  async lookAtScreen(): Promise<void> {
    if (!this.deps.settings().aiEnabled) { this.show('augment', 'Parça', 'A IA está desligada. Ligue em “Conectar o Parça”, na janela do app.', this.lastTime); return; }
    this.show('augment', 'Parça', 'Olhando sua tela…', this.lastTime);
    const answered = await this.askTip(screenPrompt, this.lastTime, true);
    if (!answered) this.show('augment', 'Parça', 'Não consegui agora: estou respondendo outra coisa ou a tela do jogo não está visível.', this.lastTime);
  }

  /** The view of this snapshot for the match page; item values need prices even without a build. */
  private async view(game: LiveGame, plan: LivePlan | null): Promise<LiveView | null> {
    this.book ??= plan?.book ?? (await this.deps.itemBook?.().catch(() => null)) ?? null;
    const book = plan?.book ?? this.book;
    if (!book) return null;
    if (this.deps.benchmarks && this.benchmarks?.champion !== game.me.champion) {
      this.benchmarks = { champion: game.me.champion, value: { all: null, mine: null } };
      const champion = game.me.champion;
      void this.deps.benchmarks(champion, game.mode).then(value => { if (this.benchmarks?.champion === champion) this.benchmarks.value = value; }).catch(() => undefined);
    }
    const view = liveView(game, plan, book, this.benchmarks?.value ?? { all: null, mine: null });
    this.lastView = view;
    this.deps.setView?.(view);
    return view;
  }

  /** Once per match, when the players' ranks and form are known. */
  private scout(game: LiveGame, settings: AppSettings): void {
    if (this.scouted || !settings.overlayScouting || settings.antiTilt || game.time > 240) return;
    const report = this.deps.scouting?.();
    if (!report) return;
    this.scouted = true;
    const text = scoutingText(report, this.deps.championName ?? (() => null));
    if (text) this.show('scouting', 'Scouting', text, game.time);
  }

  private async loadBuild(game: LiveGame): Promise<void> {
    this.buildAskedAt = game.time;
    this.buildPending = true;
    this.deps.log(`sem build para ${game.me.champion}: buscando a do OP.GG`);
    try {
      const loaded = await this.deps.loadBuild!(game.me.champion).catch(() => false);
      this.deps.log(loaded ? 'build do OP.GG carregada' : 'OP.GG sem build (sem resposta ou modo sem dados)');
    } finally { this.buildPending = false; }
  }

  private async askTip(prompt: string, time: number, withScreen: boolean): Promise<boolean> {
    let sourceId: string | undefined;
    if (withScreen) {
      // The augment cards animate in: give them a moment before the screenshot.
      await new Promise(resolve => setTimeout(resolve, 1200));
      sourceId = (await this.deps.findGameWindow().catch(() => null)) ?? undefined;
      this.deps.log(sourceId ? 'tela do jogo capturável' : 'janela do jogo não encontrada para captura');
    }
    const reply = await this.deps.askLive(prompt, sourceId);
    const text = reply ? tipText(reply) : '';
    this.deps.log(text ? `IA respondeu (${withScreen ? 'tela' : 'dica'})` : `IA sem resposta (${withScreen ? 'tela' : 'dica'})`);
    if (!text) return false;
    this.lastAiText = text;
    this.show(withScreen ? 'augment' : 'ai', withScreen ? 'Aprimoramento' : 'Parça', text, time);
    return true;
  }

  /** A build only counts for the champion actually being played (not the last match's). */
  private matches(source: BuildPlan, game: LiveGame): boolean {
    return normalize(source.champion) === normalize(game.me.champion);
  }

  private async plan(game: LiveGame): Promise<LivePlan | null> {
    const source = this.deps.gamePlan();
    if (!source || !this.matches(source, game)) return null;
    if (this.resolved?.source !== source) this.resolved = { source, plan: await this.deps.livePlan(source).catch(() => null) };
    return this.resolved.plan;
  }

  /** Once per build: say which one the overlay follows, so it is clear it is working. */
  private announce(plan: LivePlan | null, game: LiveGame): void {
    const source = this.resolved?.source ?? null;
    if (!plan || !source || source === this.announced) return;
    this.announced = source;
    const items = plan.path.slice(0, 4).map(item => item.name).join(' → ');
    const skills = plan.skills?.max.length ? ` · máx. ${['R', ...plan.skills.max].join(' › ')}` : '';
    this.deps.log(`build da partida: ${plan.path.length} itens${skills}`);
    if (items) this.show('item', 'Build da partida', `${items}${skills}`, game.time);
  }

  private show(kind: LiveTip['kind'], title: string, text: string, time: number): void {
    this.deps.showTip({ id: `${kind}-live-${this.counter++}`, kind, title, text, time: Math.max(0, time) });
  }
}
