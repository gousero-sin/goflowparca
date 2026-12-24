import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { assistantInstructions } from '../codex/assistant';

export const claudeModel = 'claude-sonnet-5-6';
/** Better reasoning over speed. Fixed for the process, so the per-question effort of `ask` does not apply here. */
export const claudeEffort = 'high';

/**
 * Claude Code without its interface, as one process per conversation: questions go in and answers
 * come out as JSON lines. The Parça's own instructions replace Claude Code's, web search is its only
 * tool, nothing asks for permission, and the user's own setup (CLAUDE.md, plugins, hooks, MCP
 * servers) stays out. The conversation is not saved among the user's Claude Code sessions.
 */
export const claudeArgs = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--model', claudeModel, '--effort', claudeEffort,
  '--system-prompt', assistantInstructions,
  '--tools', 'WebSearch', '--allowedTools', 'WebSearch', '--permission-mode', 'dontAsk',
  '--safe-mode', '--strict-mcp-config', '--no-session-persistence',
];

/**
 * The environment Claude Code runs in. Only its own sign-in counts for the Parça: an API key or another
 * endpoint in the environment, or the settings of a Claude session this app was started from, stay out.
 */
export function claudeEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDECODE$)/i.test(key)));
}

const imageTypes: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
type Content = Array<{ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }>;
/** The end of a turn, as Claude Code reports it. A failed request also comes as a result, with `is_error`. */
type Result = { type?: string; is_error?: boolean; result?: unknown; api_error_status?: unknown };
type Pending = { resolve(text: string): void; reject(error: Error): void; timer: NodeJS.Timeout };

const signedOut = /authenticat|not logged in|log ?in|oauth/i;
/** What Claude Code said went wrong, in the user's terms. */
export function claudeError(result: Result): Error {
  const text = typeof result.result === 'string' ? result.result.trim() : '';
  if (result.api_error_status === 401 || signedOut.test(text)) return new Error('O login do Claude expirou ou não foi feito. Abra “Conectar o Parça” e entre de novo.');
  return new Error(text ? `Claude: ${text.slice(0, 300)}` : 'O Claude não concluiu a resposta.');
}

export class ClaudeAssistant {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending: Pending | null = null;
  /** A question is on its way or being answered. */
  private active = false;
  private errors = '';

  /** `onClosed`: the process ended, and the conversation with it. */
  constructor(
    private readonly command: string, private readonly cwd: string, private readonly onClosed: () => void = () => undefined,
    private readonly args: string[] = claudeArgs, private readonly timeoutMs = 180_000,
  ) {}

  /** Drops the current conversation; the next question starts a fresh one. */
  reset(): void {
    if (this.active) throw new Error('Aguarde a resposta atual.');
    this.stop();
  }

  stop(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
    this.fail(new Error('A conversa com o Claude foi encerrada.'));
  }

  async ask(text: string, imagePath?: string): Promise<string> {
    if (this.active) throw new Error('Aguarde a resposta atual antes de enviar outra pergunta.');
    this.active = true;
    try {
      const content: Content = [{ type: 'text', text }];
      if (imagePath) {
        const type = imageTypes[path.extname(imagePath).toLowerCase()];
        if (!type) throw new Error('Formato de imagem não suportado.');
        content.push({ type: 'image', source: { type: 'base64', media_type: type, data: (await readFile(imagePath)).toString('base64') } });
      }
      return await this.send(content);
    } finally { this.active = false; }
  }

  private send(content: Content): Promise<string> {
    const child = this.child ?? this.start();
    return new Promise<string>((resolve, reject) => {
      // A turn that never ends: the process is of no more use, and neither is its conversation.
      const timer = setTimeout(() => { this.fail(new Error('O Claude demorou demais para responder.')); this.stop(); this.onClosed(); }, this.timeoutMs);
      this.pending = { resolve, reject, timer };
      child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`, error => { if (error) this.fail(new Error('Não foi possível falar com o Claude.')); });
    });
  }

  private start(): ChildProcessWithoutNullStreams {
    const child = spawn(this.command, this.args, { cwd: this.cwd, env: claudeEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    this.errors = '';
    child.stderr.on('data', (data: Buffer) => { this.errors = (this.errors + data.toString('utf8')).slice(-600); });
    child.stdin.on('error', () => undefined); // A process that ended: its exit reports it.
    readline.createInterface({ input: child.stdout }).on('line', line => this.read(line));
    const closed = (reason: string) => {
      if (this.child !== child) return;
      this.child = null;
      this.fail(new Error(reason));
      this.onClosed();
    };
    child.on('error', error => closed(`Não foi possível iniciar o Claude: ${error.message}`));
    child.on('exit', () => closed(this.errors.trim().split('\n')[0] ? `O Claude foi encerrado: ${this.errors.trim().split('\n')[0].slice(0, 200)}` : 'O processo do Claude foi encerrado.'));
    return child;
  }

  private read(line: string): void {
    let event: Result;
    try { event = JSON.parse(line) as Result; }
    catch { return; }
    if (event?.type !== 'result' || !this.pending) return;
    const { resolve, reject, timer } = this.pending;
    this.pending = null;
    clearTimeout(timer);
    if (event.is_error) reject(claudeError(event));
    else resolve((typeof event.result === 'string' ? event.result.trim() : '') || 'O Claude concluiu a resposta sem texto.');
  }

  private fail(error: Error): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    clearTimeout(pending.timer);
    pending.reject(error);
  }
}
