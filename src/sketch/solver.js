// Bridge between the sketch model and FreeCAD's planegcs solver (WASM), plus DOF status for coloring.
import { init_planegcs_module, GcsWrapper, Algorithm } from '@salusoft89/planegcs';
import { analyzeDOF } from './dof.js';
import { arcRadius, arcAngles, entPoints, endTangent, pt, curveEnds } from './model.js';
import { fitSingleFrame } from './textshape.js';

// (0.113.0) the ellipse's focus, a point of the solver's own (never a sketch point): '<ellipse id>#f'
const focusId = (id) => `${id}#f`;
const ELLIPTIC = new Set(['ellipse', 'earc']);
/** The focus of an ellipse entity from its center and axis ends: c + u sqrt(a^2 - b^2) (a hair off c when a = b). */
function focusOf(sk, e) {
  const c = pt(sk, e.c), m = pt(sk, e.m), n = pt(sk, e.n);
  if (!c || !m || !n) return null;
  const a = Math.hypot(m[0] - c[0], m[1] - c[1]), b = Math.hypot(n[0] - c[0], n[1] - c[1]);
  const u = a > 1e-12 ? [(m[0] - c[0]) / a, (m[1] - c[1]) / a] : [1, 0];
  const f = Math.sqrt(Math.max(a * a - b * b, (a * 1e-6) ** 2));
  return { x: c[0] + u[0] * f, y: c[1] + u[1] * f, a, b };
}
/** A curve's normal at point p, the way planegcs takes it (lines: the direction turned left; circles and arcs: toward the
 * center; ellipses: the sum of the unit vectors toward the two foci). */
function planeNormal(sk, id, p) {
  const e = sk.ents[id];
  if (!e || !p) return [0, 0];
  if (e.t === 'line') { const a = pt(sk, e.p1), b = pt(sk, e.p2); return [-(b[1] - a[1]), b[0] - a[0]]; }
  if (e.t === 'circle' || e.t === 'arc') { const c = pt(sk, e.c); return [c[0] - p[0], c[1] - p[1]]; }
  if (ELLIPTIC.has(e.t)) {
    const f = focusOf(sk, e), c = pt(sk, e.c);
    if (!f) return [0, 0];
    const f2 = [2 * c[0] - f.x, 2 * c[1] - f.y];
    const u1 = [f.x - p[0], f.y - p[1]], u2 = [f2[0] - p[0], f2[1] - p[1]];
    const l1 = Math.hypot(...u1) || 1, l2 = Math.hypot(...u2) || 1;
    return [u1[0] / l1 + u2[0] / l2, u1[1] / l1 + u2[1] / l2];
  }
  return [0, 0];
}
/** Point p on curve id, as planegcs takes it (null for the kinds it has no form for). */
function onCurve(sk, cid, pid, id) {
  const t = sk.ents[cid]?.t;
  if (t === 'line') return { id, type: 'point_on_line_pl', p_id: pid, l_id: cid };
  if (t === 'circle') return { id, type: 'point_on_circle', p_id: pid, c_id: cid };
  if (t === 'arc') return { id, type: 'point_on_arc', p_id: pid, a_id: cid };
  if (ELLIPTIC.has(t)) return { id, type: 'point_on_ellipse', p_id: pid, e_id: cid };
  return null;
}
/** Tangency at point p (shared, or a helper point on both): angle 0 or pi between the normals, as they stand now. */
function viaPoint(sk, a, b, p, id) {
  const P = pt(sk, p);
  const na = planeNormal(sk, a, P), nb = planeNormal(sk, b, P);
  const dot = na[0] * nb[0] + na[1] * nb[1];
  return { id, type: 'angle_via_point', crv1_id: a, crv2_id: b, p_id: p, angle: dot >= 0 ? 0 : Math.PI };
}

/**
 * (0.113.0) Tangency that involves an ellipse, an elliptical arc, a conic or a control point spline. Ellipses: at a
 * shared end or a helper point (`c.p`, on both curves) the normals line up. A conic or a control point spline at an end
 * it shares: its next control point (the conic's shoulder) sits on the line, or square to the arc's radius there.
 */
