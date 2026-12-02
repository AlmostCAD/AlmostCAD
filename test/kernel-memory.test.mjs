// The geometry engine frees the shapes of the model states a rebuild drops (0.15.1). A crash check rebuilds the moving
// parts at every place; with the old shapes left for the garbage collector (which a few bytes of JS wrapper never wake
// up) the WASM heap grew by gigabytes until the engine broke on a user's PC.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers, __shapeForTests } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES, volumeOf } from '../src/kernel/occ.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const box = (id, w, h, d, x0 = 0, y0 = 0) => ({ id, type: 'extrude', profiles: [{ frame: XY, region: rect(w, h, x0, y0) }], mode: 'one', ext1: 'distance', d1: d, op: 'new' });
const axis = (id, bodies, dir, pos, extra = {}) => ({ id, type: 'maxis', name: id.toUpperCase(), bodies, kind: 'linear', axis: { kind: 'origin', name: dir }, pos, min: null, max: null, ...extra });
// a spring-like body: plenty of faces, so each moved copy is a real amount of heap
const coil = (id) => ({ id, type: 'coil', axis: { kind: 'origin', name: 'Z' }, mode: 'revPitch', diameter: 1.5, revs: 6, height: 2, pitch: 0.3, taper: 0, size: 0.125, offset: 0, section: 'circle', position: 'center', lefthand: false, op: 'new' });
const deleted = (s) => s && s._wrapped === null;

async function run(features, from = 0) {
  handlers.truncate({ from });
  const out = [];
  for (let i = from; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}

test('a rebuild from a feature frees the shapes only the dropped states held, and keeps the rest', async () => {
  const feats = [box('a', 2, 2, 1), box('b', 1, 1, 1, 5, 5), axis('x', ['a'], 'X', 1)];
  await run(feats);
  const before = __shapeForTests(1, 'a');     // a as built (still in state 1)
  const moved = __shapeForTests(2, 'a');      // a moved by the axis (only in state 2)
  const still = __shapeForTests(2, 'b');      // b, which the axis never touched: the same shape in states 1 and 2
  assert.notEqual(before, moved);
  assert.equal(still, __shapeForTests(1, 'b'));
  const { freed } = handlers.truncate({ from: 2 });
  assert.ok(freed >= 1, `freed ${freed}`);
  assert.ok(deleted(moved), 'the moved copy is freed');
  assert.ok(!deleted(before), 'the shape it was moved from stays');
  assert.ok(!deleted(still), 'a body the dropped feature never changed stays');
  assert.ok(Math.abs(volumeOf(before) - 4) < 1e-6, 'and still works');
  // the rebuild goes on as before
  const [r] = await run([...feats.slice(0, 2), axis('x', ['a'], 'X', 3)], 2);
  assert.equal(r.status, 'ok');
  const now = (await handlers.massProps({ index: 2, bodyId: 'a' })).bbox;
  assert.ok(Math.abs(now.min[0] - 3) < 1e-6);
});

test('dropping every state frees every shape (a new design)', async () => {
  const feats = [box('a', 2, 2, 1), box('b', 1, 1, 1, 5, 5)];
  await run(feats);
  const a = __shapeForTests(0, 'a'), b = __shapeForTests(1, 'b');
  handlers.truncate({ from: 0 });
  assert.ok(deleted(a) && deleted(b));
  assert.equal(handlers.stats().states, 0);
});

test('a crash check\'s worth of rebuilds frees every copy it made and does not grow the heap', async () => {
  const feats = [coil('s'), axis('x', ['s'], 'X', 0)];
  await run(feats);
  // warm up: the heap settles at what one rebuild needs
  for (let k = 0; k < 20; k++) await run([feats[0], axis('x', ['s'], 'X', k / 10)], 1);
  const h0 = handlers.stats().heap;
  const f0 = handlers.stats().freed;
  const copies = [];
  for (let k = 0; k < 300; k++) {
    await run([feats[0], axis('x', ['s'], 'X', (k % 50) / 10 + 0.05)], 1);
    copies.push(__shapeForTests(1, 's'));
  }
  const st = handlers.stats();
  assert.ok(st.freed - f0 >= 299, `freed ${st.freed - f0} moved copies`);
  // every copy but the one in the design now was freed when its rebuild was dropped, not left for the collector
  assert.equal(copies.slice(0, -1).filter((c) => !deleted(c)).length, 0);
  assert.ok(!deleted(copies.at(-1)));
  assert.ok(!deleted(__shapeForTests(0, 's')), 'the spring as built stays');
  assert.ok(st.heap - h0 <= 8 * 1024 * 1024, `heap grew ${((st.heap - h0) / 1048576).toFixed(1)} MB`);
});

test('the health check passes on a working engine, and a feature that fails (an impossible fillet) leaves it working', async () => {
  const { healthy, fatalError } = await import('../src/kernel/engine.js');
  assert.equal(healthy(), true, 'a working engine passes');
  handlers.truncate({ from: 0 });
  const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
  const sq = { outer: [
    { type: 'line', a: [0, 0], b: [2, 0] }, { type: 'line', a: [2, 0], b: [2, 2] },
    { type: 'line', a: [2, 2], b: [0, 2] }, { type: 'line', a: [0, 2], b: [0, 0] },
  ], holes: [] };
  const st = await handlers.evalFeature({ index: 0, feature: { id: 'b', type: 'extrude', profiles: [{ frame: XY, region: sq }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' } });
  assert.notEqual(st.status, 'error', st.message);
  // every edge rounded to 5 on a 2 x 2 x 1 block: OpenCascade refuses (a C++ exception, not a stop)
  const topo = handlers.topoSigs({ index: 0, bodyId: 'b' });
  const edges = topo.edges.map((sig) => ({ body: 'b', kind: 'edge', sig }));
  const r = await handlers.evalFeature({ index: 1, feature: { id: 'f', type: 'fillet', edges, r: 5 } });
  assert.equal(r.status, 'error', 'the fillet fails');
  // in plain words on the timeline (0.15.2): not "WebAssembly.Exception" or a C++ pointer number; now the
  // words name the edges that broke it (was "Fillet failed (radius too large?)")
  assert.match(r.message, /^These 12 edges can't take a 5" fillet: the radius is bigger than the faces beside them allow$/, r.message);
  assert.equal(r.faulty.length, 12);
  assert.doesNotMatch(r.message, /WebAssembly|Exception|\d{4,}/, r.message);
  assert.equal(fatalError(), null, 'not a stop of the engine');
  assert.equal(healthy(), true, 'the engine still works');
});
