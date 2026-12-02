// Insert McMaster-Carr Part (worker side, 0.10): a 3-D STEP file downloaded from McMaster-Carr, read in its own
// units, studied once (what it is, where it sits) and placed like Insert Part's library parts — on round hole edges,
// hole walls, flat faces or sketch points, one body per placement, anchored to the part it goes into.
//
// Where a part sits, from its own geometry (no table: McMaster-Carr draws its parts in many ways):
//   round parts (two equal moments of inertia, the round faces on one axis) are studied along that axis as a radius
//   profile (the widest the part is at each station):
//     headed   one end is a shank and the part steps out wider after it (a screw's head, a rivet nut's flange, an eye
//              bolt's collar, a standoff's body): the shank goes in, the seat is the step (the face under the head).
//              In a hole wider than the shank the part sinks to where it is wider than the hole (a flat head into its
//              countersink, a cap screw into a counterbore: flush when it all fits).
//     headless (nuts — with a flange, a collar or a dome too —, washers, pins, spacers, set screws: no end is a shank,
//              at least 0.8 of its diameter long, before it steps out): on a face it stands on its wider end; in a
//              hole it fits (pin, set screw, insert) it goes in with its wider end flush; a self-clinching nut's
//              shorter stepped end goes into a hole it fits, down to its step.
//   other parts (hinges, brackets, handles, casters) sit on their largest flat face (one with the whole part behind
//   it preferred), the rest of the part standing out of the face.
// Flip Direction, Rotation and Offset correct a guess, as in Insert Part.
import { V, bboxOf, volumeOf, areaOf, transformShape, solidsOf, frameFromNormal, keepShapes } from '../occ.js';
import { readStep } from '../step.js';
import { faceSignature } from '../naming.js';
import { invertRigid } from '../xform.js';
import { placementOf, place } from './features.js';
import { lineSpans } from './probe.js';
import { mcmMaterial, mcmPartColor, mcmName, mcmDesc, measuredSize } from '../../parts/mcmaster.js';

// ------------------------------------------------------------------ the mesh and its mass properties
function meshOf(shape, size) {
  const m = shape.mesh({ tolerance: Math.max(size * 0.002, 0.0005), angularTolerance: 0.3 });
  return { P: Float64Array.from(m.vertices), T: Uint32Array.from(m.triangles) };
}

/** Volume, centroid and inertia tensor (about the centroid, unit density) of a closed triangle mesh. */
export function meshInertia(P, T, ref) {
  let v6 = 0;
  const cs = [0, 0, 0];
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const pt = (i) => [P[i * 3] - ref[0], P[i * 3 + 1] - ref[1], P[i * 3 + 2] - ref[2]];
  for (let i = 0; i < T.length; i += 3) {
    const a = pt(T[i]), b = pt(T[i + 1]), c = pt(T[i + 2]);
    const det = V.dot(a, V.cross(b, c));
    v6 += det;
    const s = V.add(V.add(a, b), c);
    for (let j = 0; j < 3; j++) {
      cs[j] += det * s[j];
      for (let k = j; k < 3; k++) S[j][k] += det * (a[j] * a[k] + b[j] * b[k] + c[j] * c[k] + s[j] * s[k]);
    }
  }
  const vol = v6 / 6;
  if (!(Math.abs(vol) > 1e-12)) return null;
  const c = cs.map((x) => x / 24 / vol);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let j = 0; j < 3; j++) for (let k = j; k < 3; k++) { C[j][k] = C[k][j] = S[j][k] / 120 - vol * c[j] * c[k]; }
  const tr = C[0][0] + C[1][1] + C[2][2];
  const I = C.map((row, j) => row.map((x, k) => (j === k ? tr : 0) - x));
  return { vol: Math.abs(vol), c: V.add(ref, c), I: vol < 0 ? I.map((r) => r.map((x) => -x)) : I };
}

/** Eigenvalues and unit eigenvectors of a symmetric 3x3 matrix (Jacobi), smallest value first. */
export function eigSym3(A) {
  const a = A.map((r) => r.slice());
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const scale = Math.abs(a[0][0]) + Math.abs(a[1][1]) + Math.abs(a[2][2]) || 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    if (a[0][1] ** 2 + a[0][2] ** 2 + a[1][2] ** 2 < 1e-28 * scale * scale) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
    }
  }
  return [0, 1, 2].map((i) => ({ value: a[i][i], vec: V.norm([v[0][i], v[1][i], v[2][i]]) })).sort((x, y) => x.value - y.value);
}

