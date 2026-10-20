import type { AppState, BasicSkill, BuildPart, BuildPlan, BuildRef, ClientState, GameIndex, RankEntry, Sample } from '../shared/contracts';
import { formatClock } from '../shared/format';
import { percent, winRate } from '../shared/stats-math';

const titles: Record<ClientState, string> = {
  offline: 'Cliente desconectado', connected: 'Pronto para jogar', queueing: 'Buscando partida',
  'ready-check': 'Partida encontrada!', 'champ-select': 'Seleção de campeões', 'in-game': 'Em partida',
};

/** Client states where runes, items and screenshots can go to the client. */
export const buildClients: ReadonlyArray<ClientState> = ['connected', 'queueing', 'ready-check', 'champ-select'];

export function dockTitle(state: AppState): string {
  return titles[state.client];
}

function queueName(state: AppState): string | null {
  return state.queues.find(queue => queue.id === state.selectedQueueId)?.name ?? null;
}

export function dockDetail(state: AppState): string {
  const mode = state.game?.queueName ?? null;
  switch (state.client) {
    case 'offline': return 'Abra o cliente do League para conectar.';
    case 'connected':
      if (state.phase === 'Lobby') return mode ? `Lobby de ${mode} — pronto para buscar.` : state.lobbyQueueId ? 'No lobby — pronto para buscar.' : 'Você está em um lobby.';
      if (state.phase === 'EndOfGame') return 'Partida encerrada — peça uma revisão ao Parça.';
      return 'Escolha um modo e inicie a fila.';
    case 'queueing': return queueName(state) ?? mode ?? 'Fila em andamento';
    case 'ready-check': return state.autoaccept ? 'Autoaccept ligado: aceitando para você.' : 'Aceite antes que o tempo acabe.';
    case 'champ-select': return mode ? `${mode} · planeje build e runas com o Parça.` : 'Planeje build e runas com o Parça.';
    case 'in-game': {
      const note = state.settings.overlayEnabled ? 'o Parça acompanha pelo overlay.' : 'overlay desligado.';
      return mode ? `${mode} · ${note}` : `Boa partida: ${note}`;
    }
  }
}

/** In a lobby of another queue, starting also switches the lobby: the button says so. */
export function startLabel(state: AppState, chosen: string): { text: string; title: string } {
  const switching = state.phase === 'Lobby' && state.lobbyQueueId !== null && chosen !== '' && chosen !== String(state.lobbyQueueId);
  return switching ? { text: 'Trocar e iniciar', title: 'Fecha o lobby atual e busca no modo escolhido.' } : { text: 'Iniciar fila', title: '' };
}

export function pickHint(state: AppState): string {
  const settings = state.settings;
  if (settings.instantBuild && !state.champSelect?.locked) return 'Trave o campeão: a build entra na hora, da estatística local, da Riot e da sua biblioteca.';
  if (!settings.autoBuildInChampSelect) return 'Use os atalhos do chat para pedir build, runas ou matchup deste campeão.';
  if (state.champSelect?.complete) return 'Escalação fechada: o Parça confere a build desta partida pesquisando as fontes.';
  return 'Quando todos escolherem, o Parça pesquisa as builds atuais e confere a sua contra esta escalação.';
}

export function readyCheckText(state: AppState): string {
  const response = state.readyCheck?.response ?? 'none';
  return response === 'accepted' ? 'Você aceitou. Aguardando os outros jogadores…' : response === 'declined' ? 'Você recusou a partida.' : '';
}

export function queueProgress(state: AppState): { elapsed: string; estimate: string | null; percent: number; overtime: boolean } {
  const elapsed = state.search?.timeInQueue ?? 0;
  const estimate = state.search?.estimatedTime ?? null;
  return {
    elapsed: formatDuration(elapsed),
    estimate: estimate ? formatDuration(estimate) : null,
    percent: estimate ? Math.min(100, (elapsed / estimate) * 100) : 0,
    overtime: estimate !== null && elapsed > estimate,
  };
}

/** Whether the "apply" buttons of a build work right now, and why not. */
export function buildApplyState(state: AppState): { enabled: boolean; reason: string } {
  if (buildClients.includes(state.client)) return state.clientBusy ? { enabled: false, reason: 'Aguarde a ação atual.' } : { enabled: true, reason: '' };
  return { enabled: false, reason: state.client === 'in-game' ? 'Indisponível durante a partida.' : 'Abra o cliente do League para aplicar.' };
}

/** What to expect from the overlay with the game's video mode. */
export function windowModeNote(mode: AppState['gameWindowMode']): string {
  switch (mode) {
    case 'fullscreen': return 'Seu jogo está em Tela cheia: nenhuma janela fica por cima dele sem fazer o jogo piscar, então o Parça fala as dicas em voz alta. Para vê-las na tela, mude o jogo para Sem bordas.';
    case 'borderless': return 'Seu jogo está em Sem bordas: os avisos aparecem por cima do jogo.';
    case 'windowed': return 'Seu jogo está em Janela: os avisos aparecem por cima do jogo.';
    default: return 'Em Sem bordas ou Janela os avisos aparecem por cima do jogo; em Tela cheia o Parça fala as dicas em voz alta.';
  }
}

