// (0.118.0 c118y) Where a view's callout marks stand on the paper, pure (paper inches, y down): a section's cutting line
// kept a short way past its view with its letters inside the border (cutLine), and a detail circle's letter outside
// the circle, clear of the lines it is drawn over (detailLetterAt). Used by model.js buildSheet.

/** How far a cutting line runs past the view it cuts (paper inches). */
export const CUT_PAST = 0.25;
/** A section's letter: its middle this far out from the line's end, along the way it looks (render.js SEC_LABEL_L). */
const LETTER_OUT = 0.62;
/** Half a mark letter's box (0.22 in bold capital), with a little room. */
const LH = [0.1, 0.13];

const fin = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const okBox = (b) => Array.isArray(b) && b.length === 4 && fin(...b) && b[2] >= b[0] && b[3] >= b[1];

/** Does segment p -> q pass through box b (grown by pad)? */
export function segInBox(p, q, b, pad = 0) {
  let t0 = 0, t1 = 1;
  const d = [q[0] - p[0], q[1] - p[1]];
  for (const [k, lo, hi] of [[0, b[0] - pad, b[2] + pad], [1, b[1] - pad, b[3] + pad]]) {
    if (Math.abs(d[k]) < 1e-12) { if (p[k] < lo || p[k] > hi) return false; continue; }
    let u = (lo - p[k]) / d[k], v = (hi - p[k]) / d[k];
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 > t1) return false;
  }
  return true;
}

/** The part [t0, t1] of a -> b inside box b (null when it misses it). */
function clipT(a, b, box) {
  let t0 = 0, t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  for (const [k, lo, hi] of [[0, box[0], box[2]], [1, box[1], box[3]]]) {
    if (Math.abs(d[k]) < 1e-12) { if (a[k] < lo || a[k] > hi) return null; continue; }
    let u = (lo - a[k]) / d[k], v = (hi - a[k]) / d[k];
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/**
 * A section's cutting line a -> b (paper) as drawn: no further past its view's box `box` than CUT_PAST (a line drawn
 * shorter stays as drawn), and each end pulled in along the line until its letter (LETTER_OUT out along `dir`, the way
 * it looks) stands inside `inside` [x0, y0, x1, y1] (the sheet's border, less a margin), as far as the view allows.
 * -> { a, b }.
 */
export function cutLine(a, b, dir, box, inside) {
  let A = [...a], B = [...b];
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  if (!(L > 1e-9)) return { a: A, b: B };
  if (okBox(box)) {
    const g = [box[0] - CUT_PAST, box[1] - CUT_PAST, box[2] + CUT_PAST, box[3] + CUT_PAST];
    const t = clipT(A, B, g);
    if (t && t[1] - t[0] > 1e-6) { const a0 = A; A = [a0[0] + (B[0] - a0[0]) * t[0], a0[1] + (B[1] - a0[1]) * t[0]]; B = [a0[0] + (B[0] - a0[0]) * t[1], a0[1] + (B[1] - a0[1]) * t[1]]; }
  }
  const dl = Math.hypot(dir?.[0] || 0, dir?.[1] || 0);
  if (!okBox(inside) || !(dl > 1e-9)) return { a: A, b: B };
  const d = [dir[0] / dl, dir[1] / dl];
  const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const e = [(B[0] - A[0]) / len, (B[1] - A[1]) / len];
  const inOk = (p) => { const c = [p[0] + d[0] * LETTER_OUT, p[1] + d[1] * LETTER_OUT]; return c[0] - LH[0] >= inside[0] && c[0] + LH[0] <= inside[2] && c[1] - LH[1] >= inside[1] && c[1] + LH[1] <= inside[3]; };
  // each end slides in toward the other, never past a third of the line (the view keeps its cut across it)
  const room = len / 3;
  for (const [end, k] of [['a', 1], ['b', -1]]) {
    const P = end === 'a' ? A : B;
    if (inOk(P)) continue;
    for (let s = 0.02; s <= room + 1e-9; s += 0.02) {
      const Q = [P[0] + e[0] * k * s, P[1] + e[1] * k * s];
      if (inOk(Q)) { if (end === 'a') A = Q; else B = Q; break; }
    }
  }
  return { a: A, b: B };
}

/**
 * Where a detail circle's letter goes (its middle): outside the circle (cx, cy, r), the first of the places round it -
 * upper right first, then above, right, upper left, lower right, left, below, lower left, a little further out after
 * that - whose box no line of `polys` (flat [x0, y0, x1, y1, ...] polylines on the paper) crosses, nor any of `boxes`,
 * nor inside a polygon of `fills` (a cut face's hatching), inside `inside`. None clear: the upper right. -> [x, y]
 */
export function detailLetterAt(cx, cy, r, polys = [], boxes = [], inside = null, fills = []) {
  const inPoly = (pl, x, y) => { let c = false; for (let i = 0, j = pl.length - 2; i + 1 < pl.length; j = i, i += 2) { const yi = pl[i + 1], yj = pl[j + 1]; if ((yi > y) !== (yj > y) && x < ((pl[j] - pl[i]) * (y - yi)) / (yj - yi) + pl[i]) c = !c; } return c; };
  const angs = [-45, -90, 0, -135, 45, 180, 90, 135].map((x) => (x * Math.PI) / 180);
  const segs = [];
  for (const pl of polys) {
    if (!Array.isArray(pl) || pl.length < 4) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < pl.length; i += 2) { x0 = Math.min(x0, pl[i]); x1 = Math.max(x1, pl[i]); y0 = Math.min(y0, pl[i + 1]); y1 = Math.max(y1, pl[i + 1]); }
    segs.push({ pl, bb: [x0, y0, x1, y1] });
  }
  const clear = (c) => {
    const b = [c[0] - LH[0], c[1] - LH[1], c[0] + LH[0], c[1] + LH[1]];
    if (okBox(inside) && (b[0] < inside[0] || b[1] < inside[1] || b[2] > inside[2] || b[3] > inside[3])) return false;
    if (boxes.some((o) => okBox(o) && !(b[2] < o[0] || o[2] < b[0] || b[3] < o[1] || o[3] < b[1]))) return false;
    // not on a cut face's hatching
    if (fills.some((pl) => Array.isArray(pl) && pl.length >= 6 && [[c[0], c[1]], [b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].some(([x, y]) => inPoly(pl, x, y)))) return false;
    for (const { pl, bb } of segs) {
      if (b[2] + 0.03 < bb[0] || bb[2] < b[0] - 0.03 || b[3] + 0.03 < bb[1] || bb[3] < b[1] - 0.03) continue;
      for (let i = 0; i + 3 < pl.length; i += 2) if (segInBox([pl[i], pl[i + 1]], [pl[i + 2], pl[i + 3]], b, 0.03)) return false;
    }
    return true;
  };
  for (const out of [0.2, 0.4, 0.65]) {
    for (const a of angs) {
      // the letter's box just clear of the circle that way
      const u = [Math.cos(a), Math.sin(a)];
      const k = r + out + Math.abs(u[0]) * LH[0] * 0.4 + Math.abs(u[1]) * LH[1] * 0.4;
      const c = [cx + u[0] * k, cy + u[1] * k];
      if (clear(c)) return c;
    }
  }
  return [cx + 0.7071 * r + 0.18, cy - 0.7071 * r - 0.08];
}
