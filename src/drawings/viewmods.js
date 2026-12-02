// (0.113.0 c115d) What the new view commands do to a view, pure (Node-tested):
//   Auxiliary View  type 'aux' { parent, aux: { e: [ex, ey] the picked edge's way in the parent view, s: +1 | -1 the side
//                   it is placed on } }: looks square at the edge, along the parent's paper, third-angle (the view sits on
//                   the side it looks from), at the parent's scale and style;
//   Break View      any model view's `breaks: [{ axis: 'x' | 'y', a, b }]` (view inches, a < b): the stretch between a and
//                   b taken out, the two sides closed up to `breakGap` paper inches, `breakStyle` 'straight' | 'jagged' |
//                   'curved' break lines at the gap; a dimension across it still measures the part as it is;
//   Crop View       any model view's `cropShape: { pts: [[u, v]] }` (view inches, a closed outline): only what lies
//                   inside it is drawn (`cropShow` draws the outline);
//   Exploded View   a base view's `explode: true` (+ `trails`): the bodies pulled apart as the design's Explode sets them.
// `viewXform(X, view)` gives the view's paper mapping with its breaks and crop: P / U as xform's, plus `keep(p)` (is a view
// point drawn) and `map(polys, box)` (polylines clipped and mapped, for mapPolys).
import { frameOf } from './model.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fin = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));

// ------------------------------------------------------------------ auxiliary
/** The frame of an auxiliary view off parent frame P: { d, x, y }, or null for a bad edge. */
export function auxFrame(P, aux) {
  const e = aux?.e;
  if (!Array.isArray(e) || !fin(e[0], e[1])) return null;
  const L = Math.hypot(e[0], e[1]);
  if (!(L > 1e-9)) return null;
  const u = [e[0] / L, e[1] / L];
  const s = aux.s < 0 ? -1 : 1;
  const n = [-u[1] * s, u[0] * s]; // on the parent's paper: the way from the parent to this view
  const E = [0, 1, 2].map((k) => u[0] * P.x[k] + u[1] * P.y[k]);
  const N = [0, 1, 2].map((k) => n[0] * P.x[k] + n[1] * P.y[k]);
  // third angle: it looks from the side it is placed on; on its paper, the way back toward the parent is into the part
  const x3 = [0, 1, 2].map((k) => n[0] * -P.d[k] + u[0] * E[k]);
  return frameOf(N, x3);
}

/** The paper way an auxiliary view slides along (y down), unit. */
export function auxSlide(view) {
  const e = view?.aux?.e;
  if (!Array.isArray(e)) return null;
  const L = Math.hypot(e[0], e[1]) || 1;
  const s = view.aux.s < 0 ? -1 : 1;
  return [(-e[1] / L) * s, -(e[0] / L) * s];
}

/**
 * 0.115.0 fix: the side of the parent an auxiliary view of edge way e goes on, from words (left, right, above, below on
 * the paper, y down). -> { s: +1 | -1 } or { why } when that side is along the edge (an auxiliary view slides only
 * across its edge: an edge running left to right has its view above or below it).
 */
export function auxSideOf(e, side) {
  const dir = { left: [-1, 0], right: [1, 0], above: [0, -1], below: [0, 1] }[side];
  if (!dir) return { why: 'side: left, right, above or below the parent on the paper' };
  const L = Math.hypot(e[0], e[1]) || 1;
  const n1 = [-e[1] / L, -e[0] / L]; // the slide for s = +1 (as auxSlide)
  const c = n1[0] * dir[0] + n1[1] * dir[1];
  if (Math.abs(c) < 0.2) {
    const flat = Math.abs(e[0]) >= Math.abs(e[1]);
    return { why: `side: the edge runs ${flat ? 'left to right' : 'up and down'} in that view, so the view looking square at it goes ${flat ? 'above or below' : 'left or right of'} the parent, not ${side}` };
  }
  return { s: c > 0 ? 1 : -1 };
}

/**
 * 0.115.0 fix: how far along its slide an auxiliary view goes so it stands on the paper's drawing area, clear of the
 * title block and the other views. at0: the parent's place; slide: unit paper way; rel: the view's box about its place
 * [x0, y0, x1, y1]; bounds: [x0, y0, x1, y1] inside the border; obstacles: boxes to stay clear of (gap apart);
 * kMin: the least distance (clear of its parent); kWant: where it is asked for (k >= kMin). -> k, or null (no room).
 */
