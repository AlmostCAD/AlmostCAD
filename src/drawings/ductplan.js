// The takeoff drawn in plan for a shop drawing (0.64.0, the first update of the shop drawing round): TAKEOFF's shop-real model (takeoff/geometry.js
// buildModel) as the lines a duct plan draws - each piece's walls double-line to scale, its joints and the ends of its
// fittings across it, radius elbows as arcs, square elbows with their miter, transitions and offsets, tap collars and
// spin-ins, end caps, dampers in the duct, risers and drops as their section with the up / down marks (an X for supply,
// one diagonal for the rest; dashed going down), VAV boxes with their controls box, diffusers and grilles by their faces,
// flex as a wave, units by their cabinets. A duct passing under another is drawn dashed where the one over it hides it,
// and nothing shows inside a riser's box going up (a plan cuts through it). Pure (Node-tested): no DOM, no THREE.
//
//   planItems(model) -> [{ key, kind, sys, lines: [{ cls, pts }], feet: [[[x, y], ...]], z: [lo, hi], hides, vertical,
//       mi | mp }] one per piece and part, in plan inches (x east, y north: the takeoff's own plan); mi / mp: the index
//       of the model's piece / part it is drawn from (0.69.0: picked on the sheet, ductpick.js); pts flat [x0, y0, x1, y1, ...];
//       cls: 'duct' (walls), 'thin' (joints, the ends of fittings, a miter, a controls box), 'cap' (an end cap),
//       'symbol' (a riser's marks, a damper), 'symdash' (a drop's marks, a unit on the roof), 'device' (air devices),
//       'flex'; feet: the outlines it covers (the background under them is not drawn; one standing over another hides
//       what it covers); z: its height span (its section's bottom to its top); hides: duct, boxes and units hide what is
//       under them, air devices, flex and roof units do not; vertical: a riser or a drop seen end on
//   planCurves(items, { box }) -> { duct, thin, cap, symbol, symdash, device, flex, hidden }   flat polylines; what a
//       piece standing over another hides moves to `hidden`; `box` [x0, y0, x1, y1] keeps what is inside it
//   clearOfFeet(polys, items) -> the polylines (plan inches) with what lies under the items' feet cut out (the sheet's
//       architecture under the duct); outsideFeet(items) -> (x, y) => is that point under none of them
//   clipPolys(polys, box) -> the polylines cut to box [x0, y0, x1, y1]
//   planExtent(items) -> [x0, y0, x1, y1] | null
//
// (0.92.0) A section through the takeoff (ductsection.js) is drawn by the same code: the model turned so the section's
// view looks down its z (toward the viewer: 0 at the cut, minus behind it), and planItems(model, { slab: [lo, hi] })
// drawing only what lies in the slab - each duct cut where it crosses lo (the far side) or hi (the cut), a duct cut
// end on marked as a riser is (an X for supply, one diagonal for the rest; solid where the section cuts it, dashed
// behind it), what stands outside the slab left out.
import { arcPoints, v3, END_LOOK, levelWidthDir } from '../takeoff/geometry.js';
import { accessoryKind } from '../duct/jdfittings.js';

/** Inches one piece's top must stand over another's to hide it (a fitting a little over its duct hides nothing). */
export const TOL_TOP = 1;
/** A point this close to an outline (inches) is on it, not under it (a neighbour's wall is not hidden by its joint). */
const EDGE = 0.05;
const ARC_STEP = Math.PI / 36;
const LINE_KINDS = ['duct', 'thin', 'cap', 'symbol', 'symdash', 'device', 'flex', 'liner'];
/** (0.92.0) A section's slab [lo, hi] (z toward the viewer) while planItems draws one; null for a plan. */
let SLAB = null;
/** (0.92.0) A section's frame while planItems draws one: the world's up and east in its coordinates. */
let UPV = null, EASTV = null;
const inSlab = (z) => !SLAB || (z >= SLAB[0] - 1e-6 && z <= SLAB[1] + 1e-6);
/** The width direction of a level duct running along `axis` in the frame drawn (a section's turned one too). */
const levelW = (axis) => {
  if (!UPV) return levelWidthDir(axis);
  const w = v3.cross(UPV, axis);
  return v3.len(w) > 1e-6 ? v3.norm(w) : EASTV;
};

/**
 * (0.92.0) A sweep's runs inside the slab: S cut where its centre crosses the slab's faces (a new section there, its
 * size between its neighbours'), each run [{ ...section, clip: 'cut' | 'far' | undefined }] of two sections or more.
 */
function clipSweep(S, lo, hi) {
  const runs = [];
  let cur = [];
  const inside = (q) => q[2] >= lo - 1e-9 && q[2] <= hi + 1e-9;
  const mid = (A, B, t, clip) => ({ ...A, q: v3.lerp(A.q, B.q, t), h1: A.h1 + (B.h1 - A.h1) * t, h2: A.h2 + (B.h2 - A.h2) * t, clip });
  for (let i = 0; i < S.length; i++) {
    const s = S[i];
    if (i > 0) {
      const p = S[i - 1];
      const dz = s.q[2] - p.q[2];
      const ts = [];
      if (Math.abs(dz) > 1e-12) {
        for (const [z, clip] of [[lo, 'far'], [hi, 'cut']]) { const t = (z - p.q[2]) / dz; if (t > 1e-9 && t < 1 - 1e-9) ts.push([t, clip]); }
      }
      ts.sort((x, y) => x[0] - y[0]);
      for (const [t, clip] of ts) {
        const m = mid(p, s, t, clip);
        if (cur.length) { cur.push(m); runs.push(cur); cur = []; } else cur = [m];
      }
    }
    if (inside(s.q)) cur.push(s);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs.filter((r) => r.length >= 2);
}
const HIDEABLE = new Set(['duct', 'thin', 'cap', 'symbol', 'symdash', 'liner']);

const dep = (s) => (s?.shape === 'round' ? s.w : (s?.d || s?.w || 0));
const P2 = (v) => [v[0], v[1]];
const len2 = (a) => Math.hypot(a[0], a[1]);
const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add2 = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul2 = (a, k) => [a[0] * k, a[1] * k];
const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
const unit2 = (a) => { const l = len2(a); return l > 1e-9 ? [a[0] / l, a[1] / l] : null; };
const left2 = (a) => [-a[1], a[0]];
const flat = (pts) => { const o = []; for (const p of pts) o.push(p[0], p[1]); return o; };

function newItem(key, kind, sys) {
  return { key, kind, sys: sys || '', lines: [], feet: [], z: [Infinity, -Infinity], hides: true, vertical: false };
}
const addLine = (it, cls, pts) => { if (pts.length >= 2 && pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) it.lines.push({ cls, pts: flat(pts) }); };
const spanZ = (it, lo, hi) => { it.z[0] = Math.min(it.z[0], lo); it.z[1] = Math.max(it.z[1], hi); };

/** A section of a duct running along `along` at q: across its width (e1), its depth (e2), half of each. */
function frameSample(q, along, wdir, size, grow = 0) {
  const u = v3.norm(along);
  let e1 = wdir && Math.abs(v3.dot(wdir, u)) < 0.9 ? v3.norm(v3.sub(wdir, v3.mul(u, v3.dot(wdir, u)))) : levelW(u);
  if (v3.len(e1) < 1e-6) e1 = [1, 0, 0];
  const e2 = v3.norm(v3.cross(u, e1));
  return { q, u, e1, e2, h1: (size.w + grow) / 2, h2: (dep(size) + grow) / 2, round: size.shape === 'round' };
}

const cornersOf = (s) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => v3.add(s.q, v3.add(v3.mul(s.e1, a * s.h1), v3.mul(s.e2, b * s.h2))));

