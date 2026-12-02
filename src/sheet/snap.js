// TAKEOFF: drawing duct over the sheet (pure, Node-tested; round 7). Where the reading missed a duct, it is drawn by
// hand over the sheet: the pointer on a duct the sheet draws - between two parallel lines of it - snaps to the middle
// between them, and the duct's drawn width is known (what on-screen takeoff programs call snapping to the content).
//
//   snapIndex(lines, { cell })         lines: [[x1, y1, x2, y2, dashed or a leader?]] plan inches -> an index of them
//   snapDuct(index, q, { minW, maxW }) -> { p, dir, w, edges: [[a, b], [a, b]] } | null: the drawn duct the plan point q
//                                         lies in - the nearest pair of parallel solid lines either side of it, q
//                                         along both - its middle line's point beside q, its way, its width
//   cornerOf(a, b)                     two middle lines ({ p, dir }) -> where they meet, or null (about parallel)

/** The colour the sheet's duct lines show in while a tool snaps to them (TAKEOFF's Duct tool; BUILDING's wall tool): the family's orange. (0.108.0: it was green, which now reads as a plumb line.) */
export const SNAP_COLOR = 0xf08a24;

const PAR = Math.sin((2 * Math.PI) / 180); // lines this near parallel (2 degrees) are a duct's two sides

/** An index of the sheet's lines (plan inches): a grid of cells, each with the lines crossing it. */
export function snapIndex(lines, { cell = 48 } = {}) {
  const grid = new Map();
  const keep = [];
  for (const l of lines) {
    const [x1, y1, x2, y2] = l;
    const L = Math.hypot(x2 - x1, y2 - y1);
    // (a dash, a letter's stroke: too short to be a duct's side; a label's leader - marked 2 - no duct's side either)
    if (!(L >= 3) || l[4]) continue;
    const i = keep.length;
    keep.push({ a: [x1, y1], b: [x2, y2], u: [(x2 - x1) / L, (y2 - y1) / L], L });
    const n = Math.max(1, Math.ceil(L / (cell / 2)));
    const seen = new Set();
    for (let k = 0; k <= n; k++) {
      const x = x1 + ((x2 - x1) * k) / n, y = y1 + ((y2 - y1) * k) / n;
      const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      (grid.get(key) || grid.set(key, []).get(key)).push(i);
    }
  }
  return { grid, lines: keep, cell };
}

/** The lines near q (within r inches): their indexes. */
function near(index, q, r) {
  const { grid, cell } = index;
  const out = new Set();
  const i0 = Math.floor((q[0] - r) / cell), i1 = Math.floor((q[0] + r) / cell);
  const j0 = Math.floor((q[1] - r) / cell), j1 = Math.floor((q[1] + r) / cell);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const k of grid.get(`${i},${j}`) || []) out.add(k);
  return [...out];
}

/** The lines (the index's own records: a, b, u, L) near q within r inches (BUILDING's wall snap reads them). */
export const nearLines = (index, q, r) => (index?.lines ? near(index, q, r).map((k) => index.lines[k]) : []);

/**
 * The drawn duct the plan point q lies in: the nearest pair of parallel solid lines either side of q (q's foot on both
 * within their length), between minW and maxW apart. -> { p (q moved square onto the middle line), dir, w (inches),
 * edges } or null.
 */
