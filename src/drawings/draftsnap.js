// The object snaps of a drawing sheet (0.73.0, update B4): the running
// object snaps and the snap overrides, worked out on the paper from a scene of points and curves - the drafting's,
// the views' (a duct's walls, the background's lines, a part's edges and circles) and the duct's own (its center lines,
// its ends, its air devices). Pure: no DOM; the tools (drafttools.js) ask it at every pointer move.
//
//   SNAP_KINDS: the snaps, in the order the Drafting Settings list them: { id, label, key (the override, typed in a
//     tool: SE, SM, SI, SC, SP, ST, SN, SQ, SX) }; SNAP_IDS their ids; OVERRIDE_KEYS the override keys' second letters
//     (SO: no snap for the next click, SS: the override off again); defaultSnaps() every snap on.
//   snapCandidates(scene, q, opts): every snap near paper point q, best first: [{ q, kind, d, id?, view?, src?, el?,
//     guide? }]. scene = { pts: [{ q, kind (end | mid | center | quad | node), id?, view?, src? }], elems: [{ el (a
//     draftgeom line / circle / arc on the paper), id?, view?, src? }] }; opts = { tol, kinds ({ [id]: false } turns one
//     off), only (an override's kind), from (the point drawn from: perpendicular, tangent, parallel), acquired (curves
//     the pointer rested on: extension, parallel, apparent intersection), skip (an id left out: what is being edited) }.
//     Tab steps through the list.
//   perpFeet(p, el), tangentPoints(p, el), extensionAt(el, q, tol), parallelAt(from, el, q, tol), apparentAt(e1, e2):
//     the geometry under them, exported for the tests.
import { nearestOnElem, intersectElems } from './draftgeom.js';

const TAU = Math.PI * 2;
const EPS = 1e-9;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a) => { const L = len(a); return L > EPS ? [a[0] / L, a[1] / L] : null; };
const okPt = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

export const SNAP_KINDS = Object.freeze([
  { id: 'end', label: 'Endpoint', key: 'SE' },
  { id: 'mid', label: 'Midpoint', key: 'SM' },
  { id: 'center', label: 'Center', key: 'SC' },
  { id: 'node', label: 'Node (points)', key: 'SX' },
  { id: 'quad', label: 'Quadrant', key: 'SQ' },
  { id: 'inter', label: 'Intersection', key: 'SI' },
  { id: 'ext', label: 'Extension' },
  { id: 'perp', label: 'Perpendicular', key: 'SP' },
  { id: 'tan', label: 'Tangent', key: 'ST' },
  { id: 'near', label: 'Nearest', key: 'SN' },
  { id: 'appint', label: 'Apparent Intersection' },
  { id: 'par', label: 'Parallel' },
]);
export const SNAP_IDS = SNAP_KINDS.map((k) => k.id);
export const SNAP_LABELS = Object.fromEntries(SNAP_KINDS.map((k) => [k.id, k.label]));

/** The snap overrides, typed in a tool as S and a letter: the next click snaps only to that (SO: to nothing). */
export const OVERRIDE_KEYS = Object.freeze({ E: 'end', M: 'mid', I: 'inter', C: 'center', P: 'perp', T: 'tan', N: 'near', Q: 'quad', X: 'node', O: 'off', S: 'clear' });

export function defaultSnaps() { return Object.fromEntries(SNAP_IDS.map((id) => [id, true])); }

/** How far behind a point snap each kind ranks, in snap reaches: a corner beats the line under it. */
const PENALTY = { end: 0, node: 0, center: 0.05, inter: 0.05, quad: 0.1, mid: 0.1, appint: 0.2, perp: 0.25, tan: 0.25, ext: 0.45, par: 0.5, near: 0.75 };

// ------------------------------------------------------------------------------------------ the geometry

/** A curve's whole line or circle (an arc's circle), for apparent intersections: a line made long, a full circle. */
function whole(el) {
  if (el.t === 'line') {
    const u = unit(sub(el.b, el.a));
    if (!u) return null;
    const L = 1e5;
    return { t: 'line', a: sub(el.a, mul(u, L)), b: add(el.b, mul(u, L)) };
  }
  if (el.t === 'circle' || el.t === 'arc') return el.r > EPS ? { t: 'circle', c: el.c, r: el.r } : null;
  return null;
}

/** Is angle t (of a point seen from an arc's center) on the arc's sweep? */
function onSweep(el, p) {
  if (el.t !== 'arc' || Math.abs(el.da) >= TAU - 1e-12) return true;
  const sg = el.da > 0 ? 1 : -1;
  let phi = sg * (Math.atan2(p[1] - el.c[1], p[0] - el.c[0]) - el.a0);
  phi = ((phi % TAU) + TAU) % TAU;
  const tol = 1e-9 / Math.max(el.r, 1e-12);
  return phi <= Math.abs(el.da) + tol || phi >= TAU - tol;
}

