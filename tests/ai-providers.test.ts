import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeAssistant, claudeArgs, claudeEnv } from '../src/main/ai/claude-cli';
import { GeminiAssistant, geminiReply } from '../src/main/ai/gemini-cli';
import { locateClaude, locateGemini } from '../src/main/ai/locate';
import { AiProviders, claudeAccount, codexAccount, terminalCommand, type ProviderDeps } from '../src/main/ai/providers';
import { assistantInstructions } from '../src/main/codex/assistant';
import type { LocateDeps } from '../src/main/codex/locate';

function files(existing: string[], env: Record<string, string>, versions: string[] = []): LocateDeps {
  const set = new Set(existing.map(file => path.normalize(file)));
  return { env, isFile: async file => set.has(path.normalize(file)), newestDirs: async dir => versions.map(version => path.join(dir, version)) };
}

describe('finding the installed assistants', () => {
  const home = 'C:/Users/me';
  const roaming = 'C:/Users/me/AppData/Roaming';

  it('finds Claude Code on PATH, skipping the desktop app that shares its name', async () => {
    const app = path.join('C:/Program Files/WindowsApps/Claude_1', 'claude.exe');
    const cli = path.join('C:/tools', 'claude.exe');
    const env = { PATH: `C:/Program Files/WindowsApps/Claude_1${path.delimiter}C:/tools`, USERPROFILE: home };
    expect(await locateClaude(files([app, cli], env))).toBe(cli);
    expect(await locateClaude(files([app], env))).toBeNull();
  });

  it('finds Claude Code where its installer puts it, then the copy the desktop app keeps', async () => {
    const installed = path.join(home, '.local', 'bin', 'claude.exe');
    const bundled = path.join(roaming, 'Claude', 'claude-code', '2.1.353', 'claude.exe');
    expect(await locateClaude(files([installed, bundled], { USERPROFILE: home, APPDATA: roaming }, ['2.1.353']))).toBe(installed);
    expect(await locateClaude(files([bundled], { USERPROFILE: home, APPDATA: roaming }, ['2.1.353']))).toBe(bundled);
    expect(await locateClaude(files([], { USERPROFILE: home, APPDATA: roaming }, ['2.1.353']))).toBeNull();
  });

  it('finds the desktop app copy one folder down, newest version first', async () => {
    const root = path.join(roaming, 'Claude', 'claude-code');
    const newest = path.join(root, '2.1.355');
    const older = path.join(root, '2.1.353');
    const nested = path.join(newest, '3a052a0fad0a', 'claude.exe');
    const direct = path.join(older, 'claude.exe');
    const dirs: Record<string, string[]> = { [root]: [newest, older], [newest]: [path.join(newest, '3a052a0fad0a')] };
    const deps = (existing: string[]): LocateDeps => ({ ...files(existing, { USERPROFILE: home, APPDATA: roaming }), newestDirs: async dir => dirs[path.normalize(dir)] ?? [] });
    expect(await locateClaude(deps([nested, direct]))).toBe(nested);
    expect(await locateClaude(deps([direct]))).toBe(direct);
  });

  it('finds the Gemini CLI as the shim npm installs', async () => {
    const shim = path.join(roaming, 'npm', 'gemini.cmd');
    expect(await locateGemini(files([shim], { APPDATA: roaming, PATH: 'C:/other' }))).toBe(shim);
    expect(await locateGemini(files([], { APPDATA: roaming }))).toBeNull();
  });
});

