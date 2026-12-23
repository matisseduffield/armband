// Predictions: a gameweek played many thousands of times before it happens.
// No page and no network in here, so the tests run it as it is.
//
// Every run plays each match of the gameweek once: goals for both sides, then
// who was on the pitch, who scored and made them, clean sheets, saves, cards
// and bonus. Because a run plays whole matches, team-mates rise and fall
// together and a clean sheet for one side means nothing for the other's
// forwards. Each manager's fifteen is then scored by FPL's own rules for that
// run: automatic substitutions on that run's minutes, the armband passing to
// the vice-captain, chips, and hits taken off.
//
// The same seed gives the same answer every time.
//
//   model(bootstrap, fixtures, gw, ids)   what each match and player is expected to do
//   squads(list)                          the managers' fifteens, from their picks
//   simulator(model, squads, seed, now)   .step(runs) plays more runs, .result() sums up
//   now(model, fixtures, livePlayers)     the gameweek so far, for a forecast made while it is played
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./fpl.js'));
  else root.Predict = make(root.FPL);
})(typeof self !== 'undefined' ? self : this, function (FPL) {
  'use strict';
  const R = FPL.RULES;
  const clamp = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;
  const num = x => { const n = typeof x === 'number' ? x : parseFloat(x); return Number.isFinite(n) ? n : 0; };

  // What the model assumes, in one place.
  const M = {
    absence: 0.08,          // even a regular starter misses about one match in twelve
    fullFactor: 0.95,       // share of a match played by someone who lasts an hour or more
    shortFactor: 0.55,      // a starter taken off before the hour
    cameoFactor: 0.22,      // a substitute's appearance
    priorGames: 4,          // a team's numbers are pulled towards the league's until it has played a few
    minMinutes: 450,        // a player's per-match rates are not trusted on less than five matches
    red: 0.004,
    // Bonus points system: what a return is worth, and where a player with no returns sits.
    bps: { goal: { 1: 12, 2: 12, 3: 18, 4: 24 }, assist: 9, cleanSheet: 12, base: { 1: 14, 2: 13, 3: 9, 4: 6 }, noise: 4,
      field: [24, 21], scorer: 30, keptOut: 26 },
  };

  // The chance a normal value is under x.
  function phi(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  }

  // ---- What each match and player is expected to do ----------------------------

  // ids: the players to follow (everyone in a tracked squad). Answers
  // { gw, matches: [{ id, h, a, lh, la }], players: [{ id, team, type, games: [{ match, home }], ... rates }] }.
  // whole: ids is everybody who plays, so nobody else has to stand in for the bonus race.
  function model(bootstrap, fixtures, gw, ids, whole) {
    const played = (fixtures || []).filter(f => f.finished && f.team_h_score != null && f.team_a_score != null);
    const T = {};
    for (const t of bootstrap.teams) T[t.id] = { g: 0, gf: 0, ga: 0, xg: 0, xa: 0, assists: 0, keeper: null };
    let home = 0, away = 0;
    for (const f of played) {
      const h = T[f.team_h], a = T[f.team_a];
      if (!h || !a) continue;
      h.g++; a.g++; h.gf += f.team_h_score; h.ga += f.team_a_score; a.gf += f.team_a_score; a.ga += f.team_h_score;
      home += f.team_h_score; away += f.team_a_score;
    }
    let xaAll = 0, assistsAll = 0;
    for (const e of bootstrap.elements) {
      const t = T[e.team];
      if (!t) continue;
      t.xg += num(e.expected_goals); t.xa += num(e.expected_assists); t.assists += e.assists || 0;
      xaAll += num(e.expected_assists); assistsAll += e.assists || 0;
      if (e.element_type === 1 && (!t.keeper || e.minutes > t.keeper.minutes)) t.keeper = e;
    }
    // The league's goals per team per match, and how much being at home is worth.
    const avg = played.length >= 20 ? (home + away) / (2 * played.length) : 1.4;
    const atHome = played.length >= 40 && away > 0 ? clamp(Math.sqrt(home / away), 1, 1.25) : 1.1;
    const lean = (x, g) => (x * g + avg * M.priorGames) / (g + M.priorGames);
    for (const id in T) {
      const t = T[id], g = t.g;
      const xgc = t.keeper && t.keeper.minutes >= 90 ? num(t.keeper.expected_goals_conceded) / (t.keeper.minutes / 90) : avg;
      t.xgpg = g ? Math.max(0.5, t.xg / g) : avg;
      t.att = lean(g ? 0.7 * (t.xg / g) + 0.3 * (t.gf / g) : avg, g);
      t.def = lean(g ? 0.7 * xgc + 0.3 * (t.ga / g) : avg, g);
    }
    // FPL gives an assist for more than the expected-assists figure counts (rebounds, penalties won).
    const generous = xaAll > 5 ? clamp(assistsAll / xaAll, 0.8, 1.6) : 1.1;

    const matches = (fixtures || []).filter(f => f.event === gw && T[f.team_h] && T[f.team_a]).map(f => ({
      id: f.id, h: f.team_h, a: f.team_a,
      lh: clamp(T[f.team_h].att * T[f.team_a].def / avg * atHome, 0.2, 4.5),
      la: clamp(T[f.team_a].att * T[f.team_h].def / avg / atHome, 0.2, 4.5),
    }));

    const el = FPL.byId(bootstrap.elements), players = [];
    for (const id of new Set(ids)) {
      const e = el[id];
      if (!e || !T[e.team]) continue;
      const t = T[e.team], type = e.element_type, g = Math.max(t.g, 1), mins = e.minutes || 0, starts = e.starts || 0;
      const fit = fitness(e, bootstrap, gw);
      const per90 = Math.max(mins, M.minMinutes) / 90, trust = Math.min(1, mins / M.minMinutes);
      const perStart = starts ? Math.min(90, mins / starts) : 0;
      const need = R.defensive.need[type], dc = (e.defensive_contribution || 0) / per90;
      const returns = M.bps.goal[type] * (e.goals_scored || 0) + M.bps.assist * (e.assists || 0) + (type <= 2 ? M.bps.cleanSheet * (e.clean_sheets || 0) : 0);
      players.push({
        id, team: e.team, type,
        games: matches.map((m, i) => m.h === e.team ? { match: i, home: true } : m.a === e.team ? { match: i, home: false } : null).filter(Boolean),
        start: fit * Math.min(1, starts / g + 0.02) * (1 - M.absence),
        hour: type === 1 ? 0.99 : clamp(0.5 + (perStart - 60) / 60, 0.5, 0.97),
        sub: fit * clamp(Math.max(0, mins - starts * 82) / (20 * Math.max(g - starts, 1)), 0, 0.8),
        goal: Math.min(0.6, num(e.expected_goals) / per90 / t.xgpg),
        assist: Math.min(0.5, num(e.expected_assists) / per90 * generous / t.xgpg),
        defend: need ? 1 - phi((need - 0.5 - dc) / (1.3 * Math.sqrt(Math.max(dc, 1)))) : 0,
        saves: type === 1 ? (e.saves || 0) / per90 : 0,
        yellow: clamp((e.yellow_cards || 0) / Math.max(starts + 2, 6), 0, 0.3),
        bps: clamp((e.bps - returns) / per90, 3, 28) * trust + M.bps.base[type] * (1 - trust),
      });
    }
    return { gw, avg, matches, players, whole: !!whole };
  }

  // FPL keeps two fitness figures a player: for the gameweek that is current and for the one after it.
  const upcoming = bootstrap => ((bootstrap.events || []).find(e => e.is_next) || {}).id;
  const chance = (bootstrap, gw) => gw >= upcoming(bootstrap) ? 'chance_of_playing_next_round' : 'chance_of_playing_this_round';

  // How likely a player is to be available in a gameweek, 0 to 1. FPL says so for the next gameweek only.
  // Further on, a doubt halves with each week, and a player who is out stays out until the day in his
  // news ("Expected back 4 Jan", "Suspended until 28 Dec"), or throughout when it names no day.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fitness(e, bootstrap, gw) {
    const c = e[chance(bootstrap, gw)], now = c != null ? c / 100 : e.status === 'a' ? 1 : e.status === 'd' ? 0.5 : 0;
    const on = gw - upcoming(bootstrap); // weeks past the next one
    if (!(on > 0) || now === 1 || e.status === 'u') return now;
    if (now > 0) return 1 - (1 - now) / 2 ** on;
    const day = /(?:back|until)\s+(\d{1,2})\s+([A-Z][a-z]{2})/.exec(e.news || ''), at = Date.parse(((bootstrap.events || []).find(x => x.id === gw) || {}).deadline_time);
    if (!day || !MONTHS.includes(day[2]) || !Number.isFinite(at)) return 0;
    // The news leaves out the year: the one that puts the day nearest the deadline.
    const year = new Date(at).getUTCFullYear(), days = [year - 1, year, year + 1].map(y => Date.UTC(y, MONTHS.indexOf(day[2]), Number(day[1])));
    return days.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0] <= at ? 1 : 0;
  }

  // FPL's answers put back to how they stood at an earlier gameweek's deadline, to play a week that has
  // been and gone: results and players' figures from the weeks before it and nothing since. weeks: the
  // live answers of every gameweek before it. FPL keeps no old injury news, so everyone counts as fit.
  // Fair only once a few weeks have been played (FIRST): before that the figures say too little.
  const FIRST = M.priorGames + 1;
  const COUNTED = ['minutes', 'starts', 'goals_scored', 'assists', 'clean_sheets', 'saves', 'yellow_cards', 'bps', 'defensive_contribution', 'expected_goals', 'expected_assists', 'expected_goals_conceded'];
  function rewind(bootstrap, fixtures, gw, weeks) {
    const sums = {};
    for (const w of weeks) for (const e of w.elements) { const t = sums[e.id] ||= {}; for (const k of COUNTED) t[k] = (t[k] || 0) + num(e.stats[k]); }
    const none = Object.fromEntries(COUNTED.map(k => [k, 0]));
    const deadline = Date.parse((bootstrap.events.find(e => e.id === gw) || {}).deadline_time);
    const later = f => f.event == null || f.event >= gw || Date.parse(f.kickoff_time) >= deadline;
    return {
      bootstrap: {
        ...bootstrap,
        events: bootstrap.events.map(e => ({ ...e, is_current: e.id === gw - 1, is_next: e.id === gw })),
        elements: bootstrap.elements.map(e => ({ ...e, ...none, ...sums[e.id], status: 'a', news: '', chance_of_playing_this_round: null, chance_of_playing_next_round: null })),
      },
      fixtures: fixtures.map(f => later(f) ? { ...f, started: false, finished: false, finished_provisional: false, team_h_score: null, team_a_score: null } : f),
    };
  }
  // A squad as it was picked: FPL moves the substitutes who came on into the eleven once a gameweek is over.
  function asPicked(picks) {
    const rows = picks.picks.map(p => ({ ...p })), at = id => rows.find(p => p.element === id);
    for (const s of (picks.automatic_subs || []).slice().reverse()) {
      const on = at(s.element_in), off = at(s.element_out);
      if (on && off) [on.position, off.position] = [off.position, on.position];
    }
    return { ...picks, picks: rows, automatic_subs: [] };
  }

  // The managers' fifteens. list: [{ id, picks (the picks answer), before (season total before this gameweek) }].
  function squads(list, types, hitsWeek = true) {
    return list.map(({ id, picks, before }) => {
      const rows = picks.picks.slice().sort((a, b) => a.position - b.position);
      const h = picks.entry_history || {};
      return {
        id, chip: picks.active_chip || null, hits: h.event_transfers_cost || 0, keep: hitsWeek ? 0 : h.event_transfers_cost || 0,
        before: before != null ? before : (h.total_points || 0) - (h.points || 0) + (h.event_transfers_cost || 0),
        els: rows.map(p => p.element), types: rows.map(p => p.element_type || types[p.element]),
        captain: rows.findIndex(p => p.is_captain), vice: rows.findIndex(p => p.is_vice_captain),
      };
    });
  }

  // ---- Playing it ---------------------------------------------------------------

  // A stream of numbers from 0 to 1 that is the same every time for the same seed.
  function stream(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // A seed from the gameweek and who is in it, so a new run of the same gameweek matches the last.
  function seedFor(gw, ids) {
    let h = 2166136261 ^ gw;
    for (const id of ids.slice().sort((a, b) => a - b)) { h ^= id; h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  const LOW = 60, SPAN = 400; // scores from -60 to 339 are counted one by one

  // One manager's score from every player's points (pts) and whether he played (on),
  // by FPL's rules: a starter who never played makes way for the first player on the
  // bench who did and keeps the formation legal, a keeper only for a keeper; the
  // armband passes to the vice-captain if the captain never played; hits come off.
  // m: { at: where each of the fifteen sits in pts/on (-1: no figures), types, captain, vice (places 0-14), chip, hits }.
  const start = new Uint8Array(15), count = new Int8Array(5);
  function squadScore(m, pts, on) {
    const a = m.at, bb = m.chip === 'bboost';
    for (let i = 0; i < 15; i++) start[i] = bb || i < 11 ? 1 : 0;
    if (!bb) {
      count[1] = count[2] = count[3] = count[4] = 0;
      for (let i = 0; i < 11; i++) count[m.types[i]]++;
      for (let i = 0; i < 11; i++) {
        if (a[i] >= 0 && on[a[i]]) continue;
        const t = m.types[i];
        for (let b = 11; b < 15; b++) {
          if (start[b] || a[b] < 0 || !on[a[b]]) continue;
          const tb = m.types[b];
          if ((t === 1) !== (tb === 1)) continue;
          if (t !== tb && (count[t] - 1 < R.formation[t][0] || count[tb] + 1 > R.formation[tb][1])) continue;
          count[t]--; count[tb]++; start[i] = 0; start[b] = 1;
          break;
        }
      }
    }
    const times = m.chip === '3xc' ? 3 : 2, c = m.captain, v = m.vice;
    let armband = -1;
    if (c >= 0 && start[c] && a[c] >= 0 && on[a[c]]) armband = c;
    else if (v >= 0 && start[v] && a[v] >= 0 && on[a[v]]) armband = v;
    let s = 0;
    for (let i = 0; i < 15; i++) if (start[i] && a[i] >= 0) s += pts[a[i]] * (i === armband ? times : 1);
    return s - m.hits;
  }

  // The gameweek so far, for playing only what is left of it: every followed player's points and
  // minutes as they stand, matches over (kept as they are), and matches under way (the rest of the
  // match is played: goals, assists, a clean sheet lost and goals conceded; bonus as it stands).
  function now(mod, fixtures, live) {
    const F = FPL.byId(fixtures || []), over = f => f.finished_provisional || f.finished;
    return {
      players: mod.players.map(p => { const l = live[p.id] || {}; return { pts: l.points || 0, min: l.minutes || 0 }; }),
      matches: mod.matches.map(m => {
        const f = F[m.id];
        if (!f || !f.started) return null;
        if (over(f)) return { over: true };
        return { left: clamp((95 - (f.minutes || 0)) / 95, 0.02, 1), so: [f.team_h_score || 0, f.team_a_score || 0] };
      }),
    };
  }

  function simulator(mod, mgrs, seed, sofar) {
    const rnd = stream(seed), P = mod.players, n = P.length, nm = mgrs.length;
    let spare = null;
    const gauss = () => {
      if (spare != null) { const s = spare; spare = null; return s; }
      const u = Math.sqrt(-2 * Math.log(1 - rnd())), v = 6.283185307179586 * rnd();
      spare = u * Math.sin(v); return u * Math.cos(v);
    };
    const pois = edge => { let k = 0, p = rnd(); while (p > edge) { k++; p *= rnd(); } return k; };

    const at = {}; P.forEach((p, i) => { at[p.id] = i; });
    // Each match: the followed players of each side, and each side's goal numbers.
    const games = mod.matches.map((m, mi) => ({
      sides: [
        { goals: Math.exp(-m.lh), who: P.map((p, i) => p.games.some(g => g.match === mi && g.home) ? i : -1).filter(i => i >= 0), faced: m.la },
        { goals: Math.exp(-m.la), who: P.map((p, i) => p.games.some(g => g.match === mi && !g.home) ? i : -1).filter(i => i >= 0), faced: m.lh },
      ],
    }));
    for (const g of games) for (const s of g.sides) s.saves = s.who.map(i => P[i].saves ? Math.exp(-P[i].saves * Math.pow(s.faced / mod.avg, 0.7)) : 1);

    const type = Int8Array.from(P, p => p.type);
    const pts = new Int16Array(n), on = new Uint8Array(n), basePts = new Int16Array(n), baseOn = new Uint8Array(n), mins = new Uint8Array(n);
    if (sofar) sofar.players.forEach((x, i) => { basePts[i] = x.pts; baseOn[i] = x.min > 0 ? 1 : 0; mins[i] = Math.min(x.min, 255); });
    games.forEach((g, mi) => { g.lam = [mod.matches[mi].lh, mod.matches[mi].la]; g.now = sofar ? sofar.matches[mi] : null; });
    const fac = new Float32Array(n), st = new Uint8Array(n), gl = new Uint8Array(n), as = new Uint8Array(n), raw = new Int16Array(n), bps = new Float32Array(n);
    const sum = new Float64Array(n), sq = new Float64Array(n);
    // Managers: where each of their fifteen sits in the players list (-1: a player with no figures).
    const squad = mgrs.map(m => ({ ...m, at: m.els.map(id => at[id] ?? -1) }));
    const hist = squad.map(() => new Int32Array(SPAN)), total = new Float64Array(nm), top = new Float64Array(nm);
    const place = squad.map(() => new Int32Array(nm)), week = squad.map(() => new Int32Array(nm)), beat = squad.map(() => new Float64Array(nm));
    const score = new Int16Array(nm);
    let runs = 0;

    function match(g) {
      const got = [pois(g.sides[0].goals), pois(g.sides[1].goals)];
      let best = -99, second = -99, third = -99;
      const rank = v => { if (v > best) { third = second; second = best; best = v; } else if (v > second) { third = second; second = v; } else if (v > third) third = v; };
      for (let s = 0; s < 2; s++) {
        const side = g.sides[s], who = side.who, let_in = got[1 - s];
        for (let k = 0; k < who.length; k++) {
          const i = who[k], p = P[i], r = rnd();
          if (r < p.start) { if (rnd() < p.hour) { fac[i] = M.fullFactor; st[i] = 2; } else { fac[i] = M.shortFactor; st[i] = 1; } }
          else if (r < p.start + (1 - p.start) * p.sub) { fac[i] = M.cameoFactor; st[i] = 1; }
          else { fac[i] = 0; st[i] = 0; }
          gl[i] = 0; as[i] = 0;
        }
        // Each goal goes to one of the followed players, or to somebody else in the side.
        let others = 0;
        for (let goal = 0; goal < got[s]; goal++) {
          let r = rnd(), acc = 0, scorer = -1;
          for (let k = 0; k < who.length; k++) { const i = who[k]; acc += P[i].goal * fac[i]; if (r < acc) { scorer = i; break; } }
          if (scorer < 0) others++; else gl[scorer]++;
          r = rnd(); acc = 0;
          for (let k = 0; k < who.length; k++) { const i = who[k]; if (i === scorer) continue; acc += P[i].assist * fac[i]; if (r < acc) { as[i]++; break; } }
        }
        for (let k = 0; k < who.length; k++) {
          const i = who[k];
          if (!st[i]) { raw[i] = 0; bps[i] = -99; continue; }
          const p = P[i], t = p.type, hour = st[i] === 2, kept = hour && let_in === 0;
          let v = (hour ? R.appearance.from60 : R.appearance.under60) + R.goal[t] * gl[i] + R.assist * as[i];
          if (hour) {
            if (kept) v += R.cleanSheet[t];
            if (t <= 2) v -= Math.floor(let_in / R.concededPerPoint);
            if (p.defend && rnd() < p.defend) v += R.defensive.points;
            if (t === 1) v += Math.floor(pois(side.saves[k]) / R.savesPerPoint);
          }
          if (rnd() < p.yellow * fac[i]) v += R.yellow;
          if (rnd() < M.red) v += R.red;
          raw[i] = v;
          bps[i] = p.bps * fac[i] + M.bps.goal[t] * gl[i] + M.bps.assist * as[i] + (kept && t <= 2 ? M.bps.cleanSheet : 0) + gauss() * M.bps.noise;
          rank(bps[i]);
        }
        // The players nobody here owns are in the race for bonus too.
        for (let o = 0; !mod.whole && o < others && o < 3; o++) rank(M.bps.scorer + gauss() * M.bps.noise);
        if (!mod.whole && let_in === 0) rank(M.bps.keptOut + gauss() * M.bps.noise);
      }
      if (!mod.whole) for (const base of M.bps.field) rank(base + gauss() * M.bps.noise);
      for (let s = 0; s < 2; s++) {
        const who = g.sides[s].who;
        for (let k = 0; k < who.length; k++) {
          const i = who[k];
          if (!st[i]) continue;
          pts[i] += raw[i] + (bps[i] >= best ? 3 : bps[i] >= second ? 2 : bps[i] >= third ? 1 : 0);
          on[i] = 1;
        }
      }
    }

    // The rest of a match under way: goals in the time left, to those on the pitch.
    function rest(g) {
      const left = g.now.left, so = g.now.so, add = [pois(Math.exp(-g.lam[0] * left)), pois(Math.exp(-g.lam[1] * left))];
      for (let s = 0; s < 2; s++) {
        const who = g.sides[s].who;
        for (let goal = 0; goal < add[s]; goal++) {
          let r = rnd(), acc = 0, scorer = -1;
          for (let k = 0; k < who.length; k++) { const i = who[k]; if (!baseOn[i]) continue; acc += P[i].goal; if (r < acc) { scorer = i; break; } }
          if (scorer >= 0) pts[scorer] += R.goal[type[scorer]];
          r = rnd(); acc = 0;
          for (let k = 0; k < who.length; k++) { const i = who[k]; if (!baseOn[i] || i === scorer) continue; acc += P[i].assist; if (r < acc) { pts[i] += R.assist; break; } }
        }
        const had = so[1 - s], more = add[1 - s];
        if (!more) continue;
        for (let k = 0; k < who.length; k++) {
          const i = who[k], t = type[i];
          if (!baseOn[i]) continue;
          if (had === 0 && mins[i] >= 60) pts[i] -= R.cleanSheet[t];
          if (t <= 2) pts[i] -= Math.floor((had + more) / R.concededPerPoint) - Math.floor(had / R.concededPerPoint);
        }
      }
    }

    function step(more) {
      for (let r = 0; r < more; r++) {
        pts.set(basePts); on.set(baseOn);
        for (const g of games) if (!g.now) match(g); else if (!g.now.over) rest(g);
        for (let i = 0; i < n; i++) { sum[i] += pts[i]; sq[i] += pts[i] * pts[i]; }
        let high = -999, sharing = 0;
        for (let m = 0; m < nm; m++) {
          const s = score[m] = squadScore(squad[m], pts, on) + (squad[m].keep || 0); // the week's score, as the group counts it
          hist[m][clamp(s + LOW, 0, SPAN - 1)]++; total[m] += s;
          if (s > high) { high = s; sharing = 1; } else if (s === high) sharing++;
        }
        for (let m = 0; m < nm; m++) {
          if (score[m] === high) top[m] += 1 / sharing;
          // Where the season total would leave them among the group, and who they out-scored this week.
          const mine = squad[m].before + score[m] - (squad[m].keep || 0);
          let ahead = 0;
          for (let o = 0; o < nm; o++) {
            if (o === m) continue;
            if (squad[o].before + score[o] - (squad[o].keep || 0) > mine) ahead++;
            if (score[m] > score[o]) beat[m][o] += 1; else if (score[m] === score[o]) beat[m][o] += 0.5;
          }
          place[m][ahead]++;
          let above = 0;
          for (let o = 0; o < nm; o++) if (o !== m && score[o] > score[m]) above++;
          week[m][above]++;
        }
      }
      runs += more;
      return runs;
    }

    // The score that a share `q` of the runs came in under.
    const under = (h, q) => { let seen = 0; for (let i = 0; i < SPAN; i++) { seen += h[i]; if (seen >= q * runs) return i - LOW; } return SPAN - LOW; };

    // How the runs spread over the scores, from the 0.5% end to the 99.5% end: shares, one a point.
    const shape = h => { const a = under(h, 0.005), b = under(h, 0.995); return { from: a, p: Array.from(h.slice(a + LOW, b + LOW + 1), c => Math.round(c / runs * 1e4) / 1e4) }; };

    function result() {
      const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
      return {
        gw: mod.gw, runs, seed,
        managers: squad.map((m, i) => ({
          id: m.id, chip: m.chip, hits: m.hits, before: m.before, els: m.els, captain: m.els[m.captain] ?? null, vice: m.els[m.vice] ?? null,
          mean: round(total[i] / runs), median: under(hist[i], 0.5), low: under(hist[i], 0.1), high: under(hist[i], 0.9),
          top: round(top[i] / runs, 4),
          places: Array.from(place[i], c => round(c / runs, 4)),
          week: Array.from(week[i], c => round(c / runs, 4)),
          dist: shape(hist[i]),
          beats: Object.fromEntries(squad.map((o, j) => [o.id, round(beat[i][j] / runs, 4)]).filter((x, j) => j !== i)),
        })),
        players: P.map((p, i) => ({ id: p.id, mean: round(sum[i] / runs, 2), sd: round(Math.sqrt(Math.max(0, sq[i] / runs - (sum[i] / runs) ** 2)), 2), games: p.games.length })),
      };
    }

    return { step, result, get runs() { return runs; } };
  }

  // ---- Reading a result -----------------------------------------------------------

  // What each manager's squad does with a player: 0 on the bench, 1 in the eleven,
  // 2 with the armband (3 on a triple captain), everything counting on a bench boost.
  function weight(m, id) {
    const at = m.els.indexOf(id);
    if (at < 0) return 0;
    if (id === m.captain) return m.chip === '3xc' ? 3 : 2;
    return at < 11 || m.chip === 'bboost' ? 1 : 0;
  }

  // The group's view of the players, from a result and whose view it is.
  //   owned: [{ id, mean, eo (share of the group's teams he counts for, armbands doubled), mine, swing }]
  //     swing: what he is expected to be worth to me against the average rival (negative: I need him quiet)
  //   onlyMe, everyone: player ids; captains: [{ id, who: [manager ids] }]
  //   need: { rival id: [{ id, worth }] } the players that decide my week against each rival
  function reading(res, me) {
    const mgrs = res.managers, mine = mgrs.find(m => m.id === me), rivals = mgrs.filter(m => m.id !== me);
    const owned = res.players.map(p => {
      const w = mgrs.map(m => weight(m, p.id)), my = mine ? weight(mine, p.id) : 0;
      const theirs = rivals.length ? rivals.reduce((a, m) => a + weight(m, p.id), 0) / rivals.length : 0;
      return { id: p.id, mean: p.mean, sd: p.sd, eo: w.reduce((a, x) => a + x, 0) / mgrs.length, mine: my, owners: mgrs.filter(m => m.els.includes(p.id)).map(m => m.id), swing: Math.round((my - theirs) * p.mean * 100) / 100 };
    });
    const has = (m, id) => m.els.includes(id);
    const caps = {};
    for (const m of mgrs) if (m.captain != null) (caps[m.captain] ||= []).push(m.id);
    const need = {};
    if (mine) for (const r of rivals) {
      need[r.id] = res.players.map(p => ({ id: p.id, worth: Math.round((weight(mine, p.id) - weight(r, p.id)) * p.mean * 100) / 100 }))
        .filter(x => x.worth).sort((a, b) => Math.abs(b.worth) - Math.abs(a.worth)).slice(0, 5);
    }
    return {
      owned,
      onlyMe: mine ? mine.els.filter(id => rivals.every(r => !has(r, id))) : [],
      everyone: mine ? mine.els.filter(id => rivals.length && rivals.every(r => has(r, id))) : [],
      captains: Object.entries(caps).map(([id, who]) => ({ id: Number(id), who })).sort((a, b) => b.who.length - a.who.length),
      need,
    };
  }

  // A fingerprint of what a prediction was made from: a different one means run it again.
  function inputs(mod, mgrs, bootstrap) {
    const el = FPL.byId(bootstrap.elements), figure = chance(bootstrap, mod.gw);
    const squadsText = mgrs.map(m => [m.id, m.chip, m.hits, m.keep || 0, m.captain, m.vice, m.els.join('.')].join(':')).join('|');
    const news = mod.players.map(p => `${p.id}:${el[p.id][figure] ?? ''}${el[p.id].status}`).join(',');
    let h = 2166136261;
    for (const ch of squadsText + '#' + news + '#' + mod.matches.map(m => m.id).join('.')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  // Home win, draw and away win from each side's expected goals: goals as Poisson counts, with the
  // small correction for low scores (0-0, 1-0, 0-1, 1-1) that makes plain Poisson too shy of draws.
  function outcome(lh, la, rho = -0.08) {
    const pois = (l, k) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
    let h = 0, d = 0, a = 0;
    for (let x = 0; x <= 10; x++) for (let y = 0; y <= 10; y++) {
      let p = pois(lh, x) * pois(la, y);
      if (x === 0 && y === 0) p *= 1 - lh * la * rho; else if (x === 0 && y === 1) p *= 1 + lh * rho; else if (x === 1 && y === 0) p *= 1 + la * rho; else if (x === 1 && y === 1) p *= 1 - rho;
      if (x > y) h += p; else if (x === y) d += p; else a += p;
    }
    const t = h + d + a;
    return { h: h / t, d: d / t, a: a / t };
  }

  // The three as whole percentages that add to 100: what rounding leaves over goes to the likeliest.
  function percents(o) {
    const pc = [o.h, o.d, o.a].map(v => Math.round(v * 100));
    pc[pc.indexOf(Math.max(...pc))] += 100 - pc[0] - pc[1] - pc[2];
    return pc;
  }

  return { M, FIRST, rewind, asPicked, fitness, model, squads, squadScore, simulator, now, seedFor, reading, weight, inputs, outcome, percents };
});
