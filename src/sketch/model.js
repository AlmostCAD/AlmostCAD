// Sketch data model (stored inside a 'sketch' feature) and geometry queries.
// Entities: point {t:'point', x, y, fixed, cons, ref}, line {t:'line', p1, p2, cons},
// circle {t:'circle', c, r, cons}, arc {t:'arc', c, s, e, cons} (CCW from s to e), spline {t:'spline', pts:[ids], cons}.
// (0.113.0) ellipse {t:'ellipse', c, m, n, cons} (center, major and minor axis ends), elliptical arc {t:'earc', c, m, n,
// s, e, cons} (counterclockwise from s to e), conic {t:'conic', p1, p2, apex, rho, cons}, control point spline
// {t:'cspline', pts, closed, degree: 3, cons} and text {t:'text', p0..p3 (its frame's corners), frame: [4 lines], ...}
// (src/sketch/textshape.js). The points each kind is built on: KIND_POINTS below.
// Constraints live in sk.cons, dimensions in sk.dims (each dimension references a document parameter).

import { ellipseOf, ellipseSpan, ellipsePoints, ellipseClosest, ellipseParam, ellipseTangent, conicPoints, bsplinePoints, closestOnPolyline } from './curves.js';
import { textPolylines, textCurves } from './textshape.js';

export const ORIGIN_ID = '_o';
const TAU = Math.PI * 2;
/** (0.113.0) The point ids each entity kind is built on, by key (splines and control point splines: their `pts`). */
export const KIND_POINTS = {
  line: ['p1', 'p2'], circle: ['c'], arc: ['c', 's', 'e'],
  ellipse: ['c', 'm', 'n'], earc: ['c', 'm', 'n', 's', 'e'], conic: ['p1', 'p2', 'apex'], text: ['p0', 'p1', 'p2', 'p3'],
};
/** (0.113.0) Kinds whose points are a list. */
const LIST_KINDS = new Set(['spline', 'cspline']);

export function newSketchData() {
  return {
    ents: { [ORIGIN_ID]: { t: 'point', x: 0, y: 0, fixed: true, origin: true } },
    cons: [],
    dims: [],
    proj: [],
    seq: 0,
  };
}

export function nid(sk, prefix) {
  sk.seq = (sk.seq || 0) + 1;
  return `${prefix}${sk.seq}`;
}

export function addPoint(sk, x, y, extra = {}) {
  const id = nid(sk, 'p');
  sk.ents[id] = { t: 'point', x, y, ...extra };
  return id;
}
export function addLine(sk, p1, p2, cons = false) {
  const id = nid(sk, 'l');
  sk.ents[id] = { t: 'line', p1, p2, cons: !!cons };
  return id;
}
export function addCircle(sk, c, r, cons = false) {
  const id = nid(sk, 'c');
  sk.ents[id] = { t: 'circle', c, r, cons: !!cons };
  return id;
}
export function addArc(sk, c, s, e, cons = false) {
  const id = nid(sk, 'a');
  sk.ents[id] = { t: 'arc', c, s, e, cons: !!cons };
  return id;
}
export function addSpline(sk, pts, cons = false) {
  const id = nid(sk, 's');
  sk.ents[id] = { t: 'spline', pts, cons: !!cons };
  return id;
}
// (0.113.0) the new curves
export function addEllipse(sk, c, m, n, cons = false) {
  const id = nid(sk, 'e');
  sk.ents[id] = { t: 'ellipse', c, m, n, cons: !!cons };
  return id;
}
export function addEllipticalArc(sk, c, m, n, s, e, cons = false) {
  const id = nid(sk, 'ea');
  sk.ents[id] = { t: 'earc', c, m, n, s, e, cons: !!cons };
  return id;
}
export function addConic(sk, p1, p2, apex, rho = 0.5, cons = false) {
  const id = nid(sk, 'cn');
  sk.ents[id] = { t: 'conic', p1, p2, apex, rho, cons: !!cons };
  return id;
}
export function addControlSpline(sk, pts, closed = false, cons = false) {
  const id = nid(sk, 'cs');
  sk.ents[id] = { t: 'cspline', pts, closed: !!closed, degree: 3, cons: !!cons };
  return id;
}
export function addCons(sk, c) {
  const id = nid(sk, 'k');
  sk.cons.push({ id, ...c });
  return id;
}