function tangentMore(sk, c, id) {
  const E = (x) => sk.ents[x];
  const ea = E(c.a), eb = E(c.b);
  const out = [];
  if (c.p && E(c.p)) {
    const pa = onCurve(sk, c.a, c.p, `${id}:pa`), pb = onCurve(sk, c.b, c.p, `${id}:pb`);
    if (pa && pb) out.push(pa, pb, viaPoint(sk, c.a, c.b, c.p, id));
    return out;
  }
  const shared = curveEnds(ea).find((q) => curveEnds(eb).includes(q));
  if (!shared) return out;
  const ctl = (e, at) => (e.t === 'conic' ? e.apex : e.t === 'cspline' ? (at === e.pts[0] ? e.pts[1] : e.pts[e.pts.length - 2]) : null);
  const free = ['conic', 'cspline'];
  if (free.includes(ea.t) || free.includes(eb.t)) {
    const [F, O] = free.includes(ea.t) ? [c.a, c.b] : [c.b, c.a];
    const q = ctl(E(F), shared), o = E(O);
    if (!q) return out;
    if (o.t === 'line') out.push({ id, type: 'point_on_line_pl', p_id: q, l_id: O });
    else if (o.t === 'arc') out.push({ id, type: 'perpendicular_pppp', l1p1_id: o.c, l1p2_id: shared, l2p1_id: shared, l2p2_id: q });
    return out;
  }
  out.push(viaPoint(sk, c.a, c.b, shared, id));
  return out;
}

/**
 * (0.113.0) Each text's height from its parameter, and a single-line text's frame fitted to its letters, before the
 * sketch is solved.
 */
export function syncTexts(sk, dimValue) {
  for (const e of Object.values(sk.ents)) {
    if (e.t !== 'text') continue;
    if (e.hp) { const v = dimValue({ param: e.hp }); if (Number.isFinite(v) && v > 0) e.h = v; }
    fitSingleFrame(sk, e);
  }
}

let mod = null;
let gcs = null;

export async function initSolver(wasmUrl) {
  if (gcs) return;
  mod = await init_planegcs_module({ locateFile: () => wasmUrl });
  gcs = new GcsWrapper(new mod.GcsSystem());
  gcs.set_max_iterations(200);
  try { gcs.debug_mode = 0; } catch { /* older wrapper */ }
}
export const solverReady = () => !!gcs;

