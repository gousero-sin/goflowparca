import { useState, type ReactNode } from 'react';
import { ArrowRight, Check, Download, RefreshCw, Sparkles } from 'lucide-react';
import type { AppState, AugmentStat, BuildPart, BuildPlan, BuildSuggestion, ItemPathOption, RuneOption, Sample } from '../../shared/contracts';
import { partApplyState, rarityLabels, refId, runeIds, sampleText, skillSequence } from '../view-model';
import { assetSrc, useGameIndex } from './api';
import { Button, SourceBadge, TierBadge, WinRate } from './ui';

function GameImage({ src, alt, size, className, fallback, title }: { src: string | null; alt: string; size: number; className: string; fallback?: ReactNode; title?: string }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (!src || failed) return <span className={`${className} icon-fallback`} style={style} title={title ?? alt}>{fallback ?? alt.slice(0, 2)}</span>;
  return <span className={className} style={style} title={title ?? alt}><img src={src} alt={alt} loading="lazy" draggable={false} onError={() => setFailed(true)} /></span>;
}

export function ChampionIcon({ id, size = 40, ring, dim, title }: { id: number | null | undefined; size?: number; ring?: 'gold' | 'blue' | 'red'; dim?: boolean; title?: string }) {
  const index = useGameIndex();
  const name = index.champions.find(champion => champion.id === id)?.name ?? '';
  const classes = ['champ', ring === 'gold' && 'champ--ring', ring === 'blue' && 'champ--ring-blue', ring === 'red' && 'champ--ring-red', dim && 'champ--dim'].filter(Boolean).join(' ');
  return <GameImage className={classes} size={size} alt={name || '?'} title={title ?? name} src={id ? assetSrc(`/lol-game-data/assets/v1/champion-icons/${id}.png`) : null} />;
}

export function championName(index: ReturnType<typeof useGameIndex>, id: number | null | undefined): string {
  return index.champions.find(champion => champion.id === id)?.name ?? (id ? `#${id}` : '—');
}

export function ItemIcon({ id, size = 30, count }: { id: number | null; size?: number; count?: number }) {
  const index = useGameIndex();
  if (!id) return <span className="item item--empty" style={{ width: size, height: size }} />;
  const item = index.items[id];
  return (
    <span className="item" style={{ width: size, height: size }} title={item ? `${item.name}${item.price ? ` · ${item.price} de ouro` : ''}` : `Item ${id}`}>
      {item?.icon ? <img src={assetSrc(item.icon)!} alt={item.name} loading="lazy" draggable={false} /> : null}
      {count && count > 1 ? <b>{count}</b> : null}
    </span>
  );
}

export function PerkIcon({ id, size = 28, off, keystone }: { id: number | null; size?: number; off?: boolean; keystone?: boolean }) {
  const index = useGameIndex();
  const perk = id ? index.perks[id] : undefined;
  return <GameImage className={`perk${off ? ' perk--off' : ''}${keystone ? ' perk--key' : ''}`} size={size} alt={perk?.name ?? '?'} title={perk ? `${perk.name}${perk.short ? ` — ${perk.short}` : ''}` : undefined} src={assetSrc(perk?.icon)} />;
}

export function StyleIcon({ id, size = 22 }: { id: number | null; size?: number }) {
  const index = useGameIndex();
  const style = id ? index.styles[id] : undefined;
  return <GameImage className="perk" size={size} alt={style?.name ?? '?'} src={assetSrc(style?.icon)} />;
}

export function SpellIcon({ id, size = 30 }: { id: number | null; size?: number }) {
  const index = useGameIndex();
  const spell = id ? index.spells[id] : undefined;
  return <GameImage className="spell" size={size} alt={spell?.name ?? '?'} src={assetSrc(spell?.icon)} />;
}

