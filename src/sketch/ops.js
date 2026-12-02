// Sketch modify operations and constraint application (pure functions on the sketch model).
import {
  ORIGIN_ID, isCurve, entPoints, pt, addPoint, addLine, addArc, addCircle, addCons, arcRadius, arcAngles,
  closestOnCurve, curveGeom, deleteEntities, nid, KIND_POINTS, curveEnds, curvePolyline, ellipseGeom, addEllipticalArc,
} from './model.js';
import { ellipseParam, ellipseSpan, ellipseAt } from './curves.js';
import { segSegIntersect, segCircleIntersect, circleCircleIntersect, normAngle } from '../core/math2d.js';

const TAU = Math.PI * 2;

/** Merge point b into point a (all references updated). Returns surviving id. */
export function mergePoints(sk, a, b) {
  if (a === b) return a;
  const ea = sk.ents[a], eb = sk.ents[b];
  if (!ea || !eb) return a;
  // keep the fixed/projected/origin one
  let keep = a, drop = b;
  if (eb.origin || (eb.ref && !ea.origin) || (eb.fixed && !ea.fixed && !ea.ref && !ea.origin)) { keep = b; drop = a; }
  for (const e of Object.values(sk.ents)) {
    // (0.113.0) every kind by the points it is built on (model.js KIND_POINTS; splines: their list)
    for (const k of KIND_POINTS[e.t] || []) if (e[k] === drop) e[k] = keep;
    if (Array.isArray(e.pts)) e.pts = e.pts.map((p) => (p === drop ? keep : p));
  }
  for (const c of sk.cons) for (const k of ['a', 'b', 'l', 'p']) if (c[k] === drop) c[k] = keep;
  for (const d of sk.dims) for (const k of ['a', 'b']) if (d[k] === drop) d[k] = keep;
  delete sk.ents[drop];
  // remove degenerate constraints (same point twice)
  sk.cons = sk.cons.filter((c) => !(c.t === 'coincident' && c.a === c.b));
  // remove zero-length lines created by the merge
  for (const [id, e] of Object.entries(sk.ents)) if (e.t === 'line' && e.p1 === e.p2) delete sk.ents[id];
  return keep;
}

/** Does a constraint of this type already exist between these refs? */
function hasCons(sk, t, a, b) {
  return sk.cons.some((c) => c.t === t && ((c.a === a && c.b === b) || (c.a === b && c.b === a) || (!b && c.a === a && !c.b)));
}

/**
 * Apply a constraint described by type + selected entity ids. Returns {ok, msg}.
 * Selections: arrays of entity ids (points/curves) in pick order.
 */
export function applyConstraint(sk, t, ids) {
  const T = (id) => sk.ents[id]?.t;
  const lines = ids.filter((id) => T(id) === 'line');
  const points = ids.filter((id) => T(id) === 'point');
  const circ = ids.filter((id) => T(id) === 'circle' || T(id) === 'arc');
  const add = (c) => { if (!hasCons(sk, c.t, c.a, c.b)) addCons(sk, c); return { ok: true }; };
  // (0.113.0) the new curves: what each constraint can take of them
  const more = applyConstraintMore(sk, t, ids, add);
  if (more) return more;
  switch (t) {
    case 'coincident': {
      if (points.length >= 2) { mergePoints(sk, points[0], points[1]); return { ok: true }; }
      if (points.length === 1 && ids.length >= 2) {
        const cv = ids.find((id) => id !== points[0] && isCurve(sk.ents[id]));
        if (!cv) return { ok: false, msg: 'Select a point and a curve' };
        if (entPoints(sk.ents[cv]).includes(points[0])) return { ok: false, msg: 'Point already on curve' };
        return add({ t: 'coincident', a: points[0], b: cv });
      }
      return { ok: false, msg: 'Select two points, or a point and a curve' };
    }
    case 'horizontal':
    case 'vertical': {
      if (lines.length) { for (const l of lines) add({ t, a: l }); return { ok: true }; }
      if (points.length >= 2) return add({ t, a: points[0], b: points[1] });
      return { ok: false, msg: 'Select a line or two points' };
    }
    case 'horizontalVertical': {
      if (lines.length) {
        for (const l of lines) {
          const e = sk.ents[l]; const a = pt(sk, e.p1), b = pt(sk, e.p2);
          add({ t: Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 'horizontal' : 'vertical', a: l });
        }
        return { ok: true };
      }
      if (points.length >= 2) {
        const a = pt(sk, points[0]), b = pt(sk, points[1]);
        return add({ t: Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 'horizontal' : 'vertical', a: points[0], b: points[1] });
      }
      return { ok: false, msg: 'Select a line or two points' };
    }
    case 'parallel':
    case 'perpendicular':
    case 'collinear':
      if (lines.length < 2) return { ok: false, msg: 'Select two lines' };
      return add({ t, a: lines[0], b: lines[1] });
    case 'equal': {
      if (lines.length >= 2) return add({ t, a: lines[0], b: lines[1] });
      if (circ.length >= 2) return add({ t, a: circ[0], b: circ[1] });
      return { ok: false, msg: 'Select two lines or two circles/arcs' };
    }
    case 'concentric':
      if (circ.length < 2) return { ok: false, msg: 'Select two circles or arcs' };
      return add({ t, a: circ[0], b: circ[1] });
    case 'tangent': {
      const curves = ids.filter((id) => isCurve(sk.ents[id]));
      if (curves.length < 2) return { ok: false, msg: 'Select two curves' };
      if (T(curves[0]) === 'line' && T(curves[1]) === 'line') return { ok: false, msg: 'Two lines cannot be tangent' };
      return add({ t, a: curves[0], b: curves[1] });
    }
    case 'midpoint': {
      const p = points[0];
      const cv = ids.find((id) => T(id) === 'line' || T(id) === 'arc');
      if (!p || !cv) return { ok: false, msg: 'Select a point and a line' };
      return add({ t, a: p, b: cv });
    }
    case 'symmetric': {
      // two points + line, or two curves + line
      const axis = ids[ids.length - 1];
      if (T(axis) !== 'line' || ids.length < 3) return { ok: false, msg: 'Select two entities, then the symmetry line' };
      const a = ids[0], b = ids[1];
      if (T(a) === 'point' && T(b) === 'point') return add({ t, a, b, l: axis });
      if (T(a) === 'line' && T(b) === 'line') {
        const ea = sk.ents[a], eb = sk.ents[b];
        addCons(sk, { t, a: ea.p1, b: eb.p2, l: axis });
        addCons(sk, { t, a: ea.p2, b: eb.p1, l: axis });
        return { ok: true };
      }
      if ((T(a) === 'circle' || T(a) === 'arc') && (T(b) === 'circle' || T(b) === 'arc')) {
        addCons(sk, { t, a: sk.ents[a].c, b: sk.ents[b].c, l: axis });
        addCons(sk, { t: 'equal', a, b });
        return { ok: true };
      }
      return { ok: false, msg: 'Select two points, two lines or two circles, then the symmetry line' };
    }
    case 'fix': {
      for (const id of ids) {
        const ex = sk.cons.findIndex((c) => c.t === 'fix' && c.a === id);
        if (ex >= 0) sk.cons.splice(ex, 1);
        else addCons(sk, { t: 'fix', a: id });
      }
      return { ok: true };
    }
    default: return { ok: false, msg: `Unknown constraint ${t}` };
  }
}

