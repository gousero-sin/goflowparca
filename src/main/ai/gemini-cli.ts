import { spawn } from 'node:child_process';
import { copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { assistantInstructions } from '../codex/assistant';

type Run = (prompt: string) => Promise<{ code: number | null; stdout: string; stderr: string }>;
type Files = { copy(from: string, to: string): Promise<void>; remove(file: string): Promise<void> };
const diskFiles: Files = { copy: (from, to) => copyFile(from, to), remove: file => rm(file, { force: true }) };
type Turn = { user: string; reply: string };

/** Turns sent back with each question: the first (it carries the rune and item catalog) and the latest ones. */
const keptTurns = 8;
const maxPrompt = 200_000;

/**
 * The Gemini CLI answers one question per run (`--output-format json`, the question on stdin), signed
 * in with the user's Google account. It keeps no conversation between runs, so each question carries
 * the Parça's instructions and the conversation so far. Its tools that need approval stay unapproved.
 */
export function geminiRunner(command: string, cwd: string, timeoutMs = 180_000): Run {
  return prompt => new Promise((resolve, reject) => {
    const args = ['--output-format', 'json'];
    // npm installs it as a .cmd shim, which only cmd.exe runs. Nothing the user typed goes on the command line.
    const shim = /\.(cmd|bat)$/i.test(command);
    const child = shim
      ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${command}" ${args.map(arg => (/[\s"]/.test(arg) ? `"${arg}"` : arg)).join(' ')}"`], { cwd, windowsHide: true, windowsVerbatimArguments: true })
      : spawn(command, args, { cwd, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('O Gemini demorou demais para responder.')); }, timeoutMs);
    child.stdout.on('data', (data: Buffer) => { stdout += data.toString('utf8'); });
    child.stderr.on('data', (data: Buffer) => { stderr = (stderr + data.toString('utf8')).slice(-2000); });
    child.stdin.on('error', () => undefined);
    child.on('error', error => { clearTimeout(timer); reject(new Error(`Não foi possível iniciar o Gemini: ${error.message}`)); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.stdin.end(prompt, 'utf8');
  });
}

const signedOut = /auth|login|credential|sign.?in/i;
/** The answer in the CLI's JSON output; it may print notices around the object. */
export function geminiReply(output: { code: number | null; stdout: string; stderr: string }): string {
  const start = output.stdout.indexOf('{');
  const end = output.stdout.lastIndexOf('}');
  let parsed: { response?: unknown; error?: { message?: unknown } | null } | null = null;
  if (start >= 0 && end > start) {
    try { parsed = JSON.parse(output.stdout.slice(start, end + 1)); }
    catch { parsed = null; }
  }
  const problem = typeof parsed?.error?.message === 'string' ? parsed.error.message : output.code === 0 ? '' : output.stderr.trim().split('\n').pop() ?? '';
  if (parsed?.error || output.code !== 0) {
    if (signedOut.test(problem)) throw new Error('O Gemini não está conectado à sua conta Google. Abra “Conectar o Parça” e entre.');
    throw new Error(problem ? `Gemini: ${problem.slice(0, 300)}` : `O Gemini saiu com o código ${output.code}.`);
  }
  const text = typeof parsed?.response === 'string' ? parsed.response.trim() : '';
  if (!text) throw new Error('O Gemini concluiu a resposta sem texto.');
  return text;
}

export class GeminiAssistant {
  private turns: Turn[] = [];
  private active = false;

  /** `cwd`: the folder the CLI runs in, its workspace. */
  constructor(private readonly run: Run, private readonly cwd: string, private readonly files: Files = diskFiles) {}

  reset(): void {
    if (this.active) throw new Error('Aguarde a resposta atual.');
    this.turns = [];
  }

  async ask(text: string, imagePath?: string): Promise<string> {
    if (this.active) throw new Error('Aguarde a resposta atual antes de enviar outra pergunta.');
    this.active = true;
    try {
      // `@file` puts a file of the workspace in the question: the screenshot is copied there for this run.
      const name = imagePath ? `tela${path.extname(imagePath).toLowerCase() || '.png'}` : null;
      const copy = name ? path.join(this.cwd, name) : null;
      if (imagePath && copy) await this.files.copy(imagePath, copy);
      try {
        const reply = geminiReply(await this.run(this.prompt(name ? `${text}\n\n@${name}` : text)));
        this.turns.push({ user: text, reply });
        return reply;
      } finally { if (copy) await this.files.remove(copy).catch(() => undefined); }
    } finally { this.active = false; }
  }

  private prompt(question: string): string {
    const kept = this.turns.length > keptTurns ? [this.turns[0], ...this.turns.slice(1 - keptTurns)] : this.turns;
    const history = kept.map(turn => `Usuário: ${turn.user}\n\nParça: ${turn.reply}`).join('\n\n');
    const parts = [`[Instruções]\n${assistantInstructions}`];
    if (history) parts.push(`[Conversa até aqui]\n${history}`);
    parts.push(`[Pergunta atual]\n${question}`);
    const prompt = parts.join('\n\n');
    // Far too long a conversation: the instructions and the question alone.
    return prompt.length > maxPrompt ? [parts[0], parts[parts.length - 1]].join('\n\n') : prompt;
  }
}
