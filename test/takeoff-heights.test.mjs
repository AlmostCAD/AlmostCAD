// Tests for src/takeoff/elevate.js: the heights of a takeoff's duct lines ("mains high, branches dip"). Made-up jobs
// in the design shape (feet in, inches out), checked with AlmostCAD's own model and clash check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel, transitionLength } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { solveHeights, heightRules, offsetLength } from '../src/takeoff/elevate.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
// ceiling 8'-0", structure 11'-8" (44" of room): the top of a duct tight up is at 139"
const Z = { ceil: 8, joist: 11 + 8 / 12 };
const TOP = 140 - 1;
const design = (runs, extra = {}) => ({ job: 'Heights', z: Z, runs, ...extra });
const job = (d) => normalizeJob(d, { standards: STD });
const solve = (d, o = {}) => solveHeights(job(d), { standards: STD, ...o });
const crashes = (j) => runChecks(j, buildModel(j, { standards: STD }), { standards: STD, kinds: new Set(['clash']) }).filter((p) => p.kind === 'clash');
const tops = (r) => r.segs.map((s) => s.z + s.size.d / 2);
// a 30x20 main along x, and a 12x10 line across it at x = 20 ft
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 10], [40, 10]], sizes: [[30, 20]], start: { k: 'cap' }, end: { k: 'cap' } };
const CROSS = { id: 'X', sys: 'RA', pts: [[20, 0], [20, 20]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'cap' } };

test('heights: the numbers come from the takeoff, else the standards', () => {
  const R = heightRules(job(design([MAIN])), STD);
  assert.equal(R.ceiling, 96);
  near(R.structure, 140, 1e-9);
  const R2 = heightRules({ heights: {} }, STD);
  assert.equal(R2.ceiling, STD.ceilingFt.value * 12);
  assert.equal(R2.structure, R2.ceiling + STD.plenumIn.value);
  near(offsetLength(10, 45), 10, 1e-9);
  near(offsetLength(10, 30), 10 / Math.tan(Math.PI / 6), 1e-9);
  assert.equal(offsetLength(2, 45), 6, 'never under 6"');
  // the model builds an offset at the same angle
  const st = { div: 0.3, conv: 0.5, offset: Math.PI / 4 };
  near(transitionLength({ shape: 'rect', w: 12, d: 10 }, { shape: 'rect', w: 12, d: 10 }, st, 11), 11, 1e-9);
});

test('heights: a line on its own runs tight under the structure', () => {
  const { job: j, report } = solve(design([MAIN]));
  const m = j.runs[0];
  assert.deepEqual(tops(m), [TOP]);
  assert.equal(report.drops, 0);
  assert.equal(m.zAuto, true);
  assert.equal(j.heights.ceiling, 96);
});

test('heights: where two lines cross, the smaller drops under the bigger with a pair of offsets', () => {
  const d = design([MAIN, CROSS]);
  // all at one height (what a takeoff with no heights builds): a crash
  assert.ok(crashes(job(d)).some((p) => p.sev === 'error'));
  const { job: j, report } = solve(d);
  const m = j.runs.find((r) => r.id === 'M'), x = j.runs.find((r) => r.id === 'X');
  assert.deepEqual(tops(m), [TOP], 'the main stays up');
  assert.equal(report.drops, 1);
  assert.equal(x.pts.length, 4, 'two new points: where it goes down and where it comes back up');
  const t = tops(x);
  assert.equal(t[0], TOP);
  assert.equal(t[2], TOP);
  // under the main's bottom (139 - 20) less 1" between them
  near(t[1], TOP - 20 - 1, 1e-6, 'the dropped stretch');
  // the drop spans the main's width (30") and its offsets
  const y1 = x.pts[1][1] / 12, y2 = x.pts[2][1] / 12;
  assert.ok(y1 < 10 - 15 / 12 && y2 > 10 + 15 / 12, `drop from ${y1} to ${y2} ft`);
  assert.deepEqual(crashes(j), [], 'nothing crashes now');
  // the model has the two offsets on the dropped line
  const offs = buildModel(j, { standards: STD }).pieces.filter((p) => p.kind === 'transition' && p.offset);
  assert.equal(offs.length, 2);
  assert.ok(offs.every((p) => p.run === 'X'));
});

