// Duct fitting solids (JDCAD kernel). Each fitting is ONE hollow sheet-metal body - inside dimensions are given, the walls grow
// OUTWARD by T - plus the opening descriptors (`ends`) the duct run / mating layer connects on.
//
// Units are inches and degrees. LOCAL FRAME of every fitting: the Side A opening is centred on the origin in the plane z = 0, the flow
// into the fitting is +Z, width W runs along X, depth D along Y, elbows turn toward +X (the throat is on the +X side).
//
// buildFitting({ type, T, ...dims }) -> { shape, ends, warnings }. Dimension keys per type (every spec also carries T):
//   straight_rect {W, D, L}                       end_cap {W, D, L}                     rect_tap {W, D, L, flange = 1}
//   radius_elbow {W, D, throat, angle, leg = 0}   elbow_sq_throat_heel {W1, D, W2, legA, legB, angle 15..90}
//   transition_rect {W, D, W2, D2, L, ox, oy}     boot_rect {W, D, W2, D2, L, str = 0}  square_to_round {W, D, dia, L, ox, oy}
//   straight_round {dia, L}                       round_cap {dia, L}                    cone_reducer {dia, dia2, L, ox, oy}
//   gore_elbow {dia, angle, pieces, throat}       round_branch {dia2, dia, L, zb, angle = 90, bl, offset = 0, cross, dia3 = dia}
//   tee_rect / cross_rect {W, D, L, bw, bh, bl, zb}
// ends: [{ id, o, n, x, shape: 'rect', w, d } | { id, o, n, x, shape: 'round', dia }] - o = centre of the opening, n = unit OUTWARD normal,
// x = unit width direction (w / d are INSIDE sizes).
//
// Every hollow body is built as OUTER closed solid minus INNER closed solid. The INNER is extended past each open end by
// e = max(0.05, 2T), so the boolean never has to deal with faces that coincide exactly at an opening.
import { R, V, explodeSolids } from '../occ.js';
import { box, tidy } from '../sheet/topo.js';

const DEG = Math.PI / 180;
const vecR = (a) => new R.Vector(a);

/** cos / sin of an angle in degrees, exact at the multiples of 90 so square elbows get exact axes. */
const cosd = (a) => { const c = Math.cos(a * DEG); return Math.abs(c) < 1e-15 ? 0 : c; };
const sind = (a) => { const s = Math.sin(a * DEG); return Math.abs(s) < 1e-15 ? 0 : s; };
/** Strip -0 and float dust from a point / direction we hand out. */
const clean = (p) => p.map((c) => (Math.abs(c) < 1e-14 ? 0 : c));

/** Extension of the inner cutting solid past every open end. */
const extOf = (T) => Math.max(0.05, 2 * T);

/** Every fitting type `buildFitting` knows. */
export const FITTING_TYPES = [
  'straight_rect', 'end_cap', 'radius_elbow', 'elbow_sq_throat_heel', 'transition_rect', 'boot_rect', 'square_to_round',
  'straight_round', 'round_cap', 'gore_elbow', 'cone_reducer', 'round_branch', 'tee_rect', 'cross_rect', 'rect_tap',
];

// ------------------------------------------------------------------ input checking
/** Reader for one spec: numbers come back checked, every complaint is worded for the shop and names the fitting. */
function checker(spec, name) {
  const fail = (msg) => { throw new Error(`${name}: ${msg}`); };
  const get = (key, label, def) => {
    const v = spec[key];
    if (v === undefined || v === null) {
      if (def !== undefined) return def;
      return fail(`${label} is missing`);
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) return fail(`${label} must be a number (got ${String(v)})`);
    return v;
  };
  return {
    fail,
    pos(key, label, def) { const v = get(key, label, def); if (!(v > 0)) fail(`${label} must be more than 0 (got ${v})`); return v; },
    nonneg(key, label, def) { const v = get(key, label, def); if (!(v >= 0)) fail(`${label} can't be negative (got ${v})`); return v; },
    any: get,
    flag(key) { return !!spec[key]; },
  };
}

// ------------------------------------------------------------------ small solid helpers
/** Release WASM handles of intermediates (idempotent in replicad, so a double free is harmless). */
function free(...shapes) {
  for (const s of shapes) { try { s?.delete?.(); } catch { /* already gone */ } }
}

/** Axis aligned box from its extents (any order). */
function abox(x0, x1, y0, y1, z0, z1) {
  return R.makeBox([Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)]);
}

/** Right circular cylinder along +Z from z0 to z1 centred on (cx, cy). */
function zcyl(r, z0, z1, cx = 0, cy = 0) {
  return R.makeCylinder(r, z1 - z0, [cx, cy, z0], [0, 0, 1]);
}

/** Fuse a list of solids (consumes the list) and hand back the result. */
function fuseAll(parts) {
  let acc = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = acc.fuse(parts[i]);
    free(acc, parts[i]);
    acc = next;
  }
  return acc;
}

