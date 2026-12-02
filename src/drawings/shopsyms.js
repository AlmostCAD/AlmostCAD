// (0.113.0 c115d) The shop drawing symbols on a sheet: Feature Control Frames, Datum Identifiers, Surface Texture,
// the Edge Symbol, Weld Symbols, Hole & Thread notes, Chamfer notes and a Hole Table's tags. Pure: no DOM, run in Node.
//
// They are kept with the sheet's dimensions (sheet.dims, kinds SYM_KINDS) so they pick, drag, delete and undo as a
// dimension does: { id, kind, view (or none: on the paper), off: [dx, dy] paper inches from the view's place (or the
// paper's corner), ta: the point the leader or arrow ends on (view inches, an anchor `{p, body, sig, at}` that follows the
// design when it was picked on an edge), dim: the dimension it hangs on (a frame or a datum), ...its own fields }.
//
// buildSheet (model.js) turns each into a drawn symbol: `symbolOut(dm, ctx)` -> { id, kind, prims, bbox, hits }. Prims are
// paper inches, y down: { t: 'l', p: [x1, y1, x2, y2] } | { t: 'p', pts: [[x, y]], closed, fill } | { t: 'c', c: [x, y], r,
// fill } | { t: 'a', c, r, a0, a1 } (radians, turning clockwise on the paper) | { t: 'tx', x, y, s, text, anchor }.
// `symbolSVG` and `symbolDXF` draw them, so the screen, the PDF and the DXF agree.
import DATA from './data/shopsymbols.json' with { type: 'json' };

export const SYM_KINDS = new Set(['fcf', 'datum', 'surface', 'edge', 'weld', 'holenote', 'chamfer']);
export const SYMBOLS = DATA;
export const isSym = (dm) => !!dm && SYM_KINDS.has(dm.kind);

const T = 0.125;          // the sheet's dimension text height
const CW = 0.55;          // glyph advance (render.js CHAR_W)
const ROW = 2 * T;        // a frame's row: twice the text height
const ARROW_L = 0.125, ARROW_HW = 0.04;
const tw = (s, size = T) => Array.from(String(s ?? '')).length * size * CW;
const fin = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const isPt = (p) => Array.isArray(p) && p.length >= 2 && fin(p[0], p[1]);
const CHARS = new Map(DATA.characteristics.map((c) => [c.id, c]));
const MODS = new Map(DATA.modifiers.map((m) => [m.id, m]));
const GLYPHS = DATA.glyphs || {};

// ------------------------------------------------------------------ primitive helpers
const line = (out, x1, y1, x2, y2, w) => { if (fin(x1, y1, x2, y2)) out.push({ t: 'l', p: [x1, y1, x2, y2], ...(w ? { w } : {}) }); };
const text = (out, x, y, str, s = T, anchor = 'start') => { if (str !== '' && str != null && fin(x, y)) out.push({ t: 'tx', x, y, s, text: String(str), anchor }); };
const rect = (out, x, y, w, h) => out.push({ t: 'p', pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true });

/** A filled arrowhead with its tip at `tip`, pointing along `dir` (tail -> tip). */
function arrow(out, tip, dir, len = ARROW_L, hw = ARROW_HW) {
  const L = Math.hypot(dir[0], dir[1]);
  if (!(L > 1e-12)) return;
  const u = [dir[0] / L, dir[1] / L], n = [-u[1], u[0]];
  const b = [tip[0] - u[0] * len, tip[1] - u[1] * len];
  out.push({ t: 'p', pts: [tip, [b[0] + n[0] * hw, b[1] + n[1] * hw], [b[0] - n[0] * hw, b[1] - n[1] * hw]], closed: true, fill: true });
}

/** A leader from `from` to `to` ending in an arrowhead (a dot when `dot`). */
function leader(out, from, to, { dot = false } = {}) {
  if (!isPt(from) || !isPt(to)) return;
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (len < 1e-6) return;
  line(out, from[0], from[1], to[0], to[1]);
  if (dot) out.push({ t: 'c', c: to, r: 0.025, fill: true });
  else arrow(out, to, [to[0] - from[0], to[1] - from[1]], Math.min(ARROW_L, len * 0.8), (ARROW_HW * Math.min(ARROW_L, len * 0.8)) / ARROW_L);
}