/**
 * The feet of the perpendiculars from p to a curve: on a line's whole line, on a
 * circle both ways from its center (the near and the far side), on an arc those on its sweep.
 */
export function perpFeet(p, el) {
  if (!okPt(p) || !el) return [];
  if (el.t === 'line') {
    const v = sub(el.b, el.a), L2 = dot(v, v);
    if (L2 < EPS * EPS) return [];
    const t = dot(sub(p, el.a), v) / L2;
    const f = add(el.a, mul(v, t));
    return dist(f, p) > EPS ? [f] : [];
  }
  if (el.t === 'circle' || el.t === 'arc') {
    const u = unit(sub(p, el.c));
    if (!u) return [];
    return [add(el.c, mul(u, el.r)), sub(el.c, mul(u, el.r))].filter((f) => onSweep(el, f) && dist(f, p) > EPS);
  }
  return [];
}

/** Where lines from p touch a circle or an arc (p outside it): two points on a circle, those on an arc's sweep. */
export function tangentPoints(p, el) {
  if (!okPt(p) || !el || (el.t !== 'circle' && el.t !== 'arc')) return [];
  const w = sub(p, el.c), d = len(w);
  if (d <= el.r + EPS) return [];
  const base = Math.atan2(w[1], w[0]), al = Math.acos(el.r / d);
  return [base + al, base - al].map((a) => [el.c[0] + el.r * Math.cos(a), el.c[1] + el.r * Math.sin(a)]).filter((t) => onSweep(el, t));
}

/**
 * A point on a curve's extension near q (within tol): past a line's end along its line, past an arc's end round its
 * circle. { p, d, guide: { a, b } (from the end to the point) | { arc } } or null.
 */
export function extensionAt(el, q, tol) {
  if (!el || !okPt(q)) return null;
  if (el.t === 'line') {
    const v = sub(el.b, el.a), L2 = dot(v, v);
    if (L2 < EPS * EPS) return null;
    const t = dot(sub(q, el.a), v) / L2;
    if (t >= 0 && t <= 1) return null;
    const f = add(el.a, mul(v, t)), d = dist(f, q);
    if (d > tol) return null;
    return { p: f, d, guide: { a: t > 1 ? el.b : el.a, b: f } };
  }
  if (el.t === 'arc') {
    const w = sub(q, el.c), r = len(w);
    if (Math.abs(r - el.r) > tol || r < EPS) return null;
    const f = add(el.c, mul(w, el.r / r));
    if (onSweep(el, f)) return null;
    // the end it carries on from: the nearer one round the circle
    const s = [el.c[0] + el.r * Math.cos(el.a0), el.c[1] + el.r * Math.sin(el.a0)];
    const e = [el.c[0] + el.r * Math.cos(el.a0 + el.da), el.c[1] + el.r * Math.sin(el.a0 + el.da)];
    const from = dist(f, s) <= dist(f, e) ? s : e;
    return { p: f, d: Math.abs(r - el.r), guide: { arc: { c: el.c, r: el.r, from, to: f } } };
  }
  return null;
}

/** A point near q on the line through `from` parallel to a line: { p, d, guide: { a, b } } or null. */
export function parallelAt(from, el, q, tol) {
  if (!okPt(from) || !el || el.t !== 'line' || !okPt(q)) return null;
  const u = unit(sub(el.b, el.a));
  if (!u) return null;
  const s = dot(sub(q, from), u);
  const f = add(from, mul(u, s)), d = dist(f, q);
  if (d > tol || Math.abs(s) <= tol) return null;
  return { p: f, d, guide: { a: from, b: add(f, mul(u, Math.sign(s) * tol * 3)) } };
}

/** Where two curves' wholes cross (lines run on, arcs round their circles), but not where they really meet. */
export function apparentAt(e1, e2) {
  const A = whole(e1), B = whole(e2);
  if (!A || !B) return [];
  const real = intersectElems(e1, e2) || [];
  return (intersectElems(A, B) || []).filter((p) => !real.some((r) => dist(r, p) <= 1e-6));
}

// ------------------------------------------------------------------------------------------ the snaps

/**
 * Every snap near paper point q, best first (see the header). Point snaps within tol of q; the curves within tol of q
 * give Nearest, Intersection (pairs of them), Perpendicular and Tangent (from `from`); the acquired curves give Extension,
 * Parallel (from `from`) and, with the curves near q, Apparent Intersection. Ranked by how far each is from q plus its
 * kind's penalty; two at one place: the better one only.
 */
