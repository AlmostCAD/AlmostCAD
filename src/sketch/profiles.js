/**
 * profiles.js - sketch "profiles": every closed REGION (bounded face of the
 * planar arrangement) formed by a sketch's 2D curves, holes included.
 *
 *   findRegions(curves, opts?) -> Region[]        (sorted by descending area)
 *   pointInRegion(region, p)   -> boolean         (inside outer loop, outside every hole)
 *   findRegionAt(regions, p)   -> Region | null   (smallest region containing p)
 *   loopArea(loop)             -> signed area, exact for arcs (CCW positive)
 *   loopToPolyline(loop, maxSegAngle?) -> [[x,y],...]   (open ring, arcs subdivided)
 *   regionTriangles(region)    -> flat [x,y,x,y,x,y,...] triangle list (ear clipping, holes bridged)
 *
 * Input curves (inches, radians):
 *   { id, type:'line', a:[x,y], b:[x,y] }
 *   { id, type:'arc', c:[x,y], r, a0, a1 }        CCW from a0 to a1 (equal angles = full turn)
 *   { id, type:'circle', c:[x,y], r }
 *   { id, type:'polyline', pts:[[x,y],...], closed:boolean, smooth? }   (pre-sampled splines/ellipses; smooth: its
 *     line pieces carry `smooth: true` into the loops, and the kernel makes each run of them one smooth edge, 0.113.0)
 *
 * Region = { outer: Loop, holes: Loop[], area, sample:[x,y], bbox:{min,max}, key }
 *   - outer loops run CCW, holes CW, consecutive segments connect, area is net and positive.
 *   - Loop = Segment[]; Segment = { type:'line', a, b, src }
 *                              | { type:'arc', c, r, a0, a1, ccw, src }
 *     a0/a1 of an arc segment are the start/end angles of THIS directed segment, `ccw` tells
 *     which way it is walked; `src` is the id of the sketch curve it came from.
 *   - sample is a point strictly inside the region (never inside a hole).
 *   - key is a topological name built from the source curve ids and the walking direction
 *     along them (stable while the sketch is dragged around, independent of coordinates);
 *     it is unique within one result (a repeated key gets a "#2", "#3", ... suffix).
 *
 * Algorithm
 *   1. Every curve is cut at all mutual intersections, T-junctions, tangent touches and
 *      overlap end points. Cut points are merged into shared vertices through a spatial hash.
 *   2. Pieces become edges of a planar graph; duplicate (overlapping) edges collapse to one;
 *      full circles that touch nothing are split into two arcs.
 *   3. Dangling (degree 1) edges and zero length pieces are removed iteratively.
 *   4. Half-edges at each vertex are sorted by tangent angle (equal tangents: signed
 *      curvature). Walking "next = half-edge just clockwise of the reversed incoming one"
 *      traces bounded faces CCW and every component's outer boundary CW.
 *   5. Face walks that revisit a vertex (bridges, tangent touches) are split into simple
 *      loops; zero-width back-and-forth slits are dropped.
 *   6. A component's CW outer boundary that lies inside a bounded face of ANOTHER component
 *      becomes a hole of the smallest such face.
 *   7. A sample point is found with scanlines placed in the widest gaps between vertex levels.
 */
import {
  TAU,
  normAngle,
  arcSweep,
  pointOnArc,
  arcContainsAngle,
  bboxOfPoints,
  closestPointOnSeg,
  closestPointOnArc,
  circleCircleIntersect,
} from '../core/math2d.js';

// ---------------------------------------------------------------------------------
// loop geometry (public helpers)
// ---------------------------------------------------------------------------------

/** Signed sweep of a directed arc segment: +CCW sweep or -CW sweep, magnitude in (0, 2*PI]. */
export function segSweep(s) {
  return s.ccw ? arcSweep(s.a0, s.a1) : -arcSweep(s.a1, s.a0);
}

/** Start point of a directed segment. */
export function segStart(s) {
  return s.type === 'line' ? s.a : pointOnArc(s.c, s.r, s.a0);
}

/** End point of a directed segment. */
export function segEnd(s) {
  return s.type === 'line' ? s.b : pointOnArc(s.c, s.r, s.a1);
}

/**
 * Signed area enclosed by a loop (CCW positive), exact for arcs (Green's theorem on the
 * circle parametrisation). Computed relative to the loop's first point to limit cancellation.
 */
export function loopArea(loop) {
  if (!loop.length) return 0;
  const o = segStart(loop[0]);
  let sum = 0;
  for (const s of loop) {
    if (s.type === 'line') {
      const ax = s.a[0] - o[0];
      const ay = s.a[1] - o[1];
      const bx = s.b[0] - o[0];
      const by = s.b[1] - o[1];
      sum += ax * by - bx * ay;
    } else {
      const cx = s.c[0] - o[0];
      const cy = s.c[1] - o[1];
      const d = segSweep(s);
      const t0 = s.a0;
      const t1 = s.a0 + d;
      sum += s.r * s.r * d + cx * s.r * (Math.sin(t1) - Math.sin(t0)) + cy * s.r * (Math.cos(t0) - Math.cos(t1));
    }
  }
  return sum / 2;
}

/** Exact bounding box `{min,max}` of a loop (arc extremes included). */
export function loopBBox(loop) {
  const pts = [];
  for (const s of loop) {
    if (s.type === 'line') {
      pts.push(s.a, s.b);
      continue;
    }
    pts.push(segStart(s), segEnd(s));
    const lo = s.ccw ? s.a0 : s.a1;
    const hi = s.ccw ? s.a1 : s.a0;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      if (arcContainsAngle(lo, hi, a)) pts.push(pointOnArc(s.c, s.r, a));
    }
  }
  return bboxOfPoints(pts);
}

/**
 * Loop as an open ring of points (the closing edge back to the first point is implied).
 * Arcs are subdivided so that no piece spans more than `maxSegAngle` radians.
 */
export function loopToPolyline(loop, maxSegAngle = Math.PI / 36) {
  const pts = [];
  for (const s of loop) {
    if (s.type === 'line') {
      pts.push([s.a[0], s.a[1]]);
      continue;
    }
    const d = segSweep(s);
    const n = Math.max(1, Math.ceil(Math.abs(d) / maxSegAngle - 1e-9));
    for (let i = 0; i < n; i++) pts.push(pointOnArc(s.c, s.r, s.a0 + (d * i) / n));
  }
  return pts;
}

