// SIMULATION for parts: the studies on a 10-node tet mesh — static stress (with temperature changes as a load, bodies
// that may part or slide where they touch), vibration modes, heat (steady state), structural buckling. Pure numbers:
// no DOM, no kernel; the worker (src/sim/worker.js) and the tests call these. Units: inches, pounds (force), seconds,
// psi; heat in BTU/hr, temperatures in °F, conductivity in BTU/(hr·in·°F).
//
// A model:
//   mesh       {nodes: Float64Array xyz, tets: Uint32Array x 10, mat?: Uint8Array (a tet's material, default 0)}
//   materials  [{E, nu, Fy, density (lb/in³), k (BTU/hr·in·°F), alpha (1/°F)}]
//   fixed      Map node -> 'xyz' (the directions held exactly)
//   springs    [{node, n: [x, y, z], k?}]   a node held along n only (a frictionless face off the axes, a pin's radial
//                                           and axial directions): a stiff spring, k by default 1000 x the node's own
//   pairs      [{a, b, n, kind: 'separation' | 'sliding'}]   two coincident nodes of bodies that touch: sliding holds
//                                           them together along n only; separation also lets them part
//   loads      [{node, F} | {faces, F} (a total force spread by area) | {faces, pressure} (psi, pushing in)]
//   gravity    [gx, gy, gz] (a unit direction: its own weight pulls that way), or null
//   temperature {T: Float64Array (°F at each node), ref (°F, no stress)}: a static study's thermal load
//   heat model (thermal): temps [{nodes, T}], convection [{faces, h (BTU/hr·in²·°F), ambient}], flux [{faces, q
//              (BTU/hr in all)}], internal [{tets, Q (BTU/hr in all)}], radiation [{faces, emissivity, ambient}]
//
//   solveStaticModel(model, opts) -> {u, vm, sf, maxVm, at, maxMove, leastSf, reactions, iterations, residual, gauss}
//   solveThermalModel(model, opts) -> {T, flux (node: BTU/hr·in²), minT, maxT, maxFlux, iterations, heatIn, heatOut}
//   solveModalModel(model, {modes, supports}) -> {modes: [{hz, shape, participation: [x, y, z] shares]}, mass}
//   solveBucklingModel(model, {modes}) -> {modes: [{factor, shape}], static}
// opts: {onProgress(stage, share), tol, solver}
import { blockIndex, matvec, pcg, preconditioner, elementStiffness, elementX, elasticity, gradients, stressAt, vonMises, GAUSS, boundaryFaces, EDGES, addFaceLoad } from './fea.js';
import { scalarOn, addScalar, scalarMul, scalarMul3, scalarPcg, tetMass, tetConduction, tetGeometric, tetThermalLoad, TET_NODE_SHARE, TRI6_NODE_SHARE, TRI6_MASS, tetVolume } from './matrices.js';
import { lobpcg, subspace } from './eigen.js';
import { twoLevel } from './amg.js'; // 0.116.0 m116
import { profileOf, factorDirect } from './direct.js';

// a direct factor is used while it stays this small (numbers kept, and multiply-adds); past it, conjugate gradients
export const DIRECT_LIMITS = { entries: 45e6, work: 2.5e10 };

/**
 * A solver of K u = b over the free unknowns: the skyline factor when its profile is small (slender parts), else
 * preconditioned conjugate gradients started from a guess. -> {kind, solve(b, x0) -> {u, iterations, residual}}.
 */
export function linearSolver(S, free, { solver = {}, onProgress, factorShare = 0.5 } = {}) {
  const want = solver.method || 'auto';
  if (want !== 'iterative') {
    const plan = profileOf(S, free);
    const lim = { ...DIRECT_LIMITS, ...(solver.limits || {}) };
    if (want === 'direct' || (plan.entries <= lim.entries && plan.work <= lim.work)) {
      const f = factorDirect(S, free, plan, { onProgress: (x) => onProgress?.('Factoring', x * factorShare) });
      return { kind: 'direct', plan, solve: (b) => ({ u: f.solve(b), iterations: 0, residual: 0 }) };
    }
  }
  // (0.116.0 m116) solver.precond 'amg' with solver.nodes: the two-level V-cycle (src/sim/solid/amg.js) the modal solve uses
  const P = solver.precond === 'amg' && solver.nodes ? twoLevel(S, free, solver.nodes).apply : preconditioner(S, free, solver);
  return {
    kind: 'iterative',
    solve: (b, x0 = null, tol = solver.tol ?? 1e-9) => pcg(S, b, free, { ...solver, tol, x0, P, onIter: (it, res) => onProgress?.('Solving', Math.min(0.99, Math.log10(1 / Math.max(res, 1e-12)) / -Math.log10(tol)), { it, res }) }),
  };
}

