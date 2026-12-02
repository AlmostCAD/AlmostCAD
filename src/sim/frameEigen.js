// SIMULATION for frames beyond static stress: vibration modes and linear buckling of the frame model frame.js solves
// statically. Each member is cut into pieces (8 by default) so its own bending modes and its buckling between joints
// show; consistent mass (translation and the turn about its own axis), and the stress stiffness of each piece's axial
// force (the static solve's: compression lowers the stiffness). Pinned ends are taken out by static condensation, as
// the static solve does. Pure numbers: no DOM, no kernel. Units: in, lb, s.
//
//   frameModes(model, {modes, supports, nsub, mass(member) -> weight per inch (lb/in)})
//     -> {ok, modes: [{hz, participation: [x, y, z], shape: Map(member -> [{p, d}])}], mass}
//   frameBuckling(model, solved, {modes, nsub}) -> {ok, modes: [{factor, shape}]}
//     solved: solveFrame(model)'s result (each member's end actions and loads give its axial force along it)
import { memberAxes } from './frame.js';
import { matvec } from './solid/fea.js';
import { profileOf, factorDirect } from './solid/direct.js';
import { subspace } from './solid/eigen.js';

const G_IN = 386.089;
const DOF = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];
const REL = { t: 3, my: 4, mz: 5 };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** 12 x 12 local stiffness (as frame.js). */
function kLocal(m, L) {
  const k = new Float64Array(144);
  const set = (i, j, v) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const EA = (m.E * m.A) / L, GJ = (m.G * m.J) / L;
  set(0, 0, EA); set(6, 6, EA); set(0, 6, -EA);
  set(3, 3, GJ); set(9, 9, GJ); set(3, 9, -GJ);
  const z = m.E * m.Iz, y = m.E * m.Iy, L2 = L * L, L3 = L2 * L;
  set(1, 1, (12 * z) / L3); set(7, 7, (12 * z) / L3); set(1, 7, (-12 * z) / L3);
  set(1, 5, (6 * z) / L2); set(1, 11, (6 * z) / L2); set(5, 7, (-6 * z) / L2); set(7, 11, (-6 * z) / L2);
  set(5, 5, (4 * z) / L); set(11, 11, (4 * z) / L); set(5, 11, (2 * z) / L);
  set(2, 2, (12 * y) / L3); set(8, 8, (12 * y) / L3); set(2, 8, (-12 * y) / L3);
  set(2, 4, (-6 * y) / L2); set(2, 10, (-6 * y) / L2); set(4, 8, (6 * y) / L2); set(8, 10, (6 * y) / L2);
  set(4, 4, (4 * y) / L); set(10, 10, (4 * y) / L); set(4, 10, (2 * y) / L);
  return k;
}
/** 12 x 12 consistent mass: m per length, Jm the turn's mass moment per length (m (Iy + Iz) / A). */
function mLocal(m, Jm, L) {
  const k = new Float64Array(144);
  const set = (i, j, v) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const a = (m * L) / 6, t = (Jm * L) / 6, c = (m * L) / 420, L2 = L * L;
  set(0, 0, 2 * a); set(6, 6, 2 * a); set(0, 6, a);
  set(3, 3, 2 * t); set(9, 9, 2 * t); set(3, 9, t);
  // v, rz (x-y plane)
  set(1, 1, 156 * c); set(7, 7, 156 * c); set(1, 7, 54 * c);
  set(1, 5, 22 * L * c); set(1, 11, -13 * L * c); set(5, 7, 13 * L * c); set(7, 11, -22 * L * c);
  set(5, 5, 4 * L2 * c); set(11, 11, 4 * L2 * c); set(5, 11, -3 * L2 * c);
  // w, ry (x-z plane; ry = -dw/dx flips the couplings)
  set(2, 2, 156 * c); set(8, 8, 156 * c); set(2, 8, 54 * c);
  set(2, 4, -22 * L * c); set(2, 10, 13 * L * c); set(4, 8, -13 * L * c); set(8, 10, 22 * L * c);
  set(4, 4, 4 * L2 * c); set(10, 10, 4 * L2 * c); set(4, 10, -3 * L2 * c);
  return k;
}
/** 12 x 12 stress stiffness of an axial force N (tension positive). */
function gLocal(N, L) {
  const k = new Float64Array(144);
  const set = (i, j, v) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const c = N / (30 * L), L2 = L * L;
  // the axial terms (a straight bar's turn of its own line): N / L on the transverse moves
  set(1, 1, 36 * c); set(7, 7, 36 * c); set(1, 7, -36 * c);
  set(1, 5, 3 * L * c); set(1, 11, 3 * L * c); set(5, 7, -3 * L * c); set(7, 11, -3 * L * c);
  set(5, 5, 4 * L2 * c); set(11, 11, 4 * L2 * c); set(5, 11, -L2 * c);
  set(2, 2, 36 * c); set(8, 8, 36 * c); set(2, 8, -36 * c);
  set(2, 4, -3 * L * c); set(2, 10, -3 * L * c); set(4, 8, 3 * L * c); set(8, 10, 3 * L * c);
  set(4, 4, 4 * L2 * c); set(10, 10, 4 * L2 * c); set(4, 10, -L2 * c);
  return k;
}
function solveDense(A, b, n) {
  const M = Float64Array.from(A), x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    if (Math.abs(M[p * n + c]) < 1e-300) throw new Error('singular');
    if (p !== c) { for (let j = 0; j < n; j++) { const t = M[c * n + j]; M[c * n + j] = M[p * n + j]; M[p * n + j] = t; } const t = x[c]; x[c] = x[p]; x[p] = t; }
    for (let r = c + 1; r < n; r++) { const f = M[r * n + c] / M[c * n + c]; if (!f) continue; for (let j = c; j < n; j++) M[r * n + j] -= f * M[c * n + j]; x[r] -= f * x[c]; }
  }
  for (let r = n - 1; r >= 0; r--) { let s = x[r]; for (let j = r + 1; j < n; j++) s -= M[r * n + j] * x[j]; x[r] = s / M[r * n + r]; }
  return x;
}
/** The 12 x 12 map from the kept end moves to all of them (released ones follow): T, with T = I where kept. */
function condenser(k, R) {
  const T = new Float64Array(144);
  for (let i = 0; i < 12; i++) T[i * 12 + i] = 1;
  if (!R.length) return T;
  const n = R.length, KRR = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) KRR[i * n + j] = k[R[i] * 12 + R[j]];
  for (const r of R) T[r * 12 + r] = 0;
  for (let c = 0; c < 12; c++) {
    if (R.includes(c)) continue;
    const x = solveDense(KRR, R.map((r) => k[r * 12 + c]), n);
    R.forEach((r, i) => { T[r * 12 + c] = -x[i]; });
  }
  return T;
}
/** Tᵀ A T for 12 x 12 matrices. */
function congruent(A, T) {
  const AT = new Float64Array(144), out = new Float64Array(144);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { let s = 0; for (let t = 0; t < 12; t++) s += A[i * 12 + t] * T[t * 12 + j]; AT[i * 12 + j] = s; }
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { let s = 0; for (let t = 0; t < 12; t++) s += T[t * 12 + i] * AT[t * 12 + j]; out[i * 12 + j] = s; }
  return out;
}
/** R^T A R with R = diag(ax, ax, ax, ax) (member axes -> global). */
function toGlobal(ax, A) {
  const T = new Float64Array(144);
  for (let b = 0; b < 4; b++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) T[(b * 3 + i) * 12 + b * 3 + j] = ax[i][j];
  return congruent(A, T);
}