describe('sign-in status', () => {
  it('reads what each program says about its sign-in', () => {
    expect(codexAccount({ code: 0, output: 'Logged in using ChatGPT\n' })).toEqual({ signedIn: true, account: 'Conta ChatGPT' });
    expect(codexAccount({ code: 1, output: 'Not logged in\n' })).toEqual({ signedIn: false, account: null });
    expect(codexAccount({ code: 0, output: 'Logged in using an API key - sk-***\n' }).signedIn).toBe(false);
    expect(claudeAccount({ code: 0, output: '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"max","email":"x@y.z"}' })).toEqual({ signedIn: true, account: 'Assinatura Max' });
    expect(claudeAccount({ code: 0, output: '{"loggedIn":true,"authMethod":"console"}' })).toEqual({ signedIn: true, account: 'Console da Anthropic (cobrado por uso)' });
    expect(claudeAccount({ code: 1, output: '{"loggedIn":false}' })).toEqual({ signedIn: false, account: null });
    expect(claudeAccount({ code: 1, output: 'erro' })).toEqual({ signedIn: false, account: null });
    expect(claudeAccount({ code: 0, output: 'aviso\n{"loggedIn":true,"authMethod":"claude.ai"}\naviso no fim' })).toEqual({ signedIn: true, account: 'Assinatura Claude' });
  });

  function deps(installed: Partial<Record<'codex' | 'claude' | 'gemini', string>>, google = false) {
    const opened: string[] = [];
    const value: ProviderDeps = {
      locate: { codex: async () => installed.codex ?? null, claude: async () => installed.claude ?? null, gemini: async () => installed.gemini ?? null },
      run: async (command, args) => {
        if (command === 'claude.exe' && args.join(' ') === 'auth status') return { code: 0, output: '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro"}' };
        if (command === 'codex.exe' && args.join(' ') === 'login status') return { code: 1, output: 'Not logged in' };
        throw new Error('comando inesperado');
      },
      exists: async file => google && path.normalize(file) === path.normalize('C:/Users/me/.gemini/oauth_creds.json'),
      home: 'C:/Users/me',
      openTerminal: (command, args) => { opened.push([command, ...args].join(' ')); },
      openExternal: async url => { opened.push(url); },
    };
    return { providers: new AiProviders(value), opened };
  }

  it('lists the three assistants with what this PC has', async () => {
    const { providers } = deps({ codex: 'codex.exe', claude: 'claude.exe' });
    expect(await providers.status()).toEqual([
      { provider: 'codex', name: 'Codex', model: 'GPT-6 Luna', signInWith: 'conta ChatGPT', installed: true, signedIn: false, account: null },
      { provider: 'claude', name: 'Claude', model: 'Sonnet 5.6', signInWith: 'conta Claude', installed: true, signedIn: true, account: 'Assinatura Pro' },
      { provider: 'gemini', name: 'Gemini', model: 'Gemini CLI', signInWith: 'conta Google', installed: false, signedIn: false, account: null },
    ]);
    expect((await deps({ gemini: 'gemini.cmd' }, true).providers.status())[2]).toMatchObject({ installed: true, signedIn: true, account: 'Conta Google' });
    // No status command there: without the sign-in's file, the app cannot tell.
    expect((await deps({ gemini: 'gemini.cmd' }).providers.status())[2]).toMatchObject({ installed: true, signedIn: null });
  });

  it("opens each program's own sign-in, and its download page when it is missing", async () => {
    const { providers, opened } = deps({ codex: 'codex.exe', claude: 'claude.exe', gemini: 'gemini.cmd' });
    await providers.signIn('codex');
    await providers.signIn('claude');
    await providers.signIn('gemini');
    expect(opened).toEqual(['codex.exe login', 'claude.exe auth login', 'gemini.cmd']);
    const none = deps({});
    await expect(none.providers.signIn('claude')).rejects.toThrow('Claude não foi encontrado');
    await none.providers.installPage('gemini');
    expect(none.opened).toEqual(['https://github.com/google-gemini/gemini-cli']);
  });

  it('builds the terminal command with the program quoted', () => {
    expect(terminalCommand('C:\\Program Files\\x\\claude.exe', ['auth', 'login'])).toBe('"start "LeagueParca" cmd /k ""C:\\Program Files\\x\\claude.exe" auth login""');
  });
});

describe('Claude through the installed Claude Code', () => {
  const fake = path.join(__dirname, 'fixtures', 'fake-claude.mjs');
  const started: ClaudeAssistant[] = [];
  const claude = (onClosed?: () => void, timeoutMs?: number) => {
    const assistant = new ClaudeAssistant(process.execPath, os.tmpdir(), onClosed, [fake], timeoutMs);
    started.push(assistant);
    return assistant;
  };
  afterEach(() => { for (const assistant of started.splice(0)) assistant.stop(); });

  it('runs Sonnet 5.6 at high effort with the Parça instructions, web search only and none of the user setup', () => {
    const value = (flag: string) => claudeArgs[claudeArgs.indexOf(flag) + 1];
    expect(value('--model')).toBe('claude-sonnet-5-6');
    expect(value('--effort')).toBe('high');
    expect(value('--system-prompt')).toBe(assistantInstructions);
    expect(value('--tools')).toBe('WebSearch');
    expect(value('--permission-mode')).toBe('dontAsk');
    expect(claudeArgs).toEqual(expect.arrayContaining(['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence']));
  });

  it('uses only its own sign-in: keys and endpoints of the environment stay out', () => {
    expect(claudeEnv({ PATH: 'x', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_ENTRYPOINT: 'e', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: 'd' })).toEqual({ PATH: 'x', CLAUDE_CONFIG_DIR: 'd' });
  });

  it('keeps one process per conversation and starts another after a reset', async () => {
    const assistant = claude();
    const first = await assistant.ask('oi');
    const second = await assistant.ask('de novo');
    expect(first).toMatch(/^turno 1 \(pid \d+\): oi$/);
    expect(second).toMatch(/^turno 2 /);
    expect(second.match(/pid \d+/)?.[0]).toBe(first.match(/pid \d+/)?.[0]);
    assistant.reset();
    const fresh = await assistant.ask('oi');
    expect(fresh).toMatch(/^turno 1 /);
    expect(fresh.match(/pid \d+/)?.[0]).not.toBe(first.match(/pid \d+/)?.[0]);
  });

  it('sends the screenshot with the question and refuses a second question meanwhile', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'parca-test-'));
    try {
      const image = path.join(directory, 'tela.png');
      await writeFile(image, Buffer.from('abc'));
      const assistant = claude();
      const answer = assistant.ask('olhe', image);
      await expect(assistant.ask('outra')).rejects.toThrow('Aguarde a resposta atual');
      expect(() => assistant.reset()).toThrow('Aguarde');
      expect(await answer).toContain(`olhe + image/png ${Buffer.from('abc').toString('base64')}`);
      await expect(assistant.ask('olhe', path.join(directory, 'tela.bmp'))).rejects.toThrow('Formato de imagem');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it('says to sign in again when the sign-in ran out, and passes other failures on', async () => {
    const assistant = claude();
    await expect(assistant.ask('login')).rejects.toThrow('O login do Claude expirou');
    await expect(assistant.ask('limite')).rejects.toThrow('Claude: Usage limit reached');
    expect(await assistant.ask('ainda aqui')).toContain('ainda aqui');
  });

  it('fails the question when the process ends or never answers', async () => {
    let closed = 0;
    const assistant = claude(() => { closed++; });
    await expect(assistant.ask('sair')).rejects.toThrow('O Claude foi encerrado: falha interna');
    expect(closed).toBe(1);
    const slow = claude(() => { closed++; }, 300);
    await expect(slow.ask('calar')).rejects.toThrow('demorou demais');
    expect(closed).toBe(2);
  });
});

