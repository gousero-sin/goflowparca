import type { BenchmarkLine, LivePlayerView, LiveView } from '../../shared/contracts';
import { curveAt, type Curve } from '../stats/aggregate';
import { nextItem, nextSkill, remainingCost, type ItemBook, type LivePlan } from './live-coach';
import type { LiveGame, LivePlayer } from './live-game';
import { objectiveTimers } from './objectives';

/** Local averages for my champion in this mode: everyone's, and my own. */
export type Benchmarks = { all: Curve | null; mine: Curve | null };

/** Gold paid for the items on the scoreboard (consumables count as nothing). */
export function itemValue(player: LivePlayer, book: ItemBook): number {
  return player.items.reduce((sum, item) => sum + (book.get(item.id)?.price ?? 0), 0);
}

/** The enemy in my lane: same position, when the game reports positions. */
export function laneOpponent(game: LiveGame): LivePlayer | null {
  if (!game.me.position) return null;
  return game.enemies.find(player => player.position === game.me.position) ?? null;
}

export function benchmarkLines(game: LiveGame, book: ItemBook, benchmarks: Benchmarks): BenchmarkLine[] {
  const minute = game.time / 60;
  const me = game.me;
  const gold = itemValue(me, book) + me.gold;
  const teamKills = [me, ...game.allies].reduce((sum, player) => sum + player.kills, 0);
  const at = (curve: Curve | null, key: 'cs' | 'gold') => (curve ? curveAt(curve, curve[key], minute) : null);
  const round = (value: number | null) => (value === null ? null : Math.round(value));
  return [
    { key: 'cs', label: 'CS', value: me.cs, average: round(at(benchmarks.all, 'cs')), mine: round(at(benchmarks.mine, 'cs')) },
    { key: 'gold', label: 'Ouro (itens + bolso)', value: gold, average: round(at(benchmarks.all, 'gold')), mine: round(at(benchmarks.mine, 'gold')) },
    { key: 'kp', label: 'Participação em abates', value: teamKills ? Math.round(((me.kills + me.assists) / teamKills) * 100) : 0, average: null, mine: null },
    { key: 'kda', label: 'KDA', value: Math.round(((me.kills + me.assists) / Math.max(1, me.deaths)) * 10) / 10, average: null, mine: null },
    { key: 'level', label: 'Nível', value: me.level, average: null, mine: null },
    { key: 'vision', label: 'Placar de visão', value: Math.round(me.vision), average: null, mine: null },
  ];
}

function view(player: LivePlayer, book: ItemBook, isMe: boolean): LivePlayerView {
  return {
    name: player.name, champion: player.champion, team: player.team, isMe, level: player.level, dead: player.dead,
    kills: player.kills, deaths: player.deaths, assists: player.assists, cs: player.cs,
    items: player.items.map(item => item.id), itemValue: itemValue(player, book),
  };
}

/** Everything the match page shows, from one snapshot of the Live Client Data API. */
export function liveView(game: LiveGame, plan: LivePlan | null, book: ItemBook, benchmarks: Benchmarks): LiveView {
  const myTeam = [view(game.me, book, true), ...game.allies.map(player => view(player, book, false))];
  const enemyTeam = game.enemies.map(player => view(player, book, false));
  const opponent = laneOpponent(game);
  const owned = game.me.items.map(item => item.id);
  const next = plan ? nextItem(plan, owned) : null;
  const unspent = game.me.level - (game.me.abilities.Q + game.me.abilities.W + game.me.abilities.E + game.me.abilities.R);
  return {
    time: game.time, mode: game.mode, map: game.map, myTeam, enemyTeam,
    benchmarks: benchmarkLines(game, book, benchmarks),
    timers: objectiveTimers(game),
    itemDiff: {
      team: myTeam.reduce((sum, player) => sum + player.itemValue, 0),
      enemy: enemyTeam.reduce((sum, player) => sum + player.itemValue, 0),
      opponent: opponent?.champion ?? null,
      mine: myTeam[0].itemValue,
      theirs: opponent ? itemValue(opponent, book) : null,
    },
    nextItem: next && plan ? { id: next.id, name: next.name, missing: Math.max(0, remainingCost(next.id, owned, plan.book) - game.me.gold) } : null,
    skill: unspent > 0 ? nextSkill(game.me.level, game.me.abilities, plan?.skills ?? null) : null,
  };
}
