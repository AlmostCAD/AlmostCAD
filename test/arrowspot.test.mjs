import test from 'node:test';
import assert from 'node:assert/strict';
import { faceMiddle, regionMiddle, profileMiddle } from '../src/commands/arrowSpot.js';

const seg = (a, b) => ({ type: 'line', a, b });
const rect = (x0, y0, x1, y1) => [seg([x0, y0], [x1, y0]), seg([x1, y0], [x1, y1]), seg([x1, y1], [x0, y1]), seg([x0, y1], [x0, y0])];
const lshape = () => [seg([0, 0], [10, 0]), seg([10, 0], [10, 1]), seg([10, 1], [1, 1]), seg([1, 1], [1, 10]), seg([1, 10], [0, 10]), seg([0, 10], [0, 0])];
const bbox = (min, max) => ({ min, max });

test('a rectangle profile: the area centre', () => {
  const c = regionMiddle({ outer: rect(2, 2, 12, 8), holes: [], sample: [3, 3], bbox: bbox([2, 2], [12, 8]) });
  assert.ok(Math.abs(c[0] - 7) < 1e-9 && Math.abs(c[1] - 5) < 1e-9);
});
test('an L profile: the area centre is outside it, so the sample point is used', () => {
  const r = { outer: lshape(), holes: [], sample: [0.5, 5], bbox: bbox([0, 0], [10, 10]) };
  assert.deepEqual(regionMiddle(r), [0.5, 5]);
});
test('a profile with a hole off-centre moves the centre away from the hole', () => {
  const hole = rect(1, 1, 3, 3).reverse().map((s) => ({ type: 'line', a: s.b, b: s.a }));
  const c = regionMiddle({ outer: rect(0, 0, 10, 10), holes: [hole], sample: [8, 8], bbox: bbox([0, 0], [10, 10]) });
  assert.ok(c[0] > 5 && c[1] > 5);
});
test('a profile on a moved start (Start Offset) sits that far along the plane normal', () => {
  const fr = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
  const r = { outer: rect(2, 2, 12, 8), holes: [], sample: [3, 3], bbox: bbox([2, 2], [12, 8]) };
  assert.deepEqual(profileMiddle(fr, r, 0).p, [7, 5, 0]);
  assert.deepEqual(profileMiddle(fr, r, 2.5).p, [7, 5, 2.5]);
});
function quadData(pts, type = 'PLANE') {
  return { faceTypes: [type], faceRanges: Int32Array.from([0, 3 * (pts.length - 2)]),
    positions: Float32Array.from(pts.flat()), normals: Float32Array.from(pts.flatMap(() => [0, 0, 1])),
    indices: Uint32Array.from(pts.slice(2).flatMap((_, k) => [0, k + 1, k + 2])) };
}
test('a planar face: the middle and the outward normal', () => {
  const f = faceMiddle(quadData([[0, 0, 3], [4, 0, 3], [4, 2, 3], [0, 2, 3]]), 0);
  assert.ok(f.p.every((v, k) => Math.abs(v - [2, 1, 3][k]) < 1e-6)); assert.deepEqual(f.n, [0, 0, 1]);
});
test('an L-shaped face: a point on the face, nearest its area centre', () => {
  const f = faceMiddle(quadData([[0, 0, 0], [10, 0, 0], [10, 1, 0], [1, 1, 0], [1, 10, 0], [0, 10, 0]]), 0);
  assert.ok(f.p[0] < 10 && f.p[1] < 10 && (f.p[0] <= 10 && f.p[1] <= 1 || f.p[0] <= 1));
});
test('a curved face has no arrow', () => { assert.equal(faceMiddle(quadData([[0, 0, 0], [1, 0, 0], [1, 1, 0]], 'CYLINDRICAL'), 0), null); });
