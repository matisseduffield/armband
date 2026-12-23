// The report's sums (web/report.js), on a small made-up gameweek.
const test = require('node:test');
const assert = require('node:assert');
const FPL = require('../web/fpl.js');
const Report = require('../web/report.js');

// Forty players: keepers 1-4, defenders 5-16, midfielders 17-30, forwards 31-40, ten a team.
const TYPE = id => id <= 4 ? 1 : id <= 16 ? 2 : id <= 30 ? 3 : 4;
const el = {}, teams = { 1: { short_name: 'AAA' }, 2: { short_name: 'BBB' }, 3: { short_name: 'CCC' }, 4: { short_name: 'DDD' } }, types = {};
for (let id = 1; id <= 40; id++) { el[id] = { id, web_name: 'P' + id, team: 1 + id % 4, element_type: TYPE(id) }; types[id] = TYPE(id); }
// Everyone scores 2, but for the names below.
const SCORES = { 31: 15, 17: 12, 5: 9, 18: 1, 32: 0, 2: 7, 16: 11, 33: 6 };
const points = {}, players = {};
for (let id = 1; id <= 40; id++) { points[id] = SCORES[id] ?? 2; players[id] = { points: points[id], minutes: id === 32 ? 0 : 90, state: 'done' }; }

// eleven then bench, in position order; captain and vice by player id.
function picks(order, captain, vice, extra = {}) {
  return { active_chip: extra.chip || null, automatic_subs: [], entry_history: { points: 0, total_points: extra.total || 500, event_transfers_cost: extra.hits || 0, overall_rank: extra.rank || 1000 },
    picks: order.map((element, i) => ({ element, position: i + 1, element_type: TYPE(element), is_captain: element === captain, is_vice_captain: element === vice, multiplier: 1 })) };
}
const A = [1, 5, 6, 7, 17, 19, 20, 21, 31, 34, 35, 2, 16, 22, 36];   // captain 31 (15), 16 (11) left on the bench
const B = [1, 5, 8, 9, 17, 18, 23, 24, 32, 33, 37, 3, 10, 25, 38];   // captain 32 never played: the armband passes to 17
const C = [1, 6, 8, 9, 18, 19, 23, 24, 34, 35, 37, 4, 10, 25, 38];   // captain 18 (1), a dull week and a hit
function week() {
  const rows = [[11, picks(A, 31, 17, { total: 600 })], [22, picks(B, 32, 17, { total: 610 })], [33, picks(C, 18, 19, { total: 590, hits: 4 })]].map(([id, p]) => {
    const m = FPL.managerLive(p, players, types);
    return { id, picks: p, m, total: FPL.liveTotal(p, m.net) };
  });
  const histories = { 11: [{ event: 4, points: 50, overall_rank: 5000 }, { event: 5, points: 70, overall_rank: 3000 }], 22: [{ event: 5, points: 60, overall_rank: 900 }], 33: [{ event: 5, points: 20, overall_rank: 9000 }] };
  const transfers = { 33: [{ event: 5, element_in: 18, element_out: 33 }, { event: 4, element_in: 1, element_out: 2 }] };
  return Report.build({ gw: 5, final: true, rows, points, el, teams, histories, transfers, dream: [31, 17, 16] });
}
const name = id => ({ 11: 'Alex', 22: 'Tom', 33: 'Priya' })[id];

test('report: scores, places and the armband', () => {
  const rec = week(), by = Object.fromEntries(rec.managers.map(m => [m.id, m]));
  // A: 9 at 2 + captain 15 twice + 9 + 12 = 2*7 + 30 + 9 + 12, less nothing.
  assert.strictEqual(by[11].gross, FPL.managerLive(picks(A, 31, 17), players, types).points);
  assert.deepStrictEqual(by[11].captain, { id: 31, raw: 15, pts: 30 });
  assert.strictEqual(by[11].bench, 7 + 11 + 2 + 2);
  // B's captain never played, so the vice wore it; the best pick was the vice anyway.
  assert.deepStrictEqual(by[22].captain, { id: 17, raw: 12, pts: 24 });
  assert.strictEqual(by[22].best.id, 17);
  // C took a hit and brought in a player who scored less than the one sold.
  assert.strictEqual(by[33].net, by[33].gross - 4);
  assert.deepStrictEqual(by[33].moves, [{ in: 18, out: 33, got: 1, gave: 6, gain: 1 - 6 }]);
  assert.strictEqual(by[33].best.raw, 2);
  // Sorted by the week's score; places are counted among the three, before and after.
  assert.deepStrictEqual(rec.managers.map(m => m.id), [11, 22, 33]);
  assert.strictEqual(by[11].place, FPL.places(rec.managers.map(m => [m.id, m.total]))[11]);
  assert.strictEqual(by[11].rank, 3000); assert.strictEqual(by[11].rankWas, 5000);
  // Names travel with the record.
  assert.deepStrictEqual(rec.players[31], { n: 'P31', t: 'DDD', y: 4, p: 15 });
  assert.deepStrictEqual(rec.dream, [31, 17, 16]);
});

