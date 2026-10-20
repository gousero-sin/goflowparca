import type { Accolade, BenchmarkLine, MatchDetail, MatchPlayer } from '../../shared/contracts';
import { queueGroup } from '../../shared/queues';
import { percent } from '../../shared/stats-math';
import type { ParsedGame, ParsedParticipant, ParsedTimeline } from '../lcu/match-history';
import { curveAt, type Curve } from '../stats/aggregate';

const badges: Array<{ title: string; value: (player: ParsedParticipant) => number; rift?: boolean }> = [
  { title: 'Mais dano', value: player => player.damage },
  { title: 'Mais abates', value: player => player.kills },
  { title: 'Mais ouro', value: player => player.gold },
  { title: 'Mais tanque', value: player => player.damageTaken + player.mitigated },
  { title: 'Mais visão', value: player => player.vision, rift: true },
  { title: 'Mais cura', value: player => player.teamHealing || player.healing },
];

/** One badge per player at most: the best of the match in something, in the order above. */
function matchBadges(players: ParsedParticipant[], rift: boolean): Map<number, string> {
  const given = new Map<number, string>();
  for (const badge of badges) {
    if (badge.rift && !rift) continue;
    const top = [...players].sort((a, b) => badge.value(b) - badge.value(a))[0];
    if (top && badge.value(top) > 0 && !given.has(top.participantId)) given.set(top.participantId, badge.title);
  }
  return given;
}

/** The match's highlights for me, computed from the match data (not from anyone's averages). */
export function accolades(game: ParsedGame, me: ParsedParticipant): Accolade[] {
  const team = game.participants.filter(player => player.teamId === me.teamId);
  const rift = game.mapId === 11;
  const minutes = Math.max(1, game.duration / 60);
  const teamKills = team.reduce((sum, player) => sum + player.kills, 0);
  const teamDamage = team.reduce((sum, player) => sum + player.damage, 0);
  const list: Accolade[] = [];
  const add = (key: string, title: string, text: string) => list.push({ key, title, text });
  if (me.deaths === 0 && minutes >= 10) add('untouchable', 'Intocável', 'Você não morreu nenhuma vez na partida.');
  if (teamDamage && me.damage / teamDamage >= 0.3) add('carry', 'Carregou o time', `Causou ${percent(me.damage / teamDamage, 0)} do dano do seu time aos campeões.`);
  if (teamKills >= 10 && (me.kills + me.assists) / teamKills >= 0.7) add('participation', 'Sempre presente', `Participou de ${percent((me.kills + me.assists) / teamKills, 0)} dos abates do time.`);
  if (rift && me.position !== 'UTILITY' && me.cs / minutes >= 8) add('farm', 'Máquina de farm', `${(me.cs / minutes).toFixed(1).replace('.', ',')} CS por minuto.`);
  if (rift && me.vision / minutes >= 1.8) add('vision', 'Visão de jogo', `${me.vision} de placar de visão (${(me.vision / minutes).toFixed(1).replace('.', ',')} por minuto).`);
  if (me.largestMultiKill >= 3) add('multikill', me.largestMultiKill >= 5 ? 'Pentakill!' : me.largestMultiKill === 4 ? 'Abate quádruplo' : 'Abate triplo', 'Uma sequência de abates de respeito.');
  const tank = (player: ParsedParticipant) => player.damageTaken + player.mitigated;
  if (team.length > 1 && team.every(player => player === me || tank(player) < tank(me))) add('wall', 'Muralha', 'Segurou mais dano que qualquer um do seu time.');
  if (rift && me.turretDamage >= 4000 && team.every(player => player === me || player.turretDamage < me.turretDamage)) add('demolisher', 'Demolidor', `${me.turretDamage.toLocaleString('pt-BR')} de dano em estruturas.`);
  if (me.firstBlood) add('first-blood', 'Primeiro sangue', 'O primeiro abate da partida foi seu.');
  return list;
}