const ROUND = new Set(['ellipse', 'earc']);
const FREE = new Set(['conic', 'cspline']);
/**
 * (0.113.0) Constraints on ellipses, elliptical arcs, conics, control point splines and text: null when none of them is
 * picked (the rules above apply), else { ok, msg }.
 */
function applyConstraintMore(sk, t, ids, add) {
  const T = (id) => sk.ents[id]?.t;
  const kinds = ids.map(T);
  if (!kinds.some((k) => ROUND.has(k) || FREE.has(k) || k === 'text')) return null;
  if (kinds.includes('text') && t !== 'fix') return { ok: false, msg: 'Text takes no constraints: constrain the lines of its frame' };
  const points = ids.filter((id) => T(id) === 'point');
  const curves = ids.filter((id) => isCurve(sk.ents[id]));
  switch (t) {
    case 'coincident': {
      const cv = curves[0];
      if (points.length !== 1 || !cv) return { ok: false, msg: 'Select a point and a curve' };
      if (FREE.has(T(cv))) return { ok: false, msg: 'A point can sit on a line, circle, arc, ellipse or elliptical arc: on a conic or a control point spline, use its end' };
      if (entPoints(sk.ents[cv]).includes(points[0])) return { ok: false, msg: 'Point already on curve' };
      return add({ t: 'coincident', a: points[0], b: cv });
    }
    case 'concentric': {
      const cs = curves.filter((id) => ['circle', 'arc', 'ellipse', 'earc'].includes(T(id)));
      if (cs.length < 2) return { ok: false, msg: 'Select two circles, arcs or ellipses' };
      return add({ t, a: cs[0], b: cs[1] });
    }
    case 'tangent': {
      if (curves.length < 2) return { ok: false, msg: 'Select two curves' };
      const [a, b] = curves;
      const shared = curveEnds(sk.ents[a]).find((q) => curveEnds(sk.ents[b]).includes(q));
      if (FREE.has(T(a)) || FREE.has(T(b))) {
        const other = FREE.has(T(a)) ? T(b) : T(a);
        if (!shared || !['line', 'arc'].includes(other) || (FREE.has(T(a)) && FREE.has(T(b)))) return { ok: false, msg: 'A conic or a control point spline is tangent at an end it shares with a line or an arc' };
        return add({ t, a, b });
      }
      if (!['line', 'circle', 'arc', 'ellipse', 'earc'].includes(T(a)) || !['line', 'circle', 'arc', 'ellipse', 'earc'].includes(T(b))) return { ok: false, msg: 'Select two curves' };
      if (shared && [a, b].every((x) => T(x) !== 'circle' && T(x) !== 'ellipse')) return add({ t, a, b });
      // no shared end: a point of contact on both (kept with the constraint, gone with it)
      const q = nearestBetween(sk, a, b);
      const p = addPoint(sk, q[0], q[1], { helper: true });
      addCons(sk, { t, a, b, p });
      return { ok: true };
    }
    case 'fix': return null;
    case 'horizontal': case 'vertical': case 'horizontalVertical':
      if (points.length >= 2) return null;
      return { ok: false, msg: 'Horizontal / Vertical takes a line or two points: an ellipse turns by its axis end (a point)' };
    default:
      return { ok: false, msg: 'That constraint takes lines, circles and arcs: an ellipse takes Coincident, Concentric and Tangent' };
  }
}

/** Where two curves come nearest (the middle of the closest pair of their drawn points). */
function nearestBetween(sk, a, b) {
  const A = curvePolyline(sk, a, 192), B = curvePolyline(sk, b, 192);
  let best = null;
  for (const p of A) {
    const r = closestOnCurve(sk, b, p);
    if (!best || r.d < best.d) best = { d: r.d, q: [(p[0] + r.p[0]) / 2, (p[1] + r.p[1]) / 2] };
  }
  if (!best && B.length) best = { q: B[0] };
  return best ? best.q : [0, 0];
}