// ------------------------------------------------------------------ faces
function facesOf(shape) {
  const out = [];
  for (const f of shape.faces) {
    try { out.push(faceSignature(f, areaOf)); } catch { /* a face OCCT cannot measure */ }
    f.delete?.();
  }
  return out;
}

/** The direction most of the round faces turn about (area weighted, either sense), with its share; or null. */
function roundAxis(faces) {
  const groups = [];
  let total = 0;
  for (const s of faces) {
    if ((s.t !== 'CYLINDRE' && s.t !== 'CONE') || !s.ax) continue;
    const d = V.norm(s.ax);
    total += s.a;
    const g = groups.find((x) => Math.abs(V.dot(x.d, d)) > Math.cos((2 * Math.PI) / 180));
    if (g) g.a += s.a; else groups.push({ d, a: s.a });
  }
  if (!groups.length || !(total > 0)) return null;
  const best = groups.reduce((x, y) => (y.a > x.a ? y : x));
  return { d: best.d, share: best.a / total };
}

// ------------------------------------------------------------------ the radius profile of a round part
/** The widest the part is (distance from the axis) at N stations from t0 to t1 along the axis (c, d). */
function radiusProfile(P, T, c, d, t0, t1, N) {
  const Rp = new Float64Array(N);
  const w = (t1 - t0) / N;
  const nv = P.length / 3;
  const tv = new Float64Array(nv), rv = new Float64Array(nv);
  const radial = (x, y, z, t) => Math.hypot(x - c[0] - t * d[0], y - c[1] - t * d[1], z - c[2] - t * d[2]);
  const bin = (t) => Math.min(N - 1, Math.max(0, Math.floor((t - t0) / w)));
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const t = (x - c[0]) * d[0] + (y - c[1]) * d[1] + (z - c[2]) * d[2];
    tv[i] = t; rv[i] = radial(x, y, z, t);
    const b = bin(t);
    if (rv[i] > Rp[b]) Rp[b] = rv[i];
  }
  // a cross-section's widest point lies on a triangle edge crossing that station
  const edge = (i, j) => {
    let a = i, b = j;
    if (tv[a] > tv[b]) { a = j; b = i; }
    const ta = tv[a], tb = tv[b];
    if (tb - ta < 1e-12) return;
    const k0 = Math.max(0, Math.ceil((ta - t0) / w - 0.5)), k1 = Math.min(N - 1, Math.floor((tb - t0) / w - 0.5));
    for (let k = k0; k <= k1; k++) {
      const tc = t0 + (k + 0.5) * w, s = (tc - ta) / (tb - ta);
      const x = P[a * 3] + (P[b * 3] - P[a * 3]) * s, y = P[a * 3 + 1] + (P[b * 3 + 1] - P[a * 3 + 1]) * s, z = P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * s;
      const r = radial(x, y, z, tc);
      if (r > Rp[k]) Rp[k] = r;
    }
  };
  for (let i = 0; i < T.length; i += 3) { edge(T[i], T[i + 1]); edge(T[i + 1], T[i + 2]); edge(T[i + 2], T[i]); }
  return Rp;
}

const STEP_UP = 1.15;   // a shoulder: the part gets 15 % wider than its shank
const FITS = 1.3;       // a part goes into a hole up to 30 % narrower than it (a tapped hole is drawn at its drill size)
const SHANK = 0.25;     // a shank is at least this many diameters long (shorter: a chamfer)

/**
 * Study a round part along its axis: which end goes in, where it seats, how wide it is. Returns the part frame
 * (origin on the axis at the seat, +Z from the end that goes in toward the other end) and the profile seen from the
 * end that goes in (for hole-dependent seats).
 */
