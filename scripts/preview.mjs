// Serves dist/ with a simulated window.leagueParca, to look at the interface without Electron or League.
// Usage: pnpm build && pnpm preview  →  http://localhost:5178/?state=champ-select&page=match&theme=blue
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('dist');
const port = Number(process.env.PORT) || 5178;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp4': 'video/mp4', '.ttf': 'font/ttf' };
// In the app icons come from parca://; the preview shows them from CommunityDragon and Data Dragon.
const previewImages = "img-src 'self' data: parca: https://raw.communitydragon.org https://ddragon.leagueoflegends.com";

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${port}`);
  try {
    if (url.pathname === '/preview-mock.js') {
      response.writeHead(200, { 'Content-Type': types['.js'] });
      response.end(await readFile(path.resolve('scripts/preview-mock.js')));
      return;
    }
    const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) && file !== path.join(root, 'index.html')) throw new Error('outside dist');
    let body = await readFile(file);
    if (name.endsWith('.html')) {
      body = Buffer.from(body.toString('utf8')
        .replace(/<script src="\.\/(renderer|overlay)\.js"/, '<script src="./preview-mock.js"></script>\n  $&')
        .replace(/img-src [^;"]+/, previewImages));
    }
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end('Not found');
  }
}).listen(port, () => console.log(`LeagueParça preview em http://localhost:${port}/`));
