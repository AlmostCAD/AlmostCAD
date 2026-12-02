// CUT workspace (0.116.0): the flat geometry of a part to be cut, pure (no DOM, no three.js, Node-tested).
//
//   loop  = { pts: [[x, y], ...], b: [bulge, ...] } a closed outline: segment i runs from pts[i] to pts[i + 1] (the last
//           back to the first) and is straight when b[i] is 0 (or b is left out), else an arc with
//           bulge = tan(included angle / 4) (> 0 counter-clockwise), the way a DXF polyline keeps its arcs;
//         | { circle: [cx, cy, r] } a full circle (cut as one block with no end point).
//           A plain array of points is read as a loop of straight segments.
//   part  = { outer: loop, holes: [loop] }   inches
//   pose  = { x, y, a }   the part turned a degrees counter-clockwise about its own origin, then moved by (x, y)
//
// Everything that nests or checks clearance works on polygons drawn from the loops within a chord tolerance (TOL);
// the clearance rules add twice the sag a chord can cut off an arc, so a check that passes on the polygons passes on
// the true arcs too.
import { findRegions, pointInLoop as regionPointInLoop } from '../sketch/profiles.js';

export const TAU = Math.PI * 2;
/** How far a chord drawn for an arc may stand off the arc (inches). */
export const TOL = 0.002;

export const isCircle = (lp) => !!lp && !Array.isArray(lp) && Array.isArray(lp.circle);

/** Any loop shape (points, {pts, b}, {circle}) as { pts, b } or { circle }. */
export function asLoop(lp) {
  if (!lp) return { pts: [], b: [] };
  if (isCircle(lp)) return { circle: [...lp.circle] };
  const pts = Array.isArray(lp) ? lp : lp.pts || [];
  const b = !Array.isArray(lp) && Array.isArray(lp.b) ? lp.b : [];
  return { pts: pts.map((p) => [p[0], p[1]]), b: pts.map((_, i) => (Number.isFinite(b[i]) ? b[i] : 0)) };
}

/** The arc a bulged segment p -> q is: { c, r, a0, sweep } (sweep signed, > 0 counter-clockwise), or null when straight. */
export function bulgeArc(p, q, b) {
  if (!b) return null;
  const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy);
  if (!(L > 1e-12)) return null;
  const sweep = 4 * Math.atan(b);
  const r = L / (2 * Math.abs(Math.sin(sweep / 2)));
  // the centre sits on the chord's perpendicular, to the left of p -> q for a counter-clockwise arc under a half turn
  const h = Math.sqrt(Math.max(0, r * r - (L / 2) ** 2)) * (Math.abs(sweep) > Math.PI ? -1 : 1) * Math.sign(sweep);
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
  const c = [mx - (dy / L) * h, my + (dx / L) * h];
  return { c, r, a0: Math.atan2(p[1] - c[1], p[0] - c[0]), sweep };
}

/** Pieces an arc of radius r and sweep s is drawn in so no chord stands off it by more than tol. */
function arcSteps(r, s, tol) {
  if (!(r > tol)) return Math.max(1, Math.ceil(Math.abs(s) / (Math.PI / 2)));
  const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / r)));
  return Math.max(1, Math.ceil(Math.abs(s) / Math.max(step, 1e-3)));
}

/** A loop as a polygon (a ring with no repeated last point), arcs drawn within tol. */
export function loopPoly(lp, tol = TOL) {
  const L = asLoop(lp);
  if (L.circle) {
    const [cx, cy, r] = L.circle;
    const n = Math.max(8, arcSteps(r, TAU, tol));
    return Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * TAU), cy + r * Math.sin((i / n) * TAU)]);
  }
  const out = [];
  const n = L.pts.length;
  for (let i = 0; i < n; i++) {
    const p = L.pts[i], q = L.pts[(i + 1) % n];
    out.push(p);
    const arc = bulgeArc(p, q, L.b[i]);
    if (!arc) continue;
    const k = arcSteps(arc.r, arc.sweep, tol);
    for (let j = 1; j < k; j++) {
      const t = arc.a0 + (arc.sweep * j) / k;
      out.push([arc.c[0] + arc.r * Math.cos(t), arc.c[1] + arc.r * Math.sin(t)]);
    }
  }
  return out;
}

/** Signed area of a polygon (counter-clockwise > 0). */
export function polyArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

