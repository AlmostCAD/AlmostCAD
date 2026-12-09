// A vertical offset drawn on a round duct (pure): two short arcs across the duct, bulging toward each other like ")(",
// a little way apart along it. The duct steps up or down there to clear something; the plan does not give the rise.
//   vertOffsetsOf(stretches, { segs, index, paths, ductPen })
//     -> [{ s, s2 (the stretches either side), at: [x, y] (the middle, points), d (width, points), dir: null, how }]
// vertDir(v, labels, ptPerFt): the direction, from an UP / DN (DOWN) note next to it when there is one; else null.

const UPW = /(^|[^\w-])UP\b(?!-)/i;
const DNW = /(^|[^\w-])(DN|DOWN)\b(?!-)/i;

/** Chains of short pieces joined end to end (to within tol): arrays of the pieces' (u, v) points. */
function chainsOf(pieces, tol) {
  const used = new Set();
  const out = [];
  for (let i = 0; i < pieces.length; i++) {
    if (used.has(i)) continue;
    const pts = [...pieces[i]];
    used.add(i);
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < pieces.length; j++) {
        if (used.has(j)) continue;
        const [a, b] = pieces[j];
        const hit = (p) => pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= tol);
        if (hit(a) || hit(b)) { pts.push(a, b); used.add(j); grew = true; }
      }
    }
    out.push(pts);
  }
  return out;
}

/** The arcs across a stretch, in its frame (u along it from its a end; bow + toward b): [{ u, bow }]. */
function arcsAt(st, w, { segs, index, paths, ductPen }) {
  const half = st.dPt / 2;
  // (the whole stretch: its walls often run on through the symbol, so the arcs lie inside it as well as at its ends)
  const P = st.a, out = st.dir;
  const nrm = [-out[1], out[0]];
  const toUV = (x, y) => [(x - P[0]) * out[0] + (y - P[1]) * out[1], (x - P[0]) * nrm[0] + (y - P[1]) * nrm[1]];
  const len = Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1]);
  const pieces = [];
  for (const i of index.query(Math.min(st.a[0], st.b[0]) - st.dPt - 2, Math.min(st.a[1], st.b[1]) - st.dPt - 2, Math.max(st.a[0], st.b[0]) + st.dPt + 2, Math.max(st.a[1], st.b[1]) + st.dPt + 2)) {
    const g = segs[i];
    const pw = paths ? paths[g.p]?.w ?? 1 : 1;
    if (pw < 0.5 * ductPen) continue;
    const a = toUV(g.x1, g.y1), b = toUV(g.x2, g.y2);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.2 || L > 0.6 * st.dPt) continue;
    // (across the duct, give or take an arc's slant; and inside the duct's band)
    if (Math.abs(b[0] - a[0]) > 1.2 * Math.abs(b[1] - a[1])) continue;
    if (Math.max(Math.abs(a[1]), Math.abs(b[1])) > half + 1.5) continue;
    const mu = (a[0] + b[0]) / 2;
    if (mu < -0.8 * st.dPt || mu > len + 0.8 * st.dPt) continue;
    pieces.push([a, b]);
  }
  const arcs = [];
  if (pieces.length < 4) return { arcs, P, out, pieces: pieces.length };
  for (const ch of chainsOf(pieces, 0.35)) {
    const vs = ch.map((q) => q[1]);
    const vmin = Math.min(...vs), vmax = Math.max(...vs);
    // wall to wall, and bowed (a straight bar across is a cap or a joint)
    if (vmax - vmin < 0.7 * st.dPt || vmax - vmin > st.dPt + 3) continue;
    const mid = ch.filter((q) => Math.abs(q[1] - (vmin + vmax) / 2) < 0.15 * st.dPt);
    const ends = ch.filter((q) => q[1] < vmin + 0.12 * st.dPt || q[1] > vmax - 0.12 * st.dPt);
    if (!mid.length || !ends.length) continue;
    const um = mid.reduce((t, q) => t + q[0], 0) / mid.length, ue = ends.reduce((t, q) => t + q[0], 0) / ends.length;
    const bow = um - ue;
    if (Math.abs(bow) < 0.06 * st.dPt) continue;
    arcs.push({ u: (um + ue) / 2, bow });
  }
  return { arcs, P, out, pieces: pieces.length };
}