/**
 * Winding number of a loop around p (exact for arcs): the angles the segments subtend at p
 * add up to 2*PI per turn. A line subtends the angle between its end points. An arc seen
 * from a point INSIDE its circle subtends the plain counter-clockwise (clockwise) angle
 * between its end points (the polar angle is monotone there, so no chord is needed); from
 * OUTSIDE its circle it subtends the same angle as its chord. Undefined for p on the loop.
 */
export function loopWinding(loop, p) {
  let sum = 0;
  for (const s of loop) {
    const A = segStart(s);
    const B = segEnd(s);
    const ax = A[0] - p[0];
    const ay = A[1] - p[1];
    const bx = B[0] - p[0];
    const by = B[1] - p[1];
    if (s.type === 'arc' && Math.hypot(p[0] - s.c[0], p[1] - s.c[1]) < s.r) {
      const d = segSweep(s);
      if (Math.abs(d) >= TAU - 1e-12) sum += d > 0 ? TAU : -TAU;
      else if (d > 0) sum += normAngle(Math.atan2(by, bx) - Math.atan2(ay, ax));
      else sum -= normAngle(Math.atan2(ay, ax) - Math.atan2(by, bx));
    } else {
      sum += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    }
  }
  return Math.round(sum / TAU);
}

/** True when p is inside the loop (non-zero winding). */
export function pointInLoop(loop, p) {
  return loopWinding(loop, p) !== 0;
}

/** True when p is inside the region's outer loop and outside every hole. */
export function pointInRegion(region, p) {
  const bb = region.bbox;
  if (bb && (p[0] < bb.min[0] || p[0] > bb.max[0] || p[1] < bb.min[1] || p[1] > bb.max[1])) return false;
  if (!pointInLoop(region.outer, p)) return false;
  for (const h of region.holes) if (pointInLoop(h, p)) return false;
  return true;
}

/** Smallest region containing p, or null. */
export function findRegionAt(regions, p) {
  let best = null;
  for (const r of regions) {
    if (best && r.area >= best.area) continue;
    if (pointInRegion(r, p)) best = r;
  }
  return best;
}

// ---------------------------------------------------------------------------------
// 1. primitives, shared vertices and cut points
// ---------------------------------------------------------------------------------

/** Spatial hash that merges points closer than `tol` into one shared vertex id. */
class VertexTable {
  constructor(tol) {
    this.tol = tol;
    this.cell = tol * 2;
    this.pts = [];
    this.grid = new Map();
  }

  /** Id of the vertex within tol of p (nearest wins); a new vertex is created if none. */
  id(p) {
    const cx = Math.floor(p[0] / this.cell);
    const cy = Math.floor(p[1] / this.cell);
    let best = -1;
    let bd = this.tol;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.grid.get(`${cx + i},${cy + j}`);
        if (!list) continue;
        for (const v of list) {
          const d = Math.hypot(this.pts[v][0] - p[0], this.pts[v][1] - p[1]);
          if (d <= bd) {
            bd = d;
            best = v;
          }
        }
      }
    }
    if (best >= 0) return best;
    const v = this.pts.length;
    this.pts.push([p[0], p[1]]);
    const k = `${cx},${cy}`;
    const list = this.grid.get(k);
    if (list) list.push(v);
    else this.grid.set(k, [v]);
    return v;
  }
}

/** Bounding diagonal of the raw input curves (circles/arcs counted by their full circle). */
function sketchDiagonal(curves) {
  const pts = [];
  for (const cv of curves) {
    if (!cv) continue;
    if (cv.type === 'line') pts.push(cv.a, cv.b);
    else if (cv.type === 'polyline') pts.push(...(cv.pts || []));
    else if (cv.c && cv.r > 0) pts.push([cv.c[0] - cv.r, cv.c[1] - cv.r], [cv.c[0] + cv.r, cv.c[1] + cv.r]);
  }
  if (!pts.length) return 0;
  const bb = bboxOfPoints(pts);
  return Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]);
}

/**
 * Normalises the input into primitives. line: { a, b, dx, dy, len }; arc: { c, r, a0, sweep }
 * with a0 in [0,2PI); circle: an arc with a0 = 0 and sweep = 2PI. Polylines become runs of
 * lines that keep the polyline id. Degenerate curves are dropped.
 */
function buildPrims(curves, tol) {
  const prims = [];
  const addLine = (id, a, b, smooth = false) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    if (!(l > tol)) return;
    const P = { kind: 'line', id, a: [a[0], a[1]], b: [b[0], b[1]], dx: dx / l, dy: dy / l, len: l, cuts: [] };
    if (smooth) P.smooth = true;
    prims.push(P);
  };
  for (const cv of curves) {
    if (!cv) continue;
    if (cv.type === 'line') {
      addLine(cv.id, cv.a, cv.b);
    } else if (cv.type === 'polyline') {
      const pts = cv.pts || [];
      for (let i = 0; i + 1 < pts.length; i++) addLine(cv.id, pts[i], pts[i + 1], !!cv.smooth);
      if (cv.closed && pts.length > 2) addLine(cv.id, pts[pts.length - 1], pts[0], !!cv.smooth);
    } else if (cv.type === 'circle') {
      if (cv.r > tol) prims.push({ kind: 'circle', id: cv.id, c: [cv.c[0], cv.c[1]], r: cv.r, a0: 0, sweep: TAU, cuts: [] });
    } else if (cv.type === 'arc') {
      if (!(cv.r > tol)) continue;
      const sweep = arcSweep(cv.a0, cv.a1);
      const c = [cv.c[0], cv.c[1]];
      if (sweep >= TAU - tol / cv.r) prims.push({ kind: 'circle', id: cv.id, c, r: cv.r, a0: 0, sweep: TAU, cuts: [] });
      else if (sweep * cv.r > tol) prims.push({ kind: 'arc', id: cv.id, c, r: cv.r, a0: normAngle(cv.a0), sweep, cuts: [] });
    }
  }
  return prims;
}

/** Loose bounding box [x0, y0, x1, y1] of a primitive, grown by `pad`. */
function primBox(P, pad) {
  if (P.kind === 'line') {
    return [Math.min(P.a[0], P.b[0]) - pad, Math.min(P.a[1], P.b[1]) - pad, Math.max(P.a[0], P.b[0]) + pad, Math.max(P.a[1], P.b[1]) + pad];
  }
  return [P.c[0] - P.r - pad, P.c[1] - P.r - pad, P.c[0] + P.r + pad, P.c[1] + P.r + pad];
}

