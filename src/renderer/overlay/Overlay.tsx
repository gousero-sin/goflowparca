import { NCBadge, NCCard } from 'goflow-core';
import { useEffect, useState, type CSSProperties } from 'react';
import type { AugmentOption, LiveTip, OfferMark, OverlayApi } from '../../shared/contracts';
import { formatClock } from '../../shared/format';
import { percent, winRate } from '../../shared/stats-math';
import { tipExit, tipLifetime } from '../../shared/tips';
import { brandAssets } from '../app/assets';

declare global { interface Window { parcaOverlay: OverlayApi } }

type Shown = LiveTip & { leaving: boolean };

export function Overlay() {
  const [tips, setTips] = useState<Shown[]>([]);
  useEffect(() => {
    const leave = (match: (tip: Shown) => boolean) => {
      setTips(current => current.map(item => (match(item) ? { ...item, leaving: true } : item)));
      setTimeout(() => setTips(current => current.filter(item => !(match(item) && item.leaving))), tipExit);
    };
    const offTip = window.parcaOverlay.onTip(tip => {
      // A new status panel replaces the previous one.
      setTips(current => [...current.filter(item => item.id !== tip.id && !(tip.kind === 'status' && item.kind === 'status')), { ...tip, leaving: false }].slice(-3));
      setTimeout(() => leave(item => item.id === tip.id), tipLifetime(tip));
    });
    const offDismiss = window.parcaOverlay.onDismiss(kind => leave(item => item.kind === kind));
    return () => { offTip(); offDismiss(); };
  }, []);

  return (
    <div className="overlay-stack" aria-live="polite">
      {[...tips].reverse().map(tip => (
        <NCCard as="article" key={tip.id} className={`tip tip--${tip.kind}${tip.leaving ? ' is-leaving' : ''}`} style={{ '--life': `${tipLifetime(tip)}ms` } as CSSProperties}>
          <header>
            <img src={brandAssets.mark} alt="" />
            <span>{tip.title}</span>
            {tip.time > 0 && <time>{formatClock(tip.time)}</time>}
          </header>
          <p>{tip.text}</p>
          {tip.offer && (
            <ul className="offer">
              {tip.offer.options.map(option => (
                <li key={option.id} className={option.best ? 'is-best' : undefined}>
                  <Grade option={option} />
                  <b>{option.name}</b>
                  <small>{rateText(option)}</small>
                </li>
              ))}
            </ul>
          )}
          <i className="tip-life" aria-hidden="true" />
        </NCCard>
      ))}
    </div>
  );
}

/** A tier as a GoFlowOS badge, in the tier's colour. */
function Grade({ option }: { option: AugmentOption }) {
  return <NCBadge tone="neutral" className={`grade grade--${option.tier.replace('+', 'plus').toLowerCase()}`}>{option.tier}</NCBadge>;
}
/** "50,2% · 319 jogos", or OP.GG's word when there are no local games. */
function rateText(option: AugmentOption): string {
  if (option.sample.games > 0) return `${percent(winRate(option.sample))} · ${option.sample.games} jogo${option.sample.games > 1 ? 's' : ''}`;
  return option.opggTier !== null ? `OP.GG tier ${option.opggTier}` : 'sem dados';
}

/** The second overlay window: each augment card's tier right above it, the best one marked. */
export function OfferMarks() {
  const [marks, setMarks] = useState<OfferMark[] | null>(null);
  useEffect(() => window.parcaOverlay.onOffer(setMarks), []);
  if (!marks) return null;
  return (
    <div className="marks">
      {marks.map(mark => (
        <div key={mark.id} className={`mark${mark.best ? ' is-best' : ''}`} style={{ left: `${mark.left * 100}%` }}>
          <Grade option={mark} />
          <b>{mark.best ? 'Melhor' : rateText(mark)}</b>
          {mark.best && <small>{rateText(mark)}</small>}
        </div>
      ))}
    </div>
  );
}
