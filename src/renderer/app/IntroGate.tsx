import { useRef, useState } from 'react';
import { brandAssets } from './assets';

/**
 * The GoFlowOS intro, once per run: a start button (the video has sound, so it needs a click), then
 * the video, then the app. Same behaviour as goflow-core's gate, without loading the whole library.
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
    <section className="intro" aria-label="Intro do GoFlowOS">
      <div className="window-drag" aria-hidden="true" />
      <video ref={video} src={brandAssets.intro} playsInline preload="auto" disablePictureInPicture onEnded={onDone}
        onError={() => { if (phase === 'playing') setPhase('error'); }} style={{ visibility: phase === 'playing' ? 'visible' : 'hidden' }} />
      {phase !== 'playing' && (
        <div className="intro__start">
          <img src={brandAssets.lockup} alt="GoFlowOS" />
          <button type="button" onClick={() => void start()}>{phase === 'error' ? 'Tentar de novo' : 'Iniciar LeagueParça'}</button>
          {phase === 'error' && <p role="alert">A intro não pôde ser reproduzida. <button type="button" className="btn btn--ghost btn--sm" onClick={onDone}>Entrar mesmo assim</button></p>}
        </div>
      )}
    </section>
  );
}
