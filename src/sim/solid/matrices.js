// SIMULATION for parts: the matrices beyond the stiffness (src/sim/solid/fea.js keeps the stiffness, the 3 x 3 block
// pattern and the block conjugate gradients). Pure numbers: no DOM, no kernel.
//
//   scalarOn(S)                            a matrix with one number per node pair, on the stiffness's own pattern
//                                          (mass, conduction, geometric stiffness: each acts on x, y, z alike)
//   addScalar(M, ids, m10)                 add a 10 x 10 element matrix into it
//   scalarMul(M, x, y, free?)              y = M x, x and y one number a node
//   scalarMul3(M, x, y, free?)             y = (M ⊗ I3) x, x and y three numbers a node (mass, geometric stiffness)
//   scalarPcg(M, b, {fixed, values, ...})  conjugate gradients on a scalar system (heat), symmetric Gauss-Seidel
//   tetMass(X), tetConduction(X, k), tetGeometric(X, stresses), tetThermalLoad(X, D, alpha, dT)  element pieces
//   TET_NODE_SHARE, TRI6_NODE_SHARE, tri6Mass(area)                                    the exact shares on faces
//
// Units: the caller's (the app: inches, pounds, seconds; heat in BTU/hr, °F).
import { GAUSS, GW, gradients, elementX } from './fea.js';

// ------------------------------------------------------------------ exact integrals of the quadratic shapes
// ∫ L0^a L1^b L2^c L3^d dV = a! b! c! d! 3! V / (a + b + c + d + 3)!   (and on a triangle 2! A / (a + b + c + 2)!)
const fact = (n) => (n <= 1 ? 1 : n * fact(n - 1));
/** A shape function of the 10-node tet as a polynomial in L: [[coef, [a, b, c, d]], ...]. */
const TET_EDGES = [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]];
function tetShapePoly(k) {
  if (k < 4) { const two = [0, 0, 0, 0], one = [0, 0, 0, 0]; two[k] = 2; one[k] = 1; return [[2, two], [-1, one]]; }
  const [i, j] = TET_EDGES[k - 4], e = [0, 0, 0, 0]; e[i] = 1; e[j] = 1;
  return [[4, e]];
}
const TRI_EDGES = [[0, 1], [1, 2], [2, 0]];
function triShapePoly(k) {
  if (k < 3) { const two = [0, 0, 0], one = [0, 0, 0]; two[k] = 2; one[k] = 1; return [[2, two], [-1, one]]; }
  const [i, j] = TRI_EDGES[k - 3], e = [0, 0, 0]; e[i] = 1; e[j] = 1;
  return [[4, e]];
}
function intMonomial(pw, dim) {
  // dim 3: per unit volume (V = 1); dim 2: per unit area
  const sum = pw.reduce((s, v) => s + v, 0);
  return (pw.reduce((p, v) => p * fact(v), 1) * fact(dim)) / fact(sum + dim);
}
function integrateProduct(pa, pb, dim) {
  let s = 0;
  for (const [ca, ea] of pa) for (const [cb, eb] of pb) s += ca * cb * intMonomial(ea.map((v, t) => v + eb[t]), dim);
  return s;
}
/** ∫ N_a N_b dV over a straight-sided 10-node tet of volume 1 (the consistent mass's shares). */
export const TET_MASS = (() => {
  const P = Array.from({ length: 10 }, (_, k) => tetShapePoly(k));
  return P.map((a) => P.map((b) => integrateProduct(a, b, 3)));
})();
/** ∫ N_a dV per unit volume: -1/20 at a corner, 1/5 at an edge middle. */
export const TET_NODE_SHARE = Array.from({ length: 10 }, (_, k) => tetShapePoly(k).reduce((s, [c, e]) => s + c * intMonomial(e, 3), 0));
/** ∫ N_a dA per unit area of a 6-node triangle: 0 at a corner, 1/3 at an edge middle. */
export const TRI6_NODE_SHARE = Array.from({ length: 6 }, (_, k) => triShapePoly(k).reduce((s, [c, e]) => s + c * intMonomial(e, 2), 0));
/** ∫ N_a N_b dA per unit area of a 6-node triangle (convection, radiation). */
export const TRI6_MASS = (() => {
  const P = Array.from({ length: 6 }, (_, k) => triShapePoly(k));
  return P.map((a) => P.map((b) => integrateProduct(a, b, 2)));
})();