/** A section seen from above (a riser, a drop): its outline in plan - a circle when round, else its four corners. */
function sectionOutline(s) {
  if (s.round) {
    const c = P2(s.q), r = s.h1, out = [];
    for (let i = 0; i < 24; i++) { const t = (2 * Math.PI * i) / 24; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
    return out;
  }
  return cornersOf(s).map(P2);
}

/**
 * The plan of a duct swept through sections S: { left, right } its two sides (plan points, left of the way it runs; each
 * square across from its centre), or { box } when it runs straight up or down (the section of the sample `top` seen from
 * above).
 */
function sweptPlan(S, top = S.length - 1) {
  const n = S.length;
  const c2 = S.map((s) => P2(s.q));
  const tau = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    // the way the section faces, where it runs in plan (an arc's ends square to the arc), else between its neighbours
    const u = S[i].u && len2(P2(S[i].u)) >= 0.2 ? unit2(P2(S[i].u)) : null;
    const d = sub2(c2[Math.min(n - 1, i + 1)], c2[Math.max(0, i - 1)]);
    tau[i] = u && (len2(d) < 1e-9 || dot2(u, d) >= 0) ? u : len2(d) >= 0.05 ? unit2(d) : null;
  }
  if (!tau.some(Boolean)) return { box: sectionOutline(S[top]) };
  // a section where it runs up or down takes the way of the nearest one that runs in plan
  for (let i = 0; i < n; i++) {
    if (tau[i]) continue;
    for (let d = 1; d < n; d++) {
      if (i - d >= 0 && tau[i - d]) { tau[i] = tau[i - d]; break; }
      if (i + d < n && tau[i + d]) { tau[i] = tau[i + d]; break; }
    }
  }
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const ac = left2(tau[i]);
    const base = dot2(c2[i], ac);
    let lo = Infinity, hi = -Infinity;
    if (SLAB && S[i].round && S[i].u) {
      // (0.92.0) a round duct in a section: its circle's own width across the way it runs, however it is turned
      const k = S[i].h1 * Math.sqrt(Math.max(0, 1 - v3.dot([ac[0], ac[1], 0], S[i].u) ** 2));
      lo = base - k; hi = base + k;
    } else {
      for (const c of cornersOf(S[i])) { const d = dot2(P2(c), ac); if (d > hi) hi = d; if (d < lo) lo = d; }
    }
    left.push(add2(c2[i], mul2(ac, hi - base)));
    right.push(add2(c2[i], mul2(ac, lo - base)));
  }
  return { left, right };
}

/** Its height span from its sections' corners. */
function sectionsZ(it, S) {
  for (const s of S) for (const c of cornersOf(s)) spanZ(it, c[2], c[2]);
}

/**
 * A duct body through sections S on item `it`: its two sides (`sideCls`), the lines across its ends that `ends` asks for
 * (`endCls`) and its outline as a foot. Seen end on (a riser, a drop): its section, as a closed outline.
 */
function body(it, S, { ends = [true, true], endCls = 'thin', sideCls = 'duct', top } = {}) {
  // (0.92.0) a section: the runs inside its slab, each drawn as a body of its own (the end the section cuts heavy)
  if (SLAB) {
    let last = null;
    for (const R of clipSweep(S, SLAB[0], SLAB[1])) {
      const keep = [R[0].clip ? true : ends[0] && R[0] === S[0], R[R.length - 1].clip ? true : ends[1] && R[R.length - 1] === S[S.length - 1]];
      const hiZ = R.reduce((k, s, i) => (s.q[2] > R[k].q[2] ? i : k), 0);
      const cutEnds = [R[0].clip === 'cut', R[R.length - 1].clip === 'cut'];
      // a straight stretch (two sections): its silhouette, however it is turned; a curved one as the plan sweeps it
      last = R.length === 2 ? drawHull(it, R, { ends: keep, endCls, sideCls, cutEnds }) : drawBody(it, R, { ends: keep, endCls, sideCls, top: hiZ, cutEnds });
    }
    return last || { left: [], right: [], none: true };
  }
  return drawBody(it, S, { ends, endCls, sideCls, top });
}

/** (0.92.0) A section's outline as points in 3D: its four corners, or a round one's circle. */
function sectionRing(s) {
  if (!s.round) return cornersOf(s);
  const out = [];
  for (let i = 0; i < 24; i++) { const t = (2 * Math.PI * i) / 24; out.push(v3.add(s.q, v3.add(v3.mul(s.e1, s.h1 * Math.cos(t)), v3.mul(s.e2, s.h1 * Math.sin(t))))); }
  return out;
}
/** The convex hull of tagged plan points [{ p, s }], counter-clockwise, each keeping its tag. */
function hullTagged(list) {
  const P = list.slice().sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a.p[0] - o.p[0]) * (b.p[1] - o.p[1]) - (a.p[1] - o.p[1]) * (b.p[0] - o.p[0]);
  const lower = [], upper = [];
  for (const q of P) { while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], q) <= 1e-9) lower.pop(); lower.push(q); }
  for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], q) <= 1e-9) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
/** Within this of end on (sine of the angle between a duct and the way a section looks), a duct shows its section. */
const END_ON = 0.5;
/**
 * (0.92.0) A straight stretch R (two sections) in a section: its silhouette - the hull of its two ends' sections -
 * its long sides `sideCls`, its ends `endCls` (an end the cut makes as a wall); within 30 degrees of end on the
 * silhouette is all heavy and its near section is returned as `box` (where the marks go).
 */
function drawHull(it, R, { ends = [true, true], endCls = 'thin', sideCls = 'duct', cutEnds = [false, false] } = {}) {
  const A = R[0], B = R[1];
  const near = B.q[2] >= A.q[2] ? B : A;
  const u = near.u || v3.norm(v3.sub(B.q, A.q));
  const hull = hullTagged([...sectionRing(A).map((q) => ({ p: P2(q), s: 0 })), ...sectionRing(B).map((q) => ({ p: P2(q), s: 1 }))]);
  if (hull.length < 3) return { left: [], right: [], none: true };
  const ring = hull.map((x) => x.p);
  sectionsZ(it, R);
  it.feet.push(ring);
  if (Math.hypot(u[0], u[1]) < END_ON) {
    addLine(it, sideCls, [...ring, ring[0]]);
    const box = sectionOutline(near);
    // running back at a slant: its near section drawn in its silhouette too
    const bb = (pts) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } return [x0, y0, x1, y1]; };
    const a = bb(ring), b = bb(box);
    if (a.some((v, i) => Math.abs(v - b[i]) > 0.25)) addLine(it, sideCls, [...box, box[0]]);
    return { left: [], right: [], box, cut: near.clip === 'cut' || near.q[2] >= SLAB[1] - 0.5 };
  }
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    if (a.s !== b.s) { addLine(it, sideCls, [a.p, b.p]); continue; }
    if (ends[a.s]) addLine(it, cutEnds[a.s] ? sideCls : endCls, [a.p, b.p]);
  }
  // (what the marks of a damper, a door or a splitter are placed by: the duct as the plan sweeps it)
  const sp = sweptPlan(R, B.q[2] >= A.q[2] ? 1 : 0);
  return sp.box ? { left: [], right: [], none: true } : sp;
}
function drawBody(it, S, { ends = [true, true], endCls = 'thin', sideCls = 'duct', top, cutEnds = [false, false] } = {}) {
  const sp = sweptPlan(S, top);
  sectionsZ(it, S);
  if (sp.box) {
    addLine(it, sideCls, [...sp.box, sp.box[0]]);
    it.feet.push(sp.box);
    return sp;
  }
  addLine(it, sideCls, sp.left);
  addLine(it, sideCls, sp.right);
  // (an end the section cuts: drawn as the duct's wall is)
  if (ends[0]) addLine(it, cutEnds[0] ? sideCls : endCls, [sp.left[0], sp.right[0]]);
  if (ends[1]) addLine(it, cutEnds[1] ? sideCls : endCls, [sp.left[sp.left.length - 1], sp.right[sp.right.length - 1]]);
  it.feet.push([...sp.left, ...sp.right.slice().reverse()]);
  // (0.82.0, update E2) its center line (Coarse: single line) and its sides (Fine: a lined duct's liner inside them)
  addCenter(it, sp.left.map((p, i) => mul2(add2(p, sp.right[i]), 0.5)));
  (it.sides ||= []).push([sp.left, sp.right]);
  return sp;
}

/** (0.82.0) A center line of a piece, as plan points (Coarse draws these alone). */
function addCenter(it, pts) {
  if (pts.length >= 2 && pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) (it.center ||= []).push(flat(pts));
}

/** A riser's or a drop's marks in its section: an X for supply, one diagonal (up to the right) for the rest; dashed going down. */
function riserMarks(it, box, sys, down) {
  const cls = down ? 'symdash' : 'symbol';
  if (box.length === 4) {
    // the diagonal that runs up to the right in plan first
    const d1 = [box[0], box[2]], d2 = [box[1], box[3]];
    const slope = (d) => (d[1][0] - d[0][0]) * (d[1][1] - d[0][1]);
    const [up, other] = slope(d1) >= slope(d2) ? [d1, d2] : [d2, d1];
    addLine(it, cls, up);
    if (sys === 'SA') addLine(it, cls, other);
    return;
  }
  // round: across the circle at 45 degrees
  let cx = 0, cy = 0;
  for (const p of box) { cx += p[0]; cy += p[1]; }
  cx /= box.length; cy /= box.length;
  const r = len2(sub2(box[0], [cx, cy])) * Math.SQRT1_2;
  addLine(it, cls, [[cx - r, cy - r], [cx + r, cy + r]]);
  if (sys === 'SA') addLine(it, cls, [[cx - r, cy + r], [cx + r, cy - r]]);
}

