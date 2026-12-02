// A duct plan's dimensions (src/drawings/plandims.js, 0.77.0): what they are anchored to and how they follow the takeoff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ductLines, ductPoints, anchorPoint, anchorLine, resolvePlanDims, foot, parallel, quickRefs, snapWords, tAlong } from '../src/drawings/plandims.js';

const run = (id, pts, w = 14, more = {}) => ({ id, pts, segs: pts.slice(1).map(() => ({ size: { shape: 'rect', w, d: 10 } })), start: { k: 'open' }, end: { k: 'cap' }, ...more });
const job = (runs, more = {}) => ({ runs, terminals: [], vavs: [], equipment: [], ...more });
const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
const nearP = (p, q) => near(p[0], q[0], 1e-6) && near(p[1], q[1], 1e-6);

test('a straight\'s center line and its two walls, the lines\' points and the devices', () => {
  const J = job([run('SA-1', [[0, 0], [120, 0], [120, 60]])], { terminals: [{ tag: 'S-1', xy: [120, 80] }] });
  const L = ductLines(J);
  assert.equal(L.length, 6, 'two straights, a center line and two walls each');
  const c = L.find((l) => l.seg === 0 && l.side === 0), left = L.find((l) => l.seg === 0 && l.side === 1), right = L.find((l) => l.seg === 0 && l.side === -1);
  assert.deepEqual(c.a, [0, 0]);
  assert.deepEqual(left.a, [0, 7], 'the left wall half the width off, on the left of the way');
  assert.deepEqual(right.b, [120, -7]);
  assert.deepEqual(c.ref, { duct: { run: 'SA-1', seg: 0, side: 0 } });
  const P = ductPoints(J);
  assert.equal(P.length, 4);
  assert.deepEqual(P.at(-1), { p: [120, 80], ref: { dev: { kind: 'terminal', tag: 'S-1' } } });
  assert.equal(ductLines(J, [200, 200, 300, 300]).length, 0, 'none outside the view');
});

test('an anchor follows what it stands on, and is lost with it', () => {
  const J = job([run('SA-1', [[0, 0], [100, 0]])], { vavs: [{ tag: 'V-1', xy: [5, 5] }] });
  assert.deepEqual(anchorPoint({ p: [0, 0], duct: { run: 'SA-1', seg: 0, side: 1, t: 0.25 } }, J), [25, 7]);
  assert.deepEqual(anchorPoint({ vtx: { run: 'SA-1', i: 1 } }, J), [100, 0]);
  assert.deepEqual(anchorPoint({ dev: { kind: 'vav', tag: 'V-1' } }, J), [5, 5]);
  assert.deepEqual(anchorPoint({ p: [3, 4] }, J), [3, 4], 'a plain point stays');
  assert.equal(anchorPoint({ duct: { run: 'SA-9', seg: 0, side: 0, t: 0 } }, J), null);
  assert.equal(anchorPoint({ vtx: { run: 'SA-1', i: 5 } }, J), null);
  assert.deepEqual(anchorLine({ duct: { run: 'SA-1', seg: 0, side: -1 } }, J), [[0, -7], [100, -7]]);
  assert.deepEqual(anchorLine({ line: [[0, 0], [0, 10]], g: 'grid' }, J), [[0, 0], [0, 10]]);
});

test('a dimension from a grid line to a duct\'s center line follows the duct', () => {
  // a grid line up the plan at x = 0; the duct runs up at x = 60
  const J = job([run('SA-1', [[60, 0], [60, 100]])]);
  const dm = { id: 'd1', kind: 'linear', par: true, orient: 'h', a: { p: [0, 40], g: 'grid', line: [[0, -50], [0, 200]] }, b: { p: [60, 40], duct: { run: 'SA-1', seg: 0, side: 0, t: 0.4 } }, off: [0, 0] };
  assert.equal(resolvePlanDims([dm], J).size, 0);
  assert.deepEqual(dm.b.p, [60, 40]);
  // the duct moved 18" over: the foot moves with it
  J.runs[0].pts = [[78, 0], [78, 100]];
  resolvePlanDims([dm], J);
  assert.deepEqual(dm.a.p, [0, 40], 'the grid line stays');
  assert.deepEqual(dm.b.p, [78, 40]);
  // to its wall: resized, the wall moves
  const dw = { id: 'd2', kind: 'linear', par: true, orient: 'h', a: { p: [0, 40], g: 'grid', line: [[0, -50], [0, 200]] }, b: { p: [71, 40], duct: { run: 'SA-1', seg: 0, side: -1, t: 0.4 } }, off: [0, 0] };
  J.runs[0].segs[0].size.w = 20;
  resolvePlanDims([dw], J);
  assert.ok(nearP(dw.b.p, [88, 40]), `the wall 10" off the center (${dw.b.p})`);
  // the duct deleted: the dimension keeps its place and is lost
  const lost = resolvePlanDims([dm], job([]));
  assert.deepEqual([...lost], ['d1']);
  assert.deepEqual(dm.b.p, [78, 40]);
});

