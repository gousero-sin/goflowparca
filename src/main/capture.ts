import { desktopCapturer } from 'electron';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

type Source = { id: string; name: string; thumbnail: { isEmpty(): boolean; toPNG(): Buffer } };
type GetSources = () => Promise<Source[]>;

const captureSources: GetSources = () => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1920, height: 1080 } });
const listSources: GetSources = () => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } });
const leagueWindow = (name: string) => /^League of Legends(?: Client)?$/i.test(name.trim());
/** The match itself (a different window from the client). */
const gameWindow = (name: string) => /^League of Legends \(TM\) Client$/i.test(name.trim());

export async function listLeagueWindows(getSources: GetSources = listSources): Promise<Array<{ id: string; name: string }>> {
  return (await getSources()).filter(source => leagueWindow(source.name)).map(({ id, name }) => ({ id, name }));
}

/** The running match's window, for the in-game augment and "look at my screen" requests. */
export async function findGameWindow(getSources: GetSources = listSources): Promise<string | null> {
  return (await getSources()).find(source => gameWindow(source.name))?.id ?? null;
}

export async function captureSelectedWindow(id: string, getSources: GetSources = captureSources): Promise<{ path: string; cleanup(): Promise<void> }> {
  const source = (await getSources()).find(item => item.id === id && (leagueWindow(item.name) || gameWindow(item.name)));
  if (!source) throw new Error('Janela não encontrada. Abra o cliente e selecione a janela novamente.');
  if (source.thumbnail.isEmpty()) throw new Error('A janela selecionada não pôde ser capturada.');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'league-parca-'));
  const file = path.join(directory, 'capture.png');
  try { await writeFile(file, source.thumbnail.toPNG()); }
  catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
  return { path: file, cleanup: () => rm(directory, { recursive: true, force: true }) };
}