export const pt = (sk, id) => { const p = sk.ents[id]; return p ? [p.x, p.y] : null; };

/**
 * (0.86.0, shared 0.118.0 B8x) A sketch's own points: not the corners of its rectangles, the ends of its lines or the
 * centres of its circles, nor its origin or construction points - what a hole at "all" points of a sketch drills.
 */
export function ownPointIds(sk) {
  const ents = sk?.ents || {};
  const used = new Set();
  for (const e of Object.values(ents)) {
    for (const k of ['p1', 'p2', 'c', 's', 'e', 'a', 'b']) if (typeof e?.[k] === 'string') used.add(e[k]);
    for (const q of Array.isArray(e?.pts) ? e.pts : []) used.add(q);
  }
  return Object.entries(ents).filter(([id, e]) => e?.t === 'point' && !e.origin && !e.cons && !used.has(id)).map(([id]) => id);
}

/**
 * (0.118.0 B8x) A hole's sketch points with every {kind: "sketchPoint", sketch, all: true} read again now: one entry
 * per point the sketch has of its own (a point added to the sketch later gets its hole). sketchOf(id) -> the sketch's
 * feature ({sk}). Other entries (a point by id, On Face's) stay as they are.
 */
export function expandAllPoints(points, sketchOf) {
  return (points || []).flatMap((p) => (p?.kind === 'sketchPoint' && p.all
    ? ownPointIds(sketchOf(p.sketch)?.sk).map((id) => ({ kind: 'sketchPoint', sketch: p.sketch, id }))
    : [p]));
}
export const CURVE_KINDS = new Set(['line', 'circle', 'arc', 'spline', 'ellipse', 'earc', 'conic', 'cspline', 'text']);
export const isCurve = (e) => !!e && CURVE_KINDS.has(e.t);
/** (0.113.0) An ellipse or elliptical arc as math ({ c, u, v, a, b }), or null. */
export function ellipseGeom(sk, e) { return ellipseOf(pt(sk, e.c), pt(sk, e.m), pt(sk, e.n)); }
/** (0.113.0) The open ends of a curve (lines, arcs, splines, elliptical arcs, conics, open control point splines). */
export function curveEnds(e) {
  if (!e) return [];
  if (e.t === 'line') return [e.p1, e.p2];
  if (e.t === 'arc' || e.t === 'earc') return [e.s, e.e];
  if (e.t === 'conic') return [e.p1, e.p2];
  if ((e.t === 'spline' || e.t === 'cspline') && !e.closed && e.pts?.length) return [e.pts[0], e.pts[e.pts.length - 1]];
  return [];
}

/** Radius of an arc from its center and start point. */
export function arcRadius(sk, a) {
  const c = sk.ents[a.c], s = sk.ents[a.s];
  return Math.hypot(s.x - c.x, s.y - c.y);
}
export function arcAngles(sk, a) {
  const c = sk.ents[a.c], s = sk.ents[a.s], e = sk.ents[a.e];
  const a0 = Math.atan2(s.y - c.y, s.x - c.x);
  let a1 = Math.atan2(e.y - c.y, e.x - c.x);
  while (a1 <= a0 + 1e-12) a1 += TAU;
  return [a0, a1];
}

/** Points referenced by an entity (for deletion/dragging). */
export function entPoints(e) {
  if (!e) return [];
  if (LIST_KINDS.has(e.t)) return [...(e.pts || [])];
  const keys = KIND_POINTS[e.t];
  return keys ? keys.map((k) => e[k]) : [];
}

