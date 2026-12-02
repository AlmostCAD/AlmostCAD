// (0.118.0 c118v) Laying out a part's sheet, pure (no DOM, no app): what a view made off a parent shows, where a box of
// paper has room, which views stand in the way of one, the cut line a plane makes in a view, the way a section looks.
// Used by the drawing_layout tool (automation/drawlayout.js), drawing_symbols' aux_view and the DRAWING commands.
// Paper: inches from the sheet's top-left corner, y down. View coordinates: model inches on the view's plane, y up.
import { parseScale } from './model.js';

/** A scale given as 0.25, "1:4", "1/4" or 3/4" = 1'-0": paper inches per model inch, or null when it reads as none. */
export function scaleFromWords(v) {
  if (typeof v === 'number') return v > 0 && v <= 100 ? v : null;
  const t = String(v ?? '').trim();
  const m = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  const s = m ? Number(m[1]) / Number(m[2]) : parseScale(t);
  return s > 0 && s <= 100 ? s : null;
}

/** A view made off a parent shows the parent's own bodies (a base view of one component): { bodies } or {}. */
export function bodiesFrom(sheet, parent) {
  for (let v = parent, i = 0; v && i < 20; v = sheet.views.find((x) => x.id === v.parent), i++) {
    if (Array.isArray(v.bodies) && v.bodies.length) return { bodies: [...v.bodies] };
  }
  return {};
}

const fin = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const validBox = (b) => Array.isArray(b) && b.length === 4 && fin(...b) && b[2] >= b[0] && b[3] >= b[1];

/** Do two boxes [x0, y0, x1, y1] come closer than gap? */
export function boxesMeet(a, b, gap = 0) {
  return !(a[2] + gap <= b[0] || b[2] + gap <= a[0] || a[3] + gap <= b[1] || b[3] + gap <= a[1]);
}

/**
 * The middle of a free spot for a box of size [w, h] inside bounds [x0, y0, x1, y1], gap clear of every obstacle box,
 * the nearest to `prefer` (default the middle of the bounds) on a grid of `step`; null when there is none.
 */
export function freeSpot({ bounds, obstacles = [], size, prefer = null, gap = 0.25, step = 0.125 }) {
  if (!validBox(bounds) || !Array.isArray(size) || !fin(size[0], size[1]) || size[0] < 0 || size[1] < 0) return null;
  const [w, h] = size;
  const x0 = bounds[0] + w / 2, x1 = bounds[2] - w / 2, y0 = bounds[1] + h / 2, y1 = bounds[3] - h / 2;
  if (x0 > x1 + 1e-9 || y0 > y1 + 1e-9) return null;
  const P = prefer && fin(prefer[0], prefer[1]) ? prefer : [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
  const obs = obstacles.filter(validBox);
  let best = null, bd = Infinity;
  const nx = Math.max(0, Math.floor((x1 - x0) / step + 1e-9)), ny = Math.max(0, Math.floor((y1 - y0) / step + 1e-9));
  for (let i = 0; i <= nx; i++) {
    const cx = i === nx ? x1 : x0 + i * step;
    for (let j = 0; j <= ny; j++) {
      const cy = j === ny ? y1 : y0 + j * step;
      const d = Math.hypot(cx - P[0], cy - P[1]);
      if (d >= bd) continue;
      const b = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
      if (obs.some((o) => boxesMeet(b, o, gap))) continue;
      best = [cx, cy]; bd = d;
    }
  }
  return best;
}

/** The labels of the boxes ([{ label, box }]) a box comes within gap of. */
export function inTheWay(box, list, gap = 0.25) {
  return list.filter((x) => validBox(x.box) && boxesMeet(box, x.box, gap)).map((x) => x.label);
}

/** Pairs of views ([{ label, box }]) that overlap on the paper: [[a, b], ...]. */
export function overlapping(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i].box, b = list[j].box;
      if (validBox(a) && validBox(b) && boxesMeet(a, b, -1e-6)) out.push([list[i].label, list[j].label]);
    }
  }
  return out;
}

/** A model point [x, y, z] in a view frame { x, y } (view coordinates [u, v]). */
export const toView = (fr, q) => [q[0] * fr.x[0] + q[1] * fr.x[1] + q[2] * fr.x[2], q[0] * fr.y[0] + q[1] * fr.y[1] + q[2] * fr.y[2]];

/**
 * The cut line a plane (a model point on it and its normal) makes in a view of frame { d, x, y }, drawn across the
 * view's box bbox [u0, v0, u1, v1] and a little past it: { a, b } view coordinates, or { why } when the view does not
 * see the plane edge on (its normal must be square to the way the view looks).
 */
export function planeCutLine(fr, point, normal, bbox) {
  const L = Math.hypot(...normal);
  if (!(L > 1e-9)) return { why: 'plane: its normal is [0, 0, 0]' };
  const n = normal.map((c) => c / L);
  if (Math.abs(n[0] * fr.d[0] + n[1] * fr.d[1] + n[2] * fr.d[2]) > 1e-4) return { why: 'plane: the view does not see it edge on (its normal must be square to the way the view looks); pick a view that looks along the plane, or give the cut line by two model points (through)' };
  const nv = toView(fr, n);
  const nl = Math.hypot(nv[0], nv[1]);
  const t = [-nv[1] / nl, nv[0] / nl];
  const c = toView(fr, point);
  const b = validBox(bbox) ? bbox : [c[0] - 1, c[1] - 1, c[0] + 1, c[1] + 1];
  const pad = 0.1 * Math.max(b[2] - b[0], b[3] - b[1], 1);
  // how far along t from c the line stays within the padded box
  let lo = -Infinity, hi = Infinity;
  const B = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  for (const k of [0, 1]) {
    if (Math.abs(t[k]) < 1e-12) { if (c[k] < B[k] || c[k] > B[k + 2]) return { why: 'plane: it does not pass through the view' }; continue; }
    const s1 = (B[k] - c[k]) / t[k], s2 = (B[k + 2] - c[k]) / t[k];
    lo = Math.max(lo, Math.min(s1, s2)); hi = Math.min(hi, Math.max(s1, s2));
  }
  if (!(hi > lo)) return { why: 'plane: it does not pass through the view' };
  return { a: [c[0] + t[0] * lo, c[1] + t[1] * lo], b: [c[0] + t[0] * hi, c[1] + t[1] * hi] };
}

