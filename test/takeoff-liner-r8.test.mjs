// Round 8 (the liner's thickness is what is in the scope or what it is specced for by default, and a choice
// "clear inside" grows the duct for it): a lined duct's liner - its line's own, else the job's spec (the drawings'
// notes, TAKEOFF's Duct Liner), else the shop's standard - and, with the drawings' sizes clear inside, its sheet metal
// bigger by the liner on every side: in the 3D, the takeoff list and what AlmostCAM gets. Made-up jobs and notes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, jobLiner, segMetal, withMetal, linerText } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { setWall, setLiner, setSpec, setElevation } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';
import { ductSpec } from '../src/jdtakeoff/engine/spec.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
// a 24x12 supply line, lined, 20 ft; a 16x10 return beside it, single wall
const J = (extra = {}) => normalizeJob({
  job: 'Liner', z: { ceil: 10, joist: 15 },
  runs: [
    { id: 'S', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[24, 12]], walls: ['lined'], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'R', sys: 'RA', pts: [[0, 10], [20, 10]], sizes: [[16, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
  ...extra,
}, { standards: STD });
const solved = (j) => solveHeights(j, { standards: STD }).job;

test('the liner: the line\'s own, else the job\'s spec, else the shop\'s standard, else 1" - clear inside unless told otherwise', () => {
  assert.deepEqual(jobLiner({}, {}), { t: 1, clear: true, tFrom: 'shop', clearFrom: 'shop' });
  assert.equal(jobLiner({}, { liner: { thicknessIn: 1.5, clearInside: false } }).t, 1.5);
  assert.equal(jobLiner({}, { liner: { thicknessIn: 1.5, clearInside: false } }).clear, false);
  assert.deepEqual(jobLiner({ spec: { linerIn: 2, clearInside: true } }, { liner: { thicknessIn: 1.5, clearInside: false } }), { t: 2, clear: true, tFrom: 'job', clearFrom: 'job' });
  const j = J();
  assert.deepEqual(segMetal(j, run(j, 'S'), 0, STD).size, { shape: 'rect', w: 26, d: 14 }, '24x12 with a 1" liner: 26x14 of sheet metal');
  assert.deepEqual(segMetal(j, run(j, 'R'), 0, STD).size, { shape: 'rect', w: 16, d: 10 }, 'single wall: as drawn');
  run(j, 'S').segs[0].liner = 1.5;
  assert.deepEqual(segMetal(j, run(j, 'S'), 0, STD).size, { shape: 'rect', w: 27, d: 15 }, 'its own 1 1/2" liner');
  j.spec = { clearInside: false };
  assert.deepEqual(segMetal(j, run(j, 'S'), 0, STD).size, { shape: 'rect', w: 24, d: 12 }, 'sizes on the drawings are sheet metal: nothing grows');
  const plain = J({ runs: [{ id: 'R', sys: 'RA', pts: [[0, 10], [20, 10]], sizes: [[16, 10]], start: { k: 'cap' }, end: { k: 'cap' } }] });
  assert.equal(withMetal(plain, STD), plain, 'nothing lined: the job itself');
  assert.deepEqual([0.5, 1, 1.5, 2, 0.75].map(linerText), ['1/2"', '1"', '1 1/2"', '2"', '3/4"']);
});

test('the 3D, the list and AlmostCAM get the sheet metal; the job keeps the clear size', () => {
  const j = solved(J());
  const m = buildModel(j, { standards: STD });
  const s = m.pieces.filter((p) => p.run === 'S' && p.kind === 'straight');
  assert.ok(s.length && s.every((p) => p.size.w === 26 && p.size.d === 14), 'the lined straights built at 26x14');
  assert.equal(run(j, 'S').segs[0].size.w, 24, 'the job itself is not changed');
  const rows = materialList(j, m, { standards: STD });
  const lined = rows.find((r) => r.group === 'Duct' && /lined/.test(r.item));
  assert.ok(lined, 'a row for the lined duct');
  assert.match(lined.item, /lined 1", 24×12 clear inside/);
  assert.equal(lined.size, '26×14');
  const out = jductcamFromJob(j, { standards: STD });
  const items = out.items.filter((i) => i.piece === 'S');
  assert.ok(items.length && items.every((i) => i.liner === '1" liner'), 'AlmostCAM told the liner');
  assert.ok(items.filter((i) => i.width != null).every((i) => i.width === 26 && i.depth === 14), 'and the sheet metal size');
});

test('PROPERTIES\' edits: a line\'s own liner, the job\'s spec - written out and read back', () => {
  const j = J();
  assert.equal(setLiner(j, [{ run: 'R' }], 1.5).ok, false, 'a single wall line has no liner to set');
  assert.ok(setLiner(j, [{ run: 'S' }], 1.5).ok);
  assert.equal(run(j, 'S').segs[0].liner, 1.5);
  assert.equal(setLiner(j, [{ run: 'S' }], 9).ok, false, 'no 9" liner');
  assert.ok(setSpec(j, { linerIn: 2, clearInside: false }).ok);
  assert.deepEqual(j.spec, { linerIn: 2, clearInside: false });
  const d = jobToDesign(j);
  assert.deepEqual(d.spec, { clear_inside: false, liner_in: 2 });
  assert.deepEqual(d.runs.find((r) => r.id === 'S').liners, [1.5]);
  const k = normalizeJob(d, { standards: STD });
  assert.deepEqual(k.spec, { clearInside: false, linerIn: 2 });
  assert.equal(run(k, 'S').segs[0].liner, 1.5);
  // single wall again: its liner goes with its lining
  assert.ok(setWall(j, [{ run: 'S' }], null).ok);
  assert.equal(run(j, 'S').segs[0].liner, undefined);
  assert.ok(setSpec(j, { linerIn: null, clearInside: null }).ok);
  assert.equal(j.spec, undefined, 'back to the shop\'s standards');
});

test('AlmostTakeoff reads the duct spec off the notes: sizes clear inside or sheet metal, a liner\'s thickness', () => {
  assert.equal(ductSpec('4.2 DUCT DIMENSIONS SHOWN ARE THE INSIDE CLEAR DIMENSIONS. 4.3 SEAL ALL JOINTS.').clearInside, true);
  assert.equal(ductSpec('ALL DUCT SIZES INDICATED ARE OUTSIDE DIMENSIONS.').clearInside, false);
  const s = ductSpec('LINE SUPPLY DUCTWORK WITH 1-1/2" THICK ACOUSTICAL LINER WITHIN 10 FT OF FANS; DUCT SIZES SHOWN ARE NET INSIDE DIMENSIONS.');
  assert.equal(s.linerIn, 1.5);
  assert.equal(s.clearInside, true);
  assert.equal(s.said.length, 2);
  assert.equal(ductSpec('RETURN DUCT SHALL BE LINED WITH 1 INCH THICK LINING.').linerIn, 1);
  assert.equal(ductSpec('PROVIDE 3/4" HWS AND HWR PIPING TO EACH COIL.'), null, 'a pipe size is no liner');
  assert.equal(ductSpec('S/L SOUND LINING'), null, 'an abbreviation in a legend says nothing');
});

test('heights at the sheet metal: the solver hangs the metal, Bottom typed is the metal\'s - the job keeps its clear size', () => {
  // a 30x20 return across the 24x12 supply: the supply drops under it
  const X = (walls) => normalizeJob({ job: 'L', z: { ceil: 10, joist: 15 }, runs: [
    { id: 'S', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[24, 12]], ...(walls ? { walls: ['lined'] } : {}), start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'R', sys: 'RA', pts: [[10, -10], [10, 10]], sizes: [[30, 20]], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD });
  const plain = solveHeights(X(false), { standards: STD, all: true }).job;
  const lined = solveHeights(X(true), { standards: STD, all: true }).job;
  const zs = (j) => run(j, 'S').segs.map((x) => x.z);
  assert.deepEqual(zs(lined), zs(plain).map((z) => z - 1), 'its 26x14 of metal hangs where the 24x12 did, its middle 1" lower');
  assert.ok(run(lined, 'S').segs.every((x) => x.size.w === 24 && x.size.d === 12 && x.wall === 'lined' && !('clear' in x)), 'the job gets its clear size back');
  // its own liner stays when the heights are worked out again (it was dropped)
  const own = X(true);
  run(own, 'S').segs[0].liner = 1.5;
  assert.ok(solveHeights(own, { standards: STD, all: true }).job.runs.find((r) => r.id === 'S').segs.every((x) => x.liner === 1.5));
  // Bottom typed: the metal's bottom (PROPERTIES gives the shop's standards), the clear size's without them
  const j = X(true);
  assert.ok(setElevation(j, [{ run: 'S', kind: 'line' }], 120, { at: 'bottom', std: STD }).ok);
  assert.equal(run(j, 'S').segs[0].z, 127, '10\'-0" to the bottom of 14" of metal: its middle at 10\'-7"');
  const k = X(true);
  assert.ok(setElevation(k, [{ run: 'S', kind: 'line' }], 120, { at: 'bottom' }).ok);
  assert.equal(run(k, 'S').segs[0].z, 126);
});
