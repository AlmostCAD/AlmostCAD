// SIMULATION for parts (solids): linear static stress by the finite element method on 10-node tetrahedra. Pure numbers:
// no DOM, no kernel, unit tested (test/sim-solid.test.mjs) against hand calculations.
//
//   quadratic(nodes, tets4)            corner tets -> 10-node tets (a node in the middle of every edge, shared)
//   boundaryFaces(mesh)                the outside triangles: [{n: [6 node ids], area, normal, centre}]
//   solveStatic(mesh, study)           displacements, stresses (von Mises at every node), reactions, the least safety
//                                      factor; study = {E, nu, Fy, density?, gravity?, fixed: {node: 'xyz'}, loads:
//                                      [{node, F}] | [{faces, F}] | [{faces, pressure}]}
//
// Units: inches, pounds (force), psi. Node order in a 10-node tet: corners 0 1 2 3, then the edge middles 4 (0-1),
// 5 (1-2), 6 (2-0), 7 (0-3), 8 (1-3), 9 (2-3) (the common C3D10 / VTK order). A tet's corners make a positive volume:
// (p1 - p0) x (p2 - p0) . (p3 - p0) > 0.

export const EDGES = [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]];
/** The 4 faces of a tet, corner ids, each seen from outside counter-clockwise, with their edge-middle ids. */
export const FACES = [
  { c: [0, 2, 1], m: [6, 5, 4] },
  { c: [0, 1, 3], m: [4, 8, 7] },
  { c: [1, 2, 3], m: [5, 9, 8] },
  { c: [0, 3, 2], m: [7, 9, 6] },
];

// the 4-point rule: exact for the quadratic integrand of a 10-node tet's stiffness (its strains are linear)
const GA = 0.5854101966249685, GB = 0.1381966011250105;
export const GAUSS = [[GA, GB, GB, GB], [GB, GA, GB, GB], [GB, GB, GA, GB], [GB, GB, GB, GA]]; // volume coordinates
export const GW = 1 / 24;