export const G_IN = 386.089;                  // in/s² (the mass of a pound of weight: 1/386.089 lb·s²/in)
export const SIGMA_SB = 0.1714e-8 / 144;      // Stefan-Boltzmann, BTU/(hr·in²·°R⁴)
export const RANKINE = 459.67;

const NODE_L = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], ...EDGES.map(([i, j]) => { const L = [0, 0, 0, 0]; L[i] = 0.5; L[j] = 0.5; return L; })];

export class SolveCancelled extends Error { constructor() { super('Solve cancelled'); this.name = 'SolveCancelled'; } }

// ------------------------------------------------------------------ the pattern and the stiffness
/** Block rows over the mesh (and extra node pairs that tie two nodes: contacts). */
export function patternOf(mesh, extra = []) {
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const adj = Array.from({ length: nn }, () => new Set());
  for (let e = 0; e < ne; e++) {
    const o = 10 * e;
    for (let a = 0; a < 10; a++) { const ia = mesh.tets[o + a], s = adj[ia]; for (let b = 0; b < 10; b++) s.add(mesh.tets[o + b]); }
  }
  for (const [a, b] of extra) { adj[a].add(b); adj[b].add(a); adj[a].add(a); adj[b].add(b); }
  for (let i = 0; i < nn; i++) adj[i].add(i);
  const rowPtr = new Uint32Array(nn + 1);
  for (let i = 0; i < nn; i++) rowPtr[i + 1] = rowPtr[i] + adj[i].size;
  const cols = new Uint32Array(rowPtr[nn]);
  for (let i = 0; i < nn; i++) cols.set([...adj[i]].sort((x, y) => x - y), rowPtr[i]);
  return { rowPtr, cols, vals: new Float64Array(rowPtr[nn] * 9) };
}

const matOf = (model, e) => model.materials[model.mesh.mat ? model.mesh.mat[e] : 0] || model.materials[0];
const nuOf = (m) => (m.nu > 0 && m.nu < 0.5 ? m.nu : 0.3);

/** The stiffness, the element volumes; stage reports progress (0..1). */
function assembleStiffness(model, S, progress) {
  const { mesh } = model;
  const ne = mesh.tets.length / 10;
  const Ds = model.materials.map((m) => elasticity(m.E, nuOf(m)));
  const vol = new Float64Array(ne);
  for (let e = 0; e < ne; e++) {
    const X = elementX(mesh, e);
    const D = Ds[mesh.mat ? mesh.mat[e] : 0] || Ds[0];
    const { K, vol: v } = elementStiffness(X, D);
    vol[e] = v;
    const ids = mesh.tets.subarray(10 * e, 10 * e + 10);
    for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) {
      const o = 9 * blockIndex(S, ids[a], ids[b]);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S.vals[o + 3 * i + j] += K[(3 * a + i) * 30 + 3 * b + j];
    }
    if (progress && e % 2000 === 0) progress(e / ne);
  }
  return { Ds, vol };
}

/** A node's own stiffness (the mean of its block's diagonal): the size of a spring that holds it. */
const nodeStiff = (S, i) => { const o = 9 * blockIndex(S, i, i); return (Math.abs(S.vals[o]) + Math.abs(S.vals[o + 4]) + Math.abs(S.vals[o + 8])) / 3; };
function addSpring(S, a, b, n, k) {
  const nn = Math.hypot(...n) || 1, u = n.map((v) => v / nn);
  const put = (i, j, sgn) => { const o = 9 * blockIndex(S, i, j); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S.vals[o + 3 * r + c] += sgn * k * u[r] * u[c]; };
  put(a, a, 1);
  if (b !== null && b !== undefined) { put(b, b, 1); put(a, b, -1); put(b, a, -1); }
}

/**
 * A contact pair's springs: closed, stiff along n and (separation, sliding) a faint hold across it; open, only the faint
 * hold (CONTACT_EPS of the stiff one). The faint hold keeps a body held only by its contacts from being free to drift
 * (as stabilization does), too weak to carry load.
 */
export const CONTACT_EPS = 1e-6;
function addPair(S, p, k, on) {
  if (on) addSpring(S, p.a, p.b, p.n, k);
  for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) addSpring(S, p.a, p.b, ax, k * CONTACT_EPS);
}

function freeOf(nn, fixed) {
  const free = new Float64Array(3 * nn).fill(1);
  const fx = fixed instanceof Map ? fixed : new Map(Object.entries(fixed || {}).map(([k, v]) => [+k, v]));
  for (const [n, dirs] of fx) for (const [c, ch] of ['x', 'y', 'z'].entries()) if (String(dirs).includes(ch)) free[3 * n + c] = 0;
  return { free, fixed: fx };
}