/** A small closed circle (a damper's handle, a neck). */
const circlePts = (c, r, n = 16) => {
  const out = [];
  for (let i = 0; i <= n; i++) { const t = (2 * Math.PI * i) / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  return out;
};

/** A rectangle w (along `dir`) x h (across) centred at c, as its closed corners. */
function rectPts(c, dir, w, h) {
  const d = unit2(dir) || [1, 0], a = left2(d);
  const p = (s, t) => add2(c, add2(mul2(d, (s * w) / 2), mul2(a, (t * h) / 2)));
  return [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), p(-1, -1)];
}

/** Where two plan lines (point + direction) cross, or null when they run side by side. */
function crossAt(p, d, q, e) {
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den;
  return add2(p, mul2(d, t));
}

/**
 * (0.92.0) A line across a duct at `at` (a joint, a plain end cap) in a section: its two ends where the duct's sides
 * are (its section across the way it runs, however it is turned) and the section's span toward the viewer.
 */
function acrossSlab(at, axis, wdir, size) {
  const s = frameSample(at, axis, wdir, size);
  const ax = unit2(P2(axis)), ac = left2(ax), c = P2(at);
  let lo = Infinity, hi = -Infinity, zl = Infinity, zh = -Infinity;
  if (s.round) {
    const k = s.h1 * Math.sqrt(Math.max(0, 1 - v3.dot([ac[0], ac[1], 0], s.u) ** 2));
    lo = -k; hi = k; zl = at[2] - s.h1; zh = at[2] + s.h1;
  } else {
    for (const q of cornersOf(s)) {
      const d = dot2(sub2(P2(q), c), ac);
      lo = Math.min(lo, d); hi = Math.max(hi, d); zl = Math.min(zl, q[2]); zh = Math.max(zh, q[2]);
    }
  }
  return { ends: [add2(c, mul2(ac, hi)), add2(c, mul2(ac, lo))], z: [zl, zh] };
}

/** (0.92.0) An oriented box (centre c, unit axes ax, half sizes h) cut to the section's slab: its outline seen, or null. */
const slabBox = (c, ax, h) => boxInSlab(c, ax, h, SLAB);

/**
 * (0.92.0) An oriented box (centre c, axes ax, half sizes h) cut to a slab [lo, hi] of z (null: whole), seen down z:
 * { hull (its outline, plan points), z: [lo, hi] (what of it is left) } or null when none of it is in the slab.
 */
export function boxInSlab(c, ax, h, slab = null) {
  const P = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) P.push(v3.add(c, v3.add(v3.mul(ax[0], a * h[0]), v3.add(v3.mul(ax[1], b * h[1]), v3.mul(ax[2], d * h[2])))));
  const lo = slab ? slab[0] : -Infinity, hi = slab ? slab[1] : Infinity;
  const pts = P.filter((q) => q[2] >= lo - 1e-9 && q[2] <= hi + 1e-9);
  // where its edges cross the slab's faces (an edge joins corners differing in one sign)
  for (let i = 0; i < 8; i++) {
    for (const bit of [1, 2, 4]) {
      const j = i ^ bit;
      if (j < i) continue;
      const A = P[i], B = P[j], dz = B[2] - A[2];
      if (Math.abs(dz) < 1e-12) continue;
      for (const z of [lo, hi]) {
        if (!Number.isFinite(z)) continue;
        const t = (z - A[2]) / dz;
        if (t > 1e-9 && t < 1 - 1e-9) pts.push(v3.lerp(A, B, t));
      }
    }
  }
  if (pts.length < 3) return null;
  const hull = hull2(pts.map(P2));
  if (hull.length < 3) return null;
  let zl = Infinity, zh = -Infinity;
  for (const q of pts) { zl = Math.min(zl, q[2]); zh = Math.max(zh, q[2]); }
  return { hull, z: [zl, zh] };
}