/** Constraint -> planegcs primitives. Returns array (may be empty). */
function mapConstraint(sk, c, P) {
  const E = (id) => sk.ents[id];
  const id = `k:${c.id}`;
  const out = [];
  // a constraint that names something no longer in the sketch (a stale reference) adds nothing: never a TypeError here
  if (!refsLive(sk, [c.a, c.b, c.l, c.p])) return out;
  const typeOf = (x) => E(x)?.t;
  switch (c.t) {
    case 'coincident': {
      const ta = typeOf(c.a), tb = typeOf(c.b);
      if (ta === 'point' && tb === 'point') out.push({ id, type: 'p2p_coincident', p1_id: c.a, p2_id: c.b });
      else {
        const p = ta === 'point' ? c.a : c.b, cv = ta === 'point' ? c.b : c.a;
        const t = typeOf(cv);
        if (t === 'line') out.push({ id, type: 'point_on_line_pl', p_id: p, l_id: cv });
        else if (t === 'circle') out.push({ id, type: 'point_on_circle', p_id: p, c_id: cv });
        else if (t === 'arc') out.push({ id, type: 'point_on_arc', p_id: p, a_id: cv });
        else if (ELLIPTIC.has(t)) out.push({ id, type: 'point_on_ellipse', p_id: p, e_id: cv });
      }
      break;
    }
    case 'horizontal':
      if (c.b) out.push({ id, type: 'horizontal_pp', p1_id: c.a, p2_id: c.b });
      else out.push({ id, type: 'horizontal_l', l_id: c.a });
      break;
    case 'vertical':
      if (c.b) out.push({ id, type: 'vertical_pp', p1_id: c.a, p2_id: c.b });
      else out.push({ id, type: 'vertical_l', l_id: c.a });
      break;
    case 'parallel': out.push({ id, type: 'parallel', l1_id: c.a, l2_id: c.b }); break;
    case 'perpendicular': out.push({ id, type: 'perpendicular_ll', l1_id: c.a, l2_id: c.b }); break;
    case 'collinear': {
      const l2 = E(c.b);
      out.push({ id: `${id}:1`, type: 'point_on_line_pl', p_id: l2.p1, l_id: c.a });
      out.push({ id: `${id}:2`, type: 'point_on_line_pl', p_id: l2.p2, l_id: c.a });
      break;
    }
    case 'concentric': {
      const ca = E(c.a).c, cb = E(c.b).c;
      out.push({ id, type: 'p2p_coincident', p1_id: ca, p2_id: cb });
      break;
    }
    case 'midpoint': {
      const l = E(c.b);
      if (l.t === 'line') out.push({ id, type: 'p2p_symmetric_ppp', p1_id: l.p1, p2_id: l.p2, p_id: c.a });
      else if (l.t === 'arc') {
        // on the arc AND as far from its start as from its end: the arc's middle (0.112: on the arc alone, the point
        // slid along it while the sketch counted it as fully constrained)
        out.push({ id: `${id}:1`, type: 'point_on_arc', p_id: c.a, a_id: c.b });
        out.push({ id: `${id}:2`, type: 'point_on_perp_bisector_ppp', p_id: c.a, lp1_id: l.s, lp2_id: l.e });
      }
      break;
    }
    case 'equal': {
      const ta = typeOf(c.a), tb = typeOf(c.b);
      if (ta === 'line' && tb === 'line') out.push({ id, type: 'equal_length', l1_id: c.a, l2_id: c.b });
      else if (ta === 'circle' && tb === 'circle') out.push({ id, type: 'equal_radius_cc', c1_id: c.a, c2_id: c.b });
      else if (ta === 'circle' && tb === 'arc') out.push({ id, type: 'equal_radius_ca', c1_id: c.a, a2_id: c.b });
      else if (ta === 'arc' && tb === 'circle') out.push({ id, type: 'equal_radius_ca', c1_id: c.b, a2_id: c.a });
      else if (ta === 'arc' && tb === 'arc') out.push({ id, type: 'equal_radius_aa', a1_id: c.a, a2_id: c.b });
      break;
    }
    case 'tangent': {
      const ea = E(c.a), eb = E(c.b);
      if ([ea, eb].some((x) => ['ellipse', 'earc', 'conic', 'cspline'].includes(x?.t)) || c.p) { out.push(...tangentMore(sk, c, id)); break; }
      const shared = sharedEndpoint(ea, eb);
      if (shared) {
        // tangency at a shared endpoint: angle between parametric tangents = 0 or pi
        const ta = paramTangent(sk, c.a, shared), tb = paramTangent(sk, c.b, shared);
        const dot = ta[0] * tb[0] + ta[1] * tb[1];
        out.push({ id, type: 'angle_via_point', crv1_id: c.a, crv2_id: c.b, p_id: shared, angle: dot >= 0 ? 0 : Math.PI });
      } else {
        const t1 = ea.t, t2 = eb.t;
        const L = t1 === 'line' ? c.a : t2 === 'line' ? c.b : null;
        const O = L === c.a ? c.b : c.a;
        const tO = E(O).t;
        if (L && tO === 'circle') out.push({ id, type: 'tangent_lc', l_id: L, c_id: O });
        else if (L && tO === 'arc') out.push({ id, type: 'tangent_la', l_id: L, a_id: O });
        else if (t1 === 'circle' && t2 === 'circle') out.push({ id, type: 'tangent_cc', c1_id: c.a, c2_id: c.b });
        else if (t1 === 'circle' && t2 === 'arc') out.push({ id, type: 'tangent_ca', c_id: c.a, a_id: c.b });
        else if (t1 === 'arc' && t2 === 'circle') out.push({ id, type: 'tangent_ca', c_id: c.b, a_id: c.a });
        else if (t1 === 'arc' && t2 === 'arc') out.push({ id, type: 'tangent_aa', a1_id: c.a, a2_id: c.b });
      }
      break;
    }
    case 'symmetric': out.push({ id, type: 'p2p_symmetric_ppl', p1_id: c.a, p2_id: c.b, l_id: c.l }); break;
    default: break;
  }
  return out;
}

