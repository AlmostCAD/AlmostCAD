// (0.113.0 c119t) A form's control cage and everything FORM does to it. Pure (no three.js, no DOM): Node-tested in
// test/form-cage.test.mjs, used by the form editor (src/form/editor.js), the FORM commands and the AI tool.
//
// The cage, as a Form step saves it (kernel-neutral, plain JSON, inches):
//   { v: [[x, y, z]],            control vertices
//     f: [[i, j, k, l], ...],    faces, counterclockwise seen from outside (quads mostly; triangles and n-gons allowed)
//     crease: ['a_b', ...],      creased edges (sharp), by their vertex pair, low index first
//     corners: [i, ...],         creased vertices (sharp points)
//     frozen: [i, ...],          vertices Edit Form leaves alone
//     sym: null | { kind: 'mirror', planes: [{ o, n }] } | { kind: 'circular', o, d, n },
//     mode: 'control' | 'point', p: [[x, y, z]] (point mode: the points the surface passes through) }
// Every operation returns a new cage (the old one untouched) or throws an Error whose message says what to pick.
import { ek, topology, classify, subdivide, meshOf, limitPositions, polyNormal, V3, limitMesh } from './subd.js';

const { add, sub, mul, dot, cross, len, norm, avg } = V3;
export { ek };

// ================================================================== basics
export const emptyCage = () => ({ v: [], f: [], crease: [], corners: [], frozen: [], sym: null, mode: 'control' });
export function cloneCage(c) {
  return {
    v: c.v.map((p) => p.slice()), f: c.f.map((f) => f.slice()), crease: [...(c.crease || [])], corners: [...(c.corners || [])],
    frozen: [...(c.frozen || [])], sym: c.sym ? JSON.parse(JSON.stringify(c.sym)) : null, mode: c.mode || 'control',
    ...(c.p ? { p: c.p.map((p) => p.slice()) } : {}),
  };
}
/** A saved cage made whole (fields an older or hand-written cage leaves out filled in). */
export function cleanCage(c) {
  if (!c || !Array.isArray(c.v) || !Array.isArray(c.f)) return emptyCage();
  const out = cloneCage({ ...emptyCage(), ...c });
  out.v = out.v.map((p) => [+p[0] || 0, +p[1] || 0, +p[2] || 0]);
  out.f = out.f.filter((f) => Array.isArray(f) && f.length >= 3 && f.every((i) => Number.isInteger(i) && i >= 0 && i < out.v.length));
  return out;
}
export const edgesOf = (cage) => [...topology(cage).edges.keys()];
export const parseKey = (key) => key.split('_').map(Number);
const keyOf = (a, b) => ek(a, b);

/** Size of the cage (the diagonal of its box), for tolerances. */
export function cageSize(cage) {
  if (!cage.v.length) return 1;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of cage.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return Math.max(1e-6, len(sub(hi, lo)));
}

/** Open edges (one face) as keys; whether the cage is closed (no open edge, every edge two faces). */
export function openEdges(cage) {
  const out = [];
  for (const [key, e] of topology(cage).edges) if (e.faces.length === 1) out.push(key);
  return out;
}
export function isClosed(cage) {
  if (!cage.f.length) return false;
  for (const e of topology(cage).edges.values()) if (e.faces.length !== 2) return false;
  return true;
}

/** Vertices no face uses dropped, the rest renumbered (creases, corners, frozen and points follow). */
export function compact(cage) { return compactMap(cage).cage; }
/** compact, with the map old index -> new index. */
export function compactMap(cage) {
  const used = new Set();
  for (const f of cage.f) for (const i of f) used.add(i);
  const map = new Map();
  const v = [];
  cage.v.forEach((p, i) => { if (used.has(i)) { map.set(i, v.length); v.push(p); } });
  const out = cloneCage(cage);
  out.v = v;
  out.f = cage.f.map((f) => f.map((i) => map.get(i)));
  out.crease = (cage.crease || []).map(parseKey).filter(([a, b]) => map.has(a) && map.has(b)).map(([a, b]) => keyOf(map.get(a), map.get(b)));
  out.corners = (cage.corners || []).filter((i) => map.has(i)).map((i) => map.get(i));
  out.frozen = (cage.frozen || []).filter((i) => map.has(i)).map((i) => map.get(i));
  if (cage.p) out.p = cage.p.filter((_, i) => map.has(i));
  // creases that no longer name an edge go
  const edges = new Set(edgesOf(out));
  out.crease = [...new Set(out.crease)].filter((k) => edges.has(k));
  return { cage: out, map };
}

// ================================================================== frames and placement
/** A frame { o, x, y, n } (n = z). Local [a, b, c] -> world. */
export const toWorld = (fr, q) => add(add(add(fr.o, mul(fr.x, q[0])), mul(fr.y, q[1])), mul(fr.n, q[2]));
export const XY_FRAME = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
function place(cage, fr) {
  cage.v = cage.v.map((q) => toWorld(fr, q));
  if (cage.sym?.kind === 'mirror') cage.sym.planes = cage.sym.planes.map((pl) => ({ o: toWorld(fr, pl.o), n: norm(add(add(mul(fr.x, pl.n[0]), mul(fr.y, pl.n[1])), mul(fr.n, pl.n[2]))) }));
  if (cage.sym?.kind === 'circular') { cage.sym.o = toWorld(fr, cage.sym.o); cage.sym.d = fr.n.slice(); }
  return cage;
}
// a ring of n points smoothed by the cubic B-spline lands at (2 + cos(2 pi / n)) / 3 of its radius: round primitives are
// made that much bigger so their smooth surface has the size asked for
const ringFactor = (n) => (2 + Math.cos((2 * Math.PI) / n)) / 3;

// ================================================================== primitives (local: z up the plane's normal)
/** Box: length (x), width (y), height (z), faces along each; sym: { x, y, z } mirror planes through its center. */
export function boxCage({ l = 4, w = 4, h = 4, nl = 2, nw = 2, nh = 2, frame = XY_FRAME, center = [0, 0, 0], sym = null } = {}) {
  [nl, nw, nh] = [nl, nw, nh].map((n) => Math.max(1, Math.round(n)));
  const idx = new Map(), v = [];
  const id = (i, j, k) => { const key = `${i},${j},${k}`; if (!idx.has(key)) { idx.set(key, v.length); v.push([center[0] + (i / nl - 0.5) * l, center[1] + (j / nw - 0.5) * w, center[2] + (k / nh) * h]); } return idx.get(key); };
  const f = [];
  for (let i = 0; i < nl; i++) for (let j = 0; j < nw; j++) {
    f.push([id(i, j, 0), id(i, j + 1, 0), id(i + 1, j + 1, 0), id(i + 1, j, 0)]);          // bottom (out -z)
    f.push([id(i, j, nh), id(i + 1, j, nh), id(i + 1, j + 1, nh), id(i, j + 1, nh)]);      // top
  }
  for (let i = 0; i < nl; i++) for (let k = 0; k < nh; k++) {
    f.push([id(i, 0, k), id(i + 1, 0, k), id(i + 1, 0, k + 1), id(i, 0, k + 1)]);          // front (-y)
    f.push([id(i, nw, k), id(i, nw, k + 1), id(i + 1, nw, k + 1), id(i + 1, nw, k)]);      // back
  }
  for (let j = 0; j < nw; j++) for (let k = 0; k < nh; k++) {
    f.push([id(0, j, k), id(0, j, k + 1), id(0, j + 1, k + 1), id(0, j + 1, k)]);          // left (-x)
    f.push([id(nl, j, k), id(nl, j + 1, k), id(nl, j + 1, k + 1), id(nl, j, k + 1)]);      // right
  }
  const cage = { ...emptyCage(), v, f };
  cage.sym = mirrorSym(sym, [center[0], center[1], center[2] + h / 2]);
  return place(cage, frame);
}
function mirrorSym(sym, c) {
  if (!sym) return null;
  const planes = [];
  if (sym.x) planes.push({ o: c, n: [1, 0, 0] });
  if (sym.y) planes.push({ o: c, n: [0, 1, 0] });
  if (sym.z) planes.push({ o: c, n: [0, 0, 1] });
  return planes.length ? { kind: 'mirror', planes } : null;
}

/** Plane: an open grid, length (x) by width (y). */
export function planeCage({ l = 4, w = 4, nl = 4, nw = 4, frame = XY_FRAME, center = [0, 0, 0], sym = null } = {}) {
  [nl, nw] = [nl, nw].map((n) => Math.max(1, Math.round(n)));
  const v = [], f = [];
  for (let j = 0; j <= nw; j++) for (let i = 0; i <= nl; i++) v.push([center[0] + (i / nl - 0.5) * l, center[1] + (j / nw - 0.5) * w, center[2]]);
  const id = (i, j) => j * (nl + 1) + i;
  for (let j = 0; j < nw; j++) for (let i = 0; i < nl; i++) f.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  const cage = { ...emptyCage(), v, f };
  cage.sym = mirrorSym(sym && { x: sym.x, y: sym.y }, center);
  return place(cage, frame);
}

/** Cylinder: diameter, height, faces round it and up it; capped ends (a center point and quads round it). */
export function cylinderCage({ d = 4, h = 4, nd = 8, nh = 2, capped = true, frame = XY_FRAME, center = [0, 0, 0], sym = null } = {}) {
  nd = Math.max(3, Math.round(nd)); nh = Math.max(1, Math.round(nh));
  const r = d / 2 / ringFactor(nd);
  const v = [], f = [];
  for (let k = 0; k <= nh; k++) for (let i = 0; i < nd; i++) { const a = (2 * Math.PI * i) / nd; v.push([center[0] + r * Math.cos(a), center[1] + r * Math.sin(a), center[2] + (h * k) / nh]); }
  const id = (i, k) => k * nd + (i % nd);
  for (let k = 0; k < nh; k++) for (let i = 0; i < nd; i++) f.push([id(i, k), id(i + 1, k), id(i + 1, k + 1), id(i, k + 1)]);
  if (capped) {
    for (const [k, z, up] of [[0, 0, false], [nh, h, true]]) {
      const c = v.length; v.push([center[0], center[1], center[2] + z]);
      const ring = [...Array(nd).keys()].map((i) => id(i, k));
      f.push(...capFaces(c, up ? ring : ring.slice().reverse()));
    }
  }
  const cage = { ...emptyCage(), v, f };
  if (sym) cage.sym = { kind: 'circular', o: [center[0], center[1], center[2]], d: [0, 0, 1], n: nd };
  return place(cage, frame);
}
/** A cap on a ring (counterclockwise seen from outside): quads to a center point when the ring is even, else triangles. */
function capFaces(c, ring) {
  const n = ring.length, out = [];
  if (n % 2 === 0) for (let i = 0; i < n; i += 2) out.push([c, ring[i], ring[(i + 1) % n], ring[(i + 2) % n]]);
  else for (let i = 0; i < n; i++) out.push([c, ring[i], ring[(i + 1) % n]]);
  return out;
}

