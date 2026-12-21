import { BarChart3, BookMarked, Home, Layers, Sparkles, Swords, Trophy, UserRound, Users, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { WaveBar } from 'goflow-core';
import type { AppState } from '../../shared/contracts';
import { navTab, useRouter, type Route } from './router';

const items: Array<{ id: string; label: string; icon: ReactNode; route: Route }> = [
  { id: 'home', label: 'Início', icon: <Home size={15} />, route: { page: 'home' } },
  { id: 'match', label: 'Partida', icon: <Swords size={15} />, route: { page: 'match' } },
  { id: 'champions', label: 'Campeões', icon: <Users size={15} />, route: { page: 'champions' } },
  { id: 'tierlist', label: 'Tier List', icon: <BarChart3 size={15} />, route: { page: 'tierlist' } },
  { id: 'mayhem', label: 'ARAM: Desordem', icon: <Sparkles size={15} />, route: { page: 'mode', group: 'mayhem' } },
  { id: 'arena', label: 'Arena', icon: <Trophy size={15} />, route: { page: 'mode', group: 'arena' } },
  { id: 'builds', label: 'Builds', icon: <BookMarked size={15} />, route: { page: 'builds' } },
  { id: 'profile', label: 'Perfil', icon: <UserRound size={15} />, route: { page: 'profile' } },
  { id: 'overlays', label: 'Overlays', icon: <Layers size={15} />, route: { page: 'overlays' } },
];

/** The sections of the app, on the GoFlowOS wave bar. */
export function NavBar({ state }: { state: AppState }) {
  const { route, go } = useRouter();
  const live = state.client === 'champ-select' || state.client === 'in-game';
  return (
    <div className="subnav">
      <span className="subnav-game"><Zap size={15} />League of Legends</span>
      <WaveBar activeId={navTab(route)} onSelect={id => { const item = items.find(entry => entry.id === id); if (item) go(item.route); }}
        items={items.map(item => ({ id: item.id, label: item.label, icon: item.id === 'match' && live ? <>{item.icon}<span className="live-dot" aria-label="ao vivo" /></> : item.icon }))} />
    </div>
  );
}