describe('Gemini through the Gemini CLI', () => {
  const ok = (response: string) => ({ code: 0, stdout: JSON.stringify({ response, stats: {} }), stderr: '' });

  it('reads the answer of the JSON output and names a missing sign-in', () => {
    expect(geminiReply({ code: 0, stdout: `Aviso\n${JSON.stringify({ response: ' Jogue recuado. ' })}\n`, stderr: '' })).toBe('Jogue recuado.');
    expect(() => geminiReply({ code: 1, stdout: JSON.stringify({ error: { message: 'Please set an Auth method' } }), stderr: '' })).toThrow('não está conectado à sua conta Google');
    expect(() => geminiReply({ code: 1, stdout: '', stderr: 'quota exceeded' })).toThrow('Gemini: quota exceeded');
    expect(() => geminiReply(ok(''))).toThrow('sem texto');
  });

  it('carries the instructions and the conversation in each question, and forgets it on reset', async () => {
    const prompts: string[] = [];
    const assistant = new GeminiAssistant(async prompt => { prompts.push(prompt); return ok(`resposta ${prompts.length}`); }, 'C:/parca');
    expect(await assistant.ask('Como jogo de Lux?')).toBe('resposta 1');
    await assistant.ask('E contra Zed?');
    expect(prompts[0]).toBe(`[Instruções]\n${assistantInstructions}\n\n[Pergunta atual]\nComo jogo de Lux?`);
    expect(prompts[1]).toContain('[Conversa até aqui]\nUsuário: Como jogo de Lux?\n\nParça: resposta 1\n\n[Pergunta atual]\nE contra Zed?');
    assistant.reset();
    await assistant.ask('Nova');
    expect(prompts[2]).not.toContain('Lux');
  });

  it('puts the screenshot in its workspace for the question and removes it after', async () => {
    const calls: string[] = [];
    const filesystem = { copy: async (from: string, to: string) => { calls.push(`copy ${path.basename(from)} -> ${path.normalize(to)}`); }, remove: async (file: string) => { calls.push(`remove ${path.normalize(file)}`); } };
    const assistant = new GeminiAssistant(async prompt => { calls.push(prompt.split('[Pergunta atual]\n')[1]); return ok('Pegue a do meio.'); }, 'C:/parca', filesystem);
    expect(await assistant.ask('Qual carta?', 'C:/temp/x/capture.png')).toBe('Pegue a do meio.');
    const copy = path.normalize('C:/parca/tela.png');
    expect(calls).toEqual([`copy capture.png -> ${copy}`, 'Qual carta?\n\n@tela.png', `remove ${copy}`]);
  });

  it('keeps a failed question out of the conversation', async () => {
    let fail = true;
    const prompts: string[] = [];
    const assistant = new GeminiAssistant(async prompt => { prompts.push(prompt); return fail ? { code: 1, stdout: '', stderr: 'rede' } : ok('ok'); }, 'C:/parca');
    await expect(assistant.ask('primeira')).rejects.toThrow('Gemini: rede');
    fail = false;
    await assistant.ask('segunda');
    expect(prompts[1]).not.toContain('primeira');
  });
});