/** Signed area of a loop, exact for its arcs (counter-clockwise > 0). */
export function loopArea(lp) {
  const L = asLoop(lp);
  if (L.circle) return Math.PI * L.circle[2] ** 2;
  let a = polyArea(L.pts);
  for (let i = 0, n = L.pts.length; i < n; i++) {
    const arc = bulgeArc(L.pts[i], L.pts[(i + 1) % n], L.b[i]);
    if (!arc) continue;
    // the circular segment between the chord and the arc, on the arc's side
    a += (arc.r * arc.r / 2) * (arc.sweep - Math.sin(arc.sweep));
  }
  return a;
}

/** A loop's box, its arcs' extremes included: { x0, y0, x1, y1 }. */
export function loopBox(lp) {
  const L = asLoop(lp);
  if (L.circle) { const [cx, cy, r] = L.circle; return { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r }; }
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const take = (x, y) => { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; };
  for (let i = 0, n = L.pts.length; i < n; i++) {
    const p = L.pts[i];
    take(p[0], p[1]);
    const arc = bulgeArc(p, L.pts[(i + 1) % n], L.b[i]);
    if (!arc) continue;
    // the quarter points the arc passes
    for (let k = -8; k <= 8; k++) {
      const t = (k * Math.PI) / 2;
      const rel = arc.sweep > 0 ? t - arc.a0 : arc.a0 - t;
      const s = Math.abs(arc.sweep);
      const u = ((rel % TAU) + TAU) % TAU;
      if (u > 1e-12 && u < s - 1e-12) take(arc.c[0] + arc.r * Math.cos(t), arc.c[1] + arc.r * Math.sin(t));
    }
  }
  return b;
}

const unionBox = (a, q) => ({ x0: Math.min(a.x0, q.x0), y0: Math.min(a.y0, q.y0), x1: Math.max(a.x1, q.x1), y1: Math.max(a.y1, q.y1) });
/** A part's box (its outline's). */
export function partBox(part) { return loopBox(part.outer); }
/** The box of several boxes. */
export function boxOf(boxes) { return boxes.reduce(unionBox, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }); }

/** A loop turned a degrees counter-clockwise about the origin, then moved by (x, y). Bulges keep (a turn keeps sense). */
export function xformLoop(lp, { x = 0, y = 0, a = 0 } = {}) {
  const L = asLoop(lp);
  const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const f = (p) => [p[0] * c - p[1] * s + x, p[0] * s + p[1] * c + y];
  if (L.circle) return { circle: [...f(L.circle), L.circle[2]] };
  return { pts: L.pts.map(f), b: L.b.slice() };
}

/** A part placed by a pose. */
export function placePart(part, pose) {
  return { ...part, outer: xformLoop(part.outer, pose), holes: (part.holes || []).map((h) => xformLoop(h, pose)) };
}

/** The same loop walked the other way. */
export function reverseLoop(lp) {
  const L = asLoop(lp);
  if (L.circle) return L;
  const n = L.pts.length;
  const pts = [], b = [];
  for (let i = 0; i < n; i++) {
    pts.push(L.pts[(n - i) % n]);
    // the segment that now runs pts[i] -> pts[i + 1] was segment (n - i - 1) walked backwards
    b.push(-L.b[(n - i - 1 + n) % n] || 0);
  }
  return { pts, b };
}

/** The loop counter-clockwise (ccw true) or clockwise. A circle has no sense of its own (the post gives it one). */
export function orientLoop(lp, ccw) {
  const L = asLoop(lp);
  if (L.circle) return L;
  return (loopArea(L) > 0) === ccw ? L : reverseLoop(L);
}

/** A part's metal area: its outline less its holes. */
export function partArea(part) {
  return Math.abs(loopArea(part.outer)) - (part.holes || []).reduce((t, h) => t + Math.abs(loopArea(h)), 0);
}

/** The part moved so its box starts at (0, 0), outline counter-clockwise, holes clockwise. */
export function normalizePart(part) {
  const b = partBox(part);
  const move = { x: -b.x0, y: -b.y0, a: 0 };
  return {
    ...part,
    outer: orientLoop(xformLoop(part.outer, move), true),
    holes: (part.holes || []).map((h) => orientLoop(xformLoop(h, move), false)),
  };
}

// ------------------------------------------------------------------ polygons: inside, distance