/** Sphere: faces round it (longitude) and pole to pole (latitude); a point at each pole. */
export function sphereCage({ d = 4, nlong = 8, nlat = 4, frame = XY_FRAME, center = [0, 0, 0], sym = null } = {}) {
  nlong = Math.max(3, Math.round(nlong)); nlat = Math.max(2, Math.round(nlat));
  const v = [], f = [];
  const r = d / 2;
  v.push([0, 0, -r]);
  for (let j = 1; j < nlat; j++) {
    const phi = -Math.PI / 2 + (Math.PI * j) / nlat;
    for (let i = 0; i < nlong; i++) { const a = (2 * Math.PI * i) / nlong; v.push([r * Math.cos(phi) * Math.cos(a), r * Math.cos(phi) * Math.sin(a), r * Math.sin(phi)]); }
  }
  v.push([0, 0, r]);
  const id = (i, j) => 1 + (j - 1) * nlong + (i % nlong);
  const top = v.length - 1;
  for (let i = 0; i < nlong; i++) f.push([0, id(i + 1, 1), id(i, 1)]);
  for (let j = 1; j < nlat - 1; j++) for (let i = 0; i < nlong; i++) f.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  for (let i = 0; i < nlong; i++) f.push([id(i, nlat - 1), id(i + 1, nlat - 1), top]);
  const cage = { ...emptyCage(), v, f };
  fitRound(cage, r);
  // 0.116.0 m116: true to size (its smooth surface d across every way) and standing on its plane at the center
  fitExtents(cage, [d, d, d]);
  cage.v = cage.v.map((p) => add(add(p, center), [0, 0, r]));
  if (sym) cage.sym = { kind: 'circular', o: center.slice(), d: [0, 0, 1], n: nlong };
  return place(cage, frame);
}
/** Scale a cage about the origin, axis by axis, so its smooth surface spans `size` (centered on the origin). */
function fitExtents(cage, size) {
  for (let it = 0; it < 2; it++) {
    const m = limitMesh(cage, 3).pos, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < m.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m[k + a]); hi[a] = Math.max(hi[a], m[k + a]); }
    const sc = size.map((w, a) => (hi[a] - lo[a] > 1e-12 ? w / (hi[a] - lo[a]) : 1));
    cage.v = cage.v.map((p) => [p[0] * sc[0], p[1] * sc[1], p[2] * sc[2]]);
  }
}
// --- 0.116.0 m116 --- one rule for every primitive's sizes and place
/**
 * What is wrong with a primitive's sizes (null = nothing): every length more than 0, a torus's tube less than its ring.
 * kind: box | plane | cylinder | sphere | torus | quadball; s: the sizes ({l, w, h} / {d, h} / {d} / {d1, d2}).
 */
export function primitiveProblem(kind, s = {}) {
  const NAMES = { l: 'Length', w: 'Width', h: 'Height', d: 'Diameter', d1: 'Diameter 1', d2: 'Diameter 2' };
  const keys = { box: ['l', 'w', 'h'], plane: ['l', 'w'], cylinder: ['d', 'h'], sphere: ['d'], quadball: ['d'], torus: ['d1', 'd2'] }[kind] || [];
  for (const k of keys) {
    const v = s[k];
    if (v === undefined || v === null) continue;
    if (!Number.isFinite(v)) return `${NAMES[k]}: a number`;
    if (!(v > 0)) return `${NAMES[k]} must be more than 0 (it is ${Math.round(v * 1e4) / 1e4} in)`;
  }
  if (kind === 'torus' && s.d1 > 0 && s.d2 > 0 && !(s.d2 < s.d1)) return 'Diameter 2 (the tube) must be less than Diameter 1';
  return null;
}
/** Where `center` puts a primitive: every one stands on its plane, the middle of its base at the center. */
export const CENTER_RULE = 'center is the middle of the shape\'s base on its plane: every primitive stands on the plane there (a box, cylinder, sphere, torus and quadball rise from it along the plane\'s normal; a plane form lies in it)';
// --- end 0.116.0 m116 ---
/** Scale a cage about the origin so its limit surface's mean distance from it is r. */
function fitRound(cage, r) {
  const lim = limitPoints(cage);
  const m = avg(lim.map((p) => [len(p), 0, 0]))[0];
  if (m > 1e-9) cage.v = cage.v.map((p) => mul(p, r / m));
}

/** Quadball: a cube's faces (span faces a side) pushed out to a ball. */
export function quadballCage({ d = 4, span = 2, frame = XY_FRAME, center = [0, 0, 0], sym = null } = {}) {
  span = Math.max(1, Math.round(span));
  const c = boxCage({ l: 2, w: 2, h: 2, nl: span, nw: span, nh: span, center: [0, 0, -1] });
  c.v = c.v.map((p) => mul(norm(p), d / 2));
  fitRound(c, d / 2);
  fitExtents(c, [d, d, d]);
  // 0.116.0 m116: standing on its plane at the center, as every primitive does
  const mid = add(center, [0, 0, d / 2]);
  c.v = c.v.map((p) => add(p, mid));
  if (sym) c.sym = mirrorSym({ x: true, y: true, z: true }, mid);
  return place(c, frame);
}

/** Torus: diameter 1 round the ring (to the tube's middle), diameter 2 the tube across; faces each way. */
export function torusCage({ d1 = 6, d2 = 2, n1 = 8, n2 = 6, frame = XY_FRAME, center = [0, 0, 0], sym = null } = {}) {
  n1 = Math.max(3, Math.round(n1)); n2 = Math.max(3, Math.round(n2));
  const id = (i, j) => (i % n1) * n2 + (j % n2);
  const f = [];
  for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) f.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  const ringOf = (R, r, h) => {
    const v = [];
    for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
      const a = (2 * Math.PI * i) / n1, b = (2 * Math.PI * j) / n2;
      const rr = R + r * Math.cos(b);
      v.push([rr * Math.cos(a), rr * Math.sin(a), h * Math.sin(b)]);
    }
    return v;
  };
  // 0.116.0 m116: true to size: the smooth surface's outside diameter d1 + d2, inside d1 - d2 and height d2 (the limit
  // is linear in the cage, so two Newton steps on the ring and tube radii land it); it stands on its plane at the center
  let R = d1 / 2 / ringFactor(n1), r = d2 / 2 / ringFactor(n2), hz = r;
  const want = [(d1 + d2) / 2, (d1 - d2) / 2, d2 / 2];
  const meas = (R0, r0, h0) => { const m = limitMesh({ ...emptyCage(), v: ringOf(R0, r0, h0), f }, 3).pos; let ro = 0, ri = Infinity, zt = 0; for (let k = 0; k < m.length; k += 3) { const q = Math.hypot(m[k], m[k + 1]); ro = Math.max(ro, q); ri = Math.min(ri, q); zt = Math.max(zt, m[k + 2]); } return [ro, ri, zt]; };
  for (let it = 0; it < 2; it++) {
    const m0 = meas(R, r, hz), e = 1e-3 * Math.max(R, 1);
    const mR = meas(R + e, r, hz), mr = meas(R, r + e, hz);
    const J = [[(mR[0] - m0[0]) / e, (mr[0] - m0[0]) / e], [(mR[1] - m0[1]) / e, (mr[1] - m0[1]) / e]];
    const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
    if (!(Math.abs(det) > 1e-12)) break;
    const g0 = want[0] - m0[0], g1 = want[1] - m0[1];
    R += (J[1][1] * g0 - J[0][1] * g1) / det;
    r += (J[0][0] * g1 - J[1][0] * g0) / det;
    if (m0[2] > 1e-12) hz *= want[2] / m0[2];
  }
  const v = ringOf(R, r, hz).map((p) => add(p, add(center, [0, 0, d2 / 2])));
  const cage = { ...emptyCage(), v, f };
  if (sym) cage.sym = { kind: 'circular', o: center.slice(), d: [0, 0, 1], n: n1 };
  return place(cage, frame);
}

// ================================================================== from sketch curves (world polylines)
/** A polyline resampled to n segments of equal length (closed: n points, the first not repeated). */
export function resample(pts, n, closed = false) {
  const P = closed && len(sub(pts[0], pts[pts.length - 1])) > 1e-9 ? [...pts, pts[0]] : pts.slice();
  const L = [0];
  for (let i = 1; i < P.length; i++) L.push(L[i - 1] + len(sub(P[i], P[i - 1])));
  const total = L[L.length - 1];
  if (!(total > 1e-12)) throw new Error('The curve has no length');
  const out = [];
  const count = closed ? n : n + 1;
  for (let k = 0; k < count; k++) {
    const s = (total * k) / n;
    let i = 1;
    while (i < L.length - 1 && L[i] < s) i++;
    const t = (s - L[i - 1]) / Math.max(1e-15, L[i] - L[i - 1]);
    out.push(add(P[i - 1], mul(sub(P[i], P[i - 1]), Math.min(1, Math.max(0, t)))));
  }
  return out;
}
const isLoop = (pts) => pts.length > 2 && len(sub(pts[0], pts[pts.length - 1])) < 1e-6;

/** A grid of rows (each row the same count): quads between rows; closedRow = rows wrap round; closedCols = last row meets first. */
function gridCage(rows, closedRow, closedCols = false) {
  const v = [], f = [];
  const n = rows[0].length;
  rows.forEach((r) => v.push(...r.map((p) => p.slice())));
  const id = (j, i) => (j % rows.length) * n + (i % n);
  const nr = closedCols ? rows.length : rows.length - 1;
  for (let j = 0; j < nr; j++) for (let i = 0; i < (closedRow ? n : n - 1); i++) f.push([id(j, i), id(j, i + 1), id(j + 1, i + 1), id(j + 1, i)]);
  return { ...emptyCage(), v, f };
}