/** Paper words for the way a section looks, as a way in view coordinates (view y runs up the paper). */
export const PAPER_WAYS = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };

/**
 * The point a section view is looked from (stored as section.toward), from its cut line a -> b (view coordinates) and
 * the way it looks `look` (view coordinates): the side opposite the way it looks, as far off the line as the line is
 * long. { toward } or { why } when the way runs along the line.
 */
export function towardOf(a, b, look) {
  const t = [b[0] - a[0], b[1] - a[1]];
  const L = Math.hypot(t[0], t[1]);
  if (!(L > 1e-9)) return { why: 'the cut line\'s two points are on each other in that view' };
  const ll = Math.hypot(look[0], look[1]);
  if (!(ll > 1e-9)) return { why: 'look: the view looks straight along that way; give a way across the cut line' };
  const nl = [-t[1] / L, t[0] / L];
  const across = (look[0] * nl[0] + look[1] * nl[1]) / ll;
  if (Math.abs(across) < 0.2) return { why: 'look: that way runs along the cut line; a section looks across its line' };
  const s = across > 0 ? -1 : 1;
  return { toward: [(a[0] + b[0]) / 2 + s * nl[0] * L, (a[1] + b[1]) / 2 + s * nl[1] * L] };
}

/** Does the segment a -> b pass through box [x0, y0, x1, y1] (grown by pad)? */
export function segHitsBox(a, b, box, pad = 0) {
  let t0 = 0, t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  for (const [k, lo, hi] of [[0, box[0] - pad, box[2] + pad], [1, box[1] - pad, box[3] + pad]]) {
    if (Math.abs(d[k]) < 1e-12) { if (a[k] < lo || a[k] > hi) return false; continue; }
    let u = (lo - a[k]) / d[k], v = (hi - a[k]) / d[k];
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * (0.118.0 c118v) Where a balloon of radius r goes beside a view: on rings round the view's box `around` (0.6 out, then
 * further), the nearest spot to `want` whose circle stays inside bounds, clear of every obstacle box and of the balloons
 * already placed (`taken`: centers), and whose leader from `target` crosses none of the `leaderAvoid` boxes (other views);
 * a spot whose leader must cross one is taken only when there is no other. -> [x, y], or null when there is no room.
 */
export function balloonSpot({ want, target, around, r = 0.18, obstacles = [], leaderAvoid = [], taken = [], bounds = null, gap = 0.06, step = 0.1 }) {
  const obs = obstacles.filter(validBox), avoid = leaderAvoid.filter(validBox);
  const clear = (p) => {
    const b = [p[0] - r, p[1] - r, p[0] + r, p[1] + r];
    if (bounds && (b[0] < bounds[0] || b[1] < bounds[1] || b[2] > bounds[2] || b[3] > bounds[3])) return false;
    if (obs.some((o) => boxesMeet(b, o, gap))) return false;
    return taken.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 2 * r + gap);
  };
  const clean = (p) => !target || !avoid.some((o) => segHitsBox(target, p, o, 0.02));
  let best = null, bd = Infinity, fallback = null, fd = Infinity;
  for (let k = 0.6; k <= 3.01; k += 0.25) {
    const R = [around[0] - k, around[1] - k, around[2] + k, around[3] + k];
    const W = R[2] - R[0], H = R[3] - R[1], P = 2 * (W + H);
    for (let s = 0; s < P; s += step) {
      const p = s < W ? [R[0] + s, R[1]] : s < W + H ? [R[2], R[1] + s - W] : s < 2 * W + H ? [R[2] - (s - W - H), R[3]] : [R[0], R[3] - (s - 2 * W - H)];
      const dist = Math.hypot(p[0] - want[0], p[1] - want[1]) + (k - 0.6) * 0.5;
      if (dist >= fd && dist >= bd) continue;
      if (!clear(p)) continue;
      if (clean(p)) { if (dist < bd) { bd = dist; best = p; } } else if (dist < fd) { fd = dist; fallback = p; }
    }
    if (best) break;
  }
  return best || fallback;
}

/**
 * (0.118.0 c118y) Balloons whose leaders cross trade places (each spot stays one a balloon fits in): every swap makes the
 * leaders shorter in all, so it ends, with no two leaders crossing. list [{t: the leader's end, o: {pos}}].
 */
export function uncross(list) {
  const cross = (a, b, c, d) => {
    const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return s(a, b, c) * s(a, b, d) < -1e-12 && s(c, d, a) * s(c, d, b) < -1e-12;
  };
  const len = (t, p) => Math.hypot(p[0] - t[0], p[1] - t[1]);
  for (let pass = 0; pass < 50; pass++) {
    let swapped = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const A = list[i], B = list[j];
        if (!cross(A.t, A.o.pos, B.t, B.o.pos)) continue;
        if (len(A.t, B.o.pos) + len(B.t, A.o.pos) >= len(A.t, A.o.pos) + len(B.t, B.o.pos) - 1e-9) continue;
        [A.o.pos, B.o.pos] = [B.o.pos, A.o.pos];
        swapped = true;
      }
    }
    if (!swapped) break;
  }
  return list;
}
