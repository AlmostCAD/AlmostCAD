// Where one duct crosses another on a plan, and which is on top as it is drawn (pure, Node-tested).
//
// Two stretches of duct whose centre lines cross, each running on well past the other's footprint (a duct passing
// another, not a tee or an elbow), are a crossing. What a CAD export draws there (ground truth 11):
//   - the duct on top is drawn solid right across; the one under has its walls broken inside the top one's footprint;
//   - a duct under can instead be drawn hidden: its walls inside the other's footprint fine or dashed;
//   - both drawn solid right through each other says nothing.
// A wall is "drawn" where heavy duct-pen lines cover it along the other duct's footprint, "hidden" where fine or dashed
// lines do, "broken" where nothing does.
//
//   crossingsOf(stretches, { segs, index, lines }) -> [{ a, b, at: [x, y], over: 'a' | 'b' | null, how }]
//     a, b: stretch indexes (a < b); over: which one is on top, null when the drawing does not say; how: the words.

const DEG = Math.PI / 180;

/** The share of a wall line's stretch [u0, u1] (along `dir`, the wall at offset r across it) that `list` lines cover. */
function covered(index, segs, pick, dir, nrm, r, u0, u1, tol) {
  if (u1 - u0 < 1e-6) return 0;
  const p = (u) => [dir[0] * u + nrm[0] * r, dir[1] * u + nrm[1] * r];
  const A = p(u0), B = p(u1);
  const iv = [];
  for (const i of index.query(Math.min(A[0], B[0]) - tol, Math.min(A[1], B[1]) - tol, Math.max(A[0], B[0]) + tol, Math.max(A[1], B[1]) + tol)) {
    const g = segs[i];
    if (!pick(g)) continue;
    const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
    if (L < 0.3 || Math.abs((gx * dir[0] + gy * dir[1]) / L) < 0.995) continue;
    const ra = g.x1 * nrm[0] + g.y1 * nrm[1];
    if (Math.abs(ra - r) > tol) continue;
    const ua = g.x1 * dir[0] + g.y1 * dir[1], ub = g.x2 * dir[0] + g.y2 * dir[1];
    const lo = Math.max(u0, Math.min(ua, ub)), hi = Math.min(u1, Math.max(ua, ub));
    if (hi > lo) iv.push([lo, hi]);
  }
  iv.sort((x, y) => x[0] - y[0]);
  let tot = 0, end = -Infinity;
  for (const [lo, hi] of iv) {
    const from = Math.max(lo, end);
    if (hi > from) tot += hi - from;
    end = Math.max(end, hi);
  }
  return Math.min(1, tot / (u1 - u0));
}

export function crossingsOf(stretches, { segs = [], index = null, lines = null } = {}) {
  if (!index) return [];
  const heavy = new Set(segs);
  const out = [];
  const live = stretches.map((st, i) => [st, i]).filter(([st]) => !st.dropped && !st.vav);
  for (let x = 0; x < live.length; x++) {
    for (let y = x + 1; y < live.length; y++) {
      const [A, ia] = live[x], [B, ib] = live[y];
      const c = A.dir[0] * B.dir[1] - A.dir[1] * B.dir[0];
      const sin = Math.abs(c);
      if (sin < Math.sin(35 * DEG)) continue;
      // where the centre lines cross (rho_A = nrm_A . p and rho_B = nrm_B . p), and where along each
      const det = A.nrm[0] * B.nrm[1] - A.nrm[1] * B.nrm[0];
      if (Math.abs(det) < 1e-6) continue;
      const X = [(A.rho * B.nrm[1] - A.nrm[1] * B.rho) / det, (A.nrm[0] * B.rho - A.rho * B.nrm[0]) / det];
      const uA = A.dir[0] * X[0] + A.dir[1] * X[1], uB = B.dir[0] * X[0] + B.dir[1] * X[1];
      // each runs on past the other's footprint (its width along it, over the sine) on both sides
      const hA = B.dPt / 2 / sin, hB = A.dPt / 2 / sin; // half the footprint along A (made by B), along B (made by A)
      const m = 0.5;
      if (uA - hA < A.u0 + m || uA + hA > A.u1 - m || uB - hB < B.u0 + m || uB + hB > B.u1 - m) continue;
      // walls inside the other's footprint: each of A's walls from uA - hA to uA + hA, and B's
      const tolA = Math.max(0.6, 0.05 * A.dPt), tolB = Math.max(0.6, 0.05 * B.dPt);
      const wallsA = [A.rho - A.dPt / 2, A.rho + A.dPt / 2], wallsB = [B.rho - B.dPt / 2, B.rho + B.dPt / 2];
      const isHeavy = (g) => heavy.has(g);
      const isFine = (g) => !heavy.has(g) || !!lines?.paths?.[g.p]?.dash;
      const share = (S, ws, dir, nrm, u, h, tol, pick, idx, all) => ws.map((r) => covered(idx, all, pick, dir, nrm, r, u - h, u + h, tol));
      const lAll = lines?.segs || segs, lIdx = lines?.index || index;
      const heavyA = share(A, wallsA, A.dir, A.nrm, uA, hA, tolA, isHeavy, index, segs);
      const heavyB = share(B, wallsB, B.dir, B.nrm, uB, hB, tolB, isHeavy, index, segs);
      const fineA = share(A, wallsA, A.dir, A.nrm, uA, hA, tolA, isFine, lIdx, lAll);
      const fineB = share(B, wallsB, B.dir, B.nrm, uB, hB, tolB, isFine, lIdx, lAll);
      const avg = (v) => (v[0] + v[1]) / 2;
      const hvA = avg(heavyA), hvB = avg(heavyB), fnA = avg(fineA), fnB = avg(fineB);
      let over = null, how = 'both drawn through each other: the drawing does not say';
      if (hvA >= 0.7 && hvB < 0.3 && fnB < 0.3) { over = 'a'; how = 'its walls drawn right across, the other\'s broken under it'; }
      else if (hvB >= 0.7 && hvA < 0.3 && fnA < 0.3) { over = 'b'; how = 'its walls drawn right across, the other\'s broken under it'; }
      else if (hvA >= 0.7 && fnB >= 0.4 && hvB < 0.3) { over = 'a'; how = 'the other drawn hidden under it'; }
      else if (hvB >= 0.7 && fnA >= 0.4 && hvA < 0.3) { over = 'b'; how = 'the other drawn hidden under it'; }
      else if (hvA < 0.3 && hvB < 0.3 && fnA < 0.4 && fnB < 0.4) continue; // nothing drawn there at all: not two ducts crossing
      out.push({ a: ia, b: ib, at: X, over, how });
    }
  }
  return out;
}
