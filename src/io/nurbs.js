// (0.113.0 c114i) Exact NURBS for the shapes IGES carries: lines, circular and elliptic arcs, and the surfaces made by
// turning or sliding a curve (cylinders, cones, spheres, tori, revolutions, extrusions, flat patches). Pure: the IGES
// writer and reader (kernel/exchange.js) build on these, and they are Node-tested against points on the true shapes.
//
// A curve is { deg, knots (full, with repeats), poles: [[x,y,z]], weights: [w] }.
// A surface is { degU, degV, knotsU, knotsV, poles: [[[x,y,z] per v] per u], weights: [[w per v] per u] }.

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function lineNurbs(a, b) { return { deg: 1, knots: [0, 0, 1, 1], poles: [a.slice(), b.slice()], weights: [1, 1] }; }

/**
 * An arc of the ellipse c + rx cos t X + ry sin t Y from t = a0 to a1 (radians, a1 > a0, at most a full turn) as a
 * rational quadratic: pieces of at most 90 degrees.
 */
export function arcNurbs(c, X, Y, rx, a0, a1, ry = rx) {
  let sweep = a1 - a0;
  if (!(sweep > 0)) throw new Error('An arc of no sweep');
  if (sweep > 2 * Math.PI + 1e-12) sweep = 2 * Math.PI;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
  const d = sweep / n;
  const w1 = Math.cos(d / 2);
  const at = (t) => add(c, add(mul(X, rx * Math.cos(t)), mul(Y, ry * Math.sin(t))));
  const poles = [at(a0)], weights = [1];
  const knots = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    const ta = a0 + k * d, tb = ta + d, tm = ta + d / 2;
    // the middle pole: where the tangents at both ends meet (the ellipse is a circle squeezed: the same with rx, ry)
    const s = 1 / w1;
    poles.push(add(c, add(mul(X, rx * Math.cos(tm) * s), mul(Y, ry * Math.sin(tm) * s))));
    weights.push(w1);
    poles.push(at(tb));
    weights.push(1);
    if (k < n - 1) knots.push((k + 1) / n, (k + 1) / n);
  }
  knots.push(1, 1, 1);
  return { deg: 2, knots, poles, weights };
}

/** A curve run the other way (its parameter range kept). */
export function reverseCurve(c) {
  const a = c.knots[0], b = c.knots[c.knots.length - 1];
  return { deg: c.deg, knots: c.knots.map((k) => a + b - k).reverse(), poles: c.poles.slice().reverse(), weights: c.weights.slice().reverse() };
}

/** Points of a curve moved by a 4x4 column-major matrix (an affine move keeps a NURBS exact). */
export function transformCurve(c, M) {
  return { ...c, poles: c.poles.map((p) => applyM(M, p)) };
}
export function transformSurface(s, M) {
  return { ...s, poles: s.poles.map((row) => row.map((p) => applyM(M, p))) };
}
export const applyM = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];

/** A flat patch: o + u X + v Y for u in [u0, u1], v in [v0, v1]. */
export function planeNurbs(o, X, Y, u0, u1, v0, v1) {
  const P = (u, v) => add(o, add(mul(X, u), mul(Y, v)));
  return { degU: 1, degV: 1, knotsU: [u0, u0, u1, u1], knotsV: [v0, v0, v1, v1], poles: [[P(u0, v0), P(u0, v1)], [P(u1, v0), P(u1, v1)]], weights: [[1, 1], [1, 1]] };
}

/**
 * A curve turned about the axis through O along Z from angle a0 to a1 (radians; at 0 the curve is where it is):
 * u = the turn, v = along the curve (Piegl and Tiller's revolution, exact for a rational curve).
 */