// ------------------------------------------------------------------ element pieces
/** Volume of a straight-sided tet from its 10 node coordinates (the corners). */
export function tetVolume(X) {
  const ax = X[3] - X[0], ay = X[4] - X[1], az = X[5] - X[2];
  const bx = X[6] - X[0], by = X[7] - X[1], bz = X[8] - X[2];
  const cx = X[9] - X[0], cy = X[10] - X[1], cz = X[11] - X[2];
  return (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
}

/** Consistent mass shares ∫ ρ N_a N_b dV (10 x 10, row-major) for density rho. */
export function tetMass(X, rho) {
  const V = tetVolume(X), out = new Float64Array(100);
  for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) out[a * 10 + b] = rho * V * TET_MASS[a][b];
  return out;
}

/** ∫ ∇N_a · ∇N_b dV (10 x 10), times a scalar k (conduction), and the gradients at the 4 points for later. */
export function tetConduction(X, k) {
  const out = new Float64Array(100);
  for (const L of GAUSS) {
    const { G, det } = gradients(X, L);
    const w = det * GW * k;
    for (let a = 0; a < 10; a++) {
      const ax = G[3 * a], ay = G[3 * a + 1], az = G[3 * a + 2];
      for (let b = a; b < 10; b++) {
        const v = w * (ax * G[3 * b] + ay * G[3 * b + 1] + az * G[3 * b + 2]);
        out[a * 10 + b] += v;
        if (b !== a) out[b * 10 + a] += v;
      }
    }
  }
  return out;
}

/**
 * Geometric (stress) stiffness ∫ ∇N_aᵀ σ ∇N_b dV (10 x 10; it acts on x, y and z alike). sig: the stress (Voigt xx yy
 * zz xy yz zx) at each of the 4 points, a Float64Array of 24.
 */
export function tetGeometric(X, sig) {
  const out = new Float64Array(100);
  GAUSS.forEach((L, g) => {
    const { G, det } = gradients(X, L);
    const w = det * GW;
    const sxx = sig[6 * g], syy = sig[6 * g + 1], szz = sig[6 * g + 2], sxy = sig[6 * g + 3], syz = sig[6 * g + 4], szx = sig[6 * g + 5];
    for (let a = 0; a < 10; a++) {
      const ax = G[3 * a], ay = G[3 * a + 1], az = G[3 * a + 2];
      // σ ∇N_a
      const tx = sxx * ax + sxy * ay + szx * az, ty = sxy * ax + syy * ay + syz * az, tz = szx * ax + syz * ay + szz * az;
      for (let b = a; b < 10; b++) {
        const v = w * (G[3 * b] * tx + G[3 * b + 1] * ty + G[3 * b + 2] * tz);
        out[a * 10 + b] += v;
        if (b !== a) out[b * 10 + a] += v;
      }
    }
  });
  return out;
}

// the 5-point rule (exact to degree 3): the thermal load, whose integrand is a gradient (linear) times a temperature (quadratic)
const K5 = [[0.25, 0.25, 0.25, 0.25, -2 / 15], ...[0, 1, 2, 3].map((k) => { const L = [1 / 6, 1 / 6, 1 / 6, 1 / 6, 3 / 40]; L[k] = 0.5; return L; })];
const K5L = K5.map((P) => P.slice(0, 4)); // (fixed arrays: gradients() keeps its derivatives per point array)
const shapeAt = (L) => {
  const N = new Float64Array(10);
  for (let i = 0; i < 4; i++) N[i] = L[i] * (2 * L[i] - 1);
  TET_EDGES.forEach(([i, j], e) => { N[4 + e] = 4 * L[i] * L[j]; });
  return N;
};
/**
 * The nodal forces of a temperature change: ∫ Bᵀ D ε0 dV with ε0 = α ΔT (1, 1, 1, 0, 0, 0), ΔT interpolated from the
 * element's 10 node values dT. D: the 6 x 6 elasticity. -> Float64Array(30).
 */
