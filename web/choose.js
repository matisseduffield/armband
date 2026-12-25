// Two screens for deciding: two players side by side (#/compare), and when to play each
// chip (#/chips). Both work from the same expected points as the transfer planner (weeks.js).
(function () {
  'use strict';
  const A = App, { S, ui, get, core, h, head, who, colour, flag, screens, acts, typed } = A;
  const CHIP = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
  const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const one = v => (Math.round(v * 10) / 10).toFixed(1);
  const lead = text => `<div class="tile"><p class="lead" style="padding:0">${text}</p></div>`;
  // The next gameweeks still to come, n at most.
  const ahead = (c, n) => c.season.next ? c.b.events.filter(e => e.id >= c.season.next.id).slice(0, n).map(e => e.id) : [];
  // Your own squad's points for the next gameweek, as Predictions has them; none until this one is over.
  const yours = async c => { const rec = c.ahead ? await A.expected(c).catch(() => null) : null; return { rec, xp: rec ? FPL.byId(rec.res.players) : {} }; };
  const squadNow = async c => { try { const now = (await A.squads())[S.entry]; return now ? now.picks.map(p => p.element) : []; } catch { return []; } };

  // ---- Two players side by side (#/compare/<one>/<other>) --------------------------
  // With only one of them in the address (0 for the one still to choose), the list to choose from.
  screens.compare = async ([a, b]) => {
    const c = await core(), one_ = c.el[Number(a)], two = c.el[Number(b)];
    if (!one_ && !two) return A.problem({ code: 'notfound' }, '', '#/players');
    return one_ && two && one_ !== two ? sideBySide(c, one_, two) : chooser(c, one_ || two, !one_);
  };

  async function sideBySide(c, a, b) {
    const pair = [a, b], s = c.season, gws = ahead(c, 5), { rec, xp } = await yours(c);
    const points = gws.length ? A.pool(c, gws, xp) : null;
    const sums = await Promise.all(pair.map(e => get(`element-summary/${e.id}/`, 1800).catch(() => null)));
    const change = i => `#/compare/${i ? a.id : 0}/${i ? 0 : b.id}`;
    const word = e => { const w = flag(e); return w ? `<em class="${/^(Out|Injured|Banned)$/.test(w) ? 'r' : ''}">${h(w)}</em>` : ''; };
    const top = `<div class="tile vsh">${pair.map((e, i) => `<div><a href="#/player/${e.id}">${Kits.shirt(c.teams[e.team].short_name, e.element_type === 1)}<b data-min=".7">${h(e.web_name)}</b><small>${h(c.teams[e.team].short_name)} · ${FPL.money(e.now_cost)}</small>${word(e)}</a><a class="chg" href="${change(i)}" data-act="week">Change</a></div>`).join('')}</div>`;

    // One line of the comparison: a figure each side of its name, the better of the two in green.
    const line = (label, vals, o = {}) => {
      const [x, y] = vals.map(Number), far = Number.isFinite(x) && Number.isFinite(y) && !o.level && x !== y, shown = vals.map(o.show || (v => v));
      return `<div class="vsr${o.sum ? ' sum' : ''}"><div><b class="${far && x > y ? 'vw' : ''}">${shown[0]}</b>${o.side ? o.side[0] : ''}</div><span>${label}</span><div><b class="${far && y > x ? 'vw' : ''}">${shown[1]}</b>${o.side ? o.side[1] : ''}</div></div>`;
    };
    const tenth = v => one(v), wait = !points && gws.length ? A.poolBar() : '';
    const round = v => Math.round(v * 10) / 10;
    const next = gws.length ? `<div class="tile"><div class="ct">Expected points</div>${wait}${gws.map(g => line('GW' + g, points ? pair.map(e => round(points(e.id, g))) : ['', ''], { show: points ? tenth : undefined, side: pair.map(e => `<em>${A.opp(c, e.team, g)}</em>`) })).join('')}${points && gws.length > 1 ? line(`Next ${gws.length}`, pair.map(e => round(gws.reduce((t, g) => t + points(e.id, g), 0))), { show: tenth, sum: true }) : ''}</div>` : '';

    // This season so far: what matters for the position both play in, or for any when they differ.
    const games = pair.map((e, i) => sums[i] ? sums[i].history.filter(x => x.minutes > 0).length : 0), back = pair.every(e => e.element_type <= 2), keep = pair.every(e => e.element_type === 1);
    const per = (e, k) => e.minutes ? (Number(e[k]) || 0) / e.minutes * 90 : 0, two2 = v => v.toFixed(2), whole = v => Math.round(v);
    const rows = [
      line('Price', pair.map(e => e.now_cost), { show: FPL.money, level: true }),
      line('Owned', pair.map(e => e.selected_by_percent), { show: v => v + '%', level: true }),
      line('Points', pair.map(e => e.total_points)),
      line('Points a match', pair.map((e, i) => games[i] ? round(e.total_points / games[i]) : 0), { show: tenth }),
      line('Form', pair.map(e => e.form)),
      keep ? '' : line('Goals', pair.map(e => e.goals_scored)),
      keep ? '' : line('Assists', pair.map(e => e.assists)),
      keep ? '' : line('xG + xA per 90', pair.map(e => Number(per(e, 'expected_goal_involvements').toFixed(2))), { show: two2 }),
      back ? line('Clean sheets', pair.map(e => e.clean_sheets)) : '',
      keep ? line('Saves', pair.map(e => e.saves)) : line('Def. contribution per 90', pair.map(e => round(per(e, 'defensive_contribution'))), { show: tenth }),
      line('Bonus', pair.map(e => e.bonus)),
      line('Minutes a match', pair.map((e, i) => games[i] ? whole(e.minutes / games[i]) : 0), { show: v => v + '′' }),
    ].join('');
    const season = pair.some(e => e.minutes) ? `<div class="tile"><div class="ct">This season</div>${rows}</div>` : '';

    // Their points as they added up, gameweek by gameweek.
    const upto = s.current ? s.current.id : 0, run = sum => { let t = 0; return Array.from({ length: upto }, (_, i) => t += sum.history.filter(x => x.round === i + 1).reduce((p, x) => p + x.total_points, 0)); };
    const made = sums.every(Boolean) && upto > 1 ? sums.map(run) : null, most = made ? Math.max(1, ...made.flat()) : 0, step = [10, 20, 25, 50, 100].find(v => most / v <= 4) || 100;
    const chart = made ? `<div class="tile"><div class="ct">Points so far</div>${Charts.lines(pair.map((e, i) => ({ name: e.web_name, values: made[i], color: `var(--${i ? 'm2' : 'm1'})`, bold: true, width: 2.5 })), { top: Math.max(most, step), bot: Math.min(0, ...made.flat()), ticks: Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step), h: 150, gut: 92, labels: Array.from({ length: upto }, (_, i) => i + 1) })}</div>` : '';

    // Who has each of them in your group.
    let own = '';
    if (s.current) {
      const sq = await A.squads().catch(() => ({})), all = A.everyone(), has = pair.map(e => all.filter(m => sq[m] && sq[m].picks.some(p => p.element === e.id)));
      if (all.length > 1 && has.some(l => l.length)) own = `<div class="tile"><div class="ct">In your group</div><div class="vso">${has.map((l, i) => `<div class="oc">${l.map(m => { const p = sq[m].picks.find(x => x.element === pair[i].id); return `<i class="${p.bench ? 'bn' : ''}${m === S.entry ? ' me' : ''}" style="--c:${colour(m)}">${p.cap ? '<u>C</u>' : p.vice ? '<u>V</u>' : ''}${h(who(m))}</i>`; }).join('') || '<span>Nobody</span>'}</div>`).join('')}</div></div>`;
    }
    // One of them yours and the other affordable in his place: into the transfer plan from here.
    let side = '';
    if (rec) {
      const p = await A.squadPlan(c, rec).catch(() => null), pick = p && [[a, b], [b, a]].map(([x, y]) => [p.slot.find(q => q.id === x.id), y]).find(([q, y]) => q && p.fits(q, y));
      if (pick) side = `<button class="gbtn" data-act="plan-pick" data-out="${pick[0].id}" data-in="${pick[1].id}">Plan</button>`;
    }
    return head('Compare', { back: ['#/player/' + a.id, 'Back'], side }) + `<div class="pad">${top}${next}${season}${chart}${own}</div>`;
  }

  // The list to choose from: yours in his position first, then everybody in it, best first.
  // Typing looks through every position. left: the one being chosen goes on the left.
  let seen = null;
  const options = () => {
    const { c, e, left, squad } = seen, q = plain((ui.vs || {}).q).split(/\s+/).filter(Boolean);
    const pool = c.b.elements.filter(x => x !== e && !x.removed), cols = 'grid-template-columns:minmax(0,1fr) auto';
    const best = list => list.sort((x, y) => y.total_points - x.total_points);
    const row = x => `<a class="tr" style="${cols}" data-act="week" href="#/compare/${left ? `${x.id}/${e.id}` : `${e.id}/${x.id}`}">${A.pl(c, x, `${h(c.teams[x.team].short_name)} · ${FPL.money(x.now_cost)}${flag(x) ? ` <b style="color:var(--warn)">${flag(x)}</b>` : ''}`)}<div class="v">${x.total_points}</div></a>`;
    const tile = (title, list) => list.length ? `<div class="tile slim"><div class="ct" style="margin:10px 0 4px">${title}<span>points</span></div>${list.map(row).join('')}</div>` : '';
    if (q.length) { const list = best(pool.filter(x => q.every(w => plain(`${x.web_name} ${x.first_name} ${x.second_name} ${c.teams[x.team].short_name} ${c.teams[x.team].name}`).includes(w)))).slice(0, 30); return tile('Players', list) || lead('Nobody by that name.'); }
    const same = pool.filter(x => x.element_type === e.element_type), mine = same.filter(x => squad.includes(x.id));
    return tile('Your squad', best(mine)) + tile(h(c.types[e.element_type].plural_name), best(same.filter(x => !squad.includes(x.id))).slice(0, 30));
  };
  async function chooser(c, e, left) {
    if (!ui.vs || ui.vs.of !== e.id) ui.vs = { of: e.id, q: '' };
    seen = { c, e, left, squad: await squadNow(c) };
    return head(e.web_name, { back: ['#/player/' + e.id, 'Back'], sub: 'Compare with' }) + `<div class="pad"><div class="search"><input data-input="vs" type="search" autocomplete="off" autocapitalize="off" placeholder="Search by name or club" value="${h(ui.vs.q)}"></div><div id="vslist">${options()}</div></div>`;
  }
  typed.vs = el => { ui.vs.q = el.value; const box = document.getElementById('vslist'); if (box && seen) box.innerHTML = options(); };

  // ---- When to play each chip (#/chips) --------------------------------------------
  // The next eight gameweeks, each with what every chip still to play would add to it: the third
  // helping of the best captain, the bench, or a new squad for that week (Free Hit) or for that week and the
  // four after it (Wildcard). chips.js does the arithmetic; the squad is yours with the planned transfers in.
  const VIEW = 8, SPAN = 5;
  let work = null; // { key, rows, at }
  async function chipWork(c) {
    const rec = await A.expected(c);
    if (!rec) return {};
    const p = await A.squadPlan(c, rec), gws = ahead(c, VIEW), all = ahead(c, VIEW + SPAN - 1), xp = FPL.byId(rec.res.players);
    const chips = Chips.left(c.b, p.hist, gws), squad = p.slot.map(q => q.id);
    if (!chips.length) return { p, gws, chips, rows: [] };
    const points = A.pool(c, all, xp);
    if (!points) return { p, gws, chips };
    const cost = Object.fromEntries(p.slot.map(q => [q.id, q.cost])), key = [rec.inputs, squad.join('.'), Object.values(cost).join('.'), p.bank, p.free].join(':');
    if (!work || work.key !== key || work.from !== points(squad[0], all[all.length - 1])) {
      const players = c.b.elements.filter(e => (e.minutes > 0 && !e.removed) || cost[e.id] != null).map(e => ({ id: e.id, type: e.element_type, team: e.team, cost: cost[e.id] ?? e.now_cost, pts: all.map(g => points(e.id, g)) }));
      const mine = work = { key, from: points(squad[0], all[all.length - 1]), rows: [], points };
      const step = () => {
        if (work !== mine) return;
        mine.rows.push(Chips.worth({ gws, players, squad, bank: p.bank, free: Math.max(0, (Number.isFinite(p.free) ? p.free : 0) - p.moves.length), i: mine.rows.length, last: SPAN }));
        const bar = document.getElementById('planbar'); if (bar) bar.style.width = mine.rows.length / gws.length * 100 + '%';
        if (mine.rows.length < gws.length) setTimeout(step, 0); else { mine.done = true; if (A.where().name === 'chips') A.soft(); }
      };
      setTimeout(step, 30);
    }
    if (!work.done) return { p, gws, chips, share: work.rows.length / gws.length };
    const hits = ((p.hist || {}).chips || []).filter(x => x.name === 'freehit').map(x => x.event);
    return { p, gws, rows: work.rows, points: work.points, xp, chips: Chips.schedule(work.rows, chips, Math.max(0, ...hits)) };
  }

  const worthOf = v => (v >= .05 ? '+' : '') + one(v);
  // A chip's gameweeks as small cells, what it would add in each; the best filled in green.
  const cells = (rows, name, from, to, best, on) => `<div class="chw">${rows.filter(r => r.gw >= from && r.gw <= to).map(r => `<a class="${r.gw === best ? 'top' : ''}${r.gw === on ? ' on' : ''}" href="#/chips/${name}/${r.gw}"${on ? ' data-act="week"' : ''}><small>${r.gw}</small><b>${worthOf(r[name].gain)}</b></a>`).join('')}</div>`;

  screens.chips = async ([name, gwRaw]) => {
    const c = await core(), s = c.season, back = ['#/team/next', 'Team'];
    if (!s.current || !s.next || !c.ahead) return head('Plan chips', { back }) + `<div class="pad">${lead(s.next ? 'Plans open once the gameweek is over.' : 'No gameweeks left this season.')}</div>`;
    const w = await chipWork(c), gws = w.gws || ahead(c, VIEW), sub = gws.length > 1 ? `Gameweeks ${gws[0]}–${gws[gws.length - 1]}` : 'Gameweek ' + gws[0];
    if (!w.rows) return head('Plan chips', { back, sub }) + `<div class="pad"><div class="tile"><div class="ct">${w.share == null ? 'Working out every player' : 'Trying each chip'}</div>${A.poolBar(w.share)}</div></div>`;
    if (!w.chips.length) return head('Plan chips', { back, sub }) + `<div class="pad">${lead('No chips left to play.')}</div>`;
    const pick = CHIP[name] && w.rows.find(r => r.gw === Number(gwRaw)), chip = pick && w.chips.find(x => x.name === name && x.from <= pick.gw && x.to >= pick.gw);
    if (chip) return oneChip(c, w, chip, pick);
    // The season's two sets, each to be used by its own last gameweek.
    const sets = [...new Set(w.chips.map(x => x.to))].sort((x, y) => x - y);
    const order = Object.keys(CHIP);
    return head('Plan chips', { back, sub }) + `<div class="pad">${sets.map(to => {
      const list = w.chips.filter(x => x.to === to).sort((x, y) => order.indexOf(x.name) - order.indexOf(y.name)), from = Math.max(...list.map(x => x.from));
      return `<div class="tile rch"><div class="rct">${from > gws[0] ? `From Gameweek ${from}` : `By Gameweek ${to}`}<span>points</span></div>${list.map(x => `<section><div class="chn"><b>${CHIP[x.name]}</b><span${x.gw ? '' : ' class="no"'}>${x.gw ? 'Gameweek ' + x.gw : 'No week left'}</span></div>${cells(w.rows, x.name, x.from, x.to, x.gw)}</section>`).join('')}</div>`;
    }).join('')}</div>`;
  };

  // One chip in one gameweek: what it would give you. A squad for a Wildcard or Free Hit, laid out on the
  // pitch with the new players marked; your bench for a Bench Boost; your best captains for a Triple Captain.
  function oneChip(c, w, chip, r) {
    const { name } = chip, x = r[name], gw = r.gw, squad = w.p.slot.map(q => q.id), pts = (id, g = gw) => w.points(id, g);
    const st = (v, word, tone) => `<div class="st s"><b${tone ? ` style="color:var(--${tone})"` : ''}>${v}</b><span>${word}</span></div>`;
    const weeks = cells(w.rows, name, chip.from, chip.to, chip.gw, gw), top = `<div class="tile chs">${weeks}</div>`;
    const lay = ids => {
      const on = Report.bestEleven(ids.map(id => ({ id, type: c.typeOf[id], points: pts(id) }))), cap = on.slice().sort((a, b) => b.points - a.points);
      return { on, rows: [...on.map(p => ({ id: p.id, type: p.type, role: p === cap[0] ? 'C' : p === cap[1] ? 'V' : '', bench: false })), ...ids.filter(id => !on.some(p => p.id === id)).sort((a, b) => (c.typeOf[a] === 1 ? 0 : 1) - (c.typeOf[b] === 1 ? 0 : 1) || pts(b) - pts(a)).map(id => ({ id, type: c.typeOf[id], role: '', bench: true }))].map(l => ({ ...l, fresh: !squad.includes(l.id) })) };
    };
    const run = name === 'wildcard' ? ahead(c, 38).filter(g => g >= gw).slice(0, SPAN) : [gw], sub = run.length > 1 ? `Gameweeks ${gw}–${run[run.length - 1]}` : 'Gameweek ' + gw, h1 = head(CHIP[name], { back: ['#/chips', 'Plan chips'], sub });
    if (name === 'wildcard' || name === 'freehit') {
      const { rows } = lay(x.ids), fresh = rows.filter(l => l.fresh).length;
      // Over the gameweeks the chip is judged on, the best eleven and captain in each.
      const total = run.reduce((t, g) => { const on = Report.bestEleven(x.ids.map(id => ({ id, type: c.typeOf[id], points: pts(id, g) }))); return t + on.reduce((n, p) => n + p.points, 0) + Math.max(...on.map(p => p.points)); }, 0);
      return h1 + `<div class="pad" style="margin-bottom:10px">${top}<div class="three">${st(one(total), 'Expected')}${st(fresh, 'New players')}${st(FPL.money(x.budget - x.cost) + 'm', 'Bank')}</div></div>`
        + A.pitch(c, rows, e => A.next(c, e.team, gw, true, one(pts(e.id))), { past: gw !== c.season.next.id });
    }
    const list = name === '3xc' ? lay(squad).on.slice().sort((a, b) => b.points - a.points).slice(0, 5).map(p => p.id) : x.ids.slice().sort((a, b) => pts(b) - pts(a));
    return h1 + `<div class="pad">${top}<div class="tile"><div class="ct">${name === '3xc' ? 'Captain' : 'Your bench'}<span>expected</span></div>${list.map(id => { const e = c.el[id]; return `<a class="tr" style="grid-template-columns:minmax(0,1fr) auto" href="#/player/${id}">${A.pl(c, e, `${h(c.teams[e.team].short_name)} ${A.opp(c, e.team, gw)}`)}<div class="v">${one(pts(id))}</div></a>`; }).join('')}</div></div>`;
  }
})();