/** Shape function derivatives of a 10-node tet with respect to its volume coordinates L0..L3 at a point: dN[k][a]. */
export function dNdL(L) {
  // N_corner i = L_i (2 L_i - 1); N_mid(i, j) = 4 L_i L_j
  const d = Array.from({ length: 10 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < 4; i++) d[i][i] = 4 * L[i] - 1;
  EDGES.forEach(([i, j], e) => { d[4 + e][i] = 4 * L[j]; d[4 + e][j] = 4 * L[i]; });
  return d;
}

/** Corner tets [a, b, c, d] (a flat Uint32Array or nested lists) -> {nodes: Float64Array xyz, tets: Uint32Array x 10}. */
export function quadratic(nodes0, tets0) {
  const P = Float64Array.from(Array.isArray(nodes0[0]) ? nodes0.flat() : nodes0);
  const T = Uint32Array.from(Array.isArray(tets0[0]) ? tets0.flat() : tets0);
  const n0 = P.length / 3, ne = T.length / 4;
  const mid = new Map();
  const extra = [];
  const out = new Uint32Array(ne * 10);
  for (let e = 0; e < ne; e++) {
    const c = [T[4 * e], T[4 * e + 1], T[4 * e + 2], T[4 * e + 3]];
    for (let k = 0; k < 4; k++) out[10 * e + k] = c[k];
    EDGES.forEach(([i, j], k) => {
      const a = c[i], b = c[j];
      const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
      let m = mid.get(key);
      if (m === undefined) {
        m = n0 + extra.length / 3;
        mid.set(key, m);
        extra.push((P[3 * a] + P[3 * b]) / 2, (P[3 * a + 1] + P[3 * b + 1]) / 2, (P[3 * a + 2] + P[3 * b + 2]) / 2);
      }
      out[10 * e + 4 + k] = m;
    });
  }
  const nodes = new Float64Array(P.length + extra.length);
  nodes.set(P); nodes.set(extra, P.length);
  return { nodes, tets: out };
}

const dLCache = new WeakMap();
/** Gradients of the 10 shape functions in x, y, z at a point (volume coordinates L), and the Jacobian's det. */
export function gradients(X, L) {
  // the derivatives along the tet's own axes depend on L only: kept per point (the rules' points are fixed arrays)
  let g = dLCache.get(L);
  if (!g) {
    const dL = dNdL(L);
    g = new Float64Array(30);
    for (let a = 0; a < 10; a++) { g[3 * a] = dL[a][1] - dL[a][0]; g[3 * a + 1] = dL[a][2] - dL[a][0]; g[3 * a + 2] = dL[a][3] - dL[a][0]; }
    dLCache.set(L, g);
  }
  // J[r][c] = d x_c / d xi_r
  let j00 = 0, j01 = 0, j02 = 0, j10 = 0, j11 = 0, j12 = 0, j20 = 0, j21 = 0, j22 = 0;
  for (let a = 0; a < 10; a++) {
    const x = X[3 * a], y = X[3 * a + 1], z = X[3 * a + 2], g0 = g[3 * a], g1 = g[3 * a + 1], g2 = g[3 * a + 2];
    j00 += g0 * x; j01 += g0 * y; j02 += g0 * z;
    j10 += g1 * x; j11 += g1 * y; j12 += g1 * z;
    j20 += g2 * x; j21 += g2 * y; j22 += g2 * z;
  }
  const det = j00 * (j11 * j22 - j12 * j21) - j01 * (j10 * j22 - j12 * j20) + j02 * (j10 * j21 - j11 * j20);
  const i00 = (j11 * j22 - j12 * j21) / det, i01 = (j02 * j21 - j01 * j22) / det, i02 = (j01 * j12 - j02 * j11) / det;
  const i10 = (j12 * j20 - j10 * j22) / det, i11 = (j00 * j22 - j02 * j20) / det, i12 = (j02 * j10 - j00 * j12) / det;
  const i20 = (j10 * j21 - j11 * j20) / det, i21 = (j01 * j20 - j00 * j21) / det, i22 = (j00 * j11 - j01 * j10) / det;
  const G = new Float64Array(30);
  for (let a = 0; a < 10; a++) {
    const g0 = g[3 * a], g1 = g[3 * a + 1], g2 = g[3 * a + 2];
    // dN/dx_c = sum_r invJ[c][r] dN/dxi_r
    G[3 * a] = i00 * g0 + i01 * g1 + i02 * g2;
    G[3 * a + 1] = i10 * g0 + i11 * g1 + i12 * g2;
    G[3 * a + 2] = i20 * g0 + i21 * g1 + i22 * g2;
  }
  return { G, det };
}

/** The isotropic elasticity matrix D (6 x 6, Voigt order xx yy zz xy yz zx with engineering shear strains). */
export function elasticity(E, nu) {
  const k = E / ((1 + nu) * (1 - 2 * nu));
  const a = k * (1 - nu), b = k * nu, g = E / (2 * (1 + nu));
  return [[a, b, b, 0, 0, 0], [b, a, b, 0, 0, 0], [b, b, a, 0, 0, 0], [0, 0, 0, g, 0, 0], [0, 0, 0, 0, g, 0], [0, 0, 0, 0, 0, g]];
}

/** Stress (Voigt) from the element's displacements at a point with gradients G. */
export function stressAt(G, ue, D) {
  const e = [0, 0, 0, 0, 0, 0];
  for (let a = 0; a < 10; a++) {
    const gx = G[3 * a], gy = G[3 * a + 1], gz = G[3 * a + 2];
    const ux = ue[3 * a], uy = ue[3 * a + 1], uz = ue[3 * a + 2];
    e[0] += gx * ux; e[1] += gy * uy; e[2] += gz * uz;
    e[3] += gy * ux + gx * uy; e[4] += gz * uy + gy * uz; e[5] += gz * ux + gx * uz;
  }
  return D.map((row) => row.reduce((s, v, i) => s + v * e[i], 0));
}

/** Von Mises stress of a Voigt stress. */
export const vonMises = (s) => Math.sqrt(0.5 * ((s[0] - s[1]) ** 2 + (s[1] - s[2]) ** 2 + (s[2] - s[0]) ** 2) + 3 * (s[3] ** 2 + s[4] ** 2 + s[5] ** 2));

/**
 * Element stiffness (30 x 30, row-major Float64Array) and volume. An isotropic D (as elasticity() makes) goes the
 * short way: K_ab = w (λ g_a g_bᵀ + μ g_b g_aᵀ + μ (g_a · g_b) I), with λ = D[0][1] and μ = D[3][3].
 */
export function elementStiffness(X, D) {
  const K = new Float64Array(900);
  let vol = 0;
  const lam = D[0][1], mu = D[3][3];
  const iso = Math.abs(D[0][0] - (lam + 2 * mu)) <= 1e-9 * Math.abs(D[0][0]) && D[0][3] === 0 && D[3][4] === 0;
  for (const L of GAUSS) {
    const { G, det } = gradients(X, L);
    if (!(det > 0)) throw new Error('A tetrahedron is turned inside out (its corners are not in order)');
    const w = det * GW;
    vol += w;
    if (iso) {
      const lw = lam * w, mw = mu * w;
      for (let a = 0; a < 10; a++) {
        const a0 = G[3 * a], a1 = G[3 * a + 1], a2 = G[3 * a + 2];
        for (let b = 0; b < 10; b++) {
          const b0 = G[3 * b], b1 = G[3 * b + 1], b2 = G[3 * b + 2];
          const d = mw * (a0 * b0 + a1 * b1 + a2 * b2);
          const o0 = (3 * a) * 30 + 3 * b, o1 = o0 + 30, o2 = o1 + 30;
          K[o0] += lw * a0 * b0 + mw * b0 * a0 + d; K[o0 + 1] += lw * a0 * b1 + mw * b0 * a1; K[o0 + 2] += lw * a0 * b2 + mw * b0 * a2;
          K[o1] += lw * a1 * b0 + mw * b1 * a0; K[o1 + 1] += lw * a1 * b1 + mw * b1 * a1 + d; K[o1 + 2] += lw * a1 * b2 + mw * b1 * a2;
          K[o2] += lw * a2 * b0 + mw * b2 * a0; K[o2 + 1] += lw * a2 * b1 + mw * b2 * a1; K[o2 + 2] += lw * a2 * b2 + mw * b2 * a2 + d;
        }
      }
      continue;
    }
    // K += B^T D B w, with B's columns for node a: [gx 0 0; 0 gy 0; 0 0 gz; gy gx 0; 0 gz gy; gz 0 gx]
    for (let a = 0; a < 10; a++) {
      const ax = G[3 * a], ay = G[3 * a + 1], az = G[3 * a + 2];
      const Ba = [[ax, 0, 0], [0, ay, 0], [0, 0, az], [ay, ax, 0], [0, az, ay], [az, 0, ax]];
      const DBa = [0, 1, 2, 3, 4, 5].map((r) => [0, 1, 2].map((c) => D[r][0] * Ba[0][c] + D[r][1] * Ba[1][c] + D[r][2] * Ba[2][c] + D[r][3] * Ba[3][c] + D[r][4] * Ba[4][c] + D[r][5] * Ba[5][c]));
      for (let b = 0; b < 10; b++) {
        const bx = G[3 * b], by = G[3 * b + 1], bz = G[3 * b + 2];
        const Bb = [[bx, 0, 0], [0, by, 0], [0, 0, bz], [by, bx, 0], [0, bz, by], [bz, 0, bx]];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          let s = 0;
          for (let r = 0; r < 6; r++) s += Bb[r][i] * DBa[r][j];
          K[(3 * b + i) * 30 + 3 * a + j] += s * w;
        }
      }
    }
  }
  return { K, vol };
}

