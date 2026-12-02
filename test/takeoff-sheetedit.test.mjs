// Tests for update B2's edits (0.71.0, src/takeoff/sheetedit.js): Mirror, Trim/Extend to Corner, Trim/Extend to a duct,
// Align, Array and Pin. Made-up jobs (feet in, inches in the job), checked through AlmostCAD's own model of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { move } from '../src/takeoff/edit.js';
import {
  mirrorPoint, mirrorLines, lineCross, trimToCorner, extendToDuct, alignShift, arrayOffsets, arrayLines, arrayDevices,
  pinnedMoved, setPinned,
} from '../src/takeoff/sheetedit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const nearPt = (p, q, tol = 1e-6) => near(p[0], q[0], tol) && near(p[1], q[1], tol);
// A main M east along y = 0 (cap -> open); a branch B tapped on it; a free line E running north, its open end short of
// the main's line (x = 30 ft); a free line F running east at y = 20 ft whose open end stops before x = 30 ft; a diffuser
// D1 with no feed
const J = () => solveHeights(normalizeJob({
  job: 'Sheet edits', z: { ceil: 8, joist: 11.667 },
  air_types: { A: 'TITUS TMS 24x24, 8" neck' },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    { id: 'E', sys: 'SA', pts: [[30, -20], [30, -6]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'F', sys: 'SA', pts: [[10, 20], [24, 20]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'open' } },
  ],
  terminals: [{ tag: 'D1', type: 'A', xy: [40, 10], cfm: 150 }],
}, { standards: STD }), { standards: STD }).job;

test('mirrorPoint and lineCross', () => {
  assert.ok(nearPt(mirrorPoint([3, 4], [0, 0], [10, 0]), [3, -4]));
  assert.ok(nearPt(mirrorPoint([3, 4], [0, 0], [0, 10]), [-3, 4]));
  assert.ok(nearPt(mirrorPoint([2, 0], [0, 0], [1, 1]), [0, 2]));
  assert.ok(nearPt(lineCross([0, 0], [10, 0], [5, -5], [5, 5]), [5, 0]));
  assert.equal(lineCross([0, 0], [10, 0], [0, 5], [10, 5]), null);
});

test('mirrorLines: mirrored copies, a tap on a main not copied left open', () => {
  const job = J();
  // about the line x = 25 ft (300 in)
  const res = mirrorLines(job, ['M', 'B'], [300, -100], [300, 100]);
  assert.equal(res.ok, true, res.why);
  assert.equal(res.made.length, 2);
  const m = job.runs.find((r) => r.id === res.made[0]), b = job.runs.find((r) => r.id === res.made[1]);
  assert.ok(nearPt(m.pts[0], [600, 0]) && nearPt(m.pts[1], [360, 0]), JSON.stringify(m.pts));
  assert.ok(nearPt(b.pts[0], [480, 0]) && nearPt(b.pts[1], [480, -96]), JSON.stringify(b.pts));
  assert.equal(b.start.k, 'tap');
  assert.equal(b.start.on, m.id, 'the copy taps the copy of its main');
  // B alone: its tap's main is not copied, so the copy's end is open
  const j2 = J();
  const r2 = mirrorLines(j2, ['B'], [300, -100], [300, 100]);
  assert.equal(j2.runs.find((r) => r.id === r2.made[0]).start.k, 'open');
  assert.ok(buildModel(job, { standards: STD }).pieces.length > 0);
  assert.match(mirrorLines(J(), ['M'], [0, 0], [240, 0]).why, /on top of the line/);
  assert.match(mirrorLines(J(), [], [0, 0], [0, 10]).why, /whole duct lines/);
});

