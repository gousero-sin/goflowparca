import { describe, expect, it } from 'vitest';
import { defaultSettings, initialState } from '../src/shared/contracts';

describe('initialState', () => {
  it('starts offline, with Autoaccept on like the saved default', () => {
    expect(initialState().client).toBe('offline');
    expect(initialState().autoaccept).toBe(true);
    expect(defaultSettings().autoaccept).toBe(true);
    expect(initialState().queues).toEqual([]);
    expect(initialState()).toMatchObject({ suggestion: null, live: null, scouting: null, lastGameId: null, stats: { games: 0, collecting: false } });
  });
});
