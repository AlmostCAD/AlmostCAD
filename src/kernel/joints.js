// Joints (#87): component 1 is put on component 2 by a joint origin on each (a frame: a point
// with X / Y / Z), turned by the joint's Angle about Z, moved by its Offsets, Z axes facing (Flip: the same way); then
// the joint's motion moves it about the joint frame (component 2's origin as aligned): Rigid (none), Revolute (one
// turn), Slider (one slide), Cylindrical (a turn and a slide on one axis), Pin-Slot (a turn and a slide on two),
// Planar (two slides in a plane and the turn about its normal), Ball (three nested turns: yaw, pitch, roll).
// Pure: 4x4 column-major matrices (xform.js), frames { o, x, y, z } in world inches. Shared by the kernel (the joint
// feature) and the dialog (its preview and the handle).
import { mulMat, invertRigid, translation, rotation, IDENTITY, applyDir } from './xform.js';

export const JOINT_TYPES = Object.freeze(['rigid', 'revolute', 'slider', 'cylindrical', 'pinslot', 'planar', 'ball']);
export const JOINT_LABELS = Object.freeze({ rigid: 'Rigid', revolute: 'Revolute', slider: 'Slider', cylindrical: 'Cylindrical', pinslot: 'Pin-Slot', planar: 'Planar', ball: 'Ball' });
const AXES = ['X', 'Y', 'Z'];
const others = (a) => AXES.filter((x) => x !== a);

/**
 * The degrees of motion of a joint type with its axis choices, in the order their values are given:
 * [{ key, kind: 'rotary' | 'linear', axis: 'X' | 'Y' | 'Z', label }]. Choices: rotate, slide (Revolute, Slider,
 * Pin-Slot), axis (Cylindrical), normal (Planar: the slides are the other two axes), pitch and yaw (Ball: roll is the
 * third). A Pin-Slot whose slide is its rotate axis slides along the next axis instead.
 */
export function jointDofs(type, ch = {}) {
  const pick = (v, d) => (AXES.includes(v) ? v : d);
  switch (type) {
    case 'revolute': return [{ key: 'rotate', kind: 'rotary', axis: pick(ch.rotate, 'Z'), label: 'Rotation' }];
    case 'slider': return [{ key: 'slide', kind: 'linear', axis: pick(ch.slide, 'Z'), label: 'Slide' }];
    case 'cylindrical': {
      const a = pick(ch.axis, 'Z');
      return [{ key: 'rotate', kind: 'rotary', axis: a, label: 'Rotation' }, { key: 'slide', kind: 'linear', axis: a, label: 'Slide' }];
    }
    case 'pinslot': {
      const r = pick(ch.rotate, 'Z');
      let s = pick(ch.slide, 'X');
      if (s === r) s = others(r)[0];
      return [{ key: 'rotate', kind: 'rotary', axis: r, label: 'Rotation' }, { key: 'slide', kind: 'linear', axis: s, label: 'Slide' }];
    }
    case 'planar': {
      const n = pick(ch.normal, 'Z');
      const [u, v] = others(n);
      return [{ key: 'slide1', kind: 'linear', axis: u, label: `Slide ${u}` }, { key: 'slide2', kind: 'linear', axis: v, label: `Slide ${v}` }, { key: 'rotate', kind: 'rotary', axis: n, label: 'Rotation' }];
    }
    case 'ball': {
      const p = pick(ch.pitch, 'X');
      let y = pick(ch.yaw, 'Z');
      if (y === p) y = others(p).find((a) => a !== 'X') || others(p)[0];
      const r = AXES.find((a) => a !== p && a !== y);
      return [{ key: 'pitch', kind: 'rotary', axis: p, label: 'Pitch' }, { key: 'yaw', kind: 'rotary', axis: y, label: 'Yaw' }, { key: 'roll', kind: 'rotary', axis: r, label: 'Roll' }];
    }
    default: return [];
  }
}

const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

/**
 * A square frame from a point, its Z and a wanted X (made square to Z; when X lies along Z, the next of `fallbacks`
 * that does not). Y = Z x X.
 */
export function squareFrame(o, z, x, fallbacks = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  const Z = unit(z);
  let X = null;
  for (const c of [x, ...fallbacks]) {
    if (!c) continue;
    const p = add(c, mul(Z, -dot(c, Z)));
    if (Math.hypot(p[0], p[1], p[2]) > 1e-6) { X = unit(p); break; }
  }
  const Y = cross(Z, X);
  return { o: o.slice(0, 3), x: X, y: Y, z: Z };
}

/** A frame as a 4x4 (its axes as the columns, its point as the translation): local -> world. */
export function frameMatrix(F) {
  return [F.x[0], F.x[1], F.x[2], 0, F.y[0], F.y[1], F.y[2], 0, F.z[0], F.z[1], F.z[2], 0, F.o[0], F.o[1], F.o[2], 1];
}

/** A frame moved by a 4x4. */
export function moveFrameBy(m, F) {
  const P = (p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  const D = (d) => unit([m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]]);
  return { o: P(F.o), x: D(F.x), y: D(F.y), z: D(F.z) };
}