test('report: a chip is credited with what it brought', () => {
  const p = picks(A, 31, 17, { chip: 'bboost' }), m = FPL.managerLive(p, players, types);
  const rec = Report.build({ gw: 5, final: true, rows: [{ id: 11, picks: p, m, total: 600 }], points, el, teams });
  assert.strictEqual(rec.managers[0].worth, 7 + 11 + 2 + 2);
  const t = picks(A, 31, 17, { chip: '3xc' }), tm = FPL.managerLive(t, players, types);
  assert.strictEqual(Report.build({ gw: 5, final: true, rows: [{ id: 11, picks: t, m: tm, total: 600 }], points, el, teams }).managers[0].worth, 15);
});

test('report: the best eleven is legal and takes the top scorers', () => {
  const eleven = Report.groupEleven(week());
  assert.strictEqual(eleven.length, 11);
  const n = t => eleven.filter(p => p.type === t).length;
  assert.strictEqual(n(1), 1); assert.ok(n(2) >= 3 && n(2) <= 5); assert.ok(n(3) >= 2 && n(3) <= 5); assert.ok(n(4) >= 1 && n(4) <= 3);
  for (const id of [31, 17, 16, 5, 2, 33]) assert.ok(eleven.some(p => p.id === id), 'has player ' + id);
});

test('report: the story and the awards', () => {
  const rec = week();
  assert.match(Report.story(rec, name), /^13 ahead of Tom$/);
  const got = Object.fromEntries(Report.awards(rec).map(a => [a.key, a]));
  assert.deepStrictEqual(got.week.ids, [11]);
  assert.strictEqual(got.captain.ids[0], 33); assert.match(got.captain.detail, /P18 \(1\)/);
  assert.strictEqual(got.bench.ids[0], 11);
  assert.strictEqual(got.hits.ids[0], 33);
  assert.strictEqual(got.diff.ids[0], 11); assert.match(got.diff.detail, /P31, 30 points/);
  assert.ok(!got.flop);
  // A close week is told as a close week.
  const close = JSON.parse(JSON.stringify(rec)); close.managers[1].net = close.managers[0].net - 2;
  assert.match(Report.story(close, name), /^2 ahead of Tom$/);
});

test('report: the forecast is checked against what happened', () => {
  const rec = week(), top = rec.managers[0];
  const fc = { managers: [{ id: 11, low: top.net - 5, high: top.net + 5, mean: top.net }, { id: 22, low: 10, high: 20, mean: 15 }], players: [{ id: 31, mean: 5 }, { id: 18, mean: 6 }, { id: 999, mean: 3 }] };
  const c = Report.check(rec, fc);
  assert.strictEqual(c.rows.length, 2); assert.strictEqual(c.inside, 1);
  assert.deepStrictEqual(c.hauls, [{ id: 31, expected: 5, actual: 15, by: 10 }]);
  assert.deepStrictEqual(c.blanks, [{ id: 18, expected: 6, actual: 1, by: -5 }]);
  assert.strictEqual(Report.check(rec, null), null);
});

