// Revision clouds' geometry (0.67.0; pure, no imports: render.js and dxf.js draw them): the outline round a group of
// changes on the plan, and its scallops on the paper and in the DXF. revisions.js says what is clouded.
//
//   cloudOutlines(boxes, { pad, join }) -> [{ pts: [[x, y]], tag: [x, y] }] the boxes grown by pad, those nearer than
//       join to each other under one cloud: the hull of each group and the spot its delta goes (its upper right, y up)
//   cloudArcs(pts, { arc }) -> [{ a, b, r, sweep }] a cloud's scallops on the paper (y down), each about `arc` long,
//       bulging out; cloudPath(arcs) -> an SVG path; cloudBulges(pts, { arc }) -> DXF polyline vertices [x, y, bulge]
//       (y up); deltaCorners(c, side) -> a delta's triangle

const corners = (b) => {
  const c = Math.cos(b.ang || 0), s = Math.sin(b.ang || 0);
  return [[-b.hw, -b.hh], [b.hw, -b.hh], [b.hw, b.hh], [-b.hw, b.hh]].map(([x, y]) => [b.c[0] + x * c - y * s, b.c[1] + x * s + y * c]);
};

/** The convex hull of points, counterclockwise with y up (Andrew's monotone chain). */
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** The gap between two boxes' outlines (0 when one reaches into the other). */
function boxGap(A, B) {
  const ca = corners(A), cb = corners(B);
  // separating axes: the boxes' own edges
  let gap = 0;
  for (const box of [A, B]) {
    for (const ang of [box.ang || 0, (box.ang || 0) + Math.PI / 2]) {
      const ax = [Math.cos(ang), Math.sin(ang)];
      const pa = ca.map((p) => p[0] * ax[0] + p[1] * ax[1]), pb = cb.map((p) => p[0] * ax[0] + p[1] * ax[1]);
      const g = Math.max(Math.min(...pb) - Math.max(...pa), Math.min(...pa) - Math.max(...pb));
      if (g > gap) gap = g;
    }
  }
  return gap;
}

/** Clouds round boxes (see the header). */
export function cloudOutlines(boxes = [], { pad = 6, join = 24 } = {}) {
  const grown = boxes.filter((b) => b && Array.isArray(b.c) && Number.isFinite(b.c[0]) && Number.isFinite(b.c[1])).map((b) => ({ ...b, hw: (b.hw || 0) + pad, hh: (b.hh || 0) + pad }));
  const group = grown.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < grown.length; i++) for (let j = i + 1; j < grown.length; j++) if (boxGap(grown[i], grown[j]) < join) group[find(i)] = find(j);
  const sets = new Map();
  grown.forEach((b, i) => { const k = find(i); if (!sets.has(k)) sets.set(k, []); sets.get(k).push(b); });
  const out = [];
  for (const list of sets.values()) {
    const H = hull(list.flatMap(corners));
    if (H.length < 3) continue;
    // the delta at the cloud's upper right (y up)
    const tag = H.reduce((m, p) => (p[0] + p[1] > m[0] + m[1] ? p : m), H[0]).slice();
    out.push({ pts: H.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]), tag });
  }
  return out;
}

/** Twice a polygon's signed area (y down: above 0 runs clockwise on the paper). */
const area2 = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };

/** A cloud's scallops on the paper (see the header): each edge cut into chords about `arc` long, arcs of 0.6 x chord. */
export function cloudArcs(pts = [], { arc = 0.3 } = {}) {
  if (pts.length < 2) return [];
  // clockwise on the paper (y down) the outside is on the left, the side an SVG arc swept clockwise bulges to
  const sweep = area2(pts) >= 0 ? 1 : 0;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const n = Math.max(1, Math.round(L / arc));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
      out.push({ a: p, b: q, r: (L / n) * 0.6, sweep });
    }
  }
  return out;
}

const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
/** An SVG path of a cloud's scallops. */
export const cloudPath = (arcs) => (arcs.length ? arcs.map((s, i) => `${i ? '' : `M${f4(s.a[0])} ${f4(s.a[1])}`}A${f4(s.r)} ${f4(s.r)} 0 0 ${s.sweep} ${f4(s.b[0])} ${f4(s.b[1])}`).join('') + 'Z' : '');

/**
 * A cloud as a DXF polyline (y up: the caller flips the paper's y): its vertices [x, y, bulge], each scallop an arc of
 * about 113 degrees bulging out.
 */
export function cloudBulges(pts = [], { arc = 0.3 } = {}) {
  if (pts.length < 2) return [];
  // y up: counterclockwise the outside is on the right, where a positive bulge goes
  const sign = area2(pts) >= 0 ? 1 : -1;
  const bulge = Math.tan((2 * Math.asin(0.5 / 0.6)) / 4) * sign;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const n = Math.max(1, Math.round(L / arc));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, bulge]);
  }
  return out;
}

/** A delta's triangle on the paper (y down): its three corners round its middle, `side` along each edge, point up. */
export function deltaCorners(c, side = 0.32) {
  const h = (side * Math.sqrt(3)) / 2;
  return [[c[0], c[1] - (2 * h) / 3], [c[0] + side / 2, c[1] + h / 3], [c[0] - side / 2, c[1] + h / 3]];
}
