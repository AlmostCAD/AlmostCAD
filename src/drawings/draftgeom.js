// Drafting geometry for the 2D tools on a drawing sheet (pure, no imports: the drawing tools and the DXF writer share it).
// Points are [x, y] in a y-UP frame, angles are radians counterclockwise from +x. A canonical arc is { c, r, a0, da } (starts at
// a0, sweeps da, positive = counterclockwise, 0 < |da| <= 2*PI). A "poly" is { pts, bulges, closed } with a DXF bulge per vertex
// (the segment from vertex i to i+1; tan(da / 4), 0 = straight). Path elements are { t: 'line', a, b }, { t: 'arc', c, r, a0, da }
// and { t: 'circle', c, r }. Lengths below 1e-9 count as zero. Degenerate or non-finite input gives null, never a throw.
//
//   Arcs and circles
//   arcFromBulge(p, q, b) -> the arc of a bulge segment from p to q; bulgeOf(arc) -> its bulge
//   arcPoint(arc, t) -> the point a fraction t (0..1) along an arc; arcEnds(arc) -> [start, end]
//   arc3(p1, p2, p3) -> the arc from p1 through p2 to p3; circle3(p1, p2, p3) -> { c, r } of the circle through three points
//   arcStartEndRadius(a, b, r, toward) -> the minor arc from a to b of radius r bulging to the side where `toward` lies
//   arcCenterEnds(c, a, b, ccw) -> the arc about c from a round to the direction of b, counterclockwise or clockwise
//   arcTangent(p, dir, q) -> the arc leaving p along dir and ending at q
//   filletArc(l1, l2, r, pick1, pick2) -> the radius-r fillet between two lines: { arc, t1, t2, keep1, keep2 }
//   circleTTR(o1, pick1, o2, pick2, r) -> { c, r } of the radius-r circle tangent to two lines/circles, nearest the picks
//
//   Shapes (closed polys, counterclockwise)
//   rect2(a, b) -> the rectangle on two opposite corners; rect3(a, b, c) -> a rectangle on edge ab with its width set by c
//   rectCenter(c, corner) -> the rectangle about a centre with one corner given
//   polygon(c, p, n, mode) -> a regular n-gon, inscribed (vertex at p) or circumscribed (edge midpoint at p)
//   slot(c1, c2, w) -> an obround of width w with semicircle ends round c1 and c2
//   roundCorners(poly, r) -> the poly with its straight-to-straight corners filleted (radius cut down to fit)
//
//   Ellipses (e = { c, ax, ratio }: ax is the major half-axis vector, ratio is minor / major)
//   ellipseFrom3(c, axisEnd, p) -> the ellipse from its centre, one axis end and a point giving the other half-axis
//   ellipsePoint(e, t) -> the point at parameter t; ellipseParamAt(e, q) -> the parameter of the point in the direction of q
//   ellipsePts(e, t0, t1, n) -> points along the ellipse from parameter t0 counterclockwise to t1
//
//   Splines
//   splineBeziers(pts, closed) -> cubic Beziers through the fit points (centripetal Catmull-Rom)
//   splinePts(pts, closed, perSeg) -> those Beziers sampled to points
//
//   Paths
//   polyElems(poly) -> a poly as line and arc elements; polyPts(poly, perQuarter) -> a poly with its arcs tessellated
//   offsetPoly(poly, d) -> the poly offset to the left of travel by d (mitered, bevelled when the miter is long)
//   dlineSides(pts, w, just) -> the two sides { left, right } of a double line of width w along an open path
//   elemsLength(elems) -> the total length; pointsAlong(elems, opts) -> [{ p, ang }] equal divisions or steps along a path
//   nearestOnElem(el, q) -> { p, d, u } the nearest point on a line, arc or circle element
//   intersectElems(e1, e2) -> the points where two elements cross
//
//   Special lines
//   breakLine(a, b, s) -> the points of a drafting break line with a zigzag at its middle
//   insulationPts(a, b, w) -> the batt insulation symbol (a loop trochoid) along a -> b
//   arrowHead(tip, dir, size, kind) -> a 'filled', 'open', 'dot' or 'tick' arrowhead at tip

const EPS = 1e-9;
const TAU = 2 * Math.PI;
const isNum = Number.isFinite;
const okPt = (p) => Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]);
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
const poly4 = (pts) => ({ pts, bulges: pts.map(() => 0), closed: true });

// ---------------------------------------------------------------------------------------------------------------- arcs

/**
 * The arc of a bulge segment from p to q (bulge b = tan(da / 4), positive counterclockwise).
 * @param {number[]} p start point
 * @param {number[]} q end point
 * @param {number} b bulge
 * @returns {{c: number[], r: number, a0: number, da: number}|null} null when b is 0 or p equals q
 */
export function arcFromBulge(p, q, b) {
  if (!okPt(p) || !okPt(q) || !isNum(b) || b === 0) return null;
  const L = dist(p, q);
  if (L < EPS) return null;
  const da = 4 * Math.atan(b);
  const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  const r = L / (2 * Math.sin(Math.abs(da) / 2));
  const off = (L / 2) / Math.tan(da / 2);
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const c = add(m, mul(leftN(u), off));
  return { c, r, a0: angOf(sub(p, c)), da };
}

/**
 * The bulge of an arc, Math.tan(da / 4).
 * @param {{da: number}} arc
 * @returns {number}
 */
export function bulgeOf(arc) {
  return Math.tan(arc.da / 4);
}

/**
 * The point on an arc at fraction t (0 = start, 1 = end) of its sweep.
 * @param {{c: number[], r: number, a0: number, da: number}} arc
 * @param {number} t
 * @returns {number[]}
 */