/** Solid from planar polygons (3D point lists) welded along their shared edges. */
function polyhedron(faces) {
  return R.makeSolid(faces.map((f) => R.makePolygon(f)));
}

/** Big box on the positive side of the plane through `o` with unit normal `n` (the region n . (p - o) >= 0, `size` deep and wide). */
function halfSpaceBox(o, n, size) {
  const t1 = V.norm(Math.abs(n[0]) < 0.9 ? V.cross(n, [1, 0, 0]) : V.cross(n, [0, 1, 0]));
  const t2 = V.cross(n, t1);
  const corner = V.add(V.add(o, V.mul(t1, -size / 2)), V.mul(t2, -size / 2));
  return box(corner, t1, t2, n, size, size, size);
}

const rectEnd = (id, o, n, x, w, d) => ({ id, o: clean(o), n: clean(n), x: clean(x), shape: 'rect', w, d });
const roundEnd = (id, o, n, x, dia) => ({ id, o: clean(o), n: clean(n), x: clean(x), shape: 'round', dia });

/** OUTER minus INNER, checked down to exactly one valid solid. */
function hollow(outer, inner, name) {
  let body;
  try {
    body = outer.cut(inner);
  } catch (err) {
    throw new Error(`${name}: the solid model failed (${err?.message || err}) - check the sizes`);
  }
  const sols = explodeSolids(body);
  free(outer, inner, body);
  if (sols.length !== 1) {
    free(...sols);
    throw new Error(`${name}: the body did not come out as one piece (${sols.length}) - check the sizes`);
  }
  const done = tidy(sols[0]);
  if (done !== sols[0]) free(sols[0]);
  return done;
}

// ------------------------------------------------------------------ 2D polygon offset
/**
 * Offset a closed polygon edge by edge: edge i (pts[i] -> pts[i + 1]) moves by dists[i] along its outward normal and new vertex i is the
 * intersection of offset edge i - 1 with offset edge i (reflex corners work too). Either winding is accepted. Where two neighbouring
 * edges run along the same line but move by different amounts (an opening edge flush with a wall) there is no intersection: that corner
 * becomes a square step of two vertices instead of one.
 * @param {number[][]} pts polygon vertices [u, v]
 * @param {number[]} dists one offset distance per edge (positive = outward)
 * @returns {number[][]} the offset vertices, in order (one per input vertex, two at a step)
 */
export function offsetPolygon(pts, dists) {
  const n = pts.length;
  if (n < 3 || dists.length !== n) throw new Error('offsetPolygon needs n >= 3 points and one distance per edge');
  let a2 = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], r = pts[(i + 1) % n]; a2 += p[0] * r[1] - r[0] * p[1]; }
  const sgn = a2 >= 0 ? 1 : -1;
  const lines = pts.map((p, i) => {
    const r = pts[(i + 1) % n];
    const dx = r[0] - p[0], dy = r[1] - p[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-12) throw new Error('offsetPolygon: zero length edge');
    const ux = dx / len, uy = dy / len;
    const off = [sgn * uy * dists[i], -sgn * ux * dists[i]];
    return { p: [p[0] + off[0], p[1] + off[1]], d: [ux, uy], off };
  });
  const out = [];
  for (let i = 0; i < n; i++) {
    const l0 = lines[(i + n - 1) % n], l1 = lines[i];
    const den = l0.d[0] * l1.d[1] - l0.d[1] * l1.d[0];
    if (Math.abs(den) < 1e-12) {
      const pa = [pts[i][0] + l0.off[0], pts[i][1] + l0.off[1]], pb = [pts[i][0] + l1.off[0], pts[i][1] + l1.off[1]];
      out.push(pa);
      if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > 1e-12) out.push(pb);
      continue;
    }
    const s = ((l1.p[0] - l0.p[0]) * l1.d[1] - (l1.p[1] - l0.p[1]) * l1.d[0]) / den;
    out.push([l0.p[0] + s * l0.d[0], l0.p[1] + s * l0.d[1]]);
  }
  return out;
}

/** Drop zero length edges of a polygon, keeping the tag of every edge that stays. */
function dropShortEdges(pts, tags) {
  const outP = [], outG = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) continue; // this edge vanishes: its start vertex is the next one
    outP.push(a);
    outG.push(tags[i]);
  }
  return { pts: outP, tags: outG };
}

// ------------------------------------------------------------------ rectangular straight, cap, tap
function straightRect(q, T, e) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth'), L = q.pos('L', 'length');
  return {
    outer: abox(-W / 2 - T, W / 2 + T, -D / 2 - T, D / 2 + T, 0, L),
    inner: abox(-W / 2, W / 2, -D / 2, D / 2, -e, L + e),
    ends: [
      rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W, D),
      rectEnd('b', [0, 0, L], [0, 0, 1], [1, 0, 0], W, D),
    ],
  };
}