/** Curves (non-construction) as 2D geometry for region detection. */
export function profileCurves(sk) {
  const out = [];
  for (const [id, e] of Object.entries(sk.ents)) {
    if (!isCurve(e) || e.cons) continue;
    if (e.t === 'text') { out.push(...textCurves(sk, id)); continue; }
    const g = curveGeom(sk, id);
    if (g) out.push(g);
  }
  return out;
}

/** 2D geometry of a curve entity in the profile/loop format. */
export function curveGeom(sk, id) {
  const e = sk.ents[id];
  if (!e) return null;
  if (e.t === 'line') return { id, type: 'line', a: pt(sk, e.p1), b: pt(sk, e.p2) };
  if (e.t === 'circle') return { id, type: 'circle', c: pt(sk, e.c), r: e.r };
  if (e.t === 'arc') {
    const [a0, a1] = arcAngles(sk, e);
    return { id, type: 'arc', c: pt(sk, e.c), r: arcRadius(sk, e), a0, a1 };
  }
  if (e.t === 'spline') return { id, type: 'polyline', pts: splinePoints(sk, e), closed: false };
  // (0.113.0) the smooth curves go to the profiles as fine polylines marked smooth: the kernel makes each run of them
  // one smooth edge again (src/kernel/occ.js loopToWire)
  if (e.t === 'ellipse' || e.t === 'earc' || e.t === 'conic' || e.t === 'cspline') {
    const pts = curvePolyline(sk, id, 128);
    if (pts.length < 2) return null;
    const closed = e.t === 'ellipse' || (e.t === 'cspline' && e.closed);
    return { id, type: 'polyline', pts: closed ? pts.slice(0, -1) : pts, closed, smooth: true };
  }
  return null;
}

/** Sample a fit-point spline (centripetal Catmull-Rom through the fit points). */
export function splinePoints(sk, e, perSeg = 16) {
  const P = e.pts.map((id) => pt(sk, id)).filter(Boolean);
  if (P.length < 2) return P;
  if (P.length === 2) return P;
  const out = [];
  const ext = [
    [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]],
    ...P,
    [2 * P[P.length - 1][0] - P[P.length - 2][0], 2 * P[P.length - 1][1] - P[P.length - 2][1]],
  ];
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    const tj = (ti, a, b) => ti + Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || ti + 1e-6;
    const t0 = 0, t1 = tj(t0, p0, p1), t2 = tj(t1, p1, p2), t3 = tj(t2, p2, p3);
    for (let k = 0; k < perSeg; k++) {
      const t = t1 + (t2 - t1) * (k / perSeg);
      const A1 = lerp2(p0, p1, (t - t0) / (t1 - t0)), A2 = lerp2(p1, p2, (t - t1) / (t2 - t1)), A3 = lerp2(p2, p3, (t - t2) / (t3 - t2));
      const B1 = lerp2(A1, A2, (t - t0) / (t2 - t0)), B2 = lerp2(A2, A3, (t - t1) / (t3 - t1));
      out.push(lerp2(B1, B2, (t - t1) / (t2 - t1)));
    }
  }
  out.push(P[P.length - 1]);
  return out;
}
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Polyline for drawing a curve entity. */
export function curvePolyline(sk, id, seg = 96) {
  const e = sk.ents[id];
  if (!e) return [];
  if (e.t === 'line') return [pt(sk, e.p1), pt(sk, e.p2)];
  if (e.t === 'circle') {
    const c = pt(sk, e.c);
    const n = Math.max(48, seg);
    const out = [];
    for (let i = 0; i <= n; i++) out.push([c[0] + e.r * Math.cos((i / n) * TAU), c[1] + e.r * Math.sin((i / n) * TAU)]);
    return out;
  }
  if (e.t === 'arc') {
    const c = pt(sk, e.c), r = arcRadius(sk, e);
    const [a0, a1] = arcAngles(sk, e);
    const n = Math.max(8, Math.ceil(((a1 - a0) / TAU) * seg));
    const out = [];
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    return out;
  }
  if (e.t === 'spline') return splinePoints(sk, e);
  if (e.t === 'ellipse' || e.t === 'earc') {
    const E = ellipseGeom(sk, e);
    if (!E) return [];
    if (e.t === 'ellipse') return ellipsePoints(E, 0, TAU, Math.max(64, seg));
    const [t0, t1] = ellipseSpan(E, pt(sk, e.s), pt(sk, e.e));
    return ellipsePoints(E, t0, t1, Math.max(12, Math.ceil(((t1 - t0) / TAU) * Math.max(64, seg))));
  }
  if (e.t === 'conic') {
    const a = pt(sk, e.p1), b = pt(sk, e.p2), c = pt(sk, e.apex);
    return a && b && c ? conicPoints(a, c, b, e.rho ?? 0.5, Math.max(24, seg / 2)) : [];
  }
  if (e.t === 'cspline') {
    const P = e.pts.map((p) => pt(sk, p)).filter(Boolean);
    return bsplinePoints(P, { closed: !!e.closed, degree: e.degree || 3, perSpan: Math.max(8, Math.round(seg / 6)) });
  }
  if (e.t === 'text') return textPolylines(sk, id)[0] || [];
  return [];
}

