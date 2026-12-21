import { describe, expect, it, vi } from 'vitest';
import { PostGameReader, postGameSummary, postGameText, type GameNames } from '../src/main/lcu/post-game';
import { AppWorkflow, reviewPrompt } from '../src/main/workflow';
import type { QueueSnapshot } from '../src/main/lcu/queue-controller';
import { emptyDetails } from '../src/shared/contracts';

// Shape of /lol-match-history/v1/games/{id}, trimmed to three players.
const stats = (kills: number, deaths: number, assists: number, extra: Record<string, unknown> = {}) => ({
  kills, deaths, assists, champLevel: 18, totalMinionsKilled: 20, neutralMinionsKilled: 2, totalDamageDealtToChampions: 29968,
  goldEarned: 16321, visionScore: 3, win: false, item0: 6655, item1: 3020, item2: 0, item3: 0, item4: 0, item5: 0, item6: 2052, ...extra,
});
const match = {
  gameId: 3286720384, gameDuration: 1052, gameMode: 'KIWI', queueId: 2400,
  participants: [
    { participantId: 1, teamId: 100, championId: 13, stats: stats(13, 14, 17) },
    { participantId: 2, teamId: 100, championId: 99, stats: stats(5, 6, 20, { totalDamageDealtToChampions: 18000 }) },
    { participantId: 6, teamId: 200, championId: 238, stats: stats(20, 4, 5, { win: true, item0: 3142 }) },
  ],
  participantIdentities: [
    { participantId: 1, player: { puuid: 'me', gameName: 'Gousero' } },
    { participantId: 2, player: { puuid: 'ally' } },
    { participantId: 6, player: { puuid: 'enemy' } },
  ],
};
const names: GameNames = {
  champions: new Map([[13, 'Ryze'], [99, 'Lux'], [238, 'Zed']]),
  items: new Map([[6655, 'Eco de Luden'], [3020, 'Sapatos do Feiticeiro'], [3142, 'Lâmina Fantasma de Youmuu']]),
};

describe('post-game summary', () => {
  it('finds me by puuid and describes both teams with real stats', () => {
    const summary = postGameSummary(match, 'me', names)!;
    expect(summary.me).toEqual({ champion: 'Ryze', level: 18, kills: 13, deaths: 14, assists: 17, cs: 22, damage: 29968, gold: 16321, vision: 3, items: ['Eco de Luden', 'Sapatos do Feiticeiro'] });
    expect(summary).toMatchObject({ gameId: 3286720384, win: false, duration: 1052 });
    expect(summary.allies.map(player => player.champion)).toEqual(['Lux']);
    expect(summary.enemies.map(player => player.champion)).toEqual(['Zed']);
    expect(postGameSummary(match, 'someone else', names)).toBeNull();
  });

  it('writes a compact text for the assistant', () => {
    expect(postGameText(postGameSummary(match, 'me', names)!, 'ARAM: Desordem')).toBe([
      '[Pós-jogo] Derrota em 17:32 · ARAM: Desordem',
      'Eu: Ryze nível 18 · 13/14/17 · 22 CS · 30,0 mil de dano · 16,3 mil de ouro · visão 3 · itens: Eco de Luden, Sapatos do Feiticeiro',
      'Aliados: Lux 5/6/20 (18,0 mil de dano)',
      'Inimigos: Zed 20/4/5 (30,0 mil de dano; Lâmina Fantasma de Youmuu, Sapatos do Feiticeiro)',
    ].join('\n'));
  });

  it('waits for the match history to have the game', async () => {
    let calls = 0;
    const client = {
      request: async <T>(_method: string, path: string): Promise<T> => {
        if (path === '/lol-summoner/v1/current-summoner') return { puuid: 'me' } as T;
        calls++;
        if (calls < 3) throw new Error('404');
        return match as T;
      },
    };
    const summary = await new PostGameReader(client, async () => undefined).read(3286720384, names);
    expect(summary?.me.champion).toBe('Ryze');
    expect(calls).toBe(3);
  });
});

describe('automatic review', () => {
  function fixture(autoReview = true) {
    const prompts: string[] = [];
    const lookups: number[] = [];
    const queue = {
      snapshot: (): QueueSnapshot => ({ client: 'connected', queues: [], selectedQueueId: null, autoaccept: false, error: null }),
      onChange: () => () => undefined,
      startQueue: async () => undefined, cancelSearch: async () => undefined, respondReadyCheck: async () => undefined,
      leaveLobby: async () => undefined, clearError: () => undefined, setAutoaccept: () => undefined,
    };
    const assistant = { ask: async (text: string) => { prompts.push(text); return 'Boa partida: foque em morrer menos.'; } };
    const workflow = new AppWorkflow(queue, async () => assistant, async () => { throw new Error('sem captura'); }, () => undefined, null, null,
      async gameId => { lookups.push(gameId); return '[Pós-jogo] Derrota em 17:32 · ARAM: Desordem\nEu: Ryze 13/14/17'; });
    workflow.setSettings({ ...workflow.getState().settings, aiEnabled: true, autoReview });
    const endOfGame = (gameId: number) => workflow.setDetails({ ...emptyDetails(), phase: 'EndOfGame', game: { gameId, queueId: 2400, queueName: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' } });
    return { workflow, prompts, lookups, endOfGame };
  }

  it('reviews each finished match once, with its real stats', async () => {
    const { workflow, prompts, lookups, endOfGame } = fixture();
    endOfGame(77);
    endOfGame(77);
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    expect(lookups).toEqual([77]);
    expect(prompts[0]).toContain('[Pós-jogo] Derrota em 17:32');
    expect(prompts[0]).toContain(reviewPrompt);
    expect(workflow.getState().messages[0]).toEqual({ role: 'notice', text: 'Partida encerrada: Derrota em 17:32 · ARAM: Desordem — pedindo a revisão ao Parça.' });

    await workflow.sendMessage('E o que eu comprei de errado?');
    expect(prompts[1]).toContain('[Pós-jogo] Derrota em 17:32');
  });

  it('stays quiet when turned off', async () => {
    const { lookups, endOfGame } = fixture(false);
    endOfGame(77);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(lookups).toEqual([]);
  });
});