/** The load vector: forces, spread forces, pressures, its own weight, a temperature change. */
function loadVector(model, vol, Ds) {
  const { mesh } = model;
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const f = new Float64Array(3 * nn);
  for (const ld of model.loads || []) {
    if (ld.node !== undefined) { for (let c = 0; c < 3; c++) f[3 * ld.node + c] += ld.F[c] || 0; continue; }
    addFaceLoad(f, mesh.nodes, ld); // (c1181s) over each face as it lies, curved or flat
  }
  let weight = 0;
  if (model.gravity) {
    const g = model.gravity, gl = Math.hypot(...g) || 1;
    for (let e = 0; e < ne; e++) {
      const W = (matOf(model, e).density || 0) * vol[e];
      if (!W) continue;
      weight += W;
      for (let a = 0; a < 10; a++) for (let c = 0; c < 3; c++) f[3 * mesh.tets[10 * e + a] + c] += (W * TET_NODE_SHARE[a] * g[c]) / gl;
    }
  }
  if (model.temperature) {
    const { T, ref = 70 } = model.temperature;
    const dT = new Float64Array(10);
    for (let e = 0; e < ne; e++) {
      const m = matOf(model, e);
      if (!m.alpha) continue;
      const ids = mesh.tets.subarray(10 * e, 10 * e + 10);
      for (let a = 0; a < 10; a++) dT[a] = T[ids[a]] - ref;
      const fe = tetThermalLoad(elementX(mesh, e), Ds[mesh.mat ? mesh.mat[e] : 0] || Ds[0], m.alpha, dT);
      for (let a = 0; a < 10; a++) for (let c = 0; c < 3; c++) f[3 * ids[a] + c] += fe[3 * a + c];
    }
  }
  return { f, weight };
}

/** Stresses at each tet's nodes averaged where tets meet (von Mises), each tet's stress at its 4 points (buckling). */
function stresses(model, u, Ds, { gauss = false } = {}) {
  const { mesh } = model;
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const vmSum = new Float64Array(nn), cnt = new Uint16Array(nn), fy = new Float64Array(nn).fill(Infinity);
  const comp = new Float64Array(6 * nn);
  const g = gauss ? new Float64Array(ne * 24) : null;
  const ue = new Float64Array(30), dT = new Float64Array(10);
  const temp = model.temperature;
  for (let e = 0; e < ne; e++) {
    const X = elementX(mesh, e);
    const m = matOf(model, e), D = Ds[mesh.mat ? mesh.mat[e] : 0] || Ds[0];
    const ids = mesh.tets.subarray(10 * e, 10 * e + 10);
    for (let a = 0; a < 10; a++) for (let c = 0; c < 3; c++) ue[3 * a + c] = u[3 * ids[a] + c];
    const thermal = temp && m.alpha;
    if (thermal) for (let a = 0; a < 10; a++) dT[a] = temp.T[ids[a]] - (temp.ref ?? 70);
    // σ = D (ε - α ΔT [1 1 1 0 0 0]): the free expansion takes no stress
    const sub = (s, t) => {
      if (!thermal) return s;
      const e0 = m.alpha * t;
      const d0 = (D[0][0] + D[0][1] + D[0][2]) * e0, d1 = (D[1][0] + D[1][1] + D[1][2]) * e0, d2 = (D[2][0] + D[2][1] + D[2][2]) * e0;
      return [s[0] - d0, s[1] - d1, s[2] - d2, s[3], s[4], s[5]];
    };
    for (let a = 0; a < 10; a++) {
      const { G } = gradients(X, NODE_L[a]);
      const s = sub(stressAt(G, ue, D), thermal ? dT[a] : 0);
      const n = ids[a];
      vmSum[n] += vonMises(s);
      for (let c = 0; c < 6; c++) comp[6 * n + c] += s[c];
      cnt[n]++;
      if (m.Fy && m.Fy < fy[n]) fy[n] = m.Fy;
    }
    if (g) {
      GAUSS.forEach((L, q) => {
        const { G } = gradients(X, L);
        let t = 0;
        if (thermal) { const N = shapeN(L); for (let a = 0; a < 10; a++) t += N[a] * dT[a]; }
        const s = sub(stressAt(G, ue, D), t);
        for (let c = 0; c < 6; c++) g[24 * e + 6 * q + c] = s[c];
      });
    }
  }
  const vm = new Float64Array(nn), sf = new Float64Array(nn);
  for (let n = 0; n < nn; n++) {
    vm[n] = cnt[n] ? vmSum[n] / cnt[n] : 0;
    if (cnt[n]) for (let c = 0; c < 6; c++) comp[6 * n + c] /= cnt[n];
    sf[n] = vm[n] > 0 && fy[n] < Infinity ? fy[n] / vm[n] : Infinity;
  }
  return { vm, sf, comp, gauss: g };
}
function shapeN(L) {
  const N = new Float64Array(10);
  for (let i = 0; i < 4; i++) N[i] = L[i] * (2 * L[i] - 1);
  EDGES.forEach(([i, j], k) => { N[4 + k] = 4 * L[i] * L[j]; });
  return N;
}