/** The convex hull of plan points, counter-clockwise (Andrew's monotone chain). */
function hull2(pts) {
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of P) { while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop(); lower.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** (0.92.0) A 3D polyline cut to the section's slab: the runs of it inside. */
function clipPathSlab(path) {
  const runs = [];
  let cur = [];
  const lo = SLAB[0], hi = SLAB[1];
  const inside = (q) => q[2] >= lo - 1e-9 && q[2] <= hi + 1e-9;
  for (let i = 0; i < path.length; i++) {
    const q = path[i];
    if (i > 0) {
      const p = path[i - 1], dz = q[2] - p[2];
      const ts = [];
      if (Math.abs(dz) > 1e-12) for (const z of [lo, hi]) { const t = (z - p[2]) / dz; if (t > 1e-9 && t < 1 - 1e-9) ts.push(t); }
      ts.sort((a, b) => a - b);
      for (const t of ts) {
        const m = v3.lerp(p, q, t);
        if (cur.length) { cur.push(m); runs.push(cur); cur = []; } else cur = [m];
      }
    }
    if (inside(q)) cur.push(q);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs.filter((r) => r.length >= 2);
}

// ───────────────────────────── pieces ─────────────────────────────

function pieceItem(p) {
  const it = newItem(p.key, p.kind, p.sys);
  if (p.kind === 'straight') {
    const along = v3.sub(p.b, p.a);
    if (v3.len(along) < 1e-6) return null;
    const S = [frameSample(p.a, along, p.wdir, p.size), frameSample(p.b, along, p.wdir, p.size)];
    const sp = body(it, S, { top: p.b[2] >= p.a[2] ? 1 : 0 });
    if (sp.box) {
      it.vertical = true;
      // (0.92.0) in a section: cut by it (its section at the cut, nothing behind shows in it), or seen end on behind it
      it.up = SLAB ? (sp.cut ?? it.z[1] >= SLAB[1] - 0.5) : !(p.drop || p.down);
      if (SLAB && it.up) it.cut = true;
      riserMarks(it, sp.box, p.sys, !it.up);
    }
  } else if (p.kind === 'joint') {
    const ax = unit2(P2(p.axis));
    if (!ax || Math.abs(p.axis[2]) > 0.7) return null;
    if (SLAB) {
      if (!inSlab(p.at[2])) return null;
      const a = acrossSlab(p.at, p.axis, p.wdir, p.size);
      addLine(it, 'thin', a.ends);
      spanZ(it, a.z[0], a.z[1]);
    } else {
      const ac = left2(ax), c = P2(p.at), hw = p.size.w / 2;
      addLine(it, 'thin', [add2(c, mul2(ac, hw)), add2(c, mul2(ac, -hw))]);
      spanZ(it, p.at[2] - dep(p.size) / 2, p.at[2] + dep(p.size) / 2);
    }
  } else if (p.kind === 'transition') {
    const lvl = [p.b[0] - p.a[0], p.b[1] - p.a[1], 0];
    const ax = p.axis || (v3.len(lvl) > 1e-6 ? lvl : v3.sub(p.b, p.a));
    const S = [frameSample(p.a, ax, p.wdir, p.sizeA), frameSample(p.b, ax, p.wdir, p.sizeB)];
    const big = p.sizeA.w * dep(p.sizeA) >= p.sizeB.w * dep(p.sizeB) ? 0 : 1;
    const sp = body(it, S, { top: big });
    if (sp.box) it.vertical = true;
  } else if (p.kind === 'elbow' && !p.mitered) {
    const n = Math.max(2, Math.ceil(p.angle / ARC_STEP));
    const S = arcPoints(p, n).map((q) => {
      const radial = v3.norm(v3.sub(q, p.center));
      const along = v3.norm(v3.cross(p.axis, radial));
      const e1 = p.radialIsWidth ? radial : v3.norm(p.wAxis || levelW(along));
      const e2 = v3.norm(v3.cross(along, e1));
      return { q, u: along, e1, e2, h1: p.size.w / 2, h2: dep(p.size) / 2, round: p.size.shape === 'round' };
    });
    body(it, S);
  } else if (p.kind === 'elbow' && p.mitered) {
    mitered(it, p);
  } else if (p.kind === 'tee') {
    const ax = v3.sub(p.b, p.a);
    if (v3.len(ax) < 1e-6) return null;
    body(it, [frameSample(p.a, ax, p.wdir, p.size), frameSample(p.b, ax, p.wdir, p.size)]);
  } else if (p.kind === 'cap') {
    if (Math.abs(p.axis[2]) > 0.7) return null; // a riser's foot or top: its box says it
    const look = p.fit && END_LOOK[p.fit];
    if (look) {
      const big = { shape: 'rect', w: p.size.w + look.grow, d: dep(p.size) + look.growD };
      const out1 = v3.add(p.at, v3.mul(p.axis, look.len));
      body(it, [frameSample(p.at, p.axis, p.wdir, look.flare ? p.size : big), frameSample(out1, p.axis, p.wdir, big)], { endCls: 'duct' });
    } else {
      const ax = unit2(P2(p.axis));
      if (!ax) return null;
      if (SLAB) {
        if (!inSlab(p.at[2])) return null;
        const a = acrossSlab(p.at, p.axis, p.wdir, p.size);
        addLine(it, 'cap', a.ends);
        spanZ(it, a.z[0], a.z[1]);
      } else {
        const ac = left2(ax), c = P2(p.at), hw = p.size.w / 2;
        addLine(it, 'cap', [add2(c, mul2(ac, hw)), add2(c, mul2(ac, -hw))]);
        spanZ(it, p.at[2] - dep(p.size) / 2, p.at[2] + dep(p.size) / 2);
      }
    }
  } else if (p.kind === 'collar') {
    const L = p.len || 4;
    if (Math.abs(p.axis[2]) > 0.7) {
      // on its main's top or bottom: the collar seen end on (in a section: on its main's side, toward or away)
      const z0 = Math.min(p.at[2], p.at[2] + p.axis[2] * L), z1 = Math.max(p.at[2], p.at[2] + p.axis[2] * L);
      if (SLAB && (z1 < SLAB[0] || z0 > SLAB[1])) return null;
      const s = frameSample(p.at, p.axis, p.wdir, p.size);
      const box = sectionOutline(s);
      addLine(it, 'thin', [...box, box[0]]);
      it.feet.push(box);
      spanZ(it, Math.min(p.at[2], p.at[2] + p.axis[2] * L), Math.max(p.at[2], p.at[2] + p.axis[2] * L));
    } else if (p.shoe) {
      // a shoe tap: as long again at the main's wall toward the way it opens
      const f = frameSample(p.at, p.axis, p.wdir, p.size);
      const toward = Math.sign(v3.dot(p.shoe.flare || [0, 0, 0], f.e1)) || 1;
      const wall = v3.add(p.at, v3.mul(f.e1, (toward * L) / 2));
      body(it, [frameSample(wall, p.axis, p.wdir, { ...p.size, w: p.size.w + L }), frameSample(v3.add(p.at, v3.mul(p.axis, L)), p.axis, p.wdir, p.size)], { ends: [false, true] });
    } else {
      body(it, [frameSample(p.at, p.axis, p.wdir, p.size), frameSample(v3.add(p.at, v3.mul(p.axis, L)), p.axis, p.wdir, p.size)], { ends: [false, true] });
    }
    // (0.82.0) single line: the branch's line runs on to its main's center line (the collar stands on its wall)
    const ax2 = unit2(P2(p.axis));
    if (ax2 && Math.abs(p.axis[2]) <= 0.7 && p.mainSize?.w > 0 && it.center?.length) {
      const at = P2(p.at), out = add2(at, mul2(ax2, L));
      it.center = [flat([sub2(at, mul2(ax2, p.mainSize.w / 2)), out])];
    }
  } else if (p.kind === 'accessory') {
    const what = accessoryKind(p.type);
    const grow = what === 'fire' ? 2.4 : what === 'coil' ? 4 : 0;
    const ax = v3.sub(p.b, p.a);
    if (v3.len(ax) < 1e-6) return null;
    const sp = body(it, [frameSample(p.a, ax, p.wdir, p.size, grow), frameSample(p.b, ax, p.wdir, p.size, grow)]);
    if (sp.box) { it.vertical = true; return it; }
    if (sp.none || !sp.left?.length) return it.lines.length ? it : null;
    accessoryMarks(it, p, sp, what);
  } else {
    return null;
  }
  return it.lines.length ? it : null;
}

/** A square-throat elbow: two legs meeting on the miter (level), or the level leg into the box a riser or a drop stands in. */
function mitered(it, p) {
  const hA = Math.abs(p.dirA[2]) < 0.5, hB = Math.abs(p.dirB[2]) < 0.5;
  const V = p.at, v = P2(V), w = p.size.w, half = p.half || w / 2;
  // (0.92.0) a section: the corner drawn when it stands in the slab
  if (SLAB && !inSlab(V[2])) return;
  if (hA && hB) {
    const dA = unit2(P2(p.dirA)), dB = unit2(P2(p.dirB));
    if (!dA || !dB) return;
    const LA = left2(dA), LB = left2(dB);
    // each leg's half width across it as seen (a plan: the duct's width; a section: its section across the leg)
    const wa = SLAB ? halfAcross(V, p.dirA, p.wdir, p.size, LA) : w / 2;
    const wb = SLAB ? halfAcross(V, p.dirB, p.wdir, p.size, LB) : w / 2;
    const sA = sub2(v, mul2(dA, half)), eB = add2(v, mul2(dB, half));
    const sAL = add2(sA, mul2(LA, wa)), sAR = add2(sA, mul2(LA, -wa));
    const eBL = add2(eB, mul2(LB, wb)), eBR = add2(eB, mul2(LB, -wb));
    const XL = crossAt(sAL, dA, eBL, dB) || add2(v, mul2(LA, wa));
    const XR = crossAt(sAR, dA, eBR, dB) || add2(v, mul2(LA, -wa));
    addLine(it, 'duct', [sAL, XL, eBL]);
    addLine(it, 'duct', [sAR, XR, eBR]);
    addLine(it, 'thin', [sAL, sAR]);
    addLine(it, 'thin', [eBL, eBR]);
    addLine(it, 'thin', [XL, XR]);
    it.feet.push([sAL, XL, eBL, eBR, XR, sAR]);
    // (0.82.0) single line: the legs' center lines meeting at the corner; the liner inside the sides
    addCenter(it, [sA, v, eB]);
    (it.sides ||= []).push([[sAL, XL, eBL], [sAR, XR, eBR]]);
    spanZ(it, V[2] - dep(p.size) / 2, V[2] + dep(p.size) / 2);
    return;
  }
  if (hA === hB) return; // both legs up or down: the riser's box says it
  // the level leg, from its outer end to the box the other leg stands in: its near face when the other goes up (that box
  // is over it), its far face when the other goes down (from above, the level leg's top runs on over the drop)
  const out = hA ? v3.mul(p.dirA, -1) : p.dirB;              // from the corner along the level leg
  const vert = hA ? p.dirB : v3.mul(p.dirA, -1);              // from the corner along the other leg
  const goesUp = vert[2] > 0;
  // the other leg's section reaches this far along the level one (a plan: its depth's half; a section: as it stands)
  const dd2 = SLAB ? reachAlong(V, vert, p.wdir, p.size, out) : dep(p.size) / 2;
  const outer = v3.add(V, v3.mul(out, half));
  const inner = v3.add(V, v3.mul(out, goesUp ? dd2 : -dd2));
  const S = [frameSample(outer, v3.sub(inner, outer), p.wdir, p.size), frameSample(inner, v3.sub(inner, outer), p.wdir, p.size)];
  const n0 = it.lines.length;
  body(it, S, { ends: [true, !goesUp], endCls: 'thin' });
  if (!goesUp && it.lines.length > n0) it.lines[it.lines.length - 1].cls = 'duct';
}

/** (0.92.0) Half a duct's section (running along `dir` at V) across `across` (a plan direction), as it is turned. */
function halfAcross(V, dir, wdir, size, across) {
  const s = frameSample(V, dir, wdir, size);
  if (s.round) return s.h1;
  let hi = 0;
  for (const q of cornersOf(s)) hi = Math.max(hi, Math.abs(dot2(sub2(P2(q), P2(V)), across)));
  return hi;
}
/** (0.92.0) How far a duct's section (running along `dir` at V) reaches along `out` (3D) from V. */
function reachAlong(V, dir, wdir, size, out) {
  const s = frameSample(V, dir, wdir, size);
  let hi = 0;
  for (const q of cornersOf(s)) hi = Math.max(hi, v3.dot(v3.sub(q, V), out));
  return s.round ? s.h1 : hi;
}

/** What shows a damper, a door, a splitter or a flex connector in its piece of duct. */
function accessoryMarks(it, p, sp, what) {
  const mid = (pts) => mul2(add2(pts[0], pts[pts.length - 1]), 0.5);
  const L = mid(sp.left), R = mid(sp.right);
  const c = mul2(add2(L, R), 0.5);
  const ac = unit2(sub2(L, R)) || [0, 1];
  const alongDir = left2(mul2(ac, -1));
  if (what === 'damper' || what === 'fire' || what === 'backdraft' || what === 'motorized') {
    addLine(it, 'symbol', [L, R]);
    // its handle (quadrant) out on the side
    addLine(it, 'symbol', circlePts(add2(L, mul2(ac, 1.6)), 1.2, 12));
  } else if (what === 'door') {
    const hw = Math.min(7, len2(sub2(sp.left[0], sp.left[sp.left.length - 1])) * 0.35);
    const a = add2(L, mul2(alongDir, -hw)), b = add2(L, mul2(alongDir, hw));
    const a2 = add2(a, mul2(ac, 1.5)), b2 = add2(b, mul2(ac, 1.5));
    addLine(it, 'symbol', [a, a2, b2, b]);
  } else if (what === 'splitter') {
    addLine(it, 'symbol', [add2(c, mul2(alongDir, -2)), add2(c, mul2(alongDir, 2))]);
  } else if (p.type === 'flex_section') {
    const n = 6, a = sp.left[0], b = sp.left[sp.left.length - 1], a2 = sp.right[0];
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const onL = add2(a, mul2(sub2(b, a), t)), onR = add2(a2, mul2(sub2(b, a), t));
      pts.push(i % 2 ? onR : onL);
    }
    addLine(it, 'flex', pts);
  }
}

// ───────────────────────────── parts ─────────────────────────────

function partItem(pt) {
  if (SLAB) return slabPartItem(pt);
  const it = newItem(pt.key, pt.kind, pt.sys);
  if (pt.kind === 'vav') {
    const round = (d) => ({ shape: 'round', w: d, d });
    if (pt.dual && pt.inlets) {
      for (const i of pt.inlets) {
        const run = v3.dot(v3.sub(pt.casingStart, i.at), pt.along);
        if (run > 0.5) body(it, [frameSample(i.at, pt.along, pt.wdir, round(i.dia)), frameSample(v3.add(i.at, v3.mul(pt.along, run)), pt.along, pt.wdir, round(i.dia))], { ends: [true, false] });
      }
    } else if (v3.dist(pt.inletStart, pt.casingStart) > 0.5) {
      body(it, [frameSample(pt.inletStart, pt.along, pt.wdir, round(pt.dia)), frameSample(pt.casingStart, pt.along, pt.wdir, round(pt.dia))], { ends: [true, false] });
    }
    const cas = { shape: 'rect', w: pt.casing.w, d: pt.casing.h };
    body(it, [frameSample(pt.casingStart, pt.along, pt.wdir, cas), frameSample(pt.casingEnd, pt.along, pt.wdir, cas)], { endCls: 'duct' });
    const len = v3.dist(pt.casingStart, pt.casingEnd);
    // the controls box on its side (how the drawings show a box: AlmostTakeoff finds boxes by it)
    const ctrl = v3.add(v3.add(pt.casingStart, v3.mul(pt.along, Math.min(9, len / 3))), v3.mul(pt.wdir, pt.casing.w / 2 + 3));
    addLine(it, 'thin', rectPts(P2(ctrl), P2(pt.along), 11, 6));
    // the coil's flange at the discharge
    const fl = P2(v3.sub(pt.casingEnd, v3.mul(pt.along, 0.6))), ac = unit2(P2(pt.wdir)) || [0, 1];
    addLine(it, 'thin', [add2(fl, mul2(ac, pt.casing.w / 2 + 0.75)), add2(fl, mul2(ac, -pt.casing.w / 2 - 0.75))]);
    return it;
  }
  if ((pt.kind === 'diffuser' || pt.kind === 'grille') && pt.mount) {
    // on a duct's end or side, standing up: its face seen edge on
    const d = unit2(P2(pt.mount.dir));
    if (!d) return null;
    const fw = pt.face?.w || pt.mount.duct.w + 2;
    const c = add2(P2(pt.at), mul2(d, 0.5));
    const r = rectPts(c, d, 1, fw);
    addLine(it, 'device', r);
    it.feet.push(r.slice(0, 4));
    if (pt.mount.neck > 0.5) {
      const nw = (pt.neck || { w: fw - 2 }).w;
      const ac = left2(d), a = P2(pt.at), b = sub2(a, mul2(d, pt.mount.neck));
      addLine(it, 'device', [add2(a, mul2(ac, nw / 2)), add2(b, mul2(ac, nw / 2))]);
      addLine(it, 'device', [add2(a, mul2(ac, -nw / 2)), add2(b, mul2(ac, -nw / 2))]);
    }
    spanZ(it, pt.at[2], pt.at[2]);
    it.hides = false;
    return it;
  }
  if (pt.kind === 'diffuser' || pt.kind === 'grille') {
    const fw = pt.face?.w || 24, fd = pt.face?.d || 24;
    const c = P2(pt.at), rot = pt.rot || 0;
    const dir = [Math.cos(rot), Math.sin(rot)];
    if (pt.face?.shape === 'round') {
      // (tk1) a round face is drawn round: its ring, its neck's ring inside it, the X of a diffuser (one diagonal for a grille)
      const R = fw / 2, ct = [Math.cos(rot + Math.PI / 4), Math.sin(rot + Math.PI / 4)], cs = [-ct[1], ct[0]];
      addLine(it, 'device', circlePts(c, R, 36));
      if (pt.kind === 'diffuser') {
        const nd = pt.neck?.shape === 'round' ? pt.neck.w : Math.min(pt.neck?.w || 8, pt.neck?.d || 8);
        addLine(it, 'device', [add2(c, mul2(ct, R)), add2(c, mul2(ct, -R))]);
        addLine(it, 'device', [add2(c, mul2(cs, R)), add2(c, mul2(cs, -R))]);
        addLine(it, 'device', circlePts(c, Math.min(nd, fw * 0.9) / 2, 24));
      } else {
        addLine(it, 'device', [add2(c, mul2(ct, R)), add2(c, mul2(ct, -R))]);
      }
      it.feet.push(circlePts(c, R, 36).slice(0, 36));
      spanZ(it, pt.at[2], pt.at[2] + 1);
      it.hides = false;
      return it;
    }
    const r = rectPts(c, dir, fw, fd);
    addLine(it, 'device', r);
    if (pt.kind === 'diffuser') {
      addLine(it, 'device', [r[0], r[2]]);
      addLine(it, 'device', [r[1], r[3]]);
      const dia = pt.neck?.shape === 'round' ? pt.neck.w : Math.min(pt.neck?.w || 8, pt.neck?.d || 8);
      addLine(it, 'device', circlePts(c, dia / 2, 20));
    } else {
      // a grille: one diagonal, up to the right
      const d1 = [r[0], r[2]], d2 = [r[1], r[3]];
      const slope = (d) => (d[1][0] - d[0][0]) * (d[1][1] - d[0][1]);
      addLine(it, 'device', slope(d1) >= slope(d2) ? d1 : d2);
    }
    it.feet.push(r.slice(0, 4));
    spanZ(it, pt.at[2], pt.at[2] + 1);
    it.hides = false;
    return it;
  }
  if (pt.kind === 'flex') {
    const pts = [];
    for (const q of pt.path || []) { const p2 = P2(q); if (!pts.length || len2(sub2(p2, pts[pts.length - 1])) > 0.05) pts.push(p2); }
    if (pts.length >= 2) addLine(it, 'flex', wave(pts, pt.dia || 8));
    if (pt.vd && pt.damperAt) {
      // its volume damper by the spin-in: a bar across and its handle
      const at = P2(pt.damperAt);
      const d = unit2(sub2(pts[Math.min(1, pts.length - 1)], pts[0])) || [1, 0];
      const ac = left2(d), hw = (pt.dia || 8) / 2 + 0.5;
      addLine(it, 'symbol', [add2(at, mul2(ac, hw)), add2(at, mul2(ac, -hw))]);
      addLine(it, 'symbol', circlePts(add2(at, mul2(ac, hw + 1.2)), 1.2, 12));
    }
    let lo = Infinity, hi = -Infinity;
    for (const q of pt.path || []) { lo = Math.min(lo, q[2]); hi = Math.max(hi, q[2]); }
    spanZ(it, lo, hi);
    it.hides = false;
    return it.lines.length ? it : null;
  }
  if (pt.kind === 'unit') {
    const r = rectPts(P2(pt.at), P2(pt.along), pt.size.l, pt.size.w);
    addLine(it, 'duct', r);
    it.feet.push(r.slice(0, 4));
    spanZ(it, pt.at[2] - pt.size.h / 2, pt.at[2] + pt.size.h / 2);
    return it;
  }
  if (pt.kind === 'rtu') {
    // on the roof, over the floor the plan shows: dashed, hiding nothing
    const r = rectPts(P2(pt.at), P2(pt.along), pt.size.l, pt.size.w);
    addLine(it, 'symdash', r);
    spanZ(it, pt.at[2], pt.at[2] + (pt.curb || 0) + pt.size.h);
    it.hides = false;
    return it;
  }
  if (pt.kind === 'louver') {
    const look = { shape: 'rect', w: (pt.faceSize?.w || 12) + 3, d: (pt.faceSize?.d || 12) + 3 };
    const deep = Math.max(1, pt.deep || 6);
    const sp = sweptPlan([frameSample(pt.at, pt.dir, pt.wdir, look), frameSample(v3.add(pt.at, v3.mul(pt.dir, deep)), pt.dir, pt.wdir, look)]);
    if (sp.box) return null;
    addLine(it, 'device', [...sp.left, ...sp.right.slice().reverse(), sp.left[0]]);
    it.feet.push([...sp.left, ...sp.right.slice().reverse()]);
    spanZ(it, pt.at[2], pt.at[2]);
    it.hides = false;
    return it;
  }
  return null; // over the roof (a patch of the deck, a rain cap): not on a floor's plan
}

/**
 * (0.92.0) A part in a section (the model turned to the section's frame, see the header): VAV boxes by their inlet and
 * casing (no controls box: a plan's mark), air devices by their faces and necks, flex as its wave, units by their
 * cabinets - each cut to the slab.
 */
function slabPartItem(pt) {
  const it = newItem(pt.key, pt.kind, pt.sys);
  const up = UPV;
  const boxOut = (c, ax, h, cls) => {
    const b = slabBox(c, ax, h);
    if (!b) return null;
    addLine(it, cls, [...b.hull, b.hull[0]]);
    spanZ(it, b.z[0], b.z[1]);
    return b;
  };
  if (pt.kind === 'vav') {
    const round = (d) => ({ shape: 'round', w: d, d });
    if (pt.dual && pt.inlets) {
      for (const i of pt.inlets) {
        const run = v3.dot(v3.sub(pt.casingStart, i.at), pt.along);
        if (run > 0.5) body(it, [frameSample(i.at, pt.along, pt.wdir, round(i.dia)), frameSample(v3.add(i.at, v3.mul(pt.along, run)), pt.along, pt.wdir, round(i.dia))], { ends: [true, false] });
      }
    } else if (v3.dist(pt.inletStart, pt.casingStart) > 0.5) {
      body(it, [frameSample(pt.inletStart, pt.along, pt.wdir, round(pt.dia)), frameSample(pt.casingStart, pt.along, pt.wdir, round(pt.dia))], { ends: [true, false] });
    }
    const cas = { shape: 'rect', w: pt.casing.w, d: pt.casing.h };
    body(it, [frameSample(pt.casingStart, pt.along, pt.wdir, cas), frameSample(pt.casingEnd, pt.along, pt.wdir, cas)], { endCls: 'duct' });
    return it.lines.length ? it : null;
  }
  if (pt.kind === 'diffuser' || pt.kind === 'grille') {
    const fw = pt.face?.w || 24, fd = pt.face?.d || 24;
    const neck = pt.neck || { shape: 'round', w: 8, d: 8 };
    const nd = neck.shape === 'round' ? neck.w : (neck.d || neck.w);
    let face;
    if (pt.mount) {
      // on a duct's end or side, standing up: its face (an inch deep) and its neck back to the duct
      const d = v3.norm(pt.mount.dir), a = levelW(d);
      face = boxOut(v3.add(pt.at, v3.mul(d, 0.5)), [d, a, up], [0.5, fw / 2, fd / 2], 'device');
      if (pt.mount.neck > 0.5) boxOut(v3.sub(pt.at, v3.mul(d, pt.mount.neck / 2)), [d, a, up], [pt.mount.neck / 2, neck.w / 2, nd / 2], 'device');
      if (face && d[2] > 0.7) faceMarks(it, face.hull, pt.kind === 'diffuser');
    } else {
      // in the ceiling: its face seen edge on (an inch and a half), its neck up to where it meets its flex or duct
      const r = pt.rotDir || EASTV, a = v3.norm(v3.cross(up, r));
      face = boxOut(v3.add(pt.at, v3.mul(up, 0.75)), [r, a, up], [fw / 2, fd / 2, 0.75], 'device');
      // (neckRise: its neck's top over its face, put on by the section's turn from the part's neckTop)
      const nl = Math.max(0, (Number.isFinite(pt.neckRise) ? pt.neckRise : 6) - 1.5);
      if (nl > 0.25) {
        const nc = v3.add(pt.at, v3.mul(up, 1.5 + nl / 2));
        if (neck.shape === 'round') boxOut(nc, [[1, 0, 0], up, [0, 0, 1]], [neck.w / 2, nl / 2, neck.w / 2], 'device');
        else boxOut(nc, [r, a, up], [neck.w / 2, nd / 2, nl / 2], 'device');
      }
    }
    if (!it.lines.length) return null;
    if (face) it.feet.push(face.hull);
    it.hides = false;
    return it;
  }
  if (pt.kind === 'flex') {
    for (const run of clipPathSlab(pt.path || [])) {
      const pts = [];
      for (const q of run) { const p2 = P2(q); if (!pts.length || len2(sub2(p2, pts[pts.length - 1])) > 0.05) pts.push(p2); }
      if (pts.length >= 2) addLine(it, 'flex', wave(pts, pt.dia || 8));
      for (const q of run) spanZ(it, q[2], q[2]);
    }
    it.hides = false;
    return it.lines.length ? it : null;
  }
  if (pt.kind === 'unit' || pt.kind === 'rtu') {
    const al = v3.norm(pt.along || EASTV);
    const ac = pt.wdir && Math.abs(v3.dot(pt.wdir, al)) < 0.9 ? v3.norm(v3.sub(pt.wdir, v3.mul(al, v3.dot(pt.wdir, al)))) : levelW(al);
    if (pt.kind === 'unit') {
      const b = boxOut(pt.at, [al, ac, up], [pt.size.l / 2, pt.size.w / 2, pt.size.h / 2], 'duct');
      if (!b) return null;
      it.feet.push(b.hull);
      return it;
    }
    const tall = (pt.curb || 0) + pt.size.h;
    const b = boxOut(v3.add(pt.at, v3.mul(up, tall / 2)), [al, ac, up], [pt.size.l / 2, pt.size.w / 2, tall / 2], 'symdash');
    if (!b) return null;
    it.hides = false;
    return it;
  }
  if (pt.kind === 'louver') {
    const look = { shape: 'rect', w: (pt.faceSize?.w || 12) + 3, d: (pt.faceSize?.d || 12) + 3 };
    const deep = Math.max(1, pt.deep || 6);
    const S = [frameSample(pt.at, pt.dir, pt.wdir, look), frameSample(v3.add(pt.at, v3.mul(pt.dir, deep)), pt.dir, pt.wdir, look)];
    for (const R of clipSweep(S, SLAB[0], SLAB[1])) {
      // its outline as seen: the hull of its face and its back
      const ring = hull2([...sectionRing(R[0]), ...sectionRing(R[R.length - 1])].map(P2));
      if (ring.length < 3) continue;
      addLine(it, 'device', [...ring, ring[0]]);
      it.feet.push(ring);
      sectionsZ(it, R);
    }
    it.hides = false;
    return it.lines.length ? it : null;
  }
  return null; // over the roof (a patch of the deck, a rain cap): left out of a section in 0.92.0
}

/** (0.92.0) An air device's face seen face on: its X (a diffuser) or its one diagonal (a grille). */
function faceMarks(it, hull, diffuser) {
  if (hull.length !== 4) return;
  const d1 = [hull[0], hull[2]], d2 = [hull[1], hull[3]];
  if (diffuser) { addLine(it, 'device', d1); addLine(it, 'device', d2); return; }
  const slope = (d) => (d[1][0] - d[0][0]) * (d[1][1] - d[0][1]);
  addLine(it, 'device', slope(d1) >= slope(d2) ? d1 : d2);
}

/** A wave along a polyline: flex as plans draw it (a quarter of its diameter each way, a wave every diameter and a half). */
function wave(pts, dia) {
  const amp = Math.max(0.6, dia / 4), lam = Math.max(3, dia * 1.5);
  let total = 0;
  const seg = [];
  for (let i = 0; i + 1 < pts.length; i++) { const l = len2(sub2(pts[i + 1], pts[i])); seg.push(l); total += l; }
  if (total < 1e-6) return pts;
  const n = Math.max(8, Math.ceil(total / (lam / 8)));
  const out = [];
  let i = 0, acc = 0;
  for (let k = 0; k <= n; k++) {
    const s = (total * k) / n;
    while (i < seg.length - 1 && acc + seg[i] < s) { acc += seg[i]; i++; }
    const t = seg[i] > 1e-9 ? (s - acc) / seg[i] : 0;
    const p = add2(pts[i], mul2(sub2(pts[i + 1], pts[i]), t));
    const d = unit2(sub2(pts[i + 1], pts[i])) || [1, 0];
    // the wave fades in and out at the ends (it starts and stops on its centerline)
    const fade = Math.min(1, s / (lam / 2), (total - s) / (lam / 2));
    out.push(add2(p, mul2(left2(d), amp * fade * Math.sin((2 * Math.PI * s) / lam))));
  }
  return out;
}

/**
 * The takeoff model's plan, piece by piece and part by part (see the header). (0.92.0) slab [lo, hi]: the model is a
 * section's (turned so its view looks down z; up / east: the world's up and east in it) and only what lies in the slab
 * is drawn.
 */
export function planItems(model, { slab = null, up = null, east = null } = {}) {
  const out = [];
  SLAB = slab;
  UPV = slab ? up || [0, 1, 0] : null;
  EASTV = slab ? east || [1, 0, 0] : null;
  try {
    // (0.69.0) each item keeps the model piece (mi) or part (mp) it was drawn from: picked on the sheet, it is that piece
    (model?.pieces || []).forEach((p, i) => {
      const it = pieceItem(p);
      if (it) { it.mi = i; out.push(it); }
    });
    (model?.parts || []).forEach((pt, i) => {
      const it = partItem(pt);
      if (it) { it.mp = i; out.push(it); }
    });
    // (0.92.0) a section: what reached in front of the cut was cut off there (a duct the cut slices along its length
    // stands no nearer than the cut, and hides nothing the cut shows)
    if (SLAB) for (const it of out) if (Number.isFinite(it.z[1])) { it.z[1] = Math.min(it.z[1], SLAB[1]); it.z[0] = Math.max(Math.min(it.z[0], it.z[1]), SLAB[0]); }
  } finally {
    SLAB = null; UPV = null; EASTV = null;
  }
  for (const it of out) if (!Number.isFinite(it.z[0])) it.z = [0, 0];
  return out;
}

// ───────────────────────────── hangers (0.91.0) ─────────────────────────────

const ringPts = (c, r, n = 12) => Array.from({ length: n + 1 }, (_, i) => [c[0] + r * Math.cos((2 * Math.PI * i) / n), c[1] + r * Math.sin((2 * Math.PI * i) / n)]);
const ftInWords = (inches) => { const t = Math.round(inches); return `${Math.floor(t / 12)}'-${t % 12}"`; };

/**
 * The hangers (takeoff/hangers.js hangerParts) as a duct plan draws them, at plan scale sc (paper inches per building
 * inch): a trapeze a line across its duct from rod to rod and a little past, its rods dots (the line under the duct
 * dashed where the duct hides it); a band a line across the duct and its rod's dot over the middle; straps their two
 * dots at the duct's sides. lengths: each hanger's rod length written beside it. -> { items (planCurves' shape, kind
 * 'hanger', hides nothing), texts ({ t, x, y, size, ang, kind: 'hanger' }) }
 */
export function hangerPlanItems(parts, sc, { lengths = false } = {}) {
  const items = [], texts = [];
  const k = 1 / (sc > 0 ? sc : 1 / 48);
  const dot = 0.025 * k, over = 0.05 * k, size = 0.07 * k;
  for (const hp of parts || []) {
    if (hp.off || !hp.at || !hp.size) continue;
    const it = newItem(`hanger:${hp.id}`, 'hanger', hp.sys);
    it.hides = false;
    it.hanger = hp.id;
    const c = [hp.at[0], hp.at[1]];
    const u = unit2([hp.axis?.[0] ?? 1, hp.axis?.[1] ?? 0]) || [1, 0];
    const n = left2(u);
    const W = hp.size.w;
    const rod = (xy) => addLine(it, 'symbol', ringPts(xy, dot));
    if (hp.type === 'trapeze') {
      const half = (hp.member?.len ?? W + 4) / 2 + over;
      addLine(it, 'symbol', [add2(c, mul2(n, -half)), add2(c, mul2(n, half))]);
      spanZ(it, hp.bottom - (hp.member?.h || 1.625), hp.bottom);
    } else if (hp.type === 'band') {
      addLine(it, 'symbol', [add2(c, mul2(n, -(W / 2 + over))), add2(c, mul2(n, W / 2 + over))]);
      spanZ(it, hp.top, hp.top + 0.5);
    } else {
      for (const s of [-1, 1]) rod(add2(c, mul2(n, s * (W / 2))));
      spanZ(it, hp.top, hp.top + 0.5);
    }
    for (const r of hp.rods || []) rod(r.xy);
    items.push(it);
    if (lengths && (hp.rods?.length || hp.strap)) {
      const L = hp.rods?.length ? Math.max(...hp.rods.map((r) => r.len)) : hp.strap.len;
      const reach = (hp.type === 'trapeze' ? (hp.member?.len ?? W + 4) / 2 : W / 2) + over + 0.04 * k;
      const at = add2(c, mul2(n, reach));
      texts.push({ t: ftInWords(L), x: at[0], y: at[1] - size / 2, size, ang: 0, kind: 'hanger' });
    }
  }
  return { items, texts };
}

// ───────────────────────────── detail level (0.82.0, update E2) ─────────────────────────────

/** Detail Level of a duct plan view: Coarse draws duct single line, Medium double line, Fine its liner too. */
export const DETAIL_LEVELS = [
  { value: 'coarse', label: 'Coarse', words: 'Single line' },
  { value: 'medium', label: 'Medium', words: 'Double line' },
  { value: 'fine', label: 'Fine', words: 'Double line and liner' },
];
/** A view's detail level ('medium' when it says none). */
// (v.detailLevel: a detail view's own `detail` is its circle)
export const detailOf = (v) => (v?.detailLevel === 'coarse' || v?.detailLevel === 'fine' ? v.detailLevel : 'medium');

/** A band `half` either side of a polyline (flat points): its outline, or null. */
export function bandAround(pts, half) {
  const P = [];
  for (let k = 0; k + 1 < pts.length; k += 2) {
    const p = [pts[k], pts[k + 1]];
    if (!P.length || len2(sub2(p, P[P.length - 1])) > 1e-6) P.push(p);
  }
  if (P.length < 2 || !(half > 0)) return null;
  const L = [], R = [];
  for (let i = 0; i < P.length; i++) {
    const d = unit2(sub2(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)])) || [1, 0];
    const n = mul2(left2(d), half);
    L.push(add2(P[i], n));
    R.push(sub2(P[i], n));
  }
  return [...L, ...R.reverse()];
}

