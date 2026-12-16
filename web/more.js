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
    try { return (await get(`entry/${S.entry}/event/${c.season.current.id}/picks/`, c.playing ? 120 : 3600)).picks.map(p => p.element); } catch { return []; }
  }

  screens.more = async () => `<div class="pad" style="padding-top:14px"><div class="tile slim">${[['fixtures', 'Fixtures'], ['players', 'Players'], ['prices', 'Prices'], ['news', 'Team news']].map(([k, word]) => `<a class="lr tall go" href="#/${k}">${word}</a>`).join('')}</div><div class="tile slim"><a class="lr tall go" href="#/season">Your season</a></div><div class="tile slim"><a class="lr tall go" href="#/settings">Settings</a></div></div>`;

  // ---- Fixtures --------------------------------------------------------------
  // Two views. Matches: one gameweek's games day by day, with kick-off times in
  // your time zone or the scores, each opening its match page; the arrows go week
  // by week. Difficulty (#/fixtures/run): every team's next eight gameweeks,
  // coloured from easy to hard by FPL's own rating or by Sidekick's, worked out
  // from results so far.
  const views = on => `<div class="seg">${[['week', 'Matches', '#/fixtures'], ['run', 'Difficulty', '#/fixtures/run']].map(([k, word, to]) => `<a href="${to}" data-act="week" class="${k === on ? 'on' : ''}">${word}</a>`).join('')}</div>`;
  screens.fixtures = async ([arg]) => {
    if (arg === 'run') return run();
    const c = await core(), s = c.season, all = [...new Set(c.f.map(f => f.event).filter(Boolean))].sort((a, b) => a - b);
    const gw = all.includes(Number(arg)) ? Number(arg) : (c.playing && s.current ? s.current : s.next || s.current || { id: all[0] }).id, at = all.indexOf(gw);
    const link = (to, mark) => to != null ? `<a href="#/fixtures/${to}" data-act="week">${mark}</a>` : '<i></i>';
    const games = c.f.filter(f => f.event === gw).sort((a, b) => (Date.parse(a.kickoff_time) || 9e15) - (Date.parse(b.kickoff_time) || 9e15));
    const days = [];
    for (const f of games) { const day = f.kickoff_time ? parts(f.kickoff_time).day : 'To be set'; if (!days.length || days[days.length - 1][0] !== day) days.push([day, []]); days[days.length - 1][1].push(f); }
    const row = f => A.fixture(c, f);
    return head('Fixtures', { back }) + `<div class="pad">${views('week')}<div class="wk">${link(all[at - 1], '‹')}<b>Gameweek ${gw}</b>${link(all[at + 1], '›')}</div>`
      + (days.map(([day, list]) => `<div class="tile slim"><div class="dy">${day}</div>${list.map(row).join('')}</div>`).join('') || '<div class="tile"><p class="lead" style="padding:0">No matches are set for this gameweek.</p></div>') + '</div>';
  };
  async function run() {
    const c = await core(), s = c.season, from = (s.next || s.current || { id: 1 }).id, gws = [];
    for (let g = from; g <= Math.min(38, from + 7); g++) gws.push(g);
    const mode = ui.fdr || 'fpl', easy = ui.fsort === 'easy';
    if (mode === 'form' && !c.rated) c.rated = FPL.ratings(c.f, c.b.teams.map(t => t.id));
    const hard = g => mode === 'form' ? FPL.ratedDifficulty(c.rated, g.opp, g.home) : g.fdr;
    const games = (t, g) => (c.grid[t.id] || {})[g] || [];
    // A blank week counts as the hardest; a double as its easier match, a little easier still.
    const load = t => gws.reduce((a, g) => { const m = games(t, g); return a + (m.length ? Math.min(...m.map(hard)) - (m.length - 1) * .5 : 5); }, 0);
    const teams = c.b.teams.slice().sort((a, b) => easy ? load(a) - load(b) || a.short_name.localeCompare(b.short_name) : a.short_name.localeCompare(b.short_name));
    const cell = m => { const d = hard(m); return `style="background:var(--f${d});color:var(--f${d}t)">${h(c.teams[m.opp].short_name)}<small>${m.home ? 'H' : 'A'}</small>`; };
    const grid = `<div class="fgw"><div class="fg" style="grid-template-columns:44px repeat(${gws.length},minmax(51px,1fr))"><div class="t h"></div>${gws.map(g => `<div class="h">${g}</div>`).join('')}`
      + teams.map(t => `<div class="t">${h(t.short_name)}</div>` + gws.map(g => { const m = games(t, g); return m.length === 0 ? '<div></div>' : m.length === 1 ? `<div ${cell(m[0])}</div>` : `<div class="dbl">${m.map(x => `<i ${cell(x)}</i>`).join('')}</div>`; }).join('')).join('') + '</div></div>';
    const legend = `<div class="leg">Easy${[1, 2, 3, 4, 5].map(d => `<i style="background:var(--f${d})"></i>`).join('')}Hard</div>`;
    return head('Fixtures', { back }) + `<div class="pad" style="margin-bottom:10px">${views('run')}${seg('fdr', mode, [['fpl', 'FPL rating'], ['form', 'On results']])}<div class="fil"><button data-act="set" data-k="fsort" data-v="${easy ? 'az' : 'easy'}" class="${easy ? 'on' : ''}">Easiest first</button></div></div>${legend}${grid}`;
  }

  // ---- Players ---------------------------------------------------------------
  const SORTS = [['now_cost', 'Price', e => FPL.money(e.now_cost)], ['form', 'Form', e => e.form], ['total_points', 'Points', e => e.total_points], ['selected_by_percent', 'Owned', e => e.selected_by_percent + '%']];
  let seen = null; // what the list was last drawn from, so typing redraws only the list
  function list() {
    const { c, squad } = seen, q = ui.pq, words = plain(q.q).split(/\s+/).filter(Boolean), cols = 'grid-template-columns:1fr 46px 38px 40px 52px';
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
  screens.player = async ([raw]) => {
    const id = Number(raw), c = await core(), e = c.el[id];
    if (!e) return A.problem({ code: 'notfound' }, 'Player');
    const sum = await get(`element-summary/${id}/`, 1800), team = c.teams[e.team], s = c.season;
    const tiles = `<div class="three"><div class="st"><b>${FPL.money(e.now_cost)}</b><span>Price</span></div><div class="st"><b>${e.total_points}</b><span>Points</span></div><div class="st"><b>${e.selected_by_percent}%</b><span>Owned</span></div></div>`;
    const word = flag(e), doubt = word ? `<div class="tile"><div class="ct" style="margin-bottom:4px">${word === 'Out' || word === 'Injured' || word === 'Banned' ? word : word + ' chance of playing'}</div><p class="lead" style="padding:0">${h(e.news || 'No detail from FPL.')}</p></div>` : '';

    // Points each gameweek (two matches in one week are added together).
    const upto = s.current ? s.current.id : 0, weeks = [], cost = [];
    for (let g = 1; g <= upto; g++) {
      const played = sum.history.filter(x => x.round === g);
      weeks.push(played.reduce((a, x) => a + x.total_points, 0));
      cost.push(played.length ? played[played.length - 1].value : (cost.length ? cost[cost.length - 1] : null));
    }
    const labels = weeks.map((_, i) => i + 1);
    const points = weeks.length ? `<div class="tile"><div class="ct">Points<span>form ${e.form}</span></div>${Charts.columns(weeks, { labels, hi: weeks.length - 1, label: true })}</div>` : '';
    const coming = sum.fixtures.slice(0, 6);
    const run = coming.length ? `<div class="tile"><div class="ct">Next ${coming.length === 1 ? 'match' : coming.length + ' matches'}</div><div class="nx">${coming.map(f => `<i style="background:var(--f${f.difficulty});color:var(--f${f.difficulty}t)">${h(c.teams[f.is_home ? f.team_a : f.team_h].short_name)}<small>${f.is_home ? 'H' : 'A'}</small></i>`).join('')}</div><div class="nx" style="margin-top:4px">${coming.map(f => `<i style="height:auto;font-size:11px;color:var(--muted);font-weight:650">${f.event ? 'GW' + f.event : ''}</i>`).join('')}</div></div>` : '';
    const known = cost.filter(v => v != null), lo = Math.min(...known), hi = Math.max(...known);
    const price = known.length > 1 ? `<div class="tile"><div class="ct">Price<span>${e.cost_change_start ? (e.cost_change_start > 0 ? '+' : '−') + '£' + (Math.abs(e.cost_change_start) / 10).toFixed(1) + ' this season' : 'no change this season'}</span></div>${Charts.lines([{ name: FPL.money(e.now_cost), values: cost, color: 'var(--m1)', bold: true }], { top: hi + 1, bot: lo - 1, ticks: hi === lo ? [hi] : [hi, lo], fmt: v => (v / 10).toFixed(1), step: true, h: 104, labels, gut: 46 })}</div>` : '';
    const stat = (v, word) => `<div><b>${v}</b><span>${word}</span></div>`;
    const stats = `<div class="tile"><div class="four">${stat(num(e.minutes), 'Minutes')}${stat(e.goals_scored, 'Goals')}${stat(e.assists, 'Assists')}${stat(e.clean_sheets, 'Clean sheets')}${stat(e.expected_goals, 'xG')}${stat(e.expected_assists, 'xA')}${stat(e.bonus, 'Bonus')}${stat(e.defensive_contribution ?? '–', 'Def. actions')}</div></div>`;

    // Who has this player among you and your rivals, and what yours would sell for.
    let owners = '';
    if (s.current) {
      const g = await A.gameweek(s.current.id, A.everyone());
      const has = g.rows.filter(r => !r.missing && r.picks.picks.some(p => p.element === id));
      let sell = '';
      if (has.some(r => r.id === S.entry)) {
        try { const [moves, hist] = await Promise.all([get(`entry/${S.entry}/transfers/`), get(`entry/${S.entry}/history/`)]); const p = FPL.sellingPrices([id], c.b.elements, moves, hist)[id]; if (p) sell = `Sells for ${FPL.money(p.sell)}`; } catch { /* left out */ }
      }
      owners = `<div class="tile"><div class="ct">Among you${sell ? `<span>${sell}</span>` : ''}</div>${(() => {
        // Grouped by role: who captains him, who starts him, who benches him.
        const role = r => { const p = r.picks.picks.find(x => x.element === id); return p.is_captain ? 0 : p.is_vice_captain ? 1 : p.position > 11 && r.m.chip !== 'bboost' ? 3 : 2; };
        const words = ['Captain', 'Vice-captain', 'Starts', 'On the bench'];
        return words.map((w, k) => { const them = has.filter(r => role(r) === k); return them.length ? `<div class="dif"><b>${w}</b><div class="io">${them.map(r => `<i${r.id === S.entry ? ' class="me"' : ''}><b>${h(who(r.id))}</b></i>`).join('')}</div></div>` : ''; }).join('');
      })() || '<p class="lead" style="padding:0">None of you has this player.</p>'}</div>`;
    }
    return head(e.web_name, { back: ['#/players', 'Players'], side: `<span>${h(team.name)} · ${h(c.types[e.element_type].singular_name)}</span>` }) + `<div class="pad">${tiles}${doubt}${points}${run}${owners}${price}${stats}</div>`;
  };

  // ---- Prices ----------------------------------------------------------------
  // FPL publishes how near each player is to a price change. Sidekick shows that
  // figure as it is given and makes no forecast of its own.
  screens.prices = async () => {
    const c = await core(), mode = ui.prices || 'rise', squad = await mine(c);
    const all = c.b.elements.filter(e => !e.removed), near = e => Number(e.price_change_percent);
    const top = head('Prices', { back }) + `<div class="pad">${seg('prices', mode, [['rise', 'Rising'], ['fall', 'Falling'], ['done', 'Changed']])}`;
    const who2 = e => A.pl(c, e, `${h(c.teams[e.team].short_name)} · ${FPL.money(e.now_cost)}`, squad.includes(e.id));
    if (mode === 'done') {
      const moved = all.filter(e => e.cost_change_event).sort((a, b) => b.cost_change_event - a.cost_change_event || b.now_cost - a.now_cost);
      return top + `<div class="tile slim">${moved.map(e => `<a class="pr2" style="grid-template-columns:1fr auto" href="#/player/${e.id}">${who2(e)}<div style="font-size:15px;font-weight:700;color:var(--${e.cost_change_event > 0 ? 'accent' : 'down'})">${e.cost_change_event > 0 ? '+' : '−'}£${(Math.abs(e.cost_change_event) / 10).toFixed(1)}</div></a>`).join('') || '<p class="lead" style="padding:10px 0">No price has moved since the last deadline.</p>'}</div></div>`;
    }
    if (!all.some(e => e.price_change_percent != null)) return top + `<div class="tile"><div class="ct">Data missing</div><p class="lead" style="padding:0">FPL isn’t publishing its price figures right now.</p></div></div>`;
    const rows = all.filter(e => mode === 'rise' ? near(e) > 0 : near(e) < 0).sort((a, b) => Math.abs(near(b)) - Math.abs(near(a)) || b.now_cost - a.now_cost).slice(0, 30);
    const yours = all.filter(e => squad.includes(e.id) && (mode === 'rise' ? near(e) >= 50 : near(e) <= -50)).length;
    const bar = e => { const p = Math.min(100, Math.abs(near(e))); return `<a class="pr2" href="#/player/${e.id}">${who2(e)}<div class="trk"><i style="width:${p}%;background:var(--${mode === 'rise' ? 'accent' : 'down'})"></i></div><div style="text-align:right;font-size:14.5px;font-weight:700">${Math.round(p)}%</div></a>`; };
    return top + `<div class="tile slim">${rows.map(bar).join('') || `<p class="lead" style="padding:10px 0">Nobody is close to a ${mode === 'rise' ? 'rise' : 'fall'}.</p>`}</div><p class="note">Estimates, from FPL’s own figures.</p></div>`;
  };

  // ---- Team news -------------------------------------------------------------
  screens.news = async () => {
    const c = await core(), scope = ui.news || 'mine', squad = await mine(c), gw = c.season.current ? c.season.current.id : 0;
    const pool = c.b.elements.filter(e => !e.removed && (scope === 'all' || squad.includes(e.id)));
    const hurt = pool.filter(flag).sort((a, b) => Date.parse(b.news_added || 0) - Date.parse(a.news_added || 0));
    const n = ui.newsN || 40, cols = 'grid-template-columns:1fr auto;gap:10px';
    const row = (e, right, under) => `<a class="tr" href="#/player/${e.id}" style="${cols}">${A.pl(c, e, `${h(c.teams[e.team].short_name)}${under ? ' · ' + h(under) : ''}`)}<div class="v">${right}</div></a>`;
    // How likely he is to play, as a coloured pill: red when out, amber when in doubt.
    const odds = e => { const w = flag(e), out = /^(Out|Injured|Banned)$/.test(w); return `<b class="pill ${out ? 'out' : 'doubt'}">${w}</b>`; };
    // Yellow cards so far, drawn as cards.
    const cards = e => `<span class="yc">${'<i></i>'.repeat(Math.min(e.yellow_cards, 5))}</span>`;
    // Five bookings before Gameweek 19 is a one-match ban; ten before Gameweek 32 is two; fifteen is three.
    const edge = pool.filter(e => (e.yellow_cards === 4 && gw < 19) || (e.yellow_cards === 9 && gw < 32) || e.yellow_cards === 14).sort((a, b) => b.total_points - a.total_points);
    return head('Team news', { back }) + `<div class="pad">${seg('news', scope, [['mine', 'My squad'], ['all', 'Everyone']])}`
      + `<div class="tile slim">${hurt.slice(0, n).map(e => row(e, odds(e), String(e.news || '').split(' - ')[0])).join('') || '<p class="lead" style="padding:10px 0">Everyone is fit, as far as FPL knows.</p>'}</div>${hurt.length > n ? '<button class="btn quiet" data-act="news-more">Show more</button>' : ''}`
      + (edge.length ? `<div class="tile slim"><div class="ct" style="margin:8px 0 4px">One booking from a ban</div>${edge.slice(0, scope === 'all' ? 30 : 15).map(e => row(e, cards(e), `${e.yellow_cards} yellow cards`)).join('')}</div>` : '') + `</div>`;
  };
  acts['news-more'] = () => { ui.newsN = (ui.newsN || 40) + 40; A.draw(); };

  // ---- Settings --------------------------------------------------------------
  screens.settings = async () => {
    ui.setup = null;
    let zones = [];
    try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* an older phone: the device's own zone only */ }
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const people = A.everyone().map(id => { const p = id === S.entry ? S.me : S.people[id]; return `<label class="lr tall"><input data-input="nick" data-id="${id}" value="${h(S.nick[id] || '')}" placeholder="${h(who(id))}" autocomplete="off" maxlength="14"><span>${h(p ? FPL.proper(p.player) : '')}</span></label>`; }).join('');
    return head('Settings', { back }) + `<div class="pad">`
      + `<div class="tile slim"><a class="lr tall" href="#/setup">${h(S.me ? S.me.team : 'Your team')}<span>ID ${S.entry}</span></a><a class="lr tall" href="#/setup/league">${h(S.league ? S.league.name : 'League')}<span>Change</span></a></div>`
      // The FPL sign-in this phone keeps, for your own team as it stands (the phone app only).
      + (A.native.signin ? `<div class="tile slim">${A.native.kept === S.entry ? `<button class="lr tall" data-act="signout" style="width:100%">Signed in to FPL<span>${ui.signout ? 'Tap again to sign out' : 'Sign out'}</span></button>` : `<button class="lr tall" data-act="team-signin" style="width:100%">FPL sign-in<span>Sign in</span></button>`}</div>` : '')
      + `<div class="tile slim"><a class="lr tall" href="#/setup/rivals">Rivals you track<span>${S.tracked.length ? S.tracked.length + ' · Edit' : 'Add'}</span></a></div>`
      + `<div class="tile slim"><div class="ct" style="margin:8px 0 2px">Names on charts</div>${people}${S.league && S.tracked.length ? `<button class="lr tall" data-act="invite" style="width:100%">Invite your group<span>${ui.invited || 'Send link'}</span></button>` : ''}</div>`
      + (S.tracked.length ? `<div class="tile slim"><a class="lr tall" href="#/rules">House rules<span>${((S.rules || {}).ledger || []).length ? (S.rules.ledger.length === 1 ? 'One entry' : S.rules.ledger.length + ' entries') : 'None'}</span></a></div>` : '')
      + `<div class="tile slim"><label class="lr tall">Time zone<select data-input="tz"><option value="">This phone’s</option>${zones.map(z => `<option${z === S.tz ? ' selected' : ''}>${z}</option>`).join('')}</select></label></div>`
      + (A.native && A.native.inApp ? `<div class="tile slim"><div class="ct" style="margin:8px 0 2px">Deadline reminders</div>${[['day', 'A day before'], ['hours', 'Two hours before']].map(([k, word]) => `<button class="pick${(S.remind || {})[k] ? ' on' : ''}" data-act="remind" data-k="${k}"><span>${word}</span><i class="box"></i></button>`).join('')}${A.native.allowed === false && ((S.remind || {}).day || (S.remind || {}).hours) ? '<button class="lr tall" data-act="notify-settings" style="width:100%;color:var(--warn)">Notifications are off for Sidekick<span>Turn on</span></button>' : ''}</div>` : '')
      + `<div class="seg">${[['system', 'Match phone'], ['dark', 'Dark'], ['light', 'Light']].map(([v, word]) => `<button data-act="theme" data-v="${v}" class="${S.theme === v ? 'on' : ''}">${word}</button>`).join('')}</div>`
      + `<p class="note">Unofficial. Not connected to the Premier League or FPL.<br><a href="https://sidekick.teloone.au/help.html">Help</a> · <a href="https://sidekick.teloone.au/privacy.html">Privacy</a>${A.native && A.native.version ? `<br>Version ${h(A.native.version)}` : ''}</p></div>`;
  };
  // Two taps, so a stray one doesn't sign you out.
  acts.signout = () => { if (!ui.signout) { ui.signout = true; A.draw(); setTimeout(() => { ui.signout = false; }, 4000); return; } ui.signout = false; A.native.tell({ type: 'signout' }); };
  // ---- House rules -------------------------------------------------------------
  // A group's own penalties and bonuses: a ledger kept on this phone and sent
  // along with the invite link. Each entry counts once towards season totals;
  // gameweek scores stay as FPL has them.
  const today = () => { const p = {}; for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: A.zone(), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())) p[x.type] = x.value; return `${p.year}-${p.month}-${p.day}`; };
  const dated = on => { const d = new Date(on + 'T00:00:00Z'); return isNaN(d) ? '' : new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(d); };
  const signed = v => (v > 0 ? '+' : '−') + Math.abs(v);
  screens.rules = async () => {
    const R = S.rules ||= { show: 'official', ledger: [] }, ids = A.everyone();
    const f = ui.rule ||= { who: ids[0], sign: -1, points: '', why: '', on: today() };
    if (!ids.includes(f.who)) f.who = ids[0];
    const sums = FPL.adjustments(R.ledger), moved = ids.filter(id => sums[id]);
    const chart = moved.length ? `<div class="tile"><div class="ct">Added and taken off<span>${R.ledger.length === 1 ? 'one entry' : R.ledger.length + ' entries'}</span></div>${Charts.diverge(moved.sort((a, b) => sums[b] - sums[a]).map(id => ({ name: who(id), value: sums[id], color: A.colour(id), bold: id === S.entry })), { x0: 62, fmt: signed })}</div>` : '';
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
      + `<div class="tile"><div class="ct">League table shows</div>${shows}<p class="take">${R.show === 'adjusted' ? 'Totals and places count these.' : R.show === 'both' ? 'Adjusted totals shown under FPL’s.' : 'Kept, not counted.'}</p></div>`
      + list + form + `</div>`;
  };
  typed['rule-who!'] = el => { ui.rule.who = Number(el.value); };
  typed['rule-points'] = el => { ui.rule.points = el.value.replace(/\D/g, '').slice(0, 3); if (el.value !== ui.rule.points) el.value = ui.rule.points; const b = document.getElementById('rule-add'); if (b) b.disabled = !(Number(ui.rule.points) > 0); };
  typed['rule-why'] = el => { ui.rule.why = el.value; };
  typed['rule-on!'] = el => { ui.rule.on = el.value || today(); };
  acts['rule-sign'] = el => { ui.rule.sign = Number(el.dataset.v); A.draw(); };
  acts['rule-show'] = el => { S.rules.show = el.dataset.v; A.save(); A.draw(); };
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
