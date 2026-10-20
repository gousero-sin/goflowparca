import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import type { Sample, Tier } from '../../shared/contracts';
import { percent, winRate } from '../../shared/stats-math';
import { sampleText, wrClass } from '../view-model';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'accept' | 'danger' | 'ghost' | 'gold-outline' | 'done' | 'default';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  busy?: boolean;
};

export function Button({ variant = 'default', size = 'md', icon, busy, className, children, ...props }: ButtonProps) {
  const classes = ['btn', variant !== 'default' && `btn--${variant}`, size !== 'md' && `btn--${size}`, className].filter(Boolean).join(' ');
  return (
    <button type="button" className={classes} {...props} disabled={props.disabled || busy}>
      {busy ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, pressed, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; pressed?: boolean }) {
  return <button type="button" className="icon-btn" title={label} aria-label={label} aria-pressed={pressed} {...props}>{children}</button>;
}

export function Toggle({ checked, onChange, label, description, disabled, title }: { checked: boolean; onChange(value: boolean): void; label?: ReactNode; description?: ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button type="button" role="switch" className="toggle" aria-checked={checked} disabled={disabled} title={title} onClick={() => onChange(!checked)}>
      <span className="toggle-track" aria-hidden="true" />
      {(label || description) && (
        <span className="toggle-label">
          {label && <b>{label}</b>}
          {description && <small>{description}</small>}
        </span>
      )}
    </button>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: Array<{ id: T; label: ReactNode; badge?: ReactNode }>; value: T; onChange(value: T): void }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(item => (
        <button key={item.id} type="button" role="tab" aria-selected={item.id === value} onClick={() => onChange(item.id)}>
          {item.label}{item.badge}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string | null>({ items, value, onChange }: { items: Array<{ id: T; label: ReactNode }>; value: T; onChange(value: T): void }) {
  return (
    <div className="segmented" role="group">
      {items.map(item => (
        <button key={String(item.id)} type="button" aria-pressed={item.id === value} onClick={() => onChange(item.id)}>{item.label}</button>
      ))}
    </div>
  );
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

export function Empty({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon ?? <Inbox size={28} />}
      <b>{title}</b>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div className="grid" aria-busy="true">
      {Array.from({ length: lines }, (_, index) => <div key={index} className="skeleton" style={{ height: index === 0 ? 72 : 44 }} />)}
    </div>
  );
}

export function ErrorNote({ text, onRetry }: { text: string; onRetry?(): void }) {
  return (
    <div className="note note--red row">
      <span className="spacer">{text}</span>
      {onRetry && <Button size="sm" onClick={onRetry}>Tentar de novo</Button>}
    </div>
  );
}

export function Card({ title, extra, children, className }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`.trim()}>
      {title && <header className="card-head"><h3>{title}</h3>{extra && <span className="muted">{extra}</span>}</header>}
      <div className="card-body">{children}</div>
    </section>
  );
}

export function SourceBadge({ source }: { source: string | undefined }) {
  if (!source) return null;
  const labels: Record<string, [string, string]> = {
    stats: ['Estatística local', 'badge--turq'], riot: ['Recomendado pela Riot', 'badge--blue'], library: ['Biblioteca', 'badge--purple'],
    luna: ['Verificado pelo Parça', 'badge--gold'], default: ['Padrão do modo', ''],
  };
  const [label, tone] = labels[source] ?? [source, ''];
  return <span className={`badge ${tone}`}>{label}</span>;
}