/**
 * A plan item as Coarse draws it: a duct piece (a model piece's, not a riser or a drop seen end on) its center line
 * alone (cls 'duct'), with its end caps, marks and flex as they are; its feet a band `half` either side of the line (the
 * background, labels and the duct passing under it keep that far off). Air devices, boxes, units, risers: as they are.
 */
export function coarseItem(it, half) {
  // (a joint has no line of its own in single line: the duct runs on through it)
  if (it.mi != null && it.kind === 'joint') return { ...it, lines: [], feet: [], coarse: true };
  if (it.mi == null || it.vertical || !it.center?.length) return it;
  const lines = it.center.map((pts) => ({ cls: 'duct', pts }));
  for (const ln of it.lines) if (ln.cls === 'cap' || ln.cls === 'symbol' || ln.cls === 'symdash' || ln.cls === 'flex') lines.push(ln);
  const feet = it.center.map((pts) => bandAround(pts, half)).filter(Boolean);
  return { ...it, lines, feet, coarse: true };
}

/** Every item as Coarse draws it (see coarseItem). */
export const coarseItems = (items, half) => items.map((it) => coarseItem(it, half));

/**
 * The items as Fine draws them: a lined duct's liner as a dashed line (cls 'liner') inside each of its sides, the liner's
 * thickness in (linerOf(item) -> inches, 0 or null for none). The rest as they are.
 */
