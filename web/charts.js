// Charts, drawn as plain SVG text. Each one is 329 units wide and stretches to
// its tile. Colours come from the page's variables, so both themes work.
// Rules kept throughout: thin marks, a rounded end where the data ends, values
// at the tip, names beside the mark (never colour alone), quiet grid lines.
(function (root) {
  'use strict';
  const W = 329;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 11}" font-weight="${o.w || 600}" fill="${o.f || 'var(--muted)'}" text-anchor="${o.a || 'start'}">${esc(s)}</text>`;
  const topRound = (x, y, w, h, r = 4) => { r = Math.min(r, w / 2, Math.max(h, 0)); return `M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r}-${r}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}z`; };
  const endRound = (x, y, w, h, r = 4) => w < r ? `M${x} ${y}h${Math.max(w, 1)}v${h}H${x}z` : `M${x} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}H${x}z`;
  const svg = (h, body) => `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img">${body}</svg></div>`;
  // Axis ticks under a run of gameweeks: the first, every fifth, and the last.
  const gwTicks = labels => { const n = labels.length; return labels.map((l, i) => (i === 0 || i === n - 1 || (l % 5 === 0 && n - 1 - i > 1 && i > 1)) ? i : -1).filter(i => i >= 0); };
  const nice = max => { for (const step of [1, 2, 4, 5, 10, 20, 25, 30, 40, 50, 100, 200, 250, 500]) if (step * 3 >= max) return [0, step, step * 2, step * 3]; return [0, max]; };

  // Upright bars, one per gameweek. o: { labels, color, hi (index drawn solid), label (show the value on it), ref: [name, value], h }
  function columns(vals, o = {}) {
    const H = o.h || 124, gl = 24, pr = o.ref ? 46 : 0, pw = W - pr, n = Math.max(vals.length, 1), band = (pw - gl) / Math.max(n, 8), bw = Math.min(11, band - 3);
    const ticks = nice(Math.max(...vals, o.ref ? o.ref[1] : 0, 1)), max = ticks[ticks.length - 1], y0 = H - 20, sy = v => y0 - v / max * (y0 - 12);
    const labels = o.labels || vals.map((_, i) => i + 1);
    let s = ticks.map(v => `<line x1="${gl}" x2="${pw}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--grid)"/>` + T(gl - 7, sy(v) + 4, v, { a: 'end' })).join('');
    s += vals.map((v, i) => { const x = gl + i * band + (band - bw) / 2, hi = o.hi === i, top = sy(Math.max(v, 0)); return `<path d="${topRound(x, top, bw, y0 - top)}" fill="${o.color || 'var(--m1)'}" opacity="${o.hi == null || hi ? 1 : .5}"/>${hi && o.label ? T(x + bw / 2, top - 5, v, { a: 'middle', w: 750, f: 'var(--ink)', s: 12 }) : ''}`; }).join('');
    s += gwTicks(labels).map(i => T(gl + (i + .5) * band, H - 4, labels[i], { a: 'middle' })).join('');
    if (o.ref) s += `<line x1="${gl}" x2="${pw}" y1="${sy(o.ref[1])}" y2="${sy(o.ref[1])}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/>` + T(pw + 6, sy(o.ref[1]) - 1, o.ref[0]) + T(pw + 6, sy(o.ref[1]) + 11, o.ref[1], { w: 750, f: 'var(--ink)' });
    return svg(H, s);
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
      s += `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="${l.width || 2}" stroke-linejoin="round" stroke-linecap="round" ${l.dash ? 'stroke-dasharray="5 4"' : ''}/><circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="${l.color}" stroke="var(--card)" stroke-width="2"/>`;
      ends.push({ x: last[0] + 9, y: last[1] + 4, l });
    }
    // Names at the line ends, nudged apart so none sit on top of each other.
    ends.sort((a, b) => a.y - b.y);
    for (let k = 0; k < 6; k++) for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) { const m = (ends[i].y + ends[i - 1].y) / 2; ends[i - 1].y = m - 6.5; ends[i].y = m + 6.5; }
    s += ends.map(e => T(e.x, e.y, e.l.name, { s: 12, w: e.l.bold ? 750 : 600, f: 'var(--ink)' })).join('');
    return svg(H, s);
  }

  // Sideways bars, one row each. rows: [{ name, value, color, bold, label (text instead of a bar), cut (red part at the end), tail }]
  function bars(rows, o = {}) {
    const x0 = o.x0 || 62, rh = o.rh || 26, max = Math.max(...rows.map(r => r.value || 0), 1), sc = (W - x0 - (o.room || 34)) / max;
    return svg(rows.length * rh, rows.map((r, i) => {
      const y = i * rh + rh / 2, w = r.value * sc;
      let s = T(0, y + 4.5, r.name, { s: 13.5, w: r.bold ? 750 : 600, f: 'var(--ink)' });
      if (r.label) return s + `<rect x="${x0}" y="${y - 6}" width="3" height="12" rx="1.5" fill="${r.color}"/>` + T(x0 + 10, y + 4.5, r.label, { s: 13, w: 650 });
      if (r.cut) { const cw = r.cut * sc; s += `<path d="M${x0} ${y - 6}h${Math.max(w - cw - 2, 1)}v12H${x0}z" fill="${r.color}"/><path d="${endRound(x0 + w - cw, y - 6, cw, 12)}" fill="var(--down)"/>`; }
      else s += `<path d="${endRound(x0, y - 6, w, 12)}" fill="${r.color}"/>`;
      s += T(x0 + w + 7, y + 4.5, r.tip != null ? r.tip : r.value, { s: 13, w: 700, f: 'var(--ink)' });
      if (r.tail) s += T(x0 + w + 7 + String(r.tip != null ? r.tip : r.value).length * 8 + 6, y + 4.5, r.tail, { s: 12, w: 650, f: 'var(--down)' });
      return s;
    }).join(''));
  }

  // League position by gameweek: one row per manager, one cell per week, the place written in it.
  function heat(names, grid, labels) {
    const x0 = 62, n = Math.max(...grid.map(r => r.length), 1), cw = (W - x0) / Math.max(n, 10), rh = 21, shades = 6;
    const tone = (p, of) => Math.min(shades, Math.max(1, Math.round(1 + (p - 1) * (shades - 1) / Math.max(of - 1, 1))));
    let s = names.map((nm, r) => T(0, r * rh + 14, nm.name, { s: 13.5, w: nm.bold ? 750 : 600, f: 'var(--ink)' }) + grid[r].map((p, i) => p == null ? '' : `<rect x="${x0 + i * cw}" y="${r * rh}" width="${cw - 2}" height="${rh - 2}" rx="4" fill="var(--q${tone(p, names.length)})"/>` + T(x0 + i * cw + (cw - 2) / 2, r * rh + 13.5, p, { a: 'middle', s: cw < 15 ? 9 : 10.5, w: 700, f: `var(--q${tone(p, names.length)}t)` })).join('')).join('');
    s += gwTicks(labels).map(i => T(x0 + (i + .5) * cw - 1, names.length * rh + 12, labels[i], { a: 'middle' })).join('');
    return svg(names.length * rh + 16, s);
  }

  // A player's last few scores as tiny bars, the latest solid.
  function spark(vals) {
    const m = Math.max(...vals, 10);
    return `<svg width="52" height="24" viewBox="0 0 52 24">${vals.map((x, i) => { const h = Math.max(2, Math.max(x, 0) / m * 22); return `<path d="${topRound(i * 9, 24 - h, 6, h, 2)}" fill="var(--m1)" opacity="${i === vals.length - 1 ? 1 : .5}"/>`; }).join('')}</svg>`;
  }

  root.Charts = { columns, lines, bars, heat, spark, esc };
})(typeof self !== 'undefined' ? self : this);