/** Extrude: a curve swept straight along dir by distance, `faces` along the curve and `steps` along the way. */
export function extrudeCurve(pts, { dir, dist, faces = 4, steps = 1 }) {
  const closed = isLoop(pts);
  const base = resample(pts, faces, closed);
  const d = norm(dir);
  const rows = [];
  for (let j = 0; j <= steps; j++) rows.push(base.map((p) => add(p, mul(d, (dist * j) / steps))));
  return orientOut(weldCage(gridCage(rows, closed)));
}

/** Revolve: a curve turned about an axis (o, d) by angle (radians); `faces` along the curve, `steps` round. */
export function revolveCurve(pts, { o, d, angle = 2 * Math.PI, faces = 4, steps = 8 }) {
  const closed = isLoop(pts);
  const base = resample(pts, faces, closed);
  const full = Math.abs(Math.abs(angle) - 2 * Math.PI) < 1e-6;
  const rows = [];
  const n = full ? steps : steps + 1;
  for (let j = 0; j < n; j++) rows.push(base.map((p) => rotateAbout(p, o, d, (angle * j) / steps)));
  return orientOut(weldCage(gridCage(rows, closed, full)));
}

/** Sweep: a profile curve carried along a path (turned with it); `faces` along the profile, `steps` along the path. */
export function sweepCurve(profile, path, { faces = 4, steps = 6 }) {
  const closed = isLoop(profile);
  const base = resample(profile, faces, closed);
  const P = resample(path, steps, false);
  const tan = P.map((_, i) => norm(sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)])));
  const rows = [base];
  let prev = base;
  for (let i = 1; i < P.length; i++) {
    // the profile moved and turned the way the path turns (the smallest turn from the last tangent to this one)
    const ax = cross(tan[i - 1], tan[i]);
    const s = len(ax), c = dot(tan[i - 1], tan[i]);
    const ang = Math.atan2(s, c);
    const next = prev.map((p) => { let q = sub(p, P[i - 1]); if (s > 1e-12) q = rotateAbout(q, [0, 0, 0], norm(ax), ang); return add(q, P[i]); });
    rows.push(next);
    prev = next;
  }
  return orientOut(weldCage(gridCage(rows, closed)));
}

/** Loft: two or more curves joined in order, each resampled to `faces`; `steps` between each two. */
export function loftCurves(curves, { faces = 4, steps = 2 }) {
  if (curves.length < 2) throw new Error('Select two or more curves to loft between');
  const closed = isLoop(curves[0]);
  if (curves.some((c) => isLoop(c) !== closed)) throw new Error('Loft between curves that are all open or all closed');
  const rs = curves.map((c) => resample(c, faces, closed));
  // each curve turned to run the same way as the one before (and, closed, started at its nearest point)
  for (let k = 1; k < rs.length; k++) rs[k] = alignRow(rs[k - 1], rs[k], closed);
  const rows = [];
  for (let k = 0; k + 1 < rs.length; k++) for (let j = 0; j < steps; j++) rows.push(rs[k].map((p, i) => add(p, mul(sub(rs[k + 1][i], p), j / steps))));
  rows.push(rs[rs.length - 1]);
  return orientOut(weldCage(gridCage(rows, closed)));
}
function alignRow(a, b, closed) {
  const cost = (bb) => bb.reduce((s, p, i) => s + len(sub(p, a[i])), 0);
  let best = b, bc = cost(b);
  const opts = [b, b.slice().reverse()];
  for (const o of opts) {
    const shifts = closed ? o.length : 1;
    for (let s = 0; s < shifts; s++) { const r = o.slice(s).concat(o.slice(0, s)); const c = cost(r); if (c < bc - 1e-12) { bc = c; best = r; } }
  }
  return best;
}

/** Points about an axis (o, d) by angle. */
export function rotateAbout(p, o, d, a) {
  const k = norm(d), q = sub(p, o), c = Math.cos(a), s = Math.sin(a);
  return add(o, add(add(mul(q, c), mul(cross(k, q), s)), mul(k, dot(k, q) * (1 - c))));
}
export const reflect = (p, pl) => sub(p, mul(pl.n, 2 * dot(sub(p, pl.o), pl.n)));

/** Faces turned so the cage faces out where it closes round space (its signed volume positive); an open one is left. */
export function orientOut(cage) {
  if (!cage.f.length) return cage;
  if (!isClosed(cage)) return cage;
  if (signedVolume(cage) < 0) cage.f = cage.f.map((f) => f.slice().reverse());
  return cage;
}
export function signedVolume(cage) {
  let s = 0;
  for (const f of cage.f) for (let k = 1; k + 1 < f.length; k++) s += dot(cage.v[f[0]], cross(cage.v[f[k]], cage.v[f[k + 1]]));
  return s / 6;
}

// ================================================================== welding, cleaning
/** Vertices within tol of each other (tol relative to the cage's size if not given) made one. */
export function weldCage(cage, tol = null, only = null) {
  const t = tol ?? cageSize(cage) * 1e-7 + 1e-9;
  const map = cage.v.map((_, i) => i);
  const grid = new Map();
  const cell = (p) => p.map((x) => Math.round(x / (t * 4)));
  cage.v.forEach((p, i) => {
    if (only && !only.has(i)) return;
    const c = cell(p);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(`${c[0] + dx},${c[1] + dy},${c[2] + dz}`);
      if (!list) continue;
      for (const j of list) if (map[i] === i && len(sub(cage.v[j], p)) <= t) { map[i] = j; break; }
    }
    if (map[i] === i) { const key = c.join(','); if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i); }
  });
  return remap(cage, map);
}
/** Faces renumbered through map (old index -> kept index), faces that collapse dropped, then compacted. */
export function remap(cage, map) {
  const out = cloneCage(cage);
  out.f = [];
  const seen = new Set();
  for (const f of cage.f) {
    const g = [];
    for (const i of f) { const j = map[i]; if (g[g.length - 1] !== j) g.push(j); }
    while (g.length > 1 && g[0] === g[g.length - 1]) g.pop();
    if (new Set(g).size < 3 || g.length < 3) continue;
    const sig = [...g].sort((a, b) => a - b).join(',');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.f.push(g);
  }
  out.crease = (cage.crease || []).map(parseKey).map(([a, b]) => keyOf(map[a], map[b]));
  out.corners = (cage.corners || []).map((i) => map[i]);
  out.frozen = (cage.frozen || []).map((i) => map[i]);
  return compact(out);
}

// ================================================================== limit points and normals of the cage's vertices
/** Where each cage vertex lands on the smooth surface. */
export function limitPoints(cage) {
  if (!cage.f.length) return cage.v.map((p) => p.slice());
  const m = meshOf(cage);
  const s = subdivide(m);
  const L = limitPositions(s.mesh);
  return s.vp.map((i) => L[i]);
}
/** A normal at each cage vertex (the mean of its faces'). */
export function vertexNormals(cage) {
  const n = cage.v.map(() => [0, 0, 0]);
  for (const f of cage.f) { const fn = polyNormal(f.map((i) => cage.v[i])); for (const i of f) n[i] = add(n[i], fn); }
  return n.map(norm);
}

// ================================================================== point mode (Interpolate)
/** The control points that put the smooth surface through `targets` (the cage's vertices in point mode). */
export function solveControl(cage, targets, iters = 200) {
  // the limit is linear in the control points: Jacobi steps, over-relaxed (x1.6 converges in about a third of the steps)
  const start = cage.v.length === targets.length ? cage.v : targets;
  let v = start.map((p) => p.slice());
  const work = cloneCage(cage);
  const tol = cageSize(cage) * 1e-9;
  for (let it = 0; it < iters; it++) {
    work.v = v;
    const L = limitPoints(work);
    let worst = 0;
    v = v.map((p, i) => { const d = sub(targets[i], L[i]); worst = Math.max(worst, len(d)); return add(p, mul(d, 1.6)); });
    if (worst < tol) break;
  }
  return v;
}
/** Interpolate: 'point' = the surface passes through the points shown (edits move points on it); 'control' = back. */
export function setMode(cage, mode) {
  const out = cloneCage(cage);
  if (mode === 'point') { out.mode = 'point'; out.p = limitPoints(cage); }
  else { out.mode = 'control'; delete out.p; }
  return out;
}
/** The points a person drags: the control points, or in point mode the points on the surface. */
export const handles = (cage) => (cage.mode === 'point' && cage.p ? cage.p : cage.v);
/** After the handles moved: point mode solves the control points again. */
export function syncHandles(cage) {
  if (cage.mode === 'point' && cage.p) cage.v = solveControl(cage, cage.p);
  return cage;
}
/** After the cage's topology changed: point mode takes its points from the new cage. */
function refreshPoints(cage) {
  if (cage.mode === 'point') cage.p = limitPoints(cage);
  return cage;
}

// ================================================================== symmetry
/** The symmetry's transforms (not the identity): mirror = every combination of its planes, circular = each turn. */
export function symTransforms(sym) {
  if (!sym) return [];
  if (sym.kind === 'mirror') {
    const pls = sym.planes || [];
    const out = [];
    for (let m = 1; m < 1 << pls.length; m++) {
      const use = pls.filter((_, k) => m & (1 << k));
      out.push((p) => use.reduce((q, pl) => reflect(q, pl), p));
    }
    return out;
  }
  if (sym.kind === 'circular') {
    const out = [];
    for (let k = 1; k < sym.n; k++) out.push((p) => rotateAbout(p, sym.o, sym.d, (2 * Math.PI * k) / sym.n));
    return out;
  }
  return [];
}
/** For each vertex: [{ j, T }] - the vertex each symmetry transform carries it onto (where there is one). */
export function symPartners(cage, pts = handles(cage)) {
  const Ts = symTransforms(cage.sym);
  if (!Ts.length) return null;
  const tol = cageSize(cage) * 1e-5 + 1e-9;
  const grid = new Map();
  const cell = (p) => p.map((x) => Math.round(x / (tol * 8)));
  pts.forEach((p, i) => { const key = cell(p).join(','); if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i); });
  const find = (q) => {
    const c = cell(q);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of grid.get(`${c[0] + dx},${c[1] + dy},${c[2] + dz}`) || []) if (len(sub(pts[j], q)) <= tol) return j;
    }
    return -1;
  };
  return pts.map((p) => Ts.map((T) => ({ j: find(T(p)), T })).filter((x) => x.j >= 0));
}
/** How many vertices have no partner under the symmetry (0 = the cage is symmetric). */
export function asymmetric(cage) {
  const P = symPartners(cage);
  if (!P) return 0;
  const n = symTransforms(cage.sym).length;
  return P.filter((x) => x.length < n).length;
}
/**
 * After `moved` handles changed (before: the cage before the edit): each moved vertex's partners follow it through the
 * symmetry; a vertex that is its own partner (on a mirror plane, on the axis) stays on it.
 */