// ---------------------------------------------------------------------------- intersections
/** Parameter positions (0..1 for lines, angles for arcs/circles) where curve id is cut by other curves. */
export function cutParams(sk, id) {
  const e = sk.ents[id];
  const g0 = curveGeom(sk, id);
  const params = [];
  const own = new Set(e.axes || []); // (0.113.0) an ellipse's own axes do not cut it
  for (const [oid, o] of Object.entries(sk.ents)) {
    if (oid === id || !isCurve(o) || own.has(oid) || (o.axes || []).includes(id)) continue;
    const g1 = curveGeom(sk, oid);
    if (!g0 || !g1) continue; // text has no single shape (0.113.0)
    const ell = e.t === 'ellipse' || e.t === 'earc' || o.t === 'ellipse' || o.t === 'earc';
    for (const p of intersectGeoms(g0, g1)) params.push(ell ? refineCut(sk, e, o, paramOf(sk, e, p)) : paramOf(sk, e, p));
  }
  return params;
}

/**
 * (0.113.0) An ellipse is cut where its drawn points cross: the crossing made exact (Newton steps along the curve being
 * cut, on the other curve's own equation), so a trimmed end lands on the curve that cut it. Lines, circles, arcs and
 * ellipses have an equation; other kinds keep the drawn crossing.
 */