/** Is p inside the polygon (even-odd)? */
export function pointInPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Squared distance from p to the segment a-b. */
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + t * dx - px, ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/** Distance between the segments a-b and c-d (0 when they cross). */
export function segSegDist(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = o(ax, ay, bx, by, cx, cy), d2 = o(ax, ay, bx, by, dx, dy), d3 = o(cx, cy, dx, dy, ax, ay), d4 = o(cx, cy, dx, dy, bx, by);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.sqrt(Math.min(segDist2(ax, ay, cx, cy, dx, dy), segDist2(bx, by, cx, cy, dx, dy), segDist2(cx, cy, ax, ay, bx, by), segDist2(dx, dy, ax, ay, bx, by)));
}

/** Distance from p to a polygon's boundary. */
export function pointPolyDist(p, pts) {
  let d = Infinity;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const q = segDist2(p[0], p[1], a[0], a[1], b[0], b[1]);
    if (q < d) d = q;
  }
  return Math.sqrt(d);
}

/**
 * A part ready for clearance checks: its polygons, their boxes and flat segment arrays (x0 y0 x1 y1 ...). Built
 * once for a placed part (`shapeOf(placePart(part, pose))`).
 */
export function shapeOf(part, tol = TOL) {
  const loops = [part.outer, ...(part.holes || [])].map(asLoop);
  // straight edges only: the polygons are the outlines, no allowance needed
  const curved = loops.some((L) => L.circle || L.b.some((v) => v));
  const t = curved ? tol : 0;
  const outer = loopPoly(loops[0], tol);
  const holes = loops.slice(1).map((h) => loopPoly(h, tol));
  const segs = (rings) => {
    const n = rings.reduce((s, r) => s + r.length, 0), out = new Float64Array(n * 4);
    let k = 0;
    for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; out[k++] = a[0]; out[k++] = a[1]; out[k++] = b[0]; out[k++] = b[1]; }
    return out;
  };
  // the box of the true outline (arcs' extremes included)
  return { outer, holes, box: loopBox(loops[0]), segs: segs([outer, ...holes]), tol: t };
}

/** Is p on the metal of a shape (inside its outline, not in a hole)? */
export function onMetal(p, sh) {
  if (!pointInPoly(p, sh.outer)) return false;
  return !sh.holes.some((h) => pointInPoly(p, h));
}

/** Is p inside a shape's outline (holes counted as metal)? */
export const insideOutline = (p, sh) => pointInPoly(p, sh.outer);

/** A shape's segments bucketed on a grid of cell size c (built once per shape and size). */
function segGrid(B, c) {
  if (B._grid && B._grid.c === c) return B._grid;
  const b = B.segs, x0 = B.box.x0 - c, y0 = B.box.y0 - c;
  const nx = Math.max(1, Math.ceil((B.box.x1 - x0 + c) / c)), ny = Math.max(1, Math.ceil((B.box.y1 - y0 + c) / c));
  const cells = new Map();
  for (let j = 0; j < b.length; j += 4) {
    const i0 = Math.max(0, Math.floor((Math.min(b[j], b[j + 2]) - x0) / c)), i1 = Math.min(nx - 1, Math.floor((Math.max(b[j], b[j + 2]) - x0) / c));
    const k0 = Math.max(0, Math.floor((Math.min(b[j + 1], b[j + 3]) - y0) / c)), k1 = Math.min(ny - 1, Math.floor((Math.max(b[j + 1], b[j + 3]) - y0) / c));
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      const key = i * ny + k;
      const l = cells.get(key);
      if (l) l.push(j); else cells.set(key, [j]);
    }
  }
  B._grid = { c, x0, y0, nx, ny, cells };
  return B._grid;
}

/**
 * The least distance between two shapes' outlines and holes. With a limit, only distances under it are looked for
 * (Infinity when none is: the shapes stand at least that far apart); it stops early once under `stop`.
 */