export function applySymmetry(before, after, moved) {
  const P = symPartners(before);
  if (!P) return after;
  const H = handles(after);
  const fixed = new Set();
  for (const i of moved) {
    for (const { j, T } of P[i]) {
      if (j === i) continue;
      if (moved.has(j) && fixed.has(j)) continue;
      H[j] = T(H[i]);
      fixed.add(j);
    }
  }
  // on a mirror plane / the axis: kept there (the mean of the point and its images)
  for (const i of moved) {
    const self = P[i].filter((x) => x.j === i);
    if (!self.length) continue;
    let s = H[i].slice();
    for (const { T } of self) s = add(s, T(H[i]));
    H[i] = mul(s, 1 / (self.length + 1));
  }
  return after;
}
/** A selection (vertices, edge keys or faces) with its mirror / circular images added. */
export function symExpand(cage, sel) {
  const P = symPartners(cage, cage.v);
  if (!P) return sel;
  const map = (i) => P[i].map((x) => x.j);
  const out = { verts: new Set(sel.verts || []), edges: new Set(sel.edges || []), faces: new Set(sel.faces || []) };
  for (const i of sel.verts || []) for (const j of map(i)) out.verts.add(j);
  const topo = topology(cage);
  for (const key of sel.edges || []) {
    const [a, b] = parseKey(key);
    for (const { j: ja, T } of P[a]) {
      const jb = P[b].find((x) => x.T === T)?.j;
      if (jb !== undefined && topo.edges.has(keyOf(ja, jb))) out.edges.add(keyOf(ja, jb));
    }
  }
  const faceBy = new Map(cage.f.map((f, fi) => [[...f].sort((x, y) => x - y).join(','), fi]));
  for (const fi of sel.faces || []) {
    const f = cage.f[fi];
    for (const { T } of P[f[0]]) {
      const img = f.map((i) => P[i].find((x) => x.T === T)?.j);
      if (img.some((x) => x === undefined)) continue;
      const g = faceBy.get(img.slice().sort((x, y) => x - y).join(','));
      if (g !== undefined) out.faces.add(g);
    }
  }
  return { verts: [...out.verts], edges: [...out.edges], faces: [...out.faces] };
}
/** Mirror - Internal / Circular - Internal: the symmetry set (the cage must already be symmetric that way). */
export function setSymmetry(cage, sym) {
  const out = cloneCage(cage);
  out.sym = sym;
  const off = asymmetric(out);
  if (off === out.v.length) throw new Error(sym.kind === 'mirror' ? 'The form is not symmetric about that plane: no vertex has a mirror image' : 'The form is not symmetric round that axis with that count');
  return { cage: out, off };
}
/** Mirror - Duplicate: the cage mirrored across a plane and joined where it touches it (open edges on the plane welded). */
export function mirrorDuplicate(cage, pl) {
  const n = cage.v.length;
  const out = cloneCage(cage);
  out.v.push(...cage.v.map((p) => reflect(p, pl)));
  out.f.push(...cage.f.map((f) => f.map((i) => i + n).reverse()));
  out.crease.push(...(cage.crease || []).map(parseKey).map(([a, b]) => keyOf(a + n, b + n)));
  out.corners.push(...(cage.corners || []).map((i) => i + n));
  out.frozen.push(...(cage.frozen || []).map((i) => i + n));
  const tol = cageSize(cage) * 1e-5 + 1e-9;
  const onPlane = new Set();
  cage.v.forEach((p, i) => { if (Math.abs(dot(sub(p, pl.o), pl.n)) <= tol) { onPlane.add(i); onPlane.add(i + n); } });
  let w = weldCage(out, tol, onPlane);
  w.sym = { kind: 'mirror', planes: [...(cage.sym?.kind === 'mirror' ? cage.sym.planes : []), pl] };
  w = orientOut(w);
  return refreshPoints(w);
}
/** Circular - Duplicate: n copies round an axis, joined where they touch. */
export function circularDuplicate(cage, o, d, n) {
  n = Math.max(2, Math.round(n));
  const out = cloneCage(cage);
  const m = cage.v.length;
  for (let k = 1; k < n; k++) {
    out.v.push(...cage.v.map((p) => rotateAbout(p, o, d, (2 * Math.PI * k) / n)));
    out.f.push(...cage.f.map((f) => f.map((i) => i + k * m)));
    out.crease.push(...(cage.crease || []).map(parseKey).map(([a, b]) => keyOf(a + k * m, b + k * m)));
  }
  let w = weldCage(out, cageSize(cage) * 1e-5 + 1e-9);
  w.sym = { kind: 'circular', o, d: norm(d), n };
  w = orientOut(w);
  return refreshPoints(w);
}
export function clearSymmetry(cage) { const out = cloneCage(cage); out.sym = null; return out; }

// ================================================================== selection helpers
/** Every face, vertex and edge a selection touches, as vertex indices. */
export function selVerts(cage, sel) {
  const out = new Set(sel.verts || []);
  for (const key of sel.edges || []) for (const i of parseKey(key)) out.add(i);
  for (const fi of sel.faces || []) for (const i of cage.f[fi] || []) out.add(i);
  return out;
}

/** The edge loop through an edge (across four-edge vertices; along open edges at the border). */
export function edgeLoop(cage, key) {
  const topo = topology(cage);
  const kinds = classify({ ...cage, crease: new Set() }, topo);
  const out = new Set([key]);
  const walk = (a, b) => {
    for (let guard = 0; guard < cage.v.length + 2; guard++) {
      const e0 = topo.edges.get(keyOf(a, b));
      const facesAB = new Set(e0.faces);
      const nexts = topo.vedges[b].filter((k) => k !== keyOf(a, b));
      let next = null;
      if (e0.faces.length === 1) {
        // along the border: the other open edge at b, where b has three edges
        const open = nexts.filter((k) => topo.edges.get(k).faces.length === 1);
        if (open.length === 1 && kinds[b].n === 3) next = open[0];
      } else if (kinds[b].n === 4 && topo.vfaces[b].length === 4) {
        const cands = nexts.filter((k) => !topo.edges.get(k).faces.some((fi) => facesAB.has(fi)));
        if (cands.length === 1) next = cands[0];
      }
      if (!next || out.has(next)) return;
      out.add(next);
      const [x, y] = parseKey(next);
      a = b; b = x === b ? y : x;
    }
  };
  const [a, b] = parseKey(key);
  walk(a, b); walk(b, a);
  return [...out];
}

/** The edge ring through an edge (the opposite edge of each four-sided face, face after face). */
export function edgeRing(cage, key) {
  const topo = topology(cage);
  const out = [key];
  const seen = new Set([key]);
  const walk = (k, fromFace) => {
    for (let guard = 0; guard < cage.f.length + 2; guard++) {
      const e = topo.edges.get(k);
      const fi = e.faces.find((x) => x !== fromFace);
      if (fi === undefined || cage.f[fi].length !== 4) return;
      const f = cage.f[fi];
      const [a] = parseKey(k);
      const ka = f.indexOf(a);
      const kb = f.indexOf(e.a === a ? e.b : e.a);
      // the opposite side: the two corners that are neither end of this edge
      const rest = [0, 1, 2, 3].filter((q) => q !== ka && q !== kb).map((q) => f[q]);
      const opp = keyOf(rest[0], rest[1]);
      if (seen.has(opp)) return;
      seen.add(opp); out.push(opp);
      k = opp; fromFace = fi;
    }
  };
  const e = topo.edges.get(key);
  walk(key, e.faces[0] ?? -1);
  if (e.faces.length > 1) walk(key, e.faces[1]);
  else walk(key, -1);
  return out;
}

/** The faces in a row across an edge of a face (both ways), as Select Loop picks them for a face. */
export function faceLoop(cage, fi, key) {
  const topo = topology(cage);
  const ring = edgeRing(cage, key);
  const faces = new Set();
  for (const k of ring) for (const g of topo.edges.get(k).faces) if (cage.f[g].length === 4) faces.add(g);
  // keep the faces whose two ring edges are both in the ring (a row, not every face touching it)
  const R = new Set(ring);
  const row = [...faces].filter((g) => { const f = cage.f[g]; let n = 0; for (let q = 0; q < 4; q++) if (R.has(keyOf(f[q], f[(q + 1) % 4]))) n++; return n >= 2; });
  if (!row.includes(fi)) row.push(fi);
  return row;
}

/** Grow: what touches the selection added (vertices: their neighbors; edges: edges sharing a vertex; faces: faces sharing a vertex). */
export function growSel(cage, sel) {
  const topo = topology(cage);
  const V = selVerts(cage, sel);
  const out = { verts: new Set(sel.verts || []), edges: new Set(sel.edges || []), faces: new Set(sel.faces || []) };
  if (sel.verts?.length) for (const i of sel.verts) for (const k of topo.vedges[i]) for (const j of parseKey(k)) out.verts.add(j);
  if (sel.edges?.length) for (const key of sel.edges) for (const i of parseKey(key)) for (const k of topo.vedges[i]) out.edges.add(k);
  if (sel.faces?.length) for (const i of selVerts(cage, { faces: sel.faces })) for (const g of topo.vfaces[i]) out.faces.add(g);
  void V;
  return { verts: [...out.verts], edges: [...out.edges], faces: [...out.faces] };
}
/** Shrink: the border of the selection taken off. */
export function shrinkSel(cage, sel) {
  const topo = topology(cage);
  const out = { verts: [], edges: [], faces: [] };
  const sv = new Set(sel.verts || []);
  out.verts = [...sv].filter((i) => topo.vedges[i].every((k) => parseKey(k).every((j) => sv.has(j))));
  const se = new Set(sel.edges || []);
  out.edges = [...se].filter((key) => parseKey(key).every((i) => topo.vedges[i].every((k) => se.has(k))));
  const sf = new Set(sel.faces || []);
  out.faces = [...sf].filter((fi) => cage.f[fi].every((i) => topo.vfaces[i].every((g) => sf.has(g))));
  return out;
}