/**
 * Component 2's joint origin as the joint aligns it: X and Y turned by `angle` (degrees) about its Z, moved by
 * `offset` [x, y, z] along those axes. -> { joint (the frame the motion is about), target (where component 1's joint
 * origin goes: Z facing component 2's - Flip: the same way -, X along the joint's) }.
 */
export function alignedFrames(F2, { angle = 0, offset = [0, 0, 0], flip = false } = {}) {
  const a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const x = add(mul(F2.x, c), mul(F2.y, s));
  const y = add(mul(F2.x, -s), mul(F2.y, c));
  const z = F2.z.slice();
  const o = add(add(add(F2.o, mul(x, offset[0] || 0)), mul(y, offset[1] || 0)), mul(z, offset[2] || 0));
  const joint = { o, x, y, z };
  // facing: Z opposed, X kept (a half turn about X, so Y turns over too); flipped: the joint's own frame
  const target = flip ? { o, x, y: y.slice(), z: z.slice() } : { o, x, y: mul(y, -1), z: mul(z, -1) };
  return { joint, target };
}

/** The move that puts frame F1 on frame T (component 1's joint origin on its target). */
export function placement(F1, T) {
  return mulMat(frameMatrix(T), invertRigid(frameMatrix(F1)));
}

/**
 * The joint's motion as a 4x4 about the joint frame J: the slides (inches) along their axes, then the turns (degrees)
 * nested as listed (Ball: yaw outermost, then pitch, then roll). values follow `dofs`.
 */
export function motionMatrix(J, dofs, values = []) {
  if (!dofs.length) return IDENTITY.slice();
  const ax = { X: J.x, Y: J.y, Z: J.z };
  let slide = [0, 0, 0];
  const turns = [];
  dofs.forEach((d, k) => {
    const v = Number(values[k]) || 0;
    if (d.kind === 'linear') slide = add(slide, mul(ax[d.axis], v));
    else turns.push({ axis: ax[d.axis], v, key: d.key });
  });
  // Ball: yaw (outermost) . pitch . roll (innermost); other joints have one turn
  const order = { yaw: 0, pitch: 1, roll: 2 };
  turns.sort((p, q) => (order[p.key] ?? 0) - (order[q.key] ?? 0));
  let m = translation(slide);
  for (const t of turns) if (Math.abs(t.v) > 1e-12) m = mulMat(m, rotation(J.o, t.axis, t.v));
  return m;
}

/**
 * The line one motion of a joint moves about or along, where it stands with the joint's values (the drag of a jointed
 * part follows it): through the joint frame's origin moved by the slides; a slide along its fixed axis, a turn about
 * its axis turned by the turns outside it (Ball: yaw outermost, then pitch, then roll). -> { o, d }.
 */
export function dofLine(J, dofs, values, k) {
  const d0 = dofs[k];
  if (!d0) return null;
  const ax = { X: J.x, Y: J.y, Z: J.z };
  let slide = [0, 0, 0];
  dofs.forEach((d, i) => { if (d.kind === 'linear') slide = add(slide, mul(ax[d.axis], Number(values[i]) || 0)); });
  const o = add(J.o, slide);
  if (d0.kind === 'linear') return { o, d: ax[d0.axis].slice() };
  const order = { yaw: 0, pitch: 1, roll: 2 };
  const mine = order[d0.key] ?? 0;
  // the turns outside this one, outermost first (the motion's matrix is slide . yaw . pitch . roll)
  const outer = dofs.map((d, i) => ({ d, v: Number(values[i]) || 0, i })).filter((t) => t.d.kind === 'rotary' && t.i !== k && (order[t.d.key] ?? 0) < mine)
    .sort((p, q) => (order[p.d.key] ?? 0) - (order[q.d.key] ?? 0));
  let m = IDENTITY.slice();
  for (const t of outer) m = mulMat(m, rotation([0, 0, 0], ax[t.d.axis], t.v));
  return { o, d: applyDir(m, ax[d0.axis]) };
}

/**
 * The whole move a joint makes on component 1: placed (unless as built), then moved by the motion about the joint
 * frame. -> { m, joint, target }.
 */
export function jointMove(F1, F2, { type = 'rigid', choices = {}, angle = 0, offset = [0, 0, 0], flip = false, values = [], asBuilt = false } = {}) {
  const { joint, target } = alignedFrames(F2, { angle, offset, flip });
  const place = asBuilt ? IDENTITY.slice() : placement(F1, target);
  const J = asBuilt ? F2 : joint;
  const m = mulMat(motionMatrix(J, jointDofs(type, choices), values), place);
  return { m, joint: J, target };
}

/**
 * A degree of motion held inside its limits (min / max: numbers or null for none) -> { v, held } (held: the value
 * was past a limit and is shown at it).
 */
export function holdInLimits(v, min, max) {
  let x = Number(v) || 0;
  const lo = Number.isFinite(min) ? min : -Infinity, hi = Number.isFinite(max) ? max : Infinity;
  if (lo > hi) return { v: x, held: false, reversed: true };
  const held = x < lo - 1e-9 || x > hi + 1e-9;
  x = Math.max(lo, Math.min(hi, x));
  return { v: x, held };
}
