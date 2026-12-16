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
  const N = A.native = { inApp: !!app, allowed: null, version: '', signin: false, tell };
  if (!app) return;

  // The shell says how tall the status bar and gesture bar are; the page draws under both.
  const bars = m => { const st = document.documentElement.style; if (m.top != null) st.setProperty('--sat', m.top + 'px'); if (m.bottom != null) st.setProperty('--sab', m.bottom + 'px'); };
  app.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'info') { N.version = m.version || ''; N.allowed = m.notifications; bars(m); if (m.signin && !N.signin) { N.signin = true; if (!S.entry) A.draw(); } }
    // Back from FPL's sign-in: the team number, 0 for an account with no team, or nothing if it was closed.
    if (m.type === 'signedin' && A.signedIn) A.signedIn(m.entry);
    if (m.type === 'bars') bars(m);
    // A link for set-up: shared to the app, pasted on a tap, or noticed on the clipboard (screens.js decides what it is).
    if ((m.type === 'shared' || m.type === 'clip') && A.given) A.given(m.text, m);
    // The app has come to the front: on set-up's first screen, a link copied a moment ago is picked up.
    if ((m.type === 'front' || m.type === 'info') && A.wantsClip && A.wantsClip()) tell({ type: 'clip', quiet: true });
    if (m.type === 'notifications') { const was = N.allowed; N.allowed = m.allowed; if (was !== m.allowed && location.hash.startsWith('#/settings')) A.draw(); remind(); }
  };
  tell({ type: 'hello' });

  // After every screen is drawn: the bars take the theme, and Back is the page's
  // whenever there is a screen to go back to.
  A.drawn = route => {
    tell({ type: 'theme', mode: S.theme });
    tell({ type: 'back', enabled: route !== 'home' && !(route === 'setup' && !S.entry) });
    if (route === 'home' || route === 'live') { widget(); remind(); }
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
        rows = g.rows.filter(r => !r.missing).map(r => ({ id: r.id, total: r.total, gw: r.m.points }));
      } else if (s.current) {
        rows = (await Promise.all(ids.map(async id => { try { const e = await get(`entry/${id}/`); return { id, total: e.summary_overall_points - await A.carry(id), gw: e.summary_event_points }; } catch { return null; } }))).filter(Boolean);
      }
      for (const r of rows) r.total += A.adj(r.id); // house rules, when the table shows adjusted totals
      rows = rows.sort((a, b) => b.total - a.total).map(r => ({ name: A.who(r.id), total: r.total, gw: r.gw, me: r.id === S.entry }));
      const text = JSON.stringify({ type: 'widget', deadlines, zone: S.tz || '', gw: s.current ? s.current.id : 0, state: !s.current ? '' : s.status === 'live' ? 'live' : c.playing ? '' : 'final', rows });
      if (text !== sent) { sent = text; app.postMessage(text); }
    } catch { /* no fresh figures: the widgets keep what they had */ }
  }

  // ---- Deadline reminders ------------------------------------------------------
  // S.remind: { day: true, hours: true } for a reminder a day and two hours
  // before each deadline. The page plans the next few and the shell sets them.
  async function remind() {
    const want = S.remind || {}, items = [];
    try {
      if (N.allowed !== false && (want.day || want.hours)) {
        const c = await core();
        for (const e of c.b.events.filter(e => Date.parse(e.deadline_time) > Date.now()).slice(0, 4)) {
          const at = Date.parse(e.deadline_time), when = A.parts(at);
          if (want.day && at - 86400e3 > Date.now()) items.push({ id: `d${e.id}`, at: at - 86400e3, title: `Gameweek ${e.id} deadline tomorrow`, body: `${when.day}, ${when.time}` });
          if (want.hours && at - 7200e3 > Date.now()) items.push({ id: `h${e.id}`, at: at - 7200e3, title: `Gameweek ${e.id} deadline in two hours`, body: `Today at ${when.time}` });
        }
      }
      tell({ type: 'notify', items });
    } catch { /* the reminders already set stay as they are */ }
  }
  N.remind = remind;
  N.widget = () => { sentAt = 0; return widget(); };
})();
