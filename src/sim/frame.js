// Linear static analysis of 3-D frames (SIMULATION, frames first): the direct stiffness method with Euler-Bernoulli
// members carrying axial force, torsion and bending both ways; member end releases (pins); supports by DOF; forces
// and moments on joints; loads on members (uniform along the whole member, a point force on it, its own weight) in
// global or member axes. Pure: no DOM, no kernel. Units are the caller's own, kept consistent (the app: in, lb, psi).
//
//   solveFrame(model) -> { ok, error?, dofs, nodes: Map(id -> {disp: [ux,uy,uz,rx,ry,rz], reaction?}),
//                          members: Map(id -> {L, axes, ends: {a, b}, d, q, points}), restrained: [...] }
//   memberStations(res, id, n) -> [{x, N, Vy, Vz, T, My, Mz, u: [du, dv, dw] (member axes), at: [x,y,z] (moved)}]
//
// model = {
//   nodes:    [{ id, at: [x, y, z] }]
//   members:  [{ id, a, b, A, Iy, Iz, J, E, G, up?, releases? }]
//               member axes: x from a to b; z = `up` made square to x (the section's depth direction: by default
//               global Z, or global X for a member standing upright); y = z × x. Iy is about member y (the strong
//               axis when z is the depth), Iz about member z. releases: { a: ['my','mz','t'], b: [...] } frees those
//               end actions (a pinned end frees my and mz).
//   supports: [{ node, fix: ['ux','uy','uz','rx','ry','rz'] }]           the global directions held
//   loads:    [{ node, F?: [fx,fy,fz], M?: [mx,my,mz] }                    on a joint, global
//              | { member, w: [wx,wy,wz], local? }                        per length, along the whole member
//              | { member, P: [px,py,pz], at: 0..1, local? }]             a point force at a fraction of the length
// }
// End actions are the forces and moments the joints put ON the member, in member axes: [Fx, Fy, Fz, Mx, My, Mz].
// Internal actions along a member (memberStations) are those the far part puts on the near part: N > 0 is tension;
// with y or z up, Mz > 0 and My < 0 sag (bottom fibre in tension).

const DOF = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];
const REL = { t: 3, my: 4, mz: 5 };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const n = norm(a); return [a[0] / n, a[1] / n, a[2] / n]; };

/** Member axes [ex, ey, ez] (rows of the rotation global -> member) from its ends and its `up`. */
export function memberAxes(pa, pb, up) {
  const ex = unit(sub(pb, pa));
  let ref = up && norm(up) > 1e-12 ? unit(up) : [0, 0, 1];
  // `up` along the member: fall back to global Z, or global X for a member standing upright
  if (Math.abs(dot(ref, ex)) > 0.999) ref = Math.abs(ex[2]) > 0.999 ? [1, 0, 0] : [0, 0, 1];
  if (Math.abs(dot(ref, ex)) > 0.999) ref = [1, 0, 0];
  const ez = unit(sub(ref, ex.map((v) => v * dot(ref, ex))));
  const ey = cross(ez, ex);
  return [ex, ey, ez];
}

/** 12 x 12 member stiffness in member axes (row-major Float64Array). */
function localStiffness(m, L) {
  const k = new Float64Array(144);
  const set = (i, j, v) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const EA = (m.E * m.A) / L, GJ = (m.G * m.J) / L;
  set(0, 0, EA); set(6, 6, EA); set(0, 6, -EA);
  set(3, 3, GJ); set(9, 9, GJ); set(3, 9, -GJ);
  const z = m.E * m.Iz, y = m.E * m.Iy, L2 = L * L, L3 = L2 * L;
  // bending in the x-y plane (v, rz) about member z
  set(1, 1, (12 * z) / L3); set(7, 7, (12 * z) / L3); set(1, 7, (-12 * z) / L3);
  set(1, 5, (6 * z) / L2); set(1, 11, (6 * z) / L2); set(5, 7, (-6 * z) / L2); set(7, 11, (-6 * z) / L2);
  set(5, 5, (4 * z) / L); set(11, 11, (4 * z) / L); set(5, 11, (2 * z) / L);
  // bending in the x-z plane (w, ry) about member y: ry = -dw/dx flips the coupling signs
  set(2, 2, (12 * y) / L3); set(8, 8, (12 * y) / L3); set(2, 8, (-12 * y) / L3);
  set(2, 4, (-6 * y) / L2); set(2, 10, (-6 * y) / L2); set(4, 8, (6 * y) / L2); set(8, 10, (6 * y) / L2);
  set(4, 4, (4 * y) / L); set(10, 10, (4 * y) / L); set(4, 10, (2 * y) / L);
  return k;
}

