# LeagueParça Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a compact Windows League companion that chats through Codex GPT-6 Luna, analyzes requested client screenshots, starts one selected queue, and optionally accepts ready checks.

**Architecture:** Electron owns the window, tray, screenshot capture, and typed IPC. A local Codex App Server handles chat and image analysis using the existing ChatGPT login; a separate League Client API adapter and deterministic queue controller handle all client actions. The model has no queue control tool.

**Tech Stack:** TypeScript, Electron, Node.js, pnpm, esbuild, Vitest, Codex App Server over stdio JSON-RPC, League Client API over loopback HTTPS.

**Spec:** `docs/superpowers/specs/2026-09-22-league-parca-design.md`

## Global Constraints

- Windows desktop application; compact window and tray access.
- Use `gpt-6-luna` with the existing Codex ChatGPT login; do not use an OpenAI API key.
- No during-game coaching, memory reading, code injection, simulated keypresses, continuous screenshot capture, or post-game automatic requeue.
- Autoaccept starts off on every app launch and stops on game entry, queue exit, client disconnect, or app close.
- Capture only on user request; delete local temporary image after success or failure.
- Use the League Client API only on loopback and display the Riot policy risk next to Autoaccept. Do not integrate with or signal Vanguard, and do not use concealment, evasion, or interference techniques.
- Do not let model output call queue actions.

## Review Focus

1. Malformed or stale League lockfile: connection remains offline; no request goes to a non-loopback address. Test in Task 2.
2. A ready check reported repeatedly by polling: at most one accept request during the same ReadyCheck phase occurrence. Test in Task 3.
3. User disables Autoaccept while an accept is pending: do not issue a subsequent accept after the toggle. Test in Task 3.
4. Selected capture window disappears: show an error, send no image to Codex, remove any temporary file. Test in Task 4.
5. Codex emits partial JSON lines or a failed turn: assemble complete lines, reject the failed answer, and leave queue state untouched. Test in Task 4.

## File map

| File | Responsibility |
| --- | --- |
| `package.json`, `tsconfig.json`, `scripts/build.mjs` | Dependencies, TypeScript checks, Electron bundle |
| `src/shared/contracts.ts` | IPC payloads and UI state shared by main and renderer |
| `src/main/main.ts`, `src/main/preload.ts` | Electron lifecycle, tray, explicit IPC boundary |
| `src/renderer/index.html`, `src/renderer/renderer.ts`, `src/renderer/style.css` | Compact interface and chat |
| `src/main/lcu/transport.ts` | Lockfile parsing, HTTPS requests to loopback LCU |
| `src/main/lcu/queue-controller.ts` | Queue selection, search, ready check state machine |
| `src/main/codex/rpc.ts`, `src/main/codex/assistant.ts` | JSONL protocol and GPT-6 Luna conversation |
| `src/main/capture.ts` | On-demand window capture and temporary image cleanup |
| `tests/*.test.ts` | Behavior at each boundary, including failure cases |
| `README.md` | Run instructions, required login, Riot policy caveat, manual checks |

---

### Task 1: Electron shell and typed IPC

**Files:** Create `package.json`, `tsconfig.json`, `scripts/build.mjs`, `src/shared/contracts.ts`, `src/main/main.ts`, `src/main/preload.ts`, `src/renderer/index.html`, `src/renderer/renderer.ts`, `src/renderer/style.css`, `tests/contracts.test.ts`.

**Interfaces:** Produces `AppState`, `QueueOption`, `ChatMessage`, and `window.leagueParca` methods `getState()`, `chooseLeagueDirectory()`, `listWindows()`, `startQueue(queueId)`, `setAutoaccept(enabled)`, `sendMessage(text)`, `analyzeScreen(text, sourceId)`, `onState(callback)`. Later tasks implement the main-process handlers.

- [ ] **Step 1: Write a failing contract test.**

```ts
import { describe, expect, it } from 'vitest';
import { initialState } from '../src/shared/contracts';
describe('initialState', () => {
  it('starts offline with autoaccept disabled', () => {
    expect(initialState().client).toBe('offline');
    expect(initialState().autoaccept).toBe(false);
    expect(initialState().queues).toEqual([]);
  });
});
```

- [ ] **Step 2: Add build/test configuration and verify red.** Install `electron`, `esbuild`, `typescript`, `vitest`, and `@types/node`; set scripts `build`, `typecheck`, `test`, and `start`. Bundle main and preload as Node CJS and renderer as browser JS. Run the focused test; expected: missing `initialState`.