export function auxFit({ at0, slide, rel, bounds, obstacles = [], kMin, kWant = kMin, gap = 0.25, step = 0.125 }) {
  const box = (k) => { const x = at0[0] + slide[0] * k, y = at0[1] + slide[1] * k; return [x + rel[0], y + rel[1], x + rel[2], y + rel[3]]; };
  const ok = (k) => {
    const b = box(k);
    if (b[0] < bounds[0] - 1e-9 || b[1] < bounds[1] - 1e-9 || b[2] > bounds[2] + 1e-9 || b[3] > bounds[3] + 1e-9) return false;
    return obstacles.every((o) => b[2] + gap <= o[0] || o[2] + gap <= b[0] || b[3] + gap <= o[1] || o[3] + gap <= b[1]);
  };
  const want = Math.max(kMin, kWant);
  const far = Math.hypot(bounds[2] - bounds[0], bounds[3] - bounds[1]) + Math.abs(want);
  // the nearest k to the one wanted (further out first at an equal distance), never inside kMin
  for (let d = 0; d <= far; d += step) {
    if (ok(want + d)) return want + d;
    if (d > 0 && want - d >= kMin - 1e-9 && ok(want - d)) return want - d;
  }
  return null;
}

/** Which side of an edge a paper point is on, seen in the parent view: +1 / -1 (the view goes there). */
export function auxSide(e, mid, q) {
  const n = [-e[1], e[0]];
  const d = (q[0] - mid[0]) * n[0] + (q[1] - mid[1]) * n[1];
  return d < 0 ? -1 : 1;
}

// ------------------------------------------------------------------ breaks
export const BREAK_STYLES = [{ value: 'jagged', label: 'Jagged' }, { value: 'straight', label: 'Straight' }, { value: 'curved', label: 'Curved' }];
export const BREAK_GAP = 0.25;

/** A view's breaks, cleaned: sorted, positive, not overlapping. */
export function cleanBreaks(list) {
  const out = { x: [], y: [] };
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || (b.axis !== 'x' && b.axis !== 'y') || !fin(b.a, b.b)) continue;
    const a = Math.min(b.a, b.b), c = Math.max(b.a, b.b);
    if (c - a < 1e-6) continue;
    out[b.axis].push([a, c]);
  }
  for (const k of ['x', 'y']) {
    out[k].sort((p, q) => p[0] - q[0]);
    const m = [];
    for (const r of out[k]) { const l = m[m.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else m.push(r.slice()); }
    out[k] = m;
  }
  return out;
}

/** f(u): where a view coordinate lands once the bands are closed up to `G` (view inches) each. */
function squeeze(bands, G) {
  return (u) => {
    let s = u;
    for (const [a, b] of bands) {
      if (u <= a) break;
      const t = Math.min(1, (u - a) / (b - a));
      s -= Math.min(u - a, b - a) - t * G;
    }
    return s;
  };
}
function unsqueeze(f, bands, G, y) {
  // f is increasing (G > 0): bisect
  let lo = -1e6, hi = 1e6;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (f(m) < y) lo = m; else hi = m; }
  void bands; void G;
  return (lo + hi) / 2;
}

const inBand = (bands, u) => bands.some(([a, b]) => u > a + 1e-9 && u < b - 1e-9);

/** Point in polygon (even-odd). */
export function inPoly(pts, p) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Cut a polyline (flat [u, v, ...]) where it crosses the lines u = k (axis 'x') or v = k, and the crop outline's edges. */
function splitAt(pl, cuts, poly) {
  const out = [];
  for (let k = 0; k + 3 < pl.length; k += 2) {
    const a = [pl[k], pl[k + 1]], b = [pl[k + 2], pl[k + 3]];
    const ts = [0, 1];
    for (const [ax, val] of cuts) {
      const i = ax === 'x' ? 0 : 1;
      const d = b[i] - a[i];
      if (Math.abs(d) > 1e-12) { const t = (val - a[i]) / d; if (t > 1e-9 && t < 1 - 1e-9) ts.push(t); }
    }
    if (poly) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const p = poly[j], q = poly[i];
        const r = [b[0] - a[0], b[1] - a[1]], s = [q[0] - p[0], q[1] - p[1]];
        const den = r[0] * s[1] - r[1] * s[0];
        if (Math.abs(den) < 1e-14) continue;
        const t = ((p[0] - a[0]) * s[1] - (p[1] - a[1]) * s[0]) / den;
        const w = ((p[0] - a[0]) * r[1] - (p[1] - a[1]) * r[0]) / den;
        if (t > 1e-9 && t < 1 - 1e-9 && w >= -1e-9 && w <= 1 + 1e-9) ts.push(t);
      }
    }
    ts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < ts.length; i++) {
      if (ts[i + 1] - ts[i] < 1e-12) continue;
      out.push([a[0] + (b[0] - a[0]) * ts[i], a[1] + (b[1] - a[1]) * ts[i], a[0] + (b[0] - a[0]) * ts[i + 1], a[1] + (b[1] - a[1]) * ts[i + 1]]);
    }
  }
  return out;
}