function studyRound(P, T, faces, c, d0, shape) {
  let t0 = Infinity, t1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    const t = (P[i] - c[0]) * d0[0] + (P[i + 1] - c[1]) * d0[1] + (P[i + 2] - c[2]) * d0[2];
    if (t < t0) t0 = t;
    if (t > t1) t1 = t;
  }
  const L = t1 - t0;
  const N = Math.max(80, Math.min(800, Math.ceil(L / 0.002)));
  const w = L / N;
  const Rp = radiusProfile(P, T, c, d0, t0, t1, N);
  const Rmax = Rp.reduce((a, b) => Math.max(a, b), 0);
  const band = Math.max(2, Math.round(0.1 * N));
  // where the axis runs through material (a screw's shank is solid; a nut, a collar, a rivet nut's body has its bore)
  let solid = [];
  try { solid = lineSpans(shape, V.add(c, V.mul(d0, t0 - 0.01)), d0, L + 0.02).map(([a, b]) => [t0 - 0.01 + a, t0 - 0.01 + b]); } catch { solid = []; }
  const fillOf = (a, b) => {
    if (!(b > a)) return 0;
    let f = 0;
    for (const [s0, s1] of solid) f += Math.max(0, Math.min(b, s1) - Math.max(a, s0));
    return f / (b - a);
  };
  // seen from each end: the profile from that end inward, its shank radius, its shoulder
  const from = (e) => (e === 0 ? Array.from(Rp) : Array.from(Rp).reverse());
  const ends = [0, 1].map((e) => {
    const r = from(e);
    const r0 = Math.max(...r.slice(0, band));
    const thr = STEP_UP * r0 + 1e-3 * Rmax;
    const k = r.findIndex((x) => x > thr);
    const len = k >= 0 ? k * w : 0;
    // a shank: solid on the axis (a nut's hex, collar or dome has the bore; a clevis pin's cross hole is allowed), round
    // all along (not a dome's tip), and not just a chamfer (a quarter of its diameter at least)
    const fill = len > 0 ? (e === 0 ? fillOf(t0, t0 + len) : fillOf(t1 - len, t1)) : 0;
    // ... and solid right up to the step (a nut's bore opens at its step; a cross hole or a vent is somewhere else)
    const atStep = len > 0 ? (e === 0 ? fillOf(t0 + 0.95 * len, t0 + len) : fillOf(t1 - len, t1 - 0.95 * len)) : 0;
    let mean = 0;
    for (let i = 0; i < k; i++) mean += r[i];
    mean = k > 0 ? mean / k : 0;
    const shank = k >= 0 && len >= SHANK * 2 * r0 && fill >= 0.6 && atStep >= 0.9 && mean >= 0.85 * r0;
    const out = { e, r, r0, thr, k, len, fill, shank, planar: false, seat: len };
    if (k >= 0) {
      // a flat face across the axis at the step, facing this end: the seat is exactly on it (the face under a head)
      const dir = e === 0 ? V.mul(d0, -1) : d0;
      const tStep = e === 0 ? t0 + k * w : t1 - k * w;
      const win = Math.max(3 * w, 0.15 * r0);
      let best = null;
      for (const s of faces) {
        if (s.t !== 'PLANE' || !s.n || V.dot(V.norm(s.n), dir) < 0.999) continue;
        const ts = V.dot(V.sub(s.c, c), d0);
        if (Math.abs(ts - tStep) <= win && (!best || s.a > best.a)) best = { a: s.a, ts };
      }
      if (best) { out.planar = true; out.area = best.a; out.seat = e === 0 ? best.ts - t0 : t1 - best.ts; }
    }
    return out;
  });
  const shouldered = ends.filter((x) => x.shank);
  let inEnd, headed = true;
  if (shouldered.length === 2) {
    const [a, b] = shouldered;
    // a flat bearing face on one end only (a rivet's domed head); both flat: the larger one (a flange bolt bears on
    // the face under its flange, not on the ring between its hex and the flange); then the longer, slimmer shank (a
    // screw's, not the head over a separate washer); then the fatter one
    const slim = (x) => x.len / (2 * x.r0); // how much of a shank it is: a screw's is long, a head is short and wide
    if (a.planar !== b.planar) inEnd = a.planar ? a : b;
    else if (a.planar && Math.abs(a.area - b.area) > 0.1 * Math.max(a.area, b.area)) inEnd = a.area > b.area ? a : b;
    else if (Math.abs(slim(a) - slim(b)) > 0.1 * Math.max(slim(a), slim(b))) inEnd = slim(a) > slim(b) ? a : b;
    else inEnd = a.r0 >= b.r0 ? a : b;
  } else if (shouldered.length === 1) inEnd = shouldered[0];
  else {
    headed = false;
    // a headless part stands on its wider end (a nut on its bearing face or flange, a bumper on its base); even ends:
    // the first
    inEnd = ends[1].r0 > ends[0].r0 * 1.02 ? ends[1] : ends[0];
  }
  // a headless part whose other end steps in on a flat face, much narrower (a self-clinching nut's shank, a rivet
  // nut's body): into a hole that end fits it goes in to its step (a collar or a dome is no such step)
  const other = ends[1 - inEnd.e];
  const step = !headed && other.k >= 0 && other.planar && other.r0 <= 0.7 * Rmax ? { r0: other.r0, z: L - other.seat } : null;
  // the part frame: +Z from the end that goes in toward the other end; the seat at the shoulder (headed) or at the
  // wider end (headless: z 0 is that end and the part stands on it, +Z up)
  let z, tSeat;
  if (headed) {
    z = inEnd.e === 0 ? d0 : V.mul(d0, -1);
    tSeat = inEnd.e === 0 ? t0 + inEnd.seat : t1 - inEnd.seat;
  } else {
    z = inEnd.e === 0 ? d0 : V.mul(d0, -1);
    tSeat = inEnd.e === 0 ? t0 : t1;
  }
  const o = V.add(c, V.mul(d0, tSeat));
  const shankDia = headed ? 2 * inEnd.r0 : 0;
  return {
    kind: 'axial', headed, z, o, length: L, dia: 2 * Rmax, shankDia, flats: acrossFlats(P, d0), step,
    // solid on its axis (a screw, a pin) or not (a nut, a standoff, a rivet nut): a screw can go in the second kind
    solid: fillOf(t0, t1) >= 0.6,
    // the length under the head (a flat head's nominal length includes its head)
    under: headed ? (inEnd.planar ? inEnd.seat : L) : 0,
    // seen from the end that goes in: radius at each station, the station width, where the seat is
    prof: { r: Float64Array.from(inEnd.r), w, r0: inEnd.r0, planar: headed && inEnd.planar, seat: headed ? inEnd.seat : 0, top: L - (headed ? inEnd.seat : 0) },
  };
}