```powershell
pnpm add -D electron esbuild typescript vitest @types/node
pnpm exec vitest run tests/contracts.test.ts
```

- [ ] **Step 3: Implement the shared contract and shell.**

```ts
export type ClientState = 'offline' | 'connected' | 'queueing' | 'ready-check' | 'in-game';
export type QueueOption = { id: number; name: string; available: boolean };
export type ChatMessage = { role: 'user' | 'assistant' | 'error'; text: string };
export type AppState = { client: ClientState; queues: QueueOption[]; selectedQueueId: number | null; autoaccept: boolean; busy: boolean; error: string | null; messages: ChatMessage[] };
export const initialState = (): AppState => ({ client: 'offline', queues: [], selectedQueueId: null, autoaccept: false, busy: false, error: null, messages: [] });
```

Create a 420–480 px wide Electron window, tray menu (`Mostrar`, `Sair`), `contextIsolation: true`, `nodeIntegration: false`, and a preload exposing only the listed IPC calls. Render client status, queue selector, start button, Autoaccept switch with Riot policy link, window selector, chat, and `Analisar tela`. Keep controls disabled when their preconditions are false.

- [ ] **Step 4: Verify green and desktop smoke test.** Run `pnpm exec vitest run tests/contracts.test.ts`, `pnpm typecheck`, `pnpm build`, then `pnpm start`; expected: test/build pass and the window/tray open without renderer console errors.

- [ ] **Step 5: Commit.** `git add package.json pnpm-lock.yaml tsconfig.json scripts src tests && git commit -m "feat: add desktop shell and typed IPC"`.

### Task 2: League Client API transport

**Files:** Create `src/main/lcu/transport.ts`, `tests/lcu-transport.test.ts`; modify `src/main/main.ts` to display connection state.

**Interfaces:** Produces `parseLockfile(raw): { port: number; password: string; pid: number }`, `LcuTransport.request<T>(method, path, body?): Promise<T>`, and `LcuTransport.probe(): Promise<boolean>`. Task 3 consumes `request`. The transport accepts an injected request function in tests.

- [ ] **Step 1: Write failing parsing and safety tests.**

```ts
expect(parseLockfile('LeagueClient:12:54321:secret:https')).toEqual({ pid: 12, port: 54321, password: 'secret' });
expect(() => parseLockfile('LeagueClient:bad:1:x:https')).toThrow();
expect(() => parseLockfile('LeagueClient:12:0:x:http')).toThrow();
expect(() => parseLockfile('LeagueClient:12:99999:x:https')).toThrow();
```

Add a test that injects a stale lockfile and asserts `probe()` returns `false`, and a test that asserts the requested URL always starts with `https://127.0.0.1:` even if `path` contains `https://evil.example`.

- [ ] **Step 2: Verify red.** Run `pnpm exec vitest run tests/lcu-transport.test.ts`; expected: missing parser/transport.

- [ ] **Step 3: Implement local discovery and transport.** Search common League install paths for `lockfile`; if not found, let the user pick the install directory through the window and keep that path in Electron settings. Parse the five colon-separated fields; reject wrong protocol, invalid PID/port, or empty password. Use Basic auth `riot:<password>`, loopback host fixed in code, per-request timeout, and certificate exception scoped to the local LCU connection. Reject paths not beginning with `/`; never interpolate a supplied hostname. Probe `GET /lol-gameflow/v1/gameflow-phase`. Never log the lockfile or Authorization header.

