import { describe, expect, it } from 'vitest';
import { parseRichText } from '../src/renderer/rich-text';
import {
  buildApplyState, compact, dockDetail, formatDuration, kdaRatio, kdaText, partApplyState, queueControls, queueProgress, quickPromptsFor, quickPromptText,
  rankText, refId, runeIds, sampleText, skillOrderText, skillSequence, startLabel, timeAgo, wrClass,
} from '../src/renderer/view-model';
import { initialState, type GameIndex } from '../src/shared/contracts';

const aram = { gameId: null, queueId: 2400, queueName: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' };

describe('parseRichText', () => {
  it('parses a build reply into headings, lists and bold text', () => {
    expect(parseRichText('## Core\n1. **Luden** — dano\n2. Sombras\n\nBotas: *Feiticeiro*')).toEqual([
      { type: 'heading', level: 2, content: [{ text: 'Core' }] },
      { type: 'list', ordered: true, items: [[{ text: 'Luden', bold: true }, { text: ' — dano' }], [{ text: 'Sombras' }]] },
      { type: 'paragraph', content: [{ text: 'Botas: ' }, { text: 'Feiticeiro', italic: true }] },
    ]);
  });

  it('parses tables with a header row', () => {
    expect(parseRichText('| Runa | Por quê |\n|---|---|\n| Eletrocutar | burst |')).toEqual([
      { type: 'table', header: [[{ text: 'Runa' }], [{ text: 'Por quê' }]], rows: [[[{ text: 'Eletrocutar' }], [{ text: 'burst' }]]] },
    ]);
  });

  it('shows links by their label only', () => {
    expect(parseRichText('Fonte: ([Mobalytics](https://mobalytics.gg/lol/ahri)).')).toEqual([
      { type: 'paragraph', content: [{ text: 'Fonte: (Mobalytics).' }] },
    ]);
  });

  it('parses a note quote', () => {
    expect(parseRichText('> Patch novo;\n> confira.')).toEqual([{ type: 'quote', content: [{ text: 'Patch novo; confira.' }] }]);
  });

  it('keeps markup characters as text inside code', () => {
    expect(parseRichText('```\n<b>x</b>\n```')).toEqual([{ type: 'code', text: '<b>x</b>' }]);
  });
});

describe('quickPromptText', () => {
  it('uses the champion select context when there is one', () => {
    const state = { ...initialState(), client: 'champ-select' as const, champSelect: { champion: 'Ahri', position: 'Meio', allies: [], enemies: ['Zed'], complete: false, sessionKey: null } };
    expect(quickPromptText('build', state)).toEqual({ text: 'Explique a build de itens de Ahri jogando de Meio contra Zed: o que cada item faz por mim e quando priorizar.', complete: true });
    expect(quickPromptText('matchup', state).complete).toBe(true);
  });

  it('leaves a placeholder without context', () => {
    expect(quickPromptText('runes', initialState())).toEqual({ text: 'Como aproveitar as runas de [campeão]?', complete: false });
  });
});

describe('view helpers', () => {
  it('formats queue time', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(125.8)).toBe('02:05');
  });

  it('names the mode of the lobby and of champion select', () => {
    const lobby = { ...initialState(), client: 'connected' as const, phase: 'Lobby', lobbyQueueId: 2400, game: aram };
    expect(dockDetail(lobby)).toBe('Lobby de ARAM: Desordem — pronto para buscar.');
    expect(dockDetail({ ...lobby, client: 'champ-select', phase: 'ChampSelect' })).toBe('ARAM: Desordem · planeje build e runas com o Parça.');
    expect(dockDetail({ ...lobby, game: null })).toBe('No lobby — pronto para buscar.');
  });

  it('says when starting also switches the lobby queue', () => {
    const lobby = { ...initialState(), client: 'connected' as const, phase: 'Lobby', lobbyQueueId: 2400 };
    expect(startLabel(lobby, '2400').text).toBe('Iniciar fila');
    expect(startLabel(lobby, '420').text).toBe('Trocar e iniciar');
    expect(startLabel({ ...lobby, phase: 'None', lobbyQueueId: null }, '420').text).toBe('Iniciar fila');
  });

  it('shows queue progress and overtime', () => {
    const search = (timeInQueue: number, estimatedTime: number | null) => ({ ...initialState(), search: { timeInQueue, estimatedTime } });
    expect(queueProgress(search(60, 120))).toEqual({ elapsed: '01:00', estimate: '02:00', percent: 50, overtime: false });
    expect(queueProgress(search(150, 120))).toMatchObject({ percent: 100, overtime: true });
    expect(queueProgress(search(30, null))).toMatchObject({ estimate: null, percent: 0, overtime: false });
  });

  it('explains why a build cannot be applied', () => {
    expect(buildApplyState({ ...initialState(), client: 'champ-select' })).toEqual({ enabled: true, reason: '' });
    expect(buildApplyState({ ...initialState(), client: 'champ-select', clientBusy: true }).enabled).toBe(false);
    expect(buildApplyState({ ...initialState(), client: 'in-game' }).reason).toBe('Indisponível durante a partida.');
    expect(buildApplyState(initialState()).reason).toBe('Abra o cliente do League para aplicar.');
  });

  it('offers match shortcuts in game, augments only in ARAM: Desordem', () => {
    const inGame = { ...initialState(), client: 'in-game' as const, game: aram };
    expect(quickPromptsFor(inGame).map(prompt => prompt.id)).toEqual(['augment', 'live']);
    expect(quickPromptsFor({ ...inGame, game: { ...aram, gameMode: 'CLASSIC' } }).map(prompt => prompt.id)).toEqual(['live']);
    expect(quickPromptsFor(initialState())).toHaveLength(5);
    expect(quickPromptText('augment', inGame)).toEqual({ text: 'Peguei o aprimoramento [aprimoramento]. Como aproveitar ele?', complete: false });
  });

  it('shows the skill order and applies spells only in champion select', () => {
    expect(skillOrderText({ start: ['Q', 'E', 'W'], max: ['Q', 'W', 'E'] })).toBe('R › Q › W › E · início Q, E, W');
    expect(skillOrderText(undefined)).toBeNull();
    expect(partApplyState({ ...initialState(), client: 'connected' }, 'spells')).toEqual({ enabled: false, reason: 'Feitiços só mudam na seleção de campeões.' });
    expect(partApplyState({ ...initialState(), client: 'champ-select' }, 'spells').enabled).toBe(true);
  });

  it('does not lock queue controls while the chat is busy', () => {
    const state = { ...initialState(), client: 'connected' as const, busy: true, queues: [{ id: 420, name: 'Solo/Duo', available: true }] };
    expect(queueControls(state, 420).canStart).toBe(true);
    expect(queueControls({ ...state, clientBusy: true }, 420).canStart).toBe(false);
  });
});

