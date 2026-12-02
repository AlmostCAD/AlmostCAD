// A part's own shop drawing shows it as made (0.15.1): a lever a machine axis has turned, or a part in a component that
// was moved into place, is drawn as it was modelled. A drawing of
// several parts (an assembly) shows them where they stand. The view says how the part was moved (pose), so a point
// given where it stands can be found on the sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { applyPoint, invertRigid } from '../src/kernel/xform.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const box = (id, w, h, d, x0 = 0, y0 = 0) => ({ id, type: 'extrude', profiles: [{ frame: XY, region: rect(w, h, x0, y0) }], mode: 'one', ext1: 'distance', d1: d, op: 'new' });
const rotary = (id, bodies, deg) => ({ id, type: 'maxis', name: id.toUpperCase(), bodies, kind: 'rotary', axis: { kind: 'origin', name: 'Z' }, pos: deg, min: null, max: null });
const slide = (id, bodies, d) => ({ id, type: 'maxis', name: id.toUpperCase(), bodies, kind: 'linear', axis: { kind: 'origin', name: 'X' }, pos: d, min: null, max: null });
const top = { dir: [0, 0, 1], x: [1, 0, 0] };
const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const size = (r) => [r.bbox[2] - r.bbox[0], r.bbox[3] - r.bbox[1]]; // the view box: [x0, y0, x1, y1]

async function run(features) {
  handlers.truncate({ from: 0 });
  for (let i = 0; i < features.length; i++) {
    const st = await handlers.evalFeature({ index: i, feature: features[i] });
    assert.notEqual(st.status, 'error', st.message);
  }
  return features.length - 1;
}

test('a lever turned 30 deg by its axis: its own drawing shows it square, as made', async () => {
  const at = await run([box('lever', 6, 1, 0.25), box('post', 1, 1, 1, 8, 0), rotary('a', ['lever'], 30), slide('s', ['lever'], 2)]);
  const solo = handlers.projectView({ index: at, ids: ['lever'], ...top });
  const [w, h] = size(solo);
  near(w, 6); near(h, 1);
  assert.ok(solo.pose, 'the view says how the part was moved');
  // a corner where the lever stands now is the corner as made, taken back through the pose
  const now = applyPoint(solo.pose, [6, 1, 0]);
  const back = applyPoint(invertRigid(solo.pose), now);
  near(back[0], 6); near(back[1], 1); near(back[2], 0);
  // the lever and the post together (an assembly view): where they stand, the lever turned
  const both = handlers.projectView({ index: at, ids: ['lever', 'post'], ...top });
  assert.equal(both.pose, null);
  const [W] = size(both);
  assert.ok(W > 6.2, `assembly width ${W}`);
});

test('the drawing of a part that was never moved is as before, and an unmoved axis changes nothing', async () => {
  const at = await run([box('plate', 3, 2, 0.25), rotary('a', ['plate'], 0)]);
  const r = handlers.projectView({ index: at, ids: ['plate'], ...top });
  const [w, h] = size(r);
  near(w, 3); near(h, 2);
  // at 0 deg the pose is no move at all
  const p = r.pose ? applyPoint(r.pose, [3, 2, 0]) : [3, 2, 0];
  near(p[0], 3); near(p[1], 2);
});

test('the view of a part as made is the same wherever the axis stands (no new projection while sliders move)', async () => {
  const at = await run([box('lever', 6, 1, 0.25), rotary('a', ['lever'], 10)]);
  const r1 = handlers.projectView({ index: at, ids: ['lever'], ...top });
  const at2 = await run([box('lever', 6, 1, 0.25), rotary('a', ['lever'], 75)]);
  const r2 = handlers.projectView({ index: at2, ids: ['lever'], ...top });
  near(size(r1)[0], size(r2)[0]);
  near(size(r1)[1], size(r2)[1]);
});

test('a dimension on a part\'s own view is anchored as made, and one stored where the part stood still finds its edge', async () => {
  const at = await run([box('lever', 6, 1, 0.25), box('post', 1, 1, 1, 8, 0), rotary('a', ['lever'], 30)]);
  const v = handlers.projectView({ index: at, ids: ['lever'], ...top });
  assert.equal(v.asMade, true, 'a one-part view is drawn as made');
  const pts = v.bodies[0].snaps.pts;
  // the far corner of the lever as made, where the view drew it
  let k = -1;
  for (let j = 0; j + 3 < pts.length; j += 4) if (Math.abs(pts[j] - 6) < 1e-6 && Math.abs(pts[j + 1] - 1) < 1e-6) { k = j; break; }
  assert.ok(k >= 0, 'the corner (6, 1) is a snap of the view');
  const [u, w, ei, code] = pts.slice(k, k + 4);
  const atOf = ['s', 'e', 'm', 'c'][code];
  const made = handlers.sig({ index: at, bodyId: 'lever', kind: 'edge', i: ei, made: true }).sig;
  const stood = handlers.sig({ index: at, bodyId: 'lever', kind: 'edge', i: ei }).sig; // as 0.15.0 stored it
  assert.ok(Math.hypot(made.m[0] - stood.m[0], made.m[1] - stood.m[1]) > 0.1, 'the two signatures are in different places');
  const r = handlers.projectView({ index: at, ids: ['lever'], ...top, anchors: [
    { body: 'lever', sig: made, at: atOf, made: true },
    { body: 'lever', sig: stood, at: atOf },
  ] });
  for (const [n, a] of r.anchors.entries()) {
    assert.ok(a, `anchor ${n} found`);
    near(a.p[0], u); near(a.p[1], w);
  }
  // several parts (an assembly view) are where they stand: not as made
  const both = handlers.projectView({ index: at, ids: ['lever', 'post'], ...top });
  assert.equal(both.asMade, false);
});

test('a feature after the axis (a hole cut in the turned lever) keeps the pose: its own drawing is still square, with the hole', async () => {
  const hole = { id: 'h', type: 'extrude', profiles: [{ frame: { o: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, region: rect(0.5, 0.5, 0, 0) }], mode: 'one', ext1: 'distance', d1: 3, op: 'cut' };
  // the hole's tool is placed where the lever stands after the turn (30 deg about Z at the origin): its first 1/2 x 1/2 corner square
  const at = await run([box('lever', 6, 1, 0.25), box('post', 1, 1, 1, 8, 0), rotary('a', ['lever'], 30), hole]);
  const solo = handlers.projectView({ index: at, ids: ['lever'], ...top });
  const [w, h] = size(solo);
  near(w, 6); near(h, 1);
  assert.ok(solo.pose, 'still posed after the cut');
  // the cut is in the drawing: the view's outline has more than the four corners of a plain bar
  const pts = solo.bodies[0].snaps.pts.length / 4;
  assert.ok(pts > 8, `the hole's corners are there (${pts} snap points)`);
});
