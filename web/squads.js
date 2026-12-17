// Squads, under the League tab: what everyone in the group holds this gameweek.
// From the top: what each manager did at the deadline (captain, chip, transfers),
// how many players each pair has in common, who is owned most, what only one
// manager has, who got the armband, and which chips are still to be played.
// Everything here is from squads FPL shows once a deadline has passed.
(function () {
  'use strict';
  const A = App, { S, get, core, h, head, who, colour, screens } = A;
  const CHIP = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', '3xc': 'Triple Captain' };
  const named = id => ({ name: who(id), color: colour(id), bold: id === S.entry });

  screens.squads = async () => {
    const c = await core(), s = c.season;
    const lead = head(S.league ? S.league.name : 'League', { over: s.current ? `Gameweek ${s.current.id} squads` : '' }) + `<div class="pad">${A.leagueTabs('squads')}`;
    const only = words => lead + `<div class="tile"><p class="lead" style="padding:0">${words}</p></div></div>`;
    if (!s.current) return only('Squads show after the first deadline.');
    const gw = s.current.id, g = await A.gameweek(gw, A.everyone()), have = g.rows.filter(r => !r.missing), n = have.length;
    if (n < 2) return lead + A.noRivals() + '</div>';
    const name = id => h((c.el[id] || { web_name: 'Player ' + id }).web_name);
    const [moves, hists] = await Promise.all([
      Promise.all(have.map(r => get(`entry/${r.id}/transfers/`).then(list => list.filter(t => t.event === gw), () => null))),
      Promise.all(have.map(r => get(`entry/${r.id}/history/`).catch(() => null))),
    ]);
    const out = [];

    // 1. The reveal: captain, chip and transfers, as they were locked in at the deadline. A week's
    // moves are netted (A for B then C for A is C for B), each shown as the player in over the one out.
    const cap = r => { const x = r.m.lineup.find(l => l.role === 'C'); return x ? x.id : null; };
    const kicked = s.status !== 'locked', pts = id => (g.players[id] || { points: 0 }).points;
    out.push(`<div class="tile"><div class="ct">Gameweek ${gw} moves</div>${have.map((r, i) => [r, i]).sort((x, y) => (moves[x[1]] && moves[x[1]].length ? 0 : 1) - (moves[y[1]] && moves[y[1]].length ? 0 : 1)).map(([r, i]) => {
      const list = moves[i] == null ? null : FPL.netMoves(moves[i]), cost = (r.picks.entry_history || {}).event_transfers_cost || 0;
      const tags = [cap(r) ? name(cap(r)) + ' (C)' : '', r.m.chip ? CHIP[r.m.chip] || r.m.chip : '', cost ? `<u>−${cost}</u>` : ''].filter(Boolean).join(' · ');
      const body = list == null ? '<p class="none">Transfers missing</p>' : !list.length ? '' : list.map(t => A.swap(c, kicked ? { ...t, got: pts(t.in), gave: pts(t.out), gain: pts(t.in) - pts(t.out) } : t)).join('');
      return `<a class="grp${list && !list.length ? ' still' : ''}" href="#/manager/${r.id}"><b>${h(who(r.id))}</b><span>${tags}</span></a>${body}`;
    }).join('')}</div>`);

    // 2. Players in common, pair by pair.
    const squads = Object.fromEntries(have.map(r => [r.id, r.picks.picks.map(p => p.element)])), o = FPL.overlap(squads), ids = have.map(r => r.id);
    const mine = o.shared[S.entry], twin = mine && ids.filter(id => id !== S.entry).sort((a, b) => mine[b] - mine[a])[0];
    out.push(`<div class="tile"><div class="ct">Players in common<span>${twin ? `closest to you: ${h(who(twin))}` : 'of 15'}</span></div>${Charts.matrix(ids.map(named), ids.map(a => ids.map(b => a === b ? null : o.shared[a][b])))}</div>`);

    // 3. Who is owned most.
    const owned = Object.entries(o.owners).map(([id, list]) => ({ id: Number(id), n: list.length, mine: list.includes(S.entry) })).filter(p => p.n > 1).sort((a, b) => b.n - a.n || b.mine - a.mine).slice(0, 12);
    // A square for each of you, filled in that one's colour when they own him.
    if (owned.length) out.push(`<div class="tile"><div class="ct">Most owned<span>${ids.map(id => `<i class="wd" style="background:${colour(id)}" title="${h(who(id))}"></i>`).join('')}</span></div>${owned.map(p => { const e = c.el[p.id]; return `<a class="wf" href="#/player/${p.id}">${e ? Kits.shirt(c.teams[e.team].short_name, e.element_type === 1) : ''}<b class="${p.mine ? 'me' : ''}">${h((e || {}).web_name || '')}</b><span>${ids.map(id => `<i style="${o.owners[p.id].includes(id) ? `background:${colour(id)}` : ''}"></i>`).join('')}</span><em>${p.n === n ? 'All' : p.n}</em></a>`; }).join('')}</div>`);

    // 4. What only one manager has.
    out.push(`<div class="tile"><div class="ct">Only they have</div>${have.map(r => `<div class="dif"><b class="dot" style="--c:${colour(r.id)}">${h(who(r.id))}</b>${o.only[r.id].length ? `<div class="io kt">${o.only[r.id].map(p => `<a href="#/player/${p}">${c.el[p] ? Kits.shirt(c.teams[c.el[p].team].short_name, c.el[p].element_type === 1) : ''}<b>${name(p)}</b></a>`).join('')}</div>` : '<small>Nobody</small>'}</div>`).join('')}</div>`);

    // 5. The armband.
    const bands = {};
    for (const r of have) if (cap(r)) (bands[cap(r)] ||= []).push(r.id);
    const split = Object.entries(bands).sort((a, b) => b[1].length - a[1].length);
    // The split as a ring in each club's colour, and who picked whom beside it.
    // Two captains from one club would share a colour: the second is drawn paler.
    const seen = {}, tones = Object.fromEntries(split.map(([id]) => { const t = c.el[id] ? Kits.tone(c.teams[c.el[id].team].short_name) : 'var(--muted)', k = seen[t] = (seen[t] || 0) + 1; return [id, k > 1 ? `color-mix(in srgb, ${t} ${k === 2 ? 50 : 30}%, var(--card))` : t]; }));
    const tone = id => tones[id], top = split[0];
    if (split.length) out.push(`<div class="tile"><div class="ct">Captains</div><div class="dnut">${Charts.donut(split.map(([id, list]) => ({ value: list.length, color: tone(id) })), { big: `${Math.round(top[1].length / have.length * 100)}%`, small: (c.el[top[0]] || {}).web_name || '' })}<div class="dnl">${split.map(([id, list]) => `<a href="#/player/${id}"><i style="background:${tone(id)}"></i><div><b>${name(id)}</b><small>${list.map(x => h(who(x))).join(', ')}</small></div><em>${list.length}</em></a>`).join('')}</div></div></div>`);

    // 6. Chips: played, or still in hand for this half of the season.
    const upTo = s.next ? s.next.id : gw, chips = have.map((r, i) => hists[i] ? FPL.chips(c.b, hists[i], upTo) : null), until = (chips.find(Boolean) || []).map(x => x.until).find(Boolean);
    if (chips.some(Boolean)) out.push(`<div class="tile"><div class="ct">Chips${until ? `<span>to play by Gameweek ${until}</span>` : ''}</div><div class="cg"><span></span>${Object.values(CHIP).map(w => `<span class="hd">${w}</span>`).join('')}`
      + have.map((r, i) => `<b class="${r.id === S.entry ? 'me' : ''}">${h(who(r.id))}</b>` + (chips[i] ? chips[i].map(x => x.used ? `<i class="u">GW${x.used}</i>` : x.until ? '<i class="l">Left</i>' : '<i class="u">–</i>').join('') : '<i class="u" style="grid-column:span 4">Data missing</i>')).join('') + `</div></div>`);

    return lead + out.join('') + '</div>';
  };
})();
