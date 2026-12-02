// Tests for TAKEOFF's tees as fittings you can pick and swap (0.27.0, src/takeoff/edit.js): a tap made a tee and a tee
// made a tap (Replace), a tee taken out, what a tee refuses (move, resize, rotate), the tee piece in the model,
// the takeoff list's Tee / Cross, and two ends joined at a corner. Made-up jobs (feet in, inches in the job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { takeoffCsv, orderKeys, itemSig } from '../src/takeoff/engine.js';
import { openNet } from '../src/takeoff/fittingModel.js';
import { tapToTee, teeToTap, removeTee, deletePieces, move, resize, rotate, connect } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const make = (runs) => {
  const job = solveHeights(normalizeJob({ job: 'Tee swap', z: { ceil: 8, joist: 11.667 }, runs }, { standards: STD }), { standards: STD }).job;
  openNet(job);
  return job;
};
const run = (j, id) => j.runs.find((r) => r.id === id);
const shape = (j) => JSON.stringify(j.runs.map((r) => [r.id, r.pts, r.start, r.end]));
// a main M (cap to cap, 20x12) with a branch B tapped on it at 10 ft
const tapped = () => make([
  { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
]);
// the same as a tee: A comes in, B carries on, C branches off
const teed = () => make([
  { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'tee' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [20, 0]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
  { id: 'C', sys: 'SA', pts: [[10, 0], [10, 8]], sizes: [[8, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
]);

test('a tap made a tee cuts the main there: the part after it is a line of its own', () => {
  const job = tapped();
  const res = tapToTee(job, { run: 'B', which: 'start' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.made, ['Mb']);
  assert.deepEqual(res.gone, []);
  assert.deepEqual(run(job, 'M').pts, [[0, 0], [120, 0]]);
  assert.deepEqual(run(job, 'Mb').pts, [[120, 0], [360, 0]]);
  assert.deepEqual(run(job, 'M').end, { k: 'tee', with: ['Mb', 'B'] });
  assert.deepEqual(run(job, 'B').start, { k: 'tee', with: ['M', 'Mb'] });
  assert.deepEqual(run(job, 'Mb').start, { k: 'tee', with: ['M', 'B'] });
  assert.equal(run(job, 'Mb').sys, 'SA');
  assert.equal(run(job, 'Mb').end.k, 'cap');
});

test('a tee made a tap puts the ducts that run straight through it back into one line', () => {
  const job = teed();
  const res = teeToTap(job, { run: 'C', which: 'start' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.gone, ['B']);
  assert.deepEqual(run(job, 'A').pts, [[0, 0], [240, 0]]);
  assert.deepEqual(run(job, 'C').start, { k: 'tap', on: 'A' });
  assert.equal(job.runs.length, 2);
});

test('a tap made a tee and back again is the takeoff it was', () => {
  const job = tapped();
  const was = shape(job);
  assert.equal(tapToTee(job, { run: 'B', which: 'start' }).ok, true);
  assert.notEqual(shape(job), was);
  assert.equal(teeToTap(job, { run: 'B', which: 'start' }).ok, true);
  assert.equal(shape(job), was);
});

test('replace says what to pick when it is not on a tap or a tee', () => {
  const job = tapped();
  const asTee = tapToTee(structuredClone(job), { run: 'M', which: 'start' });
  assert.equal(asTee.ok, false);
  assert.match(asTee.why, /^Pick a tap/);
  const asTap = teeToTap(structuredClone(job), { run: 'B', which: 'start' });
  assert.equal(asTap.ok, false);
  assert.equal(asTap.why, 'Pick a tee');
  const missing = tapToTee(structuredClone(job), { run: 'Z', which: 'start' });
  assert.equal(missing.ok, false);
});

test('a tee none of whose ducts run straight on through it cannot be a tap', () => {
  const job = make([
    { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'tee' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, 8]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
    { id: 'C', sys: 'SA', pts: [[10, 0], [18, 6]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
  ]);
  const was = shape(job);
  const res = teeToTap(job, { run: 'A', which: 'end' });
  assert.equal(res.ok, false);
  assert.match(res.why, /None of its ducts carry straight on through it/);
  assert.equal(shape(job), was, 'a refused edit leaves the takeoff alone');
});

test('a tee taken out closes the main up and leaves the branch with an open end', () => {
  const job = teed();
  const res = deletePieces(job, [{ run: 'C', kind: 'tee', which: 'start' }]);
  assert.equal(res.ok, true);
  assert.deepEqual(run(job, 'A').pts.at(0), [0, 0]);
  assert.deepEqual(run(job, 'A').pts.at(-1), [240, 0]);
  assert.equal(run(job, 'C').start.k, 'open');
  assert.equal(removeTee(teed(), { run: 'A', which: 'start' }).ok, false, 'not a tee end: nothing to remove');
  // one tee at a time, on its own
  const two = deletePieces(teed(), [{ run: 'C', kind: 'tee', which: 'start' }, { run: 'A', kind: 'tee', which: 'end' }]);
  assert.equal(two.ok, false);
});

test('a tee stays where its ducts meet: it cannot be moved, resized or turned', () => {
  const job = teed();
  const ref = { run: 'C', kind: 'tee', which: 'start' };
  const was = shape(job);
  const m = move(job, [ref], [12, 0, 0]);
  assert.equal(m.ok, false);
  assert.match(m.why, /A tee stays where its ducts meet/);
  const s = resize(job, ref, { shape: 'round', w: 8, d: 8 });
  assert.equal(s.ok, false);
  assert.match(s.why, /A tee takes the sizes of the ducts on it/);
  assert.equal(rotate(job, [ref], 90, [0, 0]).ok, false);
  assert.equal(shape(job), was);
});

test('the model has one tee piece at the end of the biggest duct, shaped for the biggest of the others', () => {
  const job = teed();
  const model = buildModel(job, { standards: STD });
  const tees = model.pieces.filter((p) => p.kind === 'tee');
  assert.equal(tees.length, 1);
  assert.equal(tees[0].ports, 3);
  assert.equal(tees[0].run, 'A');
  assert.equal(tees[0].label, 'A tee');
  assert.deepEqual(tees[0].size, { shape: 'rect', w: 12, d: 8 });
  // a tap has a collar, not a tee piece
  assert.equal(buildModel(tapped(), { standards: STD }).pieces.filter((p) => p.kind === 'tee').length, 0);
});

test('the takeoff list counts a tee, and a cross for four ducts', () => {
  const rows = (job) => String(takeoffCsv(job, buildModel(job, { standards: STD }), new Set(orderKeys(job)))).split('\n').filter((l) => /Fittings,(Tee|Cross),/.test(l));
  assert.deepEqual(rows(teed()), ['Fittings,Tee,12×8,1,ea\r']);
  const cross = make([
    { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'tee' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [20, 0]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
    { id: 'C', sys: 'SA', pts: [[10, 0], [10, 8]], sizes: [[8, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
    { id: 'D', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[8, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
  ]);
  assert.deepEqual(rows(cross), ['Fittings,Cross,12×8,1,ea\r']);
});

test('a run\'s signature changes with the ducts on its tee, so an edit rebuilds it', () => {
  const job = teed();
  const was = itemSig(job, 'run:A');
  const bigger = structuredClone(job);
  run(bigger, 'C').segs[0].size = { shape: 'rect', w: 10, d: 8 };
  assert.notEqual(itemSig(bigger, 'run:A'), was);
  assert.equal(itemSig(job, 'run:A'), was);
});

test('a tee that names its ducts does not take flow from the ones it does not name', () => {
  const job = teed();
  const model = buildModel(job, { standards: STD });
  const found = runChecks(job, model, { standards: STD, complete: true });
  assert.equal(found.filter((p) => p.kind === 'connection' && p.sev === 'error').length, 0);
});

test('two ends joined meet at a corner with one elbow, and become one line', () => {
  const corner = make([
    { id: 'P', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'Q', sys: 'SA', pts: [[14, 6], [14, 16]], sizes: [[12, 8]], start: { k: 'open' }, end: { k: 'cap' } },
  ]);
  const res = connect(corner, { run: 'P', which: 'end' }, { run: 'Q', which: 'start' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.gone, ['Q']);
  // the two lines would cross at (14, 0): one bend there, no slanted duct
  assert.deepEqual(run(corner, 'P').pts, [[0, 0], [168, 0], [168, 192]]);
  assert.equal(run(corner, 'P').end.k, 'cap');
});

test('two ends in line join into one straight line', () => {
  const job = make([
    { id: 'P', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'Q', sys: 'SA', pts: [[10, 0], [20, 0]], sizes: [[12, 8]], start: { k: 'open' }, end: { k: 'cap' } },
  ]);
  assert.equal(connect(job, { run: 'P', which: 'end' }, { run: 'Q', which: 'start' }).ok, true);
  assert.equal(job.runs.length, 1);
  assert.deepEqual(run(job, 'P').pts, [[0, 0], [120, 0], [240, 0]]);
});

test('two ends that face away from each other are not joined, and the reason is given', () => {
  const job = make([
    { id: 'P', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'Q', sys: 'SA', pts: [[10, 4], [30, 4]], sizes: [[12, 8]], start: { k: 'open' }, end: { k: 'cap' } },
  ]);
  const was = shape(job);
  const res = connect(job, { run: 'P', which: 'end' }, { run: 'Q', which: 'start' });
  assert.equal(res.ok, false);
  assert.match(res.why, /face away from each other/);
  assert.equal(shape(job), was);
});

// round 7 (a bullhead at a riser, read as a branch tapping the main's elbow): Make It a Tee makes the elbow the tee
test('a tap on an elbow\'s heel made a tee: the elbow is the tee, the longer leg keeps the main\'s name', () => {
  const job = make([
    { id: 'M', sys: 'RA', pts: [[4, 0], [0, 0], [0, 20]], sizes: [[24, 18], [24, 18]], start: { k: 'riser' }, end: { k: 'cap' } },
    { id: 'B', sys: 'RA', pts: [[0, -15], [0, -1]], sizes: [[24, 18]], start: { k: 'cap' }, end: { k: 'tap', on: 'M' } },
  ]);
  const res = tapToTee(job, { run: 'B', which: 'end' });
  assert.equal(res.ok, true, res.why);
  // the north leg (20 ft) keeps M, the riser's stub (4 ft) is a line of its own; B ends on the tee at the corner
  assert.deepEqual(run(job, 'M').pts.map((p) => p.map(Math.round)), [[0, 0], [0, 240]]);
  const stub = job.runs.find((r) => r.id !== 'M' && r.id !== 'B');
  assert.ok(stub, 'the riser\'s stub is a line');
  assert.equal(stub.sys, 'RA');
  assert.ok([stub.start.k, stub.end.k].includes('riser'));
  assert.deepEqual(run(job, 'B').pts.map((p) => p.map(Math.round)), [[0, -180], [0, 0]]);
  assert.equal(run(job, 'B').end.k, 'tee');
  assert.deepEqual([...run(job, 'B').end.with].sort(), ['M', stub.id].sort());
  // nothing is left tapping into a fitting
  const model = buildModel(job, { standards: STD });
  const probs = runChecks(job, model, { standards: STD, complete: true }).filter((p) => p.sev === 'error');
  assert.deepEqual(probs.map((p) => p.text), []);
});

test('a tap on a transition says to slide one of them first', () => {
  const job = make([
    { id: 'M', sys: 'SA', pts: [[0, 0], [10, 0], [20, 0]], sizes: [[24, 12], [16, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'B', sys: 'SA', pts: [[10, -8], [10, -0.5]], sizes: [[8, 8]], start: { k: 'cap' }, end: { k: 'tap', on: 'M' } },
  ]);
  const res = tapToTee(job, { run: 'B', which: 'end' });
  assert.equal(res.ok, false);
  assert.match(res.why, /transition: slide the tap or the transition along the duct first/);
});
