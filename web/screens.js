// The five main screens (Home, Team, Live, League, a manager's page) and the
// set-up steps. Each screen is a function that answers the page as text; app.js
// calls it, and calls it again when fresher data lands.
(function () {
  'use strict';
  const A = App, { S, ui, get, core, h, head, num, who, colour, parts, arrow, flag, screens, acts, typed } = A;
  const CHIP = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
  const STATE = { locked: 'Locked', live: 'Live', provisional: 'Bonus pending' };
  const early = title => head(title) + `<div class="pad"><div class="tile"><p class="lead" style="padding:0">The season hasn’t started. This fills in after the first deadline.</p></div></div>`;
  const lost = code => `<div class="tile"><div class="ct">Data missing</div><p class="lead" style="padding:0">${A.missing(code)}</p></div>`;
  const pips = (lineup, players) => `<span class="pips">${lineup.filter(r => !r.bench).map(r => { const st = (players[r.id] || {}).state; return `<i class="${st === 'on' ? 'l' : st === 'todo' ? 'o' : ''}"></i>`; }).join('')}</span>`;

  // "7 played, 2 playing, 2 to play", leaving out whatever is none.
  const progress = m => [[m.played - m.on, 'played'], [m.on, 'playing'], [m.left, 'to play']].filter(x => x[0] > 0).map(x => x.join(' ')).join(', ');

  // Fifteen players laid out as a pitch and a bench. under(player, row) is what goes below each name.
  // o.gw: the gameweek shown, so a player opens on how he scored in it; o.past: no flags, they are about today.
  function pitch(c, lineup, under, o = {}) {
    const card = r => {
      const e = c.el[r.id];
      if (!e) return '';
      // On the shirt: C or V at the top left; a star at the top right for a player in FPL's Dream Team of the season so far.
      // A card: C or V in its top left corner, the Dream Team star in its top right, the shirt,
      // then a plate in two parts: the name (amber or red when he may not play) over points or the next match.
      const w = o.past ? '' : flag(e), doubt = !w ? '' : /^(Out|Injured|Banned)$/.test(w) ? ' out' : ' doubt';
      return `<a class="pl pc${r.out ? ' off' : ''}${r.fresh ? ' new' : ''}" href="#/player/${e.id}${o.gw ? '/' + o.gw : ''}">${r.role ? `<b class="rl${r.role === 'C' ? ' c' : ''}">${r.role}</b>` : ''}${e.in_dreamteam ? '<i class="star" title="Dream Team"></i>' : ''}${Kits.shirt(c.teams[e.team].short_name, e.element_type === 1)}<div class="plate"><div class="nm${doubt}" data-min=".64"><span>${h(e.web_name)}</span></div>${under(e, r)}</div></a>`;
    };
    const on = lineup.filter(r => !r.bench), off = lineup.filter(r => r.bench);
    return `<div class="pitch">${[1, 2, 3, 4].map(t => `<div class="prow">${on.filter(r => r.type === t).map(card).join('')}</div>`).join('')}</div>`
      + (off.length ? `<div class="bench"><div class="prow">${off.map(card).join('')}</div></div>` : '');
  }
  A.pitch = pitch;
  const scored = players => (e, r) => { const p = players[e.id] || { points: 0, state: 'blank' }; const v = r.bench ? p.points : p.points * r.mult; return `<div class="pts${p.state === 'on' ? ' on' : ''}${p.state !== 'todo' && v >= 10 ? ' big' : ''}">${p.state === 'todo' ? '–' : v}</div>`; };

  // ---- Home ------------------------------------------------------------------
  screens.home = async () => {
    const c = await core(), s = c.season;
    const [entry, hist] = await Promise.all([get(`entry/${S.entry}/`), get(`entry/${S.entry}/history/`)]);
    const weeks = hist.current || [], last = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];
    // Your place among the people you track; with nobody tracked, your place in the league itself.
    const lg = S.league && ((entry.leagues || {}).classic || []).find(l => l.id === S.league.id);
    const grp = S.tracked.length ? await A.group() : [], mine = grp.find(r => r.id === S.entry && !r.lost) || null;
    const inGroup = grp.filter(r => !r.lost).length, place = mine ? [mine.place, mine.was] : lg && lg.entry_rank ? [lg.entry_rank, lg.entry_last_rank] : null;

    let top = '', squad = [], picks = [], late = '';
    // While a gameweek is being played: your place among this week's scores and the gap to whoever is
    // next to you in the table, both from the points as they stand.
    const all_ = c.playing && mine && s.status !== 'locked' ? grp.filter(r => !r.lost) : [], duel = all_.length > 1;
    const spot = duel && all_.some(r => r.gw !== mine.gw) ? `<div class="lxp"><b>${FPL.ordinal(all_.filter(r => r.gw > mine.gw).length + 1)}</b><small>of ${all_.length} this week</small></div>` : '';
    if (c.playing) {
      const g = await A.gameweek(s.current.id, [S.entry]), me = g.rows[0];
      top += me.missing ? lost(me.missing) : `<a class="tile glow" style="--t:var(--accent)" href="#/live"><div class="cap">Gameweek ${s.current.id}<span${s.status === 'live' ? ' style="color:var(--accent)"' : ''}>${STATE[s.status]}</span></div><div class="lxt"><div class="hero"><b data-n="me">${me.m.points}</b><span>${pips(me.m.lineup, g.players)}<br>${progress(me.m)}</span></div>${spot}</div></a>`;
      if (!me.missing) squad = me.picks.picks.map(p => p.element);
    }
    // Looking ahead: your squad as it stands for the next deadline.
    if (c.ahead && s.current) {
      try { const now = (await A.squads())[S.entry]; picks = now ? now.picks : []; squad = picks.map(p => p.element); } catch { /* the news tile is left out */ }
    }
    if (s.next && s.deadline) {
      const at = parts(s.deadline);
      // A bar that fills as the time between the last deadline and this one runs out.
      const end = new Date(s.deadline).getTime(), from = s.current && Date.parse(s.current.deadline_time) < end ? Date.parse(s.current.deadline_time) : end - 7 * 864e5;
      const gone = Math.min(1, Math.max(0.03, (Date.now() - from) / (end - from)));
      // With matches on and the next deadline more than a day off, it is one line at the foot of the screen.
      if (c.playing && end - Date.now() > 864e5) late = `<a class="pgo" href="#/team"><div class="lr go">Gameweek ${s.next.id} deadline<span>${at.day} ${at.time}</span></div></a>`;
      else top += `<a class="tile glow dl" style="--t:var(--accent)" href="#/team"><div class="cap">Gameweek ${s.next.id} deadline</div><div class="cdrow"><div class="cd" data-until="${s.deadline}"></div><div class="when"><b>${at.day}</b><br>${at.time}</div></div><div class="wkb"><i style="width:${(gone * 100).toFixed(1)}%"></i></div></a>`;
    }
    // The report on the last gameweek played and the predictions for the one in hand, side by side.
    const over = s.current && (s.current.finished || s.status === 'provisional') ? s.current.id : s.current ? s.current.id - 1 : 0, hand = !s.current ? 0 : c.ahead ? (s.next || {}).id : s.status === 'provisional' ? 0 : s.current.id;
    const box = (to, gw, word) => gw ? `<a href="#/${to}"><small>Gameweek ${gw}</small><b>${word}</b></a>` : '';
    const boxes = !over && !hand ? '' : `<div class="duo${over && hand ? '' : ' one'}">${box('report', over, 'Report')}${box('predict', hand, 'Predictions')}</div>`;
    if (!c.playing) top += boxes;
    if (c.ahead) A.expected(c); // worked out behind this screen, so Team and Predictions open with it
    // One tile for team news: starters who may not play (captain first, then any without a
    // match), then flagged players on the bench. Before the deadline it sits near the top.
    const warn = c.ahead && s.next ? A.warnings(c, picks, s.next.id) : [];
    const benched = new Set(picks.filter(p => p.bench).map(p => p.element));
    const rest = squad.map(id => c.el[id]).filter(e => e && flag(e) && !warn.some(w => w.e === e))
      .map(e => ({ e, word: flag(e), bad: !/%|Doubt/.test(flag(e)), bench: benched.has(e.id) }));
    const all = [...warn, ...rest];
    const why = e => h(String(e.news || '').split(' - ')[0].replace(/\s*-\s*\d+% chance.*$/i, ''));
    const newsTile = all.length ? `<a class="tile glow tn" style="--t:var(--${warn.some(w => w.bad) ? 'down' : 'warn'})" href="#/news"><div class="ct">Team news</div>${all.map(w => {
      const sub = [w.cap ? 'Captain' : w.bench ? 'Bench' : warn.includes(w) ? 'Starting' : '', why(w.e)].filter(Boolean).join(' · ');
      return `<div class="tr${w.bench ? ' dim' : ''}" style="grid-template-columns:1fr auto">${A.pl(c, w.e, sub)}<div class="v"><span class="pill ${w.bad ? 'out' : 'doubt'}">${h(w.word)}</span></div></div>`;
    }).join('')}</a>` : '';
    // Each number on its own colour: points blue, rank green or red as it moved, place gold at the top.
    const moved = prev ? prev.overall_rank - last.overall_rank : 0;
    const tiles = last ? `<a class="three tints" href="#/season"><div class="st" style="--t:var(--m1)"><b>${last.points}</b><span>GW${last.event}</span></div>`
      + `<div class="st" style="--t:var(--${moved > 0 ? 'accent' : moved < 0 ? 'down' : 'm6'})"><b>${FPL.short(last.overall_rank)}${arrow(moved)}</b><span>Overall</span></div>`
      + (place ? `<div class="st" style="--t:var(--${place[0] === 1 ? 'm4' : 'm3'})"><b>${FPL.ordinal(place[0]) + arrow(place[1] ? place[1] - place[0] : 0)}</b><span>${mine ? `Of ${inGroup} in group` : 'League'}</span></div></a>` : `<div class="st" style="--t:var(--m3)"><b>${FPL.short(last.total_points)}</b><span>Points</span></div></a>`) : '';

    // The same strip during a gameweek: your place in the group as it stands, the gap to the one above
    // you (or below, from the top), and FPL's overall rank.
    const gap = () => { const o = all_.filter(r => r !== mine).map(r => r.total), up = o.filter(t => t > mine.total);
      return o.includes(mine.total) ? ['0', 'Level'] : up.length ? ['−' + num(Math.min(...up) - mine.total), 'Behind ' + FPL.ordinal(mine.place - 1)] : ['+' + num(mine.total - Math.max(...o)), 'Ahead of 2nd']; };
    const nowTiles = duel ? `<a class="three" href="#/league"><div class="st"><b>${FPL.ordinal(mine.place) + arrow(mine.was ? mine.was - mine.place : 0)}</b><span>Of ${all_.length} in group</span></div><div class="st"><b>${gap()[0]}</b><span>${gap()[1]}</span></div><div class="st"><b>${last ? FPL.short(last.overall_rank) : '–'}</b><span>Overall</span></div></a>` : tiles;

    // The matches being played, then the next few, a day at a time, each saying how many of your players are in it.
    const soon = c.f.filter(f => f.kickoff_time && !f.started).sort((a, b) => Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time)).slice(0, 5);
    const on = c.playing ? c.f.filter(f => f.event === s.current.id && f.started && !f.finished && !f.finished_provisional) : [];
    if (on.length) soon.length = Math.min(soon.length, Math.max(2, 5 - on.length));
    const yours = f => squad.filter(id => c.el[id] && (c.el[id].team === f.team_h || c.el[id].team === f.team_a)).length;
    let day = '';
    // A gameweek's name over its matches when the list runs into the next one (a moved match, or the next week's start).
    let wk = null; const several = new Set(soon.map(f => f.event)).size > 1;
    const note = f => { const n = yours(f); return { note: n ? (n === 1 ? '1 of yours' : n + ' of yours') : '' }; };
    const kicks = soon.length + on.length ? `<div class="tile"><div class="ct">${on.length ? 'Matches' : 'Next kick-offs'}<a href="#/gameweek/matches">All</a></div>${on.length ? '<div class="dy">Now</div>' + on.map(f => A.fixture(c, f, note(f))).join('') : ''}${soon.map(f => { const gwl = several && f.event !== wk ? `<div class="gwl"><span>Gameweek ${f.event}</span></div>` : ''; if (gwl) { wk = f.event; day = ''; } const d = parts(f.kickoff_time).day, head_ = d !== day ? `<div class="dy">${d}</div>` : ''; day = d; return gwl + head_ + A.fixture(c, f, note(f)); }).join('')}</div>` : '';

    // Settings behind a gear at the top right.
    const gear = `<a class="gear" href="#/settings" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></a>`;
    return head(S.me ? S.me.team : 'Fantasy Sidekick', { over: S.league ? S.league.name : '', side: gear }) + `<div class="pad">${c.playing ? top + nowTiles + newsTile + kicks + boxes + late : top + tiles + newsTile + kicks}</div>`;
  };

  // ---- Team ------------------------------------------------------------------
  screens.team = async ([view]) => {
    const c = await core(), s = c.season;
    // Before the first deadline only a phone signed in to FPL knows the squad (its my-team).
    const pre = !s.current && s.next && A.native.team(), preTeam = pre && pre.team;
    if (!s.current && !preTeam) return early('Team');
    const gw = s.current ? s.current.id : 0, mode = !s.current ? 'next' : view === 'pts' || view === 'next' ? view : c.ahead ? 'next' : 'pts';
    const hist = await get(`entry/${S.entry}/history/`);
    const g = s.current ? await A.gameweek(gw, [S.entry]) : null, me = g ? g.rows[0] : { picks: { picks: [] } };
    if (me.missing) return A.problem({ code: me.missing }, 'Team');
    // Looking ahead after a Free Hit: the squad, value and bank you go back to.
    const base = s.current && mode === 'next' ? await A.standing(c, S.entry).catch(() => ({ gw, picks: me.picks })) : { gw, picks: me.picks };
    const eh = base.picks.entry_history || {};
    // The gameweek over your team's name; ‹ › go between the week just played (points) and the next (the squad as it stands).
    const turn = (v, mark) => `<a href="#/team/${v}" data-act="week">${mark}</a>`;
    const seg = A.teamTabs('squad'), shown = mode === 'pts' || !s.next ? gw : s.next.id;
    const arrows = s.current ? `<span class="wk wkh">${mode === 'next' ? turn('pts', '‹') : '<i>‹</i>'}${mode === 'pts' && s.next ? turn('next', '›') : '<i>›</i>'}</span>` : '';

    const chipsLeft = s.next && c.ahead && Chips.left(c.b, hist, [s.next.id]).length;
    let tiles, field, wide = '', said = '', capTile = '', since = '';
    if (mode === 'pts') {
      // FPL has no average until a day's matches are counted: the group's until then.
      const grp = !s.current.average_entry_score && S.tracked.length && s.status !== 'locked' ? (await A.group()).filter(r => !r.lost && r.gw != null) : [];
      const avg = grp.length > 1 ? Math.round(grp.reduce((a, r) => a + r.gw, 0) / grp.length) : 0;
      tiles = `<div class="st s"><b>${me.m.points}</b><span>Points</span></div><div class="st s"><b>${s.current.average_entry_score || avg || '–'}</b><span>${s.current.average_entry_score || !avg ? 'Average' : 'Group average'}</span></div><div class="st s"><b>${eh.rank ? FPL.short(eh.rank) : '–'}</b><span>Rank</span></div>`;
      field = pitch(c, me.m.lineup, scored(g.players), { gw: s.status !== 'locked' ? gw : 0 });
    } else {
      // Signed in to FPL on this phone: the team as it stands, transfers made and all (native.js).
      // Otherwise FPL keeps a coming gameweek's transfers private, so this is the squad it last locked.
      const live = s.next && A.native.team(), now = live && live.team;
      const picks = now ? now.picks : base.picks.picks;
      const raw = picks.slice().sort((a, b) => a.position - b.position).map(p => ({ id: p.element, type: p.element_type || c.typeOf[p.element], role: p.is_captain ? 'C' : p.is_vice_captain ? 'V' : '', bench: p.position > 11, fresh: !!now && !!s.current && !base.picks.picks.some(q => q.element === p.element) }));
      const free = FPL.freeTransfers(hist), tx = now && now.transfers;
      const value = tx && tx.value != null ? tx.value - (tx.bank || 0) : eh.value - eh.bank, bank = tx && tx.bank != null ? tx.bank : eh.bank;
      // Transfers left this week: FPL's own count once signed in (none on a wildcard or free hit means unlimited).
      const left = tx ? (tx.limit == null ? '∞' : Math.max(0, tx.limit - (tx.made || 0))) : free == null ? '–' : free;
      const m = v => Number.isFinite(v) ? `£${(v / 10).toFixed(1)}m` : '–';
      // Your expected points for the week (Predictions, played on the phone from this squad): the
      // total, the likely range and the captain on top, and each player's on his plate.
      const xp = s.next && await A.expected(c), mx = xp && xp.res.managers[0], by = mx ? FPL.byId(xp.res.players) : null;
      tiles = mx ? `<div class="st s"><b>${Math.round(mx.mean)}</b><span>Expected</span></div><div class="st s"><b>${mx.low}–${mx.high}</b><span>Likely range</span></div><div class="st s"><b>${m(value)}</b><span>Value</span></div><div class="st s"><b>${m(bank)}</b><span>Bank</span></div>`
        : `<div class="st s"><b>${m(value)}</b><span>Value</span></div><div class="st s"><b>${m(bank)}</b><span>Bank</span></div><div class="st s"><b>${left}</b><span>${tx ? 'Free left' : 'Transfers'}</span></div>`;
      if (mx) wide = ' more';
      // Who to captain: the eleven's best expected scorers, doubled, and how many of the group own each.
      if (mx && s.next) {
        const sq = await A.squads(), others = Object.keys(sq).map(Number).filter(id => id !== S.entry);
        const own = id => others.filter(o => sq[o].picks.some(p => p.element === id)).length;
        const able = raw.filter(r => !r.bench && by[r.id]).sort((a, b) => by[b.id].mean - by[a.id].mean), best = able.slice(0, 4);
        // Your own captain always has a card, even when four others are expected to score more.
        const mine = able.find(r => r.role === 'C');
        if (mine && !best.includes(mine)) best[3] = mine;
        if (best.length) capTile = `<div class="tile cpx"><div class="ct">Captain<span>points as captain</span></div><div class="cpg">${best.map((r, i) => {
          const e = c.el[r.id], n = own(r.id);
          return `<a class="cpk${r.role === 'C' ? ' on' : ''}" href="#/player/${r.id}">${r.role === 'C' ? '<i>C</i>' : ''}${Kits.shirt(c.teams[e.team].short_name, e.element_type === 1)}<b data-min=".7">${h(e.web_name)}</b><em${i === 0 ? ' class="top"' : ''}>${(by[r.id].mean * 2).toFixed(1)}</em><span>${A.opp(c, e.team, s.next.id)}</span>${others.length ? `<small${n ? '' : ' class="only"'}>${n ? `${n} own` : 'Only you'}</small>` : ''}</a>`;
        }).join('')}</div></div>`;
        const set = A.planned(s.next.id, picks.map(p => p.element), c).length;
        capTile += `<div class="pgo"><a class="lr go" href="#/plan">Plan transfers<span>${set ? set + ' planned' : left === '∞' ? 'Unlimited' : left === '–' ? '' : left + ' free'}</span></a><a class="lr go" href="#/chips">Plan chips<span>${chipsLeft ? chipsLeft + ' left' : ''}</span></a></div>`;
      }
      field = pitch(c, raw, e => s.next ? A.next(c, e.team, s.next.id, true, by && by[e.id] ? by[e.id].mean.toFixed(1) : null) : `<div class="nxt">${FPL.money(e.now_cost)}</div>`);
      if (s.next && !now && !A.native.signin) since = ` · squad from Gameweek ${base.gw}`; // a coming week's transfers are private
      if (s.next && !now) said = A.native.signin
        ? `<button class="said act" data-act="team-signin">${live && live.expired ? 'Sign in to FPL again to see your transfers' : A.native.kept === S.entry ? 'Getting your transfers from FPL' : 'Sign in to FPL to see your transfers'}</button>`
        : '';
      else if (live && live.expired) said = `<button class="said act" data-act="team-signin">Sign in to FPL again to update this</button>`;
    }
    const chips = FPL.chips(c.b, hist, s.next ? s.next.id : gw).map(x => `<div class="cp${x.used ? ' used' : ''}">${x.label}<small>${x.used ? 'Used GW' + x.used : x.until ? 'By GW' + x.until : ''}</small></div>`).join('');
    return head(S.me ? S.me.team : 'Your team', { over: 'Gameweek ' + shown + since }).replace('<b>', '<b data-min=".6">').replace('</b>', '</b>' + arrows) + `<div class="pad" style="margin-bottom:10px">${seg}${said}<div class="three${wide}">${tiles}</div></div>${field}${capTile ? `<div class="pad" style="margin-top:12px">${capTile}</div>` : ''}<div class="chips">${chips}</div>`;
  };

  acts['team-signin'] = () => A.native.tell({ type: 'signin' });

  // Dots on one line that would sit on each other (widths with their rings, on a line of about
  // 320px) gather into a small stack, all on the line,
  // overlapping a little like avatars, in score order. Returns [item, x%, dx px] with yours last (on top).
  const stack = (list, x) => {
    const w = r => r.id === S.entry ? 30 : 16, rows = list.map(r => [r, x(r)]).sort((p, q) => p[1] - q[1]), out = [];
    for (let i = 0; i < rows.length;) {
      let j = i + 1;
      while (j < rows.length && (rows[j][1] - rows[j - 1][1]) * 3.2 < (w(rows[j][0]) + w(rows[j - 1][0])) / 2) j++;
      const g = rows.slice(i, j), at = [0];
      for (let k = 1; k < g.length; k++) at.push(at[k - 1] + (w(g[k - 1][0]) + w(g[k][0])) / 2 - 5);
      const mid = g.reduce((t, p) => t + p[1], 0) / g.length, span = at[at.length - 1];
      const from = mid < 6 ? 0 : mid > 94 ? -span : -span / 2;
      g.forEach(([r], k) => out.push([r, g.length > 1 ? mid : g[0][1], g.length > 1 ? from + at[k] : 0]));
      i = j;
    }
    return out.filter(p => p[0].id !== S.entry).concat(out.filter(p => p[0].id === S.entry));
  };

  // ---- Live ------------------------------------------------------------------
  screens.live = async () => {
    const c = await core(), s = c.season;
    if (!s.current) return early('Gameweek');
    if (A.weekOver(c)) return screens.report([]); // over: the race has become the report
    const begun = s.status !== 'locked'; // before the first kick-off everyone is level, so nobody has a place yet
    const gw = s.current.id, g = await A.gameweek(gw, A.everyone());
    for (const r of g.rows) if (!r.missing && !r.ruled) { r.total += A.adj(r.id); r.ruled = true; } // house rules, when the table shows adjusted totals
    const have = g.rows.filter(r => !r.missing).sort((a, b) => b.total - a.total), gone = g.rows.filter(r => r.missing);
    // Places now and before this gameweek; level totals share one, as on League. Nobody has moved in the first week.
    const places = FPL.places(have.map(r => [r.id, r.total])), before = have.some(r => r.total !== r.m.net) ? FPL.places(have.map(r => [r.id, r.total - r.m.net])) : places;
    const me = have.find(r => r.id === S.entry);

    const games = c.f.filter(f => f.event === gw).sort((a, b) => Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time));
    // The week's matches, two to a page: a small scoreboard each (shirts, sides, goals, the
    // winner bold), swiped a page at a time with dots under them.
    const pages = Math.ceil(games.length / 2);
    const strip = `<div class="ms2" data-pages="${pages}">${games.map(f => {
      const over = f.finished_provisional || f.finished, at = f.kickoff_time ? parts(f.kickoff_time) : null, on = f.started && !over;
      const side = (id, g, o) => `<span class="${f.started && g < o ? 'lost' : ''}">${Kits.shirt(c.teams[id].short_name)}${h(c.teams[id].short_name)}<b>${f.started ? g ?? 0 : ''}</b></span>`;
      return `<a class="m2${on ? ' on' : ''}" href="#/match/${f.id}">${side(f.team_h, f.team_h_score, f.team_a_score)}${side(f.team_a, f.team_a_score, f.team_h_score)}<small>${over ? 'Full time' : on ? '● ' + (f.minutes || 0) + '′' : at ? at.weekday + ' ' + at.time : 'To be set'}</small></a>`;
    }).join('')}</div>${pages > 1 ? `<div class="msd">${'<i></i>'.repeat(pages)}</div>` : ''}`;

    const net = r => A.wk(r.m.points, r.m.hits);
    const week = have.slice().sort((a, b) => net(b) - net(a)), best = week.length ? net(week[0]) : 0;

    // You this week: the points and your place among the week's scores, and the group's week
    // as dots on one line (yours ringed, the line filled up to you), then how far you are from
    // the group's average and FPL's.
    let hero = '';
    if (me) {
      const place = week.filter(r => net(r) > net(me)).length + 1, avg = Math.round(week.reduce((a, r) => a + net(r), 0) / week.length);
      const fpl = Number(s.current.average_entry_score) || 0;
      const vals = week.map(net).concat(fpl ? [fpl] : []), lo = Math.min(...vals), hi = Math.max(...vals), at = v => hi === lo ? 50 : (v - lo) / (hi - lo) * 100;
      const marks = [['group', avg], fpl ? ['FPL', fpl] : null].filter(Boolean);
      const line = begun && week.length > 1 ? `<div class="lxr"><div class="lxk" style="--m:${colour(S.entry)}"><b class="lxm" style="width:${at(net(me))}%"></b>${stack(week, r => at(net(r))).map(([r, x, dx]) => `<i class="${r.id === S.entry ? 'me' : ''}" style="left:${x}%;--c:${colour(r.id)};--x:${dx}px"></i>`).join('')}</div>`
        + `<div class="lxe">${marks.map(m => { const d = net(me) - m[1]; return `<span class="${d > 0 ? 'u' : d < 0 ? 'd' : ''}"><b>${d > 0 ? '+' + d : d < 0 ? '−' + -d : '0'}</b> on ${m[0]} average</span>`; }).join('')}</div></div>` : '';
      hero = `<div class="tile glow lvx" style="--t:var(--accent)"><div class="cap">Your gameweek${me.m.chip ? `<span>${CHIP[me.m.chip] || ''}</span>` : ''}</div>`
        + `<div class="lxt"><div class="hero"><b data-n="me">${me.m.points}</b><span>${g.over ? 'points' : `${pips(me.m.lineup, g.players)}<br>${progress(me.m)}`}${me.m.hits ? `, −${me.m.hits}` : ''}</span></div>${begun && week.length > 1 && week.some(r => net(r) !== net(me)) ? `<div class="lxp"><b>${FPL.ordinal(place)}</b><small>of ${week.length} this week</small></div>` : ''}</div>`
        + line + `</div>`;
    }

    // The race: each manager a card filled in their colour as far as their points go this week.
    const table = have.map(r => {
      const fill = Math.max(4, Math.round(Math.max(0, net(r)) / Math.max(1, best) * 100));
      return `<a class="brow${r.id === S.entry ? ' me' : ''}" href="#/manager/${r.id}" style="--c:${colour(r.id)}"><i class="bf" style="--f:${fill / 100}"></i>`
        + `<div class="rk">${places[r.id]}${arrow(before[r.id] - places[r.id])}</div>`
        + `<div class="who"><div class="n"><span class="clip">${h(who(r.id))}</span>${r.m.chip ? `<span class="chp">${CHIP[r.m.chip] || ''}</span>` : ''}</div><div class="sub">${g.over ? '' : pips(r.m.lineup, g.players)}</div></div>`
        + `<div class="bpt"><b class="${begun && have.length > 1 && net(r) === best ? 'top' : g.over ? '' : 'on'}"><span data-n="g${r.id}">${r.m.points}</span>${r.m.hits ? `<u>−${r.m.hits}</u>` : ''}</b><small data-n="t${r.id}">${num(r.total)}</small></div></a>`;
    }).join('') + gone.map(r => `<div class="brow"><div class="rk">–</div><div class="who"><div class="n">${h(who(r.id))}</div><div class="sub">Data missing</div></div></div>`).join('');

    // Under the race while matches are on, two plain buttons side by side: how the week is now
    // expected to end, and the Premier League table as the scores stand.
    const links = s.status === 'live' ? '<div class="rbt"><a class="btn quiet" href="#/predict">Predictions</a><a class="btn quiet" href="#/clubs">Live table</a></div>' : '';
    return A.weekTop(c, gw, 'race', { tag: STATE[s.status], live: s.status === 'live' })
      + `${strip}${hero}${table ? `<div class="brows">${table}</div>` : '<div class="tile"><p class="lead" style="padding:8px 0">Nobody to show yet.</p></div>'}`
      + links + `</div>`;
  };

  // ---- The Gameweek tab ---------------------------------------------------------
  // It opens on the race while a gameweek is being played, on its predictions between the deadline
  // and the first kick-off, and between gameweeks on the next one's matches. #/gameweek/<gw>: that week's matches.
  screens.gameweek = async ([view]) => {
    const c = await core();
    if (!view && c.season.status === 'locked') return screens.predict([]);
    if (view === 'race' || (!view && c.playing)) return screens.live([]);
    const week = A.weekGames(c, view);
    return A.weekTop(c, week.gw, 'matches') + week.html + '</div>';
  };

  // ---- A match -------------------------------------------------------------------
  // #/match/<fixture>: one game as FPL scored it. Who in the group has whom, each
  // side's points player by player, the bonus race, and what happened.
  const EVENT = [['goals_scored', 'Goals'], ['assists', 'Assists'], ['own_goals', 'Own goals'], ['penalties_saved', 'Penalties saved'], ['penalties_missed', 'Penalties missed'], ['red_cards', 'Red cards'], ['yellow_cards', 'Yellow cards'], ['saves', 'Saves']];
  screens.match = async ([raw]) => {
    const c = await core(), s = c.season, f = c.f.find(x => x.id === Number(raw));
    if (!f || !f.event) throw { code: 'notfound' };
    const cur = s.current ? s.current.id : 0, gw = f.event, home = c.teams[f.team_h], away = c.teams[f.team_a], over = f.finished_provisional || f.finished;
    const at = f.kickoff_time ? parts(f.kickoff_time) : null, name = id => (c.el[id] || { web_name: 'Player ' + id }).web_name;
    const top = head(`${home.short_name} v ${away.short_name}`, { back: [c.playing && gw === cur ? '#/live' : '#/gameweek/' + gw, 'Back'], tag: 'Gameweek ' + gw });

    // Who has whom. A gameweek whose deadline has gone: the squads FPL locked for it. One still to
    // come: the squads as they stand now (yours with your transfers when signed in; a Free Hit undone).
    const owners = {}, inMatch = id => c.el[id] && (c.el[id].team === f.team_h || c.el[id].team === f.team_a);
    const add = (id, list) => { for (const p of list) if (inMatch(p.element)) (owners[p.element] ||= []).push({ id, cap: p.cap, bench: p.bench }); };
    if (gw <= cur) {
      const g = await A.gameweek(gw, A.everyone());
      for (const r of g.rows) if (!r.missing) add(r.id, r.picks.picks.map(p => ({ element: p.element, cap: p.multiplier > 1, bench: p.multiplier === 0 })));
    } else {
      const sq = await A.squads();
      for (const id of A.everyone()) if (sq[id]) add(id, sq[id].picks);
    }
    // Owners as small chips in their own colours: captains first with a C, the bench faded.
    const chips = list => `<div class="oc">${list.slice().sort((a, b) => b.cap - a.cap || a.bench - b.bench || (b.id === S.entry) - (a.id === S.entry)).map(o => `<i class="${o.bench ? 'bn' : ''}${o.id === S.entry ? ' me' : ''}" style="--c:${colour(o.id)}">${o.cap ? '<u>C</u>' : ''}${h(who(o.id))}</i>`).join('')}</div>`;
    const soon = !f.started && !!f.event, means = soon ? await A.points(c, gw, f) : {}, xp = id => soon ? means[id] || 0 : null;
    const sideOf = id => c.el[id].team === f.team_h ? home : away;
    const m = f.started ? FPL.match(c.b, f, await get(`event/${gw}/live/`, gw < cur || !c.playing ? 3600 : 60)) : { players: [], events: {}, provisional: false };
    const pts = FPL.byId(m.players);

    // Your group's players, under the side they play for.
    const score = id => f.started ? ((pts[id] || {}).points ?? -99) : xp(id) ?? 0;
    const held = Object.keys(owners).map(Number).sort((a, b) => score(b) - score(a) || owners[b].length - owners[a].length);
    const rowOf = id => { const e = c.el[id], w = flag(e), v = f.started ? (pts[id] ? pts[id].points : 0) : xp(id);
      return `<a class="own2" href="#/player/${id}${f.started ? '/' + gw : ''}">${Kits.shirt(sideOf(id).short_name, e.element_type === 1)}<div class="ow"><div class="on"><b>${h(name(id))}</b>${w && !f.started ? `<span class="${/^(Out|Injured|Banned)$/.test(w) ? 'r' : 'a'}">${h(w)}</span>` : ''}</div>${chips(owners[id])}</div>${v == null ? '' : f.started ? `<em>${v}</em>` : `<em class="xp">${v.toFixed(1)}</em>`}</a>`; };
    const half = t => { const ids = held.filter(id => c.el[id].team === t.id); return ids.length ? `<div class="gsh"><i style="background:${Kits.tone(t.short_name)}"></i>${h(t.name)}</div>${ids.map(rowOf).join('')}` : ''; };
    const group = !held.length ? '' : `<div class="tile"><div class="ct">Your group${f.started ? '<span>FPL points</span>' : soon ? '<span>expected points</span>' : ''}</div>${half(home) + half(away)}</div>`;

    // Where each side stands, from this season's results: [points, goal difference, goals] and its place.
    const table = {};
    for (const t of c.b.teams) table[t.id] = { p: 0, gd: 0, gf: 0, id: t.id };
    for (const x of c.f) if (x.finished && x.team_h_score != null) {
      const a = table[x.team_h], b = table[x.team_a], hs = x.team_h_score, as = x.team_a_score;
      if (!a || !b) continue;
      a.gf += hs; b.gf += as; a.gd += hs - as; b.gd += as - hs;
      if (hs > as) a.p += 3; else if (hs < as) b.p += 3; else { a.p++; b.p++; }
    }
    const order = Object.values(table).sort((x, y) => y.p - x.p || y.gd - x.gd || y.gf - x.gf), place = id => order.findIndex(x => x.id === id) + 1;
    const played = c.f.some(x => x.finished);

    // The scoreboard: both shirts, the names, the score or the kick-off with a countdown.
    const hs = f.team_h_score ?? 0, as = f.team_a_score ?? 0, res = (a, b) => !f.started || a === b ? '' : a > b ? 'w' : 'l';
    const until = f.kickoff_time ? Date.parse(f.kickoff_time) : 0;
    const sub = t => !f.started && played ? `<small class="tp">${FPL.ordinal(place(t.id))}<span> · </span><em>${table[t.id].p} pts</em></small>` : '';
    const board = `<div class="tile sb"><div class="${res(hs, as)}">${Kits.shirt(home.short_name)}<b>${h(home.name)}</b>${sub(home)}</div><strong class="${f.started && !over ? 'on' : ''}">${f.started ? `<i class="${res(hs, as)}">${hs}</i><em>–</em><i class="${res(as, hs)}">${as}</i>` : at ? at.time : 'TBC'}<small>${over ? 'Full time' : f.started ? (f.minutes || 0) + ' min' : at ? at.day : ''}</small>${!f.started && until > Date.now() ? `<em class="cdm" data-until="${until}"></em>` : ''}</strong><div class="${res(as, hs)}">${Kits.shirt(away.short_name)}<b>${h(away.name)}</b>${sub(away)}</div></div>`;
    if (!f.started) {
      // Win chance: each side's expected goals from the forecast's model, played out as scorelines.
      let chance = '';
      const mm = Predict.model(c.b, c.f, gw, []).matches.find(x => x.id === f.id);
      if (mm) {
        const pc = Predict.percents(Predict.outcome(mm.lh, mm.la));
        const th = Kits.tone(home.short_name), ta0 = Kits.tone(away.short_name), ta = ta0 === th ? `color-mix(in srgb, ${ta0} 45%, var(--card))` : ta0;
        chance = `<div class="tile"><div class="ct">Win chance<span>${mm.lh.toFixed(1)}–${mm.la.toFixed(1)} expected goals</span></div><div class="wp3"><div><b>${pc[0]}%</b><span>${h(home.name)}</span></div><div class="d"><b>${pc[1]}%</b><span>Draw</span></div><div class="a"><b>${pc[2]}%</b><span>${h(away.name)}</span></div></div><div class="wpb"><i style="flex:${pc[0]};background:${th}"></i><i class="d" style="flex:${pc[1]}"></i><i style="flex:${pc[2]};background:${ta}"></i></div></div>`;
      }
      // Form: each side's last five results, oldest first, and how hard FPL rates this one for them.
      const last5 = t => c.f.filter(x => x.finished && x.team_h_score != null && (x.team_h === t.id || x.team_a === t.id)).sort((x, y) => Date.parse(x.kickoff_time) - Date.parse(y.kickoff_time)).slice(-5);
      const formRow = (t, fdr) => { const list = last5(t); return `<div class="fm"><div class="fmt">${Kits.shirt(t.short_name)}<b>${h(t.short_name)}</b></div><div class="fmr">${list.map(x => { const mine = x.team_h === t.id, a = mine ? x.team_h_score : x.team_a_score, b = mine ? x.team_a_score : x.team_h_score, r = a > b ? 'W' : a < b ? 'L' : 'D'; return `<a href="#/match/${x.id}" class="r${r}"><b>${r}</b><small>${h((c.teams[mine ? x.team_a : x.team_h] || {}).short_name || '')}</small></a>`; }).join('')}</div><i class="fd" style="background:var(--f${fdr});color:var(--f${fdr}t)">${fdr}</i></div>`; };
      const form = played ? `<div class="tile"><div class="ct">Form<span>difficulty</span></div>${formRow(home, f.team_h_difficulty)}${formRow(away, f.team_a_difficulty)}</div>` : '';
      // When they last met this season.
      const met = c.f.filter(x => x.finished && x.id !== f.id && ((x.team_h === f.team_h && x.team_a === f.team_a) || (x.team_h === f.team_a && x.team_a === f.team_h)));
      const before = met.length ? `<div class="tile slim"><div class="dy" style="margin-top:12px">Last time</div>${met.map(x => A.fixture(c, x)).join('')}</div>` : '';
      // Team news: players with games behind them who FPL marks as doubtful or out.
      const news = c.b.elements.filter(e => (e.team === f.team_h || e.team === f.team_a) && e.minutes >= 180 && flag(e)).sort((a, b) => b.minutes - a.minutes).slice(0, 8);
      const newsTile = news.length ? `<div class="tile"><div class="ct">Team news</div>${news.map(e => { const w = flag(e), bad = /^(Out|Injured|Banned)$/.test(w); return `<a class="tr" href="#/player/${e.id}" style="grid-template-columns:1fr auto">${A.pl(c, e, h(String(e.news || '').replace(/ - .*$/, '') || c.teams[e.team].short_name))}<div class="v"><span class="pill ${bad ? 'out' : 'doubt'}">${h(w)}</span></div></a>`; }).join('')}</div>` : '';
      // The players expected to score most in this match, yours and the group's picked out.
      const tone = id => (owners[id] || []).some(o => o.id === S.entry) ? 'var(--m1)' : owners[id] ? 'var(--muted)' : 'var(--faint)';
      const best = soon ? c.b.elements.filter(e => (e.team === f.team_h || e.team === f.team_a) && xp(e.id) > 0).sort((a, b) => xp(b.id) - xp(a.id)).slice(0, 6) : [];
      const watch = best.length ? `<div class="tile"><div class="ct">Most expected<span>FPL points</span></div>${Charts.bars(best.map(e => ({ name: e.web_name, value: xp(e.id), tip: xp(e.id).toFixed(1), color: tone(e.id), fade: !owners[e.id], bold: !!owners[e.id] })), { x0: 104, rh: 24 })}</div>` : '';
      return top + `<div class="pad">${board}${chance}${group}${form}${watch}${newsTile}${before}</div>`;
    }

    // Everyone who played, the two sides next to each other, the most points first: each row filled
    // as far as his points go, yours in your colour, the group's in white, the rest faint.
    const tone = id => (owners[id] || []).some(o => o.id === S.entry) ? 'var(--m1)' : owners[id] ? 'var(--muted)' : 'var(--faint)';
    const most = Math.max(...m.players.map(p => p.points), 1);   // both sides on one scale
    const on = t => m.players.filter(p => p.team === t.id && p.minutes > 0);
    const side = t => `<div><div class="gsh"><i style="background:${Kits.tone(t.short_name)}"></i>${h(t.name)}</div>${on(t).map(p => `<a class="${(owners[p.id] || []).some(o => o.id === S.entry) ? 'me' : owners[p.id] ? 'ours' : ''}" href="#/player/${p.id}/${gw}" style="--f:${Math.max(0, p.points) / most * 100}%;--c:${tone(p.id)}"><span data-min=".72">${h(name(p.id))}</span><b>${p.points < 0 ? '−' + -p.points : p.points}</b></a>`).join('')}</div>`;
    const teams = on(home).length + on(away).length ? `<div class="tile"><div class="ct">Players<span>FPL points</span></div><div class="vs2">${side(home)}${side(away)}</div>${[...on(home), ...on(away)].some(p => (owners[p.id] || []).some(o => o.id !== S.entry)) ? '<p class="key"><i style="background:var(--m1)"></i>Yours<i style="background:var(--ink)"></i>In the group</p>' : ''}</div>` : '';

    const race = m.players.filter(p => p.bps > 0).sort((a, b) => b.bps - a.bps).slice(0, 6);
    const bonus = race.length ? `<div class="tile"><div class="ct">Bonus race<span>${m.provisional ? 'as it stands' : 'bonus points system'}</span></div>${Charts.bars(race.map(p => ({ name: name(p.id), value: p.bps, tip: p.bonus ? `${p.bps} · +${p.bonus}` : p.bps, color: tone(p.id), fade: !owners[p.id], bold: !!owners[p.id] })), { x0: 104, rh: 24, room: 70 })}</div>` : '';

    // What happened, each side on its own half with the kind of event between them. Goals and what
    // decided the match go under the score, cards and saves at the end.
    const by = (list, t) => list.filter(r => (c.el[r.id] || {}).team === t).map(r => `<span>${h(name(r.id))}${r.value > 1 ? ` <i>×${r.value}</i>` : ''}</span>`).join('');
    const told = keys => EVENT.filter(e => keys.includes(e[0])).map(([k, word]) => { const list = m.events[k] || []; return list.length ? `<div class="ev2"><div>${by(list, f.team_h)}</div><b>${word}</b><div>${by(list, f.team_a)}</div></div>` : ''; }).join('');
    const main = told(['goals_scored', 'assists', 'own_goals', 'penalties_saved', 'penalties_missed', 'red_cards']), rest = told(['yellow_cards', 'saves']);
    return top + `<div class="pad">${main ? board.replace(/<\/div>$/, `<section>${main}</section></div>`) : board}${group}${teams}${bonus}${rest ? `<div class="tile"><div class="ct">Cards and saves</div>${rest}</div>` : ''}</div>`;
  };

  // ---- League ----------------------------------------------------------------
  // In place of a comparison when you follow nobody yet.
  A.noRivals = () => `<div class="tile empty"><b>No rivals yet</b><a class="btn sm" href="${S.league ? '#/setup/rivals' : '#/setup/league'}">Add rivals</a></div>`;
  // The switches along the top of a tab: each option is a screen of its own.
  // Changing view replaces the screen, so Back leaves the tab in one step.
  const tabSeg = (items, on) => `<div class="seg${items.length > 3 ? ' five' : ''}">${items.map(([k, word, to]) => `<a href="${to}" data-act="week" class="${k === on ? 'on' : ''}">${word}</a>`).join('')}</div>`;
  A.leagueTabs = on => tabSeg(S.league ? [['tracked', 'Group', '#/league'], ['all', 'Whole league', '#/league/all'], ['season', 'Season', '#/league/season']] : [['tracked', 'Group', '#/league'], ['season', 'Season', '#/league/season']], on);
  // Gameweek: the week's matches, the race, the predictions, squads, the report.
  // One gameweek at a time: the heading names it, ‹ › beside it go to the weeks either side, and the
  // switch under it has only what that week has. Coming: its matches and predictions. Being played: the
  // race too. Played: the report in the race's place.
  A.weekOver = c => c.ahead || c.season.status === 'provisional'; // the last match of the current week is over
  const weekViews = (c, gw) => {
    const s = c.season, now = s.current ? s.current.id : 0, done = A.weekOver(c), on = gw === now && !done, past = gw < now || (gw === now && done);
    return [on ? ['race', 'Race', '#/live'] : past ? ['report', 'Report', '#/report/' + gw] : null, ['matches', 'Matches', '#/gameweek/' + gw],
      gw === now || (past && gw >= Predict.FIRST) || (now && s.next && gw === s.next.id && c.ahead) ? ['predict', 'Predictions', '#/predict/' + gw] : null,
      gw === now ? ['squads', 'Squads', '#/squads'] : null].filter(Boolean);
  };
  A.weekTop = (c, gw, on, o = {}) => {
    const all = c.b.events.map(e => e.id), at = all.indexOf(gw);
    // The same view of the week next door, or the first that week has.
    const to = n => { const v = weekViews(c, n); return (v.find(x => x[0] === on) || (on === 'race' || on === 'report' ? v.find(x => x[0] === 'predict') : null) || v[0])[2]; };
    const go = (n, mark) => n ? `<a href="${to(n)}" data-act="week" aria-label="Gameweek ${n}">${mark}</a>` : `<i>${mark}</i>`;
    const v = weekViews(c, gw), top = A.weekHead(gw, { ...o, side: '', tag: '' }).replace('<b>', '<b data-min=".6">');
    // Live or Provisional sits by the league's name, so the heading keeps its line.
    const said = o.tag ? `<em class="${o.live ? 'live' : ''}">${o.tag}</em>` : '';
    return (said && !S.league ? top.replace('<div class="h1">', `<div class="lg"><span>${said}</span></div><div class="h1">`) : top.replace('</span></div><div class="h1">', `${said && ' · '}${said}</span></div><div class="h1">`)).replace('</b>', `</b><span class="wk wkh">${o.side || ''}${go(all[at - 1], '‹')}${go(all[at + 1], '›')}</span>`) + `<div class="pad">${v.length > 1 ? tabSeg(v, on) : ''}`;
  };
  A.teamTabs = on => tabSeg([['squad', 'Squad', '#/team'], ['season', 'My season', '#/season']], on);
  A.playerTabs = on => tabSeg([['players', 'Players', '#/players'], ['prices', 'Prices', '#/prices'], ['news', 'News', '#/news'], ['table', 'Table', '#/clubs'], ['run', 'Difficulty', '#/clubs/run']], on);
  // The Gameweek tab's heading: the gameweek, with your league over it.
  A.weekHead = (gw, o = {}) => head(gw ? 'Gameweek ' + gw : 'Gameweek', { over: S.league ? S.league.name : '', ...o });
  // The gameweek the tab is about: the one being played, else the next one, else the last.
  A.weekNow = c => { const s = c.season; return (c.playing ? s.current : s.next || s.current || {}).id; };
  screens.league = async arg => {
    const season = arg[0] === 'season', c = await core(), ids = A.everyone();
    const scope = S.league && arg[0] === 'all' ? 'all' : 'tracked', seg = A.leagueTabs(season ? 'season' : scope);
    // While a gameweek is being played FPL's own table still stands as it did after the one before.
    // Group: rivals, nicknames, house rules and the invite, behind one button in the heading.
    const grp = `<a class="gbtn" href="#/group">${S.tracked.length ? 'Edit group' : 'Add rivals'}</a>`;
    const counting = !season && scope === 'tracked' && c.season.status === 'live'; // the group's points move with the matches
    const top = head(S.league ? S.league.name : 'League', { over: counting ? `Gameweek ${c.season.current.id} so far` : c.season.current ? 'After Gameweek ' + (c.playing && c.season.status !== 'provisional' ? c.season.current.id - 1 : c.season.current.id) : '', side: grp });
    if (season) return top + `<div class="pad">${seg}${await seasonCharts(ids)}</div>`;

    // Everyone needs a league to list: with none chosen there is only the people you track.
    const near = scope === 'tracked' && ids.length > 1, cols = near ? 'grid-template-columns:38px 1fr 40px 58px 58px' : 'grid-template-columns:38px 1fr 44px 66px';
    let rows, more = '';
    if (scope === 'all') {
      const pages = ui.pages || 1, got = [];
      for (let p = 1; p <= pages; p++) got.push(await get(`leagues-classic/${S.league.id}/standings/${p > 1 ? '?page_standings=' + p : ''}`));
      rows = got.flatMap(x => x.standings.results).map(r => ({ id: r.entry, rank: r.rank, was: r.last_rank, name: ids.includes(r.entry) ? who(r.entry) : FPL.proper(r.player_name), team: r.entry_name, gw: r.event_total, total: r.total }));
      if (got[got.length - 1].standings.has_next) more = `<button class="btn quiet" data-act="more-league">Show more</button>`;
    } else {
      // Places are counted among the people you track: nobody else in the league comes into it.
      rows = (await A.group()).map(r => r.lost ? { id: r.id, name: who(r.id), lost: r.lost } : { id: r.id, rank: r.place, was: r.was, name: who(r.id), team: r.team, gw: r.gw, total: r.total, official: r.official, plus: r.plus });
    }
    const first = Math.max(...rows.filter(r => !r.lost).map(r => r.total)), back = r => r.total < first ? '−' + num(first - r.total) : '';
    // House rules: under a total, what was added or taken off (adjusted totals) or the adjusted total (both).
    const show = scope === 'tracked' && (S.rules || {}).show, ruled = show && show !== 'official' && rows.some(r => r.plus);
    const under = r => !ruled || !r.plus ? '' : `<small>${show === 'both' ? num(r.official + r.plus) : (r.plus > 0 ? '+' : '−') + Math.abs(r.plus)}</small>`;
    const bestGw = rows.length > 1 ? Math.max(1, ...rows.filter(r => !r.lost && r.gw != null).map(r => r.gw)) : null;
    const table = `<div class="tile slim"><div class="th" style="${cols}"><span></span><span style="text-align:left">Manager</span><span>GW</span>${near ? '<span>Behind</span>' : ''}<span>Total</span></div>${rows.map(r => r.lost
      ? `<div class="tr" style="${cols}"><div class="rk">–</div><div><div class="n">${h(r.name)}</div><div class="s">Data missing</div></div></div>`
      : `<a class="tr${r.id === S.entry ? ' me' : ''}" href="#/manager/${r.id}" style="${cols}"><div class="rk">${r.rank || '–'}${arrow(r.was && r.rank ? r.was - r.rank : 0)}</div><div style="min-width:0"><div class="n"><i class="mdot" style="background:${A.colour(r.id)}"></i>${h(r.name)}</div><div class="s">${h(r.team || '')}</div></div><div class="v${r.gw != null && r.gw === bestGw ? ' top' : ''}" data-n="lg${r.id}">${r.gw ?? ''}</div>${near ? `<div class="v bh">${back(r)}</div>` : ''}<div class="v b"><span data-n="lt${r.id}">${num(r.total)}</span>${under(r)}</div></a>`).join('')}</div>`;
    const wait = '';
    const house = '';
    return top + `<div class="pad">${seg}${table}${more}${house}${wait}</div>`;
  };
  acts['more-league'] = () => { ui.pages = (ui.pages || 1) + 1; A.draw(); };

  // The season so far for the managers you track, as four charts.
  async function seasonCharts(ids) {
    const got = await Promise.all(ids.map(id => get(`entry/${id}/history/`).then(x => ({ id, weeks: x.current || [], past: x.past || [] }), () => ({ id, weeks: [], past: [] }))));
    const hs = got.filter(x => x.weeks.length);
    if (ids.length < 2) return A.noRivals();
    const ever = allTime(got);
    if (hs.length < 2) return `<div class="tile"><p class="lead" style="padding:0">Fills in after the first gameweek.</p></div>` + ever;
    // Counted as FPL's league table counts: from the gameweek the league started.
    const from = await A.start(), gws = [...new Set(hs.flatMap(x => x.weeks.map(w => w.event)))].filter(g => g >= from).sort((a, b) => a - b);
    const totals = hs.map(x => { const m = {}, had = A.carried(x.weeks, from); for (const w of x.weeks) if (w.event >= from) m[w.event] = w.total_points - had; return m; });
    const named = x => ({ name: who(x.id), color: colour(x.id), bold: x.id === S.entry });
    const place = hs.map((x, i) => gws.map(g => totals[i][g] == null ? null : 1 + totals.filter(t => (t[g] ?? -Infinity) > totals[i][g]).length));
    const order = hs.map((x, i) => i).sort((a, b) => (totals[b][gws[gws.length - 1]] ?? 0) - (totals[a][gws[gws.length - 1]] ?? 0));
    const bump = Charts.bump(order.map(i => named(hs[i])), order.map(i => place[i]), gws);
    const sum = (x, key) => x.weeks.reduce((a, w) => a + (w[key] || 0), 0);
    // Head to head: your week against each of theirs, won, level or lost, with the margin.
    const duels = hs.some(x => x.id === S.entry) ? FPL.headToHead(Object.fromEntries(hs.map(x => [x.id, x.weeks])), S.entry, A.hitsWeek()).sort((a, b) => (b.won - b.lost) - (a.won - a.lost)) : [];
    const h2h = duels.length ? `<div class="tile"><div class="ct">Head to head<span>you against each, by gameweek</span></div>${Charts.results(duels.map(d => ({ name: who(d.id), weeks: d.weeks, tip: `${d.won}–${d.drawn}–${d.lost}` })), gws)}<p class="key"><i style="background:var(--f1)"></i>Won<i style="background:var(--f3)"></i>Level<i style="background:var(--f5)"></i>Lost</p></div>` : '';

    // The group's average each week, for Form below (hits off only where the group's rule says so).
    const c = await core();
    const ptsAt = (x, g) => { const w = x.weeks.find(v => v.event === g); return w ? A.wk(w.points, w.event_transfers_cost) : null; };
    const grid = gws.map(g => hs.map(x => ptsAt(x, g)).filter(v => v != null));
    const gAvg = grid.map(v => v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null);

    // Form: each one's last five weeks against the group's average in those same weeks, so a
    // week that was low for everyone doesn't count against anyone. Hot: above the group in four
    // or five of them; cold: in one or none. The line is the last eight weeks, the dashes the group.
    const last5 = gws.slice(-5), last8 = gws.slice(-8), gAt = g => gAvg[gws.indexOf(g)];
    const recent = hs.map(x => {
      const wk = last5.map(g => { const v = ptsAt(x, g), a = gAt(g); return v == null || a == null ? null : v - a; });
      const ok = wk.filter(d => d != null);
      return { x, wk, by: ok.reduce((t, d) => t + d, 0), above: ok.filter(d => d > 0).length, n: ok.length, v: last8.map(g => ptsAt(x, g)) };
    }).filter(r => r.n).sort((a, b) => b.by - a.by);
    const lowAll = Math.min(...recent.flatMap(r => r.v).filter(v => v != null), ...last8.map(gAt).filter(v => v != null));
    const highAll = Math.max(...recent.flatMap(r => r.v).filter(v => v != null), ...last8.map(gAt).filter(v => v != null));
    const form = recent.length ? `<div class="tile"><div class="ct">Form<span>last 5 gameweeks</span></div><div class="fsm">${recent.map(r => {
      const tag = r.n >= 4 && r.above >= r.n - 1 ? ['gn', 'Hot'] : r.n >= 4 && r.above <= 1 ? ['rd', 'Cold'] : null, by = Math.round(r.by);
      const boxes = r.wk.map(d => `<i class="${d == null ? '' : d > 0 ? 'w' : d < 0 ? 'l' : 'd'}"></i>`).join('');
      return `<a href="#/manager/${r.x.id}" class="${r.x.id === S.entry ? 'me' : ''}"><div class="smh"><b style="--c:${colour(r.x.id)}">${h(who(r.x.id))}</b>${tag ? `<em class="${tag[0]}">${tag[1]}</em>` : ''}</div>${Charts.mini(r.v, colour(r.x.id) === 'var(--faint)' ? 'var(--m1)' : colour(r.x.id), { ref: last8.map(gAt), lo: lowAll, hi: highAll })}<div class="fbx"><span>${boxes}</span><strong class="${by > 0 ? 'gn' : by < 0 ? 'rd' : ''}">${by > 0 ? '+' : by < 0 ? '−' : ''}${Math.abs(by)}</strong></div></a>`;
    }).join('')}</div></div>` : '';

    // Points left on the bench, as stems; hits as cards, only for those who took any.
    const benched = hs.map(x => ({ ...named(x), value: sum(x, 'points_on_bench') })).filter(r => r.value > 0).sort((a, b) => b.value - a.value);
    const hitters = hs.map(x => ({ x, v: sum(x, 'event_transfers_cost'), n: x.weeks.filter(w => w.event_transfers_cost).length })).filter(r => r.v > 0).sort((a, b) => b.v - a.v);
    return `<div class="tile"><div class="ct">Place among you<span>by gameweek</span></div>${bump}</div>` + form + h2h
      + (benched.length ? `<div class="tile"><div class="ct">Left on the bench</div>${Charts.lolly(benched, { room: 34 })}</div>` : '')
      + (hitters.length ? `<div class="tile"><div class="ct">Spent on hits<span>${hs.length - hitters.length ? `${hs.length - hitters.length} took none` : ''}</span></div><div class="hcards${hitters.length < 3 ? ' wide' : ''}">${hitters.map(r => `<div style="--c:${colour(r.x.id)}"><b>−${r.v}</b><span>${h(who(r.x.id))}</span><small>${r.n} ${r.n === 1 ? 'week' : 'weeks'}</small></div>`).join('')}</div></div>` : '') + ever;
  }

  // All-time: your group's past FPL seasons. The records, a table of titles (finishing top of
  // the group in a season), average place and best overall rank, and each season's winner.
  const CUP = '<svg class="cup" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v3.5M8.5 20h7M10 16.5h4"/></svg>';
  function allTime(got) {
    const a = FPL.allTime(Object.fromEntries(got.map(x => [x.id, x.past])));
    if (!a) return '';
    const name = id => `<i class="mdot" style="background:${colour(id)}"></i>${id === S.entry ? 'You' : h(who(id))}`;
    const yr = sn => h(String(sn).replace(/^20(\d\d)\/(\d\d)$/, '$1/$2'));
    const rec = (word, big, m) => `<div><span>${word}</span><b>${big}</b><small class="rby">${name(m.id)} · ${yr(m.season)}</small></div>`;
    const records = `<div class="rct">All-time<span>${a.seasons.length === 1 ? '1 season' : a.seasons.length + ' seasons'}</span></div><div class="ctw atr">${rec('Most points', num(a.most.points), a.most)}${a.top ? rec('Best rank', FPL.short(a.top.rank), a.top) : ''}</div>`;
    const cols = 'grid-template-columns:24px minmax(0,1fr) calc(48px * var(--ts, 1)) calc(40px * var(--ts, 1)) calc(52px * var(--ts, 1))';
    const table = `<section class="att"><div class="th" style="${cols}"><span></span><span style="text-align:left">Manager</span><span>Titles</span><span>Avg</span><span>Best</span></div>${a.table.map((m, i) =>
      `<a class="tr${m.id === S.entry ? ' me' : ''}" href="#/manager/${m.id}" style="${cols}"><div class="rk">${i + 1}</div><div style="min-width:0"><div class="n">${name(m.id)}</div><div class="s">${m.seasons === 1 ? '1 season' : m.seasons + ' seasons'}</div></div><div class="v ttl${m.titles ? ' won' : ''}">${m.titles ? CUP + m.titles : '–'}</div><div class="v">${m.avg.toFixed(1)}</div><div class="v">${m.bestRank ? FPL.short(m.bestRank.rank) : '–'}</div></a>`).join('')}</section>`;
    const champs = `<section><div class="ct">Champions</div>${a.seasons.map(se => { const won = se.rows.filter(r => r.place === 1);
      return `<div class="tr chm" style="grid-template-columns:52px minmax(0,1fr) auto"><div class="yr">${yr(se.season)}</div><div class="n">${won.map(r => name(r.id)).join(' <small>and</small> ')}</div><div class="v">${num(won[0].points)}</div></div>`; }).join('')}</section>`;
    return `<div class="tile rch ever">${records}${table}${champs}</div>`;
  }

  // ---- One manager -----------------------------------------------------------
  // #/manager/<id> is their team now; #/manager/<id>/<gw> their team in an earlier gameweek (from a report).
  screens.manager = async ([raw, wk]) => {
    const id = Number(raw), c = await core(), s = c.season, now = s.current ? s.current.id : 0;
    const gw = Number(wk) > 0 && Number(wk) < now ? Number(wk) : now, past = gw !== now;
    const [entry, hist] = await Promise.all([get(`entry/${id}/`), get(`entry/${id}/history/`)]);
    const weeks = hist.current || [], last = weeks[weeks.length - 1];
    const name = A.everyone().includes(id) ? who(id) : FPL.proper(`${entry.player_first_name} ${entry.player_last_name}`);
    const then = past ? weeks.find(w => w.event === gw) : null;
    const strip3 = list => `<div class="three">${list.map(([v, w]) => `<div class="st"><b>${v}</b><span>${w}</span></div>`).join('')}</div></div>`;
    let body = then ? strip3([[then.points, 'GW' + gw], [FPL.short(then.overall_rank), 'Overall'], [num(then.total_points), 'Total']])
      : strip3([[num(entry.summary_overall_points), 'Points'], [FPL.short(entry.summary_overall_rank), 'Overall'], [last ? last.points : '–', last ? 'GW' + last.event : 'Gameweek']]);
    if (gw) {
      const g = await A.gameweek(gw, [id]), r = g.rows[0];
      // While the week is being played FPL's own figures lag: the points are counted from the players, as on Race.
      if (!past && c.playing && !r.missing) {
        const at = weeks.findIndex(w => w.event === gw), so = { event: gw, points: r.m.points, total_points: r.total, overall_rank: entry.summary_overall_rank };
        if (at < 0) weeks.push(so); else weeks[at] = { ...weeks[at], ...so };
        body = strip3([[r.m.points, 'GW' + gw], [FPL.short(entry.summary_overall_rank), 'Overall'], [num(r.total), 'Total']]);
      }
      body += r.missing ? `<div class="pad">${lost(r.missing)}</div>` : pitch(c, r.m.lineup, scored(g.players), { gw: past || s.status !== 'locked' ? gw : 0, past });
      if (!r.missing) {
        let moves = [];
        try { moves = FPL.netMoves((await get(`entry/${id}/transfers/`)).filter(t => t.event === gw)); } catch { /* left out */ }
        const pts = pid => (g.players[pid] || { points: 0 }).points, nm = pid => h((c.el[pid] || {}).web_name || '');
        // Each move: the player in over the one out, and what it has brought this gameweek so far.
        const kicked = past || s.status !== 'locked', move = t => A.swap(c, kicked ? { ...t, got: pts(t.in), gave: pts(t.out), gain: pts(t.in) - pts(t.out) } : t);
        // Chips: all four for this half of the season, used or still in hand.
        const chipRow = FPL.chips(c.b, hist, s.next ? s.next.id : s.current.id).map(x => `<div class="cp${x.used ? ' used' : ''}">${x.label}<small>${x.used ? 'Used GW' + x.used : x.until ? 'By GW' + x.until : ''}</small></div>`).join('');
        // You against them, week by week, when it is a rival's page.
        let h2h = '';
        if (id !== S.entry && A.everyone().includes(id)) {
          const mine = (await get(`entry/${S.entry}/history/`).catch(() => ({}))).current || [];
          const r = FPL.headToHead({ [S.entry]: mine, [id]: weeks }, S.entry)[0];
          if (r && r.weeks.length) h2h = `<div class="tile"><div class="ct">You against ${h(name)}<span>${r.won}–${r.drawn}–${r.lost}</span></div>${Charts.results([{ name: 'You', bold: true, weeks: r.weeks, tip: (t => (t > 0 ? '+' : t < 0 ? '−' : '') + Math.abs(t))(r.weeks.reduce((a, w) => a + w.by, 0)) }], r.weeks.map(w => w.gw))}</div>`;
        }
        body += `<div class="pad" style="margin-top:10px">`
          + (moves.length ? `<div class="tile"><div class="ct">Gameweek ${gw} moves${r.m.hits ? `<span style="color:var(--down)">−${r.m.hits} hit</span>` : ''}</div>${moves.map(move).join('')}</div>` : '')
          + h2h
          + (weeks.length ? `<div class="tile"><div class="ct">Points<span>${num(weeks[weeks.length - 1].total_points)} in all</span></div>${Charts.columns(weeks.map(w => w.points), { labels: weeks.map(w => w.event), hi: past ? Math.max(0, weeks.findIndex(w => w.event === gw)) : weeks.length - 1, label: true, color: colour(id) === 'var(--faint)' ? 'var(--m1)' : colour(id) })}</div>` : '')
          + `</div><div class="chips" style="margin-top:10px">${chipRow}</div>`;
      }
    }
    // ‹ Gameweek N ›: their team a week at a time, back as far as their first.
    const played = weeks.map(w => w.event).filter(g => g <= now), at = played.indexOf(gw);
    const step = g => g == null ? '<i></i>' : `<a href="#/manager/${id}${g === now ? '' : '/' + g}" data-act="week">${g < gw ? '‹' : '›'}</a>`;
    const chooser = gw && at >= 0 && played.length > 1 ? `<div class="wk">${step(played[at - 1])}<b>Gameweek ${gw}</b>${step(played[at + 1])}</div>` : '';
    return head(name, { back: past ? [`#/report/${gw}`, 'Report'] : ['#/league', 'League'], sub: entry.name }) + `<div class="pad" style="margin-bottom:10px">` + chooser + body;
  };

  // ---- Setting up --------------------------------------------------------------
  // Three steps: your team id, which league, which rivals. Settings sends you
  // back into the second or third to change them.
  const setup = () => (ui.setup ||= { entry: S.entry, league: S.league, picked: S.tracked.slice() });
  const doneWord = n => n === 0 ? 'Carry on without rivals' : n === 1 ? 'Track 1 rival' : `Track ${n} rivals`;
  // The app's own mark, for the first screen.
  const MARK = window.MARK || '';   // the app icon as markup (mark.js, written by scripts/icon.py)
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
        + `<div class="pad"><a class="tile found" href="#/setup"><span><b>${h(e.name)}</b><small>${h(FPL.proper(`${e.player_first_name} ${e.player_last_name}`))}</small></span><em>Not you?</em></a>`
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
      return head('Pick your rivals', { back: ['#/setup/league', 'League'], side: steps(3), sub: 'Up to seven' }) + `<div class="pad"><div class="tile slim">${rows.map(r => `<button class="pick${st.picked.includes(r.entry) ? ' on' : ''}" data-act="setup-tick" data-id="${r.entry}"><span>${h(FPL.proper(r.player_name))}<small>${h(r.entry_name)}</small></span><i class="box"></i></button>`).join('')}</div>${got[got.length - 1].standings.has_next ? '<button class="btn quiet" data-act="setup-more">Show more</button>' : ''}</div><div class="dock"><button class="btn" id="setup-done" data-act="setup-done">${doneWord(st.picked.length)}</button></div>`;
    }
    // A league link was given: its members, to say which one you are.
    if (step === 'who' && st.who) {
      const pages = st.pages || 1, got = [];
      for (let p = 1; p <= pages; p++) got.push(await get(`leagues-classic/${st.who}/standings/${p > 1 ? '?page_standings=' + p : ''}`));
      st.whoName = got[0].league.name;
      return head('Which one is you?', { back: ['#/setup', 'Back'], side: steps(2) }) + `<div class="pad"><p class="lead">${h(st.whoName)}</p><div class="tile slim">${got.flatMap(x => x.standings.results).map(r => `<button class="pick" data-act="setup-me" data-id="${r.entry}"><span>${h(FPL.proper(r.player_name))}<small>${h(r.entry_name)}</small></span><i class="go"></i></button>`).join('')}</div>${got[got.length - 1].standings.has_next ? '<button class="btn quiet" data-act="setup-more">Show more</button>' : ''}</div>`;
    }
    // Where the link is: the address it comes from, and the way there in three short steps.
    // The Android app is listed in the phone's share sheet, so there the page is simply shared to it.
    if (step === 'find') {
      const share = A.native.inApp && /Android/.test(navigator.userAgent);
      return head('Your FPL link', { back: ['#/setup', 'Back'] }) + `<div class="pad"><div class="tile addr"><div class="bar"><span>fantasy.premierleague.com/entry/</span><b>1234567</b><span>/event/16</span></div><small>Your Points page</small></div>`
        + `<div class="tile slim">${['Sign in on the FPL website', 'Open Points', share ? 'Share the page to Sidekick' : 'Copy the address and come back'].map((t, i) => `<div class="lr tall"><i class="n">${i + 1}</i>${t}</div>`).join('')}</div>`
        + `<a class="btn" href="https://fantasy.premierleague.com/" rel="noopener">Open the FPL website</a></div>`;
    }
    // The first screen: one line, one button, one quiet way round.
    // In the phone app the button signs in on FPL's own site and the team is found from that.
    // The other way (and the only one in a browser) is a box that takes anything that says who
    // you are: a link to your team or league, an invite from your group, or the team ID itself.
    // While that box is empty its button pastes; once there is something in it, it carries on.
    const top = `<div class="start">${S.entry ? `<a class="lg bk" href="#/settings" data-act="back" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg></a>` : ''}${MARK}<h1>Fantasy Sidekick</h1>`;
    // In the phone app signing in comes first; a team link is the quiet way round (for anyone
    // who can't sign in inside an app). Without the sign-in, Team can't show this week's transfers.
    if (A.native.signin && st.way !== 'link') {
      return top + `<p>Sign in to FPL to find your team.</p>${st.err ? `<p class="err">${st.err}</p>` : ''}`
        + `<button class="btn" data-act="setup-signin">${st.busy ? 'Looking' : 'Sign in to FPL'}</button>`
        + `<button class="alt" data-act="setup-way" data-v="link">Use a team link instead</button><div class="foot"></div></div>`;
    }
    const paste = canPaste() && !st.typed;
    const back = A.native.signin ? `<button class="alt" data-act="setup-way" data-v="">Sign in to FPL instead</button>` : '';
    return top + `<p>Paste your FPL link or a group invite.</p>`
      + `<div class="field"><input id="entry" data-input="setup-entry" inputmode="numeric" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="FPL link or team ID" value="${h(st.typed || '')}"></div>${st.err ? `<p class="err">${st.err}</p>` : ''}`
      + `<button class="btn" id="setup-go" data-act="setup-find">${st.busy ? 'Looking' : paste ? 'Paste link' : 'Continue'}</button>`
      + `<a class="alt" href="#/setup/find">Where’s my link?</a>${back}<div class="foot"></div></div>`;
  };
  acts['setup-way'] = el => { const st = setup(); st.way = el.dataset.v; st.err = ''; st.typed = ''; A.draw(); };
  acts['setup-signin'] = () => { setup().err = ''; A.native.tell({ type: 'signin' }); };
  // FPL's sign-in screen has closed (the phone app shows it; see native.js).
  A.signedIn = entry => {
    const st = setup(), at = location.hash.replace(/^#\/?/, '');
    // Signed in from Team or Settings, to see the team as it stands: nothing to set up.
    if (S.entry && !/^(setup|join)/.test(at)) return A.draw();
    // From an invite: the group is known, so you are either in it or join it with its rivals ticked.
    if (entry > 0 && ui.join && at.startsWith('join')) {
      const j = ui.join;
      if (j.people.some(m => m.id === entry)) return acts['join-me']({ dataset: { id: entry } });
      ui.setup = { entry: null, league: j.league, picked: j.people.slice(0, 7).map(m => m.id), invited: true };
      return take(String(entry));
    }
    if (entry > 0) return take(String(entry));
    if (entry === 0) { st.err = 'That FPL account has no team yet.'; A.draw(); }
  };
  // Whether a tap can read the clipboard: through the phone app, or a browser that allows it.
  const canPaste = () => A.native.inApp || !!(navigator.clipboard && navigator.clipboard.readText);
  typed['setup-entry'] = el => {
    const st = setup(), was = !!st.typed;
    st.typed = el.value;
    const go = document.getElementById('setup-go');
    if (go && was !== !!st.typed && !st.busy) go.textContent = canPaste() && !st.typed ? 'Paste link' : 'Continue';
  };
  acts['setup-wide'] = () => { setup().wide = true; A.draw(); };
  // What was typed, pasted or shared, read as whichever it is. quiet: it was only found on the
  // clipboard, so text that isn't one of ours is passed over without a word.
  async function take(text, quiet) {
    const st = setup();
    const asked = FPL.inviteFrom(text);
    if (asked) { st.typed = ''; location.hash = FPL.invite(asked.league, asked.ids, asked.rules); return; }
    const id = FPL.entryId(text), league = id ? null : FPL.leagueId(text);
    if (league) { st.typed = ''; st.err = ''; st.who = league; st.pages = 1; location.hash = '#/setup/who'; return; }
    if (!id) { if (!quiet) { st.err = String(text || '').trim() ? 'That isn’t an FPL link or a team ID.' : 'Copy your FPL link first.'; A.draw(); } return; }
    st.typed = String(text).trim().slice(0, 200); st.err = ''; st.busy = true;
    if (location.hash.replace(/^#\/?/, '') !== 'setup') location.hash = '#/setup'; else A.draw();
    try { await A.pull(`entry/${id}/`); st.entry = id; st.busy = false; if (id !== S.entry && !st.invited) { st.league = null; st.picked = []; } location.hash = st.invited ? '#/setup/rivals' : '#/setup/league'; }
    catch (e) { st.busy = false; st.err = e.code === 'notfound' ? 'FPL has no team with that ID.' : A.missing(e.code); A.draw(); }
  }
  acts['setup-find'] = async () => {
    const st = setup(), box = document.getElementById('entry');
    st.typed = box ? box.value : '';
    if (st.typed.trim()) return take(st.typed);
    if (!canPaste()) { if (box) box.focus(); return; }
    // The phone app reads its clipboard and answers through A.given; a browser asks the person itself.
    if (A.native.inApp) return A.native.tell({ type: 'clip' });
    try { take(await navigator.clipboard.readText()); } catch { if (box) box.focus(); }
  };
  // From the phone app. shared: a page sent to Sidekick from the share sheet. clip: the clipboard,
  // after a tap on Paste, or (quiet) looked at when set-up's first screen comes to the front.
  A.given = (text, how) => {
    text = String(text || '').slice(0, 600);
    const first = !S.entry && location.hash.replace(/^#\/?/, '').replace(/^setup$/, '') === '';
    if (how.type === 'clip' && how.quiet) { const st = setup(); if (first && !st.busy && !st.typed && text !== st.seen && FPL.isLink(text)) { st.seen = text; take(text, true); } return; }
    if (how.type === 'clip') return take(text);
    // Shared in: an invite always opens. A team or league link sets a new phone up; on one already set up it waits in the box.
    if (FPL.inviteFrom(text) || !S.entry) return FPL.isLink(text) ? take(text) : undefined;
    if (FPL.isLink(text)) { ui.setup = null; setup().typed = text.trim().slice(0, 200); location.hash = '#/setup'; A.draw(); }
  };
  // On set-up's first screen, a link already on the clipboard is picked up without a tap (the app decides whether it may look).
  A.wantsClip = () => !S.entry && location.hash.replace(/^#\/?/, '').replace(/^setup$/, '') === '' && !setup().typed;
  acts['setup-me'] = el => {
    const st = setup(), id = Number(el.dataset.id);
    st.entry = id; st.league = { id: st.who, name: st.whoName || 'Your league' }; st.picked = []; st.pages = 1;
    location.hash = '#/setup/rivals';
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
    S.entry = st.entry; S.me = { player: FPL.proper(`${e.player_first_name} ${e.player_last_name}`), team: e.name }; S.league = st.league; S.tracked = st.picked.filter(id => id !== st.entry);
    for (const r of st.members || []) if (S.tracked.includes(r.entry)) S.people[r.entry] = { player: FPL.proper(r.player_name), team: r.entry_name };
    A.save(); ui.setup = null; ui.pages = 1;
    location.hash = '#/home'; joined();
  };
  // Right after joining, in the phone app, the phone asks once whether Sidekick may send
  // notifications: a reminder two hours before each deadline and one when the teams are out.
  // Each can be turned off in Settings.
  function joined() {
    if (!A.native.inApp || S.remind) return;
    S.remind = { hours: true, out: true }; A.save();
    A.native.tell({ type: 'askNotifications' }); A.native.remind();
  }
  // ---- Joining from an invite ------------------------------------------------------
  // #/join/<league>/<team>.<team>...: a link one of the group sent (Settings, Invite
  // your group). It names the league and everyone in the group, so all that is
  // left to say is which of them you are.
  screens.join = async ([league, list, packed]) => {
    const asked = FPL.inviteFrom(`#/join/${league}/${list}${packed ? '/' + packed : ''}`);
    if (!asked) { A.swapTo(S.entry ? '#/home' : '#/setup'); return ''; }
    const found = (await Promise.all(asked.ids.map(id => get(`entry/${id}/`).then(e => ({ id, player: FPL.proper(`${e.player_first_name} ${e.player_last_name}`), team: e.name, league: ((e.leagues || {}).classic || []).find(l => l.id === asked.league) }), () => null)))).filter(Boolean);
    if (!found.length) throw { code: 'unavailable' };
    const name = (found.find(m => m.league) || { league: { name: 'Your league' } }).league.name;
    ui.join = { league: { id: asked.league, name }, people: found, rules: asked.rules || null };
    // Already in this group: the link may only be bringing the group's house rules up to date.
    const mine = asked.rules && S.entry && S.league && S.league.id === asked.league && asked.ids.includes(S.entry);
    const rules = mine ? `<div class="tile"><div class="ct">House rules</div><p class="lead" style="padding:0 0 12px">This link carries your group’s house rules: ${[asked.rules.ledger.length ? (asked.rules.ledger.length === 1 ? 'one entry' : asked.rules.ledger.length + ' entries') : '', asked.rules.hitsWeek ? 'hits off the week score' : '', asked.rules.win || asked.rules.low ? 'points every gameweek' : ''].filter(Boolean).join(', ')}.</p><button class="btn" data-act="join-rules">Use these house rules</button></div>` : '';
    if (A.native.signin && !mine && !ui.joinList) return `<div class="start">${S.entry ? `<a class="lg bk" href="#/home" data-act="back" aria-label="Home"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg></a>` : ''}${MARK}<h1>${h(name)}</h1><p>Sign in to FPL to join your group.</p>`
      + `<button class="btn" data-act="setup-signin">Sign in to FPL</button><button class="alt" data-act="join-list">Pick yourself instead</button><div class="foot"></div></div>`;
    return head(mine ? 'Your group' : 'Which one is you?', { over: name, back: S.entry ? ['#/home', 'Home'] : null })
      + `<div class="pad">${rules}${mine ? '<p class="lead">Or set this phone up again as someone else.</p>' : ''}<div class="tile slim">${found.map(m => `<button class="pick" data-act="join-me" data-id="${m.id}"><span>${h(m.player)}<small>${h(m.team)}</small></span></button>`).join('')}</div><button class="btn quiet" data-act="join-other">I’m not on this list</button></div>`;
  };
  acts['join-list'] = () => { ui.joinList = true; A.draw(); };
  acts['join-me'] = el => {
    const j = ui.join, id = Number(el.dataset.id), me = j && j.people.find(m => m.id === id);
    if (!me) return;
    S.entry = id; S.me = { player: me.player, team: me.team }; S.league = j.league;
    S.tracked = j.people.filter(m => m.id !== id).slice(0, 7).map(m => m.id);
    for (const m of j.people) if (m.id !== id) S.people[m.id] = { player: m.player, team: m.team };
    if (j.rules) S.rules = j.rules;
    A.save(); ui.setup = null; ui.join = null; ui.pages = 1;
    location.hash = '#/home'; joined();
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
