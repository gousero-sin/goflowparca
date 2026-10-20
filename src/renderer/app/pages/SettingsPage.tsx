import { useState } from 'react';
import { Database, FolderOpen, Trash2 } from 'lucide-react';
import type { AppSettings, AppState, FlashKey, ThemeName } from '../../../shared/contracts';
import { api, invalidate, useRun } from '../api';
import { Button, Card, Toggle } from '../ui';
import { StatsCard } from './HomePage';
import { PageHead } from './parts';

type Row = { key: keyof AppSettings; label: string; description: string };

const sections: Array<{ title: string; rows: Row[] }> = [
  { title: 'App', rows: [
    { key: 'showWhenLeagueOpens', label: 'Abrir quando o League abrir', description: 'A janela aparece sozinha quando o cliente conecta.' },
    { key: 'openOnChampSelect', label: 'Abrir na seleção de campeões', description: 'Como no Blitz: a janela vem para a frente na página da partida.' },
    { key: 'startWithWindows', label: 'Iniciar com o Windows', description: 'Fica escondido na bandeja até você abrir o League. Vale para o app instalado.' },
    { key: 'introVideo', label: 'Intro do GoFlowOS', description: 'A intro de 5 segundos, uma vez por execução.' },
  ] },
  { title: 'Fila', rows: [
    { key: 'autoaccept', label: 'Autoaccept', description: 'Aceita toda partida encontrada, com a fila iniciada aqui ou no cliente. Uma partida que você recusar nunca é aceita.' },
  ] },
  { title: 'Builds', rows: [
    { key: 'instantBuild', label: 'Build na hora do lock', description: 'Assim que você trava o campeão (ou troca no ARAM): estatística local, runas da Riot e biblioteca, sem esperar a IA.' },
    { key: 'autoBuildInChampSelect', label: 'Conferir com o Parça quando a escalação fechar', description: 'A Luna pesquisa as fontes atuais (lolalytics, op.gg, u.gg, blitz.gg) com os números locais e o print da seleção, ajusta ao confronto e salva na biblioteca.' },
    { key: 'reuseVerifiedBuilds', label: 'Reaproveitar confrontos já verificados', description: 'Se a biblioteca já tem uma build conferida para um confronto parecido (e ela não vem perdendo), usa sem nova consulta.' },
    { key: 'importRunes', label: 'Importar runas sozinho', description: 'Cria ou reaproveita a página “Parça: campeão”.' },
    { key: 'importSpells', label: 'Importar feitiços sozinho', description: 'Na seleção de campeões, com o Flash onde você escolher abaixo.' },
    { key: 'importItems', label: 'Importar itens sozinho', description: 'Conjunto “Parça: campeão” no mapa da partida.' },
  ] },
  { title: 'Estatísticas e privacidade', rows: [
    { key: 'statsCollector', label: 'Coletar estatísticas em segundo plano', description: 'Lê históricos públicos pelo seu cliente, devagar (com limite por hora e por dia) e só fora da seleção e da partida. Guarda campeão, build e resultado, sem nomes nem IDs. As suas partidas entram sempre.' },
    { key: 'antiTilt', label: 'Modo Anti-Tilt', description: 'Esconde elo e números dos outros jogadores na seleção e no scouting.' },
  ] },
  { title: 'Pós-jogo', rows: [
    { key: 'autoReview', label: 'Revisão automática', description: 'No fim da partida, manda KDA, CS, dano, ouro e itens reais ao Parça e ele revisa.' },
  ] },
];

export function SettingsPage({ state }: { state: AppState }) {
  const run = useRun();
  const [confirm, setConfirm] = useState(false);
  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => run(() => api.setSetting(key, value));
  return (
    <div className="page">
      <PageHead crumbs={['LeagueParça', 'Configurações']} title="Configurações" />
      <div className="home-grid">
        <div className="grid">
          {sections.map(section => (
            <Card key={section.title} title={section.title}>
              <div className="settings-list">
                {section.rows.map(row => (
                  <div key={row.key} className="setting">
                    <Toggle checked={state.settings[row.key] as boolean} onChange={value => set(row.key, value as never)} label={row.label} description={row.description} />
                  </div>
                ))}
                {section.title === 'Builds' && (
                  <div className="setting">
                    <span className="toggle-label" style={{ flex: 1 }}><b>Posição do Flash</b><small>Onde o Flash fica ao importar feitiços.</small></span>
                    <select className="field" value={state.settings.flashKey} onChange={event => set('flashKey', event.target.value as FlashKey)}>
                      <option value="keep">Manter onde está</option><option value="D">Sempre no D</option><option value="F">Sempre no F</option>
                    </select>
                  </div>
                )}
                {section.title === 'App' && (
                  <div className="setting">
                    <span className="toggle-label" style={{ flex: 1 }}><b>Tema</b><small>Escuro ou Azul, como no Blitz.</small></span>
                    <select className="field" value={state.settings.theme} onChange={event => set('theme', event.target.value as ThemeName)}>
                      <option value="dark">Escuro</option><option value="blue">Azul</option>
                    </select>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
        <div className="grid">
          <Card title="Cliente do League">
            <p className="muted" style={{ marginTop: 0 }}>O app procura o League em C:\Riot Games e em Arquivos de Programas. Se não conectar, escolha a pasta que contém o lockfile.</p>
            <Button icon={<FolderOpen size={15} />} onClick={() => run(() => api.chooseLeagueDirectory())}>Escolher pasta do League</Button>
          </Card>
          <StatsCard state={state} />
          <Card title={<span className="row"><Database size={15} />Apagar estatísticas</span>}>
            <p className="muted" style={{ marginTop: 0 }}>Remove as partidas guardadas no seu PC. A biblioteca de builds continua.</p>
            {confirm
              ? <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => run(async () => { await api.clearStats(); invalidate(''); setConfirm(false); })}>Confirmar: apagar {state.stats.games} partidas</Button>
              : <Button icon={<Trash2 size={15} />} onClick={() => setConfirm(true)} disabled={!state.stats.games}>Apagar estatísticas</Button>}
          </Card>
        </div>
      </div>
    </div>
  );
}
