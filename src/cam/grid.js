// MANUFACTURE (CAM): the raster pieces the toolpaths are worked out on. Pure (no DOM, no three.js): a grid over the
// setup's stock seen down the tool axis (cells `res` inches, values at the cell centres), and on it
//   heightMap      the top of the model (or a fixture, or the stock) at each cell - what a 3-axis tool meets from above
//   distance field how far each free cell is from the material at a level (Euclidean transform, corrected to the exact
//                  distance from the material's edges near the levels that are cut, so wall passes land on the wall)
//   isoLines       marching squares: the lines a field crosses a level along (offset passes, waterlines, rings)
//   geodesic       the distance walked inside a region from seed cells (16 neighbours: adaptive rings, scallops)
//   simplify, fitArcs  polylines back to lines and true arcs within a tolerance (G02 / G03 in the program)
export const NONE = -1e9;

/** A grid covering [x0, x1] x [y0, y1] with cells `res` wide. */
export function makeGrid(x0, y0, x1, y1, res) {
  const nx = Math.max(2, Math.ceil((x1 - x0) / res)), ny = Math.max(2, Math.ceil((y1 - y0) / res));
  return { x0, y0, res, nx, ny, N: nx * ny };
}
export const cx = (g, i) => g.x0 + (i + 0.5) * g.res;
export const cy = (g, j) => g.y0 + (j + 0.5) * g.res;
export const cellOf = (g, x, y) => [Math.floor((x - g.x0) / g.res), Math.floor((y - g.y0) / g.res)];

/**
 * The highest z of the triangles over each cell centre (NONE where there are none). pos: [x, y, z, ...] in the grid's
 * frame, idx: triangle corners. into: an array to raise (several bodies), else a new one.
 */
export function heightMap(g, pos, idx, into = null) {
  const H = into || new Float32Array(g.N).fill(NONE);
  const { x0, y0, res, nx, ny } = g;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2], bx = pos[b], by = pos[b + 1], bz = pos[b + 2], qx = pos[c], qy = pos[c + 1], qz = pos[c + 2];
    const det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy);
    if (Math.abs(det) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - x0) / res - 0.5)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, qx) - x0) / res - 0.5));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, qy) - y0) / res - 0.5)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, qy) - y0) / res - 0.5));
    for (let j = j0; j <= j1; j++) {
      const py = y0 + (j + 0.5) * res;
      for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * res;
        const l1 = ((by - qy) * (px - qx) + (qx - bx) * (py - qy)) / det;
        const l2 = ((qy - ay) * (px - qx) + (ax - qx) * (py - qy)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
        const z = l1 * az + l2 * bz + l3 * qz;
        const k = j * nx + i;
        if (z > H[k]) H[k] = z;
      }
    }
  }
  return H;
}

// ------------------------------------------------------------------ Euclidean distance transform (Felzenszwalb)
function edt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; }
}
/** Distance (inches) from each cell centre to the nearest cell where `on(k)` holds (0 on those; Infinity when none). */
export function edt(g, on) {
  const { nx, ny } = g, INF = 1e20;
  const D = new Float64Array(g.N);
  for (let k = 0; k < g.N; k++) D[k] = on(k) ? 0 : INF;
  const n = Math.max(nx, ny);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) f[j] = D[j * nx + i];
    edt1(f, ny, d, v, z);
    for (let j = 0; j < ny; j++) D[j * nx + i] = d[j];
  }
  for (let j = 0; j < ny; j++) {
    const o = j * nx;
    for (let i = 0; i < nx; i++) f[i] = D[o + i];
    edt1(f, nx, d, v, z);
    for (let i = 0; i < nx; i++) D[o + i] = d[i];
  }
  const out = new Float32Array(g.N);
  for (let k = 0; k < g.N; k++) out[k] = D[k] >= INF / 2 ? Infinity : Math.sqrt(D[k]) * g.res;
  return out;
}