export function revolveNurbs(curve, O, Z, a0, a1) {
  const z = norm(Z);
  const arc = arcNurbs([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, a0, a1); // unit circle poles (x, y) and weights
  const poles = arc.poles.map(() => []), weights = arc.weights.map(() => []);
  curve.poles.forEach((P, j) => {
    const d = sub(P, O);
    const h = dot(d, z);
    const radial = sub(d, mul(z, h));
    const r = len(radial);
    const X = r > 1e-14 ? mul(radial, 1 / r) : perpTo(z);
    const Y = cross(z, X);
    const base = add(O, mul(z, h));
    arc.poles.forEach((q, i) => {
      poles[i].push(add(base, add(mul(X, r * q[0]), mul(Y, r * q[1]))));
      weights[i].push(arc.weights[i] * curve.weights[j]);
    });
  });
  return { degU: 2, degV: curve.deg, knotsU: arc.knots, knotsV: curve.knots.slice(), poles, weights };
}

/** A curve slid along D from v0 to v1 (u = along the curve, v = the slide). */
export function extrudeNurbs(curve, D, v0, v1) {
  return {
    degU: curve.deg, degV: 1, knotsU: curve.knots.slice(), knotsV: [v0, v0, v1, v1],
    poles: curve.poles.map((P) => [add(P, mul(D, v0)), add(P, mul(D, v1))]),
    weights: curve.weights.map((w) => [w, w]),
  };
}

/** A straight segment from (r0, h0) to (r1, h1) in the plane of the axis, as a curve (for cylinders and cones). */
export function radialLine(O, Z, X, r0, h0, r1, h1) {
  const z = norm(Z);
  return lineNurbs(add(O, add(mul(X, r0), mul(z, h0))), add(O, add(mul(X, r1), mul(z, h1))));
}

export function perpTo(z) {
  const a = Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return norm(cross(a, z));
}

// ------------------------------------------------------------------ evaluation (tests, the reader's checks)
function findSpan(n, p, u, U) {
  if (u >= U[n + 1]) return n;
  if (u <= U[p]) return p;
  let lo = p, hi = n + 1, mid = (lo + hi) >> 1;
  while (u < U[mid] || u >= U[mid + 1]) { if (u < U[mid]) hi = mid; else lo = mid; mid = (lo + hi) >> 1; }
  return mid;
}
function basis(i, u, p, U) {
  const N = [1], left = [], right = [];
  for (let j = 1; j <= p; j++) {
    left[j] = u - U[i + 1 - j]; right[j] = U[i + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const tmp = N[r] / (right[r + 1] + left[j - r]);
      N[r] = saved + right[r + 1] * tmp;
      saved = left[j - r] * tmp;
    }
    N[j] = saved;
  }
  return N;
}
export function curvePoint(c, u) {
  const n = c.poles.length - 1;
  const span = findSpan(n, c.deg, u, c.knots);
  const N = basis(span, u, c.deg, c.knots);
  let x = 0, y = 0, z = 0, w = 0;
  for (let k = 0; k <= c.deg; k++) {
    const i = span - c.deg + k, b = N[k] * c.weights[i];
    x += b * c.poles[i][0]; y += b * c.poles[i][1]; z += b * c.poles[i][2]; w += b;
  }
  return [x / w, y / w, z / w];
}
export function surfacePoint(s, u, v) {
  const nu = s.poles.length - 1, nv = s.poles[0].length - 1;
  const su = findSpan(nu, s.degU, u, s.knotsU), sv = findSpan(nv, s.degV, v, s.knotsV);
  const Nu = basis(su, u, s.degU, s.knotsU), Nv = basis(sv, v, s.degV, s.knotsV);
  let x = 0, y = 0, z = 0, w = 0;
  for (let a = 0; a <= s.degU; a++) {
    for (let b = 0; b <= s.degV; b++) {
      const i = su - s.degU + a, j = sv - s.degV + b;
      const f = Nu[a] * Nv[b] * s.weights[i][j];
      x += f * s.poles[i][j][0]; y += f * s.poles[i][j][1]; z += f * s.poles[i][j][2]; w += f;
    }
  }
  return [x / w, y / w, z / w];
}

/** Distinct knots and their multiplicities (what OpenCascade's B-spline constructors take). */
export function knotMults(knots, tol = 1e-12) {
  const k = [], m = [];
  for (const x of knots) {
    if (k.length && Math.abs(x - k[k.length - 1]) <= tol * Math.max(1, Math.abs(x))) m[m.length - 1]++;
    else { k.push(x); m.push(1); }
  }
  return { knots: k, mults: m };
}
/** Knots and multiplicities as one full knot list. */
export const fullKnots = (knots, mults) => knots.flatMap((k, i) => Array(mults[i]).fill(k));

// ------------------------------------------------------------------ what a NURBS really is
// A file that writes every shape as a B-spline (IGES does, AlmostCAD's own IGES export too) loses what made it: a
// hole is no longer a cylinder, its edge no longer a circle. These find the line, circle, plane, cylinder, cone or
// sphere a NURBS draws exactly (sampled points checked to a millionth of its size), so holes come in as holes.

const sampleCurve = (c, n = 12) => {
  const a = c.range ? c.range[0] : c.knots[0], b = c.range ? c.range[1] : c.knots[c.knots.length - 1];
  return Array.from({ length: n + 1 }, (_, i) => curvePoint(c, a + (b - a) * i / n));
};

/** The circle through three points: { c, n, r } or null when they lie on a line. */
export function circleThrough(p1, p2, p3) {
  const a = sub(p2, p1), b = sub(p3, p1);
  const n = cross(a, b);
  const nn = dot(n, n);
  if (nn < 1e-30) return null;
  const c = add(p1, mul(add(mul(cross(n, a), dot(b, b)), mul(cross(b, n), dot(a, a))), 1 / (2 * nn)));
  return { c, n: norm(n), r: len(sub(p1, c)) };
}

/** A curve as { line: [a, b] } or { circle: { c, n (the way it turns), x (to its start), r, a, b, full } }, else null. */
export function recognizeCurve(c, tolRel = 1e-6) {
  const pts = sampleCurve(c, 12);
  const a = pts[0], b = pts[pts.length - 1];
  let size = 0;
  for (const p of pts) size = Math.max(size, len(sub(p, a)));
  if (size < 1e-12) return null;
  const tol = tolRel * Math.max(size, 1e-3);
  // a line: every point on the chord
  const d = sub(b, a), L = len(d);
  if (L > tol && pts.every((p) => len(cross(sub(p, a), d)) / L <= tol)) return { line: [a, b] };
  // a circle: through the first, middle and last points (or first and two others for a full one)
  const k = pts.length - 1;
  const full = len(sub(a, b)) <= tol;
  const circ = full ? circleThrough(pts[0], pts[Math.round(k / 3)], pts[Math.round(2 * k / 3)]) : circleThrough(pts[0], pts[k >> 1], pts[k]);
  if (!circ || circ.r > 1e4 * size) return null;
  if (!pts.every((p) => Math.abs(len(sub(p, circ.c)) - circ.r) <= tol && Math.abs(dot(sub(p, circ.c), circ.n)) <= tol)) return null;
  // the axis points the way the curve goes round
  const t = cross(sub(pts[0], circ.c), sub(pts[1], circ.c));
  const n = dot(t, circ.n) >= 0 ? circ.n : mul(circ.n, -1);
  return { circle: { c: circ.c, n, x: norm(sub(a, circ.c)), r: circ.r, a, b, full } };
}

/** A surface as { plane: {o, n} } / { cylinder: {o, z, x, r} } / { cone: {o, z, x, r, angle} } / { sphere: {o, r} }, else null. */
export function recognizeSurface(s, tolRel = 1e-6) {
  const u0 = s.knotsU[0], u1 = s.knotsU[s.knotsU.length - 1], v0 = s.knotsV[0], v1 = s.knotsV[s.knotsV.length - 1];
  const N = 8;
  const grid = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: N + 1 }, (_, j) => surfacePoint(s, u0 + (u1 - u0) * i / N, v0 + (v1 - v0) * j / N)));
  const all = grid.flat();
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of all) { lo = lo.map((x, k) => Math.min(x, p[k])); hi = hi.map((x, k) => Math.max(x, p[k])); }
  const size = len(sub(hi, lo));
  if (size < 1e-12) return null;
  const tol = tolRel * size;
  // a plane
  const o = all[0];
  let n = null;
  for (let i = 1; i < all.length && !n; i++) for (let j = i + 1; j < all.length && !n; j += 3) {
    const c = cross(sub(all[i], o), sub(all[j], o));
    if (len(c) > 1e-6 * size * size) n = norm(c);
  }
  if (!n) return null;
  if (all.every((p) => Math.abs(dot(sub(p, o), n)) <= tol)) return { plane: { o, n } };
  // turned about an axis: the rows one way are circles on one axis
  for (const flip of [false, true]) {
    // lines of points along u (one per v), or along v (one per u)
    const lines = flip ? grid : grid[0].map((_, j) => grid.map((r) => r[j]));
    const circles = lines.map((ps) => {
      const c = circleThrough(ps[0], ps[Math.round(N / 3)], ps[Math.round(2 * N / 3)]);
      return c && ps.every((p) => Math.abs(len(sub(p, c.c)) - c.r) <= tol) ? c : null;
    });
    if (circles.some((c) => !c)) continue;
    const z = circles[0].n;
    if (!circles.every((c) => Math.abs(Math.abs(dot(c.n, z)) - 1) <= 1e-6)) continue;
    // the centers on one line along z
    const c0 = circles[0].c;
    if (!circles.every((c) => len(cross(sub(c.c, c0), z)) <= tol)) continue;
    const h = circles.map((c) => dot(sub(c.c, c0), z));
    const r = circles.map((c) => c.r);
    const x = norm(sub(lines[0][0], c0));
    // the meridian: radius against height
    if (r.every((ri) => Math.abs(ri - r[0]) <= tol)) return { cylinder: { o: c0, z, x, r: r[0] } };
    const k = r.length - 1;
    if (Math.abs(h[k] - h[0]) > tol) {
      const slope = (r[k] - r[0]) / (h[k] - h[0]);
      if (r.every((ri, i) => Math.abs(r[0] + slope * (h[i] - h[0]) - ri) <= tol)) {
        // the cone measured from where its radius is r[0] at height h[0]; its angle opens toward +z
        return { cone: { o: add(c0, mul(z, h[0])), z, x, r: r[0], angle: Math.atan(slope) } };
      }
    }
    // a sphere: every point the same distance from one point on the axis
    const ctr = circleThrough(add(c0, add(mul(z, h[0]), mul(x, r[0]))), add(c0, add(mul(z, h[k >> 1]), mul(x, r[k >> 1]))), add(c0, add(mul(z, h[k]), mul(x, r[k]))));
    if (ctr && len(cross(sub(ctr.c, c0), z)) <= tol && all.every((p) => Math.abs(len(sub(p, ctr.c)) - ctr.r) <= tol)) return { sphere: { o: ctr.c, r: ctr.r, z, x } };
    return null;
  }
  return null;
}
