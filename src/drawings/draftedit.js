// The Modify tools' geometry for the drafting entities on a sheet (pure, no DOM): move / rotate / mirror /
// scale, trim, extend, break, split with gap, lengthen, reverse, join, explode, offset, fillet, chamfer, stretch, overkill, blend,
// grips, arrays and measuring. The entities are those described in draft.js (kinds line, pline, circle, arc, ellipse, spline, point,
// xline, ray, refplane, arrow, donut, dline, breakline, matchline, insulation, region, symbol), all in one frame: points [x, y]
// with y UP, angles in radians counterclockwise, the canonical arc { c, r, a0, da } (da signed) and DXF bulges as draftgeom.js
// has them. Nothing passed in is changed: every tool returns new entities (deep copies). Bad or impossible input gives null, or
// { why: 'a short plain-English reason' } where noted, never a throw. An entity a tool only edits keeps its `id`; every NEW piece
// made from one (a trim, break, split, explode, offset or array copy) has the same fields but NO `id` (the caller gives ids).
//
//   Affine maps (similarities), M = [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f
//   M_ID the identity; mMove(v), mRotate(center, ang), mMirror(p, q) (about line pq), mScale(center, k) build maps
//   mMul(A, B) -> A after B; mApply(M, p) -> a point mapped; mLinear(M, v) -> a vector mapped (no translation)
//   mDet(M) -> the determinant (negative = mirrored); mScaleOf(M) -> |scale factor|; mAngleOf(M) -> the turn of the x axis
//   transformDraft(d, M) -> the entity mapped by M (points, directions, lengths, bulges, sweeps, flips all follow)
//
//   Cutting (an entity's path: line a -> b, arc, circle from angle 0, pline, ellipse, spline, xline / ray; others cannot be cut)
//   pathOf(d) -> { elems, closed, length } of its path, or null
//   crossParams(d, cutters) -> the sorted distances along d's path where the cutter elements cross it
//   trimDraft(d, cutters, pick) -> { keep: [entities] } with the piece round pick removed, or { why }
//   extendDraft(d, boundaries, pick) -> d with the end nearer pick carried on to the first boundary, or { why }
//   breakDraft(d, p1, p2) -> [entities] with the part between p1 and p2 removed; p1 = p2 breaks at a point
//   splitWithGap(d, p, gap) -> [entities] with a gap centered on p cut out, or { why }
//   lengthenDraft(d, end, how) -> d lengthened or shortened at 'start' | 'end' by { delta }, { total } or { percent }, or { why }
//   reverseDraft(d) -> d running the other way over the same shape
//   joinDrafts(list, tol) -> { joined, used }: touching collinear lines / arcs of one circle / chains made into one
//   explodeDraft(d, k) -> [entities] d taken apart (pline -> lines and arcs, region -> plines, dline -> lines, ...)
//
//   Making new ones
//   offsetDraft(d, dist, side) -> d offset by dist toward the point side, or null
//   filletDrafts(d1, pick1, d2, pick2, r) -> { ents: [d1', d2', arc] } two lines rounded with a radius-r arc, or { why }
//   filletPline(d, pick, r) -> the pline with the corner nearest pick rounded, or { why }
//   chamferDrafts(d1, pick1, d2, pick2, dist1, dist2) -> { ents: [d1', d2', line] } two lines chamfered, or { why }
//   blendCurve(d1, pick1, d2, pick2) -> a pline blending the ends nearer the picks along a cubic Bezier, or { why }
//   stretchDraft(d, box, v) -> d with the points inside the crossing box [x0, y0, x1, y1] moved by v
//   overkillDrafts(list, tol) -> { remove, replace }: duplicate drafting lines dropped, overlapping collinear ones merged
//
//   Grips and arrays
//   gripsOf(d) -> [{ key, p, kind }] the grips shown (line: a, b, mid; pline: v0.. and m0..; circle: c, q0..q3; ...)
//   applyGrip(d, key, p) -> d with that grip dragged to p
//   arrayRect(d, rows, cols, dx, dy) -> [entities] the rows x cols grid of copies, the original's place left out
//   arrayPolar(d, center, count, fill, rotate) -> [entities] count - 1 copies turned about center over fill (default a full turn)
//   arrayPath(d, elems, count, align) -> [entities] count copies along the path elems, turned to its direction when align
//
//   Measuring
//   measureLength(d) -> its path length (0 when it has none); measureArea(loops) -> { area (even-odd), perimeter } of closed loops
//   angleAt(a, vertex, b) -> the angle a-vertex-b in radians (0..PI)
import {
  arcFromBulge, arcPoint, arc3, polyElems, polyPts, offsetPoly, nearestOnElem, intersectElems, pointsAlong, elemsLength,
  filletArc, splinePts, ellipsePts, ellipseFrom3,
} from './draftgeom.js';
import { draftGeom } from './draft.js';

const EPS = 1e-9;
const TAU = 2 * Math.PI;
const BIG = 1e5; // an xline's / ray's reach on its path
const isNum = Number.isFinite;
const okPt = (p) => Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]);
const okM = (M) => Array.isArray(M) && M.length === 6 && M.every(isNum);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (v) => Math.hypot(v[0], v[1]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (v) => { const l = len(v); return l < EPS ? null : [v[0] / l, v[1] / l]; };
const leftN = (u) => [-u[1], u[0]];
const angOf = (v) => Math.atan2(v[1], v[0]);
const mod2 = (a) => { const m = a % TAU; return m < 0 ? m + TAU : m; };
const at = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
const neg0 = (b) => (b ? -b : 0);
const clone = (o) => JSON.parse(JSON.stringify(o));
const cp = (p) => [p[0], p[1]];

// A deep copy without its id, with `patch` laid over it and the `drop` fields removed (a NEW piece made from d).
function derive(d, patch, drop) {
  const e = clone(d);
  delete e.id;
  for (const k of drop || []) delete e[k];
  return Object.assign(e, patch || {});
}

// A deep copy (keeping its id) with `patch` laid over it (d edited).
function modify(d, patch) {
  return Object.assign(clone(d), patch || {});
}

const LINEY = new Set(['line', 'arrow', 'matchline', 'refplane', 'breakline']);
const LINEISH = new Set(['line', 'arrow', 'matchline']);
const LINE_ONLY_KEYS = ['a', 'b', 'ends', 'head', 'size', 'text', 'name'];

// ---------------------------------------------------------------------------------------------------------- affine maps

/** The identity map. */
export const M_ID = Object.freeze([1, 0, 0, 1, 0, 0]);

/**
 * A move by v.
 * @param {number[]} v
 * @returns {number[]|null} M = [a, b, c, d, e, f]
 */
export function mMove(v) {
  return okPt(v) ? [1, 0, 0, 1, v[0], v[1]] : null;
}

/**
 * A turn of ang radians counterclockwise about center.
 * @param {number[]} center
 * @param {number} ang
 * @returns {number[]|null}
 */
export function mRotate(center, ang) {
  if (!okPt(center) || !isNum(ang)) return null;
  const c = Math.cos(ang), s = Math.sin(ang);
  return [c, s, -s, c, center[0] - (c * center[0] - s * center[1]), center[1] - (s * center[0] + c * center[1])];
}

/**
 * A mirror about the line through p and q.
 * @param {number[]} p
 * @param {number[]} q
 * @returns {number[]|null} null when p equals q
 */
export function mMirror(p, q) {
  if (!okPt(p) || !okPt(q) || dist(p, q) < EPS) return null;
  const th = angOf(sub(q, p));
  const c2 = Math.cos(2 * th), s2 = Math.sin(2 * th);
  return [c2, s2, s2, -c2, p[0] - (c2 * p[0] + s2 * p[1]), p[1] - (s2 * p[0] - c2 * p[1])];
}

/**
 * A uniform scale by k about center (negative k also turns by a half turn).
 * @param {number[]} center
 * @param {number} k
 * @returns {number[]|null}
 */
export function mScale(center, k) {
  if (!okPt(center) || !isNum(k)) return null;
  return [k, 0, 0, k, center[0] * (1 - k), center[1] * (1 - k)];
}

/**
 * The map A after B (B is applied first).
 * @param {number[]} A
 * @param {number[]} B
 * @returns {number[]|null}
 */
export function mMul(A, B) {
  if (!okM(A) || !okM(B)) return null;
  return [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}

/**
 * A point mapped.
 * @param {number[]} M
 * @param {number[]} p
 * @returns {number[]|null}
 */
export function mApply(M, p) {
  if (!okM(M) || !okPt(p)) return null;
  return [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];
}

/**
 * A vector mapped by the linear part only (no translation).
 * @param {number[]} M
 * @param {number[]} v
 * @returns {number[]|null}
 */
export function mLinear(M, v) {
  if (!okM(M) || !okPt(v)) return null;
  return [M[0] * v[0] + M[2] * v[1], M[1] * v[0] + M[3] * v[1]];
}

/**
 * The determinant of the linear part (negative when the map mirrors).
 * @param {number[]} M
 * @returns {number|null}
 */
export function mDet(M) {
  return okM(M) ? M[0] * M[3] - M[1] * M[2] : null;
}

/**
 * The scale factor of a similarity (always positive).
 * @param {number[]} M
 * @returns {number|null}
 */
export function mScaleOf(M) {
  return okM(M) ? Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) : null;
}

/**
 * The angle the map turns the x axis to.
 * @param {number[]} M
 * @returns {number|null}
 */
export function mAngleOf(M) {
  return okM(M) ? Math.atan2(M[1], M[0]) : null;
}

/**
 * An entity mapped by M. Points, directions (xline / ray `dir` unit length, ellipse `ax` by the linear part) and lengths (circle /
 * arc r, donut r0 / r1, dline / insulation w, symbol size and len, arrow / breakline size) follow it. When M mirrors: pline /
 * region bulges negate, an arc sweeps the other way (its a0 stays the angle of its mapped start point), an ellipse's partial range
 * (t0, t1) becomes (-t1, -t0), a symbol's flip toggles and a dline's left / right swap. A symbol's ang is the angle of its mapped
 * x axis (degrees).
 * @param {object} d a drafting entity
 * @param {number[]} M
 * @returns {object|null} a new entity (it keeps the id); null for bad input
 */
export function transformDraft(d, M) {
  if (!d || typeof d !== 'object' || !okM(M)) return null;
  const e = clone(d);
  const k = mScaleOf(M), mirrored = mDet(M) < 0;
  const arcStart = d.kind === 'arc' && okPt(d.c) && isNum(d.r) && isNum(d.a0) ? at(d.c, d.r, d.a0) : null;
  for (const key of ['a', 'b', 'c', 'p', 'at']) if (okPt(e[key])) e[key] = mApply(M, e[key]);
  if (Array.isArray(e.pts)) e.pts = e.pts.map((p) => (okPt(p) ? mApply(M, p) : p));
  if (Array.isArray(e.loops)) {
    for (const L of e.loops) {
      if (!L) continue;
      if (Array.isArray(L.pts)) L.pts = L.pts.map((p) => (okPt(p) ? mApply(M, p) : p));
      if (mirrored && Array.isArray(L.bulges)) L.bulges = L.bulges.map(neg0);
    }
  }
  if ((d.kind === 'xline' || d.kind === 'ray') && okPt(d.dir)) {
    const v = unit(mLinear(M, d.dir));
    if (v) e.dir = v;
  }
  const scaled = {
    circle: ['r'], arc: ['r'], donut: ['r0', 'r1'], dline: ['w'], insulation: ['w'], symbol: ['size', 'len'], arrow: ['size'],
    breakline: ['size'],
  }[d.kind] || [];
  for (const key of scaled) if (isNum(e[key])) e[key] = e[key] * k;
  if (mirrored && Array.isArray(e.bulges)) e.bulges = e.bulges.map(neg0);
  if (d.kind === 'arc' && arcStart && okPt(e.c)) {
    const s = mApply(M, arcStart);
    e.a0 = angOf(sub(s, e.c));
    if (mirrored && isNum(e.da)) e.da = -e.da;
  }
  if (d.kind === 'ellipse') {
    if (okPt(d.ax)) e.ax = mLinear(M, d.ax);
    if (mirrored && isNum(d.t0) && isNum(d.t1)) { e.t0 = -d.t1; e.t1 = -d.t0; }
  }
  if (d.kind === 'symbol') {
    const a = ((isNum(d.ang) ? d.ang : 0) * Math.PI) / 180;
    const v = mLinear(M, [Math.cos(a), Math.sin(a)]);
    e.ang = (angOf(v) * 180) / Math.PI;
    if (mirrored) e.flip = !d.flip;
  }
  if (d.kind === 'dline' && mirrored) {
    if (d.just === 'left') e.just = 'right';
    else if (d.just === 'right') e.just = 'left';
  }
  return e;
}

// ---------------------------------------------------------------------------------------------------------- path helpers

function elemLen(el) {
  if (el.t === 'line') return dist(el.a, el.b);
  if (el.t === 'arc') return el.r * Math.abs(el.da);
  return TAU * el.r;
}

function startPt(el) {
  return el.t === 'line' ? el.a : at(el.c, el.r, el.t === 'circle' ? 0 : el.a0);
}

function endPt(el) {
  return el.t === 'line' ? el.b : at(el.c, el.r, el.t === 'circle' ? TAU : el.a0 + el.da);
}

// the point a distance s along one element (a circle starts at angle 0 and runs counterclockwise)
function pointAt(el, s) {
  if (el.t === 'line') { const u = unit(sub(el.b, el.a)); return add(el.a, mul(u, s)); }
  const sg = el.t === 'circle' || el.da > 0 ? 1 : -1;
  return at(el.c, el.r, (el.t === 'circle' ? 0 : el.a0) + (sg * s) / el.r);
}

// the part of an element from distance u0 to u1 along it
function subElem(el, u0, u1) {
  const L = elemLen(el);
  if (el.t === 'line') {
    const u = unit(sub(el.b, el.a));
    return { t: 'line', a: u0 <= EPS ? el.a : add(el.a, mul(u, u0)), b: u1 >= L - EPS ? el.b : add(el.a, mul(u, u1)) };
  }
  if (el.t === 'circle') return { t: 'arc', c: el.c, r: el.r, a0: u0 / el.r, da: (u1 - u0) / el.r };
  const sg = el.da > 0 ? 1 : -1;
  return { t: 'arc', c: el.c, r: el.r, a0: el.a0 + (sg * u0) / el.r, da: (sg * (u1 - u0)) / el.r };
}

function lineChain(pts, closed) {
  const out = [], n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if (dist(a, b) >= EPS) out.push({ t: 'line', a, b });
  }
  return out;
}