export function AugmentIcon({ id, size = 34, rarity }: { id: number; size?: number; rarity?: string | null }) {
  const index = useGameIndex();
  const augment = index.augments[id];
  const tone = rarity ?? augment?.rarity ?? '';
  return <GameImage className={`augment augment--${tone}`} size={size} alt={augment?.name ?? '?'} src={assetSrc(augment?.icon)} fallback={<Sparkles size={size / 2} />} />;
}

export function ProfileIcon({ id, size = 40 }: { id: number | null | undefined; size?: number }) {
  return <GameImage className="champ" size={size} alt="Ícone" src={id ? assetSrc(`/lol-game-data/assets/v1/profile-icons/${id}.jpg`) : null} />;
}

export function ItemsRow({ ids, size = 26, trinket }: { ids: number[]; size?: number; trinket?: number | null }) {
  const slots = [...ids.slice(0, 6), ...Array(Math.max(0, 6 - ids.length)).fill(null)];
  return (
    <span className="items-row">
      {slots.map((id, slot) => <ItemIcon key={slot} id={id} size={size} />)}
      {trinket !== undefined && <ItemIcon id={trinket ?? null} size={size} />}
    </span>
  );
}

// ---------- runes ----------

const isShardRow = (row: number[]) => row.length > 0 && row.every(id => id >= 5000 && id < 6000);

