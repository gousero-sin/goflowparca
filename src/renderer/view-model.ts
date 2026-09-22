import type { AppState } from '../shared/contracts';

export function queueControls(state: AppState, chosenQueueId: number | null): { canChoose: boolean; canStart: boolean; canAutoaccept: boolean } {
  const canChoose = state.client === 'connected' && !state.busy;
  return {
    canChoose,
    canStart: canChoose && chosenQueueId !== null && state.queues.some(queue => queue.id === chosenQueueId && queue.available),
    canAutoaccept: !state.busy && ['queueing', 'ready-check'].includes(state.client) && state.selectedQueueId !== null,
  };
}
