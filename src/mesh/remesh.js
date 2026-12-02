// (c120m) Reduce (fewer triangles where the shape allows: edges collapsed by the least change they make, each change
// measured as the squared distance to the planes of the triangles it touches) and Remesh (triangles made even:
// long edges split, short ones collapsed, edges flipped toward six at a corner, corners slid along the surface; Uniform
// = one edge length, Adaptive = shorter where the surface turns). Pure (Node-tested), run in the engine's worker.
import { triCount, makeMesh, triNormal, compact } from './core.js';
import { boundaryLoops } from '../io/meshops.js';
import { closestOnTri } from '../io/meshops.js';

// ------------------------------------------------------------------ a mesh that can change
class Dyn {
  constructor(m) {
    this.pos = Array.from(m.pos);
    this.tri = [];
    for (let t = 0; t < m.idx.length / 3; t++) this.tri.push([m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]]);
    this.group = m.groups ? Array.from(m.groups) : null;
    this.alive = new Uint8Array(this.tri.length).fill(1);
    this.vt = Array.from({ length: this.pos.length / 3 }, () => new Set());
    this.tri.forEach((t, i) => { for (const v of t) this.vt[v].add(i); });
    this.lock = new Array(this.pos.length / 3).fill(0);
  }
  p(v) { return [this.pos[v * 3], this.pos[v * 3 + 1], this.pos[v * 3 + 2]]; }
  setP(v, q) { this.pos[v * 3] = q[0]; this.pos[v * 3 + 1] = q[1]; this.pos[v * 3 + 2] = q[2]; }
  addV(q, lock = 0) { const v = this.pos.length / 3; this.pos.push(q[0], q[1], q[2]); this.vt.push(new Set()); this.lock.push(lock); return v; }
  addT(a, b, c, g) {
    const i = this.tri.length;
    this.tri.push([a, b, c]);
    if (this.group) this.group.push(g);
    if (i >= this.alive.length) { const n = new Uint8Array(Math.max(16, this.alive.length * 2)); n.set(this.alive); this.alive = n; }
    this.alive[i] = 1;
    this.vt[a].add(i); this.vt[b].add(i); this.vt[c].add(i);
    return i;
  }
  kill(t) { this.alive[t] = 0; for (const v of this.tri[t]) this.vt[v].delete(t); }
  /** the triangles on edge a-b */
  edgeT(a, b) { const out = []; for (const t of this.vt[a]) if (this.vt[b].has(t)) out.push(t); return out; }
  ring(v) { const s = new Set(); for (const t of this.vt[v]) for (const w of this.tri[t]) if (w !== v) s.add(w); return s; }
  normal(t, sub = null) {
    const [a, b, c] = this.tri[t].map((v) => (sub && v === sub.v ? sub.q : this.p(v)));
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  }
  edges() {
    const seen = new Set(), out = [];
    const nv = this.pos.length / 3 + 1;
    this.tri.forEach((t, i) => {
      if (!this.alive[i]) return;
      for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; const key = a < b ? a * nv + b : b * nv + a; if (!seen.has(key)) { seen.add(key); out.push(a < b ? [a, b] : [b, a]); } }
    });
    return out;
  }
  boundaryVerts() {
    const out = new Uint8Array(this.pos.length / 3);
    for (const [a, b] of this.edges()) if (this.edgeT(a, b).length === 1) { out[a] = 1; out[b] = 1; }
    return out;
  }
  toMesh() {
    const idx = [], groups = this.group ? [] : null;
    this.tri.forEach((t, i) => { if (this.alive[i]) { idx.push(...t); if (groups) groups.push(this.group[i]); } });
    return compact(makeMesh(this.pos, idx, groups));
  }
  /** Can a -> b be collapsed (b kept at q) without tearing or turning a triangle over? */
  canCollapse(a, b, q, maxLen = Infinity) {
    const shared = this.edgeT(a, b);
    if (!shared.length) return false;
    // link condition: the corners both see are only the ones opposite the edge
    const ra = this.ring(a), rb = this.ring(b);
    let common = 0;
    for (const w of ra) if (rb.has(w)) common++;
    if (common !== shared.length) return false;
    for (const v of [a, b]) {
      for (const t of this.vt[v]) {
        if (shared.includes(t)) continue;
        const n0 = this.normal(t);
        const n1 = this.normal(t, { v, q });
        const l0 = Math.hypot(...n0), l1 = Math.hypot(...n1);
        if (l1 < 1e-14 * (l0 + 1e-30) || n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0.2 * l0 * l1) return false;
        if (maxLen < Infinity) for (const w of this.tri[t]) if (w !== v && w !== a && w !== b) { const p = this.p(w); if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > maxLen) return false; }
      }
    }
    return true;
  }
  collapse(a, b, q) {
    for (const t of [...this.vt[a]]) {
      const tr = this.tri[t];
      if (tr.includes(b)) { this.kill(t); continue; }
      this.vt[a].delete(t);
      tr[tr.indexOf(a)] = b;
      this.vt[b].add(t);
    }
    this.setP(b, q);
  }
}