/** (0.113.0) Every polyline a curve entity is drawn with (text: one a contour; the others: one). */
export function curvePolylines(sk, id, seg = 96) {
  const e = sk.ents[id];
  if (e?.t === 'text') return textPolylines(sk, id);
  const p = curvePolyline(sk, id, seg);
  return p.length ? [p] : [];
}

/** Closest point on a curve entity to p: {p:[x,y], d, t (param 0..1 for lines)} */
export function closestOnCurve(sk, id, p) {
  const e = sk.ents[id];
  if (e.t === 'line') {
    const a = pt(sk, e.p1), b = pt(sk, e.p2);
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy;
    let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
    const tc = Math.max(0, Math.min(1, t));
    const q = [a[0] + dx * tc, a[1] + dy * tc];
    return { p: q, d: Math.hypot(q[0] - p[0], q[1] - p[1]), t: tc, tRaw: t };
  }
  if (e.t === 'circle' || e.t === 'arc') {
    const c = pt(sk, e.c);
    const r = e.t === 'circle' ? e.r : arcRadius(sk, e);
    let ang = Math.atan2(p[1] - c[1], p[0] - c[0]);
    if (e.t === 'arc') {
      const [a0, a1] = arcAngles(sk, e);
      let a = ang;
      while (a < a0) a += TAU;
      while (a > a0 + TAU) a -= TAU;
      if (a > a1) {
        // outside the arc span: clamp to nearest end
        const ds = Math.abs(normPi(ang - a0)), de = Math.abs(normPi(ang - a1));
        ang = ds < de ? a0 : a1;
      } else ang = a;
    }
    const q = [c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang)];
    return { p: q, d: Math.hypot(q[0] - p[0], q[1] - p[1]), ang };
  }
  if (e.t === 'ellipse' || e.t === 'earc') {
    const E = ellipseGeom(sk, e);
    if (!E) return { p, d: Infinity };
    const span = e.t === 'earc' ? ellipseSpan(E, pt(sk, e.s), pt(sk, e.e)) : [null, null];
    const r = ellipseClosest(E, p, span[0], span[1]);
    return { p: r.p, d: r.d, t: r.t };
  }
  if (e.t === 'conic' || e.t === 'cspline' || e.t === 'text') {
    let best = { d: Infinity, p };
    for (const pl of curvePolylines(sk, id, 96)) { const r = closestOnPolyline(pl, p); if (r.d < best.d) best = { p: r.p, d: r.d }; }
    return best;
  }
  if (e.t === 'spline') {
    const pts = splinePoints(sk, e);
    let best = { d: Infinity };
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      const q = [a[0] + dx * t, a[1] + dy * t];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < best.d) best = { p: q, d };
    }
    return best;
  }
  return { p, d: Infinity };
}
const normPi = (a) => { a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a; };