test('report: the season so far', () => {
  const s = Report.season({ 11: [{ event: 1, points: 50, points_on_bench: 4, event_transfers_cost: 0 }, { event: 2, points: 90, points_on_bench: 2, event_transfers_cost: 4 }, { event: 3, points: 20, points_on_bench: 1, event_transfers_cost: 0 }],
    22: [{ event: 1, points: 60, points_on_bench: 9, event_transfers_cost: 0 }, { event: 2, points: 61, points_on_bench: 9, event_transfers_cost: 0 }, { event: 3, points: 59, points_on_bench: 0, event_transfers_cost: 0 }] }, 3);
  assert.deepStrictEqual(s.best, { id: 11, gw: 2, points: 90 });
  assert.deepStrictEqual(s.worst, { id: 11, gw: 3, points: 20 });
  assert.strictEqual(s.steady.id, 22);
  assert.deepStrictEqual(s.hits, { id: 11, value: 4 });
  assert.deepStrictEqual(s.bench, { id: 22, value: 18 });
  assert.deepStrictEqual(s.leaders.bench, [{ id: 22, value: 18 }, { id: 11, value: 7 }]);
  assert.deepStrictEqual(s.leaders.hits, [{ id: 11, value: 4 }]);
  // Two kept weeks: Alex's captain and Tom's have each worn it twice.
  const worn = Report.armbands([week(), week()]);
  assert.strictEqual(worn.times, 2); assert.ok([17, 31].includes(worn.id)); assert.strictEqual(worn.name, 'P' + worn.id);
  assert.strictEqual(worn.list[0].id, worn.id); assert.ok(worn.list.length <= 3);
});

test('report: hindsight counts what each choice cost', () => {
  const got = Object.fromEntries(Report.hindsight(week()).map(h => [h.id, h]));
  // A captained the top scorer, but left the keeper's 7 and the defender's 11 on the bench (for two 2s).
  assert.deepStrictEqual(got[11], { id: 11, captain: 0, bench: 5 + 9, transfers: 0, total: 14 });
  // C: armband on a 1 when 2 was there, a 1 in the eleven over a benched 2, a move that lost 5 and a hit of 4.
  assert.deepStrictEqual(got[33], { id: 33, captain: 1, bench: 1, transfers: 5 + 4, total: 11 });
  // Sorted by what was given away.
  assert.deepStrictEqual(Report.hindsight(week()).map(h => h.id)[0], 11);
});

test('report: a week of moves is netted, so a chain of Free Hit moves reads as one', () => {
  const FPLm = require('../web/fpl.js');
  const t = (i, o, m) => ({ event: 15, element_in: i, element_out: o, time: `2026-12-12T10:0${m}:00Z` });
  // Thiaw (2) for Ajer (1), then Van Hecke (3) for Thiaw, then Murillo (4) for Van Hecke: one move, Murillo for Ajer.
  assert.deepStrictEqual(FPLm.netMoves([t(2, 1, 1), t(3, 2, 2), t(4, 3, 3)]), [{ gw: 15, in: 4, out: 1 }]);
  // Sold and bought straight back: no move at all.
  assert.deepStrictEqual(FPLm.netMoves([t(9, 5, 1), t(5, 9, 2)]), []);
});

test('squadWorth: best eleven, best captain, a tenth of the bench', () => {
  const pool = [[1, 4], [1, 3], [2, 4], [2, 4], [2, 4], [2, 0], [2, 0], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 6], [4, 6], [4, 0]].map(([type, points], id) => ({ id, type, points }));
  assert.ok(Math.abs(Report.squadWorth(pool) - (4 + 12 + 25 + 12 + 6 + .3)) < 1e-9);
});

test('report: a tied week names everyone who shared it', () => {
  const rec = JSON.parse(JSON.stringify(week()));
  rec.managers[1].net = rec.managers[0].net;
  const both = rec.managers.slice(0, 2).map(m => m.id);
  assert.deepStrictEqual(Report.winners(rec).map(m => m.id), both);
  assert.match(Report.story(rec, name), new RegExp(`^\\d+ ahead of ${name(rec.managers[2].id)}$`));
  const got = Object.fromEntries(Report.awards(rec).map(a => [a.key, a]));
  assert.deepStrictEqual(got.week.ids, both);
  rec.managers[0].hits = rec.managers[2].hits;
  const hits = Report.awards(rec).find(a => a.key === 'hits');
  assert.strictEqual(hits.ids.length, 2); assert.match(hits.detail, /points each spent/);
});

test('report: nobody has moved in the first gameweek that counts', () => {
  const none = Report.build({ gw: 1, final: true, el: {}, teams: {}, points: {}, rows: [[1, 60], [2, 50]].map(([id, net]) => ({ id, picks: {}, total: net, m: { points: net, net, hits: 0, chip: null, lineup: [] } })) });
  assert.deepStrictEqual(none.managers.map(m => [m.place, m.was]), [[1, null], [2, null]]);
  assert.ok(!Report.awards(none).some(a => a.key === 'climb'));
});
