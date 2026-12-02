// SIMULATION > Shape Optimization's solver: a density-based topology optimizer (SIMP: each tet's stiffness is
// E (ρ^p), ρ between a floor and 1) on the static study's 10-node tet mesh. It looks for the stiffest part (the least
// compliance, fᵀu, under the study's loads and supports) that keeps a target share of the design space's mass, with
// regions kept solid (preserve), regions kept empty (obstacles) and symmetry planes. The groundwork for generative
// design: kept apart from the views and the study's words. Pure numbers.
//
//   optimizeShape(model, opts) -> {density (a tet), history: [{it, compliance, mass, change}], compliance, massShare,
//                                  iterations, converged, seconds}
//     model: as src/sim/solid/solve.js's static model (mesh, materials, fixed, springs, loads, gravity)
//     opts:  {target (0..1, the share of the mass kept), preserve (Uint8Array a tet: 1 kept solid), obstacle (1 kept
//             empty), symmetry [{point, normal}], penal (3), radius (the filter's, inches; default 1.5 x the mean
//             element size), iterations (60), move (0.2), minDensity (0.001), betaMax (16), onProgress(stage, share, extra)}
//   The densities are filtered (a mean over the radius: no checkerboards, no members thinner than about the radius) and
//   projected (a smooth step made steeper as it goes: the shape ends solid or empty, not grey).
import { elementStiffness, elementX, elasticity, blockIndex, matvec, gradients, stressAt, vonMises, addFaceLoad } from '../solid/fea.js';
import { patternOf, linearSolver } from '../solid/solve.js';
import { TET_NODE_SHARE, tetVolume } from '../solid/matrices.js';

/** Each tet's middle and volume. */
export function tetCentres(mesh) {
  const ne = mesh.tets.length / 10, c = new Float64Array(3 * ne), v = new Float64Array(ne);
  for (let e = 0; e < ne; e++) {
    for (let a = 0; a < 4; a++) { const n = mesh.tets[10 * e + a]; for (let k = 0; k < 3; k++) c[3 * e + k] += mesh.nodes[3 * n + k] / 4; }
    v[e] = tetVolume(elementX(mesh, e));
  }
  return { c, v };
}

/**
 * The density filter: each tet's filtered density is the mean of the design over a ball of radius r around its middle
 * (weights r - distance, times volume, normalized) — and, with symmetry planes, the mean of that over its middle's
 * mirror images too, so the filtered field is symmetric whatever the mesh (no tet needs a mirror twin). -> CSR
 * {ptr, idx, w} with each row's weights summing to 1.
 */
export function filterWeights(c, r, v = null, planes = []) {
  const ne = c.length / 3, key = (i, j, k) => `${i},${j},${k}`, map = new Map();
  for (let e = 0; e < ne; e++) {
    const kk = key(Math.floor(c[3 * e] / r), Math.floor(c[3 * e + 1] / r), Math.floor(c[3 * e + 2] / r));
    let l = map.get(kk); if (!l) map.set(kk, (l = [])); l.push(e);
  }
  const mirror = (p, { point, normal }) => {
    const nl = Math.hypot(...normal) || 1, n = normal.map((x) => x / nl);
    const d = (p[0] - point[0]) * n[0] + (p[1] - point[1]) * n[1] + (p[2] - point[2]) * n[2];
    return p.map((x, k) => x - 2 * d * n[k]);
  };
  const ptr = new Uint32Array(ne + 1), idx = [], w = [];
  for (let e = 0; e < ne; e++) {
    // the orbit of the middle under the planes' mirrors
    let orbit = [[c[3 * e], c[3 * e + 1], c[3 * e + 2]]];
    for (const pl of planes) orbit = orbit.concat(orbit.map((p) => mirror(p, pl)));
    const row = new Map();
    for (const p of orbit) {
      const ci = Math.floor(p[0] / r), cj = Math.floor(p[1] / r), ck = Math.floor(p[2] / r);
      const part = [];
      let sw = 0;
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (let k = ck - 1; k <= ck + 1; k++) {
        for (const f of map.get(key(i, j, k)) || []) {
          const d = Math.hypot(p[0] - c[3 * f], p[1] - c[3 * f + 1], p[2] - c[3 * f + 2]);
          if (d < r) { const wt = (r - d) * (v ? v[f] : 1); part.push([f, wt]); sw += wt; }
        }
      }
      // a mirror image outside the part (an unsymmetric design space) adds nothing
      if (!sw) continue;
      for (const [f, wt] of part) row.set(f, (row.get(f) || 0) + wt / sw);
    }
    let tot = 0;
    for (const x of row.values()) tot += x;
    for (const [f, x] of row) { idx.push(f); w.push(x / (tot || 1)); }
    ptr[e + 1] = idx.length;
  }
  return { ptr, idx: Uint32Array.from(idx), w: Float64Array.from(w) };
}