/** One part of a build: spells can only change in champion select. */
export function partApplyState(state: AppState, part: BuildPart): { enabled: boolean; reason: string } {
  const apply = buildApplyState(state);
  if (part === 'spells' && apply.enabled && state.client !== 'champ-select') return { enabled: false, reason: 'Feitiços só mudam na seleção de campeões.' };
  return apply;
}

/** "R › Q › W › E · início Q, E, W" (R levels whenever it can). */
export function skillOrderText(skills: BuildPlan['skills']): string | null {
  if (!skills) return null;
  const parts: string[] = [];
  if (skills.max.length) parts.push(['R', ...skills.max].join(' › '));
  if (skills.start.length) parts.push(`início ${skills.start.join(', ')}`);
  return parts.length ? parts.join(' · ') : null;
}

/** Autoaccept is a saved preference: it can be switched any time. */
export function queueControls(state: AppState, chosenQueueId: number | null): { canChoose: boolean; canStart: boolean; canAutoaccept: boolean } {
  const canChoose = state.client === 'connected' && !state.clientBusy;
  return {
    canChoose,
    canStart: canChoose && chosenQueueId !== null && state.queues.some(queue => queue.id === chosenQueueId && queue.available),
    canAutoaccept: !state.clientBusy,
  };
}

export const formatDuration = formatClock;

export const championPlaceholder = '[campeão]';
export const enemyPlaceholder = '[inimigo]';
export const augmentPlaceholder = '[aprimoramento]';
export const placeholders = [championPlaceholder, enemyPlaceholder, augmentPlaceholder];

export type QuickPromptId = 'build' | 'runes' | 'skills' | 'matchup' | 'review' | 'augment' | 'live';
export const quickPrompts: Array<{ id: QuickPromptId; label: string }> = [
  { id: 'build', label: 'Build de itens' },
  { id: 'runes', label: 'Runas' },
  { id: 'skills', label: 'Habilidades' },
  { id: 'matchup', label: 'Matchup' },
  { id: 'review', label: 'Revisar pós-jogo' },
];

/** During a match the shortcuts are about the match; augments only exist in ARAM: Desordem. */
export function quickPromptsFor(state: AppState): Array<{ id: QuickPromptId; label: string }> {
  if (state.client !== 'in-game') return quickPrompts;
  return [
    ...(state.game?.gameMode === 'KIWI' ? [{ id: 'augment' as const, label: 'Peguei aprimoramento' }] : []),
    { id: 'live', label: 'O que faço agora?' },
  ];
}

/**
 * Text for a quick request. Uses the champion select context when there is one;
 * otherwise leaves a placeholder for the user to fill (`complete: false`).
 */
export function quickPromptText(id: QuickPromptId, state: AppState): { text: string; complete: boolean } {
  const pick = state.client === 'champ-select' ? state.champSelect : null;
  const champion = pick?.champion ?? championPlaceholder;
  const where = pick?.position ? ` jogando de ${pick.position}` : '';
  const against = pick?.enemies.length ? ` contra ${pick.enemies.join(', ')}` : '';
  let text: string;
  switch (id) {
    case 'build': text = `Monte a build de itens de ${champion}${where}${against}.`; break;
    case 'runes': text = `Quais runas usar de ${champion}${where}${against}?`; break;
    case 'skills': text = `Qual a ordem de habilidades e os combos principais de ${champion}?`; break;
    case 'matchup': text = `Como jogar de ${champion} contra ${pick?.enemies.length ? pick.enemies.join(', ') : enemyPlaceholder}? Fase de rotas, picos de poder e o que evitar.`; break;
    case 'review': text = 'Analise meu pós-jogo: o que fiz bem, o que revisar e um foco para a próxima partida.'; break;
    case 'augment': text = `Peguei o aprimoramento ${augmentPlaceholder}. Ajuste minha build para ele.`; break;
    case 'live': text = 'O que eu faço agora nesta partida?'; break;
  }
  return { text, complete: !placeholders.some(placeholder => text.includes(placeholder)) };
}

// ---------- numbers and labels (0.3) ----------

/** The performance scale of the win rate: turquoise above 56%, red below 44%. */
export function wrClass(rate: number | null): string {
  if (rate === null) return 'faint';
  if (rate >= 0.56) return 'wr-pos3';
  if (rate >= 0.53) return 'wr-pos2';
  if (rate >= 0.51) return 'wr-pos1';
  if (rate >= 0.49) return 'wr-neutral';
  if (rate >= 0.47) return 'wr-neg1';
  if (rate >= 0.44) return 'wr-neg2';
  return 'wr-neg3';
}

