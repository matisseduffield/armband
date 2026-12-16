// The gameweek screens under the League tab: the forecast before a gameweek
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
  const top = (c, over) => head(S.league ? S.league.name : 'League', { over });
  // "‹ Gameweek 16 ›", with an arrow only where there is another gameweek to go to.
  const chooser = (route, gw, all) => {
    const at = all.indexOf(gw), link = (to, mark) => to != null ? `<a href="#/${route}/${to}" data-act="week">${mark}</a>` : '<i></i>';
    return `<div class="wk">${link(all[at - 1], '‹')}<b>Gameweek ${gw}</b>${link(all[at + 1], '›')}</div>`;
  };
  // Moving between gameweeks replaces the screen, so Back still leaves in one step.
  acts.week = el => { location.replace(el.getAttribute('href')); };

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
  const running = gw => `<div class="tile"><div class="ct">Playing Gameweek ${gw}<span>${RUNS.toLocaleString('en-AU')} times</span></div><div class="run"><i id="runbar" style="width:${job ? job.sim.runs / RUNS * 100 : 0}%"></i></div></div>`;

  // The forecast for the gameweek that is on or next: { rec } when there is one to
  // show, { wait } while it is being played, { missing: code } when FPL can't say
  // who is in the squads. solo: before the deadline, your own squad alone.
  async function forecast(c, gw, solo) {
    const s = c.season, ids = solo ? [S.entry] : A.everyone(), from = solo ? s.current.id : gw;
    const got = await Promise.all(ids.map(id => get(`entry/${id}/event/${from}/picks/`, solo ? 3600 : 120).then(picks => ({ id, picks }), e => ({ id, lost: e.code || 'unavailable' }))));
    const me = got.find(x => x.id === S.entry);
    if (me.lost) return { missing: me.lost };
    const have = got.filter(x => !x.lost).map(x => solo
      // Last gameweek's fifteen, with that week's chip and hits left behind.
      ? { id: x.id, before: (x.picks.entry_history || {}).total_points || 0, picks: { ...x.picks, active_chip: null, entry_history: {} } } : x);
    const mgrs = Predict.squads(have, c.typeOf), mod = Predict.model(c.b, c.f, gw, mgrs.flatMap(m => m.els));
    const inputs = (solo ? 'solo:' : '') + Predict.inputs(mod, mgrs, c.b), began = c.f.some(f => f.event === gw && f.started);
    const lost = got.filter(x => x.lost).map(x => x.id);
    let rec = made[gw] || (solo ? null : await A.archive.get('predict/' + gw));
    // Once a match has kicked off the forecast stands as it was; before that, a
    // change of squads or team news plays it again.
    if (rec && (rec.inputs === inputs || (began && !rec.solo))) { made[gw] = rec; return { rec, lost }; }
    if (!mod.matches.length) return { missing: 'nogames' };
    play(gw + ':' + inputs, mod, mgrs, Predict.seedFor(gw, mgrs.map(m => m.id)), res => {
      made[gw] = { gw, at: Date.now(), inputs, solo: !!solo, late: began, res };
      if (!solo) A.archive.put('predict/' + gw, made[gw]);
      if (A.where().name === 'predict') A.draw();
    });
    return { wait: true };
  }

  screens.predict = async ([asked]) => {
    const c = await core(), s = c.season;
    const kept = (await A.archive.names('predict/')).map(n => Number(n.split('/')[1])).filter(Boolean);
    // The gameweek being played is forecast in full; between gameweeks, the next one from your own squad.
    const active = c.playing ? s.current.id : s.current && s.next ? s.next.id : null, solo = !c.playing;
    const all = [...new Set([...kept, ...(active ? [active] : [])])].sort((a, b) => a - b);
    const gw = Number(asked) && all.includes(Number(asked)) ? Number(asked) : active || all[all.length - 1];
    const lead = top(c, gw ? `Gameweek ${gw} forecast` : '') + `<div class="pad">${A.leagueTabs('predict')}`;
    if (!gw) return lead + `<div class="tile"><p class="lead" style="padding:0">The season hasn’t started. The first forecast comes after the first deadline.</p></div></div>`;
    const pick = all.length > 1 ? chooser('predict', gw, all) : '';

    let f;
    if (gw === active) f = await forecast(c, gw, solo); else f = { rec: await A.archive.get('predict/' + gw) };
    if (f.missing) return lead + pick + `<div class="tile"><div class="ct">Data missing</div><p class="lead" style="padding:0">${f.missing === 'nogames' ? `No matches are set for Gameweek ${gw}.` : A.missing(f.missing)}</p></div><button class="btn quiet" data-act="retry">Try again</button></div>`;
    if (f.wait) return lead + pick + running(gw) + `<p class="note">${NOTE}</p></div>`;
    if (!f.rec) return lead + pick + `<div class="tile"><p class="lead" style="padding:0">No forecast was kept for Gameweek ${gw}.</p></div></div>`;
    return lead + pick + (f.rec.solo ? alone(c, f.rec) : full(c, f.rec, f.lost || [])) + '</div>';
  };

  const stats = m => `<div class="three"><div class="st"><b>${Math.round(m.mean)}</b><span>Expected</span></div><div class="st"><b>${m.low}–${m.high}</b><span>Likely range</span></div>`;
  const foot = (rec, more) => `<p class="note">${more ? more + ' ' : ''}${NOTE} Played ${rec.res.runs.toLocaleString('en-AU')} times on ${parts(rec.at).day}, ${parts(rec.at).time}${rec.late ? ', after the gameweek had begun' : ''}.</p>`;
  const nameOf = (c, id) => (c.el[id] || { web_name: 'Player ' + id }).web_name;

  // Before the deadline: your own squad, player by player.
  function alone(c, rec) {
    const m = rec.res.managers[0], by = FPL.byId(rec.res.players);
    const rows = m.els.map((id, i) => ({ id, i, mean: (by[id] || { mean: 0 }).mean })).sort((a, b) => (a.i > 10) - (b.i > 10) || b.mean - a.mean);
    const bars = Charts.bars(rows.map(r => ({ name: nameOf(c, r.id) + (r.id === m.captain ? ' (C)' : ''), value: r.mean, tip: r.mean.toFixed(1), color: r.i > 10 ? 'var(--faint)' : 'var(--m1)', bold: r.id === m.captain })), { x0: 104, rh: 24 });
    return stats(m) + `<div class="st"><b>${nameOf(c, m.captain)}</b><span>Captain</span></div></div>`
      + `<div class="tile"><div class="ct">Your players<span>expected points</span></div>${bars}</div>`
      + foot(rec, `Your squad as it stood at the Gameweek ${rec.gw - 1} deadline, bench in grey. Everyone else’s teams show once the Gameweek ${rec.gw} deadline passes.`);
  }

  // After the deadline: everyone you track.
  function full(c, rec, lost) {
    const res = rec.res, ms = res.managers.slice().sort((a, b) => b.mean - a.mean), me = res.managers.find(m => m.id === S.entry);
    if (!me) return `<div class="tile"><p class="lead" style="padding:0">This forecast was made for a different group.</p></div>`;
    const read = Predict.reading(res, S.entry), by = FPL.byId(res.players), n = ms.length;
    let out = stats(me) + `<div class="st"><b>${n > 1 ? pct(me.top) : nameOf(c, me.captain)}</b><span>${n > 1 ? 'Top score' : 'Captain'}</span></div></div>`;
    out += `<div class="tile"><div class="ct">Expected points<span>8 runs in 10 land in the bar</span></div>${Charts.ranges(ms.map(m => ({ ...named(m.id), lo: m.low, hi: m.high, mid: m.mean })))}</div>`;
    if (n > 1) {
      out += `<div class="tile"><div class="ct">Chance of the top score</div>${Charts.bars(ms.slice().sort((a, b) => b.top - a.top).map(m => ({ ...named(m.id), value: Math.round(m.top * 1000) / 10, tip: pct(m.top) })), { room: 44 })}</div>`;
      const rivals = ms.filter(m => m.id !== S.entry);
      out += `<div class="cap" style="padding:4px 10px 0">Your chance to out-score</div><div class="three">${rivals.map(m => `<div class="st s"><b>${pct(me.beats[m.id])}</b><span>${h(who(m.id))}</span></div>`).join('')}</div>`;
      // The table once the gameweek is over: the chance of each place, counted among the group.
      const order = res.managers.slice().sort((a, b) => a.places.reduce((t, p, i) => t + p * i, 0) - b.places.reduce((t, p, i) => t + p * i, 0));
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
    const gone = lost.length ? `FPL has no squad yet for ${lost.map(id => who(id)).join(', ')}.` : '';
    return out + foot(rec, gone);
  }
})();
