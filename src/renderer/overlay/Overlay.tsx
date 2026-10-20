import { useEffect, useState, type CSSProperties } from 'react';
import type { LiveTip, OverlayApi } from '../../shared/contracts';
import { formatClock } from '../../shared/format';
import { tipExit, tipLifetime } from '../../shared/tips';
import { brandAssets } from '../app/assets';

declare global { interface Window { parcaOverlay: OverlayApi } }

type Shown = LiveTip & { leaving: boolean };

/** Reads a tip aloud with a Brazilian Portuguese Windows voice (Maria, Daniel...), queued after the previous one. */
function speak(text: string): void {
  if (!('speechSynthesis' in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'pt-BR';
  utterance.rate = 1.05;
  const voice = speechSynthesis.getVoices().find(item => item.lang === 'pt-BR') ?? speechSynthesis.getVoices().find(item => item.lang.startsWith('pt'));
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
}

export function Overlay() {
  const [tips, setTips] = useState<Shown[]>([]);
  useEffect(() => {
    window.speechSynthesis?.getVoices(); // Voices load asynchronously: start early.
    const leave = (match: (tip: Shown) => boolean) => {
      setTips(current => current.map(item => (match(item) ? { ...item, leaving: true } : item)));
      setTimeout(() => setTips(current => current.filter(item => !(match(item) && item.leaving))), tipExit);
    };
    const offTip = window.parcaOverlay.onTip((tip, aloud) => {
      // A new status panel replaces the previous one.
      setTips(current => [...current.filter(item => item.id !== tip.id && !(tip.kind === 'status' && item.kind === 'status')), { ...tip, leaving: false }].slice(-3));
      setTimeout(() => leave(item => item.id === tip.id), tipLifetime(tip));
      if (aloud) speak(tip.text);
    });
    const offDismiss = window.parcaOverlay.onDismiss(kind => leave(item => item.kind === kind));
    return () => { offTip(); offDismiss(); };
  }, []);

  return (
    <div className="overlay-stack" aria-live="polite">
      {[...tips].reverse().map(tip => (
        <article key={tip.id} className={`tip tip--${tip.kind}${tip.leaving ? ' is-leaving' : ''}`} style={{ '--life': `${tipLifetime(tip)}ms` } as CSSProperties}>
          <header>
            <img src={brandAssets.mark} alt="" />
            <span>{tip.title}</span>
            {tip.time > 0 && <time>{formatClock(tip.time)}</time>}
          </header>
          <p>{tip.text}</p>
          <i className="tip-life" aria-hidden="true" />
        </article>
      ))}
    </div>
  );
}