// ------------------------------------------------------------------ static stress
/**
 * A static study. Contacts that may part are solved by passes: a pair pulled apart lets go, one pushed together
 * holds again, until no pair changes (at most 12 passes).
 */
export function solveStaticModel(model, opts = {}) {
  const t0 = now();
  const { mesh } = model;
  const nn = mesh.nodes.length / 3;
  const prog = opts.onProgress || (() => {});
  const pairs = model.pairs || [];
  const S = patternOf(mesh, pairs.map((p) => [p.a, p.b]));
  prog('Building the stiffness', 0);
  const { Ds, vol } = assembleStiffness(model, S, (x) => prog('Building the stiffness', x));
  const { free, fixed } = freeOf(nn, model.fixed);
  if (!fixed.size && !(model.springs || []).length) throw new Error('Nothing holds the part: add a support');
  const kSpring = (model.springs || []).map((sp) => sp.k || 1000 * nodeStiff(S, sp.node));
  (model.springs || []).forEach((sp, k) => addSpring(S, sp.node, null, sp.n, kSpring[k]));
  const { f, weight } = loadVector(model, vol, Ds);
  // contacts: springs between the pairs (the base matrix kept, so a pass can switch them)
  const base = pairs.length ? Float64Array.from(S.vals) : null;
  const kPair = pairs.map((p) => 1000 * Math.max(nodeStiff(S, p.a), nodeStiff(S, p.b)));
  let on = pairs.map(() => true);
  let u = null, iterations = 0, residual = 0, passes = 0, method = null;
  for (;;) {
    passes++;
    if (base) { S.vals.set(base); pairs.forEach((p, k) => addPair(S, p, kPair[k], on[k])); }
    const r = linearSolver(S, free, { solver: opts.solver, onProgress: prog }).solve(f, u);
    method = r.iterations ? 'iterative' : 'direct';
    u = r.u; iterations += r.iterations; residual = r.residual;
    if (!pairs.some((p) => p.kind === 'separation') || passes >= 12) break;
    // a pair whose second node moves away from the first along n (n points from a's body into b's) lets go
    let changed = false;
    // a closed pair pulled apart (stretched by more than a millionth of the most the part moves: a quadratic face's corners
    // carry next to nothing and would flicker) lets go; an open one
    // whose sides come through each other closes again
    let big = 0;
    for (let i = 0; i < u.length; i++) big = Math.max(big, Math.abs(u[i]));
    const tol = 1e-6 * big;
    pairs.forEach((p, k) => {
      if (p.kind !== 'separation') return;
      const gap = [0, 1, 2].reduce((s, c) => s + (u[3 * p.b + c] - u[3 * p.a + c]) * p.n[c], 0);
      const want = on[k] ? !(gap > tol) : gap < -tol;
      if (want !== on[k]) { on[k] = want; changed = true; }
    });
    if (!changed) break;
  }
  prog('Stresses', 0.99);
  // the supports' reactions: K u - f on the held directions (the springs' own pulls added)
  const Ku = new Float64Array(3 * nn);
  matvec(S, u, Ku, new Float64Array(3 * nn).fill(1));
  const reactions = [0, 0, 0];
  for (let i = 0; i < 3 * nn; i++) if (!free[i]) reactions[i % 3] += Ku[i] - f[i];
  // a spring holds its node back along n: -k (u . n) n on the part
  (model.springs || []).forEach((sp, k) => {
    const nl = Math.hypot(...sp.n) || 1, n = sp.n.map((v) => v / nl);
    const d = n[0] * u[3 * sp.node] + n[1] * u[3 * sp.node + 1] + n[2] * u[3 * sp.node + 2];
    for (let c = 0; c < 3; c++) reactions[c] -= kSpring[k] * d * n[c];
  });
  const st = stresses(model, u, Ds, { gauss: !!opts.gauss });
  let maxVm = 0, at = -1, maxMove = 0, leastSf = Infinity, sfAt = -1;
  for (let n = 0; n < nn; n++) {
    if (st.vm[n] > maxVm) { maxVm = st.vm[n]; at = n; }
    if (st.sf[n] < leastSf) { leastSf = st.sf[n]; sfAt = n; }
    maxMove = Math.max(maxMove, Math.hypot(u[3 * n], u[3 * n + 1], u[3 * n + 2]));
  }
  // (c1181s) moving ten times its own size is no answer: the supports leave it free to turn or slide (a pin alone, whose
  // free turn the factor's rounding hid behind a tiny pivot, moved a 6 in plate 316 in)
  {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let n = 0; n < nn; n++) for (let k = 0; k < 3; k++) { const v = mesh.nodes[3 * n + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    if (maxMove > 10 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])) throw Object.assign(new Error('The part can move freely: add a support that holds it'), { mechanism: true });
  }
  const volume = vol.reduce((s, v) => s + v, 0);
  return {
    kind: 'static', u, vm: st.vm, sf: st.sf, comp: st.comp, gauss: st.gauss, maxVm, at, maxMove, leastSf, sfAt, reactions,
    volume, weight, iterations, residual, passes, method, open: pairs.filter((p, k) => !on[k]).length, seconds: (now() - t0) / 1000, dofs: free.reduce((s, v) => s + v, 0),
  };
}