/** Glyph strokes (data file, a 1 x 1 box y down) drawn in a box at (x, y) top-left, `w` x `h`. */
function glyph(out, strokes, x, y, w, h) {
  const P = (gx, gy) => [x + gx * w, y + gy * h];
  for (const s of strokes || []) {
    if (s[0] === 'l') { const a = P(s[1], s[2]), b = P(s[3], s[4]); line(out, a[0], a[1], b[0], b[1]); }
    else if (s[0] === 'c') out.push({ t: 'c', c: P(s[1], s[2]), r: s[3] * Math.min(w, h), ...(s[4] ? { fill: true } : {}) });
    else if (s[0] === 'a') out.push({ t: 'a', c: P(s[1], s[2]), r: s[3] * Math.min(w, h), a0: (s[4] * Math.PI) / 180, a1: (s[5] * Math.PI) / 180 });
    else if (s[0] === 'p') {
      const pts = [];
      for (let i = 0; i + 1 < s[1].length; i += 2) pts.push(P(s[1][i], s[1][i + 1]));
      out.push({ t: 'p', pts, closed: !!s[2], ...(s[3] ? { fill: true } : {}) });
    }
  }
}

/** A letter in a circle (a modifier: M, L, F, P, T, S, U), its box `size` wide, from x on the baseline y. */
function circled(out, x, y, letter, size = T) {
  const r = 0.55 * size;
  out.push({ t: 'c', c: [x + r, y - 0.36 * size], r });
  text(out, x + r, y, letter, 0.75 * size, 'middle');
  return 2 * r;
}

/**
 * A line of words and marks laid from x on the baseline y: items are strings, { glyph: 'depth'|'cbore'|'csink'|'spotface' },
 * { mod: 'M' } (a circled modifier) or { box: 'ST' }. Returns its width.
 */
export function runWidth(items, size = T) {
  let w = 0;
  for (const it of items) {
    if (typeof it === 'string') w += tw(it, size);
    else if (it.glyph) w += (GLYPHS[it.glyph]?.w || 0.8) * size + (GLYPHS[it.glyph]?.text ? tw(GLYPHS[it.glyph].text, 0.7 * size) : 0) + 0.04;
    else if (it.mod) w += 1.1 * size + 0.04;
  }
  return w;
}
function run(out, items, x, y, size = T) {
  let cx = x;
  for (const it of items) {
    if (typeof it === 'string') { text(out, cx, y, it, size); cx += tw(it, size); continue; }
    if (it.glyph) {
      const g = GLYPHS[it.glyph];
      const gw = (g?.w || 0.8) * size;
      glyph(out, g?.strokes, cx + 0.02, y - 0.8 * size, gw, 0.8 * size);
      cx += gw + 0.04;
      if (g?.text) { text(out, cx, y, g.text, 0.7 * size); cx += tw(g.text, 0.7 * size); }
      continue;
    }
    if (it.mod) {
      const m = MODS.get(it.mod);
      if (m?.circled === false) { rect(out, cx + 0.02, y - size, tw(m.letter, 0.75 * size) + 0.04, 1.2 * size); text(out, cx + 0.04, y, m.letter, 0.75 * size); cx += tw(m.letter, 0.75 * size) + 0.08; continue; }
      cx += circled(out, cx + 0.02, y, m?.letter || it.mod, size) + 0.04;
    }
  }
  return cx - x;
}

// ------------------------------------------------------------------ feature control frame
/** The cells of one row of a frame: tolerance [ Ø, value, modifiers ], then each datum with its modifier. */
function fcfCells(row) {
  const tolItems = [];
  if (row.dia) tolItems.push('Ø');
  if (row.sphere) tolItems.unshift('S');
  tolItems.push(String(row.tol ?? ''));
  for (const m of row.mods || []) if (MODS.has(m)) tolItems.push({ mod: m });
  if (row.proj) tolItems.push(` ${row.proj}`);
  const cells = [{ items: tolItems }];
  for (const d of (row.datums || []).slice(0, 3)) {
    if (!d || !String(d.l || '').trim()) continue;
    const it = [String(d.l).trim().toUpperCase()];
    if (d.m && MODS.has(d.m)) it.push({ mod: d.m });
    cells.push({ items: it });
  }
  return cells;
}

/** A feature control frame's size: { w, h, rows: [[cell widths]] } (one row, or two when composite). */
export function fcfSize(dm) {
  const rows = [dm, ...(dm.composite ? [dm.composite] : [])].map((r) => fcfCells(r).map((c) => Math.max(ROW, runWidth(c.items) + 0.12)));
  const w = ROW + Math.max(...rows.map((r) => r.reduce((a, b) => a + b, 0)));
  return { w, h: ROW * rows.length, rows };
}

function fcfPrims(out, dm, x, y) {
  const rows = [dm, ...(dm.composite ? [dm.composite] : [])];
  const { w, h } = fcfSize(dm);
  // the characteristic's cell spans the rows of a composite frame
  rect(out, x, y, w, h);
  const ch = CHARS.get(dm.char) || CHARS.get('position');
  glyph(out, ch.strokes, x + ROW * 0.18, y + (h - ROW) / 2 + ROW * 0.18, ROW * 0.64, ROW * 0.64);
  line(out, x + ROW, y, x + ROW, y + h);
  rows.forEach((r, k) => {
    const ry = y + k * ROW;
    if (k) line(out, x + ROW, ry, x + w, ry);
    let cx = x + ROW;
    const cells = fcfCells(r);
    cells.forEach((c, i) => {
      const cw = Math.max(ROW, runWidth(c.items) + 0.12);
      run(out, c.items, cx + (cw - runWidth(c.items)) / 2, ry + ROW / 2 + 0.36 * T);
      cx += cw;
      if (i < cells.length - 1 || k === 0) line(out, cx, ry, cx, ry + ROW);
    });
  });
  return { w, h };
}