// ------------------------------------------------------------------ segments, bucketed for exact distances
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  let t = L > 0 ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return Math.sqrt(qx * qx + qy * qy);
};
export { segDist };
/** Segments [ax, ay, bx, by, ...] in buckets of B cells, for distance queries near them. */
export function bucketSegs(g, segs, B = 8) {
  const bw = g.res * B, bnx = Math.ceil(g.nx / B) + 1, bny = Math.ceil(g.ny / B) + 1;
  const lists = new Map();
  for (let s = 0; s < segs.length; s += 4) {
    const i0 = Math.max(0, Math.floor((Math.min(segs[s], segs[s + 2]) - g.x0) / bw)), i1 = Math.min(bnx - 1, Math.floor((Math.max(segs[s], segs[s + 2]) - g.x0) / bw));
    const j0 = Math.max(0, Math.floor((Math.min(segs[s + 1], segs[s + 3]) - g.y0) / bw)), j1 = Math.min(bny - 1, Math.floor((Math.max(segs[s + 1], segs[s + 3]) - g.y0) / bw));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * bnx + i; let l = lists.get(k); if (!l) lists.set(k, (l = [])); l.push(s); }
  }
  return { segs, bw, bnx, bny, lists };
}
/** The exact distance from (x, y) to the bucketed segments within `reach` (Infinity when none is that near). */
export function nearDist(bk, g, x, y, reach) {
  const { bw, bnx, bny, lists, segs } = bk;
  const i0 = Math.max(0, Math.floor((x - reach - g.x0) / bw)), i1 = Math.min(bnx - 1, Math.floor((x + reach - g.x0) / bw));
  const j0 = Math.max(0, Math.floor((y - reach - g.y0) / bw)), j1 = Math.min(bny - 1, Math.floor((y + reach - g.y0) / bw));
  let best = Infinity;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const l = lists.get(j * bnx + i);
    if (!l) continue;
    for (const s of l) { const d = segDist(x, y, segs[s], segs[s + 1], segs[s + 2], segs[s + 3]); if (d < best) best = d; }
  }
  return best;
}

/**
 * A signed distance field of a material mask: free cells (> 0) how far from the material, material cells (< 0) how far
 * from the free side. Free cells nearer than `band` to the material take the exact distance to the material's edges
 * (segs: [ax, ay, bx, by, ...], the outline the mask was made from). material(k) -> true where the material is.
 */
export function signedField(g, material, segs = null, band = 0) {
  const dOut = edt(g, material);
  const dIn = edt(g, (k) => !material(k));
  const F = new Float32Array(g.N);
  const h = g.res / 2;
  for (let k = 0; k < g.N; k++) F[k] = material(k) ? -Math.max(0, dIn[k] - h) : Math.max(1e-6, dOut[k] - h);
  if (segs && segs.length && band > 0) {
    const bk = bucketSegs(g, segs);
    const reach = band + 2 * g.res;
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i;
      if (!(F[k] > 0 && F[k] <= band + g.res)) continue;
      const d = nearDist(bk, g, cx(g, i), cy(g, j), reach);
      if (Number.isFinite(d)) F[k] = Math.max(1e-6, d);
    }
  }
  return F;
}

// ------------------------------------------------------------------ marching squares
/**
 * The lines where `F` crosses `level` (corners are the cell centres). mask(k) false: that cell counts as not there
 * (a line ends at it). -> [{ pts: [[x, y], ...], closed }]
 */
export function isoLines(g, F, level, mask = null) {
  const { nx, ny } = g;
  const ok = (k) => Number.isFinite(F[k]) && (!mask || mask(k));
  // the point where the edge between corner a and corner b crosses the level
  const pt = (ka, kb) => {
    const ia = ka % nx, ja = (ka - ia) / nx, ib = kb % nx, jb = (kb - ib) / nx;
    const fa = F[ka], fb = F[kb];
    const t = fa === fb ? 0.5 : Math.min(1, Math.max(0, (level - fa) / (fb - fa)));
    return [cx(g, ia + (ib - ia) * t), cy(g, ja + (jb - ja) * t)];
  };
  // segments keyed by edge ids: edge id = min(k) * 2 + (horizontal ? 0 : 1)
  const nextOf = new Map(), prevOf = new Map(), pos = new Map();
  const eid = (ka, kb) => (Math.min(ka, kb) * 2 + (Math.abs(ka - kb) === 1 ? 0 : 1));
  const add = (a0, a1, b0, b1) => {
    const ea = eid(a0, a1), eb = eid(b0, b1);
    if (!pos.has(ea)) pos.set(ea, pt(a0, a1));
    if (!pos.has(eb)) pos.set(eb, pt(b0, b1));
    nextOf.set(ea, eb); prevOf.set(eb, ea);
  };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const k0 = j * nx + i, k1 = k0 + 1, k2 = k0 + nx + 1, k3 = k0 + nx;     // counter-clockwise from the lower left
    if (!ok(k0) || !ok(k1) || !ok(k2) || !ok(k3)) continue;
    const c = (F[k0] > level ? 1 : 0) | (F[k1] > level ? 2 : 0) | (F[k2] > level ? 4 : 0) | (F[k3] > level ? 8 : 0);
    if (c === 0 || c === 15) continue;
    // each segment runs with the higher side on its right (the cells above the level are kept on the right)
    switch (c) {
      case 1: add(k3, k0, k0, k1); break;
      case 2: add(k0, k1, k1, k2); break;
      case 3: add(k3, k0, k1, k2); break;
      case 4: add(k1, k2, k2, k3); break;
      case 6: add(k0, k1, k2, k3); break;
      case 7: add(k3, k0, k2, k3); break;
      case 8: add(k2, k3, k3, k0); break;
      case 9: add(k2, k3, k0, k1); break;
      case 11: add(k2, k3, k1, k2); break;
      case 12: add(k1, k2, k3, k0); break;
      case 13: add(k1, k2, k0, k1); break;
      case 14: add(k0, k1, k3, k0); break;
      case 5: case 10: {
        const mid = (F[k0] + F[k1] + F[k2] + F[k3]) / 4 > level;
        if (c === 5) { if (mid) { add(k3, k0, k2, k3); add(k1, k2, k0, k1); } else { add(k3, k0, k0, k1); add(k1, k2, k2, k3); } }
        else if (mid) { add(k0, k1, k3, k0); add(k2, k3, k1, k2); } else { add(k0, k1, k1, k2); add(k2, k3, k3, k0); }
        break;
      }
      default: break;
    }
  }
  const out = [];
  const used = new Set();
  // open lines first (they start where nothing comes in), then the closed loops
  const starts = [...nextOf.keys()].filter((e) => !prevOf.has(e));
  const walk = (e0) => {
    const pts = [pos.get(e0)];
    used.add(e0);
    let e = nextOf.get(e0);
    while (e !== undefined && !used.has(e)) { pts.push(pos.get(e)); used.add(e); e = nextOf.get(e); }
    const closed = e === e0;
    return { pts: dedupe(pts), closed };
  };
  for (const e of starts) if (!used.has(e)) out.push(walk(e));
  for (const e of nextOf.keys()) if (!used.has(e)) out.push(walk(e));
  return out.filter((l) => l.pts.length >= 2);
}
function dedupe(pts) {
  const o = [];
  for (const p of pts) { const q = o[o.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7) o.push(p); }
  return o;
}

