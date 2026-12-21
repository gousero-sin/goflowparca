import { useCallback, useEffect, useRef, useState } from 'react';
import { ThemeProvider } from 'goflow-core';
import type { AppState, GameIndex } from '../../shared/contracts';
import { api, emptyIndex, errorText, GameIndexContext, readStorage, RunContext, useAppState, writeStorage, type Run } from './api';
import { Chat, type ChatRequest } from './Chat';
import { IntroGate } from './IntroGate';
import { NavBar } from './NavBar';
import { BuildsPage } from './pages/BuildsPage';
import { ChampionPage } from './pages/ChampionPage';
import { ChampionsPage } from './pages/ChampionsPage';
import { HomePage } from './pages/HomePage';
import { GamePage } from './pages/MatchDetailView';
import { MatchPage } from './pages/MatchPage';
import { ModePage } from './pages/ModePage';
import { OverlaysPage } from './pages/OverlaysPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { TierListPage } from './pages/TierListPage';
import { ReadyCheckModal } from './QueuePanel';
import { RouterContext, type Route } from './router';
import { Toast } from './Toast';
import { TopBar } from './TopBar';

/** Names and icons of the game, again when the client reports another patch. */
function useGameIndexData(patch: string | null, online: boolean): GameIndex {
  const [index, setIndex] = useState<GameIndex>(emptyIndex);
  useEffect(() => {
    let alive = true;
    api.getGameIndex().then(value => { if (alive) setIndex(value); }).catch(() => undefined);
    return () => { alive = false; };
  }, [patch, online]);
  return index;
}

function Page({ route, state, ask }: { route: Route; state: AppState; ask(request: Omit<ChatRequest, 'at'>): void }) {
  switch (route.page) {
    case 'home': return <HomePage state={state} />;
    case 'match': return <MatchPage state={state} ask={ask} />;
    case 'champions': return <ChampionsPage state={state} initialGroup={route.group} />;
    case 'champion': return <ChampionPage key={route.id} state={state} id={route.id} initialGroup={route.group} initialPosition={route.position} ask={ask} />;
    case 'tierlist': return <TierListPage state={state} initialGroup={route.group} initialPosition={route.position} />;
    case 'mode': return <ModePage key={route.group} state={state} group={route.group} />;
    case 'builds': return <BuildsPage state={state} />;
    case 'profile': return <ProfilePage key={`${route.puuid ?? ''}${route.riotId ?? ''}`} state={state} puuid={route.puuid} riotId={route.riotId} />;
    case 'game': return <GamePage key={route.gameId} gameId={route.gameId} puuid={route.puuid} />;
    case 'overlays': return <OverlaysPage state={state} />;
    case 'settings': return <SettingsPage state={state} />;
  }
}

function Shell({ state, localError, onDismissLocal }: { state: AppState; localError: string | null; onDismissLocal(): void }) {
  const [stack, setStack] = useState<Route[]>([{ page: state.client === 'champ-select' || state.client === 'in-game' ? 'match' : 'home' }]);
  const route = stack[stack.length - 1];
  const go = useCallback((next: Route) => setStack(current => (JSON.stringify(current[current.length - 1]) === JSON.stringify(next) ? current : [...current.slice(-30), next])), []);
  const back = useCallback(() => setStack(current => (current.length > 1 ? current.slice(0, -1) : current)), []);
  const [chatOpen, setChatOpen] = useState(() => readStorage('chatOpen') !== '0');
  const [request, setRequest] = useState<ChatRequest | null>(null);
  const [seen, setSeen] = useState(state.messages.length);
  const content = useRef<HTMLElement>(null);
  const index = useGameIndexData(state.patch, state.client !== 'offline');

  useEffect(() => api.onNavigate(page => { if (page === 'match') go({ page: 'match' }); }), [go]);
  useEffect(() => { content.current?.scrollTo({ top: 0 }); }, [route]);
  useEffect(() => { if (chatOpen) setSeen(state.messages.length); }, [chatOpen, state.messages.length]);
  const toggleChat = () => setChatOpen(open => { writeStorage('chatOpen', open ? '0' : '1'); return !open; });
  const ask = useCallback((next: Omit<ChatRequest, 'at'>) => { setChatOpen(true); setRequest({ ...next, at: Date.now() }); }, []);

  return (
    <GameIndexContext.Provider value={index}>
      <RouterContext.Provider value={{ route, go, back, canBack: stack.length > 1 }}>
        <div className="shell">
          <TopBar state={state} chatOpen={chatOpen} unread={state.messages.length > seen} onToggleChat={toggleChat} />
          <NavBar state={state} />
          <main ref={content} className={`content${chatOpen ? ' with-chat' : ''}`}><Page route={route} state={state} ask={ask} /></main>
        </div>
        {chatOpen && <Chat state={state} onClose={toggleChat} request={request} />}
        <ReadyCheckModal state={state} />
        <Toast message={localError ?? state.error} local={localError !== null} onDismissLocal={onDismissLocal} />
      </RouterContext.Provider>
    </GameIndexContext.Provider>
  );
}

export function App() {
  const state = useAppState();
  const [localError, setLocalError] = useState<string | null>(null);
  // The intro plays once per run of the app: the page stays loaded while the window hides in the tray.
  const [introDone, setIntroDone] = useState(false);
  const run = useCallback<Run>(action => {
    setLocalError(null);
    action().catch(error => setLocalError(errorText(error)));
  }, []);
  const theme = state?.settings.theme ?? 'dark';
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  if (!state) return <div className="window-drag" aria-hidden="true" />;
  // The GoFlowOS theme in its dark mode; the colours are the app's own (theme.css).
  return (
    <ThemeProvider mode="dark">
      <div className="backdrop" aria-hidden="true" />
      <RunContext.Provider value={run}>
        {state.settings.introVideo && !introDone
          ? <IntroGate onDone={() => setIntroDone(true)} />
          : <Shell state={state} localError={localError} onDismissLocal={() => setLocalError(null)} />}
      </RunContext.Provider>
    </ThemeProvider>
  );
}
