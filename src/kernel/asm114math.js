// (0.113.0 c114j) The math of the assembly constraints: Tangent (a cylinder or a sphere against a flat face, a cylinder
// or a sphere) and Center (one component centred between two faces of another, or the midplanes of two pairs lined
// up). Pure: geometry is { kind: 'plane', p, n } | { kind: 'cyl', p, d, r } | { kind: 'sphere', p, r } in world inches,
// and each solve gives the 4x4 (column-major) that moves component 1 - the least turn that lines its geometry up, then
// the move along the one direction that sets the offset. Shared by the kernel (features/asm114.js) and the tests.
import { mulMat, rotation, translation, IDENTITY, applyPoint, applyDir } from './xform.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const DEG = 180 / Math.PI;

/** Any unit vector square to a. */
export function anyPerp(a) {
  const c = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return unit(cross(a, c));
}

/** The least turn about point o that takes unit direction a onto b (a 4x4; identity when they already agree). */
export function turnOnto(o, a, b) {
  const A = unit(a), B = unit(b);
  const c = Math.max(-1, Math.min(1, dot(A, B)));
  if (c > 1 - 1e-12) return IDENTITY.slice();
  const ax = c < -1 + 1e-12 ? anyPerp(A) : cross(A, B);
  return rotation(o, ax, Math.acos(c) * DEG);
}

/** b turned to the sign nearest a (an axis or a normal has two ways; the turn takes the shorter one). */
const nearest = (a, b) => (dot(a, b) < 0 ? mul(b, -1) : b);

/** Geometry moved by a 4x4. */
export function moveGeom(m, g) {
  const out = { ...g, p: applyPoint(m, g.p) };
  if (g.n) out.n = unit(applyDir(m, g.n));
  if (g.d) out.d = unit(applyDir(m, g.d));
  return out;
}

const round = (g) => g && (g.kind === 'cyl' || g.kind === 'sphere');
const WHAT = { plane: 'a flat face', cyl: 'a cylinder', sphere: 'a sphere' };

/**
 * Tangent: component 1's geometry A touches component 2's B at `offset` (a gap; 0 = touching). flip: the other side
 * of a flat face, or inside a cylinder / sphere instead of outside. A cylinder is first turned square to a flat face's
 * normal (its axis in the plane's direction) or parallel to another cylinder; a flat face on component 1 is turned
 * square to a cylinder's axis. -> { m, side } (side: +1 / -1 the side it stays on) | throws a message.
 */
export function tangentMove(A, B, { offset = 0, flip = false } = {}) {
  if (!A || !B) throw new Error('Select a face on each component');
  if (!round(A) && !round(B)) throw new Error('Tangent needs a round face: pick a cylinder or a sphere on one of the components');
  if (A.kind === 'plane' && B.kind === 'plane') throw new Error('Tangent needs a round face');
  let R = IDENTITY.slice();
  // line the geometry up first (the least turn about component 1's own point)
  if (A.kind === 'cyl' && B.kind === 'plane') {
    const proj = sub(A.d, mul(B.n, dot(A.d, B.n)));
    if (len(proj) > 1e-9) R = turnOnto(A.p, A.d, unit(proj)); else R = turnOnto(A.p, A.d, anyPerp(B.n));
  } else if (A.kind === 'cyl' && B.kind === 'cyl') {
    R = turnOnto(A.p, A.d, nearest(A.d, B.d));
  } else if (A.kind === 'plane' && B.kind === 'cyl') {
    const proj = sub(A.n, mul(B.d, dot(A.n, B.d)));
    R = len(proj) > 1e-9 ? turnOnto(A.p, A.n, unit(proj)) : turnOnto(A.p, A.n, anyPerp(B.d));
  }
  const a = moveGeom(R, A);
  let dir, t, side;
  if (B.kind === 'plane') {
    // a round face on a flat one: the axis / centre at radius + offset from the plane, on the side it is on
    const s = dot(sub(a.p, B.p), B.n);
    side = (s < 0 ? -1 : 1) * (flip ? -1 : 1);
    dir = B.n;
    t = side * (a.r + offset) - s;
  } else if (a.kind === 'plane') {
    // a flat face on component 1 against a round one: the plane at radius + offset from its axis / centre
    const s = dot(sub(B.p, a.p), a.n);
    side = (s < 0 ? -1 : 1) * (flip ? -1 : 1);
    dir = a.n;
    t = s - side * (B.r + offset);
  } else {
    // two round faces: the way across from component 2's axis (or centre) to component 1's
    let w;
    if (B.kind === 'cyl') { const v = sub(a.p, B.p); w = sub(v, mul(B.d, dot(v, B.d))); } else if (a.kind === 'cyl') { const v = sub(B.p, a.p); w = mul(sub(v, mul(a.d, dot(v, a.d))), -1); } else w = sub(a.p, B.p);
    const dist = len(w);
    dir = dist > 1e-9 ? unit(w) : anyPerp(B.d || a.d || [0, 0, 1]);
    side = flip ? -1 : 1;
    const want = flip ? Math.abs(B.r - a.r) - offset : a.r + B.r + offset;
    if (want < -1e-9) throw new Error('Inside tangency: the offset is more than the room between the two radii');
    t = want - dist;
  }
  return { m: mulMat(translation(mul(dir, t)), R), side };
}

