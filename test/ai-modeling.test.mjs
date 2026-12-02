// AI-control modeling fixes (0.86.0) in the kernel and the reference helpers: a round profile extruded with a taper
// (the draft cannot take a round side: a cone frustum), a sweep path picked out of order (chained end to end, not
// stopped at the first gap), a path that is not one chain (said), and the words for face and edge kinds.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { chainPath } from '../src/kernel/features/solid.js';
import { geomTypeOf } from '../src/automation/refs.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const YZ = { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] };
const circle = (r, c = [0, 0]) => ({ outer: [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: Math.PI * 2, ccw: true }], holes: [] });
const square = (s) => ({ outer: [{ type: 'line', a: [0, 0], b: [s, 0] }, { type: 'line', a: [s, 0], b: [s, s] }, { type: 'line', a: [s, s], b: [0, s] }, { type: 'line', a: [0, s], b: [0, 0] }], holes: [] });
const extrude = (region, d1, taper1) => ({ id: 'e', type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, taper1, op: 'new', startOffset: 0 });
async function one(feature) {
  handlers.truncate({ from: 0 });
  return handlers.evalFeature({ index: 0, feature });
}

test('a round pin extruded 0.3 with a -5 degree taper is a cone frustum (it was "Taper failed")', async () => {
  const st = await one(extrude(circle(0.5), 0.3, -5));
  assert.equal(st.status, 'ok', st.message);
  const p = await handlers.massProps({ index: 0, bodyId: 'e' });
  const R = 0.5, r = 0.5 - 0.3 * Math.tan(5 * Math.PI / 180), h = 0.3;
  near(p.volume, (Math.PI * h / 3) * (R * R + R * r + r * r), 1e-4, 'volume: ');
  near(p.bbox.max[2], 0.3, 1e-6, 'height: ');
  near(p.bbox.max[0], 0.5, 1e-4, 'base radius: ');
});

test('a positive taper widens the round; one that closes it before the end says how long it can be', async () => {
  const st = await one(extrude(circle(0.5), 1, 10));
  assert.equal(st.status, 'ok', st.message);
  const p = await handlers.massProps({ index: 0, bodyId: 'e' });
  near(p.bbox.max[0], 0.5 + Math.tan(10 * Math.PI / 180), 1e-3, 'top radius: ');
  const bad = await one(extrude(circle(0.5), 5, -10));
  assert.equal(bad.status, 'error');
  assert.match(bad.message, /closes the 1 in round before the end of the extrusion \(at 10 degrees it can be at most 2\.836 in long\)/);
});

test('a square tapers as before (the draft)', async () => {
  const st = await one(extrude(square(2), 1, -5));
  assert.equal(st.status, 'ok', st.message);
  const p = await handlers.massProps({ index: 0, bodyId: 'e' });
  assert.ok(p.volume < 4 && p.volume > 3, `volume ${p.volume}`);
});

test('a sweep path picked out of order is chained end to end: the sweep goes the whole way', async () => {
  const legs = [{ type: 'line', a: [10, 0, 0], b: [10, 6, 0] }, { type: 'line', a: [10, 0, 0], b: [0, 0, 0] }]; // second leg first, first leg backwards
  const st = await one({ id: 'w', type: 'sweep', profiles: [{ frame: YZ, region: circle(0.25) }], path: legs, pathEdges: [], orientation: 'perpendicular', op: 'new' });
  assert.equal(st.status, 'ok', st.message);
  const p = await handlers.massProps({ index: 0, bodyId: 'w' });
  near(p.bbox.max[0], 10.25, 1e-3, 'reaches the corner: ');
  near(p.bbox.max[1], 6, 1e-3, 'and the end of the second leg: ');
});

test('chainPath orders pieces end to end and refuses a path with a gap', () => {
  const a = { type: 'line', a: [0, 0, 0], b: [1, 0, 0] }, b = { type: 'line', a: [1, 1, 0], b: [1, 0, 0] }, c = { type: 'line', a: [1, 1, 0], b: [3, 1, 0] };
  const order = chainPath([c, a, b]).map((s) => [a, b, c].indexOf(s));
  assert.ok(JSON.stringify(order) === '[0,1,2]' || JSON.stringify(order) === '[2,1,0]', `order ${order}`);
  assert.throws(() => chainPath([a, { type: 'line', a: [5, 5, 0], b: [6, 5, 0] }]), /not one connected chain/);
  // zero-length pieces are dropped, a single piece is itself
  assert.equal(chainPath([a]).length, 1);
});

test('face and edge kinds take everyday words', () => {
  assert.equal(geomTypeOf('cylinder', 'face'), 'CYLINDRE');
  assert.equal(geomTypeOf('Cylindrical', 'face'), 'CYLINDRE');
  assert.equal(geomTypeOf('flat', 'face'), 'PLANE');
  assert.equal(geomTypeOf('PLANE', 'face'), 'PLANE');
  assert.equal(geomTypeOf('arc', 'edge'), 'CIRCLE');
  assert.equal(geomTypeOf('straight', 'edge'), 'LINE');
  assert.equal(geomTypeOf('spline', 'edge'), 'BSPLINE_CURVE');
});

test('a shell the geometry engine cannot make (a loft\'s curved sides) is refused, not an "ok" that changed nothing', async () => {
  const XY14 = { o: [0, 0, 14], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
  const rect = (w, h) => ({ outer: [{ type: 'line', a: [-w / 2, -h / 2], b: [w / 2, -h / 2] }, { type: 'line', a: [w / 2, -h / 2], b: [w / 2, h / 2] }, { type: 'line', a: [w / 2, h / 2], b: [-w / 2, h / 2] }, { type: 'line', a: [-w / 2, h / 2], b: [-w / 2, -h / 2] }], holes: [] });
  handlers.truncate({ from: 0 });
  const lf = await handlers.evalFeature({ index: 0, feature: { id: 'L', type: 'loft', sections: [{ region: rect(24, 16), frame: XY }, { region: circle(6), frame: XY14 }], op: 'new' } });
  assert.equal(lf.status, 'ok', lf.message);
  const top = handlers.topoSigs({ index: 0, bodyId: 'L' }).faces.find((f) => f.t === 'PLANE' && f.n?.[2] > 0.99);
  const sh = await handlers.evalFeature({ index: 1, feature: { id: 'S', type: 'shell', faces: [{ kind: 'face', body: 'L', sig: top }], t: 0.25, direction: 'inside' } });
  assert.equal(sh.status, 'error');
  assert.match(sh.message, /^Shell left the body as it was: the geometry engine could not make 0\.25 in walls on it/);
  // a box shells as before
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: extrude(square(4), 2, 0) });
  const bt = handlers.topoSigs({ index: 0, bodyId: 'e' }).faces.find((f) => f.t === 'PLANE' && f.n?.[2] > 0.99);
  const ok = await handlers.evalFeature({ index: 1, feature: { id: 'S2', type: 'shell', faces: [{ kind: 'face', body: 'e', sig: bt }], t: 0.1, direction: 'inside' } });
  assert.equal(ok.status, 'ok', ok.message);
});