// ------------------------------------------------------------------ datum identifier
function datumPrims(out, dm, box, foot, footDir) {
  // the box (the letter), a line to the filled triangle standing on the feature
  const s = ROW;
  rect(out, box[0] - s / 2, box[1] - s / 2, s, s);
  text(out, box[0], box[1] + 0.36 * T, String(dm.letter || 'A').toUpperCase(), T, 'middle');
  if (!isPt(foot)) return;
  let u = footDir && Math.hypot(...footDir) > 1e-9 ? footDir : [box[0] - foot[0], box[1] - foot[1]];
  const L = Math.hypot(u[0], u[1]) || 1;
  u = [u[0] / L, u[1] / L];
  const n = [-u[1], u[0]];
  const th = 0.11, hw = 0.065;
  const apex = [foot[0] + u[0] * th, foot[1] + u[1] * th];
  out.push({ t: 'p', pts: [[foot[0] + n[0] * hw, foot[1] + n[1] * hw], apex, [foot[0] - n[0] * hw, foot[1] - n[1] * hw]], closed: true, fill: true });
  // to the nearest side of the box (none when the triangle is inside it)
  if (Math.abs(apex[0] - box[0]) < s / 2 && Math.abs(apex[1] - box[1]) < s / 2) return;
  const dx = apex[0] - box[0], dy = apex[1] - box[1];
  const e = Math.abs(dx) > Math.abs(dy) ? [box[0] + Math.sign(dx) * s / 2, box[1]] : [box[0], box[1] + Math.sign(dy) * s / 2];
  line(out, e[0], e[1], apex[0], apex[1]);
}

// ------------------------------------------------------------------ surface texture
function surfacePrims(out, dm, tip) {
  const h = T;
  const [x0, y0] = tip;
  const c60 = 0.5, s60 = Math.sqrt(3) / 2;
  const sl = 1.4 * h, ll = 2.9 * h;
  const sTop = [x0 - sl * c60, y0 - sl * s60], lTop = [x0 + ll * c60, y0 - ll * s60];
  line(out, x0, y0, sTop[0], sTop[1]);
  line(out, x0, y0, lTop[0], lTop[1]);
  if (dm.type === 'removal') {
    // the bar across: from the short leg's top to the long leg
    const xl = x0 + (sl * s60) / Math.tan(Math.PI / 3);
    line(out, sTop[0], sTop[1], xl, sTop[1]);
  } else if (dm.type === 'noremoval') {
    // the circle in the V, touching both legs
    // the circle in the V touching both legs: its centre twice its radius above the point (half the V's 60 degrees)
    const r = 0.36 * h;
    out.push({ t: 'c', c: [x0, y0 - 2 * r], r });
  }
  const ext = String(dm.method || '').trim();
  const extW = Math.max(dm.allAround ? 0.3 : 0, ext ? tw(ext, 0.9 * h) + 0.1 : 0);
  if (extW > 0) line(out, lTop[0], lTop[1], lTop[0] + extW, lTop[1]);
  if (ext) text(out, lTop[0] + 0.05, lTop[1] - 0.04, ext, 0.9 * h);
  if (dm.allAround) out.push({ t: 'c', c: [lTop[0], lTop[1]], r: 0.06 });
  // a: the roughness (max over min when both), left of the long leg over the short one
  const ra = String(dm.ra || '').trim(), rmin = String(dm.raMin || '').trim();
  const ax = x0 + 0.65 * h;
  if (ra && rmin) { text(out, ax, y0 - 1.75 * h, ra, 0.9 * h, 'end'); text(out, ax, y0 - 0.85 * h, rmin, 0.9 * h, 'end'); }
  else if (ra) text(out, ax, y0 - 1.3 * h, ra, 0.9 * h, 'end');
  // d: the lay, right of the long leg at its foot
  const lay = DATA.lays.find((l) => l.id === dm.lay);
  if (lay?.text) text(out, x0 + 0.75 * h, y0 - 0.1 * h, lay.text, 0.9 * h);
  else if (lay?.strokes) glyph(out, lay.strokes, x0 + 0.75 * h, y0 - 0.9 * h, 0.8 * h, 0.8 * h);
  // e: the machining allowance, left of the short leg
  const ma = String(dm.allowance || '').trim();
  if (ma) text(out, sTop[0] - 0.06, y0 - 0.3 * h, ma, 0.9 * h, 'end');
}