/**
 * The centre element of one side of a Center constraint: two flat faces -> their midplane { kind: 'mid', p, n } (they
 * must be parallel); one face -> a point (a flat face's centre, a cylinder's axis point nearest its centre, a
 * sphere's centre).
 */
export function centreOf(faces, what) {
  if (!faces?.length) throw new Error(`Select the face or faces on ${what}`);
  if (faces.length > 2) throw new Error(`${what}: one face, or two flat faces to centre between`);
  if (faces.length === 2) {
    const [a, b] = faces;
    if (a.kind !== 'plane' || b.kind !== 'plane') throw new Error(`${what}: the two faces to centre between must be flat`);
    if (Math.abs(dot(a.n, b.n)) < 1 - 1e-6) throw new Error(`${what}: the two faces must be parallel`);
    const n = a.n;
    const gap = dot(sub(b.p, a.p), n);
    if (Math.abs(gap) < 1e-9) throw new Error(`${what}: the two faces lie in one plane: pick two faces with room between them`);
    return { kind: 'mid', p: add(a.p, mul(n, gap / 2)), n, gap: Math.abs(gap) };
  }
  const g = faces[0];
  return { kind: 'point', p: g.p };
}

/**
 * Center: component 1's centre (a point, or the midplane of two of its faces) goes onto the midplane between two faces
 * of component 2 (or component 1's midplane through component 2's one face), `offset` along the midplane's normal
 * (flip: the other way). Two midplanes are first turned parallel. -> { m, normal }.
 */
export function centerMove(faces1, faces2, { offset = 0, flip = false } = {}) {
  const c1 = centreOf(faces1, 'Component 1'), c2 = centreOf(faces2, 'Component 2');
  if (c1.kind !== 'mid' && c2.kind !== 'mid') throw new Error('Center needs two faces to centre between on one of the components');
  let R = IDENTITY.slice();
  let n;
  if (c1.kind === 'mid' && c2.kind === 'mid') { R = turnOnto(c1.p, c1.n, nearest(c1.n, c2.n)); n = c2.n; } else n = c2.kind === 'mid' ? c2.n : c1.n;
  const p1 = applyPoint(R, c1.p);
  if (flip) n = mul(n, -1);
  const t = offset - dot(sub(p1, c2.p), n);
  return { m: mulMat(translation(mul(n, t)), R), normal: n };
}

/** How far a constraint is from holding once m is applied (0 when solved): the tests' check. */
export function tangentGap(A, B) {
  if (B.kind === 'plane') return Math.abs(dot(sub(A.p, B.p), B.n)) - (A.r || 0);
  if (A.kind === 'plane') return Math.abs(dot(sub(B.p, A.p), A.n)) - (B.r || 0);
  let w;
  if (B.kind === 'cyl') { const v = sub(A.p, B.p); w = sub(v, mul(B.d, dot(v, B.d))); } else if (A.kind === 'cyl') { const v = sub(B.p, A.p); w = sub(v, mul(A.d, dot(v, A.d))); } else w = sub(A.p, B.p);
  return len(w) - A.r - B.r;
}

export { WHAT as GEOM_WORDS };
