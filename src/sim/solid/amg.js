// (0.116.0 m116) SIMULATION for parts: a two-level preconditioner for the block systems of a big blocky part, where the
// skyline factor is too big and SSOR alone needs thousands of conjugate-gradient steps. The nodes are gathered into
// aggregates (a node and its neighbours), each aggregate moves as a rigid body on the coarse level (three moves and
// three turns: the near null space of elasticity), and one application is a symmetric V-cycle: a forward block
// Gauss-Seidel sweep, the coarse correction (Pᵀ K P solved by its own envelope Cholesky), a backward sweep. Pure numbers.
//
//   aggregate(S, free) -> {agg: Int32Array (node -> aggregate, -1 for a node with nothing free), count}
//   twoLevel(S, free, nodes, {}) -> {apply(r, z), coarse: unknowns, aggregates, seconds}    z ≈ K⁻¹ r over the free dofs

import { blockJacobi, blockIndex, matvec } from './fea.js';

/** Plain aggregation on the block pattern: a node whose neighbours are all still loose starts an aggregate with them;
 * the nodes left join the aggregate most of their neighbours are in. Nodes with no free direction stay out (-1). */
export function aggregate(S, free) {
  const nn = S.rowPtr.length - 1;
  const agg = new Int32Array(nn).fill(-2); // -2: loose, -1: held
  for (let i = 0; i < nn; i++) if (!free[3 * i] && !free[3 * i + 1] && !free[3 * i + 2]) agg[i] = -1;
  let count = 0;
  for (let i = 0; i < nn; i++) {
    if (agg[i] !== -2) continue;
    let loose = true;
    for (let k = S.rowPtr[i]; k < S.rowPtr[i + 1] && loose; k++) { const j = S.cols[k]; if (agg[j] >= 0) loose = false; }
    if (!loose) continue;
    for (let k = S.rowPtr[i]; k < S.rowPtr[i + 1]; k++) { const j = S.cols[k]; if (agg[j] === -2) agg[j] = count; }
    count++;
  }
  // the rest: the aggregate most of a node's neighbours are in (a node with none near gets one of its own)
  for (let i = 0; i < nn; i++) {
    if (agg[i] !== -2) continue;
    const votes = new Map();
    for (let k = S.rowPtr[i]; k < S.rowPtr[i + 1]; k++) { const a = agg[S.cols[k]]; if (a >= 0) votes.set(a, (votes.get(a) || 0) + 1); }
    let best = -1, bv = 0;
    for (const [a, v] of votes) if (v > bv) { bv = v; best = a; }
    agg[i] = best >= 0 ? best : count++;
  }
  return { agg, count };
}

/** Reverse Cuthill-McKee order of a graph given as adjacency sets. */
function rcmOrder(adj) {
  const n = adj.length, seen = new Uint8Array(n), order = [];
  const deg = adj.map((s) => s.size);
  const byDeg = [...Array(n).keys()].sort((a, b) => deg[a] - deg[b]);
  for (const s0 of byDeg) {
    if (seen[s0]) continue;
    const q = [s0]; seen[s0] = 1;
    for (let h = 0; h < q.length; h++) {
      const nb = [...adj[q[h]]].filter((u) => !seen[u]).sort((a, b) => deg[a] - deg[b]);
      for (const u of nb) { seen[u] = 1; q.push(u); }
    }
    order.push(...q);
  }
  return order.reverse();
}

/**
 * An envelope (skyline) Cholesky of a symmetric positive semi-definite matrix given by rows of (col, value) with
 * col <= row, in an order that keeps the envelope narrow. A pivot that comes out (near) zero - a rigid-body move the
 * supports already hold - is dropped: its unknown is solved as 0. -> solve(b) in place.
 */