const bulgesOf = (d) => (d.pts || []).map((_, i) => (Array.isArray(d.bulges) && isNum(d.bulges[i]) ? d.bulges[i] : 0));

// An entity's cuttable path with its extras: { elems, closed, length, pts? (sampled kinds), tOf? (an ellipse's parameter at a distance) }.
function pathInfo(d) {
  if (!d || typeof d !== 'object') return null;
  let info = null;
  if (LINEY.has(d.kind)) {
    if (!okPt(d.a) || !okPt(d.b) || dist(d.a, d.b) < EPS) return null;
    info = { elems: [{ t: 'line', a: d.a, b: d.b }], closed: false };
  } else if (d.kind === 'arc') {
    if (!okPt(d.c) || !(d.r > EPS) || !isNum(d.a0) || !isNum(d.da) || Math.abs(d.da) < 1e-9) return null;
    info = { elems: [{ t: 'arc', c: d.c, r: d.r, a0: d.a0, da: Math.max(-TAU, Math.min(TAU, d.da)) }], closed: false };
  } else if (d.kind === 'circle') {
    if (!okPt(d.c) || !(d.r > EPS)) return null;
    info = { elems: [{ t: 'circle', c: d.c, r: d.r }], closed: true };
  } else if (d.kind === 'pline') {
    if (!Array.isArray(d.pts) || d.pts.length < 2 || !d.pts.every(okPt)) return null;
    const elems = polyElems({ pts: d.pts, bulges: bulgesOf(d), closed: !!d.closed });
    if (!elems || !elems.length) return null;
    info = { elems, closed: !!d.closed };
  } else if (d.kind === 'ellipse') {
    if (!okPt(d.c) || !okPt(d.ax) || len(d.ax) < EPS || !(d.ratio > 0)) return null;
    const e = { c: d.c, ax: d.ax, ratio: Math.min(1, d.ratio) };
    const full = !(isNum(d.t0) && isNum(d.t1));
    const t0 = full ? 0 : d.t0;
    let t1 = full ? TAU : d.t1;
    while (t1 <= t0) t1 += TAU;
    const n = Math.max(8, Math.ceil((144 * (t1 - t0)) / TAU));
    let pts = ellipsePts(e, t0, t1, n);
    if (!pts) return null;
    if (full) pts = pts.slice(0, -1);
    const elems = lineChain(pts, full);
    if (!elems.length) return null;
    info = { elems, closed: full, pts, ell: { t0, dt: (t1 - t0) / n } };
  } else if (d.kind === 'spline') {
    if (!Array.isArray(d.pts) || !d.pts.every(okPt)) return null;
    let pts = splinePts(d.pts, !!d.closed);
    if (!pts || pts.length < 2) return null;
    if (d.closed && pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < EPS) pts = pts.slice(0, -1);
    const elems = lineChain(pts, !!d.closed);
    if (!elems.length) return null;
    info = { elems, closed: !!d.closed, pts };
  } else if (d.kind === 'xline' || d.kind === 'ray') {
    const u = okPt(d.dir) ? unit(d.dir) : null;
    if (!okPt(d.p) || !u) return null;
    info = { elems: [{ t: 'line', a: d.kind === 'ray' ? d.p : sub(d.p, mul(u, BIG)), b: add(d.p, mul(u, BIG)) }], closed: false, u };
  } else return null;
  info.length = elemsLength(info.elems);
  if (!(info.length > EPS)) return null;
  if (info.ell) {
    const cum = [0];
    for (const el of info.elems) cum.push(cum[cum.length - 1] + elemLen(el));
    const { t0, dt } = info.ell;
    const T = info.length;
    info.tOf = (s) => {
      if (info.closed && s > T) return info.tOf(s - T) + TAU;
      const x = Math.max(0, Math.min(T, s));
      let i = 0;
      while (i < info.elems.length - 1 && x > cum[i + 1]) i++;
      const seg = cum[i + 1] - cum[i];
      return t0 + (i + (seg > 0 ? (x - cum[i]) / seg : 0)) * dt;
    };
  }
  return info;
}

// the nearest point of the path to q: { s (distance along the path), p, d }
function nearestParam(info, q) {
  let best = null, acc = 0;
  for (const el of info.elems) {
    const L = elemLen(el);
    const n = nearestOnElem(el, q);
    if (n && (!best || n.d < best.d)) best = { s: acc + (el.t === 'circle' ? n.u * L : n.u * L), p: n.p, d: n.d };
    acc += L;
  }
  return best;
}

// the sorted distinct crossing distances (a closed path counts one at its start as 0)
function crossOn(info, cutters) {
  const raw = [], T = info.length;
  let acc = 0;
  for (const el of info.elems) {
    const L = elemLen(el);
    for (const c of Array.isArray(cutters) ? cutters : []) {
      let pts = [];
      try { pts = intersectElems(el, c) || []; } catch { pts = []; }
      for (const p of pts) {
        const n = nearestOnElem(el, p);
        if (n) raw.push(acc + n.u * L);
      }
    }
    acc += L;
  }
  const out = [];
  for (let s of raw.sort((x, y) => x - y)) {
    if (info.closed) { if (s >= T - EPS) s = 0; } else if (s <= EPS || s >= T - EPS) continue;
    out.push(s);
  }
  out.sort((x, y) => x - y);
  return out.filter((s, i) => i === 0 || s - out[i - 1] > 1e-8);
}

function sliceRange(elems, a, b) {
  const out = [];
  let acc = 0;
  for (const el of elems) {
    const L = elemLen(el);
    const lo = Math.max(a, acc), hi = Math.min(b, acc + L);
    if (hi - lo > EPS) out.push(subElem(el, lo - acc, hi - acc));
    acc += L;
  }
  return out;
}

// the elements from distance s0 to s1 along the path (a closed path wraps past its start)
function sliceElems(info, s0, s1) {
  const T = info.length;
  if (info.closed) {
    while (s0 >= T - EPS) { s0 -= T; s1 -= T; }
    while (s0 < 0) { s0 += T; s1 += T; }
    if (s1 > T) return [...sliceRange(info.elems, s0, T), ...sliceRange(info.elems, 0, s1 - T)];
  }
  return sliceRange(info.elems, Math.max(0, s0), Math.min(T, s1));
}

// consecutive elements as a pline's points and bulges
function chainToPoly(chain) {
  const pts = [cp(startPt(chain[0]))], bulges = [];
  for (const el of chain) {
    bulges.push(el.t === 'arc' ? Math.tan(el.da / 4) : 0);
    pts.push(cp(endPt(el)));
  }
  bulges.push(0);
  return { pts, bulges };
}