describe('numbers and labels', () => {
  it('colors win rates on the performance scale', () => {
    expect(wrClass(null)).toBe('faint');
    expect(wrClass(0.56)).toBe('wr-pos3');
    expect(wrClass(0.5)).toBe('wr-neutral');
    expect(wrClass(0.44)).toBe('wr-neg2');
    expect(wrClass(0.4)).toBe('wr-neg3');
  });

  it('writes samples, big numbers and KDA the Brazilian way', () => {
    expect(sampleText(null)).toBe('sem dados');
    expect(sampleText({ games: 1, wins: 1 })).toBe('100,0% · 1 jogo');
    expect(sampleText({ games: 2140, wins: 1100 })).toBe('51,4% · 2.140 jogos');
    expect(compact(950)).toBe('950');
    expect(compact(12_345)).toBe('12,3k');
    expect(compact(10_000)).toBe('10k');
    expect(kdaText(11, 4, 19)).toBe('11 / 4 / 19');
    expect(kdaRatio(11, 4, 19)).toBe('7,50');
    expect(kdaRatio(3, 0, 2)).toBe('5,00');
  });

  it('says how long ago a game was', () => {
    const now = Date.UTC(2026, 9, 19, 12);
    const ago = (minutes: number) => timeAgo(now - minutes * 60_000, now);
    expect(ago(0.5)).toBe('agora há pouco');
    expect(ago(5)).toBe('há 5 min');
    expect(ago(180)).toBe('há 3 h');
    expect(ago(30 * 60)).toBe('ontem');
    expect(ago(3 * 24 * 60)).toBe('há 3 dias');
  });

  it('names ranks in Portuguese', () => {
    expect(rankText(null)).toBe('Sem classificação');
    expect(rankText({ queue: 'solo', tier: 'GOLD', division: 'II', lp: 40, wins: 10, losses: 8 })).toBe('Ouro II · 40 PdL');
    expect(rankText({ queue: 'flex', tier: 'MASTER', division: null, lp: 120, wins: 50, losses: 40 })).toBe('Mestre · 120 PdL');
  });
});

describe('build drawing helpers', () => {
  it('spreads a skill order over the 18 levels', () => {
    const order = skillSequence({ start: ['Q', 'E', 'W'], max: ['Q', 'W', 'E'] });
    expect(order.join('')).toBe('QEWQQRQWQWRWWEEREE');
    for (const key of ['Q', 'W', 'E']) expect(order.filter(skill => skill === key)).toHaveLength(5);
    expect(order.filter(skill => skill === 'R')).toHaveLength(3);
  });

  it('finds ids by name, ignoring accents and case', () => {
    const items = { 6655: { name: 'Eco de Luden' }, 3157: { name: 'Ampulheta de Zhonya' } };
    expect(refId({ name: 'eco de LUDEN' }, items)).toBe(6655);
    expect(refId({ name: 'Ampulheta', id: 3157 }, items)).toBe(3157);
    expect(refId({ name: 'Item do patch novo', id: 9999 }, items)).toBe(9999);
    expect(refId({ name: 'Nada' }, items)).toBeNull();
  });

  it('places runes in their trees', () => {
    const perk = (name: string) => ({ name, icon: null, short: null });
    const index: GameIndex = {
      patch: '16.20', champions: [], items: {}, spells: {}, augments: {},
      perks: { 8112: perk('Eletrocutar'), 8126: perk('Golpe Baixo'), 8226: perk('Fluxo de Mana'), 5008: perk('Força Adaptativa') },
      styles: { 8100: { name: 'Dominação', icon: null, slots: [[8112], [8126]] }, 8200: { name: 'Feitiçaria', icon: null, slots: [[8214], [8226]] } },
    };
    const runes = { primaryTree: 'Dominação', primary: [{ name: 'Eletrocutar' }, { name: 'golpe baixo' }], secondaryTree: 'Feiticaria', secondary: [{ name: 'Fluxo de Mana' }], shards: [{ name: 'Força Adaptativa' }] };
    expect(runeIds(runes, index)).toEqual({ primaryStyleId: 8100, subStyleId: 8200, primary: [8112, 8126], secondary: [8226], shards: [5008] });
    // A tree is still found by its name when none of its runes is known.
    expect(runeIds({ ...runes, primary: [{ name: 'Runa nova' }] }, index)).toMatchObject({ primaryStyleId: 8100, primary: [] });
  });
});