/** The cut model: pieces with their nodes (pseudo-nodes of 3: 2 a node, moves then turns), the pattern. */
function cutModel(model, nsub, axialOf = null, massOf = null) {
  const idx = new Map(model.nodes.map((n, i) => [n.id, i]));
  const at = model.nodes.map((n) => n.at);
  const pieces = [];
  const stations = new Map(); // member -> [{node, s}]
  for (const m of model.members) {
    const ia = idx.get(m.a), ib = idx.get(m.b);
    const pa = at[ia], pb = at[ib];
    const L = Math.hypot(...sub(pb, pa));
    const ax = memberAxes(pa, pb, m.up);
    const nodes = [ia];
    for (let s = 1; s < nsub; s++) { at.push(pa.map((v, k) => v + ((pb[k] - v) * s) / nsub)); nodes.push(at.length - 1); }
    nodes.push(ib);
    stations.set(m.id, nodes.map((n, s) => ({ node: n, s: (L * s) / nsub })));
    const wpl = massOf ? massOf(m) : 0;
    for (let s = 0; s < nsub; s++) {
      const R = [];
      if (s === 0) for (const r of m.releases?.a || []) if (REL[r] !== undefined) R.push(REL[r]);
      if (s === nsub - 1) for (const r of m.releases?.b || []) if (REL[r] !== undefined) R.push(6 + REL[r]);
      pieces.push({ m, a: nodes[s], b: nodes[s + 1], L: L / nsub, ax, R, x0: (L * s) / nsub, N: axialOf ? axialOf(m, (L * (s + 0.5)) / nsub) : 0, mpl: wpl / G_IN });
    }
  }
  const nn = at.length;
  const adj = Array.from({ length: 2 * nn }, () => new Set());
  for (const p of pieces) { const ids = [2 * p.a, 2 * p.a + 1, 2 * p.b, 2 * p.b + 1]; for (const i of ids) for (const j of ids) adj[i].add(j); }
  for (let i = 0; i < 2 * nn; i++) adj[i].add(i);
  const rowPtr = new Uint32Array(2 * nn + 1);
  for (let i = 0; i < 2 * nn; i++) rowPtr[i + 1] = rowPtr[i] + adj[i].size;
  const cols = new Uint32Array(rowPtr[2 * nn]);
  for (let i = 0; i < 2 * nn; i++) cols.set([...adj[i]].sort((x, y) => x - y), rowPtr[i]);
  return { at, nn, pieces, stations, idx, rowPtr, cols };
}
const bidx = (P, i, j) => { let lo = P.rowPtr[i], hi = P.rowPtr[i + 1] - 1; while (lo <= hi) { const m = (lo + hi) >> 1, c = P.cols[m]; if (c === j) return m; if (c < j) lo = m + 1; else hi = m - 1; } return -1; };
function scatter(P, vals, p, A) {
  const ids = [2 * p.a, 2 * p.a + 1, 2 * p.b, 2 * p.b + 1];
  for (let bi = 0; bi < 4; bi++) for (let bj = 0; bj < 4; bj++) {
    const o = 9 * bidx(P, ids[bi], ids[bj]);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) vals[o + 3 * r + c] += A[(3 * bi + r) * 12 + 3 * bj + c];
  }
}

