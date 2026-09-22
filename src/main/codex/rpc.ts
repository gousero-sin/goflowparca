type Pending = { resolve(value: unknown): void; reject(error: Error): void };
type Listener = (method: string, params: unknown) => void;
import { StringDecoder } from 'node:string_decoder';

export class CodexRpc {
  private nextId = 1;
  private buffer = '';
  private decoder = new StringDecoder('utf8');
  private pending = new Map<number, Pending>();
  private listeners = new Set<Listener>();

  constructor(private readonly write: (line: string) => void) {}

  request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.write(JSON.stringify({ id, method, params }) + '\n'); }
      catch (error) { this.pending.delete(id); reject(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  notify(method: string, params: unknown): void {
    this.write(JSON.stringify({ method, params }) + '\n');
  }

  feed(chunk: Buffer): void {
    this.buffer += this.decoder.write(chunk);
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line) this.handleLine(line);
      newline = this.buffer.indexOf('\n');
    }
  }

  onNotification(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    for (const listener of this.listeners) listener('server/closed', { message: error.message });
  }

  private handleLine(line: string): void {
    let message: { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message?: string } };
    try { message = JSON.parse(line); }
    catch { this.failAll(new Error('Resposta inválida do Codex.')); return; }
    if (typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'Erro do Codex.'));
      else pending.resolve(message.result);
      return;
    }
    if (message.method) for (const listener of this.listeners) listener(message.method, message.params);
  }
}