function endCap(q, T, e) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth'), L = q.pos('L', 'length');
  if (!(L > T)) q.fail(`length (${L}) has to be more than the sheet thickness (${T}) to fit the cap plate`);
  return {
    outer: abox(-W / 2 - T, W / 2 + T, -D / 2 - T, D / 2 + T, 0, L),
    inner: abox(-W / 2, W / 2, -D / 2, D / 2, -e, L - T),
    ends: [rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W, D)],
  };
}

function rectTap(q, T, e) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth'), L = q.pos('L', 'length');
  const fl = q.nonneg('flange', 'flange width', 1);
  if (!(L > T)) q.fail(`length (${L}) has to be more than the sheet thickness (${T})`);
  const parts = [abox(-W / 2 - T, W / 2 + T, -D / 2 - T, D / 2 + T, 0, L)];
  if (fl > 0) parts.push(abox(-W / 2 - T - fl, W / 2 + T + fl, -D / 2 - T - fl, D / 2 + T + fl, 0, T));
  return {
    outer: fuseAll(parts),
    inner: abox(-W / 2, W / 2, -D / 2, D / 2, -e, L + e),
    ends: [
      rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W, D),
      rectEnd('b', [0, 0, L], [0, 0, 1], [1, 0, 0], W, D),
    ],
  };
}

// ------------------------------------------------------------------ radius elbow
function radiusElbow(q, T, e, warn) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth');
  const Rt = q.nonneg('throat', 'throat radius');
  const angle = q.any('angle', 'turn angle');
  if (!(angle > 0 && angle <= 180)) q.fail(`turn angle has to be more than 0 and no more than 180 degrees (got ${angle})`);
  const leg = q.nonneg('leg', 'straight leg', 0);
  if (Rt > 0 && Rt < T) warn.push('Throat radius is smaller than the sheet thickness - the throat skin is clipped at the bend axis.');

  const Rh = Rt + W, Rc = Rt + W / 2;
  const cth = cosd(angle), sth = sind(angle);
  const Cb = [W / 2 + Rt, 0, leg];
  const AX = [0, 1, 0];
  const u = [sth, 0, cth];
  const xb = [cth, 0, -sth];
  const Bc = [Cb[0] - Rc * cth, 0, Cb[2] + Rc * sth];
  const endB = V.add(Bc, V.mul(u, leg));

  /** Section rectangle in the plane z = leg, x from xa to xz, y within +-hy. */
  const sec = (xa, xz, hy) => R.makePolygon([[xa, -hy, leg], [xz, -hy, leg], [xz, hy, leg], [xa, hy, leg]]);
  const legA = (s, len) => R.basicFaceExtrusion(s, vecR([0, 0, -len]));
  const legB = (s, len) => {
    const turned = s.clone().rotate(angle, Cb, AX);
    const sol = R.basicFaceExtrusion(turned, vecR(V.mul(u, len)));
    free(turned);
    return sol;
  };

  // OUTER: leg A, the revolved bend, leg B (the bend section is clipped at the axis when the throat is tighter than the skin)
  const outerLegSec = sec(-W / 2 - T, W / 2 + T, D / 2 + T);
  const bendSecO = Rt >= T ? outerLegSec : sec(Cb[0] - (Rh + T), Cb[0], D / 2 + T);
  const outerParts = [R.revolution(bendSecO, Cb, AX, angle)];
  if (leg > 0) {
    outerParts.unshift(legA(outerLegSec, leg));
    outerParts.push(legB(outerLegSec, leg));
  }
  const outer = fuseAll(outerParts);

  // INNER: the same three pieces on the inside section, legs reaching e past each opening
  const innerSec = sec(-W / 2, W / 2, D / 2);
  const inner = fuseAll([legA(innerSec, leg + e), R.revolution(innerSec, Cb, AX, angle), legB(innerSec, leg + e)]);
  free(outerLegSec, bendSecO, innerSec);

  return {
    outer, inner,
    ends: [rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W, D), rectEnd('b', endB, u, xb, W, D)],
  };
}