export function shapeDist(A, B, stop = 0, limit = Infinity) {
  const a = A.segs, b = B.segs;
  let best = limit;
  if (Number.isFinite(limit)) {
    const c = Math.max(limit, 0.25);
    const G = segGrid(B, c);
    const seen = new Uint8Array(b.length >> 2);
    for (let i = 0; i < a.length; i += 4) {
      const ax0 = Math.min(a[i], a[i + 2]) - limit, ax1 = Math.max(a[i], a[i + 2]) + limit, ay0 = Math.min(a[i + 1], a[i + 3]) - limit, ay1 = Math.max(a[i + 1], a[i + 3]) + limit;
      if (ax1 < B.box.x0 || ax0 > B.box.x1 || ay1 < B.box.y0 || ay0 > B.box.y1) continue;
      const i0 = Math.max(0, Math.floor((ax0 - G.x0) / c)), i1 = Math.min(G.nx - 1, Math.floor((ax1 - G.x0) / c));
      const k0 = Math.max(0, Math.floor((ay0 - G.y0) / c)), k1 = Math.min(G.ny - 1, Math.floor((ay1 - G.y0) / c));
      seen.fill(0);
      for (let gi = i0; gi <= i1; gi++) for (let gk = k0; gk <= k1; gk++) {
        const l = G.cells.get(gi * G.ny + gk);
        if (!l) continue;
        for (const j of l) {
          if (seen[j >> 2]) continue;
          seen[j >> 2] = 1;
          const d = segSegDist(a[i], a[i + 1], a[i + 2], a[i + 3], b[j], b[j + 1], b[j + 2], b[j + 3]);
          if (d < best) { best = d; if (best <= stop) return best; }
        }
      }
    }
    return best < limit ? best : Infinity;
  }
  const bx0 = B.box.x0, by0 = B.box.y0, bx1 = B.box.x1, by1 = B.box.y1;
  for (let i = 0; i < a.length; i += 4) {
    const ax0 = Math.min(a[i], a[i + 2]), ax1 = Math.max(a[i], a[i + 2]), ay0 = Math.min(a[i + 1], a[i + 3]), ay1 = Math.max(a[i + 1], a[i + 3]);
    // a segment farther than the best found from B's whole box cannot do better
    const gx = Math.max(0, bx0 - ax1, ax0 - bx1), gy = Math.max(0, by0 - ay1, ay0 - by1);
    if (Math.hypot(gx, gy) >= best) continue;
    for (let j = 0; j < b.length; j += 4) {
      const cx0 = Math.min(b[j], b[j + 2]), cx1 = Math.max(b[j], b[j + 2]), cy0 = Math.min(b[j + 1], b[j + 3]), cy1 = Math.max(b[j + 1], b[j + 3]);
      const hx = Math.max(0, cx0 - ax1, ax0 - cx1), hy = Math.max(0, cy0 - ay1, ay0 - cy1);
      if (hx >= best || hy >= best) continue;
      const d = segSegDist(a[i], a[i + 1], a[i + 2], a[i + 3], b[j], b[j + 1], b[j + 2], b[j + 3]);
      if (d < best) { best = d; if (best <= stop) return best; }
    }
  }
  return best;
}

/**
 * How two placed shapes stand: 'overlap' (metal on metal, one inside the other's metal), 'close' (nearer than gap)
 * or null (clear by gap or more). inHoles: a part inside another's hole is allowed (else it is an overlap).
 */
export function clash(A, B, gap, { inHoles = true } = {}) {
  const need = gap + 2 * Math.max(A.tol, B.tol) - 1e-9;
  if (A.box.x0 > B.box.x1 + need || B.box.x0 > A.box.x1 + need || A.box.y0 > B.box.y1 + need || B.box.y0 > A.box.y1 + need) return null;
  const d = shapeDist(A, B, 1e-9, need);
  if (d < need) return d <= 1e-9 ? 'overlap' : 'close';
  // no outlines near: apart, or one wholly inside the other (on its metal = overlap; in its hole = allowed)
  const a0 = A.base ? [A.base.outer[0][0] + A.dx, A.base.outer[0][1] + A.dy] : A.outer[0];
  const b0 = B.base ? [B.base.outer[0][0] + B.dx, B.base.outer[0][1] + B.dy] : B.outer[0];
  if (insideOutline(a0, B)) return !inHoles || onMetal(a0, B) ? 'overlap' : null;
  if (insideOutline(b0, A)) return !inHoles || onMetal(b0, A) ? 'overlap' : null;
  return null;
}

// ------------------------------------------------------------------ from the design's and files' curves