test('heights: two crossings close together share one drop; far apart, each its own', () => {
  const M2 = { ...MAIN, id: 'M2', pts: [[0, 13], [40, 13]] };
  const near2 = solve(design([MAIN, M2, CROSS]));
  assert.equal(near2.report.drops, 1);
  assert.equal(near2.job.runs.find((r) => r.id === 'X').pts.length, 4);
  assert.deepEqual(crashes(near2.job), []);
  const M3 = { ...MAIN, id: 'M3', pts: [[0, 40], [40, 40]] };
  const long = { ...CROSS, pts: [[20, 0], [20, 50]] };
  const far = solve(design([MAIN, M3, long]));
  assert.equal(far.report.drops, 2);
  assert.equal(far.job.runs.find((r) => r.id === 'X').pts.length, 6);
  assert.deepEqual(crashes(far.job), []);
});

test('heights: a branch taps flush with its main; tapped where its main is down, it stays down', () => {
  const B = { id: 'B', sys: 'SA', pts: [[10, 10], [10, 25]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
  const { job: j } = solve(design([MAIN, B]));
  assert.deepEqual(tops(j.runs.find((r) => r.id === 'B')), [TOP], 'top flush with the main');
  // the main is crossed by a bigger duct where the branch comes off it: the main drops, the branch with it
  const BIG = { id: 'BIG', sys: 'RA', pts: [[10, 0], [10, 30]], sizes: [[48, 22]], start: { k: 'cap' }, end: { k: 'cap' } };
  const B2 = { ...B, pts: [[10, 10], [14, 10.01], [14, 25]] };
  const r = solve(design([{ ...MAIN, sizes: [[16, 10]] }, BIG, B2]));
  const m = r.job.runs.find((x) => x.id === 'M');
  const low = Math.min(...tops(m));
  assert.ok(low <= TOP - 22 - 1 + 1e-6, `the main drops under the big duct (${low})`);
  const b = r.job.runs.find((x) => x.id === 'B');
  near(tops(b)[0], low, 1e-6, 'the branch taps where the main is, down');
});

test('heights: no room under the bigger line (into the ceiling): left for the checks, named', () => {
  const DEEP = { ...MAIN, sizes: [[40, 30]] };
  const X2 = { ...CROSS, sizes: [[20, 14]] };
  const { job: j, report } = solve(design([DEEP, X2]));
  assert.equal(report.stuck.length, 1);
  assert.match(report.stuck[0].why, /no room for X under M/);
  assert.equal(report.drops, 0);
  assert.equal(j.runs.find((r) => r.id === 'X').pts.length, 2, 'no offsets made');
});

test('heights: runs set by hand stay; the others go round them', () => {
  const d = design([{ ...MAIN, zs: [9.25] }, CROSS]);
  const keep = solve(d);
  assert.equal(keep.job.runs.find((r) => r.id === 'M').segs[0].z, 9.25 * 12, 'a height the takeoff gave stays');
  assert.deepEqual(crashes(keep.job), []);
  // the main set by hand stays even when everything is worked out again
  const j0 = job(d);
  j0.runs[0].fixedZ = true;
  j0.runs[0].segs[0].z = 120;
  const all = solveHeights(j0, { standards: STD, all: true });
  assert.equal(all.job.runs[0].segs[0].z, 120);
  // and a height the takeoff gave is worked out again with all
  const again = solveHeights(job(d), { standards: STD, all: true });
  near(again.job.runs[0].segs[0].z, TOP - 10, 1e-9);
  // the job handed in is never changed
  assert.equal(j0.runs[1].pts.length, 2);
});

test('heights: a VAV box hangs tight up, its ducts centred on it', () => {
  const d = design([
    MAIN,
    { id: 'IN', sys: 'SA', pts: [[30, 10], [30, 18]], sizes: [[10]], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'V1' } },
    { id: 'OUT', sys: 'SA', pts: [[30, 21], [30, 35]], sizes: [[14, 10]], start: { k: 'vav_out', tag: 'V1' }, end: { k: 'cap' } },
  ], { vavs: [{ tag: 'V1', xy: [30, 19.5], inlet: 10, dir: [0, 1] }] });
  const { job: j } = solve(d);
  const [w, h] = STD.vavCasing['10'];
  void w;
  const v = j.vavs[0];
  near(v.z + h / 2, TOP, 1e-6, 'the casing top tight up');
  const out = j.runs.find((r) => r.id === 'OUT');
  near(out.segs[0].z, v.z, 1e-6, 'the discharge centred on the box');
  const inl = j.runs.find((r) => r.id === 'IN');
  near(inl.segs[inl.segs.length - 1].z, v.z, 1e-6, 'the inlet centred on the box');
  assert.deepEqual(crashes(j), []);
});

test('heights: side by side lines one over the other', () => {
  const P = { id: 'P', sys: 'RA', pts: [[5, 10.3], [60, 10.3]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'cap' } };
  const { job: j, report } = solve(design([MAIN, P]));
  assert.equal(report.drops, 1);
  const p = j.runs.find((r) => r.id === 'P');
  assert.ok(Math.min(...tops(p)) <= TOP - 21 + 1e-6);
  assert.equal(tops(p)[0], Math.min(...tops(p)), 'down from its start (it starts beside the main)');
  assert.equal(tops(p)[tops(p).length - 1], TOP, 'up again past the main');
  assert.deepEqual(crashes(j), []);
});

test('heights: a line ending at an air device stays down after it passes under a duct (no offset back up, round 7)', () => {
  // a 6" runout off a branch, under the main, on to its diffuser (its flex on the runout's end); a return branch from
  // its grille, under the main, on to its riser; and the same runout capped with nothing on it (it comes back up)
  const BR = { id: 'B', sys: 'SA', pts: [[0, 30], [40, 30]], sizes: [[16, 10]], start: { k: 'cap' }, end: { k: 'cap' } };
  const RO = { id: 'R1', sys: 'SA', pts: [[10, 30], [10, 0]], sizes: [[6]], start: { k: 'tap', on: 'B' }, end: { k: 'cap' } };
  const RA = { id: 'RA-9', sys: 'RA', pts: [[25, 0], [25, 22]], sizes: [[10, 8]], start: { k: 'drop', grille: 'D-9' }, end: { k: 'riser', note: 'up' } };
  const RC = { id: 'R2', sys: 'SA', pts: [[30, 30], [30, 0]], sizes: [[6]], start: { k: 'tap', on: 'B' }, end: { k: 'cap' } };
  const d = design([MAIN, BR, RO, RA, RC], {
    air_types: { A: { service: 'SUPPLY', type: 'DIFFUSER', face_in: '24 x 24', neck_in: '6" DIA' }, D: { service: 'RETURN', type: 'GRILLE', face_in: '24 x 24', neck_in: '22 x 22' } },
    terminals: [
      { tag: 'A-9', type: 'A', sys: 'SA', xy: [10, -1], feed: { run: 'R1', tap: [10, 0], path: [], atEnd: 'end', flex: true } },
      { tag: 'D-9', type: 'D', sys: 'RA', xy: [25, 0] },
    ],
  });
  const { job: j } = solve(d);
  const run = (id) => j.runs.find((r) => r.id === id);
  // the runout: up at its tap, down under the main, and down on to the diffuser
  const t1 = tops(run('R1'));
  assert.ok(t1[0] > t1[t1.length - 1] + 6, `down after the main: ${t1}`);
  assert.equal(new Set(t1.slice(1)).size, 1, `one level from the drop to its end: ${t1}`);
  // the return: low from its grille (its start) on under the main
  const ta = tops(run('RA-9'));
  assert.ok(ta[0] < TOP - 10, `low at its grille: ${ta}`);
  // the capped runout with nothing on its end comes back up after the main (as before)
  const t2 = tops(run('R2'));
  assert.equal(t2[t2.length - 1], t2[0], `back up at its cap: ${t2}`);
  const offs = buildModel(j, { standards: STD }).pieces.filter((p) => p.kind === 'transition' && p.offset);
  assert.equal(offs.filter((p) => p.run === 'R1').length, 1, 'one offset in the runout to the diffuser');
  assert.equal(offs.filter((p) => p.run === 'R2').length, 2, 'two in the capped one');
  assert.deepEqual(crashes(j), [], 'nothing crashes');
});
