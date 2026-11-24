/**
 * Local development server: serves the website AND runs the same Netlify Functions,
 * so the whole flow (form -> server -> storage -> staff dashboard) can be tried on a laptop.
 *   node dev-server.mjs          then open http://localhost:8888
 * Data is kept in .local-data/ (never uploaded). Staff dashboard password locally: dev-password-123
 */
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.STORE_BACKEND ??= 'file';
process.env.ADMIN_PASSWORD ??= 'dev-password-123';
process.env.SESSION_SECRET ??= 'local-dev-secret-local-dev-secret-0123456789';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8888);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain' };
const PRIVATE = /^(netlify|test|node_modules|\.local-data)(\/|$)|^\./;

// Build the API router from each function's own `config.path`
const routes = [];
for (const f of await fs.readdir(path.join(ROOT, 'netlify/functions'))) {
  const mod = await import(pathToFileURL(path.join(ROOT, 'netlify/functions', f)).href);
  for (const p of [].concat(mod.config?.path || [])) {
    const names = []; const re = new RegExp('^' + p.replace(/:([a-z]+)/g, (_, n) => (names.push(n), '([^/]+)')) + '/?$');
    routes.push({ re, names, handler: mod.default });
  }
}

http.createServer(async (nodeReq, nodeRes) => {
  try {
    const url = new URL(nodeReq.url, `http://${nodeReq.headers.host}`);
    const route = routes.find(r => r.re.test(url.pathname));
    if (route) {
      const m = url.pathname.match(route.re); const params = Object.fromEntries(route.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
      const chunks = []; for await (const c of nodeReq) chunks.push(c);
      const body = ['GET', 'HEAD'].includes(nodeReq.method) ? undefined : Buffer.concat(chunks);
      const res = await route.handler(new Request(url, { method: nodeReq.method, headers: nodeReq.headers, body }), { ip: nodeReq.socket.remoteAddress, params });
      const headers = {}; res.headers.forEach((v, k) => { headers[k] = v; });
      const sc = res.headers.getSetCookie?.(); if (sc?.length) headers['set-cookie'] = sc;
      nodeRes.writeHead(res.status, headers); return nodeRes.end(Buffer.from(await res.arrayBuffer()));
    }
    // static files (clean URLs like /contact -> contact.html)
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    for (const cand of [rel, rel + '.html', path.join(rel, 'index.html')]) {
      if (PRIVATE.test(cand)) continue;
      const file = path.join(ROOT, cand);
      if (!file.startsWith(ROOT)) continue;
      try { const st = await fs.stat(file); if (st.isFile()) { nodeRes.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); return nodeRes.end(await fs.readFile(file)); } } catch { /* try next */ }
    }
    nodeRes.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); nodeRes.end(await fs.readFile(path.join(ROOT, '404.html')));
  } catch (e) { console.error(e); nodeRes.writeHead(500); nodeRes.end('server error'); }
}).listen(PORT, () => console.log(`Dev server: http://localhost:${PORT}   (staff dashboard: /admin.html, password: ${process.env.ADMIN_PASSWORD})`));