/** The 30 coordinates of element e's nodes. */
export function elementX(mesh, e) {
  const X = new Float64Array(30);
  for (let a = 0; a < 10; a++) { const n = mesh.tets[10 * e + a]; X[3 * a] = mesh.nodes[3 * n]; X[3 * a + 1] = mesh.nodes[3 * n + 1]; X[3 * a + 2] = mesh.nodes[3 * n + 2]; }
  return X;
}

/** The outside triangles of a 10-node mesh (faces used by one tet only): [{n: [c0, c1, c2, m01, m12, m20], area, normal, centre}]. */
export function boundaryFaces(mesh) {
  const ne = mesh.tets.length / 10;
  const seen = new Map();
  for (let e = 0; e < ne; e++) {
    for (const f of FACES) {
      const c = f.c.map((k) => mesh.tets[10 * e + k]);
      const key = [...c].sort((x, y) => x - y).join(',');
      if (seen.has(key)) seen.set(key, null);
      else seen.set(key, { c, m: f.m.map((k) => mesh.tets[10 * e + k]) });
    }
  }
  const P = (n) => [mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2]];
  const out = [];
  for (const f of seen.values()) {
    if (!f) continue;
    const [a, b, c] = f.c.map(P);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    out.push({ n: [...f.c, ...f.m], area: len / 2, normal: n.map((x) => x / len), centre: [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3) });
  }
  return out;
}

