// Runs the built game as one long-lived server: the page, the review services
// and the online rooms. `npm run build`, then `npm start`.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import explain from '../api/explain.js';
import chesscom from '../api/chesscom.js';
import room from './roomRoutes.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const ROUTES = { '/api/explain': explain, '/api/chesscom': chesscom, '/api/room': room };

export function createGameServer({ root = fileURLToPath(new URL('../dist', import.meta.url)) } = {}) {
  async function file(res, pathname) {
    // The path is tidied first and must still lie inside the built folder.
    const path = join(root, normalize(pathname === '/' ? '/index.html' : pathname));
    const found = path.startsWith(root + sep) && await stat(path).catch(() => null);
    if (!found || !found.isFile()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream');
    res.setHeader('content-length', found.size);
    // Built assets carry a hash in their names, so they never change.
    res.setHeader('cache-control', pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    createReadStream(path).pipe(res);
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://game');
      const route = Object.keys(ROUTES).find((r) => url.pathname === r || url.pathname.startsWith(`${r}/`));
      if (route) {
        // As the dev server does, the handler sees the address after its mount.
        req.url = (url.pathname.slice(route.length) || '/') + url.search;
        await ROUTES[route](req, res);
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        await file(res, decodeURIComponent(url.pathname));
      } else {
        res.statusCode = 405;
        res.end();
      }
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Settings from .env, if there is one; the system's own variables come first.
  try {
    process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const port = Number(process.env.PORT) || 3000;
  createGameServer().listen(port, () => {
    console.log(`Gothic Chess is running at http://localhost:${port}`);
    const nearby = Object.values(networkInterfaces()).flat()
      .filter((net) => net.family === 'IPv4' && !net.internal);
    for (const net of nearby) console.log(`On your own network:     http://${net.address}:${port}`);
  });
}