// ------------------------------------------------------------------ square throat & square heel elbow
function sqThroatHeel(q, T, e) {
  const W1 = q.pos('W1', 'first width'), D = q.pos('D', 'depth'), W2 = q.pos('W2', 'second width');
  const legA = q.nonneg('legA', 'leg A length'), legB = q.nonneg('legB', 'leg B length');
  const angle = q.any('angle', 'turn angle');
  if (!(angle >= 15 && angle <= 90)) q.fail(`a square throat & heel elbow turns 15 to 90 degrees (got ${angle})`);

  // the shop program's construction, in the turn plane (u across, v along leg A)
  const sB = sind(angle), cB = cosd(angle);
  const uB = [sB, cB], nB = [cB, -sB];
  const A = [0, 0], B = [W1, 0], C = [W1, legA];
  const Dp = [C[0] + legB * uB[0], C[1] + legB * uB[1]];
  const E = [Dp[0] - W2 * nB[0], Dp[1] - W2 * nB[1]];
  if (!(E[0] > 1e-9)) {
    q.fail('the heel of leg B never meets the heel wall of leg A - make the first width bigger or the second width smaller');
  }
  const F = angle === 90 ? [0, legA + W2] : [0, E[1] + (-E[0] / uB[0]) * uB[1]];
  if (!(F[1] > 1e-9)) q.fail('the heel corner falls below the A opening - make the first width smaller or the second width bigger');

  const raw = dropShortEdges([A, B, C, Dp, E, F], ['open', 'wall', 'wall', 'open', 'wall', 'wall']);
  const outerPoly = offsetPolygon(raw.pts, raw.tags.map((t) => (t === 'wall' ? T : 0)));
  const innerPoly = offsetPolygon(raw.pts, raw.tags.map((t) => (t === 'open' ? e : 0)));
  /** Polygon in (u, v) -> prism across the depth, mapped X = u - W1 / 2, Z = v. */
  const prism = (poly, hy) => {
    const f = R.makePolygon(poly.map((p) => [p[0] - W1 / 2, -hy, p[1]]));
    const s = R.basicFaceExtrusion(f, vecR([0, 2 * hy, 0]));
    free(f);
    return s;
  };
  const mid = [(Dp[0] + E[0]) / 2 - W1 / 2, 0, (Dp[1] + E[1]) / 2];
  return {
    outer: prism(outerPoly, D / 2 + T),
    inner: prism(innerPoly, D / 2),
    ends: [
      rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W1, D),
      rectEnd('b', mid, [sB, 0, cB], [cB, 0, -sB], W2, D),
    ],
  };
}

// ------------------------------------------------------------------ rectangular transition and boot
/** Rectangle record {w, d, cx, cy}. */
const rectAt = (r0, r1, L, z) => {
  const t = z / L;
  return { w: r0.w + (r1.w - r0.w) * t, d: r0.d + (r1.d - r0.d) * t, cx: r0.cx + (r1.cx - r0.cx) * t, cy: r0.cy + (r1.cy - r0.cy) * t };
};
const growRect = (r, t) => ({ ...r, w: r.w + 2 * t, d: r.d + 2 * t });

/** Prismatoid between two rectangles on the planes z0 and z1 (four planar side faces). */
function rectFrustum(r0, z0, r1, z1) {
  const ring = (r, z) => [
    [r.cx - r.w / 2, r.cy - r.d / 2, z], [r.cx + r.w / 2, r.cy - r.d / 2, z],
    [r.cx + r.w / 2, r.cy + r.d / 2, z], [r.cx - r.w / 2, r.cy + r.d / 2, z],
  ];
  const a = ring(r0, z0), b = ring(r1, z1);
  const faces = [a, b];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; faces.push([a[i], a[j], b[j], b[i]]); }
  return polyhedron(faces);
}

/** Shared build of the transition (str = 0) and the boot (straight collar of length str on the B end). */
function taperBody(q, T, e, A, B, L, str) {
  const Lt = L - str; // length of the taper itself
  /** Inside rectangle at height z on the taper lines (extrapolated past the ends). */
  const inside = (z) => {
    const r = rectAt(A, B, Lt, z);
    if (!(r.w > 0.001 && r.d > 0.001)) q.fail('the taper is too steep for this length (the end extension would shrink to nothing)');
    return r;
  };
  const oA = growRect(A, T), oB = growRect(B, T);
  const outerParts = [rectFrustum(oA, 0, oB, Lt)];
  const innerParts = [];
  if (str > 0) {
    outerParts.push(abox(oB.cx - oB.w / 2, oB.cx + oB.w / 2, oB.cy - oB.d / 2, oB.cy + oB.d / 2, Lt, L));
    innerParts.push(rectFrustum(inside(-e), -e, B, Lt));
    innerParts.push(abox(B.cx - B.w / 2, B.cx + B.w / 2, B.cy - B.d / 2, B.cy + B.d / 2, Lt, L + e));
  } else {
    innerParts.push(rectFrustum(inside(-e), -e, inside(L + e), L + e));
  }
  return {
    outer: fuseAll(outerParts),
    inner: fuseAll(innerParts),
    ends: [
      rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], A.w, A.d),
      rectEnd('b', [B.cx, B.cy, L], [0, 0, 1], [1, 0, 0], B.w, B.d),
    ],
  };
}

function transitionRect(q, T, e) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth'), W2 = q.pos('W2', 'second width'), D2 = q.pos('D2', 'second depth');
  const L = q.pos('L', 'length');
  const ox = q.any('ox', 'x offset', 0), oy = q.any('oy', 'y offset', 0);
  return taperBody(q, T, e, { w: W, d: D, cx: 0, cy: 0 }, { w: W2, d: D2, cx: ox, cy: oy }, L, 0);
}