// --- c1181s --- a 6-node outside face as it lies (its edge middles on a round face bow it out): its area and each
// node's share of a load on it, integrated over the curved face (a 6-point rule, exact for a face of the mesher's).
// The flat corner triangle's area left a round bar's end 3% short of its load and its section.
const TRI_RULE = (() => {
  const a = 0.445948490915965, b = 0.091576213509771, wa = 0.223381589678011 / 2, wb = 0.109951743655322 / 2;
  return [[a, a, wa], [1 - 2 * a, a, wa], [a, 1 - 2 * a, wa], [b, b, wb], [1 - 2 * b, b, wb], [b, 1 - 2 * b, wb]];
})();
const faceCache = new WeakMap();
/**
 * A 6-node face [c0, c1, c2, m01, m12, m20] (corners counter-clockwise seen from outside): {area, w: [6] (∫ N dA), nA:
 * Float64Array 18 (∫ N n dA, the outward normal)}. Kept per face object.
 */
export function faceIntegrals(nodes, fc) {
  let r = faceCache.get(fc);
  if (r && r.nodes === nodes) return r;
  const X = fc.n.map((n) => [nodes[3 * n], nodes[3 * n + 1], nodes[3 * n + 2]]);
  const w = new Float64Array(6), nA = new Float64Array(18);
  let area = 0;
  for (const [xi, eta, wt] of TRI_RULE) {
    const L0 = 1 - xi - eta, L1 = xi, L2 = eta;
    const N = [L0 * (2 * L0 - 1), L1 * (2 * L1 - 1), L2 * (2 * L2 - 1), 4 * L0 * L1, 4 * L1 * L2, 4 * L2 * L0];
    // dN/dxi and dN/deta (dL0 = -1, dL1 = 1 along xi; dL0 = -1, dL2 = 1 along eta)
    const dx = [1 - 4 * L0, 4 * L1 - 1, 0, 4 * (L0 - L1), 4 * L2, -4 * L2];
    const de = [1 - 4 * L0, 0, 4 * L2 - 1, -4 * L1, 4 * L1, 4 * (L0 - L2)];
    const tx = [0, 0, 0], te = [0, 0, 0];
    for (let a = 0; a < 6; a++) for (let k = 0; k < 3; k++) { tx[k] += dx[a] * X[a][k]; te[k] += de[a] * X[a][k]; }
    const c = [tx[1] * te[2] - tx[2] * te[1], tx[2] * te[0] - tx[0] * te[2], tx[0] * te[1] - tx[1] * te[0]];
    const J = Math.hypot(c[0], c[1], c[2]);
    area += wt * J;
    for (let a = 0; a < 6; a++) { w[a] += wt * J * N[a]; for (let k = 0; k < 3; k++) nA[3 * a + k] += wt * N[a] * c[k]; }
  }
  r = { nodes, area, w, nA };
  faceCache.set(fc, r);
  return r;
}
/** A load on faces into the load vector f: {faces, pressure} (psi, pushing in) or {faces, F} (a total spread by area). */
export function addFaceLoad(f, nodes, ld) {
  const faces = ld.faces || [];
  if (ld.pressure !== undefined) {
    for (const fc of faces) {
      const { nA } = faceIntegrals(nodes, fc);
      for (let a = 0; a < 6; a++) for (let c = 0; c < 3; c++) f[3 * fc.n[a] + c] -= ld.pressure * nA[3 * a + c];
    }
    return;
  }
  const total = faces.reduce((s, x) => s + faceIntegrals(nodes, x).area, 0) || 1;
  for (const fc of faces) {
    const { w } = faceIntegrals(nodes, fc);
    for (let a = 0; a < 6; a++) for (let c = 0; c < 3; c++) f[3 * fc.n[a] + c] += ((ld.F[c] || 0) * w[a]) / total;
  }
}
/** The faces' area as they lie (curved where their edge middles bow out). */
export const facesArea = (nodes, faces) => faces.reduce((s, x) => s + faceIntegrals(nodes, x).area, 0);

