// Shape Optimization's shape: the optimizer's densities (one a tet) as a smooth closed surface — the densities at the
// nodes (each node the mean of its tets', then evened with its neighbours), the surface where they cross the
// threshold (marching tetrahedra on the corner tets), closed where the kept material meets the part's own outside
// faces, welded and smoothed (Taubin: shrink-free). Then a binary STL, the mesh data the Promote step hands over (a
// mesh body for Convert Mesh to make solid). Pure numbers.
//
//   nodeDensity(mesh, density, {passes}) -> Float64Array (a corner node; others 0)
//   shapeSurface(mesh, density, {threshold, smooth, faces}) -> {positions: Float32Array, indices: Uint32Array, volume, area}
//   stlBinary({positions, indices}, name) -> Uint8Array
//   shapeVolumeAt(mesh, density, threshold) -> the kept volume's share at a threshold (the results' slider)

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Densities at the corner nodes: the mean of the tets that use each, evened with the neighbours `passes` times. */
export function nodeDensity(mesh, density, { passes = 1 } = {}) {
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  let d = new Float64Array(nn);
  const cnt = new Float64Array(nn);
  for (let e = 0; e < ne; e++) for (let a = 0; a < 4; a++) { const n = mesh.tets[10 * e + a]; d[n] += density[e]; cnt[n]++; }
  for (let n = 0; n < nn; n++) if (cnt[n]) d[n] /= cnt[n];
  for (let p = 0; p < passes; p++) {
    // each tet's mean of its corners, then back to the nodes
    const te = new Float64Array(ne);
    for (let e = 0; e < ne; e++) { let s = 0; for (let a = 0; a < 4; a++) s += d[mesh.tets[10 * e + a]]; te[e] = s / 4; }
    const nd = new Float64Array(nn);
    for (let e = 0; e < ne; e++) for (let a = 0; a < 4; a++) nd[mesh.tets[10 * e + a]] += te[e];
    for (let n = 0; n < nn; n++) if (cnt[n]) nd[n] /= cnt[n];
    d = nd;
  }
  return d;
}

/** The kept volume's share at a threshold: each tet counted by the share of its corners at or over it. */
export function shapeVolumeAt(mesh, density, threshold = 0.5, nd = null) {
  const ne = mesh.tets.length / 10;
  const d = nd || nodeDensity(mesh, density);
  let keep = 0, all = 0;
  for (let e = 0; e < ne; e++) {
    const ids = [0, 1, 2, 3].map((a) => mesh.tets[10 * e + a]);
    const P = ids.map((n) => [mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2]]);
    const v = Math.abs(dotc(sub(P[1], P[0]), cross(sub(P[2], P[0]), sub(P[3], P[0])))) / 6;
    all += v;
    keep += (v * ids.filter((n) => d[n] >= threshold).length) / 4;
  }
  return keep / (all || 1);
}
const dotc = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The threshold whose kept volume is the given share (halving between 0.05 and 0.95). */
export function thresholdFor(mesh, density, share) {
  const nd = nodeDensity(mesh, density);
  let lo = 0.05, hi = 0.95;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (shapeVolumeAt(mesh, density, m, nd) > share) lo = m; else hi = m; }
  return Math.round(((lo + hi) / 2) * 1000) / 1000;
}

const TET_FACES = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [0, 3, 2]];

/**
 * The surface: marching tetrahedra at `threshold` over the corner tets, and the part's outside faces where the kept
 * side reaches them (each outside triangle cut along the threshold). faces: the mesh's outside faces (fea.js
 * boundaryFaces); a face's outward normal turns the cut so the surface faces out.
 */
