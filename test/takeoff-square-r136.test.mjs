// Round 136 (follow-up): a box, a unit or a grille's drop dragged off its duct keeps the ducts on it square (an offset or a
// moved run, never a slanted straight); a tap dragged along its main goes round the main's corners and turns with them;
// a round main's tap that would turn back over itself past the sharpest elbow is refused; what is picked is never left
// under a panel. Made-up jobs only (feet in, inches in the job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { move, setTapFace } from '../src/takeoff/edit.js';
import { dragPlan, moveFor } from '../src/takeoff/drag.js';
import { openNet, verifyNet } from '../src/takeoff/fittingModel.js';
import { clearShift } from '../src/takeoff/clear.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const open = (o) => solveHeights(normalizeJob(clone(o), { standards: STD }), { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);
// every straight of a run lies along an axis (the made-up jobs are drawn square): none is slanted
const square = (r) => r.pts.slice(1).every((p, i) => Math.abs(p[0] - r.pts[i][0]) < 0.01 || Math.abs(p[1] - r.pts[i][1]) < 0.01);
const edited = (job, fn) => {
  const j = clone(job);
  const res = fn(j);
  assert.notEqual(res.ok, false, res.why);
  openNet(j);
  const v = verifyNet(job, j);
  assert.ok(v.ok, v.why);
  return j;
};

const boxJob = () => open({
  job: 'Square', z: { ceil: 9, joist: 12.5 },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'IN', sys: 'SA', pts: [[20, 0], [20, -8]], sizes: [[10]], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'VAV-1' } },
    { id: 'OUT', sys: 'SA', pts: [[20, -12], [20, -25], [34, -25]], sizes: [[12, 8]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
    // a box in one line with its ducts: a straight in, a straight out that runs on
    { id: 'IN2', sys: 'SA', pts: [[0, 40], [10, 40], [18, 40]], sizes: [[12, 10], [10]], start: { k: 'cap' }, end: { k: 'vav_in', tag: 'VAV-2' } },
    { id: 'OUT2', sys: 'SA', pts: [[22, 40], [30, 40], [40, 40]], sizes: [[12, 8]], start: { k: 'vav_out', tag: 'VAV-2' }, end: { k: 'cap' } },
  ],
  vavs: [{ tag: 'VAV-1', cfm: 600, min: 200, inlet: 10, xy: [20, -10], dir: [0, -1] }, { tag: 'VAV-2', cfm: 600, min: 200, inlet: 10, xy: [20, 40], dir: [1, 0] }],
});

test('a VAV box dragged sideways along its branch main: its ducts stay square, the box goes where it was dragged', () => {
  const j0 = boxJob();
  const v0 = j0.vavs[0].xy.slice();
  for (const d of [[60, 0], [0, -24], [60, -24], [-120, 0]]) {
    const j = edited(j0, (x) => moveFor(x, dragPlan(x, { vav: 'VAV-1' }), d));
    const v = j.vavs[0];
    assert.ok(Math.abs(v.xy[0] - (v0[0] + d[0])) < 0.01 && Math.abs(v.xy[1] - (v0[1] + d[1])) < 0.01, `the box is at the pointer for ${d}`);
    assert.ok(square(run(j, 'IN')) && square(run(j, 'OUT')), `no slanted straight for ${d}`);
    const inEnd = run(j, 'IN').pts.at(-1), outStart = run(j, 'OUT').pts[0];
    assert.ok(Math.abs(inEnd[0] - outStart[0]) < 0.01, 'the box\'s two ports stay in line');
    assert.ok(Math.abs(inEnd[0] - v.xy[0]) < 0.01, 'and the box sits on them');
  }
});

