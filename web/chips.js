// When to play each chip, worked out from every player's expected points in the
// gameweeks to come. No page and no network in here, so the tests run it as it is.
//
//   bestSquad(o)             the strongest fifteen the money buys, for one gameweek or several together
//   improve(o)               a squad after its best few transfers
//   worth(o)                 what each chip would add in one gameweek
//   left(b, history, gws)    the chips still to play
//   schedule(rows, chips)    which gameweek to give each chip, one chip to a gameweek
//
// Players here are { id, type, team, cost, pts: [one number a gameweek] }, and a squad is worth
// what Report.squadWorth says each week: its best eleven, captain doubled, a little for the bench.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./fpl.js'));
  else root.Chips = make(root.FPL);
})(typeof self !== 'undefined' ? self : this, function (FPL) {
  'use strict';
  const SLOTS = [0, 2, 5, 5, 3], FROM = [0, 0, 2, 7, 12], TYPE = [1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4];
  const CLUB = 3, BENCH = 0.1, FEW = 14, F = FPL.RULES.formation;

  // The same sum as Report.squadWorth, without making anything on the way: the search below
  // asks for it hundreds of thousands of times. sq: fifteen players, in the order of TYPE.
  const row = new Float64Array(15);
  function week(sq, w) {
    let all = 0, eleven = 0, top = 0;
    for (let t = 1; t <= 4; t++) {
      const a = FROM[t], z = a + SLOTS[t];
      for (let i = a; i < z; i++) { const v = sq[i].pts[w]; all += v; let j = i; while (j > a && row[j - 1] < v) { row[j] = row[j - 1]; j--; } row[j] = v; }
      if (row[a] > top) top = row[a];
    }
    let n = 0; const at = [0, 0, 0, 0, 0];
    for (let t = 1; t <= 4; t++) { at[t] = F[t][0]; for (let i = 0; i < F[t][0]; i++) { eleven += row[FROM[t] + i]; n++; } }
    for (; n < 11; n++) {
      let best = -1, from = 0;
      for (let t = 2; t <= 4; t++) if (at[t] < F[t][1] && row[FROM[t] + at[t]] > best) { best = row[FROM[t] + at[t]]; from = t; }
      at[from]++; eleven += best;
    }
    return eleven + top + (all - eleven) * BENCH;
  }
  const total = sq => { let t = 0; for (let w = 0; w < sq[0].pts.length; w++) t += week(sq, w); return t; };
  const spent = sq => sq.reduce((t, p) => t + p.cost, 0);
  const inOrder = list => list.slice().sort((a, b) => a.type - b.type);

  // Those worth considering: a player is left out when enough others in his position cost no
  // more and are expected to score at least as many over these weeks.
  const byType = players => { const out = [[], [], [], [], []]; for (const p of players) out[p.type].push(p); return out; };
  function shortlist(players) {
    const out = [];
    for (let t = 1; t <= 4; t++) {
      const list = players.filter(p => p.type === t).map(p => ({ p, s: p.pts.reduce((a, v) => a + v, 0) })).sort((a, b) => a.p.cost - b.p.cost || b.s - a.s), kept = [];
      for (const x of list) if (kept.filter(y => y.s >= x.s).length < SLOTS[t] + 2) kept.push(x);
      out[t] = kept.map(x => x.p);
    }
    return out;
  }
  const room = (sq, i, p) => { let n = 0; for (let j = 0; j < 15; j++) { if (sq[j].id === p.id) return false; if (j !== i && sq[j].team === p.team) n++; } return n < CLUB; };

  // One swap at a time, each the best on offer, until none helps. price: what a tenth of a
  // million is taken to be worth; budget: the most the fifteen may cost.
  function climb(sq, list, price, budget, most = 60) {
    sq = sq.slice();
    let have = total(sq) - price * spent(sq), cost = spent(sq);
    for (let n = 0; n < most; n++) {
      let gain = 1e-6, at = -1, who = null;
      for (let i = 0; i < 15; i++) {
        const was = sq[i];
        for (const p of list[TYPE[i]]) {
          const c = cost - was.cost + p.cost;
          if (c > budget || !room(sq, i, p)) continue;
          sq[i] = p; const g = total(sq) - price * c - have; sq[i] = was;
          if (g > gain) { gain = g; at = i; who = p; }
        }
      }
      if (at < 0) break;
      cost += who.cost - sq[at].cost; sq[at] = who; have += gain;
    }
    return sq;
  }

  // Two swaps at once, for where one alone can't help: a club that has its three already, or money saved on
  // one player and spent on another. few: the players worth trying in each position.
  function pairs(sq, few, budget) {
    for (let n = 0; n < 6; n++) {
      const have = total(sq), cost = spent(sq), next = sq.slice(), clubs = {};
      for (const p of sq) clubs[p.team] = (clubs[p.team] || 0) + 1;
      let gain = 1e-6, best = null;
      for (let i = 0; i < 15; i++) for (let j = i + 1; j < 15; j++) {
        const a = sq[i], b = sq[j];
        clubs[a.team]--; clubs[b.team]--;
        for (const p of few[TYPE[i]]) {
          if (sq.includes(p) || (clubs[p.team] || 0) >= CLUB) continue;
          clubs[p.team] = (clubs[p.team] || 0) + 1; next[i] = p;
          for (const q of few[TYPE[j]]) {
            if (q === p || sq.includes(q) || (clubs[q.team] || 0) >= CLUB || cost - a.cost - b.cost + p.cost + q.cost > budget) continue;
            next[j] = q; const g = total(next) - have;
            if (g > gain) { gain = g; best = [i, p, j, q]; }
          }
          clubs[p.team]--;
        }
        next[i] = a; next[j] = b; clubs[a.team]++; clubs[b.team]++;
      }
      if (!best) break;
      sq = sq.slice(); sq[best[0]] = best[1]; sq[best[2]] = best[3];
    }
    return sq;
  }

  // The strongest fifteen for these weeks: { start (fifteen to begin from), budget, list (shortlist), all (byType) }.
  // Money is given a price, the squad is improved at that price, and the price is moved until the
  // money just runs out; then whatever is left is spent. Within a few tenths of a point of the exact
  // answer on real gameweeks, blanks and doubles too, in a small part of the time.
  function bestSquad({ start, budget, list, all }) {
    let low = 0, high = start[0].pts.length * .5, sq = start, best = start, top = total(start);
    for (let k = 0; k < 7; k++) {
      const price = (low + high) / 2;
      sq = climb(sq, list, price, Infinity);
      if (spent(sq) > budget) { low = price; continue; }
      high = price;
      const x = climb(sq, list, 0, budget), v = total(x);
      if (v > top) { top = v; best = x; }
    }
    const score = p => p.pts.reduce((a, v) => a + v, 0) - high * p.cost;
    best = pairs(best, list.map(l => l.slice().sort((a, b) => score(b) - score(a)).slice(0, FEW)), budget);
    return climb(best, all || list, 0, budget); // a last look through everybody
  }
  // The squad after its best few transfers, one after another.
  const improve = ({ start, budget, list, moves }) => climb(start, list, 0, budget, moves);

  // What each chip would add in one gameweek, over playing the week without it.
  // o: { gws: [gameweek numbers], players: [{ id, type, team, cost, pts }], squad: [fifteen ids], bank,
  //      free (transfers in hand for the first of them), i (which gameweek), last (how many weeks a wildcard is judged on) }
  // A player of yours costs what he would sell for. Answers { gw, wildcard, freehit, bboost, 3xc }, each
  // { gain, ids } with the squad it would give (best first in each position), the bench, or the captain.
  function worth(o) {
    const { gws, players, squad, bank = 0, i, last = 5 } = o, mine = new Set(squad);
    const cut = (from, to) => { const all = players.map(p => ({ id: p.id, type: p.type, team: p.team, cost: p.cost, pts: p.pts.slice(from, to) })), start = inOrder(all.filter(p => mine.has(p.id)));
      return { start, budget: spent(start) + bank, list: shortlist(all), all: byType(all) }; };
    const one = cut(i, i + 1), now = total(one.start), on = eleven(one.start), off = one.start.filter(p => !on.includes(p));
    const cap = on.slice().sort((a, b) => b.pts[0] - a.pts[0])[0], hit = bestSquad(one);
    // A wildcard is judged against the free transfers you would have by then, not against standing still.
    const some = cut(i, i + last), wild = bestSquad(some), moves = Math.min(FPL.RULES.maxFreeTransfers, Math.max(0, (o.free || 0) + i));
    const ids = list => list.map(p => p.id);
    return {
      gw: gws[i],
      '3xc': { gain: cap.pts[0], ids: [cap.id] },
      bboost: { gain: (1 - BENCH) * off.reduce((t, p) => t + p.pts[0], 0), ids: ids(off) },
      freehit: { gain: Math.max(0, total(hit) - now), ids: ids(hit), cost: spent(hit), budget: one.budget },
      wildcard: { gain: Math.max(0, total(wild) - total(improve({ ...some, moves }))), ids: ids(wild), cost: spent(wild), budget: some.budget, weeks: some.start[0].pts.length },
    };
  }
  // The eleven a squad would play in its first week.
  function eleven(sq) {
    const by = t => sq.filter(p => p.type === t).sort((a, b) => b.pts[0] - a.pts[0]), on = [], rest = [];
    for (let t = 1; t <= 4; t++) { const l = by(t); on.push(...l.slice(0, F[t][0])); rest.push(...l.slice(F[t][0], F[t][1])); }
    return on.concat(rest.sort((a, b) => b.pts[0] - a.pts[0]).slice(0, 11 - on.length));
  }

  // The chips still to play in the gameweeks in view: [{ name, from, to }], from FPL's own list.
  function left(bootstrap, history, gws) {
    const used = (history && history.chips) || [], first = gws[0], end = gws[gws.length - 1];
    return (bootstrap.chips || []).filter(c => c.stop_event >= first && c.start_event <= end && ['wildcard', 'freehit', 'bboost', '3xc'].includes(c.name)
      && !used.some(u => u.name === c.name && u.event >= c.start_event && u.event <= c.stop_event)).map(c => ({ name: c.name, from: c.start_event, to: c.stop_event }));
  }

  // A gameweek for each chip so that together they add the most: one chip a gameweek, each inside
  // its own window, and never a Free Hit two weeks running. rows: worth()'s answers. played: the
  // gameweek of the last Free Hit. Answers the chips with the gameweek each was given (null: none left for it).
  function schedule(rows, chips, played = 0) {
    let best = -1, plan = chips.map(() => null);
    const at = chips.map(() => null), taken = new Set();
    const hits = () => chips.flatMap((c, k) => c.name === 'freehit' && at[k] ? [at[k]] : []).concat(played || []);
    (function next(k, sum) {
      if (k === chips.length) { if (sum > best + 1e-9) { best = sum; plan = at.slice(); } return; }
      const c = chips[k];
      for (const r of rows) {
        if (r.gw < c.from || r.gw > c.to || taken.has(r.gw) || (c.name === 'freehit' && hits().some(g => Math.abs(g - r.gw) === 1))) continue;
        taken.add(r.gw); at[k] = r.gw; next(k + 1, sum + r[c.name].gain); taken.delete(r.gw); at[k] = null;
      }
      next(k + 1, sum); // or left without one
    })(0, 0);
    return chips.map((c, k) => ({ ...c, gw: plan[k] }));
  }

  return { week, total, spent, shortlist, byType, bestSquad, improve, worth, eleven, left, schedule };
});
