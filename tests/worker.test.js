const test = require('node:test');
const assert = require('node:assert');

const mem = () => { const m = new Map(); return { m, async match(k) { const h = m.get(k); return h ? new Response(h.body, { headers: h.headers }) : undefined; }, async put(k, r) { m.set(k, { body: await r.text(), headers: Object.fromEntries(r.headers) }); } }; };
const ok = body => async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

test('worker: only the listed FPL paths are served', async () => {
  const { route } = await import('../worker/worker.js');
  for (const good of ['bootstrap-static/', 'fixtures/', 'fixtures/?event=16', 'event/16/live/', 'entry/123456/', 'entry/123456/history/', 'entry/123456/transfers/', 'entry/123456/event/15/picks/', 'leagues-classic/314/standings/', 'leagues-classic/314/standings/?page_standings=2', 'element-summary/40/', 'event-status/'])
    assert.notEqual(route(good), null, good);
  for (const bad of ['my-team/123456/', 'me/', 'entry/123456/event/15/picks/?x=1', '../admin', 'bootstrap-static', 'leagues-classic/314/standings/?page_standings=2&x=1'])
    assert.equal(route(bad), null, bad);
});
test('worker: a fresh copy is reused, an old one is asked for again', async () => {
  const { answer } = await import('../worker/worker.js');
  const cache = mem(); let calls = 0;
  const fetcher = async () => { calls++; return new Response(JSON.stringify({ n: calls }), { headers: { 'Content-Type': 'application/json' } }); };
  assert.deepEqual(await (await answer('event/16/live/', cache, 1000, fetcher)).json(), { n: 1 });
  assert.deepEqual(await (await answer('event/16/live/', cache, 1000 + 59000, fetcher)).json(), { n: 1 });
  assert.deepEqual(await (await answer('event/16/live/', cache, 1000 + 61000, fetcher)).json(), { n: 2 });
});
test('worker: when FPL fails the last good copy is sent, marked stale', async () => {
  const { answer } = await import('../worker/worker.js');
  const cache = mem();
  await answer('fixtures/', cache, 0, ok([1]));
  const res = await answer('fixtures/', cache, 10 * 60 * 1000, async () => new Response('The game is being updated.', { status: 503 }));
  assert.equal(res.status, 200); assert.equal(res.headers.get('x-stale'), '1'); assert.deepEqual(await res.json(), [1]);
  const thrown = await answer('fixtures/', cache, 10 * 60 * 1000, async () => { throw new Error('down'); });
  assert.equal(thrown.headers.get('x-stale'), '1');
});
test('worker: with nothing kept, a failure is said plainly', async () => {
  const { answer } = await import('../worker/worker.js');
  const res = await answer('fixtures/', mem(), 0, async () => new Response('The game is being updated.', { status: 503 }));
  assert.equal(res.status, 503); assert.deepEqual(await res.json(), { error: 'updating' });
  assert.equal((await answer('nope/', mem(), 0, ok({}))).status, 404);
});
test('worker: the pages come from web/ with their own kinds, and nothing else does', async () => {
  const { page } = await import('../worker/worker.js');
  const asked = [];
  const fetcher = async url => { asked.push(url); return url.endsWith('missing.js') ? new Response('', { status: 404 }) : new Response('x'); };
  const home = await page('/', fetcher);
  assert.equal(home.status, 200); assert.match(home.headers.get('Content-Type'), /^text\/html/); assert.equal(home.headers.get('Cache-Control'), 'no-cache');
  assert.match(asked[0], /^https:\/\/raw\.githubusercontent\.com\/matisseduffield\/armband\/[0-9a-f]{40}\/web\/index\.html$/);
  assert.equal((await page('/app.js', fetcher)).headers.get('Content-Type'), 'text/javascript; charset=utf-8');
  assert.equal((await page('/fonts/hanken-grotesk-latin.woff2', fetcher)).headers.get('Content-Type'), 'font/woff2');
  assert.equal((await page('/missing.js', fetcher)).status, 404);
  const before = asked.length;
  for (const bad of ['/fonts/../../worker/worker.js', '/.env', '/app.js.map', '/picture.png', '/fonts/']) assert.equal((await page(bad, fetcher)).status, 404, bad);
  assert.equal(asked.length, before); // none of those was even asked for
  assert.equal((await page('/app.js', async () => { throw new Error('down'); })).status, 503);
});
test('worker: an invite link opens the join screen, and nothing else is taken for one', async () => {
  const { joining, default: worker } = await import('../worker/worker.js');
  assert.equal(joining('/join/314/11.22.33'), '/#/join/314/11.22.33');
  assert.equal(joining('/join/314/11'), '/#/join/314/11');
  assert.equal(joining('/join/314/11.22/WzEsW1sxLC0xMF1dXQ'), '/#/join/314/11.22/WzEsW1sxLC0xMF1dXQ', 'house rules ride along');
  assert.equal(joining('/join/314/11.22/has spaces'), null);
  for (const bad of ['/join/', '/join/314', '/join/314/', '/join/x/1', '/join/314/1.2.3.4.5.6.7.8.9', '/join/314/1/more', '/joined/314/1']) assert.equal(joining(bad), null, bad);
  const res = await worker.fetch(new Request('https://sidekick.teloone.au/join/314/11.22.33'));
  assert.equal(res.status, 302); assert.equal(res.headers.get('Location'), '/#/join/314/11.22.33');
});