/** Fixed-end actions (on the member, member axes) of its loads: uniform q [qx,qy,qz] and points [{P, x}]. */
function fixedEnd(q, points, L) {
  const f = new Float64Array(12);
  // uniform: axial halves, shear halves, end moments qL²/12 (signs from rz = dv/dx, ry = -dw/dx)
  f[0] -= (q[0] * L) / 2; f[6] -= (q[0] * L) / 2;
  f[1] -= (q[1] * L) / 2; f[7] -= (q[1] * L) / 2; f[5] -= (q[1] * L * L) / 12; f[11] += (q[1] * L * L) / 12;
  f[2] -= (q[2] * L) / 2; f[8] -= (q[2] * L) / 2; f[4] += (q[2] * L * L) / 12; f[10] -= (q[2] * L * L) / 12;
  for (const { P, x } of points) {
    const a = x, b = L - x, L2 = L * L, L3 = L2 * L;
    f[0] -= (P[0] * b) / L; f[6] -= (P[0] * a) / L;
    const ra = (b * b * (3 * a + b)) / L3, rb = (a * a * (a + 3 * b)) / L3, ma = (a * b * b) / L2, mb = (a * a * b) / L2;
    f[1] -= P[1] * ra; f[7] -= P[1] * rb; f[5] -= P[1] * ma; f[11] += P[1] * mb;
    f[2] -= P[2] * ra; f[8] -= P[2] * rb; f[4] += P[2] * ma; f[10] -= P[2] * mb;
  }
  return f;
}

/** Small dense solve (the released DOFs of one member): A x = b, A is n x n row-major. */
function denseSolve(A, b, n) {
  const M = Float64Array.from(A), x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    if (Math.abs(M[p * n + c]) < 1e-300) throw new Error('singular');
    if (p !== c) { for (let j = 0; j < n; j++) { const t = M[c * n + j]; M[c * n + j] = M[p * n + j]; M[p * n + j] = t; } const t = x[c]; x[c] = x[p]; x[p] = t; }
    for (let r = c + 1; r < n; r++) {
      const f = M[r * n + c] / M[c * n + c];
      if (!f) continue;
      for (let j = c; j < n; j++) M[r * n + j] -= f * M[c * n + j];
      x[r] -= f * x[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let j = r + 1; j < n; j++) s -= M[r * n + j] * x[j];
    x[r] = s / M[r * n + r];
  }
  return x;
}

/**
 * Static condensation of released DOFs R: k' = kcc - kcR kRR^-1 kRc, f' = fc - kcR kRR^-1 fR (R rows and columns
 * zero). Returns {k, f, recover(dc) -> full 12 member-end displacements}.
 */
function condense(k, f, R) {
  if (!R.length) return { k, f, recover: (d) => d };
  const n = R.length, KRR = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) KRR[i * n + j] = k[R[i] * 12 + R[j]];
  const C = [...Array(12).keys()].filter((i) => !R.includes(i));
  // X = KRR^-1 [kRc | fR]: one solve per retained column, and one for f
  const cols = new Map();
  for (const c of C) cols.set(c, denseSolve(KRR, R.map((r) => k[r * 12 + c]), n));
  const xf = denseSolve(KRR, R.map((r) => f[r]), n);
  const k2 = new Float64Array(144), f2 = new Float64Array(12);
  for (const i of C) {
    for (const j of C) {
      let s = k[i * 12 + j];
      const xj = cols.get(j);
      for (let t = 0; t < n; t++) s -= k[i * 12 + R[t]] * xj[t];
      k2[i * 12 + j] = s;
    }
    let s = f[i];
    for (let t = 0; t < n; t++) s -= k[i * 12 + R[t]] * xf[t];
    f2[i] = s;
  }
  const recover = (d) => {
    // dR = -KRR^-1 (kRc dc + fR)
    const rhs = R.map((r) => { let s = f[r]; for (const c of C) s += k[r * 12 + c] * d[c]; return s; });
    const dR = denseSolve(KRR, rhs, n);
    const out = Float64Array.from(d);
    R.forEach((r, i) => { out[r] = -dR[i]; });
    return out;
  };
  return { k: k2, f: f2, recover };
}