export function optimizeShape(model, opts = {}) {
  const t0 = Date.now();
  const { mesh } = model;
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const prog = opts.onProgress || (() => {});
  let target = Math.min(0.95, Math.max(0.05, opts.target ?? 0.4));
  const penal = opts.penal ?? 3, move = opts.move ?? 0.2, rhoMin = opts.minDensity ?? 1e-3, maxIt = opts.iterations ?? 60;
  const mat = model.materials[0];
  const Ds = model.materials.map((m) => elasticity(m.E, m.nu > 0 && m.nu < 0.5 ? m.nu : 0.3));
  const { c, v } = tetCentres(mesh);
  const Vall = v.reduce((s, x) => s + x, 0);
  const meanSize = Math.cbrt((Vall / ne) * 6) ;
  const filt = filterWeights(c, opts.radius > 0 ? opts.radius : 1.5 * meanSize, v, opts.symmetry || []);
  const keep = opts.preserve || new Uint8Array(ne), empty = opts.obstacle || new Uint8Array(ne);
  // each tet's own stiffness at ρ = 1, kept (single precision) while it fits
  const store = ne * 900 <= 6e7;
  const K0 = store ? new Float32Array(ne * 900) : null;
  const ke = (e) => {
    if (store) return K0.subarray(900 * e, 900 * e + 900);
    return elementStiffness(elementX(mesh, e), Ds[mesh.mat ? mesh.mat[e] : 0] || Ds[0]).K;
  };
  if (store) for (let e = 0; e < ne; e++) { K0.set(elementStiffness(elementX(mesh, e), Ds[mesh.mat ? mesh.mat[e] : 0] || Ds[0]).K, 900 * e); if (e % 4000 === 0) prog('Building the stiffness', e / ne); }
  const S = patternOf(mesh);
  // --- c117g --- load cases: each its own supports (free unknowns, springs) and loads; one case = the model's own
  const caseList = opts.cases?.length ? opts.cases : [{ fixed: model.fixed, springs: model.springs, loads: model.loads, gravity: model.gravity }];
  const cases = caseList.map((cs, ci) => {
    const name = cs.name ? `${cs.name}: ` : '';
    // the free unknowns and the springs (as the static solve takes them)
    const free = new Float64Array(3 * nn).fill(1);
    const fixed = cs.fixed instanceof Map ? cs.fixed : new Map(Object.entries(cs.fixed || {}).map(([k, x]) => [+k, x]));
    for (const [n, dirs] of fixed) for (const [k, ch] of ['x', 'y', 'z'].entries()) if (String(dirs).includes(ch)) free[3 * n + k] = 0;
    if (!fixed.size && !(cs.springs || []).length) throw new Error(`${name}Nothing holds the part: add a support`);
    // the loads (their own weight scales with the density: left to the loads given)
    const f = new Float64Array(3 * nn);
    for (const ld of cs.loads || []) {
      if (ld.node !== undefined) { for (let k = 0; k < 3; k++) f[3 * ld.node + k] += ld.F[k] || 0; continue; }
      if (ld.nodal) { for (const [n, F] of ld.nodal) for (let k = 0; k < 3; k++) f[3 * n + k] += F[k]; continue; }
      addFaceLoad(f, mesh.nodes, ld); // (c1181s) as the static solve does
    }
    if (cs.gravity) {
      const g = cs.gravity, gl = Math.hypot(...g) || 1, gs = cs.g ?? 1;
      for (let e = 0; e < ne; e++) { const W = (model.materials[mesh.mat ? mesh.mat[e] : 0]?.density || 0) * v[e] * gs; for (let a = 0; a < 10; a++) for (let k = 0; k < 3; k++) f[3 * mesh.tets[10 * e + a] + k] += (W * TET_NODE_SHARE[a] * g[k]) / gl; }
    }
    if (!f.some((x) => x)) throw new Error(`${name}Nothing loads the part: add a load`);
    return { ci, free, springs: cs.springs || [], f, w: cs.weight ?? 1, u: null, ls: null };
  });
  const post = opts.post || null;
  // the design x (what the update moves), filtered (x~: each tet the volume-weighted mean of its neighbours') and
  // projected (x̄ = a smooth step at 0.5 whose steepness β doubles every few steps, so the shape ends solid or empty);
  // (c117g) then a manufacturing map, when one is given, to the physical densities xp (each tet's stiffness and mass)
  const x = new Float64Array(ne).fill(opts.start ?? target);
  if (opts.x0) x.set(opts.x0);
  const xt = new Float64Array(ne), xb = new Float64Array(ne), dxb = new Float64Array(ne);
  let xp = xb;
  const eta = 0.5;
  let beta = opts.betaStart ?? 1;
  const physical = (xs) => {
    const t0b = Math.tanh(beta * eta), t1b = Math.tanh(beta * (1 - eta));
    let mass = 0;
    for (let e = 0; e < ne; e++) {
      let s2 = 0;
      for (let k = filt.ptr[e]; k < filt.ptr[e + 1]; k++) s2 += filt.w[k] * xs[filt.idx[k]];
      xt[e] = s2;
      const th = Math.tanh(beta * (xt[e] - eta));
      xb[e] = (t0b + th) / (t0b + t1b);
      dxb[e] = (beta * (1 - th * th)) / (t0b + t1b);
      if (keep[e]) { xb[e] = 1; dxb[e] = 0; } else if (empty[e]) { xb[e] = rhoMin; dxb[e] = 0; }
      if (xb[e] < rhoMin) xb[e] = rhoMin;
      if (!post) mass += xb[e] * v[e];
    }
    if (!post) return mass;
    xp = post.forward(xb);
    for (let e = 0; e < ne; e++) {
      if (keep[e]) xp[e] = 1; else if (empty[e] || xp[e] < rhoMin) xp[e] = rhoMin;
      mass += xp[e] * v[e];
    }
    return mass;
  };
  const springK = new Map();
  const history = [];
  let compliance = 0, it = 0, converged = false, change = 1, sinceBeta = 0, settled = 0;
  const dc = new Float64Array(ne), dv = new Float64Array(ne), dcx = new Float64Array(ne), dvx = new Float64Array(ne), ue = new Float64Array(30);
  const Emin = 1e-6; // (a void element keeps a millionth of the stiffness: the conjugate gradients stay well conditioned)
  const betaMax = opts.betaMax ?? 16, betaEvery = opts.betaEvery ?? Math.max(6, Math.floor(maxIt / 7));
  const needSprings = cases.some((cs) => cs.springs.length);
  // (c117g) each tet's stress at its middle (the objective's safety factor): its gradients there, kept
  const MID = [0.25, 0.25, 0.25, 0.25];
  const Gmid = opts.stress ? Array.from({ length: ne }, (_, e) => gradients(elementX(mesh, e), MID).G) : null;
  let caseStress = [], caseMove = [];
  const alive = new Uint8Array(nn), voidCut = opts.voidCut ?? 0.02;
  physical(x);
  for (; it < maxIt; it++) {
    // K(xp)
    S.vals.fill(0);
    for (let e = 0; e < ne; e++) {
      const sc = Emin + xp[e] ** penal * (1 - Emin);
      const K = ke(e), ids = mesh.tets.subarray(10 * e, 10 * e + 10);
      for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) {
        const o = 9 * blockIndex(S, ids[a], ids[b]);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S.vals[o + 3 * i + j] += sc * K[(3 * a + i) * 30 + 3 * b + j];
      }
    }
    const base = needSprings ? Float64Array.from(S.vals) : null;
    const dropVoid = !!opts.dropVoid;
    if (dropVoid) { alive.fill(0); for (let e = 0; e < ne; e++) if (xp[e] > voidCut) for (let a = 0; a < 10; a++) alive[mesh.tets[10 * e + a]] = 1; }
    compliance = 0;
    dc.fill(0);
    for (const cs of cases) {
      if (base) S.vals.set(base);
      for (const sp of cs.springs) {
        let k = springK.get(sp);
        if (k === undefined) { const o = 9 * blockIndex(S, sp.node, sp.node); k = sp.k || 1000 * (S.vals[o] + S.vals[o + 4] + S.vals[o + 8]) / 3; springK.set(sp, k); }
        const nl = Math.hypot(...sp.n) || 1, n = sp.n.map((y) => y / nl), o = 9 * blockIndex(S, sp.node, sp.node);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S.vals[o + 3 * i + j] += k * n[i] * n[j];
      }
      // (c117g) opts.dropVoid: nodes only empty tets touch are held where they are (out of the system): the solve no
      // longer crawls through a millionth-stiff void (the conjugate gradients take a fraction of the steps)
      let free = cs.free;
      if (dropVoid) { free = Float64Array.from(cs.free); for (let n = 0; n < nn; n++) if (!alive[n]) { free[3 * n] = 0; free[3 * n + 1] = 0; free[3 * n + 2] = 0; } }
      const tol = opts.looseEarly ? (beta <= 2 ? 1e-3 : beta <= 8 ? 1e-4 : 1e-5) : 1e-5;
      const ls = linearSolver(S, free, { solver: { ...(opts.solver || {}), tol } });
      const u = (cs.u = ls.solve(cs.f, cs.u, tol).u);
      let cc = 0;
      for (let i = 0; i < 3 * nn; i++) cc += cs.f[i] * u[i];
      compliance += cs.w * cc;
      // dc/dxp = -p xp^(p-1) u_eᵀ K0 u_e (each case by its weight)
      for (let e = 0; e < ne; e++) {
        const K = ke(e), ids = mesh.tets.subarray(10 * e, 10 * e + 10);
        for (let a = 0; a < 10; a++) for (let k = 0; k < 3; k++) ue[3 * a + k] = u[3 * ids[a] + k];
        let q = 0;
        for (let i = 0; i < 30; i++) { let s2 = 0; const row = 30 * i; for (let j = 0; j < 30; j++) s2 += K[row + j] * ue[j]; q += ue[i] * s2; }
        dc[e] -= cs.w * penal * xp[e] ** (penal - 1) * (1 - Emin) * q;
      }
    }
    // (c117g) the solid tets' largest stress and move in each case (what the objective's targets are checked against)
    if (opts.stress || opts.control) {
      caseStress = []; caseMove = [];
      const solidNode = new Uint8Array(nn);
      for (let e = 0; e < ne; e++) if (xp[e] >= 0.5) for (let a = 0; a < 10; a++) solidNode[mesh.tets[10 * e + a]] = 1;
      for (const cs of cases) {
        let most = 0, mv = 0;
        if (Gmid) for (let e = 0; e < ne; e++) {
          if (xp[e] < 0.5) continue;
          for (let a = 0; a < 10; a++) for (let k = 0; k < 3; k++) ue[3 * a + k] = cs.u[3 * mesh.tets[10 * e + a] + k];
          const s = vonMises(stressAt(Gmid[e], ue, Ds[mesh.mat ? mesh.mat[e] : 0] || Ds[0]));
          if (s > most) most = s;
        }
        for (let n = 0; n < nn; n++) if (solidNode[n]) mv = Math.max(mv, Math.hypot(cs.u[3 * n], cs.u[3 * n + 1], cs.u[3 * n + 2]));
        caseStress.push(most); caseMove.push(mv);
      }
    }
    // then through the manufacturing map, the projection and the filter to x
    for (let e = 0; e < ne; e++) { dv[e] = v[e]; if (keep[e] || empty[e]) { dc[e] = 0; dv[e] = 0; } }
    // (a map may hand back its own buffer each time: the first answer copied)
    const gc = post ? Float64Array.from(post.backward(dc)) : dc, gv = post ? post.backward(dv) : dv;
    dcx.fill(0); dvx.fill(0);
    for (let e = 0; e < ne; e++) {
      const a1 = gc[e] * dxb[e], a2 = gv[e] * dxb[e];
      for (let k = filt.ptr[e]; k < filt.ptr[e + 1]; k++) { const g = filt.idx[k], w = filt.w[k]; dcx[g] += a1 * w; dvx[g] += a2 * w; }
    }
    // optimality criteria: the multiplier found by halving so the projected mass meets the target
    const want = target * Vall;
    let l1 = 0, l2 = 1;
    const trial = new Float64Array(ne);
    // a steeper step needs smaller moves (else it swings between two shapes)
    const mv = Math.max(0.02, move / Math.sqrt(beta));
    const tryL = (lm) => {
      for (let e = 0; e < ne; e++) {
        if (keep[e] || empty[e]) { trial[e] = x[e]; continue; }
        const be = Math.sqrt(Math.max(0, -dcx[e]) / (lm * Math.max(dvx[e], 1e-30)));
        trial[e] = Math.max(0, x[e] - mv, Math.min(1, x[e] + mv, x[e] * be));
      }
      return physical(trial);
    };
    while (tryL(l2) > want && l2 < 1e300) l2 *= 10;
    for (let s2 = 0; s2 < 100 && (l2 - l1) / (l1 + l2) > 1e-7; s2++) { const lm = 0.5 * (l1 + l2); if (tryL(lm) > want) l1 = lm; else l2 = lm; }
    tryL(l2);
    change = 0;
    for (let e = 0; e < ne; e++) { change = Math.max(change, Math.abs(trial[e] - x[e])); x[e] = trial[e]; }
    const mass = physical(x);
    const step = { it: it + 1, compliance, mass: mass / Vall, change, beta, target, ...(caseStress.length ? { stress: caseStress.slice(), move: caseMove.slice() } : {}) };
    history.push(step);
    prog('Optimizing', Math.min(0.99, (it + 1) / maxIt), { it: it + 1, compliance, change, beta });
    opts.onIteration?.(it + 1, xp, step);
    // (c117g) the objective may move the target mass (a safety factor or a displacement to meet)
    let moved = false;
    if (opts.control) {
      const nt = opts.control(step);
      if (Number.isFinite(nt)) { const t2 = Math.min(0.95, Math.max(0.03, nt)); moved = Math.abs(t2 - target) > 0.01 * target; target = t2; }
    }
    settled = moved ? 0 : settled + 1;
    sinceBeta++;
    if (beta < betaMax && (sinceBeta >= betaEvery || change < 0.01)) { beta = Math.min(betaMax, beta * 2); sinceBeta = 0; physical(x); continue; }
    // done: at the steepest step, the stiffness settled (under 0.1% over the last five steps) or nothing moving
    const h5 = history.length > 5 ? history[history.length - 6].compliance : Infinity;
    if (beta >= betaMax && settled >= 3 && (change < (opts.tolerance ?? 0.01) || Math.abs(h5 - compliance) < 1e-3 * compliance)) { converged = true; it++; break; }
  }
  const rho = Float64Array.from(xp);
  return { density: rho, design: x, history, compliance, massShare: rho.reduce((t, r, e) => t + r * v[e], 0) / Vall, iterations: it, converged, seconds: (Date.now() - t0) / 1000, material: mat, target, stress: caseStress, move: caseMove };
}
