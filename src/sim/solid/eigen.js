// SIMULATION's eigenvalue solvers (vibration modes, buckling): the smallest eigenvalues of A x = λ B x, B symmetric
// positive definite, A symmetric (it may be indefinite: buckling's stress stiffness). Pure numbers.
//
//   symEig(A, n) -> {values (ascending), vectors (column k at [i * n + k])}     dense symmetric, cyclic Jacobi
//   genEig(A, B, n, {drop}) -> {values, vectors}                               dense A x = λ B x through B's eigen basis
//                                                                              (directions B barely sees are dropped)
//   lobpcg({n, A, B, T, m, nev, tol, maxIt, free, onIter, X0}) -> {values, vectors: [Float64Array], iterations, residuals}
//     the locally optimal block preconditioned conjugate gradient method: A(x, y), B(x, y), T(r, z) apply the matrices
//     and the preconditioner (z ≈ A⁻¹ r, or ≈ B⁻¹ r for buckling's B = K) to vectors of n numbers; `free` (n, 1 or 0)
//     keeps held unknowns at zero. m vectors are iterated, the first nev must meet tol.

/** Dense symmetric eigen problem (cyclic Jacobi). A: row-major n x n (copied). */
export function symEig(A0, n) {
  const A = Float64Array.from(A0);
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0, tot = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = A[i * n + j] ** 2; tot += v; if (i !== j) off += v; }
    if (off <= 1e-30 * tot || off === 0) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      const apq = A[p * n + q];
      if (Math.abs(apq) < 1e-300) continue;
      const app = A[p * n + p], aqq = A[q * n + q];
      const th = (aqq - app) / (2 * apq);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) {
        const akp = A[k * n + p], akq = A[k * n + q];
        A[k * n + p] = c * akp - s * akq; A[k * n + q] = s * akp + c * akq;
      }
      for (let k = 0; k < n; k++) {
        const apk = A[p * n + k], aqk = A[q * n + k];
        A[p * n + k] = c * apk - s * aqk; A[q * n + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < n; k++) {
        const vkp = V[k * n + p], vkq = V[k * n + q];
        V[k * n + p] = c * vkp - s * vkq; V[k * n + q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [...Array(n).keys()].sort((a, b) => A[a * n + a] - A[b * n + b]);
  const values = order.map((k) => A[k * n + k]);
  const vectors = new Float64Array(n * n);
  order.forEach((k, c) => { for (let i = 0; i < n; i++) vectors[i * n + c] = V[i * n + k]; });
  return { values, vectors };
}

/**
 * Dense A x = λ B x, B symmetric positive semi-definite: B = Q d Qᵀ, the directions with d over drop x max(d) kept,
 * Z = Q d^-1/2, C = Zᵀ A Z, its eigen pairs, x = Z y (B-orthonormal). Returns k <= n pairs, ascending.
 */
export function genEig(A, B, n, { drop = 1e-12 } = {}) {
  const b = symEig(B, n);
  const dmax = Math.max(...b.values.map(Math.abs), 0);
  const keep = [];
  for (let k = 0; k < n; k++) if (b.values[k] > drop * dmax && b.values[k] > 0) keep.push(k);
  const r = keep.length;
  const Z = new Float64Array(n * r);
  keep.forEach((k, c) => { const s = 1 / Math.sqrt(b.values[k]); for (let i = 0; i < n; i++) Z[i * r + c] = b.vectors[i * n + k] * s; });
  // C = Zᵀ A Z
  const AZ = new Float64Array(n * r);
  for (let i = 0; i < n; i++) for (let c = 0; c < r; c++) { let s = 0; for (let j = 0; j < n; j++) s += A[i * n + j] * Z[j * r + c]; AZ[i * r + c] = s; }
  const C = new Float64Array(r * r);
  for (let a = 0; a < r; a++) for (let c = a; c < r; c++) { let s = 0; for (let i = 0; i < n; i++) s += Z[i * r + a] * AZ[i * r + c]; C[a * r + c] = s; C[c * r + a] = s; }
  const e = symEig(C, r);
  const X = new Float64Array(n * r);
  for (let i = 0; i < n; i++) for (let c = 0; c < r; c++) { let s = 0; for (let a = 0; a < r; a++) s += Z[i * r + a] * e.vectors[a * r + c]; X[i * r + c] = s; }
  return { values: e.values, vectors: X, k: r };
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/**
 * LOBPCG for the smallest eigenvalues of A x = λ B x. Each vector set is kept with its A and B products, so a step
 * costs one A, one B and one T product per vector still moving.
 */
export function lobpcg({ n, A, B, T, m, nev = m, tol = 1e-6, maxIt = 500, free = null, onIter = null, X0 = null, seed = 1 }) {
  const mask = (v) => { if (free) for (let i = 0; i < n; i++) v[i] *= free[i]; return v; };
  // a repeatable start (a fixed seed: the same model gives the same answer)
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 - 0.5; };
  let X = [];
  for (let k = 0; k < m; k++) X.push(mask(X0?.[k] ? Float64Array.from(X0[k]) : Float64Array.from({ length: n }, rnd)));
  const apply = (F, v) => { const y = new Float64Array(n); F(v, y); return mask(y); };
  let AX = X.map((v) => apply(A, v)), BX = X.map((v) => apply(B, v));
  let P = [], AP = [], BP = [];
  let values = new Array(m).fill(0), residuals = new Array(m).fill(Infinity);
  // Rayleigh-Ritz over a set of vectors (with their products): the m lowest combinations
  const ritz = (S, AS, BS) => {
    const k = S.length;
    // scale each to unit B-norm first (the Gram matrices stay well balanced)
    for (let c = 0; c < k; c++) {
      const nb = Math.sqrt(Math.abs(dot(S[c], BS[c]))) || 1;
      if (nb !== 1) for (const v of [S[c], AS[c], BS[c]]) for (let i = 0; i < n; i++) v[i] /= nb;
    }
    const GA = new Float64Array(k * k), GB = new Float64Array(k * k);
    for (let a = 0; a < k; a++) for (let b = a; b < k; b++) {
      const ga = 0.5 * (dot(S[a], AS[b]) + dot(S[b], AS[a])), gb = 0.5 * (dot(S[a], BS[b]) + dot(S[b], BS[a]));
      GA[a * k + b] = ga; GA[b * k + a] = ga; GB[a * k + b] = gb; GB[b * k + a] = gb;
    }
    return { k, ...genEig(GA, GB, k, { drop: 1e-10 }) };
  };
  const combine = (sets, C, kc, col) => {
    // sum over the rows of C (the vectors of sets, in order) of C[row, col] x vector
    const out = new Float64Array(n);
    let row = 0;
    for (const set of sets) for (const v of set) { const c = C[row * kc + col]; if (c) for (let i = 0; i < n; i++) out[i] += c * v[i]; row++; }
    return out;
  };
  // the start: Ritz over X itself
  {
    const r = ritz(X, AX, BX);
    const cols = Math.min(m, r.values.length);
    const nx = [], nax = [], nbx = [];
    for (let c = 0; c < cols; c++) { nx.push(combine([X], r.vectors, r.k, c)); nax.push(combine([AX], r.vectors, r.k, c)); nbx.push(combine([BX], r.vectors, r.k, c)); }
    X = nx; AX = nax; BX = nbx; values = r.values.slice(0, cols);
  }
  let it = 0;
  for (; it < maxIt; it++) {
    // residuals
    const R = X.map((x, k) => { const r = new Float64Array(n); for (let i = 0; i < n; i++) r[i] = AX[k][i] - values[k] * BX[k][i]; return mask(r); });
    residuals = R.map((r, k) => Math.sqrt(dot(r, r)) / (Math.sqrt(dot(AX[k], AX[k])) + Math.abs(values[k]) * Math.sqrt(dot(BX[k], BX[k])) || 1));
    const active = [];
    for (let k = 0; k < X.length; k++) if (residuals[k] > tol) active.push(k);
    if (onIter) onIter(it, residuals, values);
    if (!active.slice().filter((k) => k < nev).length) break;
    // the preconditioned residuals of the vectors still moving, made B-orthogonal to X
    const W = active.map((k) => apply(T, R[k]));
    for (const w of W) for (let c = 0; c < X.length; c++) { const a = dot(w, BX[c]); if (a) for (let i = 0; i < n; i++) w[i] -= a * X[c][i]; }
    const AW = W.map((w) => apply(A, w)), BW = W.map((w) => apply(B, w));
    const useP = P.length ? active.map((k) => k).filter((k) => P[k]) : [];
    const Ps = useP.map((k) => P[k]), APs = useP.map((k) => AP[k]), BPs = useP.map((k) => BP[k]);
    const S = [...X, ...W, ...Ps], AS = [...AX, ...AW, ...APs], BS = [...BX, ...BW, ...BPs];
    let r = ritz(S, AS, BS);
    let sets = [[X, W, Ps], [AX, AW, APs], [BX, BW, BPs]];
    if (r.values.length < X.length) {
      // the directions became dependent: restart without P
      r = ritz([...X, ...W], [...AX, ...AW], [...BX, ...BW]);
      sets = [[X, W, []], [AX, AW, []], [BX, BW, []]];
    }
    const cols = Math.min(X.length, r.values.length);
    const nx = [], nax = [], nbx = [], np = [], nap = [], nbp = [];
    const xRows = X.length;
    for (let c = 0; c < cols; c++) {
      nx.push(combine(sets[0], r.vectors, r.k, c)); nax.push(combine(sets[1], r.vectors, r.k, c)); nbx.push(combine(sets[2], r.vectors, r.k, c));
      // the search direction: the part of the new vector made of W and P
      const Cp = Float64Array.from(r.vectors);
      for (let row = 0; row < xRows; row++) Cp[row * r.k + c] = 0;
      np.push(combine(sets[0], Cp, r.k, c)); nap.push(combine(sets[1], Cp, r.k, c)); nbp.push(combine(sets[2], Cp, r.k, c));
    }
    X = nx; AX = nax; BX = nbx; P = np; AP = nap; BP = nbp;
    values = r.values.slice(0, cols);
  }
  return { values, vectors: X, iterations: it, residuals };
}

/**
 * Subspace iteration for A x = λ B x with A positive definite and solved, not multiplied: X <- A⁻¹ (B X), then
 * Rayleigh-Ritz (the Ritz values come from Bᵣ y = μ Aᵣ y, μ = 1 / λ). It finds the largest |μ| first, so it suits
 * buckling (B = -Kσ: the loads' multipliers are 1 / μ for the largest positive μ) and vibration (B = M). Each solve
 * starts from the last pass's answer, μ x (an eigenvector's own image), so passes near the end cost little.
 *   solve(b, x0) -> x (A x = b);  Aop(x, y), Bop(x, y): products; m vectors, nev wanted.
 * Returns {values: μ, largest first (signed), vectors (A-orthonormal), iterations}.
 */
export function subspace({ n, solve, Aop, Bop, m, nev = m, tol = 1e-6, maxIt = 60, free = null, onIter = null, seed = 7, signed = false }) {
  const mask = (v) => { if (free) for (let i = 0; i < n; i++) v[i] *= free[i]; return v; };
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 - 0.5; };
  let X = Array.from({ length: m }, () => mask(Float64Array.from({ length: n }, rnd)));
  let mu = new Array(m).fill(0), prev = null, it = 0;
  const tmp = new Float64Array(n);
  for (; it < maxIt; it++) {
    // Y = A⁻¹ B X
    const Y = X.map((x, k) => { Bop(x, tmp); mask(tmp); const y = solve(Float64Array.from(tmp), it ? x.map((v) => v * mu[k]) : null); return mask(y); });
    const AY = Y.map((y) => { const o = new Float64Array(n); Aop(y, o); return mask(o); });
    const BY = Y.map((y) => { const o = new Float64Array(n); Bop(y, o); return mask(o); });
    const Ar = new Float64Array(m * m), Br = new Float64Array(m * m);
    for (let a = 0; a < m; a++) for (let b = a; b < m; b++) {
      const va = 0.5 * (dot(Y[a], AY[b]) + dot(Y[b], AY[a])), vb = 0.5 * (dot(Y[a], BY[b]) + dot(Y[b], BY[a]));
      Ar[a * m + b] = va; Ar[b * m + a] = va; Br[a * m + b] = vb; Br[b * m + a] = vb;
    }
    // Br z = μ Ar z: through Ar's basis (positive definite)
    const g = genEig(Br, Ar, m, { drop: 1e-13 });
    // largest μ first (signed: the most positive; else by size)
    const order = [...Array(g.values.length).keys()].sort((p, q) => (signed ? g.values[q] - g.values[p] : Math.abs(g.values[q]) - Math.abs(g.values[p])));
    const cols = order.slice(0, m);
    X = cols.map((c) => { const x = new Float64Array(n); for (let a = 0; a < g.k && a < m; a++) { const w = g.vectors[a * g.k + c]; if (w) for (let i = 0; i < n; i++) x[i] += w * Y[a][i]; } return x; });
    while (X.length < m) X.push(mask(Float64Array.from({ length: n }, rnd)));
    mu = cols.map((c) => g.values[c]);
    while (mu.length < m) mu.push(0);
    const change = prev ? Math.max(...mu.slice(0, nev).map((v, k) => Math.abs(v - prev[k]) / (Math.abs(v) || 1))) : Infinity;
    if (onIter) onIter(it, change, mu);
    prev = mu.slice();
    if (change < tol) { it++; break; }
  }
  return { values: mu, vectors: X, iterations: it };
}
