import type { ObjectiveTimer } from '../../shared/contracts';
import { playerKey, type LiveGame } from './live-game';

const lanes: Record<string, string> = { L: 'topo', C: 'meio', R: 'inferior' };

/** "Barracks_T2_L1" → the enemy's or my team's inhibitor and its lane. */
function inhibitorLabel(name: string, myTeam: string): string {
  const match = /_T([12])_([LCR])/.exec(name);
  if (!match) return 'Inibidor';
  const owner = match[1] === '1' ? 'ORDER' : 'CHAOS';
  return `Inibidor ${lanes[match[2]] ?? ''} ${owner === myTeam ? 'aliado' : 'inimigo'}`.replace(/\s+/g, ' ').trim();
}

/**
 * Respawns the game announces (Summoner's Rift): dragon 5 min after a kill (the first at 5:00),
 * Elder and Baron 6 min, inhibitors 5 min; after a soul only the Elder comes back. Only what the
 * official events say: no jungle camps, no enemy cooldowns.
 */
export function objectiveTimers(game: LiveGame): ObjectiveTimer[] {
  if (game.map !== 11) return [];
  const team = (name: string | null) => [game.me, ...game.allies, ...game.enemies].find(player => name && playerKey(player.name) === playerKey(name))?.team ?? null;
  const dragons = new Map<string, number>();
  let dragon: ObjectiveTimer | null = game.time < 300 ? { key: 'dragon', label: 'Dragão', at: 300, fromEvent: false } : null;
  let baron: ObjectiveTimer | null = null;
  const inhibitors = new Map<string, ObjectiveTimer>();
  for (const event of game.events) {
    if (event.name === 'DragonKill') {
      const killer = team(event.killer) ?? 'unknown';
      if (event.dragonType !== 'Elder') dragons.set(killer, (dragons.get(killer) ?? 0) + 1);
      const elder = event.dragonType === 'Elder' || [...dragons.values()].some(count => count >= 4);
      dragon = { key: 'dragon', label: elder ? 'Dragão Ancião' : 'Dragão', at: event.time + (elder ? 360 : 300), fromEvent: true };
    } else if (event.name === 'BaronKill') {
      baron = { key: 'baron', label: 'Barão', at: event.time + 360, fromEvent: true };
    } else if (event.name === 'InhibKilled' && event.inhibitor) {
      inhibitors.set(event.inhibitor, { key: `inhib-${event.inhibitor}`, label: inhibitorLabel(event.inhibitor, game.me.team), at: event.time + 300, fromEvent: true });
    } else if (event.name === 'InhibRespawned' && event.inhibitor) {
      inhibitors.delete(event.inhibitor);
    }
  }
  return [dragon, baron, ...inhibitors.values()].filter((timer): timer is ObjectiveTimer => timer !== null && timer.at > game.time).sort((a, b) => a.at - b.at);
}

/** A minute before each respawn the events announced, once each: "Barão renasce em 1 min…". */
export function objectiveReminders(game: LiveGame, reminded: Set<string>): string[] {
  const reminders: string[] = [];
  for (const timer of objectiveTimers(game)) {
    const key = `${timer.key}@${Math.round(timer.at)}`;
    if (!timer.fromEvent || reminded.has(key) || game.time < timer.at - 60) continue;
    reminded.add(key);
    if (game.time < timer.at - 15) reminders.push(`${timer.label} renasce em 1 min — prepare a visão e a rota.`);
  }
  return reminders;
}