/** Assemble K (and M, Kσ when asked) over the cut model; the held unknowns (supports, and turns nothing is stiff in). */
function assemble(model, cut, { mass = false, geo = false, supports = true }) {
  const len = cut.cols.length * 9;
  const K = new Float64Array(len), M = mass ? new Float64Array(len) : null, Gm = geo ? new Float64Array(len) : null;
  for (const p of cut.pieces) {
    const kl = kLocal(p.m, p.L);
    const T = condenser(kl, p.R);
    scatter(cut, K, p, toGlobal(p.ax, congruent(kl, T)));
    if (M) { const Jm = p.m.A > 0 ? (p.mpl * ((p.m.Iy || 0) + (p.m.Iz || 0))) / p.m.A : 0; scatter(cut, M, p, toGlobal(p.ax, congruent(mLocal(p.mpl, Jm, p.L), T))); }
    if (Gm) scatter(cut, Gm, p, toGlobal(p.ax, congruent(gLocal(p.N, p.L), T)));
  }
  const n = 6 * cut.nn;
  const free = new Float64Array(n).fill(1);
  if (supports) for (const s of model.supports || []) { const i = cut.idx.get(s.node); if (i === undefined) continue; for (const d of s.fix || []) { const t = DOF.indexOf(d); if (t >= 0) free[6 * i + t] = 0; } }
  // a turn nothing is stiff in (a joint where every member is pinned): held, as the static solve does
  let big = 0;
  for (let i = 0; i < 2 * cut.nn; i++) { const o = 9 * bidx(cut, i, i); big = Math.max(big, K[o], K[o + 4], K[o + 8]); }
  for (let i = 0; i < 2 * cut.nn; i++) { const o = 9 * bidx(cut, i, i); for (let c = 0; c < 3; c++) if (!(Math.abs(K[o + 4 * c]) > big * 1e-14)) free[3 * i + c] = 0; }
  return { K, M, Gm, free, n };
}

/** The shape of a mode along each member: [{p, d}] at its stations (d: the move, the largest 1). */
function shapeOf(cut, phi) {
  let big = 0;
  for (let i = 0; i < cut.nn; i++) big = Math.max(big, Math.hypot(phi[6 * i], phi[6 * i + 1], phi[6 * i + 2]));
  const out = new Map();
  for (const [id, st] of cut.stations) out.set(id, st.map(({ node, s }) => ({ s, p: cut.at[node], d: [0, 1, 2].map((k) => phi[6 * node + k] / (big || 1)) })));
  return out;
}