// ------------------------------------------------------------------ Reduce
const quadOf = (n, d) => [n[0] * n[0], n[0] * n[1], n[0] * n[2], n[0] * d, n[1] * n[1], n[1] * n[2], n[1] * d, n[2] * n[2], n[2] * d, d * d];
const qCost = (Q, o, p) => {
  const [x, y, z] = p;
  return Q[o] * x * x + 2 * Q[o + 1] * x * y + 2 * Q[o + 2] * x * z + 2 * Q[o + 3] * x + Q[o + 4] * y * y + 2 * Q[o + 5] * y * z + 2 * Q[o + 6] * y + Q[o + 7] * z * z + 2 * Q[o + 8] * z + Q[o + 9];
};

/** A growing binary heap of (cost, a, b, stamp a, stamp b). */
class Heap {
  constructor() { this.n = 0; this.c = new Float64Array(1024); this.d = new Int32Array(4096); }
  push(cost, a, b, sa, sb) {
    if (this.n >= this.c.length) { const c = new Float64Array(this.c.length * 2); c.set(this.c); this.c = c; const d = new Int32Array(this.d.length * 2); d.set(this.d); this.d = d; }
    let i = this.n++;
    this.c[i] = cost; this.d.set([a, b, sa, sb], i * 4);
    while (i > 0) { const p = (i - 1) >> 1; if (this.c[p] <= this.c[i]) break; this.swap(i, p); i = p; }
  }
  swap(i, j) {
    const c = this.c[i]; this.c[i] = this.c[j]; this.c[j] = c;
    for (let k = 0; k < 4; k++) { const x = this.d[i * 4 + k]; this.d[i * 4 + k] = this.d[j * 4 + k]; this.d[j * 4 + k] = x; }
  }
  pop() {
    if (!this.n) return null;
    const out = { cost: this.c[0], a: this.d[0], b: this.d[1], sa: this.d[2], sb: this.d[3] };
    this.n--;
    if (this.n) {
      this.c[0] = this.c[this.n]; for (let k = 0; k < 4; k++) this.d[k] = this.d[this.n * 4 + k];
      let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let s = i; if (l < this.n && this.c[l] < this.c[s]) s = l; if (r < this.n && this.c[r] < this.c[s]) s = r; if (s === i) break; this.swap(i, s); i = s; }
    }
    return out;
  }
}

/**
 * Reduce: mode 'percent' (keep `percent` % of the triangles), 'count' (down to `count` triangles) or 'tolerance' (as
 * many as can go while the surface moves at most `tolerance`). keepBoundary: the edges of holes stay where they are;
 * keepGroups: the edges between face groups stay. -> { mesh, before, after, deviation (the most a collapse moved it) }.
 */