/** Reverse Cuthill-McKee order of the joints (shorter skyline). */
function rcmOrder(n, adj) {
  const deg = adj.map((s) => s.size);
  const seen = new Uint8Array(n), order = [];
  for (;;) {
    let start = -1;
    for (let i = 0; i < n; i++) if (!seen[i] && (start < 0 || deg[i] < deg[start])) start = i;
    if (start < 0) break;
    const queue = [start];
    seen[start] = 1;
    for (let h = 0; h < queue.length; h++) {
      const v = queue[h];
      order.push(v);
      const next = [...adj[v]].filter((u) => !seen[u]).sort((p, q) => deg[p] - deg[q]);
      for (const u of next) { seen[u] = 1; queue.push(u); }
    }
  }
  return order.reverse();
}

/**
 * Skyline LDL^T (Bathe's active column method) of a symmetric matrix given by entries; solves K x = b.
 * Throws {dof} when a pivot vanishes (the structure can move there).
 */
class Skyline {
  constructor(n, first) {
    this.n = n;
    this.first = first; // first row of each column
    this.start = new Int32Array(n + 1);
    for (let j = 0; j < n; j++) this.start[j + 1] = this.start[j] + (j - first[j] + 1);
    this.a = new Float64Array(this.start[n]);
  }
  at(i, j) { return this.start[j] + (i - this.first[j]); } // i <= j
  add(i, j, v) { if (i > j) { const t = i; i = j; j = t; } this.a[this.at(i, j)] += v; }
  factor() {
    const { n, first, a } = this;
    const diag0 = new Float64Array(n);
    for (let j = 0; j < n; j++) diag0[j] = a[this.at(j, j)];
    for (let j = 0; j < n; j++) {
      const mj = first[j];
      for (let i = mj + 1; i < j; i++) {
        const m = Math.max(first[i], mj);
        let s = 0;
        for (let r = m; r < i; r++) s += a[this.at(r, i)] * a[this.at(r, j)];
        a[this.at(i, j)] -= s;
      }
      let d = a[this.at(j, j)];
      for (let r = mj; r < j; r++) {
        const g = a[this.at(r, j)];
        const l = g / a[this.at(r, r)];
        a[this.at(r, j)] = l;
        d -= g * l;
      }
      a[this.at(j, j)] = d;
      if (!(d > diag0[j] * 1e-11) || !(diag0[j] > 0)) { const e = new Error('mechanism'); e.dof = j; throw e; }
    }
  }
  solve(b) {
    const { n, first, a } = this;
    const x = Float64Array.from(b);
    for (let j = 0; j < n; j++) { let s = x[j]; for (let r = first[j]; r < j; r++) s -= a[this.at(r, j)] * x[r]; x[j] = s; }
    for (let j = 0; j < n; j++) x[j] /= a[this.at(j, j)];
    for (let j = n - 1; j >= 0; j--) { const v = x[j]; for (let r = first[j]; r < j; r++) x[r] -= a[this.at(r, j)] * v; }
    return x;
  }
}