export function shapeSurface(mesh, density, { threshold = 0.5, smooth = 8, faces = [], passes = 1, pinOutside = false, lockAxis = -1 } = {}) {
  const ne = mesh.tets.length / 10, N = mesh.nodes;
  const d = nodeDensity(mesh, density, { passes });
  const P = (n) => [N[3 * n], N[3 * n + 1], N[3 * n + 2]];
  // welded points: a corner node kept as it is, a crossing on an edge by the edge
  const pts = [], key = new Map(), tris = [];
  const atNode = (n) => { const k = `n${n}`; let i = key.get(k); if (i === undefined) { i = pts.length / 3; pts.push(...P(n)); key.set(k, i); } return i; };
  const atEdge = (a, b) => {
    const k = a < b ? `e${a}_${b}` : `e${b}_${a}`;
    let i = key.get(k);
    if (i === undefined) {
      const t = (threshold - d[a]) / (d[b] - d[a]);
      const pa = P(a), pb = P(b);
      i = pts.length / 3; pts.push(...pa.map((v, c) => v + t * (pb[c] - v))); key.set(k, i);
    }
    return i;
  };
  const tri = (a, b, c, out) => {
    // turned so its normal points along `out` (from kept toward empty)
    const A = pts.slice(3 * a, 3 * a + 3), B = pts.slice(3 * b, 3 * b + 3), C = pts.slice(3 * c, 3 * c + 3);
    const n = cross(sub(B, A), sub(C, A));
    if (dotc(n, out) < 0) tris.push(a, c, b); else tris.push(a, b, c);
  };
  for (let e = 0; e < ne; e++) {
    const ids = [0, 1, 2, 3].map((a) => mesh.tets[10 * e + a]);
    const inside = ids.map((n) => d[n] >= threshold);
    const k = inside.filter(Boolean).length;
    if (k === 0 || k === 4) continue;
    const ins = ids.filter((_, i) => inside[i]), outs = ids.filter((_, i) => !inside[i]);
    // the direction from kept to empty: the empty corners' middle less the kept corners'
    const mid = (l) => l.map(P).reduce((s, p) => s.map((v, c) => v + p[c] / l.length), [0, 0, 0]);
    const out = sub(mid(outs), mid(ins));
    if (k === 1) tri(atEdge(ins[0], outs[0]), atEdge(ins[0], outs[1]), atEdge(ins[0], outs[2]), out);
    else if (k === 3) tri(atEdge(outs[0], ins[0]), atEdge(outs[0], ins[1]), atEdge(outs[0], ins[2]), out);
    else {
      const a = atEdge(ins[0], outs[0]), b = atEdge(ins[0], outs[1]), c = atEdge(ins[1], outs[1]), q = atEdge(ins[1], outs[0]);
      tri(a, b, c, out); tri(a, c, q, out);
    }
  }
  // the part's outside where the kept side reaches it: each outside triangle's kept part (corners at or over)
  const outsideFrom = tris.length; // (c117g) the triangles from here on lie on the part's own faces
  const triNormal = []; // (c117g) and their face's normal, one a triangle
  for (const f of faces) {
    const ids = f.n.slice(0, 3);
    const inside = ids.map((n) => d[n] >= threshold);
    const k = inside.filter(Boolean).length;
    if (k === 0) continue;
    const out = f.normal;
    const before = tris.length;
    if (k === 3) { tri(atNode(ids[0]), atNode(ids[1]), atNode(ids[2]), out); triNormal.push(out); continue; }
    if (k === 1) {
      const i = inside.indexOf(true), a = ids[i], b = ids[(i + 1) % 3], c = ids[(i + 2) % 3];
      tri(atNode(a), atEdge(a, b), atEdge(a, c), out);
    } else {
      const o = inside.indexOf(false), c = ids[o], a = ids[(o + 1) % 3], b = ids[(o + 2) % 3];
      tri(atNode(a), atNode(b), atEdge(b, c), out);
      tri(atNode(a), atEdge(b, c), atEdge(a, c), out);
    }
    for (let t = before + 3; t <= tris.length; t += 3) triNormal.push(out);
  }
  let positions = Float64Array.from(pts);
  const indices = Uint32Array.from(tris);
  // --- c117g --- pinOutside: a point on one of the part's own flat faces slides along it only, a point on two (an
  // edge, a corner) stays (flat faces stay flat and where they were); lockAxis: the smoothing moves points square to
  // that axis only (a plate cut straight through stays straight)
  let pin = null, planeN = null;
  if (pinOutside) {
    const nv = positions.length / 3;
    pin = new Uint8Array(nv); planeN = new Float64Array(3 * nv);
    const has = new Uint8Array(nv);
    for (let t = outsideFrom, k = 0; t < tris.length; t += 3, k++) {
      const n = triNormal[k];
      for (let c = 0; c < 3; c++) {
        const i = tris[t + c];
        if (!has[i]) { has[i] = 1; planeN.set(n, 3 * i); continue; }
        const d = planeN[3 * i] * n[0] + planeN[3 * i + 1] * n[1] + planeN[3 * i + 2] * n[2];
        if (d < 0.999) pin[i] = 1;
      }
    }
    for (let i = 0; i < nv; i++) if (!has[i]) { planeN[3 * i] = 0; planeN[3 * i + 1] = 0; planeN[3 * i + 2] = 0; }
  }
  if (smooth > 0) positions = taubin(positions, indices, smooth, { pin, lockAxis, planeN });
  const stats = meshStats(positions, indices);
  return { positions: Float32Array.from(positions), indices, ...stats };
}