// ------------------------------------------------------------------ the sparse system (3 x 3 blocks, one a node pair)
/** Block rows: for each node, the sorted nodes it shares a tet with (itself included). */
export function blockPattern(mesh, nn) {
  const adj = Array.from({ length: nn }, () => new Set());
  const ne = mesh.tets.length / 10;
  for (let e = 0; e < ne; e++) {
    const ids = mesh.tets.subarray(10 * e, 10 * e + 10);
    for (const a of ids) for (const b of ids) adj[a].add(b);
  }
  const rowPtr = new Uint32Array(nn + 1);
  for (let i = 0; i < nn; i++) rowPtr[i + 1] = rowPtr[i] + adj[i].size;
  const cols = new Uint32Array(rowPtr[nn]);
  for (let i = 0; i < nn; i++) {
    const s = [...adj[i]].sort((x, y) => x - y);
    cols.set(s, rowPtr[i]);
  }
  return { rowPtr, cols, vals: new Float64Array(rowPtr[nn] * 9) };
}
export function blockIndex(S, i, j) {
  let lo = S.rowPtr[i], hi = S.rowPtr[i + 1] - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, c = S.cols[m]; if (c === j) return m; if (c < j) lo = m + 1; else hi = m - 1; }
  return -1;
}
/** y = K x over the free degrees of freedom (fixed ones in and out are zero). */
export function matvec(S, x, y, free) {
  const nn = S.rowPtr.length - 1;
  for (let i = 0; i < nn; i++) {
    let s0 = 0, s1 = 0, s2 = 0;
    for (let k = S.rowPtr[i]; k < S.rowPtr[i + 1]; k++) {
      const j = S.cols[k], v = S.vals, o = 9 * k, x0 = x[3 * j], x1 = x[3 * j + 1], x2 = x[3 * j + 2];
      s0 += v[o] * x0 + v[o + 1] * x1 + v[o + 2] * x2;
      s1 += v[o + 3] * x0 + v[o + 4] * x1 + v[o + 5] * x2;
      s2 += v[o + 6] * x0 + v[o + 7] * x1 + v[o + 8] * x2;
    }
    y[3 * i] = s0 * free[3 * i]; y[3 * i + 1] = s1 * free[3 * i + 1]; y[3 * i + 2] = s2 * free[3 * i + 2];
  }
}

/** Inverses of the 3 x 3 diagonal blocks over the free degrees of freedom (block Jacobi). */
export function blockJacobi(S, free) {
  const nn = S.rowPtr.length - 1;
  const M = new Float64Array(nn * 9);
  for (let i = 0; i < nn; i++) {
    const k = blockIndex(S, i, i), o = 9 * k;
    // the free part of the block (a fixed degree of freedom is 1 on the diagonal, 0 off it)
    const B = [0, 1, 2].map((r) => [0, 1, 2].map((c) => (free[3 * i + r] && free[3 * i + c] ? S.vals[o + 3 * r + c] : r === c ? 1 : 0)));
    const det = B[0][0] * (B[1][1] * B[2][2] - B[1][2] * B[2][1]) - B[0][1] * (B[1][0] * B[2][2] - B[1][2] * B[2][0]) + B[0][2] * (B[1][0] * B[2][1] - B[1][1] * B[2][0]);
    const inv = [
      (B[1][1] * B[2][2] - B[1][2] * B[2][1]) / det, (B[0][2] * B[2][1] - B[0][1] * B[2][2]) / det, (B[0][1] * B[1][2] - B[0][2] * B[1][1]) / det,
      (B[1][2] * B[2][0] - B[1][0] * B[2][2]) / det, (B[0][0] * B[2][2] - B[0][2] * B[2][0]) / det, (B[0][2] * B[1][0] - B[0][0] * B[1][2]) / det,
      (B[1][0] * B[2][1] - B[1][1] * B[2][0]) / det, (B[0][1] * B[2][0] - B[0][0] * B[2][1]) / det, (B[0][0] * B[1][1] - B[0][1] * B[1][0]) / det,
    ];
    M.set(inv, 9 * i);
  }
  return M;
}