// The piece of d's path from distance s0 to s1 as an entity of d's own sort (a NEW piece, no id), or null.
function buildPiece(d, info, s0, s1) {
  const T = info.length;
  if (s1 - s0 < EPS) return null;
  if (d.kind === 'circle') {
    while (s0 >= T) { s0 -= T; s1 -= T; }
    return derive(d, { kind: 'arc', a0: s0 / d.r, da: (s1 - s0) / d.r });
  }
  if (d.kind === 'ellipse') return derive(d, { t0: info.tOf(s0), t1: info.tOf(s1) });
  if (d.kind === 'xline' || d.kind === 'ray') {
    const u = info.u, o = info.elems[0].a;
    const P0 = add(o, mul(u, s0)), P1 = add(o, mul(u, s1));
    if (d.kind === 'xline') {
      if (s0 <= EPS) return derive(d, { kind: 'ray', p: P1, dir: mul(u, -1) });
      if (s1 >= T - EPS) return derive(d, { kind: 'ray', p: P0, dir: cp(u) });
      return derive(d, { kind: 'line', a: P0, b: P1 }, ['p', 'dir']);
    }
    if (s1 >= T - EPS) return derive(d, { p: P0, dir: cp(u) });
    return derive(d, { kind: 'line', a: P0, b: P1 }, ['p', 'dir']);
  }
  const chain = sliceElems(info, s0, s1);
  if (!chain.length) return null;
  if (LINEY.has(d.kind)) return derive(d, { a: cp(startPt(chain[0])), b: cp(endPt(chain[chain.length - 1])) });
  if (d.kind === 'arc') return derive(d, { c: cp(chain[0].c), r: chain[0].r, a0: chain[0].a0, da: chain[0].da });
  const poly = chainToPoly(chain);
  if (d.kind === 'pline') return derive(d, { pts: poly.pts, bulges: poly.bulges, closed: false }, ['shape']);
  return derive(d, { kind: 'pline', pts: poly.pts, bulges: poly.bulges, closed: false }); // spline
}

const piecesOf = (d, info, ranges) => ranges.map(([a, b]) => buildPiece(d, info, a, b)).filter(Boolean);

// ---------------------------------------------------------------------------------------------------------- cutting

/**
 * The path of an entity as draftgeom path elements: line a -> b; an arc from a0 through da; a circle from angle 0
 * counterclockwise; a pline along its points (closing segment too when closed); an ellipse along its parameter and a spline along
 * its sampled points (as short lines); an xline / ray along dir (to 1e5 units either way); an arrow, matchline, refplane and
 * breakline as the line a -> b. Other kinds cannot be cut.
 * @param {object} d
 * @returns {{elems: object[], closed: boolean, length: number}|null}
 */
export function pathOf(d) {
  const info = pathInfo(d);
  return info ? { elems: info.elems, closed: info.closed, length: info.length } : null;
}

/**
 * The distances along d's path (0..length, sorted) where the cutter elements cross it. A crossing at an open path's own end is
 * left out; a closed path's start counts (as 0).
 * @param {object} d
 * @param {object[]} cutters draftgeom path elements (line / arc / circle) in the same frame
 * @returns {number[]}
 */
export function crossParams(d, cutters) {
  const info = pathInfo(d);
  return info ? crossOn(info, cutters) : [];
}

/**
 * Trim: the piece of d round `pick` (its nearest point on the path), between the nearest crossing on each side, is removed;
 * with no crossing on one side the piece runs to that end. A closed path needs two crossings. A circle becomes an arc, a closed
 * pline an open pline starting just after the removed piece, a full ellipse a partial one, a spline a pline of its sampled points,
 * an xline rays, a ray a line (and a ray beyond). Pieces have no id.
 * @param {object} d
 * @param {object[]} cutters path elements
 * @param {number[]} pick
 * @returns {{keep: object[]}|{why: string}}
 */
export function trimDraft(d, cutters, pick) {
  const info = pathInfo(d);
  if (!info) return { why: 'That cannot be trimmed' };
  if (!okPt(pick)) return { why: 'Pick the piece to trim' };
  const cps = crossOn(info, cutters), T = info.length;
  const sp = nearestParam(info, pick).s;
  const i = cps.filter((c) => c <= sp).length; // cps[i - 1] is just before the pick, cps[i] just after
  let ranges;
  if (info.closed) {
    if (cps.length < 2) return { why: 'It needs two cutting edges to be cut' };
    ranges = i === 0 || i === cps.length ? [[cps[0], cps[cps.length - 1]]] : [[cps[i], cps[i - 1] + T]];
  } else {
    if (!cps.length) return { why: 'Nothing cuts it there' };
    ranges = [];
    if (i > 0) ranges.push([0, cps[i - 1]]);
    if (i < cps.length) ranges.push([cps[i], T]);
  }
  const keep = piecesOf(d, info, ranges);
  return keep.length ? { keep } : { why: 'Nothing is left' };
}

// A line or arc element carried on past one end to the first boundary it meets: the new element, or null.
function extendElem(el, which, bounds) {
  if (el.t === 'line') {
    const end = which === 'end' ? el.b : el.a;
    const u = unit(sub(which === 'end' ? el.b : el.a, which === 'end' ? el.a : el.b));
    const probe = { t: 'line', a: end, b: add(end, mul(u, 1e6)) };
    let best = Infinity;
    for (const b of bounds) {
      let pts = [];
      try { pts = intersectElems(probe, b) || []; } catch { pts = []; }
      for (const p of pts) { const s = dot(sub(p, end), u); if (s > 1e-9 && s < best) best = s; }
    }
    if (!isNum(best) || best === Infinity) return null;
    const P = add(end, mul(u, best));
    return which === 'end' ? { t: 'line', a: el.a, b: P } : { t: 'line', a: P, b: el.b };
  }
  const sg = el.da > 0 ? 1 : -1, A = Math.abs(el.da);
  const endAng = which === 'end' ? el.a0 + el.da : el.a0;
  const dirSg = which === 'end' ? sg : -sg;
  const circle = { t: 'circle', c: el.c, r: el.r };
  let best = Infinity;
  for (const b of bounds) {
    let pts = [];
    try { pts = intersectElems(circle, b) || []; } catch { pts = []; }
    for (const p of pts) {
      const delta = mod2(dirSg * (angOf(sub(p, el.c)) - endAng));
      if (delta > 1e-9 && delta < TAU - 1e-9 && A + delta <= TAU - 1e-9 && delta < best) best = delta;
    }
  }
  if (best === Infinity) return null;
  return which === 'end'
    ? { t: 'arc', c: el.c, r: el.r, a0: el.a0, da: sg * (A + best) }
    : { t: 'arc', c: el.c, r: el.r, a0: el.a0 - sg * best, da: sg * (A + best) };
}

/**
 * Extend: the end of d nearer to `pick` is carried on along its own line (a line, an arrow, a match line, an open pline's
 * straight end segment) or its own circle (an arc, a pline's arc end segment) to the first boundary element it meets beyond that
 * end. A pline's arc segment gets its bulge recomputed.
 * @param {object} d
 * @param {object[]} boundaries path elements
 * @param {number[]} pick
 * @returns {object|{why: string}} the extended entity (it keeps the id), or { why }
 */
export function extendDraft(d, boundaries, pick) {
  if (!d || !okPt(pick)) return { why: 'Pick the end to extend' };
  const B = Array.isArray(boundaries) ? boundaries : [];
  const none = { why: 'It meets nothing that way' };
  if (LINEISH.has(d.kind)) {
    if (!okPt(d.a) || !okPt(d.b) || dist(d.a, d.b) < EPS) return { why: 'That cannot be extended' };
    const which = dist(pick, d.a) < dist(pick, d.b) ? 'start' : 'end';
    const el = extendElem({ t: 'line', a: d.a, b: d.b }, which, B);
    return el ? modify(d, which === 'start' ? { a: cp(el.a) } : { b: cp(el.b) }) : none;
  }
  if (d.kind === 'arc') {
    const info = pathInfo(d);
    if (!info) return { why: 'That cannot be extended' };
    const e0 = info.elems[0];
    const which = dist(pick, startPt(e0)) < dist(pick, endPt(e0)) ? 'start' : 'end';
    const el = extendElem(e0, which, B);
    return el ? modify(d, { a0: el.a0, da: el.da }) : none;
  }
  if (d.kind === 'pline') {
    if (d.closed) return { why: 'A closed polyline has no end to extend' };
    if (!Array.isArray(d.pts) || d.pts.length < 2 || !d.pts.every(okPt)) return { why: 'That cannot be extended' };
    const n = d.pts.length, bulges = bulgesOf(d);
    const which = dist(pick, d.pts[0]) < dist(pick, d.pts[n - 1]) ? 'start' : 'end';
    const si = which === 'end' ? n - 2 : 0; // the end segment
    const p = d.pts[si], q = d.pts[si + 1];
    const arc = arcFromBulge(p, q, bulges[si]);
    const el = extendElem(arc ? { t: 'arc', c: arc.c, r: arc.r, a0: arc.a0, da: arc.da } : { t: 'line', a: p, b: q }, which, B);
    if (!el) return none;
    const pts = d.pts.map(cp);
    if (which === 'end') pts[n - 1] = cp(endPt(el)); else pts[0] = cp(startPt(el));
    bulges[si] = el.t === 'arc' ? Math.tan(el.da / 4) : 0;
    return modify(d, { pts, bulges });
  }
  return { why: 'That kind cannot be extended' };
}

/**
 * Break: the part of d's path between the points nearest p1 and p2 is removed. A circle (or any closed path) loses the part
 * from p1 forward (counterclockwise) to p2, the rest left as one piece. With p1 equal to p2 (within 1e-9) it breaks at a point into two
 * pieces meeting there (a closed path cannot be). Pieces have no id.
 * @param {object} d
 * @param {number[]} p1
 * @param {number[]} p2
 * @returns {object[]|{why: string}}
 */
export function breakDraft(d, p1, p2) {
  const info = pathInfo(d);
  if (!info) return { why: 'That cannot be broken' };
  if (!okPt(p1) || !okPt(p2)) return { why: 'Pick two points' };
  const T = info.length;
  const s1 = nearestParam(info, p1).s, s2 = nearestParam(info, p2).s;
  let ranges;
  if (dist(p1, p2) < EPS || Math.abs(s1 - s2) < EPS) {
    if (info.closed) return { why: 'A closed shape cannot be broken at one point' };
    if (s1 <= EPS || s1 >= T - EPS) return { why: 'Nothing to break there' };
    ranges = [[0, s1], [s1, T]];
  } else if (info.closed) {
    ranges = [s2 > s1 ? [s2, s1 + T] : [s2, s1]];
  } else {
    const lo = Math.min(s1, s2), hi = Math.max(s1, s2);
    ranges = [];
    if (lo > EPS) ranges.push([0, lo]);
    if (hi < T - EPS) ranges.push([hi, T]);
  }
  const out = piecesOf(d, info, ranges);
  return out.length ? out : { why: 'Nothing is left' };
}

/**
 * Split with Gap: a gap of length `gap` centered on the point of d's path nearest p is removed. Pieces have no id.
 * @param {object} d
 * @param {number[]} p
 * @param {number} gap shorter than the path
 * @returns {object[]|{why: string}}
 */