/** Global 12-vector of a member-axes 12-vector (and back): v_g = T^T v_l, v_l = T v_g, T = diag(λ,λ,λ,λ). */
const toGlobal = (ax, v) => { const o = new Float64Array(12); for (let b = 0; b < 4; b++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[b * 3 + j] += ax[i][j] * v[b * 3 + i]; return o; };
const toLocal = (ax, v) => { const o = new Float64Array(12); for (let b = 0; b < 4; b++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[b * 3 + i] += ax[i][j] * v[b * 3 + j]; return o; };

/** K_g = T^T k T for a member (12 x 12 row-major). */
function stiffnessToGlobal(ax, k) {
  const T = new Float64Array(144);
  for (let b = 0; b < 4; b++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) T[(b * 3 + i) * 12 + b * 3 + j] = ax[i][j];
  const kt = new Float64Array(144), out = new Float64Array(144);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { let s = 0; for (let t = 0; t < 12; t++) s += k[i * 12 + t] * T[t * 12 + j]; kt[i * 12 + j] = s; }
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { let s = 0; for (let t = 0; t < 12; t++) s += T[t * 12 + i] * kt[t * 12 + j]; out[i * 12 + j] = s; }
  return out;
}

/** Solve a frame model (see the header). Never throws: a model it cannot solve comes back {ok: false, error}. */
export function solveFrame(model) {
  const nodes = model.nodes || [], members = model.members || [];
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  if (idx.size !== nodes.length) return { ok: false, error: 'Two joints have the same id' };
  const nn = nodes.length;
  if (!nn || !members.length) return { ok: false, error: 'Nothing to solve: no members' };
  const fail = (error, more = {}) => ({ ok: false, error, ...more });

  // members: axes, length, stiffness, loads, releases
  const M = new Map();
  for (const m of members) {
    const ia = idx.get(m.a), ib = idx.get(m.b);
    if (ia === undefined || ib === undefined) return fail(`Member ${m.id} ends at a joint that is not there`);
    const pa = nodes[ia].at, pb = nodes[ib].at;
    const L = norm(sub(pb, pa));
    if (!(L > 1e-9)) return fail(`Member ${m.id} has no length`);
    for (const k of ['A', 'Iy', 'Iz', 'J', 'E', 'G']) if (!(m[k] > 0)) return fail(`Member ${m.id}: ${k} must be more than 0`);
    const ax = memberAxes(pa, pb, m.up);
    const R = [];
    for (const [end, off] of [['a', 0], ['b', 6]]) for (const r of m.releases?.[end] || []) if (REL[r] !== undefined) R.push(off + REL[r]);
    M.set(m.id, { m, ia, ib, L, ax, R, q: [0, 0, 0], points: [] });
  }
  if (M.size !== members.length) return fail('Two members have the same id');

  // loads: joints straight into the load vector, member loads into each member's uniform / point list
  const n6 = nn * 6;
  const F = new Float64Array(n6);
  for (const ld of model.loads || []) {
    if (ld.node !== undefined) {
      const i = idx.get(ld.node);
      if (i === undefined) return fail(`A load is on joint ${ld.node}, which is not there`);
      for (let t = 0; t < 3; t++) { F[i * 6 + t] += ld.F?.[t] || 0; F[i * 6 + 3 + t] += ld.M?.[t] || 0; }
      continue;
    }
    const e = M.get(ld.member);
    if (!e) return fail(`A load is on member ${ld.member}, which is not there`);
    const toMember = (v) => (ld.local ? [v[0] || 0, v[1] || 0, v[2] || 0] : e.ax.map((r) => dot(r, [v[0] || 0, v[1] || 0, v[2] || 0])));
    if (ld.w) { const q = toMember(ld.w); for (let t = 0; t < 3; t++) e.q[t] += q[t]; }
    if (ld.P) {
      const at = Math.min(1, Math.max(0, Number(ld.at ?? 0.5)));
      e.points.push({ P: toMember(ld.P), x: at * e.L });
    }
  }

  // each member's condensed stiffness and fixed-end actions; the joints' coupling for the ordering
  const adj = Array.from({ length: nn }, () => new Set());
  for (const e of M.values()) {
    const k = localStiffness(e.m, e.L);
    const f = fixedEnd(e.q, e.points, e.L);
    try { e.c = condense(k, f, e.R); } catch { return fail(`Member ${e.m.id} is released so it can turn freely`); }
    e.kl = k; e.fl = f;
    e.kg = stiffnessToGlobal(e.ax, e.c.k);
    e.fg = toGlobal(e.ax, e.c.f);
    adj[e.ia].add(e.ib); adj[e.ib].add(e.ia);
  }

  // held DOFs: the supports, and DOFs nothing is stiff in (a joint where every member is pinned turns freely)
  const held = new Uint8Array(n6);
  for (const s of model.supports || []) {
    const i = idx.get(s.node);
    if (i === undefined) return fail(`A support is on joint ${s.node}, which is not there`);
    for (const d of s.fix || []) { const t = DOF.indexOf(d); if (t >= 0) held[i * 6 + t] = 1; }
  }
  const diag = new Float64Array(n6);
  for (const e of M.values()) {
    const dofs = [...Array(6)].map((_, t) => e.ia * 6 + t).concat([...Array(6)].map((_, t) => e.ib * 6 + t));
    e.dofs = dofs;
    for (let i = 0; i < 12; i++) diag[dofs[i]] += Math.abs(e.kg[i * 12 + i]);
  }
  const scale = Math.max(...diag) || 1;
  const restrained = [];
  for (let g = 0; g < n6; g++) {
    if (held[g] || diag[g] > scale * 1e-14) continue;
    if (Math.abs(F[g]) > 0) return fail(`Joint ${nodes[Math.floor(g / 6)].id} turns freely (every member there is pinned), so it cannot take the ${DOF[g % 6].replace('r', 'moment about ')} put on it`);
    held[g] = 1;
    restrained.push({ node: nodes[Math.floor(g / 6)].id, dof: DOF[g % 6] });
  }

  // equation numbers: joints in RCM order, their free DOFs in turn
  const order = rcmOrder(nn, adj);
  const eq = new Int32Array(n6).fill(-1);
  let neq = 0;
  for (const i of order) for (let t = 0; t < 6; t++) if (!held[i * 6 + t]) eq[i * 6 + t] = neq++;
  const first = new Int32Array(neq);
  for (let j = 0; j < neq; j++) first[j] = j;
  for (const e of M.values()) {
    const eqs = e.dofs.map((g) => eq[g]).filter((v) => v >= 0);
    const lo = Math.min(...eqs);
    for (const v of eqs) if (lo < first[v]) first[v] = lo;
  }
  // (every joint held: the members still bend between them, under their own loads)
  const K = new Skyline(neq, first);
  const P = new Float64Array(neq);
  for (let g = 0; g < n6; g++) if (eq[g] >= 0) P[eq[g]] += F[g];
  for (const e of M.values()) {
    for (let i = 0; i < 12; i++) {
      const gi = eq[e.dofs[i]];
      if (gi < 0) continue;
      P[gi] -= e.fg[i];
      for (let j = i; j < 12; j++) {
        const gj = eq[e.dofs[j]];
        if (gj < 0) continue;
        const v = e.kg[i * 12 + j];
        if (v) K.add(gi, gj, v);
      }
    }
  }
  try { if (neq) K.factor(); } catch (err) {
    if (err.dof === undefined) throw err;
    const g = eq.indexOf(err.dof);
    const node = nodes[Math.floor(g / 6)].id, d = DOF[g % 6];
    return fail(`The frame can move at joint ${node} (${d.startsWith('u') ? `sliding along ${d[1].toUpperCase()}` : `turning about ${d[1].toUpperCase()}`}): add a support or tie it in`, { node, dof: d });
  }
  const X = neq ? K.solve(P) : new Float64Array(0);

  // results: joint displacements, member end actions, reactions
  const disp = new Float64Array(n6);
  for (let g = 0; g < n6; g++) if (eq[g] >= 0) disp[g] = X[eq[g]];
  const react = new Float64Array(n6);
  for (let g = 0; g < n6; g++) react[g] = -F[g];
  const out = new Map();
  for (const e of M.values()) {
    const dg = new Float64Array(12);
    for (let i = 0; i < 12; i++) dg[i] = disp[e.dofs[i]];
    const dl = e.c.recover(toLocal(e.ax, dg));
    // end actions on the member: k d + f (released ends come out zero)
    const fe = new Float64Array(12);
    for (let i = 0; i < 12; i++) { let s = e.fl[i]; for (let j = 0; j < 12; j++) s += e.kl[i * 12 + j] * dl[j]; fe[i] = s; }
    const feg = toGlobal(e.ax, fe);
    for (let i = 0; i < 12; i++) react[e.dofs[i]] += feg[i];
    out.set(e.m.id, {
      id: e.m.id, a: e.m.a, b: e.m.b, L: e.L, axes: e.ax, E: e.m.E, A: e.m.A, Iy: e.m.Iy, Iz: e.m.Iz, J: e.m.J, G: e.m.G,
      from: nodes[e.ia].at, d: dl, ends: { a: [...fe.slice(0, 6)], b: [...fe.slice(6, 12)] }, q: e.q, points: e.points,
    });
  }
  const nodeOut = new Map();
  nodes.forEach((n, i) => {
    const r = { disp: [...disp.slice(i * 6, i * 6 + 6)] };
    if ([0, 1, 2, 3, 4, 5].some((t) => held[i * 6 + t] && !restrained.some((x) => x.node === n.id && x.dof === DOF[t]))) {
      r.reaction = [0, 1, 2, 3, 4, 5].map((t) => (held[i * 6 + t] ? react[i * 6 + t] : 0));
    }
    nodeOut.set(n.id, r);
  });
  return { ok: true, dofs: neq, nodes: nodeOut, members: out, restrained };
}

/** The particular (both ends held) transverse deflection at x of a uniform q and point loads, one plane. */
function heldDeflection(x, L, EI, q, points, k) {
  let v = (q * x * x * (L - x) * (L - x)) / (24 * EI);
  for (const p of points) {
    const P = p.P[k];
    if (!P) continue;
    const a = p.x, b = L - a;
    // both ends fixed, a point force P at a: P b² x² (3aL - (3a + b) x) / (6 E I L³) left of it, mirrored right of it
    if (x <= a) v += (P * b * b * x * x * (3 * a * L - (3 * a + b) * x)) / (6 * EI * L * L * L);
    else { const s = L - x; v += (P * a * a * s * s * (3 * b * L - (3 * b + a) * s)) / (6 * EI * L * L * L); }
  }
  return v;
}

/**
 * Internal actions and the moved shape along a member, at n + 1 stations (and at its point loads, both sides).
 * x from end a; N tension +; [Vy, Vz]; T; [My, Mz] as in the header; u = [du, dv, dw] member axes; at = moved point.
 */
export function memberStations(res, id, n = 20) {
  const r = res.members.get(id);
  if (!r) return [];
  const { L, ends, q, points, d, axes, E, A, Iy, Iz } = r;
  const fa = ends.a;
  const xs = new Set();
  for (let i = 0; i <= n; i++) xs.add((i / n) * L);
  for (const p of points) { xs.add(Math.max(0, p.x - 1e-9 * L)); xs.add(Math.min(L, p.x + 1e-9 * L)); }
  const H = (xi) => [1 - 3 * xi * xi + 2 * xi ** 3, L * (xi - 2 * xi * xi + xi ** 3), 3 * xi * xi - 2 * xi ** 3, L * (-xi * xi + xi ** 3)];
  return [...xs].sort((p, q2) => p - q2).map((x) => {
    let px = 0, py = 0, pz = 0, my = 0, mz = 0, ux = 0;
    for (const p of points) {
      if (p.x > x) continue;
      px += p.P[0]; py += p.P[1]; pz += p.P[2];
      my += (x - p.x) * p.P[2]; mz += (x - p.x) * p.P[1];
    }
    const N = -(fa[0] + q[0] * x + px);
    const Vy = -(fa[1] + q[1] * x + py);
    const Vz = -(fa[2] + q[2] * x + pz);
    const T = -fa[3];
    const My = -(fa[4] + x * fa[2] + (q[2] * x * x) / 2 + my);
    const Mz = -(fa[5] - x * fa[1] - (q[1] * x * x) / 2 - mz);
    // moved shape: end displacements by Hermite, plus what the loads do between held ends
    const xi = x / L, h = H(xi);
    for (const p of points) if (p.P[0]) ux += (p.x >= x ? (p.P[0] * (L - p.x) * x) : (p.P[0] * p.x * (L - x))) / (E * A * L);
    const du = d[0] + (d[6] - d[0]) * xi + (q[0] * x * (L - x)) / (2 * E * A) + ux;
    const dv = h[0] * d[1] + h[1] * d[5] + h[2] * d[7] + h[3] * d[11] + heldDeflection(x, L, E * Iz, q[1], points, 1);
    const dw = h[0] * d[2] - h[1] * d[4] + h[2] * d[8] - h[3] * d[10] + heldDeflection(x, L, E * Iy, q[2], points, 2);
    const at = [0, 1, 2].map((k) => r.from[k] + axes[0][k] * x + axes[0][k] * du + axes[1][k] * dv + axes[2][k] * dw);
    return { x, N, Vy, Vz, T, My, Mz, u: [du, dv, dw], at };
  });
}

/** How far a member bows away from the straight line between its moved ends: {max, at} (member axes, transverse). */
export function memberSag(res, id, n = 40) {
  const st = memberStations(res, id, n);
  if (!st.length) return { max: 0, at: 0 };
  const a = st[0].u, b = st[st.length - 1].u, L = res.members.get(id).L;
  let best = { max: 0, at: 0 };
  for (const s of st) {
    const xi = s.x / L;
    const dv = s.u[1] - (a[1] + (b[1] - a[1]) * xi), dw = s.u[2] - (a[2] + (b[2] - a[2]) * xi);
    const m = Math.hypot(dv, dw);
    if (m > best.max) best = { max: m, at: s.x };
  }
  return best;
}
