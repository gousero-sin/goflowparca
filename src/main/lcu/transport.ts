import https from 'node:https';

export type LcuCredentials = { pid: number; port: number; password: string };
/** `timeout` in ms; client calls answer in milliseconds, so 3 s unless the caller knows better. */
export type LcuRequest = { url: string; method: string; headers: Record<string, string>; body?: string; timeout?: number };
export type LcuResponse = { status: number; body: string; raw?: Buffer };
export type SendLcuRequest = (request: LcuRequest) => Promise<LcuResponse>;
export type LcuOptions = { timeout?: number };

/**
 * Calls the client answers from Riot's servers, not from memory: in a live client a stranger's match
 * list took 7–8 s and my own about 3 s. They get this long instead of the usual 3 s.
 */
export const remoteTimeout = 20_000;

export function parseLockfile(raw: string): LcuCredentials {
  const parts = raw.trim().split(':');
  if (parts.length !== 5 || parts[0] !== 'LeagueClient' || parts[4] !== 'https') {
    throw new Error('Arquivo lockfile do League inválido.');
  }
  const pid = Number(parts[1]);
  const port = Number(parts[2]);
  const password = parts[3];
  if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(port) || port < 1 || port > 65535 || !password) {
    throw new Error('Credenciais do cliente inválidas.');
  }
  return { pid, port, password };
}

export const sendLocalRequest: SendLcuRequest = ({ url, method, headers, body, timeout = 3000 }) => new Promise((resolve, reject) => {
  const request = https.request(url, {
    method,
    headers,
    rejectUnauthorized: false,
    timeout,
  }, response => {
    const chunks: Buffer[] = [];
    response.on('data', chunk => chunks.push(Buffer.from(chunk)));
    response.on('end', () => {
      const raw = Buffer.concat(chunks);
      resolve({ status: response.statusCode ?? 0, body: raw.toString('utf8'), raw });
    });
  });
  request.on('timeout', () => request.destroy(new Error('Cliente do LoL não respondeu.')));
  request.on('error', reject);
  request.end(body);
});

export class LcuTransport {
  constructor(private readonly readLockfile: () => Promise<string>, private readonly send: SendLcuRequest = sendLocalRequest) {}

  async request<T>(method: string, path: string, body?: unknown, options: LcuOptions = {}): Promise<T> {
    const response = await this.exchange(method, path, body, options);
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Cliente do LoL recusou a operação (${response.status}): ${response.body.slice(0, 200)}`);
    }
    if (!response.body) return undefined as T;
    try { return JSON.parse(response.body) as T; }
    catch { throw new Error('Resposta inválida do cliente do LoL.'); }
  }

  /** Raw bytes of a client asset (icons); null when the client does not have it. */
  async binary(path: string): Promise<Buffer | null> {
    const response = await this.exchange('GET', path);
    return response.status === 200 && response.raw?.length ? response.raw : null;
  }

  async probe(): Promise<boolean> {
    try {
      await this.request<string>('GET', '/lol-gameflow/v1/gameflow-phase');
      return true;
    } catch { return false; }
  }

  private async exchange(method: string, path: string, body?: unknown, options: LcuOptions = {}): Promise<LcuResponse> {
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Caminho LCU inválido.');
    const credentials = parseLockfile(await this.readLockfile());
    const target = new URL(path, `https://127.0.0.1:${credentials.port}`);
    if (target.hostname !== '127.0.0.1' || target.protocol !== 'https:') throw new Error('Caminho LCU inválido.');
    return this.send({
      url: target.toString(),
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`riot:${credentials.password}`).toString('base64')}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(options.timeout ? { timeout: options.timeout } : {}),
    });
  }
}
