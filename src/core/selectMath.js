// Geometry for the selection tools (0.11): Select By Boundary's box / cylinder / sphere against a body's
// triangles, Seed And Boundary's walk over a body's faces, and Select By Size's slider scale. Pure: no three.js, no DOM.
// A boundary: {type: 'box', c: [x, y, z], size: [sx, sy, sz]} (lined up with the design's X / Y / Z),
// {type: 'cylinder', c, len, r} (its axis along X), {type: 'sphere', c, r}.

const EPS = 1e-7;
const ZERO = [0, 0, 0];

/** The boundary's own box: {min, max}. */
export function shapeBox(s) {
  const c = s.c;
  let h;
  if (s.type === 'box') h = [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2];
  else if (s.type === 'cylinder') h = [s.len / 2, s.r, s.r];
  else h = [s.r, s.r, s.r];
  return { min: [c[0] - h[0], c[1] - h[1], c[2] - h[2]], max: [c[0] + h[0], c[1] + h[1], c[2] + h[2]] };
}

/** Is point (x, y, z) inside the boundary (on it counts)? */
export function pointInShape(s, x, y, z, eps = EPS) {
  const c = s.c;
  if (s.type === 'box') {
    return Math.abs(x - c[0]) <= s.size[0] / 2 + eps && Math.abs(y - c[1]) <= s.size[1] / 2 + eps && Math.abs(z - c[2]) <= s.size[2] / 2 + eps;
  }
  if (s.type === 'cylinder') {
    if (Math.abs(x - c[0]) > s.len / 2 + eps) return false;
    return Math.hypot(y - c[1], z - c[2]) <= s.r + eps;
  }
  return Math.hypot(x - c[0], y - c[1], z - c[2]) <= s.r + eps;
}

/** Sutherland–Hodgman: the part of a polygon (3D points) where f(p) >= 0. */
function clip(poly, f) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const fa = f(a), fb = f(b);
    if (fa >= -EPS) out.push(a);
    if ((fa >= -EPS) !== (fb >= -EPS) && n > 1) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}
/** The polygon cut to lo <= p[k] <= hi. */
function slab(poly, k, lo, hi) {
  const p = clip(poly, (q) => q[k] - lo);
  return p.length ? clip(p, (q) => hi - q[k]) : p;
}

/** Distance from the 2D origin to segment ab (2D points). */
function segDist0(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  let t = L > 0 ? -(a[0] * dx + a[1] * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a[0] + dx * t, a[1] + dy * t);
}
/** Is the 2D origin within r of the convex polygon (2D points)? */
function polyNear0(P, r) {
  if (!P.length) return false;
  if (P.length === 1) return Math.hypot(P[0][0], P[0][1]) <= r + EPS;
  // inside: the origin on the same side of every edge (a polygon with no area has no inside)
  let area = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (Math.abs(area) > 1e-14) {
    let pos = false, neg = false;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const cr = a[0] * b[1] - a[1] * b[0];   // (b - a) x (0 - a), the origin against edge ab
      if (cr > 1e-14) pos = true; else if (cr < -1e-14) neg = true;
    }
    if (!(pos && neg)) return true;
  }
  for (let i = 0; i < P.length; i++) if (segDist0(P[i], P[(i + 1) % P.length]) <= r + EPS) return true;
  return false;
}

/** The point of triangle abc nearest p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(p, a, b, c) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const at = (o, u, t) => [o[0] + u[0] * t, o[1] + u[1] * t, o[2] + u[2] * t];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b);
  const d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c);
  const d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return at(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const den = 1 / (va + vb + vc);
  const v = vb * den, w = vc * den;
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

/** Does triangle abc have any part inside the boundary? */
export function triMeetsShape(s, a, b, c) {
  const k = s.c;
  if (s.type === 'sphere') {
    const q = closestOnTriangle(k, a, b, c);
    return Math.hypot(q[0] - k[0], q[1] - k[1], q[2] - k[2]) <= s.r + EPS;
  }
  if (s.type === 'box') {
    let P = [a, b, c];
    for (let ax = 0; ax < 3 && P.length; ax++) P = slab(P, ax, k[ax] - s.size[ax] / 2, k[ax] + s.size[ax] / 2);
    return P.length > 0;
  }
  // cylinder along X: the part between its ends, seen down the axis, within the radius
  const P = slab([a, b, c], 0, k[0] - s.len / 2, k[0] + s.len / 2);
  return polyNear0(P.map((p) => [p[1] - k[1], p[2] - k[2]]), s.r);
}

/** Is point p inside the closed triangle mesh (a ray counted across it)? */
export function pointInMesh(pos, idx, off, p) {
  // a slightly skew ray: one that runs along an edge or through a corner is unlikely
  const d = [0.8186, 0.4129, 0.3992];
  let n = 0;
  const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0];
  for (let t = 0; t < idx.length; t += 3) {
    for (let j = 0; j < 3; j++) {
      const v = idx[t + j] * 3, T = j === 0 ? A : j === 1 ? B : C;
      T[0] = pos[v] + off[0]; T[1] = pos[v + 1] + off[1]; T[2] = pos[v + 2] + off[2];
    }
    // Möller–Trumbore
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-14) continue;
    const f = 1 / det;
    const sv = [p[0] - A[0], p[1] - A[1], p[2] - A[2]];
    const u = f * (sv[0] * h[0] + sv[1] * h[1] + sv[2] * h[2]);
    if (u < 0 || u > 1) continue;
    const q = [sv[1] * e1[2] - sv[2] * e1[1], sv[2] * e1[0] - sv[0] * e1[2], sv[0] * e1[1] - sv[1] * e1[0]];
    const v = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]);
    if (v < 0 || u + v > 1) continue;
    if (f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) > 0) n++;
  }
  return n % 2 === 1;
}