```ts
const target = new URL(path, `https://127.0.0.1:${credentials.port}`);
if (target.hostname !== '127.0.0.1' || !path.startsWith('/')) throw new Error('Invalid LCU path');
```

- [ ] **Step 4: Verify green.** Run `pnpm exec vitest run tests/lcu-transport.test.ts` and `pnpm typecheck`; expected: all assertions pass, including stale lockfile and URL safety.

- [ ] **Step 5: Commit.** `git add src/main/lcu src/main/main.ts tests/lcu-transport.test.ts && git commit -m "feat: connect to local League client"`.

### Task 3: Queue controller and ready-check behavior

**Files:** Create `src/main/lcu/queue-controller.ts`, `tests/queue-controller.test.ts`; modify `src/main/main.ts` and `src/shared/contracts.ts` for queue events.

**Interfaces:** `QueueController` consumes `{ request<T>(method, path, body?): Promise<T> }`. Produces `refresh(): Promise<QueueSnapshot>`, `startQueue(queueId: number): Promise<void>`, `setAutoaccept(enabled: boolean): void`, `stop(): void`, and `onChange(listener): unsubscribe`. `QueueSnapshot` contains `client`, `queues`, `selectedQueueId`, `autoaccept`, and `error`.

- [ ] **Step 1: Write failing state tests.** Use an in-memory fake LCU request log. Assert `startQueue(420)` creates the chosen lobby and calls matchmaking search exactly once; a second start during search does nothing; no search occurs after game end without another click. Repeated `InProgress` ready-check polls during one ReadyCheck phase occurrence cause one `POST /lol-matchmaking/v1/ready-check/accept`; returning to Matchmaking and entering ReadyCheck again permits one new accept. Disabling Autoaccept, changing queue, client disconnect, and `InProgress` to `InGame` all disarm it. Test that disabling during an in-flight request prevents any later accept.

```ts
controller.setAutoaccept(true);
await controller.refresh();
await controller.refresh();
expect(calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
controller.setAutoaccept(false);
await controller.refresh();
expect(calls.filter(c => c.path.endsWith('/ready-check/accept'))).toHaveLength(1);
```

- [ ] **Step 2: Verify red.** Run `pnpm exec vitest run tests/queue-controller.test.ts`; expected: missing controller.

- [ ] **Step 3: Implement the state machine.** Poll phase, lobby, queue catalogue, and ready check through the transport. Gate `startQueue` on connection, available queue, and idle/lobby phase. Use `POST /lol-lobby/v2/lobby` with `{ queueId }` when needed, then `POST /lol-lobby/v2/lobby/matchmaking/search`. Inspect `GET /lol-matchmaking/v1/ready-check`; accept only once per transition into ReadyCheck for the selected queue while armed. Treat any LCU error or unexpected payload as a disarm plus visible error. Clear timers on `stop` and when the app closes. Keep the polling interval at one second; serialize refreshes to avoid overlap.

```ts
if (armed && phase === 'ReadyCheck' && !acceptedThisReadyCheck && ready.state === 'InProgress') {
  acceptedThisReadyCheck = true;
  await lcu.request('POST', '/lol-matchmaking/v1/ready-check/accept');
}
if (phase !== 'ReadyCheck') acceptedThisReadyCheck = false;
```

- [ ] **Step 4: Verify green.** Run `pnpm exec vitest run tests/queue-controller.test.ts` and `pnpm typecheck`; expected: all state transitions pass. Confirm the app shows the risk link and the toggle is off on a fresh launch.

- [ ] **Step 5: Commit.** `git add src/main/lcu/queue-controller.ts src/main/main.ts src/shared/contracts.ts tests/queue-controller.test.ts && git commit -m "feat: control selected queue and ready checks"`.

### Task 4: Codex conversation and on-demand screenshot

**Files:** Create `src/main/codex/rpc.ts`, `src/main/codex/assistant.ts`, `src/main/capture.ts`, `tests/codex-rpc.test.ts`, `tests/assistant.test.ts`, `tests/capture.test.ts`; modify `src/main/main.ts`.

**Interfaces:** `CodexRpc` exposes `request(method, params): Promise<unknown>`, `notify(method, params): void`, `onNotification(listener): unsubscribe`, and `feed(chunk): void` for its stdout parser. `Assistant.ask(text, imagePath?): Promise<string>` returns the completed final answer; `captureSelectedWindow(sourceId): Promise<{ path: string; cleanup(): Promise<void> }>` returns a temporary PNG.

- [ ] **Step 1: Write failing protocol and capture tests.** Feed the RPC parser a JSON response split across two stdout chunks and assert it resolves only after the newline. Feed a failed `turn/completed` and assert `ask()` rejects with the returned message. Inject a screenshot source that disappears and assert capture rejects without calling the assistant; if a file was created, `cleanup()` removes it. Assert the main-process queue fake records no calls during both successful and failed assistant turns.

```ts
rpc.feed(Buffer.from('{"id":1,"result":{"ok":true'));
expect(settled).toBe(false);
rpc.feed(Buffer.from('}}\n'));
await expect(reply).resolves.toEqual({ ok: true });
```

- [ ] **Step 2: Verify red.** Run `pnpm exec vitest run tests/codex-rpc.test.ts tests/assistant.test.ts tests/capture.test.ts`; expected: missing modules.

- [ ] **Step 3: Implement the assistant boundary.** Spawn `codex app-server` with stdio; send `initialize` and `initialized`; call `model/list` and require `gpt-6-luna` with image input, then `thread/start` with `model: 'gpt-6-luna'`, read-only sandbox, and a dedicated app data cwd. For each user prompt, call `turn/start` with text and an optional `{ type: 'localImage', path }`; accumulate agent text and resolve only on completed turns. On failure, rate limit, or process exit, reject with a user-readable error. Never send queue actions as model tools. Use `desktopCapturer` to list/select windows, write the selected image to a random temporary PNG, and call `cleanup()` in `finally`.

```ts
try {
  const shot = await captureSelectedWindow(sourceId);
  try { return await assistant.ask(question, shot.path); }
  finally { await shot.cleanup(); }
} catch (error) {
  throw new Error(`Não foi possível analisar a tela: ${String(error)}`);
}
```

- [ ] **Step 4: Verify green.** Run the three focused test files and `pnpm typecheck`. Manually run `codex login status` and one app prompt; expected: ChatGPT login is used, GPT-6 Luna replies, and the temporary image is gone after the reply.

- [ ] **Step 5: Commit.** `git add src/main/codex src/main/capture.ts src/main/main.ts tests/codex-rpc.test.ts tests/assistant.test.ts tests/capture.test.ts && git commit -m "feat: add Luna chat and screen analysis"`.

### Task 5: Integrated UI, failure handling, and delivery

**Files:** Modify `src/main/main.ts`, `src/main/preload.ts`, `src/renderer/renderer.ts`, `src/renderer/style.css`; create `tests/integration.test.ts`, `README.md`.

**Interfaces:** Binds the previously defined `window.leagueParca` methods to the queue controller and assistant. UI state updates are one-way notifications; renderer cannot access Node APIs, lockfile credentials, or arbitrary LCU paths.

- [ ] **Step 1: Write failing integration tests.** With simulated LCU and Codex, assert offline disables queue controls, a selected available queue enables the start button, starting a queue calls `startQueue` once, Autoaccept resets after app restart, a failed Codex turn adds an error chat message without changing queue state, and screenshot action sends an image only when requested. Test a missing required position/lobby error is shown verbatim and never falls back to another queue.

```ts
await actions.sendMessage('Como fui?');
expect(fakeQueue.calls).toEqual([]);
expect(state.messages.at(-1)).toEqual({ role: 'assistant', text: 'Vamos revisar sua partida.' });
```

- [ ] **Step 2: Verify red.** Run `pnpm exec vitest run tests/integration.test.ts`; expected: actions are not wired to services.

- [ ] **Step 3: Wire services and finish the UI.** Initialize all services once in Electron main, publish immutable `AppState` snapshots over IPC, debounce renderer buttons while busy, display recoverable errors, and cleanly stop polling/app-server on exit. Add a README with Windows setup, `pnpm install`, `pnpm start`, `codex login`, how to locate the League install directory, feature scope, Riot disclaimer and policy link, and a manual checklist for queue start, ready check, end of game, screen capture, and Codex limit errors.

```ts
ipcMain.handle('queue:start', async (_event, queueId: number) => {
  await controller.startQueue(queueId);
  publishState();
});
ipcMain.handle('assistant:ask', async (_event, text: string) => {
  const reply = await assistant.ask(text);
  appendMessage({ role: 'assistant', text: reply });
  return reply;
});
```

- [ ] **Step 4: Verify green and inspect the app.** Run `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm start`. Inspect the compact window at normal Windows scaling, confirm tray exit closes processes, and use a mock LCU if a live client is unavailable. Do not claim real-client compatibility without a live check.

- [ ] **Step 5: Commit.** `git add src tests README.md && git commit -m "feat: complete LeagueParca desktop workflow"`.

## Final acceptance

Run the full test/build commands again only if code changed after Task 5 verification. Record test output, live-client availability, and any endpoint mismatch. Review `git diff` against the spec, including the Riot notice, disabled-by-default Autoaccept, no automatic requeue, and image cleanup. Present the runnable app and exact launch command to the user.