// ================================================================== Edit Form: moves with soft falloff
/**
 * Moves the handles of `ids` by xf(p) (a function of the point), with soft modification: other handles within
 * `soft.radius` of the nearest moved one follow by a smooth falloff (1 at the selection, 0 at the radius). Frozen
 * vertices stay. Symmetry carries the move to the mirror / circular images. Returns the new cage.
 */
export function transformVerts(cage, ids, xf, soft = null) {
  const out = cloneCage(cage);
  const H = handles(out), H0 = handles(cage);
  const frozen = new Set(cage.frozen || []);
  const sel = new Set([...ids].filter((i) => !frozen.has(i)));
  const moved = new Set();
  for (const i of sel) { H[i] = xf(H0[i], 1); moved.add(i); }
  if (soft && soft.radius > 0) {
    const pts = [...sel].map((i) => H0[i]);
    H0.forEach((p, i) => {
      if (sel.has(i) || frozen.has(i)) return;
      let d = Infinity;
      for (const q of pts) d = Math.min(d, len(sub(p, q)));
      if (d >= soft.radius) return;
      const t = d / soft.radius;
      const w = soft.type === 'linear' ? 1 - t : (1 - t) * (1 - t) * (1 + 2 * t);
      const q = xf(H0[i], 1);
      H[i] = add(H0[i], mul(sub(q, H0[i]), w));
      moved.add(i);
    });
  }
  applySymmetry(cage, out, moved);
  return syncHandles(out);
}
/** A move, a turn (about an axis through a point) and a scale about a point, as point functions. */
export const moveBy = (d) => (p) => add(p, d);
export const turnBy = (o, axis, a) => (p) => rotateAbout(p, o, axis, a);
export const scaleBy = (o, s) => (p) => add(o, (Array.isArray(s) ? [0, 1, 2].map((k) => (p[k] - o[k]) * s[k]) : mul(sub(p, o), s)));

// ================================================================== extrude faces / edges (Alt-drag)
/** Faces pulled out: each picked region's faces on new vertices, walls round the region. -> { cage, verts (the new ones) } */
export function extrudeFaces(cage, faces) {
  if (!faces.length) throw new Error('Select faces to extrude');
  const topo = topology(cage);
  const S = new Set(faces);
  const out = cloneCage(cage);
  const dup = new Map();
  const dv = (i) => { if (!dup.has(i)) { dup.set(i, out.v.length); out.v.push(cage.v[i].slice()); } return dup.get(i); };
  for (const fi of S) out.f[fi] = cage.f[fi].map(dv);
  for (const fi of S) {
    const f = cage.f[fi];
    for (let k = 0; k < f.length; k++) {
      const a = f[k], b = f[(k + 1) % f.length];
      const e = topo.edges.get(keyOf(a, b));
      if (e.faces.every((g) => S.has(g))) continue;
      out.f.push([a, b, dup.get(b), dup.get(a)]);
    }
  }
  const { cage: c2, map } = compactMap(out);
  return { cage: refreshPoints(c2), verts: [...dup.values()].map((i) => map.get(i)) };
}
/** Open edges pulled out: a strip of new faces on new vertices. -> { cage, verts } */
export function extrudeEdges(cage, edges) {
  if (!edges.length) throw new Error('Select open edges to extrude');
  const topo = topology(cage);
  const out = cloneCage(cage);
  const dup = new Map();
  const dv = (i) => { if (!dup.has(i)) { dup.set(i, out.v.length); out.v.push(cage.v[i].slice()); } return dup.get(i); };
  for (const key of edges) {
    const e = topo.edges.get(key);
    if (!e || e.faces.length !== 1) throw new Error('Alt-drag pulls out open edges (an edge with a face on one side only) or faces');
    const f = cage.f[e.faces[0]];
    const k = f.indexOf(e.a);
    const [a, b] = f[(k + 1) % f.length] === e.b ? [e.a, e.b] : [e.b, e.a];
    out.f.push([b, a, dv(a), dv(b)]);
  }
  return { cage: refreshPoints(out), verts: [...dup.values()] };
}

// ================================================================== Insert Edge, Insert Point, Subdivide
/** Split edges at fractions: splits = [{ key, from (the end t is measured from), t }]; faces using an edge get its point. */
function splitEdges(cage, splits) {
  const out = cloneCage(cage);
  const at = new Map();
  const crease = new Set(out.crease);
  for (const s of splits) {
    if (at.has(s.key)) continue;
    const [a, b] = parseKey(s.key);
    const from = s.from ?? a, to = from === a ? b : a;
    const m = out.v.length;
    out.v.push(add(cage.v[from], mul(sub(cage.v[to], cage.v[from]), s.t)));
    at.set(s.key, m);
    if (crease.has(s.key)) { crease.delete(s.key); crease.add(keyOf(a, m)); crease.add(keyOf(m, b)); }
  }
  out.crease = [...crease];
  out.f = out.f.map((f) => {
    const g = [];
    for (let k = 0; k < f.length; k++) {
      g.push(f[k]);
      const m = at.get(keyOf(f[k], f[(k + 1) % f.length]));
      if (m !== undefined) g.push(m);
    }
    return g;
  });
  return { cage: out, at };
}
/** A face split in two between two of its vertices. */
function splitFace(cage, fi, p, q) {
  const f = cage.f[fi];
  const i = f.indexOf(p), j = f.indexOf(q);
  if (i < 0 || j < 0 || i === j) throw new Error('Both points must be on the same face');
  const a = [], b = [];
  for (let k = i; ; k = (k + 1) % f.length) { a.push(f[k]); if (k === j) break; }
  for (let k = j; ; k = (k + 1) % f.length) { b.push(f[k]); if (k === i) break; }
  if (a.length < 3 || b.length < 3) throw new Error('The points are next to each other on the face: pick points across it');
  cage.f.splice(fi, 1, a, b);
}

/** Insert Edge: a new edge loop across the ring of each picked edge, at `t` (0..1) along the ring's edges. */
export function insertEdge(cage, edges, t = 0.5) {
  if (!edges.length) throw new Error('Select an edge across which to insert the new edge');
  if (!(t > 0 && t < 1)) throw new Error('Location runs between 0 and 1 (not at either end)');
  let cur = cloneCage(cage);
  const done = new Set();
  for (const key0 of edges) {
    if (done.has(key0)) continue;
    const ring = edgeRing(cur, key0);
    ring.forEach((k) => done.add(k));
    cur = insertAcrossRing(cur, ring, t);
  }
  return refreshPoints(cur);
}
function insertAcrossRing(cage, ring, t) {
  const topo = topology(cage);
  // the end each ring edge's t is measured from: the same side of the loop all the way along
  const from = new Map();
  const R = new Set(ring);
  const [a0] = parseKey(ring[0]);
  from.set(ring[0], a0);
  const queue = [ring[0]];
  while (queue.length) {
    const k = queue.shift();
    const side = from.get(k);
    for (const fi of topo.edges.get(k).faces) {
      const f = cage.f[fi];
      if (f.length !== 4) continue;
      const ks = f.indexOf(side);
      const other = parseKey(k).find((x) => x !== side);
      const ko = f.indexOf(other);
      const sideNext = f[(ks + (f[(ks + 1) % 4] === other ? 3 : 1)) % 4];
      const opp = keyOf(f[(ks + 2) % 4], f[(ko + 2) % 4]);
      if (!R.has(opp) || from.has(opp)) continue;
      from.set(opp, sideNext);
      queue.push(opp);
    }
  }
  const { cage: c2, at } = splitEdges(cage, ring.map((k) => ({ key: k, from: from.get(k), t })));
  // each four-sided face of the ring (now six-sided) split between its two new points
  for (let guard = 0; guard < ring.length * 2; guard++) {
    const fi = c2.f.findIndex((f) => f.filter((x) => [...at.values()].includes(x)).length === 2 && f.length === 6);
    if (fi < 0) break;
    const pts = c2.f[fi].filter((x) => [...at.values()].includes(x));
    splitFace(c2, fi, pts[0], pts[1]);
  }
  return c2;
}

/**
 * Insert Point: points on edges (or vertices) joined in order by new edges across the faces between them:
 * points = [{ edge: key, t } | { vertex: i }] (t along the edge from its lower-numbered end).
 */
export function insertPoints(cage, points) {
  if (points.length < 2) throw new Error('Pick at least two points on edges of one face to join with a new edge');
  let { cage: cur, at } = splitEdges(cage, points.filter((p) => p.edge).map((p) => ({ key: p.edge, t: p.t })));
  const ids = points.map((p) => (p.edge ? at.get(p.edge) : p.vertex));
  for (let k = 0; k + 1 < ids.length; k++) {
    const p = ids[k], q = ids[k + 1];
    const fi = cur.f.findIndex((f) => f.includes(p) && f.includes(q) && !hasEdge(f, p, q));
    if (fi < 0) throw new Error(`Points ${k + 1} and ${k + 2} are not on the same face`);
    splitFace(cur, fi, p, q);
  }
  return refreshPoints(cur);
}
const hasEdge = (f, p, q) => f.some((x, k) => (x === p && f[(k + 1) % f.length] === q) || (x === q && f[(k + 1) % f.length] === p));

