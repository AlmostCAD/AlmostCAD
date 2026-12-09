// Round 136: a tap or branch leaves the top or the bottom of a duct, not only its sides. The branch's height follows the
// main's top or bottom, it shows as a collar on that face with a turn, the material list names the face, and the face
// is kept through save / open and the fitting net, and can be changed with setTapFace. Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { materialList } from '../src/takeoff/engine.js';
import { addTee, setTapFace } from '../src/takeoff/edit.js';
import { openNet, verifyNet } from '../src/takeoff/fittingModel.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const raw = (face) => ({ job: 'Face', z: { ceil: 9, joist: 12.5 }, runs: [
  { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [10, 10], [20, 10]], sizes: [[10, 8]], start: { k: 'tap', on: 'M', ...(face ? { face } : {}) }, end: { k: 'cap' } },
] });
const open = (o) => solveHeights(normalizeJob(clone(o), { standards: STD }), { standards: STD }).job;
const solved = (face) => open(raw(face));
const z = (j, id) => j.runs.find((r) => r.id === id).segs[0].z;
const D = (j, id) => j.runs.find((r) => r.id === id).segs[0].size.d;
const model = (j) => buildModel(j, { standards: STD });
const errors = (j) => runChecks(j, model(j), { standards: STD }).filter((p) => p.sev === 'error');

test('a top tap: the branch rides above the main, its bottom clear of the main top', () => {
  const j = solved('top');
  const mainTop = z(j, 'M') + D(j, 'M') / 2;
  assert.ok(z(j, 'B') - D(j, 'B') / 2 > mainTop, 'the branch bottom is above the main top');
  assert.deepEqual(errors(j), []);
});

test('a bottom tap: the branch hangs below the main, its top clear of the main bottom', () => {
  const j = solved('bottom');
  const mainBottom = z(j, 'M') - D(j, 'M') / 2;
  assert.ok(z(j, 'B') + D(j, 'B') / 2 < mainBottom, 'the branch top is below the main bottom');
  assert.deepEqual(errors(j), []);
});

test('a side tap is unchanged: the branch is level with the main', () => {
  const j = solved(null);
  assert.ok(Math.abs(z(j, 'B') - D(j, 'B') / 2 - (z(j, 'M') - D(j, 'M') / 2)) < 1 || Math.abs(z(j, 'B') + D(j, 'B') / 2 - (z(j, 'M') + D(j, 'M') / 2)) < 1);
});

test('a face tap is a collar on that face, then a turn into the branch', () => {
  for (const face of ['top', 'bottom']) {
    const j = solved(face);
    const parts = model(j).pieces.filter((p) => p.run === 'B');
    const collar = parts.find((p) => p.kind === 'collar');
    assert.equal(collar?.tapFace, face);
    assert.ok(parts.some((p) => p.kind === 'elbow' && p.tapTurn), 'the branch turns after the collar');
    const mainTop = z(j, 'M') + D(j, 'M') / 2, mainBottom = z(j, 'M') - D(j, 'M') / 2;
    assert.ok(Math.abs(collar.at[2] - (face === 'top' ? mainTop : mainBottom)) < 0.5, 'the collar is on the face');
  }
});

test('the material list names the face the tap is on', () => {
  for (const face of ['top', 'bottom']) {
    const j = solved(face);
    const rows = materialList(j, model(j), { standards: STD });
    assert.ok(rows.some((r) => /Tap collar/.test(r.item) && r.item.includes(face)), `tap collar names the ${face}`);
  }
  const j = solved(null);
  assert.ok(!materialList(j, model(j), { standards: STD }).some((r) => /top of main|bottom of main/.test(r.item)));
});

test('the face is kept through save / open and the fitting net', () => {
  for (const face of ['top', 'bottom']) {
    const j = solved(face);
    const d = jobToDesign(j);
    assert.equal(d.runs.find((r) => r.id === 'B').start.face, face);
    const again = open(d);
    assert.equal(again.runs.find((r) => r.id === 'B').start.face, face);
    const c = clone(j);
    openNet(c);
    assert.ok(verifyNet(j, c).ok);
    assert.equal(c.runs.find((r) => r.id === 'B').start.face, face);
  }
});

