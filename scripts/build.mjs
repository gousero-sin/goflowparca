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

/**
 * The in-game helpers, built with the C# compiler that ships with Windows: the shortcuts (src/native/parca-keys.cs)
 * and the augment card reader (src/native/parca-eyes.cs), which uses Windows' own text recognition.
 */
async function helpers() {
  if (process.platform !== 'win32') {
    console.warn('parca-keys.exe e parca-eyes.exe só compilam no Windows: sem eles, os atalhos da partida só funcionam com o jogo fora de foco e os aprimoramentos não são lidos.');
    return;
  }
  const windows = process.env.WINDIR ?? 'C:\\Windows';
  const framework = path.join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const csc = path.join(framework, 'csc.exe');
  const run = promisify(execFile);
  // Backslash paths: csc reads a "/" inside an argument as the start of an option.
  const compile = (name, references) => run(csc, ['/nologo', '/target:exe', '/optimize+', ...references.map(reference => `/r:${reference}`),
    `/out:${path.join('dist', `${name}.exe`)}`, path.join('src', 'native', `${name}.cs`)]);
  // Windows Runtime types (Windows.Media.Ocr) come from the system's own metadata: no SDK needed.
  const runtime = ['System.Runtime.dll', 'System.Runtime.WindowsRuntime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll'].map(file => path.join(framework, file));
  const metadata = ['Foundation', 'Media', 'Graphics', 'Storage', 'Globalization'].map(name => path.join(windows, 'System32', 'WinMetadata', `Windows.${name}.winmd`));
  await Promise.all([
    compile('parca-keys', ['System.Windows.Forms.dll']),
    compile('parca-eyes', ['System.Drawing.dll', ...runtime, ...metadata]),
  ]);
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs' }),
  build({ ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs' }),
  build({ ...node, entryPoints: ['src/main/overlay-preload.ts'], outfile: 'dist/overlay-preload.cjs' }),
  build({ ...page, entryPoints: { renderer: 'src/renderer/main.tsx', overlay: 'src/renderer/overlay/main.tsx' } }),
  helpers(),
  copyFile('src/renderer/index.html', 'dist/index.html'),
  copyFile('src/renderer/overlay/overlay.html', 'dist/overlay.html'),
  copyFile('assets/tray.png', 'dist/tray.png'),
  copyFile('assets/icon.png', 'dist/icon.png'),
]);