export function fineItems(items, linerOf) {
  return items.map((it) => {
    if (it.mi == null || it.vertical || !it.sides?.length) return it;
    const t = linerOf(it);
    if (!(t > 0)) return it;
    const lines = it.lines.slice();
    for (const [left, right] of it.sides) {
      const inL = [], inR = [];
      for (let i = 0; i < left.length && i < right.length; i++) {
        const c = mul2(add2(left[i], right[i]), 0.5), hw = len2(sub2(left[i], c));
        // (a liner thicker than half the duct is no liner to draw)
        if (!(hw > t * 1.2)) { inL.length = 0; break; }
        inL.push(add2(left[i], mul2(sub2(c, left[i]), t / hw)));
        inR.push(add2(right[i], mul2(sub2(c, right[i]), t / hw)));
      }
      if (inL.length >= 2) { addLine({ lines }, 'liner', inL); addLine({ lines }, 'liner', inR); }
    }
    return lines.length > it.lines.length ? { ...it, lines, liner: t } : it;
  });
}

// ───────────────────────────── hidden lines ─────────────────────────────

function bboxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  return [x0, y0, x1, y1];
}

/** A grid over outlines' boxes, for asking which outlines a segment may cross. */
class Grid {
  constructor(list, cell = 48) {
    this.cell = cell;
    this.map = new Map();
    list.forEach((o, i) => {
      const [x0, y0, x1, y1] = o.bb;
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
        for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
          const k = `${gx},${gy}`;
          let a = this.map.get(k);
          if (!a) this.map.set(k, (a = []));
          a.push(i);
        }
      }
    });
    this.list = list;
  }
  query(x0, y0, x1, y1) {
    const c = this.cell, seen = new Set(), out = [];
    for (let gx = Math.floor(x0 / c); gx <= Math.floor(x1 / c); gx++) {
      for (let gy = Math.floor(y0 / c); gy <= Math.floor(y1 / c); gy++) {
        for (const i of this.map.get(`${gx},${gy}`) || []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const o = this.list[i];
          if (o.bb[2] < x0 || o.bb[0] > x1 || o.bb[3] < y0 || o.bb[1] > y1) continue;
          out.push(o);
        }
      }
    }
    return out;
  }
}

