// The chip planner's sums (web/chips.js), on made-up squads and players.
const test = require('node:test');
const assert = require('node:assert');
const Chips = require('../web/chips.js');
const Report = require('../web/report.js');

// A small league that comes out the same every time: n players in each position at each of twenty clubs.
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const league = (weeks, n = 1) => { seed = 7; const out = []; let id = 1;
  for (let team = 1; team <= 20; team++) for (const type of [1, 2, 3, 4]) for (let k = 0; k < n; k++) { const good = rnd(); out.push({ id: id++, type, team, cost: 40 + Math.round(good * 70), pts: Array.from({ length: weeks }, () => 1 + good * 4 + rnd() * 2) }); }
  return out; };
const take = players => { const need = { 1: 2, 2: 5, 3: 5, 4: 3 }, clubs = {}, sq = []; for (const p of players.slice().sort((a, b) => a.cost - b.cost)) if (need[p.type] && (clubs[p.team] || 0) < 3) { need[p.type]--; clubs[p.team] = (clubs[p.team] || 0) + 1; sq.push(p); } return sq.sort((a, b) => a.type - b.type); };
const legal = (sq, budget) => { assert.equal(sq.length, 15); assert.equal(new Set(sq.map(p => p.id)).size, 15); assert.deepEqual([1, 2, 3, 4].map(t => sq.filter(p => p.type === t).length), [2, 5, 5, 3]);
  const clubs = {}; for (const p of sq) clubs[p.team] = (clubs[p.team] || 0) + 1; assert.ok(Math.max(...Object.values(clubs)) <= 3); assert.ok(Chips.spent(sq) <= budget); };

test('a squad is worth the same here as in the transfer planner', () => {
  const players = league(3, 2);
  for (let i = 0; i < 20; i++) {
    const sq = take(players.filter(() => rnd() > .4));
    for (let w = 0; w < 3; w++) assert.ok(Math.abs(Chips.week(sq, w) - Report.squadWorth(sq.map(p => ({ id: p.id, type: p.type, points: p.pts[w] })))) < 1e-9);
  }
});

test('the best squad is a legal one, inside the budget, and no single swap improves it', () => {
  const players = league(2, 2), start = take(players), list = Chips.shortlist(players), all = Chips.byType(players);
  for (const budget of [Chips.spent(start), 900, 1000, 1200]) {
    const best = Chips.bestSquad({ start, budget, list, all }), top = Chips.total(best), cost = Chips.spent(best);
    legal(best, budget); assert.ok(top >= Chips.total(start));
    for (let i = 0; i < 15; i++) for (const p of players) {
      if (p.type !== best[i].type || best.some(q => q.id === p.id) || cost - best[i].cost + p.cost > budget || best.filter((q, j) => j !== i && q.team === p.team).length >= 3) continue;
      const other = best.slice(); other[i] = p; assert.ok(Chips.total(other) <= top + 1e-6);
    }
  }
});

test('transfers: no more than allowed, and one is worth no more than two', () => {
  const players = league(2, 2), start = take(players), o = { start, budget: Chips.spent(start) + 60, list: Chips.shortlist(players) };
  const moved = n => Chips.improve({ ...o, moves: n }).filter(p => !start.includes(p)).length, worth = n => Chips.total(Chips.improve({ ...o, moves: n }));
  assert.equal(moved(0), 0); assert.ok(moved(1) <= 1); assert.ok(moved(2) <= 2);
  assert.ok(worth(2) >= worth(1) && worth(1) >= worth(0));
});

