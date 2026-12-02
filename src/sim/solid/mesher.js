// SIMULATION for parts: the solid mesh — the bodies' surface triangles (the kernel's display tessellation, with each
// triangle's face) into 10-node tetrahedra. Pure numbers: no DOM, no kernel.
//
// How: a grid of bricks whose lines fall on every flat face square to an axis (so plates, blocks and brackets keep
// their faces exactly), spaced by the element size, finer where it is asked (Local Refine) and on curved faces (holes,
// rounds: Curvature Refine). A brick whose middle is inside a body (rays along X counted through its triangles) is
// that body's; the outside corners of the bricks kept are pulled onto the nearest surface (none so far that a tet
// turns over), each brick cut into six tets, and the tets made quadratic, their edge middles on a curved face moved
// onto it. Where two bodies' bricks meet they share nodes (bonded), or each keeps its own and the pairs are listed for
// contacts that may part or slide.
//
//   meshBodies(bodies, settings, {onProgress}) -> {nodes, tets, mat, body, faces, pairs, info}
//     bodies   [{positions (Float32Array xyz), indices (Uint32Array), faceRanges (Int32Array [start, count] per face,
//               in index units), faceTypes?, material (index), keep?: false (a body that only shapes: an obstacle)}]
//     settings {size (in, the element size; 0 or missing: 1/10 of the model's size), curvature (true), refine:
//               [{lo, hi, size}] (boxes to mesh finer), contacts: [{a, b, kind}] (body indices; bonded by default)}
//     faces    the outside triangles (fea.js boundaryFaces) each with .body and .face (the body's face index)
//     info     {nodes, elements, size, cells, volume (meshed), volumeCad (the triangles'), snapped, ...}
//   pointsInside(body, points) -> Uint8Array                                 the ray count, for obstacle regions
import { quadratic, boundaryFaces, EDGES, GAUSS, gradients, elementX } from './fea.js';

const AX = [0, 1, 2];
// a tet the pull onto the surface leaves smaller than this share of its brick's own tet goes back (flat tets slow the solve)
export let SNAP_KEEP = 0.3;
export const setSnapKeep = (v) => { SNAP_KEEP = v; };
// (c1181s) the second fit lets a tet get this flat (of its brick's own): three corners of one brick on a round face (a
// row's step and the bricks either side) leave its corner there bent nearly straight, and a node held back by that
// left the surface a step inside
export let FIT_KEEP = 0.1;
export const setFitKeep = (v) => { FIT_KEEP = v; };

/** The volume a closed triangle mesh holds (the divergence theorem); its box. */
export function surfaceVolume(b) {
  const P = b.positions, I = b.indices;
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], c = 3 * I[t + 1], d = 3 * I[t + 2];
    v += P[a] * (P[c + 1] * P[d + 2] - P[c + 2] * P[d + 1]) - P[a + 1] * (P[c] * P[d + 2] - P[c + 2] * P[d]) + P[a + 2] * (P[c] * P[d + 1] - P[c + 1] * P[d]);
  }
  return Math.abs(v) / 6;
}
export function boxOf(bodies) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) { const P = b.positions; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { if (P[i + k] < lo[k]) lo[k] = P[i + k]; if (P[i + k] > hi[k]) hi[k] = P[i + k]; } }
  return { lo, hi };
}
/** Each triangle's face (index), from the per-face ranges. */
function triFaces(b) {
  const nt = b.indices.length / 3, out = new Int32Array(nt).fill(-1);
  const R = b.faceRanges || [];
  for (let f = 0; f * 2 < R.length; f++) { const s = R[2 * f], c = R[2 * f + 1]; if (s < 0) continue; for (let i = s / 3; i < (s + c) / 3; i++) out[i] = f; }
  return out;
}