function envelopeCholesky(n, rows) {
  const first = new Int32Array(n);
  for (let i = 0; i < n; i++) { let f = i; for (const [c] of rows[i]) if (c < f) f = c; first[i] = f; }
  const start = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + (i - first[i] + 1);
  const L = new Float64Array(start[n]);
  const at = (i, j) => start[i] + (j - first[i]);
  for (let i = 0; i < n; i++) for (const [c, v] of rows[i]) L[at(i, c)] += v;
  let big = 0;
  for (let i = 0; i < n; i++) big = Math.max(big, Math.abs(L[at(i, i)]));
  const dropped = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const fi = first[i], si = start[i];
    for (let j = fi; j <= i; j++) {
      const fj = first[j], sj = start[j];
      const k0 = Math.max(fi, fj);
      let s = L[si + (j - fi)];
      for (let k = k0; k < j; k++) s -= L[si + (k - fi)] * L[sj + (k - fj)];
      if (j < i) { const d = L[sj + (j - fj)]; L[si + (j - fi)] = d ? s / d : 0; }
      else if (s > 1e-12 * big) L[si + (i - fi)] = Math.sqrt(s);
      else { dropped[i] = 1; L[si + (i - fi)] = 0; for (let k = fi; k < i; k++) L[si + (k - fi)] = 0; }
    }
  }
  return {
    dropped: dropped.reduce((a, b) => a + b, 0),
    solve(b) {
      // L y = b, then Lᵀ x = y (a dropped unknown is 0)
      for (let i = 0; i < n; i++) {
        if (dropped[i]) { b[i] = 0; continue; }
        const fi = first[i], si = start[i];
        let s = b[i];
        for (let k = fi; k < i; k++) s -= L[si + (k - fi)] * b[k];
        b[i] = s / L[si + (i - fi)];
      }
      for (let i = n - 1; i >= 0; i--) {
        if (dropped[i]) { b[i] = 0; continue; }
        const fi = first[i], si = start[i];
        b[i] /= L[si + (i - fi)];
        const x = b[i];
        for (let k = fi; k < i; k++) b[k] -= L[si + (k - fi)] * x;
      }
      return b;
    },
  };
}

/**
 * The two-level preconditioner. nodes: the mesh's node positions (3 per node), for the aggregates' turns.
 * -> {apply(r, z): z ≈ K⁻¹ r (free dofs), coarse (unknowns), aggregates, dropped, seconds}.
 */