/** Point of P at parameter s (line: distance from a; arc/circle: angle offset from a0). */
function primAt(P, s) {
  return P.kind === 'line' ? [P.a[0] + P.dx * s, P.a[1] + P.dy * s] : pointOnArc(P.c, P.r, P.a0 + s);
}

/** Closest point of P to q as `{ d, s }`: distance and parameter of that point. */
function primClosest(P, q) {
  if (P.kind === 'line') {
    const t = (q[0] - P.a[0]) * P.dx + (q[1] - P.a[1]) * P.dy;
    const s = Math.min(P.len, Math.max(0, t));
    return { d: Math.hypot(P.a[0] + P.dx * s - q[0], P.a[1] + P.dy * s - q[1]), s };
  }
  const vx = q[0] - P.c[0];
  const vy = q[1] - P.c[1];
  const rho = Math.hypot(vx, vy);
  const off = normAngle(Math.atan2(vy, vx) - P.a0);
  if (P.kind === 'circle') return { d: Math.abs(rho - P.r), s: off };
  if (rho > 0 && off <= P.sweep) return { d: Math.abs(rho - P.r), s: off };
  const e0 = pointOnArc(P.c, P.r, P.a0);
  const e1 = pointOnArc(P.c, P.r, P.a0 + P.sweep);
  const d0 = Math.hypot(q[0] - e0[0], q[1] - e0[1]);
  const d1 = Math.hypot(q[0] - e1[0], q[1] - e1[1]);
  return d0 <= d1 ? { d: d0, s: 0 } : { d: d1, s: P.sweep };
}

/** Records that P is cut at parameter s, at vertex v (arc parameters wrap onto the nearer end). */
function addCut(P, s, v) {
  if (P.kind === 'arc' && s > P.sweep) s = s - P.sweep < TAU - s ? P.sweep : 0;
  P.cuts.push({ s, v });
}

/** Cuts P at q (vertex v) when q lies on P within tol. */
function tryCut(P, q, v, tol) {
  const cl = primClosest(P, q);
  if (cl.d <= tol) addCut(P, cl.s, v);
}

/** Intersections of two infinite lines (empty when parallel). */
function lineLinePoints(P, Q) {
  const den = P.dx * Q.dy - P.dy * Q.dx;
  if (Math.abs(den) < 1e-12) return [];
  const t = ((Q.a[0] - P.a[0]) * Q.dy - (Q.a[1] - P.a[1]) * Q.dx) / den;
  return [[P.a[0] + P.dx * t, P.a[1] + P.dy * t]];
}

/** Intersections of an infinite line with a circle; a miss closer than tol counts as tangent. */
function lineCirclePoints(L, C, tol) {
  const t0 = (C.c[0] - L.a[0]) * L.dx + (C.c[1] - L.a[1]) * L.dy;
  const fx = L.a[0] + L.dx * t0;
  const fy = L.a[1] + L.dy * t0;
  const h = Math.hypot(C.c[0] - fx, C.c[1] - fy);
  if (h > C.r + tol) return [];
  if (Math.abs(h - C.r) <= tol) return [[fx, fy]];
  const w = Math.sqrt(C.r * C.r - h * h);
  return [
    [fx - L.dx * w, fy - L.dy * w],
    [fx + L.dx * w, fy + L.dy * w],
  ];
}

/** Circle/circle intersections with tolerant tangency (gap or overlap <= tol is a touch). */
function circleCirclePoints(A, B, tol) {
  const dx = B.c[0] - A.c[0];
  const dy = B.c[1] - A.c[1];
  const d = Math.hypot(dx, dy);
  if (d <= tol) return [];
  const ext = Math.abs(d - (A.r + B.r)) <= tol;
  const inn = Math.abs(d - Math.abs(A.r - B.r)) <= tol;
  if (ext || inn) {
    const sg = ext || A.r >= B.r ? 1 : -1;
    return [[A.c[0] + (dx / d) * A.r * sg, A.c[1] + (dy / d) * A.r * sg]];
  }
  return circleCircleIntersect(A.c, A.r, B.c, B.r, tol);
}

/**
 * Cuts every primitive at all mutual intersections, T-junctions (an end point on another
 * curve) and overlap end points. Collinear / concyclic overlaps need nothing special: the
 * end points of each piece cut the other one, so the overlapping parts become equal pieces.
 */
function cutPrims(prims, vt, tol) {
  for (const P of prims) {
    if (P.kind === 'circle') {
      P.ends = [];
      continue;
    }
    const s = primAt(P, 0);
    const e = primAt(P, P.kind === 'line' ? P.len : P.sweep);
    P.ends = [
      { p: s, v: vt.id(s), s: 0 },
      { p: e, v: vt.id(e), s: P.kind === 'line' ? P.len : P.sweep },
    ];
    P.cuts.push({ s: P.ends[0].s, v: P.ends[0].v }, { s: P.ends[1].s, v: P.ends[1].v });
  }
  const boxes = prims.map((P) => primBox(P, tol));
  for (let i = 0; i < prims.length; i++) {
    const P = prims[i];
    const bi = boxes[i];
    for (let j = i + 1; j < prims.length; j++) {
      const bj = boxes[j];
      if (bi[0] > bj[2] || bj[0] > bi[2] || bi[1] > bj[3] || bj[1] > bi[3]) continue;
      const Q = prims[j];
      let pts;
      if (P.kind === 'line' && Q.kind === 'line') pts = lineLinePoints(P, Q);
      else if (P.kind === 'line') pts = lineCirclePoints(P, Q, tol);
      else if (Q.kind === 'line') pts = lineCirclePoints(Q, P, tol);
      else pts = circleCirclePoints(P, Q, tol);
      for (const q of pts) {
        if (primClosest(P, q).d > tol || primClosest(Q, q).d > tol) continue;
        const v = vt.id(q);
        tryCut(P, q, v, tol);
        tryCut(Q, q, v, tol);
      }
      for (const e of P.ends) tryCut(Q, e.p, e.v, tol);
      for (const e of Q.ends) tryCut(P, e.p, e.v, tol);
    }
  }
}

