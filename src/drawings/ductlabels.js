// The duct labels of a shop drawing's plan (0.65.0, the second update of the shop drawing round; pure, Node-tested):
// every piece its circled number and its length inside the duct, every run its size and T= / B=, transitions and
// offsets TU / TD and FT / CL, end caps HEAD, dampers VD / FD, air devices their type, neck and airflow, boxes and units
// their tags - each placed clear of the duct, the background's words and the labels placed before it, with a leader
// when it cannot sit beside what it names. A label a person moved, turned, retyped or hid keeps that (overrides).
//
//   placeLabels({ pieces, parts, numbers, box, sc, style, feet, words, overrides }) -> { labels, crowded }
//     pieces / parts: shoppieces.js; numbers: { [pieceId]: n } this sheet's; box: [x0, y0, x1, y1] what the plan shows
//     (plan inches); sc: paper inches a plan inch; style: LABEL_STYLE's fields; feet: [[[x, y], ...]] the outlines the
//     plan's duct and parts cover; words: [{ x, y, size, ang, t }] the background's words
//     label: { id, kind: 'num' | 'len' | 'size' | 'word' | 'dev' | 'tag', c: [x, y], w, h, ang, th, lines: [text],
//       circle: { r, text } | null, leader: [x0, y0, x1, y1] | null, anchor: [x, y], piece, crowded, edited, stale }
//     plan inches: c its middle, w x h its size along / across its text, ang its turn (degrees, counterclockwise),
//     th its letters' height; a 'num' is its circle (left) and its words after it
//   LABEL_STYLE: what a sheet's labels look like and which show (a drawing's style.labels over it; saved with a template)
//   labelText(label) -> its words as one line (what a person retypes)
//   labelsOverlap(a, b) -> whether two placed labels' boxes (turned with them) overlap (the Shop Drawing Check's test)
//   overrides[labelId] (a view's plabels): { at, rot, text, base, hide } what a person did; (0.78.0, update D2) tag: true
//     a label Tag or Tag All Not Tagged put on - shown though the style leaves its kind off, a stub's size too - and
//     lead: paper inches, side: [x, y]: placed that far from what it names, on that side, with its leader
//     (0.79.0, update D3) ldr: 'on' | 'off' its leader always or never (else when it sits away), end: [x, y] its leader's
//     end free there (plan inches; else attached to what it names), elbow: [x, y] a bend in it; label.elbow, label.free
//   sizeStretches(pieces, repeat) -> [{ key, top, bottom, list, length }] each run's stretches of one size and height (a
//     stretch's size label is s:<its first piece>)
//   retypedLabel(label, text, { len }) -> { size, top, bottom, len, changed } what a retyped size / T= / B= or length label
//     asks of the duct it names (0.69.0: the duct itself changes), only what differs from its own words; null when a line
//     is no such value (the words are kept as typed). len(text) -> inches (throws when it is no length)
import { sizeWords, inchWords, heightWords } from './shoppieces.js';
import { parseSize } from '../takeoff/job.js';

export const LABEL_STYLE = Object.freeze({
  text: 3 / 32, // paper inches: the letters' height (3/32", as shop drawing sets letter them)
  numbers: true, lengths: true, sizes: true, heights: true, fittings: true, devices: true, tags: true,
  repeat: 50 * 12, // a run's size written again after this much duct (plan inches)
  inside: true, // a straight's number inside the duct beside its length when both fit (shop drawing sets: "(15) 59"")
});

const CW = 0.62; // a letter's width over its height (Arial capitals and figures)
const SHORT_STRETCH = 12; // inches: a stretch of duct shorter than this gets no size of its own (cuts.js SHORTEST_CUT)
const textW = (s, th) => Array.from(String(s)).length * CW * th;
const unit2 = (a) => { const l = Math.hypot(a[0], a[1]); return l > 1e-9 ? [a[0] / l, a[1] / l] : [1, 0]; };

