// Sidekick on this computer: the real Worker in front of the pages in web/.
//   node dev.mjs [port]            asks the real FPL API (kept in memory as the Worker would)
//   node dev.mjs [port] --demo     answers from demo/, a made-up league over a saved snapshot: no network
//   node dev.mjs [port] --save     as the first, and also writes every FPL answer into fixtures-local/
// then http://localhost:5190
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from './worker/worker.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const port = Number(args.find(a => /^\d+$/.test(a))) || 5190;
const demo = args.includes('--demo'), save = args.includes('--save');

// The name an FPL path is saved under: entry/12/event/15/picks/ -> entry_12_event_15_picks.json
export const fileFor = rest => rest.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') + '.json';

const kept = new Map();
const CACHE = {
  // The demo league is read from its files every time, so remaking it shows at once.
  async match(key) { const hit = demo ? null : kept.get(key); return hit ? new Response(hit.body, { headers: hit.headers }) : undefined; },
  async put(key, res) { kept.set(key, { body: Buffer.from(await res.arrayBuffer()), headers: Object.fromEntries(res.headers) }); },
};
const UP = 'https://fantasy.premierleague.com/api/';
async function FETCH(url, init) {
  const rest = url.slice(UP.length);
  if (demo) {
    const file = path.join(here, 'demo', fileFor(rest));
    if (!fs.existsSync(file)) return new Response('{"detail":"Not found."}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
  }
  const res = await fetch(url, init);
  if (save && res.ok) {
    const body = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(path.join(here, 'fixtures-local'), { recursive: true });
    fs.writeFileSync(path.join(here, 'fixtures-local', fileFor(rest)), body);
    return new Response(body, { status: res.status, headers: res.headers });
  }
  return res;
}

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname.startsWith('/api/')) {
    const out = await worker.fetch(new Request(url, { method: req.method }), { CACHE, FETCH });
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
  }
  // An invite link, as the Worker answers one.
  const invite = url.pathname.match(/^\/join\/(\d+)\/([\d.]+)$/);
  if (invite) { res.writeHead(302, { Location: `/#/join/${invite[1]}/${invite[2]}` }); return res.end(); }
  let file = url.pathname.replace(/^\/+/, '') || 'index.html';
  const full = path.join(here, 'web', file);
  if (!full.startsWith(path.join(here, 'web')) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[file.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(full));
}).listen(port, () => console.log(`Sidekick at http://localhost:${port}${demo ? ' (demo league)' : ''}`));
