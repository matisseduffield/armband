// Sidekick's server: a Cloudflare Worker that keeps a short copy of the public
// Fantasy Premier League API, so a group of phones asks FPL once, not once each.
//
//   GET /api/fpl/<path>   the same answer FPL gives for /api/<path>, for the
//                         paths listed in ROUTES and nothing else
//   GET /, /app.js, ...   the app's pages for a browser (web/ in this repository)
//
// Each path has a time it is kept for. Inside that time the kept copy is the
// answer. After it, FPL is asked again; if FPL fails or says it is being
// updated, the last good copy is sent with an `x-stale: 1` header, so the app
// can keep showing what it had and say so. Nothing is ever made up.
//
// Only GET, only public data, no cookies or sign-in passed either way.

const UPSTREAM = 'https://fantasy.premierleague.com/api/';
const KEEP_STALE = 7 * 86400; // how long a copy stays as the fallback

// [pattern for the path and query after /api/fpl/, seconds a copy is fresh]
const ROUTES = [
  [/^bootstrap-static\/$/, 300],
  [/^fixtures\/$/, 60], // the scores and minutes of the matches being played are in it
  [/^fixtures\/\?event=\d{1,2}$/, 60],
  [/^event-status\/$/, 60],
  [/^event\/\d{1,2}\/live\/$/, 60],
  [/^entry\/\d{1,9}\/$/, 300],
  [/^entry\/\d{1,9}\/history\/$/, 300],
  [/^entry\/\d{1,9}\/transfers\/$/, 300],
  [/^entry\/\d{1,9}\/event\/\d{1,2}\/picks\/$/, 120],
  [/^leagues-classic\/\d{1,9}\/standings\/(\?page_standings=\d{1,3})?$/, 300],
  [/^element-summary\/\d{1,5}\/$/, 1800],
];

// The pages, read from GitHub: web/ as it stood at one commit, so what a browser
// gets changes only when this line does. From the first release on this becomes
// the public sidekick-releases repository, as in the other apps.
const WEB = 'https://raw.githubusercontent.com/matisseduffield/armband/b56d511c9b63498d20368d2b118a66ee710633a6/web/';
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', json: 'application/json' };
// Not for search engines: the app is unofficial and has not been released.
const HEADERS = { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Expose-Headers': 'x-stale, x-kept-at' };
const json = (body, status, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...extra } });

export function route(rest) {
  for (const [pattern, ttl] of ROUTES) if (pattern.test(rest)) return ttl;
  return null;
}

// The answer for one FPL path. cache: something with match(url) and put(url, response).
export async function answer(rest, cache, now = Date.now(), fetcher = fetch) {
  const ttl = route(rest);
  if (ttl == null) return json({ error: 'not found' }, 404);
  const key = UPSTREAM + rest;
  const kept = await cache.match(key);
  const keptAt = kept ? Number(kept.headers.get('x-kept-at')) : 0;
  const send = (res, stale) => {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    headers.set('Cache-Control', stale ? 'no-store' : `public, max-age=${Math.min(ttl, 30)}`);
    if (stale) headers.set('x-stale', '1');
    return new Response(res.body, { status: 200, headers });
  };
  if (kept && now - keptAt < ttl * 1000) return send(kept, false);

  let fresh = null;
  try {
    fresh = await fetcher(key, { headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; fantasy companion)' } });
  } catch { fresh = null; }
  const good = fresh && fresh.ok && (fresh.headers.get('Content-Type') || '').includes('json');
  if (!good) {
    if (kept) return send(kept, true);
    // FPL answers 503 with "The game is being updated." for a while after each deadline.
    return json({ error: fresh && fresh.status === 503 ? 'updating' : 'unavailable' }, fresh && fresh.status === 404 ? 404 : 503);
  }
  const body = await fresh.arrayBuffer();
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${KEEP_STALE}`, 'x-kept-at': String(now) };
  await cache.put(key, new Response(body, { headers }));
  return send(new Response(body, { headers }), false);
}

// One of the app's own files for a browser. Only the kinds of file web/ holds.
export async function page(pathname, fetcher = fetch) {
  const file = pathname.replace(/^\/+/, '') || 'index.html';
  const said = (text, status) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...HEADERS } });
  if (file.includes('..') || !/^[a-z0-9-]+(\/[a-zA-Z0-9.-]+)*\.(html|css|js|woff2|txt|json)$/.test(file)) return said('Not found', 404);
  let res = null;
  try { res = await fetcher(WEB + file, { cf: { cacheTtl: 300, cacheEverything: true } }); } catch { res = null; }
  if (res && res.status === 404) return said('Not found', 404);
  if (!res || !res.ok) return said('Unavailable', 503);
  // The page itself is always asked for again; its files may sit in the browser for five minutes.
  const cache = file.endsWith('.html') ? 'no-cache' : 'public, max-age=300';
  return new Response(res.body, { headers: { 'Content-Type': TYPES[file.split('.').pop()], 'Cache-Control': cache, ...HEADERS } });
}

// An invite link, /join/<league>/<team>.<team>..., opens the pages on their
// join screen. A third part, letters and digits, is the group's house rules. It is a path of its own so that, once the phone apps claim it,
// only invites open the app and every other link stays in the browser.
export function joining(pathname) {
  const m = pathname.match(/^\/join\/(\d{1,9})\/(\d{1,9}(?:\.\d{1,9}){0,7})(\/[A-Za-z0-9_-]{8,8000})?\/?$/);
  return m ? `/#/join/${m[1]}/${m[2]}${m[3] || ''}` : null;
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'GET') return json({ error: 'method' }, 405);
    if (url.pathname.startsWith('/api/fpl/')) {
      const rest = url.pathname.slice('/api/fpl/'.length) + url.search;
      return answer(rest, env.CACHE || caches.default, Date.now(), env.FETCH || fetch);
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);
    const invite = joining(url.pathname);
    if (invite) return new Response(null, { status: 302, headers: { ...HEADERS, Location: invite, 'Cache-Control': 'no-store' } });
    return page(url.pathname, env.FETCH || fetch);
  },
};
