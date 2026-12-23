// The prediction sums (web/predict.js), on a small made-up league.
const test = require('node:test');
const assert = require('node:assert');
const FPL = require('../web/fpl.js');
const Predict = require('../web/predict.js');

// Four teams, two matches in gameweek 5, and a past of results so the teams differ.
function world() {
  const teams = [1, 2, 3, 4].map(id => ({ id, short_name: 'T' + id }));
  const elements = [];
  let id = 0;
  for (const team of [1, 2, 3, 4]) {
    const strong = team === 1 ? 1.6 : team === 4 ? 0.6 : 1;
    // Two keepers, five defenders, five midfielders, three forwards a team.
    for (const [type, n] of [[1, 2], [2, 5], [3, 5], [4, 3]]) for (let k = 0; k < n; k++) {
      const first = k < (type === 1 ? 1 : type === 4 ? 2 : 4);
      elements.push({
        id: ++id, team, element_type: type, web_name: `P${id}`, status: 'a', chance_of_playing_this_round: null,
        minutes: first ? 360 : 30, starts: first ? 4 : 0, goals_scored: type === 4 ? 2 : type === 3 ? 1 : 0, assists: type >= 3 ? 1 : 0, clean_sheets: 1,
        expected_goals: String((type === 4 ? 1.25 : type === 3 ? 0.63 : 0.12) * strong * (first ? 1 : 0.1)),
        expected_assists: String((type >= 3 ? 0.6 : 0.15) * strong * (first ? 1 : 0.1)),
        expected_goals_conceded: String(4 * 1.4 / strong), saves: type === 1 ? 12 : 0, yellow_cards: 1, bps: first ? 75 : 5,
        defensive_contribution: type === 2 ? 35 : type === 3 ? 30 : 10,
      });
    }
  }
  const fixtures = [];
  let fid = 0;
  for (let gw = 1; gw <= 4; gw++) for (const [h, a] of gw % 2 ? [[1, 2], [3, 4]] : [[2, 3], [4, 1]]) {
    fixtures.push({ id: ++fid, event: gw, team_h: h, team_a: a, finished: true, started: true, team_h_score: h === 1 ? 3 : 1, team_a_score: a === 1 ? 2 : a === 4 ? 0 : 1 });
  }
  fixtures.push({ id: ++fid, event: 5, team_h: 1, team_a: 4, finished: false, started: false, team_h_score: null, team_a_score: null });
  fixtures.push({ id: ++fid, event: 5, team_h: 2, team_a: 3, finished: false, started: false, team_h_score: null, team_a_score: null });
  return { bootstrap: { teams, elements }, fixtures };
}
// A legal fifteen from the made-up players: each team's first-choice players by position.
function picksFor(w, order, captain, extra = {}) {
  const pick = (team, type, k) => w.bootstrap.elements.filter(e => e.team === team && e.element_type === type)[k].id;
  const els = order.map(([team, type, k]) => pick(team, type, k));
  return { active_chip: extra.chip || null, entry_history: { total_points: extra.total || 300, points: 0, event_transfers_cost: extra.hits || 0 },
    picks: els.map((element, i) => ({ element, position: i + 1, element_type: w.bootstrap.elements.find(e => e.id === element).element_type, is_captain: i === captain, is_vice_captain: i === (captain === 9 ? 10 : 9), multiplier: 1 })) };
}
// Keeper, four defenders, four midfielders, two forwards; bench: keeper, defender, midfielder, forward.
const STRONG = [[1, 1, 0], [1, 2, 0], [1, 2, 1], [1, 2, 2], [2, 2, 0], [1, 3, 0], [1, 3, 1], [1, 3, 2], [2, 3, 0], [1, 4, 0], [1, 4, 1], [2, 1, 0], [3, 2, 0], [3, 3, 0], [3, 4, 0]];
const WEAK = [[4, 1, 0], [4, 2, 0], [4, 2, 1], [4, 2, 2], [3, 2, 1], [4, 3, 0], [4, 3, 1], [4, 3, 2], [3, 3, 1], [4, 4, 0], [4, 4, 1], [3, 1, 0], [2, 2, 1], [2, 3, 1], [2, 4, 0]];