test('a box on a branch dragged along its main past the main\'s elbow goes round it, its branch square, its discharge with it', () => {
  const j0 = open({ job: 'Round', z: { ceil: 9, joist: 12.5 }, runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0], [30, 30]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'IN', sys: 'SA', pts: [[20, 0], [20, -8]], sizes: [[10]], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'VAV-1' } },
    { id: 'OUT', sys: 'SA', pts: [[20, -12], [20, -25]], sizes: [[12, 8]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
  ], vavs: [{ tag: 'VAV-1', cfm: 600, min: 200, inlet: 10, xy: [20, -10], dir: [0, -1] }] });
  const j = edited(j0, (x) => moveFor(x, dragPlan(x, { vav: 'VAV-1' }), [180, 120]));
  assert.ok(square(run(j, 'IN')) && square(run(j, 'OUT')), 'nothing slanted');
  assert.ok(run(j, 'IN').pts[0][0] > 359 && run(j, 'IN').pts[0][1] > 0, 'its tap is on the main\'s second straight');
  const inEnd = run(j, 'IN').pts.at(-1), outStart = run(j, 'OUT').pts[0], v = j.vavs[0];
  assert.ok(Math.hypot(inEnd[0] - outStart[0], inEnd[1] - outStart[1]) > 1, 'the box has room between its ports');
  const along = Math.abs((outStart[0] - inEnd[0]) * v.dir[1] - (outStart[1] - inEnd[1]) * v.dir[0]);
  assert.ok(along < 0.01, 'the ports are in line with the way the box lies');
  assert.ok(Math.hypot(v.xy[0] - (inEnd[0] + outStart[0]) / 2, v.xy[1] - (inEnd[1] + outStart[1]) / 2) < 0.5, 'and the box sits between them');
});

test('a tap with a box on its branch dragged past the main\'s elbow: the box stays between its two ports, once (not carried twice)', () => {
  const j0 = open({ job: 'Round', z: { ceil: 9, joist: 12.5 }, runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0], [30, 30]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'IN', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10]], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'VAV-1' } },
    { id: 'OUT', sys: 'SA', pts: [[10, -12], [10, -25], [20, -25]], sizes: [[12, 8]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
  ], vavs: [{ tag: 'VAV-1', cfm: 600, min: 200, inlet: 10, xy: [10, -10], dir: [0, -1] }] });
  for (const d of [[360, 0], [250, 60], [60, 0]]) {
    const j = edited(j0, (x) => moveFor(x, dragPlan(x, { run: 'IN', kind: 'collar', which: 'start' }), d));
    const inEnd = run(j, 'IN').pts.at(-1), outStart = run(j, 'OUT').pts[0], v = j.vavs[0];
    assert.ok(Math.hypot(v.xy[0] - (inEnd[0] + outStart[0]) / 2, v.xy[1] - (inEnd[1] + outStart[1]) / 2) < 0.5, `the box sits between its ports for ${d}`);
    assert.ok(square(run(j, 'IN')) && square(run(j, 'OUT')), `nothing slanted for ${d}`);
  }
});

test('a box in one line with its ducts, dragged off that line: an offset of two elbows each side, never a slant', () => {
  const j0 = boxJob();
  const j = edited(j0, (x) => moveFor(x, dragPlan(x, { vav: 'VAV-2' }), [24, 36]));
  for (const id of ['IN2', 'OUT2']) assert.ok(square(run(j, id)), `${id} has no slanted straight`);
  assert.ok(run(j, 'IN2').pts.length > run(j0, 'IN2').pts.length, 'a jog was put in the inlet duct');
  assert.ok(run(j, 'OUT2').pts.length > run(j0, 'OUT2').pts.length, 'and in the discharge duct');
  assert.ok(Math.abs(run(j, 'IN2').pts.at(-1)[1] - run(j, 'OUT2').pts[0][1]) < 0.01, 'the box\'s ports stay in line');
});

test('a unit dragged sideways keeps the duct on it square', () => {
  const j0 = open({ job: 'Unit', z: { ceil: 9, joist: 12.5 }, runs: [
    { id: 'EA-1', sys: 'EA', pts: [[0, 10], [10, 10], [10, 30]], sizes: [[14, 10]], start: { k: 'unit', tag: 'EF-1' }, end: { k: 'cap' } },
  ], units: [{ tag: 'EF-1', type: 'EF', xy: [-4, 10], size: { l: 16, w: 15, h: 18 }, dir: [1, 0], by_hand: true }] });
  const j = edited(j0, (x) => move(x, [{ equipment: 'EF-1' }], [0, 36, 0]));
  assert.ok(square(run(j, 'EA-1')), 'the duct on the unit is not slanted');
  assert.ok(Math.abs(run(j, 'EA-1').pts[0][1] - j.equipment[0].xy[1]) < 0.01, 'its end is at the unit');
});