export function arcPoint(arc, t) {
  return at(arc.c, arc.r, arc.a0 + t * arc.da);
}

/**
 * The start and end points of an arc.
 * @param {{c: number[], r: number, a0: number, da: number}} arc
 * @returns {number[][]} [start, end]
 */
export function arcEnds(arc) {
  return [arcPoint(arc, 0), arcPoint(arc, 1)];
}

/**
 * The circle through three points.
 * @param {number[]} p1
 * @param {number[]} p2
 * @param {number[]} p3
 * @returns {{c: number[], r: number}|null} null when the points are collinear or repeated
 */
export function circle3(p1, p2, p3) {
  if (!okPt(p1) || !okPt(p2) || !okPt(p3)) return null;
  const u = sub(p2, p1), v = sub(p3, p1);
  const lu = len(u), lv = len(v);
  if (lu < EPS || lv < EPS || dist(p2, p3) < EPS) return null;
  const cr = cross(u, v);
  if (Math.abs(cr) <= 1e-12 * lu * lv) return null;
  const uu = dot(u, u), vv = dot(v, v);
  const cx = (v[1] * uu - u[1] * vv) / (2 * cr);
  const cy = (u[0] * vv - v[0] * uu) / (2 * cr);
  const c = [p1[0] + cx, p1[1] + cy];
  return { c, r: Math.hypot(cx, cy) };
}

/**
 * The arc from p1 through p2 to p3 (it runs in the direction the points go round).
 * @param {number[]} p1
 * @param {number[]} p2
 * @param {number[]} p3
 * @returns {{c: number[], r: number, a0: number, da: number}|null} null when collinear
 */
export function arc3(p1, p2, p3) {
  const k = circle3(p1, p2, p3);
  if (!k) return null;
  const ccw = cross(sub(p2, p1), sub(p3, p2)) > 0;
  const a0 = angOf(sub(p1, k.c)), a1 = angOf(sub(p3, k.c));
  const da = ccw ? mod2(a1 - a0) : -mod2(a0 - a1);
  if (Math.abs(da) < 1e-12) return null;
  return { c: k.c, r: k.r, a0, da };
}

/**
 * The minor arc (|da| <= PI) from a to b of radius r whose middle bulges to the side of line ab where `toward` lies.
 * @param {number[]} a start
 * @param {number[]} b end
 * @param {number} r radius
 * @param {number[]} toward a point on the side the arc bulges to (on the line itself: the left side)
 * @returns {{c: number[], r: number, a0: number, da: number}|null} null when r is under half the chord
 */
export function arcStartEndRadius(a, b, r, toward) {
  if (!okPt(a) || !okPt(b) || !okPt(toward) || !isNum(r) || r <= 0) return null;
  const L = dist(a, b);
  if (L < EPS || r < (L / 2) * (1 - 1e-9)) return null;
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const side = cross(u, sub(toward, a)) < 0 ? -1 : 1; // +1: the middle bulges to the left of a -> b
  const h = Math.sqrt(Math.max(0, r * r - (L * L) / 4));
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const c = add(m, mul(leftN(u), -side * h)); // the centre is on the other side
  const half = Math.asin(Math.min(1, L / 2 / r));
  const da = side > 0 ? -2 * half : 2 * half;
  return { c, r, a0: angOf(sub(a, c)), da };
}

/**
 * The arc about centre c from a to the direction of b.
 * @param {number[]} c centre
 * @param {number[]} a start point (gives the radius)
 * @param {number[]} b a point on the end ray
 * @param {boolean} ccw counterclockwise when true
 * @returns {{c: number[], r: number, a0: number, da: number}|null}
 */
export function arcCenterEnds(c, a, b, ccw) {
  if (!okPt(c) || !okPt(a) || !okPt(b)) return null;
  const r = dist(a, c);
  if (r < EPS || dist(b, c) < EPS) return null;
  const a0 = angOf(sub(a, c)), a1 = angOf(sub(b, c));
  let da = ccw ? mod2(a1 - a0) : -mod2(a0 - a1);
  if (Math.abs(da) < 1e-12) da = ccw ? TAU : -TAU;
  return { c: [c[0], c[1]], r, a0, da };
}

/**
 * The arc that starts at p tangent to direction dir and ends at q.
 * @param {number[]} p start
 * @param {number[]} dir tangent direction at p (any length)
 * @param {number[]} q end
 * @returns {{c: number[], r: number, a0: number, da: number}|null} null when q lies on the tangent line
 */
export function arcTangent(p, dir, q) {
  if (!okPt(p) || !okPt(dir) || !okPt(q)) return null;
  const d = unit(dir);
  const v = sub(q, p);
  const L = len(v);
  if (!d || L < EPS) return null;
  const cr = cross(d, v);
  if (Math.abs(cr) <= 1e-9 * L) return null;
  const k = (L * L) / (2 * cr); // signed distance of the centre to the left of p
  const c = add(p, mul(leftN(d), k));
  const a0 = angOf(sub(p, c)), a1 = angOf(sub(q, c));
  const da = k > 0 ? mod2(a1 - a0) : -mod2(a0 - a1);
  return { c, r: Math.abs(k), a0, da };
}

function lineDir(l) {
  if (!l || !okPt(l.a) || !okPt(l.b)) return null;
  return unit(sub(l.b, l.a));
}

/**
 * A fillet arc of radius r between two (infinite) lines, in the corner the picks point into.
 * @param {{a: number[], b: number[]}} l1
 * @param {{a: number[], b: number[]}} l2
 * @param {number} r fillet radius
 * @param {number[]} pick1 where line 1 was clicked (says which side of the intersection is kept)
 * @param {number[]} pick2 where line 2 was clicked
 * @returns {{arc: object, t1: number[], t2: number[], keep1: string, keep2: string}|null} keepN is 'a' or 'b': the kept end of lN
 */
