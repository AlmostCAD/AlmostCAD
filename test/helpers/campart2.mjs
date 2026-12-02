// MANUFACTURE fix-round tests (0.121 c121c): more made-up parts built by the kernel. Inches.
//   probePlate()   6 x 4 x 1 with a 2 x 1.5 pocket 1/2 deep, a 3/8 slot 1/4 deep (3.25..4.75 at y 0.75), a 1" bore
//                  through and four .201 holes through near the corners
//   domePart()     a 4 x 4 x 1/2 plate with a 3" ball's top half standing on it (the ball's middle on the plate's top)
//   shoulderShaft() turned about Y: a 3/4" front 1" long, a .95" body to 2.5" with a groove .188 wide down to .6"
import { handlers } from '../../src/kernel/engine.js';
import { run, rect } from '../golden/parts.mjs';
import { ORIGIN_FRAMES } from '../../src/kernel/occ.js';
import { initKernel } from './campart.mjs';

const XY = ORIGIN_FRAMES.XY;

export async function probePlate() {
  await initKernel();
  const top = { ...XY, o: [0, 0, 1] };
  const r = 0.1875;
  const slot = { outer: [
    { type: 'line', a: [3.25, 0.75 - r], b: [4.75, 0.75 - r] }, { type: 'arc', c: [4.75, 0.75], r, a0: -Math.PI / 2, a1: Math.PI / 2, ccw: true },
    { type: 'line', a: [4.75, 0.75 + r], b: [3.25, 0.75 + r] }, { type: 'arc', c: [3.25, 0.75], r, a0: Math.PI / 2, a1: 1.5 * Math.PI, ccw: true }], holes: [] };
  const feats = [
    { id: 'a', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' },
    { id: 'p', type: 'extrude', profiles: [{ frame: top, region: rect(2, 1.5, 0.75, 1.25) }], mode: 'one', ext1: 'distance', d1: -0.5, op: 'cut' },
    { id: 's', type: 'extrude', profiles: [{ frame: top, region: slot }], mode: 'one', ext1: 'distance', d1: -0.25, op: 'cut' },
    { id: 'b', type: 'hole', points: [{ p: [4.25, 2.25, 1], d: [0, 0, -1] }], dia: 1, through: true, kind: 'simple' },
    { id: 'h', type: 'hole', points: [[0.4, 0.4], [5.6, 0.4], [0.4, 3.6], [5.6, 3.6]].map(([x, y]) => ({ p: [x, y, 1], d: [0, 0, -1] })), dia: 0.201, through: true, kind: 'simple' },
  ];
  const st = await run(feats);
  if (st.some((s) => (s.status || s.result?.status) === 'error')) throw new Error(`probe plate: ${JSON.stringify(st)}`);
  return handlers.camModel({ index: feats.length - 1 }).result.bodies;
}

export async function domePart() {
  await initKernel();
  const feats = [
    { id: 'a', type: 'extrude', profiles: [{ frame: XY, region: rect(4, 4, -2, -2) }], mode: 'one', ext1: 'distance', d1: 0.5, op: 'new' },
    { id: 'd', type: 'sphere', frame: { ...XY, o: [0, 0, 0.5] }, center: [0, 0, 0.5], d: 3, op: 'join' },
    { id: 'c', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 6, -3, -3) }], mode: 'one', ext1: 'distance', d1: -2, op: 'cut' },
  ];
  const st = await run(feats);
  if (st.some((s) => (s.status || s.result?.status) === 'error')) throw new Error(`dome: ${JSON.stringify(st)}`);
  return handlers.camModel({ index: feats.length - 1 }).result.bodies;
}

export async function shoulderShaft() {
  await initKernel();
  const pts = [[0, 0], [0.475, 0], [0.475, 1.2], [0.3, 1.2], [0.3, 1.388], [0.475, 1.388], [0.475, 1.5], [0.375, 1.5], [0.375, 2.5], [0, 2.5]];
  const poly = { outer: pts.map((p, i) => ({ type: 'line', a: p, b: pts[(i + 1) % pts.length] })), holes: [] };
  await run([{ id: 'sh', type: 'revolve', profiles: [{ frame: XY, region: poly }], axis: { kind: 'line', o: [0, 0, 0], d: [0, 1, 0] }, mode: 'full', op: 'new' }]);
  return handlers.camModel({ index: 0 }).result.bodies;
}
/** Turned about Y: a 3/4" front 1 1/8" long (a small chamfer at its face), a groove .6" across and 1/8" wide right
 * behind it, a .95" body to the back: 2 1/2" long. */
export async function grooveShaft() {
  await initKernel();
  const pts = [[0, 0], [0.475, 0], [0.475, 1.25], [0.3, 1.25], [0.3, 1.375], [0.375, 1.375], [0.375, 2.45], [0.325, 2.5], [0, 2.5]];
  const poly = { outer: pts.map((p, i) => ({ type: 'line', a: p, b: pts[(i + 1) % pts.length] })), holes: [] };
  await run([{ id: 'gs', type: 'revolve', profiles: [{ frame: XY, region: poly }], axis: { kind: 'line', o: [0, 0, 0], d: [0, 1, 0] }, mode: 'full', op: 'new' }]);
  return handlers.camModel({ index: 0 }).result.bodies;
}
export { handlers };