/**
 * The preconditioner of a block system over its free degrees of freedom: (r, z) => z ≈ K⁻¹ r, by block symmetric
 * Gauss-Seidel (SSOR) or block Jacobi. Used by pcg and by the eigenvalue solvers (src/sim/solid/eigen.js).
 */
export function preconditioner(S, free, { precond = 'ssor', omega = 1.2 } = {}) {
  const n = free.length, nn = n / 3;
  const M = blockJacobi(S, free);
  const diag = new Uint32Array(nn);
  for (let i = 0; i < nn; i++) diag[i] = blockIndex(S, i, i);
  const V = S.vals, C = S.cols, RP = S.rowPtr;
  /** out_i = w Dinv_i (in_i - sum over j on one side of i of K_ij out_j), the free components only (rows hold their
   * columns in order, so the blocks left of i come before its diagonal block and the ones right of it after). */
  const sweep = (inp, out, forward) => {
    for (let s = 0; s < nn; s++) {
      const i = forward ? s : nn - 1 - s;
      let a = inp[3 * i], b = inp[3 * i + 1], c = inp[3 * i + 2];
      const k0 = forward ? RP[i] : diag[i] + 1, k1 = forward ? diag[i] : RP[i + 1];
      for (let k = k0; k < k1; k++) {
        const j = C[k], o = 9 * k, x0 = out[3 * j], x1 = out[3 * j + 1], x2 = out[3 * j + 2];
        a -= V[o] * x0 + V[o + 1] * x1 + V[o + 2] * x2;
        b -= V[o + 3] * x0 + V[o + 4] * x1 + V[o + 5] * x2;
        c -= V[o + 6] * x0 + V[o + 7] * x1 + V[o + 8] * x2;
      }
      const o = 9 * i;
      out[3 * i] = omega * (M[o] * a + M[o + 1] * b + M[o + 2] * c) * free[3 * i];
      out[3 * i + 1] = omega * (M[o + 3] * a + M[o + 4] * b + M[o + 5] * c) * free[3 * i + 1];
      out[3 * i + 2] = omega * (M[o + 6] * a + M[o + 7] * b + M[o + 8] * c) * free[3 * i + 2];
    }
  };
  // the diagonal blocks over the free degrees of freedom, divided by w
  const Dw = new Float64Array(nn * 9);
  for (let i = 0; i < nn; i++) for (let rr = 0; rr < 3; rr++) for (let cc = 0; cc < 3; cc++) {
    Dw[9 * i + 3 * rr + cc] = free[3 * i + rr] && free[3 * i + cc] ? V[9 * diag[i] + 3 * rr + cc] / omega : 0;
  }
  const y = new Float64Array(n), w = new Float64Array(n);
  const k2 = (2 - omega) / omega;
  return precond === 'ssor' ? (r, z) => {
    // M = (D/w + L) (D/w)^-1 (D/w + U) w / (2 - w): forward sweep, the diagonal blocks, backward sweep
    sweep(r, y, true);
    for (let i = 0; i < nn; i++) {
      const o = 9 * i, a = y[3 * i], b = y[3 * i + 1], c = y[3 * i + 2];
      w[3 * i] = Dw[o] * a + Dw[o + 1] * b + Dw[o + 2] * c;
      w[3 * i + 1] = Dw[o + 3] * a + Dw[o + 4] * b + Dw[o + 5] * c;
      w[3 * i + 2] = Dw[o + 6] * a + Dw[o + 7] * b + Dw[o + 8] * c;
    }
    sweep(w, z, false);
    for (let i = 0; i < n; i++) z[i] *= k2;
  } : (r, z) => {
    for (let i = 0; i < nn; i++) {
      const o = 9 * i, a = r[3 * i], b = r[3 * i + 1], c = r[3 * i + 2];
      z[3 * i] = (M[o] * a + M[o + 1] * b + M[o + 2] * c) * free[3 * i];
      z[3 * i + 1] = (M[o + 3] * a + M[o + 4] * b + M[o + 5] * c) * free[3 * i + 1];
      z[3 * i + 2] = (M[o + 6] * a + M[o + 7] * b + M[o + 8] * c) * free[3 * i + 2];
    }
  };
}

