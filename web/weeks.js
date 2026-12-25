// The gameweek screens under the Gameweek tab: the predictions before a gameweek
// (this file's first half) and the report after it.
//
// The forecast plays the gameweek 50,000 times on the phone (predict.js) and
// keeps the answer, so it is made once and reads the same every time after.
// FPL shows nobody's team until the deadline has passed: before it, only your
// own squad as it last stood can be played.
(function () {
  'use strict';
  const A = App, { S, ui, get, core, h, head, who, colour, parts, screens, acts } = A;
  const RUNS = 50000;
  const NOTE = 'Estimates from simulation, not guarantees.';
  const pct = p => p >= .995 ? '100%' : p > 0 && p < .01 ? '<1%' : Math.round(p * 100) + '%';
  const named = id => ({ name: who(id), color: colour(id), bold: id === S.entry });
  // Moving between gameweeks replaces the screen, so Back still leaves in one step.
  acts['tx-open'] = el => { (ui.txOpen ||= {})[el.dataset.id] = true; A.draw(); };
  acts.week = el => { A.swapTo(el.getAttribute('href')); };

  // ---- Playing the gameweek ------------------------------------------------------
  // One at a time, in short bursts so the page stays alive; the bar on the screen
  // is moved directly. made[gw] is the answer in memory, also kept on the phone.
  let job = null;
  const made = {};
  function play(key, mod, mgrs, seed, then) {
    if (job && job.key === key) return;
    const sim = Predict.simulator(mod, mgrs, seed), mine = job = { key, sim };
    let size = 250;
    const burst = () => {
      if (job !== mine) return; // a newer one took over
      const t = performance.now();
      sim.step(Math.min(size, RUNS - sim.runs));
      const took = performance.now() - t;
      size = took < 25 ? Math.min(size * 2, 8000) : took > 60 ? Math.max(100, size >> 1) : size;
      const bar = document.getElementById('runbar');
      if (bar) bar.style.width = sim.runs / RUNS * 100 + '%';
      if (sim.runs < RUNS) setTimeout(burst, 0); else { job = null; then(sim.result()); }
    };
    setTimeout(burst, 30);
  }
  // Your expected points for the next gameweek, from your own squad (none until this one's last match is over):
  // the record if it is ready, else null, and it is then worked out and the screen drawn again.
  A.expected = async c => {
    const s = c.season;
    if (!c.ahead || !s.current || !s.next) return null;
    try { const f = await forecast(c, s.next.id, true); return f.rec || null; } catch { return null; }
  };
  // Every player's expected points in one match to come, { id: points }: played once and kept, so
  // each screen that shows them (a player, a match, the planner, chips) has the same figure.
  const means = { key: '' }, keys = new WeakMap();
  // What the predictions are made from: fresh copies of FPL's answers that change none of it keep the figures.
  const mark = s => { let v = 2166136261; for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619); return (v >>> 0).toString(36) + s.length; };
  const basis = c => { if (!keys.has(c.b)) keys.set(c.b, mark((c.season.next || {}).id + ':' + c.b.elements.map(e => [e.id, e.team, e.minutes, e.bps, e.status, e.chance_of_playing_next_round, e.chance_of_playing_this_round, e.news].join()).join('|') + c.f.map(f => [f.id, f.event, f.finished ? 1 : 0].join()).join('|'))); return keys.get(c.b); };
  const RUN = (c, gw) => c.season.next && gw === c.season.next.id ? 4000 : 2000; // later weeks are only ever added up
  const kept = (c, f) => { const key = basis(c); if (means.key !== key) { for (const k in means) delete means[k]; means.key = key; } return means[f.id]; };
  const matchRun = (c, gw, f) => {
    const ids = c.b.elements.filter(e => (e.team === f.team_h || e.team === f.team_a) && e.minutes > 0).map(e => e.id);
    return Predict.simulator(Predict.model(c.b, [...c.f.filter(x => x.event !== gw), f], gw, ids, true), [], Predict.seedFor(gw, [f.id]));
  };
  const keep = (f, sim) => means[f.id] = Object.fromEntries(sim.result().players.map(p => [p.id, p.mean]));
  // What each player is expected to score in one match, or in a player's whole gameweek:
  // { id: points }. Yours read as Predictions has them, so one player never shows two figures.
  A.points = async (c, gw, match, player) => {
    const list = match ? [match] : c.f.filter(f => f.event === gw && (f.team_h === player.team || f.team_a === player.team)), out = {};
    for (const f of list) {
      let got = kept(c, f);
      if (!got) { const sim = matchRun(c, gw, f); sim.step(RUN(c, gw)); got = keep(f, sim); }
      for (const id in got) out[id] = (out[id] || 0) + got[id];
    }
    const s = c.season, rec = c.ahead && s.next && s.next.id === gw ? await A.expected(c) : await A.archive.get('predict/' + gw).catch(() => null);
    if (rec) for (const p of rec.res.players) if (out[p.id] != null && (!match || p.games === 1)) out[p.id] = p.mean;
    return out;
  };
  const running = gw => `<div class="tile"><div class="ct">Playing Gameweek ${gw}<span>${RUNS.toLocaleString('en-AU')} times</span></div><div class="run"><i id="runbar" style="width:${job ? job.sim.runs / RUNS * 100 : 0}%"></i></div></div>`;

  // The forecast for the gameweek that is on or next: { rec } when there is one to
  // show, { wait } while it is being played, { missing: code } when FPL can't say
  // who is in the squads. solo: before the deadline, your own squad alone.
  async function forecast(c, gw, solo) {
    const s = c.season, ids = solo ? [S.entry] : A.everyone(), from = solo ? s.current.id : gw;
    const got = await Promise.all(ids.map(id => get(`entry/${id}/event/${from}/picks/`, solo ? 3600 : 120).then(picks => ({ id, picks }), e => ({ id, lost: e.code || 'unavailable' }))));
    const me = got.find(x => x.id === S.entry);
    if (me.lost) return { missing: me.lost };
    // Before the deadline, your squad as it stands: FPL's my-team when you're signed in on this phone
    // (this week's transfers, captain, bench order and any chip you've played), otherwise the last
    // deadline's fifteen, or after a Free Hit the squad you go back to.
    let now = null, squadGw = from;
    if (solo) {
      const N = A.native, mt = N && N.team ? N.team() : null;
      if (mt && mt.team && mt.team.picks) {
        const chip = (mt.team.chips || []).find(x => x.status_for_entry === 'active');
        now = { picks: mt.team.picks, active_chip: chip ? chip.name : null, entry_history: { event_transfers_cost: (mt.team.transfers || {}).cost || 0 } }; squadGw = gw;
      } else if (me.picks.active_chip === 'freehit' && from > 1) {
        try { now = { ...(await get(`entry/${S.entry}/event/${from - 1}/picks/`, 3600)), active_chip: null, entry_history: {} }; squadGw = from - 1; } catch { /* the Free Hit squad, below */ }
      }
    }
    const have = got.filter(x => !x.lost).map(x => solo
      ? { id: x.id, before: (x.picks.entry_history || {}).total_points || 0, picks: now || { ...x.picks, active_chip: null, entry_history: {} } } : x);
    const mgrs = Predict.squads(have, c.typeOf, A.hitsWeek()), mod = Predict.model(c.b, c.f, gw, mgrs.flatMap(m => m.els));
    const inputs = (solo ? 'solo:' : '') + Predict.inputs(mod, mgrs, c.b), began = c.f.some(f => f.event === gw && f.started);
    const lost = got.filter(x => x.lost).map(x => x.id);
    // Your own squad's forecast is kept as well (solo/), so Team and Home have it at once.
    let rec = made[gw] || await A.archive.get((solo ? 'solo/' : 'predict/') + gw);
    // Once a match has kicked off the forecast stands as it was; before that, a
    // change of squads or team news plays it again.
    if (rec && (rec.inputs === inputs || (began && !rec.solo))) { made[gw] = rec; return { rec, lost }; }
    if (!mod.matches.length) return { missing: 'nogames' };
    play(gw + ':' + inputs, mod, mgrs, Predict.seedFor(gw, mgrs.map(m => m.id)), res => {
      made[gw] = { gw, squadGw, at: Date.now(), inputs, solo: !!solo, late: began, res };
      A.archive.put((solo ? 'solo/' : 'predict/') + gw, made[gw]);
      if (['predict', 'gameweek', 'team', 'live', 'plan', 'chips', 'compare', 'match', 'player'].includes(A.where().name)) A.soft();
    });
    return { wait: true };
  }

  // ---- While the gameweek is played --------------------------------------------
  // The rest of the gameweek played again from the scores as they stand: matches over stay as they
  // are, matches under way play out their time left, the rest are played whole. Made again whenever a
  // score moves; the last answer stays on the screen while the new one is worked out.
  const LIVE_RUNS = 20000, inplay = {};
  let liveJob = null;
  async function liveForecast(c, gw) {
    const games = c.f.filter(f => f.event === gw);
    if (!games.length || games.every(f => f.finished_provisional || f.finished) || !games.some(f => f.started)) return null;
    const g = await A.gameweek(gw, A.everyone()), rows = g.rows.filter(r => !r.missing);
    if (!rows.some(r => r.id === S.entry)) return null;
    const mgrs = Predict.squads(rows.map(r => ({ id: r.id, picks: r.picks })), c.typeOf, A.hitsWeek()), mod = Predict.model(c.b, c.f, gw, mgrs.flatMap(m => m.els));
    const sofar = Predict.now(mod, c.f, g.players);
    const key = gw + ':' + mod.players.map((p, i) => sofar.players[i].pts + '.' + sofar.players[i].min).join(',') + '|' + games.map(f => `${f.started ? 1 : 0}${f.finished_provisional || f.finished ? 1 : 0}${f.minutes || 0}`).join('');
    const last = inplay[gw];
    if (!last || last.key !== key) {
      if (!liveJob || liveJob.key !== key) {
        const sim = Predict.simulator(mod, mgrs, Predict.seedFor(gw, mgrs.map(m => m.id)), sofar), mine = liveJob = { key, sim };
        const burst = () => {
          if (liveJob !== mine) return;
          const t = performance.now();
          while (sim.runs < LIVE_RUNS && performance.now() - t < 40) sim.step(200);
          if (sim.runs < LIVE_RUNS) return setTimeout(burst, 0);
          liveJob = null; inplay[gw] = { key, res: sim.result() };
          if (A.where().name === 'predict') A.soft();
        };
        setTimeout(burst, 30);
      }
    }
    return { g, rows, res: inplay[gw] ? inplay[gw].res : null };
  }

  // The live part of the forecast: where each week ends, the chance of each place, you against each
  // rival, expected against what came so far, and who is still to play.
  function liveView(c, rec, L) {
    const net = r => A.wk(r.m.points, r.m.hits), byId = FPL.byId(L.rows);
    if (!L.res) return `<div class="tile"><div class="ct">Playing the rest of Gameweek ${rec.gw}</div><div class="run"><i style="width:60%"></i></div></div>`;
    const ms = L.res.managers.slice().sort((a, b) => b.mean - a.mean), n = ms.length, me = ms.find(m => m.id === S.entry);
    // You first: where your week should end, the chance you win it, and the place you most often take.
    // Expected against what came, counting the eleven's players whose matches are all over.
    const exp = FPL.byId(rec.res.players), sofar = L.rows.map(r => {
      let from = 0, to = 0, any = false;
      for (const l of r.m.lineup) {
        const p = L.g.players[l.id];
        if (!l.mult || !p || p.state !== 'done' || !exp[l.id]) continue;
        from += exp[l.id].mean * l.mult; to += p.points * l.mult; any = true;
      }
      return any ? { ...named(r.id), id: r.id, from, to } : null;
    }).filter(Boolean).sort((a, b) => (b.to - b.from) - (a.to - a.from));
    // Your own run against expected so far takes the third spot once any of your players are done;
    // the places table below already shows where you're likely to land.
    const likely = me.week.indexOf(Math.max(...me.week)) + 1, mine = sofar.find(x => x.id === S.entry);
    const gap = mine ? Math.round(mine.to - mine.from) : null;
    const third = gap !== null
      ? `<div class="st" style="--t:${gap >= 0 ? 'var(--accent)' : 'var(--down)'}"><b>${gap > 0 ? '+' : gap < 0 ? '−' : ''}${Math.abs(gap)}</b><span>On expected</span></div>`
      : n > 1 ? `<div class="st" style="--t:var(--m3)"><b>${FPL.ordinal(likely)}</b><span>Likely place</span></div>` : '';
    let out = `<div class="three tints"><div class="st" style="--t:var(--m1)"><b>${Math.round(me.mean)}</b><span>Expected</span></div>`
      + (n > 1 ? `<div class="st" style="--t:var(--m4)"><b>${pct(me.week[0])}</b><span>Win the week</span></div>` : '') + third + '</div>';
    out += `<div class="tile"><div class="ct">Where the week ends<span>average</span></div>${Charts.reach(ms.map(m => ({ ...named(m.id), dist: m.dist, now: net(byId[m.id]), mean: m.mean, sub: net(byId[m.id]) + ' now' })))}</div>`;
    if (n > 1) {
      const order = ms.slice().sort((a, b) => a.week.reduce((t, p, i) => t + p * i, 0) - b.week.reduce((t, p, i) => t + p * i, 0));
      out += `<div class="tile"><div class="ct">This week’s places<span>chance, %</span></div>${Charts.chances(order.map(m => named(m.id)), order.map(m => m.week), order.map((_, i) => FPL.ordinal(i + 1)))}</div>`;
      // You against each rival: one bar, your colour for your share and theirs for the rest.
      const you = colour(S.entry), vs = ms.filter(m => m.id !== S.entry).sort((a, b) => me.beats[b.id] - me.beats[a.id]);
      out += `<div class="tile"><div class="ct">Finish above<span>you against each</span></div>${vs.map(m => { const p = me.beats[m.id]; return `<div class="h2r"><b class="clip">${h(who(m.id))}</b><div class="h2b"><i style="width:${(p * 100).toFixed(1)}%;background:${you}"></i><i style="background:${colour(m.id)}"></i></div><em>${pct(p)}</em></div>`; }).join('')}</div>`;
    }
    if (sofar.length) out += `<div class="tile"><div class="ct">So far against expected<span>finished players</span></div>${Charts.dumbbell(sofar)}</div>`;
    // Still to play: the shirts of each eleven's players yet to kick off, the armband marked.
    const toCome = id => { const m = L.res.managers.find(x => x.id === id); return m ? Math.max(0, Math.round(m.mean - net(byId[id]))) : 0; };
    const left = L.rows.map(r => ({ r, todo: r.m.lineup.filter(l => l.mult && (L.g.players[l.id] || {}).state === 'todo'), more: toCome(r.id) })).filter(x => x.todo.length).sort((a, b) => b.more - a.more || b.todo.length - a.todo.length);
    if (left.length) out += `<div class="tile"><div class="ct">Still to play<span>points to come</span></div>${left.map(({ r, todo, more }) => `<div class="stp"><i class="mdot" style="background:${colour(r.id)}"></i><b class="clip">${h(who(r.id))}</b><span>${todo.map(l => { const e = c.el[l.id]; return `<i${l.mult > 1 ? ' class="cap"' : ''}>${Kits.shirt(e ? (c.teams[e.team] || {}).short_name : '', e && e.element_type === 1)}</i>`; }).join('')}</span><em>+${more}</em></div>`).join('')}</div>`;
    return out;
  }

  // The predictions of a gameweek already played: the ones made on this phone before it kicked off,
  // or else worked out now from what was known at its deadline (rewind in predict.js).
  // Those kept from before this number are worked out again (2: from each week's last word, not a copy from while it was played).
  const REBUILT_V = 2;
  async function past(c, gw) {
    const kept = await A.archive.get('predict/' + gw), mine = r => r && r.res.managers.some(m => m.id === S.entry);
    if (mine(kept)) return { rec: kept };
    if (gw < Predict.FIRST) return { missing: 'notfound' };
    const ids = A.everyone(), who = ids.slice().sort((a, b) => a - b).join() + (A.hitsWeek() ? '+' : '') + ' ' + REBUILT_V, key = 'rebuilt/' + gw;
    const rec = made[key] || await A.archive.get(key);
    if (rec && rec.who === who) { made[key] = rec; return { rec }; }
    const ttl = n => { const e = c.b.events.find(x => x.id === n) || {}; return e.finished && e.data_checked ? Infinity : 3600; };
    const got = await Promise.all(ids.map(id => get(`entry/${id}/event/${gw}/picks/`, ttl(gw)).then(picks => ({ id, picks: Predict.asPicked(picks) }), e => ({ id, lost: e.code || 'unavailable' }))));
    const me = got.find(x => x.id === S.entry);
    if (me.lost) return { missing: me.lost };
    const weeks = await Promise.all(Array.from({ length: gw - 1 }, (_, i) => A.fresh(`event/${i + 1}/live/`, ttl(i + 1)).then(x => x.data)));
    const then = Predict.rewind(c.b, c.f, gw, weeks), mgrs = Predict.squads(got.filter(x => !x.lost), c.typeOf, A.hitsWeek());
    const mod = Predict.model(then.bootstrap, then.fixtures, gw, mgrs.flatMap(m => m.els));
    if (!mod.matches.length) return { missing: 'nogames' };
    play(key + ':' + who, mod, mgrs, Predict.seedFor(gw, mgrs.map(m => m.id)), res => {
      made[key] = { gw, at: Date.now(), who, rebuilt: true, res };
      if (!got.some(x => x.lost && x.lost !== 'notfound') && weeks.every((_, i) => A.settled(`event/${i + 1}/live/`))) A.archive.put(key, made[key]);
      if (A.where().name === 'predict') A.soft();
    });
    return { wait: true };
  }

  // #/predict: the week in hand (the one being played, or the next once its last match is over).
  // #/predict/<gw>: an earlier one, beside what came of it.
  screens.predict = async ([asked]) => {
    const c = await core(), s = c.season, solo = c.ahead, active = !solo ? s.current.id : s.current && s.next ? s.next.id : null;
    const kept = (await A.archive.names('predict/')).map(n => Number(n.split('/')[1])), last = s.current ? s.current.id : 0;
    const all = [];
    for (let n = 1; n <= last; n++) if (n === active || n >= Predict.FIRST || kept.includes(n)) all.push(n);
    if (active && !all.includes(active)) all.push(active);
    const gw = all.includes(Number(asked)) ? Number(asked) : active || all[all.length - 1];
    const lead = gw ? A.weekTop(c, gw, 'predict') : A.weekHead(gw) + '<div class="pad">';
    if (!gw) return lead + `<div class="tile"><p class="lead" style="padding:0">The first predictions come after the first deadline.</p></div></div>`;
    const over = gw !== active || (!solo && s.status === 'provisional');

    const f = over ? await past(c, gw) : await forecast(c, gw, solo);
    if (f.missing) return lead + `<div class="tile"><div class="ct">Data missing</div><p class="lead" style="padding:0">${f.missing === 'nogames' ? `No matches are set for Gameweek ${gw}.` : A.missing(f.missing)}</p></div><button class="btn quiet" data-act="retry">Try again</button></div>`;
    if (f.wait) return lead + running(gw) + `<p class="note">${NOTE}</p></div>`;
    if (over) return lead + after(f.rec, await A.gameweek(gw, f.rec.res.managers.map(m => m.id))) + '</div>';
    const L = !f.rec.solo ? await liveForecast(c, gw) : null;
    return lead + (f.rec.solo ? alone(c, f.rec) : full(c, f.rec, f.lost || [], L)) + '</div>';
  };

  // Each manager's likely range, what was predicted and what came.
  const checked = rows => `${Charts.ranges(rows.map(r => ({ ...named(r.id), lo: r.low, hi: r.high, mid: r.mean, dot: r.actual, tip: r.actual })))}<div class="key"><i style="background:var(--m1);opacity:.4"></i>Likely range<i style="background:var(--m1);border-radius:50%"></i>Predicted<i style="box-shadow:inset 0 0 0 2px var(--ink);border-radius:50%"></i>Real score</div>`;
  // A played gameweek: what was predicted beside what came.
  function after(rec, g) {
    const came = {};
    for (const r of g.rows) if (!r.missing) came[r.id] = A.wk(r.m.points, r.m.hits);
    const ms = rec.res.managers.slice().sort((a, b) => b.mean - a.mean), me = ms.find(m => m.id === S.entry), n = ms.length;
    const third = n > 1 ? [pct(me.top), 'Top score'] : [`${me.low}–${me.high}`, 'Likely range'];
    let out = `<div class="three"><div class="st"><b>${Math.round(me.mean)}</b><span>Expected</span></div><div class="st"><b>${came[me.id] ?? '–'}</b><span>Scored</span></div><div class="st"><b>${third[0]}</b><span>${third[1]}</span></div></div>`;
    out += `<div class="tile"><div class="ct">Expected and scored</div>${checked(ms.map(m => ({ ...m, actual: came[m.id] })))}</div>`;
    if (n > 1) {
      out += `<div class="tile"><div class="ct">Chance of the top score</div>${Charts.bars(ms.slice().sort((a, b) => b.top - a.top).map(m => ({ ...named(m.id), value: Math.round(m.top * 1000) / 10, tip: pct(m.top) })), { room: 44 })}</div>`;
      const order = ms.slice().sort((a, b) => a.places.reduce((t, p, i) => t + p * i, 0) - b.places.reduce((t, p, i) => t + p * i, 0));
      out += `<div class="tile"><div class="ct">Table after Gameweek ${rec.gw}<span>chance of each place, %</span></div>${Charts.chances(order.map(m => named(m.id)), order.map(m => m.places), order.map((_, i) => FPL.ordinal(i + 1)))}</div>`;
    }
    return out + (rec.rebuilt ? '<p class="note">Worked out later from results before the deadline, without the injury news of the time.</p>' : foot(rec));
  }

  const stats = m => `<div class="three"><div class="st"><b>${Math.round(m.mean)}</b><span>Expected</span></div><div class="st"><b>${m.low}–${m.high}</b><span>Likely range</span></div>`;
  // Under every forecast: the spec's one line, and a word more only when the forecast was made late.
  const foot = (rec, more) => `${more || ''}<p class="note">${NOTE}${rec.late ? ' Made after kick-off.' : ''}</p>`;
  const nameOf = (c, id) => (c.el[id] || { web_name: 'Player ' + id }).web_name;

  // Before the deadline: your own squad, player by player.
  function alone(c, rec) {
    const m = rec.res.managers[0], by = FPL.byId(rec.res.players);
    const rows = m.els.map((id, i) => ({ id, i, mean: (by[id] || { mean: 0 }).mean })).sort((a, b) => (a.i > 10) - (b.i > 10) || b.mean - a.mean);
    const max = Math.max(...rows.map(r => r.mean), 1);
    const row = r => ({ name: nameOf(c, r.id) + (r.id === m.captain ? ' (C)' : ''), value: r.mean, tip: r.mean.toFixed(1), color: r.id === m.captain ? 'var(--warn)' : 'var(--m1)', fade: r.i > 10, bold: r.id === m.captain });
    const x0 = Charts.room(rows.map(row), { x0: 104 });
    const part = list => Charts.bars(list.map(row), { x0, rh: 24, max });
    const bench = rows.filter(r => r.i > 10);
    const bars = part(rows.filter(r => r.i <= 10)) + (bench.length ? `<div class="bnl">Bench</div>${part(bench)}` : '');
    return stats(m) + `<div class="st"><b>${nameOf(c, m.captain)}</b><span>Captain</span></div></div>`
      + `<div class="tile"><div class="ct">Your players</div>${bars}</div>`
      + foot(rec);
  }

  // After the deadline: everyone you track.
  function full(c, rec, lost, L) {
    const res = rec.res, ms = res.managers.slice().sort((a, b) => b.mean - a.mean), me = res.managers.find(m => m.id === S.entry);
    if (!me) return `<div class="tile"><p class="lead" style="padding:0">This forecast was made for a different group.</p></div>`;
    if (L && !L.res) return liveView(c, rec, L); // being played out
    // Once matches are on, every player's figure counts the points he already has.
    const now = L ? L.res : res, read = Predict.reading(now, S.entry), by = FPL.byId(now.players), n = ms.length;
    let out = L ? liveView(c, rec, L) : stats(me) + `<div class="st"><b>${n > 1 ? pct(me.top) : nameOf(c, me.captain)}</b><span>${n > 1 ? 'Top score' : 'Captain'}</span></div></div>`;
    if (!L) out += `<div class="tile"><div class="ct">Expected points<span>8 runs in 10 land in the bar</span></div>${Charts.ranges(ms.map(m => ({ ...named(m.id), lo: m.low, hi: m.high, mid: m.mean })))}</div>`;
    if (n > 1) {
      if (!L) out += `<div class="tile"><div class="ct">Chance of the top score</div>${Charts.bars(ms.slice().sort((a, b) => b.top - a.top).map(m => ({ ...named(m.id), value: Math.round(m.top * 1000) / 10, tip: pct(m.top) })), { room: 44 })}</div>`;
      const rivals = ms.filter(m => m.id !== S.entry);
      if (!L) out += `<div class="cap" style="padding:4px 10px 0">Your chance to out-score</div><div class="three">${rivals.map(m => `<div class="st s"><b>${pct(me.beats[m.id])}</b><span>${h(who(m.id))}</span></div>`).join('')}</div>`;
      // The table once the gameweek is over: the chance of each place, counted among the group.
      const order = now.managers.slice().sort((a, b) => a.places.reduce((t, p, i) => t + p * i, 0) - b.places.reduce((t, p, i) => t + p * i, 0));
      out += `<div class="tile"><div class="ct">Table after Gameweek ${rec.gw}<span>chance of each place, %</span></div>${Charts.chances(order.map(m => named(m.id)), order.map(m => m.places), order.map((_, i) => FPL.ordinal(i + 1)))}</div>`;
      out += `<div class="tile"><div class="ct">Captains</div>${read.captains.map(k => `<div class="lr">${h(nameOf(c, k.id))}<span>${k.who.map(id => h(who(id))).join(', ')}</span></div>`).join('')}</div>`;
      // Who the group is riding on: a share of the group's teams he counts for, the armband counting twice.
      const owned = read.owned.filter(p => p.eo > 0).sort((a, b) => b.eo - a.eo || b.mean - a.mean).slice(0, 8);
      out += `<div class="tile"><div class="ct">Owned by the group<span>armband counts twice</span></div>${Charts.bars(owned.map(p => ({ name: nameOf(c, p.id), value: Math.round(p.eo * 100), tip: Math.round(p.eo * 100) + '%', color: p.mine ? 'var(--m1)' : 'var(--faint)', bold: !!p.mine })), { x0: 104, room: 48 })}<p class="key"><i style="background:var(--m1)"></i>In your eleven<i style="background:var(--faint)"></i>Not in yours</p></div>`;
      const listed = ids => ids.map(id => ({ id, mean: (by[id] || { mean: 0 }).mean })).sort((a, b) => b.mean - a.mean).map(p => `<div class="lr">${h(nameOf(c, p.id))}<span>${h((c.teams[(c.el[p.id] || {}).team] || { short_name: '' }).short_name)}</span><em>${p.mean.toFixed(1)}</em></div>`).join('');
      if (read.onlyMe.length) out += `<div class="tile"><div class="ct">Only you have<span>expected points</span></div>${listed(read.onlyMe)}</div>`;
      if (read.everyone.length) out += `<div class="tile"><div class="ct">Everyone has<span>expected points</span></div>${listed(read.everyone)}</div>`;
      // Swing: what a player is expected to be worth to you against the average rival.
      const swing = read.owned.filter(p => Math.abs(p.swing) >= 0.05).sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing)).slice(0, 8).sort((a, b) => b.swing - a.swing);
      if (swing.length) out += `<div class="tile"><div class="ct">Swing players<span>for you, against the group</span></div>${Charts.diverge(swing.map(p => ({ name: nameOf(c, p.id), value: p.swing, color: p.swing >= 0 ? 'var(--m1)' : 'var(--faint)' })))}</div>`;
      // Against one rival: the players that decide it, yours to the right and theirs to the left.
      const rival = rivals.find(m => m.id === Number(ui.need)) || rivals[0], need = (read.need[rival.id] || []).slice().sort((a, b) => b.worth - a.worth);
      out += `<div class="cap" style="padding:4px 10px 0">What you need against</div><div class="fil">${rivals.map(m => `<button data-act="set" data-k="need" data-v="${m.id}" class="${m.id === rival.id ? 'on' : ''}">${h(who(m.id))}</button>`).join('')}</div>`
        + `<div class="tile">${need.length ? Charts.diverge(need.map(p => ({ name: nameOf(c, p.id), value: p.worth, color: p.worth >= 0 ? 'var(--m1)' : colour(rival.id) }))) + `<p class="key"><i style="background:var(--m1)"></i>Good for you<i style="background:${colour(rival.id)}"></i>Good for ${h(who(rival.id))}</p>` : `<p class="lead" style="padding:0">You and ${h(who(rival.id))} have the same team.</p>`}</div>`;
    }
    const gone = lost.length ? `<p class="note">Data missing for ${lost.map(id => h(who(id))).join(', ')}.</p>` : '';
    return out + foot(rec, gone);
  }

  // ---- The report ---------------------------------------------------------------
  // What a finished gameweek came to, section by section, each led by a chart
  // (the sums are in report.js). A final report is kept on the phone for good,
  // so an old gameweek opens without asking FPL again.
  const CHIP = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);

  // Kept reports made before this number are made again (2: a week's transfers are netted, A for B then C for A is C for B;
  // 3: some final reports had been made from answers fetched while the gameweek was still being played).
  const REPORT_V = 3;

  // ---- The report as a picture, to share with the group ----------------------------
  // Always drawn dark (it goes into chats); the managers keep their colours from the app.
  let shown = null;   // the report on the screen: { gw, rec }
  const DARK = { m1: '#338ced', m2: '#e76624', m3: '#00a888', m4: '#d28e05', m5: '#e24d8b', m6: '#9887ef', m7: '#eb6263', m8: '#0aac23', faint: '#6A706F' };
  const hex = v => DARK[(/--([\w-]+)/.exec(v) || [])[1]] || DARK.faint;
  // A report as the group counts each week: FPL's score, less transfer hits only when the house
  // rules take them off the week. Totals and places stay as they were worked out.
  const weekView = rec => ({ ...rec, managers: rec.managers.map(m => ({ ...m, net: m.gross != null ? A.wk(m.gross, m.hits) : m.net })).sort((a, b) => b.net - a.net || b.total - a.total) });

  async function picture(gw, rec) {
    const F = '"Hanken Grotesk", "Segoe UI", Roboto, sans-serif';
    try { await Promise.all([700, 800].map(w => document.fonts.load(`${w} 40px "Hanken Grotesk"`))); } catch { /* the phone's own font */ }
    const ms = rec.managers, W = 1080, P = 72, RH = 92;
    // Up to eight rows; in a bigger group, the top seven and you.
    const table = ms.slice().sort((a, b) => a.place - b.place);
    let rows = table.slice(0, 8);
    if (table.length > 8) { const me = table.find(m => m.id === S.entry); rows = table.slice(0, 7).concat(me && table.indexOf(me) >= 7 ? [me] : [table[7]]); }
    const H = Math.max(1080, 560 + rows.length * RH + 150);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    const text = (t, px, py, font, color, align = 'left', max = 0) => {
      x.font = font; x.fillStyle = color; x.textAlign = align; x.textBaseline = 'alphabetic';
      let s = String(t);
      if (max) while (s.length > 1 && x.measureText(s).width > max) s = s.slice(0, -2) + '…';
      x.fillText(s, px, py);
    };
    const box = (bx, by, bw, bh, r, fill) => { x.beginPath(); x.roundRect(bx, by, bw, bh, r); x.fillStyle = fill; x.fill(); };
    x.fillStyle = '#0E1012'; x.fillRect(0, 0, W, H);
    text(S.league ? S.league.name : 'My group', P, 128, `700 34px ${F}`, '#979D9C', 'left', W - 2 * P);
    text(`Gameweek ${gw}`, P, 210, `800 76px ${F}`, '#F1F3F2');
    // The winner, on a gold wash.
    const top = ms[0], first = ms.filter(m => m.net === top.net), g = x.createLinearGradient(P, 260, W - P, 450);
    g.addColorStop(0, '#3a3017'); g.addColorStop(1, '#1d1f1c');
    box(P, 262, W - 2 * P, 200, 40, g);
    text(top.net, P + 44, 400, `800 120px ${F}`, '#F1F3F2');
    x.font = `800 120px ${F}`; const nx = P + 44 + x.measureText(String(top.net)).width + 40;
    text(first.length > 3 ? `${first.length} managers` : A.list(first.map(m => who(m.id))), nx, 352, `800 50px ${F}`, '#F1F3F2', 'left', W - P - 44 - nx);
    text(first.length > 1 ? 'tied for the week' : 'wins the week', nx, 408, `650 36px ${F}`, '#E8B93C');
    // The table: place, name, this week, total.
    let y = 560;
    text('GW', W - P - 230, y - 14, `700 28px ${F}`, '#979D9C', 'right');
    text('Total', W - P - 20, y - 14, `700 28px ${F}`, '#979D9C', 'right');
    for (const m of rows) {
      const mine = m.id === S.entry;
      if (mine) box(P - 16, y + 6, W - 2 * P + 32, RH - 8, 26, '#24282C');
      const mid = y + RH / 2 + 16;
      text(m.place, P + 22, mid, `700 36px ${F}`, '#979D9C', 'center');
      // Up or down since the week before: a small green or red triangle.
      const d = m.was ? m.was - m.place : 0;
      if (d) { x.beginPath(); const ty = mid - 13; if (d > 0) { x.moveTo(P + 44, ty + 7); x.lineTo(P + 60, ty + 7); x.lineTo(P + 52, ty - 6); } else { x.moveTo(P + 44, ty - 6); x.lineTo(P + 60, ty - 6); x.lineTo(P + 52, ty + 7); } x.fillStyle = d > 0 ? '#4ADE80' : '#F08476'; x.fill(); }
      x.beginPath(); x.arc(P + 92, mid - 12, 10, 0, Math.PI * 2); x.fillStyle = hex(A.colour(m.id)); x.fill();
      text(who(m.id), P + 118, mid, `${mine ? 800 : 700} 40px ${F}`, '#F1F3F2', 'left', W - 2 * P - 118 - 300);
      text(m.net, W - P - 230, mid, `800 40px ${F}`, m.net === top.net ? '#E8B93C' : '#F1F3F2', 'right');
      text(A.num(m.total), W - P - 20, mid, `700 40px ${F}`, '#979D9C', 'right');
      y += RH;
    }
    text('Fantasy Sidekick', P, H - 64, `700 30px ${F}`, '#6A706F');
    return cv;
  }
  acts['share-report'] = async el => {
    const gw = Number(el.dataset.gw);
    if (!shown || shown.gw !== gw) return;
    const cv = await picture(gw, shown.rec), title = `${S.league ? S.league.name + ', ' : ''}Gameweek ${gw}`;
    if (A.native.inApp) return A.native.tell({ type: 'share', title, text: title, image: cv.toDataURL('image/png') });
    const blob = await new Promise(done => cv.toBlob(done, 'image/png')), file = new File([blob], `gameweek-${gw}.png`, { type: 'image/png' });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file], title }); } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  // Small line icons for the season records and the awards.
  const RI = {
    crown: '<path d="M4 8l4 4 4-6 4 6 4-4-2 10H6z"/>', bench: '<path d="M4 11h16M6 11v7M18 11v7M5 7h14"/>',
    minus: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/>', cap: '<circle cx="12" cy="12" r="8"/><path d="M14.5 9.3a3.6 3.6 0 1 0 0 5.4"/>',
    x: '<circle cx="12" cy="12" r="8"/><path d="M14.5 9.3a3.6 3.6 0 1 0 0 5.4"/><path d="M4 4l16 16"/>', gem: '<path d="M6 4h12l3 5-9 11L3 9z"/><path d="M3 9h18M9 4l3 16 3-16"/>',
    up: '<path d="M4 17l6-6 4 4 6-6"/><path d="M20 14V9h-5"/>', flag: '<path d="M5 19V5M5 6h11l-2 3.5L16 13H5"/>',
  };
  const ri = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${RI[k]}</svg>`;
  // Awards: the good ones in gold and green, the bad ones in red.
  const AWARD = { week: ['crown', 'var(--warn)', 1], diff: ['gem', 'var(--accent)', 1], climb: ['up', 'var(--accent)', 1],
    captain: ['x', 'var(--down)', 0], bench: ['bench', 'var(--down)', 0], hits: ['minus', 'var(--down)', 0], flop: ['flag', 'var(--down)', 0] };
  async function reportFor(c, gw, final) {
    const ids = A.everyone(), same = rec => rec && rec.ids.length === ids.length && rec.ids.every((id, i) => id === ids[i]);
    const kept = await A.archive.get('report/' + gw);
    if (kept && kept.final && kept.v === REPORT_V && same(kept)) return kept;
    // A final report is made once and kept, so it waits for fresh answers and is only kept when every
    // one of them is FPL's last word: a copy from while the week was played would stay wrong for good.
    if (final) await Promise.all([`event/${gw}/live/`, ...ids.map(id => `entry/${id}/event/${gw}/picks/`)].map(p => A.fresh(p, Infinity).catch(() => null)));
    const [g, live] = await Promise.all([A.gameweek(gw, ids), get(`event/${gw}/live/`, final ? Infinity : 60)]);
    const rows = g.rows.filter(r => !r.missing);
    if (!rows.some(r => r.id === S.entry)) throw { code: (g.rows.find(r => r.id === S.entry) || {}).missing || 'unavailable' };
    const histories = {}, transfers = {};
    let sure = final && [`event/${gw}/live/`, ...rows.map(r => `entry/${r.id}/event/${gw}/picks/`)].every(A.settled);
    const ask = async (path, none) => {
      if (!final) return get(path).catch(() => none);
      try { const x = await A.fresh(path); if (!x.sure) sure = false; return x.data; } catch { sure = false; return none; }
    };
    await Promise.all(rows.map(async r => {
      histories[r.id] = (await ask(`entry/${r.id}/history/`, {})).current || [];
      transfers[r.id] = await ask(`entry/${r.id}/transfers/`, []);
      const week = histories[r.id].find(w => w.event === gw);
      if (!week || week.points !== (r.picks.entry_history || {}).points) sure = false; // the two answers are from different moments
    }));
    // Totals as FPL's league table counts them: from the gameweek the league started.
    const from = await A.start(), had = Object.fromEntries(rows.map(r => [r.id, A.carried(histories[r.id], from)]));
    const points = {};
    for (const id in g.players) points[id] = g.players[id].points;
    const rec = Report.build({ gw, final, rows, points, el: c.el, teams: c.teams, histories, transfers, dream: (live.elements || []).filter(e => e.stats && e.stats.in_dreamteam).map(e => e.id) });
    Object.assign(rec, { v: REPORT_V, ids, at: Date.now(), lost: g.rows.filter(r => r.missing).map(r => r.id) });
    // The running totals up to this gameweek, for the ladder; kept with the report so it stands alone.
    rec.totals = Object.fromEntries(rows.map(r => [r.id, histories[r.id].filter(w => w.event <= gw && w.event >= from).map(w => [w.event, w.total_points - had[r.id], w.points, w.event_transfers_cost || 0, w.points_on_bench || 0])]));
    if (sure && !rec.lost.length) {
      A.archive.put('report/' + gw, rec);
      // FPL's own answers for the week, as they came: each manager's picks, and the match figures of every player one of you had.
      const had = new Set(rows.flatMap(r => r.picks.picks.map(p => p.element)));
      A.archive.put('raw/' + gw, { picks: Object.fromEntries(rows.map(r => [r.id, r.picks])), live: (live.elements || []).filter(e => had.has(e.id)) });
    }
    return rec;
  }

  // Eleven players as a small pitch, from a record's own names (no link to FPL's data).
  // The captain of a team of the week: its top scorer (the first of them on a tie).
  const skipper = (rec, list) => list.filter(p => rec.players[p.id]).reduce((a, p) => !a || rec.players[p.id].p > rec.players[a.id].p ? p : a, null);
  function eleven(rec, list) {
    const cap = skipper(rec, list);
    // The same cards as a squad's pitch: C badge, shirt, then the name over the points (green from 10).
    const card = p => { const x = rec.players[p.id], c = cap && p.id === cap.id, v = c ? x.p * 2 : x.p; return `<a class="pl pc" href="#/player/${p.id}/${rec.gw}">${c ? '<b class="rl c">C</b>' : ''}${Kits.shirt(x.t, x.y === 1)}<div class="plate"><div class="nm" data-min=".64"><span>${h(x.n)}</span></div><div class="pts${v >= 10 ? ' big' : ''}">${v}</div></div></a>`; };
    return `<div class="pitch flat">${[1, 2, 3, 4].map(t => `<div class="prow">${list.filter(p => rec.players[p.id] && rec.players[p.id].y === t).map(card).join('')}</div>`).join('')}</div>`;
  }

  screens.report = async ([asked]) => {
    const c = await core(), s = c.season;
    // Every gameweek FPL has finished, and the one whose matches are all over while bonus is still to be confirmed.
    const done = c.b.events.filter(e => e.finished || (s.current && e.id === s.current.id && s.status === 'provisional')).map(e => e.id).sort((a, b) => a - b);
    const gw = done.includes(Number(asked)) ? Number(asked) : done[done.length - 1];
    const N = A.native, canShare = gw && (!N.inApp || N.pics);
    // Opened from another report's list: an arrow back to it.
    const lead = (over, bare) => A.weekTop(c, over ? gw : 0, 'report', { tag: over && !final ? 'Provisional' : '', side: canShare && over && !bare ? `<button class="shr" data-act="share-report" data-gw="${gw}" aria-label="Share the report"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14.5V4M8 8l4-4 4 4"/><path d="M5 12.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6"/></svg></button>` : '' });
    if (!gw) return lead('') + `<div class="tile"><p class="lead" style="padding:0">The first report comes when the first gameweek is over.</p></div></div>`;
    const ev = c.b.events.find(e => e.id === gw), final = !!(ev.finished && ev.data_checked);
    let made;
    try { made = await reportFor(c, gw, final); }
    catch (e) { if (e.code !== 'notfound') throw e; return lead(gw, true) + `<div class="tile"><p class="lead" style="padding:0">You had no team in Gameweek ${gw}.</p></div></div>`; }
    const rec = weekView(made), ms = rec.managers, me = ms.find(m => m.id === S.entry), n = ms.length;
    shown = { gw, rec };
    const pn = id => h((rec.players[id] || { n: 'Player' }).n), nm = id => h(who(id));
    // The report in chapters, a card each; a chapter's charts sit one under the other with a line between.
    const chapters = {}, put = (chapter, name, note, html) => (chapters[chapter] ||= []).push([name, note, html]);
    const card = (chapter, title) => !chapters[chapter] ? '' : `<div class="tile rch"><div class="rct">${title}</div>${chapters[chapter].map(([name, note, html]) => `<section>${name ? `<div class="ct">${name}${note ? `<span>${note}</span>` : ''}</div>` : ''}${html}</section>`).join('')}</div>`;
    let top = '', glory = '', xi = '';

    // 1. The headline.
    const w = ms[0], first = Report.winners(rec), at = ms.filter(m => m.net > me.net).length;
    const figs = [n > 1 ? [me.net, `You, ${FPL.ordinal(at + 1)} of ${n}`] : null, [me.rank ? FPL.short(me.rank) + A.arrow(me.rankWas ? me.rankWas - me.rank : 0) : '–', 'Overall']];
    // On your own there is no place in a group: the week's average and best instead.
    if (n > 1) figs.push([FPL.ordinal(me.place) + A.arrow(me.was ? me.was - me.place : 0), `Of ${n} in group`]);
    else if (ev && ev.average_entry_score) figs.push([ev.average_entry_score, 'Average'], [ev.highest_score || '–', 'Top score']);
    top = `<div class="tile glow rtop" style="--t:var(--m4)"><div class="hero"><b>${w.net}</b><span><em class="win">${n > 1 ? A.list(first.map(m => nm(m.id))) + (first.length > 1 ? ' tied for the week' : ' wins the week') : 'Your gameweek'}</em><br>${n > 1 ? h(Report.story(rec, who)) : ''}</span></div>`
      + `<div class="three">${figs.filter(Boolean).map(([v, word]) => `<div class="st"><b>${v}</b><span>${word}</span></div>`).join('')}</div></div>`;

    if (n > 1) {
      // 2. The table, before and after.
      const cols = 'grid-template-columns:38px 1fr 58px 66px', table = ms.slice().sort((a, b) => a.place - b.place || b.total - a.total);
      put('table', '', '', `<div class="th" style="${cols}"><span></span><span style="text-align:left">Manager</span><span>GW</span><span>Total</span></div>${table.map(m =>
        `<a class="tr${m.id === S.entry ? ' me' : ''}" href="#/manager/${m.id}/${gw}" style="${cols}"><div class="rk">${m.place}${A.arrow(m.was ? m.was - m.place : 0)}</div><div style="min-width:0"><div class="n"><i class="mdot" style="background:${colour(m.id)}"></i>${nm(m.id)}</div><div class="s">${[m.chip ? CHIP[m.chip] || '' : '', m.hits ? `−${m.hits} hit` : ''].filter(Boolean).join(' · ')}</div></div><div class="v">${m.net}</div><div class="v b">${A.num(m.total)}</div></a>`).join('')}`);

      // 3. The table moved: each one's place before this gameweek and after it.
      if (ms.some(m => m.was)) put('table', 'Before and after', (() => { const up = ms.filter(m => m.was && m.was > m.place).sort((x, y) => (y.was - y.place) - (x.was - x.place))[0]; return up ? `${nm(up.id)} up ${up.was - up.place}` : 'no change'; })(), Charts.slope(ms.filter(m => m.was).map(m => ({ name: who(m.id), color: colour(m.id), bold: m.id === S.entry, a: m.was, b: m.place }))));

      // 4. The week's scores, with what transfers cost in red.
      // Against the group's own average and everyone's: a stem from the group average to each score.
      const nets = ms.map(m => m.net).sort((x, y) => x - y), avg = nets.reduce((t, v) => t + v, 0) / n, mid = n % 2 ? nets[(n - 1) / 2] : (nets[n / 2 - 1] + nets[n / 2]) / 2, all = ev.average_entry_score;
      const vs = me.net - avg, fig = (v, word) => `<div><b>${v}</b><span>${word}</span></div>`;
      put('scores', '', '', `<div class="four gstat">${fig(Math.round(avg), 'Group avg')}${fig(all || '–', 'FPL avg')}${fig(Math.round(mid), 'Median')}${fig(`<i class="${vs >= 0 ? 'gn' : 'rd'}">${vs >= 0 ? '+' : '−'}${Math.abs(Math.round(vs))}</i>`, 'You vs group')}</div>`
        + `${Charts.lolly(ms.slice().sort((x, y) => y.net - x.net).map(m => ({ ...named(m.id), value: m.net, tip: m.hits ? `${m.net} (−${m.hits})` : m.net })), { base: avg, refs: [['Group', avg], ...(all ? [['FPL', all, true]] : [])], room: 58 })}`);
    }

    // 5. Captains: what the armband brought, and in grey the best pick each had.
    const right = ms.filter(m => m.captain && m.best && m.captain.raw >= m.best.raw).length;
    // A row each: the manager, the captain's shirt and what he brought; the best they had beside it when it was better.
    const kit = id => { const x = rec.players[id]; return x ? Kits.shirt(x.t, x.y === 1) : ''; };
    put('calls', 'Captains', n > 1 ? `${right} of ${n} picked their best` : '', `<div class="capr caph"><b></b><span>Picked</span><span>Best ${n > 1 ? 'they' : 'you'} had</span></div>${ms.filter(m => m.captain).slice().sort((x, y) => y.captain.pts - x.captain.pts).map(m => {
      const twice = m.captain.raw ? m.captain.pts / m.captain.raw : 2, missed = m.best && m.best.raw > m.captain.raw;
      return `<div class="capr"><b class="dot" style="--c:${colour(m.id)}">${nm(m.id)}</b><div class="cc">${kit(m.captain.id)}<span data-min=".62">${pn(m.captain.id)}</span><em class="${m.captain.pts >= 16 ? 'hi' : m.captain.pts <= 4 ? 'lo' : ''}">${m.captain.pts}</em></div>${missed ? `<div class="cb2">${kit(m.best.id)}<span data-min=".62">${pn(m.best.id)}</span><em>${m.best.raw * twice}</em></div>` : '<div class="cb2 ok">Best pick</div>'}</div>`;
    }).join('')}`);

    // 6. Where the points came from: a part for each player, faded for the bench.
    put('scores', n > 1 ? 'Points by player' : '', '', Charts.stack(ms.map(m => ({ ...named(m.id), parts: m.lineup.filter(l => !l.bench).map(l => l.raw * Math.max(l.mult, 1)).sort((a, b) => b - a), rest: m.bench, tip: m.gross }))));

    // 6b. Hindsight: what a better armband, a better eleven and better moves would have added.
    const hind = Report.hindsight(rec);
    if (hind.some(x => x.total > 0)) put('calls', 'Hindsight', 'points left behind', `${Charts.split(hind.map(x => ({ ...named(x.id), parts: [x.captain, x.bench, x.transfers], tip: x.total })), ['var(--q1)', 'var(--q3)', 'var(--q5)'])}<p class="key"><i style="background:var(--q1)"></i>Captain<i style="background:var(--q3)"></i>Bench<i style="background:var(--q5)"></i>Transfers</p>`);

    // 7. The forecast against what happened.
    const fc = await A.archive.get('predict/' + gw), chk = fc && !fc.solo ? Report.check(rec, fc.res) : null;
    if (chk) {
      put('forecast', 'Expected and scored', `${chk.inside} of ${chk.rows.length} in range`, checked(chk.rows));
      const odd = [...chk.hauls, ...chk.blanks];
      if (odd.length) put('forecast', 'Biggest surprises', 'points against the forecast', Charts.diverge(odd.map(p => ({ name: (rec.players[p.id] || {}).n || '', value: p.by, color: p.by >= 0 ? 'var(--accent)' : 'var(--down)' }))));
    }

    // 9. Chips.
    const chips = ms.filter(m => m.chip);
    if (chips.length) put('calls', 'Chips played', '', `${chips.map(m => `<div class="lr">${nm(m.id)}<span>${CHIP[m.chip] || m.chip}</span><em>${m.worth != null ? signed(m.worth) : m.net}</em></div>`).join('')}`);

    // 10. Team of the week: the best eleven the group owned, or FPL's own.
    const mode = ui.totw === 'game' && rec.dream.length ? 'game' : 'group', best = mode === 'game' ? rec.dream.map(id => ({ id })) : Report.groupEleven(rec);
    xi = `<div class="tile xi rch"><div class="rct">Team of the week<span>${best.reduce((t, p) => t + rec.players[p.id].p, 0) + (skipper(rec, best) ? rec.players[skipper(rec, best).id].p : 0)} points</span></div>${rec.dream.length ? `<div class="seg" style="margin-bottom:10px"><button data-act="set" data-k="totw" data-v="group" class="${mode === 'group' ? 'on' : ''}">${n > 1 ? 'Your group’s players' : 'Your players'}</button><button data-act="set" data-k="totw" data-v="game" class="${mode === 'game' ? 'on' : ''}">The whole game</button></div>` : ''}${eleven(rec, best)}</div>`;

    if (n > 1) {
      // 12. Awards.
      const aw = Report.awards(rec).filter(a => AWARD[a.key]);
      // A row each: what it is and who got it, and under that what they did.
      const line = a => { const [k, c] = AWARD[a.key]; return `<div class="awr${a.ids.length > 1 ? ' tie' : ''}" style="--c:${c}"><i>${ri(k)}</i><b>${a.title}</b><span>${a.ids.length > 3 ? `${a.ids.length} managers` : a.ids.map(id => `<span><i class="mdot" style="background:${colour(id)}"></i>${nm(id)}</span>`).join('')}</span><small>${h(a.detail)}</small></div>`; };
      const group = (label, c, list) => list.length ? `<div class="agh" style="color:${c}">${label}</div><div class="awl" style="--c:${c}">${list.map(line).join('')}</div>` : '';
      if (aw.length) glory = `<div class="tile rch"><div class="rct">Awards</div>${group('Glory', 'var(--warn)', aw.filter(a => AWARD[a.key][2]))}${group('Shame', 'var(--down)', aw.filter(a => !AWARD[a.key][2]))}</div>`;
    }

    // Earlier gameweeks: who won, your score, and your place in the group after it.
    let list = '';
    if (done.length > 1) {
      const tot = Object.fromEntries(ms.map(m => [m.id, Object.fromEntries((rec.totals[m.id] || []).map(x => [x[0], x]))])), latest = done[done.length - 1];
      const net = (m, g) => A.wk(tot[m.id][g][2], tot[m.id][g][3]);
      const row = g => {
        const have = ms.filter(m => tot[m.id][g]), pill = `<b class="owp"><small>GW</small>${g}</b>`;
        if (!have.some(m => m.id === S.entry)) return `<a class="owr" href="#/report/${g}">${pill}<span></span><span></span></a>`;
        const best = Math.max(...have.map(m => net(m, g))), mine = net(me, g), won = n > 1 && mine === best;
        // Everyone level on the week's best score, you first.
        const wins = have.filter(m => net(m, g) === best).sort((a, b) => (b.id === S.entry) - (a.id === S.entry));
        const place = k => tot[S.entry][k] && have.every(m => tot[m.id][k]) ? FPL.places(have.map(m => [m.id, tot[m.id][k][1]]))[S.entry] : null, now = place(g), was = place(g - 1);
        const link = body => `<a class="owr${n < 2 ? ' solo' : ''}" href="#/report/${g}">${pill}${body}</a>`;
        if (n < 2) return link(`<p><i style="width:${(Math.max(0, mine) / scale * 100).toFixed(1)}%"></i></p><b>${mine}</b>`);
        // Gold marks one thing only: a week you won.
        return link(`<div>${wins.length > 3 ? `<span>${wins.length} tied</span>` : wins.map(m => `<span${m.id === S.entry ? ' class="g"' : ''}><i class="mdot" style="background:${colour(m.id)}"></i>${m.id === S.entry ? 'You' : nm(m.id)}</span>`).join('')}</div><em>${best}</em><b><u${won ? ' class="g"' : ''}>${mine}</u></b><strong>${now ? `${FPL.ordinal(now)}<s>${A.arrow(was ? was - now : 0)}</s>` : ''}</strong>`);
      };
      // A record holds the weeks up to its own gameweek, so later ones are listed from the latest report only.
      const shown = done.filter(g => g !== gw && (g < gw || gw === latest)).reverse();
      const scale = Math.max(1, ...shown.flatMap(g => ms.filter(m => tot[m.id][g]).map(m => net(m, g))));
      const later = gw !== latest ? `<a class="lr tall" href="#/report/${latest}" data-act="week">Latest report<span>Gameweek ${latest}</span></a>` : '';
      const mineWon = shown.filter(g => tot[S.entry][g] && ms.every(m => !tot[m.id][g] || net(m, g) <= net(me, g))).length;
      const heads = n > 1 && shown.length ? '<div class="owr owh"><span></span><span>Winner</span><em></em><b>You</b><strong>League</strong></div>' : '';
      if (shown.length || later) list = `<div class="tile rch"><div class="rct">Other gameweeks${heads ? `<span>You won ${mineWon} of ${shown.length}</span>` : ''}</div>${later}${heads}${shown.map(row).join('')}</div>`;
    }
    const gone = rec.lost && rec.lost.length ? `<p class="note">Data missing for ${rec.lost.map(id => h(who(id))).join(', ')}.</p>` : '';
    return lead(`Gameweek ${gw} report`) + top + glory + card('scores', 'Scores') + card('table', 'Table') + card('calls', 'Decisions') + card('forecast', 'Predictions') + xi + list + gone + '</div>';
  };
  // ---- Transfer planner ------------------------------------------------------------
  // Try swaps before making them on FPL: each of your fifteen against the players you could afford
  // in his place, by expected points over the next gameweek, or the next few. Nothing here goes to FPL.
  // Every player's expected points come from a short run of the same model for each gameweek.
  // The plan is kept on the phone (S.plan) until its gameweek starts or the moves are made for real.
  const plan = { gw: 0, moves: [] }; // [{ out, in }]
  const keepPlan = () => { S.plan = { entry: S.entry, gw: plan.gw, moves: plan.moves }; A.save(); };
  // The kept plan for a gameweek, without the moves this squad has already made.
  const planned = (gw, els, c) => { const k = S.plan; return k && k.gw === gw && k.entry === S.entry ? k.moves.filter(mv => els.includes(mv.out) && !els.includes(mv.in) && c.el[mv.in]) : []; };
  A.planned = planned;
  // The next gameweek's opponent as a small pill in the difficulty colour (H/A after it), each game of a double.
  A.opp = (c, team, gw) => { const games = (c.grid[team] || {})[gw] || [];
    return games.length ? games.map(g => `<i class="oppx" style="background:var(--f${g.fdr});color:var(--f${g.fdr}t)">${h((c.teams[g.opp] || {}).short_name || '')} ${g.home ? 'H' : 'A'}</i>`).join('') : '<i class="oppx">No game</i>'; };
  // The same opponents over several gameweeks: a column a week, a double's two matches one over the other.
  const ahead = (c, team, gws) => `<div class="wks" style="--n:${gws.length}">${gws.map(g => { const games = (c.grid[team] || {})[g] || [];
    return `<span>${games.length ? games.map(m => `<i style="background:var(--f${m.fdr});color:var(--f${m.fdr}t)">${h((c.teams[m.opp] || {}).short_name || '')}${gws.length < 5 ? `<small>${m.home ? 'H' : 'A'}</small>` : ''}</i>`).join('') : '<i>–</i>'}</span>`; }).join('')}</div>`;
  // Every player's expected points over the gameweeks asked for, a match at a time in short bursts so
  // the page stays alive; #planbar on the screen shows how far along it is. Answers null until they are
  // all in (the screen is then drawn again), after that points(id, gw). The next gameweek's points for
  // your own come from Predictions (xp).
  let pool = null;
  A.pool = (c, gws, xp = {}) => {
    const next = c.season.next.id, games = c.f.filter(f => gws.includes(f.event)).sort((a, b) => a.event - b.event), left = games.filter(f => !kept(c, f));
    if (!left.length) {
      const week = {};
      for (const f of games) { const got = kept(c, f), w = week[f.event] ||= {}; for (const id in got) w[id] = (w[id] || 0) + got[id]; }
      return (id, gw) => gw === next && xp[id] ? xp[id].mean : (week[gw] || {})[id] || 0;
    }
    const on = pool; pool = { key: basis(c), games, share: 1 - left.length / games.length };
    if (on) return null; // already at it: the burst under way carries on to the matches now wanted
    let sim = null, at = null;
    const burst = () => {
      const { games } = pool;
      if (pool.key !== basis(c)) { pool = null; A.soft(); return; } // fresher figures from FPL: start again from them
      const f = at || games.find(x => !kept(c, x));
      if (!f) { pool = null; A.archive.put('means', { ...means }).catch(() => {}); if (['plan', 'chips', 'compare'].includes(A.where().name)) A.soft(); return; }
      if (!at) { at = f; sim = matchRun(c, f.event, f); }
      sim.step(1000);
      if (sim.runs >= RUN(c, f.event)) { keep(f, sim); at = null; }
      pool.share = games.filter(x => kept(c, x)).length / games.length;
      const bar = document.getElementById('planbar');
      if (bar) bar.style.width = pool.share * 100 + '%';
      setTimeout(burst, 0);
    };
    // Kept on the phone too, so the next time the app is opened there is nothing to work out until FPL's figures change.
    A.archive.get('means').catch(() => null).then(was => { if (was && was.key === basis(c)) { kept(c, games[0]); Object.assign(means, was); } setTimeout(burst, 30); });
    return null;
  };
  A.poolBar = share => `<div class="run"><i id="planbar" style="width:${(share ?? (pool ? pool.share : 0)) * 100}%"></i></div>`;

  // Your squad as the planner has it: what each player sells for, the money in the bank, the free
  // transfers, and the planned moves made (each new player in the slot, and with the armband, of the
  // one he replaces). fc: A.expected's answer for the next gameweek.
  A.squadPlan = async (c, fc) => {
    const gw = c.season.next.id, m = fc.res.managers[0];
    const [hist, moves, now] = await Promise.all([get(`entry/${S.entry}/history/`), get(`entry/${S.entry}/transfers/`).catch(() => []), A.standing(c, S.entry).then(x => x.picks)]);
    const N = A.native, mt = N && N.team ? N.team() : null, tx = mt && mt.team && mt.team.transfers;
    const sold = Object.fromEntries(((mt && mt.team && mt.team.picks) || []).filter(p => p.selling_price != null).map(p => [p.element, p.selling_price]));
    const sell = { ...Object.fromEntries(Object.entries(FPL.sellingPrices(m.els, c.b.elements, moves, hist)).map(([id, p]) => [id, p.sell])), ...sold };
    const free = tx ? (tx.limit == null ? Infinity : Math.max(0, tx.limit - (tx.made || 0))) : FPL.freeTransfers(hist) ?? 1;
    const bank0 = tx && tx.bank != null ? tx.bank : (now.entry_history || {}).bank || 0;
    plan.gw = gw; plan.moves = planned(gw, m.els, c);
    const slot = m.els.map((id, i) => ({ id, i, mult: id === m.captain ? 2 : i > 10 ? 0.1 : 1, cost: sell[id] ?? (c.el[id] || {}).now_cost }));
    for (const mv of plan.moves) { const x = slot.find(q => q.id === mv.out); if (x) { x.id = mv.in; x.cost = c.el[mv.in].now_cost; x.new = true; } }
    const bank = bank0 + plan.moves.reduce((t, mv) => t + (sell[mv.out] ?? c.el[mv.out].now_cost) - c.el[mv.in].now_cost, 0);
    // Whether a player could come in for one of these: his position, the money, and three from a club.
    const fits = (out, e) => e.element_type === c.typeOf[out.id] && !slot.some(q => q.id === e.id) && e.now_cost <= bank + out.cost && slot.filter(q => q !== out && c.el[q.id] && c.el[q.id].team === e.team).length < 3;
    return { gw, m, hist, free, slot, bank, moves: plan.moves, fits };
  };

  screens.plan = async ([raw]) => {
    const c = await core(), s = c.season, back = ['#/team/next', 'Team'];
    if (!s.current || !s.next || !c.ahead) return head('Plan transfers', { back }) + `<div class="pad"><div class="tile"><p class="lead" style="padding:0">${s.next ? 'Plans open once the gameweek is over.' : 'No gameweeks left this season.'}</p></div></div>`;
    const rec = await A.expected(c);
    if (!rec) return head('Plan transfers', { back }) + `<div class="pad">${running(s.next.id)}</div>`;
    const { gw, m, free, slot, bank, fits } = await A.squadPlan(c, rec), xp = FPL.byId(rec.res.players);
    // How far ahead: this gameweek alone, or the next three or five (fewer when the season runs out).
    const weeksLeft = c.b.events.filter(e => e.id >= gw).length, spans = [...new Set([1, 3, 5].map(n => Math.min(n, weeksLeft)))];
    const span = spans.includes(S.planSpan) ? S.planSpan : S.planSpan > weeksLeft ? weeksLeft : spans[Math.min(1, spans.length - 1)], gws = Array.from({ length: span }, (_, i) => gw + i);
    const points = A.pool(c, gws, xp), ready = !!points, xpts = (id, g) => points ? points(id, g) : g === gw && xp[id] ? xp[id].mean : 0;
    // A player's points over the weeks in view.
    const sum = id => gws.reduce((t, g) => t + xpts(id, g), 0);
    const gain = mv => ready ? sum(mv.in) - sum(mv.out) : 0, next = mv => ready ? xpts(mv.in, gw) - xpts(mv.out, gw) : 0;
    // After the next gameweek the team isn't picked yet, so each week counts its best eleven and captain.
    const later = els => ready ? gws.slice(1).reduce((t, g) => t + Report.squadWorth(els.map(id => ({ id, type: c.typeOf[id], points: xpts(id, g) }))), 0) : 0;
    const after = later(m.els);
    const hits = Number.isFinite(free) ? Math.max(0, plan.moves.length - free) * 4 : 0;
    const change = plan.moves.reduce((t, mv) => t + next(mv) * slot.find(q => q.id === mv.in).mult, 0) + later(slot.map(q => q.id)) - after - hits;
    const one = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
    const wait = !ready ? `<div class="tile"><div class="ct">Working out every player</div>${A.poolBar()}</div>` : '';

    const look = spans.length > 1 ? `<div class="seg">${spans.map(n => `<button data-act="plan-span" data-n="${n}" class="${n === span ? 'on' : ''}">${n} week${n > 1 ? 's' : ''}</button>`).join('')}</div>` : '';
    // A row's player: with one gameweek in view his price and opponent, with several a column for each.
    const row = (e, price, tag, strong) => span === 1 ? A.pl(c, e, `${price}${tag} ${A.opp(c, e.team, gw)}`, strong)
      : A.pl(c, e, ahead(c, e.team, gws), strong).replace(/(<div class="n"[^>]*>)(.*?)<\/div>/, `$1$2<small>${price}</small></div>`);

    // One of yours picked: the players who could come in for him, best first.
    const out = Number(raw) && slot.find(q => q.id === Number(raw));
    if (out) {
      const e = c.el[out.id], budget = bank + out.cost;
      const list = ready ? c.b.elements.filter(x => x.minutes > 0 && !x.removed && fits(out, x)).sort((a, b) => sum(b.id) - sum(a.id)).slice(0, 12) : [];
      const base = sum(out.id);
      const tiles = `<div class="three"><div class="st s"><b>${ready || span === 1 ? sum(out.id).toFixed(1) : '–'}</b><span>Expected</span></div><div class="st s"><b>${FPL.money(budget)}</b><span>To spend</span></div><div class="st s"><b>${FPL.money(out.cost)}</b><span>Sells for</span></div></div>`;
      // A row opens the two side by side; its + puts him straight in the plan.
      const rows = list.map(x => { const d = sum(x.id) - base; return `<div class="tr"><a href="#/compare/${out.id}/${x.id}">${row(x, FPL.money(x.now_cost), '')}<div class="v">${sum(x.id).toFixed(1)}<small style="color:var(--${d >= 0 ? 'accent' : 'down'})">${one(d)}</small></div></a><button class="add" data-act="plan-pick" data-out="${out.id}" data-in="${x.id}" aria-label="Plan ${h(x.web_name)}"></button></div>`; }).join('');
      return head(e.web_name, { back: ['#/plan', 'Plan'], sub: 'Replace' }) + `<div class="pad">${look}${tiles}${wait}${ready ? `<div class="tile pln pck"><div class="ct">In his place<span>expected</span></div>${rows || '<p class="lead" style="padding:8px 0">Nobody fits the budget.</p>'}</div>` : ''}</div>`;
    }

    const newX = m.mean + after + change;
    const tiles = `<div class="three"><div class="st s"><b>${ready || span === 1 ? newX.toFixed(1) : '–'}</b><span>Expected</span></div><div class="st s"><b style="color:${plan.moves.length && ready ? `var(--${change >= 0 ? 'accent' : 'down'})` : 'inherit'}">${plan.moves.length && ready ? one(change) : '–'}</b><span>Change</span></div><div class="st s"><b${bank < 0 ? ' style="color:var(--down)"' : ''}>${FPL.money(bank)}m</b><span>Bank</span></div></div>`;
    const left = Number.isFinite(free) ? Math.max(0, free - plan.moves.length) : '∞';
    const made = plan.moves.length ? `<div class="tile pls"><div class="ct">Your plan<span>${hits ? `−${hits} hit` : `${left} free left`}</span></div>${plan.moves.map((mv, i) => `<a data-act="plan-undo" data-i="${i}" aria-label="Undo">${A.swap(c, { in: mv.in, out: mv.out, gain: ready ? Number(gain(mv).toFixed(1)) : null })}<i class="plx"></i></a>`).join('')}</div>` : '';
    const TYPES = [[1, 'Goalkeepers'], [2, 'Defenders'], [3, 'Midfielders'], [4, 'Forwards']];
    const squad = [...TYPES.map(([t, label]) => [q => q.i <= 10 && c.typeOf[q.id] === t, label]), [q => q.i > 10, 'Bench']].map(([keep, label]) => { const rows = slot.filter(keep).sort((a, b) => a.i > 10 ? a.i - b.i : sum(b.id) - sum(a.id)); if (!rows.length) return '';
      return `<div class="bnl">${label}</div>` + rows.map(q => { const e = c.el[q.id]; return `<a class="tr${q.i > 10 ? ' dim' : ''}" href="#/plan/${q.id}">${row(e, FPL.money(q.cost), q.mult === 2 ? ' · Captain' : '', q.new)}<div class="v">${ready || span === 1 ? sum(q.id).toFixed(1) : ''}</div></a>`; }).join(''); }).join('');
    return head('Plan transfers', { back, sub: span > 1 ? `Gameweeks ${gw}–${gws[span - 1]}` : 'Gameweek ' + gw }) + `<div class="pad">${look}${tiles}${wait}${made}<div class="tile pln"><div class="ct">Your squad<span>expected</span></div>${squad}</div></div>`;
  };
  acts['plan-pick'] = el => {
    const out = Number(el.dataset.out), inn = Number(el.dataset.in), was = plan.moves.find(mv => mv.in === out);
    const back = plan.moves.find(mv => mv.out === inn && mv !== was); // one of yours, sold earlier in the plan and wanted again
    if (was && was.out === inn) plan.moves.splice(plan.moves.indexOf(was), 1);
    // He stays after all, so whoever took his place comes in for this one instead: one move, not two.
    else if (back) { back.out = was ? was.out : out; if (was) plan.moves.splice(plan.moves.indexOf(was), 1); }
    else if (was) was.in = inn;
    else plan.moves.push({ out, in: inn });
    keepPlan();
    A.buzz && A.buzz(); A.backTo('#/plan');
  };
  acts['plan-undo'] = el => { plan.moves.splice(Number(el.dataset.i), 1); keepPlan(); A.draw(); };
  acts['plan-span'] = el => { S.planSpan = Number(el.dataset.n); A.save(); A.draw(); };
})();
