import { describe, expect, it } from 'vitest';
import { initialState } from '../src/shared/contracts';

describe('initialState', () => {
  it('starts offline with autoaccept disabled', () => {
    expect(initialState().client).toBe('offline');
    expect(initialState().autoaccept).toBe(false);
    expect(initialState().queues).toEqual([]);
  });
});