function play(list, runs = 4000, seed = 7) {
  const w = world(), types = Object.fromEntries(w.bootstrap.elements.map(e => [e.id, e.element_type]));
  const mgrs = Predict.squads(list.map(([id, picks]) => ({ id, picks: typeof picks === 'function' ? picks(w) : picks })), types);
  const mod = Predict.model(w.bootstrap, w.fixtures, 5, mgrs.flatMap(m => m.els));
  const sim = Predict.simulator(mod, mgrs, seed);
  sim.step(runs);
  return { w, mod, mgrs, res: sim.result() };
}

test('predict: the stronger side at home is expected to score more, and goals stay near the league average', () => {
  const w = world(), mod = Predict.model(w.bootstrap, w.fixtures, 5, []);
  const [a, b] = mod.matches;
  assert.ok(a.lh > a.la * 1.5, 'team 1 at home to team 4');
  assert.ok(Math.abs((b.lh + b.la) / 2 - mod.avg) < 0.5, 'two middling teams');
});

test('predict: the same seed gives the same answer, and a different seed does not', () => {
  const one = play([[1, w => picksFor(w, STRONG, 9)], [2, w => picksFor(w, WEAK, 9)]], 2000, 11).res;
  const two = play([[1, w => picksFor(w, STRONG, 9)], [2, w => picksFor(w, WEAK, 9)]], 2000, 11).res;
  const other = play([[1, w => picksFor(w, STRONG, 9)], [2, w => picksFor(w, WEAK, 9)]], 2000, 12).res;
  assert.deepStrictEqual(one, two);
  assert.notDeepStrictEqual(one.managers.map(m => m.mean), other.managers.map(m => m.mean));
  // Played in two halves, it is still the same gameweek.
  const w = world(), types = Object.fromEntries(w.bootstrap.elements.map(e => [e.id, e.element_type]));
  const mgrs = Predict.squads([{ id: 1, picks: picksFor(w, STRONG, 9) }, { id: 2, picks: picksFor(w, WEAK, 9) }], types);
  const sim = Predict.simulator(Predict.model(w.bootstrap, w.fixtures, 5, mgrs.flatMap(m => m.els)), mgrs, 11);
  sim.step(800); sim.step(1200);
  assert.deepStrictEqual(sim.result(), one);
});

test('predict: the better squad is expected to score more, and the chances add up', () => {
  const { res } = play([[1, w => picksFor(w, STRONG, 9)], [2, w => picksFor(w, WEAK, 9)], [3, w => picksFor(w, STRONG, 5)]]);
  const [strong, weak, third] = res.managers;
  assert.ok(strong.mean > weak.mean + 5, `${strong.mean} against ${weak.mean}`);
  assert.ok(strong.low < strong.median && strong.median < strong.high);
  assert.ok(Math.abs(res.managers.reduce((a, m) => a + m.top, 0) - 1) < 1e-3, 'someone tops every run');
  for (const m of res.managers) assert.ok(Math.abs(m.places.reduce((a, x) => a + x, 0) - 1) < 1e-3);
  assert.ok(Math.abs(strong.beats[2] + weak.beats[1] - 1) < 1e-3);
  assert.ok(strong.beats[2] > 0.6);
  assert.ok(third.id === 3 && Math.abs(strong.beats[3] - 0.5) < 0.2, 'the same squad with another captain is close to even');
});

