// STEP files like McMaster-Carr's, made here (no file is ever fetched from McMaster-Carr): parts drawn the ways catalog
// models come — any axis, any origin, millimetres or inches. Used by test/mcmaster.test.mjs and e2e/flow20.mjs; the
// kernel (OpenCascade) must be initialised first.
import { R } from '../src/kernel/occ.js';

/** A solid of revolution about Z from a closed [r, z] outline (r >= 0). */
export function revolved(pts) {
  let d = R.draw(pts[0]);
  for (const p of pts.slice(1)) d = d.lineTo(p);
  return d.close().sketchOnPlane('XZ').revolve([0, 0, 1]);
}
/** 1/4-20 x 1 socket head cap screw (head 3/8 x 1/4), seat at z 0. */
export const shcs = () => revolved([[0, -1], [0.125, -1], [0.125, 0], [0.1875, 0], [0.1875, 0.25], [0, 0.25]]);
/** 1/4-20 x 1 flat head screw (82° head to 1/2), head top at z 0.1438. */
export const flatHead = () => revolved([[0, -1], [0.125, -1], [0.125, 0], [0.25, 0.1438], [0, 0.1438]]);
/** 1/4 x 1 dowel pin. */
export const pin = () => revolved([[0, 0], [0.125, 0], [0.125, 1], [0, 1]]);
/** 1/4 flat washer. */
export const washer = () => revolved([[0.14, 0], [0.31, 0], [0.31, 0.065], [0.14, 0.065]]);
/** A flanged rivet nut: body 0.3 x 0.4 under a 1/2 x 0.04 flange. */
export const rivetNut = () => revolved([[0.1, -0.4], [0.15, -0.4], [0.15, 0], [0.25, 0], [0.25, 0.04], [0.1, 0.04]]);
/** 1/4-20 hex nut (7/16 across flats, 7/32 thick). */
export function hexNut() {
  const af = 7 / 16;
  return R.drawPolysides(af / Math.sqrt(3), 6).cut(R.drawCircle(0.1)).sketchOnPlane('XY').extrude(7 / 32);
}
/** 1/4-20 x 1 hex bolt. */
export function hexBolt() {
  const af = 7 / 16;
  return R.drawPolysides(af / Math.sqrt(3), 6).sketchOnPlane('XY').extrude(5 / 32).fuse(R.makeCylinder(0.125, 1, [0, 0, -1], [0, 0, 1]));
}
/** A 1/4-20 x 1 hex flange bolt: a 3/8 hex on a 5/8 flange (wider than the hex), seat under the flange at z 0. */
export function flangeBolt() {
  const af = 3 / 8;
  const hex = R.drawPolysides(af / Math.sqrt(3), 6).sketchOnPlane('XY', [0, 0, 0.04]).extrude(0.15);
  return revolved([[0, -1], [0.125, -1], [0.125, 0], [0.3125, 0], [0.3125, 0.04], [0, 0.04]]).fuse(hex);
}
/** An L bracket: a 2 x 1 base 1/8 thick and a 1-1/2 tall leg (not round: it sits on its largest flat face). */
export function bracket() {
  return R.makeBaseBox(2, 1, 0.125).translate(1, 0.5, 0).fuse(R.makeBaseBox(0.125, 1, 1.5).translate(0.0625, 0.5, 0));
}
/** The shape as a catalog file draws it: turned (axis along `axis`), moved, in mm or inches; the STEP text. */
export async function stepOf(shape, { axis = 'Z', move = [0, 0, 0], unit = 'INCH' } = {}) {
  let s = shape;
  if (axis === 'Y') s = s.rotate(-90, [0, 0, 0], [1, 0, 0]);
  if (axis === 'X') s = s.rotate(90, [0, 0, 0], [0, 1, 0]);
  if (axis === '-Z') s = s.rotate(180, [0, 0, 0], [1, 0, 0]);
  s = s.translate(move[0], move[1], move[2]);
  if (unit === 'MM') s = s.scale(25.4, [0, 0, 0]);
  const text = await R.exportSTEP([{ shape: s, name: 'part' }], { unit, modelUnit: unit }).text();
  R.getOC().Interface_Static.SetCVal('xstep.cascade.unit', 'MM');
  return text;
}

