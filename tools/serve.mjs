// Tiny static server for local play: node tools/serve.mjs [port]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public'), port = +process.argv[2] || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)), p = f.endsWith(path.sep) || f === root ? path.join(f, 'index.html') : f;
  if (!p.startsWith(root + path.sep)) { r.writeHead(403).end(); return; }
  fs.readFile(p, (e, d) => e ? r.writeHead(404).end('Not found') : r.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(d));
}).listen(port, () => console.log(`ATV Racer running at http://localhost:${port}`));