export function splitWithGap(d, p, gap) {
  const info = pathInfo(d);
  if (!info) return { why: 'That cannot be split' };
  if (!okPt(p)) return { why: 'Pick a point to split at' };
  if (!isNum(gap) || gap <= 0) return { why: 'The gap must be more than nothing' };
  const T = info.length;
  if (gap >= T - EPS) return { why: 'The gap must be shorter than the line' };
  const s = nearestParam(info, p).s;
  let ranges;
  if (info.closed) {
    const a = (((s - gap / 2) % T) + T) % T; // start of the gap, 0..T
    ranges = [[a + gap, a + T]];
  } else {
    ranges = [];
    if (s - gap / 2 > EPS) ranges.push([0, s - gap / 2]);
    if (s + gap / 2 < T - EPS) ranges.push([s + gap / 2, T]);
  }
  const out = piecesOf(d, info, ranges);
  return out.length ? out : { why: 'Nothing is left' };
}

// A line or arc element with delta added to its length at one end: the new element or { why }.
function resizeElem(el, which, delta) {
  if (el.t === 'line') {
    const L = dist(el.a, el.b), nl = L + delta;
    if (!(nl >= 1e-6)) return { why: 'It would be too short' };
    const u = unit(sub(el.b, el.a));
    return which === 'end' ? { t: 'line', a: el.a, b: add(el.a, mul(u, nl)) } : { t: 'line', a: sub(el.b, mul(u, nl)), b: el.b };
  }
  const sg = el.da > 0 ? 1 : -1, nl = el.r * Math.abs(el.da) + delta;
  if (!(nl >= 1e-6)) return { why: 'It would be too short' };
  const sweep = nl / el.r;
  if (sweep > TAU - 1e-9) return { why: 'An arc cannot go past a full turn' };
  return which === 'end'
    ? { t: 'arc', c: el.c, r: el.r, a0: el.a0, da: sg * sweep }
    : { t: 'arc', c: el.c, r: el.r, a0: el.a0 + el.da - sg * sweep, da: sg * sweep };
}

/**
 * Lengthen or shorten d at one end: a line along its direction, an arc along its circle (its sweep changes), an
 * open pline at that end's segment (straight or arc). how: { delta } (positive longer, negative shorter), { total } (the new total
 * length) or { percent } (100 = unchanged). Never shorter than 1e-6; an arc never past a full turn.
 * @param {object} d
 * @param {string} end 'start' or 'end'
 * @param {{delta?: number, total?: number, percent?: number}} how
 * @returns {object|{why: string}} the changed entity (it keeps the id), or { why }
 */
export function lengthenDraft(d, end, how) {
  if (end !== 'start' && end !== 'end') return { why: 'Say which end' };
  const info = pathInfo(d);
  if (!info || !(LINEISH.has(d.kind) || d.kind === 'arc' || d.kind === 'pline' || d.kind === 'refplane' || d.kind === 'breakline')) {
    return { why: 'That cannot be lengthened' };
  }
  if (d.kind === 'pline' && d.closed) return { why: 'A closed polyline has no end to lengthen' };
  const L = info.length;
  let delta;
  if (how && isNum(how.delta)) delta = how.delta;
  else if (how && isNum(how.total)) delta = how.total - L;
  else if (how && isNum(how.percent)) { if (how.percent <= 0) return { why: 'The percent must be above 0' }; delta = (L * how.percent) / 100 - L; }
  else return { why: 'Say how: delta, total or percent' };
  if (d.kind === 'arc') {
    const el = resizeElem(info.elems[0], end, delta);
    return el.why ? el : modify(d, { a0: el.a0, da: el.da });
  }
  if (d.kind === 'pline') {
    const n = d.pts.length, bulges = bulgesOf(d);
    const si = end === 'end' ? n - 2 : 0;
    const p = d.pts[si], q = d.pts[si + 1];
    const arc = arcFromBulge(p, q, bulges[si]);
    const el = resizeElem(arc ? { t: 'arc', c: arc.c, r: arc.r, a0: arc.a0, da: arc.da } : { t: 'line', a: p, b: q }, end, delta);
    if (el.why) return el;
    const pts = d.pts.map(cp);
    if (end === 'end') pts[n - 1] = cp(endPt(el)); else pts[0] = cp(startPt(el));
    bulges[si] = el.t === 'arc' ? Math.tan(el.da / 4) : 0;
    return modify(d, { pts, bulges });
  }
  const el = resizeElem(info.elems[0], end, delta);
  return el.why ? el : modify(d, end === 'end' ? { b: cp(el.b) } : { a: cp(el.a) });
}

// a pline's points and bulges run backwards (open: the last bulge stays 0)
function reversePoly(pts, bulges, closed) {
  const n = pts.length;
  const rp = pts.map(cp).reverse();
  const rb = rp.map((_, j) => (closed || j < n - 1 ? neg0(bulges[(n - 2 - j + n) % n]) : 0));
  return { pts: rp, bulges: rb };
}

/**
 * The entity running the other way over the same shape: a line's (and arrow's) a and b swapped; a pline's points reversed with its
 * bulges reversed in order and negated; an arc (a0 + da, -da); a spline's points reversed. Others come back as copies.
 * @param {object} d
 * @returns {object|null} (it keeps the id)
 */
export function reverseDraft(d) {
  if (!d || typeof d !== 'object') return null;
  const e = clone(d);
  if ((d.kind === 'line' || d.kind === 'arrow') && okPt(d.a) && okPt(d.b)) { e.a = cp(d.b); e.b = cp(d.a); }
  else if (d.kind === 'pline' && Array.isArray(d.pts) && d.pts.every(okPt)) {
    const r = reversePoly(d.pts, bulgesOf(d), !!d.closed);
    e.pts = r.pts;
    e.bulges = r.bulges;
  } else if (d.kind === 'arc' && isNum(d.a0) && isNum(d.da)) { e.a0 = d.a0 + d.da; e.da = -d.da; }
  else if (d.kind === 'spline' && Array.isArray(d.pts)) e.pts = d.pts.map(cp).reverse();
  return e;
}

// ---------------------------------------------------------------------------------------------------------- join

const sameView = (a, b) => (a.view || null) === (b.view || null);

// Two collinear lines that touch or overlap as one line (along the first's direction), or null.
function mergeLines(l1, l2, t) {
  const u = unit(sub(l1.b, l1.a));
  if (!u) return null;
  const L1 = dist(l1.a, l1.b);
  if (Math.abs(cross(u, sub(l2.a, l1.a))) > t || Math.abs(cross(u, sub(l2.b, l1.a))) > t) return null;
  const q0 = dot(sub(l2.a, l1.a), u), q1 = dot(sub(l2.b, l1.a), u);
  const lo2 = Math.min(q0, q1), hi2 = Math.max(q0, q1);
  if (Math.max(0, lo2) > Math.min(L1, hi2) + t) return null;
  const lo = Math.min(0, lo2), hi = Math.max(L1, hi2);
  return { a: lo === 0 ? cp(l1.a) : add(l1.a, mul(u, lo)), b: hi === L1 ? cp(l1.b) : add(l1.a, mul(u, hi)) };
}

// Two arcs of one circle that touch or overlap as one arc (the first's way round), a full circle, or null.
function mergeArcs(e1, e2, t) {
  if (dist(e1.c, e2.c) > t || Math.abs(e1.r - e2.r) > t) return null;
  const s1 = e1.da > 0 ? e1.a0 : e1.a0 + e1.da, l1 = Math.abs(e1.da);
  const s2 = e2.da > 0 ? e2.a0 : e2.a0 + e2.da, l2 = Math.abs(e2.da);
  const tolA = t / e1.r;
  const o12 = mod2(s2 - s1);
  let start, length;
  if (o12 <= l1 + tolA) { start = s1; length = Math.max(l1, o12 + l2); }
  else {
    const o21 = mod2(s1 - s2);
    if (o21 > l2 + tolA) return null;
    start = s2;
    length = Math.max(l2, o21 + l1);
  }
  if (length >= TAU - tolA) return { full: true };
  return e1.da > 0 ? { a0: start, da: length } : { a0: start + length, da: -length };
}

// a joinable piece's points and bulges (open), or null
function joinPoly(d) {
  if (d.kind === 'line') return okPt(d.a) && okPt(d.b) && dist(d.a, d.b) >= EPS ? { pts: [cp(d.a), cp(d.b)], bulges: [0, 0] } : null;
  if (d.kind === 'arc') {
    if (!okPt(d.c) || !(d.r > EPS) || !isNum(d.a0) || !isNum(d.da) || Math.abs(d.da) < 1e-9 || Math.abs(d.da) > TAU - 1e-6) return null;
    return { pts: [at(d.c, d.r, d.a0), at(d.c, d.r, d.a0 + d.da)], bulges: [Math.tan(d.da / 4), 0] };
  }
  if (d.kind === 'pline' && !d.closed && Array.isArray(d.pts) && d.pts.length >= 2 && d.pts.every(okPt)) {
    const b = bulgesOf(d);
    b[b.length - 1] = 0;
    return { pts: d.pts.map(cp), bulges: b };
  }
  return null;
}

/**
 * Join: lines that are collinear and touch or overlap become one line; arcs of one circle that touch become one arc (a
 * full turn a circle); any chain of lines, arcs and open plines whose ends meet (within tol) becomes one pline (closed when its ends
 * meet), in chain order with pieces turned round as needed. Only entities on the same view are joined. The joined entities take
 * the fields of the first piece of each and have no id. Everything else is left out of `used`.
 * @param {object[]} list
 * @param {number} [tol] 1e-6
 * @returns {{joined: object[], used: number[]}} used = indexes into list
 */
