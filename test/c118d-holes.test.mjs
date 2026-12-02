// (0.118.0 c118d) The holes a round Extrude cut hands the drawing are measured against the material it cuts: a cut exactly
// through a 1 in plate is THRU (not 1 in deep), a cut run Through All starts where the plate does (not 100 in off the
// sketch plane), a blind cut is as deep as the material it went into, a cut deeper than the plate is THRU. Made-up plates.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { roundCutHoles } from '../src/kernel/features/roundcuts.js';
import { viewHoles } from '../src/drawings/holes.js';

const near = (a, b, t = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const XY = ORIGIN_FRAMES.XY;
const line = (a, b) => ({ type: 'line', a, b });
const rect = (w, h) => ({ outer: [line([0, 0], [w, 0]), line([w, 0], [w, h]), line([w, h], [0, h]), line([0, h], [0, 0])], holes: [] });
const circle = (r, c) => ({ outer: [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }], holes: [] });
const at = (z) => ({ ...XY, o: [0, 0, z] });

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

/** A 6 x 4 plate 1 in thick (z 0 .. 1), then one cut; the cut's holes. */
async function holesOf(cut) {
  handlers.truncate({ from: 0 });
  const r0 = await handlers.evalFeature({ index: 0, feature: { id: 'p', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' } });
  assert.equal(r0.status, 'ok');
  const r1 = await handlers.evalFeature({ index: 1, feature: { id: 'c', type: 'extrude', mode: 'one', ext1: 'distance', d1: 1, op: 'cut', targets: null, ...cut } });
  assert.equal(r1.status, 'ok', r1.message);
  return r1.result.holes || [];
}

test('a round cut exactly through a 1 in plate (distance -1 in) is THRU, from the top face', async () => {
  const [h] = await holesOf({ profiles: [{ frame: at(1), region: circle(0.5, [2, 2]) }], d1: -1 });
  assert.equal(h.through, true, 'THRU');
  assert.equal(h.depth, 0);
  near(h.p[2], 1, 1e-6, 'starts on the top face');
  assert.deepEqual(h.d.map((x) => Math.round(x)), [0, 0, -1]);
});

test('a cut run Through All both ways from the plate\'s middle starts on the plate, not 100 in off it', async () => {
  const [h] = await holesOf({ profiles: [{ frame: at(0.5), region: circle(0.25, [4, 2]) }], mode: 'symmetric', ext1: 'all' });
  assert.equal(h.through, true);
  assert.ok(Math.abs(h.p[2]) < 1e-6 || Math.abs(h.p[2] - 1) < 1e-6, `starts on a face of the plate (z ${h.p[2]})`);
});

test('a blind cut is as deep as the material it went into; one deeper than the plate is THRU', async () => {
  const [b] = await holesOf({ profiles: [{ frame: at(1), region: circle(0.25, [2, 2]) }], d1: -0.375 });
  assert.equal(b.through, false); near(b.depth, 0.375); near(b.p[2], 1);
  const [d] = await holesOf({ profiles: [{ frame: at(1), region: circle(0.25, [2, 2]) }], d1: -1.5 });
  assert.equal(d.through, true, 'past the bottom: THRU'); assert.equal(d.depth, 0);
  // started 1/2 in above the plate: the hole starts on the plate, its depth is the material it went into
  const [s] = await holesOf({ profiles: [{ frame: at(1.5), region: circle(0.25, [2, 2]) }], d1: -0.75 });
  assert.equal(s.through, false); near(s.p[2], 1); near(s.depth, 0.25);
  // a circle cut in the air next to the plate is no hole
  handlers.truncate({ from: 0 });
  const none = await holesOf({ profiles: [{ frame: at(1), region: circle(0.25, [2, 2]) }, { frame: at(1), region: circle(0.25, [9, 2]) }], d1: -1 });
  assert.equal(none.length, 1, 'the circle off the plate makes no hole');
});

test('the drawing: the THRU hole seen from the side runs the plate\'s whole thickness', async () => {
  const holes = (await holesOf({ profiles: [{ frame: at(1), region: circle(0.5, [2, 2]) }], d1: -1 })).map((h) => ({ ...h, key: 'c:0', feature: 'c' }));
  const front = { frame: { d: [0, 1, 0], x: [1, 0, 0], y: [0, 0, 1] }, circles: [], bodies: [], bbox: [0, 0, 6, 1] };
  const [v] = viewHoles(holes, front);
  assert.equal(v.through, true);
  near(v.c[1], 1);
});

test('roundCutHoles takes the measure: null drops the hole, a measure sets the start, depth and THRU', () => {
  const spans = [{ region: circle(0.25, [1, 2]), frame: at(0.5), n: [0, 0, 1], a0: 0, a1: -1, all: false }];
  assert.equal(roundCutHoles(spans, () => null).length, 0);
  const [h] = roundCutHoles(spans, () => ({ entry: -0.25, exit: -0.75, through: false }));
  near(h.p[2], 0.25); near(h.depth, 0.5); assert.equal(h.through, false);
  const [k] = roundCutHoles(spans, () => { throw new Error('no'); });
  assert.equal(k.depth, 1, 'a measure that fails: as before');
});
