// The football sums, with no page and no network in them, so the tests can run
// them as they are. Everything here reads the answers of the public Fantasy
// Premier League API exactly as that API gives them.
//
//   bootstrap   /api/bootstrap-static/        players, teams, gameweeks
//   fixtures    /api/fixtures/                every match of the season
//   live        /api/event/{gw}/live/         each player's points this gameweek
//   picks       /api/entry/{id}/event/{gw}/picks/   one manager's fifteen
//   history     /api/entry/{id}/history/      one manager's season so far
//   transfers   /api/entry/{id}/transfers/    every transfer a manager has made
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.FPL = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Scoring, kept in one place so a rule change is one edit. Phase 1 only needs
  // the bonus rule and the cost of an extra transfer; the rest is for predictions.
  const RULES = {
    hit: 4,
    maxFreeTransfers: 5,
    sellOnFee: 0.5,
    appearance: { under60: 1, from60: 2 },
    goal: { 1: 6, 2: 6, 3: 5, 4: 4 },
    assist: 3,
    cleanSheet: { 1: 4, 2: 4, 3: 1, 4: 0 },
    savesPerPoint: 3, penaltySave: 5, penaltyMiss: -2,
    concededPerPoint: 2, yellow: -1, red: -3, ownGoal: -2,
    // Defensive contribution: two points for enough clearances, blocks, interceptions and tackles
    // (defenders), or those plus recoveries (midfielders and forwards).
    defensive: { points: 2, need: { 1: 0, 2: 10, 3: 12, 4: 12 } },
    formation: { 1: [1, 1], 2: [3, 5], 3: [2, 5], 4: [1, 3] },
  };

  const byId = list => { const out = {}; for (const x of list || []) out[x.id] = x; return out; };

  // ---- Gameweeks -----------------------------------------------------------

  // Where the season is: the gameweek being played (or last played), the next
  // one, and a single word for what is going on.
  //   upcoming     nothing on; the next deadline is ahead
  //   locked       the deadline has passed and no match has kicked off yet
  //   live         a match of the gameweek is on, or more are still to come
  //   provisional  every match is over, bonus points not yet confirmed
  //   final        confirmed by FPL
  function season(bootstrap, fixtures, now) {
    const events = bootstrap.events || [];
    const current = events.find(e => e.is_current) || null;
    const next = events.find(e => e.is_next) || null;
    let status = 'upcoming';
    if (current) {
      const games = (fixtures || []).filter(f => f.event === current.id);
      const started = games.some(f => f.started);
      const allOver = games.length > 0 && games.every(f => f.finished_provisional || f.finished);
      if (current.finished && current.data_checked) status = 'final';
      else if (allOver) status = 'provisional';
      else if (started) status = 'live';
      else status = 'locked';
    }
    // Once a gameweek is final the page looks ahead to the next deadline.
    const showing = current && status !== 'final' ? current : (next || current);
    return { current, next, status: showing === next && next ? 'upcoming' : status, showing, deadline: next ? Date.parse(next.deadline_time) : null, now };
  }

  // "3d 11h", "11h 42m", "42m 07s": the two largest parts of the time left.
  function countdown(ms) {
    if (ms == null || ms <= 0) return [];
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    if (d > 0) return [[d, 'd'], [h, 'h']];
    if (h > 0) return [[h, 'h'], [m, 'm']];
    return [[m, 'm'], [s % 60, 's']];
  }

  // ---- Fixtures ------------------------------------------------------------

  // Each team's matches by gameweek: { teamId: { gw: [{ opp, home, fdr, kickoff, id }] } }.
  // A gameweek with no entry is a blank; one with two is a double.
  function fixtureGrid(fixtures) {
    const grid = {};
    const put = (team, gw, row) => (((grid[team] ||= {})[gw] ||= []).push(row));
    for (const f of fixtures || []) {
      if (!f.event) continue; // postponed, no new date yet
      put(f.team_h, f.event, { opp: f.team_a, home: true, fdr: f.team_h_difficulty, kickoff: f.kickoff_time, id: f.id });
      put(f.team_a, f.event, { opp: f.team_h, home: false, fdr: f.team_a_difficulty, kickoff: f.kickoff_time, id: f.id });
    }
    return grid;
  }

  // ---- Live points ---------------------------------------------------------

  // Bonus from the bonus points system for one match: 3, 2, 1 to the top three,
  // with FPL's rules for ties. rows: [{ element, bps }]. Answers { element: bonus }.
  function bonusFromBps(rows) {
    const sorted = rows.filter(r => r.bps != null).sort((a, b) => b.bps - a.bps);
    const out = {};
    let place = 0; // how many players already placed
    for (let i = 0; i < sorted.length && place < 3;) {
      let j = i;
      while (j < sorted.length && sorted[j].bps === sorted[i].bps) j++;
      const bonus = 3 - place;
      for (let k = i; k < j; k++) out[sorted[k].element] = bonus;
      place += j - i;
      i = j;
    }
    return out;
  }

  // Every player's gameweek as it stands. Answers { id: {
  //   points, minutes, bonus, provisional (bonus not yet confirmed, already in points),
  //   state: 'todo' | 'on' | 'done' | 'blank' } }.
  function livePlayers(bootstrap, fixtures, live, gw) {
    const games = (fixtures || []).filter(f => f.event === gw);
    const teamGames = {};
    for (const f of games) for (const t of [f.team_h, f.team_a]) (teamGames[t] ||= []).push(f);
    const liveById = byId(live && live.elements);

    // Matches over, where FPL has not handed out bonus yet. A match still being played gets
    // none: the bonus points system moves too much until the final whistle.
    const provisional = {};
    for (const f of games) {
      if (!f.finished_provisional || f.finished) continue;
      const bps = (f.stats || []).find(s => s.identifier === 'bps');
      if (!bps) continue;
      const rows = [...bps.a, ...bps.h].map(r => ({ element: r.element, bps: r.value }));
      const confirmed = rows.some(r => {
        const l = liveById[r.element];
        return l && (l.explain || []).some(x => x.fixture === f.id && x.stats.some(s => s.identifier === 'bonus' && s.points));
      });
      if (confirmed) continue;
      const awarded = bonusFromBps(rows);
      for (const id in awarded) provisional[id] = (provisional[id] || 0) + awarded[id];
    }

    const out = {};
    for (const el of bootstrap.elements || []) {
      const mine = teamGames[el.team] || [];
      const l = liveById[el.id];
      const stats = (l && l.stats) || {};
      const extra = provisional[el.id] || 0;
      let state = 'blank';
      if (mine.length) {
        if (mine.every(f => f.finished_provisional || f.finished)) state = 'done';
        else if (mine.some(f => f.started && !(f.finished_provisional || f.finished))) state = 'on';
        else state = 'todo';
      }
      out[el.id] = { points: (stats.total_points || 0) + extra, minutes: stats.minutes || 0, bonus: (stats.bonus || 0) + extra, provisional: extra, bps: stats.bps || 0, state };
    }
    return out;
  }

  // One manager's gameweek with the automatic substitutions it would get if it
  // ended now. picks: the picks answer. players: livePlayers(). types: { id: 1-4 }.
  // Answers { points (before hits), hits, net, lineup: [{ id, mult, role: 'C'|'V'|'', bench, in, out }],
  //   played, left, bench (points left on the bench), chip }.
  function managerLive(picks, players, types) {
    const chip = picks.active_chip || null;
    const rows = picks.picks.slice().sort((a, b) => a.position - b.position)
      .map(p => ({ id: p.element, type: p.element_type || types[p.element], captain: p.is_captain, vice: p.is_vice_captain, start: chip === 'bboost' ? true : p.position <= 11, mult: p.multiplier, in: false, out: false }));
    const P = id => players[id] || { points: 0, minutes: 0, state: 'blank' };
    const missed = r => P(r.id).minutes === 0 && (P(r.id).state === 'done' || P(r.id).state === 'blank');
    const canPlay = r => P(r.id).minutes > 0 || P(r.id).state === 'todo' || P(r.id).state === 'on';
    const settled = (picks.automatic_subs || []).length > 0;

    if (!settled && chip !== 'bboost') {
      const count = () => { const c = { 1: 0, 2: 0, 3: 0, 4: 0 }; for (const r of rows) if (r.start) c[r.type]++; return c; };
      const bench = rows.filter(r => !r.start);
      for (const r of rows.filter(r => r.start)) {
        if (!missed(r)) continue;
        for (const b of bench) {
          if (b.start || b.used || !canPlay(b)) continue;
          if ((r.type === 1) !== (b.type === 1)) continue; // a keeper only for a keeper
          const c = count(); c[r.type]--; c[b.type]++;
          const ok = [1, 2, 3, 4].every(t => c[t] >= RULES.formation[t][0] && c[t] <= RULES.formation[t][1]);
          if (!ok) continue;
          r.start = false; r.out = true; b.start = true; b.in = true; b.used = true;
          break;
        }
      }
    }

    // The armband: the captain's multiplier passes to the vice if the captain never played.
    const cap = rows.find(r => r.captain), vice = rows.find(r => r.vice);
    const factor = chip === '3xc' ? 3 : 2;
    for (const r of rows) r.mult = r.start ? 1 : 0;
    if (cap && cap.start && !missed(cap)) cap.mult = factor;
    else if (vice && vice.start && !missed(vice)) vice.mult = factor;

    let points = 0, played = 0, left = 0, bench = 0;
    for (const r of rows) {
      const p = P(r.id);
      if (r.start) {
        points += p.points * r.mult;
        if (p.state === 'done' || p.state === 'blank') played++; else if (p.state === 'on') { played++; } else left++;
      } else bench += p.points;
    }
    const hits = (picks.entry_history && picks.entry_history.event_transfers_cost) || 0;
    return {
      points, hits, net: points - hits, chip, bench, played, left,
      on: rows.filter(r => r.start && P(r.id).state === 'on').length,
      lineup: rows.map(r => ({ id: r.id, type: r.type, mult: r.mult, role: r.captain ? 'C' : r.vice ? 'V' : '', bench: !r.start, in: r.in, out: r.out })),
    };
  }

  // A manager's season total as it stands right now: the total before this
  // gameweek plus the live score.
  function liveTotal(picks, liveNet) {
    const h = picks.entry_history || {};
    const before = (h.total_points || 0) - (h.points || 0) + (h.event_transfers_cost || 0);
    return before + liveNet;
  }

  // ---- A manager's squad ---------------------------------------------------

  // Free transfers in hand for the coming gameweek, worked out from the season
  // so far (FPL does not publish it). One is added each week up to five; a
  // wildcard or free hit week neither spends nor adds.
  function freeTransfers(history) {
    const weeks = (history.current || []).slice().sort((a, b) => a.event - b.event);
    if (!weeks.length) return null;
    const chipAt = {};
    for (const c of history.chips || []) chipAt[c.event] = c.name;
    let ft = 0;
    weeks.forEach((w, i) => {
      if (i === 0) { ft = 1; return; } // the first week played costs nothing and leaves one
      if (chipAt[w.event] === 'wildcard' || chipAt[w.event] === 'freehit') return;
      ft = Math.min(RULES.maxFreeTransfers, Math.max(0, ft - (w.event_transfers || 0)) + 1);
    });
    return ft;
  }

  // What each player in a squad would sell for, in tenths of a million. FPL
  // keeps half of any rise, rounded down. Answers { id: { paid, now, sell } }.
  function sellingPrices(squadIds, elements, transfers, history) {
    const els = byId(elements);
    const freeHit = new Set((history && history.chips || []).filter(c => c.name === 'freehit').map(c => c.event));
    const paid = {};
    for (const t of (transfers || []).slice().sort((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
      if (freeHit.has(t.event)) continue; // a free hit squad is handed back
      paid[t.element_in] = t.element_in_cost;
    }
    const out = {};
    for (const id of squadIds) {
      const el = els[id];
      if (!el) continue;
      const now = el.now_cost;
      const cost = paid[id] != null ? paid[id] : now - (el.cost_change_start || 0);
      out[id] = { paid: cost, now, sell: now > cost ? cost + Math.floor((now - cost) * RULES.sellOnFee) : now };
    }
    return out;
  }

  // Prices change once a night, at midnight in the UK. The next time after now (ms).
  const LONDON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: 'numeric', hourCycle: 'h23' });
  function priceTime(now) {
    let t = Math.floor(now / 3600e3) * 3600e3;
    do t += 3600e3; while (Number(LONDON.format(t)) !== 0);
    return t;
  }
  // The changes FPL itself rates "very likely" for that night (likelihood 5 either way, for the first of its
  // projections): 1 for a rise, -1 for a fall, 0 for anybody less sure, or whose price is held for now.
  function priceDue(e, now) {
    const p = (e.price_change_projections || []).find(x => x.offset === 0), way = p ? Number(p.likelihood) : 0;
    if (Math.abs(way) < 5 || e.removed || e.price_change_calibrating || Date.parse(e.price_change_locked_until || 0) > priceTime(now)) return 0;
    return way > 0 ? 1 : -1;
  }

  // Chips, in the order the page shows them, each with the gameweek it was used.
  // The season has two sets: one to use by the first stop gameweek, one after.
  function chips(bootstrap, history, gw) {
    const used = history.chips || [];
    const names = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
    const half = (bootstrap.chips || []).filter(c => names[c.name] && gw >= Math.min(c.start_event, gw) && gw <= c.stop_event);
    const pick = name => half.filter(c => c.name === name).sort((a, b) => a.stop_event - b.stop_event)[0];
    return Object.keys(names).map(name => {
      const c = pick(name);
      if (!c) return { name, label: names[name], used: null, until: null };
      const hit = used.find(u => u.name === name && u.event >= c.start_event && u.event <= c.stop_event);
      return { name, label: names[name], used: hit ? hit.event : null, until: c.stop_event };
    });
  }


  // ---- Team strength ---------------------------------------------------------

  // A rating for each team from this season's results (Elo): everyone starts
  // level, a win moves points from the loser to the winner, more for a big win
  // or an upset, and playing at home is worth HOME points. Answers { teamId: rating }.
  const HOME = 60;
  function ratings(fixtures, teamIds) {
    const r = {};
    for (const id of teamIds) r[id] = 1500;
    const played = (fixtures || []).filter(f => f.finished && f.team_h_score != null).sort((a, b) => Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time));
    for (const f of played) {
      const expect = 1 / (1 + Math.pow(10, (r[f.team_a] - r[f.team_h] - HOME) / 400));
      const gd = f.team_h_score - f.team_a_score, score = gd > 0 ? 1 : gd < 0 ? 0 : 0.5;
      const move = 28 * Math.log(Math.abs(gd) + 1.7) * (score - expect);
      r[f.team_h] += move; r[f.team_a] -= move;
    }
    return r;
  }
  // How hard a match is, 1 (easy) to 5 (hard), from the opponent's rating and where it is played.
  function ratedDifficulty(r, opp, home) {
    const all = Object.values(r), avg = all.reduce((a, b) => a + b, 0) / (all.length || 1);
    const d = (r[opp] || avg) + (home ? -HOME / 2 : HOME / 2) - avg;
    return d > 110 ? 5 : d > 35 ? 4 : d > -35 ? 3 : d > -110 ? 2 : 1;
  }

  // ---- The season looked back on ---------------------------------------------

  // FPL's moves for one manager, netted within each gameweek: A for B then C
  // for A is one move, C for B; B sold and bought back again is no move.
  // Answers, oldest first: [{ gw, in, out }].
  function netMoves(moves) {
    const byGw = {};
    for (const t of (moves || []).slice().sort((a, b) => a.event - b.event || Date.parse(a.time) - Date.parse(b.time))) (byGw[t.event] ||= []).push(t);
    const net = [];
    for (const gw of Object.keys(byGw).map(Number).sort((a, b) => a - b)) {
      const forWhom = new Map(); // the player bought -> the player given up for him
      for (const t of byGw[gw]) {
        const gave = forWhom.has(t.element_out) ? forWhom.get(t.element_out) : t.element_out;
        forWhom.delete(t.element_out);
        if (gave !== t.element_in) forWhom.set(t.element_in, gave);
      }
      // Sold and bought back in the same week: join the two moves either side of him.
      for (const [i, o] of [...forWhom]) if (forWhom.has(o) && forWhom.has(i)) { const far = forWhom.get(o); forWhom.delete(o); if (far === i) forWhom.delete(i); else forWhom.set(i, far); }
      for (const [i, o] of forWhom) net.push({ gw, in: i, out: o });
    }
    return net;
  }

  // What each transfer brought: the points the player bought scored while he
  // was kept, against what the player sold scored over the same gameweeks.
  // moves: FPL's list for one manager. freeHits: the gameweeks a Free Hit was
  // played (those moves last one week, and the squad goes back after).
  // points(id, gw): that player's points that gameweek. upto: the last
  // gameweek with points. Moves made in one gameweek are netted first, so A
  // for B then C for A is C for B.
  // Answers, oldest first: [{ gw, in, out, weeks, got, gave, gain }]; weeks is
  // 0 for a move that has not had a gameweek yet.
  function transferGains(moves, freeHits, points, upto) {
    const net = netMoves(moves);
    const hit = gw => freeHits.includes(gw);
    return net.map(m => {
      const sold = hit(m.gw) ? null : net.find(x => x.gw > m.gw && x.out === m.in && !hit(x.gw));
      const to = hit(m.gw) ? m.gw : Math.min(upto, sold ? sold.gw - 1 : upto);
      let weeks = 0, got = 0, gave = 0;
      for (let g = m.gw; g <= to; g++) {
        if (g !== m.gw && hit(g)) continue; // a Free Hit week: he was not in the squad
        weeks++; got += points(m.in, g); gave += points(m.out, g);
      }
      return { gw: m.gw, in: m.in, out: m.out, weeks, got, gave, gain: got - gave };
    });
  }

  // What a chip brought in the gameweek it was played. m: managerLive() for
  // that week. players: livePlayers(). old: managerLive() of the squad from the
  // week before, played this week (a Free Hit is measured against it).
  // Answers points, or null where a chip has no figure of its own (a Wildcard).
  function chipWorth(name, m, players, old) {
    const pts = id => (players[id] || { points: 0 }).points;
    if (name === 'bboost') return m.lineup.slice(11).reduce((a, l) => a + pts(l.id), 0);
    if (name === '3xc') { const c = m.lineup.find(l => l.mult === 3); return c ? pts(c.id) : 0; }
    if (name === 'freehit') return old ? m.points - old.points : null;
    return null;
  }

  // House rules: what a group's own penalties and bonuses add up to for each
  // manager. ledger: [{ id, who, points, why, on (a date, "2026-12-16") }].
  // before: count only the entries dated before that moment.
  function adjustments(ledger, before) {
    const out = {};
    for (const x of ledger || []) if (before == null || Date.parse(x.on) < before) out[x.who] = (out[x.who] || 0) + Number(x.points || 0);
    return out;
  }

  // Every-gameweek house rules: the week's top score gets rules.win, the lowest loses rules.low
  // (a tie gives it to each of them). Weeks count from `from` to `upTo`, and only those all of
  // them played. Week scores are FPL's, less hits when the group takes them off the week.
  // histories: { manager id: weeks }. Answers { manager id: points }.
  function weekly(histories, rules, from = 1, upTo = 99) {
    const out = {}, win = (rules && rules.win) || 0, low = (rules && rules.low) || 0, ids = Object.keys(histories).map(Number);
    if ((!win && !low) || ids.length < 2) return out;
    const score = w => w.points - (rules.hitsWeek ? w.event_transfers_cost || 0 : 0);
    const by = ids.map(id => Object.fromEntries((histories[id] || []).map(w => [w.event, score(w)])));
    for (let g = from; g <= Math.min(upTo, 38); g++) {
      const s = by.map(m => m[g]);
      if (s.some(v => v == null)) continue;
      const hi = Math.max(...s), lo = Math.min(...s);
      if (hi === lo) continue;
      ids.forEach((id, i) => {
        if (win && s[i] === hi) out[id] = (out[id] || 0) + win;
        if (low && s[i] === lo) out[id] = (out[id] || 0) - low;
      });
    }
    return out;
  }

  // ---- Small helpers the page shares ---------------------------------------

  // 412345 -> "412k", 1234567 -> "1.2m", 987 -> "987".
  function short(n) {
    if (n == null) return '';
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'm';
    if (n >= 1e4) return Math.round(n / 1e3) + 'k';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(n);
  }
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const money = tenths => '£' + (tenths / 10).toFixed(1);

  // An entry id from whatever was typed: a bare number or a link to a team page.
  function entryId(text) {
    const t = String(text || '').trim();
    if (/^\d{1,9}$/.test(t)) return Number(t);
    const m = t.match(/entry\/(\d{1,9})/);
    return m ? Number(m[1]) : null;
  }

  // One match as FPL scored it, from the gameweek's live feed. Answers {
  //   players: everyone FPL has a line for in this match, most points first:
  //     { id, team, points, minutes, bps, bonus, parts: { goals_scored: { points, value }, ... } },
  //   provisional: bonus is worked out from the bonus points system, not yet confirmed (it is in points),
  //   events: { goals_scored: [{ id, value }], assists, own_goals, penalties_saved, penalties_missed, yellow_cards, red_cards, saves } }.
  const EVENTS = ['goals_scored', 'assists', 'own_goals', 'penalties_saved', 'penalties_missed', 'yellow_cards', 'red_cards', 'saves'];
  function match(bootstrap, f, live) {
    const stat = key => { const s = (f.stats || []).find(x => x.identifier === key); return s ? [...s.h, ...s.a] : []; };
    const bps = {};
    for (const r of stat('bps')) bps[r.element] = r.value;
    const teamOf = {};
    for (const el of bootstrap.elements || []) teamOf[el.id] = el.team;
    const players = [];
    for (const l of (live && live.elements) || []) {
      const x = (l.explain || []).find(e => e.fixture === f.id);
      if (!x || (teamOf[l.id] !== f.team_h && teamOf[l.id] !== f.team_a)) continue;
      const parts = {};
      let points = 0;
      for (const s of x.stats) { parts[s.identifier] = { points: s.points, value: s.value }; points += s.points; }
      players.push({ id: l.id, team: teamOf[l.id], points, minutes: parts.minutes ? parts.minutes.value : 0, bps: bps[l.id] || 0, bonus: parts.bonus ? parts.bonus.points : 0, parts });
    }
    let provisional = false;
    if (f.finished_provisional && !f.finished && !players.some(p => p.bonus) && stat('bps').length) {
      const awarded = bonusFromBps(stat('bps').map(r => ({ element: r.element, bps: r.value })));
      for (const p of players) if (awarded[p.id]) { p.bonus = awarded[p.id]; p.points += awarded[p.id]; }
      provisional = true;
    }
    players.sort((a, b) => b.points - a.points || b.bps - a.bps);
    const events = {};
    for (const key of EVENTS) events[key] = stat(key).filter(r => r.value > 0).map(r => ({ id: r.element, value: r.value })).sort((a, b) => b.value - a.value);
    return { players, provisional, events };
  }

  // How a group's squads overlap. squads: { manager id: [player ids] }. Answers {
  //   owners: { player id: [manager ids] }, shared: { a: { b: players both have } },
  //   only: { manager id: [players nobody else has] } }.
  function overlap(squads) {
    const ids = Object.keys(squads).map(Number), owners = {}, shared = {}, only = {};
    for (const id of ids) for (const p of new Set(squads[id])) (owners[p] ||= []).push(id);
    for (const a of ids) { const has = new Set(squads[a]); shared[a] = {}; for (const b of ids) if (a !== b) shared[a][b] = [...new Set(squads[b])].filter(p => has.has(p)).length; }
    for (const id of ids) only[id] = [...new Set(squads[id])].filter(p => owners[p].length === 1);
    return { owners, shared, only };
  }

  // One manager against each of the others, gameweek by gameweek, on each week's score: FPL's
  // points, or with hits taken off when the group counts them (hitsWeek). histories: { manager id: weeks }. Answers
  // [{ id, won, drawn, lost, weeks: [{ gw, by (your margin: above nothing is a win) }] }].
  function headToHead(histories, me, hitsWeek = false) {
    const net = w => w.points - (hitsWeek ? w.event_transfers_cost || 0 : 0), mine = {};
    for (const w of histories[me] || []) mine[w.event] = net(w);
    return Object.keys(histories).map(Number).filter(id => id !== me).map(id => {
      const weeks = (histories[id] || []).filter(w => mine[w.event] != null).map(w => ({ gw: w.event, by: mine[w.event] - net(w) }));
      return { id, won: weeks.filter(w => w.by > 0).length, drawn: weeks.filter(w => w.by === 0).length, lost: weeks.filter(w => w.by < 0).length, weeks };
    });
  }

  // An FPL league link: "fantasy.premierleague.com/leagues/314/standings/c".
  function leagueId(text) {
    const m = String(text || '').match(/leagues\/(\d{1,9})\/standings/);
    return m ? Number(m[1]) : null;
  }
  // Whether a piece of text holds a link Sidekick can start from (a bare number does not count).
  const isLink = text => !!(inviteFrom(text) || leagueId(text) || /entry\/\d{1,9}/.test(String(text || '')));

  // A manager's name as people write names. FPL shows whatever was typed at sign-up,
  // so some arrive in capitals ("MITCHELL") or all lower case. Only those words are
  // changed; a name already in mixed case is left exactly as it is.
  // Kept: Mc (McDonald), O' and D' (O'Brien), each half of a double-barrelled name,
  // initials (JJ, AJ) and numerals (III). A nickname in Settings overrides all of it.
  function proper(name) {
    const text = String(name || '').trim().replace(/\s+/g, ' ');
    const letters = text.replace(/[^\p{L}]/gu, '');
    if (!letters) return text;
    const allUp = letters === letters.toLocaleUpperCase() && letters !== letters.toLocaleLowerCase(), allLow = letters === letters.toLocaleLowerCase() && letters !== letters.toLocaleUpperCase();
    const cap = w => w ? w[0].toLocaleUpperCase() + w.slice(1).toLocaleLowerCase() : w;
    const piece = w => {
      if (/^(II|III|IV|VI|VII|VIII|IX)$/.test(w)) return w;
      if (/^\p{Lu}{2}$/u.test(w) && (/^.J$|^J.$/.test(w) || !/[AEIOUY]/.test(w)) && w !== 'NG') return w;   // initials
      const up = w.toLocaleUpperCase();
      if (/^MC\p{L}{3,}$/u.test(up)) return 'Mc' + cap(w.slice(2));
      const q = w.match(/^(\p{L})(['’])(\p{L}{2,})$/u);
      if (q) return q[1].toLocaleUpperCase() + q[2] + cap(q[3]);
      return cap(w);
    };
    return text.split(' ').map(word => {
      const l = word.replace(/[^\p{L}]/gu, '');
      if (!l) return word;
      const up = l === l.toLocaleUpperCase() && l !== l.toLocaleLowerCase(), low = l === l.toLocaleLowerCase() && l !== l.toLocaleUpperCase();
      // A word in capitals is put right when it is three letters or more, or the whole name is in capitals;
      // a lower-case word only when the whole name is (so "van" and "de" stay).
      if (!((up && (l.length >= 3 || allUp)) || (low && allLow))) return word;
      return word.split('-').map(piece).join('-');
    }).join(' ');
  }

  // An invite: the league and the group's team IDs. invite() is the screen's
  // own address, "#/join/314/11.22.33"; inviteLink() is what gets sent,
  // "https://sidekick.teloone.au/join/314/11.22.33", which the site turns into
  // the first. Either is read back from wherever it was pasted. At most eight
  // teams: a group is one manager and up to seven rivals.
  // An invite can also carry the group's house rules, as a third part: which
  // totals the table shows, the ledger, whether hits come off the week score and
  // the every-gameweek bonus and penalty, packed as letters and digits.
  const b64 = { to: t => btoa(String.fromCharCode(...new TextEncoder().encode(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), from: t => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0))) };
  const SHOWS = ['official', 'adjusted', 'both'];
  function packRules(rules, ids) {
    const rows = ((rules && rules.ledger) || []).filter(x => ids.includes(x.who)).map(x => [ids.indexOf(x.who), x.points, x.on, x.why || '']);
    const hits = rules && rules.hitsWeek ? 1 : 0, win = (rules && rules.win) || 0, low = (rules && rules.low) || 0;
    return rows.length || hits || win || low ? '/' + b64.to(JSON.stringify([Math.max(0, SHOWS.indexOf(rules.show)), rows, hits, win, low])) : '';
  }
  function unpackRules(text, ids) {
    try {
      const [show, rows, hits, win, low] = JSON.parse(b64.from(text)), each = v => Number.isInteger(v) && v > 0 && v <= 20 ? v : 0;
      const ledger = rows.filter(r => Number.isInteger(r[0]) && ids[r[0]] && Number.isInteger(r[1]) && r[1] && Math.abs(r[1]) <= 999 && /^\d{4}-\d\d-\d\d$/.test(r[2]))
        .map((r, i) => ({ id: 'L' + i, who: ids[r[0]], points: r[1], on: r[2], why: String(r[3] || '').slice(0, 60) }));
      const more = { ...(hits === 1 ? { hitsWeek: true } : {}), ...(each(win) ? { win: each(win) } : {}), ...(each(low) ? { low: each(low) } : {}) };
      return ledger.length || Object.keys(more).length ? { show: SHOWS[show] || 'official', ledger, ...more } : null;
    } catch { return null; }
  }
  const tail = (league, ids, rules) => `${league}/${ids.join('.')}${packRules(rules, ids)}`;
  const invite = (league, ids, rules) => '#/join/' + tail(league, ids, rules);
  const inviteLink = (league, ids, rules) => 'https://sidekick.teloone.au/join/' + tail(league, ids, rules);
  function inviteFrom(text) {
    const m = String(text || '').match(/\/join\/(\d{1,9})\/(\d{1,9}(?:\.\d{1,9}){0,7})(?![\d.])(?:\/([A-Za-z0-9_-]{8,8000}))?/);
    if (!m) return null;
    const out = { league: Number(m[1]), ids: [...new Set(m[2].split('.').map(Number))] }, rules = m[3] && unpackRules(m[3], m[2].split('.').map(Number));
    if (rules) { out.rules = rules; out.packed = m[3]; }
    return out;
  }

  // Places within a group, from [[id, total]]: most points first, and level
  // totals share a place (100, 90, 90, 80 is 1st, 2nd, 2nd, 4th).
  function places(totals) {
    const out = {}, sorted = totals.slice().sort((a, b) => b[1] - a[1]);
    sorted.forEach(([id, total], i) => { out[id] = i && sorted[i - 1][1] === total ? out[sorted[i - 1][0]] : i + 1; });
    return out;
  }

  // ---- The Premier League table ----------------------------------------------
  // Worked out from FPL's fixtures: every finished match, and with live on, the
  // matches under way at their current score. teams: FPL's teams (for the order
  // when all else is level). Answers rows best first: { id, p, w, d, l, gf, ga, gd,
  // pts, form (finished results, oldest first: 'w' 'd' 'l'), games ({ f, k, home }),
  // home and away ({ w, d, l }), cs (clean sheets), live (a match under way counted) }.
  function table(fixtures, teams, live = true) {
    const rows = {};
    for (const t of teams) rows[t.id] = { id: t.id, name: t.name, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [], games: [], home: { w: 0, d: 0, l: 0 }, away: { w: 0, d: 0, l: 0 }, cs: 0, live: false };
    const done = f => f.finished || f.finished_provisional;
    const counted = fixtures.filter(f => f.started && f.team_h_score != null && f.team_a_score != null && rows[f.team_h] && rows[f.team_a] && (done(f) || live))
      .sort((a, b) => (Date.parse(a.kickoff_time) || 0) - (Date.parse(b.kickoff_time) || 0));
    for (const f of counted) {
      const h = f.team_h_score, a = f.team_a_score;
      for (const [r, home, us, them] of [[rows[f.team_h], true, h, a], [rows[f.team_a], false, a, h]]) {
        const k = us > them ? 'w' : us < them ? 'l' : 'd';
        r.p++; r[k]++; r.gf += us; r.ga += them; r.pts += k === 'w' ? 3 : k === 'd' ? 1 : 0;
        if (done(f)) { r.form.push(k); r.games.push({ f, k, home }); r[home ? 'home' : 'away'][k]++; if (them === 0) r.cs++; } else r.live = true;
      }
    }
    for (const r of Object.values(rows)) r.gd = r.gf - r.ga;
    return Object.values(rows).sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || x.name.localeCompare(y.name));
  }

  // The group's past seasons (each history's `past`), counted only where two or more of you
  // played. pasts: { id: [{ season_name, total_points, rank }] }. Answers
  // { seasons: [{ season, rows: [{ id, points, rank, place }] }] newest first,
  //   table: [{ id, titles, seasons, avg, best, bestRank }] (titles, then average place),
  //   most: { id, season, points }, top: { id, season, rank } } or null when nothing to compare.
  function allTime(pasts) {
    const by = {};
    for (const [id, past] of Object.entries(pasts)) for (const p of past || []) {
      if (!p || !p.season_name || p.total_points == null) continue;
      (by[p.season_name] = by[p.season_name] || []).push({ id: +id, points: p.total_points, rank: p.rank || null });
    }
    const seasons = Object.keys(by).filter(k => by[k].length > 1).sort().reverse().map(season => {
      const rows = by[season].sort((a, b) => b.points - a.points);
      for (const r of rows) r.place = 1 + rows.filter(o => o.points > r.points).length;
      return { season, rows };
    });
    if (!seasons.length) return null;
    const me = {};
    for (const s of seasons) for (const r of s.rows) {
      const m = me[r.id] = me[r.id] || { id: r.id, titles: 0, seasons: 0, places: 0, best: null, bestRank: null };
      m.seasons++; m.places += r.place; if (r.place === 1) m.titles++;
      if (!m.best || r.points > m.best.points) m.best = { season: s.season, points: r.points };
      if (r.rank && (!m.bestRank || r.rank < m.bestRank.rank)) m.bestRank = { season: s.season, rank: r.rank };
    }
    const table = Object.values(me).map(m => ({ id: m.id, titles: m.titles, seasons: m.seasons, avg: m.places / m.seasons, best: m.best, bestRank: m.bestRank }))
      .sort((a, b) => b.titles - a.titles || a.avg - b.avg || b.seasons - a.seasons);
    const most = table.reduce((x, m) => !x || m.best.points > x.points ? { id: m.id, ...m.best } : x, null);
    const top = table.filter(m => m.bestRank).reduce((x, m) => !x || m.bestRank.rank < x.rank ? { id: m.id, ...m.bestRank } : x, null);
    return { seasons, table, most, top };
  }

  return { table, invite, inviteLink, inviteFrom, places, RULES, season, countdown, fixtureGrid, bonusFromBps, livePlayers, managerLive, liveTotal, freeTransfers, sellingPrices, priceTime, priceDue, chips, ratings, ratedDifficulty, short, ordinal, money, match, overlap, headToHead, entryId, leagueId, isLink, proper, byId, transferGains, netMoves, chipWorth, adjustments, weekly, allTime };
});