/** Every id given (undefined / null ones skipped) names an entity of the sketch, and so does every point it is built on. */
function refsLive(sk, ids) {
  for (const x of ids) {
    if (x === undefined || x === null) continue;
    const e = sk.ents[x];
    if (!e) return false;
    for (const p of entPoints(e)) if (p !== x && !sk.ents[p]) return false;
  }
  return true;
}

function sharedEndpoint(ea, eb) {
  const ends = (e) => (e.t === 'line' ? [e.p1, e.p2] : e.t === 'arc' ? [e.s, e.e] : []);
  const A = ends(ea), B = ends(eb);
  return A.find((p) => B.includes(p)) || null;
}
/** Parametric tangent (planegcs direction: line p1->p2, arc CCW) at point pid. */
function paramTangent(sk, cid, pid) {
  const e = sk.ents[cid];
  if (e.t === 'line') {
    const a = pt(sk, e.p1), b = pt(sk, e.p2);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  }
  const c = pt(sk, e.c), p = pt(sk, pid);
  const r = [p[0] - c[0], p[1] - c[1]];
  const L = Math.hypot(r[0], r[1]) || 1;
  return [-r[1] / L, r[0] / L];
}

/** Dimension -> planegcs primitive with the given value (inches / degrees). */
function mapDim(sk, d, value) {
  const id = `d:${d.id}`;
  const E = (x) => sk.ents[x];
  if (!refsLive(sk, [d.a, d.b])) return null; // a dimension on something deleted drives nothing
  switch (d.t) {
    case 'distance': {
      const l = E(d.a);
      if (l?.t === 'line' && !d.b) return { id, type: 'p2p_distance', p1_id: l.p1, p2_id: l.p2, distance: value };
      return { id, type: 'p2p_distance', p1_id: d.a, p2_id: d.b, distance: value };
    }
    case 'hdistance': return { id, type: 'difference', param1: { o_id: d.a, prop: 'x' }, param2: { o_id: d.b, prop: 'x' }, difference: value * (d.sign || 1) };
    case 'vdistance': return { id, type: 'difference', param1: { o_id: d.a, prop: 'y' }, param2: { o_id: d.b, prop: 'y' }, difference: value * (d.sign || 1) };
    case 'pldistance': return { id, type: 'p2l_distance', p_id: d.a, l_id: d.b, distance: value };
    case 'lldistance': return { id, type: 'p2l_distance', p_id: E(d.b).p1, l_id: d.a, distance: value };
    // (0.113.0) an ellipse's half axes
    case 'majorRadius': return { id, type: 'p2p_distance', p1_id: E(d.a).c, p2_id: E(d.a).m, distance: value };
    case 'minorRadius': return { id, type: 'p2p_distance', p1_id: E(d.a).c, p2_id: E(d.a).n, distance: value };
    case 'radius': return E(d.a).t === 'circle' ? { id, type: 'circle_radius', c_id: d.a, radius: value } : { id, type: 'arc_radius', a_id: d.a, radius: value };
    case 'diameter': return E(d.a).t === 'circle' ? { id, type: 'circle_diameter', c_id: d.a, diameter: value } : { id, type: 'arc_diameter', a_id: d.a, diameter: value };
    case 'angle': return { id, type: 'l2l_angle_ll', l1_id: d.a, l2_id: d.b, angle: (value * Math.PI / 180) * (d.sign || 1) };
    default: return null;
  }
}

