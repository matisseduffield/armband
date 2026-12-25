// Sidekick, the app: what is kept on the phone, how FPL's data is fetched and
// kept, and which screen is showing. The screens themselves are in
// screens.js and more.js; the football sums are in fpl.js.
//
// Nothing here signs in to FPL. Every request is a public page of the FPL API,
// asked through Sidekick's own server (worker/worker.js), which keeps a short copy.
(function () {
  'use strict';
  const KEY = 'sidekick.v1';
  const shell = location.protocol === 'app:' || location.hostname === 'appassets.androidplatform.net';
  const API = (shell ? 'https://sidekick.teloone.au' : '') + '/api/fpl/';
  const view = document.getElementById('view'), tabs = document.getElementById('tabs');
  const h = Charts.esc;

  // ---- What the phone remembers --------------------------------------------
  // entry: your FPL team id. me: { player, team }. league: { id, name }.
  // tracked: the rivals you follow, in the order you ticked them (their colours
  // follow that order). people: { id: { player, team } }. nick: { id: nickname }.
  const S = Object.assign({ entry: null, me: null, league: null, tracked: [], people: {}, nick: {}, tz: '', theme: 'system' }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode: lasts until the app closes */ } };
  const ui = {}; // choices that last only while the app is open (which toggle is on, what was searched)

  function theme() {
    const dark = S.theme === 'dark' || (S.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]').content = dark ? '#0E1012' : '#F2F3F0';
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);

  // How much bigger the phone draws text than asked (iPhone Text Size, Android font size), as
  // --ts on the page: boxes sized for text (table columns, the rank ring) grow with it.
  function textScale() {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:100px;line-height:1';
    probe.textContent = 'x'; document.body.appendChild(probe);
    const k = probe.getBoundingClientRect().height / 100; probe.remove();
    document.documentElement.style.setProperty('--ts', Math.min(2, Math.max(.8, k || 1)).toFixed(3));
    document.documentElement.classList.toggle('ts-big', k >= 1.2); // much larger: some rows rearrange
  }
  textScale();

  // ---- Fetching, and keeping what was fetched --------------------------------
  // Every answer is kept in memory and on the phone (IndexedDB). A screen is
  // drawn at once from what is kept; if that copy is older than its time, a
  // fresh one is fetched behind it and the screen is drawn again when it lands.
  const mem = new Map(); // path -> { at, data, stale (when the server's own copy dates from, if FPL is not answering), tried }
  const flying = new Map();
  let usedStale = 0;
  const store = new Promise(done => {
    try {
      const open = indexedDB.open('sidekick', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kept');
      open.onsuccess = () => done(open.result);
      open.onerror = () => done(null);
    } catch { done(null); }
  });
  const kept = {
    get: path => store.then(db => db ? new Promise(done => { const r = db.transaction('kept').objectStore('kept').get(path); r.onsuccess = () => done(r.result || null); r.onerror = () => done(null); }) : null),
    put: (path, rec) => store.then(db => { if (db) try { db.transaction('kept', 'readwrite').objectStore('kept').put({ at: rec.at, data: rec.data, stale: rec.stale, final: rec.final || undefined }, path); } catch { /* full or closed: memory still has it */ } }),
    // Copies not touched for two weeks are dropped when the app starts; a finished gameweek's (final) stay.
    tidy: () => store.then(db => { if (!db) return; const old = Date.now() - 14 * 86400e3, walk = db.transaction('kept', 'readwrite').objectStore('kept').openCursor(); walk.onsuccess = () => { const c = walk.result; if (!c) return; if (c.value.at < old && !c.value.final && !String(c.key).startsWith('archive/')) c.delete(); c.continue(); }; }),
  };
  // What the app made itself and keeps for good (predictions, reports): kept beside FPL's
  // answers under names that start archive/, which the tidy above leaves alone.
  const archive = {
    get: name => kept.get('archive/' + name).then(rec => rec ? rec.data : null),
    put: (name, data) => kept.put('archive/' + name, { at: Date.now(), data }),
    drop: name => store.then(db => { if (db) try { db.transaction('kept', 'readwrite').objectStore('kept').delete('archive/' + name); } catch { /* closed: it stays */ } mem.delete('archive/' + name); }),
    names: under => store.then(db => db ? new Promise(done => { const r = db.transaction('kept').objectStore('kept').getAllKeys(IDBKeyRange.bound('archive/' + under, 'archive/' + under + '\uffff')); r.onsuccess = () => done(r.result.map(k => String(k).slice(8))); r.onerror = () => done([]); }) : []),
  };
  const fail = code => Object.assign(new Error(code), { code });

  function pull(path) {
    if (flying.has(path)) return flying.get(path);
    const p = (async () => {
      let res;
      try { res = await fetch(API + path); } catch { throw fail('offline'); }
      if (!res.ok) {
        let code = res.status === 404 ? 'notfound' : 'unavailable';
        try { const said = (await res.json()).error; if (said === 'updating') code = 'updating'; } catch { /* not JSON */ }
        throw fail(code);
      }
      const rec = { at: Date.now(), data: await res.json(), stale: res.headers.get('x-stale') === '1' ? Number(res.headers.get('x-kept-at')) || 1 : 0, tried: Date.now() };
      if (forever.has(path) && !rec.stale) rec.final = FINAL;
      mem.set(path, rec); kept.put(path, rec);
      return rec;
    })().finally(() => flying.delete(path));
    flying.set(path, p);
    return p;
  }

  // The copy of an answer in memory, else the one on the phone.
  async function have(path) {
    let rec = mem.get(path);
    if (!rec) { rec = await kept.get(path); if (rec && !mem.has(path)) mem.set(path, rec); rec = mem.get(path) || rec; }
    return rec;
  }
  // The answer for one FPL path, fresh for `ttl` seconds. ttl Infinity: a finished gameweek's
  // answer, which FPL won't change again, so the copy on the phone is kept for good. Only a copy
  // asked for since the week was finished counts as that (final: FINAL): one from while it was
  // being played has the scores of that moment, and is asked for once more like any old copy.
  // (Copies marked final: true by an earlier version may be such, and are asked for again too.)
  const forever = new Set(), FINAL = 2;
  async function get(path, ttl = 300) {
    if (ttl === Infinity) forever.add(path);
    const rec = await have(path);
    if (!rec) return (await pull(path)).data;
    if (rec.stale) usedStale = usedStale ? Math.min(usedStale, rec.stale) : rec.stale;
    const old = ttl === Infinity ? rec.final !== FINAL : Date.now() - rec.at >= ttl * 1000 || rec.stale;
    if (old && !(rec.tried && Date.now() - rec.tried < 30000)) {
      rec.tried = Date.now();
      pull(path).then(again, () => { /* keep showing the kept copy */ });
    }
    return rec.data;
  }

  // An answer no older than `ttl` seconds, waited for rather than drawn from an old copy first: for
  // what is worked out once and kept (a final report). ttl Infinity as for get. Answers { data, sure };
  // sure is false when FPL didn't answer and an older copy had to do, so nothing made from it should be kept.
  async function fresh(path, ttl = 300) {
    if (ttl === Infinity) forever.add(path);
    let rec = await have(path);
    const good = r => r && !r.stale && (r.final === FINAL || (ttl !== Infinity && Date.now() - r.at < ttl * 1000));
    if (!good(rec) && !(rec && rec.failed && Date.now() - rec.failed < 30000)) {
      try { rec = await pull(path); if (rec.stale) rec.failed = Date.now(); } catch (e) { if (!rec) throw e; rec.failed = Date.now(); }
    }
    if (!good(rec)) usedStale = usedStale ? Math.min(usedStale, rec.stale || rec.at) : rec.stale || rec.at;
    return { data: rec.data, sure: good(rec) };
  }
  // Whether the copy held for a finished gameweek's path is FPL's last word on it.
  const settled = path => (mem.get(path) || {}).final === FINAL;

  // The two answers every screen needs, with the look-ups built once.
  let C = null;
  async function core() {
    const quick = C && C.playing ? 60 : 300;
    const [b, all] = await Promise.all([get('bootstrap-static/', quick), get('fixtures/', quick)]);
    // While a gameweek is played its own matches (scores, minutes) come from that week's list,
    // which the server keeps for a minute only; the season's list can be a few minutes behind.
    let wk = null;
    const was = C && C.all === all && C.b === b ? C.season : FPL.season(b, all, Date.now());
    if (was.current && ['locked', 'live', 'provisional'].includes(was.status)) try { wk = await get(`fixtures/?event=${was.current.id}`, 45); } catch { wk = null; }
    if (!C || C.b !== b || C.all !== all || C.wk !== wk) {
      const typeOf = {}, by = wk && wk.length ? FPL.byId(wk) : null, f = by ? all.map(x => by[x.id] || x) : all;
      for (const e of b.elements) typeOf[e.id] = e.element_type;
      C = { b, f, all, wk, el: FPL.byId(b.elements), teams: FPL.byId(b.teams), types: FPL.byId(b.element_types), typeOf, grid: FPL.fixtureGrid(f), rated: null };
    }
    C.season = FPL.season(b, C.f, Date.now());
    // A gameweek is being played: its deadline has passed and FPL has not yet made it final.
    C.playing = !!C.season.current && ['locked', 'live', 'provisional'].includes(C.season.status);
    // Looking ahead to the next deadline: from the moment the last match ends (FPL opens transfers and
    // the next gameweek long before it confirms bonus points), not only once the week is final.
    C.ahead = !C.playing || (C.season.status === 'provisional' && !!C.season.next);
    return C;
  }

  // One gameweek for a list of managers: every player's points, and each
  // manager's score as it stands. A manager whose picks can't be had comes
  // back as { id, missing } and the screen says so.
  async function gameweek(gw, ids) {
    const c = await core(), over = gw < c.season.current.id || !c.playing, ev = c.b.events.find(e => e.id === gw) || {};
    // Once FPL has checked a finished gameweek its answers stay as they are: kept on the phone for good.
    const done = ev.finished && ev.data_checked, ttl = done ? Infinity : over ? 3600 : 120;
    const players = FPL.livePlayers(c.b, c.f, await get(`event/${gw}/live/`, done ? Infinity : over ? 3600 : 60), gw);
    const rows = await Promise.all(ids.map(async id => {
      try {
        const picks = await get(`entry/${id}/event/${gw}/picks/`, ttl);
        const m = FPL.managerLive(picks, players, c.typeOf), eh = picks.entry_history || {};
        if (over && eh.points != null) { m.points = eh.points; m.net = eh.points - m.hits; } // FPL's own final figure
        return { id, picks, m, total: FPL.liveTotal(picks, m.net) - await carry(id) };
      } catch (e) { return { id, missing: e.code || 'unavailable' }; }
    }));
    return { players, rows, over };
  }

  // The last squad FPL locked for a manager that carries on into the next gameweek: this week's, or,
  // after a Free Hit, the one from the week before, which they go back to. { gw, picks (the picks answer) }.
  async function standing(c, id) {
    const s = c.season; let gw = s.current.id, picks = await get(`entry/${id}/event/${gw}/picks/`, c.playing ? 120 : 3600);
    if (picks.active_chip === 'freehit' && s.next && gw > 1) { gw -= 1; picks = await get(`entry/${id}/event/${gw}/picks/`, 3600); }
    return { gw, picks };
  }
  // Each manager's squad as it stands for what comes next: yours as FPL shows it to you when you
  // are signed in on this phone (transfers made and all), everyone else's as FPL last locked it, or,
  // after a Free Hit, the squad they go back to. { [id]: { picks: [{ element, cap, vice, bench }], gw } }
  async function squads() {
    const c = await core(), s = c.season, out = {};
    if (!s.current) return out;
    const norm = list => list.map(p => ({ element: p.element, cap: !!p.is_captain, vice: !!p.is_vice_captain, bench: p.position > 11 }));
    await Promise.all(everyone().map(async id => {
      try {
        const N = window.App && window.App.native, mine = id === S.entry && s.next && N ? N.team() : null;
        if (mine && mine.team && mine.team.picks) { out[id] = { picks: norm(mine.team.picks), gw: s.next.id }; return; }
        const { gw, picks: p } = await standing(c, id);
        out[id] = { picks: norm(p.picks), gw };
      } catch { /* FPL has no answer for this one: left out */ }
    }));
    return out;
  }

  // ---- People ----------------------------------------------------------------
  const everyone = () => [S.entry, ...S.tracked];
  // FPL's own league table counts points from the gameweek the league started, not from the
  // start of the season, so every total shown among the group does the same. start(): that
  // gameweek (1 for most leagues). carried(weeks, from): what a manager had before it.
  async function start() {
    if (!S.league) return 1;
    try { const x = await get(`leagues-classic/${S.league.id}/standings/`, 3600); return (x.league && x.league.start_event) || 1; } catch { return 1; }
  }
  const carried = (weeks, from) => { let t = 0; for (const w of weeks || []) if (w.event < from) t = w.total_points; return t; };
  // A manager's points before the league started (0 when it started in Gameweek 1).
  async function carry(id) {
    const from = await start();
    if (from <= 1) return 0;
    try { return carried((await get(`entry/${id}/history/`)).current, from); } catch { return 0; }
  }
  // Where you and the rivals you track stand among yourselves: totals, the last
  // gameweek's points, and each one's place in the group now and a gameweek ago.
  // Nobody else in the league counts. A manager FPL has no answer for is marked lost.
  // While a gameweek is being played the points are counted from each one's players, as Race
  // counts them: FPL's own totals can be behind until the day's matches are over.
  async function group() {
    const from = await start(), c = await core(), cur = c.season.current;
    const live = c.playing ? await gameweek(cur.id, everyone()).then(g => Object.fromEntries(g.rows.filter(r => !r.missing).map(r => [r.id, r])), () => ({})) : {};
    const rows = await Promise.all(everyone().map(async id => {
      try {
        const [e, hist] = await Promise.all([get(`entry/${id}/`), get(`entry/${id}/history/`).catch(() => null)]);
        const weeks = (hist && hist.current) || [], had = carried(weeks, from);
        const now = weeks.find(w => w.event === e.current_event) || {}, last = weeks.filter(w => cur && w.event < cur.id).pop(), on = live[id];
        // A gameweek ago: nothing to compare with in the first one the league counts.
        const before = last && last.event >= from ? last.total_points - had : null;
        if (on) return { id, weeks, team: e.name, gw: wk(on.m.points, on.m.hits), total: on.total, before };
        return { id, weeks, team: e.name, gw: e.summary_event_points == null ? null : wk(e.summary_event_points, now.event_transfers_cost), total: e.summary_overall_points - had, before };
      } catch (e) { return { id, lost: e.code || 'unavailable' }; }
    }));
    // House rules: the group's own penalties and bonuses, entered by hand or earned every
    // finished gameweek. They are added to the totals when the table is set to show adjusted
    // totals, and carried beside them (plus) when it shows both. Last week's places count only
    // what was entered before this gameweek's deadline and the weeks before this one.
    const rules = S.rules || {}, at = cur ? Date.parse(cur.deadline_time) : null;
    const hs = Object.fromEntries(rows.filter(r => !r.lost).map(r => [r.id, r.weeks])), done = Math.max(0, ...c.b.events.filter(e => e.finished).map(e => e.id));
    auto = FPL.weekly(hs, rules, from, done);
    const add = (x, y) => { const o = { ...x }; for (const k in y) o[k] = (o[k] || 0) + y[k]; return o; };
    const plus = add(FPL.adjustments(rules.ledger), auto);
    const old = at ? add(FPL.adjustments(rules.ledger, at), FPL.weekly(hs, rules, from, Math.min(done, cur.id - 1))) : plus;
    for (const r of rows) delete r.weeks;
    for (const r of rows) if (!r.lost) {
      r.official = r.total; r.plus = plus[r.id] || 0;
      if (rules.show === 'adjusted') { r.total += r.plus; if (r.before != null) r.before += old[r.id] || 0; }
    }
    const ok = rows.filter(r => !r.lost), now = FPL.places(ok.map(r => [r.id, r.total]));
    const then = ok.every(r => r.before != null) ? FPL.places(ok.map(r => [r.id, r.before])) : {};
    for (const r of ok) { r.place = now[r.id]; r.was = then[r.id] || null; }
    return rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  }
  // What house rules add to a season total wherever one is shown: nothing unless the table is set to adjusted totals.
  // auto: what the every-gameweek rules have earned each manager, as group() last worked it out.
  let auto = {};
  const adj = id => S.rules && S.rules.show === 'adjusted' ? (FPL.adjustments(S.rules.ledger)[id] || 0) + (auto[id] || 0) : 0;
  const earned = () => auto;
  // A gameweek's score as FPL shows it: transfer hits come off the season total only, unless the
  // group's house rules take them off the week as well.
  const hitsWeek = () => !!(S.rules && S.rules.hitsWeek);
  const wk = (points, hits) => (points || 0) - (hitsWeek() ? hits || 0 : 0);
  const first = full => FPL.proper(full).split(' ')[0] || 'Manager';   // MITCHELL arrives from FPL in capitals: shown as Mitchell
  // Names a glance could mix up: the same, or one letter changed, added or dropped (4 letters or more).
  function close(a, b) {
    a = a.toLowerCase(); b = b.toLowerCase();
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return a.length - i - j <= 1 && b.length - i - j <= 1;
  }
  function who(id) {
    if (S.nick[id]) return S.nick[id];
    const p = id === S.entry ? S.me : S.people[id];
    if (!p) return 'Manager';
    // Two people with the same first name, or one a letter apart (Zach and Zack), get the first letter of their surname too.
    const mine = first(p.player), same = everyone().filter(x => { const q = x === S.entry ? S.me : S.people[x]; return q && !S.nick[x] && close(first(q.player), mine); });
    return same.length > 1 ? mine + ' ' + (FPL.proper(p.player).split(' ').pop()[0] || '') : mine;
  }
  // One fixed colour each: yours first, then your rivals in the order you ticked them.
  const colour = id => id === S.entry ? 'var(--m1)' : S.tracked.includes(id) ? `var(--m${S.tracked.indexOf(id) + 2})` : 'var(--faint)';

  // ---- Words and numbers -----------------------------------------------------
  const zone = () => S.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  function parts(iso) {
    const out = {};
    for (const p of new Intl.DateTimeFormat('en-AU', { timeZone: zone(), weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(iso))) out[p.type] = p.value;
    return { day: `${out.weekday} ${out.day} ${out.month}`, time: `${out.hour}:${out.minute} ${String(out.dayPeriod || '').toLowerCase()}`, weekday: out.weekday };
  }
  const num = n => n == null ? '' : Number(n).toLocaleString('en-AU');
  const arrow = d => d > 0 ? '<i class="up"></i>' : d < 0 ? '<i class="dn"></i>' : '';
  // A player's availability in a word, or '' when fit.
  function flag(e) {
    const c = e.chance_of_playing_next_round;
    if (c != null && c < 100) return c === 0 ? (e.status === 's' ? 'Banned' : 'Out') : c + '%';
    return e.status === 'i' ? 'Injured' : e.status === 's' ? 'Banned' : e.status === 'u' || e.status === 'n' ? 'Out' : e.status === 'd' ? 'Doubt' : '';
  }
  // Your starters who may not play in gameweek gw: flagged by FPL or without a match.
  // picks: [{ element, cap, bench }]. Answers [{ e, cap, word, bad }], the captain first.
  function warnings(c, picks, gw) {
    return picks.filter(p => !p.bench).map(p => {
      const e = c.el[p.element]; if (!e) return null;
      const word = flag(e) || (((c.grid[e.team] || {})[gw] || []).length ? '' : 'No game');
      return word ? { e, cap: !!p.cap, word, bad: !/%|Doubt/.test(word) } : null;
    }).filter(Boolean).sort((a, b) => b.cap - a.cap || b.bad - a.bad);
  }
  // A team's next match as a small coloured label. way: also say home or away.
  // xp: his expected points, put first (then the opponent, without home or away).
  function next(c, team, gw, way, xp) {
    const games = (c.grid[team] || {})[gw] || [];
    if (!games.length) return `<div class="nxt" style="background:var(--f3);color:var(--f3t)">${xp != null ? `<b class="xp">${xp}</b>` : 'No game'}</div>`;
    const g = games[0];
    return `<div class="nxt" style="background:var(--f${g.fdr});color:var(--f${g.fdr}t)">${xp != null ? `<b class="xp">${xp}</b>` : ''}${h(c.teams[g.opp].short_name)}${way && xp == null ? `<small>${g.home ? 'H' : 'A'}</small>` : ''}${games.length > 1 ? ' +' + (games.length - 1) : ''}</div>`;
  }

  // ---- Pieces every screen uses ----------------------------------------------
  // A transfer: the player in (green arrow) over the player out (red arrow), each with his shirt and,
  // when given, his points; what the move came to at the right. got/gave/gain may be null (not played yet).
  function swap(c, t) {
    const one = (id, up, pts) => { const e = c.el[id] || {}, team = (c.teams[e.team] || {}).short_name;
      return `<div class="${up ? 'in' : 'out'}">${Kits.shirt(team, e.element_type === 1)}<i class="${up ? 'up' : 'dn'}"></i><b>${h(e.web_name || 'Player')}</b>${pts != null ? `<em>${pts}</em>` : ''}</div>`; };
    const g = t.gain;
    return `<div class="sw"><div>${one(t.in, true, t.got)}${one(t.out, false, t.gave)}</div>${g != null || t.when ? `<strong class="${g > 0 ? 'p' : g < 0 ? 'n' : ''}">${g == null ? '' : `<span>${(g > 0 ? '+' : g < 0 ? '−' : '') + Math.abs(g)}</span>`}${t.when ? `<small>${h(t.when)}</small>` : ''}</strong>` : ''}</div>`;
  }
  // A player as the start of a row: his shirt, then his name over a small line (sub is HTML).
  function pl(c, e, sub, strong) {
    const team = (c.teams[e.team] || {}).short_name;
    return `<div class="pid">${Kits.shirt(team, e.element_type === 1)}<div><div class="n"${strong ? ' style="font-weight:780"' : ''}>${h(e.web_name)}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div></div>`;
  }
  // A match as one row: home shirt and name, the time or score in the middle, away. o.short: team codes.
  function fixture(c, f, o = {}) {
    const th = c.teams[f.team_h] || {}, ta = c.teams[f.team_a] || {}, over = f.finished_provisional || f.finished;
    // Names short enough for a phone row: "Coventry City" is Coventry, "Crystal Palace" Palace.
    const nm = t => h(o.short ? t.short_name : String(t.name || '').replace(/^Crystal /, '').replace(/^Nott'm /, '').replace(/^(?!Man )(.+) (City|Town|United|Athletic)$/, '$1'));
    // A result: the score in a pill, the winner's goals green and the loser's red; the winner's name bold, the loser's muted.
    const hs = f.team_h_score ?? 0, as = f.team_a_score ?? 0, way = !f.started ? 0 : hs > as ? 1 : hs < as ? -1 : 0;
    const goal = (v, me) => `<i class="${way === 0 ? '' : way === me ? 'w' : 'l'}">${v}</i>`;
    const mid = f.started ? `<b class="sc${over ? '' : ' on'}">${goal(hs, 1)}<em>–</em>${goal(as, -1)}${over ? '' : `<small>${f.minutes || 0} min</small>`}</b>` : `<b class="t">${f.kickoff_time ? parts(f.kickoff_time).time : 'TBC'}</b>`;
    const side = me => way === 0 ? '' : way === me ? ' class="w"' : ' class="l"';
    return `<a class="fx" href="#/match/${f.id}"><span${side(1)}><i data-min=".66" data-short="${h(th.short_name || '')}">${nm(th)}</i>${Kits.shirt(th.short_name)}</span>${mid}<span${side(-1)}>${Kits.shirt(ta.short_name)}<i data-min=".66" data-short="${h(ta.short_name || '')}">${nm(ta)}</i></span>${o.note ? `<small class="fn">${o.note}</small>` : ''}${o.odds ? odds(th, ta, o.odds) : ''}</a>`;
  }
  // Win chance in a thin bar under a fixture: home, draw, away, each in its share.
  function odds(th, ta, o) {
    const pc = Predict.percents(o), a = Kits.tone(th.short_name), b0 = Kits.tone(ta.short_name), b = b0 === a ? `color-mix(in srgb, ${b0} 45%, var(--card))` : b0;
    return `<div class="fo"><small>${pc[0]}%</small><div class="wpb s"><i style="flex:${pc[0]};background:${a}"></i><i class="d" style="flex:${pc[1]}"></i><i style="flex:${pc[2]};background:${b}"></i></div><small>${pc[2]}%</small></div>`;
  }

  // The top of a screen. o: { over (small line above), back: [href, word], tag, live, side }
  // A screen with a back arrow carries its title on the arrow's row, centred, so the
  // screen starts higher; the tab screens keep their big title.
  const backArrow = b => `<a class="bk" href="${b[0]}" data-act="back" aria-label="${h(b[1])}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg></a>`;
  const head = (title, o = {}) => {
    if (o.back) {
      const sub = o.sub || o.tag || o.over;
      return `<div class="hd bar${o.side ? ' sd' : ''}">${backArrow(o.back)}<div class="bt">${title ? `<b data-min=".75">${h(title)}</b>` : ''}${sub ? `<small class="${o.live ? 'live' : ''}">${h(sub)}</small>` : ''}</div><div class="bs">${o.side || ''}</div></div><!--stale-->`;
    }
    return `<div class="hd">${o.over || o.side ? `<div class="lg"><span>${h(o.over || '')}</span>${o.side || ''}</div>` : ''}<div class="h1"><b>${h(title)}</b>${o.tag ? `<span class="${o.live ? 'live' : ''}">${h(o.tag)}</span>` : ''}</div></div><!--stale-->`;
  };
  const WORDS = {
    updating: 'FPL is updating the game. That usually takes under an hour after a deadline.',
    offline: 'No connection right now.',
    notfound: 'FPL has no record of that.',
    unavailable: 'FPL isn’t answering right now.',
  };
  const missing = code => WORDS[code] || WORDS.unavailable;
  // A whole screen that can't be drawn: one picture, a few words, one button.
  const OOPS = {
    offline: ['No connection', 'Check your internet and try again.', '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/><path d="M3 3l18 18"/>'],
    updating: ['FPL is updating', 'Usually back within the hour.', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
    notfound: ['Not found', 'FPL has no record of that.', '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>'],
    unavailable: ['FPL isn’t answering', 'Try again in a minute.', '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/>'],
  };
  // back: the screen was opened from another, so it keeps its way back; a thing FPL has no
  // record of won't turn up by trying again, so that button goes back instead.
  const problem = (e, title, back) => {
    const [t, line, pic] = OOPS[e && e.code] || OOPS.unavailable, gone = e && e.code === 'notfound' && back;
    return head(title || (back ? '' : 'Fantasy Sidekick'), back ? { back: [back, 'Back'] } : {}) + `<div class="oops"><svg viewBox="0 0 24 24" aria-hidden="true">${pic}</svg><b>${t}</b><p>${line}</p><button class="btn quiet" data-act="${gone ? 'back' : 'retry'}">${gone ? 'Go back' : 'Try again'}</button></div>`;
  };

  // ---- Which screen ----------------------------------------------------------
  const screens = {}, acts = {}, typed = {};
  const ICON = {
    home: '<path d="M4 11.5 12 4l8 7.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
    team: '<path d="M8.5 4 3 7l2 4.2 2.2-1V20h9.6v-9.8l2.2 1L21 7l-5.5-3a3.6 3.6 0 0 1-7 0z"/>',
    gameweek: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
    league: '<path d="M5.5 20v-8M12 20V4.5M18.5 20v-11"/>',
    players: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  };
  // Five tabs. Gameweek holds the week's matches, the race, predictions, squads and
  // the report; Players holds players, prices, news and clubs. A screen reached by a switch
  // along the top of a tab (UNDER) keeps that tab lit.
  const TABS = [['home', 'Home'], ['team', 'Team'], ['gameweek', 'Gameweek'], ['league', 'League'], ['players', 'Players']];
  const DETAIL = new Set(['player', 'match', 'club', 'manager']);
  const UNDER = { plan: 'team', chips: 'team', compare: 'players', club: 'players', clubs: 'players', player: 'players', prices: 'players', news: 'players', settings: 'home', season: 'team', names: 'league', rules: 'league', group: 'league', manager: 'league', live: 'gameweek', predict: 'gameweek', report: 'gameweek', squads: 'gameweek', match: 'gameweek' };
  // The views a tab's switch moves between: each is the tab itself, so Back from one leaves the tab.
  const VIEWS = new Set([...TABS.map(t => t[0]), 'season', 'live', 'predict', 'squads', 'report', 'prices', 'news', 'clubs']);
  // Links kept from before the tabs changed (widgets, notifications, old bookmarks).
  const OLD = { more: () => 'players', fixtures: ([a]) => a === 'table' ? 'clubs' : a === 'run' ? 'clubs/run' : 'gameweek/' + (a || 'matches') };
  const where = () => { const p = location.hash.replace(/^#\/?/, '').split('/'); return { name: p[0] || 'home', arg: p.slice(1) }; };

  // trail: the screens opened one from another, [{ id, hash, spot }], so Back knows whether there
  // is one to return to, and where on it you were. Switching tab starts it again. The id is kept in
  // the browser's history too, which is how a step back is told from a link to the same screen.
  let turn = 0, shown = '', trail = [], swapping = false, seq = Date.now(), hold = null;
  function walked() {
    const hash = location.hash || '#/home', id = history.state && history.state.id, i = id ? trail.findIndex(t => t.id === id) : -1;
    hold = null;
    if (i >= 0) { if (i < trail.length - 1 && trail[i].spot) hold = { ...trail[i].spot, until: Date.now() + 8000 }; trail.length = i + 1; }
    else {
      const step = { id: id || ++seq, hash };
      if (!id) history.replaceState({ id: step.id }, '');
      if (swapping && trail.length) trail[trail.length - 1] = step; else trail.push(step);
    }
    swapping = false;
  }
  // Go to a screen in place of this one, so Back skips this one.
  function swapTo(hash) {
    if (hash === location.hash) { draw(); return; }
    swapping = true; location.replace(hash);
  }
  // A few names as one line: "Ann", "Ann and Bo", "Ann, Bo and Cy". Already safe HTML or plain text, as given.
  const list = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  // The screen Back would return to, if this one was opened from another.
  const cameFrom = () => trail.length > 1 ? trail[trail.length - 2].hash.replace(/^#\/?/, '').split('/')[0] : '';
  // Where you are on a screen: how far down, and how far along each row that swipes sideways.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const SIDEWAYS = '.ms, .ms2, .fgw, .fil, .mcs';
  function leaving() {
    const last = trail[trail.length - 1];
    if (!last || last.hash !== shown || view.querySelector('.skel')) return;
    last.spot = { y: scrollY, x: [...view.querySelectorAll(SIDEWAYS)].map(el => el.scrollLeft) };
  }
  // Back on a screen: where you left it. A part still being worked out can leave the page too
  // short at first, so the place is kept until the page reaches it or a finger moves it.
  function resume() {
    [...view.querySelectorAll(SIDEWAYS)].forEach((el, i) => { if (!hold.x[i]) return; el.scrollLeft = hold.x[i]; if (el.matches('.ms2')) pager.at = hold.x[i]; });
    scrollTo(0, hold.y);
    if (scrollY >= hold.y - 2 || Date.now() > hold.until) hold = null;
  }
  for (const kind of ['touchstart', 'wheel', 'keydown']) addEventListener(kind, () => { hold = null; }, { passive: true });
  // Back, from the page's own link or the phone's button. Says whether it went anywhere.
  function goBack() {
    const r = where();
    if (trail.length > 1) { history.back(); return true; }
    if (r.name === 'home' || (r.name === 'setup' && !S.entry)) return false;
    trail = []; swapTo('#/' + (VIEWS.has(r.name) ? 'home' : UNDER[r.name] || 'home'));
    return true;
  }
  // Back to a screen already open under this one, however far down, or that screen in place of this one.
  function backTo(hash) {
    const i = trail.slice(0, -1).map(t => t.hash).lastIndexOf(hash);
    if (i >= 0) history.go(i - trail.length + 1); else swapTo(hash);
  }
  window.sidekickBack = goBack;
  async function draw(o) {
    const my = ++turn, r = where(), fresh = (location.hash || '#/home') !== shown;
    if (!S.entry && r.name !== 'setup' && r.name !== 'join') { swapTo('#/setup'); return; }
    if (OLD[r.name]) { swapTo('#/' + OLD[r.name](r.arg)); return; }
    const screen = screens[r.name] || screens.home;
    usedStale = 0;
    // A slow screen shows its outline first, and the outline is what slides in: the page
    // then fades in over it, so the move happens once (not a slide, a pause and a second slide).
    let skel = false;
    const slow = fresh && setTimeout(() => { if (my !== turn) return; view.innerHTML = skeleton(r.name); skel = true; if (shown) moved(r, false); }, 300);
    let html;
    try { html = await screen(r.arg); } catch (e) { if (!e.code) console.error(e); html = problem(e, '', UNDER[r.name] ? '#/' + UNDER[r.name] : ''); }
    clearTimeout(slow);
    if (my !== turn) return;
    const banner = usedStale ? `<div class="stale">FPL isn’t answering. Showing what it said ${usedStale > 1 ? 'at ' + parts(usedStale).time + ' on ' + parts(usedStale).day : 'earlier'}.</div>` : '';
    if (!fresh && view.classList.contains('enter')) { view.classList.remove('enter', 'soft'); clearTimeout(entered); } // a redraw never replays the opening
    if (!fresh) view.classList.remove('wkr', 'wkl', 'sgmv'); // nor the slide of the cards under a ‹ › or a switch
    // Rows that swipe sideways stay where they were when the same screen is drawn again.
    const rows = () => [...view.querySelectorAll(SIDEWAYS)], along = fresh ? [] : rows().map(el => el.scrollLeft);
    const stay = () => { const now = rows(); if (now.length === along.length) now.forEach((el, i) => { if (along[i]) el.scrollLeft = along[i]; }); };
    const was = fresh ? null : numbers(), segsWere = segs();
    view.innerHTML = html.replace('<!--stale-->', banner); // under the heading
    const segMove = pills(segsWere);
    if (was) counted(was);
    if (fresh && shown && !skel) moved(r, segMove);
    if (fresh && !hold) enter(segMove, skel); // a screen you come back to is as you left it: nothing rises in again
    else if (o && o.soft) enter(false, true); // a result that was being worked out fades in where it stands
    if (!fresh) stay();
    requestAnimationFrame(() => { fit(view); pager(view); weeks(view); if (!fresh) stay(); });
    // A player, match, club or manager opened from a tab keeps that tab lit (no jump to More).
    const tab = DETAIL.has(r.name) && tabs.dataset.on ? tabs.dataset.on : UNDER[r.name] || r.name;
    tabs.hidden = r.name === 'setup' || r.name === 'join';
    // No tab bar: the page ends at the safe area, or at its own button when it has one (the dock).
    view.classList.toggle('bare', tabs.hidden);
    view.classList.toggle('docked', !!view.querySelector('.dock'));
    const popped = tab !== tabs.dataset.on && tabs.dataset.on != null; tabs.dataset.on = tab;
    tabs.innerHTML = TABS.map(([k, word]) => `<a href="#/${k}" data-act="tab" class="${k === tab ? 'on' + (popped ? ' pop' : '') : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${ICON[k]}</svg>${word}</a>`).join('');
    if (fresh) { shown = location.hash || '#/home'; pager.at = 0; if (!hold) scrollTo(0, 0); }
    if (hold) { fit(view); weeks(view); resume(); }
    tick();
    if (App.drawn) App.drawn(r.name); // the phone app, if the page is inside one (native.js)
  }
  // ---- Text that would end in "…": a long name is drawn a little smaller until it
  // fits (down to four fifths of its size); a line of several words wraps instead.
  function fit(root) {
    // Measured to the fraction of a pixel: scrollWidth is rounded, and a name half a
    // pixel too wide still ends in "…".
    const over = (el, cs) => {
      const r = document.createRange(); r.selectNodeContents(el);
      return r.getBoundingClientRect().width > el.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + .01;
    };
    const shrunk = new Set(); // a name inside one already made smaller is not made smaller again
    for (const el of root.querySelectorAll('*')) {
      if (el.scrollWidth < el.clientWidth || !el.clientWidth) continue;
      const cs = getComputedStyle(el);
      if (shrunk.has(el.parentElement)) { if (el.dataset.short && cs.textOverflow === 'ellipsis' && over(el, cs)) el.textContent = el.dataset.short; continue; }
      if (cs.textOverflow !== 'ellipsis' || !over(el, cs)) continue;
      // The phone's larger text (iPhone Text Size, Android font size) scales a size set
      // here once more, so learn that factor first: else a long name grows instead.
      const size = parseFloat(cs.fontSize), words = el.textContent.trim().split(/\s+/).length;
      el.style.fontSize = size + 'px';
      const k = parseFloat(getComputedStyle(el).fontSize) / size || 1;
      if (words >= 4 && size / k <= 13.5) { el.style.fontSize = ''; el.style.whiteSpace = 'normal'; continue; }
      for (let f = size - .5; f >= size * (+el.dataset.min || .8) && over(el, cs); f -= .5) el.style.fontSize = f / k + 'px';
      // Still too long at the smallest size: a short name, where there is one (BOU for Bournemouth).
      if (el.dataset.short && over(el, cs)) { el.style.fontSize = ''; el.textContent = el.dataset.short; }
      shrunk.add(el);
    }
  }
  if (document.fonts) document.fonts.ready.then(() => fit(view));

  // ---- Rows of cards swiped a page at a time (.ms2), with dots (.msd) that follow.
  function pager(root) {
    for (const row of root.querySelectorAll('.ms2')) {
      const dots = row.nextElementSibling && row.nextElementSibling.classList.contains('msd') ? [...row.nextElementSibling.children] : [];
      const mark = () => { const at = Math.round(row.scrollLeft / Math.max(1, row.clientWidth + 8)); dots.forEach((d, i) => d.classList.toggle('on', i === Math.min(at, dots.length - 1))); };
      if (pager.at) row.scrollLeft = pager.at; // a redraw keeps the page you were on
      row.addEventListener('scroll', () => { pager.at = row.scrollLeft; mark(); }, { passive: true }); mark();
    }
  }
  // ---- Week grids (.fgw > .fg): as many whole weeks as fit the screen, sharing its width, so no
  // week is ever cut at the edge; a swipe moves a week at a time and a fade shows there is more.
  function weeks(root) {
    for (const w of root.querySelectorAll('.fgw')) {
      const g = w.firstElementChild, heads = [...g.querySelectorAll('.h:not(.t)')], n = heads.length;
      if (!n) continue;
      g.style.gridTemplateColumns = `max-content repeat(${n}, min-content)`;
      const team = g.querySelector('.t').offsetWidth, need = Math.max(51, ...heads.map(x => x.offsetWidth));
      const room = w.clientWidth - team - 14, k = Math.max(1, Math.min(n, Math.floor(room / (need + 3))));
      g.style.gridTemplateColumns = `max-content repeat(${n}, ${Math.floor(room / k - 3)}px)`;
      w.style.scrollPaddingLeft = team + 3 + 'px';
      const edge = () => w.classList.toggle('more', w.scrollLeft + w.clientWidth < w.scrollWidth - 4);
      if (!w.dataset.on) { w.dataset.on = 1; w.addEventListener('scroll', edge, { passive: true }); }
      edge();
    }
  }
  let fitting;
  addEventListener('resize', () => { clearTimeout(fitting); fitting = setTimeout(() => { textScale(); fit(view); weeks(view); }, 150); });

  // ---- While a screen loads for the first time: grey shapes like the screen to come.
  const SHAPES = { player: ['hero', 'cards', 'tile', 'tile'], match: ['score', 'rows', 'tile'], manager: ['hero', 'grid'], live: ['hero', 'rows'], gameweek: ['rows', 'rows'], league: ['strip', 'rows'], clubs: ['rows', 'rows'] };
  function skeleton(name) {
    const block = k => k === 'cards' ? `<div class="skc">${'<i class="sk"></i>'.repeat(5)}</div>`
      : k === 'rows' ? `<div class="sk skr">${'<i></i>'.repeat(5)}</div>`
      : `<div class="sk sk-${k}"></div>`;
    return `<div class="skel" aria-busy="true" aria-label="Loading"><div class="hd"><i class="sk skt"></i></div><div class="pad">${(SHAPES[name] || ['hero', 'tile', 'rows']).map(block).join('')}</div></div>`;
  }

  // ---- Numbers that changed since the screen was last drawn count up to their new value.
  const digits = t => { const v = Number(String(t).replace(/[^0-9.-]/g, '')); return Number.isFinite(v) && /\d/.test(t) ? v : null; };
  function numbers() { const was = {}; for (const el of view.querySelectorAll('[data-n]')) was[el.dataset.n] = el.textContent; return was; }
  function counted(was) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const el of view.querySelectorAll('[data-n]')) {
      const before = was[el.dataset.n], to = digits(el.textContent), from = before == null ? null : digits(before);
      if (from == null || to == null || from === to) continue;
      el.classList.add(to > from ? 'rose' : 'fell');
      setTimeout(() => el.classList.remove('rose', 'fell'), 1400);
      if (calm || Math.abs(to - from) > 400) continue;
      const end = el.textContent, start = performance.now(), comma = end.includes(',');
      const step = now => {
        const k = Math.min(1, (now - start) / 650), v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
        el.textContent = k < 1 ? (comma ? v.toLocaleString('en-GB') : String(v)) : end;
        if (k < 1 && el.isConnected) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  // ---- Movement: a screen opened from another slides in from the right, Back slides
  // in from the left, a tab fades in.
  let deep = 0, entered = 0, weekWay = 0;
  // A player's numbers start loading as a finger lands on him, before the tap ends.
  document.addEventListener('pointerdown', e => { const a = e.target.closest && e.target.closest('a[href^="#/player/"]'); if (a) get(`element-summary/${a.getAttribute('href').split('/')[2]}/`, 1800).catch(() => {}); }, { passive: true });
  // A tap on ‹ or › of a gameweek chooser: the next screen slides the way you went.
  document.addEventListener('click', e => { const a = e.target.closest('.wk a'); weekWay = a ? (a.textContent.includes('‹') ? -1 : 1) : 0; }, true);
  function moved(r, segMove) {
    const depth = trail.length, way = weekWay; weekWay = 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { deep = depth; return; }
    const tab = TABS.some(t => t[0] === r.name && !r.arg.length);
    // A switch along the top (Matches | Table | Difficulty, the League tabs) keeps the
    // header and the switch still; only what's under it moves.
    const cls = way ? (way > 0 ? 'wkr' : 'wkl') : segMove ? 'sgmv' : tab ? 'fade' : depth > deep ? 'in' : depth < deep ? 'back' : 'fade';
    deep = depth;
    view.classList.remove('in', 'back', 'fade', 'wkr', 'wkl', 'sgmv'); void view.offsetWidth; view.classList.add(cls);
  }
  // ---- Switches (.seg): the highlight is a pill of its own that slides to the option
  // just picked, from where it was before the screen was drawn again.
  function segs() { return [...view.querySelectorAll('.seg')].map(s => { const on = s.querySelector('.on'), n = s.querySelectorAll('a, button').length; return on ? { n, x: on.offsetLeft, w: on.offsetWidth, t: on.textContent } : { n }; }); }
  function pills(before) {
    let slid = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    [...view.querySelectorAll('.seg')].forEach((s, i) => {
      const on = s.querySelector('.on'); if (!on) return;
      const p = document.createElement('i'); p.className = 'pill'; s.prepend(p); s.classList.add('sgp');
      const was = before[i], place = (x, w) => { p.style.transform = `translateX(${x}px)`; p.style.width = w + 'px'; };
      if (!calm && was && was.n === s.querySelectorAll('a, button').length && was.x != null && was.t !== on.textContent) {
        place(was.x, was.w); void p.offsetWidth; p.classList.add('go'); slid = slid || i === 0;
      }
      place(on.offsetLeft, on.offsetWidth);
      if (s.scrollWidth > s.clientWidth + 1) s.scrollLeft = on.offsetLeft - (s.clientWidth - on.offsetWidth) / 2; // keep the chosen one in sight
    });
    return slid;
  }
  // A screen just opened: its cards rise in one after another, charts draw from the left,
  // bars and rings fill, and the big numbers count up. Only on opening: a refresh that
  // redraws the same screen keeps still (the class is gone by then).
  function enter(segMove, soft) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
    view.classList.toggle('keep', !!segMove);
    view.classList.toggle('soft', !!soft); // after the outline: cards fade in where they stand
    clearTimeout(entered); entered = setTimeout(() => view.classList.remove('enter'), 1200);
    for (const el of view.querySelectorAll('.hero > b, .st > b, .ys b, .chr b')) {
      const end = el.textContent.trim(), to = /^\d{1,3}(,\d{3})*$|^\d+$/.test(end) ? Number(end.replace(/,/g, '')) : null;
      if (to == null || to < 2 || to > 5000 || el.firstElementChild) continue;
      const start = performance.now() + 120, comma = end.includes(',');
      el.textContent = '0';
      const step = now => {
        const k = Math.max(0, Math.min(1, (now - start) / 700)), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
        el.textContent = k < 1 ? (comma ? v.toLocaleString('en-GB') : String(v)) : end;
        if (k < 1 && el.isConnected) requestAnimationFrame(step); else if (!el.isConnected) el.textContent = end;
      };
      requestAnimationFrame(step);
    }
  }

  // ---- A light tap from the phone, for choices and for a refresh that has landed.
  const buzz = (kind = 'tick') => { if (App.native && App.native.inApp) App.native.tell({ type: 'haptic', kind }); else if (navigator.vibrate) try { navigator.vibrate(kind === 'ok' ? 12 : 6); } catch { /* none */ } };
  const BUZZ = new Set(['tab', 'set', 'remind', 'live-score', 'setup-tick', 'theme', 'tz']);

  // ---- Pull down at the top of a screen to ask FPL again.
  const ptr = document.createElement('div');
  ptr.id = 'ptr'; ptr.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
  let pullY = null, pullX = 0, pulled = 0, armed = false, busy = false;
  const FAR = 72;
  const showPull = d => { ptr.style.setProperty('--d', d); ptr.style.setProperty('--k', Math.min(1, d / FAR)); ptr.classList.toggle('on', d > 4 || busy); };
  addEventListener('touchstart', e => {
    pullY = null;
    if (busy || scrollY > 0 || e.touches.length > 1 || tabs.hidden || !S.entry) return;
    if (e.target.closest('input, select, textarea, .scroller, .chips, .mrow, .strip, .grid')) return;
    pullY = e.touches[0].clientY; pullX = e.touches[0].clientX; pulled = 0; armed = false;
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (pullY == null) return;
    const dy = e.touches[0].clientY - pullY, dx = e.touches[0].clientX - pullX;
    if (!pulled && Math.abs(dx) > Math.abs(dy)) { pullY = null; return; }
    if (dy <= 0 || scrollY > 0) { pulled = 0; showPull(0); return; }
    pulled = Math.min(dy * 0.5, FAR * 1.5); showPull(pulled);
    if (!armed && pulled >= FAR) { armed = true; buzz('tick'); } else if (armed && pulled < FAR) armed = false;
  }, { passive: true });
  addEventListener('touchend', () => { if (pullY == null) return; pullY = null; if (armed) refresh(); else showPull(0); });
  async function refresh() {
    busy = true; ptr.classList.add('spin'); showPull(FAR);
    for (const rec of mem.values()) { rec.at = 0; rec.tried = 0; }
    await draw();
    const t0 = Date.now();
    while (flying.size && Date.now() - t0 < 12000) await new Promise(done => setTimeout(done, 120));
    await new Promise(done => setTimeout(done, 250));
    busy = false; ptr.classList.remove('spin'); showPull(0); buzz('ok');
  }

  // A fresh copy landed behind the screen: draw once more, however many landed together.
  let pending = 0;
  // Fresher data redraws the screen, but not while it is still coming in: new cards would
  // rise in a second time. It waits until the opening has finished, and while a box on the screen
  // is being typed in (drawing would put the keyboard away).
  const typing = () => view.contains(document.activeElement) && document.activeElement.matches('input, select');
  function again() { clearTimeout(pending); pending = setTimeout(() => typing() ? again() : draw(), typing() ? 1000 : view.classList.contains('enter') ? 1250 : 150); }

  // Countdowns count down every second; anything marked data-until holds the time it ends.
  function tick() {
    for (const el of document.querySelectorAll('[data-until]')) {
      const left = Number(el.dataset.until) - Date.now();
      if (left <= 0 && !el.dataset.done) { el.dataset.done = 1; setTimeout(again, 1500); }
      el.innerHTML = FPL.countdown(left).map(([n, unit]) => `${unit === 'd' || unit === 'h' ? n : String(n).padStart(2, '0')}<s>${unit}</s>`).join('') || 'Now';
    }
  }
  setInterval(tick, 1000);
  // While matches are on, ask again every minute; and whenever the app comes back to the front.
  const MOVES = ['home', 'team', 'live', 'gameweek', 'predict', 'squads', 'report', 'manager', 'match', 'player', 'league', 'clubs', 'club']; // the screens with scores on them
  setInterval(() => { if (!document.hidden && C && C.playing && MOVES.includes(where().name)) again(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.entry) again(); });
  // A screen that couldn't load tries again by itself once the connection is back.
  addEventListener('online', () => { if (view.querySelector('.oops')) draw(); });

  addEventListener('hashchange', () => { leaving(); walked(); draw(); });
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = acts[el.dataset.act];
    if (act && BUZZ.has(el.dataset.act)) buzz('tick');
    if (act && act(el, e) !== true) e.preventDefault();
  });
  // Enter in a box presses the button that follows it (the set-up's Continue).
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'entry') { e.preventDefault(); e.target.blur(); acts['setup-find'](); } });
  document.addEventListener('input', e => { const fn = e.target.dataset && typed[e.target.dataset.input]; if (fn) fn(e.target); });
  document.addEventListener('change', e => { const fn = e.target.dataset && typed[e.target.dataset.input + '!']; if (fn) fn(e.target); });
  acts.retry = () => { draw(); };
  // "Back" returns to the screen you came from, or to the one above this when it was opened directly.
  acts.back = () => { goBack(); };
  // A tab replaces the screen instead of stacking on it, so Back from a tab leaves the trail short.
  // The tab you are already on takes you to the top of it.
  acts.tab = el => { const to = el.getAttribute('href'); if (to === (location.hash || '#/home')) { hold = null; scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; } trail = []; swapTo(to); };
  // A toggle: remember the choice and draw again. <button data-act="set" data-k="team" data-v="next">
  acts.set = el => { ui[el.dataset.k] = el.dataset.v; draw(); };

  window.App = { later: again, soft: () => draw({ soft: true }), warnings, buzz, swap, fixture, pl, squads, standing, S, save, ui, get, fresh, settled, pull, core, archive, where, gameweek, everyone, group, start, carried, carry, adj, earned, wk, hitsWeek, who, colour, parts, num, arrow, flag, next, head, missing, problem, screens, acts, typed, draw, swapTo, list, cameFrom, goBack, backTo, theme, h, zone };
  window.addEventListener('DOMContentLoaded', () => { document.body.appendChild(ptr); theme(); kept.tidy(); walked(); draw(); });
})();