// ---------------------------------------------------------------------------------
// 2. planar graph: pieces -> edges, duplicate collapse, dangling removal
// ---------------------------------------------------------------------------------

/**
 * Vertex stops along a primitive in parameter order, as `[{ s, v }]`. Consecutive equal
 * vertices are merged. A circle is cyclic and always gets at least two stops, so a circle
 * that touches nothing becomes two arcs.
 */
function stopsOf(P, vt) {
  const cuts = P.cuts.slice().sort((x, y) => x.s - y.s);
  const stops = [];
  for (const c of cuts) if (!stops.length || stops[stops.length - 1].v !== c.v) stops.push(c);
  if (P.kind !== 'circle') return stops;
  if (stops.length > 1 && stops[0].v === stops[stops.length - 1].v) stops.pop();
  if (stops.length === 0) {
    stops.push({ s: 0, v: vt.id(primAt(P, 0)) }, { s: Math.PI, v: vt.id(primAt(P, Math.PI)) });
  } else if (stops.length === 1) {
    const s = normAngle(stops[0].s + Math.PI);
    stops.push({ s, v: vt.id(primAt(P, s)) });
    stops.sort((x, y) => x.s - y.s);
  }
  return stops;
}

/** Angle of vertex point p about centre c. */
function angleAbout(c, p) {
  return Math.atan2(p[1] - c[1], p[0] - c[0]);
}

/**
 * Pieces of one primitive as graph edges. Lines keep source orientation u -> v; arcs are
 * stored counter-clockwise from u to v with angles taken from the merged vertex positions
 * (th0 = angle of u, sw = sweep), so arcs end exactly where their vertices are.
 */
function edgesOfPrim(P, vt) {
  const stops = stopsOf(P, vt);
  const n = stops.length;
  const count = P.kind === 'circle' ? n : n - 1;
  const edges = [];
  for (let i = 0; i < count; i++) {
    const A = stops[i];
    const B = stops[(i + 1) % n];
    if (A.v === B.v) continue;
    if (P.kind === 'line') {
      edges.push(P.smooth ? { kind: 'line', u: A.v, v: B.v, src: P.id, smooth: true } : { kind: 'line', u: A.v, v: B.v, src: P.id });
      continue;
    }
    const swParam = (i + 1 < n ? B.s : B.s + TAU) - A.s;
    const thU = angleAbout(P.c, vt.pts[A.v]);
    const thV = angleAbout(P.c, vt.pts[B.v]);
    let sw = normAngle(thV - thU);
    if (swParam - sw > Math.PI) sw += TAU;
    else if (sw - swParam > Math.PI) sw -= TAU;
    if (!(sw > 0)) sw = swParam;
    edges.push({ kind: 'arc', u: A.v, v: B.v, c: P.c, r: P.r, th0: thU, sw, src: P.id });
  }
  return edges;
}

/** True when two edges that share both end vertices describe the same curve piece. */
function sameEdge(a, b, tol) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'line') return true;
  return (
    Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) <= tol &&
    Math.abs(a.r - b.r) <= tol &&
    Math.abs(a.sw - b.sw) * a.r <= 4 * tol
  );
}

/** Collapses overlapping duplicate edges (same ends, same curve) into one; first source wins. */
function collapseEdges(edges, tol) {
  const buckets = new Map();
  const out = [];
  for (const e of edges) {
    const key = e.kind === 'line' ? `L${Math.min(e.u, e.v)}_${Math.max(e.u, e.v)}` : `A${e.u}_${e.v}`;
    const list = buckets.get(key);
    if (list) {
      if (list.some((o) => sameEdge(o, e, tol))) continue;
      list.push(e);
    } else {
      buckets.set(key, [e]);
    }
    out.push(e);
  }
  return out;
}

/** Iteratively removes edges that hang from a degree-1 vertex (dangling spurs). */
function pruneDangling(edges, nV) {
  const alive = new Uint8Array(edges.length).fill(1);
  const deg = new Int32Array(nV);
  const inc = Array.from({ length: nV }, () => []);
  edges.forEach((e, i) => {
    deg[e.u]++;
    deg[e.v]++;
    inc[e.u].push(i);
    inc[e.v].push(i);
  });
  const stack = [];
  for (let v = 0; v < nV; v++) if (deg[v] === 1) stack.push(v);
  while (stack.length) {
    const v = stack.pop();
    if (deg[v] !== 1) continue;
    for (const i of inc[v]) {
      if (!alive[i]) continue;
      alive[i] = 0;
      const w = edges[i].u === v ? edges[i].v : edges[i].u;
      deg[v]--;
      deg[w]--;
      if (deg[w] === 1) stack.push(w);
      break;
    }
  }
  return edges.filter((_, i) => alive[i]);
}

// ---------------------------------------------------------------------------------
// 3. half-edges, angular ordering, face walking
// ---------------------------------------------------------------------------------

/**
 * Half-edge table: entry 2k is edge k walked u -> v (`fwd`), entry 2k+1 is v -> u. Each
 * carries the tangent direction `ang` in [0,2PI) it leaves its start vertex with and the
 * signed curvature `kappa` (+1/r when turning left) used to order tangent neighbours.
 */
function buildHalfEdges(edges, vt) {
  const H = [];
  edges.forEach((e, k) => {
    const pu = vt.pts[e.u];
    const pv = vt.pts[e.v];
    if (e.kind === 'line') {
      H.push(
        { from: e.u, to: e.v, edge: k, fwd: true, ang: normAngle(Math.atan2(pv[1] - pu[1], pv[0] - pu[0])), kappa: 0 },
        { from: e.v, to: e.u, edge: k, fwd: false, ang: normAngle(Math.atan2(pu[1] - pv[1], pu[0] - pv[0])), kappa: 0 },
      );
    } else {
      H.push(
        { from: e.u, to: e.v, edge: k, fwd: true, ang: normAngle(e.th0 + Math.PI / 2), kappa: 1 / e.r },
        { from: e.v, to: e.u, edge: k, fwd: false, ang: normAngle(e.th0 + e.sw - Math.PI / 2), kappa: -1 / e.r },
      );
    }
  });
  return H;
}

/**
 * Outgoing half-edges per vertex in counter-clockwise order. The cyclic order is cut at its
 * largest angular gap (so near-equal angles never straddle the cut) and half-edges whose
 * tangents agree within 1e-9 rad are ordered by signed curvature, most clockwise first.
 */
