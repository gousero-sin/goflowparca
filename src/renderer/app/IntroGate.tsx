import { useRef, useState } from 'react';
import { FlowMotion, LiquidBootLogo } from 'goflow-core';
import { brandAssets } from './assets';
import { Button, Glass } from './ui';

/**
 * The GoFlowOS intro, once per run: a start button (the video has sound, so it needs a click), then
 * the video, then the app. The film is the GoFlowOS's own, in its colours; the start screen is the app's.
 */
export function IntroGate({ onDone }: { onDone(): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'error'>('ready');
  const start = async () => {
    const element = video.current;
    if (!element) return;
    element.currentTime = 0;
    setPhase('playing');
    try { await element.play(); }
    catch { setPhase('error'); }
  };
  return (
    <section className={`intro${phase === 'playing' ? ' is-playing' : ''}`} aria-label="Intro do GoFlowOS">
      <div className="window-drag" aria-hidden="true" />
      <video ref={video} src={brandAssets.intro} playsInline preload="auto" disablePictureInPicture onEnded={onDone}
        onError={() => { if (phase === 'playing') setPhase('error'); }} style={{ visibility: phase === 'playing' ? 'visible' : 'hidden' }} />
      {phase !== 'playing' && (
        <FlowMotion preset="dialog">
          <Glass className="intro__start" interactive>
            <LiquidBootLogo size={104} label="" subtitle="" />
            <div className="intro__brand">
              <b>League<span>Parça</span></b>
              <small>sobre o <img src={brandAssets.lockup} alt="GoFlowOS" /></small>
            </div>
            <Button size="lg" variant="primary" onClick={() => void start()}>{phase === 'error' ? 'Tentar de novo' : 'Iniciar LeagueParça'}</Button>
            {phase === 'error' && <p role="alert">A intro não pôde ser reproduzida. <Button variant="ghost" size="sm" onClick={onDone}>Entrar mesmo assim</Button></p>}
          </Glass>
        </FlowMotion>
      )}
    </section>
  );
}
