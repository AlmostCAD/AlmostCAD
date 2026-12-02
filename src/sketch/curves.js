// The sketch's freeform curves as plain math (0.113.0, c113s; pure, Node-tested): the ellipse and the elliptical arc
// (center, major axis end, minor axis end), the conic curve (two ends, a shoulder point, rho) and the control point
// spline (its control polygon, degree 3, open or closed). Sketch coordinates in inches, angles in radians.
//
//   ellipseOf(c, m, n)               -> { c, u, v, a, b } (u: unit major axis toward m; v: u turned a quarter turn
//                                        counterclockwise; a = |cm|, b = |cn|) or null when an axis has no length
//   ellipseAt(E, t) / ellipseParam(E, p) / ellipseNormal(E, p)
//   ellipsePoints(E, t0, t1, n)      -> points from t0 to t1 (t1 > t0: counterclockwise in the plane)
//   ellipseClosest(E, p, t0?, t1?)   -> { p, t, d } the point of the ellipse (or of the arc t0..t1) nearest to p
//   conicPoints(p0, apex, p2, rho, n) -> the conic as a rational quadratic: weight rho / (1 - rho) on the shoulder
//                                        (rho 0.5 = a parabola, below an ellipse, above a hyperbola)
//   bsplinePoints(ctrl, { closed, degree, perSpan }) -> a uniform B-spline through its control polygon: open ones are
//                                        clamped (they start and end on their first and last control points)
//   closestOnPolyline(pts, p)        -> { p, d, i, t }

const TAU = Math.PI * 2;

export function ellipseOf(c, m, n) {
  if (!c || !m || !n) return null;
  const a = Math.hypot(m[0] - c[0], m[1] - c[1]);
  const b = Math.hypot(n[0] - c[0], n[1] - c[1]);
  if (!(a > 1e-12) || !(b > 1e-12)) return null;
  const u = [(m[0] - c[0]) / a, (m[1] - c[1]) / a];
  return { c: [c[0], c[1]], u, v: [-u[1], u[0]], a, b };
}

export function ellipseAt(E, t) {
  const ca = Math.cos(t) * E.a, sb = Math.sin(t) * E.b;
  return [E.c[0] + E.u[0] * ca + E.v[0] * sb, E.c[1] + E.u[1] * ca + E.v[1] * sb];
}

/** The parameter of the point of the ellipse seen from its center through p (its eccentric angle). */
export function ellipseParam(E, p) {
  const dx = p[0] - E.c[0], dy = p[1] - E.c[1];
  const x = (dx * E.u[0] + dy * E.u[1]) / E.a, y = (dx * E.v[0] + dy * E.v[1]) / E.b;
  return Math.atan2(y, x);
}

/** Unit tangent at parameter t (the way t grows: counterclockwise). */
export function ellipseTangent(E, t) {
  const x = -Math.sin(t) * E.a, y = Math.cos(t) * E.b;
  const d = [E.u[0] * x + E.v[0] * y, E.u[1] * x + E.v[1] * y];
  const L = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / L, d[1] / L];
}

/** The span t0..t1 of an arc from its start point s to its end point e, counterclockwise (t1 in (t0, t0 + 2pi]). */
export function ellipseSpan(E, s, e) {
  const t0 = ellipseParam(E, s);
  let t1 = ellipseParam(E, e);
  while (t1 <= t0 + 1e-12) t1 += TAU;
  while (t1 > t0 + TAU + 1e-12) t1 -= TAU;
  return [t0, t1];
}

export function ellipsePoints(E, t0 = 0, t1 = TAU, n = 96) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(ellipseAt(E, t0 + ((t1 - t0) * i) / n));
  return out;
}

