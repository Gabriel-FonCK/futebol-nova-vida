// Servidor local: serve /public e /api/rpc.
// Sem DATABASE_URL, usa PGlite em memória já com o seed (dados somem ao reiniciar).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { handle } from '../lib/actions.js';
import { createPgliteDb, setDb } from '../lib/db.js';

const PORT = Number(process.env.PORT || 3000);
process.env.ADMIN_KEY ||= 'admin-local';
process.env.PARTICIPANT_KEY ||= 'novavida';
if (!process.env.DATABASE_URL) {
  setDb(await createPgliteDb());
  console.log(`Banco em memória (PGlite). Chaves: admin="${process.env.ADMIN_KEY}" participante="${process.env.PARTICIPANT_KEY}"`);
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const root = new URL('../public/', import.meta.url).pathname;

http
  .createServer(async (req, res) => {
    if (req.url === '/api/rpc' && req.method === 'POST') {
      let raw = '';
      for await (const c of req) raw += c;
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {}
      const a = req.headers.authorization || '';
      const out = await handle({ action: body.action, params: body.params, token: a.startsWith('Bearer ') ? a.slice(7) : null, ip: req.socket.remoteAddress });
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
      return;
    }
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404).end('Não encontrado');
    }
  })
  .listen(PORT, () => console.log(`http://localhost:${PORT}`));
