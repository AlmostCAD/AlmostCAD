// Round 136 (TAKEOFF move / connect bugs): a duct moved, turned or stretched keeps what it is joined to - a tee, a unit,
// a grille at the foot of a drop, a VAV box with both its ducts - and what hangs on it comes along, all the way down.
// Made-up jobs only (feet in, inches in the job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { shiftStraight, move, rotate, setAngle, connect } from '../src/takeoff/edit.js';
import { dragPlan, moveFor } from '../src/takeoff/drag.js';
import { openNet, verifyNet } from '../src/takeoff/fittingModel.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const make = (extra) => solveHeights(normalizeJob({
  job: 'Anchors', z: { ceil: 8, joist: 11.667 },
  runs: [
    // a header splitting at a tee (EA-1 in, EA-2 round the corner, EA-3 straight on)
    { id: 'EA-1', sys: 'EA', pts: [[0, 40], [20, 40]], sizes: [[14, 10]], start: { k: 'cap' }, end: { k: 'tee', with: ['EA-2', 'EA-3'] } },
    { id: 'EA-2', sys: 'EA', pts: [[20, 40], [20, 55], [35, 55]], sizes: [[10, 8]], start: { k: 'tee', with: ['EA-1', 'EA-3'] }, end: { k: 'cap' } },
    { id: 'EA-3', sys: 'EA', pts: [[20, 40], [45, 40]], sizes: [[14, 10]], start: { k: 'tee', with: ['EA-1', 'EA-2'] }, end: { k: 'cap' } },
    // a fan with its duct and a drop to a grille
    { id: 'EA-4', sys: 'EA', pts: [[-20, 60], [-5, 60], [-5, 75]], sizes: [[12, 10]], start: { k: 'unit', tag: 'EF-1' }, end: { k: 'drop', grille: 'G2' } },
    // a main with a branch into a box and the box's discharge, and a branch on that branch
    { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0], [30, 20], [60, 20]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'IN', sys: 'SA', pts: [[20, 0], [20, -8]], sizes: [[10]], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'VAV-1' } },
    { id: 'OUT', sys: 'SA', pts: [[20, -12], [20, -25], [34, -25]], sizes: [[12, 8]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
    { id: 'B1', sys: 'SA', pts: [[45, 20], [45, 30]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    { id: 'IN2', sys: 'SA', pts: [[52, 20], [52, 28]], sizes: [[8]], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'VAV-2' } },
    { id: 'OUT2', sys: 'SA', pts: [[52, 32], [52, 40], [60, 40]], sizes: [[10, 8]], start: { k: 'vav_out', tag: 'VAV-2' }, end: { k: 'cap' } },
    { id: 'B2', sys: 'SA', pts: [[45, 26], [38, 26]], sizes: [[8, 6]], start: { k: 'tap', on: 'B1' }, end: { k: 'cap' } },
  ],
  vavs: [{ tag: 'VAV-1', cfm: 600, min: 200, inlet: 10, xy: [20, -10], dir: [0, -1] }, { tag: 'VAV-2', cfm: 400, min: 150, inlet: 8, xy: [52, 30], dir: [0, 1] }],
  units: [{ tag: 'EF-1', type: 'EF', xy: [-24, 60], size: { l: 16, w: 15, h: 18 }, dir: [1, 0], by_hand: true }],
  terminals: [{ tag: 'G2', type: 'D', sys: 'EA', cfm: 300, xy: [-5, 75], neck: [12, 10] }],
  air_types: { D: 'return grille' },
  ...extra,
}, { standards: STD }), { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);
const end = (r, w) => (w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1]);
const near = (a, b, tol = 0.01) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
// the edit as TAKEOFF's modify.apply runs it: on a copy, checked by the fitting net
const edited = (job, fn) => {
  const j = clone(job);
  const res = fn(j);
  assert.notEqual(res.ok, false, res.why);
  openNet(j);
  const v = verifyNet(job, j);
  assert.ok(v.ok, v.why);
  return j;
};
const problems = (j) => runChecks(j, buildModel(j, { standards: STD }), { standards: STD }).filter((p) => p.sev === 'error');

