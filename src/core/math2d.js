/**
 * math2d.js - small pure 2D helpers shared by sketch, view and kernel code.
 *
 * Points and vectors are plain `[x, y]` arrays, lengths are inches, angles are radians.
 * Nothing here mutates its arguments or touches the DOM, so it runs in Node tests and
 * in the kernel worker alike.
 */

/** Full turn, 2*PI. */
export const TAU = 2 * Math.PI;

/** a + b. */
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];

/** a - b. */
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];

/** v * s (uniform scale). */
export const scale = (v, s) => [v[0] * s, v[1] * s];

/** Dot product a . b. */
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** 2D cross product (scalar z of a x b); positive when b is counter-clockwise of a. */
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

/** Euclidean length of v. */
export const len = (v) => Math.hypot(v[0], v[1]);

/** Distance between points a and b. */
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Unit vector along v; the zero vector maps to [0, 0]. */
export const norm = (v) => {
  const l = Math.hypot(v[0], v[1]);
  return l > 0 ? [v[0] / l, v[1] / l] : [0, 0];
};

/** Linear interpolation a + (b - a) * t. */
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Direction angle of v in (-PI, PI]. */
export const angleOf = (v) => Math.atan2(v[1], v[0]);

/** v rotated counter-clockwise by `ang` about the origin. */
export const rotate = (v, ang) => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
};

/** Angle wrapped into [0, 2*PI). */
export function normAngle(a) {
  const r = ((a % TAU) + TAU) % TAU;
  return r >= TAU ? 0 : r;
}

/** Counter-clockwise sweep from angle a0 to a1 in (0, 2*PI]; equal angles read as a full turn. */
export function arcSweep(a0, a1) {
  const d = normAngle(a1 - a0);
  return d === 0 ? TAU : d;
}

/** Point on the circle (centre c, radius r) at angle a. */
export const pointOnArc = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];

/**
 * True when angle `a` lies on the counter-clockwise arc a0 -> a1, with `eps` radians of
 * slack at both ends. A full-turn arc contains every angle.
 */
export function arcContainsAngle(a0, a1, a, eps = 0) {
  const sweep = arcSweep(a0, a1);
  if (sweep >= TAU - 1e-15) return true;
  const off = normAngle(a - a0);
  return off <= sweep + eps || off >= TAU - eps;
}

/**
 * Intersection of segments a-b and c-d.
 * Returns `{ t, u, p }` (p = a + t(b-a) = c + u(d-c), t and u in [0,1] within `eps` of the
 * ends and clamped) or null. Parallel and collinear segments return null.
 */
export function segSegIntersect(a, b, c, d, eps = 1e-12) {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) <= 1e-14 * len(r) * len(s) || den === 0) return null;
  const ac = sub(c, a);
  const t = cross(ac, s) / den;
  const u = cross(ac, r) / den;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  const tc = Math.min(1, Math.max(0, t));
  const uc = Math.min(1, Math.max(0, u));
  return { t: tc, u: uc, p: [a[0] + r[0] * tc, a[1] + r[1] * tc] };
}

/**
 * Intersections of segment a-b with the circle (c, r): 0, 1 (tangent) or 2 entries
 * `{ t, p }` sorted by t, with t in [0,1] (within `eps`, clamped).
 */
export function segCircleIntersect(a, b, c, r, eps = 1e-12) {
  const d = sub(b, a);
  const l2 = dot(d, d);
  if (l2 === 0) return [];
  const t0 = dot(sub(c, a), d) / l2;
  const foot = [a[0] + d[0] * t0, a[1] + d[1] * t0];
  const h2 = (foot[0] - c[0]) ** 2 + (foot[1] - c[1]) ** 2;
  const k = r * r - h2;
  if (k < -1e-18 * Math.max(1, r * r)) return [];
  const dt = Math.sqrt(Math.max(0, k) / l2);
  const out = [];
  for (const t of dt === 0 ? [t0] : [t0 - dt, t0 + dt]) {
    if (t < -eps || t > 1 + eps) continue;
    const tc = Math.min(1, Math.max(0, t));
    out.push({ t: tc, p: [a[0] + d[0] * tc, a[1] + d[1] * tc] });
  }
  return out;
}

/**
 * Intersections of circles (c1, r1) and (c2, r2): 0, 1 (tangent, within `eps`) or 2 points,
 * the first one on the left of the c1 -> c2 direction. Concentric circles (coincident or
 * not) return [].
 */
export function circleCircleIntersect(c1, r1, c2, r2, eps = 1e-12) {
  const dx = c2[0] - c1[0];
  const dy = c2[1] - c1[1];
  const d = Math.hypot(dx, dy);
  if (d <= eps) return [];
  if (d > r1 + r2 + eps || d < Math.abs(r1 - r2) - eps) return [];
  const ux = dx / d;
  const uy = dy / d;
  const a = (d * d + r1 * r1 - r2 * r2) / (2 * d);
  const h2 = r1 * r1 - a * a;
  if (h2 <= eps * eps) {
    const sgn = a < 0 ? -1 : 1;
    return [[c1[0] + ux * r1 * sgn, c1[1] + uy * r1 * sgn]];
  }
  const h = Math.sqrt(h2);
  const mx = c1[0] + ux * a;
  const my = c1[1] + uy * a;
  return [
    [mx - uy * h, my + ux * h],
    [mx + uy * h, my - ux * h],
  ];
}

/** Closest point to p on segment a-b: `{ p, t, d }` (t clamped to [0,1], d = distance). */
export function closestPointOnSeg(a, b, p) {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), d) / l2));
  const q = [a[0] + d[0] * t, a[1] + d[1] * t];
  return { p: q, t, d: dist(p, q) };
}

/**
 * Closest point to p on the counter-clockwise arc (c, r, a0 -> a1): `{ p, a, d }` with `a`
 * the angle of the closest point. Falls back to the nearer end point when p projects off
 * the arc (or sits on the centre).
 */
export function closestPointOnArc(c, r, a0, a1, p) {
  const v = sub(p, c);
  if (len(v) > 0) {
    const ang = angleOf(v);
    if (arcContainsAngle(a0, a1, ang)) {
      const q = pointOnArc(c, r, ang);
      return { p: q, a: ang, d: dist(p, q) };
    }
  }
  const qa = pointOnArc(c, r, a0);
  const qb = pointOnArc(c, r, a1);
  const da = dist(p, qa);
  const db = dist(p, qb);
  return da <= db ? { p: qa, a: a0, d: da } : { p: qb, a: a1, d: db };
}

/** Axis-aligned bounds `{ min: [x,y], max: [x,y] }` of a point list (+/-Infinity when empty). */
export function bboxOfPoints(pts) {
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  for (const p of pts) {
    if (p[0] < min[0]) min[0] = p[0];
    if (p[1] < min[1]) min[1] = p[1];
    if (p[0] > max[0]) max[0] = p[0];
    if (p[1] > max[1]) max[1] = p[1];
  }
  return { min, max };
}