export function vertOffsetsOf(stretches, { segs = [], index = null, paths = null, ductPen = 1.2 } = {}) {
  if (!index) return [];
  // every arc found at an end of a round stretch, placed on the page (the two arcs of one symbol may sit on the
  // two stretches' ends either side of the gap in the walls)
  const all = [];
  stretches.forEach((st, si) => {
    if (st.vav || st.dropped || !(st.dPt > 4)) return;
    // round duct only: a label with the diameter sign, or a size read round
    if (!(st.size?.shape === 'round' || /Ø|ROUND/i.test(st.label || ''))) return;
    const { arcs, P, out } = arcsAt(st, 'a', { segs, index, paths, ductPen });
    for (const A of arcs) all.push({ s: si, d: st.dPt, pos: [P[0] + out[0] * A.u, P[1] + out[1] * A.u], bow: [out[0] * Math.sign(A.bow), out[1] * Math.sign(A.bow)], dir: st.dir });
  });
  const found = [];
  const used = new Set();
  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < all.length; j++) {
      if (i === j || used.has(i) || used.has(j)) continue;
      const X = all[i], Y = all[j];
      const g = [Y.pos[0] - X.pos[0], Y.pos[1] - X.pos[1]];
      const gap = Math.hypot(g[0], g[1]);
      const d = Math.max(X.d, Y.d);
      if (gap < 0.1 * d || gap > 1.2 * d) continue;
      // along the duct, not slantwise
      if (Math.abs(g[0] * X.dir[0] + g[1] * X.dir[1]) < 0.9 * gap) continue;
      // ")(" : each bows toward the other
      if (X.bow[0] * g[0] + X.bow[1] * g[1] <= 0 || Y.bow[0] * g[0] + Y.bow[1] * g[1] >= 0) continue;
      used.add(i); used.add(j);
      const at = [(X.pos[0] + Y.pos[0]) / 2, (X.pos[1] + Y.pos[1]) / 2];
      if (found.some((f) => Math.hypot(f.at[0] - at[0], f.at[1] - at[1]) < d)) continue;
      found.push({ s: X.s, s2: Y.s, at, d, dir: null, how: 'symbol' });
    }
  }
  return found;
}

/** Which way an UP / DN (DOWN) note beside the symbol says it goes: 'up' | 'down' | null (not said, or both said). */
export function vertDir(v, labels, ptPerFt = 9) {
  let dir = null, best = Infinity;
  const reach = Math.max(2.5 * (v.d || 12), 2 * ptPerFt);
  for (const q of labels || []) {
    if (!q.at || !q.text) continue;
    const d = Math.hypot(q.at[0] - v.at[0], q.at[1] - v.at[1]);
    if (d > reach || d >= best) continue;
    const up = UPW.test(q.text), dn = DNW.test(q.text);
    if (up === dn) continue;
    best = d; dir = up ? 'up' : 'down';
  }
  return dir;
}

/**
 * The offsets on the design's runs: each ")(" goes on the round run it lies on as `vert: [{ at (feet), dir, rise_in: null }]`.
 * The drawing never gives the rise: the run is left on review saying so, and TAKEOFF builds the offset at a placeholder
 * rise it names (vertoff.js) for the estimator to set. -> the flags for the plan.
 */
export function attachVertOffsets(runs, list, { toFt, labels = [], ptPerFt = 9 } = {}) {
  const flags = [];
  for (const v of list || []) {
    const at = toFt(v.at);
    let best = null, bd = Infinity;
    for (const r of runs) {
      if (!r.pts || r.pts.length < 2 || !r.sizes?.some((z) => Array.isArray(z) && z.length === 1)) continue;
      for (let k = 0; k + 1 < r.pts.length; k++) {
        const a = r.pts[k], b = r.pts[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / L2));
        const d = Math.hypot(a[0] + t * dx - at[0], a[1] + t * dy - at[1]);
        if (d < bd) { bd = d; best = r; }
      }
    }
    if (!best || bd > 1.5) continue;
    const dir = vertDir(v, labels, ptPerFt);
    (best.vert ||= []).push({ at, ...(dir ? { dir } : {}), rise_in: null });
    const why = dir ? `a vertical offset ${dir === 'up' ? 'up' : 'down'}` : 'a vertical offset (the drawing does not say up or down)';
    best.confidence = 'review';
    best.note = [best.note, `${why}: the drawing does not give the rise - to check`].filter(Boolean).join('; ');
    flags.push(`${best.id} has ${why} drawn on it; the drawing does not give the rise - to check`);
  }
  return flags;
}