export function joinDrafts(list, tol = 1e-6) {
  const res = { joined: [], used: [] };
  if (!Array.isArray(list)) return res;
  const t = isNum(tol) && tol > 0 ? tol : 1e-6;
  let pcs = [];
  list.forEach((d, i) => { if (d && typeof d === 'object' && joinPoly(d)) pcs.push({ src: [i], ent: d, done: false }); });
  // 1. collinear lines and arcs of one circle merge
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < pcs.length && !changed; i++) {
      for (let j = i + 1; j < pcs.length && !changed; j++) {
        const A = pcs[i], B = pcs[j];
        if (A.done || B.done || A.ent.kind !== B.ent.kind || !sameView(A.ent, B.ent)) continue;
        let ent = null, done = false;
        if (A.ent.kind === 'line') {
          const m = mergeLines(A.ent, B.ent, t);
          if (m) ent = derive(A.ent, m);
        } else if (A.ent.kind === 'arc') {
          const m = mergeArcs(A.ent, B.ent, t);
          if (m && m.full) { ent = derive(A.ent, { kind: 'circle' }, ['a0', 'da']); done = true; }
          else if (m) ent = derive(A.ent, m);
        }
        if (ent) {
          pcs[i] = { src: [...A.src, ...B.src], ent, done };
          pcs.splice(j, 1);
          changed = true;
        }
      }
    }
  }
  // 2. chains
  const taken = new Set();
  const out = [];
  const grow = (cur, src) => {
    for (let again = true; again;) {
      again = false;
      const tail = cur.pts[cur.pts.length - 1];
      for (let k = 0; k < pcs.length; k++) {
        if (taken.has(k) || pcs[k].done) continue;
        const g = joinPoly(pcs[k].ent);
        if (!g || !sameView(pcs[k].ent, cur.first)) continue;
        let q = null;
        if (dist(g.pts[0], tail) <= t) q = g;
        else if (dist(g.pts[g.pts.length - 1], tail) <= t) q = reversePoly(g.pts, g.bulges, false);
        if (!q) continue;
        taken.add(k);
        src.push(...pcs[k].src);
        cur.bulges[cur.bulges.length - 1] = q.bulges[0];
        cur.pts.push(...q.pts.slice(1));
        cur.bulges.push(...q.bulges.slice(1));
        again = true;
        break;
      }
    }
  };
  for (let i = 0; i < pcs.length; i++) {
    if (taken.has(i)) continue;
    taken.add(i);
    const P = pcs[i];
    if (P.done) { out.push({ ent: P.ent, src: P.src }); continue; }
    const g = joinPoly(P.ent);
    let cur = { pts: g.pts, bulges: g.bulges, first: P.ent };
    const src = [...P.src];
    grow(cur, src);
    const r = reversePoly(cur.pts, cur.bulges, false);
    cur = { pts: r.pts, bulges: r.bulges, first: P.ent };
    grow(cur, src);
    const f = reversePoly(cur.pts, cur.bulges, false);
    let pts = f.pts, bulges = f.bulges, closed = false;
    if (src.length === 1) continue; // nothing joined
    if (pts.length === 2 && (P.ent.kind === 'line' || P.ent.kind === 'arc')) {
      out.push({ ent: derive(P.ent), src }); // collinear lines / arcs merged to one
      continue;
    }
    if (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) <= t) {
      closed = true;
      pts = pts.slice(0, -1);
      bulges = bulges.slice(0, -1);
    }
    out.push({ ent: derive(P.ent, { kind: 'pline', pts, bulges, closed }, ['a', 'b', 'c', 'r', 'a0', 'da', 'shape']), src });
  }
  const used = new Set();
  for (const o of out.sort((x, y) => Math.min(...x.src) - Math.min(...y.src))) {
    if (o.src.length < 2) continue;
    res.joined.push(o.ent);
    o.src.forEach((s) => used.add(s));
  }
  res.used = [...used].sort((x, y) => x - y);
  return res;
}

// ---------------------------------------------------------------------------------------------------------- explode

// draftGeom's drawing as new entities cut from d (a line per line prim, a pline per poly, circles, arcs; fills as closed plines)
function primEnts(d, g, drop, opts) {
  const out = [];
  const mk = (patch) => derive(d, patch, drop);
  for (const p of g.prims || []) {
    if (p.t === 'line') out.push(mk({ kind: 'line', a: cp(p.a), b: cp(p.b) }));
    else if (p.t === 'circle') out.push(mk({ kind: 'circle', c: cp(p.c), r: p.r }));
    else if (p.t === 'arc') out.push(mk({ kind: 'arc', c: cp(p.c), r: p.r, a0: p.a0, da: p.da }));
    else if (p.t === 'poly' && opts.lines) {
      const n = p.pts.length;
      for (let i = 0; i < (p.closed ? n : n - 1); i++) out.push(mk({ kind: 'line', a: cp(p.pts[i]), b: cp(p.pts[(i + 1) % n]) }));
    } else if (p.t === 'poly') {
      const bulges = p.pts.map((_, i) => (p.bulges && isNum(p.bulges[i]) ? p.bulges[i] : 0));
      out.push(mk({ kind: 'pline', pts: p.pts.map(cp), bulges, closed: !!p.closed }));
    }
  }
  if (opts.fills) {
    for (const F of g.fills || []) {
      for (const loop of F) out.push(mk({ kind: 'pline', pts: loop.map(cp), bulges: loop.map(() => 0), closed: true }));
    }
  }
  return out;
}

/**
 * Explode: a pline into lines and arcs; a region into closed plines of its loops (style = its edge, no edge -> 'thin'); a
 * dline into lines (its sides and caps); breakline and insulation into a pline; a donut into two circles (one when r0 is 0); a
 * symbol into its lines, circles, arcs and plines (its texts dropped, its fills as closed plines); an arrow into its shaft line and a
 * closed pline head; a matchline into a line; others come back as one copy (with its id). New pieces have no id.
 * @param {object} d
 * @param {number} [k] the frame's units per paper inch, passed on to draftGeom
 * @returns {object[]}
 */
export function explodeDraft(d, k = 1) {
  if (!d || typeof d !== 'object') return [];
  const copy = () => [clone(d)];
  const kk = isNum(k) && k > 0 ? k : 1;
  let g = null;
  const geom = () => { try { g = draftGeom(d, kk); } catch { g = null; } return g; };
  switch (d.kind) {
    case 'pline': {
      if (!Array.isArray(d.pts) || d.pts.length < 2 || !d.pts.every(okPt)) return copy();
      const n = d.pts.length, bulges = bulgesOf(d), out = [];
      const drop = ['pts', 'bulges', 'closed', 'shape'];
      for (let i = 0; i < (d.closed ? n : n - 1); i++) {
        const a = d.pts[i], b = d.pts[(i + 1) % n];
        if (dist(a, b) < EPS) continue;
        const arc = arcFromBulge(a, b, bulges[i]);
        out.push(derive(d, arc ? { kind: 'arc', c: arc.c, r: arc.r, a0: arc.a0, da: arc.da } : { kind: 'line', a: cp(a), b: cp(b) }, drop));
      }
      return out.length ? out : copy();
    }
    case 'region': {
      const out = [];
      const style = d.edge && d.edge !== 'none' ? d.edge : 'thin';
      for (const L of Array.isArray(d.loops) ? d.loops : []) {
        if (!L || !Array.isArray(L.pts) || L.pts.length < 2 || !L.pts.every(okPt)) continue;
        const bulges = L.pts.map((_, i) => (Array.isArray(L.bulges) && isNum(L.bulges[i]) ? L.bulges[i] : 0));
        out.push(derive(d, { kind: 'pline', style, pts: L.pts.map(cp), bulges, closed: true }, ['loops', 'fill', 'pscale', 'pang', 'edge', 'mask']));
      }
      return out.length ? out : copy();
    }
    case 'dline': {
      if (!geom()) return copy();
      const out = primEnts(d, g, ['pts', 'w', 'just', 'caps'], { lines: true });
      return out.length ? out : copy();
    }
    case 'breakline': case 'insulation': {
      if (!geom()) return copy();
      const out = primEnts(d, g, ['a', 'b', 'pts', 'w', 'size'], {});
      return out.length ? out : copy();
    }
    case 'donut': {
      if (!okPt(d.c) || !(d.r1 > 0)) return copy();
      const out = [derive(d, { kind: 'circle', c: cp(d.c), r: d.r1 }, ['r0', 'r1'])];
      if (d.r0 > 0 && d.r0 < d.r1) out.push(derive(d, { kind: 'circle', c: cp(d.c), r: d.r0 }, ['r0', 'r1']));
      return out;
    }
    case 'symbol': {
      if (!geom()) return copy();
      const out = primEnts(d, g, ['sym', 'at', 'ang', 'size', 'len', 'flip'], { fills: true });
      return out.length ? out : copy();
    }
    case 'arrow': {
      if (!geom()) return copy();
      const out = primEnts(d, g, ['a', 'b', 'ends', 'head', 'size'], { fills: true });
      return out.length ? out : copy();
    }
    case 'matchline':
      return okPt(d.a) && okPt(d.b) ? [derive(d, { kind: 'line' }, ['text'])] : copy();
    default:
      return copy();
  }
}

// ---------------------------------------------------------------------------------------------------------- offset

function pointInPoly(pts, q) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

const shoelace = (pts) => {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(pts[i], pts[(i + 1) % pts.length]);
  return s / 2;
};

// +1 when `side` lies to the left of the open path's direction of travel at its nearest point, else -1
function sideSign(elems, side) {
  let best = null;
  for (const el of elems) {
    const n = nearestOnElem(el, side);
    if (n && (!best || n.d < best.n.d)) best = { n, el };
  }
  if (!best) return 1;
  const el = best.el;
  let t;
  if (el.t === 'line') t = unit(sub(el.b, el.a));
  else {
    const sg = el.t === 'circle' || el.da > 0 ? 1 : -1;
    const a = angOf(sub(best.n.p, el.c)) + (sg * Math.PI) / 2;
    t = [Math.cos(a), Math.sin(a)];
  }
  return cross(t, sub(side, best.n.p)) >= 0 ? 1 : -1;
}

// a poly offset by dist toward `side`
function offsetPolyToward(poly, dst, side) {
  let sgn;
  if (poly.closed) {
    const tess = polyPts(poly, 8);
    if (!tess || tess.length < 3) return null;
    const ccw = shoelace(tess) > 0, inside = pointInPoly(tess, side);
    sgn = inside === ccw ? 1 : -1;
  } else {
    const elems = polyElems(poly);
    if (!elems || !elems.length) return null;
    sgn = sideSign(elems, side);
  }
  return offsetPoly(poly, sgn * dst);
}

/**
 * Offset: a copy of d moved by `dist` toward the point `side`. A line gives a parallel line; an arc or circle a concentric
 * one (null when its radius would be 1e-9 or less); a pline (open or closed, arcs too) goes through draftgeom offsetPoly to the side
 * of `side` (a closed pline with `side` inside offsets inward; the result's arcs are tessellated); an ellipse or spline a pline of
 * its sampled points offset; an xline / ray a parallel one. The copy has no id.
 * @param {object} d
 * @param {number} dst the distance, above 0
 * @param {number[]} side a point on the side to offset to
 * @returns {object|null}
 */