export function snapCandidates(scene, q, { tol = 0.05, kinds = null, only = null, from = null, acquired = [], skip = null, maxPairs = 30 } = {}) {
  if (!scene || !okPt(q) || only === 'off') return [];
  const on = (k) => (only ? only === k : !kinds || kinds[k] !== false);
  const out = [];
  const meta = (e) => ({ ...(e.id !== undefined ? { id: e.id } : {}), ...(e.view !== undefined ? { view: e.view } : {}), ...(e.src ? { src: e.src } : {}) });
  for (const s of scene.pts || []) {
    if ((skip && s.id === skip) || !on(s.kind) || !okPt(s.q)) continue;
    const d = dist(s.q, q);
    if (d <= tol) out.push({ q: s.q, kind: s.kind, d, ...meta(s) });
  }
  // the curves under the pointer
  const near = [];
  for (const e of scene.elems || []) {
    if (skip && e.id === skip) continue;
    const el = e.el;
    // (a cheap look first: a busy plan's background has tens of thousands of lines)
    if (el?.t === 'line') {
      if (q[0] < Math.min(el.a[0], el.b[0]) - tol || q[0] > Math.max(el.a[0], el.b[0]) + tol
        || q[1] < Math.min(el.a[1], el.b[1]) - tol || q[1] > Math.max(el.a[1], el.b[1]) + tol) continue;
    } else if (el && (el.t === 'circle' || el.t === 'arc')) {
      if (Math.abs(Math.hypot(q[0] - el.c[0], q[1] - el.c[1]) - el.r) > tol) continue;
    }
    const r = nearestOnElem(el, q);
    if (r && r.d <= tol) near.push({ e, p: r.p, d: r.d });
  }
  near.sort((a, b) => a.d - b.d);
  const N = near.slice(0, maxPairs);
  if (on('near')) for (const n of N) out.push({ q: n.p, kind: 'near', d: n.d, el: n.e.el, ...meta(n.e) });
  if (on('inter')) {
    for (let i = 0; i < N.length; i++) {
      for (let j = i + 1; j < N.length; j++) {
        for (const p of intersectElems(N[i].e.el, N[j].e.el) || []) {
          const d = dist(p, q);
          // (a view's line seen at its own crossing with itself: two pieces of one polyline meet at their shared point)
          if (d <= tol) out.push({ q: p, kind: 'inter', d, ...meta(N[i].e) });
        }
      }
    }
  }
  if (okPt(from)) {
    if (on('perp')) for (const n of N) for (const f of perpFeet(from, n.e.el)) out.push({ q: f, kind: 'perp', d: dist(f, q), el: n.e.el, ...meta(n.e) });
    if (on('tan')) for (const n of N) for (const t of tangentPoints(from, n.e.el)) out.push({ q: t, kind: 'tan', d: dist(t, q), el: n.e.el, ...meta(n.e) });
  }
  const acq = (acquired || []).filter((a) => a?.el && !(skip && a.id === skip));
  if (on('ext')) for (const a of acq) { const x = extensionAt(a.el, q, tol); if (x) out.push({ q: x.p, kind: 'ext', d: x.d, guide: x.guide, el: a.el, ...meta(a) }); }
  if (okPt(from) && on('par')) for (const a of acq) { const x = parallelAt(from, a.el, q, tol); if (x) out.push({ q: x.p, kind: 'par', d: x.d, guide: x.guide, el: a.el, ...meta(a) }); }
  if (on('appint')) {
    const L = [...acq.map((a) => ({ e: a })), ...N];
    const seen = new Set();
    const uniq = L.filter((x) => { if (seen.has(x.e.el)) return false; seen.add(x.e.el); return true; }).slice(0, 12);
    for (let i = 0; i < uniq.length; i++) {
      for (let j = i + 1; j < uniq.length; j++) {
        for (const p of apparentAt(uniq[i].e.el, uniq[j].e.el)) {
          const d = dist(p, q);
          if (d <= tol) out.push({ q: p, kind: 'appint', d, guide: { from: [uniq[i].e.el, uniq[j].e.el] }, ...meta(uniq[i].e) });
        }
      }
    }
  }
  for (const c of out) c.score = c.d + (PENALTY[c.kind] ?? 0.5) * tol;
  out.sort((a, b) => a.score - b.score);
  // one snap a place (the better one), so Tab moves somewhere new each time
  const kept = [];
  const same = Math.max(tol * 0.08, 1e-7);
  for (const c of out) if (!kept.some((k) => dist(k.q, c.q) <= same)) kept.push(c);
  return kept;
}