// ------------------------------------------------------------------ the grid
/** The flat faces square to an axis: [coords per axis]; the curved faces' boxes and sizes. */
function features(bodies) {
  const planes = [[], [], []], curved = [];
  for (const b of bodies) {
    const P = b.positions, I = b.indices, R = b.faceRanges || [];
    for (let f = 0; f * 2 < R.length; f++) {
      const s = R[2 * f], c = R[2 * f + 1];
      if (s < 0 || !c) continue;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      let nrm = [0, 0, 0], area = 0;
      for (let i = s; i < s + c; i += 3) {
        const a = 3 * I[i], p = 3 * I[i + 1], q = 3 * I[i + 2];
        for (const o of [a, p, q]) for (let k = 0; k < 3; k++) { if (P[o + k] < lo[k]) lo[k] = P[o + k]; if (P[o + k] > hi[k]) hi[k] = P[o + k]; }
        const u = [P[p] - P[a], P[p + 1] - P[a + 1], P[p + 2] - P[a + 2]], v = [P[q] - P[a], P[q + 1] - P[a + 1], P[q + 2] - P[a + 2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        nrm = nrm.map((x, k) => x + n[k]); area += Math.hypot(...n) / 2;
      }
      const span = AX.map((k) => hi[k] - lo[k]);
      const flatAxis = AX.find((k) => span[k] < 1e-6 * Math.max(...span, 1e-9));
      const type = b.faceTypes?.[f];
      if (flatAxis !== undefined && (!type || type === 'PLANE')) planes[flatAxis].push((lo[flatAxis] + hi[flatAxis]) / 2);
      else if (type && type !== 'PLANE') {
        // a curved face's size: about its radius (the middle of its box's three spans, halved)
        const sorted = [...span].sort((x, y) => x - y);
        curved.push({ lo, hi, r: Math.max(sorted[1] / 2, 1e-4), area });
      }
    }
  }
  return { planes, curved };
}

/** Grid coordinates along one axis: the feature planes kept, each gap cut finer where the size asks. */
function axisLines(lo, hi, planes, sizeAt, minGap, minCells = 2) {
  const pts = [lo, hi, ...planes.filter((x) => x > lo - minGap && x < hi + minGap)].sort((a, b) => a - b);
  // merge planes closer than minGap (a sliver row of bricks is worse than a face a hair off)
  const keep = [];
  for (const x of pts) if (!keep.length || x - keep[keep.length - 1] > minGap) keep.push(x); else if (x === hi) keep[keep.length - 1] = hi;
  const out = [keep[0]];
  for (let k = 1; k < keep.length; k++) {
    const a = keep[k - 1], b = keep[k];
    // the number of bricks: the integral of 1 / size over the gap (sampled), at least one
    const N = 24;
    const cum = [0];
    for (let i = 0; i < N; i++) { const x = a + ((i + 0.5) * (b - a)) / N; cum.push(cum[i] + (b - a) / N / sizeAt(x)); }
    // (at least two bricks between two faces: one layer of tets bends too stiff)
    const cells = Math.max(minCells, Math.round(cum[N]));
    for (let c = 1; c < cells; c++) {
      // invert the cumulative count: where c / cells of it is reached
      const want = (c * cum[N]) / cells;
      let i = 0;
      while (i < N && cum[i + 1] < want) i++;
      const f = (want - cum[i]) / (cum[i + 1] - cum[i] || 1);
      out.push(a + ((i + f) * (b - a)) / N);
    }
    out.push(b);
  }
  return Float64Array.from(out);
}

// ------------------------------------------------------------------ inside: rays along X
/**
 * Which grid points (y, z pairs crossed with x stations) are inside a closed triangle mesh: for each (y, z) a ray along
 * +X through the triangles, crossings sorted, inside between odd and even. ys, zs: the ray positions; xs: the stations.
 * -> Uint8Array [ix + nx * (iy + ny * iz)].
 */
export function insideGrid(b, xs, ys, zs) {
  const nx = xs.length, ny = ys.length, nz = zs.length;
  const out = new Uint8Array(nx * ny * nz);
  const P = b.positions, I = b.indices;
  const hits = Array.from({ length: ny * nz }, () => []);
  // a nudge off the triangles' edges and corners (rays through them would count twice or not at all)
  const span = Math.max(ys[ny - 1] - ys[0], zs[nz - 1] - zs[0], 1);
  const ey = 1.37e-7 * span, ez = 2.11e-7 * span;
  const lowerIdx = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], c = 3 * I[t + 1], d = 3 * I[t + 2];
    const y0 = P[a + 1], y1 = P[c + 1], y2 = P[d + 1], z0 = P[a + 2], z1 = P[c + 2], z2 = P[d + 2];
    const ylo = Math.min(y0, y1, y2), yhi = Math.max(y0, y1, y2), zlo = Math.min(z0, z1, z2), zhi = Math.max(z0, z1, z2);
    const j0 = lowerIdx(ys, ylo - ey - 1e-12), k0 = lowerIdx(zs, zlo - ez - 1e-12);
    const den = (y1 - y0) * (z2 - z0) - (y2 - y0) * (z1 - z0);
    if (Math.abs(den) < 1e-30) continue;
    for (let j = j0; j < ny && ys[j] + ey <= yhi; j++) {
      const y = ys[j] + ey;
      for (let k = k0; k < nz && zs[k] + ez <= zhi; k++) {
        const z = zs[k] + ez;
        // barycentric in the YZ projection
        const u = ((y - y0) * (z2 - z0) - (y2 - y0) * (z - z0)) / den;
        const v = ((y1 - y0) * (z - z0) - (y - y0) * (z1 - z0)) / den;
        if (u < 0 || v < 0 || u + v > 1) continue;
        hits[j + ny * k].push(P[a] + u * (P[c] - P[a]) + v * (P[d] - P[a]));
      }
    }
  }
  for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const h = hits[j + ny * k];
    if (h.length < 2) continue;
    h.sort((p, q) => p - q);
    for (let s = 0; s + 1 < h.length; s += 2) {
      const i0 = lowerIdx(xs, h[s]), i1 = lowerIdx(xs, h[s + 1]);
      for (let i = i0; i < i1; i++) out[i + nx * (j + ny * k)] = 1;
    }
  }
  return out;
}

/** Points inside a body's surface: -> Uint8Array (rays along X, as insideGrid). */
export function pointsInside(b, points) {
  const out = new Uint8Array(points.length);
  points.forEach((p, i) => { out[i] = insideGrid(b, Float64Array.of(p[0]), Float64Array.of(p[1]), Float64Array.of(p[2]))[0]; });
  return out;
}

