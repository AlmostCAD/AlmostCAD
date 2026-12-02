// (0.113.0 c119t) FORM's smooth surface: Catmull-Clark subdivision of a control cage (quads, triangles and n-gons) with
// sharp creases, the limit surface (positions and normals), and the cage's limit surface as bicubic Bezier patches (one a
// quad face) for the kernel. Pure: Node-tested (test/form-subd.test.mjs), used by the form editor's display and by the
// worker's Form step (src/kernel/features/form.js).
//
// A mesh here is { v: [[x, y, z]], f: [[i, j, k, ...]], crease: Set('a_b') }: faces counterclockwise seen from outside;
// an edge with one face (an open edge) or with more than two counts as creased.
//
// Rules (Catmull-Clark, with the sharp-crease rules of the semi-sharp scheme at infinite sharpness):
//   face point  = the face's average
//   edge point  = (a + b + both face points) / 4; a creased edge: its midpoint
//   vertex      = (Q + 2R + (n - 3) S) / n with fewer than two creased edges; exactly two: (a + 6 v + b) / 8 (a, b the
//                 creased neighbors); more than two, or a vertex of an open corner (one face only): it stays
// The limit position of a vertex of an all-quad mesh: (n^2 v + 4 sum(e) + sum(d)) / (n (n + 5)); on a crease
// (a + 4 v + b) / 6; a corner: v.
// Patches (bicubic, after Loop and Schaefer's approximation): corners at the limit positions, the four inner points
// (n v + 2 (e1 + e2) + d) / (n + 5), the edge points the mean of the inner points beside the edge (shared by both
// faces, so the patches meet edge to edge exactly), along a crease the crease's own cubic B-spline; at an
// extraordinary vertex (not four edges) the edge points are put in the limit tangent plane, so the patches round it
// share one tangent plane (G1 there). A regular face's patch is the limit surface exactly.

export const ek = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-15 ? mul(a, 1 / l) : [0, 0, 0]; };
const avg = (pts) => { const s = [0, 0, 0]; for (const p of pts) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return mul(s, 1 / Math.max(1, pts.length)); };
export const V3 = { add, sub, mul, dot, cross, len, norm, avg };

/** Edges (key -> { a, b, faces }), each vertex's faces and edges. */
export function topology(mesh) {
  const edges = new Map();
  const vfaces = mesh.v.map(() => []);
  const vedges = mesh.v.map(() => []);
  mesh.f.forEach((f, fi) => {
    for (let k = 0; k < f.length; k++) {
      const a = f[k], b = f[(k + 1) % f.length];
      vfaces[a].push(fi);
      const key = ek(a, b);
      let e = edges.get(key);
      if (!e) { e = { a: Math.min(a, b), b: Math.max(a, b), faces: [] }; edges.set(key, e); vedges[a].push(key); vedges[b].push(key); }
      e.faces.push(fi);
    }
  });
  return { edges, vfaces, vedges };
}

/** Is the edge sharp: creased, open (one face) or shared by more than two faces. */
const has = (set, x) => !!set && (set instanceof Set ? set.has(x) : set.includes(x));
export const isSharp = (mesh, e, key) => e.faces.length !== 2 || has(mesh.crease, key);

/** Each vertex: { n (edges), c (sharp edges), sharpNbrs, corner, smooth } */
export function classify(mesh, topo = topology(mesh)) {
  return mesh.v.map((_, i) => {
    const keys = topo.vedges[i];
    const sharpNbrs = [];
    for (const key of keys) {
      const e = topo.edges.get(key);
      if (isSharp(mesh, e, key)) sharpNbrs.push(e.a === i ? e.b : e.a);
    }
    const c = sharpNbrs.length;
    const openCorner = topo.vfaces[i].length === 1 && c >= 2;
    const corner = c > 2 || openCorner || has(mesh.corners, i);
    return { n: keys.length, c, sharpNbrs, corner, smooth: !corner && c < 2, unused: keys.length === 0 };
  });
}

/**
 * One Catmull-Clark step. Returns { mesh, vp, ep, fp } (the new index of each old vertex, of each old edge's point, of
 * each old face's point) and child[fi] = the new faces of old face fi, one a corner, in the face's corner order (child k
 * = [vertex k, edge k->k+1, face point, edge k-1->k]).
 */