/** "54,3% · 312 jogos". */
export function sampleText(sample: Sample | null | undefined): string {
  if (!sample?.games) return 'sem dados';
  return `${percent(winRate(sample))} · ${sample.games.toLocaleString('pt-BR')} ${sample.games === 1 ? 'jogo' : 'jogos'}`;
}

/** 12345 → "12,3k". */
export function compact(value: number): string {
  if (Math.abs(value) < 1000) return String(Math.round(value));
  return `${(value / 1000).toFixed(1).replace('.', ',').replace(',0', '')}k`;
}

/** "há 3 h", "há 2 dias". */
export function timeAgo(at: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 60) return minutes <= 1 ? 'agora há pouco' : `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'ontem' : `há ${days} dias`;
}

export const tierNames: Record<string, string> = {
  IRON: 'Ferro', BRONZE: 'Bronze', SILVER: 'Prata', GOLD: 'Ouro', PLATINUM: 'Platina', EMERALD: 'Esmeralda',
  DIAMOND: 'Diamante', MASTER: 'Mestre', GRANDMASTER: 'Grão-Mestre', CHALLENGER: 'Desafiante',
};

/** "Ouro II · 40 PdL". */
export function rankText(rank: RankEntry | null | undefined): string {
  if (!rank) return 'Sem classificação';
  return `${tierNames[rank.tier] ?? rank.tier}${rank.division ? ` ${rank.division}` : ''} · ${rank.lp} PdL`;
}

export const roleLabels: Record<string, string> = { assassin: 'Assassino', fighter: 'Lutador', mage: 'Mago', marksman: 'Atirador', support: 'Suporte', tank: 'Tanque' };
export const rarityLabels: Record<string, string> = { kSilver: 'Prata', kGold: 'Ouro', kPrismatic: 'Prismático' };

export const kdaText = (kills: number, deaths: number, assists: number) => `${kills} / ${deaths} / ${assists}`;
export const kdaRatio = (kills: number, deaths: number, assists: number) => ((kills + assists) / Math.max(1, deaths)).toFixed(2).replace('.', ',');

/** The 18 levels of a skill order: the opening, R at 6/11/16, then the max order. */
export function skillSequence(skills: { start: BasicSkill[]; max: BasicSkill[] }): Array<BasicSkill | 'R' | null> {
  const ranks = { Q: 0, W: 0, E: 0, R: 0 };
  const order: Array<BasicSkill | 'R' | null> = [];
  for (let level = 1; level <= 18; level++) {
    const cap = (key: BasicSkill | 'R') => (key === 'R' ? (level >= 16 ? 3 : level >= 11 ? 2 : level >= 6 ? 1 : 0) : Math.min(5, Math.ceil(level / 2)));
    let pick: BasicSkill | 'R' | null = null;
    if (ranks.R < cap('R')) pick = 'R';
    else if (level <= skills.start.length && ranks[skills.start[level - 1]] < cap(skills.start[level - 1])) pick = skills.start[level - 1];
    else pick = ([...skills.max, 'Q', 'W', 'E'] as BasicSkill[]).find(key => ranks[key] < cap(key)) ?? null;
    if (pick) ranks[pick]++;
    order.push(pick);
  }
  return order;
}

const loose = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The id of a build entry: given by the build, or found by its name among the game's objects. */
export function refId(ref: BuildRef, table: Record<number, { name: string }>): number | null {
  if (ref.id && table[ref.id]) return ref.id;
  const wanted = loose(ref.name);
  const found = Object.entries(table).find(([, value]) => loose(value.name) === wanted);
  return found ? Number(found[0]) : ref.id ?? null;
}

/** Rune ids of a build and the trees they belong to, for drawing the page. */
export function runeIds(runes: NonNullable<BuildPlan['runes']>, index: GameIndex): { primaryStyleId: number | null; subStyleId: number | null; primary: number[]; secondary: number[]; shards: number[] } {
  const ids = (refs: BuildRef[]) => refs.map(ref => refId(ref, index.perks)).filter((value): value is number => value !== null);
  const primary = ids(runes.primary);
  const secondary = ids(runes.secondary);
  const styleOf = (perk: number | undefined, name: string | undefined) => {
    if (perk) for (const [id, style] of Object.entries(index.styles)) if (style.slots.some(slot => slot.includes(perk))) return Number(id);
    if (!name) return null;
    const found = Object.entries(index.styles).find(([, style]) => loose(style.name) === loose(name));
    return found ? Number(found[0]) : null;
  };
  return { primaryStyleId: styleOf(primary[0], runes.primaryTree), subStyleId: styleOf(secondary[0], runes.secondaryTree), primary, secondary, shards: ids(runes.shards) };
}