// ------------------------------------------------------------------ heat
/** Steady heat: conduction, given temperatures, convection, heat put in on faces or inside, radiation (by passes). */
export function solveThermalModel(model, opts = {}) {
  const t0 = now();
  const { mesh } = model;
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const prog = opts.onProgress || (() => {});
  const S = patternOf(mesh);
  const K = scalarOn(S);
  for (let e = 0; e < ne; e++) {
    const k = matOf(model, e).k;
    if (!(k > 0)) throw new Error('A material has no thermal conductivity');
    addScalar(K, mesh.tets.subarray(10 * e, 10 * e + 10), tetConduction(elementX(mesh, e), k));
    if (e % 2000 === 0) prog('Building the conduction', e / ne);
  }
  const b = new Float64Array(nn);
  const fixed = new Uint8Array(nn), values = new Float64Array(nn);
  for (const t of model.temps || []) for (const n of t.nodes) { fixed[n] = 1; values[n] = t.T; }
  const faceMat = (fc, w, Kmat, rhs, amb) => {
    // ∫ w N_a N_b dA into the matrix, ∫ w T_amb N_a dA into the right side
    for (let a = 0; a < 6; a++) {
      const ia = fc.n[a];
      if (rhs) rhs[ia] += w * amb * fc.area * TRI6_NODE_SHARE[a];
      for (let c = 0; c < 6; c++) {
        const v = w * fc.area * TRI6_MASS[a][c];
        if (v) Kmat.vals[idx(Kmat, ia, fc.n[c])] += v;
      }
    }
  };
  for (const cv of model.convection || []) for (const fc of cv.faces) faceMat(fc, cv.h, K, b, cv.ambient);
  for (const q of model.flux || []) {
    const A = q.faces.reduce((s, x) => s + x.area, 0) || 1;
    for (const fc of q.faces) for (let a = 0; a < 6; a++) b[fc.n[a]] += (q.q / A) * fc.area * TRI6_NODE_SHARE[a];
  }
  let heatInside = 0;
  for (const h of model.internal || []) {
    const tets = h.tets || [...Array(ne).keys()];
    const V = tets.reduce((s, e) => s + tetVolume(elementX(mesh, e)), 0) || 1;
    heatInside += h.Q;
    for (const e of tets) {
      const v = tetVolume(elementX(mesh, e)), ids = mesh.tets.subarray(10 * e, 10 * e + 10);
      for (let a = 0; a < 10; a++) b[ids[a]] += (h.Q / V) * v * TET_NODE_SHARE[a];
    }
  }
  const rad = model.radiation || [];
  if (!fixed.some((x) => x) && !(model.convection || []).length && !rad.length) throw new Error('Nothing takes the heat away: add a temperature, convection or radiation');
  let T = null, iterations = 0, residual = 0, passes = 0;
  const base = rad.length ? Float64Array.from(K.vals) : null;
  const baseB = rad.length ? Float64Array.from(b) : null;
  for (;;) {
    passes++;
    if (rad.length) {
      // radiation as a film coefficient from the temperatures of the last pass: h_r = ε σ (T² + Ta²)(T + Ta), in °R
      K.vals.set(base); b.set(baseB);
      for (const r of rad) {
        const Ta = r.ambient + RANKINE;
        for (const fc of r.faces) {
          let Tf = 0;
          for (let a = 0; a < 6; a++) Tf += (T ? T[fc.n[a]] : r.ambient) / 6;
          const Tr = Tf + RANKINE;
          const hr = r.emissivity * SIGMA_SB * (Tr * Tr + Ta * Ta) * (Tr + Ta);
          faceMat(fc, hr, K, b, r.ambient);
        }
      }
    }
    const r = scalarPcg(K, b, { fixed, values, x0: T, tol: 1e-11, onIter: (it, res) => prog('Solving', Math.min(0.99, Math.log10(1 / Math.max(res, 1e-12)) / 11), { it, res }) });
    const moved = T ? r.x.reduce((m, v, i) => Math.max(m, Math.abs(v - T[i])), 0) : Infinity;
    T = r.x; iterations += r.iterations; residual = r.residual;
    if (!rad.length || moved < 0.01 || passes >= 40) break;
  }
  // heat flux at the nodes, averaged: q = -k ∇T (BTU/hr·in²)
  const fsum = new Float64Array(3 * nn), cnt = new Uint16Array(nn), Te = new Float64Array(10);
  for (let e = 0; e < ne; e++) {
    const X = elementX(mesh, e), k = matOf(model, e).k, ids = mesh.tets.subarray(10 * e, 10 * e + 10);
    for (let a = 0; a < 10; a++) Te[a] = T[ids[a]];
    for (let a = 0; a < 10; a++) {
      const { G } = gradients(X, NODE_L[a]);
      let gx = 0, gy = 0, gz = 0;
      for (let c = 0; c < 10; c++) { gx += G[3 * c] * Te[c]; gy += G[3 * c + 1] * Te[c]; gz += G[3 * c + 2] * Te[c]; }
      fsum[3 * ids[a]] -= k * gx; fsum[3 * ids[a] + 1] -= k * gy; fsum[3 * ids[a] + 2] -= k * gz; cnt[ids[a]]++;
    }
  }
  const flux = new Float64Array(nn), fluxVec = new Float64Array(3 * nn);
  let minT = Infinity, maxT = -Infinity, maxFlux = 0;
  for (let n = 0; n < nn; n++) {
    const c = cnt[n] || 1;
    for (let k = 0; k < 3; k++) fluxVec[3 * n + k] = fsum[3 * n + k] / c;
    flux[n] = Math.hypot(fluxVec[3 * n], fluxVec[3 * n + 1], fluxVec[3 * n + 2]);
    minT = Math.min(minT, T[n]); maxT = Math.max(maxT, T[n]); maxFlux = Math.max(maxFlux, flux[n]);
  }
  // the heat the given temperatures put into the part (K T - b there; negative: they take it out)
  const KT = new Float64Array(nn);
  scalarMul(K, T, KT);
  let heatOut = 0;
  for (let n = 0; n < nn; n++) if (fixed[n]) heatOut += KT[n] - b[n];
  return { kind: 'thermal', T, flux, fluxVec, minT, maxT, maxFlux, iterations, residual, passes, heatInside, heatThroughTemps: heatOut, seconds: (now() - t0) / 1000, dofs: nn - fixed.reduce((s, v) => s + v, 0) };
}
const idx = (M, i, j) => {
  let lo = M.rowPtr[i], hi = M.rowPtr[i + 1] - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, c = M.cols[m]; if (c === j) return m; if (c < j) lo = m + 1; else hi = m - 1; }
  throw new Error('pattern');
};