function sortOutgoing(H, nV) {
  const out = Array.from({ length: nV }, () => []);
  H.forEach((h, i) => out[h.from].push(i));
  for (let v = 0; v < nV; v++) {
    const list = out[v];
    const n = list.length;
    if (n < 2) continue;
    list.sort((i, j) => H[i].ang - H[j].ang);
    let cut = 0;
    let widest = -1;
    for (let k = 0; k < n; k++) {
      const gap = k === n - 1 ? H[list[0]].ang + TAU - H[list[k]].ang : H[list[k + 1]].ang - H[list[k]].ang;
      if (gap > widest) {
        widest = gap;
        cut = (k + 1) % n;
      }
    }
    const rot = list.slice(cut).concat(list.slice(0, cut));
    const base = H[rot[0]].ang;
    const rel = (i) => (((H[i].ang - base) % TAU) + TAU) % TAU;
    const sorted = [];
    for (let a = 0; a < n; ) {
      const r0 = rel(rot[a]);
      let b = a + 1;
      while (b < n && rel(rot[b]) - r0 < 1e-9) b++;
      sorted.push(...rot.slice(a, b).sort((i, j) => H[i].kappa - H[j].kappa));
      a = b;
    }
    out[v] = sorted;
  }
  return out;
}

/**
 * Walks every half-edge cycle: next = the outgoing half-edge immediately clockwise of the
 * reversed incoming one. Bounded faces come out counter-clockwise (positive area), the
 * outer boundary of each connected component clockwise.
 */
function traceFaces(H, out) {
  const pos = new Int32Array(H.length);
  for (const list of out) list.forEach((hi, k) => (pos[hi] = k));
  const seen = new Uint8Array(H.length);
  const cycles = [];
  for (let s = 0; s < H.length; s++) {
    if (seen[s]) continue;
    const cyc = [];
    let h = s;
    do {
      seen[h] = 1;
      cyc.push(h);
      const list = out[H[h].to];
      h = list[(pos[h ^ 1] - 1 + list.length) % list.length];
    } while (h !== s && !seen[h]);
    cycles.push(cyc);
  }
  return cycles;
}

/**
 * Splits a closed half-edge walk at repeated vertices into simple loops (pinch points,
 * bridges). Zero-width slits (an edge walked out and straight back) are dropped.
 */
function splitWalk(cyc, H) {
  const loops = [];
  const stack = [];
  const at = new Map([[H[cyc[0]].from, 0]]);
  for (const h of cyc) {
    stack.push(h);
    const w = H[h].to;
    if (!at.has(w)) {
      at.set(w, stack.length);
      continue;
    }
    const sub = stack.splice(at.get(w));
    for (const e of sub) if (H[e].to !== w) at.delete(H[e].to);
    if (sub.length === 2 && (sub[0] ^ 1) === sub[1]) continue;
    loops.push(sub);
  }
  if (stack.length) loops.push(stack);
  return loops;
}

// ---------------------------------------------------------------------------------
// 4. loops, keys, sample points
// ---------------------------------------------------------------------------------

/** Perimeter of a loop (arc length for arcs). */
function loopPerimeter(loop) {
  let sum = 0;
  for (const s of loop) {
    sum += s.type === 'line' ? Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) : s.r * Math.abs(segSweep(s));
  }
  return sum;
}

/**
 * Directed segments of a half-edge loop, plus one key token per segment (source id and
 * the walking direction along that source curve).
 */
function loopFromHalfEdges(hs, H, edges, vt) {
  const segs = [];
  const tokens = [];
  for (const id of hs) {
    const h = H[id];
    const e = edges[h.edge];
    tokens.push(`${e.src}${h.fwd ? '+' : '-'}`);
    if (e.kind === 'line') {
      const seg = { type: 'line', a: [vt.pts[h.from][0], vt.pts[h.from][1]], b: [vt.pts[h.to][0], vt.pts[h.to][1]], src: e.src };
      if (e.smooth) seg.smooth = true;
      segs.push(seg);
      continue;
    }
    const t0 = normAngle(e.th0);
    const t1 = normAngle(e.th0 + e.sw);
    const c = [e.c[0], e.c[1]];
    segs.push(
      h.fwd
        ? { type: 'arc', c, r: e.r, a0: t0, a1: t1, ccw: true, src: e.src }
        : { type: 'arc', c, r: e.r, a0: t1, a1: t0, ccw: false, src: e.src },
    );
  }
  return { segs, tokens };
}

/** Canonical text of a token ring: runs collapsed, lexicographically smallest rotation. */
function ringKey(tokens) {
  const t = [];
  for (const x of tokens) if (!t.length || t[t.length - 1] !== x) t.push(x);
  if (t.length > 1 && t[0] === t[t.length - 1]) t.pop();
  let best = null;
  for (let i = 0; i < t.length; i++) {
    const rot = t.slice(i).concat(t.slice(0, i)).join(',');
    if (best === null || rot < best) best = rot;
  }
  return best ?? '';
}

/** Sorted x positions where the horizontal line at height y crosses the segments (y in general position). */
function scanXs(segs, y) {
  const xs = [];
  for (const s of segs) {
    if (s.type === 'line') {
      if (s.a[1] < y !== s.b[1] < y) xs.push(s.a[0] + ((y - s.a[1]) * (s.b[0] - s.a[0])) / (s.b[1] - s.a[1]));
      continue;
    }
    const k = (y - s.c[1]) / s.r;
    if (k <= -1 || k >= 1) continue;
    const lo = s.ccw ? s.a0 : s.a1;
    const hi = s.ccw ? s.a1 : s.a0;
    const t1 = Math.asin(k);
    for (const t of [t1, Math.PI - t1]) if (arcContainsAngle(lo, hi, t)) xs.push(s.c[0] + s.r * Math.cos(t));
  }
  return xs.sort((a, b) => a - b);
}

/** Distance from p to the nearest of the segments. */
function boundaryDistance(segs, p) {
  let best = Infinity;
  for (const s of segs) {
    const d =
      s.type === 'line'
        ? closestPointOnSeg(s.a, s.b, p).d
        : closestPointOnArc(s.c, s.r, s.ccw ? s.a0 : s.a1, s.ccw ? s.a1 : s.a0, p).d;
    if (d < best) best = d;
  }
  return best;
}

