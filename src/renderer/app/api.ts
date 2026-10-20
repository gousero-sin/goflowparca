import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AppState, GameIndex, LeagueParcaApi } from '../../shared/contracts';

declare global { interface Window { leagueParca: LeagueParcaApi } }

export const api = window.leagueParca;

/** Latest state published by the main process; null until the first one arrives. */
export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    const unsubscribe = api.onState(setState);
    api.getState().then(setState).catch(() => undefined);
    return unsubscribe;
  }, []);
  return state;
}

/** Message of a failed IPC call, without Electron's "Error invoking remote method" prefix. */
export function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

/** Runs a user action; a failure shows up in the toast. */
export type Run = (action: () => Promise<unknown>) => void;
export const RunContext = createContext<Run>(action => { void action(); });
export const useRun = () => useContext(RunContext);

/** Page data kept for the session: going back to a page shows it at once, refreshed when older than `maxAge`. */
const cache = new Map<string, { at: number; value: unknown }>();

export function invalidate(prefix: string): void {
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
}

export type Query<T> = { data: T | null; error: string | null; loading: boolean; reload(): void };

/** `key` null: nothing to load (yet). */
export function useQuery<T>(key: string | null, load: () => Promise<T>, maxAge = 60_000): Query<T> {
  const initial = key ? cache.get(key) : undefined;
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: (initial?.value as T) ?? null, error: null, loading: Boolean(key) && !initial });
  const [version, setVersion] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    if (!key) { setState({ data: null, error: null, loading: false }); return; }
    const hit = cache.get(key);
    if (hit) setState({ data: hit.value as T, error: null, loading: false });
    if (hit && version === 0 && Date.now() - hit.at < maxAge) return;
    let alive = true;
    if (!hit) setState({ data: null, error: null, loading: true });
    loader.current()
      .then(value => { cache.set(key, { at: Date.now(), value }); if (alive) setState({ data: value, error: null, loading: false }); })
      .catch(error => { if (alive) setState(current => ({ data: current.data, error: errorText(error), loading: false })); });
    return () => { alive = false; };
  }, [key, version, maxAge]);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  return { ...state, reload };
}

export const emptyIndex: GameIndex = { patch: null, champions: [], items: {}, perks: {}, styles: {}, spells: {}, augments: {} };
/** Names and icons of the game's objects, loaded once and again when the patch changes. */
export const GameIndexContext = createContext<GameIndex>(emptyIndex);
export const useGameIndex = () => useContext(GameIndexContext);

/** parca:// URL of a client asset path. */
export const assetSrc = (path: string | null | undefined): string | null => (path ? api.assetUrl(path) : null);

export function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writeStorage(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* Optional convenience. */ }
}
