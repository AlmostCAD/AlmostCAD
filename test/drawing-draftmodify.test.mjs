// Update B4 (0.73.0): the MODIFY tools' frames (a view's real inches and the paper's carried by one map), the
// Trim/Extend to a boundary, and the feet and inches Measure reads on a view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { frameMats, mapEnt, trimExtendTo } from '../src/drawings/draftmodify.js';
import { ftInches } from '../src/drawings/draftinput.js';
import { xform } from '../src/drawings/model.js';
import { paperFrame } from '../src/drawings/draft.js';
import { mMove, mRotate, mApply } from '../src/drawings/draftedit.js';

const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
const nearPt = (p, q, t = 1e-9) => near(p[0], q[0], t) && near(p[1], q[1], t);

test('a frame\'s map to the paper\'s frame (y up) and back', () => {
  const X = xform([5, 5], [0, 0], 1 / 48);
  const { F, Fi } = frameMats(X);
  // the view's middle is at paper (5, 5): (5, -5) in the paper's frame; 48" of the view is 1" of paper
  assert.ok(nearPt(mApply(F, [0, 0]), [5, -5]));
  assert.ok(nearPt(mApply(F, [48, 96]), [6, -3]));
  assert.ok(nearPt(mApply(Fi, mApply(F, [12.5, -7])), [12.5, -7]));
  const P = frameMats(paperFrame());
  assert.ok(nearPt(mApply(P.F, [3, -4]), [3, -4]), 'the paper\'s own frame maps onto itself');
});

test('a move or a turn on the paper carried into a 1/4" view\'s real inches', () => {
  const X = xform([5, 5], [0, 0], 1 / 48);
  const ln = { id: 'a', kind: 'line', a: [0, 0], b: [48, 0], view: 'v', style: 'thin' };
  const moved = mapEnt(ln, mMove([1, 0]), X);
  assert.ok(nearPt(moved.a, [48, 0]) && nearPt(moved.b, [96, 0]), 'an inch of paper is 48" on the view');
  assert.equal(moved.id, 'a');
  assert.equal(moved.view, 'v');
  // a quarter turn about the line's start on the paper (5, -5 in the paper's frame)
  const turned = mapEnt(ln, mRotate([5, -5], Math.PI / 2), X);
  assert.ok(nearPt(turned.a, [0, 0], 1e-9) && nearPt(turned.b, [0, 48], 1e-9));
  const onPaper = mapEnt({ kind: 'circle', c: [2, -2], r: 0.5 }, mMove([1, -1]), paperFrame());
  assert.ok(nearPt(onPaper.c, [3, -3]) && near(onPaper.r, 0.5));
});

test('Trim/Extend to a boundary: the part clicked stays; one short of it runs on', () => {
  const b = { t: 'line', a: [5, -10], b: [5, 10] };
  const ln = { id: 'L', kind: 'line', a: [0, 0], b: [10, 0] };
  const left = trimExtendTo(ln, b, [2, 0]);
  assert.ok(left.ent && nearPt(left.ent.a, [0, 0]) && nearPt(left.ent.b, [5, 0]) && left.ent.id === 'L', JSON.stringify(left));
  const right = trimExtendTo(ln, b, [8, 0]);
  assert.ok(right.ent && Math.min(right.ent.a[0], right.ent.b[0]) === 5 && Math.max(right.ent.a[0], right.ent.b[0]) === 10, JSON.stringify(right));
  const short = trimExtendTo({ id: 'S', kind: 'line', a: [0, 2], b: [3, 2] }, b, [1, 2]);
  assert.ok(short.ent && nearPt(short.ent.b, [5, 2]), JSON.stringify(short));
  assert.ok(trimExtendTo({ kind: 'circle', c: [0, 0], r: 1 }, b, [1, 0]).why, 'a circle is not trimmed to a line this way');
});

test('feet and inches to the nearest sixteenth', () => {
  assert.equal(ftInches(48), '4\'-0"');
  assert.equal(ftInches(54.5), '4\'-6 1/2"');
  assert.equal(ftInches(3.375), '0\'-3 3/8"');
  assert.equal(ftInches(-12), '-1\'-0"');
  assert.equal(ftInches(143.99), '12\'-0"', 'rounded up to the next foot');
  assert.equal(ftInches(1 / 16), '0\'-0 1/16"');
});