/** A 1/4-20 flange nut: a 7/16 hex 0.2 tall on a 0.7 x 0.05 flange (it bears on the flange). */
export function flangeNut() {
  const af = 7 / 16;
  const hex = R.drawPolysides(af / Math.sqrt(3), 6).cut(R.drawCircle(0.1)).sketchOnPlane('XY', [0, 0, 0.05]).extrude(0.2);
  return revolved([[0.1, 0], [0.35, 0], [0.35, 0.05], [0.1, 0.05]]).fuse(hex);
}
/** A 1/4-20 nylon-insert locknut: a 7/16 hex 7/32 tall under a 0.38 collar 0.125 tall (it bears on the hex). */
export function nylonNut() {
  const af = 7 / 16;
  const hex = R.drawPolysides(af / Math.sqrt(3), 6).cut(R.drawCircle(0.1)).sketchOnPlane('XY').extrude(7 / 32);
  return hex.fuse(revolved([[0.1, 7 / 32], [0.19, 7 / 32], [0.19, 7 / 32 + 0.125], [0.1, 7 / 32 + 0.125]]));
}
/** A 1/4-20 self-clinching nut for sheet metal: a round body 0.5 x 0.2 over a 0.3 x 0.06 shank that goes in the hole. */
export function clinchNut() {
  return revolved([[0.1, -0.06], [0.15, -0.06], [0.15, 0], [0.25, 0], [0.25, 0.2], [0.1, 0.2]]);
}
/** A cap screw with a separate flat washer under its head (two solids in one file, the washer wider than the head). */
export function screwAndWasher() {
  const w = revolved([[0.135, 0], [0.31, 0], [0.31, 0.065], [0.135, 0.065]]);
  const s = revolved([[0, -1], [0.125, -1], [0.125, 0.065], [0.1875, 0.065], [0.1875, 0.315], [0, 0.315]]);
  return R.makeCompound([s, w]);
}
/** A 1/4-20 cap (acorn) nut: a 7/16 hex 0.28 tall under a round crown 0.4 across up to 0.5, bored blind to 0.35. */
export function capNut() {
  const af = 7 / 16;
  const hex = R.drawPolysides(af / Math.sqrt(3), 6).sketchOnPlane('XY').extrude(0.28);
  const body = hex.fuse(revolved([[0, 0.28], [0.2, 0.28], [0.2, 0.5], [0, 0.5]]));
  return body.cut(R.makeCylinder(0.1, 0.35, [0, 0, -0.01], [0, 0, 1]));
}
/** A round 10-32 standoff, 1/4 across and 3/4 long, bored through. */
export const standoff = () => revolved([[0.08, 0], [0.125, 0], [0.125, 0.75], [0.08, 0.75]]);
/** A 3 x 1/2 aluminum disc with a tapped (drill size) hole 1 in off its centre. */
export function disc() {
  return R.makeCylinder(1.5, 0.5, [0, 0, 0], [0, 0, 1]).cut(R.makeCylinder(0.1005, 0.7, [1, 0, -0.1], [0, 0, 1]));
}
/** A 1/4 x 3/4 clevis pin: a 3/8 x 1/8 head, a 5/64 cross hole near its tip. */
export function clevisPin() {
  const pinBody = revolved([[0, -0.75], [0.125, -0.75], [0.125, 0], [0.1875, 0], [0.1875, 0.125], [0, 0.125]]);
  return pinBody.cut(R.makeCylinder(5 / 128, 0.4, [-0.2, 0, -0.65], [1, 0, 0]));
}