test('trimToCorner: two lines carried to their corner and joined by an elbow (TR)', () => {
  const job = J();
  // E runs north up x = 30 ft and stops 6 ft short of F's line (y = 20 ft): extend E up, F east, join at (30, 20) ft
  const res = trimToCorner(job, { run: 'E', seg: 0 }, { run: 'F', seg: 0 });
  assert.equal(res.ok, true, res.why);
  const line = job.runs.find((r) => r.id === 'E' || r.id === 'F');
  assert.equal(job.runs.filter((r) => r.id === 'E' || r.id === 'F').length, 1, 'one line');
  assert.ok(line.pts.some((p) => nearPt(p, [360, 240])), `the corner at (30, 20) ft: ${JSON.stringify(line.pts)}`);
  assert.ok(buildModel(job, { standards: STD }).pieces.some((p) => p.kind === 'elbow'), 'an elbow there');
  // cut back: E carried past F's line first, then trimmed to the corner
  const j2 = J();
  j2.runs.find((r) => r.id === 'E').pts[1] = [360, 300];
  const r2 = trimToCorner(j2, { run: 'E', seg: 0 }, { run: 'F', seg: 0 });
  assert.equal(r2.ok, true, r2.why);
  assert.ok(j2.runs.find((r) => r.id === 'E' || r.id === 'F').pts.some((p) => nearPt(p, [360, 240])), 'trimmed back to the corner');
  // refusals
  assert.match(trimToCorner(J(), { run: 'M', seg: 0 }, { run: 'F', seg: 0 }).why, /side by side/);
  assert.match(trimToCorner(J(), { run: 'E', seg: 0 }, { run: 'E', seg: 0 }).why, /two different/);
  const j3 = J();
  j3.runs.find((r) => r.id === 'F').end = { k: 'unit', tag: 'X' };
  assert.match(trimToCorner(j3, { run: 'E', seg: 0 }, { run: 'F', seg: 0 }).why, /F's end is connected/);
});

test('extendToDuct: a line carried along its own line onto a duct, tapped on (Trim/Extend to a duct)', () => {
  const job = J();
  // F runs east along y = 20 ft to x = 24 ft; E's straight runs up x = 30 ft: F carried to x = 30 ft taps onto E
  const res = extendToDuct(job, { run: 'F', seg: 0 }, { run: 'E', seg: 0 });
  assert.match(String(res.why || ''), /misses that straight/, 'E\'s straight stops short of y = 20 ft');
  const j2 = J();
  j2.runs.find((r) => r.id === 'E').pts[1] = [360, 300];
  const r2 = extendToDuct(j2, { run: 'F', seg: 0 }, { run: 'E', seg: 0 });
  assert.equal(r2.ok, true, r2.why);
  const f = j2.runs.find((r) => r.id === 'F');
  // (a tap is a line's start: F is turned round)
  const w = f.start.k === 'tap' ? 'start' : 'end';
  assert.equal(f[w].k, 'tap');
  assert.equal(f[w].on, 'E');
  const tp = w === 'start' ? f.pts[0] : f.pts[f.pts.length - 1];
  assert.ok(nearPt(tp, [360, 240], 1e-6), `onto E's center line (the model puts the collar on its wall): ${JSON.stringify(f.pts)}`);
});

test('alignShift: the move square to a line that puts it on a parallel one', () => {
  const r = alignShift({ a: [0, 100], b: [500, 100] }, { a: [50, 40], b: [250, 40] });
  assert.ok(nearPt(r.v, [0, 60]), JSON.stringify(r));
  const s = alignShift({ a: [0, 0], b: [100, 100] }, { a: [0, 10], b: [100, 110] });
  assert.ok(near(Math.hypot(...s.v), 10 / Math.SQRT2, 1e-6) && near(s.v[0], -s.v[1], 1e-6), JSON.stringify(s));
  assert.match(alignShift({ a: [0, 0], b: [100, 0] }, { a: [0, 10], b: [10, 110] }).why, /parallel/);
});

test('arrayOffsets, arrayLines, arrayDevices', () => {
  assert.deepEqual(arrayOffsets([48, 0], 3), [[48, 0], [96, 0]]);
  assert.deepEqual(arrayOffsets([96, 0], 3, { last: true }), [[48, 0], [96, 0]]);
  assert.deepEqual(arrayOffsets([96, 0], 1), []);
  const job = J();
  const r = arrayLines(job, ['F'], [[0, 60], [0, 120]]);
  assert.equal(r.ok, true, r.why);
  assert.equal(r.made.length, 2);
  assert.ok(nearPt(job.runs.find((x) => x.id === r.made[1]).pts[0], [120, 360]));
  const d = arrayDevices(job, ['D1'], [[48, 0], [96, 0]]);
  assert.equal(d.ok, true, d.why);
  assert.equal(d.tags.length, 2);
  const t = job.terminals.find((x) => x.tag === d.tags[1]);
  assert.ok(nearPt(t.xy, [480 + 96, 120]) && t.type === 'A' && t.cfm === 150, JSON.stringify(t));
  assert.match(arrayLines(J(), ['F'], []).why, /Two or more/);
});

test('pins: what is pinned an edit would move is named; pinning and unpinning', () => {
  const job = J();
  assert.equal(setPinned(job, [{ run: 'F', kind: 'line' }, { terminal: 'D1', part: 'device' }], true).ok, true);
  assert.ok(job.runs.find((r) => r.id === 'F').pinned && job.terminals[0].pinned);
  const after = JSON.parse(JSON.stringify(job));
  move(after, [{ run: 'F', kind: 'line' }], [12, 0, 0]);
  assert.deepEqual(pinnedMoved(job, after), ['F']);
  const a2 = JSON.parse(JSON.stringify(job));
  a2.terminals = [];
  assert.deepEqual(pinnedMoved(job, a2), ['D1']);
  const a3 = JSON.parse(JSON.stringify(job));
  move(a3, [{ run: 'E', kind: 'line' }], [12, 0, 0]);
  assert.deepEqual(pinnedMoved(job, a3), [], 'what is not pinned moves');
  setPinned(job, [{ run: 'F', kind: 'straight', seg: 0 }], false);
  assert.ok(!job.runs.find((r) => r.id === 'F').pinned);
  assert.match(setPinned(job, [], true).why, /Pick/);
});