// ------------------------------------------------------------------ geodesic distance (Dijkstra, 16 neighbours)
export class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= val) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v; const top = k[0], lk = k.pop(), lv = v.pop();
    this.lastV = v.length ? v[0] : lv;
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && v[c + 1] < v[c]) c++; if (v[c] >= lv) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
/**
 * Distance walked from the seeds (cell -> starting distance) through cells where allowed(k), 16 neighbours (within
 * about 1% of the true distance). zOf(k): a surface height - the step's length is then measured on the surface.
 */
export function geodesic(g, allowed, seeds, zOf = null) {
  const { nx, ny } = g;
  const D = new Float32Array(g.N).fill(Infinity);
  const h = new Heap();
  for (const [k, d0] of seeds) if (allowed(k) && d0 < D[k]) { D[k] = d0; h.push(k, d0); }
  const len = NB.map(([a, b]) => Math.hypot(a, b) * g.res);
  while (h.size) {
    const k = h.pop();
    const dk = D[k];
    if (h.lastV > dk) continue;          // a stale entry: the cell was reached shorter since
    const i = k % nx, j = (k - i) / nx;
    for (let n = 0; n < 16; n++) {
      const ii = i + NB[n][0], jj = j + NB[n][1];
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const q = jj * nx + ii;
      if (!allowed(q)) continue;
      // a knight's step needs both cells it passes beside to be inside too
      if (n >= 8) {
        const a = NB[n][0], b = NB[n][1];
        const s1 = (j + (Math.abs(b) === 2 ? Math.sign(b) : 0)) * nx + i + (Math.abs(a) === 2 ? Math.sign(a) : 0);
        const s2 = (j + Math.sign(b)) * nx + i + Math.sign(a);
        if (!allowed(s1) || !allowed(s2)) continue;
      }
      let step = len[n];
      if (zOf) { const dz = zOf(q) - zOf(k); step = Math.sqrt(step * step + dz * dz); }
      const nd = Math.fround(dk + step);
      if (nd < D[q]) { D[q] = nd; h.push(q, nd); }
    }
  }
  return D;
}

/** Cells reached from `start` through cells where allowed(k) (4 neighbours). -> Uint8Array */
export function floodFrom(g, allowed, starts) {
  const seen = new Uint8Array(g.N);
  const st = [];
  for (const k of starts) if (allowed(k) && !seen[k]) { seen[k] = 1; st.push(k); }
  while (st.length) {
    const k = st.pop(); const i = k % g.nx;
    for (const q of [k - 1, k + 1, k - g.nx, k + g.nx]) {
      if (q < 0 || q >= g.N) continue;
      if ((q === k - 1 && i === 0) || (q === k + 1 && i === g.nx - 1)) continue;
      if (!seen[q] && allowed(q)) { seen[q] = 1; st.push(q); }
    }
  }
  return seen;
}