// a size alone on its line: 16x12, 10ø, 10"Ø, 10 dia, 30x12ø, 36x28 FO (a mixed number written as a decimal first)
const SIZE_LINE = /^\d+(?:\.\d+)?\s*"?\s*(?:[xX×]\s*\d+(?:\.\d+)?\s*"?\s*)?(?:ø|Ø|dia\.?|DIA\.?|rd|RD|FO|fo)?$/;
const LENGTH_LINE = /^\d[\d\s'"\-\/.]*$/;
const mixed = (t) => t.replace(/(\d+)[\s-]+(\d+)\/(\d+)/g, (m, a, b, c) => String(+a + +b / +c));

/** One line of a size label or a length label read as the value it says, or null. */
function readLine(line, kind, len) {
  const t = line.trim().replace(/[“”″]/g, '"').replace(/[’′]/g, "'");
  if (!t) return {};
  const hm = /^([TB])\s*=\s*(.+)$/i.exec(t);
  if (hm && kind === 'size') {
    let v;
    try { v = len(/['"]/.test(hm[2]) ? hm[2] : `${hm[2]}"`); } catch { return null; }
    return Number.isFinite(v) ? { [hm[1].toUpperCase() === 'T' ? 'top' : 'bottom']: v } : null;
  }
  if (kind === 'size') {
    const m = mixed(t);
    if (!SIZE_LINE.test(m) || !(/[xX×]/.test(m) || /ø|Ø|dia|DIA|rd|RD/.test(m))) return null;
    const size = parseSize(m);
    return size ? { size } : null;
  }
  if (kind === 'len') {
    if (!LENGTH_LINE.test(t)) return null;
    let v;
    try { v = len(/['"]/.test(t) ? t : `${t}"`); } catch { return null; }
    return Number.isFinite(v) && v > 0 ? { len: v } : null;
  }
  return null;
}

/** What a retyped size / T= / B= or length label asks of its duct (see the header). */
export function retypedLabel(L, text, { len }) {
  const kind = L?.kind === 'num' ? 'len' : L?.kind;
  if (kind !== 'size' && kind !== 'len') return null;
  const read = (lines) => {
    const out = {};
    for (const line of lines) {
      const v = readLine(line, kind, len);
      if (!v) return null;
      for (const [k, x] of Object.entries(v)) { if (k in out) return null; out[k] = x; }
    }
    return out;
  };
  const now = read(String(text ?? '').split('\n'));
  if (!now || !Object.keys(now).length) return null;
  const was = read(L.lines || []) || {};
  const out = {};
  if (now.size && sizeWords(now.size) !== sizeWords(was.size)) out.size = now.size;
  for (const k of ['top', 'bottom', 'len']) if (now[k] != null && !(was[k] != null && Math.abs(now[k] - was[k]) < 1 / 32)) out[k] = now[k];
  return { ...out, changed: Object.keys(out).length > 0 };
}

/** Its words as one line. */
export function labelText(L) {
  if (L.kind === 'num') return [L.circle?.text, ...(L.lines || [])].filter(Boolean).join(' ');
  return (L.lines || []).join(' ');
}

// ───────────────────────────── where things are ─────────────────────────────

/** The corners of a box c, half sizes hw x hh, turned ang degrees. */
function corners(c, hw, hh, ang = 0) {
  const a = (ang * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [c[0] + x * ca - y * sa, c[1] + x * sa + y * ca]);
}
function bbOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  return [x0, y0, x1, y1];
}
function inside(poly, p) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    if ((b[1] > p[1]) !== (a[1] > p[1]) && p[0] < ((a[0] - b[0]) * (p[1] - b[1])) / (a[1] - b[1]) + b[0]) r = !r;
  }
  return r;
}
function segsCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
/** Do two outlines overlap (one crosses or holds the other)? */
function overlaps(A, B) {
  for (let i = 0; i < A.length; i++) {
    const a = A[i], b = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) if (segsCross(a, b, B[j], B[(j + 1) % B.length])) return true;
  }
  return inside(B, A[0]) || inside(A, B[0]);
}

/** Do two placed labels' boxes (c, w, h, ang) overlap? Boxes that only touch do not. */
export function labelsOverlap(a, b) {
  const ra = Math.hypot(a.w, a.h) / 2, rb = Math.hypot(b.w, b.h) / 2;
  if (Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) > ra + rb) return false;
  const A = corners(a.c, a.w / 2, a.h / 2, a.ang), B = corners(b.c, b.w / 2, b.h / 2, b.ang);
  return overlaps(A, B) || inside(A, b.c) || inside(B, a.c);
}

/** A grid of outlines, for asking what a label would land on. */
class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  add(poly, tag) {
    const bb = bbOf(poly), o = { poly, bb, tag }, c = this.cell;
    for (let gx = Math.floor(bb[0] / c); gx <= Math.floor(bb[2] / c); gx++) {
      for (let gy = Math.floor(bb[1] / c); gy <= Math.floor(bb[3] / c); gy++) {
        const k = `${gx},${gy}`;
        let l = this.map.get(k);
        if (!l) this.map.set(k, (l = []));
        l.push(o);
      }
    }
  }
  hits(poly, skip = null) {
    const bb = bbOf(poly), c = this.cell, seen = new Set();
    for (let gx = Math.floor(bb[0] / c); gx <= Math.floor(bb[2] / c); gx++) {
      for (let gy = Math.floor(bb[1] / c); gy <= Math.floor(bb[3] / c); gy++) {
        for (const o of this.map.get(`${gx},${gy}`) || []) {
          if (seen.has(o)) continue;
          seen.add(o);
          if (skip && skip(o.tag)) continue;
          if (o.bb[2] < bb[0] || o.bb[0] > bb[2] || o.bb[3] < bb[1] || o.bb[1] > bb[3]) continue;
          if (overlaps(poly, o.poly)) return true;
        }
      }
    }
    return false;
  }
  /** How many outlines `want(tag)` a polyline crosses or lies in. */
  count(poly, want) {
    const bb = bbOf(poly), c = this.cell, seen = new Set();
    let n = 0;
    for (let gx = Math.floor(bb[0] / c); gx <= Math.floor(bb[2] / c); gx++) {
      for (let gy = Math.floor(bb[1] / c); gy <= Math.floor(bb[3] / c); gy++) {
        for (const o of this.map.get(`${gx},${gy}`) || []) {
          if (seen.has(o) || !want(o.tag)) continue;
          seen.add(o);
          if (o.bb[2] < bb[0] || o.bb[0] > bb[2] || o.bb[3] < bb[1] || o.bb[1] > bb[3]) continue;
          if (overlaps(poly, o.poly)) n++;
        }
      }
    }
    return n;
  }
  /** How many outlines a label there would land on (labels and words count more than duct: they would be unreadable). */
  cost(poly) {
    const bb = bbOf(poly), c = this.cell, seen = new Set();
    let n = 0;
    for (let gx = Math.floor(bb[0] / c); gx <= Math.floor(bb[2] / c); gx++) {
      for (let gy = Math.floor(bb[1] / c); gy <= Math.floor(bb[3] / c); gy++) {
        for (const o of this.map.get(`${gx},${gy}`) || []) {
          if (seen.has(o)) continue;
          seen.add(o);
          if (o.bb[2] < bb[0] || o.bb[0] > bb[2] || o.bb[3] < bb[1] || o.bb[1] > bb[3]) continue;
          if (overlaps(poly, o.poly)) n += o.tag === 'label' || o.tag === 'word' ? 3 : 1;
        }
      }
    }
    return n;
  }
}

/** The side a label goes on for a duct running along u: up (a duct more level than not), else left; or the other. */
function upNormal(u) {
  const n = [-u[1], u[0]];
  if (Math.abs(u[0]) >= Math.abs(u[1])) return n[1] >= 0 ? n : [-n[0], -n[1]];
  return n[0] <= 0 ? n : [-n[0], -n[1]];
}
/**
 * Each run's stretches of one size and height (see the header): a straight of another size, another top or bottom, or
 * `repeat` of duct starts a new one; a transition, an offset, a tee or a riser ends it.
 */
export function sizeStretches(pieces, repeat = LABEL_STYLE.repeat) {
  const runs = new Map();
  for (const p of pieces || []) {
    if (p.leftOut || !p.run) continue;
    if (!runs.has(p.run)) runs.set(p.run, []);
    runs.get(p.run).push(p);
  }
  const sameZ = (a, b) => a != null && b != null && Math.abs(a - b) < 0.25;
  const out = [];
  for (const list of runs.values()) {
    let cur = null;
    for (const p of list) {
      if (p.kind === 'straight') {
        const key = `${sizeWords(p.size)}`;
        const fresh = !cur || cur.key !== key || !sameZ(cur.top, p.top) || !sameZ(cur.bottom, p.bottom) || cur.length >= repeat;
        if (fresh) { cur = { key, top: p.top, bottom: p.bottom, list: [], length: 0 }; out.push(cur); }
        cur.list.push(p);
        cur.length += p.len || 0;
      } else if (p.kind === 'transition' || p.kind === 'offset' || p.kind === 'tee' || p.kind === 'riser') {
        cur = null;
      }
    }
  }
  return out;
}

/** A text's turn along a duct running u, read from the left or from below (degrees). */
function readable(u) {
  let a = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
  if (a > 90.01) a -= 180;
  if (a <= -89.99) a += 180;
  return a;
}

// ───────────────────────────── placing ─────────────────────────────

/** The duct labels of a plan (see the header). */
export function placeLabels({ pieces = [], parts = [], numbers = {}, box, sc, style = {}, feet = [], lines = [], words = [], overrides = {} }) {
  const S = { ...LABEL_STYLE, ...(style || {}) };
  const th = (S.text > 0 ? S.text : LABEL_STYLE.text) / (sc > 0 ? sc : 1 / 48);
  // (a number's ring: a pill round its figures half a letter taller than them - a circle for one figure - as shop
  // sets ring them, slim enough to sit inside an 8" duct at 1/4" = 1'-0")
  const gap = 0.35 * th, rn = 0.75 * th, lineH = 1.3 * th;
  const grid = new Grid(Math.max(12, 5 * th));
  for (const f of feet) if (f?.length >= 3) grid.add(f, 'duct');
  // (the plan's other lines: a box's controls box, a damper's handle, flex, a device's neck - a label sits on none)
  for (const pl of lines) for (let k = 0; k + 3 < (pl?.length || 0); k += 2) grid.add([[pl[k], pl[k + 1]], [pl[k + 2], pl[k + 3]]], 'line');
  for (const w of words) {
    const len = textW(w.t, w.size), a = ((w.ang || 0) * Math.PI) / 180;
    const c = [w.x + (Math.cos(a) * len) / 2 - (Math.sin(a) * w.size) / 2.6, w.y + (Math.sin(a) * len) / 2 + (Math.cos(a) * w.size) / 2.6];
    grid.add(corners(c, len / 2, w.size * 0.6, w.ang || 0), 'word');
  }
  const inBox = (p) => !box || (p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
  const fitsBox = (poly) => !box || poly.every((p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
  const labels = [];
  let crowded = 0;
  const ov = (id) => (overrides && typeof overrides === 'object' ? overrides[id] : null) || null;

  /** Register a placed label; its outline joins what later ones keep clear of. */
  const put = (L) => {
    // (0.79.0) what a person did to its leader: off, on though it sits close, its end free, a bend in it
    const o = ov(L.id);
    if (o && (o.ldr || o.end || o.elbow)) shapeLeader(L, o);
    labels.push(L);
    grid.add(corners(L.c, L.w / 2 + gap * 0.4, L.h / 2 + gap * 0.4, L.ang), 'label');
    if (L.leader && L.elbow) { grid.add([[L.leader[0], L.leader[1]], L.elbow], 'label'); grid.add([L.elbow, [L.leader[2], L.leader[3]]], 'label'); } else if (L.leader) grid.add([[L.leader[0], L.leader[1]], [L.leader[2], L.leader[3]]], 'label');
  };
  /** Where a line from a label's middle toward p leaves its box (turned with it), or null (p under the box: a label
   *  touching what it names has no leader, even with Leader On). */
  function edgeFrom(L, p) {
    const d = [p[0] - L.c[0], p[1] - L.c[1]], l = Math.hypot(d[0], d[1]);
    if (!(l > 1e-9)) return null;
    const u = [d[0] / l, d[1] / l];
    const a = (-(L.ang || 0) * Math.PI) / 180, lx = u[0] * Math.cos(a) - u[1] * Math.sin(a), ly = u[0] * Math.sin(a) + u[1] * Math.cos(a);
    const t = Math.min(Math.abs(lx) > 1e-9 ? (L.w / 2) / Math.abs(lx) : Infinity, Math.abs(ly) > 1e-9 ? (L.h / 2) / Math.abs(ly) : Infinity);
    if (l <= t + 1e-9) return null;
    return [L.c[0] + u[0] * t, L.c[1] + u[1] * t];
  }
  /** (0.79.0) A label's leader as a person set it (see the header): off; on; to a free end; through an elbow. */
  function shapeLeader(L, o) {
    if (o.ldr === 'off') { L.leader = null; L.elbow = null; return; }
    const pt = (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [v[0], v[1]] : null);
    const free = pt(o.end), elbow = pt(o.elbow);
    let to = free;
    if (!to) {
      if (L.leader) to = [L.leader[2], L.leader[3]];
      else if (o.ldr === 'on' || elbow) {
        // to the side of what it names facing the label (or its bend), as leaderFor reaches it
        const a = L.anchor || L.c, half = L.wall || 0, from = elbow || L.c;
        const u = unit2([a[0] - from[0], a[1] - from[1]]);
        to = [a[0] - u[0] * half, a[1] - u[1] * half];
      } else return;
    }
    const start = edgeFrom(L, elbow || to);
    if (!start) return;
    L.leader = [start[0], start[1], to[0], to[1]];
    L.elbow = elbow;
    L.free = !!free;
  }
  /**
   * What a person did to a label: hid it (true: nothing more to place), turned it (it is placed turned), put it somewhere
   * (true: it sits there, a leader when it is away from what it names).
   */
  const asSet = (L, anchor) => {
    const o = ov(L.id);
    if (!o) return false;
    if (o.hide) return true;
    if (Number.isFinite(o.rot)) { L.ang = o.rot; L.edited = true; }
    if (!(Array.isArray(o.at) && o.at.length === 2 && o.at.every(Number.isFinite))) return false;
    L.c = [anchor[0] + o.at[0], anchor[1] + o.at[1]];
    L.edited = true;
    leaderFor(L, anchor, L.wall || 0);
    put(L);
    return true;
  };
  /**
   * (0.78.0) A label Tag put on with a leader: `lead` paper inches out from what it names (past its side), on `side` (else
   * above the duct's way, or above a part), its leader back to it. true: placed.
   */
  const leadSet = (L, anchor, dir = null) => {
    const o = ov(L.id);
    if (!o?.tag || !(o.lead > 0) || Array.isArray(o.at)) return false;
    const n = Array.isArray(o.side) && o.side.length === 2 && o.side.every(Number.isFinite) && Math.hypot(o.side[0], o.side[1]) > 1e-9 ? unit2(o.side) : dir ? upNormal(dir) : [0, 1];
    const a = ((L.ang || 0) * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)];
    const ext = (Math.abs(n[0] * u[0] + n[1] * u[1]) * L.w) / 2 + (Math.abs(-n[0] * u[1] + n[1] * u[0]) * L.h) / 2;
    const half = L.wall || 0;
    const d = half + o.lead / (sc > 0 ? sc : 1 / 48) + ext;
    L.c = [anchor[0] + n[0] * d, anchor[1] + n[1] * d];
    L.edited = true;
    leaderFor(L, anchor, half);
    put(L);
    return true;
  };
  /** Its leader to what it names when it sits away from it: from its edge to the point on the duct's side. */
  function leaderFor(L, anchor, half, edge = null) {
    // where it reaches what it names: the duct's side facing the label (edge), else `half` short of its middle
    let to;
    if (edge) to = edge(L.c);
    else { const u0 = unit2([anchor[0] - L.c[0], anchor[1] - L.c[1]]); to = [anchor[0] - u0[0] * half, anchor[1] - u0[1] * half]; }
    const d = [to[0] - L.c[0], to[1] - L.c[1]];
    const u = unit2(d);
    // where the line leaves the label's box (turned with it)
    const a = (-(L.ang || 0) * Math.PI) / 180, lx = u[0] * Math.cos(a) - u[1] * Math.sin(a), ly = u[0] * Math.sin(a) + u[1] * Math.cos(a);
    const t = Math.min(Math.abs(lx) > 1e-9 ? (L.w / 2) / Math.abs(lx) : Infinity, Math.abs(ly) > 1e-9 ? (L.h / 2) / Math.abs(ly) : Infinity);
    const from = [L.c[0] + u[0] * t, L.c[1] + u[1] * t];
    // close enough to read as its own: no leader
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) <= 1.6 * th) { L.leader = null; return; }
    L.leader = [from[0], from[1], to[0], to[1]];
  }
  /**
   * Try spots in order: the first clear one inside the plan's frame, else farther with a leader that crosses no label,
   * else the first. `spots` one set { near, far } or several [{ near, far, anchor, half }] (a run's size: any of its
   * pieces) - every set's near spots before any far one.
   */
  function place(L, spots, anchor, half, { skip = null } = {}) {
    const sets = Array.isArray(spots) ? spots : [{ ...spots, anchor, half }];
    const poly = (c) => corners(c, L.w / 2, L.h / 2, L.ang);
    for (const st of sets) {
      for (const s of st.near) {
        const P = poly(s);
        if (fitsBox(P) && !grid.hits(P, skip)) { L.c = s; L.anchor = st.anchor; L.leader = null; put(L); return; }
      }
    }
    for (const st of sets) {
      for (const s of [...st.far, ...ring(L, st.anchor, st.half)]) {
        const P = poly(s);
        if (!fitsBox(P) || grid.hits(P, skip)) continue;
        L.c = s;
        leaderFor(L, st.anchor, st.half, st.edge);
        if (L.leader && leaderBlocked(L.leader)) continue;
        L.anchor = st.anchor;
        put(L);
        return;
      }
    }
    // nowhere clear: the near spot that lands on the least (a label or a word counting more than duct)
    let best = null;
    for (const st of sets) {
      for (const s of st.near) {
        const P = poly(s);
        if (!fitsBox(P)) continue;
        const k = grid.cost(P);
        if (!best || k < best.k) best = { k, s, st };
      }
    }
    L.c = best ? best.s : sets[0].near[0] || sets[0].anchor;
    L.anchor = best ? best.st.anchor : sets[0].anchor;
    L.leader = null;
    L.crowded = true;
    crowded++;
    put(L);
  }
  /**
   * Would a leader cross a label or a word, or on its way (its last third of a letter, where it reaches what it names,
   * left out) more than one other duct? A leader across a crowd of duct reads as pointing at the wrong one.
   */
  function leaderBlocked(ld) {
    if (grid.hits([[ld[0], ld[1]], [ld[2], ld[3]]], (tag) => tag !== 'label' && tag !== 'word')) return true;
    const d = [ld[2] - ld[0], ld[3] - ld[1]], l = Math.hypot(d[0], d[1]);
    if (l <= th) return false;
    const k = (l - 0.3 * th) / l;
    return grid.count([[ld[0], ld[1]], [ld[0] + d[0] * k, ld[1] + d[1] * k]], (tag) => tag === 'duct') > 1;
  }
  /** Farther spots all round what a label names, nearest first: 16 ways out, a letter and a half apart. */
  function ring(L, a, half) {
    const out = [];
    const r0 = half + gap + Math.max(L.w, L.h) / 2;
    for (let k = 3; k <= 10; k++) {
      const r = r0 + k * 1.5 * th;
      for (let i = 0; i < 16; i++) {
        const t = (Math.PI * 2 * i) / 16;
        out.push([a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]);
      }
    }
    return out;
  }
  /** Spots beside a duct (anchor a, running u, half wide): on side `pref` first, sliding along it up to `along`. */
  function besideDuct(L, a, u, half, pref, along = 0) {
    const n = upNormal(u);
    const near = [], far = [];
    const ang = ((L.ang || 0) * Math.PI) / 180;
    const ext = (m) => {
      // the label's half size along direction m (its box turned by ang)
      const cx = Math.abs(m[0] * Math.cos(ang) + m[1] * Math.sin(ang)), cy = Math.abs(-m[0] * Math.sin(ang) + m[1] * Math.cos(ang));
      return cx * (L.w / 2) + cy * (L.h / 2);
    };
    const en = ext(n);
    const slides = [0];
    const step = Math.max(th, Math.min(along, 4 * th));
    for (let k = 1; k <= 4; k++) if (k * step <= along + 1e-9) slides.push(k * step, -k * step);
    for (const sg of [pref, -pref]) {
      for (const ex of [0, 1]) {
        for (const s of slides) {
          const d = half + gap + en + ex * th * 0.8;
          near.push([a[0] + u[0] * s + n[0] * sg * d, a[1] + u[1] * s + n[1] * sg * d]);
        }
      }
    }
    for (const k of [2.5, 4, 6, 9, 13]) {
      for (const sg of [pref, -pref]) {
        for (const s of [0, step, -step]) {
          const d = half + gap + en + k * th;
          far.push([a[0] + u[0] * s + n[0] * sg * d, a[1] + u[1] * s + n[1] * sg * d]);
        }
      }
    }
    // a leader from c ends on the duct's side facing it
    const nn = [-u[1], u[0]];
    const edge = (c) => {
      const dc = (c[0] - a[0]) * nn[0] + (c[1] - a[1]) * nn[1];
      if (Math.abs(dc) <= half + 1e-9) return a.slice();
      const t = 1 - (Math.sign(dc) * half) / dc;
      return [c[0] + t * (a[0] - c[0]), c[1] + t * (a[1] - c[1])];
    };
    return { near, far, edge };
  }
  /** Spots round a box (an air device, a riser, a unit): right, left, above, below, the corners, then farther. */
  function aroundBox(L, a, hx, hy) {
    const near = [], far = [];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    const at = (d, k) => [a[0] + d[0] * (hx + gap + L.w / 2 + k), a[1] + d[1] * (hy + gap + L.h / 2 + k)];
    for (const d of dirs) near.push(at(d, 0));
    for (const k of [2, 4, 7, 11]) for (const d of dirs) far.push(at(d, k * th));
    // a leader from c ends where it meets the box
    const edge = (c) => {
      const t = Math.max(Math.abs(c[0] - a[0]) > hx ? (Math.abs(c[0] - a[0]) - hx) / Math.abs(c[0] - a[0]) : 0, Math.abs(c[1] - a[1]) > hy ? (Math.abs(c[1] - a[1]) - hy) / Math.abs(c[1] - a[1]) : 0);
      return [c[0] + t * (a[0] - c[0]), c[1] + t * (a[1] - c[1])];
    };
    return { near, far, edge };
  }

  // ── what each piece says ──
  const numberOf = (p) => (numbers && numbers[p.id] != null ? String(numbers[p.id]) : '');
  const lengthFits = (p, s) => {
    if (!(p.len > 0) || p.vertical || !p.a || !p.b) return false;
    const plan = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
    return 2 * p.half >= 1.25 * th && plan >= textW(s, th * 0.9) + th;
  };
  const numLabel = (id, text, extra, anchor) => {
    const t = String(text);
    const cw = Math.max(2 * rn, textW(t, th * 0.85) + 0.75 * th);
    const w = cw + (extra ? 0.3 * th + textW(extra, th) : 0);
    return { id, kind: 'num', c: anchor.slice(), w, h: Math.max(2 * rn, th), ang: 0, th, lines: extra ? [extra] : [], circle: { r: rn, text: t, w: cw }, leader: null, anchor };
  };
  /** Does a straight hold its number's ring beside its length, both inside the duct? */
  const besideLength = (p, N, L) => {
    const plan = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
    return 2 * p.half >= N.h + 0.25 * th && plan >= N.w + 0.3 * th + L.w + th;
  };
  const wordLabel = (id, kind, lines, anchor, ang = 0) => ({
    id, kind, c: anchor.slice(), w: Math.max(...lines.map((s) => textW(s, th))) + 0.2 * th, h: lines.length * lineH, ang, th, lines, circle: null, leader: null, anchor,
  });
  /** A label's words as retyped (when they were): stale when the model now says something else than when it was retyped. */
  const retyped = (L, base) => {
    const o = ov(L.id);
    if (!o || typeof o.text !== 'string' || o.text === '') return;
    L.lines = o.text.split('\n');
    L.w = Math.max(...L.lines.map((s) => textW(s, th))) + 0.2 * th;
    L.h = L.lines.length * lineH;
    L.edited = true;
    if (typeof o.base === 'string' && o.base !== base) L.stale = true;
  };

  const shown = pieces.filter((p) => !p.leftOut && inBox(p.at));
  // 1. the lengths inside the duct (nothing else goes there: only the labels before them can be in the way), and a
  //    straight's number beside its length when the duct holds both (shop drawing sets: "(15) 59""); a number a person
  //    moved or turned, or beside a length they moved or hid, goes beside the duct as any other
  const lenInside = new Set(), numInside = new Set();
  if (S.lengths) {
    for (const p of shown) {
      if (p.kind !== 'straight' && p.kind !== 'transition' && p.kind !== 'offset' && p.kind !== 'accessory') continue;
      if (!(p.len > 0)) continue;
      const s = inchWords(p.len);
      if (!lengthFits(p, s)) continue;
      const L = wordLabel(`l:${p.id}`, 'len', [s], p.at, readable(p.dir));
      L.h = th * 1.05;
      L.w = textW(s, th * 0.9) + 0.2 * th;
      L.th = th * 0.9;
      L.piece = p.id;
      const o = ov(L.id);
      if (o?.hide) { lenInside.add(p.id); continue; }
      if (asSet(L, p.at)) { lenInside.add(p.id); continue; }
      // (a number turned by a person stays beside its length, turned; one moved or hidden is placed as any other)
      const on = ov(`n:${p.id}`);
      // ((0.78.0) one tagged with a leader goes out on it)
      const n = S.numbers && S.inside !== false && p.kind === 'straight' && !on?.at && !on?.hide && !(on?.tag && on?.lead > 0) ? numberOf(p) : '';
      const N = n ? numLabel(`n:${p.id}`, n, '', p.at) : null;
      if (N && besideLength(p, N, L)) {
        // the ring first as the words read (from the left or from below), then the length
        const ang = L.ang, u = [Math.cos((ang * Math.PI) / 180), Math.sin((ang * Math.PI) / 180)];
        const W = N.w + 0.3 * th + L.w;
        N.ang = Number.isFinite(on?.rot) ? on.rot : ang;
        if (Number.isFinite(on?.rot)) N.edited = true;
        N.c = [p.at[0] + u[0] * (N.w / 2 - W / 2), p.at[1] + u[1] * (N.w / 2 - W / 2)];
        L.c = [p.at[0] + u[0] * (W / 2 - L.w / 2), p.at[1] + u[1] * (W / 2 - L.w / 2)];
        N.piece = p.id;
        N.inside = true;
        put(N);
        put(L);
        lenInside.add(p.id);
        numInside.add(p.id);
        continue;
      }
      L.c = p.at.slice();
      put(L);
      lenInside.add(p.id);
    }
  }
  // 2. the numbers (a cut of a riser one label with its others; an end cap's HEAD and a damper's word beside its number)
  const riserDone = new Set();
  const tagged = (id) => !!ov(id)?.tag;
  for (const p of shown) {
    const n = S.numbers || tagged(`n:${p.id}`) ? numberOf(p) : '';
    if (p.kind === 'riser') {
      if (riserDone.has(p.mid)) continue;
      riserDone.add(p.mid);
      const all = shown.filter((q) => q.kind === 'riser' && q.mid === p.mid);
      const nos = S.numbers || tagged(`n:${p.mid}`) ? all.map(numberOf).filter(Boolean) : [];
      const text = nos.length > 1 ? `${nos[0]}-${nos[nos.length - 1]}` : nos[0] || '';
      const words = S.sizes ? `${sizeWords(p.size)} ${p.up ? 'UP' : 'DN'}` : (p.up ? 'UP' : 'DN');
      const L = text ? numLabel(`n:${p.mid}`, text, words, p.at) : wordLabel(`n:${p.mid}`, 'word', [words], p.at);
      L.piece = p.id;
      L.wall = p.half;
      if (asSet(L, p.at)) continue;
      if (ov(L.id)?.hide) continue;
      if (leadSet(L, p.at)) continue;
      place(L, aroundBox(L, p.at, p.half, p.half), p.at, p.half);
      continue;
    }
    if (p.kind === 'cap' && p.vertical) continue; // (a riser's foot or top: its riser's label says it)
    if (numInside.has(p.id)) continue; // (inside the duct beside its length: 1.)
    let extra = '';
    if (p.kind === 'cap' && S.fittings) extra = p.word;
    else if (p.kind === 'accessory' && S.fittings) extra = p.word;
    if (S.lengths && !lenInside.has(p.id) && (p.kind === 'straight' || p.kind === 'transition' || p.kind === 'offset') && p.len > 0) extra = inchWords(p.len);
    if (!n && !extra) continue;
    const L = n ? numLabel(`n:${p.id}`, n, extra, p.at) : wordLabel(`w:${p.id}`, 'word', [extra], p.at);
    L.piece = p.id;
    L.wall = p.half;
    if (!n) retyped(L, extra);
    if (ov(L.id)?.hide) continue;
    if (asSet(L, p.at)) continue;
    if (leadSet(L, p.at, p.dir)) continue;
    if (p.kind === 'cap' && !p.vertical) {
      // beyond the end first, then beside it
      const u = p.dir, near = [], far = [];
      for (const k of [0, 1, 2]) near.push([p.at[0] + u[0] * (gap + L.w / 2 + k * th), p.at[1] + u[1] * (gap + L.h / 2 + k * th)]);
      const side = besideDuct(L, p.at, u, p.half, 1, 0);
      place(L, { near: [...near, ...side.near], far: side.far, edge: side.edge }, p.at, 0);
      continue;
    }
    if (p.kind === 'elbow' && p.out) {
      const near = [], far = [];
      const e = (k) => [p.at[0] + p.out[0] * (p.half + gap + Math.max(L.w, L.h) / 2 + k), p.at[1] + p.out[1] * (p.half + gap + Math.max(L.w, L.h) / 2 + k)];
      near.push(e(0), e(th));
      for (const k of [3, 5, 8]) far.push(e(k * th));
      const side = besideDuct(L, p.at, p.dir, p.half, 1, 0);
      place(L, { near: [...near, ...side.near], far: [...far, ...side.far], edge: side.edge }, p.at, p.half);
      continue;
    }
    const along = p.a && p.b ? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) / 2 : 0;
    place(L, besideDuct(L, p.at, p.dir, p.half, 1, Math.max(0, along - L.w / 2)), p.at, p.half);
  }
  // 3. the fittings' words: TU / TD, FT / FB / CL under a transition or an offset; a radius elbow's throat (4"R) inside
  //    its turn
  if (S.fittings) {
    for (const p of shown) {
      if (!p.vword) continue;
      const L = wordLabel(`w:${p.id}`, 'word', [p.vword], p.at);
      L.piece = p.id;
      L.wall = p.half;
      retyped(L, p.vword);
      if (ov(L.id)?.hide) continue;
      if (asSet(L, p.at)) continue;
      if (p.kind === 'elbow' && p.out) {
        const e = (k) => [p.at[0] - p.out[0] * (p.half + gap + Math.max(L.w, L.h) / 2 + k), p.at[1] - p.out[1] * (p.half + gap + Math.max(L.w, L.h) / 2 + k)];
        const side = besideDuct(L, p.at, p.dir, p.half, -1, 0);
        place(L, { near: [e(0), e(th), ...side.near], far: [e(3 * th), e(5 * th), ...side.far], edge: side.edge }, p.at, p.half);
        continue;
      }
      const along = p.a && p.b ? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) / 2 : 0;
      place(L, besideDuct(L, p.at, p.dir, p.half, -1, along), p.at, p.half);
    }
  }
  // 4. each run's size and heights: once a stretch of one size and height (again after `repeat` of duct); (0.78.0) a
  //    stretch a person tagged shows them though the style leaves them off, and a stub's too
  const anyTag = Object.entries(overrides || {}).some(([k, o]) => k.startsWith('s:') && o?.tag && !o.hide);
  if (S.sizes || S.heights || anyTag) {
    for (const st of sizeStretches(pieces, S.repeat)) {
      const sid = `s:${st.list[0].id}`, forced = tagged(sid);
      if (!S.sizes && !S.heights && !forced) continue;
      // (a stub shorter than the shortest straight the shop cuts - a few inches between two fittings - says nothing new)
      if (st.length < SHORT_STRETCH && !forced) continue;
      const here = st.list.filter((p) => inBox(p.at));
      if (!here.length) continue;
      // beside any piece of it on this sheet: the longest first, the middle ones of those first
      const best = Math.max(...here.map((p) => p.len || 0));
      const mid = (here.length - 1) / 2;
      const ranked = here.map((p, i) => ({ p, i })).sort((a, b) => ((b.p.len || 0) >= best - 0.01) - ((a.p.len || 0) >= best - 0.01) || Math.abs(a.i - mid) - Math.abs(b.i - mid)).map((x) => x.p);
      const p = ranked[0];
      const lines = [];
      if (S.sizes || forced) lines.push(sizeWords(p.size));
      if ((S.heights || forced) && p.top != null) lines.push(`T=${heightWords(p.top)}`, `B=${heightWords(p.bottom)}`);
      if (!lines.length) continue;
      const L = wordLabel(sid, 'size', lines, p.at);
      L.piece = p.id;
      L.wall = p.half;
      retyped(L, lines.join('\n'));
      if (ov(L.id)?.hide) continue;
      if (asSet(L, p.at)) continue;
      if (leadSet(L, p.at, p.dir)) continue;
      const sets = ranked.slice(0, 6).map((q) => ({ ...besideDuct(L, q.at, q.dir, q.half, -1, Math.max(0, Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) / 2 - L.w / 2)), anchor: q.at, half: q.half }));
      place(L, sets);
    }
  }
  // 5. the air devices (type, neck, airflow), the boxes' and the units' tags
  for (const q of parts) {
    if (!inBox(q.at)) continue;
    const id = `${q.kind === 'device' ? 'd' : 't'}:${q.key}`;
    if ((q.kind === 'device' ? !S.devices : !S.tags) && !tagged(id)) continue;
    const L = wordLabel(id, q.kind === 'device' ? 'dev' : 'tag', q.lines.slice(), q.at);
    L.wall = Math.max(q.hx, q.hy);
    retyped(L, q.lines.join('\n'));
    if (ov(L.id)?.hide) continue;
    if (asSet(L, q.at)) continue;
    if (leadSet(L, q.at)) continue;
    place(L, aroundBox(L, q.at, q.hx, q.hy), q.at, Math.min(q.hx, q.hy));
  }
  for (const L of labels) delete L.wall;
  return { labels, crowded };
}