export function subdivide(mesh, topo = topology(mesh), kinds = classify(mesh, topo)) {
  const V = [];
  const fp = mesh.f.map((f) => { V.push(avg(f.map((i) => mesh.v[i]))); return V.length - 1; });
  const ep = new Map();
  for (const [key, e] of topo.edges) {
    const a = mesh.v[e.a], b = mesh.v[e.b];
    if (isSharp(mesh, e, key)) V.push(mul(add(a, b), 0.5));
    else V.push(mul(add(add(a, b), add(V[fp[e.faces[0]]], V[fp[e.faces[1]]])), 0.25));
    ep.set(key, V.length - 1);
  }
  const vp = mesh.v.map((p, i) => {
    const k = kinds[i];
    if (k.unused) { V.push(p.slice()); return V.length - 1; }
    let q;
    if (k.corner) q = p.slice();
    else if (k.c === 2) q = mul(add(add(mesh.v[k.sharpNbrs[0]], mesh.v[k.sharpNbrs[1]]), mul(p, 6)), 1 / 8);
    else {
      const n = k.n;
      const Q = avg(topo.vfaces[i].map((fi) => V[fp[fi]]));
      const R = avg(topo.vedges[i].map((key) => { const e = topo.edges.get(key); return mul(add(mesh.v[e.a], mesh.v[e.b]), 0.5); }));
      q = mul(add(add(Q, mul(R, 2)), mul(p, n - 3)), 1 / n);
    }
    V.push(q);
    return V.length - 1;
  });
  const F = [];
  const child = mesh.f.map((f, fi) => f.map((vi, k) => {
    const nx = f[(k + 1) % f.length], pv = f[(k - 1 + f.length) % f.length];
    F.push([vp[vi], ep.get(ek(vi, nx)), fp[fi], ep.get(ek(pv, vi))]);
    return F.length - 1;
  }));
  const crease = new Set();
  for (const [key, e] of topo.edges) {
    if (!has(mesh.crease, key)) continue;
    const m = ep.get(key);
    crease.add(ek(vp[e.a], m)); crease.add(ek(m, vp[e.b]));
  }
  const corners = new Set();
  for (const i of mesh.corners || []) corners.add(vp[i]);
  return { mesh: { v: V, f: F, crease, corners }, vp, ep, fp, child };
}

/** The cyclic one-ring of an inner vertex of an all-quad mesh: [{ e, d }] (edge neighbor, the diagonal after it), or null. */
export function ring(mesh, topo, i) {
  const faces = topo.vfaces[i];
  if (!faces.length) return null;
  const out = [];
  let fi = faces[0];
  for (let guard = 0; guard <= faces.length; guard++) {
    const f = mesh.f[fi];
    if (f.length !== 4) return null;
    const k = f.indexOf(i);
    const nx = f[(k + 1) % 4], dg = f[(k + 2) % 4], pv = f[(k + 3) % 4];
    out.push({ e: nx, d: dg });
    const e = topo.edges.get(ek(i, pv));
    if (!e || e.faces.length !== 2) return null;
    fi = e.faces[0] === fi ? e.faces[1] : e.faces[0];
    if (fi === faces[0]) return out.length === faces.length ? out : null;
  }
  return null;
}

/** The limit position of every vertex of an all-quad mesh (the rules above). */
export function limitPositions(mesh, topo = topology(mesh), kinds = classify(mesh, topo)) {
  return mesh.v.map((p, i) => {
    const k = kinds[i];
    if (k.unused || k.corner) return p.slice();
    if (k.c === 2) return mul(add(add(mesh.v[k.sharpNbrs[0]], mesh.v[k.sharpNbrs[1]]), mul(p, 4)), 1 / 6);
    const n = k.n;
    let se = [0, 0, 0], sd = [0, 0, 0];
    for (const key of topo.vedges[i]) { const e = topo.edges.get(key); se = add(se, mesh.v[e.a === i ? e.b : e.a]); }
    for (const fi of topo.vfaces[i]) { const f = mesh.f[fi]; const kk = f.indexOf(i); sd = add(sd, mesh.v[f[(kk + 2) % f.length]]); }
    return mul(add(add(mul(p, n * n), mul(se, 4)), sd), 1 / (n * (n + 5)));
  });
}