/**
 * A point strictly inside outer and outside every hole. Scanlines are placed inside the
 * widest gaps between vertex / arc-extreme heights (so they never graze a vertex), the
 * widest inside interval of each is taken, and the candidate farthest from the boundary wins.
 */
function findSample(outer, holes, bb) {
  const segs = outer.concat(...holes);
  const ys = [bb.min[1], bb.max[1]];
  for (const s of segs) {
    if (s.type === 'line') {
      ys.push(s.a[1], s.b[1]);
      continue;
    }
    ys.push(segStart(s)[1], segEnd(s)[1]);
    const lo = s.ccw ? s.a0 : s.a1;
    const hi = s.ccw ? s.a1 : s.a0;
    if (arcContainsAngle(lo, hi, Math.PI / 2)) ys.push(s.c[1] + s.r);
    if (arcContainsAngle(lo, hi, (3 * Math.PI) / 2)) ys.push(s.c[1] - s.r);
  }
  ys.sort((a, b) => a - b);
  const noise = 1e-9 * (bb.max[1] - bb.min[1]);
  const gaps = [];
  for (let i = 0; i + 1 < ys.length; i++) if (ys[i + 1] - ys[i] > noise) gaps.push({ y0: ys[i], g: ys[i + 1] - ys[i] });
  gaps.sort((a, b) => b.g - a.g);
  const levels = [];
  for (const { y0, g } of gaps.slice(0, 6)) levels.push(y0 + g / 2, y0 + g / 6, y0 + (5 * g) / 6);
  const probe = { outer, holes, bbox: bb };
  let best = null;
  for (const y of levels) {
    const xs = scanXs(segs, y);
    if (xs.length < 2 || xs.length % 2) continue;
    let wi = 0;
    let w = -1;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] - xs[k] > w) {
        w = xs[k + 1] - xs[k];
        wi = k;
      }
    }
    const p = [(xs[wi] + xs[wi + 1]) / 2, y];
    if (!pointInRegion(probe, p)) continue;
    const clear = Math.min(w / 2, boundaryDistance(segs, p));
    if (!best || clear > best.clear) best = { p, clear };
  }
  if (best) return best.p;
  for (let i = 1; i < 12; i++) {
    for (let j = 1; j < 12; j++) {
      const p = [bb.min[0] + ((bb.max[0] - bb.min[0]) * i) / 12, bb.min[1] + ((bb.max[1] - bb.min[1]) * j) / 12];
      if (pointInRegion(probe, p)) return p;
    }
  }
  return [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
}

// ---------------------------------------------------------------------------------
// 5. findRegions
// ---------------------------------------------------------------------------------

/** Connected component id of every vertex (union-find over the surviving edges). */
function componentIds(edges, nV) {
  const parent = Int32Array.from({ length: nV }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (const e of edges) parent[find(e.u)] = find(e.v);
  return Int32Array.from({ length: nV }, (_, i) => find(i));
}

/**
 * All closed regions of a sketch, sorted by descending area. See the file header for the
 * input / output shapes. `opts.tol` (default 1e-6) is relative: it is multiplied by the
 * sketch bounding-box diagonal (at least 1) to get the absolute merge distance in inches.
 * Faces thinner than that tolerance (mean width 2*area/perimeter) are treated as numerical
 * slivers and dropped.
 */
export function findRegions(curves, opts) {
  if (!curves || !curves.length) return [];
  const tol = (opts?.tol ?? 1e-6) * Math.max(1, sketchDiagonal(curves));
  const prims = buildPrims(curves, tol);
  if (!prims.length) return [];
  const vt = new VertexTable(tol);
  cutPrims(prims, vt, tol);
  let edges = [];
  for (const P of prims) for (const e of edgesOfPrim(P, vt)) edges.push(e);
  edges = pruneDangling(collapseEdges(edges, tol), vt.pts.length);
  if (!edges.length) return [];

  const H = buildHalfEdges(edges, vt);
  const out = sortOutgoing(H, vt.pts.length);
  const compOf = componentIds(edges, vt.pts.length);

  const faces = [];
  const boundaries = [];
  for (const cyc of traceFaces(H, out)) {
    const comp = compOf[H[cyc[0]].from];
    const loops = splitWalk(cyc, H).map((hs) => {
      const l = loopFromHalfEdges(hs, H, edges, vt);
      l.area = loopArea(l.segs);
      l.perim = loopPerimeter(l.segs);
      l.comp = comp;
      return l;
    });
    const pos = loops.filter((l) => l.area > 0 && (2 * l.area) / l.perim > tol).sort((a, b) => b.area - a.area);
    const neg = loops.filter((l) => l.area < 0 && (-2 * l.area) / l.perim > tol);
    if (!pos.length) {
      boundaries.push(...neg);
      continue;
    }
    for (const l of pos) {
      l.holes = [];
      l.bb = loopBBox(l.segs);
      faces.push(l);
    }
    pos[0].holes.push(...neg);
  }

  // A component's outer boundary inside a bounded face of ANOTHER component is a hole of
  // the smallest such face.
  for (const b of boundaries) {
    const pt = segStart(b.segs[0]);
    let best = null;
    for (const f of faces) {
      if (f.comp === b.comp || (best && f.area >= best.area)) continue;
      if (pt[0] < f.bb.min[0] || pt[0] > f.bb.max[0] || pt[1] < f.bb.min[1] || pt[1] > f.bb.max[1]) continue;
      if (pointInLoop(f.segs, pt)) best = f;
    }
    if (best) best.holes.push(b);
  }

  const regions = [];
  for (const f of faces) {
    f.holes.sort((a, b) => a.area - b.area);
    const holes = f.holes.map((h) => h.segs);
    const area = f.area + f.holes.reduce((s, h) => s + h.area, 0);
    if (!(area > 0)) continue;
    const keys = f.holes.map((h) => ringKey(h.tokens)).sort();
    regions.push({
      outer: f.segs,
      holes,
      area,
      sample: findSample(f.segs, holes, f.bb),
      bbox: f.bb,
      key: [ringKey(f.tokens), ...keys].join('|'),
    });
  }
  regions.sort((a, b) => b.area - a.area || a.bbox.min[0] - b.bbox.min[0] || a.bbox.min[1] - b.bbox.min[1]);
  const seen = new Map();
  for (const r of regions) {
    const n = (seen.get(r.key) ?? 0) + 1;
    seen.set(r.key, n);
    if (n > 1) r.key = `${r.key}#${n}`;
  }
  return regions;
}

// ---------------------------------------------------------------------------------
// 6. triangulation: hole bridging + ear clipping
// ---------------------------------------------------------------------------------

/** Twice the signed area of triangle o-a-b (positive when o, a, b turn counter-clockwise). */
const cross3 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Signed area of a point ring (shoelace). */
function ringArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Ring without consecutive duplicate points (including a repeated closing point). */
function cleanRing(pts, eps) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
  return out;
}