test('setTapFace moves a tap to the top, the bottom and back to the side, and the heights follow', () => {
  const j = solved(null);
  const ref = { run: 'B', kind: 'collar', which: 'start' };
  assert.equal(setTapFace(j, ref, 'top').ok, true);
  const s = solveHeights(j, { standards: STD }).job;
  assert.ok(z(s, 'B') - D(s, 'B') / 2 > z(s, 'M') + D(s, 'M') / 2);
  assert.equal(setTapFace(s, ref, 'bottom').ok, true);
  const t = solveHeights(s, { standards: STD }).job;
  assert.ok(z(t, 'B') + D(t, 'B') / 2 < z(t, 'M') - D(t, 'M') / 2);
  assert.equal(setTapFace(t, ref, 'side').ok, true);
  assert.equal(t.runs.find((r) => r.id === 'B').start.face, undefined);
  assert.equal(setTapFace(t, ref, 'diagonal').ok, false);
  assert.equal(setTapFace(t, { run: 'M', kind: 'collar', which: 'start' }, 'top').ok, false, 'a main is not tapped on anything');
});

test('addTee draws a branch off the top of a duct', () => {
  const j = open({ job: 'Face', z: { ceil: 9, joist: 12.5 }, runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } }] });
  const res = addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [15, 0], { face: 'top', size: { shape: 'rect', w: 10, d: 8 } });
  assert.equal(res.ok, true);
  assert.equal(j.runs.find((r) => r.id === res.made[0]).start.face, 'top');
  assert.equal(addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [25, 0], { face: 'under' }).ok, false);
});

// ---- the reader: a branch elbowing up or down into the main beside it is a tap off the main's top or bottom
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
const ppf = 9;
function S2(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}
function elbowTapPlan(branchLabel, elbow = true) {
  const R = (w, d) => ({ shape: 'rect', w, d });
  const stretches = [S2([100, 300], [700, 300], 26, { size: R(26, 12), label: '26x12 SA', sys: 'SA' }), S2([470, 242], [544, 242], 8, { size: R(8, 8), label: branchLabel, sys: 'SA' })];
  return {
    page: 2, sheet: 'M-4', view: { title: 'LEVEL 1', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000],
    flags: [], rooms: [], tags: [], vavs: [], devices: [], stretches, labels: [],
    runs: [
      { stretches: [0], parts: [[0]], pts: [[100, 300], [700, 300]], sizes: [R(26, 12)], start: { kind: 'cap' }, end: { kind: 'cap' } },
      { stretches: [1], parts: [[1]], pts: [[470, 242], [544, 242], [550, 300]], sizes: [R(8, 8), R(8, 8)], start: { kind: 'cap' }, end: { kind: 'tap', from: { s: 1, w: 'b' }, stretch: 0, at: [550, 300], ...(elbow ? { elbow: true } : {}) } },
    ],
  };
}
const endTap = (d) => d.runs.map((r) => [r.start, r.end]).flat().find((e) => e?.k === 'tap');

test('the reader sends an elbow into the main beside it as a tap off its bottom, or its top when the label says DN', () => {
  const run = (lbl, elbow) => endTap(designTakeoff({ airTypes: {}, takeoffSchedules: {} }, elbowTapPlan(lbl, elbow), { file: 'x.pdf' }));
  assert.equal(run('8x8 SA')?.face, 'bottom');
  assert.equal(run('8x8 SA UP')?.face, 'bottom');
  assert.equal(run('8x8 SA DN')?.face, 'top');
  assert.equal(run('8x8 SA', false)?.face, undefined, 'a plain tap on the main stays a side tap');
});

// ---- round duct at any angle round it, a shoe on a face, a round collar, the reader's guess shown
const rawRound = (st, main = [[20]], joist = 14) => ({ job: 'Face', z: { ceil: 9, joist }, runs: [
  { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: main, start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [10, 10], [20, 10]], sizes: [[8]], start: { k: 'tap', on: 'M', ...st }, end: { k: 'cap' } },
] });
const pieces = (j) => model(j).pieces.filter((p) => p.run === 'B');

test('a tap angled round a round main leaves along that radius and turns into the branch', () => {
  const j = open(rawRound({ face: 'top', angle: 60 }));
  const collar = pieces(j).find((p) => p.kind === 'collar');
  assert.equal(collar.tapAngle, 60);
  assert.ok(collar.axis[1] > 0.5 && collar.axis[2] > 0.3, 'the collar leans to the left (plan +y) and up');
  const m = j.runs[0].segs[0], mz = m.z;
  // the collar sits on the main's surface, 60 degrees round from the top
  const R = 10;
  assert.ok(Math.abs(collar.at[1] - R * Math.sin(Math.PI / 3)) < 0.6 && Math.abs(collar.at[2] - (mz + R * Math.cos(Math.PI / 3))) < 0.6);
  assert.ok(z(j, 'B') - D(j, 'B') / 2 > mz + R * Math.cos(Math.PI / 3), 'the branch is above the collar');
  assert.ok(pieces(j).some((p) => p.kind === 'elbow' && p.tapTurn && Math.abs(p.angle - Math.PI / 6) < 0.1), 'a 30 degree turn into a branch that goes the same way');
  // the other side and underneath
  const r = pieces(open(rawRound({ face: 'bottom', angle: 240 }))).find((p) => p.kind === 'collar');
  assert.ok(r.axis[1] < -0.5 && r.axis[2] < -0.3);
  assert.deepEqual(errors(open(rawRound({ face: 'bottom', angle: 120 }))), []);
});

