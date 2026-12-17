// The report on a finished gameweek, worked out from FPL's answers. No page and
// no network in here, so the tests run it as it is.
//
//   build(input)        everything the report says about one gameweek, small enough to keep for good
//   story(rec, name)    the week in one line
//   awards(rec)         who gets which award, each with its reason
//   bestEleven(pool)    the highest-scoring legal eleven from a pool of players
//   check(rec, fc)      how the forecast did against what happened
//   season(histories)   the season so far, from each manager's weeks
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./fpl.js'));
  else root.Report = make(root.FPL);
})(typeof self !== 'undefined' ? self : this, function (FPL) {
  'use strict';
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

  // input: { gw, final, rows: [{ id, picks, m (FPL.managerLive), total }], points: { player id: points },
  //   el: { id: element }, teams: { id: team }, histories: { manager id: weeks }, transfers: { manager id: [..] },
  //   dream: [player ids] (FPL's own team of the week) }
  function build({ gw, final, rows, points, el, teams, histories = {}, transfers = {}, dream = [] }) {
    const P = id => points[id] || 0, used = new Set(dream);
    const managers = rows.map(({ id, picks, m, total }) => {
      const lineup = m.lineup.map(l => ({ id: l.id, type: l.type, raw: P(l.id), mult: l.mult, bench: l.bench, role: l.role, in: l.in, out: l.out }));
      for (const l of lineup) used.add(l.id);
      const on = lineup.filter(l => !l.bench);
      // Who wore the armband in the end (the vice if the captain never played), and who should have.
      const worn = on.find(l => l.mult > 1) || lineup.find(l => l.role === 'C') || null;
      const best = on.slice().sort((a, b) => b.raw - a.raw)[0] || null;
      const weeks = histories[id] || [], at = weeks.findIndex(w => w.event === gw), now = weeks[at], was = at > 0 ? weeks[at - 1] : null;
      const eh = picks.entry_history || {};
      const moves = FPL.netMoves((transfers[id] || []).filter(t => t.event === gw)).map(t => { used.add(t.in); used.add(t.out); return { in: t.in, out: t.out, got: P(t.in), gave: P(t.out), gain: P(t.in) - P(t.out) }; });
      // What a chip brought in: the bench for a Bench Boost, the third helping for a Triple Captain.
      const worth = m.chip === 'bboost' ? sum(lineup.slice(11), l => l.raw) : m.chip === '3xc' && worn ? worn.raw : null;
      return {
        id, gross: m.points, hits: m.hits, net: m.net, total, before: total - m.net, chip: m.chip, worth,
        captain: worn ? { id: worn.id, raw: worn.raw, pts: worn.raw * Math.max(worn.mult, 1) } : null,
        best: best ? { id: best.id, raw: best.raw } : null,
        lineup, bench: sum(lineup.filter(l => l.bench), l => l.raw), moves,
        rank: (now && now.overall_rank) || eh.overall_rank || null, rankWas: was ? was.overall_rank : null,
      };
    });
    const now = FPL.places(managers.map(m => [m.id, m.total])), then = FPL.places(managers.map(m => [m.id, m.before]));
    for (const m of managers) { m.place = now[m.id]; m.was = then[m.id]; }
    managers.sort((a, b) => b.net - a.net || b.total - a.total);
    const players = {};
    for (const id of used) { const e = el[id]; if (e) players[id] = { n: e.web_name, t: (teams[e.team] || {}).short_name || '', y: e.element_type, p: P(id) }; }
    return { gw, final: !!final, managers, players, dream: dream.filter(id => players[id]) };
  }

  // The highest-scoring eleven a formation allows. pool: [{ id, type, points }].
  function bestEleven(pool) {
    const by = t => pool.filter(p => p.type === t).sort((a, b) => b.points - a.points), F = FPL.RULES.formation;
    const picked = [], rest = [];
    for (const t of [1, 2, 3, 4]) { const list = by(t); picked.push(...list.slice(0, F[t][0])); rest.push(...list.slice(F[t][0], F[t][1])); }
    rest.sort((a, b) => b.points - a.points);
    for (const p of rest) { if (picked.length >= 11) break; picked.push(p); }
    return picked.sort((a, b) => a.type - b.type || b.points - a.points);
  }
  // The best eleven from everything the group owns.
  function groupEleven(rec) {
    const ids = new Set(rec.managers.flatMap(m => m.lineup.map(l => l.id)));
    return bestEleven([...ids].filter(id => rec.players[id]).map(id => ({ id, type: rec.players[id].y, points: rec.players[id].p })));
  }

  // The players only one manager started, with what they counted for.
  function alone(rec) {
    const owners = {};
    for (const m of rec.managers) for (const l of m.lineup) if (!l.bench) (owners[l.id] ||= []).push(m.id);
    return rec.managers.map(m => {
      const mine = m.lineup.filter(l => !l.bench && owners[l.id].length === 1).sort((a, b) => b.raw * b.mult - a.raw * a.mult)[0];
      return mine ? { id: m.id, player: mine.id, pts: mine.raw * Math.max(mine.mult, 1) } : null;
    }).filter(Boolean).sort((a, b) => b.pts - a.pts);
  }

  // name(manager id) and the players' names come from the record, so this reads the same years later.
  function story(rec, name) {
    const [w, s] = rec.managers, pl = id => (rec.players[id] || { n: 'a player' }).n;
    if (!w) return '';
    if (!s) return `${name(w.id)} scores ${w.net}.`;
    const gap = w.net - s.net, solo = alone(rec).find(x => x.id === w.id);
    if (gap === 0) return `${name(w.id)} and ${name(s.id)} share the week on ${w.net}.`;
    if (gap <= 3) return `${name(w.id)} edges ${name(s.id)} by ${gap}.`;
    if (w.captain && w.captain.pts >= gap && w.captain.pts >= 0.25 * w.gross && (!s.captain || s.captain.id !== w.captain.id)) return `${pl(w.captain.id)}’s armband decides it: ${w.captain.pts} of ${name(w.id)}’s ${w.gross}.`;
    if (solo && solo.pts >= 12) return `${pl(solo.player)} was ${name(w.id)}’s alone, and worth ${solo.pts}.`;
    return `${gap} clear of ${name(s.id)}.`;
  }

  // [{ key, title, id (manager), detail: [words...] }]; an award with nobody deserving it is left out.
  function awards(rec) {
    const ms = rec.managers, out = [], pl = id => (rec.players[id] || { n: '' }).n;
    if (ms.length < 2) return out;
    const top = (f, min = -Infinity) => { const best = ms.slice().sort((a, b) => f(b) - f(a))[0]; return f(best) > min ? best : null; };
    const avg = sum(ms, m => m.net) / ms.length;
    out.push({ key: 'week', title: 'Manager of the Week', id: ms[0].id, detail: `${ms[0].net} points` });
    const fail = top(m => m.captain && m.best ? m.best.raw - m.captain.raw : -1, 0);
    if (fail) out.push({ key: 'captain', title: 'Captain Fail', id: fail.id, detail: `${pl(fail.captain.id)} ${fail.captain.raw}, had ${pl(fail.best.id)} on ${fail.best.raw}` });
    const bench = top(m => m.bench, 0);
    if (bench) out.push({ key: 'bench', title: 'Bench of Shame', id: bench.id, detail: `${bench.bench} points left out` });
    const hit = top(m => m.hits, 0);
    if (hit) out.push({ key: 'hits', title: 'Hit Merchant', id: hit.id, detail: `${hit.hits} points spent` });
    const flop = ms.filter(m => (m.chip === 'wildcard' || m.chip === 'freehit') && m.net < avg).sort((a, b) => a.net - b.net)[0];
    if (flop) out.push({ key: 'flop', title: flop.chip === 'wildcard' ? 'Wildcard Flop' : 'Free Hit Flop', id: flop.id, detail: `${flop.net} against an average of ${Math.round(avg)}` });
    const diff = alone(rec)[0];
    if (diff && diff.pts > 0) out.push({ key: 'diff', title: 'Differential King', id: diff.id, detail: `${pl(diff.player)}, ${diff.pts} points nobody else had` });
    const climb = top(m => m.was - m.place, 0), rise = top(m => m.rank && m.rankWas ? m.rankWas - m.rank : 0, 0);
    if (climb) out.push({ key: 'climb', title: 'Biggest Climber', id: climb.id, detail: `${FPL.ordinal(climb.was)} to ${FPL.ordinal(climb.place)}` });
    else if (rise) out.push({ key: 'climb', title: 'Biggest Climber', id: rise.id, detail: `up ${FPL.short(rise.rankWas - rise.rank)} places overall` });
    return out;
  }

  // The forecast against what happened. fc: a forecast result (predict.js). Answers null when there is none.
  function check(rec, fc) {
    if (!fc || !fc.managers) return null;
    const rows = rec.managers.map(m => { const f = fc.managers.find(x => x.id === m.id); return f ? { id: m.id, low: f.low, high: f.high, mean: f.mean, actual: m.net, inside: m.net >= f.low && m.net <= f.high } : null; }).filter(Boolean);
    if (!rows.length) return null;
    const off = (fc.players || []).filter(p => rec.players[p.id]).map(p => ({ id: p.id, expected: p.mean, actual: rec.players[p.id].p, by: Math.round((rec.players[p.id].p - p.mean) * 10) / 10 }));
    return { rows, inside: rows.filter(r => r.inside).length,
      hauls: off.filter(p => p.by > 0).sort((a, b) => b.by - a.by).slice(0, 3), blanks: off.filter(p => p.by < 0).sort((a, b) => a.by - b.by).slice(0, 3) };
  }

  // The season so far. histories: { manager id: weeks }. upTo: the last gameweek to count.
  function season(histories, upTo = 99) {
    const all = Object.entries(histories).map(([id, weeks]) => ({ id: Number(id), weeks: (weeks || []).filter(w => w.event <= upTo) })).filter(x => x.weeks.length);
    if (!all.length) return null;
    const every = all.flatMap(x => x.weeks.map(w => ({ id: x.id, gw: w.event, points: w.points })));
    const spread = x => { const mean = sum(x.weeks, w => w.points) / x.weeks.length; return Math.sqrt(sum(x.weeks, w => (w.points - mean) ** 2) / x.weeks.length); };
    const most = f => all.map(x => ({ id: x.id, value: f(x) })).sort((a, b) => b.value - a.value)[0];
    const three = f => all.map(x => ({ id: x.id, value: f(x) })).filter(x => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 3);
    const steady = all.filter(x => x.weeks.length >= 3).map(x => ({ id: x.id, value: Math.round(spread(x) * 10) / 10 })).sort((a, b) => a.value - b.value)[0] || null;
    return {
      best: every.slice().sort((a, b) => b.points - a.points)[0], worst: every.slice().sort((a, b) => a.points - b.points)[0], steady,
      hits: most(x => sum(x.weeks, w => w.event_transfers_cost || 0)), bench: most(x => sum(x.weeks, w => w.points_on_bench || 0)),
      // The top three for each, leaving out anyone on nothing.
      leaders: {
        hits: three(x => sum(x.weeks, w => w.event_transfers_cost || 0)), bench: three(x => sum(x.weeks, w => w.points_on_bench || 0)),
      },
    };
  }

  // Hindsight: what each manager left behind in the gameweek. Answers [{ id,
  //   captain: what the armband would have added on their best starter,
  //   bench: what their best eleven from the fifteen would have scored over the eleven that counted,
  //   transfers: points lost by moves that scored less than who they replaced, and what extra moves cost,
  //   total }], most left behind first.
  function hindsight(rec) {
    return rec.managers.map(m => {
      const on = m.lineup.filter(l => !l.bench), band = Math.max(2, ...m.lineup.map(l => l.mult || 0));
      const captain = m.captain && m.best ? Math.max(0, m.best.raw - m.captain.raw) * (band - 1) : 0;
      const best = bestEleven(m.lineup.map(l => ({ id: l.id, type: l.type, points: l.raw })));
      const bench = m.chip === 'bboost' ? 0 : Math.max(0, sum(best, p => p.points) - sum(on, l => l.raw));
      const transfers = sum(m.moves, t => Math.max(0, -t.gain)) + (m.hits || 0);
      return { id: m.id, captain, bench, transfers, total: captain + bench + transfers };
    }).sort((a, b) => b.total - a.total);
  }

  // Who has worn the armband most, from the reports kept so far. recs: report records.
  function armbands(recs) {
    const n = {}, names = {};
    for (const r of recs) for (const m of r.managers) if (m.captain) { n[m.captain.id] = (n[m.captain.id] || 0) + 1; names[m.captain.id] = (r.players[m.captain.id] || {}).n; }
    const all = Object.entries(n).sort((a, b) => b[1] - a[1]).map(([id, times]) => ({ id: Number(id), name: names[id], times }));
    return all.length ? { ...all[0], list: all.slice(0, 3) } : null;
  }

  return { build, bestEleven, groupEleven, alone, story, awards, check, season, armbands, hindsight };
});