/** A field's value at (x, y), read between the cell centres (NaN outside the grid). */
export function sample(g, F, x, y) {
  const fx = (x - g.x0) / g.res - 0.5, fy = (y - g.y0) / g.res - 0.5;
  let i = Math.floor(fx), j = Math.floor(fy);
  if (i < -1 || j < -1 || i > g.nx - 1 || j > g.ny - 1) return NaN;
  i = Math.max(0, Math.min(g.nx - 2, i)); j = Math.max(0, Math.min(g.ny - 2, j));
  const tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
  const k = j * g.nx + i;
  return (F[k] * (1 - tx) + F[k + 1] * tx) * (1 - ty) + (F[k + g.nx] * (1 - tx) + F[k + g.nx + 1] * tx) * ty;
}

// ------------------------------------------------------------------ polylines
/** Douglas-Peucker in 2D or 3D (points [x, y] or [x, y, z]) within tol. */
export function simplify(pts, tol, closed = false) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const d3 = pts[0].length > 2;
  const dist = (p, a, b) => {
    const ax = b[0] - a[0], ay = b[1] - a[1], az = d3 ? (b[2] - a[2]) : 0;
    const px = p[0] - a[0], py = p[1] - a[1], pz = d3 ? (p[2] - a[2]) : 0;
    const L = ax * ax + ay * ay + az * az;
    let t = L > 0 ? (px * ax + py * ay + pz * az) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - t * ax, py - t * ay, pz - t * az);
  };
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) { const d = dist(pts[i], pts[a], pts[b]); if (d > best) { best = d; bi = i; } }
    if (best > tol) { keep[bi] = 1; st.push([a, bi], [bi, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  if (closed && out.length > 3 && dist(out[0], out[out.length - 2], out[1]) <= tol && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-9) { out.shift(); out[out.length - 1] = out[0]; }
  return out;
}

const circleOf = (a, b, c) => {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
};
/**
 * A 2D polyline (z, when there is one, kept per point) as lines and arcs within tol: [{ to: [x, y(, z)], arc: null |
 * { c: [cx, cy], cw } }]. Arcs need 5 points or more, a sweep under 180 degrees and a radius under maxR.
 */
export function fitArcs(pts, tol, { maxR = 50, minPts = 5 } = {}) {
  const out = [];
  const n = pts.length;
  let i = 0;
  const flat = (a, b) => a.length < 3 || Math.abs((a[2] ?? 0) - (b[2] ?? 0)) < 1e-9;
  while (i < n - 1) {
    let best = -1, bc = null;
    if (n - i >= minPts) {
      for (let j = i + minPts - 1; j < Math.min(n, i + 600); j++) {
        if (!flat(pts[i], pts[j])) break;
        const m = (i + j) >> 1;
        const c = circleOf(pts[i], pts[m], pts[j]);
        if (!c || c.r > maxR) break;
        let good = true;
        const s0 = Math.atan2(pts[i][1] - c.y, pts[i][0] - c.x);
        const cross = (pts[m][0] - pts[i][0]) * (pts[j][1] - pts[i][1]) - (pts[m][1] - pts[i][1]) * (pts[j][0] - pts[i][0]);
        const cw = cross > 0;
        let prev = 0, total = 0;
        for (let k = i + 1; k <= j; k++) {
          if (!flat(pts[i], pts[k])) { good = false; break; }
          if (Math.abs(Math.hypot(pts[k][0] - c.x, pts[k][1] - c.y) - c.r) > tol) { good = false; break; }
          let a = Math.atan2(pts[k][1] - c.y, pts[k][0] - c.x) - s0;
          a = cw ? -a : a;
          a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          if (a + 1e-9 < prev) { good = false; break; }
          prev = a; total = a;
          // the chord between neighbours must sit on the arc too (no corner cut across)
          const mx = (pts[k][0] + pts[k - 1][0]) / 2, my = (pts[k][1] + pts[k - 1][1]) / 2;
          if (Math.abs(Math.hypot(mx - c.x, my - c.y) - c.r) > tol) { good = false; break; }
        }
        if (!good || total > Math.PI * 0.999) break;
        if (total > 0.05) { best = j; bc = { c: [c.x, c.y], cw }; }
      }
    }
    if (best > 0) { out.push({ to: pts[best], arc: bc }); i = best; }
    else { out.push({ to: pts[i + 1], arc: null }); i++; }
  }
  // straight runs merged within tol
  const merged = [];
  let run = [pts[0]];
  const flush = () => { if (run.length > 1) for (const p of simplify(run, tol).slice(1)) merged.push({ to: p, arc: null }); };
  for (const s of out) {
    if (s.arc) { flush(); merged.push(s); run = [s.to]; } else run.push(s.to);
  }
  flush();
  return merged;
}

export function polyLength(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
export function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** A closed polyline turned to start at index k (its closing point put back at the end). */
export function rotateLoop(pts, k) {
  const ring = pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts.slice(0, -1) : pts.slice();
  const r = [...ring.slice(k), ...ring.slice(0, k)];
  r.push(r[0]);
  return r;
}
