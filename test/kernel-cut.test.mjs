// A cut that removes nothing (0.15.2): the tool sits in a hole already cut, or only meets a face from outside. The
// feature keeps building, says so on the timeline (a warning) and leaves the body as it was; a cut that reaches no body's
// box still fails ("No body to cut"), and a cut that takes material is plain ok.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers, __shapeForTests } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES, volumeOf } from '../src/kernel/occ.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const up = (z) => ({ ...XY, o: [0, 0, z] });
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const ext = (id, w, h, d, x0, y0, op, frame = XY) => ({ id, type: 'extrude', profiles: [{ frame, region: rect(w, h, x0, y0) }], mode: 'one', ext1: 'distance', d1: d, op });

async function run(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}

test('a cut that removes nothing warns and leaves the body as it was', async () => {
  const feats = [
    ext('plate', 4, 4, 1, 0, 0, 'new'),
    ext('hole', 1, 1, 1, 1.5, 1.5, 'cut'),           // takes a 1 x 1 x 1 square hole out
    ext('inHole', 0.5, 0.5, 1, 1.75, 1.75, 'cut'),   // inside that hole: nothing left to take
    ext('onTop', 1, 1, 1, 0.2, 0.2, 'cut', up(1)),   // from the top face upward: only meets the face
    ext('far', 1, 1, 1, 10, 10, 'cut'),              // nowhere near the plate
    ext('notch', 1, 1, 1, 0, 2.5, 'cut'),            // a notch off the edge: takes material
  ];
  const out = await run(feats);
  assert.equal(out[0].status, 'ok');
  assert.equal(out[1].status, 'ok', out[1].message);
  assert.ok(Math.abs(volumeOf(__shapeForTests(1, 'plate')) - 15) < 1e-6, 'the hole takes 1 cu in');
  for (const k of [2, 3]) {
    assert.equal(out[k].status, 'warn', `${feats[k].id}: ${out[k].status} ${out[k].message}`);
    assert.match(out[k].message, /The cut removes nothing: it does not reach into any body/);
    // the body is the very shape it was (not a copy cut by nothing)
    assert.equal(__shapeForTests(k, 'plate'), __shapeForTests(k - 1, 'plate'));
    assert.deepEqual(out[k].result.modified, []);
  }
  assert.equal(out[4].status, 'error');
  assert.match(out[4].message, /No body to cut/);
  assert.equal(out[5].status, 'ok', out[5].message);
  assert.deepEqual(out[5].result.modified, ['plate']);
  assert.ok(Math.abs(volumeOf(__shapeForTests(5, 'plate')) - 14) < 1e-6, 'the notch takes 1 cu in');
});

test('a cut over two bodies that reaches into one changes that one alone, with no warning', async () => {
  const feats = [
    ext('a', 2, 2, 1, 0, 0, 'new'),
    ext('b', 2, 2, 1, 3, 0, 'new'),
    ext('h', 0.5, 0.5, 1, 0.75, 0.75, 'cut'),        // through a only
    ext('wide', 4, 0.5, 1, 0.75, 0.75, 'cut', up(1)), // over both, from their tops upward: nothing
    ext('both', 4.5, 0.25, 1, 0.5, 1.5, 'cut'),      // a slot across both
  ];
  const out = await run(feats);
  assert.equal(out[2].status, 'ok');
  assert.deepEqual(out[2].result.modified, ['a']);
  assert.equal(__shapeForTests(2, 'b'), __shapeForTests(1, 'b'), 'b is not touched');
  assert.equal(out[3].status, 'warn');
  assert.equal(out[4].status, 'ok', out[4].message);
  assert.deepEqual([...out[4].result.modified].sort(), ['a', 'b']);
});
