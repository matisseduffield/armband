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
  const take = words => `<p class="take">${words}</p>`;

  screens.squads = async () => {
    const c = await core(), s = c.season;
    const lead = head(S.league ? S.league.name : 'League', { over: s.current ? `Gameweek ${s.current.id} squads` : '' }) + `<div class="pad">${A.leagueTabs('squads')}`;
    const only = words => lead + `<div class="tile"><p class="lead" style="padding:0">${words}</p></div></div>`;
    if (!s.current) return only('Squads show after the first deadline.');
    const gw = s.current.id, g = await A.gameweek(gw, A.everyone()), have = g.rows.filter(r => !r.missing), n = have.length;
    if (n < 2) return only('Track at least one rival in Settings to compare squads.');
    const name = id => h((c.el[id] || { web_name: 'Player ' + id }).web_name);
    const [moves, hists] = await Promise.all([
      Promise.all(have.map(r => get(`entry/${r.id}/transfers/`).then(list => list.filter(t => t.event === gw), () => null))),
      Promise.all(have.map(r => get(`entry/${r.id}/history/`).catch(() => null))),
    ]);
    const out = [];

    // 1. The reveal: captain, chip and transfers, as they were locked in at the deadline.
    const cap = r => { const x = r.m.lineup.find(l => l.role === 'C'); return x ? x.id : null; };
    out.push(`<div class="tile"><div class="ct">Gameweek ${gw} moves<span>locked at the deadline</span></div>${have.map((r, i) => {
      const list = moves[i], cost = (r.picks.entry_history || {}).event_transfers_cost || 0;
      const said = list == null ? 'Transfers missing' : !list.length ? 'No transfers' : list.slice(0, 4).map(t => `${name(t.element_in)} for ${name(t.element_out)}`).join(', ') + (list.length > 4 ? `, ${list.length - 4} more` : '');
      return `<a class="rv" href="#/manager/${r.id}"><div><b>${h(who(r.id))}</b><small>${said}${cost ? ` · −${cost}` : ''}${r.m.chip ? ' · ' + (CHIP[r.m.chip] || r.m.chip) : ''}</small></div><em>${cap(r) ? name(cap(r)) + ' (C)' : ''}</em></a>`;
    }).join('')}</div>`);

    // 2. Players in common, pair by pair.
    const squads = Object.fromEntries(have.map(r => [r.id, r.picks.picks.map(p => p.element)])), o = FPL.overlap(squads), ids = have.map(r => r.id);
    const mine = o.shared[S.entry], twin = mine && ids.filter(id => id !== S.entry).sort((a, b) => mine[b] - mine[a])[0];
    out.push(`<div class="tile"><div class="ct">Players in common<span>of 15</span></div>${Charts.matrix(ids.map(named), ids.map(a => ids.map(b => a === b ? null : o.shared[a][b])))}${twin ? take(`Closest to you: ${h(who(twin))}, with ${mine[twin]}.`) : ''}</div>`);

    // 3. Who is owned most.
    const owned = Object.entries(o.owners).map(([id, list]) => ({ id: Number(id), n: list.length, mine: list.includes(S.entry) })).filter(p => p.n > 1).sort((a, b) => b.n - a.n || b.mine - a.mine).slice(0, 12);
    if (owned.length) out.push(`<div class="tile"><div class="ct">Most owned<span>blue is yours</span></div>${Charts.bars(owned.map(p => ({ name: (c.el[p.id] || {}).web_name || '', value: p.n, tip: p.n === n ? 'Everyone' : `${p.n} of ${n}`, color: p.mine ? 'var(--m1)' : 'var(--muted)', bold: p.mine })), { x0: 104, rh: 24, room: 70, max: n })}</div>`);

    // 4. What only one manager has.
    out.push(`<div class="tile"><div class="ct">Only they have</div>${have.map(r => `<div class="ev">${h(who(r.id))}<span>${o.only[r.id].map(name).join(', ') || 'Nobody'}</span></div>`).join('')}</div>`);

    // 5. The armband.
    const bands = {};
    for (const r of have) if (cap(r)) (bands[cap(r)] ||= []).push(r.id);
    const split = Object.entries(bands).sort((a, b) => b[1].length - a[1].length);
    if (split.length) out.push(`<div class="tile"><div class="ct">Captains</div>${split.map(([id, list]) => `<a class="mv chip" href="#/player/${id}"><div><b>${name(id)}</b><small>${list.map(x => h(who(x))).join(', ')}</small></div><em>${list.length}</em></a>`).join('')}</div>`);

    // 6. Chips: played, or still in hand for this half of the season.
    const upTo = s.next ? s.next.id : gw, chips = have.map((r, i) => hists[i] ? FPL.chips(c.b, hists[i], upTo) : null), until = (chips.find(Boolean) || []).map(x => x.until).find(Boolean);
    if (chips.some(Boolean)) out.push(`<div class="tile"><div class="ct">Chips${until ? `<span>to play by Gameweek ${until}</span>` : ''}</div><div class="cg"><span></span>${Object.values(CHIP).map(w => `<span class="hd">${w}</span>`).join('')}`
      + have.map((r, i) => `<b class="${r.id === S.entry ? 'me' : ''}">${h(who(r.id))}</b>` + (chips[i] ? chips[i].map(x => x.used ? `<i class="u">GW${x.used}</i>` : x.until ? '<i class="l">Left</i>' : '<i class="u">–</i>').join('') : '<i class="u" style="grid-column:span 4">Data missing</i>')).join('') + `</div></div>`);

    return lead + out.join('') + '</div>';
  };
})();