/** A kernel flat-pattern or sketch-region loop (directed line / arc / polyline segments) as a loop. */
export function loopFromSegs(segs) {
  if (!segs?.length) return { pts: [], b: [] };
  // a full circle: one arc all the way round, or two arcs of one circle
  const arcs = segs.filter((s) => s.type === 'arc');
  if (arcs.length === segs.length && arcs.length <= 2) {
    const a = arcs[0];
    const same = arcs.every((s) => Math.hypot(s.c[0] - a.c[0], s.c[1] - a.c[1]) < 1e-7 && Math.abs(s.r - a.r) < 1e-7);
    const total = arcs.reduce((t, s) => t + Math.abs(segSweep(s)), 0);
    if (same && Math.abs(total - TAU) < 1e-6) return { circle: [a.c[0], a.c[1], a.r] };
  }
  const pts = [], b = [];
  const push = (p, bulge) => {
    const q = pts[pts.length - 1];
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9) { b[b.length - 1] = bulge || b[b.length - 1]; return; }
    pts.push([p[0], p[1]]); b.push(bulge);
  };
  for (const s of segs) {
    if (s.type === 'line') push(s.a, 0);
    else if (s.type === 'arc') {
      const sw = segSweep(s);
      // an arc of more than a half turn is kept as two (a bulge can carry any sweep, the post splits nothing)
      const p0 = [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)];
      if (Math.abs(sw) > Math.PI) {
        const mid = s.a0 + sw / 2;
        push(p0, Math.tan(sw / 8));
        push([s.c[0] + s.r * Math.cos(mid), s.c[1] + s.r * Math.sin(mid)], Math.tan(sw / 8));
      } else push(p0, Math.tan(sw / 4));
    } else if (s.type === 'polyline') for (const p of s.pts) push(p, 0);
  }
  // no repeated first point
  while (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9) { pts.pop(); b.pop(); }
  return { pts, b };
}

/** Signed sweep of a directed arc segment (ccw !== false: counter-clockwise from a0 to a1). */
export function segSweep(s) {
  let d = s.a1 - s.a0;
  if (s.ccw !== false) { while (d <= 1e-12) d += TAU; while (d > TAU + 1e-12) d -= TAU; } else { while (d >= -1e-12) d -= TAU; while (d < -TAU - 1e-12) d += TAU; }
  return d;
}

/**
 * The parts a set of closed regions holds (src/sketch/profiles.js findRegions), by the even-odd rule a cutting table
 * reads a drawing with: a region inside an even number of other regions' outlines is metal (a plate, or a washer drawn
 * in the middle of a ring's hole), inside an odd number it is a hole (or the gap between a ring and what is cut from
 * its middle).
 */
export function regionsToParts(regions) {
  const out = [];
  for (const r of regions) {
    if (!(Math.abs(r.area ?? 0) > 1e-9)) continue;
    const depth = regions.reduce((t, q) => t + (q !== r && regionPointInLoop(q.outer, r.sample) ? 1 : 0), 0);
    if (depth % 2) continue;
    out.push({ outer: loopFromSegs(r.outer), holes: (r.holes || []).map(loopFromSegs) });
  }
  return out;
}

/**
 * DXF curves (src/io/dxf.js entitiesToCurves, exploded) as parts: the cut layers only (ETCH, TEXT and bend layers are
 * marks). { parts, open } (open: how many curves close no outline).
 */
export function curvesToParts(curves) {
  const cut = (curves || []).filter((c) => c.cut !== false);
  const prof = cut.map((c, i) => {
    const id = `c${i}`;
    if (c.type === 'line') return { id, type: 'line', a: c.a, b: c.b };
    if (c.type === 'arc') return { id, type: 'arc', c: c.c, r: c.r, a0: c.a0, a1: c.a1 };
    if (c.type === 'circle') return { id, type: 'circle', c: c.c, r: c.r };
    if (c.type === 'polyline') return { id, type: 'polyline', pts: c.pts, closed: !!c.closed };
    return null;
  }).filter(Boolean);
  if (!prof.length) return { parts: [], open: 0 };
  const regions = findRegions(prof);
  return { parts: regionsToParts(regions), open: 0 };
}

// ------------------------------------------------------------------ a fingerprint of the geometry

/** A short fingerprint of a part's geometry (numbers to 0.0001"): a part whose fingerprint changes is out of date. */
export function geomSig(part) {
  let h = 0x811c9dc5;
  const mix = (v) => {
    const s = String(Math.round(v * 10000));
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    h ^= 44; h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const lp of [part.outer, ...(part.holes || [])]) {
    const L = asLoop(lp);
    if (L.circle) L.circle.forEach(mix);
    else { L.pts.forEach((p) => { mix(p[0]); mix(p[1]); }); L.b.forEach((v) => mix(v * 100)); }
    mix(999999);
  }
  return h.toString(36);
}