/** The limit normal at an inner smooth vertex from the tangent masks (null where the ring is not a plain fan of quads). */
export function limitNormal(mesh, topo, i, kinds) {
  if (!kinds[i].smooth || kinds[i].c) return null;
  const r = ring(mesh, topo, i);
  if (!r) return null;
  const n = r.length;
  const A = 1 + Math.cos(2 * Math.PI / n) + Math.cos(Math.PI / n) * Math.sqrt(2 * (9 + Math.cos(2 * Math.PI / n)));
  let t1 = [0, 0, 0], t2 = [0, 0, 0];
  for (let j = 0; j < n; j++) {
    const c0 = Math.cos(2 * Math.PI * j / n), c1 = Math.cos(2 * Math.PI * (j + 1) / n);
    const s0 = Math.sin(2 * Math.PI * j / n), s1 = Math.sin(2 * Math.PI * (j + 1) / n);
    t1 = add(t1, add(mul(mesh.v[r[j].e], A * c0), mul(mesh.v[r[j].d], c0 + c1)));
    t2 = add(t2, add(mul(mesh.v[r[j].e], A * s0), mul(mesh.v[r[j].d], s0 + s1)));
  }
  let nrm = norm(cross(t1, t2));
  // the faces' own way out
  let fn = [0, 0, 0];
  for (const fi of topo.vfaces[i]) fn = add(fn, polyNormal(mesh.f[fi].map((q) => mesh.v[q])));
  if (dot(nrm, fn) < 0) nrm = mul(nrm, -1);
  return len(nrm) > 0.5 ? nrm : null;
}

/** A polygon's area-weighted normal (Newell). */
export function polyNormal(pts) {
  const n = [0, 0, 0];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return mul(n, 0.5);
}

/** A cage (the saved form: v, f, crease list) as a mesh. */
export function meshOf(cage) {
  return { v: cage.v.map((p) => p.slice()), f: cage.f.map((f) => f.slice()), crease: new Set(cage.crease || []), corners: new Set(cage.corners || []) };
}

/**
 * The limit surface as a triangle mesh for the screen: the cage subdivided `level` times and pushed to the limit.
 * Returns { pos: Float32Array, nrm: Float32Array, idx: Uint32Array, triFace (the cage face of each triangle),
 * curves: Map(edge key -> [[x,y,z]...] the limit curve of each cage edge), points: limit position of each cage vertex }.
 */
export function limitMesh(cage, level = 3) {
  let m = meshOf(cage);
  let faceOf = m.f.map((_, i) => i);
  const chains = new Map();
  const t0 = topology(m);
  for (const [key, e] of t0.edges) chains.set(key, [e.a, e.b]);
  let vmap = m.v.map((_, i) => i);
  for (let l = 0; l < level; l++) {
    const topo = topology(m);
    const s = subdivide(m, topo, classify(m, topo));
    const nf = [];
    s.child.forEach((ch, fi) => { for (const c of ch) nf[c] = faceOf[fi]; });
    faceOf = nf;
    for (const [key, ch] of chains) {
      const out = [];
      for (let k = 0; k + 1 < ch.length; k++) { out.push(s.vp[ch[k]], s.ep.get(ek(ch[k], ch[k + 1]))); }
      out.push(s.vp[ch[ch.length - 1]]);
      chains.set(key, out);
    }
    vmap = vmap.map((i) => s.vp[i]);
    m = s.mesh;
  }
  const topo = topology(m);
  const kinds = classify(m, topo);
  const P = level > 0 ? limitPositions(m, topo, kinds) : m.v.map((p) => p.slice());
  // smooth normals per vertex, but a creased edge splits them: normals are summed per face corner and averaged over the
  // corners not cut apart by a sharp edge (done simply: flat-shaded across sharp edges by duplicating their vertices)
  const fn = m.f.map((f) => norm(polyNormal(f.map((i) => P[i]))));
  const sharpV = kinds.map((k) => k.c > 0 || k.corner);
  const pos = [], nrm = [], idx = [], triFace = [];
  const shared = new Map();
  const vn = P.map(() => [0, 0, 0]);
  m.f.forEach((f, fi) => { for (const i of f) vn[i] = add(vn[i], fn[fi]); });
  const vid = (i, fi) => {
    // a vertex on a sharp edge is drawn per face (its face's normal side): keeps creases crisp
    const key = sharpV[i] ? `${i}:${fi}` : i;
    let k = shared.get(key);
    if (k !== undefined) return k;
    k = pos.length / 3;
    pos.push(P[i][0], P[i][1], P[i][2]);
    const n = sharpV[i] ? sharpNormal(m, topo, i, fi, fn) : norm(vn[i]);
    nrm.push(n[0], n[1], n[2]);
    shared.set(key, k);
    return k;
  };
  m.f.forEach((f, fi) => {
    const ids = f.map((i) => vid(i, fi));
    for (let k = 1; k + 1 < ids.length; k++) { idx.push(ids[0], ids[k], ids[k + 1]); triFace.push(faceOf[fi]); }
  });
  const curves = new Map();
  for (const [key, ch] of chains) curves.set(key, ch.map((i) => P[i]));
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint32Array(idx), triFace, curves, points: vmap.map((i) => P[i]) };
}