/**
 * Conjugate gradients on K u = f over the free degrees of freedom, preconditioned by block symmetric Gauss-Seidel
 * (SSOR, the 3 x 3 node blocks; about a third of block Jacobi's iterations on a cantilever) or block Jacobi.
 */
export function pcg(S, f, free, { tol = 1e-10, maxIt = 20000, precond = 'ssor', omega = 1.2, x0 = null, onIter = null, every = 25, P: P0 = null } = {}) {
  const n = f.length, nn = n / 3;
  const u = new Float64Array(n), r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  for (let i = 0; i < n; i++) r[i] = f[i] * free[i];
  // a start from a guess (the last solve's answer: the shape optimizer's next step, a contact pass): r = f - K u0
  if (x0) {
    for (let i = 0; i < n; i++) u[i] = x0[i] * free[i];
    matvec(S, u, q, free);
    for (let i = 0; i < n; i++) r[i] -= q[i];
  }
  const P = P0 || preconditioner(S, free, { precond, omega });
  const prec = () => P(r, z);
  prec();
  p.set(z);
  let rz = 0, fn = 0;
  for (let i = 0; i < n; i++) { rz += r[i] * z[i]; fn += f[i] * f[i] * free[i]; }
  fn = Math.sqrt(fn);
  if (fn === 0) return { u: new Float64Array(n), iterations: 0, residual: 0 };
  let it = 0, res = 1;
  for (; it < maxIt; it++) {
    matvec(S, p, q, free);
    let pq = 0;
    for (let i = 0; i < n; i++) pq += p[i] * q[i];
    const alpha = rz / pq;
    let rr = 0;
    for (let i = 0; i < n; i++) { u[i] += alpha * p[i]; r[i] -= alpha * q[i]; rr += r[i] * r[i]; }
    res = Math.sqrt(rr) / fn;
    if (res < tol) { it++; break; }
    if (onIter && it % every === 0) onIter(it, res);
    prec();
    let rz2 = 0;
    for (let i = 0; i < n; i++) rz2 += r[i] * z[i];
    const beta = rz2 / rz;
    rz = rz2;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
  }
  return { u, iterations: it, residual: res };
}

// ------------------------------------------------------------------ the study
/**
 * Solve a part's static study. mesh: {nodes, tets} (10-node). study: {E, nu, Fy (yield, psi), density (lb/in³) and
 * gravity (true: its own weight, -Z), fixed: Map or object node -> 'xyz' (the directions held), loads: [{node, F: [x,
 * y, z]}, {faces: [face records from boundaryFaces], F: [x, y, z]} (a total force spread by area), {faces, pressure}
 * (psi, pushing in)]}. Returns {u (Float64Array), vm (von Mises at each node, averaged over the tets that share it),
 * maxMove, maxVm, leastSf, at (the node of the least safety factor), reactions [x, y, z] (the supports' total),
 * volume, weight, iterations, residual}.
 */
