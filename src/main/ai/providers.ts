import path from 'node:path';
import { aiNames, type AiProvider, type AiStatus } from '../../shared/contracts';

/** Each assistant as the user reads it, and the page its program is downloaded from. */
export const aiProviders: Record<AiProvider, { name: string; model: string; signInWith: string; install: string }> = {
  codex: { ...aiNames.codex, install: 'https://openai.com/codex/' },
  claude: { ...aiNames.claude, install: 'https://claude.com/claude-code' },
  gemini: { ...aiNames.gemini, install: 'https://github.com/google-gemini/gemini-cli' },
};
export const isAiProvider = (value: unknown): value is AiProvider => typeof value === 'string' && Object.hasOwn(aiProviders, value);

/** How a program ended and everything it printed: Codex writes its status to stderr. */
type Output = { code: number | null; output: string };
export type ProviderDeps = {
  locate: Record<AiProvider, () => Promise<string | null>>;
  /** Runs a program to the end and returns what it printed (stdout, then stderr); rejects when it cannot run. */
  run(command: string, args: string[]): Promise<Output>;
  exists(file: string): Promise<boolean>;
  /** The user's home folder. */
  home: string;
  /** Opens a terminal window on a program, for the sign-ins that talk to the user there. */
  openTerminal(command: string, args: string[]): void;
  openExternal(url: string): Promise<void>;
};

const title = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `codex login status` prints one line, e.g. "Logged in using ChatGPT". */
export function codexAccount(output: Output): Pick<AiStatus, 'signedIn' | 'account'> {
  if (output.code !== 0 || !/logged in/i.test(output.output) || /not logged in/i.test(output.output)) return { signedIn: false, account: null };
  // The Parça's Codex only talks through a ChatGPT sign-in: an API key there does not count.
  return /chatgpt/i.test(output.output) ? { signedIn: true, account: 'Conta ChatGPT' } : { signedIn: false, account: 'Chave de API (o Parça usa o login do ChatGPT)' };
}

/** `claude auth status` prints JSON: loggedIn, authMethod ("claude.ai" for a subscription), subscriptionType. */
export function claudeAccount(output: Output): Pick<AiStatus, 'signedIn' | 'account'> {
  try {
    const status = JSON.parse(output.output.slice(output.output.indexOf('{'), output.output.lastIndexOf('}') + 1)) as { loggedIn?: unknown; authMethod?: unknown; subscriptionType?: unknown };
    if (status.loggedIn !== true) return { signedIn: false, account: null };
    if (status.authMethod === 'claude.ai') return { signedIn: true, account: typeof status.subscriptionType === 'string' && status.subscriptionType ? `Assinatura ${title(status.subscriptionType)}` : 'Assinatura Claude' };
    return { signedIn: true, account: 'Console da Anthropic (cobrado por uso)' };
  } catch { return { signedIn: output.code === 0 ? null : false, account: null }; }
}

/** The assistants the Parça can use: which are installed here, which are signed in, and their own sign-ins. */
export class AiProviders {
  constructor(private readonly deps: ProviderDeps) {}

  async status(): Promise<AiStatus[]> {
    return Promise.all((Object.keys(aiProviders) as AiProvider[]).map(provider => this.statusOf(provider)));
  }

  private async statusOf(provider: AiProvider): Promise<AiStatus> {
    const { name, model, signInWith } = aiProviders[provider];
    const base = { provider, name, model, signInWith };
    const command = await this.deps.locate[provider]().catch(() => null);
    if (!command) return { ...base, installed: false, signedIn: false, account: null };
    try {
      if (provider === 'codex') return { ...base, installed: true, ...codexAccount(await this.deps.run(command, ['login', 'status'])) };
      if (provider === 'claude') return { ...base, installed: true, ...claudeAccount(await this.deps.run(command, ['auth', 'status'])) };
      // The Gemini CLI has no status command: the file its Google sign-in leaves tells (its presence only, never its content).
      const signedIn = await this.deps.exists(path.join(this.deps.home, '.gemini', 'oauth_creds.json'));
      return { ...base, installed: true, signedIn: signedIn ? true : null, account: signedIn ? 'Conta Google' : null };
    } catch { return { ...base, installed: true, signedIn: null, account: null }; }
  }

  /** Each program signs in by itself, in a terminal window and the browser: the app never sees a password or a token. */
  async signIn(provider: AiProvider): Promise<void> {
    const command = await this.deps.locate[provider]().catch(() => null);
    if (!command) throw new Error(`${aiProviders[provider].name} não foi encontrado neste PC. Instale-o primeiro.`);
    if (provider === 'codex') this.deps.openTerminal(command, ['login']);
    else if (provider === 'claude') this.deps.openTerminal(command, ['auth', 'login']);
    // The Gemini CLI asks how to sign in when it opens: "Login with Google".
    else this.deps.openTerminal(command, []);
  }

  installPage(provider: AiProvider): Promise<void> {
    return this.deps.openExternal(aiProviders[provider].install);
  }
}

/**
 * The command line, for `cmd /d /s /c`, that opens a terminal window on a program and keeps it open
 * (so a sign-in that fails can be read). `args` are fixed words of this app, never user text.
 */
export function terminalCommand(command: string, args: string[]): string {
  return `"start "LeagueParca" cmd /k "${[`"${command}"`, ...args].join(' ')}""`;
}