test('predict: hits come straight off, a bench boost adds the bench, a triple captain adds the armband again', () => {
  const { res } = play([[1, w => picksFor(w, STRONG, 9)], [2, w => picksFor(w, STRONG, 9, { hits: 8 })], [3, w => picksFor(w, STRONG, 9, { chip: 'bboost' })], [4, w => picksFor(w, STRONG, 9, { chip: '3xc' })]], 6000);
  const [plain, hit, boost, triple] = res.managers;
  assert.ok(Math.abs(plain.mean - 8 - hit.mean) < 0.05, 'the same runs, eight points fewer');
  assert.ok(boost.mean > plain.mean + 3);
  const captain = res.players.find(p => p.id === plain.captain);
  assert.ok(Math.abs(triple.mean - plain.mean - captain.mean) < 0.6, 'one more helping of the captain');
});

test('predict: a squad is scored as the live screen scores it, whoever plays', () => {
  const w = world(), types = Object.fromEntries(w.bootstrap.elements.map(e => [e.id, e.element_type]));
  let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let round = 0; round < 400; round++) {
    const chip = [null, null, 'bboost', '3xc'][round % 4];
    const picks = picksFor(w, round % 2 ? STRONG : WEAK, Math.floor(rnd() * 11), { chip, hits: round % 3 ? 0 : 4 });
    const [m] = Predict.squads([{ id: 1, picks }], types);
    const els = m.els, pts = Int16Array.from(els, () => Math.floor(rnd() * 14) - 1), on = Uint8Array.from(els, () => rnd() < 0.7 ? 1 : 0);
    const players = {};
    els.forEach((id, i) => { players[id] = { points: on[i] ? pts[i] : 0, minutes: on[i] ? 90 : 0, state: 'done' }; });
    for (let i = 0; i < 15; i++) if (!on[i]) pts[i] = 0;
    const live = FPL.managerLive(picks, players, types);
    assert.equal(Predict.squadScore({ ...m, at: els.map((_, i) => i) }, pts, on), live.net, `round ${round}`);
  }
});

test('predict: reading a result: who counts for whom, differentials, the armbands', () => {
  const { res } = play([[1, w => picksFor(w, STRONG, 9)], [2, w => picksFor(w, WEAK, 9)], [3, w => picksFor(w, STRONG, 5)]], 1500);
  const read = Predict.reading(res, 2), mine = res.managers[1], strong = res.managers[0];
  assert.deepStrictEqual(read.onlyMe.slice().sort(), mine.els.slice().sort(), 'nobody shares a player with the weak squad');
  assert.deepStrictEqual(read.everyone, []);
  const shared = Predict.reading(res, 1);
  assert.equal(shared.everyone.length, 0); assert.equal(shared.onlyMe.length, 0, 'manager 3 has the same fifteen');
  const cap = read.owned.find(p => p.id === strong.captain);
  assert.ok(Math.abs(cap.eo - (2 + 1) / 3) < 1e-9, 'captained once, started once, among three');
  assert.ok(cap.swing < 0, 'a rival’s captain I do not own');
  assert.deepStrictEqual(read.captains.map(c => c.who.length), [1, 1, 1]);
  assert.ok(read.need[1].length && read.need[1].some(x => x.worth < 0) && read.need[1].some(x => x.worth > 0));
  assert.notEqual(Predict.inputs(play([[1, w => picksFor(w, STRONG, 9)]], 10).mod, Predict.squads([{ id: 1, picks: picksFor(world(), STRONG, 9) }], {}), world().bootstrap),
    Predict.inputs(play([[1, w => picksFor(w, STRONG, 5)]], 10).mod, Predict.squads([{ id: 1, picks: picksFor(world(), STRONG, 5) }], {}), world().bootstrap));
});

test('percents: whole numbers that always add to 100', () => {
  for (const [h, a] of [[1.4, 1.3], [1.8, 0.9], [1.2, 1.2], [0.3, 4]]) assert.equal(Predict.percents(Predict.outcome(h, a)).reduce((t, v) => t + v, 0), 100);
});

