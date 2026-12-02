// (c120m) The groundwork of the MESH tools: a mesh body's triangles welded, cleaned, split into pieces, turned to face
// one way, its holes filled, its vertex normals, and where its triangles cross each other. Pure (Node-tested), run in
// the geometry engine's worker. A mesh is { pos: Float32Array (x y z per vertex, inches), idx: Uint32Array (3 per
// triangle), groups?: Int32Array (face group per triangle) }, the shape src/io/meshfiles.js reads files into.
import { Earcut } from 'three/src/extras/Earcut.js';
import { boundaryLoops, edgeCounts } from '../io/meshops.js';

export const triCount = (m) => m.idx.length / 3;

/** A mesh from plain arrays (groups carried when given). */
export function makeMesh(pos, idx, groups = null) {
  const out = { pos: pos instanceof Float32Array ? pos : Float32Array.from(pos), idx: idx instanceof Uint32Array ? idx : Uint32Array.from(idx) };
  if (groups) out.groups = groups instanceof Int32Array ? groups : Int32Array.from(groups);
  return out;
}

/** The size of the mesh's box corner to corner. */
export function diagOf(m) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = m.pos[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return lo[0] === Infinity ? 0 : Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
}

/** A triangle's normal times twice its area. */
export function triCross(m, t) {
  const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3, p = m.pos;
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
export function triNormal(m, t) {
  const n = triCross(m, t), l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
export const triArea = (m, t) => { const n = triCross(m, t); return Math.hypot(n[0], n[1], n[2]) / 2; };
export function triCentroid(m, t) {
  const p = m.pos, o = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const v = m.idx[t * 3 + k] * 3; o[0] += p[v] / 3; o[1] += p[v + 1] / 3; o[2] += p[v + 2] / 3; }
  return o;
}

/** The triangles listed (in that order) as a mesh of their own, with only the vertices they use. */
export function subMesh(m, tris) {
  const map = new Int32Array(m.pos.length / 3).fill(-1);
  const pos = [], idx = new Uint32Array(tris.length * 3);
  const groups = m.groups ? new Int32Array(tris.length) : null;
  let n = 0;
  tris.forEach((t, k) => {
    for (let j = 0; j < 3; j++) {
      const v = m.idx[t * 3 + j];
      if (map[v] < 0) { map[v] = n++; pos.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); }
      idx[k * 3 + j] = map[v];
    }
    if (groups) groups[k] = m.groups[t];
  });
  return makeMesh(pos, idx, groups);
}

/** Every vertex no triangle uses dropped. */
export function compact(m) {
  const all = new Uint32Array(triCount(m));
  for (let t = 0; t < all.length; t++) all[t] = t;
  return subMesh(m, all);
}

/** Several meshes as one (face groups renumbered so they stay apart). */
export function mergeMeshes(list) {
  const nv = list.reduce((s, m) => s + m.pos.length, 0), nt = list.reduce((s, m) => s + m.idx.length, 0);
  const pos = new Float32Array(nv), idx = new Uint32Array(nt);
  const anyGroups = list.some((m) => m.groups);
  const groups = anyGroups ? new Int32Array(nt / 3) : null;
  let vo = 0, io = 0, go = 0;
  for (const m of list) {
    pos.set(m.pos, vo);
    for (let i = 0; i < m.idx.length; i++) idx[io + i] = m.idx[i] + vo / 3;
    if (groups) { let top = 0; for (let t = 0; t < m.idx.length / 3; t++) { const g = m.groups ? m.groups[t] : 0; groups[io / 3 + t] = g + go; if (g > top) top = g; } go += top + 1; }
    vo += m.pos.length; io += m.idx.length;
  }
  return makeMesh(pos, idx, groups);
}

/**
 * Vertices closer than `tol` made one (a file written as loose triangles, a seam left open by a hair: Stitch). ->
 * { mesh, merged: how many vertices went }.
 */