/** Build the planegcs primitive list for a sketch. */
export function buildPrimitives(sk, dimValue, opts = {}) {
  const prims = [];
  const fixedPts = new Set();
  const extra = [];
  for (const c of sk.cons) {
    if (c.t === 'fix') {
      const e = sk.ents[c.a];
      if (!e) continue;
      if (e.t === 'point') fixedPts.add(c.a);
      else {
        for (const p of entPoints(e)) fixedPts.add(p);
        if (e.t === 'circle') extra.push({ id: `k:${c.id}:r`, type: 'circle_radius', c_id: c.a, radius: e.r });
      }
    }
  }
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.t !== 'point') continue;
    prims.push({ id, type: 'point', x: e.x, y: e.y, fixed: !!(e.fixed || e.origin || e.ref || fixedPts.has(id)) });
  }
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.t === 'line') prims.push({ id, type: 'line', p1_id: e.p1, p2_id: e.p2 });
    else if (e.t === 'circle') prims.push({ id, type: 'circle', c_id: e.c, radius: e.r });
    else if (e.t === 'arc') {
      const [a0, a1] = arcAngles(sk, e);
      prims.push({ id, type: 'arc', c_id: e.c, start_id: e.s, end_id: e.e, radius: arcRadius(sk, e), start_angle: a0, end_angle: a1 });
    }
  }
  for (const [id, e] of Object.entries(sk.ents)) if (e.t === 'arc') prims.push({ id: `${id}:rules`, type: 'arc_rules', a_id: id });
  // (0.113.0) an ellipse: planegcs's ellipse (center, a focus of its own, minor radius) with the major axis end on it and
  // on the line through the focus, the minor axis end on it and square to the major axis; an elliptical arc's ends on it
  for (const [id, e] of Object.entries(sk.ents)) {
    if (!ELLIPTIC.has(e.t)) continue;
    const f = focusOf(sk, e);
    if (!f) continue;
    prims.push({ id: focusId(id), type: 'point', x: f.x, y: f.y, fixed: false });
    prims.push({ id, type: 'ellipse', c_id: e.c, focus1_id: focusId(id), radmin: f.b });
    prims.push({ id: `${id}:m`, type: 'point_on_ellipse', p_id: e.m, e_id: id });
    prims.push({ id: `${id}:ma`, type: 'point_on_line_ppp', p_id: e.m, lp1_id: e.c, lp2_id: focusId(id) });
    prims.push({ id: `${id}:n`, type: 'point_on_ellipse', p_id: e.n, e_id: id });
    prims.push({ id: `${id}:na`, type: 'perpendicular_pppp', l1p1_id: e.c, l1p2_id: e.m, l2p1_id: e.c, l2p2_id: e.n });
    if (e.t === 'earc') {
      prims.push({ id: `${id}:s`, type: 'point_on_ellipse', p_id: e.s, e_id: id });
      prims.push({ id: `${id}:e`, type: 'point_on_ellipse', p_id: e.e, e_id: id });
    }
  }
  // projected circles/arcs keep their size
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.ref && e.t === 'circle') prims.push({ id: `${id}:refr`, type: 'circle_radius', c_id: id, radius: e.r });
  }
  for (const c of sk.cons) if (c.t !== 'fix') prims.push(...mapConstraint(sk, c));
  prims.push(...extra);
  for (const d of sk.dims) {
    if (d.driven) continue;
    const v = dimValue(d);
    if (!Number.isFinite(v)) continue;
    const p = mapDim(sk, d, v);
    if (p) prims.push(p);
  }
  if (opts.drag) {
    for (const dr of [].concat(opts.drag)) {
      prims.push({ id: `drag:${dr.id}:x`, type: 'coordinate_x', p_id: dr.id, x: dr.x, temporary: true });
      prims.push({ id: `drag:${dr.id}:y`, type: 'coordinate_y', p_id: dr.id, y: dr.y, temporary: true });
    }
  }
  if (opts.dragRadius) prims.push({ id: 'drag:r', type: sk.ents[opts.dragRadius.id].t === 'circle' ? 'circle_radius' : 'arc_radius', [sk.ents[opts.dragRadius.id].t === 'circle' ? 'c_id' : 'a_id']: opts.dragRadius.id, radius: opts.dragRadius.r, temporary: true });
  return prims;
}

/**
 * Solve a sketch in place. dimValue(d) -> number (inches or degrees).
 * Returns {ok, conflicting:Set, redundant:Set, dof, status:Map(entityId -> 'full'|'partial'|'free')}
 */