/** Tangent direction (unit) of a curve at one of its endpoints (pointing away from the endpoint, into the curve). */
export function endTangent(sk, curveId, pointId) {
  const e = sk.ents[curveId];
  if (e.t === 'line') {
    const a = pt(sk, e.p1), b = pt(sk, e.p2);
    const d = pointId === e.p1 ? [b[0] - a[0], b[1] - a[1]] : [a[0] - b[0], a[1] - b[1]];
    const L = Math.hypot(d[0], d[1]) || 1;
    return [d[0] / L, d[1] / L];
  }
  if (e.t === 'arc') {
    const c = pt(sk, e.c);
    const p = pt(sk, pointId);
    const r = [p[0] - c[0], p[1] - c[1]];
    const L = Math.hypot(r[0], r[1]) || 1;
    // CCW tangent at p is (-ry, rx); at start the curve goes CCW away, at end it arrives CCW (away = CW)
    return pointId === e.s ? [-r[1] / L, r[0] / L] : [r[1] / L, -r[0] / L];
  }
  if (e.t === 'earc') {
    const E = ellipseGeom(sk, e);
    if (!E) return [1, 0];
    const t = ellipseTangent(E, ellipseParam(E, pt(sk, pointId)));
    return pointId === e.s ? t : [-t[0], -t[1]];
  }
  if (e.t === 'conic' || e.t === 'cspline') {
    // a conic leaves its end toward its shoulder; a control point spline toward its next control point
    const ctl = e.t === 'conic' ? e.apex : (pointId === e.pts[0] ? e.pts[1] : e.pts[e.pts.length - 2]);
    const a = pt(sk, pointId), b = pt(sk, ctl);
    if (!a || !b) return [1, 0];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  }
  return [1, 0];
}

/** Curves that use a point id. */
export function curvesUsingPoint(sk, pid) {
  const out = [];
  for (const [id, e] of Object.entries(sk.ents)) {
    if (!isCurve(e) || e.t === 'circle' || e.t === 'ellipse' || e.t === 'text') continue;
    // (0.113.0) only a curve's ends: never a center, an axis end or a control point
    if (e.t === 'line' || e.t === 'arc' || e.t === 'spline' ? entPoints(e).includes(pid) && (e.t !== 'arc' || e.c !== pid) : curveEnds(e).includes(pid)) out.push(id);
  }
  return out;
}

/** Delete entities; also removes orphan points, dependent constraints and dimensions. Returns removed dim params. */
export function deleteEntities(sk, ids) {
  // (0.113.0) a text goes with its frame; its height parameter goes with it
  ids = [...ids];
  const textParams = [];
  for (const id of [...ids]) {
    const e = sk.ents[id];
    // its own construction lines (a text's frame, an ellipse's axes) go with it
    for (const l of [...(e?.frame || []), ...(e?.axes || [])]) if (sk.ents[l] && !ids.includes(l)) ids.push(l);
    if (e?.t === 'text' && e.hp) textParams.push(e.hp);
  }
  const kill = new Set(ids);
  // deleting a curve removes its exclusive points
  for (const id of ids) {
    const e = sk.ents[id];
    if (isCurve(e)) for (const p of entPoints(e)) kill.add(p);
  }
  // keep points still used by other surviving curves
  for (const [id, e] of Object.entries(sk.ents)) {
    if (kill.has(id) || !isCurve(e)) continue;
    for (const p of entPoints(e)) if (kill.has(p) && !ids.includes(p)) kill.delete(p);
  }
  kill.delete(ORIGIN_ID);
  for (const id of kill) delete sk.ents[id];
  const refsKilled = (c) => ['a', 'b', 'c', 'l', 'p', 'e'].some((k) => c[k] && kill.has(c[k]));
  sk.cons = sk.cons.filter((c) => !refsKilled(c));
  const removedParams = [...textParams];
  sk.dims = sk.dims.filter((d) => { if (refsKilled(d)) { removedParams.push(d.param); return false; } return true; });
  pruneHelpers(sk);
  // points that became unused and were not explicitly standalone
  return { removed: [...kill], removedParams };
}