/** Subdivide: 'simple' = picked faces each cut in four (n-gons in n); 'exact' = the whole form one step finer, its shape kept. */
export function subdivideFaces(cage, faces, mode = 'simple') {
  if (mode === 'exact') {
    const m = meshOf(cage);
    const s = subdivide(m);
    const out = { ...cloneCage(cage), v: s.mesh.v, f: s.mesh.f, crease: [...s.mesh.crease], corners: [...s.mesh.corners] };
    out.frozen = (cage.frozen || []).map((i) => s.vp[i]);
    return refreshPoints(out);
  }
  if (!faces.length) throw new Error('Select faces to subdivide');
  const S = new Set(faces);
  const keys = new Set();
  for (const fi of S) { const f = cage.f[fi]; for (let k = 0; k < f.length; k++) keys.add(keyOf(f[k], f[(k + 1) % f.length])); }
  const { cage: c2, at } = splitEdges(cage, [...keys].map((k) => ({ key: k, t: 0.5 })));
  const out = cloneCage(c2);
  out.f = [];
  const mids = new Set(at.values());
  c2.f.forEach((f, fi) => {
    if (!S.has(fi)) { out.f.push(f); return; }
    const c = out.v.length;
    out.v.push(avg(cage.f[fi].map((i) => cage.v[i])));
    // the face's corners (not its new midpoints): one quad each
    for (let k = 0; k < f.length; k++) {
      if (mids.has(f[k])) continue;
      out.f.push([f[k], f[(k + 1) % f.length], c, f[(k - 1 + f.length) % f.length]]);
    }
  });
  return refreshPoints(out);
}

// ================================================================== Bridge, Fill Hole
/** The open edges as chains: [{ verts: [...], closed }], each chain in the direction of its faces' borders. */
export function chainsOf(cage, keys) {
  const topo = topology(cage);
  const next = new Map(), prevOf = new Map();
  for (const key of keys) {
    const e = topo.edges.get(key);
    if (!e) continue;
    // the direction the edge runs in its face (an open edge has one)
    let [a, b] = [e.a, e.b];
    if (e.faces.length) { const f = cage.f[e.faces[0]]; const k = f.indexOf(e.a); if (f[(k + 1) % f.length] !== e.b) [a, b] = [e.b, e.a]; }
    next.set(a, b); prevOf.set(b, a);
  }
  const seen = new Set();
  const out = [];
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    let s = start;
    while (prevOf.has(s) && prevOf.get(s) !== start && !seen.has(prevOf.get(s))) s = prevOf.get(s);
    const verts = [s];
    seen.add(s);
    let cur = s, closed = false;
    while (next.has(cur)) {
      const n = next.get(cur);
      if (n === s) { closed = true; break; }
      if (seen.has(n)) break;
      verts.push(n); seen.add(n); cur = n;
    }
    out.push({ verts, closed });
  }
  return out;
}
/** The open-edge loop through an open edge. */
export function borderLoop(cage, key) {
  const open = openEdges(cage);
  const topo = topology(cage);
  const set = new Set(open);
  if (!set.has(key)) throw new Error('Select an open edge (the edge of a hole or of an open form)');
  const loop = new Set([key]);
  const stack = [key];
  while (stack.length) {
    const k = stack.pop();
    for (const v of parseKey(k)) for (const k2 of topo.vedges[v]) if (set.has(k2) && !loop.has(k2)) { loop.add(k2); stack.push(k2); }
  }
  return [...loop];
}

/** Bridge: two runs of open edges (or two sets of faces, taken out first) joined by `segments` rows of faces. */
export function bridge(cage, sideA, sideB, segments = 1) {
  let cur = cloneCage(cage);
  const asEdges = (side) => {
    if (side.faces?.length) {
      const topo = topology(cur);
      const S = new Set(side.faces);
      const keys = [];
      for (const fi of S) { const f = cur.f[fi]; for (let k = 0; k < f.length; k++) { const key = keyOf(f[k], f[(k + 1) % f.length]); if (topo.edges.get(key).faces.filter((g) => S.has(g)).length === 1) keys.push(key); } }
      return keys;
    }
    return side.edges || [];
  };
  const ea = asEdges(sideA), eb = asEdges(sideB);
  const drop = new Set([...(sideA.faces || []), ...(sideB.faces || [])]);
  if (drop.size) cur.f = cur.f.filter((_, fi) => !drop.has(fi));
  const ca = chainsOf(cur, ea), cb = chainsOf(cur, eb);
  if (ca.length !== 1 || cb.length !== 1) throw new Error('Each side must be one run of open edges (or one patch of faces)');
  const A = ca[0], B = cb[0];
  if (A.closed !== B.closed) throw new Error('Bridge a closed loop to a closed loop, or an open run to an open run');
  if (A.verts.length !== B.verts.length) throw new Error(`The two sides have ${A.verts.length} and ${B.verts.length} points: they need the same number (Insert Edge or Insert Point on the shorter side)`);
  // A runs the way its faces' borders do; the bridge's faces run A backward, so B (to stay one way round) pairs with B reversed
  const n = A.verts.length;
  const bRev = B.verts.slice().reverse();
  let best = null;
  for (let s = 0; s < (A.closed ? n : 1); s++) {
    const bb = A.closed ? bRev.slice(s).concat(bRev.slice(0, s)) : bRev;
    const c = A.verts.reduce((acc, i, k) => acc + len(sub(cur.v[i], cur.v[bb[k]])), 0);
    if (!best || c < best.c) best = { c, bb };
  }
  const bb = best.bb;
  segments = Math.max(1, Math.round(segments));
  const rows = [A.verts];
  for (let r = 1; r < segments; r++) {
    const row = A.verts.map((i, k) => { cur.v.push(add(cur.v[i], mul(sub(cur.v[bb[k]], cur.v[i]), r / segments))); return cur.v.length - 1; });
    rows.push(row);
  }
  rows.push(bb);
  for (let r = 0; r < segments; r++) {
    const R0 = rows[r], R1 = rows[r + 1];
    for (let k = 0; k < (A.closed ? n : n - 1); k++) {
      const k1 = (k + 1) % n;
      cur.f.push([R0[k1], R0[k], R1[k], R1[k1]]);
    }
  }
  cur = compact(cur);
  return refreshPoints(cur);
}

/** Fill Hole: the hole round an open edge closed: 'star' (quads to a new center point) or 'collapse' (one face). */
export function fillHole(cage, key, mode = 'star') {
  const loop = borderLoop(cage, key);
  const ch = chainsOf(cage, loop);
  if (ch.length !== 1 || !ch[0].closed) throw new Error('The open edges round that hole do not close into one loop');
  const ring = ch[0].verts.slice().reverse(); // the new faces run the hole's border backward
  const out = cloneCage(cage);
  if (mode === 'collapse' || ring.length <= 4) out.f.push(ring);
  else {
    const c = out.v.length;
    out.v.push(avg(ring.map((i) => cage.v[i])));
    out.f.push(...capFaces(c, ring));
  }
  return refreshPoints(out);
}

// ================================================================== Weld / Unweld, Crease
/** Weld Vertices: 'midpoint' = the picked vertices made one at their middle; 'vertex' = onto the last picked; 'tolerance' = those within tol. */
export function weldVertices(cage, ids, mode = 'midpoint', tol = 0.01) {
  if (ids.length < 2) throw new Error('Select two or more vertices to weld');
  const map = cage.v.map((_, i) => i);
  const out = cloneCage(cage);
  if (mode === 'tolerance') {
    const S = new Set(ids);
    const w = weldCage(out, tol, S);
    if (w.v.length === cage.v.length) throw new Error('No two of the picked vertices are within the tolerance');
    return refreshPoints(w);
  }
  const keep = mode === 'vertex' ? ids[ids.length - 1] : ids[0];
  const p = mode === 'vertex' ? cage.v[keep].slice() : avg(ids.map((i) => cage.v[i]));
  out.v[keep] = p;
  for (const i of ids) map[i] = keep;
  return refreshPoints(remap(out, map));
}

/** Unweld Edges: the picked edges cut open (each side's faces get vertices of their own along them). */
export function unweldEdges(cage, edges) {
  if (!edges.length) throw new Error('Select edges to unweld');
  const out = splitAlong(cage, new Set(edges)).cage;
  if (out.v.length === cage.v.length) throw new Error('The edges picked do not cut the form open: pick a loop of edges (double-click an edge), or edges that run to an open edge');
  return refreshPoints(out);
}
/** Faces round each vertex of `cut` edges put in fans (faces joined across edges not cut); each fan after the first gets a copy. */
function splitAlong(cage, cut) {
  const topo = topology(cage);
  const out = cloneCage(cage);
  const verts = new Set();
  for (const k of cut) for (const i of parseKey(k)) verts.add(i);
  const fansOf = new Map();
  for (const i of verts) {
    const faces = topo.vfaces[i];
    const seen = new Set(), fans = [];
    for (const f0 of faces) {
      if (seen.has(f0)) continue;
      const fan = [];
      const stack = [f0];
      seen.add(f0);
      while (stack.length) {
        const fi = stack.pop();
        fan.push(fi);
        const f = cage.f[fi], k = f.indexOf(i);
        for (const nb of [f[(k + 1) % f.length], f[(k - 1 + f.length) % f.length]]) {
          const key = keyOf(i, nb);
          if (cut.has(key)) continue;
          for (const g of topo.edges.get(key).faces) if (!seen.has(g) && topo.vfaces[i].includes(g)) { seen.add(g); stack.push(g); }
        }
      }
      fans.push(fan);
    }
    fansOf.set(i, fans);
    for (let n = 1; n < fans.length; n++) {
      const c = out.v.length;
      out.v.push(cage.v[i].slice());
      for (const fi of fans[n]) out.f[fi] = out.f[fi].map((x) => (x === i ? c : x));
      if ((cage.frozen || []).includes(i)) out.frozen.push(c);
    }
  }
  return { cage: out, fansOf };
}

/** Crease (or Uncrease): edges made sharp; vertices made sharp points. */
export function setCrease(cage, { edges = [], verts = [] }, on = true) {
  if (!edges.length && !verts.length) throw new Error(on ? 'Select edges or vertices to crease' : 'Select edges or vertices to uncrease');
  const out = cloneCage(cage);
  const c = new Set(out.crease), k = new Set(out.corners);
  for (const e of edges) { if (on) c.add(e); else c.delete(e); }
  for (const v of verts) { if (on) k.add(v); else k.delete(v); }
  // uncreasing a vertex takes the creases off its edges too
  if (!on) for (const v of verts) for (const e of [...c]) if (parseKey(e).includes(v)) c.delete(e);
  out.crease = [...c]; out.corners = [...k];
  return out;
}