export function filletArc(l1, l2, r, pick1, pick2) {
  const u1 = lineDir(l1), u2 = lineDir(l2);
  if (!u1 || !u2 || !isNum(r) || r <= 0 || !okPt(pick1) || !okPt(pick2)) return null;
  const den = cross(u1, u2);
  if (Math.abs(den) < 1e-12) return null;
  const X = add(l1.a, mul(u1, cross(sub(l2.a, l1.a), u2) / den));
  const s1 = dot(sub(pick1, X), u1), s2 = dot(sub(pick2, X), u2);
  if (Math.abs(s1) < EPS || Math.abs(s2) < EPS) return null;
  const d1 = mul(u1, s1 > 0 ? 1 : -1), d2 = mul(u2, s2 > 0 ? 1 : -1);
  const cosT = Math.max(-1, Math.min(1, dot(d1, d2)));
  const theta = Math.acos(cosT); // angle between the kept rays
  const bis = unit(add(d1, d2));
  if (!bis || theta < 1e-9 || Math.PI - theta < 1e-9) return null;
  const td = r / Math.tan(theta / 2);
  const c = add(X, mul(bis, r / Math.sin(theta / 2)));
  const t1 = add(X, mul(d1, td)), t2 = add(X, mul(d2, td));
  const v1 = sub(t1, c), v2 = sub(t2, c);
  const da = Math.atan2(cross(v1, v2), dot(v1, v2));
  return {
    arc: { c, r, a0: angOf(v1), da },
    t1,
    t2,
    keep1: s1 > 0 ? 'b' : 'a',
    keep2: s2 > 0 ? 'b' : 'a',
  };
}

// infinite curves: { k: 'line', p, u } and { k: 'circ', c, r }
function lineCirc(L, C) {
  const w = sub(C.c, L.p);
  const foot = add(L.p, mul(L.u, dot(w, L.u)));
  const dd = Math.abs(cross(L.u, w));
  if (dd > C.r + EPS) return [];
  if (Math.abs(dd - C.r) <= EPS) return [foot];
  const h = Math.sqrt(Math.max(0, C.r * C.r - dd * dd));
  return [sub(foot, mul(L.u, h)), add(foot, mul(L.u, h))];
}

function circCirc(A, B) {
  const d = dist(A.c, B.c);
  if (d < EPS) return [];
  if (d > A.r + B.r + EPS || d < Math.abs(A.r - B.r) - EPS) return [];
  const u = [(B.c[0] - A.c[0]) / d, (B.c[1] - A.c[1]) / d];
  const a = (d * d + A.r * A.r - B.r * B.r) / (2 * d);
  const base = add(A.c, mul(u, a));
  if (Math.abs(d - (A.r + B.r)) <= EPS || Math.abs(d - Math.abs(A.r - B.r)) <= EPS) return [base];
  const h = Math.sqrt(Math.max(0, A.r * A.r - a * a));
  return [add(base, mul(leftN(u), h)), add(base, mul(leftN(u), -h))];
}

function pointOnCurve(p, K) {
  if (K.k === 'line') return Math.abs(cross(K.u, sub(p, K.p))) <= EPS;
  return Math.abs(dist(p, K.c) - K.r) <= EPS;
}

function curveInter(A, B) {
  if (A.k === 'circ' && A.r < EPS) return pointOnCurve(A.c, B) ? [A.c] : [];
  if (B.k === 'circ' && B.r < EPS) return pointOnCurve(B.c, A) ? [B.c] : [];
  if (A.k === 'line' && B.k === 'line') {
    const den = cross(A.u, B.u);
    if (Math.abs(den) < 1e-12) return [];
    return [add(A.p, mul(A.u, cross(sub(B.p, A.p), B.u) / den))];
  }
  if (A.k === 'line') return lineCirc(A, B);
  if (B.k === 'line') return lineCirc(B, A);
  return circCirc(A, B);
}

/**
 * A circle of radius r tangent to two objects (lines taken as infinite, arcs as their full circles), the solution nearest the picks.
 * @param {{t: string, a?: number[], b?: number[], c?: number[], r?: number}} o1 a line { t: 'line', a, b } or circle { t: 'circle', c, r }
 * @param {number[]} pick1 where o1 was clicked
 * @param {object} o2 the second object
 * @param {number[]} pick2 where o2 was clicked
 * @param {number} r radius of the new circle
 * @returns {{c: number[], r: number}|null}
 */
export function circleTTR(o1, pick1, o2, pick2, r) {
  if (!isNum(r) || r <= 0 || !okPt(pick1) || !okPt(pick2)) return null;
  const prep = (o) => {
    if (!o) return null;
    if (o.t === 'line') {
      const u = lineDir(o);
      if (!u) return null;
      const n = leftN(u);
      return { o, u, curves: [{ k: 'line', p: add(o.a, mul(n, r)), u }, { k: 'line', p: add(o.a, mul(n, -r)), u }] };
    }
    if (o.t === 'circle' || o.t === 'arc') {
      if (!okPt(o.c) || !isNum(o.r) || o.r < EPS) return null;
      return { o, curves: [{ k: 'circ', c: o.c, r: o.r + r }, { k: 'circ', c: o.c, r: Math.abs(o.r - r) }] };
    }
    return null;
  };
  const tangentPoint = (P, c) => {
    const o = P.o;
    if (o.t === 'line') return add(o.a, mul(P.u, dot(sub(c, o.a), P.u)));
    const d = dist(c, o.c);
    if (d < EPS) return null;
    const dir = mul(sub(c, o.c), 1 / d);
    const t1 = add(o.c, mul(dir, o.r)), t2 = add(o.c, mul(dir, -o.r));
    return Math.abs(dist(t1, c) - r) <= Math.abs(dist(t2, c) - r) ? t1 : t2;
  };
  const P1 = prep(o1), P2 = prep(o2);
  if (!P1 || !P2) return null;
  let best = null, bestScore = Infinity;
  for (const K1 of P1.curves) {
    for (const K2 of P2.curves) {
      for (const c of curveInter(K1, K2)) {
        const t1 = tangentPoint(P1, c), t2 = tangentPoint(P2, c);
        if (!t1 || !t2) continue;
        const score = dist(t1, pick1) + dist(t2, pick2);
        if (score < bestScore) { bestScore = score; best = c; }
      }
    }
  }
  return best ? { c: best, r } : null;
}