// ------------------------------------------------------------------ edge symbol (ISO 13715)
function edgePrims(out, dm, c) {
  const r = 0.09;
  out.push({ t: 'c', c, r });
  const v1 = String(dm.size || '').trim(), v2 = String(dm.size2 || '').trim();
  const typ = ['+', '-', '±'].includes(dm.type) ? dm.type : '-';
  const top = `${typ}${v1}`;
  const L = Math.max(tw(top, 0.9 * T), tw(v2, 0.9 * T)) + 0.12;
  line(out, c[0] + r, c[1], c[0] + r + L, c[1]);
  text(out, c[0] + r + 0.06, c[1] - 0.04, top, 0.9 * T);
  if (v2) text(out, c[0] + r + 0.06, c[1] + 0.04 + 0.9 * T * 0.75, v2, 0.9 * T);
  return { r, L };
}

// ------------------------------------------------------------------ weld symbol (AWS A2.4)
const WH = 0.14;   // a weld symbol's height
const WT = 0.1;    // a weld symbol's lettering
const WELDS = new Map(DATA.welds.map((w) => [w.id, w]));

/** The width a side's symbol takes on the reference line. */
function weldSymW(type) {
  return { fillet: WH, square: 0.6 * WH, v: 1.2 * WH, bevel: 0.7 * WH, u: 0.8 * WH, j: 0.7 * WH, flarev: 1.0 * WH, flarebevel: 0.6 * WH, plug: 0.9 * WH, spot: 0.7 * WH, seam: 1.4 * WH, back: 0.7 * WH, surfacing: 1.4 * WH }[type] || 0;
}

/**
 * One side's weld symbol at x (its middle) on the reference line y, toward `sg` (+1 below: the arrow side; -1 above: the
 * other side). Returns its words' places.
 */
function weldSide(out, s, x, y, sg) {
  const H = WH, w = weldSymW(s.type);
  const Y = (k) => y + sg * k * H;
  const L = x - w / 2, R = x + w / 2;
  switch (s.type) {
    case 'fillet': line(out, L, y, L, Y(1)); line(out, L, Y(1), R, y); break;
    case 'square': line(out, L, y, L, Y(1)); line(out, R, y, R, Y(1)); break;
    case 'v': line(out, x, y, L, Y(1)); line(out, x, y, R, Y(1)); break;
    case 'bevel': line(out, L, y, L, Y(1)); line(out, L, y, R, Y(1)); break;
    case 'u': {
      const r = w / 2;
      line(out, L, Y(r / H), L, Y(1)); line(out, R, Y(r / H), R, Y(1));
      out.push({ t: 'a', c: [x, Y(r / H)], r, a0: sg > 0 ? Math.PI : 0, a1: sg > 0 ? 2 * Math.PI : Math.PI });
      break;
    }
    case 'j': {
      const r = w * 0.7;
      line(out, L, y, L, Y(1));
      out.push({ t: 'a', c: [L, Y(r / H)], r, a0: sg > 0 ? 1.5 * Math.PI : 0, a1: sg > 0 ? 2 * Math.PI : 0.5 * Math.PI });
      line(out, L + r, Y(r / H), L + r, Y(1));
      break;
    }
    case 'flarev': {
      const r = w / 2;
      out.push({ t: 'a', c: [L - r * 0.6, Y(1)], r: r * 1.15, a0: sg > 0 ? 1.5 * Math.PI : 0, a1: sg > 0 ? 2 * Math.PI : 0.5 * Math.PI });
      out.push({ t: 'a', c: [R + r * 0.6, Y(1)], r: r * 1.15, a0: sg > 0 ? Math.PI : 0.5 * Math.PI, a1: sg > 0 ? 1.5 * Math.PI : Math.PI });
      break;
    }
    case 'flarebevel': {
      line(out, L, y, L, Y(1));
      out.push({ t: 'a', c: [R + w * 0.4, Y(1)], r: w * 1.1, a0: sg > 0 ? Math.PI : 0.5 * Math.PI, a1: sg > 0 ? 1.5 * Math.PI : Math.PI });
      break;
    }
    case 'plug': rect(out, L, sg > 0 ? y : Y(0.65), w, 0.65 * H); break;
    case 'spot': out.push({ t: 'c', c: s.centered ? [x, y] : [x, Y(0.5)], r: w / 2 }); break;
    case 'seam': {
      const c = s.centered ? [x, y] : [x, Y(0.5)];
      out.push({ t: 'c', c, r: 0.35 * H });
      line(out, L, c[1] - 0.12 * H, R, c[1] - 0.12 * H); line(out, L, c[1] + 0.12 * H, R, c[1] + 0.12 * H);
      break;
    }
    case 'back': out.push({ t: 'a', c: [x, y], r: w / 2, a0: sg > 0 ? 0 : Math.PI, a1: sg > 0 ? Math.PI : 2 * Math.PI }); break;
    case 'surfacing': {
      const r = w / 4;
      for (let k = 0; k < 2; k++) out.push({ t: 'a', c: [L + r + 2 * k * r, y], r, a0: sg > 0 ? 0 : Math.PI, a1: sg > 0 ? Math.PI : 2 * Math.PI });
      break;
    }
    default: return null;
  }
  // its words: size (and the groove's depth (throat)) to the left, length-pitch to the right, the root opening in the groove,
  // the groove angle and the number of welds beyond it
  const base = sg > 0 ? y + 0.6 * H + 0.36 * WT : y - 0.6 * H + 0.36 * WT;
  const left = [String(s.size ?? '').trim(), s.throat ? `(${String(s.throat).trim()})` : ''].filter(Boolean).join(' ');
  if (left) text(out, L - 0.04, base, left, WT, 'end');
  const lp = [String(s.length ?? '').trim(), String(s.pitch ?? '').trim()].filter(Boolean).join('-');
  if (lp) text(out, R + 0.04, base, lp, WT);
  const beyond = sg > 0 ? y + H + 0.04 + WT : y - H - 0.06;
  let far = beyond;
  if (s.root) text(out, x, sg > 0 ? y + 0.55 * H + 0.36 * WT * 0.8 : y - 0.55 * H + 0.36 * WT * 0.8, String(s.root).trim(), 0.8 * WT, 'middle');
  if (s.angle) { text(out, x, beyond, `${String(s.angle).trim().replace(/°?$/, '°')}`, WT, 'middle'); far += sg * (WT + 0.03); }
  if (s.count) { text(out, x, far, `(${String(s.count).trim()})`, WT, 'middle'); far += sg * (WT + 0.03); }
  // the contour beyond the symbol (parallel to a fillet's face), its finish letter beyond that
  if (s.contour) {
    const cy = sg > 0 ? far - WT + 0.02 + (s.angle || s.count ? 0 : 0.02) : far + 0.02;
    const cx0 = L - 0.02, cx1 = R + 0.02;
    if (s.contour === 'flush') line(out, cx0, cy, cx1, cy);
    else {
      const r = (cx1 - cx0) * 0.7;
      const bulge = s.contour === 'convex' ? sg : -sg; // convex bulges away from the line
      const mid = [(cx0 + cx1) / 2, cy + bulge * (r - Math.sqrt(r * r - ((cx1 - cx0) / 2) ** 2))];
      const c = [mid[0], mid[1] - bulge * r];
      const half = Math.asin((cx1 - cx0) / 2 / r);
      const at = bulge > 0 ? Math.PI / 2 : -Math.PI / 2;
      out.push({ t: 'a', c, r, a0: at - half, a1: at + half });
    }
    if (s.finish) text(out, x, sg > 0 ? cy + WT + 0.03 : cy - 0.04, s.finish, WT, 'middle');
  }
  return true;
}

