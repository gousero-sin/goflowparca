import { describe, expect, it } from 'vitest';
import { clientChanges } from '../src/main/client-changes';
import type { ClientState } from '../src/shared/contracts';

describe('clientChanges', () => {
  it('reacts once to entering a match even when the reaction publishes the state again', () => {
    const reactions: Array<[ClientState, ClientState]> = [];
    let client: ClientState = 'champ-select';
    // Like main.ts: the reaction to "in-game" updates the state (clearLive), which publishes again.
    const publish = (): void => track(client);
    const track = clientChanges((next, previous) => { reactions.push([next, previous]); publish(); publish(); });
    publish();
    client = 'in-game';
    expect(() => publish()).not.toThrow();
    expect(reactions).toEqual([['champ-select', 'offline'], ['in-game', 'champ-select']]);
    client = 'connected';
    publish();
    expect(reactions.at(-1)).toEqual(['connected', 'in-game']);
  });
});
