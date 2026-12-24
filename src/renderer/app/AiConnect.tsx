import { useEffect, useState } from 'react';
import { Download, LogIn, RefreshCw } from 'lucide-react';
import type { AiProvider, AiStatus, AppState } from '../../shared/contracts';
import { api, useRun } from './api';
import { Badge, Button, IconButton, Loading, Toggle } from './ui';

const notes: Record<AiProvider, string> = {
  codex: 'Pela sua assinatura do ChatGPT, com o app do Codex.',
  claude: 'Pela sua assinatura do Claude, com o Claude Code instalado. Sonnet 5.6 em esforço alto.',
  gemini: 'Pela sua conta Google, com o Gemini CLI.',
};

function statusText(item: AiStatus): string {
  if (!item.installed) return 'Não instalado neste PC';
  if (item.signedIn === false) return item.account ?? 'Instalado, sem login';
  if (item.signedIn === null) return 'Instalado · login não confirmado';
  return `Conectado · ${item.account ?? item.signInWith}`;
}

/**
 * "Conectar o Parça": the switch of the assistant (off on a fresh install) and the AIs it can use.
 * Each one signs in through its own program, in the browser, with the account the user already has.
 */
export function AiConnect({ state }: { state: AppState }) {
  const run = useRun();
  const [list, setList] = useState<AiStatus[] | null>(null);
  const [waiting, setWaiting] = useState<AiProvider | null>(null);
  const refresh = () => api.getAiStatus().then(setList).catch(() => setList([]));
  useEffect(() => {
    void refresh();
    // Back from the browser after a sign-in: the status is read again.
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  const { aiEnabled, aiProvider } = state.settings;
  const use = (provider: AiProvider) => run(async () => { await api.setSetting('aiProvider', provider); await api.setSetting('aiEnabled', true); });
  const signIn = (provider: AiProvider) => run(async () => { await api.aiSignIn(provider); setWaiting(provider); });

  return (
    <div className="ai-connect">
      <div className="ai-connect__switch">
        <Toggle checked={aiEnabled} onChange={value => run(() => api.setSetting('aiEnabled', value))} label="IA do Parça"
          description={aiEnabled ? 'Ligada: chat, dicas e revisão usam a conta escolhida abaixo.' : 'Desligada: nada é enviado a nenhuma IA. Builds, tier list e overlays funcionam sem ela.'} />
        <IconButton label="Conferir de novo" onClick={() => { void refresh(); }}><RefreshCw size={14} /></IconButton>
      </div>
      <p className="ai-connect__lead">Escolha uma IA e entre com a conta que você já tem. O login acontece no programa da própria IA e no seu navegador: o LeagueParça não vê senha nem chave, e o uso entra na sua assinatura.</p>
      {list === null ? <Loading lines={3} /> : list.map(item => {
        const current = aiEnabled && aiProvider === item.provider;
        return (
          <article key={item.provider} className="ai-provider" data-current={current || undefined}>
            <header>
              <b>{item.name}</b><small>{item.model}</small>
              <span className="spacer" />
              {current && <Badge tone="accent">Em uso</Badge>}
            </header>
            <p>{notes[item.provider]}</p>
            <p className="ai-provider__status" data-ok={item.installed && item.signedIn === true || undefined}><i />{statusText(item)}</p>
            {waiting === item.provider && item.signedIn !== true && <p className="ai-provider__hint">Uma janela de terminal abriu: termine o login no navegador e volte aqui.</p>}
            <div className="ai-provider__actions">
              {!item.installed && <Button size="sm" icon={<Download size={14} />} onClick={() => run(() => api.aiInstallPage(item.provider))}>Instalar {item.name}</Button>}
              {item.installed && item.signedIn !== true && <Button size="sm" variant="primary" icon={<LogIn size={14} />} onClick={() => signIn(item.provider)}>Entrar com {item.signInWith}</Button>}
              {item.installed && item.signedIn !== false && !current && <Button size="sm" variant={item.signedIn ? 'primary' : 'default'} onClick={() => use(item.provider)}>Usar {item.name}</Button>}
              {item.installed && item.signedIn === true && <Button size="sm" variant="ghost" onClick={() => signIn(item.provider)}>Entrar de novo</Button>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
