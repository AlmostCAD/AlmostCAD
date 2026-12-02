// SIMULATION for parts: a direct solver for the block systems when it is cheap — a skyline (profile) LDLᵀ over the
// nodes in reverse Cuthill-McKee order. Slender parts (a column, a long bar, a thin beam) have a narrow profile in that
// order, where the conjugate gradients need thousands of steps; a squat part has a wide one and goes to the conjugate
// gradients instead (src/sim/solid/fea.js pcg). Pure numbers.
//
//   profileOf(S, free) -> {order, eq, first, n, entries, work}      the ordering and what the factor would cost
//   factorDirect(S, free, plan, {onProgress}) -> {solve(b) -> x}     b and x over all 3 x nodes unknowns (held ones 0)

/** Reverse Cuthill-McKee order of the nodes from the block pattern (a start of least degree in each piece). */
export function rcm(S) {
  const nn = S.rowPtr.length - 1;
  const deg = new Uint32Array(nn);
  for (let i = 0; i < nn; i++) deg[i] = S.rowPtr[i + 1] - S.rowPtr[i];
  const seen = new Uint8Array(nn), order = new Uint32Array(nn);
  let k = 0;
  const byDeg = [...Array(nn).keys()].sort((a, b) => deg[a] - deg[b]);
  let pos = 0;
  while (k < nn) {
    while (pos < nn && seen[byDeg[pos]]) pos++;
    if (pos >= nn) break;
    // a far start: the last node a sweep from the least-degree node reaches (a pseudo-peripheral node)
    let start = byDeg[pos];
    for (let pass = 0; pass < 2; pass++) {
      const lvl = new Int32Array(nn).fill(-1);
      const q = [start]; lvl[start] = 0;
      for (let h = 0; h < q.length; h++) { const v = q[h]; for (let t = S.rowPtr[v]; t < S.rowPtr[v + 1]; t++) { const u = S.cols[t]; if (lvl[u] < 0 && !seen[u]) { lvl[u] = lvl[v] + 1; q.push(u); } } }
      let best = start;
      for (const v of q) if (lvl[v] > lvl[best] || (lvl[v] === lvl[best] && deg[v] < deg[best])) best = v;
      start = best;
    }
    const k0 = k;
    order[k++] = start; seen[start] = 1;
    for (let h = k0; h < k; h++) {
      const v = order[h];
      const next = [];
      for (let t = S.rowPtr[v]; t < S.rowPtr[v + 1]; t++) { const u = S.cols[t]; if (!seen[u]) { seen[u] = 1; next.push(u); } }
      next.sort((a, b) => deg[a] - deg[b]);
      for (const u of next) order[k++] = u;
    }
  }
  return order.reverse();
}

/** The equation numbers (free unknowns in node order), each column's first row, and the factor's size and work. */
export function profileOf(S, free) {
  const nn = S.rowPtr.length - 1;
  const order = rcm(S);
  const pos = new Uint32Array(nn);
  order.forEach((v, i) => { pos[v] = i; });
  const eq = new Int32Array(3 * nn).fill(-1);
  let n = 0;
  for (const v of order) for (let c = 0; c < 3; c++) if (free[3 * v + c]) eq[3 * v + c] = n++;
  // the first equation each equation is coupled to: the least of its node's neighbours' equations
  const first = new Int32Array(n);
  for (const v of order) {
    let lo = Infinity;
    for (let t = S.rowPtr[v]; t < S.rowPtr[v + 1]; t++) { const u = S.cols[t]; for (let c = 0; c < 3; c++) { const e = eq[3 * u + c]; if (e >= 0 && e < lo) lo = e; } }
    for (let c = 0; c < 3; c++) { const e = eq[3 * v + c]; if (e >= 0) first[e] = Math.min(e, lo); }
  }
  let entries = 0, work = 0;
  for (let j = 0; j < n; j++) { const h = j - first[j] + 1; entries += h; work += h * h; }
  return { order, eq, first, n, entries, work };
}

/** Factor the free part of S in the plan's order (LDLᵀ, column by column); throws {mechanism, node} on a zero pivot. */
export function factorDirect(S, free, plan, { onProgress } = {}) {
  const { eq, first, n } = plan;
  const nn = S.rowPtr.length - 1;
  const start = new Int32Array(n + 1);
  if (plan.entries > 2 ** 31 - 1) throw new Error('The direct factor is too large');
  for (let j = 0; j < n; j++) start[j + 1] = start[j] + (j - first[j] + 1);
  const a = new Float64Array(start[n]);
  // scatter the blocks (upper triangle by equation number)
  for (let i = 0; i < nn; i++) {
    for (let t = S.rowPtr[i]; t < S.rowPtr[i + 1]; t++) {
      const j = S.cols[t], o = 9 * t;
      for (let r = 0; r < 3; r++) {
        const ei = eq[3 * i + r];
        if (ei < 0) continue;
        for (let c = 0; c < 3; c++) {
          const ej = eq[3 * j + c];
          if (ej < 0 || ei > ej) continue;
          a[start[ej] + ei - first[ej]] += S.vals[o + 3 * r + c];
        }
      }
    }
  }
  const diag0 = new Float64Array(n);
  for (let j = 0; j < n; j++) diag0[j] = a[start[j] + j - first[j]];
  const step = Math.max(1, Math.floor(n / 50));
  for (let j = 0; j < n; j++) {
    const fj = first[j], sj = start[j];
    // the column's entries above the diagonal: g_ij -= sum_r l_ri g_rj (r from the later first row up to i)
    const oj = sj - fj;
    for (let i = fj + 1; i < j; i++) {
      const fi = first[i], m = fi > fj ? fi : fj, oi = start[i] - fi;
      let s0 = 0, s1 = 0, r = m;
      for (; r + 1 < i; r += 2) { s0 += a[oi + r] * a[oj + r]; s1 += a[oi + r + 1] * a[oj + r + 1]; }
      if (r < i) s0 += a[oi + r] * a[oj + r];
      a[oj + i] -= s0 + s1;
    }
    let d = a[sj + j - fj];
    for (let r = fj; r < j; r++) {
      const g = a[sj + r - fj];
      const l = g / a[start[r] + r - first[r]];
      a[sj + r - fj] = l;
      d -= g * l;
    }
    a[sj + j - fj] = d;
    if (!(d > diag0[j] * 1e-12) || !(diag0[j] > 0)) {
      const e = new Error('The part can move freely: add a support that holds it');
      e.mechanism = true;
      e.node = Math.floor(eq.indexOf(j) / 3);
      throw e;
    }
    if (onProgress && j % step === 0) onProgress(j / n);
  }
  const x = new Float64Array(n);
  return {
    kind: 'direct',
    solve(b) {
      for (let g = 0; g < 3 * nn; g++) { const e = eq[g]; if (e >= 0) x[e] = b[g]; }
      for (let j = 0; j < n; j++) { const fj = first[j], sj = start[j]; let s = x[j]; for (let r = fj; r < j; r++) s -= a[sj + r - fj] * x[r]; x[j] = s; }
      for (let j = 0; j < n; j++) x[j] /= a[start[j] + j - first[j]];
      for (let j = n - 1; j >= 0; j--) { const fj = first[j], sj = start[j], v = x[j]; for (let r = fj; r < j; r++) x[r] -= a[sj + r - fj] * v; }
      const out = new Float64Array(3 * nn);
      for (let g = 0; g < 3 * nn; g++) { const e = eq[g]; if (e >= 0) out[g] = x[e]; }
      return out;
    },
  };
}