export function reduceMesh(m, { mode = 'percent', percent = 50, count = 0, tolerance = 0.01, keepBoundary = true, keepGroups = false } = {}, onStep = null) {
  const D = new Dyn(m);
  const nv = D.pos.length / 3, nt = D.tri.length;
  const before = nt;
  const target = mode === 'count' ? Math.max(4, Math.round(count)) : mode === 'percent' ? Math.max(4, Math.round(nt * Math.max(0.1, Math.min(100, percent)) / 100)) : 0;
  const maxCost = mode === 'tolerance' ? tolerance * tolerance : Infinity;
  const Q = new Float64Array(nv * 10);
  for (let t = 0; t < nt; t++) {
    const n = D.normal(t), l = Math.hypot(...n);
    if (!(l > 0)) continue;
    const u = n.map((x) => x / l), d = -(u[0] * D.pos[D.tri[t][0] * 3] + u[1] * D.pos[D.tri[t][0] * 3 + 1] + u[2] * D.pos[D.tri[t][0] * 3 + 2]);
    const q = quadOf(u, d);
    for (const v of D.tri[t]) for (let k = 0; k < 10; k++) Q[v * 10 + k] += q[k];
  }
  const bverts = D.boundaryVerts();
  if (keepBoundary) for (let v = 0; v < nv; v++) if (bverts[v]) D.lock[v] = 1;
  if (keepGroups && D.group) {
    const g = new Int32Array(nv).fill(-1);
    D.tri.forEach((t, i) => { for (const v of t) { if (g[v] === -1) g[v] = D.group[i]; else if (g[v] !== D.group[i]) D.lock[v] = 1; } });
  }
  const stamp = new Int32Array(nv);
  const best = (a, b) => {
    if (D.lock[a] && D.lock[b]) return null;
    const qa = Q.subarray(a * 10, a * 10 + 10), qb = Q.subarray(b * 10, b * 10 + 10);
    const S = new Float64Array(10);
    for (let k = 0; k < 10; k++) S[k] = qa[k] + qb[k];
    let p = null;
    if (D.lock[a]) p = D.p(a); else if (D.lock[b]) p = D.p(b);
    else {
      // the point of least cost: solve the 3 x 3 system
      const A = [[S[0], S[1], S[2]], [S[1], S[4], S[5]], [S[2], S[5], S[7]]], r = [-S[3], -S[6], -S[8]];
      const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
      const scale = Math.abs(S[0]) + Math.abs(S[4]) + Math.abs(S[7]);
      if (Math.abs(det) > 1e-9 * scale * scale * scale) {
        const col = (i) => A.map((row, k) => row.map((x, j) => (j === i ? r[k] : x)));
        const dt = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
        p = [dt(col(0)) / det, dt(col(1)) / det, dt(col(2)) / det];
        // a point far off the edge is no good (a nearly flat area): take the best of the ends and the middle
        const pa = D.p(a), pb = D.p(b), L = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
        const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
        if (Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]) > 2 * L) p = null;
      }
      if (!p) {
        const pa = D.p(a), pb = D.p(b), mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
        p = [pa, pb, mid].map((x) => [qCost(S, 0, x), x]).sort((x, y) => x[0] - y[0])[0][1];
      }
    }
    return { p, cost: Math.max(0, qCost(S, 0, p)) };
  };
  const heap = new Heap();
  const pushEdge = (a, b) => { const r = best(a, b); if (r) heap.push(r.cost, a, b, stamp[a], stamp[b]); };
  for (const [a, b] of D.edges()) pushEdge(a, b);
  let alive = nt, worst = 0, steps = 0;
  const goal = mode === 'tolerance' ? 4 : target;
  while (alive > goal) {
    const e = heap.pop();
    if (!e) break;
    const { a, b } = e;
    if (stamp[a] !== e.sa || stamp[b] !== e.sb || !D.vt[a].size || !D.vt[b].size) continue;
    if (e.cost > maxCost) break;
    const r = best(a, b);
    if (!r) continue;
    // keep the locked end; a -> b means b stays (moved to p)
    let from = a, to = b;
    if (D.lock[b] && !D.lock[a]) { from = a; to = b; } else if (D.lock[a]) { from = b; to = a; }
    if (!D.canCollapse(from, to, r.p)) continue;
    const gone = D.edgeT(from, to).length;
    D.collapse(from, to, r.p);
    for (let k = 0; k < 10; k++) Q[to * 10 + k] += Q[from * 10 + k];
    stamp[to]++; stamp[from]++;
    alive -= gone;
    worst = Math.max(worst, Math.sqrt(r.cost));
    for (const w of D.ring(to)) pushEdge(to, w);
    if (onStep && (++steps & 4095) === 0) onStep(goal ? (before - alive) / Math.max(1, before - goal) : 0.5);
  }
  const out = D.toMesh();
  return { mesh: out, before, after: triCount(out), deviation: worst };
}