export function twoLevel(S, free, nodes) {
  const t0 = Date.now();
  const nn = S.rowPtr.length - 1, n = 3 * nn;
  const { agg, count } = aggregate(S, free);
  // each aggregate's middle and size (the turns are scaled by it so the coarse matrix stays balanced)
  const mid = new Float64Array(3 * count), cnt = new Float64Array(count);
  for (let i = 0; i < nn; i++) { const a = agg[i]; if (a < 0) continue; cnt[a]++; for (let c = 0; c < 3; c++) mid[3 * a + c] += nodes[3 * i + c]; }
  for (let a = 0; a < count; a++) for (let c = 0; c < 3; c++) mid[3 * a + c] /= cnt[a] || 1;
  const rad = new Float64Array(count);
  for (let i = 0; i < nn; i++) { const a = agg[i]; if (a < 0) continue; rad[a] = Math.max(rad[a], Math.hypot(nodes[3 * i] - mid[3 * a], nodes[3 * i + 1] - mid[3 * a + 1], nodes[3 * i + 2] - mid[3 * a + 2])); }
  // R_i (3 x 6, row-major): u_i = t + θ x d (d = the node from its aggregate's middle, over the aggregate's size)
  const R = new Float64Array(nn * 18);
  for (let i = 0; i < nn; i++) {
    const a = agg[i];
    if (a < 0) continue;
    const h = rad[a] || 1;
    const dx = (nodes[3 * i] - mid[3 * a]) / h, dy = (nodes[3 * i + 1] - mid[3 * a + 1]) / h, dz = (nodes[3 * i + 2] - mid[3 * a + 2]) / h;
    const o = 18 * i;
    // [ I | -[d]x ]; rows of a held direction are 0
    const rows = [[1, 0, 0, 0, dz, -dy], [0, 1, 0, -dz, 0, dx], [0, 0, 1, dy, -dx, 0]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) R[o + 6 * r + c] = free[3 * i + r] ? rows[r][c] : 0;
  }
  // the coarse matrix Pᵀ K P, 6 x 6 blocks between aggregates that share a tet
  const blocks = new Map(); // a * count + b (a >= b) -> Float64Array(36)
  const KR = new Float64Array(18);
  for (let i = 0; i < nn; i++) {
    const a = agg[i];
    if (a < 0) continue;
    const Ri = 18 * i;
    for (let k = S.rowPtr[i]; k < S.rowPtr[i + 1]; k++) {
      const j = S.cols[k], b = agg[j];
      if (b < 0 || b > a) continue;
      const Rj = 18 * j, o = 9 * k;
      // KR = K_ij R_j (3 x 6)
      for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) KR[6 * r + c] = S.vals[o + 3 * r] * R[Rj + c] + S.vals[o + 3 * r + 1] * R[Rj + 6 + c] + S.vals[o + 3 * r + 2] * R[Rj + 12 + c];
      const key = a * count + b;
      let B = blocks.get(key);
      if (!B) { B = new Float64Array(36); blocks.set(key, B); }
      // B += R_iᵀ KR
      for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) B[6 * r + c] += R[Ri + r] * KR[c] + R[Ri + 6 + r] * KR[6 + c] + R[Ri + 12 + r] * KR[12 + c];
    }
  }
  // the coarse unknowns in RCM order of the aggregates, then its lower triangle by rows
  const adj = Array.from({ length: count }, () => new Set());
  for (const key of blocks.keys()) { const a = Math.floor(key / count), b = key % count; if (a !== b) { adj[a].add(b); adj[b].add(a); } }
  const order = rcmOrder(adj), pos = new Int32Array(count);
  order.forEach((a, k) => { pos[a] = k; });
  const nc = 6 * count;
  const rows = Array.from({ length: nc }, () => []);
  for (const [key, B] of blocks) {
    const a = Math.floor(key / count), b = key % count;
    const pa = pos[a], pb = pos[b];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
      const v = B[6 * r + c];
      if (!v) continue;
      // block (a, b) holds K_ab: row 6pa + r, column 6pb + c; keep the lower triangle (its mirror is the same number)
      const I = 6 * pa + r, J = 6 * pb + c;
      if (a === b) { if (J <= I) rows[I].push([J, v]); }
      else if (J < I) rows[I].push([J, v]); else rows[J].push([I, v]);
    }
  }
  const chol = envelopeCholesky(nc, rows);
  // the V-cycle
  const M = blockJacobi(S, free);
  const diag = new Uint32Array(nn);
  for (let i = 0; i < nn; i++) diag[i] = blockIndex(S, i, i);
  const V = S.vals, C = S.cols, RP = S.rowPtr;
  /** One block Gauss-Seidel sweep on K x = b, x updated in place (forward or backward). */
  const sweep = (b, x, forward) => {
    for (let s = 0; s < nn; s++) {
      const i = forward ? s : nn - 1 - s;
      let p = b[3 * i], q = b[3 * i + 1], w = b[3 * i + 2];
      for (let k = RP[i]; k < RP[i + 1]; k++) {
        if (k === diag[i]) continue;
        const j = C[k], o = 9 * k, x0 = x[3 * j], x1 = x[3 * j + 1], x2 = x[3 * j + 2];
        p -= V[o] * x0 + V[o + 1] * x1 + V[o + 2] * x2;
        q -= V[o + 3] * x0 + V[o + 4] * x1 + V[o + 5] * x2;
        w -= V[o + 6] * x0 + V[o + 7] * x1 + V[o + 8] * x2;
      }
      const o = 9 * i;
      x[3 * i] = (M[o] * p + M[o + 1] * q + M[o + 2] * w) * free[3 * i];
      x[3 * i + 1] = (M[o + 3] * p + M[o + 4] * q + M[o + 5] * w) * free[3 * i + 1];
      x[3 * i + 2] = (M[o + 6] * p + M[o + 7] * q + M[o + 8] * w) * free[3 * i + 2];
    }
  };
  const res = new Float64Array(n), Kz = new Float64Array(n), rc = new Float64Array(nc);
  const coarse = (z) => {
    // res = r - K z; rc = Pᵀ res; z += P K_c⁻¹ rc
    matvec(S, z, Kz, free);
    for (let i = 0; i < n; i++) res[i] = rIn[i] - Kz[i];
    rc.fill(0);
    for (let i = 0; i < nn; i++) {
      const a = agg[i];
      if (a < 0) continue;
      const o = 18 * i, p = 6 * pos[a], r0 = res[3 * i], r1 = res[3 * i + 1], r2 = res[3 * i + 2];
      for (let c = 0; c < 6; c++) rc[p + c] += R[o + c] * r0 + R[o + 6 + c] * r1 + R[o + 12 + c] * r2;
    }
    chol.solve(rc);
    for (let i = 0; i < nn; i++) {
      const a = agg[i];
      if (a < 0) continue;
      const o = 18 * i, p = 6 * pos[a];
      for (let r = 0; r < 3; r++) {
        let s = 0;
        for (let c = 0; c < 6; c++) s += R[o + 6 * r + c] * rc[p + c];
        z[3 * i + r] += s * free[3 * i + r];
      }
    }
  };
  let rIn = null;
  const apply = (r, z) => {
    rIn = r;
    z.fill(0);
    sweep(r, z, true);
    coarse(z);
    sweep(r, z, false);
  };
  return { apply, coarse: nc, aggregates: count, dropped: chol.dropped, seconds: (Date.now() - t0) / 1000 };
}
