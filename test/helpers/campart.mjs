// MANUFACTURE tests: made-up parts built by the kernel - a test plate (a pocket, a slot, through holes, a bore, a blind
// tap drill hole) and a turned shaft (a shoulder, a groove, a threaded front). Inches.
import path from 'node:path';
import { handlers } from '../../src/kernel/engine.js';
import { run, rect, circle } from '../golden/parts.mjs';
import { ORIGIN_FRAMES } from '../../src/kernel/occ.js';

const XY = ORIGIN_FRAMES.XY;
let ready = null;
export const initKernel = () => (ready ||= handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') }));

/** The test plate: 6 x 4 x 3/4 with a 2 x 1.5 x 1/4 pocket, a 1/4 x 1/8 slot, two 1/4 through holes, a 3/4 through bore, a blind #7 hole. */
export async function testPlate() {
  await initKernel();
  const top = { ...XY, o: [0, 0, 0.75] };
  const slot = { outer: [
    { type: 'line', a: [0.875, 3.25], b: [2.125, 3.25] }, { type: 'arc', c: [2.125, 3.375], r: 0.125, a0: -Math.PI / 2, a1: Math.PI / 2, ccw: true },
    { type: 'line', a: [2.125, 3.5], b: [0.875, 3.5] }, { type: 'arc', c: [0.875, 3.375], r: 0.125, a0: Math.PI / 2, a1: 1.5 * Math.PI, ccw: true }], holes: [] };
  const feats = [
    { id: 'a', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 0.75, op: 'new' },
    { id: 'p', type: 'extrude', profiles: [{ frame: top, region: rect(2, 1.5, 0.75, 1.25) }], mode: 'one', ext1: 'distance', d1: -0.25, op: 'cut' },
    { id: 's', type: 'extrude', profiles: [{ frame: top, region: slot }], mode: 'one', ext1: 'distance', d1: -0.125, op: 'cut' },
    { id: 'h', type: 'hole', points: [[4.5, 1], [4.5, 3]].map(([x, y]) => ({ p: [x, y, 0.75], d: [0, 0, -1] })), dia: 0.25, through: true, kind: 'simple' },
    { id: 'b', type: 'hole', points: [{ p: [3.5, 2.75, 0.75], d: [0, 0, -1] }], dia: 0.75, through: true, kind: 'simple' },
    { id: 't', type: 'hole', points: [{ p: [5.25, 2, 0.75], d: [0, 0, -1] }], dia: 0.201, depth: 0.5, through: false, kind: 'simple' },
  ];
  const st = await run(feats);
  if (st.some((s) => (s.status || s.result?.status) === 'error')) throw new Error(`test plate: ${JSON.stringify(st)}`);
  return handlers.camModel({ index: feats.length - 1 }).result.bodies;
}

/** The shaft: 1" diameter, 4" long, a 3/4" front 1" long (threaded 3/4-10), a groove .188 wide down to .8" diameter. Turned about Y. */
export async function testShaft() {
  await initKernel();
  const pts = [[0, 0], [0.5, 0], [0.5, 1.4], [0.4, 1.4], [0.4, 1.588], [0.5, 1.588], [0.5, 3], [0.375, 3], [0.375, 4], [0, 4]];
  const poly = { outer: pts.map((p, i) => ({ type: 'line', a: p, b: pts[(i + 1) % pts.length] })), holes: [] };
  await run([{ id: 'sh', type: 'revolve', profiles: [{ frame: XY, region: poly }], axis: { kind: 'line', o: [0, 0, 0], d: [0, 1, 0] }, mode: 'full', op: 'new' }]);
  return handlers.camModel({ index: 0 }).result.bodies;
}
export { handlers };