// ------------------------------------------------------------------ Remesh
/** A grid over a mesh's triangles: the nearest point of the surface to a point (corners slid along it stay on it). */
function surfaceGrid(m, cell) {
  const grid = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  const pt = (v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
  for (let t = 0; t < triCount(m); t++) {
    const P = [pt(m.idx[t * 3]), pt(m.idx[t * 3 + 1]), pt(m.idx[t * 3 + 2])];
    const lo = [0, 1, 2].map((k) => Math.floor(Math.min(P[0][k], P[1][k], P[2][k]) / cell)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(P[0][k], P[1][k], P[2][k]) / cell));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = key(x, y, z); const l = grid.get(k); if (l) l.push(t); else grid.set(k, [t]);
    }
  }
  return (p) => {
    const c = p.map((x) => Math.floor(x / cell));
    let best = null, bd = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const t of grid.get(key(c[0] + i, c[1] + j, c[2] + k)) || []) {
        const q = closestOnTri(p, pt(m.idx[t * 3]), pt(m.idx[t * 3 + 1]), pt(m.idx[t * 3 + 2]));
        const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (d < bd) { bd = d; best = q; }
      }
    }
    return best;
  };
}

/**
 * Remesh: mode 'uniform' (every edge near `edge` long) or 'adaptive' (down to a quarter of it where the surface
 * turns, `edge` on flat areas); iterations passes of split / collapse / flip / slide. keepBoundary: hole edges keep
 * their corners where they are (split, never moved). keepGroups: face group edges the same.
 */
