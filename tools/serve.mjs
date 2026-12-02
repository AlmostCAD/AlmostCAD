#!/usr/bin/env node
/**
 * Tiny static server for dist/: browser testing of the same bundle the Electron shell serves over app://.
 *
 *   node tools/serve.mjs [dir]        dir defaults to ../dist
 *   PORT=8475 (default)  HOST=127.0.0.1 (default; HOST=0.0.0.0 to reach it from another machine)
 *
 * GET/HEAD only, traversal-safe, no caching, and the MIME types a WebAssembly app needs:
 * .wasm -> application/wasm (WebAssembly.instantiateStreaming refuses anything else), .js/.mjs -> text/javascript.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.jdcad': 'application/json; charset=utf-8', '.ac3d': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.dxf': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.pdf': 'application/pdf',
};

/** Request path -> file inside `root`, or null when it would leave the root. */
export function resolveRequest(root, urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  if (rel.endsWith('/')) rel += 'index.html';
  const base = path.resolve(root);
  const full = path.resolve(base, '.' + (rel.startsWith('/') ? rel : '/' + rel));
  return full.startsWith(base + path.sep) ? full : null;
}

/** http.Server serving `root`; 4xx/5xx responses are reported through `log`. */
export function createStaticServer(root, { log = console.log } = {}) {
  return http.createServer((req, res) => {
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', ...headers });
      res.end(req.method === 'HEAD' ? undefined : body);
      if (status >= 400) log(`${status} ${req.method} ${req.url}`);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    const file = resolveRequest(root, req.url || '/');
    if (!file) return reply(403, 'Forbidden');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return reply(404, 'Not Found');
      res.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': st.size,
      });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    });
  });
}

// run as a script (not when imported by a test)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'));
  const port = Number(process.env.PORT) || 8475;
  const host = process.env.HOST || '127.0.0.1';
  if (!fs.existsSync(path.join(root, 'index.html'))) console.warn(`warning: ${path.join(root, 'index.html')} not found (run "npm run build" first)`);
  const server = createStaticServer(root);
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `port ${port} is already in use (set PORT=...)` : err.message);
    process.exit(1);
  });
  server.listen(port, host, () => console.log(`AlmostCAD dist: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}/   (serving ${root})`));
}