test('point to point on the duct, and an angle\'s lines', () => {
  const J = job([run('SA-1', [[0, 0], [100, 0], [100, 50]])]);
  const dm = { id: 'd1', kind: 'linear', orient: 'h', a: { p: [0, 0], vtx: { run: 'SA-1', i: 0 } }, b: { p: [100, 0], vtx: { run: 'SA-1', i: 1 } } };
  J.runs[0].pts[1] = [110, 0];
  resolvePlanDims([dm], J);
  assert.deepEqual(dm.b.p, [110, 0]);
  const ang = { id: 'a1', kind: 'angular', lines: [[{ p: [0, 0], vtx: { run: 'SA-1', i: 0 } }, { p: [0, 0], vtx: { run: 'SA-1', i: 1 } }], [{ p: [0, 0], vtx: { run: 'SA-1', i: 1 } }, { p: [0, 0], vtx: { run: 'SA-1', i: 2 } }]] };
  resolvePlanDims([ang], J);
  assert.deepEqual(ang.lines[1][1].p, [100, 50]);
});

test('foot, parallel and where along a line', () => {
  assert.deepEqual(foot([5, 9], [[0, 0], [10, 0]]), [5, 0]);
  assert.deepEqual(foot([20, 3], [[0, 0], [10, 0]]), [20, 0], 'the line runs on past its ends');
  assert.equal(tAlong([5, 9], [[0, 0], [10, 0]]), 0.5);
  assert.ok(parallel([[0, 0], [0, 10]], [[5, 10], [5.05, 0]]));
  assert.ok(!parallel([[0, 0], [0, 10]], [[0, 0], [10, 10]]));
});

test('Quick Dimension\'s references: square to the way it measures, across the box, in order, one where two lie together', () => {
  const lines = [
    { a: [0, -100], b: [0, 300], kind: 'grid' },
    { a: [60, 0], b: [60, 100], kind: 'duct' },
    { a: [60.3, 0], b: [60.3, 100], kind: 'grid' },
    { a: [150, 20], b: [150, 80], kind: 'duct' },
    { a: [0, 50], b: [200, 50], kind: 'duct' },
    { a: [400, 0], b: [400, 100], kind: 'grid' },
  ];
  const r = quickRefs(lines, [-10, 30, 200, 60], 'x');
  assert.deepEqual(r.map((l) => l.at), [0, 60, 150], 'the level duct and the grid line past the box left out; 60 and 60.3 are one');
  const ry = quickRefs(lines, [0, 0, 100, 200], 'y');
  assert.deepEqual(ry.map((l) => l.at), [50]);
});

test('what a snap is, in words', () => {
  assert.equal(snapWords({ ref: { duct: { run: 'SA-1', seg: 0, side: 0 } } }), 'SA-1 center line');
  assert.equal(snapWords({ ref: { duct: { run: 'SA-1', seg: 0, side: -1 } } }), 'SA-1 wall');
  assert.equal(snapWords({ ref: { dev: { kind: 'terminal', tag: 'S-3' } } }), 'S-3');
  assert.equal(snapWords({ kind: 'grid', ref: { g: 'grid' } }), 'Grid line');
  assert.equal(snapWords({ kind: 'wall', ref: { g: 'wall' } }), 'Wall');
  assert.equal(snapWords({ kind: 'visible' }), '');
});

test('(0.78.0) split after it was placed: an anchor is found again on its run, not on the wrong piece', () => {
  const J = job([run('SA-1', [[0, 0], [100, 0], [100, 50]])]);
  const dm = { id: 'd1', kind: 'linear', orient: 'h', a: { p: [80, 0], duct: { run: 'SA-1', seg: 0, side: 0, t: 0.8, n: 3 } }, b: { p: [100, 30], duct: { run: 'SA-1', seg: 1, side: 0, t: 0.6, n: 3 } } };
  resolvePlanDims([dm], J);
  assert.deepEqual(dm.a.p, [80, 0]);
  // a split at x = 50 puts a point in: the first straight is now two, the second one's number moves on
  J.runs[0].pts = [[0, 0], [50, 0], [100, 0], [100, 50]];
  J.runs[0].segs.splice(1, 0, { size: { shape: 'rect', w: 14, d: 10 } });
  assert.equal(resolvePlanDims([dm], J).size, 0);
  assert.ok(nearP(dm.a.p, [80, 0]), `a stays where it was (${dm.a.p})`);
  assert.equal(dm.a.duct.seg, 1);
  assert.ok(nearP(dm.b.p, [100, 30]), `b too (${dm.b.p})`);
  assert.equal(dm.b.duct.seg, 2);
  assert.equal(dm.a.duct.n, 4);
  // an anchor with no count starts keeping one, and stays as it was
  const old = { id: 'd2', kind: 'linear', orient: 'h', a: { p: [10, 0], duct: { run: 'SA-1', seg: 0, side: 0, t: 0.2 } }, b: { p: [100, 50], vtx: { run: 'SA-1', i: 3 } } };
  resolvePlanDims([old], J);
  assert.equal(old.a.duct.n, 4);
  assert.deepEqual(old.b.p, [100, 50]);
  // a bend taken out: the vertex anchor is found again
  J.runs[0].pts = [[0, 0], [100, 0], [100, 50]];
  J.runs[0].segs.splice(1, 1);
  resolvePlanDims([old], J);
  assert.equal(old.b.vtx.i, 2);
  assert.deepEqual(old.b.p, [100, 50]);
});