export function weld(m, tol) {
  const nv = m.pos.length / 3;
  const cell = tol > 0 ? tol : 1e-9;
  const grid = new Map();
  const rep = new Int32Array(nv);
  const out = [];
  // a cell's number (cells that share one are told apart by the distance check below): no strings, little garbage
  const key = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
  for (let v = 0; v < nv; v++) {
    const x = m.pos[v * 3], y = m.pos[v * 3 + 1], z = m.pos[v * 3 + 2];
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    let found = -1;
    for (let i = -1; i <= 1 && found < 0; i++) for (let j = -1; j <= 1 && found < 0; j++) for (let k = -1; k <= 1 && found < 0; k++) {
      const l = grid.get(key(cx + i, cy + j, cz + k));
      if (!l) continue;
      for (const r of l) { if (Math.hypot(out[r * 3] - x, out[r * 3 + 1] - y, out[r * 3 + 2] - z) <= tol) { found = r; break; } }
    }
    if (found < 0) {
      found = out.length / 3;
      out.push(x, y, z);
      const kk = key(cx, cy, cz);
      const l = grid.get(kk);
      if (l) l.push(found); else grid.set(kk, [found]);
    }
    rep[v] = found;
  }
  const idx = new Uint32Array(m.idx.length);
  for (let i = 0; i < idx.length; i++) idx[i] = rep[m.idx[i]];
  return { mesh: makeMesh(out, idx, m.groups ? m.groups.slice() : null), merged: nv - out.length / 3 };
}

/**
 * Triangles of no area (two corners on one point, or flatter than `areaTol`) and second copies of a triangle taken out.
 * -> { mesh, degenerate, duplicates }.
 */
export function cleanTriangles(m, areaTol = 0) {
  const keep = [];
  const seen = new Map();
  const nv = m.pos.length / 3 + 1;
  let degenerate = 0, duplicates = 0;
  for (let t = 0; t < triCount(m); t++) {
    const a = m.idx[t * 3], b = m.idx[t * 3 + 1], c = m.idx[t * 3 + 2];
    if (a === b || b === c || a === c || triArea(m, t) <= areaTol) { degenerate++; continue; }
    // the triangle's corners, smallest first, as two numbers (no string a triangle)
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), mid = a + b + c - lo - hi;
    const k1 = lo * nv + mid;
    let l = seen.get(k1);
    if (!l) { l = []; seen.set(k1, l); }
    if (l.includes(hi)) { duplicates++; continue; }
    l.push(hi);
    keep.push(t);
  }
  return { mesh: keep.length === triCount(m) ? m : subMesh(m, keep), degenerate, duplicates };
}

/** Each edge (vertex pair as one number) -> the triangles on it. */
export function edgeTris(m) {
  const nv = m.pos.length / 3 + 1;
  const map = new Map();
  for (let t = 0; t < triCount(m); t++) for (let k = 0; k < 3; k++) {
    const a = m.idx[t * 3 + k], b = m.idx[t * 3 + ((k + 1) % 3)];
    const key = a < b ? a * nv + b : b * nv + a;
    const l = map.get(key);
    if (l) l.push(t); else map.set(key, [t]);
  }
  return map;
}

/** Each triangle's neighbours across its edges (an edge shared by exactly two). */
export function neighbours(m, et = edgeTris(m)) {
  const nb = Array.from({ length: triCount(m) }, () => []);
  for (const l of et.values()) if (l.length === 2) { nb[l[0]].push(l[1]); nb[l[1]].push(l[0]); }
  return nb;
}

/** The connected pieces (triangles joined across shared edges): { comp: Int32Array per triangle, count }. */
export function components(m, et = edgeTris(m)) {
  const n = triCount(m), parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const l of et.values()) for (let i = 1; i < l.length; i++) { const a = find(l[0]), b = find(l[i]); if (a !== b) parent[a] = b; }
  const comp = new Int32Array(n), ids = new Map();
  for (let t = 0; t < n; t++) { const r = find(t); if (!ids.has(r)) ids.set(r, ids.size); comp[t] = ids.get(r); }
  return { comp, count: ids.size };
}

/** The signed volume of some triangles (positive when they face out of what they close). */
export function signedVolume(m, tris = null) {
  let v = 0;
  const each = (t) => {
    const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3, p = m.pos;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  };
  if (tris) for (const t of tris) each(t); else for (let t = 0; t < triCount(m); t++) each(t);
  return v / 6;
}

/**
 * Every piece's triangles turned to run one way (a triangle whose shared edge runs the same way as its neighbour's is
 * turned), then each closed piece turned to face out. -> { mesh, flipped: triangles turned to agree, inverted: pieces
 * turned inside out }.
 */
