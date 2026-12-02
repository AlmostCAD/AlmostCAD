// insidePoints (0.86.0): which points lie inside a body. A hole an AI makes from a sketch on the plane under a plate
// looks a little way along its line both ways with it, to drill into the metal instead of out of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
// a 6 x 4 plate, 1/4 thick, standing on XY (z 0 to 0.25), and a thin 26 ga sheet (0.018) beside it
const plate = { id: 'p', type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w: 6, l: 4, h: 0.25, op: 'new' };
const sheet = { id: 's', type: 'primitive', shape: 'box', frame: { ...XY, o: [10, 0, 0] }, p0: [0, 0], w: 4, l: 4, h: 0.018, op: 'new' };

test('points a little way into a plate are inside it; points above or below it are not', async () => {
  handlers.truncate({ from: 0 });
  assert.equal((await handlers.evalFeature({ index: 0, feature: plate })).status, 'ok');
  const { inside } = handlers.insidePoints({ index: 0, points: [[1, 1, 0.005], [1, 1, -0.005], [1, 1, 0.3], [5, 3, 0.245], [7, 1, 0.1]] });
  assert.deepEqual(inside, [true, false, false, true, false]);
});

test('a thin sheet: 0.005 in into 26 ga is inside it', async () => {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: plate });
  assert.equal((await handlers.evalFeature({ index: 1, feature: sheet })).status, 'ok');
  const { inside } = handlers.insidePoints({ index: 1, points: [[12, 2, 0.005], [12, 2, -0.005], [12, 2, 0.013]] });
  assert.deepEqual(inside, [true, false, true]);
  // only the bodies named
  assert.deepEqual(handlers.insidePoints({ index: 1, points: [[12, 2, 0.005], [1, 1, 0.1]], ids: ['p'] }).inside, [false, true]);
});