export function offsetDraft(d, dst, side) {
  if (!d || typeof d !== 'object' || !isNum(dst) || dst <= 0 || !okPt(side)) return null;
  switch (d.kind) {
    case 'line': {
      if (!okPt(d.a) || !okPt(d.b)) return null;
      const u = unit(sub(d.b, d.a));
      if (!u) return null;
      const n = mul(leftN(u), (cross(u, sub(side, d.a)) >= 0 ? 1 : -1) * dst);
      return derive(d, { a: add(d.a, n), b: add(d.b, n) });
    }
    case 'xline': case 'ray': {
      const u = okPt(d.dir) ? unit(d.dir) : null;
      if (!okPt(d.p) || !u) return null;
      return derive(d, { p: add(d.p, mul(leftN(u), (cross(u, sub(side, d.p)) >= 0 ? 1 : -1) * dst)) });
    }
    case 'circle': case 'arc': {
      if (!okPt(d.c) || !(d.r > 0)) return null;
      const r = dist(side, d.c) > d.r ? d.r + dst : d.r - dst;
      return r > EPS ? derive(d, { r }) : null;
    }
    case 'pline': {
      if (!Array.isArray(d.pts) || !d.pts.every(okPt)) return null;
      const o = offsetPolyToward({ pts: d.pts, bulges: bulgesOf(d), closed: !!d.closed }, dst, side);
      return o ? derive(d, { pts: o.pts, bulges: o.bulges, closed: !!d.closed }, ['shape']) : null;
    }
    case 'ellipse': case 'spline': {
      const info = pathInfo(d);
      if (!info || !info.pts) return null;
      const o = offsetPolyToward({ pts: info.pts, bulges: info.pts.map(() => 0), closed: info.closed }, dst, side);
      return o ? derive(d, { kind: 'pline', pts: o.pts, bulges: o.bulges, closed: info.closed }, ['c', 'ax', 'ratio', 't0', 't1']) : null;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------------------- fillet / chamfer

// two picked lines' corner: { X, e1, e2 } with eN = { u, keep ('a' | 'b': the end kept), E (that end), s (toward the pick) }
function corner(d1, pick1, d2, pick2) {
  if (!d1 || !d2 || !LINEISH.has(d1.kind) || !LINEISH.has(d2.kind)) return { why: 'Pick two lines' };
  if (![d1.a, d1.b, d2.a, d2.b].every(okPt) || !okPt(pick1) || !okPt(pick2)) return { why: 'Pick two lines' };
  const u1 = unit(sub(d1.b, d1.a)), u2 = unit(sub(d2.b, d2.a));
  if (!u1 || !u2) return { why: 'Pick two lines' };
  const den = cross(u1, u2);
  if (Math.abs(den) < 1e-12) return { why: 'The lines are parallel' };
  const X = add(d1.a, mul(u1, cross(sub(d2.a, d1.a), u2) / den));
  const mk = (d, u, pick) => {
    const s = dot(sub(pick, X), u);
    if (Math.abs(s) < EPS) return null;
    return { d, u, s, keep: s > 0 ? 'b' : 'a', E: s > 0 ? d.b : d.a, ray: mul(u, s > 0 ? 1 : -1) };
  };
  const e1 = mk(d1, u1, pick1), e2 = mk(d2, u2, pick2);
  if (!e1 || !e2) return { why: 'Pick the lines away from their corner' };
  return { X, e1, e2 };
}

// the line cut or carried so its replaced end is at T (null when T lies beyond the kept end)
function trimmedTo(e, T) {
  if (dot(sub(e.E, T), e.ray) < -1e-9) return null;
  return modify(e.d, e.keep === 'a' ? { b: cp(T) } : { a: cp(T) });
}

/**
 * Two lines (or a line and an arrow / match line) rounded with a fillet arc of radius r tangent to both, on the sides picked:
 * each is carried or cut back to its tangent point. With r = 0 both just run to their corner and there is no arc.
 * @param {object} d1
 * @param {number[]} pick1 where d1 was clicked
 * @param {object} d2
 * @param {number[]} pick2
 * @param {number} r
 * @returns {{ents: object[]}|{why: string}} ents = [d1', d2', arc] (the arc has no id; r = 0 gives only the two lines)
 */
export function filletDrafts(d1, pick1, d2, pick2, r) {
  if (!isNum(r) || r < 0) return { why: 'The radius must not be negative' };
  const C = corner(d1, pick1, d2, pick2);
  if (C.why) return C;
  if (r === 0) {
    const a = trimmedTo(C.e1, C.X), b = trimmedTo(C.e2, C.X);
    return a && b ? { ents: [a, b] } : { why: 'The lines do not reach' };
  }
  const F = filletArc({ a: d1.a, b: d1.b }, { a: d2.a, b: d2.b }, r, pick1, pick2);
  if (!F) return { why: 'No fillet fits there' };
  const a = trimmedTo(C.e1, F.t1), b = trimmedTo(C.e2, F.t2);
  if (!a || !b) return { why: 'The radius is too big for the lines' };
  const arc = derive(d1, { kind: 'arc', c: cp(F.arc.c), r: F.arc.r, a0: F.arc.a0, da: F.arc.da }, LINE_ONLY_KEYS);
  return { ents: [a, b, arc] };
}

/**
 * Rounds the corner of a pline nearest `pick` (both its neighbouring segments must be straight) with a radius-r arc.
 * @param {object} d a pline
 * @param {number[]} pick
 * @param {number} r
 * @returns {object|{why: string}} the pline (it keeps the id), or { why }; r = 0 gives it back unchanged
 */
export function filletPline(d, pick, r) {
  if (!d || d.kind !== 'pline' || !Array.isArray(d.pts) || d.pts.length < 3 || !d.pts.every(okPt) || !okPt(pick)) {
    return { why: 'Pick a polyline corner' };
  }
  if (!isNum(r) || r < 0) return { why: 'The radius must not be negative' };
  if (r === 0) return clone(d);
  const n = d.pts.length, bulges = bulgesOf(d), closed = !!d.closed;
  let bi = -1, bd = Infinity;
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) continue;
    const prev = (i - 1 + n) % n;
    if (bulges[prev] !== 0 || bulges[i] !== 0) continue;
    const dd = dist(d.pts[i], pick);
    if (dd < bd) { bd = dd; bi = i; }
  }
  if (bi < 0) return { why: 'There is no straight corner to round' };
  const P = d.pts[bi], A = d.pts[(bi - 1 + n) % n], B = d.pts[(bi + 1) % n];
  const u1 = unit(sub(P, A)), u2 = unit(sub(B, P));
  if (!u1 || !u2) return { why: 'There is no straight corner to round' };
  const cr = cross(u1, u2), phi = Math.atan2(Math.abs(cr), dot(u1, u2));
  if (Math.abs(cr) < 1e-9 || Math.PI - phi < 1e-9) return { why: 'The corner is straight' };
  const td = r * Math.tan(phi / 2);
  if (td > dist(P, A) + 1e-9 || td > dist(P, B) + 1e-9) return { why: 'The radius is too big for the corner' };
  let pts = [], bs = [];
  for (let i = 0; i < n; i++) {
    if (i === bi) {
      pts.push(sub(P, mul(u1, td)), add(P, mul(u2, td)));
      bs.push(Math.tan((cr > 0 ? phi : -phi) / 4), bulges[i]);
    } else { pts.push(cp(d.pts[i])); bs.push(bulges[i]); }
  }
  // drop a zero-length segment (the later point keeps its bulge)
  const keepPts = [], keepB = [];
  for (let i = 0; i < pts.length; i++) {
    const nx = pts[(i + 1) % pts.length];
    if ((closed || i < pts.length - 1) && dist(pts[i], nx) < EPS) continue;
    keepPts.push(pts[i]);
    keepB.push(bs[i]);
  }
  pts = keepPts;
  bs = keepB;
  return modify(d, { pts, bulges: bs });
}

/**
 * Chamfer on two lines (or a line and an arrow / match line): each is carried or cut back to a point dist1 / dist2 from their
 * corner on the sides picked, and a line joins those points. Both distances 0: the lines just run to their corner.
 * @param {object} d1
 * @param {number[]} pick1
 * @param {object} d2
 * @param {number[]} pick2
 * @param {number} dist1 along d1
 * @param {number} dist2 along d2
 * @returns {{ents: object[]}|{why: string}} ents = [d1', d2', line] (the line has no id)
 */
export function chamferDrafts(d1, pick1, d2, pick2, dist1, dist2) {
  if (!isNum(dist1) || !isNum(dist2) || dist1 < 0 || dist2 < 0) return { why: 'The distances must not be negative' };
  const C = corner(d1, pick1, d2, pick2);
  if (C.why) return C;
  const P1 = add(C.X, mul(C.e1.ray, dist1)), P2 = add(C.X, mul(C.e2.ray, dist2));
  const a = trimmedTo(C.e1, P1), b = trimmedTo(C.e2, P2);
  if (!a || !b) return { why: 'The distances are too big for the lines' };
  if (dist1 === 0 && dist2 === 0) return { ents: [a, b] };
  return { ents: [a, b, derive(d1, { kind: 'line', a: P1, b: P2 }, LINE_ONLY_KEYS)] };
}

// ---------------------------------------------------------------------------------------------------------- stretch

/**
 * Stretch with a crossing window: the points of d inside box [x0, y0, x1, y1] move by v (line ends, pline / spline / dline /
 * insulation / region points; an arc then runs through its moved ends and its middle point, moved too when inside). An entity with
 * all its defining points inside moves whole; a circle, ellipse, point, symbol, donut, xline and ray move when their center is inside.
 * @param {object} d
 * @param {number[]} box
 * @param {number[]} v
 * @returns {object|null} the entity (it keeps the id); null for bad input
 */
export function stretchDraft(d, box, v) {
  if (!d || typeof d !== 'object' || !Array.isArray(box) || box.length < 4 || !box.every(isNum) || !okPt(v)) return null;
  const x0 = Math.min(box[0], box[2]), x1 = Math.max(box[0], box[2]), y0 = Math.min(box[1], box[3]), y1 = Math.max(box[1], box[3]);
  const ins = (p) => okPt(p) && p[0] >= x0 - EPS && p[0] <= x1 + EPS && p[1] >= y0 - EPS && p[1] <= y1 + EPS;
  const mv = (p) => add(p, v);
  const e = clone(d);
  const movePts = (pts) => pts.map((p) => (ins(p) ? mv(p) : p));
  if (LINEY.has(d.kind)) {
    if (ins(d.a)) e.a = mv(d.a);
    if (ins(d.b)) e.b = mv(d.b);
  } else if (['pline', 'spline', 'dline', 'insulation'].includes(d.kind)) {
    if (Array.isArray(d.pts)) e.pts = movePts(d.pts);
  } else if (d.kind === 'region') {
    for (const L of e.loops || []) if (L && Array.isArray(L.pts)) L.pts = movePts(L.pts);
  } else if (d.kind === 'arc') {
    if (!okPt(d.c) || !(d.r > 0) || !isNum(d.a0) || !isNum(d.da)) return e;
    const arc = { c: d.c, r: d.r, a0: d.a0, da: d.da };
    const s = arcPoint(arc, 0), m = arcPoint(arc, 0.5), en = arcPoint(arc, 1);
    const is = ins(s), im = ins(m), ie = ins(en);
    if (is && im && ie) e.c = mv(d.c);
    else if (is || im || ie) {
      const A = arc3(is ? mv(s) : s, im ? mv(m) : m, ie ? mv(en) : en);
      if (A) { e.c = A.c; e.r = A.r; e.a0 = A.a0; e.da = A.da; }
    }
  } else if (['circle', 'ellipse', 'donut'].includes(d.kind)) {
    if (ins(d.c)) e.c = mv(d.c);
  } else if (['point', 'xline', 'ray'].includes(d.kind)) {
    if (ins(d.p)) e.p = mv(d.p);
  } else if (d.kind === 'symbol') {
    if (ins(d.at)) e.at = mv(d.at);
  }
  return e;
}

// ---------------------------------------------------------------------------------------------------------- overkill

// two collinear lines that overlap by more than t as one (along the first's direction), else null
function overlapMerge(l1, l2, t) {
  const u = unit(sub(l1.b, l1.a));
  if (!u) return null;
  const L1 = dist(l1.a, l1.b);
  if (Math.abs(cross(u, sub(l2.a, l1.a))) > t || Math.abs(cross(u, sub(l2.b, l1.a))) > t) return null;
  const q0 = dot(sub(l2.a, l1.a), u), q1 = dot(sub(l2.b, l1.a), u);
  const lo2 = Math.min(q0, q1), hi2 = Math.max(q0, q1);
  if (Math.min(L1, hi2) - Math.max(0, lo2) <= t) return null;
  const lo = Math.min(0, lo2), hi = Math.max(L1, hi2);
  return { a: lo === 0 ? cp(l1.a) : add(l1.a, mul(u, lo)), b: hi === L1 ? cp(l1.b) : add(l1.a, mul(u, hi)) };
}

/**
 * Overkill for drafting lines (kind 'line') of the same style (and view): a line that duplicates another (same ends either
 * way) is removed; collinear lines that overlap are merged into one (the first one replaced by the merged line, the others removed).
 * @param {object[]} list
 * @param {number} [tol] 1e-6
 * @returns {{remove: number[], replace: {index: number, entity: object}[]}}
 */
export function overkillDrafts(list, tol = 1e-6) {
  const res = { remove: [], replace: [] };
  if (!Array.isArray(list)) return res;
  const t = isNum(tol) && tol > 0 ? tol : 1e-6;
  const groups = new Map();
  list.forEach((d, i) => {
    if (!d || d.kind !== 'line' || !okPt(d.a) || !okPt(d.b) || dist(d.a, d.b) < EPS) return;
    const key = `${d.style || ''}|${d.view || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  for (const idxs of groups.values()) {
    const cl = idxs.map((i) => ({ members: [i], a: list[i].a, b: list[i].b }));
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < cl.length && !changed; i++) {
        for (let j = i + 1; j < cl.length && !changed; j++) {
          const m = overlapMerge(cl[i], cl[j], t);
          if (!m) continue;
          cl[i].members.push(...cl[j].members);
          cl[i].a = m.a;
          cl[i].b = m.b;
          cl.splice(j, 1);
          changed = true;
        }
      }
    }
    for (const c of cl) {
      if (c.members.length < 2) continue;
      const ms = c.members.slice().sort((x, y) => x - y);
      res.remove.push(...ms.slice(1));
      const f = list[ms[0]];
      if (dist(c.a, f.a) > t || dist(c.b, f.b) > t) res.replace.push({ index: ms[0], entity: modify(f, { a: c.a, b: c.b }) });
    }
  }
  res.remove.sort((x, y) => x - y);
  res.replace.sort((x, y) => x.index - y.index);
  return res;
}

// ---------------------------------------------------------------------------------------------------------- blend

function tangentAt(el, which) {
  if (el.t === 'line') return unit(sub(el.b, el.a));
  const sg = el.da > 0 ? 1 : -1;
  const a = (which === 'end' ? el.a0 + el.da : el.a0) + (sg * Math.PI) / 2;
  return [Math.cos(a), Math.sin(a)];
}

// the end of a line / arc / open pline nearer pick: its point and the direction carrying on out of it
function blendEnd(d, pick) {
  if (!d || !(d.kind === 'line' || d.kind === 'arc' || (d.kind === 'pline' && !d.closed))) return null;
  const info = pathInfo(d);
  if (!info) return null;
  const first = info.elems[0], last = info.elems[info.elems.length - 1];
  const s = startPt(first), e = endPt(last);
  if (dist(pick, s) < dist(pick, e)) { const t = tangentAt(first, 'start'); return t && { p: s, t: mul(t, -1) }; }
  const t = tangentAt(last, 'end');
  return t && { p: e, t };
}

/**
 * Blend Curve: from the end of d1 nearer pick1 to the end of d2 nearer pick2, a pline sampled (24 points) from the cubic Bezier
 * P0 = end1, P1 = end1 + t1 * L / 3, P2 = end2 + t2 * L / 3, P3 = end2, where t1 / t2 are the unit directions carrying on out of each end
 * and L = |end2 - end1|. Kinds: line, arc, open pline. The new pline takes d1's style, color and view and has no id.
 * @param {object} d1
 * @param {number[]} pick1
 * @param {object} d2
 * @param {number[]} pick2
 * @returns {object|{why: string}}
 */
export function blendCurve(d1, pick1, d2, pick2) {
  if (!okPt(pick1) || !okPt(pick2)) return { why: 'Pick the two ends' };
  const A = blendEnd(d1, pick1), B = blendEnd(d2, pick2);
  if (!A || !B) return { why: 'Blend needs two lines, arcs or open polylines' };
  const L = dist(A.p, B.p);
  if (L < EPS) return { why: 'The ends are on top of each other' };
  const P0 = A.p, P1 = add(A.p, mul(A.t, L / 3)), P2 = add(B.p, mul(B.t, L / 3)), P3 = B.p;
  const pts = [];
  for (let i = 0; i < 24; i++) {
    const t = i / 23, s = 1 - t;
    const w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t;
    pts.push([w0 * P0[0] + w1 * P1[0] + w2 * P2[0] + w3 * P3[0], w0 * P0[1] + w1 * P1[1] + w2 * P2[1] + w3 * P3[1]]);
  }
  pts[0] = cp(P0);
  pts[23] = cp(P3);
  return derive(d1, { kind: 'pline', pts, bulges: pts.map(() => 0), closed: false },
    ['a', 'b', 'c', 'r', 'a0', 'da', 'shape', 'ends', 'head', 'size', 'text', 'name']);
}

// ---------------------------------------------------------------------------------------------------------- grips

// the midpoint grip of pline segment i
function segMid(pts, bulges, i) {
  const n = pts.length, a = pts[i], b = pts[(i + 1) % n];
  const arc = arcFromBulge(a, b, bulges[i]);
  return arc ? arcPoint(arc, 0.5) : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/**
 * The grips shown on an entity, each { key, p, kind }. line: a, b ('end'), mid ('move'); pline: v0.. ('vertex') and m0.. ('mid' of
 * each segment); circle: c ('move'), q0..q3 ('radius'); arc: a0, a1 ('end'), am ('mid'), c ('move'); ellipse: c, ax0, ax1 (the axis ends),
 * mn0, mn1 (the other axis's ends); spline: v0..; point / symbol / donut: c / at ('move'); xline / ray: p ('move'), dir ('rotate', a point
 * 1 unit along dir); arrow / matchline / refplane / breakline: a, b, mid; dline / insulation: v0..; region: L0v0.. (loop i vertex j).
 * @param {object} d
 * @returns {{key: string, p: number[], kind: string}[]}
 */
export function gripsOf(d) {
  const out = [];
  if (!d || typeof d !== 'object') return out;
  const G = (key, p, kind) => { if (okPt(p)) out.push({ key, p: cp(p), kind }); };
  const verts = (pts) => (Array.isArray(pts) ? pts : []).forEach((p, i) => G(`v${i}`, p, 'vertex'));
  switch (d.kind) {
    case 'line': case 'arrow': case 'matchline': case 'refplane': case 'breakline':
      G('a', d.a, 'end');
      G('b', d.b, 'end');
      if (okPt(d.a) && okPt(d.b)) G('mid', [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], d.kind === 'line' ? 'move' : 'mid');
      break;
    case 'pline': {
      if (!Array.isArray(d.pts) || !d.pts.every(okPt)) break;
      verts(d.pts);
      const n = d.pts.length, bulges = bulgesOf(d);
      for (let i = 0; i < (d.closed ? n : n - 1); i++) G(`m${i}`, segMid(d.pts, bulges, i), 'mid');
      break;
    }
    case 'circle':
      G('c', d.c, 'move');
      if (okPt(d.c) && d.r > 0) for (let i = 0; i < 4; i++) G(`q${i}`, at(d.c, d.r, (i * Math.PI) / 2), 'radius');
      break;
    case 'arc':
      if (!okPt(d.c) || !(d.r > 0) || !isNum(d.a0) || !isNum(d.da)) break;
      G('a0', at(d.c, d.r, d.a0), 'end');
      G('a1', at(d.c, d.r, d.a0 + d.da), 'end');
      G('am', at(d.c, d.r, d.a0 + d.da / 2), 'mid');
      G('c', d.c, 'move');
      break;
    case 'ellipse': {
      G('c', d.c, 'move');
      if (okPt(d.c) && okPt(d.ax)) {
        const mn = mul(leftN(d.ax), isNum(d.ratio) ? d.ratio : 1);
        G('ax0', add(d.c, d.ax), 'axis');
        G('ax1', sub(d.c, d.ax), 'axis');
        G('mn0', add(d.c, mn), 'axis');
        G('mn1', sub(d.c, mn), 'axis');
      }
      break;
    }
    case 'spline': case 'dline': case 'insulation': verts(d.pts); break;
    case 'point': G('c', d.p, 'move'); break;
    case 'donut': G('c', d.c, 'move'); break;
    case 'symbol': G('at', d.at, 'move'); break;
    case 'xline': case 'ray': {
      G('p', d.p, 'move');
      const u = okPt(d.dir) ? unit(d.dir) : null;
      if (okPt(d.p) && u) G('dir', add(d.p, u), 'rotate');
      break;
    }
    case 'region':
      (Array.isArray(d.loops) ? d.loops : []).forEach((L, i) => {
        if (L && Array.isArray(L.pts)) L.pts.forEach((p, j) => G(`L${i}v${j}`, p, 'vertex'));
      });
      break;
    default: break;
  }
  return out;
}

/**
 * An entity with one grip dragged to p. An end moves that end only; a line's 'mid' moves the whole line; a pline vertex moves; a pline
 * segment's 'mid' moves both its ends by the same offset; circle 'c' moves it, 'q*' sets the radius to |p - c|; arc 'a0' / 'a1' / 'am'
 * make the arc through the moved point and the other two (arc3), 'c' moves it; ellipse 'c' moves, 'ax*' sets the major half-axis to p - c
 * (the minor half-axis length kept, ratio kept <= 1 by swapping as draftgeom ellipseFrom3 does), 'mn*' sets the minor half-axis length to
 * the distance of p from the major axis; xline / ray 'dir' points dir at p; others move what the key names. An unknown key changes nothing.
 * @param {object} d
 * @param {string} key a key of gripsOf(d)
 * @param {number[]} p
 * @returns {object|null} the entity (it keeps the id); null for bad input
 */
export function applyGrip(d, key, p) {
  if (!d || typeof d !== 'object' || typeof key !== 'string' || !okPt(p)) return null;
  const e = clone(d);
  const kind = d.kind;
  let m;
  if (LINEY.has(kind) && okPt(d.a) && okPt(d.b)) {
    if (key === 'a') e.a = cp(p);
    else if (key === 'b') e.b = cp(p);
    else if (key === 'mid') {
      const off = sub(p, [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2]);
      e.a = add(d.a, off);
      e.b = add(d.b, off);
    }
    return e;
  }
  if (['pline', 'spline', 'dline', 'insulation'].includes(kind) && Array.isArray(d.pts)) {
    if ((m = /^v(\d+)$/.exec(key)) && +m[1] < d.pts.length) e.pts[+m[1]] = cp(p);
    else if (kind === 'pline' && (m = /^m(\d+)$/.exec(key)) && d.pts.every(okPt)) {
      const i = +m[1], n = d.pts.length;
      if (i < (d.closed ? n : n - 1)) {
        const off = sub(p, segMid(d.pts, bulgesOf(d), i));
        e.pts[i] = add(d.pts[i], off);
        e.pts[(i + 1) % n] = add(d.pts[(i + 1) % n], off);
      }
    }
    return e;
  }
  if (kind === 'region' && (m = /^L(\d+)v(\d+)$/.exec(key))) {
    const L = e.loops && e.loops[+m[1]];
    if (L && Array.isArray(L.pts) && +m[2] < L.pts.length) L.pts[+m[2]] = cp(p);
    return e;
  }
  if (kind === 'circle' && okPt(d.c)) {
    if (key === 'c') e.c = cp(p);
    else if (/^q[0-3]$/.test(key) && dist(p, d.c) > EPS) e.r = dist(p, d.c);
    return e;
  }
  if (kind === 'arc' && okPt(d.c) && d.r > 0 && isNum(d.a0) && isNum(d.da)) {
    const arc = { c: d.c, r: d.r, a0: d.a0, da: d.da };
    const s = arcPoint(arc, 0), mid = arcPoint(arc, 0.5), en = arcPoint(arc, 1);
    let A = null;
    if (key === 'c') { e.c = cp(p); return e; }
    if (key === 'a0') A = arc3(p, mid, en);
    else if (key === 'a1') A = arc3(s, mid, p);
    else if (key === 'am') A = arc3(s, p, en);
    if (A) { e.c = A.c; e.r = A.r; e.a0 = A.a0; e.da = A.da; }
    return e;
  }
  if (kind === 'ellipse' && okPt(d.c) && okPt(d.ax) && d.ratio > 0) {
    const minor = len(d.ax) * Math.min(1, d.ratio);
    let E = null;
    if (key === 'c') e.c = cp(p);
    else if (key === 'ax0' || key === 'ax1') {
      const nax = key === 'ax0' ? sub(p, d.c) : sub(d.c, p);
      const u = unit(nax);
      if (u && minor > EPS) E = ellipseFrom3(d.c, add(d.c, nax), add(d.c, mul(leftN(u), minor)));
    } else if (key === 'mn0' || key === 'mn1') E = ellipseFrom3(d.c, add(d.c, d.ax), p);
    if (E) { e.ax = E.ax; e.ratio = E.ratio; }
    return e;
  }
  if ((kind === 'point' || kind === 'xline' || kind === 'ray') && okPt(d.p)) {
    if (key === 'c' || key === 'p' || key === 'at') e.p = cp(p);
    else if (key === 'dir' && kind !== 'point') { const u = unit(sub(p, d.p)); if (u) e.dir = u; }
    return e;
  }
  if ((kind === 'symbol' && key === 'at') || (kind === 'donut' && key === 'c')) e[kind === 'symbol' ? 'at' : 'c'] = cp(p);
  return e;
}

// ---------------------------------------------------------------------------------------------------------- arrays

// an entity's reference point: its first point, or its center
function refPoint(d) {
  for (const k of ['a', 'c', 'p', 'at']) if (okPt(d[k])) return d[k];
  if (Array.isArray(d.pts) && okPt(d.pts[0])) return d.pts[0];
  if (Array.isArray(d.loops) && d.loops[0] && Array.isArray(d.loops[0].pts) && okPt(d.loops[0].pts[0])) return d.loops[0].pts[0];
  return null;
}

const placed = (d, M) => {
  const e = transformDraft(d, M);
  if (e) delete e.id;
  return e;
};

/**
 * A rectangular array: rows x cols copies at (j * dx, i * dy), the original's place (0, 0) left out. Copies have no id.
 * @param {object} d
 * @param {number} rows
 * @param {number} cols
 * @param {number} dx column spacing
 * @param {number} dy row spacing
 * @returns {object[]} row by row
 */
export function arrayRect(d, rows, cols, dx, dy) {
  if (!d || !Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || !isNum(dx) || !isNum(dy)) return [];
  const out = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      if (!i && !j) continue;
      const e = placed(d, mMove([j * dx, i * dy]));
      if (e) out.push(e);
    }
  }
  return out;
}

/**
 * A polar array: count - 1 copies turned about center evenly over `fill` (a full turn is not repeated at its end). With rotate false
 * the copies are moved round without turning. Copies have no id.
 * @param {object} d
 * @param {number[]} center
 * @param {number} count in all, the original included
 * @param {number} [fill] the angle covered (default a full turn)
 * @param {boolean} [rotate] turn the copies (default true)
 * @returns {object[]}
 */
export function arrayPolar(d, center, count, fill = TAU, rotate = true) {
  if (!d || !okPt(center) || !Number.isInteger(count) || count < 1 || !isNum(fill)) return [];
  const full = Math.abs(Math.abs(fill) - TAU) < 1e-9;
  const step = count < 2 ? 0 : fill / (full ? count : count - 1);
  const ref = refPoint(d);
  const out = [];
  for (let i = 1; i < count; i++) {
    const R = mRotate(center, step * i);
    let M = R;
    if (!rotate) {
      if (!ref) continue;
      M = mMove(sub(mApply(R, ref), ref));
    }
    const e = placed(d, M);
    if (e) out.push(e);
  }
  return out;
}

/**
 * A path array: `count` copies along the path elems, spaced by draftgeom pointsAlong from the path's start, the entity's reference point
 * (its first point or center) put on each and turned to the path's direction when align. Copies have no id.
 * @param {object} d
 * @param {object[]} elems path elements
 * @param {number} count
 * @param {boolean} [align] turn the copies to the path (default true)
 * @returns {object[]}
 */
export function arrayPath(d, elems, count, align = true) {
  const ref = d && typeof d === 'object' ? refPoint(d) : null;
  if (!ref || !Array.isArray(elems) || !elems.length || !Number.isInteger(count) || count < 1) return [];
  const first = elems[0], last = elems[elems.length - 1];
  let closed = elems.length === 1 && first.t === 'circle';
  let targets;
  try {
    if (!closed) {
      const s = startPt(first), e = endPt(last);
      closed = dist(s, e) <= EPS;
    }
    const inner = pointsAlong(elems, { count: closed ? count : Math.max(1, count - 1) });
    if (!inner) return [];
    if (closed) targets = inner;
    else {
      const t0 = tangentAt(first.t === 'circle' ? { t: 'arc', c: first.c, r: first.r, a0: 0, da: TAU } : first, 'start');
      const t1 = tangentAt(last, 'end');
      targets = [{ p: startPt(first), ang: angOf(t0) }];
      if (count > 1) targets.push(...(count > 2 ? inner : []), { p: endPt(last), ang: angOf(t1) });
    }
  } catch { return []; }
  const out = [];
  for (const t of targets.slice(0, count)) {
    const M = mMul(mMove(sub(t.p, ref)), align ? mRotate(ref, t.ang) : M_ID);
    const e = placed(d, M);
    if (e) out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------- measuring

/**
 * The length of an entity's path (an xline and ray have none; 0 when it has none).
 * @param {object} d
 * @returns {number}
 */
export function measureLength(d) {
  if (!d || d.kind === 'xline' || d.kind === 'ray') return 0;
  const info = pathInfo(d);
  return info ? info.length : 0;
}

/**
 * The even-odd area and the perimeter of closed loops of points (every loop's perimeter is counted; nested loops make holes).
 * @param {number[][][]} loops each a list of [x, y] points
 * @returns {{area: number, perimeter: number}}
 */
export function measureArea(loops) {
  const L = (Array.isArray(loops) ? loops : []).filter((l) => Array.isArray(l) && l.length >= 3 && l.every(okPt));
  let perimeter = 0;
  const edges = []; // [left point, right point]
  for (const l of L) {
    for (let i = 0; i < l.length; i++) {
      const a = l[i], b = l[(i + 1) % l.length];
      perimeter += dist(a, b);
      if (Math.abs(a[0] - b[0]) > 1e-12) edges.push(a[0] < b[0] ? [a, b] : [b, a]);
    }
  }
  const yAt = (e, x) => e[0][1] + ((x - e[0][0]) * (e[1][1] - e[0][1])) / (e[1][0] - e[0][0]);
  let xs = [];
  for (const e of edges) xs.push(e[0][0], e[1][0]);
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const A = edges[i], B = edges[j];
      const lo = Math.max(A[0][0], B[0][0]), hi = Math.min(A[1][0], B[1][0]);
      if (hi - lo < 1e-12) continue;
      const d0 = yAt(A, lo) - yAt(B, lo), d1 = yAt(A, hi) - yAt(B, hi);
      if (d0 * d1 < 0) xs.push(lo + ((hi - lo) * d0) / (d0 - d1));
    }
  }
  xs = xs.sort((p, q) => p - q).filter((x, i, a) => i === 0 || x - a[i - 1] > 1e-12);
  let area = 0;
  for (let k = 0; k + 1 < xs.length; k++) {
    const xa = xs[k], xb = xs[k + 1], xm = (xa + xb) / 2;
    const act = edges.filter((e) => e[0][0] <= xm && e[1][0] >= xm).sort((p, q) => yAt(p, xm) - yAt(q, xm));
    for (let i = 0; i + 1 < act.length; i += 2) {
      area += ((yAt(act[i + 1], xa) - yAt(act[i], xa) + yAt(act[i + 1], xb) - yAt(act[i], xb)) / 2) * (xb - xa);
    }
  }
  return { area, perimeter };
}

/**
 * The angle a - vertex - b in radians.
 * @param {number[]} a
 * @param {number[]} vertex
 * @param {number[]} b
 * @returns {number|null} 0..PI; null when a or b is on the vertex
 */
export function angleAt(a, vertex, b) {
  if (!okPt(a) || !okPt(vertex) || !okPt(b)) return null;
  const u = sub(a, vertex), v = sub(b, vertex);
  if (len(u) < EPS || len(v) < EPS) return null;
  return Math.atan2(Math.abs(cross(u, v)), dot(u, v));
}