test('a straight dragged off a tee keeps the tee: a leg is made to it', () => {
  const j0 = make();
  const tee = end(run(j0, 'EA-3'), 'start');
  const plan = dragPlan(j0, { run: 'EA-2', kind: 'straight', seg: 0 });
  const j = edited(j0, (x) => moveFor(x, plan, [-50, 0]));
  const r2 = run(j, 'EA-2');
  assert.ok(near(end(r2, 'start'), tee), 'EA-2 still starts at the tee');
  assert.deepEqual(r2.start.with.sort(), ['EA-1', 'EA-3'], 'the tee still names its ducts');
  // the straight did move (the corner is off its old line), by a leg of its own
  assert.ok(r2.pts.length > 3 && r2.pts.some((p) => Math.abs(p[0] - 20 * 12) > 10));
  assert.equal(problems(j).filter((p) => /tee/.test(p.text)).length, 0);
});

test('a straight dragged off a unit keeps the unit; one off a drop takes the grille only when the end itself moves', () => {
  const j0 = make();
  const unitEnd = end(run(j0, 'EA-4'), 'start');
  const j = edited(j0, (x) => moveFor(x, dragPlan(x, { run: 'EA-4', kind: 'straight', seg: 0 }), [0, 40]));
  assert.ok(near(end(run(j, 'EA-4'), 'start'), unitEnd), 'the duct is still on its unit');
  // the last straight stretched sideways: the grille at the foot of the drop stays, a leg runs to it
  const g0 = j0.terminals.find((t) => t.tag === 'G2').xy;
  const k = edited(j0, (x) => moveFor(x, dragPlan(x, { run: 'EA-4', kind: 'straight', seg: 1 }), [60, 0]));
  assert.ok(near(end(run(k, 'EA-4'), 'end'), g0, 0.5) && near(k.terminals.find((t) => t.tag === 'G2').xy, g0), 'the drop is still over its grille');
  // moved by a free move: the grille goes with the drop
  const m = edited(j0, (x) => move(x, [{ run: 'EA-4', kind: 'straight', seg: 1 }], [30, 0, 0]));
  assert.ok(near(m.terminals.find((t) => t.tag === 'G2').xy, end(run(m, 'EA-4'), 'end'), 0.5), 'the grille follows its drop');
});

test('a straight dragged next to a box with both its ducts keeps the box in line with them', () => {
  const j0 = make();
  const j = edited(j0, (x) => moveFor(x, dragPlan(x, { run: 'OUT', kind: 'straight', seg: 0 }), [60, 0]));
  const a = end(run(j, 'IN'), 'end'), b = run(j, 'OUT').pts[0];
  const v = j.vavs[0], d = v.dir;
  const across = Math.abs((b[0] - a[0]) * d[1] - (b[1] - a[1]) * d[0]);
  assert.ok(across < 1, `the box's two ports are in line (off by ${across}")`);
  // the elbow drag (both legs) too
  const k = edited(j0, (x) => moveFor(x, dragPlan(x, { run: 'OUT', kind: 'elbow', vtx: 1 }), [-70, 30]));
  const b2 = run(k, 'OUT').pts[0];
  assert.ok(Math.abs((b2[0] - a[0]) * d[1] - (b2[1] - a[1]) * d[0]) < 1);
  // the corner followed the pointer: the second straight is where it was dragged to
  const corner = run(k, 'OUT').pts.find((p) => Math.abs(p[0] - (20 * 12 - 70)) < 1 && Math.abs(p[1] - (-25 * 12 + 30)) < 1);
  assert.ok(corner, 'the corner went where it was dragged');
});

