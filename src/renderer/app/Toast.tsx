import { X } from 'lucide-react';
import { FlowMotion, FlowNotification } from 'goflow-core';
import { api, useRun } from './api';
import { IconButton } from './ui';

/** Errors: a failed click (local) or the main process error (shared with the tray). */
export function Toast({ message, local, onDismissLocal }: { message: string | null; local: boolean; onDismissLocal(): void }) {
  const run = useRun();
  if (!message) return null;
  return (
    <FlowMotion preset="rise" className="toast" role="alert">
      <FlowNotification type="error" message={
        <span className="row"><span className="spacer">{message}</span><IconButton label="Fechar" onClick={() => (local ? onDismissLocal() : run(() => api.dismissError()))}><X size={15} /></IconButton></span>
      } />
    </FlowMotion>
  );
}
