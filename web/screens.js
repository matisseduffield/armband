// The five main screens (Home, Team, Live, League, a manager's page) and the
// set-up steps. Each screen is a function that answers the page as text; app.js
// calls it, and calls it again when fresher data lands.
(function () {
  'use strict';
  const A = App, { S, ui, get, core, h, head, num, who, colour, parts, arrow, flag, screens, acts } = A;
  const CHIP = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
  const STATE = { locked: 'Locked', live: 'Live', provisional: 'Bonus pending' };
  const early = title => head(title) + `<div class="pad"><div class="tile"><p class="lead" style="padding:0">The season hasn’t started. This fills in after the first deadline.</p></div></div>`;
  const lost = code => `<div class="tile"><div class="ct">Data missing</div><p class="lead" style="padding:0">${A.missing(code)}</p></div>`;
  const pips = (lineup, players) => `<span class="pips">${lineup.filter(r => !r.bench).map(r => { const st = (players[r.id] || {}).state; return `<i class="${st === 'on' ? 'l' : st === 'todo' ? 'o' : ''}"></i>`; }).join('')}</span>`;

  // "7 played, 2 playing, 2 to play", leaving out whatever is none.
  const progress = m => [[m.played - m.on, 'played'], [m.on, 'playing'], [m.left, 'to play']].filter(x => x[0] > 0).map(x => x.join(' ')).join(', ');

  // Fifteen players laid out as a pitch and a bench. under(player, row) is what goes below each name.
  function pitch(c, lineup, under) {
    const card = r => {
      const e = c.el[r.id];
      if (!e) return '';
      return `<a class="pl${r.out ? ' off' : ''}" href="#/player/${e.id}">${Kits.shirt(c.teams[e.team].short_name, e.element_type === 1)}<div class="nm"><span>${h(e.web_name)}</span>${r.role ? `<b>(${r.role})</b>` : ''}</div>${under(e, r)}</a>`;
    };
    const on = lineup.filter(r => !r.bench), off = lineup.filter(r => r.bench);
    return `<div class="pitch">${[1, 2, 3, 4].map(t => `<div class="prow">${on.filter(r => r.type === t).map(card).join('')}</div>`).join('')}</div>`
      + (off.length ? `<div class="bench"><div class="prow">${off.map(card).join('')}</div></div>` : '');
  }
  const scored = players => (e, r) => { const p = players[e.id] || { points: 0, state: 'blank' }; return `<div class="pts"${p.state === 'on' ? ' style="color:var(--accent)"' : ''}>${p.state === 'todo' ? '–' : r.bench ? p.points : p.points * r.mult}</div>`; };

  // ---- Home ------------------------------------------------------------------
  screens.home = async () => {
    const c = await core(), s = c.season;
    const [entry, hist] = await Promise.all([get(`entry/${S.entry}/`), get(`entry/${S.entry}/history/`)]);
    const weeks = hist.current || [], last = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];
    // Your place among the people you track; with nobody tracked, your place in the league itself.
    const lg = S.league && ((entry.leagues || {}).classic || []).find(l => l.id === S.league.id);
    const grp = S.tracked.length ? await A.group() : [], mine = grp.find(r => r.id === S.entry && !r.lost) || null;
    const place = mine ? [mine.place, mine.was] : lg && lg.entry_rank ? [lg.entry_rank, lg.entry_last_rank] : null;
    const done = c.b.events.filter(e => e.finished && e.average_entry_score);
    const avg = done.length ? Math.round(done.reduce((a, e) => a + e.average_entry_score, 0) / done.length) : null;

    let top = '', squad = [];
    if (c.playing) {
      const g = await A.gameweek(s.current.id, [S.entry]), me = g.rows[0];
      top += me.missing ? lost(me.missing) : `<a class="tile" href="#/live"><div class="cap">Gameweek ${s.current.id}<span${s.status === 'live' ? ' style="color:var(--accent)"' : ''}>${STATE[s.status]}</span></div><div class="hero" style="margin-top:8px"><b>${me.m.points}</b><span>${pips(me.m.lineup, g.players)}<br>${progress(me.m)}</span></div></a>`;
      if (!me.missing) squad = me.picks.picks.map(p => p.element);
      // The forecast, once it has been played (the Forecast screen plays it).
      const fc = await A.archive.get('predict/' + s.current.id), mine = fc && fc.res.managers.find(m => m.id === S.entry);
      top += `<a class="tile slim" href="#/predict"><div class="lr tall">Forecast<span>${mine ? `${Math.round(mine.mean)} expected, likely ${mine.low}–${mine.high}` : 'See how the week is set'}</span></div></a>`;
    } else if (s.current) {
      try { squad = (await get(`entry/${S.entry}/event/${s.current.id}/picks/`, 3600)).picks.map(p => p.element); } catch { /* the news tile is left out */ }
    }
    if (s.next && s.deadline) {
      const at = parts(s.deadline);
      top += `<a class="tile" href="#/team"><div class="cap">Gameweek ${s.next.id} deadline</div><div class="cdrow"><div class="cd" data-until="${s.deadline}"></div><div class="when"><b>${at.day}</b><br>${at.time}</div></div></a>`;
    }
    // Between gameweeks: the report on the one just gone.
    if (!c.playing && s.current && s.current.finished) {
      const won = grp.filter(r => !r.lost && r.gw != null).sort((a, b) => b.gw - a.gw)[0];
      top += `<a class="tile slim" href="#/report"><div class="lr tall">Gameweek ${s.current.id} report<span>${won ? (won.id === S.entry ? 'You won the week' : h(who(won.id)) + ' won the week') : 'Ready'}</span></div></a>`;
    }

    const tiles = last ? `<div class="three"><div class="st"><b>${last.points}</b><span>GW${last.event}</span></div>`
      + `<div class="st"><b>${FPL.short(last.overall_rank)}${arrow(prev ? prev.overall_rank - last.overall_rank : 0)}</b><span>Overall</span></div>`
      + `<div class="st"><b>${place ? FPL.ordinal(place[0]) + arrow(place[1] ? place[1] - place[0] : 0) : '–'}</b><span>League</span></div></div>` : '';
    const chart = weeks.length ? `<div class="tile"><div class="ct">Your points<span>${num(last.total_points)} in all</span></div>${Charts.columns(weeks.map(w => w.points), { labels: weeks.map(w => w.event), hi: weeks.length - 1, label: true, ref: avg != null ? ['Average', avg] : null })}</div>` : '';

    const soon = c.f.filter(f => f.kickoff_time && !f.started).sort((a, b) => Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time)).slice(0, 4);
    const kicks = soon.length ? `<a class="tile" href="#/fixtures"><div class="ct">Next kick-offs</div>${soon.map(f => { const at = parts(f.kickoff_time); return `<div class="lr">${h(c.teams[f.team_h].short_name)} v ${h(c.teams[f.team_a].short_name)}<span>${at.weekday} ${at.time}</span></div>`; }).join('')}</a>` : '';

    const hurt = squad.map(id => c.el[id]).filter(e => e && flag(e));
    const news = hurt.length ? `<a class="tile" href="#/news"><div class="ct">Your squad</div>${hurt.map(e => `<div class="lr">${h(e.web_name)}<span class="clip">${h(String(e.news || '').split(' - ')[0])}</span><em style="color:var(--warn)">${flag(e)}</em></div>`).join('')}</a>` : '';

    return head(S.me ? S.me.team : 'Fantasy Sidekick', { over: S.league ? S.league.name : '' }) + `<div class="pad">${top}${tiles}${chart}${kicks}${news}</div>`;
  };

  // ---- Team ------------------------------------------------------------------
  screens.team = async () => {
    const c = await core(), s = c.season;
    if (!s.current) return early('Team');
    const gw = s.current.id, mode = ui.team || (c.playing ? 'pts' : 'next');
    const hist = await get(`entry/${S.entry}/history/`);
    const g = await A.gameweek(gw, [S.entry]), me = g.rows[0];
    if (me.missing) return A.problem({ code: me.missing }, 'Team');
    const eh = me.picks.entry_history || {};
    const seg = `<div class="seg"><button data-act="set" data-k="team" data-v="pts" class="${mode === 'pts' ? 'on' : ''}">Gameweek ${gw}</button><button data-act="set" data-k="team" data-v="next" class="${mode === 'next' ? 'on' : ''}">${s.next ? 'Gameweek ' + s.next.id : 'Squad'}</button></div>`;

    let tiles, field, foot;
    if (mode === 'pts') {
      tiles = `<div class="st s"><b>${me.m.points}</b><span>Points</span></div><div class="st s"><b>${s.current.average_entry_score || '–'}</b><span>Average</span></div><div class="st s"><b>${eh.rank ? FPL.short(eh.rank) : '–'}</b><span>Rank</span></div>`;
      field = pitch(c, me.m.lineup, scored(g.players));
      foot = [me.m.hits ? `${me.m.hits} points taken off for extra transfers.` : '', me.m.chip ? `${CHIP[me.m.chip] || me.m.chip} played.` : '', me.m.lineup.some(r => r.in) ? 'Faded shirts did not play; the bench came on for them.' : ''].filter(Boolean).join(' ');
    } else {
      const raw = me.picks.picks.slice().sort((a, b) => a.position - b.position).map(p => ({ id: p.element, type: p.element_type || c.typeOf[p.element], role: p.is_captain ? 'C' : p.is_vice_captain ? 'V' : '', bench: p.position > 11 }));
      const free = FPL.freeTransfers(hist);
      tiles = `<div class="st s"><b>£${((eh.value - eh.bank) / 10).toFixed(1)}m</b><span>Value</span></div><div class="st s"><b>£${(eh.bank / 10).toFixed(1)}m</b><span>Bank</span></div><div class="st s"><b>${free == null ? '–' : free}</b><span>Transfers</span></div>`;
      field = pitch(c, raw, e => `<div class="pr">${FPL.money(e.now_cost)}${flag(e) ? ` <b>${flag(e)}</b>` : ''}</div>${s.next ? A.next(c, e.team, s.next.id) : ''}`);
      foot = `Your squad as it stood at the Gameweek ${gw} deadline. FPL keeps later transfers hidden until the next deadline.`;
    }
    const chips = FPL.chips(c.b, hist, s.next ? s.next.id : gw).map(x => `<div class="cp${x.used ? ' used' : ''}">${x.label}<small>${x.used ? 'Used GW' + x.used : x.until ? 'By GW' + x.until : ''}</small></div>`).join('');
    return head('Team', { over: S.me ? S.me.team : '' }) + `<div class="pad" style="margin-bottom:10px">${seg}<div class="three">${tiles}</div></div>${field}<div class="chips">${chips}</div>${foot ? `<p class="note" style="margin-top:10px">${foot}</p>` : ''}`;
  };

  // ---- Live ------------------------------------------------------------------
  screens.live = async () => {
    const c = await core(), s = c.season;
    if (!s.current) return early('Live');
    const gw = s.current.id, g = await A.gameweek(gw, A.everyone());
    for (const r of g.rows) if (!r.missing && !r.ruled) { r.total += A.adj(r.id); r.ruled = true; } // house rules, when the table shows adjusted totals
    const have = g.rows.filter(r => !r.missing).sort((a, b) => b.total - a.total), gone = g.rows.filter(r => r.missing);
    const before = have.slice().sort((a, b) => (b.total - b.m.net) - (a.total - a.m.net)).map(r => r.id);
    const me = have.find(r => r.id === S.entry);

    const games = c.f.filter(f => f.event === gw).sort((a, b) => Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time));
    const strip = `<div class="ms">${games.map(f => {
      const over = f.finished_provisional || f.finished, at = f.kickoff_time ? parts(f.kickoff_time) : null;
      return `<div class="m">${h(c.teams[f.team_h].short_name)} ${f.started ? `${f.team_h_score ?? 0}–${f.team_a_score ?? 0}` : 'v'} ${h(c.teams[f.team_a].short_name)}<small class="${f.started && !over ? 'on' : ''}">${over ? 'Full time' : f.started ? (f.minutes || 0) + ' min' : at ? at.weekday + ' ' + at.time : 'To be set'}</small></div>`;
    }).join('')}</div>`;

    const hero = me ? `<div class="tile"><div class="cap">Your gameweek${me.m.chip ? `<span>${CHIP[me.m.chip] || ''}</span>` : ''}</div><div class="hero" style="margin-top:8px"><b>${me.m.points}</b><span>${g.over ? 'Final' : `${pips(me.m.lineup, g.players)}<br>${progress(me.m)}`}${me.m.hits ? `, −${me.m.hits} for transfers` : ''}</span></div></div>` : '';

    const cap = r => { const x = r.m.lineup.find(l => l.role === 'C'); return x && c.el[x.id] ? c.el[x.id] : null; };
    const table = have.map((r, i) => {
      const k = cap(r);
      return `<a class="row${r.id === S.entry ? ' me' : ''}" href="#/manager/${r.id}"><div class="rk">${i + 1}${arrow(before.indexOf(r.id) - i)}</div><div class="who"><div class="n">${h(who(r.id))}</div><div class="sub">${g.over ? '' : pips(r.m.lineup, g.players)}${k ? h(k.web_name) + ' (C)' : ''}${r.m.chip ? ' · ' + (CHIP[r.m.chip] || '') : ''}</div></div>`
        + `<div class="ptsr"><div class="tot">${num(r.total)}</div><div class="gw${g.over ? ' over' : ''}">${r.m.hits ? `<u>−${r.m.hits}</u>` : ''}${r.m.points}</div></div></a>`;
    }).join('') + gone.map(r => `<div class="row"><div class="rk">–</div><div class="who"><div class="n">${h(who(r.id))}</div><div class="sub">Data missing</div></div></div>`).join('');

    // The armband: what each manager's captain has brought in, doubled or tripled.
    const caps = have.map(r => { const k = cap(r), x = r.m.lineup.find(l => l.id === (k && k.id)); const v = k ? (g.players[k.id] || { points: 0 }).points * Math.max(x.mult, 1) : 0; return { name: who(r.id), value: Math.max(v, 0), tip: `${v} ${k ? k.web_name : ''}`, color: colour(r.id), bold: r.id === S.entry }; });
    const armband = have.length > 1 && caps.some(x => x.value > 0) ? `<div class="tile"><div class="ct">Captains</div>${Charts.bars(caps, { room: 96 })}</div>` : '';
    const guess = !g.over && have.some(r => r.m.lineup.some(l => (g.players[l.id] || {}).provisional));
    return head('Live', { over: 'Gameweek ' + gw, tag: g.over ? 'Final' : STATE[s.status], live: s.status === 'live' })
      + `<div class="pad">${strip}${hero}<div class="tile slim">${table || '<p class="lead" style="padding:8px 0">Nobody to show yet.</p>'}</div>${armband}${guess ? '<p class="note">Bonus points are counted as they stand. FPL confirms them after the day’s last match.</p>' : ''}</div>`;
  };

  // ---- League ----------------------------------------------------------------
  // The four things under the League tab. Forecast and Report are in weeks.js.
  A.leagueTabs = on => `<div class="seg">${[['table', 'Table', '#/league'], ['season', 'Season', '#/league/season'], ['predict', 'Forecast', '#/predict'], ['report', 'Report', '#/report']].map(([k, word, to]) => `<a href="${to}" class="${k === on ? 'on' : ''}">${word}</a>`).join('')}</div>`;
  screens.league = async arg => {
    const season = arg[0] === 'season', c = await core(), ids = A.everyone();
    const seg = A.leagueTabs(season ? 'season' : 'table');
    // While a gameweek is being played FPL's table still stands as it did after the one before.
    const top = head(S.league ? S.league.name : 'League', { over: c.season.current ? 'After Gameweek ' + (c.playing && c.season.status !== 'provisional' ? c.season.current.id - 1 : c.season.current.id) : '' });
    if (season) return top + `<div class="pad">${seg}${await seasonCharts(ids)}</div>`;

    const scope = ui.scope || 'tracked', cols = 'grid-template-columns:38px 1fr 44px 66px';
    const pick = `<div class="seg"><button data-act="set" data-k="scope" data-v="tracked" class="${scope === 'tracked' ? 'on' : ''}">Tracked</button><button data-act="set" data-k="scope" data-v="all" class="${scope === 'all' ? 'on' : ''}">Everyone</button></div>`;
    let rows, more = '';
    if (scope === 'all') {
      const pages = ui.pages || 1, got = [];
      for (let p = 1; p <= pages; p++) got.push(await get(`leagues-classic/${S.league.id}/standings/${p > 1 ? '?page_standings=' + p : ''}`));
      rows = got.flatMap(x => x.standings.results).map(r => ({ id: r.entry, rank: r.rank, was: r.last_rank, name: ids.includes(r.entry) ? who(r.entry) : r.player_name, team: r.entry_name, gw: r.event_total, total: r.total }));
      if (got[got.length - 1].standings.has_next) more = `<button class="btn quiet" data-act="more-league">Show more</button>`;
    } else {
      // Places are counted among the people you track: nobody else in the league comes into it.
      rows = (await A.group()).map(r => r.lost ? { id: r.id, name: who(r.id), lost: r.lost } : { id: r.id, rank: r.place, was: r.was, name: who(r.id), team: r.team, gw: r.gw, total: r.total, official: r.official, plus: r.plus });
    }
    const ok = rows.filter(r => !r.lost && ids.includes(r.id)).sort((a, b) => b.total - a.total);
    const gaps = ok.length > 1 ? `<div class="tile"><div class="ct">Points behind</div>${Charts.bars(ok.map((r, i) => i === 0 ? { name: who(r.id), label: 'Leads on ' + num(r.total), color: colour(r.id), bold: r.id === S.entry } : { name: who(r.id), value: ok[0].total - r.total, color: colour(r.id), bold: r.id === S.entry }))}</div>` : '';
    // House rules: under a total, what was added or taken off (adjusted totals) or the adjusted total (both).
    const show = scope === 'tracked' && (S.rules || {}).show, ruled = show && show !== 'official' && rows.some(r => r.plus);
    const under = r => !ruled || !r.plus ? '' : `<small>${show === 'both' ? num(r.official + r.plus) : (r.plus > 0 ? '+' : '−') + Math.abs(r.plus)}</small>`;
    const table = `<div class="tile slim"><div class="th" style="${cols}"><span></span><span style="text-align:left">Manager</span><span>GW</span><span>Total</span></div>${rows.map(r => r.lost
      ? `<div class="tr" style="${cols}"><div class="rk">–</div><div><div class="n">${h(r.name)}</div><div class="s">Data missing</div></div></div>`
      : `<a class="tr${r.id === S.entry ? ' me' : ''}" href="#/manager/${r.id}" style="${cols}"><div class="rk">${r.rank || '–'}${arrow(r.was && r.rank ? r.was - r.rank : 0)}</div><div style="min-width:0"><div class="n">${h(r.name)}</div><div class="s">${h(r.team || '')}</div></div><div class="v">${r.gw ?? ''}</div><div class="v b">${num(r.total)}${under(r)}</div></a>`).join('')}</div>`;
    const wait = c.playing ? '<p class="note">FPL updates league tables as matches finish. Live has the scores as they stand.</p>' : '';
    const house = ruled ? `<p class="note">${show === 'both' ? 'The small figures are totals with your <a href="#/rules">house rules</a> counted.' : 'Totals count your <a href="#/rules">house rules</a>. The small figures are what they added or took off.'}</p>` : '';
    return top + `<div class="pad">${seg}${scope === 'tracked' ? gaps : ''}${pick}${table}${more}${house}${wait}</div>`;
  };
  acts['more-league'] = () => { ui.pages = (ui.pages || 1) + 1; A.draw(); };

  // The season so far for the managers you track, as four charts.
  async function seasonCharts(ids) {
    const hs = (await Promise.all(ids.map(id => get(`entry/${id}/history/`).then(x => ({ id, weeks: x.current || [] }), () => ({ id, weeks: [] }))))).filter(x => x.weeks.length);
    if (hs.length < 2) return `<div class="tile"><p class="lead" style="padding:0">Track at least one rival in Settings to compare seasons.</p></div>`;
    const gws = [...new Set(hs.flatMap(x => x.weeks.map(w => w.event)))].sort((a, b) => a - b);
    const totals = hs.map(x => { const m = {}; for (const w of x.weeks) m[w.event] = w.total_points; return m; });
    const lead = gws.map(g => Math.max(...totals.map(t => t[g] ?? -Infinity)));
    const gap = hs.map((x, i) => gws.map((g, k) => totals[i][g] == null ? null : lead[k] - totals[i][g]));
    const worst = Math.max(10, ...gap.flat().filter(v => v != null)), step = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find(st => st * 3 >= worst) || worst, bot = Math.ceil(worst / step) * step;
    const named = x => ({ name: who(x.id), color: colour(x.id), bold: x.id === S.entry });
    const lines = Charts.lines(hs.map((x, i) => ({ ...named(x), width: x.id === S.entry ? 3 : 2, values: gap[i] })), { top: 0, bot, ticks: [...Array(bot / step + 1)].map((_, i) => i * step), labels: gws, h: 170, gut: 66 });
    const place = hs.map((x, i) => gws.map(g => totals[i][g] == null ? null : 1 + totals.filter(t => (t[g] ?? -Infinity) > totals[i][g]).length));
    const order = hs.map((x, i) => i).sort((a, b) => (totals[b][gws[gws.length - 1]] ?? 0) - (totals[a][gws[gws.length - 1]] ?? 0));
    const heat = Charts.heat(order.map(i => named(hs[i])), order.map(i => place[i]), gws);
    const sum = (x, key) => x.weeks.reduce((a, w) => a + (w[key] || 0), 0);
    const bars = key => Charts.bars(hs.map(x => ({ ...named(x), value: sum(x, key) })).sort((a, b) => b.value - a.value));
    return `<div class="tile"><div class="ct">Points behind the leader<span>by gameweek</span></div>${lines}</div>`
      + `<div class="tile"><div class="ct">Place among you<span>by gameweek</span></div>${heat}</div>`
      + `<div class="tile"><div class="ct">Left on the bench</div>${bars('points_on_bench')}</div>`
      + `<div class="tile"><div class="ct">Spent on extra transfers</div>${bars('event_transfers_cost')}</div>`;
  }

  // ---- One manager -----------------------------------------------------------
  screens.manager = async ([raw]) => {
    const id = Number(raw), c = await core(), s = c.season;
    const [entry, hist] = await Promise.all([get(`entry/${id}/`), get(`entry/${id}/history/`)]);
    const weeks = hist.current || [], last = weeks[weeks.length - 1];
    const name = A.everyone().includes(id) ? who(id) : `${entry.player_first_name} ${entry.player_last_name}`;
    let body = `<div class="three"><div class="st"><b>${num(entry.summary_overall_points)}</b><span>Points</span></div><div class="st"><b>${FPL.short(entry.summary_overall_rank)}</b><span>Overall</span></div><div class="st"><b>${last ? last.points : '–'}</b><span>${last ? 'GW' + last.event : 'Gameweek'}</span></div></div></div>`;
    if (s.current) {
      const g = await A.gameweek(s.current.id, [id]), r = g.rows[0];
      body += r.missing ? `<div class="pad">${lost(r.missing)}</div>` : pitch(c, r.m.lineup, scored(g.players));
      if (!r.missing) {
        let moves = [];
        try { moves = (await get(`entry/${id}/transfers/`)).filter(t => t.event === s.current.id); } catch { /* left out */ }
        const used = (hist.chips || []).map(x => `<div class="lr">${CHIP[x.name] || x.name}<span>Gameweek ${x.event}</span></div>`).join('');
        body += `<div class="pad" style="margin-top:10px">`
          + (moves.length ? `<div class="tile"><div class="ct">Transfers this gameweek${r.m.hits ? `<span>−${r.m.hits} points</span>` : ''}</div>${moves.map(t => `<div class="lr">${h((c.el[t.element_in] || {}).web_name || '')}<span>for ${h((c.el[t.element_out] || {}).web_name || '')}</span></div>`).join('')}</div>` : '')
          + (weeks.length ? `<div class="tile"><div class="ct">Points<span>${num(last.total_points)} in all</span></div>${Charts.columns(weeks.map(w => w.points), { labels: weeks.map(w => w.event), hi: weeks.length - 1, label: true, color: colour(id) === 'var(--faint)' ? 'var(--m1)' : colour(id) })}</div>` : '')
          + (used ? `<div class="tile"><div class="ct">Chips played</div>${used}</div>` : '') + '</div>';
      }
    }
    return head(name, { back: ['#/league', 'League'], side: `<span>${h(entry.name)}</span>` }) + `<div class="pad" style="margin-bottom:10px">` + body;
  };

  // ---- Setting up --------------------------------------------------------------
  // Three steps: your team id, which league, which rivals. Settings sends you
  // back into the second or third to change them.
  const setup = () => (ui.setup ||= { entry: S.entry, league: S.league, picked: S.tracked.slice() });
  const doneWord = n => n === 0 ? 'Carry on without rivals' : n === 1 ? 'Track 1 rival' : `Track ${n} rivals`;
  // The app's own mark, for the first screen.
  const MARK = `<svg class="mark" viewBox="0 0 96 96" aria-hidden="true"><rect width="96" height="96" rx="21" fill="#0E1012"/><g transform="translate(-24 -24) scale(1.3333) rotate(-8 54 54)"><path fill="#4ADE80" d="M37,38h34a9,9 0 0 1 9,9v14a9,9 0 0 1 -9,9h-34a9,9 0 0 1 -9,-9v-14a9,9 0 0 1 9,-9z"/><path fill="none" stroke="#0E1012" stroke-width="5.2" stroke-linecap="round" d="M59.6,48.4a8,8 0 1 0 0,11.2"/></g></svg>`;
  // Where set-up has got to: three pips, the ones reached filled in.
  const steps = n => `<div class="pips3">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  screens.setup = async ([step]) => {
    const st = setup();
    if (step === 'league' && st.entry) {
      const e = await get(`entry/${st.entry}/`);
      const all = ((e.leagues || {}).classic || []).slice().sort((a, b) => (a.rank_count || 0) - (b.rank_count || 0));
      // Leagues people made come first. The game's own (Overall, a country, a club) run to millions, so they wait behind a button.
      const own = all.filter(l => l.league_type === 'x'), rest = all.filter(l => l.league_type !== 'x');
      const list = st.wide || !own.length ? own.concat(rest) : own;
      return head('Pick your league', { back: S.entry ? ['#/settings', 'Settings'] : ['#/setup', 'Back'], side: steps(2) })
        + `<div class="pad"><a class="tile found" href="#/setup"><span><b>${h(e.name)}</b><small>${h(e.player_first_name)} ${h(e.player_last_name)}</small></span><em>Not you?</em></a>`
        + (list.length ? `<div class="tile slim">${list.map(l => `<button class="pick" data-act="setup-league" data-id="${l.id}" data-name="${h(l.name)}" data-n="${l.rank_count || 0}"><span>${h(l.name)}<small>${num(l.rank_count)} managers</small></span><i class="go"></i></button>`).join('')}</div>` : '<p class="lead">This team isn’t in a league yet.</p>')
        + (list.length < all.length ? '<button class="btn quiet" data-act="setup-wide">Show public leagues</button>' : '') + `</div>`;
    }
    if (step === 'rivals' && st.entry && st.league) {
      const pages = st.pages || 1, got = [];
      for (let p = 1; p <= pages; p++) got.push(await get(`leagues-classic/${st.league.id}/standings/${p > 1 ? '?page_standings=' + p : ''}`));
      st.members = got.flatMap(x => x.standings.results);
      const rows = st.members.filter(r => r.entry !== st.entry);
      // Seven or fewer others: that is the whole group, so it comes ticked.
      if (st.fresh !== st.league.id) { st.fresh = st.league.id; if (!st.picked.length && rows.length <= 7 && !got[got.length - 1].standings.has_next) st.picked = rows.map(r => r.entry); }
      return head('Pick your rivals', { back: ['#/setup/league', 'League'], side: steps(3) }) + `<div class="pad"><p class="lead">Up to seven.</p><div class="tile slim">${rows.map(r => `<button class="pick${st.picked.includes(r.entry) ? ' on' : ''}" data-act="setup-tick" data-id="${r.entry}"><span>${h(r.player_name)}<small>${h(r.entry_name)}</small></span><i class="box"></i></button>`).join('')}</div>${got[got.length - 1].standings.has_next ? '<button class="btn quiet" data-act="setup-more">Show more</button>' : ''}</div><div class="dock"><button class="btn" id="setup-done" data-act="setup-done">${doneWord(st.picked.length)}</button></div>`;
    }
    // Where the team ID is: one picture of the address, and the way there in three short steps.
    if (step === 'find') {
      return head('Your team ID', { back: ['#/setup', 'Back'] }) + `<div class="pad"><div class="tile addr"><div class="bar"><span>fantasy.premierleague.com/entry/</span><b>1234567</b><span>/event/16</span></div><small>The number after entry/</small></div>`
        + `<div class="tile slim">${['Sign in on the FPL website', 'Open Points', 'Copy the number from the address'].map((t, i) => `<div class="lr tall"><i class="n">${i + 1}</i>${t}</div>`).join('')}</div>`
        + `<a class="btn" href="https://fantasy.premierleague.com/" rel="noopener">Open the FPL website</a></div>`;
    }
    const link = st.mode === 'link';
    return `<div class="start">${S.entry ? `<a class="lg" href="#/settings" data-act="back">‹ Settings</a>` : ''}${MARK}<h1>Fantasy Sidekick</h1><p>${link ? 'Paste the link your group sent you.' : 'Start with your FPL team ID.'}</p>`
      + `<div class="field"><input id="entry" ${link ? 'inputmode="url"' : 'inputmode="numeric"'} autocomplete="off" autocapitalize="off" placeholder="${link ? 'Invite link' : 'Team ID'}" value="${h(st.typed || '')}"></div>${st.err ? `<p class="err">${st.err}</p>` : ''}`
      + `<button class="btn" data-act="setup-find">${st.busy ? 'Looking' : 'Continue'}</button>`
      + (link ? '<span class="alt">&nbsp;</span>' : `<a class="alt" href="#/setup/find">Where’s my team ID?</a>`)
      + `<div class="foot"><button data-act="setup-mode" data-v="${link ? 'id' : 'link'}">${link ? 'Use my team ID instead' : 'I have an invite link'}</button></div></div>`;
  };
  acts['setup-wide'] = () => { setup().wide = true; A.draw(); };
  acts['setup-mode'] = el => { const st = setup(); st.mode = el.dataset.v; st.typed = ''; st.err = ''; A.draw(); };
  acts['setup-find'] = async () => {
    const st = setup(), box = document.getElementById('entry');
    st.typed = box ? box.value : '';
    const asked = FPL.inviteFrom(st.typed);
    if (asked) { location.hash = FPL.invite(asked.league, asked.ids); return; }
    const id = FPL.entryId(st.typed);
    if (!id) { st.err = st.mode === 'link' ? 'That isn’t an invite link.' : 'That isn’t a team ID.'; return A.draw(); }
    st.err = ''; st.busy = true; A.draw();
    try { await A.pull(`entry/${id}/`); st.entry = id; st.busy = false; if (id !== S.entry && !st.invited) { st.league = null; st.picked = []; } location.hash = st.invited ? '#/setup/rivals' : '#/setup/league'; }
    catch (e) { st.busy = false; st.err = e.code === 'notfound' ? 'FPL has no team with that ID.' : A.missing(e.code); A.draw(); }
  };
  acts['setup-league'] = el => {
    const st = setup(), id = Number(el.dataset.id);
    if (!st.league || st.league.id !== id) st.picked = [];
    st.league = { id, name: el.dataset.name }; st.pages = 1;
    location.hash = '#/setup/rivals';
  };
  acts['setup-tick'] = el => {
    const st = setup(), id = Number(el.dataset.id), at = st.picked.indexOf(id);
    if (at >= 0) st.picked.splice(at, 1); else if (st.picked.length < 7) st.picked.push(id); else return;
    el.classList.toggle('on', at < 0);
    const done = document.getElementById('setup-done');
    if (done) done.textContent = doneWord(st.picked.length);
  };
  acts['setup-more'] = () => { setup().pages = (setup().pages || 1) + 1; A.draw(); };
  acts['setup-done'] = async () => {
    const st = setup(), e = await get(`entry/${st.entry}/`);
    S.entry = st.entry; S.me = { player: `${e.player_first_name} ${e.player_last_name}`, team: e.name }; S.league = st.league; S.tracked = st.picked.filter(id => id !== st.entry);
    for (const r of st.members || []) if (S.tracked.includes(r.entry)) S.people[r.entry] = { player: r.player_name, team: r.entry_name };
    A.save(); ui.setup = null; ui.pages = 1;
    location.hash = '#/home';
  };
  // ---- Joining from an invite ------------------------------------------------------
  // #/join/<league>/<team>.<team>...: a link one of the group sent (Settings, Invite
  // your group). It names the league and everyone in the group, so all that is
  // left to say is which of them you are.
  screens.join = async ([league, list, packed]) => {
    const asked = FPL.inviteFrom(`#/join/${league}/${list}${packed ? '/' + packed : ''}`);
    if (!asked) { location.replace(S.entry ? '#/home' : '#/setup'); return ''; }
    const found = (await Promise.all(asked.ids.map(id => get(`entry/${id}/`).then(e => ({ id, player: `${e.player_first_name} ${e.player_last_name}`, team: e.name, league: ((e.leagues || {}).classic || []).find(l => l.id === asked.league) }), () => null)))).filter(Boolean);
    if (!found.length) throw { code: 'unavailable' };
    const name = (found.find(m => m.league) || { league: { name: 'Your league' } }).league.name;
    ui.join = { league: { id: asked.league, name }, people: found, rules: asked.rules || null };
    // Already in this group: the link may only be bringing the group's house rules up to date.
    const mine = asked.rules && S.entry && S.league && S.league.id === asked.league && asked.ids.includes(S.entry);
    const rules = mine ? `<div class="tile"><div class="ct">House rules</div><p class="lead" style="padding:0 0 12px">This link carries your group’s house rules: ${asked.rules.ledger.length === 1 ? 'one entry' : asked.rules.ledger.length + ' entries'}.</p><button class="btn" data-act="join-rules">Use these house rules</button></div>` : '';
    return head(mine ? 'Your group' : 'Which one is you?', { over: name, back: S.entry ? ['#/home', 'Home'] : null })
      + `<div class="pad">${rules}${mine ? '<p class="lead">Or set this phone up again as someone else.</p>' : ''}<div class="tile slim">${found.map(m => `<button class="pick" data-act="join-me" data-id="${m.id}"><span>${h(m.player)}<small>${h(m.team)}</small></span></button>`).join('')}</div><button class="btn quiet" data-act="join-other">I’m not on this list</button></div>`;
  };
  acts['join-me'] = el => {
    const j = ui.join, id = Number(el.dataset.id), me = j && j.people.find(m => m.id === id);
    if (!me) return;
    S.entry = id; S.me = { player: me.player, team: me.team }; S.league = j.league;
    S.tracked = j.people.filter(m => m.id !== id).slice(0, 7).map(m => m.id);
    for (const m of j.people) if (m.id !== id) S.people[m.id] = { player: m.player, team: m.team };
    if (j.rules) S.rules = j.rules;
    A.save(); ui.setup = null; ui.join = null; ui.pages = 1;
    location.hash = '#/home';
  };
  acts['join-rules'] = () => {
    if (!ui.join || !ui.join.rules) return;
    S.rules = ui.join.rules; A.save(); ui.join = null;
    location.hash = '#/rules';
  };
  // Someone the group didn't list: they give their own team, and the group comes ticked.
  acts['join-other'] = () => {
    const j = ui.join;
    if (!j) return;
    ui.setup = { entry: null, league: j.league, picked: j.people.slice(0, 7).map(m => m.id), invited: true };
    location.hash = '#/setup';
  };
})();