// ================================================================== Bevel Edge, Slide Edge
/** Each vertex on a chain of picked edges: its two sides (the fans of faces either side) and the point each side slides toward. */
function chainSides(cage, edges) {
  const topo = topology(cage);
  const cut = new Set(edges);
  for (const key of cut) {
    const e = topo.edges.get(key);
    if (!e) throw new Error('An edge picked is gone');
    if (e.faces.length !== 2) throw new Error('Pick edges with a face on each side (not open edges)');
  }
  const count = new Map();
  for (const key of cut) for (const i of parseKey(key)) count.set(i, (count.get(i) || 0) + 1);
  for (const [i, n] of count) if (n > 2) throw new Error(`Vertex ${i} has ${n} of the picked edges: pick edges that run in chains`);
  const { fansOf } = splitAlong(cage, cut);
  // a fan's direction: the mean of its edges at the vertex that are not cut
  const sides = new Map();
  for (const [i, fans] of fansOf) {
    const s = fans.map((fan) => {
      const nb = new Set();
      for (const fi of fan) { const f = cage.f[fi], k = f.indexOf(i); for (const x of [f[(k + 1) % f.length], f[(k - 1 + f.length) % f.length]]) if (!cut.has(keyOf(i, x))) nb.add(x); }
      return { fan, toward: nb.size ? avg([...nb].map((x) => cage.v[x])) : cage.v[i] };
    });
    sides.set(i, s);
  }
  return { sides, cut, topo };
}

/** Bevel Edge: each picked edge (chain) opened into a strip of faces, its sides `t` (0..1) of the way to the next edges. */
export function bevelEdges(cage, edges, t = 0.25, segments = 1) {
  if (!edges.length) throw new Error('Select edges to bevel');
  if (!(t > 0 && t < 1)) throw new Error('Location runs between 0 and 1');
  segments = Math.max(1, Math.round(segments));
  const { sides, cut } = chainSides(cage, edges);
  const out = cloneCage(cage);
  const copy = new Map(); // `${vertex}:${face}` -> its new vertex
  const column = new Map(); // vertex -> [side 1's copy, the points between, side 2's copy] (across the strip)
  const topo0 = topology(cage);
  const count = new Map();
  for (const k of cut) for (const x of parseKey(k)) count.set(x, (count.get(x) || 0) + 1);
  const runEnds = new Set();
  const quad = (P0, P1, P2, u) => add(add(mul(P0, (1 - u) * (1 - u)), mul(P1, 2 * u * (1 - u))), mul(P2, u * u));
  for (const [i, s] of sides) {
    if (s.length < 2) {
      for (const side of s) for (const fi of side.fan) copy.set(`${i}:${fi}`, i);
      column.set(i, null);
      // the end of a run: the strip narrows to the vertex - a point on the next edge of each of its two faces (the
      // face across that edge takes the point too), the strip's end closed with a fan of three-sided faces
      const key = count.get(i) === 1 ? [...cut].find((k) => parseKey(k).includes(i)) : null;
      if (!key) continue;
      const e = topo0.edges.get(key);
      const b = e.a === i ? e.b : e.a;
      const pts = e.faces.map((fi) => {
        const f = cage.f[fi], q = f.indexOf(i), n = f.length;
        const d = f[(q + 1) % n] === b ? f[(q - 1 + n) % n] : f[(q + 1) % n];
        const c = out.v.length;
        out.v.push(add(cage.v[i], mul(sub(cage.v[d], cage.v[i]), t)));
        out.f[fi] = out.f[fi].map((x) => (x === i ? c : x));
        copy.set(`${i}:${fi}`, c);
        for (const g of topo0.edges.get(keyOf(i, d)).faces) {
          if (g === fi) continue;
          const h = out.f[g], qi = h.indexOf(i), qd = h.indexOf(d);
          if (qi < 0 || qd < 0) continue;
          if ((qi + 1) % h.length === qd) h.splice(qi + 1, 0, c); else h.splice(qd + 1, 0, c);
        }
        return c;
      });
      const col = [pts[0]];
      for (let k = 1; k < segments; k++) { out.v.push(quad(out.v[pts[0]], cage.v[i], out.v[pts[1]], k / segments)); col.push(out.v.length - 1); }
      col.push(pts[1]);
      column.set(i, col);
      runEnds.add(i);
      continue;
    }
    const ends = s.slice(0, 2).map((side) => {
      const c = out.v.length;
      out.v.push(add(cage.v[i], mul(sub(side.toward, cage.v[i]), t)));
      for (const fi of side.fan) { copy.set(`${i}:${fi}`, c); out.f[fi] = out.f[fi].map((x) => (x === i ? c : x)); }
      return c;
    });
    // the points between the two sides round the old corner (a quadratic through it: a rounded bevel)
    const col = [ends[0]];
    for (let k = 1; k < segments; k++) {
      const u = k / segments, P0 = out.v[ends[0]], P2 = out.v[ends[1]], P1 = cage.v[i];
      out.v.push(add(add(mul(P0, (1 - u) * (1 - u)), mul(P1, 2 * u * (1 - u))), mul(P2, u * u)));
      col.push(out.v.length - 1);
    }
    col.push(ends[1]);
    column.set(i, col);
  }
  const topo = topology(cage);
  // a column read from the side that holds face fi
  const colFrom = (i, fi) => {
    const col = column.get(i);
    if (!col) return new Array(segments + 1).fill(i);
    return copy.get(`${i}:${fi}`) === col[0] ? col : col.slice().reverse();
  };
  for (const key of cut) {
    const e = topo.edges.get(key);
    const [f1, f2] = e.faces;
    const runs = (fi, a, b) => { const f = cage.f[fi], k = f.indexOf(a); return f[(k + 1) % f.length] === b; };
    const [a, b] = runs(f1, e.a, e.b) ? [e.a, e.b] : [e.b, e.a];
    // F1 runs a -> b: the strip runs A from F1's side to F2's, then B back
    const A = colFrom(a, f1), B = colFrom(b, f1);
    for (let k = 0; k < segments; k++) {
      const face = [A[k], A[k + 1], B[k + 1], B[k]].filter((x, q, arr) => x !== arr[(q + 3) % 4]);
      if (new Set(face).size >= 3) out.f.push(face);
      // the ends of a run: closed back to the old vertex
      if (runEnds.has(a)) out.f.push([a, A[k + 1], A[k]]);
      if (runEnds.has(b)) out.f.push([b, B[k], B[k + 1]]);
    }
    void f2;
  }
  out.crease = out.crease.filter((k) => !cut.has(k));
  return refreshPoints(compact(out));
}

/** Runs of edges (any edges) as paths of vertices, in order: [{ verts, closed }]. */
export function pathsOf(keys) {
  const adj = new Map();
  for (const key of keys) { const [a, b] = parseKey(key); for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, []); adj.get(x).push(y); } }
  const used = new Set(), out = [];
  const ends = [...adj.keys()].filter((v) => adj.get(v).length === 1);
  const starts = [...ends, ...adj.keys()];
  for (const s of starts) {
    if (adj.get(s).every((y) => used.has(keyOf(s, y)))) continue;
    const verts = [s];
    let cur = s, closed = false;
    for (;;) {
      const nx = adj.get(cur).find((y) => !used.has(keyOf(cur, y)));
      if (nx === undefined) break;
      used.add(keyOf(cur, nx));
      if (nx === s) { closed = true; break; }
      verts.push(nx); cur = nx;
    }
    out.push({ verts, closed });
  }
  return out;
}

/** Slide Edge: the vertices of the picked edges moved toward the next edges on one side (s > 0) or the other (s < 0). */
export function slideEdges(cage, edges, s) {
  if (!edges.length) throw new Error('Select edges to slide');
  if (!(Math.abs(s) <= 1)) throw new Error('Slide runs from -1 to 1');
  const { sides } = chainSides(cage, edges);
  const out = cloneCage(cage);
  // side 1 = the side of the faces each run goes forward in (the same side all along a run)
  for (const ch of pathsOf(edges)) {
    ch.verts.forEach((i, k) => {
      const sd = sides.get(i);
      if (!sd || sd.length < 2) return;
      const fwd = k + 1 < ch.verts.length || ch.closed;
      const j = fwd ? ch.verts[(k + 1) % ch.verts.length] : ch.verts[k - 1];
      const holds = (side) => side.fan.some((fi) => { const f = cage.f[fi], q = f.indexOf(i); return fwd ? f[(q + 1) % f.length] === j : f[(q - 1 + f.length) % f.length] === j; });
      const s1 = sd.find(holds) || sd[0], s2 = sd.find((x) => x !== s1);
      const target = s >= 0 ? s1.toward : s2.toward;
      out.v[i] = add(cage.v[i], mul(sub(target, cage.v[i]), Math.abs(s)));
    });
  }
  return refreshPoints(out);
}

// ================================================================== Pull, Flatten, Match
/** Pull: vertices onto a target (closest(p) -> the nearest point of it); 'vertex' = the control points, 'surface' = the surface's points. */
export function pullTo(cage, ids, closest, mode = 'vertex') {
  if (!ids.length) throw new Error('Select vertices (or faces) to pull');
  const out = cloneCage(cage);
  const frozen = new Set(cage.frozen || []);
  const S = [...ids].filter((i) => !frozen.has(i));
  if (mode === 'vertex') { for (const i of S) out.v[i] = closest(cage.v[i]); }
  else {
    for (let it = 0; it < 60; it++) {
      const L = limitPoints(out);
      let worst = 0;
      for (const i of S) { const d = sub(closest(L[i]), L[i]); worst = Math.max(worst, len(d)); out.v[i] = add(out.v[i], d); }
      if (worst < 1e-7) break;
    }
  }
  if (out.mode === 'point') out.p = limitPoints(out);
  return out;
}