function refineCut(sk, e, o, t0) {
  const at = (t) => {
    if (e.t === 'line') { const a = pt(sk, e.p1), b = pt(sk, e.p2); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    if (e.t === 'ellipse' || e.t === 'earc') return ellipseAt(ellipseGeom(sk, e), t);
    const c = pt(sk, e.c), r = e.t === 'circle' ? e.r : arcRadius(sk, e);
    return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
  };
  let f;
  if (o.t === 'line') {
    const a = pt(sk, o.p1), b = pt(sk, o.p2);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    f = (q) => ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / L;
  } else if (o.t === 'circle' || o.t === 'arc') {
    const c = pt(sk, o.c), r = o.t === 'circle' ? o.r : arcRadius(sk, o);
    f = (q) => Math.hypot(q[0] - c[0], q[1] - c[1]) - r;
  } else if (o.t === 'ellipse' || o.t === 'earc') {
    const E = ellipseGeom(sk, o);
    if (!E) return t0;
    f = (q) => { const dx = q[0] - E.c[0], dy = q[1] - E.c[1]; const x = (dx * E.u[0] + dy * E.u[1]) / E.a, y = (dx * E.v[0] + dy * E.v[1]) / E.b; return (Math.hypot(x, y) - 1) * Math.min(E.a, E.b); };
  } else return t0;
  let t = t0;
  for (let k = 0; k < 20; k++) {
    const h = 1e-7, v = f(at(t));
    if (Math.abs(v) < 1e-13) break;
    const dv = (f(at(t + h)) - f(at(t - h))) / (2 * h);
    if (!(Math.abs(dv) > 1e-14)) break;
    const nt = t - v / dv;
    if (!Number.isFinite(nt) || Math.abs(nt - t) > 0.2) break;
    t = nt;
  }
  return t;
}
function paramOf(sk, e, p) {
  if (e.t === 'line') {
    const a = pt(sk, e.p1), b = pt(sk, e.p2);
    const dx = b[0] - a[0], dy = b[1] - a[1];
    return ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  }
  if (e.t === 'ellipse' || e.t === 'earc') { const E = ellipseGeom(sk, e); return E ? ellipseParam(E, p) : 0; }
  const c = pt(sk, e.c);
  return Math.atan2(p[1] - c[1], p[0] - c[0]);
}

export function intersectGeoms(g0, g1) {
  const out = [];
  const lineSeg = (g) => ({ a: g.a, b: g.b });
  const circleOf = (g) => ({ c: g.c, r: g.r });
  const onArc = (g, p) => {
    if (g.type !== 'arc') return true;
    const a = normAngle(Math.atan2(p[1] - g.c[1], p[0] - g.c[0]));
    const a0 = normAngle(g.a0);
    let sw = g.a1 - g.a0; while (sw <= 0) sw += TAU; while (sw > TAU) sw -= TAU;
    let d = a - a0; while (d < 0) d += TAU;
    return d <= sw + 1e-9;
  };
  const segs = (g) => {
    if (g.type === 'line') return [lineSeg(g)];
    if (g.type === 'polyline') { const s = []; for (let i = 0; i + 1 < g.pts.length; i++) s.push({ a: g.pts[i], b: g.pts[i + 1] }); if (g.closed && g.pts.length > 2) s.push({ a: g.pts[g.pts.length - 1], b: g.pts[0] }); return s; }
    return null;
  };
  const s0 = segs(g0), s1 = segs(g1);
  if (s0 && s1) {
    for (const a of s0) for (const b of s1) { const r = segSegIntersect(a.a, a.b, b.a, b.b); if (r) out.push(r.p); }
  } else if (s0 && !s1) {
    const c = circleOf(g1);
    for (const a of s0) for (const r of segCircleIntersect(a.a, a.b, c.c, c.r)) if (onArc(g1, r.p)) out.push(r.p);
  } else if (!s0 && s1) {
    const c = circleOf(g0);
    for (const b of s1) for (const r of segCircleIntersect(b.a, b.b, c.c, c.r)) if (onArc(g0, r.p)) out.push(r.p);
  } else {
    for (const p of circleCircleIntersect(g0.c, g0.r, g1.c, g1.r)) if (onArc(g0, p) && onArc(g1, p)) out.push(p);
  }
  return out;
}

/** Infinite-line intersections for extend. */
function rayHits(sk, lineId, fromEnd) {
  const e = sk.ents[lineId];
  const a = pt(sk, e.p1), b = pt(sk, e.p2);
  const start = fromEnd === 'p2' ? b : a;
  const dir = fromEnd === 'p2' ? [b[0] - a[0], b[1] - a[1]] : [a[0] - b[0], a[1] - b[1]];
  const L = Math.hypot(dir[0], dir[1]);
  const u = [dir[0] / L, dir[1] / L];
  const far = [start[0] + u[0] * 1e5, start[1] + u[1] * 1e5];
  const ray = { id: '_ray', type: 'line', a: [start[0] + u[0] * 1e-7, start[1] + u[1] * 1e-7], b: far };
  let best = null;
  for (const [oid, o] of Object.entries(sk.ents)) {
    if (oid === lineId || !isCurve(o)) continue;
    for (const p of intersectGeoms(ray, curveGeom(sk, oid))) {
      const d = (p[0] - start[0]) * u[0] + (p[1] - start[1]) * u[1];
      if (d > 1e-7 && (!best || d < best.d)) best = { d, p, curve: oid };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------- trim / extend / break
/** Trim the piece of curve `id` nearest to `at` (2D point) between neighbouring intersections. */
export function trimAt(sk, id, at) {
  const e = sk.ents[id];
  if (!e || e.ref) return { ok: false, msg: 'Cannot trim this' };
  const cuts = cutParams(sk, id);
  const keepCons = sk.cons.filter((c) => (c.a === id || c.b === id) && ['horizontal', 'vertical', 'parallel', 'perpendicular', 'collinear'].includes(c.t));
  if (e.t === 'line') {
    const a = pt(sk, e.p1), b = pt(sk, e.p2);
    const t = closestOnCurve(sk, id, at).tRaw;
    const inner = [...new Set(cuts.filter((x) => x > 1e-7 && x < 1 - 1e-7).map((x) => +x.toFixed(9)))].sort((x, y) => x - y);
    const lo = [0, ...inner].filter((x) => x <= t).pop();
    const hi = [...inner, 1].find((x) => x >= t);
    const P = (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
    const pieces = [];
    if (lo > 1e-9) pieces.push([0, lo]);
    if (hi < 1 - 1e-9) pieces.push([hi, 1]);
    const p1 = e.p1, p2 = e.p2;
    delete sk.ents[id];
    sk.cons = sk.cons.filter((c) => c.a !== id && c.b !== id);
    const dims = sk.dims.filter((d) => d.a === id || d.b === id);
    sk.dims = sk.dims.filter((d) => d.a !== id && d.b !== id);
    for (const [s0, s1] of pieces) {
      const q1 = s0 === 0 ? p1 : addPoint(sk, ...P(s0));
      const q2 = s1 === 1 ? p2 : addPoint(sk, ...P(s1));
      const nl = addLine(sk, q1, q2, e.cons);
      for (const c of keepCons) addCons(sk, { t: c.t, a: c.a === id ? nl : c.a, b: c.b === id ? nl : c.b });
      // pin the new end on the cutting curve
      for (const [q, s] of [[q1, s0], [q2, s1]]) {
        if (s === 0 || s === 1) continue;
        const host = curveThrough(sk, P(s), nl);
        if (host) addCons(sk, { t: 'coincident', a: q, b: host });
      }
    }
    cleanupOrphans(sk);
    return { ok: true, removedParams: dims.map((d) => d.param) };
  }
  if (e.t === 'circle' || e.t === 'arc') {
    const c = pt(sk, e.c);
    const r = e.t === 'circle' ? e.r : arcRadius(sk, e);
    const ang = Math.atan2(at[1] - c[1], at[0] - c[0]);
    let A = [...new Set(cuts.map((x) => normAngle(x)))].sort((x, y) => x - y);
    if (e.t === 'arc') {
      const [a0, a1] = arcAngles(sk, e);
      const rel = (x) => { let d = normAngle(x) - normAngle(a0); if (d < 0) d += TAU; return d; };
      const span = a1 - a0;
      const inner = A.map(rel).filter((d) => d > 1e-7 && d < span - 1e-7).sort((x, y) => x - y);
      const t = rel(ang);
      const lo = [0, ...inner].filter((x) => x <= t).pop();
      const hi = [...inner, span].find((x) => x >= t);
      const pieces = [];
      if (lo > 1e-9) pieces.push([0, lo]);
      if (hi < span - 1e-9) pieces.push([hi, span]);
      const P = (d) => [c[0] + r * Math.cos(a0 + d), c[1] + r * Math.sin(a0 + d)];
      const cp = e.c, sp = e.s, ep = e.e;
      delete sk.ents[id];
      sk.cons = sk.cons.filter((k) => k.a !== id && k.b !== id);
      const dims = sk.dims.filter((d) => d.a === id);
      sk.dims = sk.dims.filter((d) => d.a !== id);
      for (const [d0, d1] of pieces) {
        const q1 = d0 === 0 ? sp : addPoint(sk, ...P(d0));
        const q2 = d1 === span ? ep : addPoint(sk, ...P(d1));
        addArc(sk, cp, q1, q2, e.cons);
      }
      cleanupOrphans(sk);
      return { ok: true, removedParams: dims.map((d) => d.param) };
    }
    // circle: needs at least 2 cuts
    if (A.length < 2) {
      // whole circle removed
      deleteEntities(sk, [id]);
      return { ok: true };
    }
    const t = normAngle(ang);
    let lo = A.filter((x) => x <= t).pop(); if (lo === undefined) lo = A[A.length - 1];
    let hi = A.find((x) => x >= t); if (hi === undefined) hi = A[0];
    // remaining arc goes from hi to lo (CCW)
    const P = (a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
    const cp = e.c;
    delete sk.ents[id];
    sk.cons = sk.cons.filter((k) => k.a !== id && k.b !== id);
    const dims = sk.dims.filter((d) => d.a === id);
    sk.dims = sk.dims.filter((d) => d.a !== id);
    const s = addPoint(sk, ...P(hi)), en = addPoint(sk, ...P(lo));
    addArc(sk, cp, s, en, e.cons);
    return { ok: true, removedParams: dims.map((d) => d.param) };
  }
  if (e.t === 'spline' || e.t === 'conic' || e.t === 'cspline' || e.t === 'text') { const r = deleteEntities(sk, [id]); return { ok: true, removedParams: r.removedParams }; }
  if (e.t === 'ellipse' || e.t === 'earc') return trimEllipse(sk, id, at, cuts);
  return { ok: false };
}

/**
 * (0.113.0) Trim on an ellipse or an elliptical arc: the piece clicked, between the curves that cross it, goes. An
 * ellipse cut twice or more becomes an elliptical arc (the rest of it); crossed fewer times, it goes whole.
 */
function trimEllipse(sk, id, at, cuts) {
  const e = sk.ents[id];
  const E = ellipseGeom(sk, e);
  if (!E) return { ok: false, msg: 'Cannot trim this' };
  const TAUx = Math.PI * 2;
  const norm = (t, t0) => { let x = t; while (x < t0) x += TAUx; while (x >= t0 + TAUx) x -= TAUx; return x; };
  const tc = ellipseParam(E, at);
  const span = e.t === 'earc' ? ellipseSpan(E, pt(sk, e.s), pt(sk, e.e)) : [tc, tc + TAUx];
  const t0 = span[0], t1 = span[1];
  const inside = [...new Set(cuts.map((x) => norm(x, t0)).filter((x) => x > t0 + 1e-7 && x < t1 - 1e-7).map((x) => +x.toFixed(9)))].sort((a, b) => a - b);
  const removed = [];
  const keepDims = () => { const ds = sk.dims.filter((d) => d.a === id); sk.dims = sk.dims.filter((d) => d.a !== id); removed.push(...ds.map((d) => d.param)); };
  if (e.t === 'ellipse') {
    if (inside.length < 2) { const r = deleteEntities(sk, [id]); return { ok: true, removedParams: r.removedParams }; }
    // the clicked piece runs from the cut before the click to the cut after it (going round)
    const c = norm(tc, inside[0]);
    let lo = inside[inside.length - 1] - TAUx, hi = inside[0];
    for (let i = 0; i + 1 < inside.length; i++) if (c >= inside[i] && c <= inside[i + 1]) { lo = inside[i]; hi = inside[i + 1]; }
    const sP = ellipseAt(E, hi), eP = ellipseAt(E, lo + TAUx);
    keepDims();
    const { c: cc, m, n, cons } = e;
    delete sk.ents[id];
    sk.cons = sk.cons.filter((k) => k.a !== id && k.b !== id);
    const na = addEllipticalArc(sk, cc, m, n, addPoint(sk, sP[0], sP[1]), addPoint(sk, eP[0], eP[1]), cons);
    if (e.axes) sk.ents[na].axes = e.axes.slice();
    return { ok: true, removedParams: removed };
  }
  // an elliptical arc: the pieces on either side of the clicked one stay
  const tcn = norm(tc, t0);
  const lo = [t0, ...inside].filter((x) => x <= tcn).pop() ?? t0;
  const hi = [...inside, t1].find((x) => x >= tcn) ?? t1;
  const { c: cc, m, n, s: s0, e: e0, cons } = e;
  keepDims();
  delete sk.ents[id];
  sk.cons = sk.cons.filter((k) => k.a !== id && k.b !== id);
  const keepAxes = (na) => { if (e.axes) sk.ents[na].axes = e.axes.slice(); };
  if (lo > t0 + 1e-9) { const q = ellipseAt(E, lo); keepAxes(addEllipticalArc(sk, cc, m, n, s0, addPoint(sk, q[0], q[1]), cons)); }
  if (hi < t1 - 1e-9) { const q = ellipseAt(E, hi); keepAxes(addEllipticalArc(sk, cc, m, n, addPoint(sk, q[0], q[1]), e0, cons)); }
  cleanupOrphans(sk);
  return { ok: true, removedParams: removed };
}

function curveThrough(sk, p, exclude) {
  let best = null;
  for (const [id, e] of Object.entries(sk.ents)) {
    if (id === exclude || !isCurve(e)) continue;
    const r = closestOnCurve(sk, id, p);
    if (r.d < 1e-6 && (!best || r.d < best.d)) best = { id, d: r.d };
  }
  return best?.id;
}

function cleanupOrphans(sk) {
  const used = new Set();
  for (const e of Object.values(sk.ents)) if (isCurve(e)) for (const p of entPoints(e)) used.add(p);
  for (const c of sk.cons) for (const k of ['a', 'b', 'l', 'p']) if (c[k]) used.add(c[k]);
  for (const d of sk.dims) for (const k of ['a', 'b']) if (d[k]) used.add(d[k]);
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.t === 'point' && !used.has(id) && !e.origin && !e.standalone && !e.ref) delete sk.ents[id];
  }
}

/** Extend the end of a line nearest `at` to the next intersection. */
export function extendAt(sk, id, at) {
  const e = sk.ents[id];
  if (!e || e.t !== 'line') return { ok: false, msg: 'Extend works on lines' };
  const a = pt(sk, e.p1), b = pt(sk, e.p2);
  const end = Math.hypot(at[0] - a[0], at[1] - a[1]) < Math.hypot(at[0] - b[0], at[1] - b[1]) ? 'p1' : 'p2';
  const hit = rayHits(sk, id, end);
  if (!hit) return { ok: false, msg: 'Nothing to extend to' };
  const pid = e[end];
  // detach shared point if used by others
  const shared = Object.entries(sk.ents).some(([oid, o]) => oid !== id && isCurve(o) && entPoints(o).includes(pid));
  let target = pid;
  if (shared) { target = addPoint(sk, hit.p[0], hit.p[1]); e[end] = target; }
  else { sk.ents[pid].x = hit.p[0]; sk.ents[pid].y = hit.p[1]; }
  addCons(sk, { t: 'coincident', a: target, b: hit.curve });
  return { ok: true };
}

/** Split curve at all its intersections. */
export function breakAt(sk, id) {
  const e = sk.ents[id];
  if (!e || e.t !== 'line') return { ok: false, msg: 'Break works on lines' };
  const a = pt(sk, e.p1), b = pt(sk, e.p2);
  const inner = [...new Set(cutParams(sk, id).filter((x) => x > 1e-7 && x < 1 - 1e-7).map((x) => +x.toFixed(9)))].sort((x, y) => x - y);
  if (!inner.length) return { ok: false, msg: 'No intersections' };
  const P = (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
  const ts = [0, ...inner, 1];
  let prev = e.p1;
  delete sk.ents[id];
  sk.cons = sk.cons.filter((c) => c.a !== id && c.b !== id);
  for (let i = 1; i < ts.length; i++) {
    const q = i === ts.length - 1 ? e.p2 : addPoint(sk, ...P(ts[i]));
    addLine(sk, prev, q, e.cons);
    prev = q;
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------- fillet
/** Fillet the corner shared by two lines (or nearest ends). Returns {ok, arc, removedParams}. */
export function filletLines(sk, l1, l2, r) {
  const A = sk.ents[l1], B = sk.ents[l2];
  if (A?.t !== 'line' || B?.t !== 'line') return { ok: false, msg: 'Select two lines' };
  let shared = [A.p1, A.p2].find((p) => [B.p1, B.p2].includes(p));
  if (!shared) return { ok: false, msg: 'Lines must share a corner' };
  const P = pt(sk, shared);
  const farA = A.p1 === shared ? A.p2 : A.p1, farB = B.p1 === shared ? B.p2 : B.p1;
  const ua = norm2(sub2(pt(sk, farA), P)), ub = norm2(sub2(pt(sk, farB), P));
  const cosT = ua[0] * ub[0] + ua[1] * ub[1];
  const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
  if (theta < 1e-3 || Math.abs(theta - Math.PI) < 1e-3) return { ok: false, msg: 'Lines are parallel' };
  const t = r / Math.tan(theta / 2);
  const La = Math.hypot(...sub2(pt(sk, farA), P)), Lb = Math.hypot(...sub2(pt(sk, farB), P));
  if (t > La + 1e-9 || t > Lb + 1e-9) return { ok: false, msg: 'Radius too large' };
  const ta = [P[0] + ua[0] * t, P[1] + ua[1] * t], tb = [P[0] + ub[0] * t, P[1] + ub[1] * t];
  const bis = norm2([ua[0] + ub[0], ua[1] + ub[1]]);
  const cdist = r / Math.sin(theta / 2);
  const C = [P[0] + bis[0] * cdist, P[1] + bis[1] * cdist];
  // replace shared point usage
  const pa = addPoint(sk, ...ta), pb = addPoint(sk, ...tb), pc = addPoint(sk, ...C);
  if (A.p1 === shared) A.p1 = pa; else A.p2 = pa;
  if (B.p1 === shared) B.p1 = pb; else B.p2 = pb;
  // arc CCW from one tangent point to the other: choose so the arc bulges toward the corner
  const crossv = ua[0] * ub[1] - ua[1] * ub[0];
  const arc = crossv > 0 ? addArc(sk, pc, pb, pa) : addArc(sk, pc, pa, pb);
  addCons(sk, { t: 'tangent', a: l1, b: arc });
  addCons(sk, { t: 'tangent', a: l2, b: arc });
  // remove constraints/dims that referenced the old corner point
  const removedParams = [];
  sk.dims = sk.dims.filter((d) => { if (d.a === shared || d.b === shared) { removedParams.push(d.param); return false; } return true; });
  sk.cons = sk.cons.filter((c) => c.a !== shared && c.b !== shared);
  if (!Object.values(sk.ents).some((e) => isCurve(e) && entPoints(e).includes(shared)) && !sk.ents[shared]?.origin) delete sk.ents[shared];
  return { ok: true, arc, removedParams };
}

// ---------------------------------------------------------------------------- offset
/** Offset a chain of curves by distance d (positive = left of chain direction). Returns new curve ids. */
export function offsetChain(sk, ids, d) {
  // order chain
  const chain = orderChain(sk, ids);
  if (!chain) return { ok: false, msg: 'Select a connected chain' };
  const newIds = [];
  if (chain.length === 1 && sk.ents[chain[0].id].t === 'circle') {
    const e = sk.ents[chain[0].id];
    const nr = e.r + d;
    if (nr <= 0) return { ok: false, msg: 'Offset too large' };
    const c = pt(sk, e.c);
    const nc = addPoint(sk, c[0], c[1]);
    const id = addCircle(sk, nc, nr, e.cons);
    addCons(sk, { t: 'concentric', a: chain[0].id, b: id });
    return { ok: true, ids: [id], first: id };
  }
  // offset each segment as infinite element
  const offs = chain.map(({ id, rev }) => {
    const e = sk.ents[id];
    if (e.t === 'line') {
      let a = pt(sk, e.p1), b = pt(sk, e.p2);
      if (rev) [a, b] = [b, a];
      const u = norm2(sub2(b, a));
      const n = [-u[1], u[0]];
      return { t: 'line', a: [a[0] + n[0] * d, a[1] + n[1] * d], b: [b[0] + n[0] * d, b[1] + n[1] * d], src: id };
    }
    if (e.t === 'arc') {
      const c = pt(sk, e.c), r = arcRadius(sk, e);
      const [a0, a1] = arcAngles(sk, e);
      // chain direction: CCW unless reversed; left offset of a CCW arc moves toward center
      const nr = rev ? r + d : r - d;
      return { t: 'arc', c, r: nr, a0: rev ? a1 : a0, a1: rev ? a0 : a1, rev, src: id };
    }
    return null;
  });
  if (offs.some((o) => !o || (o.t === 'arc' && o.r <= 0))) return { ok: false, msg: 'Cannot offset (radius too small)' };
  const closed = chain.closed;
  // corner points
  const n = offs.length;
  const startOf = (o) => (o.t === 'line' ? o.a : [o.c[0] + o.r * Math.cos(o.a0), o.c[1] + o.r * Math.sin(o.a0)]);
  const endOf = (o) => (o.t === 'line' ? o.b : [o.c[0] + o.r * Math.cos(o.a1), o.c[1] + o.r * Math.sin(o.a1)]);
  const corners = [];
  for (let i = 0; i < n; i++) {
    const cur = offs[i], nxt = offs[(i + 1) % n];
    if (i === n - 1 && !closed) break;
    let p = null;
    if (cur.t === 'line' && nxt.t === 'line') p = lineLine(cur.a, cur.b, nxt.a, nxt.b);
    if (!p) { const e1 = endOf(cur), s2 = startOf(nxt); p = [(e1[0] + s2[0]) / 2, (e1[1] + s2[1]) / 2]; }
    corners.push(p);
  }
  // build points
  const ptIds = [];
  if (!closed) ptIds.push(addPoint(sk, ...startOf(offs[0])));
  for (const c of corners) ptIds.push(addPoint(sk, ...c));
  if (!closed) ptIds.push(addPoint(sk, ...endOf(offs[n - 1])));
  for (let i = 0; i < n; i++) {
    const s = closed ? ptIds[(i - 1 + n) % n] : ptIds[i];
    const e = closed ? ptIds[i] : ptIds[i + 1];
    const o = offs[i];
    const src = sk.ents[o.src];
    let id;
    if (o.t === 'line') {
      id = addLine(sk, s, e, src.cons);
      addCons(sk, { t: 'parallel', a: o.src, b: id });
    } else {
      const cp = addPoint(sk, ...o.c);
      id = o.rev ? addArc(sk, cp, e, s, src.cons) : addArc(sk, cp, s, e, src.cons);
      addCons(sk, { t: 'concentric', a: o.src, b: id });
    }
    newIds.push(id);
  }
  // tangency between consecutive line/arc pieces
  for (let i = 0; i < newIds.length - (closed ? 0 : 1); i++) {
    const a = newIds[i], b = newIds[(i + 1) % newIds.length];
    if (sk.ents[a].t !== sk.ents[b].t || sk.ents[a].t === 'arc') {
      if (sk.ents[a].t === 'line' && sk.ents[b].t === 'line') continue;
      if (sk.cons.some((c) => c.t === 'tangent' && ((c.a === chain[i].id && c.b === chain[(i + 1) % chain.length].id) || (c.b === chain[i].id && c.a === chain[(i + 1) % chain.length].id)))) addCons(sk, { t: 'tangent', a, b });
    }
  }
  return { ok: true, ids: newIds, first: newIds[0] };
}

/** Order selected curves into a connected chain [{id, rev}] with .closed flag. */
export function orderChain(sk, ids) {
  const curves = ids.filter((id) => ['line', 'arc', 'circle'].includes(sk.ents[id]?.t));
  if (!curves.length) return null;
  if (curves.length === 1) { const r = [{ id: curves[0], rev: false }]; r.closed = sk.ents[curves[0]].t === 'circle'; return r; }
  const ends = (id) => { const e = sk.ents[id]; return e.t === 'line' ? [e.p1, e.p2] : [e.s, e.e]; };
  const rest = new Set(curves);
  // start at a curve with a free end if possible
  const deg = new Map();
  for (const id of curves) for (const p of ends(id)) deg.set(p, (deg.get(p) || 0) + 1);
  let start = curves.find((id) => ends(id).some((p) => deg.get(p) === 1)) || curves[0];
  const startFree = ends(start).find((p) => deg.get(p) === 1);
  let rev = startFree ? ends(start)[1] === startFree : false;
  const out = [{ id: start, rev }];
  rest.delete(start);
  let tip = rev ? ends(start)[0] : ends(start)[1];
  while (rest.size) {
    const next = [...rest].find((id) => ends(id).includes(tip));
    if (!next) return null;
    const [a, b] = ends(next);
    const r = b === tip;
    out.push({ id: next, rev: r });
    tip = r ? a : b;
    rest.delete(next);
  }
  const first = out[0];
  const firstStart = first.rev ? ends(first.id)[1] : ends(first.id)[0];
  out.closed = tip === firstStart;
  return out;
}

// ---------------------------------------------------------------------------- copy / mirror / pattern
/** Copy entities applying a point transform fn([x,y]) -> [x,y]. Returns {map: oldId->newId, ids}. */
export function copyEntities(sk, ids, xf, { reverseArcs = false } = {}) {
  const map = new Map();
  const ptCopy = (pid) => {
    if (map.has(pid)) return map.get(pid);
    const p = sk.ents[pid];
    const q = xf([p.x, p.y]);
    const nidp = addPoint(sk, q[0], q[1]);
    map.set(pid, nidp);
    return nidp;
  };
  const out = [];
  for (const id of ids) {
    const e = sk.ents[id];
    if (!e || e.origin || (e.t !== 'point' && map.has(id))) continue;
    let nidc = null;
    if (e.t === 'point') nidc = ptCopy(id);
    else if (e.t === 'line') nidc = addLine(sk, ptCopy(e.p1), ptCopy(e.p2), e.cons);
    else if (e.t === 'circle') nidc = addCircle(sk, ptCopy(e.c), e.r, e.cons);
    else if (e.t === 'arc') nidc = reverseArcs ? addArc(sk, ptCopy(e.c), ptCopy(e.e), ptCopy(e.s), e.cons) : addArc(sk, ptCopy(e.c), ptCopy(e.s), ptCopy(e.e), e.cons);
    else if (e.t === 'spline') { const pts = e.pts.map(ptCopy); const sid = nid(sk, 's'); sk.ents[sid] = { t: 'spline', pts, cons: e.cons }; nidc = sid; }
    else if (KIND_POINTS[e.t] || e.t === 'cspline') {
      // (0.113.0) the new kinds: the same record on copied points (a mirror turns an elliptical arc's run, as an arc's;
      // a text's frame comes with it, its height a number of its own, not the original's parameter)
      const copy = JSON.parse(JSON.stringify(e));
      for (const k of KIND_POINTS[e.t] || []) copy[k] = ptCopy(e[k]);
      if (Array.isArray(e.pts)) copy.pts = e.pts.map(ptCopy);
      if (e.t === 'earc' && reverseArcs) { const t = copy.s; copy.s = copy.e; copy.e = t; }
      if (e.t === 'text') delete copy.hp;
      for (const key of ['frame', 'axes']) {
        if (!Array.isArray(e[key])) continue;
        copy[key] = e[key].map((l) => {
          const L = sk.ents[l];
          if (!L) return null;
          if (map.has(l)) return map.get(l);
          const nl = addLine(sk, ptCopy(L.p1), ptCopy(L.p2), true);
          map.set(l, nl);
          return nl;
        }).filter(Boolean);
      }
      const prefix = { ellipse: 'e', earc: 'ea', conic: 'cn', cspline: 'cs', text: 'tx' }[e.t] || 'x';
      nidc = nid(sk, prefix);
      sk.ents[nidc] = copy;
    }
    if (nidc) { map.set(id, nidc); out.push(nidc); }
  }
  return { map, ids: out };
}

export function mirrorEntities(sk, ids, lineId) {
  const L = sk.ents[lineId];
  const a = pt(sk, L.p1), b = pt(sk, L.p2);
  const u = norm2(sub2(b, a));
  const xf = (p) => { const v = sub2(p, a); const t = v[0] * u[0] + v[1] * u[1]; const f = [a[0] + u[0] * t, a[1] + u[1] * t]; return [2 * f[0] - p[0], 2 * f[1] - p[1]]; };
  const { map, ids: out } = copyEntities(sk, ids.filter((id) => id !== lineId), xf, { reverseArcs: true });
  for (const [oldId, newId] of map) {
    if (sk.ents[oldId]?.t === 'point' && sk.ents[newId]?.t === 'point') {
      // points lying on the mirror line map onto themselves: merge
      const p = pt(sk, oldId);
      const v = sub2(p, a); const off = Math.abs(v[0] * u[1] - v[1] * u[0]);
      if (off < 1e-9) mergePoints(sk, oldId, newId);
      else addCons(sk, { t: 'symmetric', a: oldId, b: newId, l: lineId });
    }
  }
  return out;
}

export function circularPattern(sk, ids, center, count, totalDeg = 360) {
  const c = center;
  const out = [];
  const full = Math.abs(totalDeg - 360) < 1e-9;
  const step = (totalDeg * Math.PI / 180) / (full ? count : Math.max(1, count - 1));
  for (let k = 1; k < count; k++) {
    const ang = step * k;
    const cs = Math.cos(ang), sn = Math.sin(ang);
    const xf = (p) => [c[0] + (p[0] - c[0]) * cs - (p[1] - c[1]) * sn, c[1] + (p[0] - c[0]) * sn + (p[1] - c[1]) * cs];
    const { map, ids: nids } = copyEntities(sk, ids, xf);
    for (const [o, n] of map) if (sk.ents[o]?.t === 'circle') addCons(sk, { t: 'equal', a: o, b: n });
    out.push(...nids);
  }
  return out;
}

export function rectPattern(sk, ids, dir, n1, s1, dir2 = null, n2 = 1, s2 = 0) {
  const out = [];
  const d2 = dir2 || [-dir[1], dir[0]];
  for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
    if (i === 0 && j === 0) continue;
    const off = [dir[0] * s1 * i + d2[0] * s2 * j, dir[1] * s1 * i + d2[1] * s2 * j];
    const { map, ids: nids } = copyEntities(sk, ids, (p) => [p[0] + off[0], p[1] + off[1]]);
    for (const [o, nn] of map) if (sk.ents[o]?.t === 'circle') addCons(sk, { t: 'equal', a: o, b: nn });
    out.push(...nids);
  }
  return out;
}

export function translateEntities(sk, ids, v) {
  const pts = new Set();
  for (const id of ids) { const e = sk.ents[id]; if (!e) continue; if (e.t === 'point') pts.add(id); else for (const p of entPoints(e)) pts.add(p); }
  for (const p of pts) { const e = sk.ents[p]; if (e && !e.fixed && !e.origin && !e.ref) { e.x += v[0]; e.y += v[1]; } }
}

// ---------------------------------------------------------------------------- small vector helpers
function sub2(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
function norm2(v) { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; }
function lineLine(a, b, c, d) {
  const r = sub2(b, a), s = sub2(d, c);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}
export { ORIGIN_ID };