/**
 * Where the axis runs: the middle of the part's extent across it (a slotted spring pin's or a disc's off-centre hole
 * pulls the centre of mass off the axis, the outline does not).
 */
function axisPoint(P, c, d) {
  const u = V.norm(V.cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), v = V.cross(d, u);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    const q = [P[i] - c[0], P[i + 1] - c[1], P[i + 2] - c[2]];
    const a = V.dot(q, u), b = V.dot(q, v);
    if (a < u0) u0 = a; if (a > u1) u1 = a; if (b < v0) v0 = b; if (b > v1) v1 = b;
  }
  return V.add(c, V.add(V.mul(u, (u0 + u1) / 2), V.mul(v, (v0 + v1) / 2)));
}

/**
 * Across the flats of a part with flat sides around its axis (a hex nut: its wrench size), from its narrowest width
 * seen along the axis; null when it is round (narrowest and widest within 4 %).
 */
function acrossFlats(P, d) {
  const u = V.norm(V.cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), v = V.cross(d, u);
  const n = P.length / 3;
  const pu = new Float64Array(n), pv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    pu[i] = x * u[0] + y * u[1] + z * u[2];
    pv[i] = x * v[0] + y * v[1] + z * v[2];
  }
  let lo = Infinity, hi = 0;
  for (let deg = 0; deg < 180; deg += 0.5) {
    const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < n; i++) { const t = pu[i] * ca + pv[i] * sa; if (t < mn) mn = t; if (t > mx) mx = t; }
    lo = Math.min(lo, mx - mn);
    hi = Math.max(hi, mx - mn);
  }
  return hi > 0 && (hi - lo) / hi > 0.04 ? lo : null;
}

