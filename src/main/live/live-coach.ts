import type { BasicSkill, BenchmarkLine, LiveTip } from '../../shared/contracts';
import { playerKey, type AbilityKey, type LiveGame } from './live-game';
import { objectiveReminders } from './objectives';

/** Client item data the coach needs: total price and recipe. */
export type BookItem = { name: string; price: number; from: number[] };
export type ItemBook = Map<number, BookItem>;
/** The build of this match, resolved against the client's items. */
export type LivePlan = {
  champion: string;
  /** Items to buy, in order (starting items left out). */
  path: Array<{ id: number; name: string }>;
  skills: { start: BasicSkill[]; max: BasicSkill[] } | null;
  book: ItemBook;
};
export type CoachResult = {
  tips: LiveTip[];
  /** I just died: time for an assistant tip. */
  death: { killer: string | null } | null;
  /** ARAM: Desordem offers augments now (game start, levels 7/11/15). */
  augment: boolean;
};

// Rough economy for the "how to get there" hint: ~20 gold per minion, a wave, a kill.
const goldPerCs = 20;
const goldPerKill = 300;

/** Gold still missing for `itemId`, counting the components I already own (each used once). */
export function remainingCost(itemId: number, owned: number[], book: ItemBook): number {
  const item = book.get(itemId);
  if (!item) return 0;
  const pool = [...owned];
  const value = (id: number): number => {
    const index = pool.indexOf(id);
    if (index >= 0) { pool.splice(index, 1); return book.get(id)?.price ?? 0; }
    return (book.get(id)?.from ?? []).reduce((sum, part) => sum + value(part), 0);
  };
  return Math.max(0, item.price - item.from.reduce((sum, part) => sum + value(part), 0));
}

/** True when I own the item or something built from it. */
function owns(itemId: number, owned: number[], book: ItemBook): boolean {
  const contains = (id: number, depth: number): boolean => id === itemId || (depth < 4 && (book.get(id)?.from ?? []).some(part => contains(part, depth + 1)));
  return owned.some(id => contains(id, 0));
}

export function nextItem(plan: LivePlan, owned: number[]): { id: number; name: string } | null {
  return plan.path.find(item => !owns(item.id, owned, plan.book)) ?? null;
}

/** "~43 CS (~7 waves) ou 3 abates"; ARAM has no lanes to farm, so no waves there. */
export function waysToGold(missing: number, time: number, map: number): string {
  const cs = Math.ceil(missing / goldPerCs);
  const kills = Math.max(1, Math.ceil(missing / goldPerKill));
  const waves = Math.max(1, Math.round(missing / (time < 900 ? 125 : 150)));
  const farm = map === 11 ? `~${cs} CS (~${waves} wave${waves > 1 ? 's' : ''})` : `~${cs} CS`;
  return `${farm} ou ${kills} abate${kills > 1 ? 's' : ''}`;
}

const ultimateCap = (level: number) => (level >= 16 ? 3 : level >= 11 ? 2 : level >= 6 ? 1 : 0);

/** The ability to level now: R whenever it can, then the build's start and max order. */
export function nextSkill(level: number, levels: Record<AbilityKey, number>, skills: LivePlan['skills']): AbilityKey | null {
  const canLevel = (key: AbilityKey) => (key === 'R' ? levels.R < ultimateCap(level) : levels[key] < Math.min(5, Math.ceil(level / 2)));
  if (canLevel('R')) return 'R';
  if (!skills) return null;
  const spent = levels.Q + levels.W + levels.E + levels.R;
  const opening = skills.start[spent];
  if (opening && canLevel(opening)) return opening;
  const order: AbilityKey[] = [...skills.max, 'Q', 'W', 'E'];
  return order.find(canLevel) ?? null;
}

/** Champion that killed me last, or the killer's name (turret, minion...). */
function lastKiller(game: LiveGame): string | null {
  const me = playerKey(game.me.name);
  const kill = [...game.events].reverse().find(event => event.name === 'ChampionKill' && event.victim && playerKey(event.victim) === me);
  if (!kill?.killer) return null;
  return game.enemies.find(player => playerKey(player.name) === playerKey(kill.killer!))?.champion ?? kill.killer;
}

/** Minutes at which CS and gold are compared with the local averages. */
export const benchmarkMinutes = [10, 15, 20];