// ------------------------------------------------------------------ vibration modes
/**
 * Vibration modes: K φ = ω² M φ, the lowest `modes` of them. supports false: the part held by nothing (its first six
 * modes are it moving as a whole, at about 0 Hz). Each mode: hz, the shape (unit largest move), and the share of the
 * part's mass that moves with it along X, Y and Z.
 */
export function solveModalModel(model, { modes = 8, supports = true, tol = 1e-4, onProgress, maxIt = 300, solver } = {}) {
  const t0 = now();
  const { mesh } = model;
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10, n = 3 * nn;
  const prog = onProgress || (() => {});
  const S = patternOf(mesh, (model.pairs || []).map((p) => [p.a, p.b]));
  const { vol } = assembleStiffness(model, S, (x) => prog('Building the stiffness', x * 0.5));
  const M = scalarOn(S);
  let mass = 0;
  for (let e = 0; e < ne; e++) {
    const rho = (matOf(model, e).density || 0) / G_IN;
    if (!(rho > 0)) throw new Error('A material has no density');
    mass += rho * vol[e];
    addScalar(M, mesh.tets.subarray(10 * e, 10 * e + 10), tetMass(elementX(mesh, e), rho));
  }
  const { free } = supports ? freeOf(nn, model.fixed) : freeOf(nn, null);
  if (supports) {
    for (const sp of model.springs || []) addSpring(S, sp.node, null, sp.n, sp.k || 1000 * nodeStiff(S, sp.node));
    if (!freeOfAny(free) && !(model.springs || []).length) throw new Error('Nothing holds the part: add a support, or study it free');
  }
  for (const p of model.pairs || []) addPair(S, p, 1000 * Math.max(nodeStiff(S, p.a), nodeStiff(S, p.b)), true);
  // free-free: a small shift keeps K + σM positive definite (σ well under the first bending mode)
  const sigma = supports ? 0 : shiftFor(S, M, free);
  if (!supports && free.every((v) => v === 1) && !(model.springs || []).length) { /* held by nothing: the shift makes it solvable */ }
  if (sigma) for (let k = 0; k < S.cols.length; k++) { const v = sigma * M.vals[k]; S.vals[9 * k] += v; S.vals[9 * k + 4] += v; S.vals[9 * k + 8] += v; }
  const m = Math.min(n, modes + Math.max(4, Math.ceil(modes / 2)));
  // a cheap factor: subspace iteration with exact solves (a few passes); else LOBPCG on the conjugate gradients' preconditioner
  let ls = null;
  try { ls = linearSolver(S, free, { solver: { ...(solver || {}), method: solver?.method === 'iterative' ? 'iterative' : 'auto' }, onProgress: (st, x) => prog('Factoring', 0.5 + 0.1 * x) }); } catch (e) { if (e.mechanism) throw new Error(supports ? 'The supports leave the part free to move: add a support, or study it free' : e.message); throw e; }
  let r, precond = null;
  if (ls.kind === 'direct') {
    const sub = subspace({
      n, m, nev: modes, tol: tol * 0.1, maxIt: 80, free, signed: true,
      solve: (b) => ls.solve(b).u,
      Aop: (x, y) => matvec(S, x, y, free),
      Bop: (x, y) => scalarMul3(M, x, y, free),
      onIter: (it, change) => prog('Finding the modes', 0.6 + 0.4 * Math.min(0.99, Math.max(it / 80, 1 - Math.log10(Math.max(change, 1e-12)) / Math.log10(tol * 0.1)))),
    });
    r = { values: sub.values.map((mu) => (mu > 0 ? 1 / mu : Infinity)), vectors: sub.vectors, iterations: sub.iterations, residuals: [] };
  } else {
    // (0.116.0 m116) the preconditioning: a few conjugate-gradient steps on the two-level preconditioner (amg.js: the
    // aggregates moving as rigid bodies, block Gauss-Seidel between) - big blocky parts; or, as before, on SSOR alone
    const pc = modalPreconditioner(S, free, mesh.nodes, solver);
    precond = pc.name;
    r = lobpcg({
      n, m, nev: modes, tol, maxIt, free,
      A: (x, y) => matvec(S, x, y, free),
      B: (x, y) => scalarMul3(M, x, y, free),
      T: pc.T,
      onIter: (it, res) => prog('Finding the modes', 0.5 + 0.5 * Math.min(0.99, Math.max(it / maxIt, 1 - Math.log10(Math.max(...res.slice(0, modes), 1e-12)) / Math.log10(tol)))),
    });
  }
  const out = [];
  const Mr = new Float64Array(n);
  for (let k = 0; k < Math.min(modes, r.values.length); k++) {
    const lam = Math.max(0, r.values[k] - sigma);
    const phi = r.vectors[k];
    scalarMul3(M, phi, Mr, free);
    let gm = 0;
    for (let i = 0; i < n; i++) gm += phi[i] * Mr[i];
    // participation: (φᵀ M r)² / (φᵀ M φ) over the total mass, r a unit move along X, Y, Z
    const part = [0, 1, 2].map((c) => { let s = 0; for (let i = c; i < n; i += 3) s += Mr[i]; return (s * s) / (gm || 1) / (mass || 1); });
    let big = 0;
    for (let i = 0; i < nn; i++) big = Math.max(big, Math.hypot(phi[3 * i], phi[3 * i + 1], phi[3 * i + 2]));
    out.push({ hz: Math.sqrt(lam) / (2 * Math.PI), shape: phi.map((v) => v / (big || 1)), participation: part });
  }
  return { kind: 'modal', modes: out, mass, iterations: r.iterations, method: ls.kind, ...(precond ? { precond } : {}), residuals: r.residuals.slice(0, modes), seconds: (now() - t0) / 1000, dofs: free.reduce((s, v) => s + v, 0) };
}