/**
 * (0.113.0) Helper points (a tangency's point of contact with an ellipse: `helper: true`) that no constraint uses any
 * more go. Returns how many went.
 */
export function pruneHelpers(sk) {
  const used = new Set();
  for (const c of sk.cons) for (const k of ['a', 'b', 'l', 'p']) if (c[k]) used.add(c[k]);
  let n = 0;
  for (const [id, e] of Object.entries(sk.ents)) if (e.t === 'point' && e.helper && !used.has(id)) { delete sk.ents[id]; n++; }
  return n;
}

/** Bounding box of the sketch content (2D). */
export function sketchBBox(sk) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const id of Object.keys(sk.ents)) {
    const e = sk.ents[id];
    if (e.origin) continue;
    if (e.helper) continue;
    const pts = e.t === 'point' ? [[e.x, e.y]] : curvePolylines(sk, id, 24).flat();
    for (const p of pts) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
  }
  if (minx === Infinity) return null;
  return { min: [minx, miny], max: [maxx, maxy] };
}

/** Current measured value of a dimension (inches or degrees). */
export function measureDim(sk, d) {
  const P = (id) => pt(sk, id);
  switch (d.t) {
    case 'distance': {
      const a = d.a && sk.ents[d.a]?.t === 'line' ? sk.ents[d.a] : null;
      const p1 = a ? P(a.p1) : P(d.a), p2 = a ? P(a.p2) : P(d.b);
      return Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    }
    case 'hdistance': { const p1 = P(d.a), p2 = P(d.b); return Math.abs(p2[0] - p1[0]); }
    case 'vdistance': { const p1 = P(d.a), p2 = P(d.b); return Math.abs(p2[1] - p1[1]); }
    case 'pldistance': {
      const p = P(d.a), l = sk.ents[d.b];
      const a = P(l.p1), b = P(l.p2);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / (Math.hypot(dx, dy) || 1);
    }
    case 'lldistance': {
      const l1 = sk.ents[d.a], l2 = sk.ents[d.b];
      const p = P(l2.p1);
      const a = P(l1.p1), b = P(l1.p2);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / (Math.hypot(dx, dy) || 1);
    }
    case 'radius': { const e = sk.ents[d.a]; return e.t === 'circle' ? e.r : arcRadius(sk, e); }
    // (0.113.0) an ellipse's half axes: its center to its major / minor axis end
    case 'majorRadius': { const e = sk.ents[d.a]; return Math.hypot(...[0, 1].map((k) => pt(sk, e.m)[k] - pt(sk, e.c)[k])); }
    case 'minorRadius': { const e = sk.ents[d.a]; return Math.hypot(...[0, 1].map((k) => pt(sk, e.n)[k] - pt(sk, e.c)[k])); }
    case 'diameter': { const e = sk.ents[d.a]; return 2 * (e.t === 'circle' ? e.r : arcRadius(sk, e)); }
    case 'angle': {
      const l1 = sk.ents[d.a], l2 = sk.ents[d.b];
      const u = dirOf(sk, l1, d.flip1), v = dirOf(sk, l2, d.flip2);
      const ang = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
      return Math.abs(ang) * 180 / Math.PI;
    }
    default: return NaN;
  }
}
export function dirOf(sk, l, flip) {
  const a = pt(sk, l.p1), b = pt(sk, l.p2);
  const d = [b[0] - a[0], b[1] - a[1]];
  const L = Math.hypot(d[0], d[1]) || 1;
  return flip ? [-d[0] / L, -d[1] / L] : [d[0] / L, d[1] / L];
}