/** "10 min: 72 CS, 9 abaixo da média local (81)": null without an average to compare with. */
export function benchmarkText(minute: number, lines: BenchmarkLine[]): string | null {
  const cs = lines.find(line => line.key === 'cs');
  const gold = lines.find(line => line.key === 'gold');
  if (!cs || cs.average === null) return null;
  const diff = cs.value - cs.average;
  const csText = `${cs.value} CS, ${Math.abs(diff) <= 3 ? 'na média local' : `${Math.abs(diff)} ${diff > 0 ? 'acima' : 'abaixo'} da média local`} (${cs.average})`;
  const goldText = gold && gold.average !== null ? ` · ouro ${gold.value - gold.average >= 0 ? '+' : ''}${gold.value - gold.average}` : '';
  const advice = diff < -10 ? ' — priorize o farm nas próximas waves.' : diff > 10 ? ' — boa vantagem, converta em objetivo.' : '.';
  return `${minute} min: ${csText}${goldText}${advice}`;
}

/** Turns successive snapshots of one match into tips. Pure: no timers, no I/O. */
export class LiveCoach {
  private lastTime = -1;
  private lastLevel = 0;
  private wasDead = false;
  private lastProgress = 0;
  private counter = 0;
  private readonly affordable = new Set<number>();
  private readonly reminded = new Set<string>();
  private readonly augmentMoments = new Set<number>();
  private readonly benchmarked = new Set<number>();

  /** `benchmarks`: my CS and gold against the local averages, when the setting is on. */
  update(game: LiveGame, plan: LivePlan | null, options: { objectives: boolean; benchmarks?: BenchmarkLine[] | null }): CoachResult {
    const first = this.lastTime < 0;
    this.lastTime = game.time;
    const tips: LiveTip[] = [];
    const add = (kind: LiveTip['kind'], title: string, text: string) => tips.push({ id: `${kind}-${Math.round(game.time)}-${this.counter++}`, kind, title, text, time: game.time });
    const me = game.me;

    if (!first && me.level > this.lastLevel) {
      const unspent = me.level - (me.abilities.Q + me.abilities.W + me.abilities.E + me.abilities.R);
      const key = unspent > 0 ? nextSkill(me.level, me.abilities, plan?.skills ?? null) : null;
      if (key) add('skill', 'Habilidade', `Nível ${me.level}: suba ${key}${key === 'R' ? ' (ultimate)' : ''}.`);
    }

    let augment = false;
    if (game.mode === 'KIWI') {
      const moment = first && game.time < 90 ? 1 : [7, 11, 15].find(level => me.level >= level && this.lastLevel < level && !first) ?? null;
      if (moment !== null && !this.augmentMoments.has(moment)) { this.augmentMoments.add(moment); augment = true; }
    }
    this.lastLevel = me.level;

    let death: CoachResult['death'] = null;
    if (me.dead && !this.wasDead) {
      death = { killer: lastKiller(game) };
      this.lastProgress = game.time;
      const tip = plan && this.itemTip(game, plan, true);
      if (tip) add('item', tip.title, tip.text);
    } else if (!me.dead && plan) {
      const tip = this.itemTip(game, plan, false);
      if (tip) add('item', tip.title, tip.text);
    }
    this.wasDead = me.dead;

    if (options.objectives && game.map === 11) for (const text of objectiveReminders(game, this.reminded)) add('objective', 'Objetivo', text);
    if (options.benchmarks && !first) {
      const minute = benchmarkMinutes.find(at => game.time >= at * 60 && game.time < at * 60 + 90 && !this.benchmarked.has(at));
      if (minute) {
        this.benchmarked.add(minute);
        const text = benchmarkText(minute, options.benchmarks);
        if (text) add('benchmark', 'Benchmark', text);
      }
    }
    return { tips, death, augment };
  }

  private itemTip(game: LiveGame, plan: LivePlan, died: boolean): { title: string; text: string } | null {
    const owned = game.me.items.map(item => item.id);
    const next = nextItem(plan, owned);
    if (!next) return null;
    const cost = remainingCost(next.id, owned, plan.book);
    const gold = game.me.gold;
    const missing = cost - gold;
    const ways = () => waysToGold(missing, game.time, game.map);
    if (died) {
      return missing <= 0
        ? { title: 'Compre agora', text: `Dá pra fechar ${next.name} (sobram ${-missing} de ouro).` }
        : { title: 'Próximo item', text: `${next.name}: faltam ${missing} de ouro — ${ways()}.` };
    }
    if (missing <= 0) {
      if (this.affordable.has(next.id)) return null;
      this.affordable.add(next.id);
      return { title: 'Ouro pronto', text: `Já dá pra fechar ${next.name}: ${game.map === 11 ? 'volte à base quando for seguro' : 'compre quando morrer'}.` };
    }
    if (game.time < 120 || game.time - this.lastProgress < 180) return null;
    this.lastProgress = game.time;
    return { title: 'Rumo ao item', text: `${next.name}: faltam ${missing} de ouro — ${ways()}.` };
  }
}
