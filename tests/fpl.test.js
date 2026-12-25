// node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const FPL = require('../web/fpl.js');

test('bonus: plain top three', () => {
  assert.deepStrictEqual(FPL.bonusFromBps([{ element: 1, bps: 40 }, { element: 2, bps: 30 }, { element: 3, bps: 20 }, { element: 4, bps: 10 }]), { 1: 3, 2: 2, 3: 1 });
});
test('bonus: tie for first gives 3, 3, 1', () => {
  assert.deepStrictEqual(FPL.bonusFromBps([{ element: 1, bps: 40 }, { element: 2, bps: 40 }, { element: 3, bps: 20 }, { element: 4, bps: 10 }]), { 1: 3, 2: 3, 3: 1 });
});
test('bonus: tie for second gives 3, 2, 2 and no third', () => {
  assert.deepStrictEqual(FPL.bonusFromBps([{ element: 1, bps: 40 }, { element: 2, bps: 30 }, { element: 3, bps: 30 }, { element: 4, bps: 10 }]), { 1: 3, 2: 2, 3: 2 });
});
test('bonus: tie for third gives every tied player 1', () => {
  assert.deepStrictEqual(FPL.bonusFromBps([{ element: 1, bps: 40 }, { element: 2, bps: 30 }, { element: 3, bps: 20 }, { element: 4, bps: 20 }]), { 1: 3, 2: 2, 3: 1, 4: 1 });
});

// A squad: 1-2 keepers, 3-7 defenders, 8-12 midfielders, 13-15 forwards.
const TYPES = {}; for (let i = 1; i <= 15; i++) TYPES[i] = i <= 2 ? 1 : i <= 7 ? 2 : i <= 12 ? 3 : 4;
// Start 1 | 3 4 5 6 | 8 9 10 11 | 13 14, bench 2, 15, 12, 7.
const ORDER = [1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 2, 15, 12, 7];
const picks = (over = {}) => ({ active_chip: over.chip || null, automatic_subs: [], entry_history: { points: 0, total_points: 500, event_transfers_cost: over.cost || 0 },
  picks: ORDER.map((el, i) => ({ element: el, position: i + 1, element_type: TYPES[el], is_captain: el === (over.cap || 9), is_vice_captain: el === (over.vice || 13), multiplier: 1 })) });
const all = (fn) => { const o = {}; for (let i = 1; i <= 15; i++) o[i] = fn(i); return o; };
const done = pts => ({ points: pts, minutes: 90, state: 'done' });
const noShow = { points: 0, minutes: 0, state: 'done' };

test('live: captain doubled, bench not counted, hits taken off', () => {
  const r = FPL.managerLive(picks({ cost: 4 }), all(() => done(2)), TYPES);
  assert.equal(r.points, 11 * 2 + 2);
  assert.equal(r.net, 20);
  assert.equal(r.bench, 8);
});
test('live: a starter who never played is replaced by the first bench player who fits', () => {
  const players = all(() => done(2)); players[10] = noShow; players[15] = done(7);
  const r = FPL.managerLive(picks(), players, TYPES);
  assert.equal(r.lineup.find(l => l.id === 15).in, true);
  assert.equal(r.lineup.find(l => l.id === 10).out, true);
  assert.equal(r.points, 9 * 2 + 2 * 2 + 7);
});
test('live: the keeper is only replaced by the keeper', () => {
  const players = all(() => done(2)); players[1] = noShow; players[2] = done(6);
  const r = FPL.managerLive(picks(), players, TYPES);
  assert.equal(r.lineup.find(l => l.id === 2).in, true);
  assert.equal(r.points, 9 * 2 + 2 * 2 + 6);
});
test('live: a swap that would leave two defenders is skipped for the next on the bench', () => {
  // Start with three defenders: move 6 to the bench in place of 12.
  const p = picks(); const order = [1, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14, 2, 15, 6, 7];
  p.picks = order.map((el, i) => ({ element: el, position: i + 1, element_type: TYPES[el], is_captain: el === 9, is_vice_captain: el === 13, multiplier: 1 }));
  const players = all(() => done(2)); players[3] = noShow; players[15] = done(9); players[6] = done(1);
  const r = FPL.managerLive(p, players, TYPES);
  assert.equal(r.lineup.find(l => l.id === 15).in, false, 'a forward for a defender would leave two at the back');
  assert.equal(r.lineup.find(l => l.id === 6).in, true);
});
test('live: the vice takes the armband when the captain never played', () => {
  const players = all(() => done(2)); players[9] = noShow; players[13] = done(10);
  const r = FPL.managerLive(picks(), players, TYPES);
  assert.equal(r.lineup.find(l => l.id === 13).mult, 2);
});
test('live: a captain still to play keeps the armband', () => {
  const players = all(() => done(2)); players[9] = { points: 0, minutes: 0, state: 'todo' };
  const r = FPL.managerLive(picks(), players, TYPES);
  assert.equal(r.lineup.find(l => l.id === 9).mult, 2);
  assert.equal(r.left, 1);
});
test('live: bench boost counts all fifteen, triple captain triples', () => {
  assert.equal(FPL.managerLive(picks({ chip: 'bboost' }), all(() => done(2)), TYPES).points, 15 * 2 + 2);
  assert.equal(FPL.managerLive(picks({ chip: '3xc' }), all(() => done(2)), TYPES).points, 11 * 2 + 4);
});
test('live total adds the live score to the total before the gameweek', () => {
  assert.equal(FPL.liveTotal({ entry_history: { total_points: 560, points: 64, event_transfers_cost: 4 } }, 70), 570);
});