function bootRect(q, T, e) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth'), W2 = q.pos('W2', 'second width'), D2 = q.pos('D2', 'second depth');
  const L = q.pos('L', 'length');
  const str = q.nonneg('str', 'straight collar length', 0);
  if (!(str < L)) q.fail(`the straight collar (${str}) has to be shorter than the overall length (${L})`);
  return taperBody(q, T, e, { w: W, d: D, cx: 0, cy: 0 }, { w: W2, d: D2, cx: 0, cy: -D / 2 + D2 / 2 }, L, str);
}

// ------------------------------------------------------------------ square to round
/**
 * Closed convex hull of the rectangle W x D (centred, z = 0) and the circle dia (z = L, centred on (ox, oy)): four planar triangles,
 * four corner cones (apex at the corner, base the quarter arc between the neighbouring tangent points) and the two caps.
 * Its volume is L * (W*D + (W + D)*r + PI*r^2) / 3.
 * @param {number} W rectangle width (X)
 * @param {number} D rectangle depth (Y)
 * @param {number} dia circle diameter
 * @param {number} L distance between the two planes
 * @param {number} [ox] circle centre X
 * @param {number} [oy] circle centre Y
 * @returns {object} replicad Solid
 */
export function sq2rHull(W, D, dia, L, ox = 0, oy = 0) {
  const r = dia / 2, hw = W / 2, hd = D / 2;
  const csw = [-hw, -hd, 0], cse = [hw, -hd, 0], cne = [hw, hd, 0], cnw = [-hw, hd, 0];
  const at = (deg) => [ox + r * cosd(deg), oy + r * sind(deg), L];
  const arc = (a0, a1) => R.makeThreePointArc(at(a0), at((a0 + a1) / 2), at(a1));
  const faces = [
    R.makePolygon([csw, cse, cne, cnw]),
    R.makePolygon([csw, cse, at(270)]), R.makePolygon([cse, cne, at(0)]),
    R.makePolygon([cne, cnw, at(90)]), R.makePolygon([cnw, csw, at(180)]),
  ];
  for (const [apex, a0, a1] of [[cse, 270, 360], [cne, 0, 90], [cnw, 90, 180], [csw, 180, 270]]) {
    faces.push(R.loft([R.assembleWire([arc(a0, a1)])], { ruled: true, startPoint: apex }, true));
  }
  faces.push(R.makeFace(R.assembleWire([arc(270, 360), arc(0, 90), arc(90, 180), arc(180, 270)])));
  return R.makeSolid(faces);
}

function squareToRound(q, T, e) {
  const W = q.pos('W', 'width'), D = q.pos('D', 'depth'), dia = q.pos('dia', 'round diameter'), L = q.pos('L', 'length');
  const ox = q.any('ox', 'x offset', 0), oy = q.any('oy', 'y offset', 0);
  const outer = sq2rHull(W + 2 * T, D + 2 * T, dia + 2 * T, L, ox, oy);
  const inner = fuseAll([sq2rHull(W, D, dia, L, ox, oy), abox(-W / 2, W / 2, -D / 2, D / 2, -e, 0), zcyl(dia / 2, L, L + e, ox, oy)]);
  return {
    outer, inner,
    ends: [rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W, D), roundEnd('b', [ox, oy, L], [0, 0, 1], [1, 0, 0], dia)],
  };
}

// ------------------------------------------------------------------ round straight, cap, cone reducer
function straightRound(q, T, e) {
  const dia = q.pos('dia', 'diameter'), L = q.pos('L', 'length');
  return {
    outer: zcyl(dia / 2 + T, 0, L),
    inner: zcyl(dia / 2, -e, L + e),
    ends: [roundEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], dia), roundEnd('b', [0, 0, L], [0, 0, 1], [1, 0, 0], dia)],
  };
}

function roundCap(q, T, e) {
  const dia = q.pos('dia', 'diameter'), L = q.pos('L', 'length');
  if (!(L > T)) q.fail(`length (${L}) has to be more than the sheet thickness (${T}) to fit the cap plate`);
  return {
    outer: zcyl(dia / 2 + T, 0, L),
    inner: zcyl(dia / 2, -e, L - T),
    ends: [roundEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], dia)],
  };
}

/**
 * Ruled loft through circles (one per entry of `rings` = {r, cx, cy, z}) that all start on their +X side, so every ruling joins points with
 * the same outward normal. More than two rings give one ruled span per pair.
 */
function circleLoft(rings) {
  const wires = rings.map((g) => R.assembleWire([R.makeCircle(g.r, [g.cx, g.cy, g.z], [0, 0, 1])]));
  const s = R.loft(wires, { ruled: true });
  free(...wires);
  return s;
}