// -------------------------------------------------------------------------------------------------------------- shapes

/**
 * The axis-aligned rectangle with opposite corners a and b.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null} null when it has no width or height
 */
export function rect2(a, b) {
  if (!okPt(a) || !okPt(b)) return null;
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  if (x1 - x0 < EPS || y1 - y0 < EPS) return null;
  return poly4([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
}

/**
 * The rectangle with edge a -> b whose width is the distance of c from line ab, on c's side.
 * @param {number[]} a
 * @param {number[]} b
 * @param {number[]} c
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null}
 */
export function rect3(a, b, c) {
  if (!okPt(a) || !okPt(b) || !okPt(c)) return null;
  const u = unit(sub(b, a));
  if (!u) return null;
  const n = leftN(u);
  const w = dot(sub(c, a), n);
  if (Math.abs(w) < EPS) return null;
  const a2 = add(a, mul(n, w)), b2 = add(b, mul(n, w));
  return poly4(w > 0 ? [[a[0], a[1]], [b[0], b[1]], b2, a2] : [[a[0], a[1]], a2, b2, [b[0], b[1]]]);
}

/**
 * The axis-aligned rectangle centred on c with one corner at `corner`.
 * @param {number[]} c centre
 * @param {number[]} corner
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null}
 */
export function rectCenter(c, corner) {
  if (!okPt(c) || !okPt(corner)) return null;
  const hw = Math.abs(corner[0] - c[0]), hh = Math.abs(corner[1] - c[1]);
  return rect2([c[0] - hw, c[1] - hh], [c[0] + hw, c[1] + hh]);
}

/**
 * A regular n-gon centred on c.
 * @param {number[]} c centre
 * @param {number[]} p a vertex ('inscribed') or an edge midpoint ('circumscribed')
 * @param {number} n side count, 3..1024
 * @param {string} mode 'inscribed' or 'circumscribed'
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null}
 */
export function polygon(c, p, n, mode) {
  if (!okPt(c) || !okPt(p) || !Number.isInteger(n) || n < 3 || n > 1024) return null;
  const v = sub(p, c);
  const d = len(v);
  if (d < EPS) return null;
  let R = d, start = angOf(v);
  if (mode === 'circumscribed') { R = d / Math.cos(Math.PI / n); start -= Math.PI / n; }
  else if (mode !== 'inscribed') return null;
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(at(c, R, start + (TAU * i) / n));
  return poly4(pts);
}

/**
 * An obround (slot): semicircle ends of radius w/2 round c1 and c2 joined by straight sides.
 * @param {number[]} c1 centre of one end
 * @param {number[]} c2 centre of the other end
 * @param {number} w overall width
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null} 4 vertices, bulges [0, 1, 0, 1]
 */
export function slot(c1, c2, w) {
  if (!okPt(c1) || !okPt(c2) || !isNum(w) || w <= 0) return null;
  const u = unit(sub(c2, c1));
  if (!u) return null;
  const n = mul(leftN(u), w / 2);
  return { pts: [sub(c1, n), sub(c2, n), add(c2, n), add(c1, n)], bulges: [0, 1, 0, 1], closed: true };
}

// A poly checked and copied: bulges padded with 0 (the last of an open poly forced to 0); null when malformed.
function cleanPoly(poly) {
  if (!poly || !Array.isArray(poly.pts) || poly.pts.length < 2 || !poly.pts.every(okPt)) return null;
  const bulges = [];
  for (let i = 0; i < poly.pts.length; i++) {
    const b = poly.bulges ? poly.bulges[i] : 0;
    if (b !== undefined && b !== null && !isNum(b)) return null;
    bulges.push(b || 0);
  }
  const closed = !!poly.closed;
  if (!closed) bulges[bulges.length - 1] = 0;
  return { pts: poly.pts.map((p) => [p[0], p[1]]), bulges, closed };
}

/**
 * The poly with every corner between two straight segments replaced by a tangent fillet arc of radius r.
 * The radius is reduced where a fillet would use more than half of a neighbouring straight.
 * @param {{pts: number[][], bulges: number[], closed: boolean}} poly
 * @param {number} r fillet radius (<= 0 returns a copy)
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null}
 */
export function roundCorners(poly, r) {
  const P = cleanPoly(poly);
  if (!P || !isNum(r)) return null;
  if (r <= 0) return P;
  const n = P.pts.length;
  const pts = [], bulges = [];
  for (let i = 0; i < n; i++) {
    const corner = P.closed ? true : i > 0 && i < n - 1;
    const iPrev = (i - 1 + n) % n, iNext = (i + 1) % n;
    let done = false;
    if (corner && P.bulges[iPrev] === 0 && P.bulges[i] === 0) {
      const Lin = dist(P.pts[i], P.pts[iPrev]), Lout = dist(P.pts[iNext], P.pts[i]);
      const u1 = unit(sub(P.pts[i], P.pts[iPrev])), u2 = unit(sub(P.pts[iNext], P.pts[i]));
      if (u1 && u2) {
        const cr = cross(u1, u2), dt = dot(u1, u2);
        const phi = Math.atan2(Math.abs(cr), dt); // turn angle
        if (Math.abs(cr) > 1e-9 && Math.PI - phi > 1e-9) {
          const tanHalf = Math.tan(phi / 2);
          const td = Math.min(r * tanHalf, Lin / 2, Lout / 2);
          if (td > EPS) {
            pts.push(sub(P.pts[i], mul(u1, td)));
            bulges.push(Math.tan((cr > 0 ? phi : -phi) / 4));
            pts.push(add(P.pts[i], mul(u2, td)));
            bulges.push(0);
            done = true;
          }
        }
      }
    }
    if (!done) { pts.push(P.pts[i]); bulges.push(P.bulges[i]); }
  }
  return { pts, bulges, closed: P.closed };
}

// ---------------------------------------------------------------------------------------------------------------- ellipses

/**
 * An ellipse from its centre, the end of one axis and a point giving the other half-axis length.
 * @param {number[]} c centre
 * @param {number[]} axisEnd end of the first axis
 * @param {number[]} p a point; its distance from the first axis line is the other half-axis
 * @returns {{c: number[], ax: number[], ratio: number}|null}
 */
export function ellipseFrom3(c, axisEnd, p) {
  if (!okPt(c) || !okPt(axisEnd) || !okPt(p)) return null;
  const ax = sub(axisEnd, c);
  const A = len(ax);
  if (A < EPS) return null;
  const u = [ax[0] / A, ax[1] / A];
  const other = Math.abs(cross(u, sub(p, c)));
  if (other < EPS) return null;
  if (other <= A) return { c: [c[0], c[1]], ax, ratio: other / A };
  return { c: [c[0], c[1]], ax: mul(leftN(u), other), ratio: A / other };
}

/**
 * The point of an ellipse at parameter t.
 * @param {{c: number[], ax: number[], ratio: number}} e
 * @param {number} t
 * @returns {number[]}
 */
export function ellipsePoint(e, t) {
  const s = e.ratio * Math.sin(t), k = Math.cos(t);
  return [e.c[0] + e.ax[0] * k - e.ax[1] * s, e.c[1] + e.ax[1] * k + e.ax[0] * s];
}

/**
 * The parameter (0..2PI) of the ellipse point that lies in the direction of q as seen from the centre.
 * @param {{c: number[], ax: number[], ratio: number}} e
 * @param {number[]} q
 * @returns {number|null} null when q is the centre
 */
export function ellipseParamAt(e, q) {
  if (!e || !okPt(q) || !okPt(e.c) || !okPt(e.ax) || !(e.ratio > 0)) return null;
  const u = unit(e.ax);
  const v = sub(q, e.c);
  if (!u || len(v) < EPS) return null;
  return mod2(Math.atan2(dot(v, leftN(u)) / e.ratio, dot(v, u)));
}

/**
 * Points along an ellipse from parameter t0 counterclockwise to t1.
 * @param {{c: number[], ax: number[], ratio: number}} e
 * @param {number} t0 start parameter
 * @param {number} t1 end parameter (> t0; a full ellipse is 0 .. 2PI)
 * @param {number} [n] segment count (default 72 per full turn, at least 8)
 * @returns {number[][]|null} n + 1 points
 */
export function ellipsePts(e, t0, t1, n) {
  if (!e || !okPt(e.c) || !okPt(e.ax) || !(e.ratio > 0) || !isNum(t0) || !isNum(t1) || t1 <= t0) return null;
  const segs = isNum(n) && n >= 1 ? Math.round(n) : Math.max(8, Math.ceil((72 * (t1 - t0)) / TAU));
  const out = [];
  for (let i = 0; i <= segs; i++) out.push(ellipsePoint(e, t0 + ((t1 - t0) * i) / segs));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- splines

/**
 * Cubic Beziers through the fit points: a centripetal Catmull-Rom (alpha 0.5) as Bezier control points.
 * Repeated neighbouring points are dropped; an open spline's end tangents come from a reflected phantom point;
 * a closed spline (3 or more distinct points) wraps round.
 * @param {number[][]} pts fit points
 * @param {boolean} closed
 * @returns {number[][][]|null} [[p0, c1, c2, p3], ...]
 */
export function splineBeziers(pts, closed) {
  if (!Array.isArray(pts) || !pts.every(okPt)) return null;
  const q = [];
  for (const p of pts) if (!q.length || dist(p, q[q.length - 1]) > EPS) q.push([p[0], p[1]]);
  if (closed && q.length > 1 && dist(q[0], q[q.length - 1]) <= EPS) q.pop();
  const n = q.length;
  if (n < 2) return null;
  if (n === 2) {
    const d = sub(q[1], q[0]);
    return [[q[0], add(q[0], mul(d, 1 / 3)), add(q[0], mul(d, 2 / 3)), q[1]]];
  }
  const wrap = !!closed;
  const get = (i) => {
    if (wrap) return q[((i % n) + n) % n];
    if (i < 0) return sub(mul(q[0], 2), q[1]);
    if (i > n - 1) return sub(mul(q[n - 1], 2), q[n - 2]);
    return q[i];
  };
  const out = [];
  const segs = wrap ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const P0 = get(i - 1), P1 = get(i), P2 = get(i + 1), P3 = get(i + 2);
    const d01 = Math.sqrt(dist(P0, P1));
    const d12 = Math.sqrt(dist(P1, P2));
    const d23 = Math.sqrt(dist(P2, P3));
    const d02 = d01 + d12, d13 = d12 + d23;
    const e12 = sub(P2, P1);
    const m1 = add(e12, mul(sub(mul(sub(P1, P0), 1 / d01), mul(sub(P2, P0), 1 / d02)), d12));
    const m2 = add(e12, mul(sub(mul(sub(P3, P2), 1 / d23), mul(sub(P3, P1), 1 / d13)), d12));
    out.push([P1, add(P1, mul(m1, 1 / 3)), sub(P2, mul(m2, 1 / 3)), P2]);
  }
  return out;
}

/**
 * Points sampled along the spline's Beziers, the fit points included (a closed spline ends back on its first point).
 * @param {number[][]} pts fit points
 * @param {boolean} closed
 * @param {number} [perSeg] samples per Bezier (default 16)
 * @returns {number[][]|null}
 */
export function splinePts(pts, closed, perSeg) {
  const bz = splineBeziers(pts, closed);
  if (!bz) return null;
  const k = isNum(perSeg) && perSeg >= 1 ? Math.round(perSeg) : 16;
  const out = [];
  for (const [p0, c1, c2, p3] of bz) {
    for (let i = 0; i < k; i++) {
      const t = i / k, s = 1 - t;
      const w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t;
      out.push([w0 * p0[0] + w1 * c1[0] + w2 * c2[0] + w3 * p3[0], w0 * p0[1] + w1 * c1[1] + w2 * c2[1] + w3 * p3[1]]);
    }
  }
  const last = bz[bz.length - 1][3];
  out.push([last[0], last[1]]);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- paths

/**
 * The path elements of a poly (a line for bulge 0, an arc otherwise; the closing segment too when closed).
 * Zero-length segments are skipped.
 * @param {{pts: number[][], bulges: number[], closed: boolean}} poly
 * @returns {object[]|null}
 */
export function polyElems(poly) {
  const P = cleanPoly(poly);
  if (!P) return null;
  const n = P.pts.length;
  const out = [];
  for (let i = 0; i < (P.closed ? n : n - 1); i++) {
    const a = P.pts[i], b = P.pts[(i + 1) % n];
    if (dist(a, b) < EPS) continue;
    const arc = arcFromBulge(a, b, P.bulges[i]);
    out.push(arc ? { t: 'arc', c: arc.c, r: arc.r, a0: arc.a0, da: arc.da } : { t: 'line', a, b });
  }
  return out;
}

/**
 * A poly's points with the arcs tessellated (a closed poly does not repeat its first point).
 * @param {{pts: number[][], bulges: number[], closed: boolean}} poly
 * @param {number} [perQuarter] segments per 90 degrees of arc (default 8)
 * @returns {number[][]|null}
 */
export function polyPts(poly, perQuarter) {
  const P = cleanPoly(poly);
  if (!P) return null;
  const pq = isNum(perQuarter) && perQuarter >= 1 ? Math.round(perQuarter) : 8;
  const n = P.pts.length;
  const out = [];
  for (let i = 0; i < (P.closed ? n : n - 1); i++) {
    out.push(P.pts[i]);
    const arc = arcFromBulge(P.pts[i], P.pts[(i + 1) % n], P.bulges[i]);
    if (arc) {
      const m = Math.max(1, Math.ceil((Math.abs(arc.da) / (Math.PI / 2)) * pq));
      for (let k = 1; k < m; k++) out.push(arcPoint(arc, k / m));
    }
  }
  if (!P.closed) out.push(P.pts[n - 1]);
  return out;
}

// Points with repeats and straight-through vertices removed (a closed list drops a repeated first point too).
function simplifyPts(pts, closed) {
  let r = [];
  for (const p of pts) if (!r.length || dist(p, r[r.length - 1]) > EPS) r.push(p);
  if (closed) while (r.length > 1 && dist(r[0], r[r.length - 1]) <= EPS) r.pop();
  let changed = true;
  while (changed && r.length > 2) {
    changed = false;
    for (let i = 0; i < r.length; i++) {
      if (!closed && (i === 0 || i === r.length - 1)) continue;
      const a = r[(i - 1 + r.length) % r.length], b = r[i], c = r[(i + 1) % r.length];
      const u = unit(sub(b, a)), v = unit(sub(c, b));
      if (u && v && Math.abs(cross(u, v)) < 1e-9 && dot(u, v) > 0) { r = r.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return r;
}

/**
 * The poly offset to the LEFT of its direction of travel by d (negative d = right). Arcs are tessellated first.
 * A corner is mitered when the miter point is within 4*|d| of the vertex, else bevelled with two points.
 * @param {{pts: number[][], bulges: number[], closed: boolean}} poly
 * @param {number} d
 * @returns {{pts: number[][], bulges: number[], closed: boolean}|null}
 */
export function offsetPoly(poly, d) {
  if (!isNum(d)) return null;
  const q = polyPts(poly, 8);
  if (!q) return null;
  const closed = !!poly.closed;
  const r = simplifyPts(q, closed);
  const m = r.length;
  if (m < (closed ? 3 : 2)) return null;
  const N = [];
  for (let i = 0; i < (closed ? m : m - 1); i++) N.push(leftN(unit(sub(r[(i + 1) % m], r[i]))));
  const join = (Q, n1, n2) => {
    const den = 1 + dot(n1, n2);
    if (den > 1e-12) {
      const mv = mul(add(n1, n2), d / den);
      if (len(mv) <= 4 * Math.abs(d) + 1e-12) return [add(Q, mv)];
    }
    return [add(Q, mul(n1, d)), add(Q, mul(n2, d))];
  };
  const out = [];
  if (closed) {
    for (let i = 0; i < m; i++) out.push(...join(r[i], N[(i - 1 + m) % m], N[i]));
  } else {
    out.push(add(r[0], mul(N[0], d)));
    for (let i = 1; i < m - 1; i++) out.push(...join(r[i], N[i - 1], N[i]));
    out.push(add(r[m - 1], mul(N[m - 2], d)));
  }
  return { pts: out, bulges: out.map(() => 0), closed };
}

/**
 * The two sides of a double line of width w along an open path.
 * @param {number[][]} pts the path
 * @param {number} w width between the sides
 * @param {string} just 'center' (path in the middle), 'left' (path is the left side) or 'right' (path is the right side)
 * @returns {{left: number[][], right: number[][]}|null}
 */
export function dlineSides(pts, w, just) {
  if (!Array.isArray(pts) || !isNum(w) || w <= 0) return null;
  const path = { pts, bulges: [], closed: false };
  const off = (d) => {
    const o = offsetPoly(path, d);
    return o ? o.pts : null;
  };
  let left, right;
  if (just === 'center') { left = off(w / 2); right = off(-w / 2); }
  else if (just === 'left') { left = cleanPoly(path) && cleanPoly(path).pts; right = off(-w); }
  else if (just === 'right') { right = cleanPoly(path) && cleanPoly(path).pts; left = off(w); }
  else return null;
  return left && right ? { left, right } : null;
}

function elemOk(el) {
  if (!el) return false;
  if (el.t === 'line') return okPt(el.a) && okPt(el.b) && dist(el.a, el.b) >= EPS;
  if (el.t === 'arc') return okPt(el.c) && isNum(el.r) && el.r >= EPS && isNum(el.a0) && isNum(el.da) && Math.abs(el.da) > 0;
  if (el.t === 'circle') return okPt(el.c) && isNum(el.r) && el.r >= EPS;
  return false;
}

function elemLen(el) {
  if (!elemOk(el)) return 0;
  if (el.t === 'line') return dist(el.a, el.b);
  if (el.t === 'arc') return el.r * Math.abs(el.da);
  return TAU * el.r;
}

/**
 * The total length of path elements (invalid elements count as 0).
 * @param {object[]} elems
 * @returns {number}
 */
export function elemsLength(elems) {
  if (!Array.isArray(elems)) return 0;
  return elems.reduce((s, el) => s + elemLen(el), 0);
}

// point and direction a distance s along one element (circles start at angle 0, counterclockwise)
function elemAt(el, s) {
  if (el.t === 'line') {
    const u = unit(sub(el.b, el.a));
    return { p: add(el.a, mul(u, s)), ang: angOf(u) };
  }
  const sg = el.t === 'circle' || el.da > 0 ? 1 : -1;
  const th = (el.t === 'circle' ? 0 : el.a0) + (sg * s) / el.r;
  return { p: at(el.c, el.r, th), ang: th + (sg * Math.PI) / 2 };
}

function elemStart(el) {
  return el.t === 'line' ? el.a : at(el.c, el.r, el.t === 'circle' ? 0 : el.a0);
}

function elemEnd(el) {
  if (el.t === 'line') return el.b;
  return at(el.c, el.r, el.t === 'circle' ? TAU : el.a0 + el.da);
}

/**
 * Points along a path of connected elements, each with the direction of travel there.
 * opts { count: N } divides the path into N equal lengths (an open path gives the N-1 inner points, a closed one N points from its
 * start). opts { step: s, from: 'start' | 'end' } gives a point every s measured from that end (not that end itself), up to the
 * other end (included when it lands exactly), in the order measured.
 * @param {object[]} elems
 * @param {{count?: number, step?: number, from?: string}} opts
 * @returns {{p: number[], ang: number}[]|null}
 */
export function pointsAlong(elems, opts) {
  if (!Array.isArray(elems) || !elems.length || !opts || !elems.every(elemOk)) return null;
  const lens = elems.map(elemLen);
  const total = lens.reduce((s, x) => s + x, 0);
  if (total < EPS) return null;
  const first = elems[0], last = elems[elems.length - 1];
  const closed = (elems.length === 1 && first.t === 'circle') || dist(elemStart(first), elemEnd(last)) <= EPS;
  const locate = (s) => {
    const x = Math.max(0, Math.min(total, s));
    let acc = 0;
    for (let i = 0; i < elems.length; i++) {
      if (x <= acc + lens[i] || i === elems.length - 1) return elemAt(elems[i], Math.min(lens[i], x - acc));
      acc += lens[i];
    }
    return null;
  };
  const out = [];
  if (opts.count !== undefined) {
    const N = opts.count;
    if (!Number.isInteger(N) || N < 1) return null;
    for (let i = closed ? 0 : 1; i < N; i++) out.push(locate((total * i) / N));
    return out;
  }
  const s = opts.step;
  if (!isNum(s) || s < EPS) return null;
  const fromEnd = opts.from === 'end';
  for (let k = 1; k * s <= total + EPS; k++) out.push(locate(fromEnd ? total - k * s : k * s));
  return out;
}

/**
 * The nearest point on a line segment, arc (bounded) or circle element.
 * @param {object} el
 * @param {number[]} q
 * @returns {{p: number[], d: number, u: number}|null} u = 0..1 along the element (circle: angle / 2PI)
 */
export function nearestOnElem(el, q) {
  if (!elemOk(el) || !okPt(q)) return null;
  if (el.t === 'line') {
    const v = sub(el.b, el.a);
    const t = Math.max(0, Math.min(1, dot(sub(q, el.a), v) / dot(v, v)));
    const p = add(el.a, mul(v, t));
    return { p, d: dist(p, q), u: t };
  }
  const w = sub(q, el.c);
  if (el.t === 'circle') {
    const th = len(w) < EPS ? 0 : mod2(angOf(w));
    const p = at(el.c, el.r, th);
    return { p, d: dist(p, q), u: th / TAU };
  }
  const sg = el.da > 0 ? 1 : -1, A = Math.abs(el.da);
  const phi = len(w) < EPS ? 0 : mod2(sg * (angOf(w) - el.a0));
  if (phi <= A) {
    const p = arcPoint(el, phi / A);
    return { p, d: dist(p, q), u: phi / A };
  }
  const ps = arcPoint(el, 0), pe = arcPoint(el, 1);
  return dist(ps, q) <= dist(pe, q) ? { p: ps, d: dist(ps, q), u: 0 } : { p: pe, d: dist(pe, q), u: 1 };
}

function toCurve(el) {
  if (!elemOk(el)) return null;
  if (el.t === 'line') return { k: 'line', p: el.a, u: unit(sub(el.b, el.a)), L: dist(el.a, el.b) };
  const part = el.t === 'arc' && Math.abs(el.da) < TAU - 1e-12;
  return { k: 'circ', c: el.c, r: el.r, arc: part ? { a0: el.a0, da: el.da } : null };
}

function onCurve(K, p) {
  if (K.k === 'line') {
    const s = dot(sub(p, K.p), K.u);
    return s >= -EPS && s <= K.L + EPS;
  }
  if (!K.arc) return true;
  const sg = K.arc.da > 0 ? 1 : -1, A = Math.abs(K.arc.da), tol = EPS / K.r;
  const phi = mod2(sg * (angOf(sub(p, K.c)) - K.arc.a0));
  return phi <= A + tol || phi >= TAU - tol;
}

/**
 * The points where two elements cross (segments and arcs bounded, circles whole). Tangent touches count once;
 * coincident overlaps give [].
 * @param {object} e1
 * @param {object} e2
 * @returns {number[][]}
 */
export function intersectElems(e1, e2) {
  const A = toCurve(e1), B = toCurve(e2);
  if (!A || !B) return [];
  const out = [];
  for (const p of curveInter(A, B)) {
    if (onCurve(A, p) && onCurve(B, p) && !out.some((o) => dist(o, p) <= EPS)) out.push(p);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------- special lines

/**
 * A drafting break line from a to b with a zigzag at its middle.
 * @param {number[]} a
 * @param {number[]} b
 * @param {number} s zigzag size
 * @returns {number[][]|null} [a, b] when |ab| < 1.5 * s
 */
export function breakLine(a, b, s) {
  if (!okPt(a) || !okPt(b) || !isNum(s) || s <= 0) return null;
  const u = unit(sub(b, a));
  if (!u) return null;
  if (dist(a, b) < 1.5 * s) return [[a[0], a[1]], [b[0], b[1]]];
  const n = leftN(u);
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return [
    [a[0], a[1]],
    sub(m, mul(u, s / 2)),
    add(sub(m, mul(u, s / 6)), mul(n, s * 0.6)),
    sub(add(m, mul(u, s / 6)), mul(n, s * 0.6)),
    add(m, mul(u, s / 2)),
    [b[0], b[1]],
  ];
}

/**
 * The batt insulation symbol along a -> b: a prolate trochoid of loops, always within +-w/2 of the line and between a and b.
 * @param {number[]} a start
 * @param {number[]} b end
 * @param {number} w width (the batt's thickness)
 * @returns {number[][]|null}
 */
export function insulationPts(a, b, w) {
  if (!okPt(a) || !okPt(b) || !isNum(w) || w <= 0) return null;
  const L = dist(a, b);
  const u = unit(sub(b, a));
  if (!u) return null;
  const k = Math.max(1, Math.round(L / (w / 2)));
  if (k > 100000) return null;
  const n = leftN(u);
  const R = L / (TAU * k), D = w / 2;
  // from the first loop's back (where x is least) to the last loop's front (where x is most): the batts stay between a and b
  const t0 = D > R ? Math.acos(R / D) : 0, t1 = TAU * k - t0;
  const total = 24 * k;
  const raw = [];
  for (let i = 0; i <= total; i++) {
    const t = t0 + ((t1 - t0) * i) / total;
    raw.push([R * t - D * Math.sin(t), -D * Math.cos(t)]);
  }
  const x0 = raw[0][0], span = raw[total][0] - x0;
  return raw.map(([x, y]) => add(add(a, mul(u, ((x - x0) * L) / span)), mul(n, y)));
}

/**
 * An arrowhead at tip.
 * @param {number[]} tip the point it touches
 * @param {number[]} dir direction from the tail to the tip
 * @param {number} size length of the head
 * @param {string} kind 'filled' (closed triangle), 'open' (open V), 'dot' (circle radius size/4) or 'tick' (45 degree slash)
 * @returns {{pts: number[][], closed: boolean}|{circle: {c: number[], r: number}}|{line: number[][]}|null}
 */
export function arrowHead(tip, dir, size, kind) {
  if (!okPt(tip) || !okPt(dir) || !isNum(size) || size <= 0) return null;
  const u = unit(dir);
  if (!u) return null;
  const n = leftN(u);
  const back = sub(tip, mul(u, size));
  const bl = add(back, mul(n, size / 3)), br = sub(back, mul(n, size / 3));
  if (kind === 'filled') return { pts: [[tip[0], tip[1]], bl, br], closed: true };
  if (kind === 'open') return { pts: [bl, [tip[0], tip[1]], br], closed: false };
  if (kind === 'dot') return { circle: { c: [tip[0], tip[1]], r: size / 4 } };
  if (kind === 'tick') {
    const v = mul(add(u, n), Math.SQRT1_2);
    return { line: [sub(tip, mul(v, size / 2)), add(tip, mul(v, size / 2))] };
  }
  return null;
}