// ------------------------------------------------------------------ nearest points on the surface
/** A bucket grid of all bodies' triangles for nearest-point questions. */
function triIndex(bodies, cell) {
  const tris = [];
  bodies.forEach((b, bi) => {
    const tf = triFaces(b);
    for (let t = 0; t < b.indices.length; t += 3) tris.push({ b: bi, t, f: tf[t / 3] });
  });
  const key = (i, j, k) => `${i},${j},${k}`;
  const map = new Map();
  for (let n = 0; n < tris.length; n++) {
    const { b, t } = tris[n], P = bodies[b].positions, I = bodies[b].indices;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let s = 0; s < 3; s++) for (let k = 0; k < 3; k++) { const v = P[3 * I[t + s] + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    for (let i = Math.floor(lo[0] / cell); i <= Math.floor(hi[0] / cell); i++) for (let j = Math.floor(lo[1] / cell); j <= Math.floor(hi[1] / cell); j++) for (let k = Math.floor(lo[2] / cell); k <= Math.floor(hi[2] / cell); k++) {
      const kk = key(i, j, k);
      let l = map.get(kk);
      if (!l) map.set(kk, (l = []));
      l.push(n);
    }
  }
  // each triangle's unit normal (for a face that must lie along the surface it is matched to)
  const tnrm = new Float64Array(3 * tris.length);
  tris.forEach(({ b, t }, n) => {
    const P = bodies[b].positions, I = bodies[b].indices, a = 3 * I[t], c = 3 * I[t + 1], d = 3 * I[t + 2];
    const u = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], v = [P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]];
    const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], l = Math.hypot(x, y, z) || 1;
    tnrm[3 * n] = x / l; tnrm[3 * n + 1] = y / l; tnrm[3 * n + 2] = z / l;
  });
  /**
   * The nearest surface point within `reach` of p: {p, d, b, f, nrm (the triangle's normal)} or null. With `along` (a unit normal), only triangles
   * that lie within 60 degrees of it count (either way round), so a mesh face at a round bar's end is not matched to
   * the round side a hair nearer, nor the side's faces to the end.
   */
  const nearest = (p, reach, onlyBody = -1, along = null, onlyFace = -1) => {
    let best = null;
    const r = Math.ceil(reach / cell);
    const ci = AX.map((k) => Math.floor(p[k] / cell));
    const seen = new Set();
    for (let i = ci[0] - r; i <= ci[0] + r; i++) for (let j = ci[1] - r; j <= ci[1] + r; j++) for (let k = ci[2] - r; k <= ci[2] + r; k++) {
      const l = map.get(key(i, j, k));
      if (!l) continue;
      for (const n of l) {
        if (seen.has(n)) continue;
        seen.add(n);
        const tr = tris[n];
        if (onlyBody >= 0 && tr.b !== onlyBody) continue;
        if (onlyFace >= 0 && tr.b * 65536 + tr.f !== onlyFace) continue;
        if (along && Math.abs(along[0] * tnrm[3 * n] + along[1] * tnrm[3 * n + 1] + along[2] * tnrm[3 * n + 2]) < 0.5) continue;
        const P = bodies[tr.b].positions, I = bodies[tr.b].indices;
        const q = closestOnTri(p, P, 3 * I[tr.t], 3 * I[tr.t + 1], 3 * I[tr.t + 2]);
        const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (d <= reach && (!best || d < best.d)) best = { p: q, d, b: tr.b, f: tr.f, nrm: [tnrm[3 * n], tnrm[3 * n + 1], tnrm[3 * n + 2]] };
      }
    }
    return best;
  };
  return { nearest };
}
/** The nearest point of triangle (a, b, c) to p (Ericson's regions). */
function closestOnTri(p, P, ia, ib, ic) {
  const a = [P[ia], P[ia + 1], P[ia + 2]], b = [P[ib], P[ib + 1], P[ib + 2]], c = [P[ic], P[ic + 1], P[ic + 2]];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dt = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dt(ab, ap), d2 = dt(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dt(ab, bp), d4 = dt(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]; }
  const cp = sub(p, c), d5 = dt(ab, cp), d6 = dt(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

const tetVol = (N, a, b, c, d) => {
  const ax = N[3 * b] - N[3 * a], ay = N[3 * b + 1] - N[3 * a + 1], az = N[3 * b + 2] - N[3 * a + 2];
  const bx = N[3 * c] - N[3 * a], by = N[3 * c + 1] - N[3 * a + 1], bz = N[3 * c + 2] - N[3 * a + 2];
  const cx = N[3 * d] - N[3 * a], cy = N[3 * d + 1] - N[3 * a + 1], cz = N[3 * d + 2] - N[3 * a + 2];
  return (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
};
// a brick's six tets: the paths from its corner (0,0,0) to (1,1,1) one axis at a time (every brick split the same
// way, so neighbours share faces)
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/**
 * The default element size: a twentieth of the model's largest span or a third of its thinnest (three bricks through a
 * plate's thickness), whichever is less — but not so small that the bricks pass about 40,000.
 */
export function autoSize(bodies) {
  const { lo, hi } = boxOf(bodies);
  const vol = bodies.reduce((s, b) => s + surfaceVolume(b), 0);
  const thin = Math.min(...bodies.map((b) => { const bb = boxOf([b]); return Math.min(...AX.map((k) => bb.hi[k] - bb.lo[k])); }));
  const span = AX.map((k) => hi[k] - lo[k]);
  return Math.max(Math.min(Math.max(...span) / 20, thin / 3), Math.cbrt(vol / 40000));
}

// ------------------------------------------------------------------ the mesh
export function meshBodies(bodies, settings = {}, { onProgress } = {}) {
  const prog = onProgress || (() => {});
  if (!bodies.length) throw new Error('No bodies to mesh');
  const box = boxOf(bodies);
  const span = AX.map((k) => box.hi[k] - box.lo[k]);
  const diag = Math.hypot(...span);
  const h = settings.size > 0 ? settings.size : autoSize(bodies);
  const feat = features(bodies);
  const refine = [...(settings.refine || [])];
  if (settings.curvature !== false) {
    // a curved face: bricks about an eighth of its half turn (pi r / 8)
    for (const c of feat.curved) refine.push({ lo: c.lo, hi: c.hi, size: Math.min(h, (Math.PI * c.r) / 8) });
  }
  // a finer size runs the length of the grid (its lines go all the way across): no finer than a quarter of the size, so
  // the bricks far from it are at most four times longer than wide (the solve slows badly past that)
  for (const r of refine) r.size = Math.max(h / 4, r.size);
  const minGap = Math.max(1e-4, h / 40);
  const lines = AX.map((k) => {
    const bands = refine.filter((r) => r.size < h);
    // the size at x along axis k: the finest band's, growing by half the distance from it
    const sizeAt = (x) => {
      let s = h;
      for (const r of bands) {
        const d = x < r.lo[k] ? r.lo[k] - x : x > r.hi[k] ? x - r.hi[k] : 0;
        s = Math.min(s, r.size + 0.5 * d);
      }
      return s;
    };
    return axisLines(box.lo[k], box.hi[k], feat.planes[k], sizeAt, minGap);
  });
  const [gx, gy, gz] = lines;
  const nx = gx.length - 1, ny = gy.length - 1, nz = gz.length - 1;
  const cells = nx * ny * nz;
  if (cells > 2.5e6) throw new Error(`The element size makes ${Math.round(cells / 1000)} thousand bricks: make it larger`);
  prog('Finding the inside', 0);
  const mid = (g) => Float64Array.from({ length: g.length - 1 }, (_, i) => (g[i] + g[i + 1]) / 2);
  const cx = mid(gx), cy = mid(gy), cz = mid(gz);
  // each brick's body: the first body whose surface holds its middle (-1 none)
  const owner = new Int16Array(cells).fill(-1);
  bodies.forEach((b, bi) => {
    const ins = insideGrid(b, cx, cy, cz);
    for (let i = 0; i < cells; i++) if (ins[i] && owner[i] < 0) owner[i] = bi;
    prog('Finding the inside', (bi + 1) / bodies.length);
  });
  // obstacle-only bodies take no bricks
  for (let i = 0; i < cells; i++) if (owner[i] >= 0 && bodies[owner[i]].keep === false) owner[i] = -1;
  const cid = (i, j, k) => i + nx * (j + ny * k);
  const gid = (i, j, k) => i + (nx + 1) * (j + (ny + 1) * k);
  // contacts that keep their own nodes (not bonded)
  const apart = new Map();
  for (const c of settings.contacts || []) if (c.kind && c.kind !== 'bonded') apart.set(`${Math.min(c.a, c.b)}:${Math.max(c.a, c.b)}`, c.kind);
  // nodes: a grid point used by a kept brick; a grid point shared by two bodies that are apart gets one node a body
  const nodeOf = new Map(); // `${gridId}:${owner or -1 for shared}` -> node
  const coords = [];
  const nodeBody = []; // the body a node belongs to when split; -1 shared
  const grid = [];
  const nodeFor = (g, bi, splitBodies) => {
    const own = splitBodies.has(bi) ? bi : -1;
    const key = own < 0 ? g : -(g * 64 + own + 1);
    let n = nodeOf.get(key);
    if (n === undefined) {
      n = coords.length / 3;
      nodeOf.set(key, n);
      const i = g % (nx + 1), j = Math.floor(g / (nx + 1)) % (ny + 1), k = Math.floor(g / ((nx + 1) * (ny + 1)));
      coords.push(gx[i], gy[j], gz[k]);
      nodeBody.push(own); grid.push(g);
    }
    return n;
  };
  // which bodies use each grid point (for the splits and the outside test)
  const users = new Map();
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const o = owner[cid(i, j, k)];
    if (o < 0) continue;
    for (let c = 0; c < 8; c++) {
      const g = gid(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
      let u = users.get(g);
      if (!u) users.set(g, (u = new Set()));
      u.add(o);
    }
  }
  // a grid point between two bodies that are apart: each body its own node
  const splitAt = (g) => {
    const u = users.get(g);
    const out = new Set();
    if (!u || u.size < 2) return out;
    const list = [...u].sort((a, b) => a - b);
    for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) if (apart.has(`${list[p]}:${list[q]}`)) { out.add(list[q]); }
    return out;
  };
  const tets = [], tetBody = [];
  const tetCell = []; // --- c117g --- each tet's brick (generative design's manufacturing filters work brick by brick)
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const o = owner[cid(i, j, k)];
    if (o < 0) continue;
    const corner = (di, dj, dk) => { const g = gid(i + di, j + dj, k + dk); return nodeFor(g, o, splitAt(g)); };
    for (const pm of PERMS) {
      const c = [0, 0, 0];
      const pts = [corner(0, 0, 0)];
      for (const ax of pm) { c[ax] = 1; pts.push(corner(c[0], c[1], c[2])); }
      tets.push(pts); tetBody.push(o); tetCell.push(cid(i, j, k));
    }
  }
  if (!tets.length) throw new Error('The element size is too large for the part: no brick fell inside it. Make the size smaller');
  prog('Fitting the surface', 0);
  const N = Float64Array.from(coords);
  const nn = N.length / 3;
  // the outside corners: grid points used by a kept brick and next to a brick of no body (or the grid's edge)
  const outside = new Uint8Array(nn);
  for (let n = 0; n < nn; n++) {
    const g = grid[n], i = g % (nx + 1), j = Math.floor(g / (nx + 1)) % (ny + 1), k = Math.floor(g / ((nx + 1) * (ny + 1)));
    for (let c = 0; c < 8 && !outside[n]; c++) {
      const ci = i - (c & 1), cj = j - ((c >> 1) & 1), ck = k - ((c >> 2) & 1);
      if (ci < 0 || cj < 0 || ck < 0 || ci >= nx || cj >= ny || ck >= nz || owner[cid(ci, cj, ck)] < 0) outside[n] = 1;
    }
  }
  // the local brick size at a node (its shortest neighbouring gap): how far it may be pulled
  const gapAt = (n) => {
    const g = grid[n], i = g % (nx + 1), j = Math.floor(g / (nx + 1)) % (ny + 1), k = Math.floor(g / ((nx + 1) * (ny + 1)));
    const near = (arr, t) => Math.min(t > 0 ? arr[t] - arr[t - 1] : Infinity, t < arr.length - 1 ? arr[t + 1] - arr[t] : Infinity);
    return Math.min(near(gx, i), near(gy, j), near(gz, k));
  };
  const idx = triIndex(bodies.filter((b) => b.keep !== false).length === bodies.length ? bodies : bodies, h);
  const home = Float64Array.from(N);
  const pulled = new Int32Array(nn).fill(-1); // the body face a node was pulled onto (body * 65536 + face)
  let snapped = 0;
  for (let n = 0; n < nn; n++) {
    if (!outside[n]) continue;
    const reach = 0.45 * gapAt(n);
    const q = idx.nearest([N[3 * n], N[3 * n + 1], N[3 * n + 2]], reach, nodeBody[n] >= 0 ? nodeBody[n] : -1);
    if (!q) continue;
    N[3 * n] = q.p[0]; N[3 * n + 1] = q.p[1]; N[3 * n + 2] = q.p[2];
    pulled[n] = q.b * 65536 + Math.max(0, q.f);
    snapped++;
  }
  // a tet squashed or turned over by the pull: its nodes go back halfway, then home
  const T = Uint32Array.from(tets.flat());
  const nt = T.length / 4;
  const vol0 = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    let v = tetVol(home, T[4 * t], T[4 * t + 1], T[4 * t + 2], T[4 * t + 3]);
    if (v < 0) { const s = T[4 * t + 1]; T[4 * t + 1] = T[4 * t + 2]; T[4 * t + 2] = s; v = -v; }
    vol0[t] = v;
  }
  for (let pass = 0; pass < 6; pass++) {
    let bad = 0;
    for (let t = 0; t < nt; t++) {
      const v = tetVol(N, T[4 * t], T[4 * t + 1], T[4 * t + 2], T[4 * t + 3]);
      if (v > SNAP_KEEP * vol0[t]) continue;
      bad++;
      for (let s = 0; s < 4; s++) {
        const n = T[4 * t + s];
        if (pulled[n] < 0) continue;
        const f = pass < 3 ? 0.5 : 1;
        for (let k = 0; k < 3; k++) N[3 * n + k] = N[3 * n + k] + f * (home[3 * n + k] - N[3 * n + k]);
        if (f === 1) { pulled[n] = -1; snapped--; }
      }
    }
    if (!bad) break;
  }
  // --- c1181s --- the outside corners the first pull left short of the surface (a brick row's step on a round face sits
  // up to most of a brick inside it): the inside nodes near them eased toward their neighbours' middle to make room,
  // then each pulled the rest of the way, as far as no tet around it gets flatter than FIT_KEEP of its brick's own.
  // A round bar whose surface stayed a step inside lost a tenth of its section and got softer the finer the mesh.
  // which of the 8 bricks around a node are empty (no body's, or past the grid): bit c is the brick at (i - 1 + (c & 1),
  // j - 1 + (c >> 1 & 1), k - 1 + (c >> 2 & 1))
  const emptyMask = (n) => {
    const g = grid[n], i = g % (nx + 1), j = Math.floor(g / (nx + 1)) % (ny + 1), k = Math.floor(g / ((nx + 1) * (ny + 1)));
    let m = 0;
    for (let c = 0; c < 8; c++) {
      const ci = i - 1 + (c & 1), cj = j - 1 + ((c >> 1) & 1), ck = k - 1 + ((c >> 2) & 1);
      if (ci < 0 || cj < 0 || ck < 0 || ci >= nx || cj >= ny || ck >= nz || owner[cid(ci, cj, ck)] < 0) m |= 1 << c;
    }
    return m;
  };
  const curvedKey = new Set();
  bodies.forEach((b, bi) => (b.faceTypes || []).forEach((t, f) => { if (t && t !== 'PLANE') curvedKey.add(bi * 65536 + f); }));
  if (settings.fit !== false) snapped += fitSurface(N, T, vol0, { outside, pulled, nodeBody, gapAt, idx, users, grid, nn, emptyMask, curvedKey });
  // tets that are still flat (a sliver no pull made): dropped would leave holes, so they stay; count them
  let slivers = 0;
  for (let t = 0; t < nt; t++) if (tetVol(N, T[4 * t], T[4 * t + 1], T[4 * t + 2], T[4 * t + 3]) <= 1e-12 * vol0[t]) slivers++;
  if (slivers) throw new Error('The mesh came out with flat elements: try another element size');
  prog('Quadratic elements', 0.6);
  const q = quadratic(N, T);
  const nq = q.nodes.length / 3;
  // edge middles between two nodes pulled onto the same curved face: onto that face too (when the move is small)
  const curvedFace = new Set();
  bodies.forEach((b, bi) => (b.faceTypes || []).forEach((t, f) => { if (t && t !== 'PLANE') curvedFace.add(bi * 65536 + f); }));
  const ne = nt;
  const moved = [];
  // (c1181s) only an edge on the outside (on a tet face no other tet shares): an edge between two surface nodes that
  // runs through the inside stays straight
  const outerEdge = new Set();
  {
    const seen = new Map();
    for (let e = 0; e < ne; e++) for (const f of [[0, 1, 2], [0, 1, 3], [1, 2, 3], [0, 2, 3]]) {
      const c = f.map((k) => q.tets[10 * e + k]).sort((x, y) => x - y);
      const key = `${c[0]},${c[1]},${c[2]}`;
      seen.set(key, seen.has(key) ? null : c);
    }
    for (const c of seen.values()) if (c) for (const [x, y] of [[0, 1], [1, 2], [0, 2]]) outerEdge.add(c[x] * 4294967296 + c[y]);
  }
  for (let e = 0; e < ne; e++) EDGES.forEach(([i, j], s) => {
    const a = q.tets[10 * e + i], b = q.tets[10 * e + j], m = q.tets[10 * e + 4 + s];
    if (m < nn) return;
    if (pulled[a] < 0 || pulled[a] !== pulled[b] || !curvedFace.has(pulled[a])) return;
    if (moved[m] !== undefined) return;
    if (!outerEdge.has(Math.min(a, b) * 4294967296 + Math.max(a, b))) return;
    const p = [q.nodes[3 * m], q.nodes[3 * m + 1], q.nodes[3 * m + 2]];
    const L = Math.hypot(q.nodes[3 * a] - q.nodes[3 * b], q.nodes[3 * a + 1] - q.nodes[3 * b + 1], q.nodes[3 * a + 2] - q.nodes[3 * b + 2]);
    const hit = idx.nearest(p, 0.2 * L, Math.floor(pulled[a] / 65536), null, pulled[a]);
    if (!hit) return;
    moved[m] = p;
    q.nodes[3 * m] = hit.p[0]; q.nodes[3 * m + 1] = hit.p[1]; q.nodes[3 * m + 2] = hit.p[2];
  });
  // an edge middle pulled onto a curve can turn a tet over at its corners or its points: put such a tet's middles back
  const CHECK_L = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], ...GAUSS];
  const MID_KEEP = 0.25;
  for (let pass = 0; pass < 4; pass++) {
    let bad = 0;
    for (let e = 0; e < ne; e++) {
      const X = elementX(q, e);
      // (c1181s) nor bent so far that its corners or points have under a quarter of its mean (a tet the fit left flat
      // with a bowed edge gave a round bar's twist 9 times the stress)
      const dets = CHECK_L.map((L) => gradients(X, L).det);
      const mean = (dets[4] + dets[5] + dets[6] + dets[7]) / 4;
      if (dets.every((d) => d > MID_KEEP * mean)) continue;
      for (let k = 4; k < 10; k++) {
        const m = q.tets[10 * e + k], was = moved[m];
        if (!was) continue;
        q.nodes[3 * m] = was[0]; q.nodes[3 * m + 1] = was[1]; q.nodes[3 * m + 2] = was[2];
        moved[m] = undefined;
        bad++;
      }
    }
    if (!bad) break;
  }
  const mat = Uint8Array.from(tetBody.map((b) => bodies[b].material || 0));
  const bodyOf = Uint16Array.from(tetBody);
  const mesh = { nodes: q.nodes, tets: q.tets, mat, body: bodyOf };
  prog('Outside faces', 0.8);
  // the outside triangles, each with its body and its face (the nearest triangle's face, at its middle)
  const faces = boundaryFaces(mesh);
  const tetOfFace = faceOwners(mesh);
  for (const f of faces) {
    const key = [f.n[0], f.n[1], f.n[2]].sort((x, y) => x - y).join(',');
    const e = tetOfFace.get(key);
    f.body = e >= 0 ? bodyOf[e] : -1;
    // (c1181s) the nearest face that lies the same way (a face near a round bar's end lies along the side, not the end:
    // the end's pressure pushed the side in), unless one that does not is much nearer (a step left off a round face)
    const reachF = Math.max(h, diag * 0.01);
    const any = idx.nearest(f.centre, reachF, f.body);
    const lies = (x) => Math.abs(x.nrm[0] * f.normal[0] + x.nrm[1] * f.normal[1] + x.nrm[2] * f.normal[2]) >= 0.5;
    const same = any && (lies(any) ? any : idx.nearest(f.centre, reachF, f.body, f.normal));
    const hit = same && same.d <= any.d + 0.25 * h ? same : any;
    f.face = hit ? hit.f : -1;
    if (!hit || hit.d > 0.5 * h) f.inner = true; // a face between bodies apart, or inside a gap: not on the part's surface
  }
  // contact pairs: nodes at the same spot that belong to two bodies apart, with the direction from the first into the second
  const pairs = [];
  if (apart.size) {
    const at = new Map();
    for (let n = 0; n < nq; n++) {
      const key = `${Math.round(q.nodes[3 * n] * 1e6)},${Math.round(q.nodes[3 * n + 1] * 1e6)},${Math.round(q.nodes[3 * n + 2] * 1e6)}`;
      let l = at.get(key);
      if (!l) at.set(key, (l = []));
      l.push(n);
    }
    // each node's body (the tets that use it)
    const nb = new Int16Array(nq).fill(-1);
    for (let e = 0; e < ne; e++) for (let s = 0; s < 10; s++) nb[q.tets[10 * e + s]] = bodyOf[e];
    const found = [];
    for (const l of at.values()) {
      if (l.length < 2) continue;
      for (let p = 0; p < l.length; p++) for (let r = p + 1; r < l.length; r++) {
        let a = l[p], b = l[r];
        if (nb[a] > nb[b]) [a, b] = [b, a];
        const kind = apart.get(`${nb[a]}:${nb[b]}`);
        if (kind) found.push({ a, b, kind });
      }
    }
    // a direction for each pair: from the first body's faces on the touching face (every corner paired), at that node
    const paired = new Set(found.map((x) => x.a));
    const nrm = new Map();
    for (const f of faces) {
      if (!f.n.slice(0, 3).every((n) => paired.has(n))) continue;
      for (const n of f.n) { const v = nrm.get(n) || [0, 0, 0]; nrm.set(n, v.map((x, k) => x + f.normal[k] * f.area)); }
    }
    for (const x of found) {
      const v = nrm.get(x.a) || [0, 0, 1], len = Math.hypot(...v) || 1;
      pairs.push({ a: x.a, b: x.b, n: v.map((y) => y / len), kind: x.kind });
    }
  }
  const volume = tetsVolume(mesh);
  const volumeCad = bodies.filter((b) => b.keep !== false).reduce((s, b) => s + surfaceVolume(b), 0);
  prog('Done', 1);
  return {
    ...mesh, faces: faces.filter((f) => !f.inner), pairs,
    // --- c117g --- the brick grid: its lines on each axis and each tet's brick (i + nx (j + ny k))
    grid: { gx: Float64Array.from(gx), gy: Float64Array.from(gy), gz: Float64Array.from(gz), cell: Int32Array.from(tetCell) },
    info: { nodes: nq, elements: ne, size: h, cells, bricks: nt / 6, volume, volumeCad, snapped, grid: [nx, ny, nz] },
  };
}

