// Tests for Fill Between Two Ends (0.70.0, update B1; F2E, src/takeoff/fill.js): the route between two open
// duct ends (a straight, a jog, an elbow, square turns round), and the edit that joins them into one duct line. Made-up
// jobs (feet in, inches in the job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { fillRoute, fillEnds, endInfo } from '../src/takeoff/fill.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
/** Every leg runs square to the first end's way (in its frame) - but the last, into an end that faces neither way. */
function squareLegs(pts, dir, { last = true } = {}) {
  const n = pts.length - (last ? 1 : 2);
  for (let i = 0; i < n; i++) {
    const v = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
    const along = v[0] * dir[0] + v[1] * dir[1], across = -v[0] * dir[1] + v[1] * dir[0];
    if (!(near(along, 0, 1e-6) || near(across, 0, 1e-6))) return false;
  }
  return true;
}

test('fillRoute: a straight in line, a jog side by side, an elbow across', () => {
  const s = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [100, 0], dir: [-1, 0] }, { w: 12 });
  assert.equal(s.bends, 0);
  assert.deepEqual(s.pts, [[0, 0], [100, 0]]);
  const z = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [100, 40], dir: [-1, 0] }, { w: 12 });
  assert.equal(z.bends, 2);
  assert.ok(squareLegs(z.pts, [1, 0]));
  assert.deepEqual(z.pts[0], [0, 0]);
  assert.deepEqual(z.pts.at(-1), [100, 40]);
  const l = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [80, 60], dir: [0, -1] }, { w: 12 });
  assert.equal(l.bends, 1);
  assert.deepEqual(l.pts, [[0, 0], [80, 0], [80, 60]]);
});

test('fillRoute: square turns round - a U, an end behind, ends back to back', () => {
  // both ends facing the same way, side by side: out past the farther one and back (two elbows)
  const u = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [50, 60], dir: [1, 0] }, { w: 12 });
  assert.equal(u.bends, 2);
  assert.ok(squareLegs(u.pts, [1, 0]));
  assert.ok(u.pts[1][0] > 50, 'it goes out past the second end');
  // the second end across and behind the first: three elbows
  const b = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [-80, 60], dir: [0, -1] }, { w: 12 });
  assert.equal(b.bends, 3);
  assert.ok(squareLegs(b.pts, [1, 0]));
  // back to back: round (four elbows), never through either duct
  const bb = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [-100, 0], dir: [-1, 0] }, { w: 12 });
  assert.equal(bb.bends, 4);
  assert.ok(squareLegs(bb.pts, [1, 0]));
  assert.ok(bb.pts.slice(1, -1).every((p) => Math.abs(p[1]) >= 12 || p[0] > 0 || p[0] < -100), 'it keeps clear of both ducts');
  // a straight off each end before a turn, and room between turns
  for (const r of [u, b, bb]) {
    const L = (i) => Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
    assert.ok(L(0) >= 9 - 1e-6 && L(r.pts.length - 2) >= 9 - 1e-6, 'a straight off each end');
    for (let i = 1; i < r.pts.length - 2; i++) assert.ok(L(i) >= 12 - 1e-6, `leg ${i} has room for its elbows`);
  }
});

test('fillRoute: a turned frame, and an end at an angle comes in along its own line', () => {
  const t = fillRoute({ at: [10, 10], dir: [0, 1] }, { at: [50, 110], dir: [0, -1] }, { w: 12 });
  assert.equal(t.bends, 2);
  assert.ok(squareLegs(t.pts, [0, 1]));
  // a 45° end: square legs to a point out along its line, then one turn into it
  const d = [-Math.SQRT1_2, -Math.SQRT1_2];
  const a = fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [100, 60], dir: d }, { w: 12 });
  assert.ok(!a.why);
  assert.ok(squareLegs(a.pts, [1, 0], { last: false }));
  const n = a.pts.length, v = [a.pts[n - 1][0] - a.pts[n - 2][0], a.pts[n - 1][1] - a.pts[n - 2][1]];
  const L = Math.hypot(v[0], v[1]);
  assert.ok(near(v[0] / L, -d[0], 1e-6) && near(v[1] / L, -d[1], 1e-6), 'the last leg runs into the end along its line');
  assert.ok(fillRoute({ at: [0, 0], dir: [1, 0] }, { at: [0.2, 0.2], dir: [-1, 0] }).why, 'two ends at one spot');
});

// lines with open ends: A runs east and ends open at (10, 0) ft; B side by side north of it, facing east too (a U joins
// them); C faces A in line farther east; D is one line whose two ends are open; E is tapped on A
const J = () => solveHeights(normalizeJob({
  job: 'Fill', z: { ceil: 8, joist: 11.667 },
  runs: [
    { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[14, 10]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'B', sys: 'SA', pts: [[2, 6], [8, 6]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'C', sys: 'SA', pts: [[30, 0], [20, 0]], sizes: [[14, 10]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'D', sys: 'SA', pts: [[0, 20], [10, 20]], sizes: [[10, 8]], start: { k: 'open' }, end: { k: 'open' } },
    { id: 'E', sys: 'SA', pts: [[5, 0], [5, -6]], sizes: [[8, 6]], start: { k: 'tap', on: 'A' }, end: { k: 'cap' } },
  ],
}, { standards: STD }), { standards: STD }).job;

test('fillEnds: ends in line join as one straight line (the join a drag makes)', () => {
  const job = J();
  const res = fillEnds(job, { run: 'A', which: 'end' }, { run: 'C', which: 'end' });
  assert.equal(res.ok, true, res.why);
  assert.equal(job.runs.filter((r) => r.id === 'A' || r.id === 'C').length, 1, 'one line where there were two');
  const line = job.runs.find((r) => r.id === 'A' || r.id === 'C');
  assert.ok(line.pts.every((p) => near(p[1], 0, 1e-6)), 'a straight line');
  assert.ok(buildModel(job, { standards: STD }).pieces.length > 0);
});

test('fillEnds: ends side by side facing the same way join round a U, at the first end\'s size', () => {
  const job = J();
  const res = fillEnds(job, { run: 'A', which: 'end' }, { run: 'B', which: 'end' });
  assert.equal(res.ok, true, res.why);
  const line = job.runs.find((r) => r.id === res.made[0]);
  assert.ok(line, 'the joined line is made');
  assert.equal(job.runs.some((r) => r.id === 'A') && job.runs.some((r) => r.id === 'B'), false, 'the two lines are one');
  // out past both ends, then back: the line's points go east of 10 ft
  assert.ok(line.pts.some((p) => p[0] > 120), 'it goes out past the ends');
  // the new duct at A's 14x10, B's own 12x10 after it (the transition goes in by itself)
  const sizes = new Set(line.segs.map((s) => `${s.size.w}x${s.size.d}`));
  assert.ok(sizes.has('14x10') && sizes.has('12x10'), [...sizes].join(' '));
  assert.ok(buildModel(job, { standards: STD }).pieces.length > 0);
});

test('fillEnds: what it will not do, in words', () => {
  const job = J();
  assert.match(fillEnds(job, { run: 'D', which: 'start' }, { run: 'D', which: 'end' }).why, /two ends of D/);
  assert.match(fillEnds(job, { run: 'E', which: 'start' }, { run: 'C', which: 'end' }).why, /E's start is connected/);
  assert.ok(fillEnds(job, { run: 'X', which: 'end' }, { run: 'C', which: 'end' }).why);
  const e = endInfo(job, { run: 'A', which: 'end' });
  assert.deepEqual(e.dir, [1, 0]);
  assert.equal(e.free, true);
});