/** Clip a polygon by a convex outline (Sutherland-Hodgman), points [[u, v]]. */
function clipPoly(ring, clip) {
  let out = ring;
  const area = clip.reduce((s, p, i) => { const q = clip[(i + 1) % clip.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  const sg = area >= 0 ? 1 : -1;
  for (let i = 0; i < clip.length && out.length; i++) {
    const A = clip[i], B = clip[(i + 1) % clip.length];
    const inside = (p) => sg * ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])) >= -1e-12;
    const cross = (p, q) => {
      const r = [q[0] - p[0], q[1] - p[1]], s = [B[0] - A[0], B[1] - A[1]];
      const den = r[0] * s[1] - r[1] * s[0];
      const t = Math.abs(den) < 1e-14 ? 0 : ((A[0] - p[0]) * s[1] - (A[1] - p[1]) * s[0]) / den;
      return [p[0] + r[0] * t, p[1] + r[1] * t];
    };
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k], q = inp[(k + 1) % inp.length];
      if (inside(q)) { if (!inside(p)) out.push(cross(p, q)); out.push(q); } else if (inside(p)) out.push(cross(p, q));
    }
  }
  return out;
}

/**
 * The view's paper mapping with its breaks and crop over `X` (model.js xform): null when it has neither (X is used as it
 * is). `s` the view's scale.
 */
export function viewXform(X, view) {
  if (!X || !view) return X;
  const br = cleanBreaks(view.breaks);
  const crop = Array.isArray(view.cropShape?.pts) && view.cropShape.pts.length >= 3 ? view.cropShape.pts.filter((p) => fin(p[0], p[1])) : null;
  if (!br.x.length && !br.y.length && !crop) return X;
  const gap = fin(view.breakGap) && view.breakGap > 0 ? view.breakGap : BREAK_GAP;
  const G = gap / X.s;
  const fx = squeeze(br.x, G), fy = squeeze(br.y, G);
  const c = X.c;
  const ox = fx(c[0]) - c[0], oy = fy(c[1]) - c[1];
  const sq = (p) => [fx(p[0]) - ox, fy(p[1]) - oy];
  const keep = (p) => !inBand(br.x, p[0]) && !inBand(br.y, p[1]) && (!crop || inPoly(crop, p));
  const P = (p) => X.P(sq(p));
  const U = (q) => { const m = X.U(q); return [unsqueeze(fx, br.x, G, m[0] + ox), unsqueeze(fy, br.y, G, m[1] + oy)]; };
  const cuts = [...br.x.flatMap(([a, b]) => [['x', a], ['x', b]]), ...br.y.flatMap(([a, b]) => [['y', a], ['y', b]])];
  /** Polylines cut where they leave what is drawn, the parts kept mapped to the paper. */
  const map = (list, box = null) => {
    const out = [];
    for (const pl of list || []) {
      if (!Array.isArray(pl) || pl.length < 4) continue;
      let cur = null;
      for (const s of splitAt(pl, cuts, crop)) {
        const mid = [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2];
        if (!keep(mid)) { if (cur) { out.push(cur); cur = null; } continue; }
        const a = P([s[0], s[1]]), b = P([s[2], s[3]]);
        if (cur && Math.abs(cur[cur.length - 2] - a[0]) < 1e-9 && Math.abs(cur[cur.length - 1] - a[1]) < 1e-9) cur.push(b[0], b[1]);
        else { if (cur) out.push(cur); cur = [a[0], a[1], b[0], b[1]]; }
      }
      if (cur) out.push(cur);
    }
    if (!box) return out;
    return out.filter((q) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k + 1 < q.length; k += 2) { x0 = Math.min(x0, q[k]); x1 = Math.max(x1, q[k]); y0 = Math.min(y0, q[k + 1]); y1 = Math.max(y1, q[k + 1]); } return !(x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]); });
  };
  /** Hatch loops (closed, flat): cut by the crop (convex) and taken out of a break's band. */
  const mapHatch = (list) => {
    const out = [];
    for (const pl of list || []) {
      let ring = [];
      for (let k = 0; k + 1 < pl.length; k += 2) ring.push([pl[k], pl[k + 1]]);
      if (crop) ring = clipPoly(ring, crop);
      const pieces = [ring];
      for (const [ax, val] of cuts) {
        const i = ax === 'x' ? 0 : 1;
        const n = pieces.length;
        for (let j = 0; j < n; j++) {
          const r = pieces.shift();
          const lo = clipPoly(r, i === 0 ? [[val, -1e6], [val, 1e6], [-1e6, 1e6], [-1e6, -1e6]] : [[-1e6, val], [1e6, val], [1e6, -1e6], [-1e6, -1e6]]);
          const hi = clipPoly(r, i === 0 ? [[val, -1e6], [1e6, -1e6], [1e6, 1e6], [val, 1e6]] : [[-1e6, val], [-1e6, 1e6], [1e6, 1e6], [1e6, val]]);
          if (lo.length >= 3) pieces.push(lo);
          if (hi.length >= 3) pieces.push(hi);
        }
      }
      for (const r of pieces) {
        if (r.length < 3) continue;
        const m = r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]);
        if (!keep(m)) continue;
        out.push(r.flatMap((p) => P(p)));
      }
    }
    return out;
  };
  return { ...X, P, U, keep, map, mapHatch, breaks: br, gap, crop };
}

