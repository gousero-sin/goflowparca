import type { ReactNode } from 'react';
import { Bot, Eye, Gauge, Layers, MonitorPlay, Radar, Shield, Sparkles, Swords, Timer, Volume2 } from 'lucide-react';
import type { AppSettings, AppState } from '../../../shared/contracts';
import { windowModeNote } from '../../view-model';
import { api, useRun } from '../api';
import { Button, Toggle } from '../ui';
import { PageHead } from './parts';

const overlays: Array<{ key: keyof AppSettings; title: string; text: string; icon: ReactNode; master?: boolean }> = [
  { key: 'overlayEnabled', title: 'Parça ao vivo', text: 'Avisos por cima do jogo: próximo item e quanto falta, habilidade no level up. Ctrl+Alt+P abre o painel da partida na hora.', icon: <Layers size={20} />, master: true },
  { key: 'overlayBenchmarks', title: 'Benchmark', text: 'Seu CS e ouro contra a média local do campeão aos 10, 15 e 20 minutos, e no painel a qualquer momento.', icon: <Gauge size={20} /> },
  { key: 'overlayObjectives', title: 'Timers de objetivos', text: "Avisa 1 min antes de dragão, Dragão Ancião, barão e inibidores renascerem, pelos eventos oficiais (Summoner's Rift).", icon: <Timer size={20} /> },
  { key: 'overlayScouting', title: 'Scouting', text: 'No começo da partida, quem do outro lado está em forma com o campeão (elo e histórico recente).', icon: <Radar size={20} /> },
  { key: 'readAugments', title: 'Aprimoramentos do ARAM: Desordem', text: 'Na hora da escolha, o Parça olha a tela e diz qual combina com a build, com as taxas de vitória locais. Ctrl+Alt+O pede a qualquer momento.', icon: <Sparkles size={20} /> },
  { key: 'overlayAiTips', title: 'Dica da IA ao morrer', text: 'O Parça olha seu estado e os itens inimigos do placar e manda 1 dica curta (no máximo a cada 2 min).', icon: <Bot size={20} /> },
  { key: 'overlayVoice', title: 'Voz do Parça', text: 'Lê as dicas em voz alta (voz do Windows em português). Em Tela cheia, a voz é sempre usada.', icon: <Volume2 size={20} /> },
];

export function OverlaysPage({ state }: { state: AppState }) {
  const run = useRun();
  const set = (key: keyof AppSettings, value: boolean) => run(() => api.setSetting(key, value as never));
  return (
    <div className="page">
      <PageHead crumbs={['League of Legends', 'Overlays']} title="Overlays em partida" description="Tudo vem da Live Client Data API, a API oficial que o próprio jogo serve no seu PC. Nada é injetado no jogo, nenhuma memória é lida e recargas inimigas nunca são rastreadas."
        actions={<Button icon={<MonitorPlay size={15} />} onClick={() => run(() => api.testOverlay())}>Testar overlay</Button>} />
      <div className="note" style={{ marginBottom: 14 }}>{windowModeNote(state.gameWindowMode)}</div>
      <div className="overlay-cards">
        {overlays.map(item => (
          <article key={item.key} className="overlay-card">
            <header>
              <span className="glyph">{item.icon}</span>
              <div><span className="badge badge--gold">Em partida</span><h3>{item.title}</h3></div>
              <span className="spacer" />
              <Toggle checked={state.settings[item.key] as boolean} disabled={!item.master && !state.settings.overlayEnabled && item.key !== 'overlayVoice'} onChange={value => set(item.key, value)} />
            </header>
            <p>{item.text}</p>
          </article>
        ))}
      </div>
      <div className="section-title">O que fica de fora, de propósito</div>
      <div className="overlay-cards">
        <article className="overlay-card"><header><span className="glyph"><Shield size={20} /></span><h3>Recargas inimigas</h3></header><p>Rastrear ou estimar feitiços e ultimates do outro time contraria as regras da Riot.</p></article>
        <article className="overlay-card"><header><span className="glyph"><Eye size={20} /></span><h3>Campos da selva, relíquias e minimapa</h3></header><p>Exigem ler a memória do jogo ou desenhar dentro dele (injeção), o que o Vanguard bloqueia e arrisca banimento.</p></article>
        <article className="overlay-card"><header><span className="glyph"><Swords size={20} /></span><h3>Teclas simuladas</h3></header><p>O Parça só ouve Ctrl+Alt+P e Ctrl+Alt+O e nunca envia nada ao jogo.</p></article>
      </div>
    </div>
  );
}