/**
 * A weld symbol: the reference line from its junction J (where the arrow line meets it) toward `dir` ('right' | 'left'),
 * the arrow line to the target, each side's symbol and words, weld all around (a circle at J), field weld (a flag at J
 * pointing to the tail), and the tail with its note. Returns the reference line's ends.
 */
function weldPrims(out, dm, J, tgt) {
  const sides = [['arrow', 1], ['other', -1]].map(([k, sg]) => [dm[k] && WELDS.has(dm[k].type) && dm[k].type !== 'none' ? dm[k] : null, sg]);
  // room for the words either side of the widest symbol
  let need = 0.5;
  for (const [s] of sides) {
    if (!s) continue;
    const left = tw([s.size, s.throat ? `(${s.throat})` : ''].filter(Boolean).join(' '), WT);
    const right = tw([s.length, s.pitch].filter(Boolean).join('-'), WT);
    need = Math.max(need, 2 * Math.max(left, right) + weldSymW(s.type) + 0.24);
  }
  const tail = String(dm.tail || '').trim();
  const len = Math.max(0.9, need + 0.25);
  const dirSg = dm.dir === 'left' ? -1 : 1;
  const E = [J[0] + dirSg * len, J[1]];
  line(out, J[0], J[1], E[0], E[1]);
  // the symbols sit at the middle of the line; a staggered other side a little toward the tail
  const xm = (J[0] + E[0]) / 2;
  for (const [s, sg] of sides) if (s) weldSide(out, s, xm + (sg < 0 && dm.stagger ? 0.5 * WH * dirSg + weldSymW(s.type) * dirSg : 0), J[1], sg);
  if (isPt(tgt)) leader(out, J, tgt);
  if (dm.allAround) out.push({ t: 'c', c: J, r: 0.06 });
  if (dm.field) {
    const top = [J[0], J[1] - 0.26];
    line(out, J[0], J[1], top[0], top[1]);
    out.push({ t: 'p', pts: [top, [top[0] + dirSg * 0.15, top[1] + 0.05], [top[0], top[1] + 0.1]], closed: true, fill: true });
  }
  if (tail || dm.tailOpen) {
    line(out, E[0], E[1], E[0] + dirSg * 0.12, E[1] - 0.12);
    line(out, E[0], E[1], E[0] + dirSg * 0.12, E[1] + 0.12);
    if (dm.tailBox) rect(out, E[0] + (dirSg > 0 ? 0.16 : -0.16 - tw(tail, WT) - 0.08), E[1] - 0.6 * WT - 0.04, tw(tail, WT) + 0.08, 1.2 * WT + 0.08);
    if (tail) text(out, E[0] + dirSg * 0.2, E[1] + 0.36 * WT, tail, WT, dirSg > 0 ? 'start' : 'end');
  }
  return { J, E };
}

