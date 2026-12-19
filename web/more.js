// The screens behind "More": Fixtures, Players, one player's page, Prices,
// Team news and Settings.
(function () {
  'use strict';
  const A = App, { S, ui, get, core, h, head, num, who, parts, flag, screens, acts, typed } = A;
  const back = ['#/more', 'More'];
  const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const seg = (key, now, options) => `<div class="seg">${options.map(([v, word]) => `<button data-act="set" data-k="${key}" data-v="${v}" class="${v === now ? 'on' : ''}">${word}</button>`).join('')}</div>`;
  // The fifteen in your squad at the last deadline, or none if FPL can't say.
  async function mine(c) {
    if (!c.season.current) return [];
    // Your squad as it stands: with this week's transfers when you're signed in, as A.squads() has it.
    try { const now = (await A.squads())[S.entry]; if (now) return now.picks.map(p => p.element); } catch { /* the last deadline's, below */ }
    try { return (await get(`entry/${S.entry}/event/${c.season.current.id}/picks/`, c.playing ? 120 : 3600)).picks.map(p => p.element); } catch { return []; }
  }

  // ---- More: you at the top, then each section as a card with what's in it now ----
  const ICONS = {
    fixtures: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    players: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
    prices: '<path d="M4 16.5l5-5 4 4 7-7"/><path d="M15 8.5h5v5"/>',
    news: '<rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M12 8.5v7M8.5 12h7"/>',
    settings: '<circle cx="12" cy="12" r="2.8"/><path d="M12 3.8v2.4M12 17.8v2.4M3.8 12h2.4M17.8 12h2.4M6.2 6.2l1.7 1.7M16.1 16.1l1.7 1.7M6.2 17.8l1.7-1.7M16.1 7.9l1.7-1.7"/>',
    invite: '<path d="M12 14.5V4M8 8l4-4 4 4"/><path d="M5 12.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6"/>',
    rivals: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.6 14.5c2.5 0 4.3 1.4 4.9 4"/>',
    names: '<path d="M4 12.5V5a1 1 0 0 1 1-1h7.5L20 11.5 12.5 19z"/><circle cx="8.5" cy="8.5" r="1.3"/>',
    team: '<path d="M8.5 4 3 7l2 4.2 2.2-1V20h9.6v-9.8l2.2 1L21 7l-5.5-3a3.6 3.6 0 0 1-7 0z"/>',
    rules: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-3-2-3 2-3-2-3 2V5a1 1 0 0 1 1-1z"/><path d="M9.5 9h5M9.5 12.5h5"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    remind: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    zone: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    signin: '<circle cx="8" cy="15" r="3.5"/><path d="m10.5 12.5 8-8M16 7l2.5 2.5"/>',
    league: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v3.5M8.5 20h7M10 16.5h4"/>',
    help: '<circle cx="12" cy="12" r="8"/><path d="M9.8 9.7a2.3 2.3 0 1 1 3.2 2.1c-.7.3-1 .8-1 1.5v.3"/><path d="M12 16.4v.2"/>',
    terms: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4M9.5 12h6M9.5 15.5h6"/>',
    privacy: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  };
  const ICONS_SVG = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  const ic = (k, tone) => `<i class="ico" style="--t:var(--${tone})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg></i>`;
  const short = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'm' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : num(n);
  const th = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  A.icon = ic;

  screens.more = async () => {
    const c = await core(), s = c.season, safe = p => p.catch(() => null);
    const [me, rows, squad] = await Promise.all([safe(get(`entry/${S.entry}/`)), S.tracked.length ? safe(A.group()) : null, safe(A.squads().then(x => x[S.entry] ? x[S.entry].picks.map(p => p.element) : mine(c)))]);
    // You: a ring for how far up everyone you are, and your place in the group.
    let you = '';
    if (me) {
      const rank = me.summary_overall_rank, all = c.b.total_players || 0, top = rank && all ? Math.max(0.001, rank / all) : null;
      const pct = top == null ? null : top < 0.01 ? '<1' : String(Math.ceil(top * 100));
      const R = 25, L = 2 * Math.PI * R, fill = top == null ? 0 : Math.max(0.03, 1 - top);
      const ring = `<svg class="yring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="${R}" class="rt"/>${top == null ? '' : `<circle cx="32" cy="32" r="${R}" class="rf" stroke-dasharray="${(L * fill).toFixed(1)} ${L.toFixed(1)}" transform="rotate(-90 32 32)"/>`}</svg>`;
      const ringBox = `<div class="ringb">${ring}<div><small>${pct == null ? '' : 'Top'}</small><b>${pct == null ? '–' : pct + '%'}</b></div></div>`;
      const mine2 = rows && rows.find(r => r.id === S.entry && !r.lost), of = rows ? rows.filter(r => !r.lost).length : 0;
      const stats = [[rank ? short(rank) : '–', 'Overall'], [num(me.summary_overall_points), 'Points'], rank && mine2 && mine2.place ? [th(mine2.place), `Of ${of} in group`] : [num(me.summary_event_points), 'This week']];
      you = `<a class="youc" href="#/season">${ringBox}<div class="yn"><b>${h(me.name || (S.me && S.me.team) || '')}</b><span>Your season</span></div><div class="ys">${stats.map(([v, k]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div></a>`;
    }
    // Each section with what's in it now.
    const nextGame = c.f.filter(f => !f.started && f.kickoff_time).sort((a, b) => Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time))[0];
    const when = nextGame ? parts(nextGame.kickoff_time) : null;
    const gw = (c.playing && s.current ? s.current : s.next || s.current || {}).id;
    const near = e => Number(e.price_change_percent), live = c.b.elements.filter(e => !e.removed);
    // Prices and players as they touch your squad.
    const ownEls = (squad || []).map(id => c.el[id]).filter(Boolean), priced = live.some(e => e.price_change_percent != null);
    const up = ownEls.filter(e => near(e) >= 50).length, down = ownEls.filter(e => near(e) <= -50).length;
    const best = ownEls.slice().sort((a, b) => b.total_points - a.total_points)[0];
    const hurt = squad && squad.length ? squad.map(id => c.el[id]).filter(e => e && flag(e)).length : null;
    const card = (k, title, tone, big, sub, cls = '') => `<a class="cat" href="#/${k}" style="--c:var(--${tone})"><b>${title}</b><em class="${cls}">${big}</em><small>${sub}</small></a>`;
    const cards = [
      card('fixtures', 'Fixtures', 'm1', gw ? 'GW' + gw : 'Season', when ? `${when.weekday} ${when.time}` : 'All played'),
      card('players', 'Players', 'm6', best ? h(best.web_name) : 'Search', best ? `Your top scorer · ${best.total_points}` : 'Every player'),
      card('prices', 'Prices', 'm3', !priced || !ownEls.length ? 'Prices' : up || down ? `${up ? `<span class="pu"><i>▲</i>${up}</span> ` : ''}${down ? `<span class="pd"><i>▼</i>${down}</span>` : ''}` : 'None due', ownEls.length ? 'Your squad' : 'Rises and falls'),
      card('news', 'Team news', 'm7', hurt == null ? 'News' : hurt ? `${hurt} flagged` : 'All fit', hurt == null ? 'Injuries and bans' : 'Your squad', hurt ? 'warn' : hurt === 0 ? 'ok' : ''),
    ].join('');
    const invite = S.league && S.tracked.length ? `<button class="lr tall" data-act="invite">${ic('invite', 'm3')}Invite your group<span>${ui.invited || ''}</span></button>` : '';
    return `<div class="pad" style="padding-top:14px">${you}<div class="cats">${cards}</div>`
      + `<div class="tile slim lst"><a class="lr tall go" href="#/settings">${ic('settings', 'faint')}Settings<span></span></a>${invite}</div></div>`;
  };

  // ---- Fixtures --------------------------------------------------------------
  // Two views. Matches: one gameweek's games day by day, with kick-off times in
  // your time zone or the scores, each opening its match page; the arrows go week
  // by week. Difficulty (#/fixtures/run): every team's next eight gameweeks,
  // coloured from easy to hard by FPL's own rating or by Sidekick's, worked out
  // from results so far.
  const views = on => `<div class="seg">${[['week', 'Matches', '#/fixtures'], ['table', 'Table', '#/fixtures/table'], ['run', 'Difficulty', '#/fixtures/run']].map(([k, word, to]) => `<a href="${to}" data-act="week" class="${k === on ? 'on' : ''}">${word}</a>`).join('')}</div>`;
  screens.fixtures = async ([arg]) => {
    if (arg === 'run') return run();
    if (arg === 'table') return standings();
    const c = await core(), s = c.season, all = [...new Set(c.f.map(f => f.event).filter(Boolean))].sort((a, b) => a - b);
    const gw = all.includes(Number(arg)) ? Number(arg) : (c.playing && s.current ? s.current : s.next || s.current || { id: all[0] }).id, at = all.indexOf(gw);
    const link = (to, mark) => to != null ? `<a href="#/fixtures/${to}" data-act="week">${mark}</a>` : '<i></i>';
    const games = c.f.filter(f => f.event === gw).sort((a, b) => (Date.parse(a.kickoff_time) || 9e15) - (Date.parse(b.kickoff_time) || 9e15));
    const days = [];
    for (const f of games) { const day = f.kickoff_time ? parts(f.kickoff_time).day : 'To be set'; if (!days.length || days[days.length - 1][0] !== day) days.push([day, []]); days[days.length - 1][1].push(f); }
    // A match still to come carries a thin win-chance bar from the forecast's goals model.
    const mm = games.some(f => !f.started) ? FPL.byId(Predict.model(c.b, c.f, gw, []).matches) : {};
    const row = f => A.fixture(c, f, !f.started && mm[f.id] ? { odds: Predict.outcome(mm[f.id].lh, mm[f.id].la) } : {});
    return head('Fixtures', { back }) + `<div class="pad">${views('week')}<div class="wk">${link(all[at - 1], '‹')}<b>Gameweek ${gw}</b>${link(all[at + 1], '›')}</div>`
      + (days.map(([day, list]) => `<div class="tile slim"><div class="dy">${day}</div>${list.map(row).join('')}</div>`).join('') || '<div class="tile"><p class="lead" style="padding:0">No matches are set for this gameweek.</p></div>') + '</div>';
  };
  async function run() {
    const c = await core(), s = c.season, from = (s.next || s.current || { id: 1 }).id, gws = [];
    for (let g = from; g <= Math.min(38, from + 7); g++) gws.push(g);
    if (!s.next && s.current && s.current.finished) return head('Fixtures', { back }) + `<div class="pad">${views('run')}<div class="tile"><p class="lead" style="padding:0">No matches left this season.</p></div></div>`;
    const mode = ui.fdr || 'fpl', easy = ui.fsort === 'easy';
    if (mode === 'form' && !c.rated) c.rated = FPL.ratings(c.f, c.b.teams.map(t => t.id));
    const hard = g => mode === 'form' ? FPL.ratedDifficulty(c.rated, g.opp, g.home) : g.fdr;
    const games = (t, g) => (c.grid[t.id] || {})[g] || [];
    // A blank week counts as the hardest; a double as its easier match, a little easier still.
    const load = t => gws.reduce((a, g) => { const m = games(t, g); return a + (m.length ? Math.min(...m.map(hard)) - (m.length - 1) * .5 : 5); }, 0);
    const teams = c.b.teams.slice().sort((a, b) => easy ? load(a) - load(b) || a.short_name.localeCompare(b.short_name) : a.short_name.localeCompare(b.short_name));
    const cell = m => { const d = hard(m); return `style="background:var(--f${d});color:var(--f${d}t)">${h(c.teams[m.opp].short_name)}<small>${m.home ? 'H' : 'A'}</small>`; };
    const grid = `<div class="fgw"><div class="fg" style="grid-template-columns:max-content repeat(${gws.length},minmax(auto,1fr))"><div class="t h"></div>${gws.map(g => `<div class="h">${g}</div>`).join('')}`
      + teams.map(t => `<div class="t">${h(t.short_name)}</div>` + gws.map(g => { const m = games(t, g); return m.length === 0 ? '<div></div>' : m.length === 1 ? `<div ${cell(m[0])}</div>` : `<div class="dbl">${m.map(x => `<i ${cell(x)}</i>`).join('')}</div>`; }).join('')).join('') + '</div></div>';
    const legend = `<div class="leg">Easy${[1, 2, 3, 4, 5].map(d => `<i style="background:var(--f${d})"></i>`).join('')}Hard</div>`;
    return head('Fixtures', { back }) + `<div class="pad" style="margin-bottom:10px">${views('run')}${seg('fdr', mode, [['fpl', 'FPL rating'], ['form', 'On results']])}<div class="fil"><button data-act="set" data-k="fsort" data-v="${easy ? 'az' : 'easy'}" class="${easy ? 'on' : ''}">Easiest first</button>${legend}</div></div>${grid}`;
  }

  // ---- The Premier League table (#/fixtures/table) -------------------------------
  // From FPL's own scores, so it moves while matches are on: a team playing has a green
  // dot and its points in green, and an arrow says where the live score has moved it.
  // Form: the last five results as W, D and L squares, the latest on the right.
  const squares = (form, n = 5) => { const f = form.slice(-n); while (f.length < n) f.unshift(''); return `<span class="pltq">${f.map(k => `<i class="${k}">${k.toUpperCase()}</i>`).join('')}</span>`; };
  async function standings() {
    const c = await core(), now = FPL.table(c.f, c.b.teams), n = now.length, top = head('Fixtures', { back }) + `<div class="pad">${views('table')}`;
    if (!now.some(r => r.p)) return top + `<div class="tile"><p class="lead" style="padding:0">The table starts after the first matches.</p></div></div>`;
    const playing = now.some(r => r.live), was = playing ? Object.fromEntries(FPL.table(c.f, c.b.teams, false).map((r, i) => [r.id, i + 1])) : {};
    const row = (r, i) => {
      const pos = i + 1, t = c.teams[r.id];
      return `<a class="pltr${pos === 5 || pos === n - 2 ? ' cut' : ''}" href="#/club/${r.id}"><span class="pos${pos <= 4 ? ' hi' : pos > n - 3 ? ' lo' : ''}">${pos}${r.live ? A.arrow(was[r.id] - pos) : ''}</span>`
        + `<span class="tm">${Kits.shirt(t.short_name)}<b data-min=".85">${h(t.name)}</b><b class="sn">${h(t.short_name)}</b>${r.live ? '<i class="ld"></i>' : ''}</span><span class="n">${r.p}</span><span class="n">${r.gd > 0 ? '+' + r.gd : r.gd}</span><span class="p${r.live ? ' on' : ''}">${r.pts}</span>${squares(r.form)}</a>`;
    };
    return top + `<div class="tile plt"><div class="pltr plth"><span></span><span></span><span class="n">P</span><span class="n">GD</span><span class="n">Pts</span><span class="n">Form</span></div>${now.map(row).join('')}</div></div>`;
  }

  // ---- A team (#/club/<id>) ----------------------------------------------------
  // Its place and record, the last five results, the next five games, home and away,
  // goals and clean sheets, and its best FPL scorers with yours marked.
  screens.club = async ([raw]) => {
    const c = await core(), id = Number(raw), t = c.teams[id];
    if (!t) return A.problem({ code: 'notfound' }, '', '#/fixtures/table');
    const all = FPL.table(c.f, c.b.teams), r = all.find(x => x.id === id), pos = all.indexOf(r) + 1, squad = await mine(c);
    const tone = Kits.tone(t.short_name), rec = x => `${x.w}–${x.d}–${x.l}`, per = v => r.p ? (v / r.p).toFixed(1) : '–';
    const hero = `<div class="tile chb" style="--c:${tone}"><div class="cht">${Kits.shirt(t.short_name).replace('<svg', '<svg data-big="1"')}<div><b>${h(t.name)}</b><span>${r.p ? `${th(pos)} · ${r.pts} pts` : 'No games yet'}</span></div></div>`
      + `<div class="chr"><div><b class="w">${r.w}</b><span>Won</span></div><div><b>${r.d}</b><span>Drawn</span></div><div><b class="l">${r.l}</b><span>Lost</span></div><div><b>${r.gd > 0 ? '+' + r.gd : r.gd}</b><span>GD</span></div></div></div>`;
    const last = r.games.slice(-5).reverse().map(({ f, k, home }) => { const o = c.teams[home ? f.team_a : f.team_h]; return `<a class="cfx" href="#/match/${f.id}"><span class="ha">${home ? 'H' : 'A'}</span>${Kits.shirt(o.short_name)}<b>${h(o.name)}</b><em class="${k}">${home ? f.team_h_score : f.team_a_score}–${home ? f.team_a_score : f.team_h_score}</em></a>`; }).join('');
    const next = c.f.filter(f => !f.started && f.event && (f.team_h === id || f.team_a === id)).sort((a, b) => a.event - b.event || (Date.parse(a.kickoff_time) || 0) - (Date.parse(b.kickoff_time) || 0)).slice(0, 5)
      .map(f => { const home = f.team_h === id, d = home ? f.team_h_difficulty : f.team_a_difficulty; return `<a href="#/match/${f.id}" style="background:var(--f${d});color:var(--f${d}t)">${h(c.teams[home ? f.team_a : f.team_h].short_name)}<small>${home ? 'H' : 'A'} · GW${f.event}</small></a>`; }).join('');
    const best = c.b.elements.filter(e => e.team === id && !e.removed).sort((a, b) => b.total_points - a.total_points).slice(0, 5);
    return head('', { back: ['#/fixtures/table', 'Table'] }) + `<div class="pad">${hero}`
      + (last ? `<div class="tile"><div class="ct">Last five</div>${last}</div>` : '')
      + (next ? `<div class="tile"><div class="ct">Next five</div><div class="cnx">${next}</div></div>` : '')
      + (r.p ? `<div class="tile"><div class="ctw"><div><span>Home</span><b>${rec(r.home)}</b></div><div><span>Away</span><b>${rec(r.away)}</b></div><div><span>Goals a game</span><b><i class="nw">${per(r.gf)} <small>for</small></i><em class="gdot"> · </em><i class="nw">${per(r.ga)} <small>against</small></i></b></div><div><span>Clean sheets</span><b>${r.cs}</b></div></div></div>` : '')
      + (best.length ? `<div class="tile"><div class="ct">Top FPL scorers</div>${best.map(e => `<a class="cbp" href="#/player/${e.id}">${Kits.shirt(t.short_name, e.element_type === 1)}<div><b>${h(e.web_name)}${squad.includes(e.id) ? '<i>Yours</i>' : ''}</b><small>${FPL.money(e.now_cost)} · ${e.selected_by_percent}%</small></div><em>${e.total_points}</em></a>`).join('')}</div>` : '')
      + '</div>';
  };

  // ---- Players ---------------------------------------------------------------
  const SORTS = [['now_cost', 'Price', e => FPL.money(e.now_cost)], ['form', 'Form', e => e.form], ['total_points', 'Points', e => e.total_points], ['selected_by_percent', 'Owned', e => e.selected_by_percent + '%']];
  let seen = null; // what the list was last drawn from, so typing redraws only the list
  function list() {
    const { c, squad } = seen, q = ui.pq, words = plain(q.q).split(/\s+/).filter(Boolean), cols = 'grid-template-columns:1fr calc(46px * var(--ts, 1)) calc(38px * var(--ts, 1)) calc(40px * var(--ts, 1)) calc(52px * var(--ts, 1))';
    const rows = c.b.elements.filter(e => !e.removed && (!q.pos || e.element_type === q.pos) && (!q.mine || squad.includes(e.id)) && words.every(w => plain(`${e.web_name} ${e.first_name} ${e.second_name} ${c.teams[e.team].short_name} ${c.teams[e.team].name}`).includes(w)))
      .sort((a, b) => Number(b[q.sort]) - Number(a[q.sort]) || b.total_points - a.total_points);
    return `<div class="th" style="${cols}"><span></span>${SORTS.map(([k, word]) => `<button data-act="psort" data-v="${k}" class="${q.sort === k ? 'on' : ''}">${word}</button>`).join('')}</div>`
      + (rows.slice(0, q.n).map(e => `<a class="tr" href="#/player/${e.id}" style="${cols}">${A.pl(c, e, `${h(c.teams[e.team].short_name)} · ${h(c.types[e.element_type].singular_name_short)}${flag(e) ? ` <b style="color:var(--warn)">${flag(e)}</b>` : ''}`, seen.squad.includes(e.id))}${SORTS.map(([k, , show]) => `<div class="v${q.sort === k ? ' b' : ''}">${show(e)}</div>`).join('')}</a>`).join('') || '<p class="lead" style="padding:10px 0">No players match.</p>')
      + (rows.length > q.n ? `<button class="btn quiet" style="margin:8px 0" data-act="pmore">Show more</button>` : '');
  }
  screens.players = async () => {
    const c = await core();
    ui.pq ||= { q: '', pos: 0, mine: false, sort: 'total_points', n: 40 };
    seen = { c, squad: await mine(c) };
    const q = ui.pq, chip = (on, attrs, word) => `<button data-act="pfil" ${attrs} class="${on ? 'on' : ''}">${word}</button>`;
    return head('Players', { back }) + `<div class="pad"><div class="search"><input data-input="pq" type="search" autocomplete="off" autocapitalize="off" placeholder="Search by name or club" value="${h(q.q)}"></div>`
      + `<div class="fil">${chip(!q.pos && !q.mine, 'data-pos="0"', 'All')}${c.b.element_types.map(t => chip(q.pos === t.id, `data-pos="${t.id}"`, h(t.plural_name))).join('')}${chip(q.mine, 'data-mine="1"', 'My squad')}</div><div class="tile slim" id="plist">${list()}</div></div>`;
  };
  typed.pq = el => { ui.pq.q = el.value; ui.pq.n = 40; const box = document.getElementById('plist'); if (box && seen) box.innerHTML = list(); };
  acts.psort = el => { ui.pq.sort = el.dataset.v; A.draw(); };
  acts.pmore = () => { ui.pq.n += 40; A.draw(); };
  acts.pfil = el => { if (el.dataset.mine) ui.pq.mine = !ui.pq.mine; else { ui.pq.pos = Number(el.dataset.pos); if (!ui.pq.pos) ui.pq.mine = false; } ui.pq.n = 40; A.draw(); };

  // ---- One player ------------------------------------------------------------
  // Our own kit art at the top (no photos or club badges: those belong to the Premier League).
  const POS = { 1: 'goalkeeper', 2: 'defender', 3: 'midfielder', 4: 'forward' };
  const nth = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const one = v => (Math.round(v * 10) / 10).toFixed(1);
  // How a player's points for one gameweek were made: each thing that scored, what it was worth,
  // match by match (two in a double gameweek), from FPL's own breakdown.
  const SCORED = { minutes: 'Minutes played', goals_scored: 'Goals', assists: 'Assists', clean_sheets: 'Clean sheet', defensive_contribution: 'Defensive contribution', saves: 'Saves', penalties_saved: 'Penalty saved', penalties_missed: 'Penalty missed', goals_conceded: 'Goals conceded', own_goals: 'Own goal', yellow_cards: 'Yellow card', red_cards: 'Red card', bonus: 'Bonus' };
  async function weekScore(c, e, gw) {
    const live = await get(`event/${gw}/live/`, 3600).catch(() => null), l = live && (live.elements || []).find(x => x.id === e.id);
    const games = c.f.filter(f => f.event === gw && (f.team_h === e.team || f.team_a === e.team));
    const short = t => (c.teams[t] || {}).short_name || '';
    const match = f => { const home = f.team_h === e.team, them = short(home ? f.team_a : f.team_h);
      return `${home ? '' : '@ '}${h(them)}${f.started && f.team_h_score != null ? ` ${home ? f.team_h_score : f.team_a_score}–${home ? f.team_a_score : f.team_h_score}` : ''}`; };
    const total = l ? l.stats.total_points : 0;
    const blocks = games.map(f => {
      const x = l && (l.explain || []).find(v => v.fixture === f.id), rows = x ? x.stats.filter(s => s.points || s.identifier === 'minutes') : [];
      const lines = rows.length && rows.some(s => s.identifier !== 'minutes' || s.value) ? rows.map(s => `<div class="lr">${SCORED[s.identifier] || h(s.identifier.replace(/_/g, ' '))}<span>${s.identifier === 'minutes' ? s.value + '′' : s.value}</span><em class="${s.points > 0 ? 'gn' : s.points < 0 ? 'rd' : ''}">${s.points > 0 ? '+' + s.points : s.points < 0 ? '−' + -s.points : 0}</em></div>`).join('')
        : `<div class="lr">${f.started ? 'Didn’t play' : 'Not played yet'}<span></span><em>0</em></div>`;
      return (games.length > 1 ? `<div class="wsm">${match(f)}</div>` : '') + lines;
    }).join('');
    return `<div class="tile wsc"><div class="ct">Gameweek ${gw}<span>${games.length === 1 ? match(games[0]) : games.length ? 'two matches' : 'no match'}</span></div>${blocks || '<div class="lr">No match this week<span></span><em>0</em></div>'}<div class="lr wst">Points<span></span><em>${total}</em></div></div>`;
  }
  screens.player = async ([raw, wk]) => {
    const id = Number(raw), c = await core(), e = c.el[id];
    if (!e) return A.problem({ code: 'notfound' }, '', '#/more');
    const sum = await get(`element-summary/${id}/`, 1800), team = c.teams[e.team], s = c.season, type = e.element_type, short = t => (c.teams[t] || {}).short_name || '';
    const same = c.b.elements.filter(x => x.element_type === type), rank = same.filter(x => x.total_points > e.total_points).length + 1;
    const word = flag(e), out = word && /^(Out|Injured|Banned)$/.test(word);

    // The card at the top: big shirt, club, position, how he ranks, then four numbers.
    const full = `${e.first_name} ${e.second_name}`.trim();
    const pills = [`<i>${h(c.types[type].singular_name)}</i>`, rank <= 20 && e.total_points ? `<i class="g">${nth(rank)} best ${h(c.types[type].singular_name_short)}</i>` : '', e.penalties_order === 1 ? '<i>On penalties</i>' : '', e.in_dreamteam ? '<i class="g">Dream Team</i>' : '', word && !e.news ? `<i class="${out ? 'r' : 'a'}">${h(word === 'Doubt' || /%$/.test(word) ? word + (word === 'Doubt' ? '' : ' chance') : word)}</i>` : ''].join('');
    const fig = (v, w) => `<div><b>${v}</b><span>${w}</span></div>`;
    const hero = `<div class="tile phero"><div class="ht"><div class="hk">${Kits.shirt(team.short_name, type === 1)}</div><div class="hi"><a class="hc" href="#/club/${team.id}">${h(team.name)}</a>${full && full !== e.web_name ? `<div class="hf">${h(full)}</div>` : ''}<div class="hp">${pills}</div></div></div>${word && e.news ? `<div class="hn${out ? ' r' : ''}">${h(e.news)}</div>` : ''}<div class="four hs">${fig(FPL.money(e.now_cost), 'Price')}${fig(e.total_points, 'Points')}${fig(e.form, 'Form')}${fig(e.selected_by_percent + '%', 'Owned')}</div></div>`;

    // Points each gameweek (two matches in one week are added together), and the price at each.
    const upto = s.current ? s.current.id : 0, weeks = [], cost = [];
    for (let g = 1; g <= upto; g++) {
      const played = sum.history.filter(x => x.round === g);
      weeks.push(played.reduce((a, x) => a + x.total_points, 0));
      cost.push(played.length ? played[played.length - 1].value : (cost.length ? cost[cost.length - 1] : null));
    }
    const labels = weeks.map((_, i) => i + 1);
    const games = sum.history.filter(x => x.minutes > 0).length;
    const points = games ? `<div class="tile"><div class="ct">Points<span>${one(e.total_points / games)} a match</span></div>${Charts.columns(weeks, { labels, hi: weeks.length - 1, label: true })}</div>` : '';

    // The next matches, each a small card: the other side's shirt, where, when, and how hard.
    const coming = sum.fixtures.filter(f => f.event).slice(0, 5), ep = s.next && Number(e.ep_next);
    const run = coming.length ? `<div class="tile"><div class="ct">Next matches${ep ? `<span>${one(ep)} pts expected next</span>` : ''}</div><div class="mcs">${coming.map(f => {
      const t = f.is_home ? f.team_a : f.team_h, at = f.kickoff_time ? parts(f.kickoff_time) : null;
      return `<a class="mc" href="#/match/${f.id}"><small>GW${f.event}</small>${Kits.shirt(short(t))}<b>${h(short(t))}</b><span>${f.is_home ? 'Home' : 'Away'}</span>${at ? `<span class="d">${at.weekday}</span>` : ''}<i style="background:var(--f${f.difficulty});color:var(--f${f.difficulty}t)">${f.difficulty}</i></a>`;
    }).join('')}</div></div>` : '';

    // Playing time, match by match: a full bar for ninety minutes, faded when he came off the bench.
    const hist = sum.history, apps = hist.filter(x => x.minutes > 0), starts = hist.filter(x => x.starts).length;
    const avgMin = apps.length ? Math.round(apps.reduce((a, x) => a + x.minutes, 0) / apps.length) : 0;
    const vs = x => `${x.was_home ? 'v' : '@'} ${short(x.opponent_team)}`;
    const time = hist.length ? `<div class="tile"><div class="ct">Playing time<span>${apps.length} of ${hist.length} matches</span></div><div class="three in">${fig(apps.length, 'Apps')}${fig(starts, 'Starts')}${fig(avgMin + '′', 'Average')}</div>${Charts.strip(hist.map(x => ({ v: x.minutes / 90, color: x.starts ? 'var(--m1)' : 'color-mix(in srgb, var(--m1) 45%, transparent)', label: x.round, tip: x.minutes ? `${x.minutes}′ ${vs(x)}${x.starts ? '' : ' (sub)'}` : `Didn’t play ${vs(x)}` })))}</div>` : '';

    // Defensive contribution: how often he reaches the mark that earns 2 points (10 for defenders, 12 for the rest).
    const need = FPL.RULES.defensive.need[type];
    let dc = '';
    if (need && apps.length) {
      const hit = apps.filter(x => (x.defensive_contribution || 0) >= need).length, avg = apps.reduce((a, x) => a + (x.defensive_contribution || 0), 0) / apps.length;
      const top = Math.max(need * 1.6, ...hist.map(x => x.defensive_contribution || 0));
      dc = `<div class="tile"><div class="ct">Defensive contribution<span>${need}+ earns 2 pts</span></div><div class="dcx"><div class="ring" style="--p:${Math.round(hit / apps.length * 100)}"><b>${Math.round(hit / apps.length * 100)}%</b></div><div class="three in">${fig(`${hit}/${apps.length}`, 'Reached')}${fig(one(avg), 'A match')}${fig(hit * 2, 'Points')}</div></div>${Charts.strip(hist.map(x => { const v = x.defensive_contribution || 0; return { v: v / top, color: v >= need ? 'var(--accent)' : 'var(--muted)', label: x.round, tip: x.minutes ? `${v} ${vs(x)}` : `Didn’t play ${vs(x)}` }; }), { line: need / top })}</div>`;
    }

    // Per ninety minutes, against every other player in his position who has played 450 minutes or more.
    const pool = same.filter(x => x.minutes >= 450), p90 = (x, k) => x.minutes ? (x[k] || 0) / x.minutes * 90 : 0;
    const rows = [['Points', x => p90(x, 'total_points')], ['xG + xA', x => Number(x.expected_goal_involvements_per_90) || 0], ['Bonus', x => p90(x, 'bonus')]];
    if (type === 1) rows.push(['Saves', x => Number(x.saves_per_90) || 0]);
    if (type <= 2) rows.push(['Clean sheets', x => Number(x.clean_sheets_per_90) || 0]);
    if (need) rows.push(['Def. contribution', x => Number(x.defensive_contribution_per_90) || 0]);
    const meter = ([w, f]) => {
      const v = f(e), below = pool.filter(x => f(x) < v).length, pct = pool.length ? below / pool.length : 0, counted = e.minutes >= 450 && pool.length > 4, topPct = Math.max(1, Math.round((1 - pct) * 100));
      return `<div class="mt"><span>${w}</span><b>${v >= 10 ? Math.round(v) : v.toFixed(2)}</b><div class="bar"><i style="width:${Math.max(3, Math.round(pct * 100))}%;background:var(--${pct >= .8 ? 'accent' : pct >= .5 ? 'm1' : 'muted'})"></i></div><em>${counted ? `top ${topPct}%` : ''}</em></div>`;
    };
    const per90 = e.minutes >= 90 ? `<div class="tile"><div class="ct">Per 90 minutes<span>against other ${POS[type]}s</span></div>${rows.map(meter).join('')}</div>` : '';

    const known = cost.filter(v => v != null), lo = Math.min(...known), hi = Math.max(...known);
    const change = e.cost_change_start;
    const price = known.length > 1 ? `<div class="tile"><div class="ct">Price<span class="${change > 0 ? 'gn' : change < 0 ? 'rd' : ''}">${change ? (change > 0 ? '+' : '−') + '£' + (Math.abs(change) / 10).toFixed(1) + 'm this season' : 'unchanged this season'}</span></div>${Charts.lines([{ name: FPL.money(e.now_cost), values: cost, color: change < 0 ? 'var(--down)' : 'var(--accent)', bold: true, width: 2.5, fill: true }], { top: hi + Math.max(.5, (hi - lo) * .2), bot: lo - Math.max(.5, (hi - lo) * .2), ticks: hi === lo ? [hi] : [hi, lo], fmt: v => (v / 10).toFixed(1), tip: v => FPL.money(v), step: true, h: 96, labels, gut: 46 })}</div>` : '';
    const stat = (v, w) => `<div><b>${v}</b><span>${w}</span></div>`;
    const totals = `<div class="tile"><div class="ct">Season</div><div class="four">${stat(e.goals_scored, 'Goals')}${stat(e.assists, 'Assists')}${stat(type <= 2 ? e.clean_sheets : e.expected_goals, type <= 2 ? 'Clean sheets' : 'xG')}${stat(e.bonus, 'Bonus')}${stat(num(e.minutes), 'Minutes')}${stat(type === 1 ? e.saves : e.expected_assists, type === 1 ? 'Saves' : 'xA')}${stat(e.yellow_cards, 'Yellows')}${stat(need ? e.defensive_contribution : e.penalties_saved, need ? 'Def. actions' : 'Pens saved')}</div></div>`;

    // Who has him among you and your rivals, in the squads as they stand now (a Free Hit squad doesn't count).
    let owners = '';
    if (s.current) {
      const sq = await A.squads(), has = A.everyone().filter(m => sq[m] && sq[m].picks.some(p => p.element === id));
      let sell = '';
      if (has.includes(S.entry)) {
        try { const [moves, hs] = await Promise.all([get(`entry/${S.entry}/transfers/`), get(`entry/${S.entry}/history/`)]); const p = FPL.sellingPrices([id], c.b.elements, moves, hs)[id]; if (p) sell = `you’d sell for ${FPL.money(p.sell)}`; } catch { /* left out */ }
      }
      const role = m => { const p = sq[m].picks.find(x => x.element === id); return p.cap ? 0 : p.vice ? 1 : p.bench ? 3 : 2; };
      // Nobody in the group has him: the tile is left out rather than saying so.
      if (has.length) owners = `<div class="tile"><div class="ct">Among you${sell ? `<span>${sell}</span>` : `<span>${has.length} of ${A.everyone().length}</span>`}</div>${has.length ? `<div class="oc">${has.sort((a, b) => role(a) - role(b)).map(m => `<i class="${role(m) === 3 ? 'bn' : ''}${m === S.entry ? ' me' : ''}" style="--c:${A.colour(m)}">${role(m) === 0 ? '<u>C</u>' : role(m) === 1 ? '<u>V</u>' : ''}${h(who(m))}</i>`).join('')}</div>` : ''}</div>`;
    }
    const now = c.season.current ? c.season.current.id : 0, gw = Number(wk) > 0 && Number(wk) <= now ? Number(wk) : 0;
    const week = gw ? await weekScore(c, e, gw).catch(() => '') : '';
    return head(e.web_name, { back: ['#/players', 'Players'] }) + `<div class="pad">${hero}${week}${run}${points}${owners}${time}${dc}${per90}${price}${totals}</div>`;
  };

  // ---- Prices ----------------------------------------------------------------
  // FPL publishes how near each player is to a price change. Sidekick shows that
  // figure as it is given and makes no forecast of its own.
  screens.prices = async () => {
    const c = await core(), mode = ui.prices || 'rise', now = await A.squads().catch(() => ({}));
    const squad = now[S.entry] ? now[S.entry].picks.map(p => p.element) : await mine(c);
    const all = c.b.elements.filter(e => !e.removed), near = e => Number(e.price_change_percent);
    const who2 = e => A.pl(c, e, `${h(c.teams[e.team].short_name)} · ${FPL.money(e.now_cost)}`, squad.includes(e.id));
    // Your own players first: how close each is to a rise or a fall, and any change since the deadline.
    const gap = e => Math.min(100, Math.abs(near(e)) || 0), dir = e => near(e) > 0 ? 'accent' : 'down';
    const own = squad.map(id => c.el[id]).filter(e => e && (gap(e) >= 10 || e.cost_change_event)).sort((a, b) => !!b.cost_change_event - !!a.cost_change_event || gap(b) - gap(a)).slice(0, 10);
    const moneyMove = v => `<b class="pm ${v > 0 ? 'gn' : 'rd'}">${v > 0 ? '+' : '−'}£${(Math.abs(v) / 10).toFixed(1)}</b>`;
    const ownRow = e => `<a class="pr2" href="#/player/${e.id}">${A.pl(c, e, `${h(c.teams[e.team].short_name)} · ${FPL.money(e.now_cost)}`)}${e.cost_change_event ? `<div class="trk said ${e.cost_change_event > 0 ? 'gn' : 'rd'}">${e.cost_change_event > 0 ? 'Rose' : 'Fell'}</div>` : `<div class="trk">${gap(e) ? `<i style="width:${gap(e)}%;background:var(--${dir(e)})"></i>` : ''}</div>`}<div class="pv">${e.cost_change_event ? moneyMove(e.cost_change_event) : gap(e) ? `<span style="color:var(--${dir(e)})">${near(e) > 0 ? '▲' : '▼'}</span>${Math.round(gap(e))}%` : ''}</div></a>`;
    const mineTile = squad.length ? `<div class="tile slim glow" style="--t:var(--m3)"><div class="ct" style="margin:10px 0 4px">Your squad</div>${own.map(ownRow).join('') || '<p class="lead" style="padding:4px 0 12px">None due to change.</p>'}</div>` : '';
    const top = head('Prices', { back }) + `<div class="pad">${mineTile}${seg('prices', mode, [['rise', 'Rising'], ['fall', 'Falling'], ['done', 'Changed']])}`;
    if (mode === 'done') {
      const moved = all.filter(e => e.cost_change_event).sort((a, b) => b.cost_change_event - a.cost_change_event || b.now_cost - a.now_cost);
      return top + `<div class="tile slim">${moved.map(e => `<a class="pr2" style="grid-template-columns:1fr auto" href="#/player/${e.id}">${who2(e)}<div style="font-size:15px;font-weight:700;color:var(--${e.cost_change_event > 0 ? 'accent' : 'down'})">${e.cost_change_event > 0 ? '+' : '−'}£${(Math.abs(e.cost_change_event) / 10).toFixed(1)}</div></a>`).join('') || '<p class="lead" style="padding:10px 0">No price has moved since the last deadline.</p>'}</div></div>`;
    }
    if (!all.some(e => e.price_change_percent != null)) return top + `<div class="tile"><div class="ct">Data missing</div><p class="lead" style="padding:0">FPL isn’t publishing its price figures right now.</p></div></div>`;
    const rows = all.filter(e => mode === 'rise' ? near(e) > 0 : near(e) < 0).sort((a, b) => Math.abs(near(b)) - Math.abs(near(a)) || b.now_cost - a.now_cost).slice(0, 30);
    const bar = e => { const p = Math.min(100, Math.abs(near(e))); return `<a class="pr2" href="#/player/${e.id}">${who2(e)}<div class="trk"><i style="width:${p}%;background:var(--${mode === 'rise' ? 'accent' : 'down'})"></i></div><div style="text-align:right;font-size:14.5px;font-weight:700">${Math.round(p)}%</div></a>`; };
    return top + `<div class="tile slim">${rows.map(bar).join('') || `<p class="lead" style="padding:10px 0">Nobody is close to a ${mode === 'rise' ? 'rise' : 'fall'}.</p>`}</div></div>`;
  };

  // ---- Team news -------------------------------------------------------------
  screens.news = async () => {
    const c = await core(), scope = ui.news || 'mine', gw = c.season.current ? c.season.current.id : 0;
    const now = scope === 'mine' ? (await A.squads())[S.entry] : null, squad = now ? now.picks.map(p => p.element) : await mine(c);
    const pool = c.b.elements.filter(e => !e.removed && (scope === 'all' || squad.includes(e.id)));
    const hurt = pool.filter(flag).sort((a, b) => Date.parse(b.news_added || 0) - Date.parse(a.news_added || 0));
    const n = ui.newsN || 40, cols = 'grid-template-columns:1fr auto;gap:10px';
    const row = (e, right, under) => `<a class="tr" href="#/player/${e.id}" style="${cols}">${A.pl(c, e, `${h(c.teams[e.team].short_name)}${under ? ' · ' + h(under) : ''}`)}<div class="v">${right}</div></a>`;
    // How likely he is to play, as a coloured pill: red when out, amber when in doubt.
    const odds = e => { const w = flag(e), out = /^(Out|Injured|Banned)$/.test(w); return `<b class="pill ${out ? 'out' : 'doubt'}">${w}</b>`; };
    // Yellow cards so far, drawn as cards.
    const cards = e => `<span class="yc">${'<i></i>'.repeat(e.yellow_cards % 5 || 5)}${e.yellow_cards % 5 ? '<i class="o"></i>'.repeat(5 - e.yellow_cards % 5) : ''}</span>`;
    // Five bookings before Gameweek 19 is a one-match ban; ten before Gameweek 32 is two; fifteen is three.
    const edge = pool.filter(e => (e.yellow_cards === 4 && gw < 19) || (e.yellow_cards === 9 && gw < 32) || e.yellow_cards === 14).sort((a, b) => b.total_points - a.total_points);
    return head('Team news', { back }) + `<div class="pad">${seg('news', scope, [['mine', 'My squad'], ['all', 'Everyone']])}`
      + `<div class="tile slim">${hurt.slice(0, n).map(e => row(e, odds(e), String(e.news || '').split(' - ')[0])).join('') || (scope === 'mine' && squad.length ? `<div class="fit"><b>All ${squad.length} available</b><div>${squad.map(id => c.el[id]).filter(Boolean).sort((a, b) => a.element_type - b.element_type).map(e => `<a href="#/player/${e.id}">${Kits.shirt(c.teams[e.team].short_name, e.element_type === 1)}<span>${h(e.web_name)}</span></a>`).join('')}</div></div>` : '<p class="lead" style="padding:10px 0">Nobody is flagged.</p>')}</div>${hurt.length > n ? '<button class="btn quiet" data-act="news-more">Show more</button>' : ''}`
      + (edge.length ? `<div class="tile slim"><div class="ct" style="margin:8px 0 4px">One booking from a ban</div>${edge.slice(0, scope === 'all' ? 30 : 15).map(e => row(e, cards(e), e.yellow_cards > 5 ? `${e.yellow_cards} yellow cards` : '')).join('')}</div>` : '') + `</div>`;
  };
  acts['news-more'] = () => { ui.newsN = (ui.newsN || 40) + 40; A.draw(); };

  // ---- Settings --------------------------------------------------------------
  screens.settings = async () => {
    ui.setup = null;
    let zones = [];
    try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* an older phone: the device's own zone only */ }
    const R = S.rules || {}, kept = (R.ledger || []).length, inApp = A.native && A.native.inApp, want = S.remind || {};
    const named = A.everyone().filter(id => S.nick[id]).length;
    const sec = (label, rows) => rows.filter(Boolean).length ? `<div class="sl">${label}</div><div class="tile slim lst">${rows.filter(Boolean).join('')}</div>` : '';
    // You: your team on a card, with your league and the FPL sign-in under it.
    const signin = A.native.signin ? (A.native.kept === S.entry
      ? `<button class="pf-r" data-act="signout"><span>FPL sign-in</span><b class="${ui.signout ? 'warn' : ''}">${ui.signout ? 'Tap again to sign out' : 'Sign out'}</b></button>`
      : `<button class="pf-r" data-act="team-signin"><span>FPL sign-in</span><b>Sign in</b></button>`) : '';
    // The picture: the kit you designed on FPL; else your favourite club's; else a plain shirt in blue.
    let entry = null; try { entry = await get(`entry/${S.entry}/`, 3600); } catch { /* the shirt in your colour */ }
    const c = await core(), fav = entry && entry.favourite_team && c.teams[entry.favourite_team];
    const kit = (entry && Kits.fpl(entry.kit)) || (fav ? fav.short_name : null) || { b: '#338ced', s: '#338ced', c: '#fff', k: '#fff' };
    const you = `<div class="tile pf"><a class="pf-t" href="#/setup"><i class="pf-i" style="--k:${typeof kit === 'string' ? Kits.tone(kit) : (kit.st || kit.b)}">${Kits.shirt(kit)}</i><div><b class="clip">${h(S.me ? S.me.team : 'Your team')}</b><small>${S.me ? h(FPL.proper(S.me.player)) : 'Choose your team'}</small></div><span class="pf-b">Change</span></a>`
      + `<a class="pf-r" href="#/setup/league"><span>League</span><b class="clip">${h(S.league ? S.league.name : 'Choose')}</b></a>${signin}</div>`;
    // Group: the same tiles two by two, each with its colour, name and count.
    const tile = (href, act, k, tone, word, val) => `<${href ? `a href="${href}"` : `button data-act="${act}"`} class="gt" style="--c:var(--${tone})"><i>${ICONS_SVG(k)}</i><b>${word}</b><small>${val}</small></${href ? 'a' : 'button'}>`;
    const tiles = [
      tile('#/setup/rivals', '', 'rivals', 'm2', 'Rivals', S.tracked.length ? `${S.tracked.length} tracked` : 'Add'),
      S.tracked.length ? tile('#/names', '', 'names', 'm5', 'Nicknames', named ? `${named} set` : 'None yet') : '',
      S.tracked.length ? tile('#/rules', '', 'rules', 'm8', 'House rules', kept ? `${kept} kept` : R.win || R.low ? 'Every gameweek' : R.hitsWeek ? 'Hits off the week' : 'None yet') : '',
      S.league && S.tracked.length ? tile('', 'invite', 'invite', 'm3', 'Invite', ui.invited || 'Share a link') : '',
    ].filter(Boolean);
    const group = `<div class="sl">Group</div><div class="gts${tiles.length % 2 ? ' odd' : ''}">${tiles.join('')}</div>`;
    const reminders = inApp ? sec('Notifications', [
      ...[['day', 'Deadline, a day before'], ['hours', 'Deadline, two hours before'], ['out', 'Teams are out']].map(([k, word]) => `<button class="lr tall tg${want[k] ? ' on' : ''}" data-act="remind" data-k="${k}">${word}<i class="tog"></i></button>`),
      `<button class="lr tall tg${S.live !== false ? ' on' : ''}" data-act="live-score">Live score<i class="tog"></i></button>`,
      A.native.allowed === false && (want.day || want.hours || want.out || S.live !== false) ? `<button class="lr tall" data-act="notify-settings" style="color:var(--warn)">Notifications are off<span>Turn on</span></button>` : '',
    ]) : '';
    const look = `<div class="sl">Look</div><div class="tile slim lst"><div class="lr tall">Theme<span class="seg2">${[['system', 'Auto'], ['dark', 'Dark'], ['light', 'Light']].map(([v, word]) => `<button data-act="theme" data-v="${v}" class="${S.theme === v ? 'on' : ''}">${word}</button>`).join('')}</span></div>`
      + `<label class="lr tall"><span class="nm" style="margin:0;white-space:nowrap">Time zone</span><select data-input="tz"><option value="">This phone’s</option>${zones.map(z => `<option${z === S.tz ? ' selected' : ''}>${z}</option>`).join('')}</select></label></div>`;
    const about = sec('About', [
      `<a class="lr tall go" href="https://sidekick.teloone.au/help.html">Help<span></span></a>`,
      `<a class="lr tall go" href="https://sidekick.teloone.au/privacy.html">Privacy<span></span></a>`,
      `<a class="lr tall go" href="https://sidekick.teloone.au/terms.html">Terms<span></span></a>`,
    ]);
    return head('Settings', { back }) + `<div class="pad">${you}${group}${reminders}${look}${about}`
      + `<p class="note">Unofficial. Not connected to the Premier League or FPL.${A.native && A.native.version ? `<br>Version ${h(A.native.version)}` : ''}</p></div>`;
  };
  // Nicknames: the short name each person goes by on charts and tables.
  screens.names = async () => head('Nicknames', { back: ['#/settings', 'Settings'] }) + `<div class="pad"><div class="tile slim lst">${A.everyone().map(id => {
    const p = id === S.entry ? S.me : S.people[id];
    return `<label class="lr tall nick"><i class="dot" style="background:${A.colour(id)}"></i><span class="who"><input data-input="nick" data-id="${id}" value="${h(S.nick[id] || '')}" placeholder="${h(who(id))}" autocomplete="off" maxlength="14"><small>${h(p ? FPL.proper(p.player) : '')}</small></span><em><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4"/></svg></em></label>`;
  }).join('')}</div></div>`;
  // Two taps, so a stray one doesn't sign you out.
  acts.signout = () => { if (!ui.signout) { ui.signout = true; A.draw(); setTimeout(() => { ui.signout = false; }, 4000); return; } ui.signout = false; A.native.tell({ type: 'signout' }); };
  // ---- House rules -------------------------------------------------------------
  // A group's own penalties and bonuses: a ledger kept on this phone and sent
  // along with the invite link. Each entry counts once towards season totals.
  // Gameweek scores are FPL's (hits come off the total only) unless the group
  // also takes hits off the week (hitsWeek), which goes with the invite too.
  const today = () => { const p = {}; for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: A.zone(), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())) p[x.type] = x.value; return `${p.year}-${p.month}-${p.day}`; };
  const dated = on => { const d = new Date(on + 'T00:00:00Z'); return isNaN(d) ? '' : new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(d); };
  const signed = v => (v > 0 ? '+' : '−') + Math.abs(v);
  // A number from Off to 20 with a minus and a plus: what the week's top or lowest score earns.
  const step = (k, word, sign) => { const v = (S.rules && S.rules[k]) || 0;
    return `<div class="lr tall">${word}<div class="nst"><button data-act="rule-step" data-k="${k}" data-d="-1" aria-label="Less"${v ? '' : ' disabled'}>−</button><b class="${v ? sign > 0 ? 'gn' : 'rd' : ''}">${v ? (sign > 0 ? '+' : '−') + v : 'Off'}</b><button data-act="rule-step" data-k="${k}" data-d="1" aria-label="More"${v >= 20 ? ' disabled' : ''}>+</button></div></div>`; };
  screens.rules = async () => {
    const R = S.rules ||= { show: 'official', ledger: [] }, ids = A.everyone();
    const f = ui.rule ||= { who: ids[0], sign: -1, points: '', why: '', on: today() };
    if (!ids.includes(f.who)) f.who = ids[0];
    if (R.win || R.low) await A.group().catch(() => null); // works out what the every-gameweek rules have earned
    const sums = FPL.adjustments(R.ledger), got = R.win || R.low ? A.earned() : {};
    for (const id in got) sums[id] = (sums[id] || 0) + got[id];
    const moved = ids.filter(id => sums[id]);
    const chart = moved.length ? `<div class="tile"><div class="ct">Added and taken off<span>${R.win || R.low || !R.ledger.length ? 'this season' : R.ledger.length === 1 ? 'one entry' : R.ledger.length + ' entries'}</span></div>${Charts.diverge(moved.sort((a, b) => sums[b] - sums[a]).map(id => ({ name: who(id), value: sums[id], color: A.colour(id), bold: id === S.entry })), { x0: 62, fmt: signed })}</div>` : '';
    const list = R.ledger.length ? `<div class="tile slim">${R.ledger.slice().sort((a, b) => b.on.localeCompare(a.on)).map(x =>
      `<button class="mv rule" data-act="rule-open" data-id="${h(x.id)}"><div><b>${h(who(x.who))}</b><small>${h([x.why, dated(x.on)].filter(Boolean).join(' · '))}</small></div>${ui.ruleOpen === x.id ? `<i data-act="rule-drop" data-id="${h(x.id)}">Remove</i>` : ''}<em>${signed(x.points)}</em></button>`).join('')}</div>` : '';
    const shows = `<div class="seg">${[['official', 'Official'], ['adjusted', 'Adjusted'], ['both', 'Both']].map(([v, word]) => `<button data-act="rule-show" data-v="${v}" class="${R.show === v ? 'on' : ''}">${word}</button>`).join('')}</div>`;
    const form = `<div class="tile slim"><div class="ct" style="margin:8px 0 2px">New entry</div>`
      + `<label class="lr tall">Who<select data-input="rule-who">${ids.map(id => `<option value="${id}"${id === f.who ? ' selected' : ''}>${h(who(id))}</option>`).join('')}</select></label>`
      + `<div class="seg" style="margin:6px 0">${[[-1, 'Penalty'], [1, 'Bonus']].map(([v, word]) => `<button data-act="rule-sign" data-v="${v}" class="${f.sign === v ? 'on' : ''}">${word}</button>`).join('')}</div>`
      + `<label class="lr tall">Points<input class="q" data-input="rule-points" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" placeholder="0" value="${h(f.points)}"></label>`
      + `<label class="lr tall">Reason<input class="q" data-input="rule-why" maxlength="40" autocomplete="off" placeholder="Optional" value="${h(f.why)}"></label>`
      + `<label class="lr tall">Date<input class="q" type="date" data-input="rule-on" value="${h(f.on)}"></label>`
      + `<button class="btn" style="height:46px;margin:8px 0 6px" id="rule-add" data-act="rule-add"${Number(f.points) > 0 ? '' : ' disabled'}>Add</button></div>`;
    return head('House rules', { back: ['#/settings', 'Settings'] }) + `<div class="pad">${chart}`
      + `<div class="tile"><div class="ct">League table shows</div>${shows}${R.show === 'adjusted' ? '<p class="take">Totals and places count these.</p>' : R.show === 'both' ? '<p class="take">Adjusted totals shown under FPL’s.</p>' : ''}</div>`
      + `<div class="tile slim lst"><div class="ct" style="margin:8px 0 2px">Every gameweek</div>`
      + `<button class="lr tall tg${R.hitsWeek ? ' on' : ''}" data-act="rule-hits">Hits off the week score<i class="tog"></i></button>`
      + step('win', 'Top score', 1) + step('low', 'Lowest score', -1) + `</div>`
      + list + form + `</div>`;
  };
  typed['rule-who!'] = el => { ui.rule.who = Number(el.value); };
  typed['rule-points'] = el => { ui.rule.points = el.value.replace(/\D/g, '').slice(0, 3); if (el.value !== ui.rule.points) el.value = ui.rule.points; const b = document.getElementById('rule-add'); if (b) b.disabled = !(Number(ui.rule.points) > 0); };
  typed['rule-why'] = el => { ui.rule.why = el.value; };
  typed['rule-on!'] = el => { ui.rule.on = el.value || today(); };
  acts['rule-sign'] = el => { ui.rule.sign = Number(el.dataset.v); A.draw(); };
  acts['rule-show'] = el => { S.rules.show = el.dataset.v; A.save(); A.draw(); };
  acts['rule-hits'] = () => { S.rules.hitsWeek = !S.rules.hitsWeek; A.save(); A.draw(); };
  acts['rule-step'] = el => {
    const k = el.dataset.k, was = S.rules[k] || 0, v = Math.max(0, Math.min(20, was + Number(el.dataset.d)));
    if (v) S.rules[k] = v; else delete S.rules[k];
    // Turning one on switches the table to adjusted totals: that is why it was set.
    if (!was && v && S.rules.show === 'official') S.rules.show = 'adjusted';
    A.save(); A.draw();
  };
  acts['rule-add'] = () => {
    const f = ui.rule, n = Number(f.points);
    if (!(n > 0) || !/^\d{4}-\d\d-\d\d$/.test(f.on)) return;
    S.rules.ledger.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), who: f.who, points: f.sign * n, why: f.why.trim().slice(0, 40), on: f.on });
    // The first entry switches the table to adjusted totals: that is why it was entered.
    if (S.rules.ledger.length === 1 && S.rules.show === 'official') S.rules.show = 'adjusted';
    A.save(); ui.rule = null; ui.ruleOpen = null; A.draw();
  };
  acts['rule-open'] = el => { ui.ruleOpen = ui.ruleOpen === el.dataset.id ? null : el.dataset.id; A.draw(); };
  acts['rule-drop'] = (el, e) => { e.stopPropagation(); S.rules.ledger = S.rules.ledger.filter(x => x.id !== el.dataset.id); ui.ruleOpen = null; A.save(); A.draw(); };
  typed['nick!'] = el => { const v = el.value.trim(); if (v) S.nick[el.dataset.id] = v; else delete S.nick[el.dataset.id]; A.save(); A.draw(); };
  typed['tz!'] = el => { S.tz = el.value; A.save(); A.draw(); };
  // Switching a reminder on asks the phone for leave to send notifications, the first time.
  acts.remind = el => {
    const want = S.remind = S.remind || {};
    want[el.dataset.k] = !want[el.dataset.k];
    A.save();
    if (want[el.dataset.k]) A.native.tell({ type: 'askNotifications' });
    A.native.remind(); A.draw();
  };
  // The live score on the lock screen while matches are on (LiveScore.kt, iPhone's Lock Screen widget).
  acts['live-score'] = () => {
    S.live = S.live === false;
    A.save();
    if (S.live) A.native.tell({ type: 'askNotifications' });
    A.native.widget(); A.draw();
  };
  // The link that sets a friend up with this league and this group: the phone's
  // share sheet in the app; in a browser its own, or the link is copied.
  acts.invite = async () => {
    const url = FPL.inviteLink(S.league.id, A.everyone(), S.rules);
    const text = 'Join our group on Fantasy Sidekick: ' + url;
    if (A.native && A.native.inApp) return A.native.tell({ type: 'share', title: 'Fantasy Sidekick', text });
    try {
      if (navigator.share) await navigator.share({ title: 'Fantasy Sidekick', text });
      else { await navigator.clipboard.writeText(url); ui.invited = 'Link copied'; A.draw(); }
    } catch { /* they closed the sheet, or the browser won't copy: nothing was sent */ }
  };
  acts['notify-settings'] = () => A.native.tell({ type: 'openSettings' });
  acts.theme = el => { S.theme = el.dataset.v; A.save(); A.theme(); A.draw(); };
})();
