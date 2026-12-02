// AI control's duct directions (0.85.0, src/duct/frame.js): where each roll sends an elbow or a branch, Toward's roll,
// the words it takes. The roll rule is the kernel's (placement in src/kernel/duct/features.js), measured in a running
// AlmostCAD for all 24 axis openings: 0 toward the width direction x, 90 toward n x x, 180 away from x, 270 away from n x x.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AXES, axisName, defaultWidthDir, rotAbout, turnDirections, parseDirection, rollToward } from '../src/duct/frame.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const neg = (a) => a.map((c) => -c);

test('every roll from every axis opening: 0 = x, 90 = n x x, 180 = -x, 270 = -(n x x)', () => {
  let rows = 0;
  for (const [nk, n] of Object.entries(AXES)) {
    for (const [xk, x] of Object.entries(AXES)) {
      if (Math.abs(n[0] * x[0] + n[1] * x[1] + n[2] * x[2]) > 1e-9) continue;
      const d = turnDirections(n, x);
      assert.equal(axisName(d[0]), xk, `${nk}/${xk} roll 0`);
      assert.equal(axisName(d[90]), axisName(cross(n, x)), `${nk}/${xk} roll 90`);
      assert.equal(axisName(d[180]), axisName(neg(x)), `${nk}/${xk} roll 180`);
      assert.equal(axisName(d[270]), axisName(neg(cross(n, x))), `${nk}/${xk} roll 270`);
      rows++;
    }
  }
  assert.equal(rows, 24);
});

test('the rows measured in AlmostCAD', () => {
  // a level run heading +X, width +Y: 0 +Y, 90 up, 180 -Y, 270 down
  assert.deepEqual([0, 90, 180, 270].map((r) => axisName(turnDirections(AXES['+X'], AXES['+Y'])[r])), ['+Y', '+Z', '-Y', '-Z']);
  // a tee's branch heading +Y with width +X: 90 goes DOWN there (the trap Toward removes)
  assert.equal(axisName(turnDirections(AXES['+Y'], AXES['+X'])[90]), '-Z');
  // a riser heading +Z after an elbow from +X (width -X): 0 -X, 90 -Y, 180 +X, 270 +Y
  assert.deepEqual([0, 90, 180, 270].map((r) => axisName(turnDirections(AXES['+Z'], AXES['-X'])[r])), ['-X', '-Y', '+X', '+Y']);
});

test('Toward: the roll that heads that way, from an opening or a start', () => {
  assert.equal(rollToward(AXES['+X'], AXES['+Y'], parseDirection('up')).roll, 90);
  assert.equal(rollToward(AXES['+X'], AXES['+Y'], parseDirection('-y')).roll, 180);
  assert.equal(rollToward(AXES['+Y'], AXES['+X'], parseDirection('down')).roll, 90, 'on a tee branch, down is 90');
  assert.equal(rollToward(AXES['+Y'], AXES['+X'], parseDirection('up')).roll, 270);
  // a start point: the kernel's width direction for the flow
  assert.equal(rollToward(AXES['+Y'], defaultWidthDir(AXES['+Y']), parseDirection('+X')).roll, 180);
  assert.equal(rollToward(AXES['+Z'], defaultWidthDir(AXES['+Z']), parseDirection('+Y')).roll, 90);
  // straight on, or back, is no turn
  assert.equal(rollToward(AXES['+X'], AXES['+Y'], parseDirection('+X')).roll, null);
  assert.equal(rollToward(AXES['+X'], AXES['+Y'], parseDirection('-X')).roll, null);
  // after a 45 from +X toward +Y (faces +X+Y, width -X+Y): back toward +X is 180 (the offset), up is 90
  const s = Math.SQRT1_2;
  assert.equal(rollToward([s, s, 0], [-s, s, 0], AXES['+X']).roll, 180);
  assert.equal(rollToward([s, s, 0], [-s, s, 0], AXES['+Z']).roll, 90);
});

test('words, width directions, names', () => {
  assert.deepEqual(parseDirection('+X'), [1, 0, 0]);
  assert.deepEqual(parseDirection(' Up '), [0, 0, 1]);
  assert.deepEqual(parseDirection('down'), [0, 0, -1]);
  assert.deepEqual(parseDirection('z'), [0, 0, 1]);
  assert.deepEqual(parseDirection([0, 0, 2]), [0, 0, 1]);
  assert.equal(parseDirection('north'), null);
  assert.equal(parseDirection(''), null);
  assert.deepEqual(defaultWidthDir([1, 0, 0]), [0, 1, 0]);
  assert.deepEqual(defaultWidthDir([0, 1, 0]), [-1, 0, 0]);
  assert.deepEqual(defaultWidthDir([0, 0, -1]), [1, 0, 0]);
  assert.equal(axisName([0, 0, 1e-9 - 1]), '-Z');
  assert.deepEqual(axisName([1, 1, 0]), [0.707107, 0.707107, 0]);
  const r = rotAbout([0, 1, 0], [1, 0, 0], 90);
  assert.ok(Math.abs(r[2] - 1) < 1e-12 && Math.abs(r[1]) < 1e-12, 'right hand about +X: +Y goes to +Z');
});
