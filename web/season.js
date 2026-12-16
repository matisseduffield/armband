// "Your season" under More: the season looked back on. Your points against the
// group's and everyone's, your rank and your place, what each transfer brought
// and what each chip was worth.
(function () {
  'use strict';
  const A = App, { S, ui, get, core, h, head, num, who, screens, acts } = A;
  const back = ['#/more', 'More'];
  const CHIP = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  const weeksWord = n => n === 1 ? '1 gameweek' : n + ' gameweeks';
  const missing = `<p class="lead" style="padding:0">Data missing. FPL isn’t answering for this right now.</p>`;

  screens.season = async () => {
    const c = await core(), me = S.entry, ids = A.everyone();
    const all = await Promise.all(ids.map(id => get(`entry/${id}/history/`).then(x => ({ id, weeks: x.current || [], chips: x.chips || [] }), () => null)));
    const mine = all[0];
    if (!mine) throw { code: 'unavailable' };
    const weeks = mine.weeks, top = head('Your season', { back });
    if (!weeks.length) return top + `<div class="pad"><div class="tile"><p class="lead" style="padding:0">Nothing to look back on yet. This fills in after your first gameweek.</p></div></div>`;
    const gws = weeks.map(w => w.event), last = weeks[weeks.length - 1], others = all.filter(Boolean);

    // ---- Points each gameweek, against the group and everyone ----
    const of = (x, g, key) => { const w = x.weeks.find(v => v.event === g); return w ? w[key] : null; };
    const groupAvg = gws.map(g => { const v = others.map(x => of(x, g, 'points')).filter(p => p != null); return v.length > 1 ? v.reduce((a, b) => a + b, 0) / v.length : null; });
    const gameAvg = gws.map(g => { const e = c.b.events.find(v => v.id === g); return e && e.average_entry_score ? e.average_entry_score : null; });
    const pts = weeks.map(w => w.points), peak = Math.max(...pts, ...groupAvg.filter(v => v != null), ...gameAvg.filter(v => v != null), 1);
    const step = [10, 20, 25, 30, 40, 50, 60, 80, 100].find(st => st * 3 >= peak) || Math.ceil(peak / 3);
    const series = [{ name: 'Everyone', values: gameAvg, color: 'var(--faint)', dash: true }];
    if (others.length > 1) series.push({ name: 'Group', values: groupAvg, color: 'var(--muted)' });
    series.push({ name: 'You', values: pts, color: 'var(--m1)', bold: true, width: 3 });
    const beat = avg => weeks.filter((w, i) => avg[i] != null && w.points > avg[i]).length, counted = avg => avg.filter(v => v != null).length;
    const take = others.length > 1 && counted(groupAvg)
      ? `Above the group’s average in ${beat(groupAvg)} of ${counted(groupAvg)} gameweeks, and above everyone’s in ${beat(gameAvg)}.`
      : counted(gameAvg) ? `Above everyone’s average in ${beat(gameAvg)} of ${counted(gameAvg)} gameweeks.` : '';
    const points = `<div class="tile"><div class="ct">Points each gameweek<span>${num(last.total_points)} in all</span></div>${Charts.lines(series, { top: step * 3, bot: 0, ticks: [0, step, step * 2, step * 3], labels: gws, h: 160, gut: 62 })}${take ? `<p class="take">${take}</p>` : ''}</div>`;

    // ---- Overall rank, on a scale where each step is ten times the one before ----
    let rank = '';
    const ranked = weeks.filter(w => w.overall_rank);
    if (ranked.length > 1) {
      const marks = [];
      for (let k = 0; k <= 7; k++) for (const m of [1, 2, 5]) marks.push(m * 10 ** k);
      const lo = Math.min(...ranked.map(w => w.overall_rank)), hi = Math.max(...ranked.map(w => w.overall_rank));
      const a = Math.max(0, marks.findLastIndex(v => v <= lo)), b = marks.findIndex(v => v >= hi), span = marks.slice(a, (b < 0 ? marks.length - 1 : b) + 1);
      const ticks = span.length > 5 ? span.filter((v, i) => i === 0 || i === span.length - 1 || String(v)[0] === '1') : span;
      const best = ranked.reduce((p, w) => w.overall_rank < p.overall_rank ? w : p);
      rank = `<div class="tile"><div class="ct">Overall rank<span>best ${FPL.short(best.overall_rank)}, Gameweek ${best.event}</span></div>${Charts.lines([{ name: FPL.short(last.overall_rank), values: weeks.map(w => w.overall_rank ? Math.log10(w.overall_rank) : null), color: 'var(--m1)', bold: true, width: 3 }],
        { top: Math.log10(span[0]), bot: Math.log10(span[span.length - 1]), ticks: ticks.map(Math.log10), fmt: v => FPL.short(Math.round(10 ** v)), labels: gws, h: 150, x0: 40, gut: 50 })}</div>`;
    }

    // ---- Place in the group after each gameweek ----
    let place = '';
    if (others.length > 1) {
      const at = gws.map(g => { const t = others.map(x => [x.id, of(x, g, 'total_points')]).filter(v => v[1] != null); return t.length > 1 ? FPL.places(t)[me] : null; });
      const n = others.length, now = at[at.length - 1], led = at.filter(v => v === 1).length;
      if (now) place = `<div class="tile"><div class="ct">Place in the group<span>${led ? `top after ${weeksWord(led)}` : 'yet to lead'}</span></div>${Charts.lines([{ name: FPL.ordinal(now), values: at, color: 'var(--m1)', bold: true, width: 3 }],
        { top: 1, bot: n, ticks: [...Array(n)].map((_, i) => i + 1), labels: gws, step: true, h: Math.max(110, 34 + n * 16), gut: 50 })}</div>`;
    }

    // ---- Transfers: what each one brought ----
    let moves = null;
    try { moves = await get(`entry/${me}/transfers/`); } catch { /* said below */ }
    let transfers = `<div class="tile"><div class="ct">Transfers</div>${missing}</div>`;
    if (moves) {
      const freeHits = mine.chips.filter(x => x.name === 'freehit').map(x => x.event);
      const people = [...new Set(moves.flatMap(t => [t.element_in, t.element_out]))], scored = {};
      await Promise.all(people.map(id => get(`element-summary/${id}/`, 1800).then(x => { const by = {}; for (const r of x.history || []) by[r.round] = (by[r.round] || 0) + r.total_points; scored[id] = by; }, () => { /* that move says so */ })));
      const list = FPL.transferGains(moves, freeHits, (id, g) => (scored[id] || {})[g] || 0, last.event).reverse();
      const known = list.filter(m => m.weeks && scored[m.in] && scored[m.out]), sum = known.reduce((a, m) => a + m.gain, 0), cost = weeks.reduce((a, w) => a + (w.event_transfers_cost || 0), 0);
      const widest = Math.max(1, ...known.map(m => Math.abs(m.gain))), name = id => h((c.el[id] || {}).web_name || 'Player');
      const row = m => {
        const ok = scored[m.in] && scored[m.out], w = ok && m.weeks ? Math.max(Math.abs(m.gain) / widest * 50, m.gain ? 3 : 0) : 0;
        return `<div class="mv"><div><b>${name(m.in)}</b><small>for ${name(m.out)} · GW${m.gw}${m.weeks > 1 ? ', ' + m.weeks + ' weeks' : ''}</small></div>`
          + `<div class="dv">${w ? `<i class="${m.gain > 0 ? 'p' : 'n'}" style="width:${w.toFixed(1)}%"></i>` : ''}</div><em>${!ok ? '–' : m.weeks ? signed(m.gain) : 'To come'}</em></div>`;
      };
      const n = ui.movesN || 8, bestMove = known.slice().sort((a, b) => b.gain - a.gain)[0];
      const say = !list.length ? '' : `${list.length === 1 ? 'One move' : list.length + ' moves'}${cost ? `, with ${cost} points spent on extra ones` : ''}.${bestMove && bestMove.gain > 0 ? ` Best: ${name(bestMove.in)} for ${name(bestMove.out)}, ${signed(bestMove.gain)} over ${weeksWord(bestMove.weeks)}.` : ''}`;
      transfers = `<div class="tile"><div class="ct">Transfers${known.length ? `<span>${signed(sum)} against the players sold</span>` : ''}</div>`
        + (list.length ? list.slice(0, n).map(row).join('') + (list.length > n ? `<button class="btn quiet sm" data-act="moves-more">Show all ${list.length}</button>` : '') + `<p class="take">${say}</p>` : `<p class="lead" style="padding:0">No transfers made yet.</p>`) + `</div>`;
    }

    // ---- Chips: what each one was worth ----
    const used = mine.chips.slice().sort((a, b) => a.event - b.event);
    const worth = await Promise.all(used.map(async x => {
      if (!CHIP[x.name] || x.name === 'wildcard') return null;
      try {
        const g = await A.gameweek(x.event, [me]), r = g.rows[0];
        if (r.missing) return undefined;
        let old = null;
        if (x.name === 'freehit' && x.event > 1) {
          const prev = await get(`entry/${me}/event/${x.event - 1}/picks/`, 3600);
          old = FPL.managerLive({ ...prev, active_chip: null, automatic_subs: [] }, g.players, c.typeOf);
        }
        const v = FPL.chipWorth(x.name, r.m, g.players, old);
        if (v == null) return undefined;
        const three = x.name === '3xc' && r.m.lineup.find(l => l.mult === 3);
        return { v, note: x.name === 'bboost' ? 'from the bench' : x.name === '3xc' ? (three ? `more from ${(c.el[three.id] || {}).web_name || 'the captain'}` : 'the captain didn’t play') : 'against the squad it replaced' };
      } catch { return undefined; }
    }));
    const chips = `<div class="tile"><div class="ct">Chips played</div>${used.length ? used.map((x, i) => {
      const w = worth[i];
      return `<div class="mv chip"><div><b>${CHIP[x.name] || h(x.name)}</b><small>Gameweek ${x.event}${w ? ' · ' + h(w.note) : w === undefined ? ' · data missing' : ''}</small></div><em>${w ? signed(w.v) : ''}</em></div>`;
    }).join('') : `<p class="lead" style="padding:0">None played yet.</p>`}</div>`;

    const grp = others.length > 1 ? FPL.places(others.filter(x => x.weeks.length).map(x => [x.id, x.weeks[x.weeks.length - 1].total_points]))[me] : null;
    const tiles = `<div class="three"><div class="st"><b>${num(last.total_points)}</b><span>Points</span></div><div class="st"><b>${FPL.short(last.overall_rank)}</b><span>Overall</span></div><div class="st"><b>${grp ? FPL.ordinal(grp) : last.points}</b><span>${grp ? 'In the group' : 'GW' + last.event}</span></div></div>`;
    return top + `<div class="pad">${tiles}${points}${rank}${place}${transfers}${chips}<p class="note">A transfer is measured by what the player you bought scored while you kept him, against the player you sold over the same gameweeks.</p></div>`;
  };
  acts['moves-more'] = () => { ui.movesN = 999; A.draw(); };
})();
