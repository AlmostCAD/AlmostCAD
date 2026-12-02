// A run's turns squared up as it is read (round 7, B11: a plan's lines a hair off square read as an 89.7 deg elbow; the
// shop makes 90s).
import test from 'node:test';
import assert from 'node:assert/strict';
import { squareTurns } from '../src/jdtakeoff/engine/exports.js';

const deg = (a, b) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
const turn = (p) => { let t = deg(p[1], p[2]) - deg(p[0], p[1]); while (t > 180) t -= 360; while (t <= -180) t += 360; return t; };
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test('a hair off square: the pieces laid on the plan\'s square, the elbow exactly 90, the corner where they meet', () => {
  const out = squareTurns([[0, 0], [100, 0.3], [100.5, 100]]);
  assert.equal(out.length, 3);
  assert.ok(near(turn(out), 90), `turn ${turn(out)}`);
  assert.ok(near(deg(out[0], out[1]), 0) && near(deg(out[1], out[2]), 90));
  // nothing moved more than the hair it was off
  for (const [i, p] of out.entries()) assert.ok(Math.hypot(p[0] - [[0, 0], [100, 0.3], [100.5, 100]][i][0], p[1] - [[0, 0], [100, 0.3], [100.5, 100]][i][1]) < 0.5);
});

test('a wing drawn at 30 deg: its 89.5 deg turn made 90 (the piece after follows the one before); a 15 deg offset is kept', () => {
  const a = [0, 0], b = [86.6, 50];
  const t = ((30 + 89.5) * Math.PI) / 180;
  const c = [b[0] + 60 * Math.cos(t), b[1] + 60 * Math.sin(t)];
  const out = squareTurns([a, b, c]);
  assert.ok(near(turn(out), 90), `turn ${turn(out)}`);
  assert.ok(near(deg(out[0], out[1]), 30, 0.01), 'the first piece keeps its way');
  const off = [[0, 0], [100, 0], [200, 26.8]];
  const o2 = squareTurns(off);
  assert.ok(near(turn(o2), turn(off), 1e-9), 'an angled offset is no near-standard turn');
});

test('a kink of half a degree is made straight; a run that would move too far, or with two points in one place, is left as drawn', () => {
  const k = squareTurns([[0, 0], [50, 0], [100, 0.4]]);
  assert.ok(near(turn(k), 0), `turn ${turn(k)}`);
  assert.equal(k.length, 3, 'the point is kept (the sizes go piece by piece)');
  const long = [[0, 0], [1000, 24], [1000, 600]];
  assert.deepEqual(squareTurns(long, { maxMove: 3 }), long);
  const dup = [[0, 0], [0, 0], [100, 1]];
  assert.deepEqual(squareTurns(dup), dup);
});