export function solveSketch(sk, dimValue, opts = {}) {
  if (!gcs) throw new Error('Solver not initialised');
  syncTexts(sk, dimValue);
  const prims = buildPrimitives(sk, dimValue, opts);
  const hasWork = prims.some((p) => !['point', 'line', 'circle', 'arc', 'arc_rules'].includes(p.type));
  let ok = true;
  let conflicting = new Set(), redundant = new Set();
  if (hasWork) {
    gcs.clear_data();
    gcs.push_primitives_and_params(prims);
    let st = gcs.solve(Algorithm.DogLeg);
    if (st !== 0 && st !== 1) {
      gcs.clear_data(); gcs.push_primitives_and_params(prims);
      st = gcs.solve(Algorithm.LevenbergMarquardt);
    }
    if (st !== 0 && st !== 1) {
      gcs.clear_data(); gcs.push_primitives_and_params(prims);
      st = gcs.solve(Algorithm.BFGS);
    }
    ok = st === 0 || st === 1;
    try {
      for (const c of gcs.get_gcs_conflicting_constraints()) conflicting.add(String(c));
      for (const c of gcs.get_gcs_redundant_constraints()) redundant.add(String(c));
    } catch { /* ignore */ }
    if (conflicting.size) ok = false;
    // (0.113.0) an ellipse the solver could not keep whole (a minor radius past the major one ends in a "converged"
    // that is no ellipse): its axis ends must sit at its half axes, and its dimensions hold
    if (ok && Object.values(sk.ents).some((e) => ELLIPTIC.has(e.t))) {
      gcs.apply_solution();
      const all = gcs.sketch_index.get_primitives();
      const got = new Map(all.filter((p) => p.type === 'point').map((p) => [p.id, [p.x, p.y]]));
      const radmin = new Map(all.filter((p) => p.type === 'ellipse').map((p) => [p.id, p.radmin]));
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      for (const [id, e] of Object.entries(sk.ents)) {
        if (!ELLIPTIC.has(e.t)) continue;
        const c = got.get(e.c), m = got.get(e.m), n = got.get(e.n), f = got.get(focusId(id)), b = Math.abs(radmin.get(id));
        if (!c || !m || !n || !f || !Number.isFinite(b)) continue;
        const a = Math.hypot(dist(c, f), b), tol = 1e-6 * Math.max(1, a);
        if (Math.abs(dist(c, m) - a) > tol || Math.abs(dist(c, n) - b) > tol) { ok = false; conflicting.add(`${id}:m`); }
      }
      for (const d of sk.dims) {
        if (d.driven || (d.t !== 'majorRadius' && d.t !== 'minorRadius')) continue;
        const e = sk.ents[d.a], v = dimValue(d);
        const c = got.get(e?.c), q = got.get(d.t === 'majorRadius' ? e?.m : e?.n);
        if (c && q && Number.isFinite(v) && Math.abs(dist(q, c) - v) > 1e-6 * Math.max(1, v)) { ok = false; conflicting.add(`d:${d.id}`); }
      }
    }
    if (ok || opts.drag) {
      gcs.apply_solution();
      const solved = gcs.sketch_index.get_primitives();
      const residualBad = !ok;
      if (!residualBad || opts.drag) {
        for (const p of solved) {
          const e = sk.ents[p.id];
          if (!e) continue;
          if (p.type === 'point') { if (Number.isFinite(p.x) && Number.isFinite(p.y)) { e.x = p.x; e.y = p.y; } }
          else if (p.type === 'circle') { if (Number.isFinite(p.radius)) e.r = Math.abs(p.radius); }
        }
      }
    }
  }
  let status = new Map();
  let dof = 0;
  let free = null; // (0.113.0) the parameters that can still move ('<id>.x' ...): the Under-Constrained list
  if (opts.analyze !== false) {
    try {
      const a = analyzeDOF(buildPrimitives(sk, dimValue, {}));
      status = a.entity;
      dof = a.dof;
      compoundStatus(sk, status);
      free = a.free;
    } catch (e) { console.warn('dof', e); }
  }
  return { ok, conflicting, redundant, dof, status, free };
}

/**
 * (0.113.0) The status of the kinds the solver has no shape for, from their points (all fixed: 'full', none: 'free',
 * else 'partial'); an elliptical arc also needs its ellipse fixed.
 */
function compoundStatus(sk, status) {
  for (const [id, e] of Object.entries(sk.ents)) {
    if (!['earc', 'conic', 'cspline', 'text'].includes(e.t)) continue;
    const parts = entPoints(e).map((p) => status.get(p) || (sk.ents[p]?.fixed || sk.ents[p]?.origin || sk.ents[p]?.ref ? 'full' : 'free'));
    if (e.t === 'earc') parts.push(status.get(id) || 'free');
    const full = parts.filter((x) => x === 'full').length;
    status.set(id, full === parts.length ? 'full' : full === 0 && parts.every((x) => x === 'free') ? 'free' : 'partial');
  }
}