test('outcome: the three chances add to one, the stronger side is favoured, equal sides are level', () => {
  const P = require('../web/predict.js');
  const a = P.outcome(1.8, 0.9), b = P.outcome(1.2, 1.2);
  assert.ok(Math.abs(a.h + a.d + a.a - 1) < 1e-9);
  assert.ok(a.h > a.a && a.h > 0.5);
  assert.ok(Math.abs(b.h - b.a) < 1e-9 && b.d > 0.25 && b.d < 0.33);
});

test('predict: during the gameweek, matches over stand as they are and only what is left is played', () => {
  const w = world(), types = Object.fromEntries(w.bootstrap.elements.map(e => [e.id, e.element_type]));
  const mgrs = Predict.squads([{ id: 1, picks: picksFor(w, STRONG, 9) }, { id: 2, picks: picksFor(w, WEAK, 9) }], types);
  const mod = Predict.model(w.bootstrap, w.fixtures, 5, mgrs.flatMap(m => m.els));
  // Every match over: each of the followed players got 2 points, so the week is settled.
  const done = w.fixtures.map(f => f.event === 5 ? { ...f, started: true, finished: true, team_h_score: 1, team_a_score: 1 } : f);
  const live = Object.fromEntries(mod.players.map(p => [p.id, { points: 2, minutes: 90 }]));
  const sim = Predict.simulator(mod, mgrs, 3, Predict.now(mod, done, live));
  sim.step(500);
  const res = sim.result();
  for (const m of res.managers) {
    assert.strictEqual(m.mean, 24, 'ten starters at 2 and the captain twice');
    assert.strictEqual(m.low, m.high);
    assert.deepStrictEqual(m.dist.p, [1]);
  }
  assert.deepStrictEqual(res.managers.map(m => m.week), [[1, 0], [1, 0]], 'level on points share the higher place');
  // One match still to come: those scores spread again, and the week's places add up.
  const half = done.map(f => f.event === 5 && f.team_h === 2 ? { ...f, started: false, finished: false, team_h_score: null, team_a_score: null } : f);
  const live2 = Object.fromEntries(mod.players.map(p => [p.id, p.team === 2 || p.team === 3 ? { points: 0, minutes: 0 } : { points: 2, minutes: 90 }]));
  const sim2 = Predict.simulator(mod, mgrs, 3, Predict.now(mod, half, live2));
  sim2.step(2000);
  const r2 = sim2.result();
  for (const m of r2.managers) {
    assert.ok(m.high > m.low, 'still open');
    assert.ok(Math.abs(m.week.reduce((a, b) => a + b, 0) - 1) < 0.01);
    assert.ok(Math.abs(m.dist.p.reduce((a, b) => a + b, 0) - 1) < 0.02);
  }
});

test('the coming gameweek goes by FPL\'s fitness figure for next round, the current one by this round', () => {
  const w = world(), e = w.bootstrap.elements.find(x => x.minutes === 360), id = e.id;
  e.chance_of_playing_this_round = 0; e.chance_of_playing_next_round = 100;   // banned this week, back for the next
  const start = events => Predict.model({ ...w.bootstrap, events }, w.fixtures, 5, [id]).players[0].start;
  assert.ok(start([{ id: 4, is_current: true }, { id: 5, is_next: true }]) > 0.5);
  assert.strictEqual(start([{ id: 5, is_current: true }, { id: 6, is_next: true }]), 0);
});