/** Is p under outline f (inside it, more than EDGE from its edge)? */
function under(f, p) {
  let inside = false;
  let near = Infinity;
  for (let i = 0, j = f.length - 1; i < f.length; j = i++) {
    const a = f[j], b = f[i];
    if ((b[1] > p[1]) !== (a[1] > p[1]) && p[0] < ((a[0] - b[0]) * (p[1] - b[1])) / (a[1] - b[1]) + b[0]) inside = !inside;
    // distance to the edge a-b
    const ab = sub2(b, a), l2 = dot2(ab, ab);
    const t = l2 > 1e-12 ? Math.max(0, Math.min(1, dot2(sub2(p, a), ab) / l2)) : 0;
    near = Math.min(near, len2(sub2(p, add2(a, mul2(ab, t)))));
  }
  return inside && near > EDGE;
}

/** The parameters along a -> b where it crosses outline f's edges. */
function crossings(f, a, b, out) {
  const d = sub2(b, a);
  for (let i = 0, j = f.length - 1; i < f.length; j = i++) {
    const p = f[j], e = sub2(f[i], p);
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-12) continue;
    const w = sub2(p, a);
    const t = (w[0] * e[1] - w[1] * e[0]) / den;
    const s = (w[0] * d[1] - w[1] * d[0]) / den;
    if (t > 1e-9 && t < 1 - 1e-9 && s >= -1e-9 && s <= 1 + 1e-9) out.push(t);
  }
}