/** Taubin smoothing (λ 0.5, μ -0.53): the bumps of the tets evened without the shape shrinking. */
export function taubin(pos, idx, passes, { pin = null, lockAxis = -1, planeN = null } = {}) {
  const n = pos.length / 3;
  const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  let p = Float64Array.from(pos);
  const step = (f) => {
    const q = Float64Array.from(p);
    for (let i = 0; i < n; i++) {
      if (!nb[i].size || pin?.[i]) continue;
      const m = [0, 0, 0];
      for (const j of nb[i]) for (let c = 0; c < 3; c++) m[c] += p[3 * j + c];
      const d = [0, 1, 2].map((c) => (c === lockAxis ? 0 : f * (m[c] / nb[i].size - p[3 * i + c])));
      if (planeN) { const nx = planeN[3 * i], ny = planeN[3 * i + 1], nz = planeN[3 * i + 2], dn = d[0] * nx + d[1] * ny + d[2] * nz; d[0] -= dn * nx; d[1] -= dn * ny; d[2] -= dn * nz; }
      for (let c = 0; c < 3; c++) q[3 * i + c] = p[3 * i + c] + d[c];
    }
    p = q;
  };
  for (let s = 0; s < passes; s++) { step(0.5); step(-0.53); }
  return p;
}

/** The enclosed volume and the area of a triangle mesh. */
export function meshStats(pos, idx) {
  let v = 0, area = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = [pos[3 * idx[t]], pos[3 * idx[t] + 1], pos[3 * idx[t] + 2]], b = [pos[3 * idx[t + 1]], pos[3 * idx[t + 1] + 1], pos[3 * idx[t + 1] + 2]], c = [pos[3 * idx[t + 2]], pos[3 * idx[t + 2] + 1], pos[3 * idx[t + 2] + 2]];
    v += dotc(a, cross(b, c)) / 6;
    area += Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
  }
  return { volume: v, area, triangles: idx.length / 3 };
}

/** A binary STL of a triangle mesh (inches, as the design's exports). */
export function stlBinary({ positions, indices }, name = 'optimized shape') {
  const nt = indices.length / 3;
  const buf = new ArrayBuffer(84 + 50 * nt);
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const head = `${name} (inches)`.slice(0, 79);
  for (let i = 0; i < head.length; i++) u8[i] = head.charCodeAt(i) & 0x7f;
  dv.setUint32(80, nt, true);
  let o = 84;
  for (let t = 0; t < nt; t++) {
    const p = [0, 1, 2].map((k) => [positions[3 * indices[3 * t + k]], positions[3 * indices[3 * t + k] + 1], positions[3 * indices[3 * t + k] + 2]]);
    const n = cross(sub(p[1], p[0]), sub(p[2], p[0])), l = Math.hypot(...n) || 1;
    for (const v of [n.map((x) => x / l), ...p]) for (let c = 0; c < 3; c++) { dv.setFloat32(o, v[c], true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return u8;
}