test('a main turned about its elbow takes its branches\' boxes and what is past them along', () => {
  const j0 = make();
  const inAlong = (j, tag, inId, outId) => {
    const v = j.vavs.find((x) => x.tag === tag), a = end(run(j, inId), 'end'), b = run(j, outId).pts[0], d = v.dir;
    return { across: Math.abs((b[0] - a[0]) * d[1] - (b[1] - a[1]) * d[0]), apart: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  };
  const before = inAlong(j0, 'VAV-2', 'IN2', 'OUT2');
  for (const fn of [(x) => setAngle(x, { run: 'M', kind: 'elbow', vtx: 1 }, 45), (x) => rotate(x, [{ run: 'M', kind: 'elbow', vtx: 2 }], 30, [0, 0])]) {
    const j = edited(j0, fn);
    const after = inAlong(j, 'VAV-2', 'IN2', 'OUT2');
    assert.ok(after.across < 1, `the box stays in line with its ducts (off by ${after.across}")`);
    assert.ok(Math.abs(after.apart - before.apart) < 1, 'and the box is as long as it was');
    // IN2 still ends on the box, OUT2 still starts on it, the box's tap still on the main
    assert.equal(run(j, 'IN2').start.on, 'M');
  }
});

test('a branch on a branch comes along when the main\'s straight is dragged', () => {
  const j0 = make();
  const j = edited(j0, (x) => moveFor(x, dragPlan(x, { run: 'M', kind: 'straight', seg: 2 }), [0, 36]));
  const b1 = run(j, 'B1'), b2 = run(j, 'B2');
  assert.ok(Math.abs(b2.pts[0][0] - 45 * 12) < 0.01 && b2.pts[0][1] > b1.pts[0][1] && b2.pts[0][1] < b1.pts[1][1], 'B2 is still tapped on B1');
  assert.ok(Math.abs(b2.pts[1][1] - (26 * 12 + 36)) < 0.01, 'B2 moved with it, not stretched');
});

test('a branch into a box slid along its main takes the box with its discharge', () => {
  const j0 = make();
  const j = edited(j0, (x) => move(x, [{ run: 'IN', kind: 'collar', which: 'start' }], [60, 0, 0]));
  const a = end(run(j, 'IN'), 'end'), b = run(j, 'OUT').pts[0], d = j.vavs[0].dir;
  assert.ok(Math.abs((b[0] - a[0]) * d[1] - (b[1] - a[1]) * d[0]) < 1, 'the box ports are still in line');
  assert.ok(near(a, [20 * 12 + 60, -8 * 12], 0.5));
});

test('a main dragged further than its branch is long carries the branch on that branch with it', () => {
  const j0 = make();
  const plan = dragPlan(j0, { run: 'M', kind: 'straight', seg: 2 });
  // 17 ft across: more than B1's 10 ft, so B1's stretched start used to pass its end for a moment and B2 was put there
  const j = edited(j0, (x) => moveFor(x, plan, [0, -204]));
  const b1 = run(j, 'B1'), b2 = run(j, 'B2');
  const onB1 = (p) => { const a = b1.pts[0], b = b1.pts[1]; const dx = b[0] - a[0], dy = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };
  assert.equal(b2.start.on, 'B1');
  assert.ok(onB1(b2.pts[0]) < 1, `B2 still taps B1 (${onB1(b2.pts[0]).toFixed(1)}" off)`);
  // and it moved as far as B1 did, not twice
  const moved = (r0, r1) => Math.hypot(r1.pts.at(-1)[0] - r0.pts.at(-1)[0], r1.pts.at(-1)[1] - r0.pts.at(-1)[1]);
  assert.ok(Math.abs(moved(run(j0, 'B2'), b2) - moved(run(j0, 'B1'), b1)) < 1);
});

test('tapping a duct\'s free end onto a duct it is already joined to at its other end is refused (a loop)', () => {
  const j0 = make();
  // EA-2 starts at the tee with EA-1 and EA-3: its free end onto EA-3 would close a loop
  const j = clone(j0);
  const res = connect(j, { run: 'EA-2', which: 'end' }, { run: 'EA-3', point: [30 * 12, 40 * 12] });
  assert.equal(res.ok, false);
  assert.match(res.why, /loop/);
  assert.equal(run(j, 'EA-2').end.k, 'cap', 'nothing changed');
  // a branch tapped onto a duct of another, unconnected line is fine
  const k = clone(j0);
  assert.notEqual(connect(k, { run: 'EA-2', which: 'end' }, { run: 'M', point: [10 * 12, 0] }).ok, false);
});

import { typedSize } from '../src/takeoff/modify.js';
test('a bare number typed into a round duct\'s Size row is its diameter; on a rectangular duct it is still refused', () => {
  const round = { shape: 'round', w: 12, d: 12 }, rect = { shape: 'rect', w: 12, d: 8 };
  assert.deepEqual(typedSize('14', round), { shape: 'round', w: 14, d: 14 });
  assert.deepEqual(typedSize('14"', round), { shape: 'round', w: 14, d: 14 });
  assert.equal(typedSize('16x10', round).shape, 'rect');
  assert.throws(() => typedSize('14', rect), /not a size/);
  assert.throws(() => typedSize('14'), /not a size/);
});
