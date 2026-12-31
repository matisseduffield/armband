// Sidekick inside its phone app. The Android and iPhone apps are thin shells
// around this page; here the page tells the shell what it needs done natively:
// the bar colours, Back, the home screen widgets, the deadline reminders and
// the share sheet for an invite. The shell also hands the page a link: one shared
// to the app from another app, or one found on the clipboard during set-up.
// In a browser there is no shell and none of this runs.
(function () {
  'use strict';
  const A = App, { S, get, core } = A, app = window.sidekickApp;
  const tell = msg => { if (app) try { app.postMessage(JSON.stringify(msg)); } catch { /* the shell has gone: nothing to tell */ } };
  // allowed: whether the phone lets Sidekick send notifications (null until the shell has said).
  // signin: the shell can show FPL's own site to sign in on, and say which team that is.
  // kept: the team this phone's FPL sign-in belongs to (0: not signed in), kept by the shell for team().
  // pics: the shell can share a picture (the report), not only text.
  const N = A.native = { inApp: !!app, allowed: null, version: '', signin: false, pics: false, kept: 0, tell, team: () => null };
  if (!app) return;

  // The shell says how tall the status bar and gesture bar are; the page draws under both.
  const bars = m => { const st = document.documentElement.style; if (m.top != null) st.setProperty('--sat', m.top + 'px'); if (m.bottom != null) st.setProperty('--sab', m.bottom + 'px'); };
  app.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'info') { N.version = m.version || ''; N.allowed = m.notifications; N.kept = Number(m.kept) || 0; bars(m); if (m.signin && !N.signin) { N.signin = true; A.draw(); } if (m.pictures && !N.pics) { N.pics = true; A.draw(); } }
    // Back from FPL's sign-in: the team number, 0 for an account with no team, or nothing if it was closed.
    if (m.type === 'signedin') { if (m.entry != null) { N.kept = m.kept ? m.entry : 0; asked = 0; if (mine) mine.expired = false; } if (A.signedIn) A.signedIn(m.entry); }
    // The person's own team as it stands, from FPL through the kept sign-in, or why not.
    if (m.type === 'myteam') heard(m);
    if (m.type === 'signedout') { N.kept = 0; mine = null; try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } A.draw(); }
    if (m.type === 'bars') bars(m);
    // A link for set-up: shared to the app, pasted on a tap, or noticed on the clipboard (screens.js decides what it is).
    if ((m.type === 'shared' || m.type === 'clip') && A.given) A.given(m.text, m);
    // The app has come to the front: on set-up's first screen, a link copied a moment ago is picked up.
    if ((m.type === 'front' || m.type === 'info') && A.wantsClip && A.wantsClip()) tell({ type: 'clip', quiet: true });
    if (m.type === 'notifications') { const was = N.allowed; N.allowed = m.allowed; if (was !== m.allowed && location.hash.startsWith('#/settings')) A.draw(); remind(); }
  };
  tell({ type: 'hello' });

  // ---- Your team as it stands ------------------------------------------------
  // FPL shows a coming gameweek's transfers only to the signed-in owner, so the shell
  // fetches it through the sign-in it keeps. The last answer is kept on this phone,
  // shown at once, and asked for again when over a minute old; a fresh one redraws Team.
  const KEY = 'sidekick.myteam';
  let mine = null, asked = 0;
  try { mine = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { mine = null; }
  function heard(m) {
    asked = 0;
    if (m.team) {
      let team; try { team = JSON.parse(m.team); } catch { return; }
      if (!team || !Array.isArray(team.picks)) return;
      mine = { entry: N.kept, at: Date.now(), team };
      try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* shown, not kept */ }
    } else if (m.error === 'signin') { mine = { entry: N.kept, at: Date.now(), team: mine && mine.team, expired: true }; }
    else asked = Date.now(); // couldn't be reached: asked again in a while, not at once
    if (/^#\/team/.test(location.hash)) A.later(); // after the screen has finished opening
  }
  // { team, at, expired } for the team set up on this phone, or null; asks the shell for a fresh copy when due.
  N.team = () => {
    if (!N.kept || N.kept !== S.entry) return null;
    const have = mine && mine.entry === N.kept ? mine : null;
    if ((!have || Date.now() - have.at > 60e3) && Date.now() - asked > 40e3 && !(have && have.expired)) { asked = Date.now(); tell({ type: 'myteam' }); }
    return have;
  };

  // After every screen is drawn: the bars take the theme, and Back is the page's
  // whenever there is a screen to go back to.
  A.drawn = route => {
    tell({ type: 'theme', mode: S.theme });
    tell({ type: 'back', enabled: route !== 'home' && !(route === 'setup' && !S.entry) });
    if (route === 'home' || route === 'live' || route === 'gameweek') { widget(); remind(); }
    else if (route === 'prices' || route === 'plan' || route === 'team') prices();
  };

  // ---- Widgets ---------------------------------------------------------------
  // Every deadline still to come, and the tracked managers in order. Sent when
  // Home or Live is drawn, at most once a minute; the shell keeps the last one.
  let sentAt = 0, sent = '';
  async function widget() {
    if (!S.entry || Date.now() - sentAt < 60000) return;
    sentAt = Date.now();
    try {
      const c = await core(), s = c.season, ids = A.everyone();
      const deadlines = c.b.events.filter(e => Date.parse(e.deadline_time) > Date.now()).map(e => ({ gw: e.id, at: Date.parse(e.deadline_time) }));
      let rows = [];
      if (s.current && c.playing) {
        const g = await A.gameweek(s.current.id, ids);
        rows = g.rows.filter(r => !r.missing).map(r => ({ id: r.id, total: r.total, gw: r.m.points, week: r.m.net }));
      } else if (s.current) {
        rows = (await Promise.all(ids.map(async id => { try { const e = await get(`entry/${id}/`), w = ((await get(`entry/${id}/history/`).catch(() => ({}))).current || []).find(x => x.event === s.current.id) || {}; return { id, total: e.summary_overall_points - await A.carry(id), gw: e.summary_event_points, week: e.summary_event_points - (w.event_transfers_cost || 0) }; } catch { return null; } }))).filter(Boolean);
      }
      for (const r of rows) r.total += A.adj(r.id); // house rules, when the table shows adjusted totals
      // Each manager's colour as the app draws it (dark theme), and where they sat before this week.
      const HEX = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#9887ef', '#eb6263', '#0aac23'];
      const hex = id => id === S.entry ? HEX[0] : S.tracked.includes(id) ? HEX[(S.tracked.indexOf(id) + 1) % HEX.length] : '#6A706F';
      // (week: what it added to the total, transfer hits off. Level totals share a place, as in the app.)
      const before = FPL.places(rows.map(r => [r.id, r.total - r.week])), places = FPL.places(rows.map(r => [r.id, r.total]));
      rows = rows.sort((a, b) => b.total - a.total).map(r => ({ name: A.who(r.id), place: places[r.id], total: r.total, gw: r.gw, me: r.id === S.entry, color: hex(r.id), move: before[r.id] - places[r.id], id: r.id }));
      // You, your nearest rival in the table, and your captain this week.
      const at = rows.findIndex(r => r.me);
      let me = null;
      if (at >= 0) {
        const r = rows[at], o = rows[at === 0 ? 1 : at - 1];
        me = { gw: r.gw, total: r.total, place: places[r.id], of: rows.length, move: r.move, rival: o ? { name: o.name, gw: o.gw, total: o.total, color: o.color } : null };
        try {
          const picks = await get(`entry/${S.entry}/event/${s.current.id}/picks/`, c.playing ? 120 : 3600), cap = picks.picks.find(x => x.is_captain);
          const el = cap && c.el[cap.element], team = el && c.teams[el.team];
          if (el) {
            const live = FPL.livePlayers(c.b, c.f, await get(`event/${s.current.id}/live/`, c.playing ? 60 : 3600), s.current.id)[el.id] || {};
            const game = c.f.find(f => f.event === s.current.id && (f.team_h === el.team || f.team_a === el.team));
            const short = id => (c.teams[id] || {}).short_name || '';
            const match = !game ? '' : game.started ? `${short(game.team_h)} ${game.team_h_score ?? 0}–${game.team_a_score ?? 0} ${short(game.team_a)}` : `${short(game.team_h)} v ${short(game.team_a)}`;
            me.captain = { name: el.web_name, team: team ? team.short_name : '', pts: live.points || 0, state: live.state || '', match };
          }
        } catch { /* no captain: that widget shows the rest */ }
      }
      for (const r of rows) delete r.id;
      const prev = c.b.events.filter(e => Date.parse(e.deadline_time) <= Date.now()).pop();
      const text = JSON.stringify({ type: 'widget', deadlines, from: prev ? Date.parse(prev.deadline_time) : 0, zone: S.tz || '', gw: s.current ? s.current.id : 0, league: S.league && S.league.name || '', state: !s.current ? '' : s.status === 'live' ? 'live' : c.playing ? '' : 'final', rows, me });
      if (text !== sent) { sent = text; app.postMessage(text); }
      live(c);
    } catch { /* no fresh figures: the widgets keep what they had */ }
  }

  // ---- Live score while the app is closed ------------------------------------------
  // What the phone needs to work out your gameweek by itself while matches are on: who
  // is in the group, each player's club (picks don't say), and when each gameweek's
  // matches run, with the players' and clubs' short names for the games on now. The shell asks FPL (through Sidekick's server) for the picks, the live
  // points and the matches, and sums them the way fpl.js does (managerLive).
  let kitSent = '';
  async function live(c) {
    try {
      const ids = A.everyone(), teams = [], names = [], short = [];
      for (const e of c.b.elements) { teams[e.id] = e.team; names[e.id] = String(e.web_name).replace(/\|/g, ''); }
      for (const t of c.b.teams) short[t.id] = t.short_name;
      const people = await Promise.all(ids.map(async id => ({ id, name: A.who(id), me: id === S.entry, adj: A.adj(id) - await A.carry(id) })));
      const events = c.b.events.filter(e => !e.finished || Date.parse(e.deadline_time) > Date.now() - 4 * 86400e3).slice(0, 4).map(e => {
        const ko = c.f.filter(f => f.event === e.id && f.kickoff_time).map(f => Date.parse(f.kickoff_time));
        return ko.length ? { gw: e.id, from: Math.min(...ko) - 5 * 60e3, until: Math.max(...ko) + 150 * 60e3 } : null;
      }).filter(Boolean);
      const kit = JSON.stringify({ type: 'livekit', on: S.live !== false && N.allowed !== false, hitsWeek: A.hitsWeek(), people, teams: teams.map(t => t || 0).join(','), names: Array.from(names, n => n || '').join('|'), short: Array.from(short, n => n || '').join('|'), kits: Array.from(short, n => n ? Kits.colours(n) : '').join('|'), events });
      if (kit !== kitSent) { kitSent = kit; app.postMessage(kit); }
      // The first time the app is open while matches are on, ask once for leave to show the live score.
      if (S.live !== false && !S.liveAsked && c.playing && N.allowed === false) { S.liveAsked = true; A.save(); tell({ type: 'askNotifications' }); }
    } catch { /* the kit already kept stays */ }
  }

  // ---- Price changes -----------------------------------------------------------------
  // S.remind.price: a word in the evening (UK time) before a likely price change: a rise or fall for one of
  // yours, or a rise for a player you plan to buy. The shell looks at FPL's own figures two hours before the
  // change, with the app closed, by the rule in FPL.priceDue; the page only says whose prices matter.
  let priced = '';
  async function prices() {
    try {
      let msg = { type: 'prices', on: false };
      if ((S.remind || {}).price && N.allowed !== false) {
        const c = await core(), now = (await A.squads())[S.entry], els = now ? now.picks.map(p => p.element) : [];
        msg = { type: 'prices', on: true, mine: els, want: c.season.next && A.planned ? A.planned(c.season.next.id, els, c).map(m => m.in) : [], zone: S.tz || '' };
      }
      const text = JSON.stringify(msg);
      if (text !== priced) { priced = text; app.postMessage(text); }
    } catch { /* what the shell already has stays */ }
  }

  // ---- Deadline reminders ------------------------------------------------------
  // S.remind: { day, hours, out } for a reminder a day and two hours before each
  // deadline, and one when everyone's teams are out (an hour after it). Each says
  // which screen a tap opens. The page plans the next few and the shell sets them.
  async function remind() {
    prices();
    const want = S.remind || {}, items = [];
    try {
      if (N.allowed !== false && (want.day || want.hours || want.out)) {
        const c = await core(), next = c.season.next;
        // For the next deadline, your starters who may not play, as they stand now.
        let check = '';
        try {
          const mine = next ? (await A.squads())[S.entry] : null, warn = mine ? A.warnings(c, mine.picks, next.id) : [];
          if (warn.length) check = ' · ' + warn.slice(0, 3).map(w => `${w.e.web_name}${w.cap ? ' (C)' : ''} ${/^\d/.test(w.word) ? w.word : w.word.toLowerCase()}`).join(', ') + (warn.length > 3 ? ` +${warn.length - 3}` : '');
        } catch { /* reminders go without it */ }
        // From an hour ago: the teams of a deadline just gone are still to come out, and this list replaces the last one.
        for (const e of c.b.events.filter(e => Date.parse(e.deadline_time) + 3600e3 > Date.now()).slice(0, 4)) {
          const at = Date.parse(e.deadline_time), when = A.parts(at), more = next && e.id === next.id ? check : '';
          if (want.day && at - 86400e3 > Date.now()) items.push({ id: `d${e.id}`, at: at - 86400e3, title: `Gameweek ${e.id} deadline tomorrow`, body: `${when.day}, ${when.time}${more}`, route: 'team' });
          if (want.hours && at - 7200e3 > Date.now()) items.push({ id: `h${e.id}`, at: at - 7200e3, title: `Gameweek ${e.id} deadline in two hours`, body: `${A.parts(at - 7200e3).day === when.day ? 'Today' : 'Tomorrow'} at ${when.time}${more}`, route: 'team' });
          // FPL shows everyone's picks a little while after the deadline; an hour on, they are nearly always out.
          if (want.out) items.push({ id: `o${e.id}`, at: at + 3600e3, title: `Gameweek ${e.id} teams are out`, body: 'View predictions', route: 'predict' });
        }
      }
      tell({ type: 'notify', items });
    } catch { /* the reminders already set stay as they are */ }
  }
  N.remind = remind;
  N.widget = () => { sentAt = 0; return widget(); };
})();