// a main with a corner, a branch tapped before it
const cornerJob = (mainPts = [[0, 0], [30, 0], [30, 30]]) => open({ job: 'Corner', z: { ceil: 9, joist: 12.5 }, runs: [
  { id: 'M', sys: 'SA', pts: mainPts, sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'B', sys: 'SA', pts: [[20, 0], [20, -10]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
] });

test('a tap dragged along its main past the main\'s elbow goes round it and the branch turns with the main', () => {
  const j0 = cornerJob();
  const plan = dragPlan(j0, { run: 'B', kind: 'collar', which: 'start' });
  // along the first straight: it slides, square
  const a = edited(j0, (x) => moveFor(x, plan, [60, 0]));
  assert.ok(Math.abs(run(a, 'B').pts[0][0] - 300) < 0.01 && run(a, 'B').pts[0][1] === 0 && square(run(a, 'B')));
  // pointer past the corner: on the second straight, the branch square to it and on the same side (right of the way the main runs)
  const b = edited(j0, (x) => moveFor(x, plan, [180, 120]));
  const t = run(b, 'B').pts[0];
  assert.ok(Math.abs(t[0] - 360) < 0.01 && t[1] > 0, 'the tap is on the main\'s second straight');
  assert.ok(square(run(b, 'B')), 'the branch is not slanted');
  assert.ok(run(b, 'B').pts[1][0] > t[0] && Math.abs(run(b, 'B').pts[1][1] - t[1]) < 0.01, 'the branch leaves square to that straight, on the same side');
  assert.equal(Math.hypot(run(b, 'B').pts[1][0] - t[0], run(b, 'B').pts[1][1] - t[1]), 10 * 12, 'its length kept');
  // the pointer over the corner itself: the tap keeps clear of it, on the nearer side
  const c = edited(j0, (x) => moveFor(x, plan, [120, 0]));
  const tc = run(c, 'B').pts[0];
  assert.ok(Math.hypot(tc[0] - 360, tc[1]) >= 5 + 2, 'clear of the elbow by half its width and the tap edge');
});

test('a tap that no straight of its main can hold is refused, with what to do', () => {
  // the main's two straights are 6" long: a 10" branch cannot sit clear of its corner on either
  const j0 = open({ job: 'Short', z: { ceil: 9, joist: 12.5 }, runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [0.5, 0], [0.5, 0.5]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'B', sys: 'SA', pts: [[0.25, 0], [0.25, -10]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
  ] });
  const j = clone(j0);
  const res = move(j, [{ run: 'B', kind: 'collar', which: 'start' }], [3, 0, 0]);
  assert.equal(res.ok, false);
  assert.match(res.why, /Make a straight of M longer|leave the tap/);
});

// a round main with a tap angled round it, its branch running off to +y (the left of the run)
const roundJob = (angle) => open({ job: 'Round', z: { ceil: 9, joist: 14 }, runs: [
  { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[20]], start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [10, 10], [20, 10]], sizes: [[8]], start: { k: 'tap', on: 'M', face: 'top', angle }, end: { k: 'cap' } },
] });

test('a round main\'s tap whose branch would turn back over it past the sharpest elbow is refused; the other side is fine', () => {
  const j0 = roundJob(60);
  const ref = { run: 'B', kind: 'collar', which: 'start' };
  const back = clone(j0);
  assert.equal(setTapFace(back, ref, 300).ok, true);
  openNet(back);
  const v = verifyNet(j0, back);
  assert.equal(v.ok, false);
  assert.match(v.why, /90° at most/);
  assert.match(v.why, /Angle 60°/, 'it says the side to put it on');
  const ok = clone(j0);
  assert.equal(setTapFace(ok, ref, 45).ok, true);
  openNet(ok);
  assert.equal(verifyNet(j0, ok).ok, true);
});

test('what is picked is slid out from under a panel by the least that clears it, and left alone otherwise', () => {
  const panel = { x0: 300, y0: 300, x1: 600, y1: 560 };
  const size = { w: 1200, h: 700 };
  assert.deepEqual(clearShift({ x0: 900, y0: 100, x1: 1000, y1: 120 }, [panel], size), [0, 0], 'clear of it: not moved');
  const [dx, dy] = clearShift({ x0: 440, y0: 420, x1: 460, y1: 440 }, [panel], size);
  assert.ok(dx || dy, 'under it: moved');
  const cx = 450 + dx, cy = 430 + dy;
  assert.ok(!(cx >= panel.x0 && cx <= panel.x1 && cy >= panel.y0 && cy <= panel.y1), 'now out from under it');
  assert.ok(cx > 0 && cx < size.w && cy > 0 && cy < size.h, 'and still on the canvas');
  assert.ok(Math.hypot(dx, dy) < 250, 'by the nearest way out');
});
