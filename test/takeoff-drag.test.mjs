// Tests for src/takeoff/drag.js and edit.js's shiftStraight: dragging a piece straight off the takeoff (0.30). Elbows stay
// square, the ducts on each side stretch; a straight in line with its neighbour gets a square jog. Made-up jobs (feet in;
// the job in inches).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { shiftStraight } from '../src/takeoff/edit.js';
import { dragPlan, moveFor, dragDistance, draggable } from '../src/takeoff/drag.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearPt = (p, q, tol, what = '') => q.forEach((v, i) => near(p[i], v, tol, `${what}[${i}]`));
// an L-shaped main (elbow at (20, 0) ft) into a box, a branch tapped on its first leg ending in a cap, a straight line
// of two lengths in line (S), a tee'd pair (T on M's second leg)
const D = () => normalizeJob({
  job: 'Drags', z: { ceil: 8, joist: 11.667 },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 15]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'vav_in', tag: 'V1' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    { id: 'S', sys: 'SA', pts: [[40, 0], [50, 0], [60, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
  vavs: [{ tag: 'V1', xy: [20, 16.5], inlet: 10, dir: [0, 1] }],
}, { standards: STD });
const job = () => solveHeights(D(), { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);

test('drag: what each piece does when dragged', () => {
  const j = job();
  assert.equal(dragPlan(j, { run: 'M', kind: 'straight', seg: 0 }).mode, 'across');
  assert.deepEqual(dragPlan(j, { run: 'M', kind: 'straight', seg: 0 }).n.map(Math.abs), [0, 1]);
  assert.equal(dragPlan(j, { run: 'M', kind: 'elbow', vtx: 1 }).mode, 'corner');
  assert.equal(dragPlan(j, { run: 'B', kind: 'cap', which: 'end' }).mode, 'along');
  assert.equal(dragPlan(j, { run: 'B', kind: 'collar', which: 'start' }).mode, 'free');
  assert.equal(dragPlan(j, { run: 'M', kind: 'line' }).mode, 'free');
  assert.equal(dragPlan(j, { vav: 'V1' }).mode, 'free');
  // not dragged: a unit, nothing, a run that is not there, an "elbow" at a run's end
  assert.equal(dragPlan(j, { equipment: 'RTU-1' }), null);
  assert.equal(dragPlan(j, null), null);
  assert.equal(dragPlan(j, { run: 'Q', kind: 'straight', seg: 0 }), null);
  assert.equal(dragPlan(j, { run: 'M', kind: 'elbow', vtx: 0 }), null);
  assert.ok(draggable(j, { run: 'M', kind: 'straight', seg: 1 }));
  assert.ok(!draggable(null, { run: 'M', kind: 'straight', seg: 1 }));
});

test('drag: a straight goes square to itself; its neighbour stretches, the elbow stays square, a branch on it comes along', () => {
  const j = job();
  const plan = dragPlan(j, { run: 'M', kind: 'straight', seg: 0 });
  // the pointer goes 24" down and 7" along: only the square part counts
  const res = moveFor(j, plan, [7, -24]);
  assert.notEqual(res.ok, false);
  const m = run(j, 'M');
  assert.equal(m.pts.length, 3);
  nearPt(m.pts[0], [0, -24], 1e-6, 'start');
  nearPt(m.pts[1], [240, -24], 1e-6, 'elbow');
  nearPt(m.pts[2], [240, 180], 1e-6, 'box end stays');
  // the branch tapped on it came along whole, still on it
  const b = run(j, 'B');
  nearPt(b.pts[0], [120, -24], 1e-6, 'tap');
  nearPt(b.pts[1], [120, -120], 1e-6, 'branch end');
  near(dragDistance(plan, [7, -24]), 24, 1e-9, 'distance');
});

test('drag: a straight in line with the next gets a square jog, the next stays where it is', () => {
  const j = job();
  const res = shiftStraight(j, { run: 'S', kind: 'straight', seg: 1 }, [0, 24]);
  assert.deepEqual([res.before, res.after], [1, 0]);
  const s = run(j, 'S');
  assert.equal(s.pts.length, 4);
  assert.equal(s.segs.length, 3);
  nearPt(s.pts[0], [480, 0], 1e-6);
  nearPt(s.pts[1], [600, 0], 1e-6);
  nearPt(s.pts[2], [600, 24], 1e-6);
  nearPt(s.pts[3], [720, 24], 1e-6);
  // every leg square: plan directions are x or y only
  for (let k = 0; k + 1 < s.pts.length; k++) {
    const dx = s.pts[k + 1][0] - s.pts[k][0], dy = s.pts[k + 1][1] - s.pts[k][1];
    assert.ok(Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6, `leg ${k} is slanted`);
  }
  // no move: nothing changes
  const j2 = job();
  const before = JSON.stringify(run(j2, 'S'));
  assert.deepEqual(shiftStraight(j2, { run: 'S', kind: 'straight', seg: 0 }, [0, 0]).ok, true);
  assert.equal(JSON.stringify(run(j2, 'S')), before);
  assert.equal(shiftStraight(j2, { run: 'S', kind: 'elbow', vtx: 1 }, [0, 5]).ok, false);
});

test('drag: an elbow moves both legs sideways, its corner goes where the pointer is', () => {
  const j = job();
  const plan = dragPlan(j, { run: 'M', kind: 'elbow', vtx: 1 });
  const res = moveFor(j, plan, [12, -24]);
  assert.notEqual(res.ok, false);
  const m = run(j, 'M');
  const corner = m.pts.find((p) => Math.abs(p[0] - 252) < 1e-6 && Math.abs(p[1] + 24) < 1e-6);
  assert.ok(corner, `no corner at (252, -24): ${JSON.stringify(m.pts)}`);
  for (let k = 0; k + 1 < m.pts.length; k++) {
    const dx = m.pts[k + 1][0] - m.pts[k][0], dy = m.pts[k + 1][1] - m.pts[k][1];
    assert.ok(Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6, `leg ${k} is slanted`);
  }
});

test('drag: an end stretches its own straight; it lands on 1/16" unless free', () => {
  const j = job();
  const plan = dragPlan(j, { run: 'B', kind: 'cap', which: 'end' });
  const res = moveFor(j, plan, [5, -30.03]);
  assert.notEqual(res.ok, false);
  const b = run(j, 'B');
  nearPt(b.pts.at(-1), [120, -126], 1e-6, 'end');
  near(dragDistance(plan, [0, -30.03]), 30, 1e-9, 'snapped');
  near(dragDistance(plan, [0, -30.03], { free: true }), 30.03, 1e-9, 'free');
  const j2 = job();
  moveFor(j2, dragPlan(j2, { run: 'B', kind: 'cap', which: 'end' }), [0, -30.03], { free: true });
  near(run(j2, 'B').pts.at(-1)[1], -126.03, 1e-6, 'free end');
});

test('drag: a main stretched under a branch leaves the branch where it was, square (the verifier\'s slant)', () => {
  // M's second leg moved 24" over: its first straight is 24" longer; B, tapped on it, stays put
  // (the elbow's drag also moves B's own straight 12" down: B comes along with it, still square)
  for (const [ref, d, far] of [[{ run: 'M', kind: 'straight', seg: 1 }, [24, 0], [120, -96]], [{ run: 'M', kind: 'elbow', vtx: 1 }, [24, -12], [120, -108]], [{ run: 'M', kind: 'cap', which: 'start' }, [-30, 0], [120, -96]]]) {
    const j = job();
    const res = moveFor(j, dragPlan(j, ref), d);
    assert.notEqual(res.ok, false, res.why);
    const b = run(j, 'B');
    const square = Math.abs(b.pts[0][0] - b.pts[1][0]) < 1e-6 || Math.abs(b.pts[0][1] - b.pts[1][1]) < 1e-6;
    assert.ok(square, `${JSON.stringify(ref)}: B slanted ${JSON.stringify(b.pts)}`);
    nearPt(b.pts[1], far, 1e-6, 'B\'s far end');
    near(b.pts[0][0], 120, 1e-6, 'B\'s tap stays where it was along M');
  }
});