// ------------------------------------------------------------------ break lines and the crop outline
/**
 * The break lines of a view on the paper, as symbol prims (shopsyms.js): at each side of each gap, across the view's
 * drawn extent `box` (paper [x0, y0, x1, y1]) and 0.12" past it.
 */
export function breakLinePrims(Xb, box, style = 'jagged') {
  const out = [];
  if (!Xb?.breaks || !box) return out;
  const pad = 0.12;
  const add = (p, q) => {
    // p -> q across the view; a jagged line zigzags in the middle, a curved one is an S
    const d = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(d[0], d[1]);
    if (!(L > 1e-6)) return;
    const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
    if (style === 'straight') { out.push({ t: 'l', p: [p[0], p[1], q[0], q[1]] }); return; }
    if (style === 'curved') {
      const N = 24, pts = [];
      for (let i = 0; i <= N; i++) { const t = i / N; const a = Math.sin(t * Math.PI * 2) * 0.08; pts.push([p[0] + d[0] * t + n[0] * a, p[1] + d[1] * t + n[1] * a]); }
      out.push({ t: 'p', pts, closed: false });
      return;
    }
    const m = [p[0] + d[0] / 2, p[1] + d[1] / 2], z = 0.08;
    const a = [m[0] - u[0] * z, m[1] - u[1] * z], b = [m[0] - u[0] * z / 3 + n[0] * z, m[1] - u[1] * z / 3 + n[1] * z];
    const c = [m[0] + u[0] * z / 3 - n[0] * z, m[1] + u[1] * z / 3 - n[1] * z], e = [m[0] + u[0] * z, m[1] + u[1] * z];
    out.push({ t: 'p', pts: [p, a, b, c, e, q], closed: false });
  };
  const half = (Xb.gap || BREAK_GAP) / 2;
  for (const [a, b] of Xb.breaks.x) {
    // paper x of the gap's middle: where the band's middle lands
    const xm = (Xb.P([a, 0])[0] + Xb.P([b, 0])[0]) / 2;
    for (const x of [xm - half, xm + half]) add([x, box[1] - pad], [x, box[3] + pad]);
  }
  for (const [a, b] of Xb.breaks.y) {
    const ym = (Xb.P([0, a])[1] + Xb.P([0, b])[1]) / 2;
    for (const y of [ym - half, ym + half]) add([box[0] - pad, y], [box[2] + pad, y]);
  }
  return out;
}

/** The crop outline on the paper (Show Boundary) as dashed prims. */
export function cropOutlinePrims(Xb) {
  if (!Xb?.crop) return [];
  const pts = Xb.crop.map((p) => Xb.P(p));
  return [{ t: 'p', pts, closed: true, dash: true }];
}

/** A circle or rectangle as a crop outline (view inches). */
export function cropOutline(kind, a, b) {
  if (kind === 'circle') {
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return Array.from({ length: 48 }, (_, i) => [a[0] + r * Math.cos((i / 48) * Math.PI * 2), a[1] + r * Math.sin((i / 48) * Math.PI * 2)]);
  }
  return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
}

// ------------------------------------------------------------------ exploded
/**
 * Trails of an exploded view (view inches): from where each pulled-out body sits put together to where it is drawn.
 * bodies: the view's [{ id, center }], offsets: { bodyId: [dx, dy, dz] }, frame: the view's.
 */
export function explodeTrails(bodies, offsets, frame) {
  const out = [];
  if (!frame) return out;
  for (const b of bodies || []) {
    const o = offsets?.[b.id] || offsets?.[String(b.id).split('~')[0]];
    if (!o || !Array.isArray(b.center)) continue;
    const du = dot(o, frame.x), dv = dot(o, frame.y);
    if (Math.hypot(du, dv) < 1e-6) continue;
    out.push([b.center[0] - du, b.center[1] - dv, b.center[0], b.center[1]]);
  }
  return out;
}
