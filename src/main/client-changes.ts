import type { ClientState } from '../shared/contracts';

/**
 * Calls `onChange` once per change of the client state. The change is recorded before `onChange`
 * runs, so when the reaction updates the state again (and publishes it), that nested publish does
 * not see the same change and react to it again, recursively, until the call stack overflows.
 */
export function clientChanges(onChange: (next: ClientState, previous: ClientState) => void): (client: ClientState) => void {
  let last: ClientState = 'offline';
  return client => {
    if (client === last) return;
    const previous = last;
    last = client;
    onChange(client, previous);
  };
}