/** The nearest point of the ellipse (of the arc t0..t1 when given) to p: sampled, then refined by Newton steps. */
export function ellipseClosest(E, p, t0 = null, t1 = null) {
  const arc = t0 !== null && t1 !== null;
  const lo = arc ? t0 : 0, hi = arc ? t1 : TAU;
  const N = 128;
  let bt = lo, bd = Infinity;
  for (let i = 0; i <= N; i++) {
    const t = lo + ((hi - lo) * i) / N;
    const q = ellipseAt(E, t);
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < bd) { bd = d; bt = t; }
  }
  let t = bt;
  for (let k = 0; k < 8; k++) {
    // f(t) = (q - p) . q'(t) = 0
    const q = ellipseAt(E, t);
    const ca = Math.cos(t), sa = Math.sin(t);
    const d1 = [E.u[0] * -sa * E.a + E.v[0] * ca * E.b, E.u[1] * -sa * E.a + E.v[1] * ca * E.b];
    const d2 = [E.u[0] * -ca * E.a + E.v[0] * -sa * E.b, E.u[1] * -ca * E.a + E.v[1] * -sa * E.b];
    const r = [q[0] - p[0], q[1] - p[1]];
    const f = r[0] * d1[0] + r[1] * d1[1];
    const fp = d1[0] * d1[0] + d1[1] * d1[1] + r[0] * d2[0] + r[1] * d2[1];
    if (!(Math.abs(fp) > 1e-15)) break;
    let nt = t - f / fp;
    if (arc) nt = Math.max(lo, Math.min(hi, nt));
    if (Math.abs(nt - t) < 1e-13) { t = nt; break; }
    t = nt;
  }
  const q = ellipseAt(E, t);
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return d <= bd ? { p: q, t, d } : { p: ellipseAt(E, bt), t: bt, d: bd };
}

/** A point of the conic at u in [0, 1]. */
export function conicAt(p0, apex, p2, rho, u) {
  const w = rho / (1 - rho);
  const b0 = (1 - u) * (1 - u), b1 = 2 * w * u * (1 - u), b2 = u * u;
  const den = b0 + b1 + b2;
  return [(b0 * p0[0] + b1 * apex[0] + b2 * p2[0]) / den, (b0 * p0[1] + b1 * apex[1] + b2 * p2[1]) / den];
}

export function conicPoints(p0, apex, p2, rho, n = 48) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(conicAt(p0, apex, p2, rho, i / n));
  return out;
}

/** The rho values a conic takes (the dialog and the AI control keep to them). */
export const RHO_MIN = 0.05, RHO_MAX = 0.95;

/**
 * Points along a uniform B-spline of the control points `ctrl`. Open: clamped (degree lowered to fit fewer than four
 * points), it starts on the first control point and ends on the last. Closed: periodic, the polygon wraps round.
 */
export function bsplinePoints(ctrl, { closed = false, degree = 3, perSpan = 16 } = {}) {
  const n = ctrl.length;
  if (n < 2) return ctrl.map((p) => [p[0], p[1]]);
  if (closed && n >= 3) {
    const p = Math.min(degree, n - 1);
    const P = [...ctrl, ...ctrl.slice(0, p)]; // wrapped
    const m = P.length;
    const knots = Array.from({ length: m + p + 1 }, (_, i) => i);
    const out = [];
    for (let s = p; s < m; s++) {
      for (let k = 0; k < perSpan; k++) out.push(deBoor(P, knots, p, s, s + k / perSpan));
    }
    out.push([out[0][0], out[0][1]]);
    return out;
  }
  const p = Math.min(degree, n - 1);
  const knots = [];
  for (let i = 0; i <= p; i++) knots.push(0);
  for (let i = 1; i < n - p; i++) knots.push(i);
  for (let i = 0; i <= p; i++) knots.push(n - p);
  const out = [];
  for (let s = p; s < n; s++) {
    const k0 = knots[s], k1 = knots[s + 1];
    if (!(k1 > k0)) continue;
    for (let k = 0; k < perSpan; k++) out.push(deBoor(ctrl, knots, p, s, k0 + ((k1 - k0) * k) / perSpan));
  }
  out.push([ctrl[n - 1][0], ctrl[n - 1][1]]);
  return out;
}

function deBoor(P, knots, p, s, x) {
  const d = [];
  for (let j = 0; j <= p; j++) d.push([P[j + s - p][0], P[j + s - p][1]]);
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = j + s - p;
      const den = knots[i + 1 + p - r] - knots[i];
      const al = den ? (x - knots[i]) / den : 0;
      d[j] = [(1 - al) * d[j - 1][0] + al * d[j][0], (1 - al) * d[j - 1][1] + al * d[j][1]];
    }
  }
  return d[p];
}

export function closestOnPolyline(pts, p) {
  let best = { d: Infinity, p: pts[0] || p, i: 0, t: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    const q = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < best.d) best = { p: q, d, i, t };
  }
  return best;
}
