// Shirts for the pitch. These are Sidekick's own drawings: a club's colours and
// pattern only, with no badge, sponsor or maker's mark. Keyed by the short team
// name FPL uses; a team not listed here gets a plain grey shirt.
(function (root) {
  'use strict';
  const K = '#161616', W = '#FAFAFA';
  // b body, st stripes, s sleeves, c collar, k cuffs
  const KIT = {
    ARS: { b: '#DB1F2A', s: W, c: W, k: '#DB1F2A' }, AVL: { b: '#6B1D3A', s: '#94C6EA', c: '#94C6EA', k: '#6B1D3A' },
    BOU: { b: '#C8102E', st: K, s: K, c: K, k: '#C8102E' }, BRE: { b: '#D5202C', st: W, s: '#D5202C', c: K, k: K },
    BHA: { b: '#0E5FB8', st: W, s: '#0E5FB8', c: W, k: W }, BUR: { b: '#6C1D45', s: '#99D6EA', c: '#99D6EA', k: '#6C1D45' },
    CHE: { b: '#1848B0', s: '#1848B0', c: W, k: W }, COV: { b: '#7DBFEA', s: '#7DBFEA', c: W, k: '#1B3A6B' },
    CRY: { b: '#1B458F', st: '#C4122E', s: '#1B458F', c: '#C4122E', k: '#C4122E' }, EVE: { b: '#1F4BA5', s: '#1F4BA5', c: W, k: W },
    FUL: { b: W, s: W, c: K, k: K }, HUL: { b: '#F2A01E', st: K, s: '#F2A01E', c: K, k: K }, IPS: { b: '#2456C2', s: '#2456C2', c: W, k: W },
    LEE: { b: W, s: W, c: '#1D428A', k: '#F2C230' }, LEI: { b: '#1F4BA5', s: '#1F4BA5', c: '#F2C230', k: '#F2C230' }, LIV: { b: '#C8102E', s: '#C8102E', c: W, k: '#C8102E' },
    MCI: { b: '#8EC5EB', s: '#8EC5EB', c: '#1C2C5B', k: W }, MUN: { b: '#D4161B', s: '#D4161B', c: K, k: K },
    NEW: { b: W, st: K, s: K, c: K, k: K }, NFO: { b: '#D4161B', s: '#D4161B', c: W, k: W }, SHU: { b: '#D4161B', st: W, s: '#D4161B', c: K, k: K },
    SOU: { b: '#D4161B', st: W, s: '#D4161B', c: K, k: K }, SUN: { b: '#D4161B', st: W, s: '#D4161B', c: K, k: K },
    TOT: { b: W, s: W, c: '#14213D', k: '#14213D' }, WHU: { b: '#7A263A', s: '#1BB1E7', c: '#1BB1E7', k: '#7A263A' }, WOL: { b: '#F5A300', s: '#F5A300', c: K, k: K },
  };
  const PLAIN = { b: '#8A8F8E', s: '#8A8F8E', c: '#5E6362', k: '#5E6362' };
  const KEEPERS = [{ b: '#2DBE6C', s: '#2DBE6C', c: K, k: K }, { b: '#F28C28', s: '#F28C28', c: K, k: K }, { b: '#D7E23B', s: '#D7E23B', c: K, k: K }];
  const BODY = 'M17 3 7 7.5Q5 8.5 4.2 10.5L1 19Q.6 20.2 1.8 20.7L8.2 23Q9.3 23.4 9.8 22.3L12 17V39Q12 41 14 41H34Q36 41 36 39V17L38.2 22.3Q38.7 23.4 39.8 23L46.2 20.7Q47.4 20.2 47 19L43.8 10.5Q43 8.5 41 7.5L31 3Q24 9.5 17 3Z';
  let n = 0;
  // team: a club's short name, or a kit of its own colours { b, st, s, c, k }.
  function shirt(team, keeper) {
    const own = team && typeof team === 'object', code = own ? '' : String(team || '');
    const k = own ? Object.assign({}, PLAIN, team) : keeper ? KEEPERS[(code.charCodeAt(0) + code.charCodeAt(code.length - 1)) % KEEPERS.length] : (KIT[code] || PLAIN), id = 'kit' + (n++), bw = 24 / 7;
    return `<svg class="sh" viewBox="0 0 48 44" aria-hidden="true"><defs><clipPath id="${id}"><path d="${BODY}"/></clipPath>`
      + `<linearGradient id="${id}g" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".2"/><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></linearGradient>`
      + `<linearGradient id="${id}v" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".1"/></linearGradient></defs>`
      + `<g clip-path="url(#${id})"><rect width="48" height="44" fill="${k.b}"/>${k.st ? [1, 3, 5].map(i => `<rect x="${12 + i * bw}" y="0" width="${bw}" height="44" fill="${k.st}"/>`).join('') : ''}`
      + `<path d="M15.6 2 12 17V26H-2V0ZM32.4 2 36 17V26H50V0Z" fill="${k.s}"/><path d="M1.5 20.2 9 23M46.5 20.2 39 23" stroke="${k.k}" stroke-width="3.2" fill="none"/>`
      + `<rect x="12" y="17" width="24" height="24" fill="url(#${id}g)"/><rect width="48" height="44" fill="url(#${id}v)"/><path d="M12 17.5V40M36 17.5V40" stroke="#000" stroke-opacity=".1"/>`
      + `<path d="M17 3Q24 9.5 31 3" stroke="${k.c}" stroke-width="3.4" fill="none"/></g><path d="${BODY}" fill="none" stroke="var(--kitline)" style="stroke-width:var(--kitw, .9)" stroke-linejoin="round"/></svg>`;
  }
  const WHITE = new Set(['TOT', 'LEE', 'FUL']);   // white sides whose trim is too dark to read as their colour
  // A club's colour for a bar or a dot: the first of its kit's colours that isn't plain white or black.
  function tone(team) {
    const k = KIT[String(team || '')] || PLAIN;
    if (WHITE.has(String(team || ''))) return 'var(--kitwhite)';
    return [k.b, k.st, k.s, k.c, k.k].find(x => x && x !== W && x !== K) || (k.b === K ? '#3A3D40' : 'var(--kitwhite)');
  }
  // The kit a manager designed on FPL (the entry's "kit", a JSON string of colours), as a
  // shirt of Sidekick's own drawing: body, sleeves, and stripes when the design has them.
  function fpl(raw) {
    let x; try { x = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
    const hex = v => /^#[0-9a-f]{3,8}$/i.test(String(v || '')) ? v : null;
    if (!x || !hex(x.kit_shirt_base)) return null;
    const b = hex(x.kit_shirt_base), s = hex(x.kit_shirt_sleeves) || b, two = hex(x.kit_shirt_secondary);
    return { b, s, st: /stripe/i.test(x.kit_shirt_type || '') && two ? two : undefined, c: two || s, k: two || s };
  }
  // A club's kit colours for the phone's own drawing (the live score notification): "body,stripes,sleeves,collar,cuffs".
  function colours(team) {
    const k = KIT[String(team || '')] || PLAIN;
    return [k.b, k.st || '', k.s, k.c, k.k].join(',');
  }
  root.Kits = { shirt, tone, fpl, colours };
})(typeof self !== 'undefined' ? self : this);