export function tetThermalLoad(X, D, alpha, dT) {
  const f = new Float64Array(30);
  // D ε0 for ε0 = (1,1,1,0,0,0): the sums of D's first three columns
  const s0 = D[0][0] + D[0][1] + D[0][2], s1 = D[1][0] + D[1][1] + D[1][2], s2 = D[2][0] + D[2][1] + D[2][2];
  for (let q = 0; q < K5.length; q++) {
    const L = K5L[q], wt = K5[q][4];
    const { G, det } = gradients(X, L);
    const N = shapeAt(L);
    let t = 0;
    for (let a = 0; a < 10; a++) t += N[a] * dT[a];
    const w = det * wt * alpha * t;
    for (let a = 0; a < 10; a++) {
      f[3 * a] += G[3 * a] * s0 * w;
      f[3 * a + 1] += G[3 * a + 1] * s1 * w;
      f[3 * a + 2] += G[3 * a + 2] * s2 * w;
    }
  }
  return f;
}
export { shapeAt as tetShapeAt };

// ------------------------------------------------------------------ scalar matrices on the stiffness's pattern
/** A scalar matrix on block pattern S's own rows and columns (one number a node pair). */
export function scalarOn(S) {
  return { rowPtr: S.rowPtr, cols: S.cols, vals: new Float64Array(S.cols.length), diag: diagIndex(S) };
}
function diagIndex(S) {
  const nn = S.rowPtr.length - 1, d = new Uint32Array(nn);
  for (let i = 0; i < nn; i++) {
    let lo = S.rowPtr[i], hi = S.rowPtr[i + 1] - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, c = S.cols[m]; if (c === i) { d[i] = m; break; } if (c < i) lo = m + 1; else hi = m - 1; }
  }
  return d;
}
export function scalarIndex(M, i, j) {
  let lo = M.rowPtr[i], hi = M.rowPtr[i + 1] - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, c = M.cols[m]; if (c === j) return m; if (c < j) lo = m + 1; else hi = m - 1; }
  return -1;
}
/** Add a 10 x 10 element matrix m (row-major) at nodes ids. */
export function addScalar(M, ids, m10) {
  for (let a = 0; a < 10; a++) {
    const ia = ids[a];
    for (let b = 0; b < 10; b++) {
      const v = m10[a * 10 + b];
      if (v) M.vals[scalarIndex(M, ia, ids[b])] += v;
    }
  }
}
/** y = M x (one number a node); free (optional, one a node): rows and columns of the others are left out. */
export function scalarMul(M, x, y, free = null) {
  const n = M.rowPtr.length - 1, V = M.vals, C = M.cols, R = M.rowPtr;
  for (let i = 0; i < n; i++) {
    let s = 0;
    if (free) { if (!free[i]) { y[i] = 0; continue; } for (let k = R[i]; k < R[i + 1]; k++) s += V[k] * x[C[k]] * free[C[k]]; }
    else for (let k = R[i]; k < R[i + 1]; k++) s += V[k] * x[C[k]];
    y[i] = s;
  }
}
/** y = (M ⊗ I3) x: x and y three numbers a node; free (three a node) masks rows and columns. */
export function scalarMul3(M, x, y, free = null) {
  const n = M.rowPtr.length - 1, V = M.vals, C = M.cols, R = M.rowPtr;
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0, c = 0;
    for (let k = R[i]; k < R[i + 1]; k++) { const j = 3 * C[k], v = V[k]; a += v * x[j]; b += v * x[j + 1]; c += v * x[j + 2]; }
    if (free) { y[3 * i] = a * free[3 * i]; y[3 * i + 1] = b * free[3 * i + 1]; y[3 * i + 2] = c * free[3 * i + 2]; } else { y[3 * i] = a; y[3 * i + 1] = b; y[3 * i + 2] = c; }
  }
}