/** A vertex on a sharp edge, seen from face fi: the mean normal of the faces round it on fi's side of the sharp edges. */
function sharpNormal(m, topo, i, fi, fn) {
  const seen = new Set([fi]);
  const stack = [fi];
  let s = [0, 0, 0];
  while (stack.length) {
    const f = stack.pop();
    s = add(s, fn[f]);
    const face = m.f[f], k = face.indexOf(i);
    for (const nb of [face[(k + 1) % face.length], face[(k - 1 + face.length) % face.length]]) {
      const key = ek(i, nb), e = topo.edges.get(key);
      if (!e || isSharp(m, e, key)) continue;
      for (const g of e.faces) if (!seen.has(g)) { seen.add(g); stack.push(g); }
    }
  }
  return norm(s);
}

/** The mesh the patches are made on: the cage itself when every face has four sides, else the cage subdivided once. */
export function patchMesh(cage) {
  const m = meshOf(cage);
  if (m.f.every((f) => f.length === 4)) return { mesh: m, subdivided: false };
  return { mesh: subdivide(m).mesh, subdivided: true };
}

/**
 * The bicubic Bezier patches of an all-quad mesh: [{ face, poles: [16 points, row-major: poles[j * 4 + i] = B(i, j)],
 * regular }] with u along v0 -> v1 and v along v0 -> v3 (the face's outside is u x v).
 */
export function accPatches(mesh) {
  const topo = topology(mesh);
  const kinds = classify(mesh, topo);
  const P = limitPositions(mesh, topo, kinds);
  const N = mesh.v.map((_, i) => (kinds[i].smooth && kinds[i].c === 0 && kinds[i].n !== 4 ? limitNormal(mesh, topo, i, kinds) : null));
  const Q = mesh.f.map((f) => f.map((vi, k) => {
    const v = mesh.v[vi], nx = mesh.v[f[(k + 1) % 4]], pv = mesh.v[f[(k + 3) % 4]], dg = mesh.v[f[(k + 2) % 4]];
    const n = kinds[vi].smooth ? kinds[vi].n : 4;
    return mul(add(add(mul(v, n), mul(add(nx, pv), 2)), dg), 1 / (n + 5));
  }));
  const E = new Map();
  const corner = (fi, vi) => mesh.f[fi].indexOf(vi);
  for (const [key, e] of topo.edges) {
    for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) {
      let p;
      if (isSharp(mesh, e, key)) {
        p = add(mesh.v[a], mul(sub(mesh.v[b], mesh.v[a]), 1 / 3));
        if (kinds[a].c < 2 && !kinds[a].corner) p = add(P[a], mul(sub(mesh.v[b], mesh.v[a]), 1 / 3)); // a crease ending at a dart
      } else {
        p = mul(add(Q[e.faces[0]][corner(e.faces[0], a)], Q[e.faces[1]][corner(e.faces[1], a)]), 0.5);
        if (N[a]) p = sub(p, mul(N[a], dot(sub(p, P[a]), N[a])));
      }
      E.set(`${a}>${b}`, p);
    }
  }
  return mesh.f.map((f, fi) => {
    const [v0, v1, v2, v3] = f;
    const B = new Array(16);
    const set = (i, j, p) => { B[j * 4 + i] = p; };
    set(0, 0, P[v0]); set(3, 0, P[v1]); set(3, 3, P[v2]); set(0, 3, P[v3]);
    set(1, 0, E.get(`${v0}>${v1}`)); set(2, 0, E.get(`${v1}>${v0}`));
    set(3, 1, E.get(`${v1}>${v2}`)); set(3, 2, E.get(`${v2}>${v1}`));
    set(2, 3, E.get(`${v2}>${v3}`)); set(1, 3, E.get(`${v3}>${v2}`));
    set(0, 2, E.get(`${v3}>${v0}`)); set(0, 1, E.get(`${v0}>${v3}`));
    set(1, 1, Q[fi][0]); set(2, 1, Q[fi][1]); set(2, 2, Q[fi][2]); set(1, 2, Q[fi][3]);
    const regular = f.every((vi) => kinds[vi].smooth && kinds[vi].c === 0 && kinds[vi].n === 4 && topo.vfaces[vi].every((g) => mesh.f[g].length === 4));
    return { face: fi, poles: B, regular };
  });
}

