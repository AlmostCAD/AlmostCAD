// The sketch's drawing cue, its pure parts (0.108.0): which cue a snap made, the plane in sight, the typed length and angle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { snapCueKind, uvViewBox, sideOf, typedLinePoint } from '../src/sketch/cueview.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test('snapCueKind: level / plumb from the snap, perpendicular / parallel, a point snap only when it is so', () => {
  assert.equal(snapCueKind([0, 0], { uv: [4, 0], hv: 'h' }), 'level');
  assert.equal(snapCueKind([0, 0], { uv: [0, 4], hv: 'v' }), 'plumb');
  assert.equal(snapCueKind([0, 0], { uv: [3, 4], perp: true }), 'perp');
  assert.equal(snapCueKind([0, 0], { uv: [3, 4], par: true }), 'par');
  assert.equal(snapCueKind([0, 0], { uv: [3, 4], kind: 'free' }), null, 'free: no cue');
  assert.equal(snapCueKind([0, 0], { uv: [5, 0], point: 'p1' }), 'level', 'a point exactly level with the start');
  assert.equal(snapCueKind([0, 0], { uv: [5, 0.2], point: 'p1' }), null, 'a point that is not level: no cue');
  assert.equal(snapCueKind(null, { uv: [1, 0] }), null);
});

test('uvViewBox: the box of the canvas corners in U / V, null when one is off the plane', () => {
  const b = uvViewBox([[-4, -3], [6, -3.2], [5.9, 7], [-4.1, 7.1]]);
  assert.deepEqual(b, { min: [-4.1, -3.2], max: [6, 7.1] });
  assert.equal(uvViewBox([[0, 0], null, [1, 1], [0, 1]]), null);
  assert.equal(uvViewBox([[0, 0], [NaN, 0], [1, 1], [0, 1]]), null);
  assert.equal(uvViewBox(null), null);
});

test('sideOf: above the U axis is +1, below -1', () => {
  assert.equal(sideOf([0, 0], [3, 2]), 1);
  assert.equal(sideOf([0, 0], [3, -2]), -1);
  assert.equal(sideOf([1, 1], [-3, 1]), 1);
});

test('typedLinePoint: a typed angle goes on the pointer\'s side, a typed length keeps the pointer\'s angle', () => {
  assert.equal(typedLinePoint([0, 0], [3, 3], {}), null, 'nothing typed');
  const below = typedLinePoint([0, 0], [3, -1], { angle: 30, length: 1, side: -1 });
  assert.ok(near(below.uv[0], Math.cos(Math.PI / 6)) && near(below.uv[1], -Math.sin(Math.PI / 6)), `30 below the X axis: ${below.uv}`);
  const above = typedLinePoint([0, 0], [3, 1], { angle: 30, length: 2, side: 1 });
  assert.ok(near(above.uv[0], 2 * Math.cos(Math.PI / 6)) && near(above.uv[1], 1));
  const len = typedLinePoint([1, 1], [4, 5], { length: 10 });
  assert.ok(near(len.uv[0], 1 + 6) && near(len.uv[1], 1 + 8), 'length only: along the pointer');
  assert.equal(typedLinePoint([0, 0], [3, -1], { angle: 0, side: -1 }).hv, 'h');
  assert.equal(typedLinePoint([0, 0], [3, -1], { angle: 180, side: -1 }).hv, 'h');
  const v = typedLinePoint([0, 0], [3, -1], { angle: 90, length: 2, side: -1 });
  assert.equal(v.hv, 'v');
  assert.ok(near(v.uv[0], 0, 1e-9) && near(v.uv[1], -2), 'exactly 90 below: straight down, plumb');
  const past = typedLinePoint([0, 0], [3, 1], { angle: 270, length: 1, side: 1 });
  assert.ok(near(past.uv[1], -1, 1e-9), 'past 180 taken as typed, counter-clockwise');
  assert.equal(past.hv, 'v');
});
