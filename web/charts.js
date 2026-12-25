// Charts, drawn as plain SVG text. Each one is 329 units wide and stretches to
// its tile. Colours come from the page's variables, so both themes work.
// Rules kept throughout: thin marks, a rounded end where the data ends, values
// at the tip, names beside the mark (never colour alone), quiet grid lines.
(function (root) {
  'use strict';
  const W = 329;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 11}" font-weight="${o.w || 600}" fill="${o.f || 'var(--muted)'}" text-anchor="${o.a || 'start'}"${o.halo ? ' stroke="var(--card)" stroke-width="4" paint-order="stroke"' : ''}>${esc(s)}</text>`;
  const topRound = (x, y, w, h, r = 4) => { r = Math.min(r, w / 2, Math.max(h, 0)); return `M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r}-${r}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}z`; };
  const endRound = (x, y, w, h, r = 4) => w < r ? `M${x} ${y}h${Math.max(w, 1)}v${h}H${x}z` : `M${x} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}H${x}z`;
  // Roughly how wide a name is drawn, in the chart's own units (capitals and m/w are wide, i/l/t narrow).
  const wide = (text, size = 13.5, bold) => [...String(text)].reduce((a, ch) => a + (/[MW@]/.test(ch) ? .9 : /[mw]/.test(ch) ? .82 : /[A-ZÀ-Þ]/.test(ch) ? .68 : /[iljI.,'’:;|!]/.test(ch) ? .27 : /[ftr()\- ]/.test(ch) ? .36 : .56), 0) * size * (bold ? 1.05 : 1);
  // The names' column: wide enough for the longest name, at most 124 across; a longer name is cut with "…".
  // Answers where the marks start, and adds .shown (the name as it fits) to each row.
  function names(rows, least, o = {}) {
    const most = o.most || 124, need = Math.max(...rows.map(r => wide(r.name, 13.5, r.bold)), 0) + 9, x0 = Math.min(most, Math.max(o.x0 || least, Math.ceil(need)));
    for (const r of rows) {
      let t = String(r.name);
      while (t.length > 2 && wide(t + '…', 13.5, r.bold) > x0 - 6 && wide(r.name, 13.5, r.bold) > x0 - 6) t = t.slice(0, -1);
      r.shown = t === String(r.name) ? t : t.trimEnd() + '…';
    }
    return x0;
  }
  // A label cut with "…" to fit `room` units, for names at the right-hand end of a line.
  function cut(name, room, size, bold) {
    let t = String(name);
    if (wide(t, size, bold) <= room) return t;
    while (t.length > 2 && wide(t + '…', size, bold) > room) t = t.slice(0, -1);
    return t.trimEnd() + '…';
  }
  // Labels that want to sit at .want (a y), placed at least `gap` apart between lo and hi without
  // changing their order: overlapping ones are gathered into a block centred on where they want to be.
  function spread(items, gap, lo, hi) {
    let blocks = items.slice().sort((a, b) => a.want - b.want).map(it => ({ list: [it], top: it.want }));
    const fit = b => { const n = b.list.length, mid = b.list.reduce((a, it) => a + it.want, 0) / n; b.top = Math.max(lo, Math.min(hi - (n - 1) * gap, mid - (n - 1) * gap / 2)); };
    blocks.forEach(fit);
    for (let i = 1; i < blocks.length;) {
      const a = blocks[i - 1], b = blocks[i];
      if (a.top + a.list.length * gap > b.top) { a.list.push(...b.list); fit(a); blocks.splice(i, 1); i = Math.max(1, i - 1); } else i++;
    }
    return blocks.flatMap(b => b.list.map((it, k) => ({ ...it, y: b.top + k * gap })));
  }
  // scrub: what pressing and holding on the chart reads out. { p: [{ x, t (heading), r: [[name, value, colour, y]] }] }
  // in the chart's own units; the page draws the line, the dots and the box (see the end of this file).
  const svg = (h, body, scrub) => `<div class="chart"${scrub && scrub.p.length ? ` data-scrub="${esc(JSON.stringify({ w: W, h, p: scrub.p }))}"` : ''}><svg viewBox="0 0 ${W} ${h}" role="img">${body}</svg></div>`;
  const r1 = v => Math.round(v * 10) / 10;
  const th = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const gwWord = l => typeof l === 'number' ? 'Gameweek ' + l : String(l);
  let grad = 0;
  // Axis ticks under a run of gameweeks: the first, every fifth, and the last.
  const gwTicks = labels => { const n = labels.length; return labels.map((l, i) => (i === 0 || i === n - 1 || (l % 5 === 0 && n - 1 - i > 1 && i > 1)) ? i : -1).filter(i => i >= 0); };
  const nice = max => { for (const step of [1, 2, 4, 5, 10, 20, 25, 30, 40, 50, 100, 200, 250, 500]) if (step * 3 >= max) return [0, step, step * 2, step * 3]; return [0, max]; };

  // Upright bars, one per gameweek. o: { labels, color, hi (index drawn solid), label (show the value on it), ref: [name, value], h }
  function columns(vals, o = {}) {
    const H = o.h || 124, top = nice(Math.max(...vals, o.ref ? o.ref[1] : 0, 1)).pop(), gl = 12 + String(top).length * 6.5, pr = o.ref ? 46 : 0, pw = W - pr, n = Math.max(vals.length, 1), band = (pw - gl) / Math.max(n, 8), bw = Math.min(11, band - 3);
    const ticks = nice(Math.max(...vals, o.ref ? o.ref[1] : 0, 1)), max = ticks[ticks.length - 1], y0 = H - 20, sy = v => y0 - v / max * (y0 - 12);
    const labels = o.labels || vals.map((_, i) => i + 1);
    let s = ticks.map(v => `<line x1="${gl}" x2="${pw}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--grid)"/>` + T(gl - 7, sy(v) + 4, v, { a: 'end' })).join('');
    s += vals.map((v, i) => { const x = gl + i * band + (band - bw) / 2, hi = o.hi === i, top = sy(Math.max(v, 0)); return `<path d="${topRound(x, top, bw, y0 - top)}" fill="${o.tone ? o.tone(v, i) : o.color || 'var(--m1)'}" opacity="${o.hi == null || hi ? 1 : .62}"/>${hi && o.label ? T(x + bw / 2, top - 5, v, { a: 'middle', w: 750, f: 'var(--ink)', s: 12 }) : ''}`; }).join('');
    s += gwTicks(labels).map(i => T(gl + (i + .5) * band, H - 4, labels[i], { a: 'middle' })).join('');
    if (o.ref) s += `<line x1="${gl}" x2="${pw}" y1="${sy(o.ref[1])}" y2="${sy(o.ref[1])}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/>` + T(pw + 6, sy(o.ref[1]) - 1, o.ref[0]) + T(pw + 6, sy(o.ref[1]) + 11, o.ref[1], { w: 750, f: 'var(--ink)' });
    const unit = o.unit === undefined ? ' pts' : o.unit;
    return svg(H, s, { p: vals.map((v, i) => ({ x: r1(gl + (i + .5) * band), t: gwWord(labels[i]), r: [['', (o.tip ? o.tip(v, i) : v + unit), o.tone ? o.tone(v, i) : o.color || 'var(--m1)', r1(sy(Math.max(v, 0)))]] })) });
  }

  // Lines over gameweeks, each named at its end. series: [{ name, values, color, bold, dash, width }].
  // o: { top, bot (values at the top and bottom edge), ticks, fmt, step, h, labels, gut }
  function lines(series, o) {
    const H = o.h || 130, x0 = o.x0 || 30, x1 = W - (o.gut || 56), y0 = 8, y1 = H - 20, n = Math.max(...series.map(l => l.values.length), 2);
    const sx = i => x0 + i / (n - 1) * (x1 - x0), sy = v => y0 + (v - o.top) / (o.bot - o.top) * (y1 - y0);
    const labels = o.labels || [...Array(n)].map((_, i) => i + 1);
    let s = o.ticks.map(v => `<line x1="${x0}" x2="${x1}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--grid)"/>` + T(x0 - 7, sy(v) + 4, o.fmt ? o.fmt(v) : v, { a: 'end' })).join('');
    s += gwTicks(labels).map(i => T(sx(i), H - 4, labels[i], { a: 'middle' })).join('');
    const ends = [];
    for (const l of series) {
      const p = l.values.map((v, i) => v == null ? null : [sx(i), sy(v)]).filter(Boolean);
      if (!p.length) continue;
      const d = o.step ? p.map((q, i) => i ? `H${((p[i - 1][0] + q[0]) / 2).toFixed(1)}V${q[1].toFixed(1)}H${q[0].toFixed(1)}` : `M${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('') : 'M' + p.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L');
      const last = p[p.length - 1];
      if (l.fill) { const g = 'ar' + (grad++); s += `<defs><linearGradient id="${g}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${l.color}" stop-opacity=".32"/><stop offset="1" stop-color="${l.color}" stop-opacity="0"/></linearGradient></defs><path d="${d}V${y1}H${p[0][0].toFixed(1)}Z" fill="url(#${g})"/>`; }
      s += `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="${l.width || 2}" stroke-linejoin="round" stroke-linecap="round" ${l.dash ? 'stroke-dasharray="5 4"' : ''}/><circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="${l.color}" stroke="var(--card)" stroke-width="2"/>`;
      ends.push({ x: last[0] + 9, y: last[1] + 4, l });
    }
    // Names at the line ends, in the lines' order, at least 15 apart and inside the chart: names that
    // would touch are gathered round their middle, and a name moved off its line gets a short lead to it.
    s += spread(ends.map(e => ({ want: e.y, e })), 15, 12, H - 8).map(({ y, e }) => {
      const moved = Math.abs(y - e.y) > 3, lx = e.x + (moved ? 6 : 0);
      return (moved ? `<path d="M${e.x - 3} ${e.y - 4}L${lx - 3} ${y - 4}" stroke="${e.l.color}" stroke-width="1.5" stroke-linecap="round" fill="none" opacity=".7"/>` : '')
        + T(lx, y, cut(e.l.name, W - lx - 2, 12, e.l.bold), { s: 12, w: e.l.bold ? 750 : 600, f: 'var(--ink)' });
    }).join('');
    // Held: every line's value that gameweek, top of the chart first.
    const say = o.tip || o.fmt || (v => r1(v)), one = series.length === 1;
    const p = [...Array(n)].map((_, i) => ({ x: r1(sx(i)), t: gwWord(labels[i]), r: series.filter(l => l.values[i] != null).map(l => [one ? '' : (l.who || l.name), String(say(l.values[i])), l.color, r1(sy(l.values[i]))]).sort((a, b) => a[3] - b[3]) })).filter(q => q.r.length);
    return svg(H, s, { p });
  }

  // Sideways bars, one row each. rows: [{ name, value, color, bold, label (text instead of a bar), cut (red part at the end), tail }]
  function bars(rows, o = {}) {
    const x0 = names(rows, 62, o), rh = o.rh || 26, max = o.max || Math.max(...rows.map(r => r.value || 0), 1), sc = (W - x0 - (o.room || 34)) / max;
    return svg(rows.length * rh, rows.map((r, i) => {
      const y = i * rh + rh / 2, w = r.value * sc;
      let s = T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' });
      if (r.label) return s + `<rect x="${x0}" y="${y - 6}" width="3" height="12" rx="1.5" fill="${r.color}"/>` + T(x0 + 10, y + 4.5, r.label, { s: 13, w: 650 });
      if (r.cut) { const cw = r.cut * sc; s += `<path d="M${x0} ${y - 6}h${Math.max(w - cw - 2, 1)}v12H${x0}z" fill="${r.color}"/><path d="${endRound(x0 + w - cw, y - 6, cw, 12)}" fill="var(--down)"/>`; }
      else s += `<path d="${endRound(x0, y - 6, w, 12)}" fill="${r.color}"${r.fade ? ' opacity=".38"' : ''}/>`;
      s += T(x0 + w + 7, y + 4.5, r.tip != null ? r.tip : r.value, { s: 13, w: 700, f: 'var(--ink)' });
      if (r.tail) s += T(x0 + w + 7 + String(r.tip != null ? r.tip : r.value).length * 8 + 6, y + 4.5, r.tail, { s: 12, w: 650, f: 'var(--down)' });
      return s;
    }).join(''));
  }

  // League position by gameweek: one row per manager, one cell per week, the place written in it.
  function heat(names_, grid, labels) {
    const x0 = names(names_, 62, { most: 96 }), n = Math.max(...grid.map(r => r.length), 1), cw = (W - x0) / Math.max(n, 10), rh = 21, shades = 6;
    const tone = (p, of) => Math.min(shades, Math.max(1, Math.round(1 + (p - 1) * (shades - 1) / Math.max(of - 1, 1))));
    let s = names_.map((nm, r) => T(0, r * rh + 14, nm.shown, { s: 13.5, w: nm.bold ? 750 : 600, f: 'var(--ink)' }) + grid[r].map((p, i) => p == null ? '' : `<rect x="${x0 + i * cw}" y="${r * rh}" width="${cw - 2}" height="${rh - 2}" rx="4" fill="var(--q${tone(p, names_.length)})"/>` + T(x0 + i * cw + (cw - 2) / 2, r * rh + 13.5, p, { a: 'middle', s: cw < 15 ? 9 : 10.5, w: 700, f: `var(--q${tone(p, names_.length)}t)` })).join('')).join('');
    s += gwTicks(labels).map(i => T(x0 + (i + .5) * cw - 1, names_.length * rh + 12, labels[i], { a: 'middle' })).join('');
    const p = labels.map((l, i) => ({ x: r1(x0 + (i + .5) * cw - 1), t: gwWord(l), r: names_.map((nm, r) => grid[r][i] == null ? null : [nm.name, th(grid[r][i]), nm.color || 'var(--m1)', null, grid[r][i]]).filter(Boolean).sort((a, b) => a[4] - b[4]).map(x => x.slice(0, 4)) })).filter(q => q.r.length);
    return svg(names_.length * rh + 16, s, { p });
  }

  // A likely range each: a soft bar from low to high, a dot at the middle, the middle's value at the end.
  // rows: [{ name, lo, hi, mid, color, bold, dot (a second, hollow mark: what really happened) }]
  function ranges(rows, o = {}) {
    const x0 = names(rows, 62, o), x1 = W - 34, rh = 28, lo = Math.min(...rows.map(r => Math.min(r.lo, r.dot ?? r.lo))), hi = Math.max(...rows.map(r => Math.max(r.hi, r.dot ?? r.hi)));
    const step = [5, 10, 20, 25, 50].find(st => (hi - lo) / st <= 5) || 100, a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, sx = v => x0 + (v - a) / Math.max(b - a, 1) * (x1 - x0), H = rows.length * rh;
    let s = '';
    for (let v = a; v <= b; v += step) s += `<line x1="${sx(v)}" x2="${sx(v)}" y1="0" y2="${H}" stroke="var(--grid)"/>` + T(sx(v), H + 14, v, { a: 'middle' });
    s += rows.map((r, i) => {
      const y = i * rh + rh / 2;
      return T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' })
        + `<rect x="${sx(r.lo)}" y="${y - 3}" width="${Math.max(sx(r.hi) - sx(r.lo), 2)}" height="6" rx="3" fill="${r.color}" opacity=".38"/>`
        + `<circle cx="${sx(r.mid)}" cy="${y}" r="5.5" fill="${r.color}" stroke="var(--card)" stroke-width="2"/>`
        + (r.dot != null ? `<circle cx="${sx(r.dot)}" cy="${y}" r="4.5" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>` : '')
        + T(W, y + 4.5, r.tip != null ? r.tip : Math.round(r.mid), { s: 13, w: 700, f: 'var(--ink)', a: 'end' });
    }).join('');
    return svg(H + 18, s);
  }

  // Bars either side of a middle line. rows: [{ name, value (above or below nothing), color, bold }]
  function diverge(rows, o = {}) {
    const x0 = names(rows, 92, o), room = 44, rh = 26, neg = Math.max(0, ...rows.map(r => -r.value)), pos = Math.max(0, ...rows.map(r => r.value));
    const sc = (W - x0 - (neg ? room : 0) - (pos ? room : 0)) / Math.max(neg + pos, 0.1), mid = x0 + (neg ? room : 0) + neg * sc, H = rows.length * rh;
    const fmt = o.fmt || (v => (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
    return svg(H, `<line x1="${mid}" x2="${mid}" y1="2" y2="${H - 2}" stroke="var(--grid)" stroke-width="1.5"/>` + rows.map((r, i) => {
      const y = i * rh + rh / 2, w = Math.max(Math.abs(r.value) * sc, 2);
      const bar = r.value >= 0 ? `<path d="${endRound(mid + 1, y - 6, w, 12)}" fill="${r.color}"/>` : `<path d="${endRound(mid - 1, y - 6, w, 12)}" transform="translate(${2 * (mid - 1)} 0) scale(-1 1)" fill="${r.color}"/>`;
      return T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' }) + bar
        + T(r.value >= 0 ? mid + w + 7 : mid - w - 7, y + 4.5, fmt(r.value), { s: 12.5, w: 700, f: 'var(--ink)', a: r.value >= 0 ? 'start' : 'end' });
    }).join(''));
  }

  // A chance in each cell: one row per manager, one column per place. grid: rows of shares from 0 to 1.
  function chances(names_, grid, heads) {
    const x0 = names(names_, 62, { most: 96 }), n = Math.max(...grid.map(r => r.length), 1), cw = (W - x0) / n, rh = 27, top = 18;
    const tone = p => p >= .6 ? 1 : p >= .4 ? 2 : p >= .25 ? 3 : p >= .12 ? 4 : p >= .05 ? 5 : 6;
    const pct = p => p >= .995 ? '100' : p < .01 ? '<1' : String(Math.round(p * 100));
    let s = heads.map((w, i) => T(x0 + i * cw + (cw - 2) / 2, 11, w, { a: 'middle' })).join('');
    s += names_.map((nm, r) => T(0, top + r * rh + 17, nm.shown, { s: 13.5, w: nm.bold ? 750 : 600, f: 'var(--ink)' }) + grid[r].map((p, i) => {
      const x = x0 + i * cw, y = top + r * rh;
      if (p < .002) return `<rect x="${x}" y="${y}" width="${cw - 2}" height="${rh - 2}" rx="5" fill="var(--raised)" opacity=".5"/>`;
      return `<rect x="${x}" y="${y}" width="${cw - 2}" height="${rh - 2}" rx="5" fill="var(--q${tone(p)})"/>` + T(x + (cw - 2) / 2, y + 16.5, pct(p), { a: 'middle', s: cw < 30 ? 10.5 : 12, w: 700, f: `var(--q${tone(p)}t)` });
    }).join('')).join('');
    return svg(top + names_.length * rh, s);
  }

  // Two bars a row: what was, and under it in grey what could have been.
  // rows: [{ name, value, tip, color, bold, ghost: { value, tip } }]
  function pairs(rows, o = {}) {
    const x0 = names(rows, 62, o), rh = 40, max = Math.max(...rows.map(r => Math.max(r.value || 0, r.ghost ? r.ghost.value : 0)), 1), sc = (W - x0 - (o.room || 96)) / max;
    return svg(rows.length * rh, rows.map((r, i) => {
      const y = i * rh, w = Math.max(r.value, 0) * sc, gw = r.ghost ? Math.max(r.ghost.value, 0) * sc : 0;
      return T(0, y + 18, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' })
        + `<path d="${endRound(x0, y + 7, w, 12)}" fill="${r.color}"/>` + T(x0 + Math.max(w, 1) + 7, y + 17.5, r.tip, { s: 13, w: 700, f: 'var(--ink)' })
        + (r.ghost ? `<path d="${endRound(x0, y + 24, gw, 6, 3)}" fill="var(--faint)" opacity=".7"/>` + T(x0 + Math.max(gw, 1) + 7, y + 31, r.ghost.tip, { s: 11.5, w: 600 }) : '');
    }).join(''));
  }

  // One bar a row, cut into its parts with a gap between, and a faded part at the end for what was left out.
  // rows: [{ name, parts: [numbers], rest (the faded part), color, bold, tip }]
  function stack(rows, o = {}) {
    const x0 = names(rows, 62, o), rh = 28, max = Math.max(...rows.map(r => r.parts.reduce((a, v) => a + Math.max(v, 0), 0) + Math.max(r.rest || 0, 0)), 1), sc = (W - x0 - (o.room || 34)) / max;
    return svg(rows.length * rh, rows.map((r, i) => {
      const y = i * rh + rh / 2;
      let x = x0, s = T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' });
      // Parts too thin to tell apart are run together into one softer piece after the big ones.
      const pos = r.parts.filter(v => v > 0), big = pos.filter(v => v * sc >= 10), small = pos.filter(v => v * sc < 10).reduce((a, v) => a + v, 0);
      for (const v of big) { const w = v * sc; s += `<rect x="${x.toFixed(1)}" y="${y - 6}" width="${Math.max(w - 2, 1).toFixed(1)}" height="12" rx="2.5" fill="${r.color}"/>`; x += w; }
      if (small > 0) { const w = small * sc; s += `<rect x="${x.toFixed(1)}" y="${y - 6}" width="${Math.max(w - 2, 1).toFixed(1)}" height="12" rx="2.5" fill="${r.color}" opacity=".6"/>`; x += w; }
      if (r.rest > 0) { const w = r.rest * sc; s += `<rect x="${(x + 2).toFixed(1)}" y="${y - 6}" width="${Math.max(w - 2, 1).toFixed(1)}" height="12" rx="2.5" fill="${r.color}" opacity=".3"/>`; x += w + 2; }
      return s + T(x + 6, y + 4.5, r.tip, { s: 13, w: 700, f: 'var(--ink)' });
    }).join(''));
  }

  // A square of counts: how many each pair has in common. names: [{ name, bold }], grid[r][c] a count
  // or null (the diagonal). The more a pair shares, the deeper the cell.
  function matrix(names_, grid, o = {}) {
    // o.dots: a colour for each, as a dot over its column and beside its name, where names would be cut short.
    const dx = o.dots ? 15 : 0, x0 = names(names_, 62, { most: 84 }) + dx, n = names_.length, cw = (W - x0) / Math.max(n, 5), rh = 27, top = 18;
    const max = Math.max(...grid.flat().filter(v => v != null), 1), min = Math.min(...grid.flat().filter(v => v != null), max);
    const tone = v => max === min ? 3 : 6 - Math.round((v - min) / (max - min) * 5);
    let s = names_.map((nm, i) => { if (o.dots) return `<circle cx="${x0 + i * cw + (cw - 2) / 2}" cy="7" r="4.5" fill="${o.dots[i]}"/>`; let t = String(nm.name); while (t.length > 2 && wide(t, 11) > cw - 4) t = t.slice(0, -1); return T(x0 + i * cw + (cw - 2) / 2, 11, t, { a: 'middle', w: nm.bold ? 750 : 600, f: nm.bold ? 'var(--ink)' : 'var(--muted)' }); }).join('');
    s += names_.map((nm, r) => (o.dots ? `<circle cx="4.5" cy="${top + r * rh + 12.5}" r="4.5" fill="${o.dots[r]}"/>` : '') + T(dx, top + r * rh + 17, nm.shown, { s: 13.5, w: nm.bold ? 750 : 600, f: 'var(--ink)' }) + grid[r].map((v, i) => {
      const x = x0 + i * cw, y = top + r * rh;
      if (v == null) return `<rect x="${x}" y="${y}" width="${cw - 2}" height="${rh - 2}" rx="5" fill="var(--raised)" opacity=".5"/>`;
      return `<rect x="${x}" y="${y}" width="${cw - 2}" height="${rh - 2}" rx="5" fill="var(--q${tone(v)})"/>` + T(x + (cw - 2) / 2, y + 16.5, v, { a: 'middle', s: 12, w: 700, f: `var(--q${tone(v)}t)` });
    }).join('')).join('');
    return svg(top + n * rh, s);
  }

  // Won, drawn or lost, gameweek by gameweek: one row per opponent, one cell per week, the margin
  // written in it while there is room, and the record at the end.
  // rows: [{ name, bold, weeks: [{ gw, by }], tip }]; labels: every gameweek across.
  function results(rows, labels) {
    const x0 = names(rows, 62, { most: 84 }), room = 50, n = Math.max(labels.length, 10), cw = (W - x0 - room) / n, rh = 23, at = {};
    labels.forEach((g, i) => { at[g] = i; });
    const k = v => v > 0 ? 1 : v < 0 ? 5 : 3;
    let s = rows.map((r, j) => T(0, j * rh + 15, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' }) + r.weeks.map(w => at[w.gw] == null ? '' : `<rect x="${(x0 + at[w.gw] * cw).toFixed(1)}" y="${j * rh}" width="${(cw - 2).toFixed(1)}" height="${rh - 3}" rx="4" fill="var(--f${k(w.by)})"/>`
      + (cw >= 22 ? T(x0 + at[w.gw] * cw + (cw - 2) / 2, j * rh + 14, Math.abs(w.by), { a: "middle", s: 10, w: 700, f: `var(--f${k(w.by)}t)` }) : '')).join('')
      + T(W, j * rh + 15, r.tip, { a: 'end', s: 12.5, w: 700, f: 'var(--ink)' })).join('');
    s += gwTicks(labels).map(i => T(x0 + (i + .5) * cw - 1, rows.length * rh + 11, labels[i], { a: 'middle' })).join('');
    const p = labels.map((g, i) => ({ x: r1(x0 + (i + .5) * cw - 1), t: gwWord(g), r: rows.map(r => { const w = r.weeks.find(x => x.gw === g); return w ? [r.name, w.by > 0 ? 'Won by ' + w.by : w.by < 0 ? 'Lost by ' + -w.by : 'Level', `var(--f${k(w.by)})`, null] : null; }).filter(Boolean) })).filter(q => q.r.length);
    return svg(rows.length * rh + 15, s, { p });
  }

  // One bar a row, in parts that mean the same thing in every row (a key names them).
  // rows: [{ name, bold, parts: [numbers], tip }]; colors: one for each part.
  function split(rows, colors, o = {}) {
    const x0 = names(rows, 62, o), rh = 26, max = Math.max(...rows.map(r => r.parts.reduce((a, v) => a + Math.max(v, 0), 0)), 1), sc = (W - x0 - (o.room || 34)) / max;
    return svg(rows.length * rh, rows.map((r, i) => {
      const y = i * rh + rh / 2;
      let x = x0, s = T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' });
      r.parts.forEach((v, k) => { if (v > 0) { const w = v * sc; s += `<rect x="${x.toFixed(1)}" y="${y - 6}" width="${Math.max(w - 2, 1).toFixed(1)}" height="12" rx="2.5" fill="${colors[k]}"/>`; x += w; } });
      return s + T(Math.max(x, x0 + 1) + 6, y + 4.5, r.tip, { s: 13, w: 700, f: 'var(--ink)' });
    }).join(''));
  }

  // A thin strip of bars, one a match: how far each went, in its own colour, with an optional
  // dashed mark at the line to reach. cells: [{ v (0 to 1), color, label, tip }]; o: { h, line (0 to 1), ticks }
  function strip(cells, o = {}) {
    const H = o.h || 58, base = H - 14, top = 4, n = Math.max(cells.length, 10), band = W / n, bw = Math.max(3, Math.min(14, band - 3)), sy = v => base - Math.max(0, Math.min(1, v)) * (base - top);
    let s = cells.map((c, i) => { const x = i * band + (band - bw) / 2; return c.v > 0 ? `<path d="${topRound(x, sy(c.v), bw, base - sy(c.v), 3)}" fill="${c.color}"/>` : `<rect x="${x}" y="${base - 3}" width="${bw}" height="3" rx="1.5" fill="var(--grid)"/>`; }).join('');
    if (o.line != null) s += `<line x1="0" x2="${W}" y1="${sy(o.line)}" y2="${sy(o.line)}" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="4 4" opacity=".8"/>`;
    const labels = cells.map(c => c.label);
    s += (o.ticks || gwTicks(labels.map((l, i) => typeof l === 'number' ? l : i + 1))).map(i => T((i + .5) * band, H - 2, labels[i], { a: 'middle', s: 10 })).join('');
    return svg(H, s, { p: cells.map((c, i) => ({ x: r1((i + .5) * band), t: gwWord(c.label), r: [['', c.tip, c.color, null]] })) });
  }

  // ---- More shapes, so the League screens don't all look alike --------------------------------

  // Lollipops: a thin stem from a base value to a dot, one row each, the value beside the dot.
  // Stems above the base go right, below go left (from the group's average, say), with dashed
  // reference lines named at the top. rows: [{ name, value, color, bold, tip }]
  // o: { base (where stems start, 0 by default), refs: [[name, value, dashed]], room }
  function lolly(rows, o = {}) {
    const x0 = names(rows, 62, o), rh = 26, top = o.refs && o.refs.length ? 18 : 2, base = o.base || 0;
    const vals = [...rows.map(r => r.value), base, ...(o.refs || []).map(r => r[1])], lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * .06 || 1, a = Math.min(lo - pad, base), b = hi + pad, x1 = W - (o.room || 30), sx = v => x0 + 6 + (v - a) / Math.max(b - a, 1) * (x1 - x0 - 6), H = top + rows.length * rh;
    let s = (o.refs || []).map(([n, v, dash], k) => `<line x1="${sx(v)}" x2="${sx(v)}" y1="${top - 4}" y2="${H}" stroke="var(--muted)" stroke-width="1.2" ${dash ? 'stroke-dasharray="4 3"' : ''} opacity=".75"/>` + T(sx(v), 10 + (k % 2 ? 0 : 0), `${n} ${r1(v)}`, { a: k === 0 && o.refs.length > 1 && v < o.refs[1][1] ? 'end' : k === 1 && v < o.refs[0][1] ? 'end' : 'start', s: 10.5 })).join('');
    s += rows.map((r, i) => {
      const y = top + i * rh + rh / 2, x = sx(r.value), b0 = sx(base), right = x >= b0;
      return T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' })
        + `<line x1="${b0}" x2="${x}" y1="${y}" y2="${y}" stroke="${r.color}" stroke-width="${r.bold ? 3 : 2.2}" stroke-linecap="round" opacity=".55"/>`
        + `<circle cx="${x}" cy="${y}" r="${r.bold ? 6.5 : 5.5}" fill="${r.color}" stroke="var(--card)" stroke-width="2"/>`
        + T(right ? x + 10 : x - 10, y + 4.5, r.tip != null ? r.tip : r.value, { s: 12.5, w: 750, f: 'var(--ink)', a: right ? 'start' : 'end' , halo: true });
    }).join('');
    return svg(H + 4, s, { p: [] });
  }

  // A bump chart: each one's place week by week as a line, first at the top, names at the right
  // where they finish. names: [{ name, color, bold }]; grid[r]: places by week (null when unknown).
  function bump(names_, grid, labels) {
    const n = names_.length, rh = 22, x0 = 18, x1 = W - 74, H = n * rh + 22, cols = Math.max(labels.length, 2);
    const sx = i => x0 + i / (cols - 1) * (x1 - x0), sy = p => 10 + (p - 1) * rh;
    // Each week a row each: people level on points (the same place) sit one under the other.
    const slot = grid.map(() => []);
    for (let i = 0; i < cols; i++) grid.map((g, r) => [g[i], r]).filter(([p]) => p != null).sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(([, r], k) => { slot[r][i] = k + 1; });
    let s = [...Array(n)].map((_, k) => T(x0 - 8, sy(k + 1) + 4, k + 1, { a: 'end', s: 10.5 })).join('');
    const order = names_.map((nm, r) => r).sort((a, b) => (names_[a].bold ? 1 : 0) - (names_[b].bold ? 1 : 0));
    for (const r of order) {
      const nm = names_[r], pts = grid[r].map((p, i) => p == null ? null : [sx(i), sy(slot[r][i])]).filter(Boolean);
      if (!pts.length) continue;
      const d = pts.map((q, i) => i ? `C${((pts[i - 1][0] + q[0]) / 2).toFixed(1)} ${pts[i - 1][1].toFixed(1)} ${((pts[i - 1][0] + q[0]) / 2).toFixed(1)} ${q[1].toFixed(1)} ${q[0].toFixed(1)} ${q[1].toFixed(1)}` : `M${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('');
      const last = pts[pts.length - 1];
      s += `<path d="${d}" fill="none" stroke="${nm.color}" stroke-width="${nm.bold ? 3.4 : 2.2}" stroke-linecap="round" opacity="${nm.bold ? 1 : .8}"/><circle cx="${last[0]}" cy="${last[1]}" r="${nm.bold ? 5 : 4}" fill="${nm.color}" stroke="var(--card)" stroke-width="1.5"/>`
        + T(last[0] + 9, last[1] + 4.5, cut(nm.name, W - last[0] - 11, 12.5, nm.bold), { s: 12.5, w: nm.bold ? 780 : 620, f: 'var(--ink)' });
    }
    s += gwTicks(labels).map(i => T(sx(i), H - 5, labels[i], { a: 'middle' })).join('');
    const p = labels.map((l, i) => ({ x: r1(sx(i)), t: gwWord(l), r: names_.map((nm, r) => grid[r][i] == null ? null : [nm.name, th(grid[r][i]), nm.color, r1(sy(slot[r][i])), slot[r][i]]).filter(Boolean).sort((a, b) => a[4] - b[4]).map(x => x.slice(0, 4)) })).filter(q => q.r.length);
    return svg(H, s, { p });
  }

  // A slope chart: where each one stood before and after, joined by a line.
  // rows: [{ name, color, bold, a (place before), b (place after), tip (shown after the name on the right) }]
  function slope(rows) {
    const n = rows.length, rh = 24, H = n * rh + 8, xa = 104, xb = W - 104, sy = p => 12 + (p - 1) * rh;
    // A row each side, so people level on points (the same place) sit one under the other.
    const slots = k => { const at = new Map(); rows.map((r, i) => [r, i]).sort((x, y) => x[0][k] - y[0][k] || x[1] - y[1]).forEach(([r], i) => at.set(r, i + 1)); return at; };
    const A = slots('a'), B = slots('b');
    let s = T(xa, 0 + 8, '', {});
    for (const r of rows.slice().sort((x, y) => (x.bold ? 1 : 0) - (y.bold ? 1 : 0))) {
      const ya = sy(A.get(r)), yb = sy(B.get(r)), up = r.b < r.a, down = r.b > r.a;
      s += `<path d="M${xa} ${ya}C${(xa + xb) / 2} ${ya} ${(xa + xb) / 2} ${yb} ${xb} ${yb}" fill="none" stroke="${r.color}" stroke-width="${r.bold ? 3.2 : 2}" opacity="${up || down || r.bold ? 1 : .45}"/>`
        + `<circle cx="${xa}" cy="${ya}" r="4" fill="${r.color}"/><circle cx="${xb}" cy="${yb}" r="${r.bold ? 5.5 : 4.5}" fill="${r.color}" stroke="var(--card)" stroke-width="1.5"/>`
        + T(xa - 10, ya + 4.5, `${r.a}  ${cut(r.name, xa - 12 - wide(r.a + '  ', 12.5), 12.5, r.bold)}`, { a: 'end', s: 12.5, w: r.bold ? 760 : 600, f: 'var(--muted)' })
        + T(xb + 10, yb + 4.5, `${r.b}  ${cut(r.name, W - xb - 12 - wide(r.b + '  ', 12.5), 12.5, r.bold)}`, { s: 12.5, w: r.bold ? 780 : 650, f: up ? 'var(--accent)' : down ? 'var(--down)' : 'var(--ink)' });
    }
    return svg(H, s);
  }

  // A ring cut into shares, the biggest first, with a word in the middle.
  // parts: [{ value, color }]; o: { big, small }
  function donut(parts, o = {}) {
    const tot = parts.reduce((a, x) => a + x.value, 0) || 1, R = 44, w = 13, C = 2 * Math.PI * R;
    let at = 0;
    const segs = parts.map(x => { const len = x.value / tot * C, gap = parts.length > 1 ? 2.5 : 0, d = `<circle cx="56" cy="56" r="${R}" fill="none" stroke="${x.color}" stroke-width="${w}" stroke-dasharray="${Math.max(len - gap, .5)} ${C}" stroke-dashoffset="${-at}" transform="rotate(-90 56 56)"/>`; at += len; return d; }).join('');
    return `<svg class="donut" viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="${R}" fill="none" stroke="var(--raised)" stroke-width="${w}"/>${segs}<text x="56" y="${o.small ? 58 : 63}" text-anchor="middle" font-size="22" font-weight="780" fill="var(--ink)">${esc(o.big || '')}</text>${o.small ? `<text x="56" y="76" text-anchor="middle" font-size="11" font-weight="600" fill="var(--muted)">${esc(o.small)}</text>` : ''}</svg>`;
  }

  // A small line of recent scores for a card: the line, a faint area, the last point marked.
  function mini(vals, color, o = {}) {
    const w = o.w || 120, hgt = o.h || 34, ok = vals.filter(v => v != null);
    if (ok.length < 2) return '';
    const refs = (o.ref || []).filter(v => v != null);
    const lo = Math.min(...ok, ...refs, o.lo ?? Infinity), hi = Math.max(...ok, ...refs, o.hi ?? -Infinity), sx = i => 3 + i / (vals.length - 1) * (w - 6), sy = v => 3 + (hi - v) / Math.max(hi - lo, 1) * (hgt - 6);
    const p = vals.map((v, i) => v == null ? null : [sx(i), sy(v)]).filter(Boolean), d = 'M' + p.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L'), g = 'mn' + (grad++), last = p[p.length - 1];
    // o.ref: a value for each point (the group's average that week), drawn as a dashed line.
    const rp = (o.ref || []).map((v, i) => v == null ? null : [sx(i), sy(v)]).filter(Boolean);
    const ref = rp.length > 1 ? `<path d="M${rp.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L')}" fill="none" stroke="var(--muted)" stroke-width="1.3" stroke-dasharray="3 3" opacity=".75" vector-effect="non-scaling-stroke"/>` : '';
    const avg = o.avg != null ? `<line x1="0" x2="${w}" y1="${sy(o.avg)}" y2="${sy(o.avg)}" stroke="var(--muted)" stroke-dasharray="3 3" opacity=".6"/>` : '';
    return `<svg class="mini" viewBox="0 0 ${w} ${hgt}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".3"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${avg}${ref}<path d="${d}L${last[0]} ${hgt}L${p[0][0]} ${hgt}Z" fill="url(#${g})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // Lines with a shaded band behind them, from each week's lowest to its highest (the group's range).
  // band: { lo: [], hi: [], color }; series and o as lines().
  function banded(series, band, o) {
    const out = lines(series, o), H = o.h || 130, x0 = o.x0 || 30, x1 = W - (o.gut || 56), y0 = 8, y1 = H - 20, n = Math.max(...series.map(l => l.values.length), 2);
    const sx = i => x0 + i / (n - 1) * (x1 - x0), sy = v => y0 + (v - o.top) / (o.bot - o.top) * (y1 - y0);
    const idx = band.lo.map((v, i) => v == null || band.hi[i] == null ? -1 : i).filter(i => i >= 0);
    if (idx.length < 2) return out;
    const d = 'M' + idx.map(i => `${sx(i).toFixed(1)} ${sy(band.hi[i]).toFixed(1)}`).join('L') + 'L' + idx.slice().reverse().map(i => `${sx(i).toFixed(1)} ${sy(band.lo[i]).toFixed(1)}`).join('L') + 'Z';
    return out.replace(/(<svg[^>]*>)/, `$1<path d="${d}" fill="${band.color}" opacity=".16"/>`);
  }

  // A player's last few scores as tiny bars, the latest solid.
  function spark(vals) {
    const m = Math.max(...vals, 10);
    return `<svg width="52" height="24" viewBox="0 0 52 24">${vals.map((x, i) => { const h = Math.max(2, Math.max(x, 0) / m * 22); return `<path d="${topRound(i * 9, 24 - h, 6, h, 2)}" fill="var(--m1)" opacity="${i === vals.length - 1 ? 1 : .5}"/>`; }).join('')}</svg>`;
  }

  // ---- Press and hold ----------------------------------------------------------------
  // On a phone: hold a finger on a chart for a moment, then slide along it; a line follows the finger
  // and a box above it reads out the values there. Lift to put it away. With a mouse it follows the pointer.
  // A finger that moves before the hold is a scroll, and is left to scroll.
  if (typeof document !== 'undefined' && document.addEventListener) {
    let on = null, wait = 0, from = null;
    const data = ch => ch._scrub || (ch._scrub = JSON.parse(ch.dataset.scrub));
    const hide = ch => { if (!ch) return; ch.classList.remove('held'); const o = ch.querySelector('.scrub'); if (o) o.remove(); };
    const show = (ch, cx) => {
      const d = data(ch), box = ch.getBoundingClientRect(), u = (cx - box.left) / box.width * d.w;
      let q = d.p[0];
      for (const x of d.p) if (Math.abs(x.x - u) < Math.abs(q.x - u)) q = x;
      if (ch._at === q && ch.querySelector('.scrub')) return;
      ch._at = q;
      let o = ch.querySelector('.scrub');
      if (!o) { o = document.createElement('div'); o.className = 'scrub'; ch.appendChild(o); }
      const left = q.x / d.w * 100;
      o.innerHTML = `<i class="sg" style="left:${left}%"></i>` + q.r.filter(r => r[3] != null).map(r => `<i class="sd" style="left:${left}%;top:${r[3] / d.h * 100}%;background:${r[2]}"></i>`).join('')
        + `<div class="tip"><b>${esc(q.t)}</b>${q.r.slice(0, 8).map(r => `<div>${r[0] ? `<i style="background:${r[2]}"></i><span>${esc(r[0])}</span>` : ''}<em>${esc(r[1])}</em></div>`).join('')}</div>`;
      const tip = o.querySelector('.tip'), w = tip.offsetWidth, px = q.x / d.w * box.width;
      tip.style.left = Math.max(0, Math.min(box.width - w, px - w / 2)) + 'px';
      ch.classList.add('held');
    };
    const chartAt = t => t && t.closest && t.closest('.chart[data-scrub]');
    document.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      const ch = chartAt(e.target);
      if (!ch) return;
      clearTimeout(wait); from = { x: e.clientX, y: e.clientY, ch };
      wait = setTimeout(() => { if (!from) return; on = from.ch; show(on, from.x); if (window.App && App.buzz) App.buzz('tick'); else if (navigator.vibrate) try { navigator.vibrate(6); } catch { /* none */ } }, 260);
    }, { passive: true });
    document.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse') {
        const ch = chartAt(e.target);
        if (on && on !== ch) hide(on);
        on = ch || null;
        if (ch) show(ch, e.clientX);
        return;
      }
      if (on) { show(on, e.clientX); return; }
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 9) { clearTimeout(wait); from = null; }
    }, { passive: true });
    const end = () => { clearTimeout(wait); from = null; if (on) { hide(on); on = null; } };
    document.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') end(); });
    document.addEventListener('pointercancel', end);
    document.addEventListener('scroll', () => { if (from && !on) { clearTimeout(wait); from = null; } }, { passive: true, capture: true });
    // While held, the finger slides the line instead of scrolling the page.
    document.addEventListener('touchmove', e => { if (on && e.cancelable) e.preventDefault(); }, { passive: false });
    document.addEventListener('contextmenu', e => { if (chartAt(e.target)) e.preventDefault(); });
  }

  // Where each row's week can still end: the spread of simulated finishes as a ridge on one shared
  // scale of points, a tick at the average and a ring at the score now.
  // rows: [{ name, color, bold, dist: { from, p: [share a point] }, now, mean, sub (small line under the name) }]
  function ridge(rows, o = {}) {
    const x0 = names(rows, 62, o), x1 = W - 40, rh = 46, hh = 34;
    const lo = Math.min(...rows.map(r => Math.min(r.dist.from, r.now))), hi = Math.max(...rows.map(r => Math.max(r.dist.from + r.dist.p.length - 1, r.now)), lo + 10);
    const step = [5, 10, 20, 25, 50].find(st => (hi - lo) / st <= 5) || 100, a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    const sx = v => x0 + (v - a) / Math.max(b - a, 1) * (x1 - x0), H = rows.length * rh + 6;
    let s = '';
    for (let v = a; v <= b; v += step) s += `<line x1="${sx(v)}" x2="${sx(v)}" y1="0" y2="${H}" stroke="var(--grid)"/>` + T(sx(v), H + 14, v, { a: 'middle' });
    s += rows.map((r, i) => {
      const base = (i + 1) * rh, p = r.dist.p, sm = p.map((_, k) => { let t = 0, wsum = 0; for (let d = -3; d <= 3; d++) { const q = p[k + d]; if (q == null) continue; const wt = 4 - Math.abs(d); t += q * wt; wsum += wt; } return t / wsum; });
      const top = Math.max(...sm, 1e-9), pt = k => `${r1(sx(r.dist.from + k))} ${r1(base - sm[k] / top * hh)}`;
      const line = sm.map((_, k) => (k ? 'L' : 'M') + pt(k)).join('');
      const area = `M${r1(sx(r.dist.from))} ${base}L` + sm.map((_, k) => pt(k)).join('L') + `L${r1(sx(r.dist.from + sm.length - 1))} ${base}z`;
      const mx = sx(r.mean), my = base - (sm[Math.round(r.mean) - r.dist.from] || 0) / top * hh;
      return `<line x1="${x0}" x2="${x1}" y1="${base}" y2="${base}" stroke="var(--grid)"/>`
        + `<path d="${area}" fill="${r.color}" opacity=".32"/><path d="${line}" fill="none" stroke="${r.color}" stroke-width="1.6" stroke-linejoin="round"/>`
        + `<line x1="${r1(mx)}" x2="${r1(mx)}" y1="${base}" y2="${r1(my)}" stroke="var(--ink)" stroke-width="2" stroke-linecap="round"/>`
        + `<circle cx="${r1(sx(r.now))}" cy="${base}" r="4.5" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>`
        + T(0, base - 16, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' }) + (r.sub ? T(0, base - 2, r.sub, { s: 11 }) : '')
        + T(W, base - 8, Math.round(r.mean), { s: 13.5, w: 750, f: 'var(--ink)', a: 'end' });
    }).join('');
    return svg(H + 18, s);
  }

  // Where each week ends, a row each: the points banked (a ring), what's still to come as a solid
  // bar in the manager's colour up to the average, and the likely range around it as a soft band
  // (8 runs in 10 land in it). A week that's over is one filled dot. rows: [{ name, color, bold, now, mean, dist, sub }]
  function reach(rows, o = {}) {
    const q = (d, k) => { let t = 0; for (let i = 0; i < d.p.length; i++) { t += d.p[i]; if (t >= k) return d.from + i; } return d.from + d.p.length - 1; };
    const R = rows.map(r => { const lo = Math.max(r.now, q(r.dist, .1)), hi = Math.max(lo, q(r.dist, .9)); return { ...r, lo, hi, done: hi - r.now < 1 && Math.abs(r.mean - r.now) < .5 }; });
    const x0 = names(R, 62, o), x1 = W - 40, rh = 40;
    const lo = Math.min(...R.map(r => r.now)), hi = Math.max(...R.map(r => Math.max(r.hi, r.mean)), lo + 10);
    const step = [5, 10, 20, 25, 50].find(st => (hi - lo) / st <= 5) || 100, a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    const sx = v => x0 + (v - a) / Math.max(b - a, 1) * (x1 - x0), H = R.length * rh;
    let s = '';
    for (let v = a; v <= b; v += step) s += `<line x1="${sx(v)}" x2="${sx(v)}" y1="0" y2="${H}" stroke="var(--grid)"/>` + T(sx(v), H + 14, v, { a: 'middle' });
    s += R.map((r, i) => {
      const y = i * rh + rh / 2, n = r1(sx(r.now)), m = r1(sx(r.mean));
      const shape = r.done
        ? `<circle cx="${n}" cy="${y}" r="6.5" fill="${r.color}" stroke="var(--ink)" stroke-width="2"/>`
        : `<rect x="${r1(sx(r.lo) - 6)}" y="${y - 7}" width="${r1(Math.max(sx(r.hi) - sx(r.lo), 0) + 12)}" height="14" rx="7" fill="${r.color}" opacity=".3"/>`
          + `<line x1="${n}" x2="${m}" y1="${y}" y2="${y}" stroke="${r.color}" stroke-width="6" stroke-linecap="round"/>`
          + `<line x1="${m}" x2="${m}" y1="${y - 9}" y2="${y + 9}" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/>`
          + `<circle cx="${n}" cy="${y}" r="5" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>`;
      return T(0, y - 2, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' }) + T(0, y + 12, r.done ? 'Final' : r.sub || '', { s: 11 })
        + shape + T(W, y + 4.5, Math.round(r.mean), { s: 13.5, w: 750, f: 'var(--ink)', a: 'end' });
    }).join('');
    return svg(H + 18, s);
  }

  // What was expected against what came, a row each: a ring at what was expected, a dot at what
  // came, joined in green when it came to more and red when less, the difference at the end.
  // rows: [{ name, bold, from, to }]
  function dumbbell(rows, o = {}) {
    const x0 = names(rows, 62, o), x1 = W - 44, rh = 28, vals = rows.flatMap(r => [r.from, r.to]), lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
    const step = [5, 10, 20, 25, 50].find(st => (hi - lo) / st <= 5) || 100, a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    const sx = v => x0 + (v - a) / Math.max(b - a, 1) * (x1 - x0), H = rows.length * rh;
    let s = '';
    for (let v = a; v <= b; v += step) s += `<line x1="${sx(v)}" x2="${sx(v)}" y1="0" y2="${H}" stroke="var(--grid)"/>` + T(sx(v), H + 14, v, { a: 'middle' });
    s += rows.map((r, i) => {
      const y = i * rh + rh / 2, d = r1(r.to - r.from), c = d >= 0 ? 'var(--accent)' : 'var(--down)';
      return T(0, y + 4.5, r.shown, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' })
        + `<line x1="${r1(sx(r.from))}" x2="${r1(sx(r.to))}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`
        + `<circle cx="${r1(sx(r.from))}" cy="${y}" r="5" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>`
        + `<circle cx="${r1(sx(r.to))}" cy="${y}" r="5.5" fill="var(--ink)"/>`
        + T(W, y + 4.5, (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(1), { s: 13, w: 750, f: c, a: 'end' });
    }).join('');
    return svg(H + 18, s);
  }

  // The name column a set of rows needs, so two charts can line up.
  const room = (rows, o = {}) => names(rows.map(r => ({ ...r })), 62, o);
  root.Charts = { room, ridge, reach, dumbbell, columns, lines, bars, heat, ranges, diverge, chances, pairs, stack, matrix, results, split, strip, spark, lolly, bump, slope, donut, mini, banded, esc };
})(typeof self !== 'undefined' ? self : this);