/**
 * A body against the boundary: {all: all of it inside, any: some of it inside}. positions / indices: its display
 * mesh; off: where it is shown from where it sits ([dx, dy, dz]); box: its own box {min, max} (with off), optional.
 */
export function bodyAgainst(s, pos, idx, off = ZERO, box = null) {
  const sb = shapeBox(s);
  if (box && (box.max[0] < sb.min[0] - EPS || box.min[0] > sb.max[0] + EPS || box.max[1] < sb.min[1] - EPS
    || box.min[1] > sb.max[1] + EPS || box.max[2] < sb.min[2] - EPS || box.min[2] > sb.max[2] + EPS)) return { all: false, any: false };
  const n = pos.length / 3;
  if (!n) return { all: false, any: false };
  let all = true, any = false;
  for (let k = 0; k < n && (all || !any); k++) {
    if (pointInShape(s, pos[k * 3] + off[0], pos[k * 3 + 1] + off[1], pos[k * 3 + 2] + off[2])) any = true; else all = false;
  }
  if (any) return { all, any };
  // no corner inside: a face may still pass through it, or the body may hold the whole boundary
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  const put = (T, v) => { T[0] = pos[v * 3] + off[0]; T[1] = pos[v * 3 + 1] + off[1]; T[2] = pos[v * 3 + 2] + off[2]; };
  for (let t = 0; t < idx.length; t += 3) {
    put(a, idx[t]); put(b, idx[t + 1]); put(c, idx[t + 2]);
    if (triMeetsShape(s, a, b, c)) return { all: false, any: true };
  }
  if (pointInMesh(pos, idx, off, s.c)) return { all: false, any: true };
  return { all: false, any: false };
}

/**
 * Whether Select By Boundary picks a body: type 'inside' | 'outside'; intersected: a body partly in (or out) counts
 * too.
 */
export function boundaryPicks(type, intersected, r) {
  if (type === 'outside') return intersected ? !r.all : !r.any;
  return intersected ? r.any : r.all;
}

/**
 * Seed And Boundary: the faces reached from the seed face over shared edges, never across a boundary edge nor into a
 * boundary face. faceEdges[f] = the edges (indices) of face f.
 */
export function seedFill(faceEdges, seed, { faces = [], edges = [] } = {}) {
  if (!Number.isInteger(seed) || seed < 0 || seed >= faceEdges.length) return [];
  const bf = new Set(faces), be = new Set(edges);
  const byEdge = new Map();
  faceEdges.forEach((es, f) => { for (const e of es || []) { let l = byEdge.get(e); if (!l) byEdge.set(e, (l = [])); l.push(f); } });
  const seen = new Set([seed]);
  if (bf.has(seed)) return [seed];
  const todo = [seed];
  while (todo.length) {
    const f = todo.pop();
    for (const e of faceEdges[f] || []) {
      if (be.has(e)) continue;
      for (const g of byEdge.get(e) || []) {
        if (seen.has(g) || bf.has(g)) continue;
        seen.add(g);
        todo.push(g);
      }
    }
  }
  return [...seen].sort((x, y) => x - y);
}

const clamp01 = (t) => Math.max(0, Math.min(1, Number(t) || 0));
/** Select By Size's slider (0..1) to a size between lo and hi: evenly by ratio (small parts get room), else straight. */
export function sliderSize(t, lo, hi) {
  t = clamp01(t);
  if (!(hi > lo)) return lo;
  if (lo > 0) return lo * Math.pow(hi / lo, t);
  return lo + (hi - lo) * t;
}
/** A size to its slider place (0..1): sliderSize's inverse. */
export function sizeSlider(v, lo, hi) {
  if (!(hi > lo)) return 0;
  if (lo > 0) return v <= lo ? 0 : clamp01(Math.log(v / lo) / Math.log(hi / lo));
  return clamp01((v - lo) / (hi - lo));
}

/** The volume centre of a closed triangle mesh (with off), or null for a mesh with no volume. */
export function meshCentroid(pos, idx, off = ZERO) {
  let V = 0, cx = 0, cy = 0, cz = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = pos[a] + off[0], ay = pos[a + 1] + off[1], az = pos[a + 2] + off[2];
    const bx = pos[b] + off[0], by = pos[b + 1] + off[1], bz = pos[b + 2] + off[2];
    const qx = pos[c] + off[0], qy = pos[c + 1] + off[1], qz = pos[c + 2] + off[2];
    const v = (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
    V += v;
    cx += v * (ax + bx + qx) / 4; cy += v * (ay + by + qy) / 4; cz += v * (az + bz + qz) / 4;
  }
  if (Math.abs(V) < 1e-12) return null;
  return [cx / V, cy / V, cz / V];
}

/** Select By Name's test: not case-sensitive; "*" any letters, "?" one letter; without them, "the name holds it". */
export function nameMatcher(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return () => false;
  if (!t.includes('*') && !t.includes('?')) return (n) => String(n || '').toLowerCase().includes(t);
  const re = new RegExp(`^${t.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  return (n) => re.test(String(n || ''));
}

/**
 * A promise kept in `cache` under `key` while it is good: asked once (`ask()`), and forgotten if it fails, so the next
 * call asks again (0.112: a failed faceAdjacency stayed cached and every later pick of that body failed until the dialog
 * closed).
 */
export function cachedAsk(cache, key, ask) {
  if (cache.has(key)) return cache.get(key);
  const p = Promise.resolve().then(ask);
  cache.set(key, p);
  p.catch(() => { if (cache.get(key) === p) cache.delete(key); });
  return p;
}