// ------------------------------------------------------------------ hole & thread notes
/** A decimal as a shop writes a hole size: .406, 1.250 (places as asked, no leading zero). */
export function holeDec(v, places = 3) {
  const s = (Math.round(Math.abs(v) * 10 ** places) / 10 ** places).toFixed(places);
  return Math.abs(v) < 1 ? s.replace(/^0(?=\.)/, '') : s;
}

/**
 * The lines of a hole note, each a list of words and marks (see runWidth): "Ø.406 THRU", "1/2-13 UNC-2B ↧.75",
 * "⌴Ø.656 ↧.38", "⌵Ø.500 X 82°". hole: { dia, through, depth, kind, cbDia, cbDepth, csDia, csAngle, tap, tapDrill,
 * thread: { note, length, full } }; opts: { places, count, oneLine }.
 */
export function holeNoteLines(hole, { places = 3, count = 1, oneLine = false } = {}) {
  if (!hole) return [];
  const d = (v) => holeDec(v, places);
  const lines = [];
  const qty = count > 1 ? `${count}X ` : '';
  const thr = hole.thread?.note ? String(hole.thread.note).trim() : '';
  const drill = hole.tapDrill > 0 ? hole.tapDrill : hole.dia;
  const first = [qty, 'Ø', d(drill), ' '];
  if (hole.through) first.push('THRU'); else if (hole.depth > 0) first.push({ glyph: 'depth' }, d(hole.depth));
  lines.push(first);
  if (hole.kind === 'counterbore' && hole.cbDia > 0) lines.push([{ glyph: 'cbore' }, 'Ø', d(hole.cbDia), ' ', { glyph: 'depth' }, d(hole.cbDepth || 0)]);
  if (hole.kind === 'countersink' && hole.csDia > 0) lines.push([{ glyph: 'csink' }, 'Ø', d(hole.csDia), ` X ${Math.round((hole.csAngle || 82) * 10) / 10}°`]);
  if (thr) {
    const tl = [thr];
    const full = hole.thread.full || (hole.through && !(hole.thread.length > 0));
    if (full && hole.through) tl.push(' THRU');
    else if (hole.thread.length > 0) tl.push(' ', { glyph: 'depth' }, d(hole.thread.length));
    lines.push(tl);
  }
  if (oneLine && lines.length > 1) return [lines.reduce((a, l, i) => [...a, ...(i ? [', '] : []), ...l], [])];
  return lines;
}

/** A hole note's lines as plain words (the AI's read-back, a search): ↧ for depth, ⌴ counterbore, ⌵ countersink. */
export function linesText(lines) {
  const mark = { depth: '↧', cbore: '⌴', csink: '⌵', spotface: '⌴SF' };
  return lines.map((l) => l.map((it) => (typeof it === 'string' ? it : it.glyph ? mark[it.glyph] || '' : it.mod ? `(${it.mod})` : '')).join('')).join('\n');
}

/** Note lines with a leader to the target: the shoulder on the side the text sits. */
function notePrims(out, lines, pos, tgt, size = T) {
  const lh = 1.5 * size;
  const W = Math.max(0.1, ...lines.map((l) => runWidth(l, size)));
  const left = isPt(tgt) && tgt[0] > pos[0] + W / 2;
  // pos is where the leader's shoulder meets the words: the words to its right, or left of it when the target is right
  const x0 = left ? pos[0] - W : pos[0];
  lines.forEach((l, i) => run(out, l, x0 + (left ? W - runWidth(l, size) : 0), pos[1] + 0.36 * size + i * lh, size));
  if (isPt(tgt)) {
    const sh = [pos[0] + (left ? 0.06 : -0.06), pos[1]];
    const s2 = [sh[0] + (left ? 0.15 : -0.15), sh[1]];
    line(out, sh[0], sh[1], s2[0], s2[1]);
    leader(out, s2, tgt);
  }
}

