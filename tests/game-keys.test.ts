import { afterEach, describe, expect, it } from 'vitest';
import { GameKeys, type GameKey } from '../src/main/live/game-keys';

// Stand-ins for parca-keys.exe: Node scripts that speak the same line protocol.
const helper = (body: string) => ['-e', `process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); ${body}`];
const running: GameKeys[] = [];

function keys(args: string[], lost = () => undefined): { keys: GameKeys; pressed: GameKey[] } {
  const pressed: GameKey[] = [];
  const instance = new GameKeys(process.execPath, key => pressed.push(key), lost, args);
  running.push(instance);
  return { keys: instance, pressed };
}

const until = async (check: () => boolean) => {
  for (let tries = 0; tries < 200 && !check(); tries++) await new Promise(resolve => setTimeout(resolve, 10));
};

afterEach(() => { for (const instance of running.splice(0)) instance.stop(); });

describe('GameKeys', () => {
  it('reports the two combinations once the helper listens', async () => {
    const { keys: listener, pressed } = keys(helper(`console.log('P'); console.log('ready'); console.log('P'); console.log('X'); console.log('O');`));
    expect(await listener.start()).toBe(true);
    await until(() => pressed.length === 2);
    // The "P" before "ready" and the unknown line are ignored.
    expect(pressed).toEqual(['P', 'O']);
  });

  it('says it cannot listen when the helper quits first or does not exist', async () => {
    expect(await keys(['-e', 'process.exit(1)']).keys.start()).toBe(false);
    const missing = new GameKeys('C:\\nao-existe\\parca-keys.exe', () => undefined, () => undefined);
    running.push(missing);
    expect(await missing.start()).toBe(false);
  });

  it('warns when the helper stops by itself during the match, not when the match ends', async () => {
    let lost = 0;
    const crashing = keys(helper(`console.log('ready'); setTimeout(() => process.exit(3), 50);`), () => { lost++; });
    expect(await crashing.keys.start()).toBe(true);
    await until(() => lost === 1);
    expect(lost).toBe(1);

    let stoppedLost = 0;
    const stopped = keys(helper(`console.log('ready');`), () => { stoppedLost++; });
    expect(await stopped.keys.start()).toBe(true);
    stopped.keys.stop();
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(stoppedLost).toBe(0);
  });
});