function coneReducer(q, T, e, warn) {
  const dia = q.pos('dia', 'diameter'), dia2 = q.pos('dia2', 'second diameter'), L = q.pos('L', 'length');
  const ox = q.any('ox', 'x offset', 0), oy = q.any('oy', 'y offset', 0);
  if (dia === dia2 && ox === 0 && oy === 0) warn.push('Both diameters are the same - this reducer is really a straight round pipe.');
  const r0 = dia / 2, r1 = dia2 / 2;
  /** Inside circle at height z on the cone lines (extrapolated past the ends). */
  const ring = (z) => { const t = z / L; return { r: r0 + (r1 - r0) * t, cx: ox * t, cy: oy * t, z }; };
  const lo = ring(-e), hi = ring(L + e);
  if (!(lo.r > 0.001 && hi.r > 0.001)) q.fail('the taper is too steep for this length (an end extension shrinks to nothing)');
  return {
    outer: circleLoft([{ r: r0 + T, cx: 0, cy: 0, z: 0 }, { r: r1 + T, cx: ox, cy: oy, z: L }]),
    // sections at z = 0 and z = L as well: the outer end planes then cut the inner cone exactly along its ruled spans (exact volume)
    inner: circleLoft([lo, ring(0), ring(L), hi]),
    ends: [roundEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], dia), roundEnd('b', [ox, oy, L], [0, 0, 1], [1, 0, 0], dia2)],
  };
}

// ------------------------------------------------------------------ gored elbow
function goreElbow(q, T, e, warn) {
  const dia = q.pos('dia', 'diameter');
  const angle = q.any('angle', 'turn angle');
  if (!(angle > 0 && angle <= 180)) q.fail(`turn angle has to be more than 0 and no more than 180 degrees (got ${angle})`);
  const n = q.any('pieces', 'number of pieces');
  if (!Number.isInteger(n) || n < 2) q.fail(`a gored elbow needs at least 2 pieces (got ${n})`);
  const Rt = q.pos('throat', 'throat radius');
  const u = angle / (2 * n - 2); // THE GORE LAW: end gores take u, middle gores 2u
  if (u >= 80) q.fail(`each miter would be cut at ${u.toFixed(1)} degrees - use more pieces`);
  if (Rt < T) warn.push('Throat radius is smaller than the sheet thickness - the outer skin crosses the bend axis.');

  const r = dia / 2, Rc = Rt + r;
  const Cb = [Rc, 0, 0];
  const radialDir = (phi) => [-cosd(phi), 0, sind(phi)];
  const planeN = (phi) => [sind(phi), 0, cosd(phi)]; // normal of the plane at bend angle phi, pointing toward larger phi
  const psiOf = (k) => (k === 0 ? 0 : k === n - 1 ? angle : 2 * k * u);
  const tanU = Math.tan(u * DEG);

  /** Gore k: a long cylinder about its axis trimmed to the wedge between its two miter planes; end gores stop at the A / B plane. */
  const gore = (k, rad, ext) => {
    const psi = psiOf(k);
    const Pk = V.add(Cb, V.mul(radialDir(psi), Rc));
    const t = [sind(psi), 0, cosd(psi)];
    const reach = Rc * tanU + rad / cosd(u) + 1;
    const s0 = k === 0 ? -ext : -reach, s1 = k === n - 1 ? ext : reach;
    const size = 4 * (Rc + rad + reach) + 10;
    let g = R.makeCylinder(rad, s1 - s0, V.add(Pk, V.mul(t, s0)), t);
    const trim = (phi, sign) => {
      const tool = halfSpaceBox(Cb, V.mul(planeN(phi), sign), size);
      const cut = g.cut(tool);
      free(g, tool);
      g = cut;
    };
    if (k < n - 1) trim((2 * k + 1) * u, 1); // drop the far side of the upper miter plane
    if (k > 0) trim((2 * k - 1) * u, -1); // drop the near side of the lower miter plane
    return g;
  };
  const build = (rad, ext) => { const gs = []; for (let k = 0; k < n; k++) gs.push(gore(k, rad, ext)); return fuseAll(gs); };

  const Bc = V.add(Cb, V.mul(radialDir(angle), Rc));
  return {
    outer: build(r + T, 0),
    inner: build(r, e),
    ends: [
      roundEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], dia),
      roundEnd('b', Bc, [sind(angle), 0, cosd(angle)], [cosd(angle), 0, -sind(angle)], dia),
    ],
  };
}

// ------------------------------------------------------------------ round tee / lateral / cross
/**
 * Where the branch cylinder may START along its axis: just inside the main's bore, short of where its first generator
 * (radius rho) leaves the bore of radius rm - so the part buried in the main never pokes past the main's ends (a
 * lateral's axis meets the main axis well upstream of its hole). 0 when a generator misses the bore.
 */
