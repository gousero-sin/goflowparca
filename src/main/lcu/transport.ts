import https from 'node:https';

export type LcuCredentials = { pid: number; port: number; password: string };
export type LcuRequest = { url: string; method: string; headers: Record<string, string>; body?: string };
export type LcuResponse = { status: number; body: string };
export type SendLcuRequest = (request: LcuRequest) => Promise<LcuResponse>;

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

export const sendLocalRequest: SendLcuRequest = ({ url, method, headers, body }) => new Promise((resolve, reject) => {
  const request = https.request(url, {
    method,
    headers,
    rejectUnauthorized: false,
    timeout: 3000,
  }, response => {
    const chunks: Buffer[] = [];
    response.on('data', chunk => chunks.push(Buffer.from(chunk)));
    response.on('end', () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
  });
  request.on('timeout', () => request.destroy(new Error('Cliente do LoL não respondeu.')));
  request.on('error', reject);
  request.end(body);
});

export class LcuTransport {
  constructor(private readonly readLockfile: () => Promise<string>, private readonly send: SendLcuRequest = sendLocalRequest) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Caminho LCU inválido.');
    const credentials = parseLockfile(await this.readLockfile());
    const target = new URL(path, `https://127.0.0.1:${credentials.port}`);
    if (target.hostname !== '127.0.0.1' || target.protocol !== 'https:') throw new Error('Caminho LCU inválido.');
    const response = await this.send({
      url: target.toString(),
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`riot:${credentials.password}`).toString('base64')}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Cliente do LoL recusou a operação (${response.status}): ${response.body.slice(0, 200)}`);
    }
    if (!response.body) return undefined as T;
    try { return JSON.parse(response.body) as T; }
    catch { throw new Error('Resposta inválida do cliente do LoL.'); }
  }

  async probe(): Promise<boolean> {
    try {
      await this.request<string>('GET', '/lol-gameflow/v1/gameflow-phase');
      return true;
    } catch { return false; }
  }
}