// ------------------------------------------------------------------ chamfer note
/** Where a chamfer's legs meet (the corner it cut): a (view inches) along u1 and b along u2; null when they are parallel. */
export function chamferCorner(a, b, u1, u2) {
  const den = u1[0] * u2[1] - u1[1] * u2[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b[0] - a[0]) * u2[1] - (b[1] - a[1]) * u2[0]) / den;
  return [a[0] + u1[0] * t, a[1] + u1[1] * t];
}

/** A chamfer's sizes: { d1, d2, angle } (inches, degrees from the first leg) from its line's ends and its legs' ways. */
export function chamferSizes(a, b, u1, u2) {
  const C = chamferCorner(a, b, u1, u2);
  if (!C) return null;
  const d1 = Math.hypot(a[0] - C[0], a[1] - C[1]), d2 = Math.hypot(b[0] - C[0], b[1] - C[1]);
  if (!(d1 > 1e-9) || !(d2 > 1e-9)) return null;
  return { d1, d2, angle: (Math.atan2(d2, d1) * 180) / Math.PI, corner: C };
}

// ------------------------------------------------------------------ the sheet's symbol from its record
const boxOf = (prims) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x, y) => { if (fin(x, y)) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } };
  for (const p of prims) {
    if (p.t === 'l') { add(p.p[0], p.p[1]); add(p.p[2], p.p[3]); }
    else if (p.t === 'p') for (const q of p.pts) add(q[0], q[1]);
    else if (p.t === 'c' || p.t === 'a') { add(p.c[0] - p.r, p.c[1] - p.r); add(p.c[0] + p.r, p.c[1] + p.r); }
    else if (p.t === 'tx') { const w = tw(p.text, p.s); const x0 = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x; add(x0, p.y - 0.95 * p.s); add(x0 + w, p.y + 0.25 * p.s); }
  }
  return b[0] <= b[2] ? b : null;
};

/**
 * A symbol record as drawn: { id, kind, prims, bbox, hits }, or null when it cannot be placed (its view is gone).
 * ctx: { pos: paper point it hangs from (the view's place + off), tgt: paper point its arrow ends on (or null),
 *        tgtDir: the paper way the feature faces there (a datum's triangle), dimLay: the layout of the dimension it hangs on,
 *        lines: a note's lines (hole and chamfer notes, worked out by model.js) }
 */
export function symbolOut(dm, ctx) {
  const out = [];
  const pos = ctx.pos;
  if (!isPt(pos)) return null;
  if (dm.kind === 'fcf') {
    const sz = fcfSize(dm);
    let x = pos[0], y = pos[1];
    if (ctx.dimLay?.text) {
      // under the dimension's words (its off moves it from there)
      const c = ctx.dimLay.text.corners || [];
      const tb = [Math.min(c[0], c[2], c[4], c[6]), Math.min(c[1], c[3], c[5], c[7]), Math.max(c[0], c[2], c[4], c[6]), Math.max(c[1], c[3], c[5], c[7])];
      // clear of the dimension line too (its words sit over it)
      const dl = ctx.dimLay.dimLine;
      const under = Math.max(tb[3], dl ? Math.max(dl[1], dl[3]) : -Infinity);
      x = (tb[0] + tb[2]) / 2 - sz.w / 2 + (dm.off?.[0] || 0);
      y = under + 0.08 + (dm.off?.[1] || 0);
    }
    fcfPrims(out, dm, x, y);
    if (isPt(ctx.tgt) && !ctx.dimLay) {
      // the leader leaves the frame's nearer end, at its middle
      const mid = y + ROW / 2;
      const from = ctx.tgt[0] < x + sz.w / 2 ? [x, mid] : [x + sz.w, mid];
      const el = [from[0] + (from[0] === x ? -0.15 : 0.15), mid];
      line(out, from[0], from[1], el[0], el[1]);
      leader(out, el, ctx.tgt);
    }
  } else if (dm.kind === 'datum') {
    let foot = ctx.tgt, dir = ctx.tgtDir || null, box = pos;
    if (ctx.dimLay?.dimLine) {
      const [x1, y1, x2, y2] = ctx.dimLay.dimLine;
      const u = [x1 - x2, y1 - y2], L = Math.hypot(u[0], u[1]) || 1;
      dir = [u[0] / L, u[1] / L];
      foot = [x1, y1];
      box = [x1 + dir[0] * 0.42 + (dm.off?.[0] || 0), y1 + dir[1] * 0.42 + (dm.off?.[1] || 0)];
      dir = null; // the triangle points at the box
    }
    datumPrims(out, dm, box, foot, dir);
  } else if (dm.kind === 'surface') {
    if (isPt(ctx.tgt) && dm.leader !== false) leader(out, pos, ctx.tgt);
    surfacePrims(out, dm, dm.leader === false && isPt(ctx.tgt) ? ctx.tgt : pos);
  } else if (dm.kind === 'edge') {
    const g = edgePrims(out, dm, pos);
    if (isPt(ctx.tgt)) {
      const d = [ctx.tgt[0] - pos[0], ctx.tgt[1] - pos[1]], L = Math.hypot(d[0], d[1]);
      if (L > g.r + 0.02) leader(out, [pos[0] + (d[0] / L) * g.r, pos[1] + (d[1] / L) * g.r], ctx.tgt);
    }
  } else if (dm.kind === 'weld') {
    weldPrims(out, dm, pos, ctx.tgt);
  } else if (dm.kind === 'holenote' || dm.kind === 'chamfer') {
    notePrims(out, ctx.lines || [], pos, ctx.tgt);
  } else return null;
  const bbox = boxOf(out);
  return { id: dm.id, kind: dm.kind, prims: out, bbox, hits: bbox ? [[bbox[0] - 0.03, bbox[1] - 0.03, bbox[2] + 0.03, bbox[3] + 0.03]] : [] };
}