// --- 0.116.0 m116 --- the modal solve's preconditioner (the eigen solver's T: z ≈ K⁻¹ r)
/** solver.modalPrecond 'amg' (default: the two-level V-cycle, src/sim/solid/amg.js) or 'ssor' (before 0.116.0);
 * solver.innerIts conjugate-gradient steps on it per application (amg 6, ssor 30; 0 = the preconditioner alone). */
export function modalPreconditioner(S, free, nodes, solver = {}) {
  const kind = solver?.modalPrecond === 'ssor' ? 'ssor' : 'amg';
  if (kind === 'ssor') return { name: 'ssor', T: innerPcg(S, free, solver?.innerIts ?? 30) };
  const tl = twoLevel(S, free, nodes);
  const its = solver?.innerIts ?? 6;
  const T = its > 0 ? (r, z) => { z.set(pcg(S, r, free, { maxIt: its, tol: 1e-12, P: tl.apply }).u); } : (r, z) => tl.apply(r, z);
  return { name: 'amg', T, info: tl };
}
// --- end 0.116.0 m116 ---
const freeOfAny = (free) => free.some((v) => v === 0);
/** A shift for a free part: about the stiffness-to-mass ratio of its stiffest node, times 1e-6. */
function shiftFor(S, M, free) {
  let best = 0;
  for (let i = 0; i < M.diag.length; i++) { const m = M.vals[M.diag[i]]; if (m > 0) best = Math.max(best, nodeStiff(S, i) / m); }
  return best * 1e-8;
}