test('the angle is kept through save / open and the net, and the list names it', () => {
  const j = open(rawRound({ face: 'top', angle: 60 }));
  const d = jobToDesign(j);
  assert.equal(d.runs.find((r) => r.id === 'B').start.angle, 60);
  assert.equal(open(d).runs.find((r) => r.id === 'B').start.angle, 60);
  const c = clone(j);
  openNet(c);
  assert.ok(verifyNet(j, c).ok);
  assert.equal(c.runs.find((r) => r.id === 'B').start.angle, 60);
  assert.ok(materialList(j, model(j), { standards: STD }).some((r) => /Tap collar, 60° round the main/.test(r.item)));
});

test('setTapFace takes degrees on a round main only; near a side it is a side tap', () => {
  const j = open(rawRound({}));
  const ref = { run: 'B', kind: 'collar', which: 'start' };
  assert.equal(setTapFace(j, ref, 45).ok, true);
  assert.deepEqual([j.runs[1].start.face, j.runs[1].start.angle], ['top', 45]);
  assert.equal(setTapFace(j, ref, 200).ok, true);
  assert.deepEqual([j.runs[1].start.face, j.runs[1].start.angle], ['bottom', 200]);
  assert.equal(setTapFace(j, ref, 90).ok, true);
  assert.equal(j.runs[1].start.face, undefined, '90 is the side');
  assert.equal(setTapFace(j, ref, 180).ok, true);
  assert.deepEqual([j.runs[1].start.face, j.runs[1].start.angle], ['bottom', undefined]);
  const rect = open(rawRound({}, [[24, 12]]));
  assert.equal(setTapFace(rect, ref, 45).ok, false, 'a rectangular duct has no angle round it');
  assert.equal(setTapFace(rect, ref, 0).ok, true);
});

test('a shoe tap on a face leans 45 degrees toward its branch; a round collar goes on a rectangular top', () => {
  const j = open(rawRound({ face: 'top', jt: { type: 'rect_shoe_tap' } }, [[24, 12]]));
  const collar = pieces(j).find((p) => p.kind === 'collar');
  assert.equal(collar.shoe, true);
  assert.ok(collar.axis[1] > 0.6 && collar.axis[2] > 0.6, 'leans toward the branch, which goes +y');
  assert.ok(pieces(j).some((p) => p.kind === 'elbow' && p.tapTurn && Math.abs(p.angle - Math.PI / 4) < 0.1), 'a 45 degree turn');
  assert.deepEqual(errors(j), []);
  const plain = open(rawRound({ face: 'bottom' }, [[24, 12]]));
  const c = pieces(plain).find((p) => p.kind === 'collar');
  assert.equal(c.size.shape, 'round');
  assert.equal(c.tapFace, 'bottom');
  assert.ok(materialList(j, model(j), { standards: STD }).some((r) => /Tap collar, top of main \(shoe\)/.test(r.item)));
});

test('the reader says when it guessed top or bottom, and TAKEOFF shows it as a problem to check', () => {
  const res = endTap(designTakeoff({ airTypes: {}, takeoffSchedules: {} }, elbowTapPlan('8x8 SA'), { file: 'x.pdf' }));
  assert.equal(res.guess, true);
  assert.match(res.note, /guessed/i);
  assert.equal(endTap(designTakeoff({ airTypes: {}, takeoffSchedules: {} }, elbowTapPlan('8x8 SA DN'), { file: 'x.pdf' })).guess, undefined);
  const d = designTakeoff({ airTypes: {}, takeoffSchedules: {} }, elbowTapPlan('8x8 SA'), { file: 'x.pdf' });
  const j = open(d);
  const tapRun = j.runs.find((r) => r.end?.k === 'tap');
  assert.equal(tapRun.end.guess, true);
  const probs = runChecks(j, model(j), { standards: STD });
  assert.ok(probs.some((p) => /guessed/.test(p.text) && p.sev === 'warn'));
  // the person settles it: the guess is gone, so is the warning
  const w = which(tapRun);
  assert.equal(setTapFace(j, { run: tapRun.id, kind: 'collar', which: w }, 'top').ok, true);
  assert.ok(!runChecks(j, model(j), { standards: STD }).some((p) => /guessed/.test(p.text)));
});
function which(r) { return r.end?.k === 'tap' ? 'end' : 'start'; }