export function RunePage({ primaryStyleId, subStyleId, perks }: { primaryStyleId: number | null; subStyleId: number | null; perks: number[] }) {
  const index = useGameIndex();
  const primaryStyle = primaryStyleId ? index.styles[primaryStyleId] : undefined;
  const subStyle = subStyleId ? index.styles[subStyleId] : undefined;
  const chosen = new Set(perks);
  const primaryRows = (primaryStyle?.slots ?? []).filter(row => !isShardRow(row));
  const subRows = (subStyle?.slots ?? []).filter(row => !isShardRow(row)).slice(1);
  const shardRows = (primaryStyle?.slots ?? []).filter(isShardRow);
  const shards = perks.slice(6, 9);
  if (!primaryStyle) {
    return <div className="row wrap">{perks.map((id, slot) => <PerkIcon key={slot} id={id} size={slot === 0 ? 40 : 28} keystone={slot === 0} />)}</div>;
  }
  return (
    <div className="runes">
      <div className="rune-tree">
        <header><StyleIcon id={primaryStyleId} />{primaryStyle.name}</header>
        {primaryRows.map((row, rowIndex) => (
          <div key={rowIndex} className={`rune-row${rowIndex === 0 ? ' rune-row--key' : ''}`}>
            {row.map(id => <PerkIcon key={id} id={id} size={rowIndex === 0 ? 40 : 28} off={!chosen.has(id)} keystone={rowIndex === 0 && chosen.has(id)} />)}
          </div>
        ))}
      </div>
      <div className="rune-tree">
        <header><StyleIcon id={subStyleId} />{subStyle?.name ?? 'Secundária'}</header>
        {subRows.map((row, rowIndex) => (
          <div key={rowIndex} className="rune-row">{row.map(id => <PerkIcon key={id} id={id} size={26} off={!chosen.has(id)} />)}</div>
        ))}
        {shardRows.length > 0 && (
          <div className="rune-shards">
            {shardRows.map((row, rowIndex) => (
              <div key={rowIndex} className="rune-row">{row.map((id, column) => <PerkIcon key={`${id}-${column}`} id={id} size={20} off={shards[rowIndex] !== id} />)}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function SkillGrid({ skills }: { skills: NonNullable<BuildPlan['skills']> }) {
  const sequence = skillSequence(skills);
  return (
    <div>
      <div className="skill-order">
        {skills.max.map((key, position) => (
          <span key={key} className="row">
            {position > 0 && <ArrowRight size={14} className="arrow" />}
            <span className={`key-badge${position === 0 ? ' first' : ''}`}>{key}</span>
          </span>
        ))}
        <span className="faint" style={{ marginLeft: 8, fontWeight: 600 }}>início {skills.start.join(' › ')}</span>
      </div>
      <div className="skill-grid" role="table" aria-label="Ordem de habilidades por nível">
        {(['Q', 'W', 'E', 'R'] as const).map(key => [
          <span key={`${key}-label`} className="key">{key}</span>,
          ...sequence.map((pick, level) => <span key={`${key}-${level}`} className={pick === key ? `on${key === 'R' ? ' r' : ''}` : ''}>{pick === key ? level + 1 : ''}</span>),
        ])}
      </div>
    </div>
  );
}

function ItemBlock({ block }: { block: NonNullable<BuildPlan['items']>[number] }) {
  const index = useGameIndex();
  const ids = block.items.map(ref => refId(ref, index.items)).filter((value): value is number => value !== null);
  const grouped: Array<{ id: number; count: number }> = [];
  for (const id of ids) {
    const last = grouped[grouped.length - 1];
    if (last?.id === id) last.count++;
    else grouped.push({ id, count: 1 });
  }
  const core = block.block === 'Core';
  return (
    <div className="item-block">
      <span>{block.block}</span>
      <div className="items-row">
        {grouped.map((item, position) => (
          <span key={`${item.id}-${position}`} className="row" style={{ gap: 4 }}>
            {core && position > 0 && <ArrowRight size={14} className="arrow" />}
            <ItemIcon id={item.id} size={core ? 40 : 32} count={item.count} />
          </span>
        ))}
      </div>
    </div>
  );
}

function SampleNote({ sample }: { sample: Sample | undefined }) {
  if (!sample) return null;
  return <span className="sample" title={sampleText(sample)}><WinRate sample={sample} /> · {sample.games} jogos</span>;
}

function RuneAlternatives({ options, onChoose }: { options: RuneOption[]; onChoose(index: number): void }) {
  if (options.length < 2) return null;
  return (
    <div className="grid" style={{ gap: 4, marginTop: 12 }}>
      <span className="eyebrow">Outras páginas</span>
      {options.map((option, index) => (
        <button key={index} type="button" className="item-option" onClick={() => onChoose(index)}>
          <PerkIcon id={option.perks[0]} size={26} keystone />
          <StyleIcon id={option.subStyleId} size={18} />
          <SourceBadge source={option.source} />
          <small>{option.sample ? sampleText(option.sample) : 'página da Riot'}</small>
        </button>
      ))}
    </div>
  );
}

function CoreAlternatives({ options, current, onChoose }: { options: ItemPathOption[]; current: number[]; onChoose(index: number): void }) {
  if (options.length < 2) return null;
  return (
    <div className="grid" style={{ gap: 4, marginTop: 12 }}>
      <span className="eyebrow">Caminhos de core</span>
      {options.map((option, index) => (
        <button key={index} type="button" className="item-option" aria-pressed={option.items.join() === current.join()} onClick={() => onChoose(index)}>
          <span className="items-row">{option.items.map((id, position) => <span key={id} className="row" style={{ gap: 4 }}>{position > 0 && <ArrowRight size={12} className="arrow" />}<ItemIcon id={id} size={26} /></span>)}</span>
          <small><WinRate sample={option.sample} /> · {option.sample.games} jogos</small>
        </button>
      ))}
    </div>
  );
}

export function AugmentList({ augments, limit = 8 }: { augments: AugmentStat[]; limit?: number }) {
  if (!augments.length) return null;
  return (
    <div className="augment-list">
      {augments.slice(0, limit).map(augment => (
        <div key={augment.id} className="augment-row">
          <AugmentIcon id={augment.id} rarity={augment.rarity} size={30} />
          <span><b>{augment.name}</b>{augment.rarity && <span className="faint"> · {rarityLabels[augment.rarity] ?? augment.rarity}</span>}</span>
          <small><WinRate sample={augment.sample} /> · {augment.sample.games}</small>
          <TierBadge tier={augment.tier} />
        </div>
      ))}
    </div>
  );
}

const partLabels: Record<BuildPart, string> = { runes: 'runas', spells: 'feitiços', items: 'itens' };

/**
 * A whole build: rune trees, spells, the 18-level skill order, item blocks and augments, with where
 * each part came from and the games behind it. With `onApply`, each part can be imported.
 */
export function BuildView({ plan, state, suggestion, onApply, applied, onChooseRunes, onChooseCore, onVerify }: {
  plan: BuildPlan;
  state: AppState;
  suggestion?: BuildSuggestion | null;
  onApply?(part: BuildPart): void;
  applied?: Partial<Record<BuildPart, boolean>>;
  onChooseRunes?(index: number): void;
  onChooseCore?(index: number): void;
  onVerify?(): void;
}) {
  const index = useGameIndex();
  const runes = plan.runes ? runeIds(plan.runes, index) : null;
  const coreIds = (plan.items?.find(block => block.block === 'Core')?.items ?? []).map(ref => refId(ref, index.items)).filter((value): value is number => value !== null);
  const sources = suggestion?.sources ?? {};
  const samples = suggestion?.samples ?? {};
  const actions = onApply && (['runes', 'spells', 'items'] as const).filter(part => plan[part]);
  return (
    <div className="build">
      {actions && actions.length > 0 && (
        <div className="build-actions">
          {actions.map(part => {
            const allowed = partApplyState(state, part);
            const done = applied?.[part];
            return (
              <Button key={part} size="sm" variant={done ? 'done' : 'primary'} icon={done ? <Check size={14} /> : <Download size={14} />} disabled={!allowed.enabled} title={allowed.reason}
                onClick={() => onApply!(part)}>{done ? `${partLabels[part][0].toUpperCase()}${partLabels[part].slice(1)} importados` : `Importar ${partLabels[part]}`}</Button>
            );
          })}
          {onVerify && <Button size="sm" variant="gold-outline" icon={<RefreshCw size={14} />} disabled={state.busy} onClick={onVerify}>Conferir com o Parça</Button>}
        </div>
      )}
      <div className="build-grid">
        {runes && (
          <section className="build-section">
            <header><h3>Runas</h3><SourceBadge source={sources.runes} /><SampleNote sample={samples.runes} /></header>
            <RunePage primaryStyleId={runes.primaryStyleId} subStyleId={runes.subStyleId} perks={[...runes.primary, ...runes.secondary, ...runes.shards]} />
            {onChooseRunes && suggestion && <RuneAlternatives options={suggestion.alternatives.runes} onChoose={onChooseRunes} />}
          </section>
        )}
        <div className="grid" style={{ alignContent: 'start' }}>
          {plan.spells && (
            <section className="build-section">
              <header><h3>Feitiços</h3><SourceBadge source={sources.spells} /><SampleNote sample={samples.spells} /></header>
              <div className="row">{plan.spells.map((ref, slot) => <SpellIcon key={slot} id={refId(ref, index.spells)} size={40} />)}<span className="muted">{plan.spells.map(ref => ref.name).join(' + ')}</span></div>
            </section>
          )}
          {plan.skills && (
            <section className="build-section">
              <header><h3>Habilidades</h3><SourceBadge source={sources.skills} /><SampleNote sample={samples.skills} /></header>
              <SkillGrid skills={plan.skills} />
            </section>
          )}
        </div>
        {plan.items && (
          <section className="build-section">
            <header><h3>Itens</h3><SourceBadge source={sources.items} /><SampleNote sample={samples.items} /></header>
            <div className="item-blocks">{plan.items.map((block, position) => <ItemBlock key={`${block.block}-${position}`} block={block} />)}</div>
            {onChooseCore && suggestion && <CoreAlternatives options={suggestion.alternatives.core} current={coreIds} onChoose={onChooseCore} />}
          </section>
        )}
        {suggestion && suggestion.augments.length > 0 && (
          <section className="build-section">
            <header><h3>Aprimoramentos mais fortes</h3><span className="sample">vitórias com {suggestion.champion}</span></header>
            <AugmentList augments={suggestion.augments} />
          </section>
        )}
      </div>
    </div>
  );
}
