// The duct tool's last leg onto what it ends on (round 7: its whole-inch lengths put a corner half an inch past the open
// end the duct was then drawn onto - the leg onto it slanted): the corner slides along the leg before it, a few inches at
// most. Made-up points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { squareLastLeg } from '../src/takeoff/place.js';

test('the corner slides along the leg before so the last leg is square; more than a few inches is left as drawn', () => {
  // east 291.8", then down to an open end 0.5" back west of the corner
  const out = squareLastLeg([[100, 700], [391.8, 700], [391.3, 650]]);
  assert.deepEqual(out.map((p) => p.map((v) => Math.round(v * 100) / 100)), [[100, 700], [391.3, 700], [391.3, 650]]);
  // a 45-degree leg onto the end: slid along so it is 45 degrees
  const o45 = squareLastLeg([[0, 0], [100, 0], [130.6, -30]]);
  const [a, e] = [o45[1], o45[2]];
  assert.ok(Math.abs(Math.abs(e[0] - a[0]) - Math.abs(e[1] - a[1])) < 1e-6 && Math.abs(a[1]) < 1e-9, 'on the first leg, 45 degrees on');
  // 5" off: meant, left alone; already square: the same
  const far = [[100, 700], [396.8, 700], [391.8, 650]];
  assert.deepEqual(squareLastLeg(far), far);
  const sq = [[100, 700], [391.8, 700], [391.8, 650]];
  assert.deepEqual(squareLastLeg(sq), sq);
  // two points: nothing to slide
  assert.deepEqual(squareLastLeg([[0, 0], [10, 1]]), [[0, 0], [10, 1]]);
});