/** True when the direction from poly[k] towards m lies inside the polygon's interior angle there. */
function locallyInside(poly, k, m) {
  const n = poly.length;
  const a = poly[(k + n - 1) % n];
  const r = poly[k];
  const c = poly[(k + 1) % n];
  if (cross3(a, r, c) >= 0) return cross3(r, c, m) >= 0 && cross3(r, a, m) <= 0;
  return !(cross3(r, a, m) >= 0 && cross3(r, c, m) <= 0);
}

/**
 * Index of the polygon vertex a hole may be bridged to from its right-most point m: cast a
 * ray in +x, take the nearest edge crossed (upward edges only: the region lies on their
 * left), then prefer the reflex vertex inside the triangle (m, hit, end point) with the
 * smallest angle to the ray (David Eberly's visibility rule).
 */
function findBridge(poly, m) {
  const n = poly.length;
  let hitX = Infinity;
  let edge = -1;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    if (!(a[1] < b[1]) || m[1] < a[1] || m[1] > b[1]) continue;
    const x = a[0] + ((m[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
    if (x >= m[0] - 1e-12 && x < hitX) {
      hitX = x;
      edge = i;
    }
  }
  if (edge < 0) {
    let bi = 0;
    for (let k = 1; k < n; k++) if (Math.hypot(poly[k][0] - m[0], poly[k][1] - m[1]) < Math.hypot(poly[bi][0] - m[0], poly[bi][1] - m[1])) bi = k;
    return bi;
  }
  const i0 = edge;
  const i1 = (edge + 1) % n;
  if (poly[i0][1] === m[1]) return i0;
  if (poly[i1][1] === m[1]) return i1;
  const hit = [hitX, m[1]];
  const pi = poly[i0][0] > poly[i1][0] ? i0 : i1;
  const p = poly[pi];
  const orient = cross3(m, hit, p) >= 0 ? 1 : -1;
  let best = pi;
  let bestTan = Infinity;
  for (let k = 0; k < n; k++) {
    if (k === pi) continue;
    const v = poly[k];
    if (v[0] < m[0] || (v[0] === p[0] && v[1] === p[1])) continue;
    const prev = poly[(k + n - 1) % n];
    const next = poly[(k + 1) % n];
    if (cross3(prev, v, next) >= 0) continue;
    if (orient * cross3(m, hit, v) < 0 || orient * cross3(hit, p, v) < 0 || orient * cross3(p, m, v) < 0) continue;
    const tan = Math.abs(v[1] - m[1]) / Math.max(1e-300, v[0] - m[0]);
    if (tan < bestTan && locallyInside(poly, k, m)) {
      bestTan = tan;
      best = k;
    }
  }
  return best;
}

/**
 * A vertex a hole shares with the polygon (a pinch / tangent contact), if any, as
 * `{ k, j }` = indices into poly and hole whose points coincide within eps and where the
 * hole's wedge fits inside the polygon's interior angle.
 */
function findTouch(poly, hole, eps) {
  const cell = 4 * eps;
  const grid = new Map();
  poly.forEach((p, k) => {
    const key = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
    const list = grid.get(key);
    if (list) list.push(k);
    else grid.set(key, [k]);
  });
  const m = hole.length;
  for (let j = 0; j < m; j++) {
    const q = hole[j];
    const cx = Math.floor(q[0] / cell);
    const cy = Math.floor(q[1] / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const k of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (Math.hypot(poly[k][0] - q[0], poly[k][1] - q[1]) > eps) continue;
          if (locallyInside(poly, k, hole[(j + 1) % m]) && locallyInside(poly, k, hole[(j + m - 1) % m])) return { k, j };
        }
      }
    }
  }
  return null;
}

/**
 * Ids of loops (0 = outer, i + 1 = hole i) that share a segment end point with another loop
 * (pinch / tangent contacts). Only end points are compared, so this is cheap.
 */
function touchingLoops(loops, eps) {
  const cell = 4 * eps;
  const grid = new Map();
  const hit = new Set();
  loops.forEach((loop, id) => {
    for (const s of loop) {
      const p = segStart(s);
      const cx = Math.floor(p[0] / cell);
      const cy = Math.floor(p[1] / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const [rid, q] of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
            if (rid !== id && Math.hypot(q[0] - p[0], q[1] - p[1]) <= eps) {
              hit.add(id);
              hit.add(rid);
            }
          }
        }
      }
      const k = `${cx},${cy}`;
      if (grid.has(k)) grid.get(k).push([id, p]);
      else grid.set(k, [[id, p]]);
    }
  });
  return hit;
}

/**
 * Merges CW hole rings (`{ pts, touches }`) into the CCW outer ring, right-most hole first.
 * A hole that touches the polygon at a shared vertex is spliced in there (zero length
 * bridge); any other hole gets a zero-width bridge to a visible vertex.
 */
function bridgeHoles(outer, holes, eps) {
  let poly = outer.slice();
  const order = holes
    .map(({ pts, touches }) => ({ h: pts, touches, mi: pts.reduce((bi, p, k) => (p[0] > pts[bi][0] ? k : bi), 0) }))
    .sort((a, b) => b.h[b.mi][0] - a.h[a.mi][0]);
  for (const { h, mi, touches } of order) {
    const touch = touches ? findTouch(poly, h, eps) : null;
    if (touch) {
      const ring = [];
      for (let t = 1; t <= h.length; t++) ring.push(h[(touch.j + t) % h.length]);
      poly = poly.slice(0, touch.k + 1).concat(ring, poly.slice(touch.k + 1));
      continue;
    }
    const bi = findBridge(poly, h[mi]);
    const ring = [];
    for (let k = 0; k <= h.length; k++) ring.push(h[(mi + k) % h.length]);
    ring.push(poly[bi]);
    poly = poly.slice(0, bi + 1).concat(ring, poly.slice(bi + 1));
  }
  return poly;
}

