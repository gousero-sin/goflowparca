import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const node = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] };
// React + goflow-core pages. Images, fonts and the intro video are copied next to the page.
const page = {
  outdir: 'dist', bundle: true, platform: 'browser', format: 'iife', target: 'es2022',
  jsx: 'automatic', minify: true, legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.svg': 'file', '.mp4': 'file', '.ttf': 'file', '.woff2': 'file', '.png': 'file' },
  assetNames: 'assets/[name]-[hash]',
};

/** The in-game shortcuts helper (src/native/parca-keys.cs), built with the C# compiler that ships with Windows. */
async function keysHelper() {
  if (process.platform !== 'win32') {
    console.warn('parca-keys.exe só compila no Windows: sem ele, os atalhos da partida só funcionam com o jogo fora de foco.');
    return;
  }
  const csc = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  // Backslash paths: csc reads a "/" inside an argument as the start of an option.
  await promisify(execFile)(csc, ['/nologo', '/target:exe', '/optimize+', '/r:System.Windows.Forms.dll',
    `/out:${path.join('dist', 'parca-keys.exe')}`, path.join('src', 'native', 'parca-keys.cs')]);
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs' }),
  build({ ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs' }),
  build({ ...node, entryPoints: ['src/main/overlay-preload.ts'], outfile: 'dist/overlay-preload.cjs' }),
  build({ ...page, entryPoints: { renderer: 'src/renderer/main.tsx', overlay: 'src/renderer/overlay/main.tsx' } }),
  keysHelper(),
  copyFile('src/renderer/index.html', 'dist/index.html'),
  copyFile('src/renderer/overlay/overlay.html', 'dist/overlay.html'),
  copyFile('assets/tray.png', 'dist/tray.png'),
  copyFile('assets/icon.png', 'dist/icon.png'),
]);