const bern = (t) => { const s = 1 - t; return [s * s * s, 3 * t * s * s, 3 * t * t * s, t * t * t]; };
const dbern = (t) => { const s = 1 - t; return [-3 * s * s, 3 * s * s - 6 * t * s, 6 * t * s - 3 * t * t, 3 * t * t]; };
/** A Bezier patch's point (and d/du, d/dv) at (u, v). */
export function evalPatch(B, u, v, deriv = false) {
  const bu = bern(u), bv = bern(v);
  const p = [0, 0, 0];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const w = bu[i] * bv[j], q = B[j * 4 + i]; p[0] += w * q[0]; p[1] += w * q[1]; p[2] += w * q[2]; }
  if (!deriv) return p;
  const du = dbern(u), dv = dbern(v);
  const pu = [0, 0, 0], pv = [0, 0, 0];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const q = B[j * 4 + i], wu = du[i] * bv[j], wv = bu[i] * dv[j];
    pu[0] += wu * q[0]; pu[1] += wu * q[1]; pu[2] += wu * q[2];
    pv[0] += wv * q[0]; pv[1] += wv * q[1]; pv[2] += wv * q[2];
  }
  return { p, pu, pv };
}

/** The distance from x to a patch near (u, v): a few Newton steps of the closest point, kept inside the patch. */
export function patchDistance(B, x, u, v) {
  let best = Infinity;
  for (let it = 0; it < 8; it++) {
    const { p, pu, pv } = evalPatch(B, u, v, true);
    const r = sub(p, x);
    best = Math.min(best, len(r));
    const a = dot(pu, pu), b = dot(pu, pv), c = dot(pv, pv), g1 = dot(r, pu), g2 = dot(r, pv);
    const det = a * c - b * b;
    if (Math.abs(det) < 1e-18) break;
    const du = (c * g1 - b * g2) / det, dv = (a * g2 - b * g1) / det;
    u = Math.min(1, Math.max(0, u - du)); v = Math.min(1, Math.max(0, v - dv));
    if (Math.abs(du) + Math.abs(dv) < 1e-10) break;
  }
  return Math.min(best, len(sub(evalPatch(B, u, v), x)));
}

/**
 * The limit surface over each face of an all-quad mesh on a (2^k + 1)^2 grid: grids[fi][j * (s + 1) + i] = the limit
 * point at (u, v) = (i / s, j / s), s = 2^k, in the patches' own (u, v).
 */
export function limitGrids(mesh, k = 3) {
  const s = 1 << k;
  let m = mesh;
  // each face of the current level: its base face and its corners' grid coordinates
  let rec = mesh.f.map((_, fi) => ({ base: fi, c: [[0, 0], [s, 0], [s, s], [0, s]] }));
  for (let l = 0; l < k; l++) {
    const topo = topology(m);
    const sd = subdivide(m, topo, classify(m, topo));
    const next = [];
    sd.child.forEach((ch, fi) => {
      const r = rec[fi], C = r.c;
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const ctr = [(C[0][0] + C[2][0]) / 2, (C[0][1] + C[2][1]) / 2];
      ch.forEach((cf, kk) => { next[cf] = { base: r.base, c: [C[kk], mid(C[kk], C[(kk + 1) % 4]), ctr, mid(C[kk], C[(kk + 3) % 4])] }; });
    });
    rec = next;
    m = sd.mesh;
  }
  const topo = topology(m);
  const P = limitPositions(m, topo, classify(m, topo));
  const grids = mesh.f.map(() => new Array((s + 1) * (s + 1)));
  m.f.forEach((f, fi) => {
    const r = rec[fi];
    f.forEach((vi, kk) => { const [i, j] = r.c[kk]; grids[r.base][j * (s + 1) + i] = P[vi]; });
  });
  return { grids, s };
}

/**
 * The cage's limit surface as patches, with how far they stray from it: { patches, mesh, subdivided, maxDev, regular }.
 * maxDev = the largest distance from a point of the limit surface (a grid of 2^k + 1 a side on each patch) to its patch.
 */
export function formPatches(cage, { k = 3 } = {}) {
  const { mesh, subdivided } = patchMesh(cage);
  const patches = accPatches(mesh);
  const { grids, s } = limitGrids(mesh, k);
  let maxDev = 0;
  patches.forEach((pt, fi) => {
    if (pt.regular) return; // exact (checked in the tests)
    const g = grids[fi];
    for (let j = 0; j <= s; j++) for (let i = 0; i <= s; i++) {
      const x = g[j * (s + 1) + i];
      if (!x) continue;
      maxDev = Math.max(maxDev, patchDistance(pt.poles, x, i / s, j / s));
    }
  });
  return { patches, mesh, subdivided, maxDev, regular: patches.filter((p) => p.regular).length };
}
