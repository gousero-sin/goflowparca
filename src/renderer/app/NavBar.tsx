import { BarChart3, BookMarked, Home, Layers, Sparkles, Swords, Trophy, UserRound, Users, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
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

export function NavBar({ state }: { state: AppState }) {
  const { route, go } = useRouter();
  const current = navTab(route);
  const live = state.client === 'champ-select' || state.client === 'in-game';
  return (
    <nav className="subnav" aria-label="Seções">
      <span className="subnav-game"><Zap size={15} />League of Legends</span>
      {items.map(item => (
        <button key={item.id} type="button" aria-current={current === item.id ? 'page' : undefined} onClick={() => go(item.route)}>
          {item.icon}{item.label}{item.id === 'match' && live && <span className="live-dot" aria-label="ao vivo" />}
        </button>
      ))}
    </nav>
  );
}