export function orient(m) {
  const n = triCount(m), idx = new Uint32Array(m.idx);
  const et = edgeTris(m);
  const nb = neighbours(m, et);
  const done = new Uint8Array(n);
  let flipped = 0;
  const flip = (t) => { const s = idx[t * 3 + 1]; idx[t * 3 + 1] = idx[t * 3 + 2]; idx[t * 3 + 2] = s; };
  const runs = (t, a, b) => { for (let k = 0; k < 3; k++) if (idx[t * 3 + k] === a && idx[t * 3 + ((k + 1) % 3)] === b) return true; return false; };
  const shared = (t, u) => { const s = []; for (let k = 0; k < 3; k++) { const v = idx[t * 3 + k]; if (idx[u * 3] === v || idx[u * 3 + 1] === v || idx[u * 3 + 2] === v) s.push(v); } return s; };
  const pieces = [];
  for (let s = 0; s < n; s++) {
    if (done[s]) continue;
    const piece = [s];
    done[s] = 1;
    for (let q = 0; q < piece.length; q++) {
      const t = piece[q];
      for (const u of nb[t]) {
        if (done[u]) continue;
        const [a, b] = shared(t, u);
        if (a === undefined || b === undefined) continue;
        // t runs a -> b (or b -> a): u must run the other way
        const tab = runs(t, a, b);
        if (runs(u, a, b) === tab) { flip(u); flipped++; }
        done[u] = 1;
        piece.push(u);
      }
    }
    pieces.push(piece);
  }
  const out = makeMesh(m.pos, idx, m.groups ? m.groups.slice() : null);
  let inverted = 0;
  for (const piece of pieces) {
    if (signedVolume(out, piece) < 0) { for (const t of piece) flip(t); inverted++; }
  }
  return { mesh: out, flipped, inverted, pieces: pieces.length };
}

/** Every triangle turned round (Reverse Normal). */
export function reversed(m) {
  const idx = new Uint32Array(m.idx);
  for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  return makeMesh(m.pos, idx, m.groups ? m.groups.slice() : null);
}

/** Normal of a loop of points by Newell's method (the plane it leans on). */
function loopNormal(pts) {
  const n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(n[0], n[1], n[2]);
  return l > 1e-30 ? n.map((x) => x / l) : [0, 0, 1];
}

/** Two axes across a normal. */
export function planeAxes(n) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
  const l = Math.hypot(...u);
  const U = u.map((x) => x / l);
  return [U, [n[1] * U[2] - n[2] * U[1], n[2] * U[0] - n[0] * U[2], n[0] * U[1] - n[1] * U[0]]];
}

/**
 * A hole filled: its loop (vertex numbers in the order the hole runs, i.e. as the triangles beside it run its edges)
 * triangulated on the plane it leans on; the new triangles run against the hole's edges, so they face as the mesh does.
 * -> [a, b, c, ...] triangles (a fan from the middle when the loop folds too much to lay flat).
 */
export function fillLoop(m, verts) {
  const pts = verts.map((v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]);
  if (verts.length === 3) return [verts[2], verts[1], verts[0]];
  const n = loopNormal(pts);
  const [U, V] = planeAxes(n);
  const flat = [];
  for (const p of pts) flat.push(p[0] * U[0] + p[1] * U[1] + p[2] * U[2], p[0] * V[0] + p[1] * V[1] + p[2] * V[2]);
  let tri = [];
  try { tri = Earcut.triangulate(flat, [], 2); } catch { tri = []; }
  if (tri.length / 3 === verts.length - 2) {
    const out = [];
    // the fill runs against the loop: each triangle faces away from the loop's own normal
    for (let i = 0; i < tri.length; i += 3) {
      const a = pts[tri[i]], b = pts[tri[i + 1]], c = pts[tri[i + 2]];
      const tn = cross(sub(b, a), sub(c, a));
      if (dot(tn, n) > 0) out.push(verts[tri[i + 2]], verts[tri[i + 1]], verts[tri[i]]);
      else out.push(verts[tri[i]], verts[tri[i + 1]], verts[tri[i + 2]]);
    }
    return out;
  }
  return null;
}

/**
 * Holes filled: every hole of at most `maxEdges` edges (Infinity = all). A hole that does not lay flat gets a fan from
 * its middle. -> { mesh, filled, left, added: triangles added }.
 */
