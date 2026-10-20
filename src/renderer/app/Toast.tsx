import { X } from 'lucide-react';
import { api, useRun } from './api';

/** Errors: a failed click (local) or the main process error (shared with the tray). */
export function Toast({ message, local, onDismissLocal }: { message: string | null; local: boolean; onDismissLocal(): void }) {
  const run = useRun();
  if (!message) return null;
  return (
    <div className="toast" role="alert">
      <span>{message}</span>
      <button className="icon-btn" type="button" title="Fechar" aria-label="Fechar" onClick={() => (local ? onDismissLocal() : run(() => api.dismissError()))}><X size={15} /></button>
    </div>
  );
}