test('what each chip adds in a gameweek', () => {
  const players = league(6, 2), squad = take(players), gws = [17, 18], w = Chips.worth({ gws, players, squad: squad.map(p => p.id), bank: 20, free: 1, i: 0 });
  const pts = id => players.find(p => p.id === id).pts[0], on = Chips.eleven(squad);
  assert.equal(w.gw, 17);
  assert.equal(w['3xc'].gain, Math.max(...squad.map(p => p.pts[0])));
  assert.equal(w.bboost.ids.length, 4); assert.ok(w.bboost.ids.every(id => !on.some(p => p.id === id)));
  assert.ok(Math.abs(w.bboost.gain - .9 * w.bboost.ids.reduce((t, id) => t + pts(id), 0)) < 1e-9);
  for (const k of ['freehit', 'wildcard']) { assert.ok(w[k].gain >= 0); legal(w[k].ids.map(id => players.find(p => p.id === id)).sort((a, b) => a.type - b.type), Chips.spent(squad) + 20); assert.ok(w[k].cost <= w[k].budget); }
  assert.equal(w.wildcard.weeks, 5);
  // With more transfers in hand a wildcard has less to add.
  assert.ok(Chips.worth({ gws, players, squad: squad.map(p => p.id), bank: 20, free: 5, i: 0 }).wildcard.gain <= w.wildcard.gain);
});

test('a double gameweek is where the Triple Captain and the Bench Boost go', () => {
  const players = league(8, 2), squad = take(players);
  for (const p of squad) p.pts[2] *= 2;
  const gws = [24, 25, 26, 27], rows = gws.map((_, i) => Chips.worth({ gws, players, squad: squad.map(p => p.id), free: 1, i }));
  for (const name of ['3xc', 'bboost']) assert.equal(Chips.schedule(rows, [{ name, from: 20, to: 38 }])[0].gw, 26);
});

const B = { chips: [['wildcard', 2, 19], ['wildcard', 20, 38], ['freehit', 2, 19], ['bboost', 1, 19], ['3xc', 1, 19], ['freehit', 20, 38], ['bboost', 20, 38], ['3xc', 20, 38]].map(([name, start_event, stop_event]) => ({ name, start_event, stop_event })) };
test('the chips still to play, from both halves of the season', () => {
  const gone = { chips: [{ name: 'freehit', event: 13 }, { name: 'bboost', event: 11 }, { name: '3xc', event: 7 }] };
  assert.deepEqual(Chips.left(B, gone, [17, 18, 19]).map(c => c.name), ['wildcard']);
  assert.equal(Chips.left(B, gone, [17, 18, 19, 20]).length, 5);
  assert.deepEqual(Chips.left(B, { chips: [{ name: 'wildcard', event: 22 }] }, [30, 31]).map(c => c.name), ['freehit', 'bboost', '3xc']);
});

test('one chip a gameweek, inside its window, for the most points together', () => {
  const row = (gw, w, f, b, t) => ({ gw, wildcard: { gain: w }, freehit: { gain: f }, bboost: { gain: b }, '3xc': { gain: t } });
  const rows = [row(18, 1, 5, 10, 6), row(19, 1, 6, 12, 9), row(20, 1, 9, 1, 1), row(21, 1, 7, 1, 1)];
  const at = (list, played) => Object.fromEntries(Chips.schedule(rows, list, played).map(c => [c.name + c.from, c.gw]));
  // Both want 19, but 10 + 9 beats 12 + 6.
  assert.deepEqual(at([{ name: 'bboost', from: 1, to: 19 }, { name: '3xc', from: 1, to: 19 }]), { bboost1: 18, '3xc1': 19 });
  // Never a Free Hit two gameweeks running, over the turn of the year either.
  assert.deepEqual(at([{ name: 'freehit', from: 2, to: 19 }, { name: 'freehit', from: 20, to: 38 }]), { freehit2: 18, freehit20: 20 });
  assert.equal(at([{ name: 'freehit', from: 20, to: 38 }], 19).freehit20, 21);
  // More chips than gameweeks: the one that adds least is left without.
  const three = at([{ name: 'wildcard', from: 2, to: 19 }, { name: 'bboost', from: 1, to: 19 }, { name: '3xc', from: 1, to: 19 }]);
  assert.deepEqual(three, { wildcard2: null, bboost1: 18, '3xc1': 19 });
});