export function fillHoles(m, maxEdges = Infinity) {
  if (!edgeCounts(m).open) return { mesh: m, filled: 0, left: 0, added: 0 };
  const loops = boundaryLoops(m);
  const pos = Array.from(m.pos), idx = Array.from(m.idx);
  const groups = m.groups ? Array.from(m.groups) : null;
  let filled = 0, left = 0, added = 0;
  let nextGroup = groups ? groups.reduce((a, b) => Math.max(a, b), -1) + 1 : 0;
  for (const { verts, closed } of loops) {
    if (!closed || verts.length < 3 || verts.length > maxEdges) { left++; continue; }
    let tris = fillLoop({ pos, idx }, verts);
    if (!tris) {
      const c = pos.length / 3;
      let cx = 0, cy = 0, cz = 0;
      for (const v of verts) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; }
      pos.push(cx / verts.length, cy / verts.length, cz / verts.length);
      tris = [];
      for (let k = 0; k < verts.length; k++) tris.push(verts[(k + 1) % verts.length], verts[k], c);
    }
    idx.push(...tris);
    if (groups) { for (let i = 0; i < tris.length / 3; i++) groups.push(nextGroup); nextGroup++; }
    added += tris.length / 3;
    filled++;
  }
  return { mesh: makeMesh(pos, idx, groups), filled, left, added };
}

/** Each vertex's normal: its triangles' normals weighted by the angle they make there. */
export function vertexNormals(m) {
  const nv = m.pos.length / 3, out = new Float64Array(nv * 3), p = m.pos;
  for (let t = 0; t < triCount(m); t++) {
    const n = triNormal(m, t);
    for (let k = 0; k < 3; k++) {
      const a = m.idx[t * 3 + k], b = m.idx[t * 3 + ((k + 1) % 3)], c = m.idx[t * 3 + ((k + 2) % 3)];
      const u = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
      const w = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
      const lu = Math.hypot(...u), lw = Math.hypot(...w);
      const ang = lu && lw ? Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (lu * lw)))) : 0;
      out[a * 3] += n[0] * ang; out[a * 3 + 1] += n[1] * ang; out[a * 3 + 2] += n[2] * ang;
    }
  }
  for (let v = 0; v < nv; v++) {
    const l = Math.hypot(out[v * 3], out[v * 3 + 1], out[v * 3 + 2]) || 1;
    out[v * 3] /= l; out[v * 3 + 1] /= l; out[v * 3 + 2] /= l;
  }
  return out;
}

// ------------------------------------------------------------------ triangles that cross each other
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Do two triangles (3 points each) cross? Coplanar ones count as apart (a fold, not a crossing). */
export function trisCross(P, Q, eps = 1e-12) {
  // a corner nearer the other's plane than the coordinates' own rounding (single precision) counts as on it: two
  // triangles of one flat face are coplanar, not crossing at a slant
  let big = 0;
  for (const T of [P, Q]) for (const t of T) big = Math.max(big, Math.abs(t[0]), Math.abs(t[1]), Math.abs(t[2]));
  const near = 4e-7 * big + eps;
  const n1 = cross(sub(P[1], P[0]), sub(P[2], P[0]));
  const n2 = cross(sub(Q[1], Q[0]), sub(Q[2], Q[0]));
  // a triangle of no area (its corners on one line, as a wall's corners pressed onto a line at a sharp edge) covers
  // nothing: it crosses nothing
  const flat = (T, n) => { let e = 0; for (let i = 0; i < 3; i++) e = Math.max(e, dot(sub(T[(i + 1) % 3], T[i]), sub(T[(i + 1) % 3], T[i]))); return Math.hypot(...n) <= 1e-5 * e; };
  if (flat(P, n1) || flat(Q, n2)) return false;
  const dq = Q.map((q) => dot(n1, sub(q, P[0])));
  const s1 = Math.max(Math.max(...dq.map((x) => Math.abs(x))) * 1e-9, near * Math.hypot(...n1)) + eps;
  // one triangle only touching the other's plane from one side (an edge lying on it) does not pass through it
  if (!dq.some((x) => x > s1) || !dq.some((x) => x < -s1)) { if (!dq.every((x) => Math.abs(x) <= s1)) return false; }
  const dp = P.map((p) => dot(n2, sub(p, Q[0])));
  const s2 = Math.max(Math.max(...dp.map((x) => Math.abs(x))) * 1e-9, near * Math.hypot(...n2)) + eps;
  if (!dp.some((x) => x > s2) || !dp.some((x) => x < -s2)) { if (!dp.every((x) => Math.abs(x) <= s2)) return false; }
  if (dq.every((x) => Math.abs(x) <= s1) || dp.every((x) => Math.abs(x) <= s2)) return false; // coplanar
  const D = cross(n1, n2);
  // the stretch of the line D each triangle covers
  const span = (T, d) => {
    const proj = T.map((t) => dot(D, t));
    const ts = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if ((d[i] > 0 && d[j] < 0) || (d[i] < 0 && d[j] > 0)) ts.push(proj[i] + (proj[j] - proj[i]) * (d[i] / (d[i] - d[j])));
      else if (d[i] === 0) ts.push(proj[i]);
    }
    if (!ts.length) return null;
    return [Math.min(...ts), Math.max(...ts)];
  };
  const a = span(P, dp), b = span(Q, dq);
  if (!a || !b) return false;
  const tol = 1e-9 * (Math.abs(a[1]) + Math.abs(b[1]) + 1e-30);
  return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > tol;
}

