import type { BuildPlan, BuildSuggestion, ChampSelectInfo, GameInfo, Position, QueueGroup } from '../../shared/contracts';
import { buildPool, hasPositions } from '../../shared/queues';
import type { GameData } from '../data/game-data';
import type { Players } from '../lcu/players';
import { minGamesFor, type StatsIndex } from '../stats/aggregate';
import type { BuildLibrary } from './library';
import { composeSuggestion, contextFromPick, describeSuggestion, Names, withCore, withRunes, type SuggestContext } from './suggest';

type Deps = {
  index(): StatsIndex;
  data: GameData;
  players: Pick<Players, 'recommended'>;
  library: BuildLibrary;
};

/** Builds for champion select and the champion pages, with the library of verified matchups. */
export class BuildAdvisor {
  constructor(private readonly deps: Deps) {}

  /** The build of my champion in this champion select; null without game data. */
  async forPick(pick: ChampSelectInfo, game: GameInfo | null): Promise<BuildSuggestion | null> {
    const data = await this.deps.data.load();
    if (!data) return null;
    const index = this.deps.index();
    const context = contextFromPick(pick, game, index, new Names(data));
    return context ? this.compose(context, game?.mapId ?? null) : null;
  }

  /** The general build of a champion in a mode (champion page): no matchup. */
  async forChampion(championId: number, group: QueueGroup, position: Position | null): Promise<BuildSuggestion | null> {
    const data = await this.deps.data.load();
    const champion = data?.champions.find(item => item.id === championId);
    if (!data || !champion) return null;
    const context: SuggestContext = {
      key: `page:${championId}:${group}:${position ?? ''}`, championId, champion: champion.name, group,
      position: hasPositions(group) ? position : null, mapId: group === 'aram' || group === 'mayhem' ? 12 : group === 'arena' ? 30 : 11,
      opponentId: null, opponent: null, enemyIds: [], enemies: [],
    };
    return this.compose(context, context.mapId, false);
  }

  describe(suggestion: BuildSuggestion): string { return describeSuggestion(suggestion); }

  async withRunes(suggestion: BuildSuggestion, index: number): Promise<BuildSuggestion> {
    const option = suggestion.alternatives.runes[index];
    const data = await this.deps.data.load();
    if (!option || !data) throw new Error('Página de runas indisponível.');
    return withRunes(suggestion, option, new Names(data));
  }

  async withCore(suggestion: BuildSuggestion, index: number): Promise<BuildSuggestion> {
    const option = suggestion.alternatives.core[index];
    const data = await this.deps.data.load();
    if (!option || !data) throw new Error('Caminho de itens indisponível.');
    return withCore(suggestion, option, new Names(data));
  }

  /** Saves the build the assistant verified for this lineup; returns the saved build's id. */
  async save(suggestion: BuildSuggestion, plan: BuildPlan, note: string | null): Promise<string | null> {
    const saved = await this.deps.library.save({
      championId: suggestion.championId, champion: suggestion.champion, group: suggestion.group, position: suggestion.position,
      opponentId: suggestion.opponentId, opponent: suggestion.opponent, enemyIds: suggestion.enemyIds, enemies: suggestion.enemies,
      plan, source: 'luna', note, patch: suggestion.patch,
    }, id => this.deps.data.championRoles(id));
    return saved.id;
  }

  async recordOutcome(id: string, win: boolean): Promise<void> {
    await this.deps.library.recordOutcome(id, win).catch(() => undefined);
  }

  async markUsed(id: string): Promise<void> {
    await this.deps.library.markUsed(id).catch(() => undefined);
  }

  private async compose(context: SuggestContext, mapId: number | null, useLibrary = true): Promise<BuildSuggestion | null> {
    const data = await this.deps.data.load();
    if (!data) return null;
    const index = this.deps.index();
    const pool = buildPool(context.group);
    const total = index.games(pool).length;
    const [items, riot, library] = await Promise.all([
      this.deps.data.items(),
      this.deps.players.recommended(context.championId, context.position, mapId).catch(() => []),
      useLibrary ? this.deps.library.match({ ...context }, id => this.deps.data.championRoles(id)) : Promise.resolve(null),
    ]);
    return composeSuggestion(context, { index, data, items, riot, library, minGames: Math.min(10, minGamesFor(total) + 2) });
  }
}