/**
 * Segment a -> b split by what covers it: [{ a, b, state }], state 'vis' | 'hid' (under a piece standing over it) |
 * 'gone' (inside a riser's box going up, or under a foot when clearing the background).
 */
function splitSegment(a, b, cands, stateOf) {
  if (!cands.length) return [{ a, b, state: 'vis' }];
  const ts = [0, 1];
  for (const o of cands) crossings(o.f, a, b, ts);
  ts.sort((x, y) => x - y);
  const d = sub2(b, a);
  const out = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i], t1 = ts[i + 1];
    if (t1 - t0 < 1e-9) continue;
    const m = add2(a, mul2(d, (t0 + t1) / 2));
    const state = stateOf(m, cands);
    const p0 = add2(a, mul2(d, t0)), p1 = add2(a, mul2(d, t1));
    const last = out[out.length - 1];
    if (last && last.state === state) last.b = p1;
    else out.push({ a: p0, b: p1, state });
  }
  return out;
}

/** Polylines built up from segments in order: a segment that starts where the last one ended carries it on. */
class Lines {
  constructor() { this.list = []; this.cur = null; }
  add(a, b) {
    const c = this.cur;
    if (c && Math.abs(c[c.length - 2] - a[0]) < 1e-9 && Math.abs(c[c.length - 1] - a[1]) < 1e-9) c.push(b[0], b[1]);
    else { this.cur = [a[0], a[1], b[0], b[1]]; this.list.push(this.cur); }
  }
  end() { this.cur = null; }
}

/** Liang-Barsky: the part of a -> b inside box [x0, y0, x1, y1], or null. */
function clipBox(a, b, box) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const edge = (p, q) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  if (!edge(-dx, a[0] - box[0]) || !edge(dx, box[2] - a[0]) || !edge(-dy, a[1] - box[1]) || !edge(dy, box[3] - a[1])) return null;
  if (t1 - t0 < 1e-12) return null;
  return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
}

/** A polyline's segments put through `each(a, b)`. */
function segments(pts, each) {
  for (let k = 0; k + 3 < pts.length; k += 2) each([pts[k], pts[k + 1]], [pts[k + 2], pts[k + 3]]);
}

/** The plan's lines by class, what a piece standing over another hides moved to `hidden` (see the header). */
export function planCurves(items, { box = null } = {}) {
  const out = { hidden: [] };
  for (const k of LINE_KINDS) out[k] = [];
  const occ = [];
  for (const it of items) if (it.hides) for (const f of it.feet) if (f.length >= 3) occ.push({ it, f, bb: bboxOf(f) });
  const grid = new Grid(occ);
  const acc = new Map(Object.keys(out).map((k) => [k, new Lines()]));
  const put = (cls, a, b) => {
    if (box) { const c = clipBox(a, b, box); if (!c) { acc.get(cls).end(); return; } [a, b] = c; }
    acc.get(cls).add(a, b);
  };
  for (const it of items) {
    const top = it.z[1];
    for (const ln of it.lines) {
      if (!HIDEABLE.has(ln.cls)) { segments(ln.pts, (a, b) => put(ln.cls, a, b)); acc.get(ln.cls).end(); continue; }
      segments(ln.pts, (a, b) => {
        const cands = grid.query(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]))
          .filter((o) => o.it !== it && o.it.z[1] > top + TOL_TOP);
        const stateOf = (m, cs) => {
          let s = 'vis';
          for (const o of cs) {
            if (!under(o.f, m)) continue;
            // inside a riser's box going up: the plan cuts through it, nothing shows inside
            if (o.it.vertical && o.it.up) return 'gone';
            s = 'hid';
          }
          return s;
        };
        for (const s of splitSegment(a, b, cands, stateOf)) {
          if (s.state === 'gone') { acc.get(ln.cls).end(); acc.get('hidden').end(); continue; }
          if (s.state === 'hid') { acc.get(ln.cls).end(); put('hidden', s.a, s.b); }
          else { acc.get('hidden').end(); put(ln.cls, s.a, s.b); }
        }
      });
      acc.get(ln.cls).end();
      acc.get('hidden').end();
    }
  }
  for (const [k, l] of acc) out[k] = l.list.filter((pl) => pl.length >= 4);
  return out;
}

/** Every outline the items cover (duct, boxes, units, air devices), with its box, for clearing what lies under them. */
function feetOf(items) {
  const occ = [];
  for (const it of items) for (const f of it.feet) if (f.length >= 3) occ.push({ it, f, bb: bboxOf(f) });
  return occ;
}

/** The polylines (plan inches, flat) with what lies under the items' feet cut out: the sheet's architecture under the duct. */
export function clearOfFeet(polys, items) {
  const grid = new Grid(feetOf(items));
  const res = new Lines();
  const stateOf = (m, cs) => (cs.some((o) => under(o.f, m)) ? 'gone' : 'vis');
  for (const pl of polys || []) {
    segments(pl, (a, b) => {
      const cands = grid.query(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
      for (const s of splitSegment(a, b, cands, stateOf)) {
        if (s.state === 'gone') res.end();
        else res.add(s.a, s.b);
      }
    });
    res.end();
  }
  return res.list.filter((pl) => pl.length >= 4);
}

/** (x, y) => true when the point is under none of the items' feet (a word of the background stays only there). */
export function outsideFeet(items) {
  const grid = new Grid(feetOf(items));
  return (x, y) => !grid.query(x, y, x, y).some((o) => under(o.f, [x, y]));
}

/** Polylines (flat) cut to box [x0, y0, x1, y1]: what is inside it. */
export function clipPolys(polys, box) {
  if (!box) return polys || [];
  const res = new Lines();
  for (const pl of polys || []) {
    segments(pl, (a, b) => {
      const c = clipBox(a, b, box);
      if (!c) { res.end(); return; }
      res.add(c[0], c[1]);
    });
    res.end();
  }
  return res.list.filter((pl) => pl.length >= 4);
}

/** The box of everything the items draw, [x0, y0, x1, y1], or null when they draw nothing. */
export function planExtent(items) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) {
    for (const ln of it.lines) {
      for (let k = 0; k + 1 < ln.pts.length; k += 2) {
        const x = ln.pts[k], y = ln.pts[k + 1];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  return x0 <= x1 ? [x0, y0, x1, y1] : null;
}