/** A part that is not round: it sits on its largest flat face (one with the whole part behind it preferred). */
function studyBlock(P, faces, bb) {
  const size = V.dist(bb.min, bb.max) || 1;
  const tol = 2e-3 * size;
  const planes = [];
  for (const s of faces) {
    if (s.t !== 'PLANE' || !s.n || !(s.a > 0)) continue;
    const n = V.norm(s.n), dd = V.dot(n, s.c);
    let g = planes.find((p) => V.dot(p.n, n) > 0.9999 && Math.abs(p.d - dd) < tol);
    if (!g) { g = { n, d: dd, a: 0, cw: [0, 0, 0] }; planes.push(g); }
    g.a += s.a;
    g.cw = V.add(g.cw, V.mul(s.c, s.a));
  }
  if (!planes.length) {
    // nothing flat (a ball): it stands on the bottom of its box, as drawn
    return { kind: 'block', z: [0, 0, 1], o: [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, bb.min[2]] };
  }
  const behind = (g) => {
    let mx = -Infinity;
    for (let i = 0; i < P.length; i += 3) mx = Math.max(mx, P[i] * g.n[0] + P[i + 1] * g.n[1] + P[i + 2] * g.n[2] - g.d);
    return mx <= tol;
  };
  planes.sort((a, b) => b.a - a.a);
  const near = planes.filter((g) => g.a >= 0.8 * planes[0].a);
  const pick = near.find(behind) || planes[0];
  const c = V.mul(pick.cw, 1 / pick.a);
  return { kind: 'block', z: V.mul(pick.n, -1), o: V.sub(c, V.mul(pick.n, V.dot(V.sub(c, V.mul(pick.n, pick.d)), pick.n))) };
}

/** X of the part frame: the file axis that lies most across Z (the longest of them for a block). */
function frameX(z, bb, block) {
  const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let best = null;
  axes.forEach((a, i) => {
    const across = V.sub(a, V.mul(z, V.dot(a, z)));
    const l = V.len(across);
    if (l < 0.5) return;
    const score = block ? (bb.max[i] - bb.min[i]) * l : (i === 0 ? 2 : i === 1 ? 1 : 0) + l;
    if (!best || score > best.score + 1e-9) best = { x: V.norm(across), score };
  });
  return best ? best.x : V.norm(V.cross(Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], z));
}

/** Study a part: its kind, where it sits and the matrix that takes the file into the part frame (seat at 0, +Z out). */
export function studyPart(shape) {
  const bb = bboxOf(shape);
  const size = V.dist(bb.min, bb.max);
  if (!(size > 0)) throw new Error('The STEP file has no size');
  const { P, T } = meshOf(shape, size);
  const faces = facesOf(shape);
  const mp = meshInertia(P, T, [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2]);
  let st = null;
  if (mp) {
    const ev = eigSym3(mp.I);
    const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-30);
    const ax = roundAxis(faces);
    let d = null;
    if (rel(ev[1].value, ev[2].value) < 0.03 && rel(ev[0].value, ev[1].value) > 0.04) d = ev[0].vec;
    else if (rel(ev[0].value, ev[1].value) < 0.03 && rel(ev[1].value, ev[2].value) > 0.04) d = ev[2].vec;
    else if (rel(ev[0].value, ev[2].value) < 0.06 && ax && ax.share >= 0.5) d = ax.d; // three equal: the round faces say
    // round faces on another axis (a hinge's knuckle across a symmetric plate) do not make it round
    if (d && ax && ax.share >= 0.5 && Math.abs(V.dot(ax.d, d)) < Math.cos((3 * Math.PI) / 180)) d = null;
    if (d) st = studyRound(P, T, faces, axisPoint(P, mp.c, V.norm(d)), V.norm(d), shape);
  }
  if (!st) st = studyBlock(P, faces, bb);
  const z = V.norm(st.z);
  const x = frameX(z, bb, st.kind === 'block');
  const y = V.cross(z, x);
  const F = [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, st.o[0], st.o[1], st.o[2], 1];
  const m0 = invertRigid(F);
  // the size across the part frame (a block's W x D x H)
  const corners = [];
  for (const cx of [bb.min[0], bb.max[0]]) for (const cy of [bb.min[1], bb.max[1]]) for (const cz of [bb.min[2], bb.max[2]]) corners.push([cx, cy, cz]);
  const ext = [x, y, z].map((a) => { const t = corners.map((p) => V.dot(p, a)); return Math.max(...t) - Math.min(...t); });
  return { ...st, z, x, m0, size: ext, solids: 0, volume: 0 };
}