test('predict: fitness further ahead follows the news', () => {
  const events = [17, 18, 19, 20].map((id, i) => ({ id, is_next: i === 0, deadline_time: ['2026-12-26T11:00:00Z', '2026-12-29T18:00:00Z', '2027-01-01T18:30:00Z', '2027-01-05T18:00:00Z'][i] }));
  const at = (e, gw) => Predict.fitness(e, { events }, gw);
  const well = { status: 'a', chance_of_playing_next_round: null, news: '' };
  assert.equal(at(well, 20), 1);
  const doubt = { status: 'd', chance_of_playing_next_round: 50, news: 'Knock - 50% chance of playing' };
  assert.deepEqual([17, 18, 19].map(g => at(doubt, g)), [0.5, 0.75, 0.875]);
  const back = { status: 'i', chance_of_playing_next_round: 0, news: 'Knee injury - Expected back 04 Jan' };
  assert.deepEqual([17, 18, 19, 20].map(g => at(back, g)), [0, 0, 0, 1], 'over the new year');
  const banned = { status: 's', chance_of_playing_next_round: 0, news: 'Suspended until 28 Dec' };
  assert.deepEqual([17, 18].map(g => at(banned, g)), [0, 1]);
  const long = { status: 'i', chance_of_playing_next_round: 0, news: 'Knee injury - Unknown return date' };
  assert.equal(at(long, 20), 0);
  const gone = { status: 'u', chance_of_playing_next_round: 0, news: 'Has joined another club on loan until 1 Jan' };
  assert.equal(at(gone, 20), 0);
});

test('predict: a blank gameweek is worth nothing and a double counts both matches', () => {
  const w = world(), id = w.bootstrap.elements.find(e => e.team === 1 && e.element_type === 4).id, base = w.fixtures[w.fixtures.length - 1];
  const mean = extra => { const sim = Predict.simulator(Predict.model(w.bootstrap, w.fixtures.concat(extra), 6, [id]), [], 3); sim.step(4000); return sim.result().players[0].mean; };
  const game = (n, h, a) => ({ ...base, id: 900 + n, event: 6, team_h: h, team_a: a });
  assert.equal(mean([game(1, 2, 3)]), 0);
  const one = mean([game(1, 1, 4)]), two = mean([game(1, 1, 4), game(2, 1, 4)]);
  assert.ok(one > 1 && Math.abs(two / one - 2) < 0.15, `${one} then ${two}`);
});

test('predict: an earlier gameweek is worked out from what was known at its deadline', () => {
  const w = world(), id = w.bootstrap.elements[8].id, day = gw => `2026-09-0${gw}T14:00:00Z`;
  const fixtures = w.fixtures.map(f => ({ ...f, kickoff_time: day(f.event) }));
  const bootstrap = { ...w.bootstrap, events: [1, 2, 3, 4, 5].map(g => ({ id: g, deadline_time: `2026-09-0${g}T12:00:00Z`, is_next: g === 5 })) };
  const week = (minutes, xg) => ({ elements: [{ id, stats: { minutes, starts: 1, expected_goals: xg } }] });
  bootstrap.elements[8].status = 'i'; bootstrap.elements[8].news = 'Out since';
  const then = Predict.rewind(bootstrap, fixtures, 3, [week(90, '0.50'), week(60, '0.25')]), e = then.bootstrap.elements[8];
  assert.deepEqual([e.minutes, e.starts, e.expected_goals, e.status, e.news], [150, 2, 0.75, 'a', '']);
  assert.equal(then.bootstrap.elements[0].minutes, 0, 'no figures from later weeks');
  assert.ok(then.fixtures.every(f => f.finished === f.event < 3 && (f.event < 3 || f.team_h_score === null)));
  assert.equal(then.bootstrap.events.find(x => x.is_next).id, 3);
});

test('predict: a squad as it was picked, before the substitutes came on', () => {
  const picks = { picks: Array.from({ length: 15 }, (_, i) => ({ element: i + 1, position: i + 1 })), automatic_subs: [{ element_in: 13, element_out: 3 }] };
  picks.picks[2].position = 13; picks.picks[12].position = 3;   // as FPL shows it afterwards
  const was = Predict.asPicked(picks).picks;
  assert.deepEqual([was[2].position, was[12].position], [3, 13]);
  assert.equal(picks.picks[2].position, 13, 'FPL\'s answer is left alone');
});