/** Vibration modes of a frame model. */
export function frameModes(model, { modes = 6, supports = true, nsub = 8, mass, onProgress } = {}) {
  if (!model.members?.length) return { ok: false, error: 'No frame members' };
  const cut = cutModel(model, nsub, null, mass);
  const { K, M, free, n } = assemble(model, cut, { mass: true, supports });
  if (supports && free.every((v, i) => v === 1 || i < 0) && !(model.supports || []).length) return { ok: false, error: 'The frame is not held anywhere: add a support, or study it free' };
  let total = 0;
  for (const p of cut.pieces) total += p.mpl * p.L * nsub / nsub;
  if (!(total > 0)) return { ok: false, error: 'The members have no weight to vibrate' };
  // free: a small shift (K + σM) so it factors; σ is taken back from each mode
  let sigma = 0;
  if (!supports) {
    let r = 0;
    for (let i = 0; i < 2 * cut.nn; i++) { const o = 9 * bidx(cut, i, i); for (let c = 0; c < 3; c++) if (M[o + 4 * c] > 0) r = Math.max(r, K[o + 4 * c] / M[o + 4 * c]); }
    sigma = r * 1e-8;
    for (let k = 0; k < K.length; k++) K[k] += sigma * M[k];
  }
  const S = { rowPtr: cut.rowPtr, cols: cut.cols, vals: K }, SM = { rowPtr: cut.rowPtr, cols: cut.cols, vals: M };
  let f;
  try { f = factorDirect(S, free, profileOf(S, free)); } catch (e) { return { ok: false, error: e.mechanism ? 'The frame can move freely as it is held: add a support or tie it in' : e.message }; }
  const want = Math.min(modes, Math.max(1, free.reduce((s, v) => s + v, 0) - 1));
  const r = subspace({
    n, m: Math.min(n, want + 4), nev: want, tol: 1e-8, maxIt: 100, free, signed: true,
    solve: (b) => f.solve(b), Aop: (x, y) => matvec(S, x, y, free), Bop: (x, y) => matvec(SM, x, y, free),
    onIter: (it) => onProgress?.('Finding the modes', Math.min(0.99, it / 30)),
  });
  const out = [];
  const Mphi = new Float64Array(n);
  for (let k = 0; k < want; k++) {
    const mu = r.values[k];
    if (!(mu > 0)) continue;
    const lam = Math.max(0, 1 / mu - sigma);
    const phi = r.vectors[k];
    matvec(SM, phi, Mphi, free);
    let gm = 0;
    for (let i = 0; i < n; i++) gm += phi[i] * Mphi[i];
    const part = [0, 1, 2].map((c) => { let s = 0; for (let i = 0; i < cut.nn; i++) s += Mphi[6 * i + c]; return (s * s) / (gm || 1) / total; });
    out.push({ hz: Math.sqrt(lam) / (2 * Math.PI), participation: part, shape: shapeOf(cut, phi) });
  }
  return { ok: true, kind: 'modal', modes: out, mass: total, weight: total * G_IN, iterations: r.iterations };
}

/** The axial force (tension positive) along a member of a static solve at x from its start. */
export function axialAt(solvedMember, x) {
  const e = solvedMember;
  let N = -e.ends.a[0] - (e.q?.[0] || 0) * x;
  for (const p of e.points || []) if (p.x < x) N -= p.P[0];
  return N;
}

/** Linear buckling of a frame: the load multipliers of the static loads at which it buckles, lowest first. */
export function frameBuckling(model, solved, { modes = 4, nsub = 8, onProgress } = {}) {
  if (!solved?.ok) return { ok: false, error: solved?.error || 'Solve the loads first' };
  // a member in model terms may be one piece of a line: the static solve's own pieces carry the end actions
  const cut = cutModel(model, nsub, (m, x) => { const e = solved.members.get(m.id); return e ? axialAt(e, x) : 0; });
  const { K, Gm, free, n } = assemble(model, cut, { geo: true, supports: true });
  if (!cut.pieces.some((p) => p.N < 0)) return { ok: true, kind: 'buckling', modes: [], note: 'No member is squeezed: nothing can buckle under these loads' };
  const S = { rowPtr: cut.rowPtr, cols: cut.cols, vals: K };
  const negG = Float64Array.from(Gm, (v) => -v);
  const SG = { rowPtr: cut.rowPtr, cols: cut.cols, vals: negG };
  let f;
  try { f = factorDirect(S, free, profileOf(S, free)); } catch (e) { return { ok: false, error: e.mechanism ? 'The frame can move freely as it is held: add a support or tie it in' : e.message }; }
  const r = subspace({
    n, m: Math.min(n, modes + 4), nev: modes, tol: 1e-8, maxIt: 120, free, signed: true,
    solve: (b) => f.solve(b), Aop: (x, y) => matvec(S, x, y, free), Bop: (x, y) => matvec(SG, x, y, free),
    onIter: (it) => onProgress?.('Finding the buckling modes', Math.min(0.99, it / 30)),
  });
  const out = [];
  for (let k = 0; k < r.values.length && out.length < modes; k++) {
    const mu = r.values[k];
    if (!(mu > 1e-12)) continue;
    out.push({ factor: 1 / mu, shape: shapeOf(cut, r.vectors[k]) });
  }
  return { ok: true, kind: 'buckling', modes: out, iterations: r.iterations };
}