/**
 * How far a headed part sinks below its step into the hole it is placed on, measured on the part it goes into: the
 * hole's own shape is probed (from the seat plane down, at radii out to the part's widest) and the part goes down
 * until its profile above the shank meets material — a cap screw into a counterbore (onto its floor), a flat head
 * into its countersink (flush) or onto the edge of a plain hole (a little above its step). Nothing stops it (an open
 * hole as wide as the head): flush.
 */
function sinkDepth(shape, pl, info) {
  const p = info.prof;
  const Rmax = info.dia / 2;
  const fr = frameFromNormal(pl.o, pl.z);
  const down = V.mul(pl.z, -1);
  const M = 64;
  const len = info.length + 0.1;
  const dirs = [fr.x, fr.y, V.mul(fr.x, -1), V.mul(fr.y, -1)];
  const rs = [], pm = [];
  let low = Infinity;
  for (let j = 0; j < M; j++) {
    const r = (Rmax * (j + 0.5)) / M;
    let d = Infinity;
    for (const az of dirs) {
      const start = V.add(V.add(pl.o, V.mul(az, r)), V.mul(pl.z, 0.05));
      let spans = [];
      try { spans = lineSpans(shape, start, down, len + 0.05); } catch { spans = []; }
      if (spans.length) d = Math.min(d, Math.max(0, spans[0][0] - 0.05));
    }
    rs.push(r);
    low = Math.min(low, d);
    pm.push(low); // the shallowest material at this radius or closer to the axis
  }
  // the part from its shank up: the shank itself is no stop (a tapped hole is drawn narrower than the thread); a
  // step on a flat face starts exactly at the seat, a cone (a flat head) touches where it is as wide as the hole
  let s = Infinity;
  for (let k = 0; k < p.r.length; k++) {
    if (p.r[k] <= 1.02 * p.r0 && k * p.w < p.seat) continue;
    let z = k * p.w - p.seat;
    if (p.planar) z = Math.max(z, 0);
    let n = 0;
    while (n < M && rs[n] < p.r[k]) n++;
    if (n > 0) s = Math.min(s, pm[n - 1] + z);
  }
  return Number.isFinite(s) ? Math.max(-p.seat, s) : p.top;
}

/**
 * Where the part seats on one placement: {shift (it sinks deeper), flip (it goes in the other way round), wide (its
 * shank is wider than the hole)}.
 */
export function seatAt(ctx, pl, info, flipped = false) {
  if (info.kind !== 'axial') return { shift: 0, flip: false, wide: false };
  const rh = pl.hole ? pl.hole.r : 0;
  if (!info.headed) {
    // a pin, a set screw: into a hole it fits (a tapped one too), its wider end flush; a hollow part (a spacer, a
    // standoff) only into a hole it clears (a spring pin or a bushing pressed in: up to 5 % over); a self-clinching nut: its stepped end into a hole that end fits, down to
    // its step; else (a nut, a washer) it stands on the face on its wider end
    if (rh > 0 && info.dia / 2 <= (info.solid ? FITS : 1.05) * rh + 1e-4) return { shift: 0, flip: true, wide: false };
    if (rh > 0 && info.step && info.step.r0 <= 1.1 * rh + 1e-4) return { shift: info.step.z, flip: true, wide: false };
    return { shift: 0, flip: false, wide: false };
  }
  const wide = rh > 0 && info.shankDia / 2 > FITS * rh + 1e-4;
  const host = pl.bodyId ? ctx.state.body(pl.bodyId) : null;
  if (!host || !pl.hole || flipped) return { shift: 0, flip: false, wide };
  return { shift: sinkDepth(host.shape, pl, info), flip: false, wide };
}

// ------------------------------------------------------------------ files, read once
const FILES = new Map(); // asset key -> {base, info} (oldest dropped past 24)