/** A hole table's tags at its holes (A1, A2 ... beside each): prims, drawn with the table. */
export function tagPrims(tags) {
  const out = [];
  for (const t of tags) text(out, t.x + 0.06, t.y - 0.06, t.tag, 0.1);
  return out;
}

// ------------------------------------------------------------------ drawing them
const f4 = (v) => String(Math.round(v * 1e4) / 1e4);
const escXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** SVG of a symbol's prims in `ink`, lines `w` wide. */
export function primsSVG(prims, ink = '#000', w = 0.007) {
  let s = '';
  const st0 = `stroke="${ink}" stroke-width="${w}"`;
  for (const p of prims) {
    const st = p.dash ? `${st0} stroke-dasharray="0.25 0.06 0.06 0.06"` : st0;
    if (p.t === 'l') s += `<line x1="${f4(p.p[0])}" y1="${f4(p.p[1])}" x2="${f4(p.p[2])}" y2="${f4(p.p[3])}" ${st}/>`;
    else if (p.t === 'p') s += `<${p.closed ? 'polygon' : 'polyline'} points="${p.pts.map((q) => `${f4(q[0])},${f4(q[1])}`).join(' ')}" fill="${p.fill ? ink : 'none'}" ${p.fill ? 'stroke="none"' : st}/>`;
    else if (p.t === 'c') s += `<circle cx="${f4(p.c[0])}" cy="${f4(p.c[1])}" r="${f4(p.r)}" fill="${p.fill ? ink : 'none'}" ${p.fill ? 'stroke="none"' : st}/>`;
    else if (p.t === 'a') {
      const a = [p.c[0] + p.r * Math.cos(p.a0), p.c[1] + p.r * Math.sin(p.a0)], b = [p.c[0] + p.r * Math.cos(p.a1), p.c[1] + p.r * Math.sin(p.a1)];
      s += `<path d="M${f4(a[0])} ${f4(a[1])}A${f4(p.r)} ${f4(p.r)} 0 ${p.a1 - p.a0 > Math.PI ? 1 : 0} 1 ${f4(b[0])} ${f4(b[1])}" fill="none" ${st}/>`;
    } else if (p.t === 'tx') s += `<text x="${f4(p.x)}" y="${f4(p.y)}" font-size="${f4(p.s)}"${p.anchor && p.anchor !== 'start' ? ` text-anchor="${p.anchor}"` : ''} fill="${ink}" stroke="none">${escXml(p.text)}</text>`;
  }
  return s;
}

/** Into a DXF sink (dxf.js makeSink) on `layer`. */
export function primsDXF(sink, prims, layer0) {
  for (const p of prims) {
    const layer = p.dash ? 'SYMBOLS-PHANTOM' : layer0;
    if (p.t === 'l') sink.line(layer, ...p.p);
    else if (p.t === 'p') {
      if (p.fill && p.pts.length >= 3 && p.pts.length <= 4) sink.solid(layer, p.pts);
      sink.poly(layer, p.pts, !!p.closed);
    } else if (p.t === 'c') sink.circle(layer, p.c[0], p.c[1], p.r);
    else if (p.t === 'a') sink.arc(layer, p.c[0], p.c[1], p.r, p.a0, p.a1);
    else if (p.t === 'tx') sink.text(layer, p.x, p.y, p.s, p.text, p.anchor === 'middle' ? 'center' : p.anchor === 'end' ? 'right' : 'left');
  }
}

/** The DXF layers the symbols add to a sheet's. */
export const SYM_LAYERS = [{ name: 'SYMBOLS', color: 7 }, { name: 'WELDS', color: 7 }, { name: 'SYMBOLS-PHANTOM', color: 8, linetype: 'PHANTOM' }];

/** The DXF layer a symbol goes to. */
export const symLayer = (kind) => (kind === 'weld' ? 'WELDS' : kind === 'holenote' || kind === 'chamfer' || kind === 'holetags' ? 'NOTES' : 'SYMBOLS');