function branchStart(rm, rho, off, aDeg) {
  const sa = sind(aDeg), ca = cosd(aDeg);
  let tMin = Infinity;
  for (let i = 0; i < 360; i++) {
    const s = (2 * Math.PI * i) / 360;
    const y = off + rho * Math.sin(s);
    const disc = rm * rm - y * y;
    if (disc < 0) return 0;
    tMin = Math.min(tMin, (Math.sqrt(disc) - rho * Math.cos(s) * ca) / sa);
  }
  return Math.max(0, tMin - 0.02);
}

/** Where a branch cylinder (radius rho, axis through (0, off, zb) at `aDeg` from the main axis) meets a main of radius Rm. */
function branchFootprint(Rm, rho, off, aDeg, zb, t0 = 0) {
  const sa = sind(aDeg), ca = cosd(aDeg);
  let tMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  const N = 360;
  for (let i = 0; i < N; i++) {
    const s = (2 * Math.PI * i) / N;
    const cs = Math.cos(s), ss = Math.sin(s);
    const y = off + rho * ss;
    const disc = Rm * Rm - y * y;
    const zs = zb + t0 * ca - rho * cs * sa; // start disc point
    zMin = Math.min(zMin, zs); zMax = Math.max(zMax, zs);
    if (disc < 0) return null; // the branch hangs off the side of the main
    const t = (Math.sqrt(disc) - rho * cs * ca) / sa; // where this generator leaves the main
    const z = zb + t * ca - rho * cs * sa;
    tMax = Math.max(tMax, t); zMin = Math.min(zMin, z); zMax = Math.max(zMax, z);
  }
  return { tMax, zMin, zMax };
}

function roundBranch(q, T, e, warn) {
  const dia2 = q.pos('dia2', 'main diameter'), dia = q.pos('dia', 'branch diameter'), L = q.pos('L', 'main length');
  const zb = q.any('zb', 'branch position along the main');
  const a = q.any('angle', 'branch angle', 90); // 90 = a plain tee
  if (!(a > 0 && a <= 90)) q.fail(`branch angle has to be more than 0 and no more than 90 degrees (got ${a})`);
  const bl = q.pos('bl', 'branch length');
  const off = q.any('offset', 'branch offset', 0);
  const cross = q.flag('cross');
  const dia3 = cross ? q.pos('dia3', 'second branch diameter', dia) : dia;
  if (dia > dia2) q.fail(`the ${dia} branch is bigger than the ${dia2} main - a branch can't be bigger than the duct it taps`);
  if (cross && dia3 >= dia2) q.fail(`the ${dia3} second branch has to be smaller than the ${dia2} main`);

  const Rm = dia2 / 2 + T, rm = dia2 / 2;
  const branches = [{ id: 'c', dia, off, dir: [sind(a), 0, cosd(a)] }];
  if (cross) branches.push({ id: 'd', dia: dia3, off: -off, dir: [-sind(a), 0, cosd(a)] });
  const clear = 0.001;
  for (const br of branches) {
    const r = br.dia / 2;
    if (Math.abs(off) + r > rm + 1e-9) q.fail(`the ${br.dia} branch offset ${off} runs it off the side of the ${dia2} main`);
    br.t0 = Math.min(branchStart(rm, r + T, br.off, a), bl * 0.5);
    for (const [Rmain, rho, what] of [[Rm, r + T, 'outside'], [rm, r, 'inside']]) {
      const f = branchFootprint(Rmain, rho, br.off, a, zb, br.t0);
      if (!f) q.fail(`the ${br.dia} branch offset ${off} runs it off the side of the ${dia2} main`);
      if (f.zMin < clear || f.zMax > L - clear) {
        q.fail(`the ${br.dia} branch (${what}) would run off the end of the main - move it in from the ends `
          + `(it spans ${f.zMin.toFixed(3)} to ${f.zMax.toFixed(3)} of 0 to ${L})`);
      }
      if (what === 'outside' && !(bl > f.tMax + clear)) {
        q.fail(`branch length ${bl} is too short - it has to reach past ${f.tMax.toFixed(3)} to get out of the main`);
      }
    }
  }
  if (cross && a < 90) {
    // how far apart the two branch axes are where they leave the main (the rays meet at 2a on the main axis)
    const apart = a <= 45 ? 2 * Rm * cosd(a) : Rm / sind(a);
    if (apart < dia / 2 + dia3 / 2 + 2 * T) warn.push('The two branches overlap each other outside the main - VERIFY the angle and sizes.');
  }

  const parts = [zcyl(Rm, 0, L)];
  const bore = [zcyl(rm, -e, L + e)];
  for (const br of branches) {
    const at = V.add([0, br.off, zb], V.mul(br.dir, br.t0));
    parts.push(R.makeCylinder(br.dia / 2 + T, bl - br.t0, at, br.dir));
    bore.push(R.makeCylinder(br.dia / 2, bl - br.t0 + e, at, br.dir));
  }
  const ends = [
    roundEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], dia2),
    roundEnd('b', [0, 0, L], [0, 0, 1], [1, 0, 0], dia2),
  ];
  for (const br of branches) ends.push(roundEnd(br.id, V.add([0, br.off, zb], V.mul(br.dir, bl)), br.dir, [0, 1, 0], br.dia));
  return { outer: fuseAll(parts), inner: fuseAll(bore), ends };
}