/** z ≈ K⁻¹ r by `its` conjugate-gradient steps (SSOR preconditioned), a strong preconditioner for the eigen solvers. */
function innerPcg(S, free, its) {
  const P = preconditioner(S, free);
  return (r, z) => { z.set(pcg(S, r, free, { maxIt: its, tol: 1e-12, P }).u); };
}

/** z = SSOR(K)⁻¹ r over the free unknowns. */
function ssorApply(S, free) {
  const P = preconditioner(S, free);
  return (r, z) => P(r, z);
}

// ------------------------------------------------------------------ buckling
/**
 * Linear buckling: the static study's stresses make the stress stiffness Kσ; (K + λ Kσ) φ = 0 for the smallest
 * positive load multipliers λ (the loads times λ buckle it). Solved by subspace iteration on K⁻¹(-Kσ): μ = 1/λ, the largest first.
 */
export function solveBucklingModel(model, { modes = 4, tol = 1e-6, onProgress, maxIt = 80, solver } = {}) {
  const t0 = now();
  const prog = onProgress || (() => {});
  const stat = solveStaticModel(model, { gauss: true, solver, onProgress: (s, x, d) => prog(s === 'Solving' ? 'Solving the loads' : s, x * 0.4, d) });
  const { mesh } = model;
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10, n = 3 * nn;
  const S = patternOf(mesh, (model.pairs || []).map((p) => [p.a, p.b]));
  assembleStiffness(model, S);
  const { free } = freeOf(nn, model.fixed);
  for (const sp of model.springs || []) addSpring(S, sp.node, null, sp.n, sp.k || 1000 * nodeStiff(S, sp.node));
  for (const p of model.pairs || []) addPair(S, p, 1000 * Math.max(nodeStiff(S, p.a), nodeStiff(S, p.b)), true);
  const Kg = scalarOn(S);
  for (let e = 0; e < ne; e++) addScalar(Kg, mesh.tets.subarray(10 * e, 10 * e + 10), tetGeometric(elementX(mesh, e), stat.gauss.subarray(24 * e, 24 * e + 24)));
  const m = Math.min(n, modes + Math.max(3, Math.ceil(modes / 2)));
  const ls = linearSolver(S, free, { solver, onProgress: (st, x) => prog(st === 'Factoring' ? 'Factoring' : 'Finding the buckling modes', 0.4 + 0.1 * x) });
  const r = subspace({
    n, m, nev: modes, tol, maxIt, free, signed: true,
    solve: (b, x0) => ls.solve(b, x0, 1e-9).u,
    Aop: (x, y) => matvec(S, x, y, free),
    Bop: (x, y) => { scalarMul3(Kg, x, y, free); for (let i = 0; i < n; i++) y[i] = -y[i]; },
    onIter: (it, change) => prog('Finding the buckling modes', 0.4 + 0.6 * Math.min(0.99, Math.max(it / maxIt, 1 - Math.log10(Math.max(change, 1e-12)) / Math.log10(tol)))),
  });
  const out = [];
  for (let k = 0; k < r.values.length && out.length < modes; k++) {
    const mu = r.values[k];
    if (!(mu > 1e-14)) continue;
    const phi = r.vectors[k];
    let big = 0;
    for (let i = 0; i < nn; i++) big = Math.max(big, Math.hypot(phi[3 * i], phi[3 * i + 1], phi[3 * i + 2]));
    out.push({ factor: 1 / mu, shape: phi.map((v) => v / (big || 1)) });
  }
  delete stat.gauss;
  return { kind: 'buckling', modes: out, static: stat, iterations: r.iterations, method: ls.kind, seconds: (now() - t0) / 1000, dofs: stat.dofs };
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export { boundaryFaces };