/**
 * Solve a scalar system M T = b (heat) with some values given (fixed: Uint8Array a node, values: the given values),
 * by conjugate gradients with symmetric Gauss-Seidel preconditioning. Returns {x, iterations, residual}.
 */
export function scalarPcg(M, b, { fixed = null, values = null, tol = 1e-10, maxIt = 20000, omega = 1.2, x0 = null, onIter = null, every = 25 } = {}) {
  const n = M.rowPtr.length - 1, V = M.vals, C = M.cols, R = M.rowPtr, D = M.diag;
  const free = new Float64Array(n).fill(1);
  if (fixed) for (let i = 0; i < n; i++) if (fixed[i]) free[i] = 0;
  // the given values move to the right side: b - M x_given
  const xg = new Float64Array(n);
  if (fixed && values) for (let i = 0; i < n; i++) if (fixed[i]) xg[i] = values[i];
  const rhs = new Float64Array(n), t = new Float64Array(n);
  scalarMul(M, xg, t);
  for (let i = 0; i < n; i++) rhs[i] = (b[i] - t[i]) * free[i];
  const x = new Float64Array(n), r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n), y = new Float64Array(n);
  if (x0) { for (let i = 0; i < n; i++) x[i] = x0[i] * free[i]; scalarMul(M, x, q, free); for (let i = 0; i < n; i++) r[i] = rhs[i] - q[i]; } else r.set(rhs);
  const k2 = (2 - omega) / omega;
  const prec = () => {
    // forward sweep, the diagonal, backward sweep
    for (let i = 0; i < n; i++) {
      if (!free[i]) { y[i] = 0; continue; }
      let s = r[i];
      for (let k = R[i]; k < D[i]; k++) s -= V[k] * y[C[k]] * free[C[k]];
      y[i] = (omega * s) / V[D[i]];
    }
    for (let i = 0; i < n; i++) y[i] *= V[D[i]] / omega;
    for (let i = n - 1; i >= 0; i--) {
      if (!free[i]) { z[i] = 0; continue; }
      let s = y[i];
      for (let k = D[i] + 1; k < R[i + 1]; k++) s -= V[k] * z[C[k]] * free[C[k]];
      z[i] = (omega * s) / V[D[i]];
    }
    for (let i = 0; i < n; i++) z[i] *= k2;
  };
  let bn = 0;
  for (let i = 0; i < n; i++) bn += rhs[i] * rhs[i];
  bn = Math.sqrt(bn);
  const done = (it, res) => { for (let i = 0; i < n; i++) x[i] = free[i] ? x[i] : xg[i]; return { x, iterations: it, residual: res }; };
  if (bn === 0) return done(0, 0);
  prec();
  p.set(z);
  let rz = 0;
  for (let i = 0; i < n; i++) rz += r[i] * z[i];
  let it = 0, res = 1;
  for (; it < maxIt; it++) {
    scalarMul(M, p, q, free);
    let pq = 0;
    for (let i = 0; i < n; i++) pq += p[i] * q[i];
    const al = rz / pq;
    let rr = 0;
    for (let i = 0; i < n; i++) { x[i] += al * p[i]; r[i] -= al * q[i]; rr += r[i] * r[i]; }
    res = Math.sqrt(rr) / bn;
    if (res < tol) { it++; break; }
    if (onIter && it % every === 0) onIter(it, res);
    prec();
    let rz2 = 0;
    for (let i = 0; i < n; i++) rz2 += r[i] * z[i];
    const be = rz2 / rz;
    rz = rz2;
    for (let i = 0; i < n; i++) p[i] = z[i] + be * p[i];
  }
  return done(it, res);
}

/** A 6-node triangle's ∫ N_a N_b dA (6 x 6) for its area. */
export const tri6Mass = (area) => TRI6_MASS.map((row) => row.map((v) => v * area));

export { elementX };