export function remeshMesh(m, { mode = 'uniform', edge = 0.1, iterations = 4, keepBoundary = true, keepGroups = true, keepSharp = true, sharpAngle = (40 * Math.PI) / 180 } = {}, onStep = null) {
  if (!(edge > 0)) throw new Error('Remesh: the edge length must be more than 0');
  const before = triCount(m);
  // a remesh that would make far too many triangles is refused (a typo of the edge length)
  let area = 0;
  for (let t = 0; t < before; t++) { const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3, p = m.pos; const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]; area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; }
  const expect = area / (edge * edge * 0.433) * (mode === 'adaptive' ? 2 : 1);
  if (expect > 2e6) throw new Error(`Remesh: an edge length of ${edge.toPrecision(3)} would make about ${Math.round(expect / 1e6)} million triangles: make the edge longer`);
  const project = surfaceGrid(m, edge * 1.5);
  let cur = m;
  // how much the surface turns at each corner of the original (adaptive)
  const curv = mode === 'adaptive' ? cornerTurn(m) : null;
  const target = (D, a, b) => {
    if (!curv) return edge;
    const t = Math.max(D.k[a] ?? 0, D.k[b] ?? 0);
    return edge * Math.max(0.25, 1 / (1 + 6 * t));
  };
  for (let it = 0; it < iterations; it++) {
    const D = new Dyn(cur);
    D.k = curv ? (it === 0 ? Array.from(curv) : (cur.k || [])) : null;
    if (D.k && D.k.length < D.pos.length / 3) D.k.length = D.pos.length / 3;
    const bv = D.boundaryVerts();
    const fixedV = new Uint8Array(D.pos.length / 3);
    if (keepBoundary) for (let v = 0; v < bv.length; v++) if (bv[v]) fixedV[v] = 1;
    if (keepGroups && D.group) {
      const g = new Int32Array(D.pos.length / 3).fill(-1);
      D.tri.forEach((t, i) => { for (const v of t) { if (g[v] === -1) g[v] = D.group[i]; else if (g[v] !== D.group[i]) fixedV[v] = 2; } });
    }
    // sharp edges (the faces each side turn more than sharpAngle) keep their corners and stay edges
    const sharpE = new Set();
    if (keepSharp) {
      const nv1 = D.pos.length / 3 + 1, cosS = Math.cos(sharpAngle);
      for (const [a, b] of D.edges()) {
        const ts = D.edgeT(a, b);
        if (ts.length !== 2) continue;
        const n0 = D.normal(ts[0]), n1 = D.normal(ts[1]), l = Math.hypot(...n0) * Math.hypot(...n1);
        if (l > 0 && (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2]) / l < cosS) { sharpE.add(a * nv1 + b); fixedV[a] = fixedV[a] || 3; fixedV[b] = fixedV[b] || 3; }
      }
    }
    const isSharp = (a, b) => { const nv1 = bv.length + 1; return sharpE.has(Math.min(a, b) * nv1 + Math.max(a, b)); };
    D.lock = Array.from(fixedV);
    // split long edges (an edge on the boundary or a group edge stays one: its new corner is locked too)
    for (const [a, b] of D.edges()) {
      const pa = D.p(a), pb = D.p(b), L = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
      if (L <= target(D, a, b) * 4 / 3) continue;
      const ts = D.edgeT(a, b);
      if (!ts.length) continue;
      const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
      const onEdge = ts.length === 1 || isSharp(a, b) || (D.group && ts.length === 2 && D.group[ts[0]] !== D.group[ts[1]]);
      const v = D.addV(mid, D.lock[a] && D.lock[b] && onEdge ? 1 : 0);
      if (D.k) D.k[v] = ((D.k[a] ?? 0) + (D.k[b] ?? 0)) / 2;
      for (const t of ts) {
        const tr = D.tri[t];
        const k = tr.findIndex((x, i) => (x === a && tr[(i + 1) % 3] === b) || (x === b && tr[(i + 1) % 3] === a));
        const x = tr[k], y = tr[(k + 1) % 3], z = tr[(k + 2) % 3];
        const g = D.group ? D.group[t] : 0;
        D.kill(t);
        D.addT(x, v, z, g);
        D.addT(v, y, z, g);
      }
    }
    onStep?.((it + 0.3) / iterations);
    // collapse short edges
    for (const [a, b] of D.edges()) {
      if (!D.vt[a].size || !D.vt[b].size) continue;
      const pa = D.p(a), pb = D.p(b), L = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
      const T = target(D, a, b);
      if (L >= T * 4 / 5) continue;
      if (D.lock[a] && D.lock[b]) continue;
      const [from, to] = D.lock[a] ? [b, a] : [a, b];
      const q = D.lock[to] ? D.p(to) : [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
      if (!D.canCollapse(from, to, q, T * 4 / 3)) continue;
      D.collapse(from, to, q);
    }
    onStep?.((it + 0.55) / iterations);
    // flip edges toward six neighbours a corner (four on the boundary)
    const val = (v) => D.ring(v).size;
    const want = (v) => (bv[v] ? 4 : 6);
    for (const [a, b] of D.edges()) {
      const ts = D.edgeT(a, b);
      if (ts.length !== 2) continue;
      if ((D.group && D.group[ts[0]] !== D.group[ts[1]]) || isSharp(a, b)) continue;
      { const n0 = D.normal(ts[0]), n1 = D.normal(ts[1]), l = Math.hypot(...n0) * Math.hypot(...n1); if (!(l > 0) || (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2]) / l < Math.cos(keepSharp ? sharpAngle : Math.PI / 4)) continue; }
      const c = D.tri[ts[0]].find((x) => x !== a && x !== b), d = D.tri[ts[1]].find((x) => x !== a && x !== b);
      if (c === undefined || d === undefined || c === d || D.ring(c).has(d)) continue;
      const dev = (x, y, z, w) => Math.abs(x - want(a)) + Math.abs(y - want(b)) + Math.abs(z - want(c)) + Math.abs(w - want(d));
      const va = val(a), vb = val(b), vc = val(c), vd = val(d);
      if (dev(va - 1, vb - 1, vc + 1, vd + 1) >= dev(va, vb, vc, vd)) continue;
      // the two new triangles keep the old ones' facing and are not slivers
      const tr0 = D.tri[ts[0]];
      const k = tr0.indexOf(a);
      const ab = tr0[(k + 1) % 3] === b; // ts[0] runs a -> b -> c
      const n1 = ab ? [c, a, d] : [a, c, d], n2 = ab ? [c, d, b] : [d, c, b];
      const nOld = D.normal(ts[0]);
      const nrm = (tri) => { const [p, q, r] = tri.map((v) => D.p(v)); const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]; return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
      const ok = [n1, n2].every((tri) => { const n = nrm(tri); const l = Math.hypot(...n), lo = Math.hypot(...nOld); return l > 1e-12 * lo && n[0] * nOld[0] + n[1] * nOld[1] + n[2] * nOld[2] > 0.5 * l * lo; });
      if (!ok) continue;
      const g = D.group ? D.group[ts[0]] : 0;
      D.kill(ts[0]); D.kill(ts[1]);
      D.addT(...n1, g); D.addT(...n2, g);
    }
    onStep?.((it + 0.75) / iterations);
    // slide corners toward the middle of their neighbours, along the surface, and back onto the original surface
    const nv = D.pos.length / 3;
    const next = D.pos.slice();
    for (let v = 0; v < nv; v++) {
      if (D.lock[v] || !D.vt[v].size) continue;
      const ring = D.ring(v);
      if (!ring.size) continue;
      const c = [0, 0, 0];
      for (const w of ring) { const p = D.p(w); c[0] += p[0] / ring.size; c[1] += p[1] / ring.size; c[2] += p[2] / ring.size; }
      const n = [0, 0, 0];
      for (const t of D.vt[v]) { const x = D.normal(t); n[0] += x[0]; n[1] += x[1]; n[2] += x[2]; }
      const l = Math.hypot(...n) || 1;
      const N = n.map((x) => x / l), p = D.p(v);
      const d = [c[0] - p[0], c[1] - p[1], c[2] - p[2]];
      const dn = d[0] * N[0] + d[1] * N[1] + d[2] * N[2];
      let q = [p[0] + 0.5 * (d[0] - dn * N[0]), p[1] + 0.5 * (d[1] - dn * N[1]), p[2] + 0.5 * (d[2] - dn * N[2])];
      const s = project(q);
      if (s) q = s;
      next[v * 3] = q[0]; next[v * 3 + 1] = q[1]; next[v * 3 + 2] = q[2];
    }
    D.pos = next;
    const k = D.k;
    cur = D.toMesh();
    if (k) {
      // the corners kept carry their turn on (toMesh keeps them in order)
      const used = new Uint8Array(D.pos.length / 3);
      D.tri.forEach((t, i) => { if (D.alive[i]) for (const v of t) used[v] = 1; });
      cur.k = []; for (let v = 0; v < used.length; v++) if (used[v]) cur.k.push(k[v] ?? 0);
    }
    onStep?.((it + 1) / iterations);
  }
  delete cur.k;
  return { mesh: cur, before, after: triCount(cur) };
}

/** How much the surface turns at each corner: the widest angle between its normal and one of its triangles'. */
function cornerTurn(m) {
  const nv = m.pos.length / 3;
  const acc = new Float64Array(nv * 3);
  const N = [];
  for (let t = 0; t < triCount(m); t++) { const n = triNormal(m, t); N.push(n); for (let k = 0; k < 3; k++) { const v = m.idx[t * 3 + k]; acc[v * 3] += n[0]; acc[v * 3 + 1] += n[1]; acc[v * 3 + 2] += n[2]; } }
  const out = new Float64Array(nv);
  for (let t = 0; t < triCount(m); t++) for (let k = 0; k < 3; k++) {
    const v = m.idx[t * 3 + k];
    const l = Math.hypot(acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]) || 1;
    const c = (N[t][0] * acc[v * 3] + N[t][1] * acc[v * 3 + 1] + N[t][2] * acc[v * 3 + 2]) / l;
    out[v] = Math.max(out[v], Math.acos(Math.max(-1, Math.min(1, c))));
  }
  return out;
}

export { boundaryLoops };