export function solveStatic(mesh, study) {
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const D = elasticity(study.E, study.nu);
  const S = blockPattern(mesh, nn);
  const f = new Float64Array(3 * nn);
  let volume = 0;
  const rho = study.density || 0;
  for (let e = 0; e < ne; e++) {
    const X = elementX(mesh, e);
    const { K, vol } = elementStiffness(X, D);
    volume += vol;
    const ids = mesh.tets.subarray(10 * e, 10 * e + 10);
    for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) {
      const k = blockIndex(S, ids[a], ids[b]), o = 9 * k;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S.vals[o + 3 * i + j] += K[(3 * a + i) * 30 + 3 * b + j];
    }
    if (study.gravity && rho > 0) {
      // a constant body force on a 10-node tet: -1/20 of it to each corner, 1/5 to each edge middle
      const W = rho * vol;
      for (let a = 0; a < 10; a++) f[3 * ids[a] + 2] -= W * (a < 4 ? -1 / 20 : 1 / 5);
    }
  }
  for (const ld of study.loads || []) {
    if (ld.node !== undefined) { for (let c = 0; c < 3; c++) f[3 * ld.node + c] += ld.F[c] || 0; continue; }
    // a constant traction on a 6-node triangle (a flat one: nothing to the corners, a third to each edge middle)
    addFaceLoad(f, mesh.nodes, ld);
  }
  const free = new Float64Array(3 * nn).fill(1);
  const fixed = study.fixed instanceof Map ? study.fixed : new Map(Object.entries(study.fixed || {}).map(([k, v]) => [+k, v]));
  for (const [n, dirs] of fixed) for (const [c, ch] of ['x', 'y', 'z'].entries()) if (String(dirs).includes(ch)) free[3 * n + c] = 0;
  if (fixed.size === 0) throw new Error('Nothing holds the part: add a support');
  const { u, iterations, residual } = pcg(S, f, free, study.solver);
  // the supports' reactions: K u - f on the fixed degrees of freedom
  const Ku = new Float64Array(3 * nn);
  matvec(S, u, Ku, new Float64Array(3 * nn).fill(1));
  const reactions = [0, 0, 0];
  for (let i = 0; i < 3 * nn; i++) if (!free[i]) reactions[i % 3] += Ku[i] - f[i];
  // stresses at each tet's own nodes, averaged where tets meet
  const vmSum = new Float64Array(nn), cnt = new Uint16Array(nn);
  const NODE_L = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], ...EDGES.map(([i, j]) => { const L = [0, 0, 0, 0]; L[i] = 0.5; L[j] = 0.5; return L; })];
  const ue = new Float64Array(30);
  for (let e = 0; e < ne; e++) {
    const X = elementX(mesh, e);
    const ids = mesh.tets.subarray(10 * e, 10 * e + 10);
    for (let a = 0; a < 10; a++) for (let c = 0; c < 3; c++) ue[3 * a + c] = u[3 * ids[a] + c];
    for (let a = 0; a < 10; a++) {
      const { G } = gradients(X, NODE_L[a]);
      vmSum[ids[a]] += vonMises(stressAt(G, ue, D));
      cnt[ids[a]]++;
    }
  }
  const vm = new Float64Array(nn);
  let maxVm = 0, at = -1, maxMove = 0;
  for (let n = 0; n < nn; n++) {
    vm[n] = cnt[n] ? vmSum[n] / cnt[n] : 0;
    if (vm[n] > maxVm) { maxVm = vm[n]; at = n; }
    maxMove = Math.max(maxMove, Math.hypot(u[3 * n], u[3 * n + 1], u[3 * n + 2]));
  }
  return {
    u, vm, maxVm, at, maxMove, leastSf: maxVm > 0 && study.Fy ? study.Fy / maxVm : Infinity,
    reactions, volume, weight: rho * volume, iterations, residual,
  };
}

// ------------------------------------------------------------------ a box mesh (tests, and a block's quick study)
/**
 * A box from [x0, y0, z0] to [x1, y1, z1] cut into nx x ny x nz bricks of 6 corner tets each (every brick split the
 * same way, so neighbours share faces), then made quadratic. Returns the 10-node mesh and its grid (to pick nodes).
 */
export function boxMesh([x0, y0, z0], [x1, y1, z1], nx, ny, nz) {
  const id = (i, j, k) => i + (nx + 1) * (j + (ny + 1) * k);
  const nodes = [];
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.push(x0 + ((x1 - x0) * i) / nx, y0 + ((y1 - y0) * j) / ny, z0 + ((z1 - z0) * k) / nz);
  const tets = [];
  // a brick's six tets: the paths from its corner (0,0,0) to (1,1,1) one axis at a time
  const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const vol = (a, b, c, d) => {
    const P = (n) => [nodes[3 * n], nodes[3 * n + 1], nodes[3 * n + 2]];
    const [p, q, r, s] = [a, b, c, d].map(P);
    const u = q.map((v, t) => v - p[t]), v = r.map((w, t) => w - p[t]), w = s.map((x, t) => x - p[t]);
    return u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    for (const pm of PERMS) {
      const c = [0, 0, 0];
      const pts = [id(i, j, k)];
      for (const ax of pm) { c[ax] = 1; pts.push(id(i + c[0], j + c[1], k + c[2])); }
      let [a, b, cc, d] = pts;
      if (vol(a, b, cc, d) < 0) [b, cc] = [cc, b];
      tets.push(a, b, cc, d);
    }
  }
  return { ...quadratic(nodes, tets), grid: { nx, ny, nz, id } };
}