export function snapDuct(index, q, { minW = 3, maxW = 120 } = {}) {
  if (!index?.lines?.length || !q) return null;
  const cand = near(index, q, maxW).map((k) => index.lines[k]);
  // each line's side of q (signed distance along its own normal) and q along it
  const side = [];
  for (const l of cand) {
    const n = [-l.u[1], l.u[0]];
    const d = (q[0] - l.a[0]) * n[0] + (q[1] - l.a[1]) * n[1];
    const t = (q[0] - l.a[0]) * l.u[0] + (q[1] - l.a[1]) * l.u[1];
    if (t < -0.5 || t > l.L + 0.5 || Math.abs(d) > maxW || Math.abs(d) < 1e-6) continue;
    side.push({ l, n, d });
  }
  // (round 8) two lines across a wider duct - its joint and the end of a light fixture under it - each from one side of
  // it to the other, the sides running on past them: no duct's sides ("drawn 32" wide" in an 80" main). A box drawn
  // closed (its sides ending on its ends) is not that.
  const onLine = (p, l) => {
    const d = (p[0] - l.a[0]) * -l.u[1] + (p[1] - l.a[1]) * l.u[0], t = (p[0] - l.a[0]) * l.u[0] + (p[1] - l.a[1]) * l.u[1];
    return Math.abs(d) <= 1.5 && t >= -1.5 && t <= l.L + 1.5;
  };
  const allNear = near(index, q, 2 * maxW).map((k) => index.lines[k]);
  const tAlong = (p, l) => (p[0] - l.a[0]) * l.u[0] + (p[1] - l.a[1]) * l.u[1];
  const runsPast = (l, p1, p2) => { const t1 = tAlong(p1, l), t2 = tAlong(p2, l); return Math.min(t1, t2) > 3 || Math.max(t1, t2) < l.L - 3; };
  const across = (A, B) => {
    const perp = allNear.filter((l) => Math.abs(l.u[0] * A.l.u[0] + l.u[1] * A.l.u[1]) < Math.sin((10 * Math.PI) / 180));
    const ends = [A.l.a, A.l.b];
    const sides = ends.map((e) => perp.find((l) => onLine(e, l) && [B.l.a, B.l.b].some((f) => onLine(f, l))) || null);
    if (!sides[0] || !sides[1] || sides[0] === sides[1]) return false;
    const touch = (l) => [B.l.a, B.l.b].find((f) => onLine(f, l));
    return sides.every((l, k) => runsPast(l, ends[k], touch(l)));
  };
  let best = null;
  for (let i = 0; i < side.length; i++) {
    for (let j = i + 1; j < side.length; j++) {
      const A = side[i], B = side[j];
      const cross = A.l.u[0] * B.l.u[1] - A.l.u[1] * B.l.u[0];
      if (Math.abs(cross) > PAR) continue;
      // either side of q: A's distance and B's, measured along A's normal, of opposite signs
      const same = A.l.u[0] * B.l.u[0] + A.l.u[1] * B.l.u[1] > 0 ? 1 : -1;
      const dB = B.d * same;
      if (Math.sign(A.d) === Math.sign(dB)) continue;
      const w = Math.abs(A.d) + Math.abs(dB);
      if (w < minW || w > maxW) continue;
      // (a duct's sides run on: each at least half its width long, and 6" - a letter's stroke or a tick beside a
      // duct is no side of one)
      if (Math.min(A.l.L, B.l.L) < Math.max(6, w / 2)) continue;
      if (across(A, B)) continue;
      // the narrowest pair round q is the duct (a wall's two faces, a room's, lie farther out)
      if (!best || w < best.w - 1e-6) best = { A, B, dB, w };
    }
  }
  if (!best) return null;
  const { A, dB, w } = best;
  // the middle line: half way between, along A
  const off = (A.d + dB) / 2;   // how far q is off the middle line, along A's normal
  const p = [q[0] - A.n[0] * off, q[1] - A.n[1] * off];
  return { p, dir: A.l.u.slice(), w: Math.round(w * 100) / 100, edges: [[A.l.a, A.l.b], [best.B.l.a, best.B.l.b]] };
}

/** Where two middle lines meet ({ p, dir } each): null when about parallel. */
export function cornerOf(a, b) {
  const den = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
  if (Math.abs(den) < Math.sin((5 * Math.PI) / 180)) return null;
  const t = ((b.p[0] - a.p[0]) * b.dir[1] - (b.p[1] - a.p[1]) * b.dir[0]) / den;
  return [a.p[0] + a.dir[0] * t, a.p[1] + a.dir[1] * t];
}