/**
 * The second fit (c1181s): outside nodes left off the surface pulled onto it, inside nodes eased to make room, each move
 * kept only while every tet around the node keeps FIT_KEEP of its brick's volume. -> how many more nodes reached it.
 */
function fitSurface(N, T, vol0, { outside, pulled, nodeBody, gapAt, idx, users, grid, nn, emptyMask, curvedKey }) {
  const nt = T.length / 4;
  // the tets at each node, and each node's neighbours along the tets' edges
  const deg = new Int32Array(nn + 1);
  for (let i = 0; i < T.length; i++) deg[T[i] + 1]++;
  for (let n = 0; n < nn; n++) deg[n + 1] += deg[n];
  const at = new Int32Array(T.length), fill = deg.slice(0, nn);
  for (let t = 0; t < nt; t++) for (let s = 0; s < 4; s++) at[fill[T[4 * t + s]]++] = t;
  const okAround = (n) => {
    for (let i = deg[n]; i < deg[n + 1]; i++) {
      const t = at[i];
      if (tetVol(N, T[4 * t], T[4 * t + 1], T[4 * t + 2], T[4 * t + 3]) <= FIT_KEEP * vol0[t]) return false;
    }
    return true;
  };
  /** Move node n toward q by the largest of the shares that keeps its tets: -> the share moved (0 none). */
  const tryMove = (n, q, shares) => {
    const p0 = [N[3 * n], N[3 * n + 1], N[3 * n + 2]];
    for (const f of shares) {
      for (let k = 0; k < 3; k++) N[3 * n + k] = p0[k] + f * (q[k] - p0[k]);
      if (okAround(n)) return f;
    }
    for (let k = 0; k < 3; k++) N[3 * n + k] = p0[k];
    return 0;
  };
  // inside nodes that may ease: not on the outside, inside one body only (a bonded seam between two bodies stays put),
  // and next to an outside node (the rest of the grid stays square)
  const nearOut = new Uint8Array(nn);
  for (let t = 0; t < nt; t++) {
    let o = false;
    for (let s = 0; s < 4; s++) if (outside[T[4 * t + s]]) o = true;
    if (o) for (let s = 0; s < 4; s++) nearOut[T[4 * t + s]] = 1;
  }
  const mayEase = (n) => nearOut[n] && !outside[n] && (users.get(grid[n])?.size || 0) < 2;
  const nbrMemo = new Map();
  const nbrs = (n) => {
    let s = nbrMemo.get(n);
    if (s) return s;
    s = new Set();
    for (let i = deg[n]; i < deg[n + 1]; i++) { const t = at[i]; for (let k = 0; k < 4; k++) if (T[4 * t + k] !== n) s.add(T[4 * t + k]); }
    nbrMemo.set(n, s);
    return s;
  };
  let more = 0;
  // where an outside node belongs on the surface: toward its empty bricks (their mean direction), on a face that lies
  // that way. A node on a flat face square to an axis (the end of a round bar) keeps to that face's plane and goes to
  // its edge with the round side when a brick beside it in that plane is empty (the end's rim).
  // the flat faces square to an axis a node is on (all its bricks one side of it empty, and a flat face there): [[axis,
  // side, face key]], worked out once (a node keeps to them)
  const keepMemo = new Map();
  const keepOf = (n) => {
    let keep = keepMemo.get(n);
    if (keep) return keep;
    keep = [];
    const p = [N[3 * n], N[3 * n + 1], N[3 * n + 2]];
    const eps = 1e-6 * gapAt(n), body = nodeBody[n] >= 0 ? nodeBody[n] : -1;
    const m = emptyMask(n);
    for (let k = 0; k < 3; k++) for (const side of [0, 1]) {
      let all = true;
      for (let c = 0; c < 8 && all; c++) if (((c >> k) & 1) === side && !(m & (1 << c))) all = false;
      if (!all) continue;
      const e = [0, 0, 0]; e[k] = 1;
      // on the plane of a flat face that lies square to the axis (a corner past the end of a round bar is on the end's
      // plane, though off the end itself); a round face that lies this way here is no plane to keep to
      const on = idx.nearest(p, gapAt(n), body, e);
      if (on && Math.abs(on.nrm[k]) > 0.9999 && Math.abs(on.p[k] - p[k]) <= 2 * eps + 1e-9 && !curvedKey.has(on.b * 65536 + Math.max(0, on.f))) keep.push([k, side, on.b * 65536 + Math.max(0, on.f)]);
    }
    keepMemo.set(n, keep);
    return keep;
  };
  const offAt = (n) => {
    const p = [N[3 * n], N[3 * n + 1], N[3 * n + 2]];
    const g = gapAt(n), eps = 1e-6 * g, body = nodeBody[n] >= 0 ? nodeBody[n] : -1;
    const m = emptyMask(n);
    const keep = keepOf(n);
    const d = [0, 0, 0];
    for (let c = 0; c < 8; c++) {
      if (!(m & (1 << c))) continue;
      if (keep.some(([k, side]) => ((c >> k) & 1) === side)) continue;
      for (let k = 0; k < 3; k++) d[k] += ((c >> k) & 1) ? 1 : -1;
    }
    for (const [k] of keep) d[k] = 0;
    const dl = Math.hypot(...d);
    if (!(dl > 0)) return null;
    const dir = d.map((x) => x / dl);
    let q = idx.nearest(p, 0.9 * g, body, dir);
    if (!q) return null;
    if (keep.length) {
      // back onto the flat face's plane, and once more onto the round face from there
      const fix = (x) => { for (const [k] of keep) x[k] = p[k]; return x; };
      const q1 = fix([...q.p]);
      const q2 = idx.nearest(q1, 0.9 * g, body, dir, q.b * 65536 + Math.max(0, q.f));
      q = { ...q, p: fix(q2 ? [...q2.p] : q1) };
      q.d = Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]);
    }
    return q.d > eps ? q : null;
  };
  // the outside's nodes along its edges (the corner tets' faces no other tet shares)
  const outNbrs = new Map();
  {
    const seen = new Map();
    for (let t = 0; t < nt; t++) for (const f of [[0, 1, 2], [0, 1, 3], [1, 2, 3], [0, 2, 3]]) {
      const c = f.map((k) => T[4 * t + k]).sort((x, y) => x - y);
      const key = `${c[0]},${c[1]},${c[2]}`;
      seen.set(key, seen.has(key) ? null : c);
    }
    const link = (a, b) => { let l = outNbrs.get(a); if (!l) outNbrs.set(a, (l = new Set())); l.add(b); };
    for (const c of seen.values()) if (c) for (const [x, y] of [[0, 1], [1, 2], [0, 2]]) { link(c[x], c[y]); link(c[y], c[x]); }
  }
  /**
   * A node on a round face slid along it toward its outside neighbours' middle (two nodes the pull put almost on one
   * spot, a row's step and its corner, spread apart), kept on the face and on any flat face it is on.
   */
  const slide = (n) => {
    const ns = outNbrs.get(n);
    if (!ns || pulled[n] < 0 || !curvedKey.has(pulled[n])) return;
    const m = [0, 0, 0];
    for (const j of ns) for (let k = 0; k < 3; k++) m[k] += N[3 * j + k] / ns.size;
    const keep = keepOf(n);
    for (const [k] of keep) m[k] = N[3 * n + k];
    const g = gapAt(n);
    const q = idx.nearest(m, g, nodeBody[n] >= 0 ? nodeBody[n] : -1, null, pulled[n]);
    if (!q) return;
    for (const [k] of keep) q.p[k] = N[3 * n + k];
    if (Math.hypot(q.p[0] - N[3 * n], q.p[1] - N[3 * n + 1], q.p[2] - N[3 * n + 2]) < 1e-6 * g) return;
    const was = [N[3 * n], N[3 * n + 1], N[3 * n + 2]];
    // half way (the neighbours move too), and back onto the face
    if (!tryMove(n, q.p, [0.5])) return;
    const r = idx.nearest([N[3 * n], N[3 * n + 1], N[3 * n + 2]], g, -1, null, pulled[n]);
    if (r) { for (const [k] of keep) r.p[k] = N[3 * n + k]; if (!tryMove(n, r.p, [1])) for (let k = 0; k < 3; k++) N[3 * n + k] = was[k]; }
  };
  for (let round = 0; round < 6; round++) {
    // the outside nodes still off the surface (none on a part of flat faces square to the axes: its mesh is left as it
    // was, the grid's lines on its faces and on the seams between bodies)
    const off = [];
    for (let n = 0; n < nn; n++) if (outside[n] && offAt(n)) off.push(n);
    if (!off.length) break;
    // ease the inside nodes beside them toward their neighbours' middle
    const near = new Set();
    for (const n of off) for (const j of nbrs(n)) near.add(j);
    for (const n of near) {
      if (!mayEase(n)) continue;
      const m = [0, 0, 0];
      const ns = nbrs(n);
      for (const j of ns) for (let k = 0; k < 3; k++) m[k] += N[3 * j + k] / ns.size;
      tryMove(n, m, [0.5, 0.25]);
    }
    // the nodes on round faces spread along them
    if (round) for (let n = 0; n < nn; n++) if (outside[n]) slide(n);
    // pull them the rest of the way
    let moved = 0;
    for (const n of off) {
      const q = offAt(n);
      if (!q) continue;
      const f = tryMove(n, q.p, [1, 0.75, 0.5, 0.25]);
      if (!f) continue;
      moved++;
      if (f === 1) { if (pulled[n] < 0) more++; pulled[n] = q.b * 65536 + Math.max(0, q.f); }
      else {
        // part way: on the flat face it keeps to, if any, else on none
        const keep = keepOf(n);
        if (pulled[n] >= 0) more--;
        pulled[n] = keep.length ? keep[0][2] : -1;
        if (pulled[n] >= 0) more++;
      }
    }
    if (!moved && round) break;
  }
  return more;
}

function faceOwners(mesh) {
  const ne = mesh.tets.length / 10, m = new Map();
  const F = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [0, 3, 2]];
  for (let e = 0; e < ne; e++) for (const f of F) {
    const key = f.map((k) => mesh.tets[10 * e + k]).sort((x, y) => x - y).join(',');
    m.set(key, m.has(key) ? -1 : e);
  }
  return m;
}

function tetsVolume(mesh) {
  const ne = mesh.tets.length / 10;
  let v = 0;
  for (let e = 0; e < ne; e++) v += tetVol(mesh.nodes, mesh.tets[10 * e], mesh.tets[10 * e + 1], mesh.tets[10 * e + 2], mesh.tets[10 * e + 3]);
  return v;
}