test('free transfers: saved up to five, spent, and kept through a wildcard', () => {
  const wk = (event, t) => ({ event, event_transfers: t });
  assert.equal(FPL.freeTransfers({ current: [wk(1, 0)] }), 1);
  assert.equal(FPL.freeTransfers({ current: [wk(1, 0), wk(2, 0), wk(3, 0)] }), 3);
  assert.equal(FPL.freeTransfers({ current: [wk(1, 0), wk(2, 3)] }), 1);
  assert.equal(FPL.freeTransfers({ current: [wk(1, 0), wk(2, 0), wk(3, 0), wk(4, 0), wk(5, 0), wk(6, 0), wk(7, 0)] }), 5);
  assert.equal(FPL.freeTransfers({ current: [wk(1, 0), wk(2, 0), wk(3, 9)], chips: [{ name: 'wildcard', event: 3 }] }), 2);
});
test('selling price keeps half of a rise, rounded down, and all of a fall', () => {
  const els = [{ id: 1, now_cost: 83, cost_change_start: 3 }, { id: 2, now_cost: 58, cost_change_start: -2 }, { id: 3, now_cost: 70, cost_change_start: 0 }];
  const out = FPL.sellingPrices([1, 2, 3], els, [{ element_in: 3, element_in_cost: 67, event: 5, time: '2026-09-01T00:00:00Z' }], {});
  assert.deepStrictEqual(out[1], { paid: 80, now: 83, sell: 81 });
  assert.deepStrictEqual(out[2], { paid: 60, now: 58, sell: 58 });
  assert.deepStrictEqual(out[3], { paid: 67, now: 70, sell: 68 });
});
test('season status follows the matches', () => {
  const ev = (o) => ({ events: [{ id: 15, is_current: true, finished: false, data_checked: false, ...o }, { id: 16, is_next: true, deadline_time: '2026-12-19T11:00:00Z' }] });
  const fx = (started, over) => [{ event: 15, started, finished_provisional: over, finished: false }];
  assert.equal(FPL.season(ev(), fx(false, false)).status, 'locked');
  assert.equal(FPL.season(ev(), fx(true, false)).status, 'live');
  assert.equal(FPL.season(ev(), fx(true, true)).status, 'provisional');
  const fin = FPL.season(ev({ finished: true, data_checked: true }), fx(true, true));
  assert.equal(fin.status, 'upcoming');
  assert.equal(fin.showing.id, 16);
});
test('countdown shows the two largest parts', () => {
  assert.deepStrictEqual(FPL.countdown((3 * 86400 + 11 * 3600 + 5) * 1000), [[3, 'd'], [11, 'h']]);
  assert.deepStrictEqual(FPL.countdown((11 * 3600 + 42 * 60) * 1000), [[11, 'h'], [42, 'm']]);
  assert.deepStrictEqual(FPL.countdown((42 * 60 + 7) * 1000), [[42, 'm'], [7, 's']]);
});
test('entry id from a number or a team link', () => {
  assert.equal(FPL.entryId(' 123456 '), 123456);
  assert.equal(FPL.entryId('https://fantasy.premierleague.com/entry/123456/event/15'), 123456);
  assert.equal(FPL.entryId('hello'), null);
});
test('an invite link carries the league and the group, and reads back from a pasted link', () => {
  const end = FPL.invite(314, [11, 22, 33]);
  assert.equal(end, '#/join/314/11.22.33');
  assert.equal(FPL.inviteLink(314, [11, 22, 33]), 'https://sidekick.teloone.au/join/314/11.22.33');
  assert.deepStrictEqual(FPL.inviteFrom('Join us: ' + FPL.inviteLink(314, [11, 22, 33]) + ' see you there'), { league: 314, ids: [11, 22, 33] });
  assert.deepStrictEqual(FPL.inviteFrom('https://sidekick.teloone.au/' + end), { league: 314, ids: [11, 22, 33] });
  assert.deepStrictEqual(FPL.inviteFrom('#/join/314/11.11.22'), { league: 314, ids: [11, 22] }, 'a team named twice counts once');
  assert.equal(FPL.inviteFrom('#/join/314/1.2.3.4.5.6.7.8.9'), null, 'more than eight teams is not an invite');
  assert.equal(FPL.inviteFrom('https://fantasy.premierleague.com/entry/123456/event/15'), null);
  assert.equal(FPL.inviteFrom('#/join/314/'), null);
});
test('places within a group: most points first, level totals share a place', () => {
  assert.deepStrictEqual(FPL.places([['a', 90], ['b', 100], ['c', 90], ['d', 80]]), { b: 1, a: 2, c: 2, d: 4 });
  assert.deepStrictEqual(FPL.places([]), {});
});
test('short numbers and ordinals', () => {
  assert.equal(FPL.short(412345), '412k'); assert.equal(FPL.short(1234567), '1.2m'); assert.equal(FPL.short(987), '987');
  assert.deepStrictEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(FPL.ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});

test('ratings: winners rise, losers fall, and a strong away side is the hardest match', () => {
  const g = (h, a, hs, as, d) => ({ team_h: h, team_a: a, team_h_score: hs, team_a_score: as, finished: true, kickoff_time: `2026-08-${10 + d}T12:00:00Z` });
  const r = FPL.ratings([g(1, 2, 3, 0, 1), g(1, 3, 2, 0, 2), g(2, 3, 1, 1, 3), g(3, 1, 0, 4, 4)], [1, 2, 3]);
  assert.ok(r[1] > r[2] && r[1] > r[3]);
  assert.ok(Math.abs(r[1] + r[2] + r[3] - 4500) < 1e-6, 'points only move between teams');
  assert.ok(FPL.ratedDifficulty(r, 1, false) >= FPL.ratedDifficulty(r, 1, true));
  assert.ok(FPL.ratedDifficulty(r, 1, false) > FPL.ratedDifficulty(r, 3, true));
});

// ---- The season looked back on ----
// Player n scores n points every gameweek.
const flat = (id, gw) => id;
const move = (event, out, inn, t = 0) => ({ event, element_out: out, element_in: inn, time: new Date(Date.UTC(2026, 7, event, 0, t)).toISOString() });
test('transfers: a move counts from its gameweek until the player bought is sold', () => {
  const g = FPL.transferGains([move(6, 9, 4), move(3, 1, 9)], [], flat, 10);
  assert.deepStrictEqual(g[0], { gw: 3, in: 9, out: 1, weeks: 3, got: 27, gave: 3, gain: 24 }, 'kept for gameweeks 3, 4 and 5');
  assert.deepStrictEqual(g[1], { gw: 6, in: 4, out: 9, weeks: 5, got: 20, gave: 45, gain: -25 }, 'still held: counted up to the latest gameweek');
});
test('transfers: moves in one gameweek are netted', () => {
  assert.deepStrictEqual(FPL.transferGains([move(4, 1, 2, 0), move(4, 2, 3, 5)], [], flat, 4).map(m => [m.in, m.out]), [[3, 1]], 'A for B then C for A is C for B');
  assert.deepStrictEqual(FPL.transferGains([move(4, 1, 2, 0), move(4, 2, 1, 5)], [], flat, 4), [], 'sold and bought straight back is no move');
  assert.deepStrictEqual(FPL.transferGains([move(4, 1, 2, 0), move(4, 3, 1, 5)], [], flat, 4).map(m => [m.in, m.out]), [[2, 3]], 'bought back for someone else');
});
test('transfers: a Free Hit move lasts its own week, and that week is left out of other moves', () => {
  const g = FPL.transferGains([move(2, 1, 5), move(4, 5, 8), move(6, 5, 7)], [4], flat, 8);
  assert.deepStrictEqual(g.map(m => [m.gw, m.weeks]), [[2, 3], [4, 1], [6, 3]], 'gameweeks 2, 3, 5 for the first; the Free Hit week only for the second');
  assert.equal(FPL.transferGains([move(9, 1, 5)], [], flat, 8)[0].weeks, 0, 'a move for a gameweek still to come has nothing to show');
});
test('chips: what each one brought', () => {
  const pl = all(i => done(i));
  assert.equal(FPL.chipWorth('bboost', FPL.managerLive(picks({ chip: 'bboost' }), pl, TYPES), pl), 2 + 15 + 12 + 7, 'the four on the bench');
  assert.equal(FPL.chipWorth('3xc', FPL.managerLive(picks({ chip: '3xc' }), pl, TYPES), pl), 9, 'the captain once more');
  const old = FPL.managerLive(picks(), all(() => done(2)), TYPES), now = FPL.managerLive(picks({ chip: 'freehit' }), all(() => done(3)), TYPES);
  assert.equal(FPL.chipWorth('freehit', now, {}, old), 12, 'against the squad it replaced');
  assert.equal(FPL.chipWorth('wildcard', now, {}), null);
});
test('house rules: adjustments add up per manager, and can stop at a date', () => {
  const ledger = [{ who: 7, points: -10, on: '2026-09-01' }, { who: 7, points: 4, on: '2026-11-20' }, { who: 8, points: 5, on: '2026-10-02' }];
  assert.deepStrictEqual(FPL.adjustments(ledger), { 7: -6, 8: 5 });
  assert.deepStrictEqual(FPL.adjustments(ledger, Date.parse('2026-11-01')), { 7: -10, 8: 5 });
  assert.deepStrictEqual(FPL.adjustments(undefined), {});
});
test('an invite link can carry the house rules, and they read back the same', () => {
  const rules = { show: 'adjusted', ledger: [{ id: 'a', who: 22, points: -10, why: 'Forfeit: didn’t wear the shirt', on: '2026-12-01' }, { id: 'b', who: 33, points: 5, why: '', on: '2026-12-08' }, { id: 'c', who: 99, points: 5, why: 'not in the group', on: '2026-12-08' }] };
  const link = FPL.inviteLink(314, [11, 22, 33], rules), back = FPL.inviteFrom('Join us: ' + link + ' ok');
  assert.match(link, /^https:\/\/sidekick\.teloone\.au\/join\/314\/11\.22\.33\/[A-Za-z0-9_-]+$/);
  assert.deepStrictEqual([back.league, back.ids, back.rules.show], [314, [11, 22, 33], 'adjusted']);
  assert.deepStrictEqual(back.rules.ledger.map(x => [x.who, x.points, x.why, x.on]), [[22, -10, 'Forfeit: didn’t wear the shirt', '2026-12-01'], [33, 5, '', '2026-12-08']], 'someone outside the group is left out');
  assert.equal(FPL.inviteLink(314, [11, 22], { show: 'both', ledger: [] }), 'https://sidekick.teloone.au/join/314/11.22', 'an empty ledger adds nothing');
  assert.deepStrictEqual(FPL.inviteFrom('#/join/314/11.22/not-a-ledger-at-all'), { league: 314, ids: [11, 22] }, 'a part that does not read as rules is ignored');
  assert.equal(FPL.invite(314, [11, 22, 33], rules), '#' + link.slice('https://sidekick.teloone.au'.length));
  assert.equal(back.rules.hitsWeek, undefined, 'hits stay off the total only unless the group says otherwise');
  const hits = FPL.inviteFrom(FPL.inviteLink(314, [11, 22], { show: 'official', ledger: [], hitsWeek: true }));
  assert.deepStrictEqual([hits.rules.hitsWeek, hits.rules.ledger.length], [true, 0], 'hits off the week travel on their own');
});
test('every-gameweek house rules: top score gains, lowest loses, ties share, only weeks all played', () => {
  const wk = (event, points, cost = 0) => ({ event, points, event_transfers_cost: cost });
  const hs = { 1: [wk(1, 60), wk(2, 50, 8), wk(3, 40), wk(4, 70)], 2: [wk(1, 55), wk(2, 46), wk(3, 40), wk(4, 30)], 3: [wk(1, 55), wk(2, 30), wk(3, 40)] };
  assert.deepStrictEqual(FPL.weekly(hs, { win: 3, low: 2 }), { 1: 6, 2: -2, 3: -4 }, 'week 3 all level counts for nobody, week 4 not all played');
  assert.deepStrictEqual(FPL.weekly(hs, { win: 3, low: 2, hitsWeek: true }), { 1: 3, 2: 1, 3: -4 }, 'a hit can cost the week');
  assert.deepStrictEqual(FPL.weekly(hs, { win: 3 }, 2, 2), { 1: 3 });
  assert.deepStrictEqual(FPL.weekly(hs, {}), {});
  const back = FPL.inviteFrom(FPL.inviteLink(314, [11, 22], { show: 'adjusted', ledger: [], win: 3, low: 25 }));
  assert.deepStrictEqual([back.rules.win, back.rules.low, back.rules.show], [3, undefined, 'adjusted'], 'more than 20 is not read');
});
test('a league link, and what counts as a link to start from', () => {
  assert.equal(FPL.leagueId('https://fantasy.premierleague.com/leagues/41522/standings/c'), 41522);
  assert.equal(FPL.leagueId('https://fantasy.premierleague.com/entry/123456/event/15'), null);
  assert.equal(FPL.isLink('123456'), false, 'a bare number on the clipboard is not picked up');
  assert.equal(FPL.isLink('my password is hunter2'), false);
  assert.equal(FPL.isLink('look https://fantasy.premierleague.com/entry/123456/event/15'), true);
  assert.equal(FPL.isLink('https://fantasy.premierleague.com/leagues/41522/standings/c'), true);
  assert.equal(FPL.isLink(FPL.inviteLink(314, [11, 22])), true);
});
test('names typed in capitals are shown as names', () => {
  const same = n => assert.equal(FPL.proper(n), n);
  assert.equal(FPL.proper('MITCHELL SMITH'), 'Mitchell Smith');
  assert.equal(FPL.proper('MITCHELL Smith'), 'Mitchell Smith');
  assert.equal(FPL.proper('  matisse   duffield '), 'Matisse Duffield');
  assert.equal(FPL.proper('RONAN MCDONALD'), 'Ronan McDonald');
  assert.equal(FPL.proper("SHAUN O'BRIEN"), "Shaun O'Brien");
  assert.equal(FPL.proper('ANNA SMITH-JONES'), 'Anna Smith-Jones');
  assert.equal(FPL.proper('ÉMILE ÁLVAREZ'), 'Émile Álvarez');
  assert.equal(FPL.proper('WEI NG'), 'Wei Ng');
  assert.equal(FPL.proper('JJ OKOCHA'), 'JJ Okocha', 'initials stay');
  assert.equal(FPL.proper('JOHN SMITH III'), 'John Smith III');
  for (const n of ['Ronan McDonald', 'Robin van Persie', 'DeAndre Yedlin', 'AJ Styles', 'Zach T', '']) same(n); // already written as names: left alone
});
test('a match: points by player, bonus as it stands, and what happened', () => {
  const line = (id, stats) => ({ id, explain: [{ fixture: 9, stats: stats.map(([identifier, points, value]) => ({ identifier, points, value })) }, { fixture: 10, stats: [{ identifier: 'minutes', points: 2, value: 90 }] }] });
  const boot = { elements: [{ id: 1, team: 1 }, { id: 2, team: 1 }, { id: 3, team: 2 }, { id: 4, team: 3 }] };
  const live = { elements: [line(1, [['minutes', 2, 90], ['goals_scored', 8, 2]]), line(2, [['minutes', 1, 30]]), line(3, [['minutes', 2, 90], ['yellow_cards', -1, 1]]), line(4, [['minutes', 2, 90]])] };
  const stats = [{ identifier: 'goals_scored', h: [{ element: 1, value: 2 }], a: [] }, { identifier: 'yellow_cards', h: [], a: [{ element: 3, value: 1 }] }, { identifier: 'bps', h: [{ element: 1, value: 40 }, { element: 2, value: 5 }], a: [{ element: 3, value: 12 }] }];
  // While the match is played, no bonus yet: the bonus points system moves too much.
  const playing = FPL.match(boot, { id: 9, team_h: 1, team_a: 2, started: true, finished_provisional: false, finished: false, stats }, live);
  assert.equal(playing.provisional, false);
  assert.deepStrictEqual(playing.players.map(p => [p.id, p.points, p.bonus]), [[1, 10, 0], [3, 1, 0], [2, 1, 0]]);
  const players = FPL.livePlayers({ elements: boot.elements }, [{ id: 9, event: 3, team_h: 1, team_a: 2, started: true, finished_provisional: false, finished: false, stats }], { elements: [{ id: 1, stats: { total_points: 10, minutes: 90, bonus: 0 }, explain: [] }] }, 3);
  assert.equal(players[1].points, 10, 'no bonus during the match');
  const over = FPL.livePlayers({ elements: boot.elements }, [{ id: 9, event: 3, team_h: 1, team_a: 2, started: true, finished_provisional: true, finished: false, stats }], { elements: [{ id: 1, stats: { total_points: 10, minutes: 90, bonus: 0 }, explain: [] }] }, 3);
  assert.equal(over[1].points, 13, 'bonus as it stands once the match is over');
  const on = FPL.match(boot, { id: 9, team_h: 1, team_a: 2, started: true, finished_provisional: true, finished: false, stats }, live);
  assert.equal(on.provisional, true);
  assert.deepStrictEqual(on.players.map(p => [p.id, p.points, p.bonus]), [[1, 13, 3], [3, 3, 2], [2, 2, 1]], 'only this match counts, and only its two teams');
  assert.deepStrictEqual(on.events.goals_scored, [{ id: 1, value: 2 }]);
  assert.deepStrictEqual(on.events.yellow_cards, [{ id: 3, value: 1 }]);
  // Once FPL has given bonus out, it is FPL's that counts.
  live.elements[0] = line(1, [['minutes', 2, 90], ['goals_scored', 8, 2], ['bonus', 3, 3]]);
  const done = FPL.match(boot, { id: 9, team_h: 1, team_a: 2, started: true, finished: true, stats }, live);
  assert.equal(done.provisional, false);
  assert.deepStrictEqual(done.players.map(p => [p.id, p.points, p.bonus]), [[1, 13, 3], [3, 1, 0], [2, 1, 0]], 'level on points: the bonus points system decides the order');
});
test('squads overlap: who shares what, and what only one has', () => {
  const o = FPL.overlap({ 1: [10, 11, 12], 2: [11, 12, 13], 3: [12, 14] });
  assert.deepStrictEqual(o.shared[1], { 2: 2, 3: 1 });
  assert.deepStrictEqual(o.shared[3], { 1: 1, 2: 1 });
  assert.deepStrictEqual(o.owners[12], [1, 2, 3]);
  assert.deepStrictEqual(o.only, { 1: [10], 2: [13], 3: [14] });
});
test('head to head counts each week as FPL does, or less transfer costs when the group says so', () => {
  const wk = (event, points, cost = 0) => ({ event, points, event_transfers_cost: cost });
  const hs = { 1: [wk(1, 60), wk(2, 50, 4), wk(3, 40)], 2: [wk(1, 55), wk(2, 46), wk(3, 70), wk(4, 80)] };
  const [d] = FPL.headToHead(hs, 1, true);
  assert.deepStrictEqual([d.id, d.won, d.drawn, d.lost], [2, 1, 1, 1]);
  assert.deepStrictEqual(d.weeks, [{ gw: 1, by: 5 }, { gw: 2, by: 0 }, { gw: 3, by: -30 }], 'a week only one of them played is left out');
  const [f] = FPL.headToHead(hs, 1);
  assert.deepStrictEqual([f.won, f.drawn, f.lost], [2, 0, 1], 'FPL takes hits off the total, not the week');
});

test('fpl: the league table, finished matches and those under way', () => {
  const teams = [{ id: 1, name: 'Ash' }, { id: 2, name: 'Birch' }, { id: 3, name: 'Cedar' }];
  const fx = [
    { id: 1, team_h: 1, team_a: 2, team_h_score: 2, team_a_score: 0, started: true, finished: true, kickoff_time: '2026-08-01T12:00:00Z' },
    { id: 2, team_h: 3, team_a: 1, team_h_score: 1, team_a_score: 1, started: true, finished: true, kickoff_time: '2026-08-08T12:00:00Z' },
    { id: 3, team_h: 2, team_a: 3, team_h_score: 3, team_a_score: 0, started: true, finished: false, finished_provisional: false, kickoff_time: '2026-08-15T12:00:00Z' },
    { id: 4, team_h: 1, team_a: 3, team_h_score: null, team_a_score: null, started: false, finished: false, kickoff_time: '2026-08-22T12:00:00Z' },
  ];
  const now = FPL.table(fx, teams), ash = now.find(r => r.id === 1), birch = now.find(r => r.id === 2);
  assert.deepStrictEqual(now.map(r => r.id), [1, 2, 3]);
  assert.strictEqual(ash.pts, 4); assert.strictEqual(ash.gd, 2); assert.deepStrictEqual(ash.form, ['w', 'd']); assert.strictEqual(ash.cs, 1);
  assert.deepStrictEqual(ash.home, { w: 1, d: 0, l: 0 }); assert.deepStrictEqual(ash.away, { w: 0, d: 1, l: 0 });
  // Birch's live win counts for points but not yet for form.
  assert.strictEqual(birch.pts, 3); assert.strictEqual(birch.live, true); assert.deepStrictEqual(birch.form, ['l']);
  const before = FPL.table(fx, teams, false);
  assert.deepStrictEqual(before.map(r => r.id), [1, 3, 2]);
  assert.strictEqual(before.find(r => r.id === 2).live, false);
});

test('allTime: titles, places, ties, seasons with one player left out', () => {
  const s = n => ({ season_name: n[0], total_points: n[1], rank: n[2] });
  const a = FPL.allTime({
    1: [s(['2023/24', 2400, 50000]), s(['2024/25', 2300, 90000]), s(['2022/23', 2100, 300000])],
    2: [s(['2023/24', 2350, 70000]), s(['2024/25', 2300, 95000])],
    3: [s(['2024/25', 2200, 200000])],
  });
  assert.deepStrictEqual(a.seasons.map(x => x.season), ['2024/25', '2023/24']); // 2022/23 had one of you
  assert.deepStrictEqual(a.seasons[0].rows.map(r => r.place), [1, 1, 3]); // tied on 2300
  assert.deepStrictEqual(a.table.map(m => [m.id, m.titles, m.seasons]), [[1, 2, 2], [2, 1, 2], [3, 0, 1]]);
  assert.deepStrictEqual(a.most, { id: 1, season: '2023/24', points: 2400 });
  assert.deepStrictEqual(a.top, { id: 1, season: '2023/24', rank: 50000 });
  assert.strictEqual(FPL.allTime({ 1: [s(['2024/25', 1, 1])], 2: [] }), null);
});

test('prices: the next change is midnight in the UK, winter and summer', () => {
  assert.equal(FPL.priceTime(Date.parse('2026-12-25T01:00:00Z')), Date.parse('2026-12-26T00:00:00Z'));
  assert.equal(FPL.priceTime(Date.parse('2026-12-25T23:59:59Z')), Date.parse('2026-12-26T00:00:00Z'));
  assert.equal(FPL.priceTime(Date.parse('2026-12-26T00:00:00Z')), Date.parse('2026-12-27T00:00:00Z'));
  assert.equal(FPL.priceTime(Date.parse('2026-08-20T12:00:00Z')), Date.parse('2026-08-20T23:00:00Z'));
  assert.equal(FPL.priceTime(Date.parse('2026-08-20T23:30:00Z')), Date.parse('2026-08-21T23:00:00Z'));
});

test('prices: only what FPL rates very likely tonight counts', () => {
  const now = Date.parse('2026-12-25T21:00:00Z'), e = (likelihood, more = {}) => ({ price_change_projections: [{ offset: 0, likelihood }, { offset: 1, likelihood: 5 }], ...more });
  assert.equal(FPL.priceDue(e(5), now), 1); assert.equal(FPL.priceDue(e(-5), now), -1);
  assert.equal(FPL.priceDue(e(4), now), 0); assert.equal(FPL.priceDue(e(-4), now), 0); assert.equal(FPL.priceDue({}, now), 0);
  assert.equal(FPL.priceDue(e(5, { price_change_calibrating: true }), now), 0);
  // A price held until after tonight's change stays; a hold that ends before it doesn't matter.
  assert.equal(FPL.priceDue(e(5, { price_change_locked_until: '2026-12-29T22:00:06.8Z' }), now), 0);
  assert.equal(FPL.priceDue(e(5, { price_change_locked_until: '2026-12-25T22:00:00Z' }), now), 1);
});