/** Flatten: the picked vertices onto one plane (the one given, else the plane that fits them best). */
export function flatten(cage, ids, plane = null) {
  if (ids.length < 3 && !plane) throw new Error('Select three or more vertices (or faces) to flatten');
  const pl = plane || fitPlane(ids.map((i) => handles(cage)[i]));
  return transformVerts(cage, ids, (p) => sub(p, mul(pl.n, dot(sub(p, pl.o), pl.n))));
}
/** The plane closest to points (through their middle, its normal the direction they spread least in). */
export function fitPlane(pts) {
  const o = avg(pts);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const d = sub(p, o); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += d[a] * d[b]; }
  // the smallest eigenvector by inverse iteration on (C + eps I)
  let n = [0.3, 0.5, 0.8];
  const eps = 1e-9 * (C[0][0] + C[1][1] + C[2][2] + 1e-12);
  const M = C.map((r, a) => r.map((x, b) => x + (a === b ? eps : 0)));
  for (let it = 0; it < 50; it++) n = norm(solve3(M, n));
  return { o, n };
}
function solve3(M, b) {
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-300) return b;
  return [0, 1, 2].map((c) => det(M.map((r, i) => r.map((x, j) => (j === c ? b[i] : x)))) / D);
}

/** Match: a run of open edges laid onto a target curve (its points spread along it by length). */
export function matchTo(cage, edges, target) {
  const ch = chainsOf(cage, edges);
  if (ch.length !== 1) throw new Error('Select one run of open edges to match');
  const run = ch[0];
  if (!target || target.length < 2) throw new Error('Select the curve or edge to match to');
  const closed = run.closed;
  const pts = resample(target, closed ? run.verts.length : run.verts.length - 1, closed);
  const H = handles(cage);
  const fwd = run.verts.reduce((s, i, k) => s + len(sub(H[i], pts[k])), 0);
  const back = run.verts.reduce((s, i, k) => s + len(sub(H[i], pts[pts.length - 1 - k])), 0);
  const P = back < fwd ? pts.slice().reverse() : pts;
  const out = cloneCage(cage);
  const Ho = handles(out);
  run.verts.forEach((i, k) => { Ho[i] = P[k]; });
  return syncHandles(out);
}

// ================================================================== Thicken, Freeze, Make Uniform, Make Quads, Repair
/** Thicken: an open form given a thickness (a copy offset along the normals, walls round its open edges). */
export function thicken(cage, t, { dir = 'out', type = 'sharp' } = {}) {
  if (!(t > 0)) throw new Error('Thickness must be greater than zero');
  if (isClosed(cage)) throw new Error('The form is closed already: Thicken gives an open form (a plane, an extruded curve) a thickness');
  const N = vertexNormals(cage);
  const n = cage.v.length;
  const [o1, o2] = dir === 'both' ? [t / 2, -t / 2] : dir === 'in' ? [0, -t] : [t, 0];
  const out = cloneCage(cage);
  out.v = cage.v.map((p, i) => add(p, mul(N[i], o1)));
  out.v.push(...cage.v.map((p, i) => add(p, mul(N[i], o2))));
  out.f = cage.f.map((f) => f.slice());
  out.f.push(...cage.f.map((f) => f.map((i) => i + n).reverse()));
  out.crease = [...cage.crease, ...cage.crease.map(parseKey).map(([a, b]) => keyOf(a + n, b + n))];
  const walls = [];
  for (const key of openEdges(cage)) {
    const [ch] = chainsOf(cage, [key]);
    const [a, b] = ch.verts;
    out.f.push([b, a, a + n, b + n]);
    walls.push(keyOf(a, b), keyOf(a + n, b + n));
  }
  if (type === 'sharp') out.crease.push(...walls);
  out.frozen = [];
  out.mode = 'control'; delete out.p;
  return orientOut(out);
}

/** Freeze / Unfreeze: vertices Edit Form and the other moves leave alone. */
export function setFrozen(cage, ids, on = true) {
  const out = cloneCage(cage);
  const s = new Set(out.frozen);
  for (const i of ids) { if (on) s.add(i); else s.delete(i); }
  out.frozen = [...s];
  return out;
}

/** Make Uniform: vertices spread evenly over the shape (each moved toward its neighbors' middle, in the surface only). */
export function makeUniform(cage, iters = 5, ids = null) {
  let out = cloneCage(cage);
  const topo = topology(cage);
  const frozen = new Set(cage.frozen || []);
  const open = new Set();
  for (const [key, e] of topo.edges) if (e.faces.length !== 2) for (const i of parseKey(key)) open.add(i);
  const crease = new Set();
  for (const key of cage.crease || []) for (const i of parseKey(key)) crease.add(i);
  const S = ids ? new Set(ids) : null;
  for (let it = 0; it < iters; it++) {
    const N = vertexNormals(out);
    out.v = out.v.map((p, i) => {
      if (frozen.has(i) || open.has(i) || crease.has(i) || (S && !S.has(i)) || (cage.corners || []).includes(i)) return p;
      const nb = topo.vedges[i].map((k) => parseKey(k).find((j) => j !== i));
      if (!nb.length) return p;
      const d = sub(avg(nb.map((j) => out.v[j])), p);
      return add(p, mul(sub(d, mul(N[i], dot(d, N[i]))), 0.5));
    });
  }
  return refreshPoints(out);
}

/** Make Quads: pairs of triangles side by side joined into four-sided faces (the flattest pairs first). */
export function makeQuads(cage) {
  const topo = topology(cage);
  const used = new Set();
  const cands = [];
  for (const [key, e] of topo.edges) {
    if (e.faces.length !== 2) continue;
    const [f1, f2] = e.faces;
    if (cage.f[f1].length !== 3 || cage.f[f2].length !== 3) continue;
    const n1 = norm(polyNormal(cage.f[f1].map((i) => cage.v[i]))), n2 = norm(polyNormal(cage.f[f2].map((i) => cage.v[i])));
    cands.push({ key, f1, f2, score: dot(n1, n2) });
  }
  cands.sort((a, b) => b.score - a.score);
  const out = cloneCage(cage);
  const drop = new Set();
  let n = 0;
  for (const c of cands) {
    if (used.has(c.f1) || used.has(c.f2) || c.score < 0.5) continue;
    const [a, b] = parseKey(c.key);
    const t1 = cage.f[c.f1], t2 = cage.f[c.f2];
    const k = t1.indexOf(a);
    const [p, q] = t1[(k + 1) % 3] === b ? [a, b] : [b, a];   // t1 runs p -> q
    const r1 = t1.find((x) => x !== p && x !== q), r2 = t2.find((x) => x !== p && x !== q);
    out.f[c.f1] = [p, r2, q, r1];
    drop.add(c.f2);
    used.add(c.f1); used.add(c.f2);
    n++;
  }
  out.f = out.f.filter((_, fi) => !drop.has(fi));
  return { cage: refreshPoints(compact(out)), joined: n };
}

/** Repair Body: vertices on top of each other welded, faces of no area and repeated faces dropped, faces turned one way. */
export function repairCage(cage) {
  let out = weldCage(cage, cageSize(cage) * 1e-6 + 1e-9);
  // faces turned to agree with their neighbors (a walk from each face not yet reached)
  const topo = topology(out);
  const done = new Array(out.f.length).fill(false);
  let flipped = 0;
  for (let s = 0; s < out.f.length; s++) {
    if (done[s]) continue;
    done[s] = true;
    const stack = [s];
    while (stack.length) {
      const fi = stack.pop();
      const f = out.f[fi];
      for (let k = 0; k < f.length; k++) {
        const a = f[k], b = f[(k + 1) % f.length];
        for (const g of topo.edges.get(keyOf(a, b)).faces) {
          if (g === fi || done[g]) continue;
          const h = out.f[g], q = h.indexOf(a);
          if (h[(q + 1) % h.length] === b) { out.f[g] = h.slice().reverse(); flipped++; }
          done[g] = true;
          stack.push(g);
        }
      }
    }
  }
  out = orientOut(out);
  return { cage: refreshPoints(out), flipped, welded: cage.v.length - out.v.length };
}

// ================================================================== Face (draw quads)
/** Face: a face added on points (world), welded to vertices already there within tol. */
export function addFace(cage, pts, tol = null) {
  if (pts.length < 3) throw new Error('A face needs three or more points');
  const out = cloneCage(cage);
  const t = tol ?? cageSize(cage) * 1e-4 + 1e-6;
  const ids = pts.map((p) => {
    const j = out.v.findIndex((q) => len(sub(q, p)) <= t);
    if (j >= 0) return j;
    out.v.push(p.slice());
    return out.v.length - 1;
  });
  if (new Set(ids).size < ids.length) throw new Error('Two points of the face are the same point');
  // turned to agree with a face it shares an edge with
  const topo = topology(out);
  for (let k = 0; k < ids.length; k++) {
    const e = topo.edges.get(keyOf(ids[k], ids[(k + 1) % ids.length]));
    if (!e) continue;
    const f = out.f[e.faces[0]], q = f.indexOf(ids[k]);
    if (f[(q + 1) % f.length] === ids[(k + 1) % ids.length]) ids.reverse();
    break;
  }
  out.f.push(ids);
  return refreshPoints(out);
}

/** Delete: faces taken out (and edges: the faces on them; vertices: the faces round them). */
export function deleteParts(cage, sel) {
  const topo = topology(cage);
  const drop = new Set(sel.faces || []);
  for (const key of sel.edges || []) for (const g of topo.edges.get(key)?.faces || []) drop.add(g);
  for (const i of sel.verts || []) for (const g of topo.vfaces[i] || []) drop.add(g);
  if (!drop.size) throw new Error('Select faces, edges or vertices to delete');
  const out = cloneCage(cage);
  out.f = out.f.filter((_, fi) => !drop.has(fi));
  return refreshPoints(compact(out));
}

/** Facts about a cage for the AI tool and the status line. */
export function cageStats(cage) {
  const topo = topology(cage);
  const kinds = classify(meshOf(cage), topo);
  let open = 0;
  for (const e of topo.edges.values()) if (e.faces.length === 1) open++;
  return {
    vertices: cage.v.length, edges: topo.edges.size, faces: cage.f.length,
    quads: cage.f.filter((f) => f.length === 4).length, triangles: cage.f.filter((f) => f.length === 3).length,
    others: cage.f.filter((f) => f.length > 4).length, open_edges: open, closed: cage.f.length > 0 && open === 0,
    creased_edges: (cage.crease || []).length, frozen: (cage.frozen || []).length,
    extraordinary: kinds.filter((k) => k.smooth && k.n !== 4 && k.n > 0).length,
    symmetry: cage.sym ? cage.sym.kind : 'none', mode: cage.mode || 'control',
  };
}