// ------------------------------------------------------------------ rectangular tee / cross
function rectTee(q, T, e, withCross) {
  const W = q.pos('W', 'trunk width'), D = q.pos('D', 'trunk depth'), L = q.pos('L', 'trunk length');
  const bw = q.pos('bw', 'branch width'), bh = q.pos('bh', 'branch height'), bl = q.pos('bl', 'branch length');
  const zb = q.any('zb', 'branch position along the trunk');
  if (bh > D) q.fail(`branch height (${bh}) can't be more than the trunk depth (${D})`);
  if (zb - bw / 2 < 0 || zb + bw / 2 > L) {
    q.fail(`the branch (${zb - bw / 2} to ${zb + bw / 2}) has to sit inside the trunk length (0 to ${L})`);
  }
  if (zb - bw / 2 - T < -1e-9 || zb + bw / 2 + T > L + 1e-9) {
    q.fail('the branch wall runs off the end of the trunk - move the branch in from the end');
  }

  const sides = withCross ? [1, -1] : [1];
  const outer = [abox(-W / 2 - T, W / 2 + T, -D / 2 - T, D / 2 + T, 0, L)];
  const bore = [abox(-W / 2, W / 2, -D / 2, D / 2, -e, L + e)];
  for (const s of sides) {
    outer.push(abox(0, s * (W / 2 + bl), -bh / 2 - T, bh / 2 + T, zb - bw / 2 - T, zb + bw / 2 + T));
    bore.push(abox(0, s * (W / 2 + bl + e), -bh / 2, bh / 2, zb - bw / 2, zb + bw / 2));
  }
  const ends = [
    rectEnd('a', [0, 0, 0], [0, 0, -1], [1, 0, 0], W, D),
    rectEnd('b', [0, 0, L], [0, 0, 1], [1, 0, 0], W, D),
    rectEnd('c', [W / 2 + bl, 0, zb], [1, 0, 0], [0, 0, 1], bw, bh),
  ];
  if (withCross) ends.push(rectEnd('d', [-W / 2 - bl, 0, zb], [-1, 0, 0], [0, 0, 1], bw, bh));
  return { outer: fuseAll(outer), inner: fuseAll(bore), ends };
}

// ------------------------------------------------------------------ dispatch
const BUILDERS = {
  straight_rect: ['Straight rectangular duct', straightRect],
  end_cap: ['Rectangular end cap', endCap],
  radius_elbow: ['Radius elbow', radiusElbow],
  elbow_sq_throat_heel: ['Square throat & heel elbow', sqThroatHeel],
  transition_rect: ['Rectangular transition', transitionRect],
  boot_rect: ['Rectangular boot', bootRect],
  square_to_round: ['Square to round', squareToRound],
  straight_round: ['Straight round pipe', straightRound],
  round_cap: ['Round end cap', roundCap],
  gore_elbow: ['Gored elbow', goreElbow],
  cone_reducer: ['Cone reducer', coneReducer],
  round_branch: ['Round tee / lateral', roundBranch],
  tee_rect: ['Rectangular tee', (q, T, e) => rectTee(q, T, e, false)],
  cross_rect: ['Rectangular cross', (q, T, e) => rectTee(q, T, e, true)],
  rect_tap: ['Rectangular tap', rectTap],
};

/**
 * Build one hollow duct fitting as a single OCCT solid.
 * @param {object} spec `{ type, T, ...dims }` - inches and degrees, T = sheet wall thickness, inside dimensions given (walls grow outward)
 * @returns {{shape: object, ends: object[], warnings: string[]}} the solid, the openings (`id`, centre `o`, outward normal `n`,
 *   width direction `x`, `shape` 'rect' with `w` x `d` or 'round' with `dia`) and any shop warnings
 * @throws {Error} with a shop-language message for invalid input
 */
export function buildFitting(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('Fitting: the spec is missing');
  const entry = BUILDERS[spec.type];
  if (!entry) throw new Error(`Fitting: unknown type "${spec.type}"`);
  const [name, build] = entry;
  const q = checker(spec, name);
  const T = q.pos('T', 'sheet thickness');
  const warnings = [];
  if (T > 0.25) warnings.push(`Sheet thickness ${T}" is plate, not duct sheet - VERIFY.`);
  const part = build(q, T, extOf(T), warnings);
  return { shape: hollow(part.outer, part.inner, name), ends: part.ends, warnings };
}
