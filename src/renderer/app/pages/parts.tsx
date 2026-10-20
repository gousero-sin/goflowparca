import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { MatchSummary, Position, QueueGroup, RankEntry } from '../../../shared/contracts';
import { formatClock } from '../../../shared/format';
import { groupLabels, positionLabels, statGroups } from '../../../shared/queues';
import { compact, kdaRatio, kdaText, rankText, timeAgo } from '../../view-model';
import { AugmentIcon, ChampionIcon, ItemsRow, PerkIcon, SpellIcon } from '../game';
import { useRouter } from '../router';
import { Segmented, Tabs } from '../ui';

export function PageHead({ title, description, crumbs, icon, actions, children }: { title?: ReactNode; description?: ReactNode; crumbs?: string[]; icon?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const { back, canBack } = useRouter();
  return (
    <>
      {crumbs && (
        <div className="crumbs">
          {canBack && <button type="button" onClick={back} title="Voltar"><ChevronLeft size={14} /></button>}
          {crumbs.map((crumb, index) => <span key={index}>{index > 0 ? '/ ' : ''}{crumb}</span>)}
        </div>
      )}
      {(title || description || actions || children) && (
        <div className="page-head">
          {icon}
          <div>
            {title && <h1>{title}</h1>}
            {description && <p>{description}</p>}
            {children}
          </div>
          {actions && <div className="page-head-actions">{actions}</div>}
        </div>
      )}
    </>
  );
}

export function GroupTabs({ value, onChange, groups = statGroups }: { value: QueueGroup; onChange(group: QueueGroup): void; groups?: QueueGroup[] }) {
  return <Tabs items={groups.map(group => ({ id: group, label: groupLabels[group], badge: group === 'mayhem' ? <span className="badge badge--new">Seu modo</span> : undefined }))} value={value} onChange={onChange} />;
}

export function PositionPicker({ value, onChange }: { value: Position | null; onChange(position: Position | null): void }) {
  const items: Array<{ id: Position | null; label: string }> = [{ id: null, label: 'Todas' }, ...(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as Position[]).map(position => ({ id: position, label: positionLabels[position] }))];
  return <Segmented items={items} value={value} onChange={onChange} />;
}

export function RankCards({ ranks }: { ranks: RankEntry[] }) {
  const card = (queue: 'solo' | 'flex', label: string) => {
    const rank = ranks.find(entry => entry.queue === queue);
    const games = rank ? rank.wins + rank.losses : 0;
    return (
      <div className="rank-card">
        <small>{label}</small>
        <b className={rank ? `rank rank--${rank.tier}` : 'faint'}>{rank ? rankText(rank) : 'Sem classificação'}</b>
        {rank && <span>{rank.wins}V {rank.losses}D · {games ? Math.round((rank.wins / games) * 100) : 0}%</span>}
      </div>
    );
  };
  return <div className="ranks">{card('solo', 'Ranqueada Solo/Duo')}{card('flex', 'Ranqueada Flexível')}</div>;
}

/** A match of a history, Blitz-style: result bar, champion, KDA, CS, build and when. */
export function MatchRow({ match, onOpen }: { match: MatchSummary; onOpen?(): void }) {
  const minutes = Math.max(1, match.duration / 60);
  const result = match.remake ? 'Refeita' : match.win ? 'Vitória' : 'Derrota';
  return (
    <button type="button" className={`match-row${match.win ? ' is-win' : ''}${match.remake ? ' is-remake' : ''}`} onClick={onOpen} disabled={!onOpen}>
      <span className="bar" />
      <ChampionIcon id={match.championId} size={44} />
      <span className="grid cut" style={{ gap: 2 }}>
        <span><span className="result">{result}</span> <span className="faint" style={{ fontSize: 12 }}>{formatClock(match.duration)}</span></span>
        <span className="faint" style={{ fontSize: 12 }}>{match.queueName ?? groupLabels[match.group]}</span>
      </span>
      <span className="grid kda cut" style={{ gap: 2 }}>
        <b>{kdaText(match.kills, match.deaths, match.assists)}</b>
        <span className="faint" style={{ fontSize: 12 }}>{kdaRatio(match.kills, match.deaths, match.assists)} KDA · {match.cs} CS ({(match.cs / minutes).toFixed(1).replace('.', ',')})</span>
      </span>
      <span className="row" style={{ gap: 6 }}>
        <span className="grid" style={{ gap: 3 }}>{match.spells.map((spell, slot) => <SpellIcon key={slot} id={spell} size={18} />)}</span>
        {match.keystone && <PerkIcon id={match.keystone} size={22} keystone />}
        <ItemsRow ids={match.items} size={22} />
        {match.augments.length > 0 && <span className="match-augments">{match.augments.slice(0, 4).map(augment => <AugmentIcon key={augment} id={augment} size={20} />)}</span>}
      </span>
      <span className="faint" style={{ fontSize: 12, textAlign: 'right' }}>{timeAgo(match.at)}<br />{compact(match.damage)} dano</span>
    </button>
  );
}

/** A small line chart (gold or CS by minute); `area` fills above/below zero for differences. */
export function LineChart({ series, area, height = 180 }: { series: Array<{ values: number[]; className: string }>; area?: number[]; height?: number }) {
  const width = 640;
  const all = [...series.flatMap(item => item.values), ...(area ?? []), 0];
  const max = Math.max(...all, 1);
  const min = Math.min(...all);
  const length = Math.max(...series.map(item => item.values.length), area?.length ?? 0, 2);
  const x = (index: number) => 30 + (index / (length - 1)) * (width - 40);
  const y = (value: number) => 10 + (1 - (value - min) / (max - min || 1)) * (height - 30);
  const line = (values: number[]) => values.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const zero = y(0);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img">
      {[0.25, 0.5, 0.75].map(share => <line key={share} className="grid-line" x1={30} x2={width - 10} y1={10 + share * (height - 30)} y2={10 + share * (height - 30)} />)}
      {area && area.length > 1 && (
        <>
          <path className="area-pos" d={`${line(area.map(value => Math.max(0, value)))} L${x(area.length - 1)},${zero} L${x(0)},${zero} Z`} />
          <path className="area-neg" d={`${line(area.map(value => Math.min(0, value)))} L${x(area.length - 1)},${zero} L${x(0)},${zero} Z`} />
        </>
      )}
      {series.map(item => item.values.length > 1 && <path key={item.className} className={item.className} d={line(item.values)} />)}
      {Array.from({ length: Math.floor((length - 1) / 5) + 1 }, (_, step) => step * 5).map(minute => <text key={minute} x={x(minute)} y={height - 4} textAnchor="middle">{minute}</text>)}
      <text x={4} y={14}>{compact(max)}</text>
      <text x={4} y={height - 18}>{compact(min)}</text>
    </svg>
  );
}