/** A downloaded file read and studied once (by its asset key): the part in its part frame (seat at 0, +Z out). */
export function mcmPart(key, text) {
  if (!key) throw new Error('mcmPart: the file key is missing');
  let e = FILES.get(key);
  if (e) { FILES.delete(key); FILES.set(key, e); return e; }
  const shape = readStep(text, { units: 'file' });
  const info = studyPart(shape);
  const base = transformShape(shape, info.m0);
  keepShapes.add(base);
  info.volume = volumeOf(base);
  info.solids = solidsOf(base).length;
  const bb = bboxOf(base);
  info.zr = [bb.min[2], bb.max[2]]; // the part along its axis, from its seat
  e = { base, info };
  FILES.set(key, e);
  if (FILES.size > 24) FILES.delete(FILES.keys().next().value);
  return e;
}


/** What the dialog shows about a file: its kind and size (in the part frame). */
export function inspectMcm({ text, key }) {
  const { info } = mcmPart(key, text);
  return {
    kind: info.kind, headed: !!info.headed, length: info.length ?? info.size[2], dia: info.dia ?? null, shankDia: info.shankDia ?? null, flats: info.flats ?? null,
    under: info.under ?? null, size: info.size, volume: info.volume, solids: info.solids, text: measuredSize(info),
  };
}

// ------------------------------------------------------------------ the feature
/**
 * f = {id, data (STEP text), key (asset key), pn, desc, fileName, at: [refs], flip, angle (deg), offset (in), anchor}
 */
export async function mcm(ctx) {
  const f = ctx.f;
  if (!f.data) throw new Error('The STEP file of this McMaster-Carr part is missing');
  const { base, info } = mcmPart(f.key, f.data);
  const pn = f.pn || null;
  const mat = mcmMaterial(f.desc);
  const color = mcmPartColor(f.desc);
  const places = f.at && f.at.length ? f.at : [{ kind: 'origin' }];
  const notes = [];
  places.forEach((at, k) => {
    const pl = placementOf(ctx, at);
    const seat = seatAt(ctx, pl, info, !!f.flip);
    if (seat.wide) notes.push(`${pn || 'the part'} is wider than the ${(2 * pl.hole.r).toFixed(3).replace(/^0\./, '.')}" hole it is placed on`);
    if (pl.off) notes.push('a placement point was off its face: the part sits at the nearest point of the face');
    const z = !!f.flip !== !!seat.flip ? V.mul(pl.z, -1) : pl.z;
    // Offset moves the part along the placement (out of the face; into it when flipped), like Insert Part's, also for
    // a part that goes into its hole the other way round (a pin, a self-clinching nut)
    const along = f.flip ? V.mul(pl.z, -1) : pl.z;
    const origin = V.add(V.add(pl.o, V.mul(along, Number(f.offset) || 0)), V.mul(z, -seat.shift));
    const { shape, m } = place(base, origin, z, Number(f.angle) || 0);
    const id = `${f.id}~${k}`;
    const part = {
      family: 'mcmaster', pn, name: mcmName(pn, f.desc), desc: mcmDesc(pn, f.desc), descText: String(f.desc || ''),
      role: 'part', group: k, volume: info.volume, length: info.kind === 'axial' ? info.length : info.size[2], form: info.kind === 'axial' ? 'round' : 'block', headed: !!info.headed, solid: !!info.solid, zr: info.zr, dia: info.dia ?? null,
      // it went into its hole the other way round (a pin, a self-clinching nut): it comes out against its own +Z
      ...(seat.flip ? { inward: true } : {}),
      material: null, matLabel: mat?.label || '', matDwg: mat?.dwg || '', density: mat?.density ?? null,
      standard: 'McMaster-Carr', size: measuredSize(info), file: f.fileName || '',
    };
    if (pl.hole) part.hole = 2 * pl.hole.r;
    if (pl.bodyId) part.host = pl.bodyId;
    const rec = { shape, kind: 'part', color, meta: { part }, nameHint: part.name, xform: { base, m, shape } };
    // in the component of the part it goes into (as Insert Part's hardware); anchored to it when asked
    const hostRec = pl.bodyId ? ctx.state.body(pl.bodyId) : null;
    if (hostRec) rec.comp = hostRec.comp ?? null;
    if (f.anchor && hostRec) rec.anchor = pl.bodyId;
    ctx.state.setBody(id, rec);
    ctx.result.created.push(id);
  });
  if (notes.length) ctx.warnings.push(...[...new Set(notes)]);
}

export const MCM_FEATURES = { mcm };