/**
 * The triangles that cross another one they share no corner with (a mesh folded through itself). A grid of cells
 * finds the pairs worth testing. onStep(fraction) reports progress. -> Set of triangle numbers.
 */
export function selfIntersections(m, { onStep = null, limit = 2e7 } = {}) {
  const n = triCount(m);
  if (!n) return new Set();
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
  const cells = Math.max(1, Math.round(Math.cbrt(n) * 1.5));
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / cells || 1;
  const grid = new Map();
  const pt = (v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
  const boxes = new Float64Array(n * 6);
  for (let t = 0; t < n; t++) {
    const P = [pt(m.idx[t * 3]), pt(m.idx[t * 3 + 1]), pt(m.idx[t * 3 + 2])];
    for (let k = 0; k < 3; k++) { boxes[t * 6 + k] = Math.min(P[0][k], P[1][k], P[2][k]); boxes[t * 6 + 3 + k] = Math.max(P[0][k], P[1][k], P[2][k]); }
    const c0 = [0, 1, 2].map((k) => Math.floor((boxes[t * 6 + k] - lo[k]) / size)), c1 = [0, 1, 2].map((k) => Math.floor((boxes[t * 6 + 3 + k] - lo[k]) / size));
    for (let x = c0[0]; x <= c1[0]; x++) for (let y = c0[1]; y <= c1[1]; y++) for (let z = c0[2]; z <= c1[2]; z++) {
      const key = (x * 4096 + y) * 4096 + z;
      const l = grid.get(key);
      if (l) l.push(t); else grid.set(key, [t]);
    }
  }
  const bad = new Set();
  let work = 0, cellNo = 0;
  for (const [cellKey, l] of grid) {
    if (onStep && (++cellNo & 1023) === 0) onStep(cellNo / grid.size);
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = Math.min(l[i], l[j]), b = Math.max(l[i], l[j]);
      let apart = false;
      for (let k = 0; k < 3 && !apart; k++) if (boxes[a * 6 + 3 + k] < boxes[b * 6 + k] || boxes[b * 6 + 3 + k] < boxes[a * 6 + k]) apart = true;
      if (apart) continue;
      // a pair met in several cells is tested once: in the cell that holds the low corner of where their boxes overlap
      const ox = Math.floor((Math.max(boxes[a * 6], boxes[b * 6]) - lo[0]) / size), oy = Math.floor((Math.max(boxes[a * 6 + 1], boxes[b * 6 + 1]) - lo[1]) / size), oz = Math.floor((Math.max(boxes[a * 6 + 2], boxes[b * 6 + 2]) - lo[2]) / size);
      if ((ox * 4096 + oy) * 4096 + oz !== cellKey) continue;
      const ia = [m.idx[a * 3], m.idx[a * 3 + 1], m.idx[a * 3 + 2]], ib = [m.idx[b * 3], m.idx[b * 3 + 1], m.idx[b * 3 + 2]];
      if (ia.some((v) => ib.includes(v))) continue;
      if (++work > limit) return bad;
      if (trisCross(ia.map(pt), ib.map(pt))) { bad.add(a); bad.add(b); }
    }
  }
  return bad;
}
