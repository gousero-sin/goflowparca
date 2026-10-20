import { createContext, useContext } from 'react';
import type { Position, QueueGroup } from '../../shared/contracts';

export type Route =
  | { page: 'home' }
  | { page: 'match' }
  | { page: 'champions'; group?: QueueGroup }
  | { page: 'champion'; id: number; group?: QueueGroup; position?: Position | null }
  | { page: 'tierlist'; group?: QueueGroup; position?: Position | null }
  | { page: 'mode'; group: 'mayhem' | 'arena' }
  | { page: 'builds' }
  | { page: 'profile'; puuid?: string; riotId?: string }
  | { page: 'game'; gameId: number; puuid?: string }
  | { page: 'overlays' }
  | { page: 'settings' };

export type Router = { route: Route; go(route: Route): void; back(): void; canBack: boolean };
export const RouterContext = createContext<Router>({ route: { page: 'home' }, go: () => undefined, back: () => undefined, canBack: false });
export const useRouter = () => useContext(RouterContext);

/** The tab of the navigation bar a route belongs to. */
export function navTab(route: Route): string {
  switch (route.page) {
    case 'champion': return 'champions';
    case 'game': return 'profile';
    case 'mode': return route.group;
    default: return route.page;
  }
}
