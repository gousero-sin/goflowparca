// The app's interface pieces, each one a GoFlowOS (goflow-core) component in the app's own palette (theme.css).
import type { ButtonHTMLAttributes, ElementType, HTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from 'react';
import { Inbox, Search } from 'lucide-react';
import { FlowMotion, FlowNotification, NCBadge, NCButton, NCCard, NCInput, NCLiquidGlass, NCSwitch, NCTabs, SkeletonBlock, VortexLoader } from 'goflow-core';
import type { Sample, Tier } from '../../shared/contracts';
import { percent, winRate } from '../../shared/stats-math';
import { sampleText, wrClass } from '../view-model';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

type ButtonVariant = 'primary' | 'accept' | 'danger' | 'ghost' | 'accent-outline' | 'done' | 'default';
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  busy?: boolean;
};
/** The GoFlowOS variant under each of the app's: the app's own class adds what the GoFlowOS has no variant for. */
const buttonBase: Record<ButtonVariant, 'primary' | 'secondary' | 'ghost' | 'vermilion'> = {
  primary: 'primary', accept: 'primary', danger: 'vermilion', ghost: 'ghost', 'accent-outline': 'secondary', done: 'secondary', default: 'secondary',
};

export function Button({ variant = 'default', size = 'md', icon, busy, className, children, ...props }: ButtonProps) {
  return <NCButton {...props} variant={buttonBase[variant]} size={size} icon={icon} loading={busy} className={cx('btn', `btn--${variant}`, className)}>{children}</NCButton>;
}

export function IconButton({ label, children, pressed, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; pressed?: boolean }) {
  return <NCButton {...props} variant="ghost" size="sm" className={cx('icon-btn', className)} title={label} aria-label={label} aria-pressed={pressed}>{children}</NCButton>;
}

/** A switch. Without a label of its own, `ariaLabel` names it. */
export function Toggle({ checked, onChange, label, description, disabled, title, ariaLabel }: { checked: boolean; onChange(value: boolean): void; label?: ReactNode; description?: ReactNode; disabled?: boolean; title?: string; ariaLabel?: string }) {
  return <NCSwitch className={cx('toggle', !label && !description && 'toggle--bare')} checked={checked} onCheckedChange={onChange} label={label} description={description} disabled={disabled} title={title} aria-label={ariaLabel} />;
}

/** Tabs. With children, they are the selected tab's panel; without, the tabs only filter what follows them. */
export function Tabs<T extends string>({ items, value, onChange, label = 'Seções', children }: { items: Array<{ id: T; label: ReactNode; badge?: ReactNode }>; value: T; onChange(value: T): void; label?: string; children?: ReactNode }) {
  return (
    <NCTabs<T> className={cx('tabs', !children && 'tabs--bare')} label={label} value={value} onValueChange={onChange}
      items={items.map(item => ({ value: item.id, label: <>{item.label}{item.badge}</>, content: children && item.id === value ? children : null }))} />
  );
}

export function Segmented<T extends string | null>({ items, value, onChange }: { items: Array<{ id: T; label: ReactNode }>; value: T; onChange(value: T): void }) {
  return (
    <div className="nc-tab-list segmented" role="group">
      {items.map(item => (
        <button key={String(item.id)} type="button" className="nc-tab" aria-pressed={item.id === value} onClick={() => onChange(item.id)}>{item.label}</button>
      ))}
    </div>
  );
}

type BadgeTone = 'neutral' | 'accent' | 'gold' | 'turq' | 'red' | 'blue' | 'purple';
export function Badge({ tone = 'neutral', className, children, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <NCBadge {...props} tone={tone === 'accent' ? 'jade' : tone === 'red' ? 'vermilion' : 'neutral'} className={cx('badge', `badge--${tone}`, className)}>{children}</NCBadge>;
}

export function TierBadge({ tier }: { tier: Tier | null | undefined }) {
  if (!tier) return null;
  return <span className={`tier tier--${tier}`} title={`Tier ${tier}`}>{tier}</span>;
}

/** Win rate coloured by the performance scale, with the games behind it. */
export function WinRate({ sample, games = false }: { sample: Sample | null | undefined; games?: boolean }) {
  const rate = winRate(sample);
  return (
    <span className={wrClass(rate)} title={sampleText(sample)}>
      {percent(rate)}{games && sample?.games ? <span className="faint"> · {sample.games}</span> : null}
    </span>
  );
}

export function Spinner({ size = 'sm' }: { size?: 'sm' | 'md' | 'lg' }) {
  return <span className="spinner" aria-hidden="true"><VortexLoader size={size} /></span>;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">{icon ?? <Inbox size={26} />}</span>
      <b>{title}</b>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div className="grid" aria-busy="true">
      {Array.from({ length: lines }, (_, index) => <SkeletonBlock key={index} className="skeleton" style={{ height: index === 0 ? 72 : 44 }} />)}
    </div>
  );
}

export function ErrorNote({ text, onRetry }: { text: string; onRetry?(): void }) {
  return (
    <div className="error-note" role="alert">
      <FlowNotification type="error" message={<span className="row"><span className="spacer">{text}</span>{onRetry && <Button size="sm" onClick={onRetry}>Tentar de novo</Button>}</span>} />
    </div>
  );
}

/** A glass panel (GoFlowOS card). With a title it gets a header; `pad` pads a panel without one. */
export function Card({ title, extra, children, className, pad, as = 'section', ...props }: Omit<HTMLAttributes<HTMLElement>, 'title'> & { title?: ReactNode; extra?: ReactNode; pad?: boolean; as?: ElementType }) {
  return (
    <NCCard {...props} as={as} className={cx('card', pad && 'card-pad', className)}>
      {title && <header className="card-head"><h3>{title}</h3>{extra && <span className="muted">{extra}</span>}</header>}
      {title ? <div className="card-body">{children}</div> : children}
    </NCCard>
  );
}

/** Liquid glass (GoFlowOS): the surface of the app's headline panels. The light follows the pointer when `interactive`. */
export function Glass({ className, children, interactive = false, ...props }: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return <NCLiquidGlass {...props} interactive={interactive} className={cx('glass', className)}>{children}</NCLiquidGlass>;
}

/** A page of the app, entering with the GoFlowOS motion. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <FlowMotion preset="rise" className={cx('page', className)}>{children}</FlowMotion>;
}

/** A text field with a magnifier (GoFlowOS input). */
export function SearchField({ className, style, ref, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <div className={cx('input-icon', className)} style={style}><Search size={15} /><NCInput ref={ref} type="search" {...props} /></div>;
}

export function SourceBadge({ source }: { source: string | undefined }) {
  if (!source) return null;
  const labels: Record<string, [string, BadgeTone]> = {
    opgg: ['OP.GG', 'blue'], stats: ['Estatística local', 'turq'], riot: ['Recomendado pela Riot', 'blue'], library: ['Biblioteca', 'purple'],
    luna: ['Verificado pelo Parça', 'accent'], default: ['Padrão do modo', 'neutral'],
  };
  const [label, tone] = labels[source] ?? [source, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}