function player(participant: ParsedParticipant, isMe: boolean, badge: string | null): MatchPlayer {
  return {
    participantId: participant.participantId, teamId: participant.teamId, championId: participant.championId, name: participant.name ? `${participant.name}${participant.tag ? `#${participant.tag}` : ''}` : null,
    isMe, position: participant.position,
    kills: participant.kills, deaths: participant.deaths, assists: participant.assists, cs: participant.cs, gold: participant.gold,
    damage: participant.damage, damageTaken: participant.damageTaken, healing: participant.teamHealing || participant.healing, vision: participant.vision, level: participant.level,
    items: participant.items, trinket: participant.trinket, spells: participant.spells, keystone: participant.perks[0] ?? null, subStyle: participant.subStyle, augments: participant.augments,
    badge,
  };
}

function opponentOf(game: ParsedGame, me: ParsedParticipant): ParsedParticipant | null {
  if (!me.position) return null;
  return game.participants.find(other => other.teamId !== me.teamId && other.position === me.position) ?? null;
}

/** The whole post-game page: teams, my highlights, gold and CS over time, my deaths, and the local benchmark. */
export function matchDetail(game: ParsedGame, timeline: ParsedTimeline | null, puuid: string | null, curve: Curve | null): MatchDetail {
  const me = game.participants.find(participant => puuid && participant.puuid === puuid) ?? null;
  const badgesOf = matchBadges(game.participants, game.mapId === 11);
  const teamIds = [...new Set(game.participants.map(participant => participant.teamId))].sort((a, b) => (me ? (a === me.teamId ? -1 : b === me.teamId ? 1 : a - b) : a - b));
  const teams = teamIds.map(teamId => {
    const members = game.participants.filter(participant => participant.teamId === teamId);
    return {
      teamId,
      win: game.teams.find(team => team.teamId === teamId)?.win ?? members.some(member => member.win),
      kills: members.reduce((sum, member) => sum + member.kills, 0),
      gold: members.reduce((sum, member) => sum + member.gold, 0),
      damage: members.reduce((sum, member) => sum + member.damage, 0),
      players: members.map(member => player(member, member === me, badgesOf.get(member.participantId) ?? null)),
    };
  });
  let chart: MatchDetail['timeline'] = null;
  const deaths: MatchDetail['deaths'] = [];
  const benchmarks: BenchmarkLine[] = [];
  if (timeline && me) {
    const gold = timeline.gold.get(me.participantId) ?? [];
    const cs = timeline.cs.get(me.participantId) ?? [];
    const opponent = opponentOf(game, me);
    const sumTeam = (teamId: number, minute: number) => game.participants.filter(participant => participant.teamId === teamId).reduce((sum, participant) => sum + (timeline.gold.get(participant.participantId)?.[minute] ?? 0), 0);
    const enemyTeam = teamIds.find(teamId => teamId !== me.teamId) ?? null;
    chart = {
      minutes: gold.map((_, index) => index),
      gold, cs,
      opponentGold: opponent ? timeline.gold.get(opponent.participantId) ?? null : null,
      opponentCs: opponent ? timeline.cs.get(opponent.participantId) ?? null : null,
      teamGoldDiff: enemyTeam === null ? [] : gold.map((_, minute) => sumTeam(me.teamId, minute) - sumTeam(enemyTeam, minute)),
    };
    const champion = (participantId: number | null) => game.participants.find(participant => participant.participantId === participantId)?.championId ?? null;
    for (const kill of timeline.kills) if (kill.victim === me.participantId) deaths.push({ time: kill.t, killer: champion(kill.killer), assists: kill.assists.map(champion).filter((id): id is number => id !== null) });
    for (const minute of [10, 15]) {
      if (cs.length <= minute) continue;
      benchmarks.push({ key: 'cs', label: `CS aos ${minute} min`, value: cs[minute], average: curve ? roundOrNull(curveAt(curve, curve.cs, minute)) : null, mine: null });
      benchmarks.push({ key: 'gold', label: `Ouro aos ${minute} min`, value: gold[minute] ?? 0, average: curve ? roundOrNull(curveAt(curve, curve.gold, minute)) : null, mine: null });
    }
  }
  return {
    gameId: game.gameId, queueId: game.queueId, group: queueGroup(game.queueId, game.mode), queueName: null, mapId: game.mapId, patch: game.patch,
    at: game.createdAt, duration: game.duration, remake: game.remake,
    teams, me: me?.participantId ?? null,
    accolades: me ? accolades(game, me) : [],
    timeline: chart, deaths, benchmarks,
  };
}

const roundOrNull = (value: number | null) => (value === null ? null : Math.round(value));