/**
 * Ear clipping of a counter-clockwise (weakly simple) ring; returns the flat triangle list.
 * Vertices are kept in a uniform grid, so testing whether an ear contains another vertex only
 * looks at the cells under the ear's bounding box.
 */
function earClip(P, scale) {
  const n = P.length;
  const eps = 1e-13 * scale * scale;
  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  const alive = new Uint8Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    prev[i] = (i + n - 1) % n;
    next[i] = (i + 1) % n;
  }
  const bb = bboxOfPoints(P);
  const x0 = bb.min[0];
  const y0 = bb.min[1];
  const w = Math.max(bb.max[0] - x0, 1e-300);
  const h = Math.max(bb.max[1] - y0, 1e-300);
  const cell = Math.max(Math.sqrt((w * h) / n), Math.max(w, h) / 1024);
  const gw = Math.floor(w / cell) + 1;
  const cells = new Array(gw * (Math.floor(h / cell) + 1));
  const cellOf = (p) => [Math.floor((p[0] - x0) / cell), Math.floor((p[1] - y0) / cell)];
  for (let i = 0; i < n; i++) {
    const [ix, iy] = cellOf(P[i]);
    (cells[ix + gw * iy] ??= []).push(i);
  }
  const same = (p, q) => p[0] === q[0] && p[1] === q[1];
  let remaining = n;
  let cur = 0;
  /** True when vertex k does not block the ear a-b-c (coincident vertices never block). */
  const free = (k, a, b, c) => {
    const p = P[k];
    if (same(p, P[a]) || same(p, P[b]) || same(p, P[c])) return true;
    return !(cross3(P[a], P[b], p) >= 0 && cross3(P[b], P[c], p) >= 0 && cross3(P[c], P[a], p) >= 0);
  };
  const clear = (a, b, c) => {
    const lo = cellOf([Math.min(P[a][0], P[b][0], P[c][0]), Math.min(P[a][1], P[b][1], P[c][1])]);
    const hi = cellOf([Math.max(P[a][0], P[b][0], P[c][0]), Math.max(P[a][1], P[b][1], P[c][1])]);
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) > remaining) {
      for (let k = next[c]; k !== a; k = next[k]) if (!free(k, a, b, c)) return false;
      return true;
    }
    for (let iy = lo[1]; iy <= hi[1]; iy++) {
      for (let ix = lo[0]; ix <= hi[0]; ix++) {
        for (const k of cells[ix + gw * iy] ?? []) {
          if (alive[k] && k !== a && k !== b && k !== c && !free(k, a, b, c)) return false;
        }
      }
    }
    return true;
  };
  const tris = [];
  const drop = (i) => {
    next[prev[i]] = next[i];
    prev[next[i]] = prev[i];
    alive[i] = 0;
    remaining--;
    cur = prev[i];
  };
  const emit = (a, b, c) => tris.push(P[a][0], P[a][1], P[b][0], P[b][1], P[c][0], P[c][1]);
  while (remaining > 3) {
    let ear = -1;
    let flat = -1;
    let i = cur;
    for (let t = 0; t < remaining; t++, i = next[i]) {
      const cr = cross3(P[prev[i]], P[i], P[next[i]]);
      if (Math.abs(cr) <= eps) {
        flat = i;
        break;
      }
      if (cr > 0 && clear(prev[i], i, next[i])) {
        ear = i;
        break;
      }
    }
    if (flat >= 0) {
      drop(flat);
      continue;
    }
    if (ear < 0) {
      let top = -Infinity;
      i = cur;
      for (let t = 0; t < remaining; t++, i = next[i]) {
        const cr = cross3(P[prev[i]], P[i], P[next[i]]);
        if (cr > top) {
          top = cr;
          ear = i;
        }
      }
    }
    emit(prev[ear], ear, next[ear]);
    drop(ear);
  }
  if (remaining === 3 && Math.abs(cross3(P[cur], P[next[cur]], P[prev[cur]])) > eps) emit(prev[cur], cur, next[cur]);
  return tris;
}

/**
 * Points of one arc segment for triangulation: the start point plus interior points (at least
 * one) that sit on a circle of radius k*r (k slightly above 1). k is solved so that the chain
 * of n chords (end points stay exactly on the arc) encloses exactly the sector area
 * r*r*sweep/2 about the centre, which makes the triangulated area equal the exact area
 * instead of falling short.
 */
function triangulationArcPoints(s, maxSegAngle) {
  const d = segSweep(s);
  const n = Math.max(2, Math.ceil(Math.abs(d) / maxSegAngle - 1e-9));
  const pts = [pointOnArc(s.c, s.r, s.a0)];
  const delta = Math.abs(d) / n;
  const k = n === 2 ? delta / Math.sin(delta) : (-1 + Math.sqrt(1 + ((n - 2) * delta * n) / Math.sin(delta))) / (n - 2);
  for (let i = 1; i < n; i++) pts.push(pointOnArc(s.c, s.r * k, s.a0 + (d * i) / n));
  return pts;
}

/**
 * Triangulates a region (holes included) as a flat `[x,y, x,y, x,y, ...]` list, three points
 * per triangle, counter-clockwise. Arcs are subdivided to at most `maxSegAngle` radians per
 * chord (default 1 degree) with the chord points nudged outwards (by about r*angle^2/12) so
 * that the triangles cover the region's exact area, to rounding error for any radius.
 */
export function regionTriangles(region, maxSegAngle = Math.PI / 180) {
  const bb = region.bbox ?? loopBBox(region.outer);
  const scale = Math.max(1e-9, Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]));
  const eps = 1e-12 * scale;
  const ring = (loop, ccw) => {
    const raw = [];
    for (const s of loop) {
      if (s.type === 'line') raw.push([s.a[0], s.a[1]]);
      else raw.push(...triangulationArcPoints(s, maxSegAngle));
    }
    const pts = cleanRing(raw, eps);
    return ringArea(pts) >= 0 === ccw ? pts : pts.reverse();
  };
  const outer = ring(region.outer, true);
  if (outer.length < 3) return [];
  const touching = touchingLoops([region.outer, ...region.holes], 1e-9 * scale);
  const holes = [];
  region.holes.forEach((h, i) => {
    const pts = ring(h, false);
    if (pts.length >= 3) holes.push({ pts, touches: touching.has(i + 1) });
  });
  return earClip(bridgeHoles(outer, holes, 1e-9 * scale), scale);
}
