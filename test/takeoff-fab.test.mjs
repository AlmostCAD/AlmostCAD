// Tests for src/takeoff/fab.js (round 7): TAKEOFF's fabrication choices - a duct line's or one fitting's connectors,
// seam, slip / drive side, turning vanes, material and gauge - set, kept through a file and through the fitting net's
// edits, and sent with the AlmostCAM items (nothing set: AlmostCAM's own standards, as before). Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';
import { openNet } from '../src/takeoff/fittingModel.js';
import { resize, move, addTeeJunction, setFittingType, setEnd } from '../src/takeoff/edit.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { FAB_FIELDS, fabOf, fabFor, lineFab, pieceFab, setFab, fabItem, fabTargets, fabChoices } from '../src/takeoff/fab.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
// an L-shaped main (an elbow at (20, 0) ft) with a cap at each end, a branch tapped on it, a damper in the branch
const D = (extra = {}) => ({
  job: 'Fab', z: { ceil: 8, joist: 11.667 },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 15]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' }, ...(extra.M || {}) },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' }, acc: [{ xy: [10, -4], type: 'damper_sleeve_rect' }] },
  ],
});
const make = (extra) => solveHeights(normalizeJob(D(extra), { standards: STD }), { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);
const elbow = { run: 'M', kind: 'elbow', vtx: 1 };

test('the choices are DESIGN\'s DUCT dialog\'s, in its order, from the shop\'s own lists', () => {
  assert.deepEqual(FAB_FIELDS.map((f) => f.label), ['Side A', 'Side B', 'Branch', 'Side A Flange Depth', 'Side B Flange Depth', 'Seam', 'Drive On',
    'Construction', 'Pieces', 'Turning Vanes (bought)', 'Material', 'Gauge']);
  assert.ok(fabChoices('endA').some((c) => c.key === 'tdc' && c.label === 'TDC'));
  assert.ok(fabChoices('seam').some((c) => c.key === 'pittsburgh'));
  assert.ok(fabChoices('gauge').some((c) => c.key === '24'));
  // vanes only on an elbow; the drive side only on rectangular duct
  const job = make();
  assert.ok(fabTargets(job, elbow).some((f) => f.key === 'vanes'));
  assert.ok(!fabTargets(job, { run: 'M', kind: 'line' }).some((f) => f.key === 'vanes'));
});

test('a line\'s choices go on its pieces; a fitting\'s own win over them; taken off, the line\'s come back', () => {
  const job = make();
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'endA', 'tdc').ok, true);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'seam', 'pittsburgh').ok, true);
  assert.equal(setFab(job, [elbow], 'endA', 's_and_drive').ok, true);
  assert.equal(setFab(job, [elbow], 'vanes', 5).ok, true);
  assert.deepEqual(lineFab(job, 'M'), { endA: 'tdc', seam: 'pittsburgh' });
  assert.deepEqual(pieceFab(job, elbow), { endA: 's_and_drive', vanes: 5 });
  assert.deepEqual(fabFor(job, elbow), { endA: 's_and_drive', seam: 'pittsburgh', vanes: 5 });
  // a straight keeps none of its own: setting on it sets its line's
  assert.equal(setFab(job, [{ run: 'M', kind: 'straight', seg: 0 }], 'material', 'stainless').ok, true);
  assert.equal(lineFab(job, 'M').material, 'stainless');
  // taken off the elbow: its line's
  assert.equal(setFab(job, [elbow], 'endA', null).ok, true);
  assert.equal(fabFor(job, elbow).endA, 'tdc');
});

test('only the shop\'s choices are taken: a gauge is one of its material\'s', () => {
  const job = make();
  assert.equal(setFab(job, [elbow], 'endA', 'velcro').ok, false);
  assert.equal(setFab(job, [elbow], 'colour', 'red').ok, false);
  assert.equal(setFab(job, [elbow], 'vanes', -2).ok, false);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'gauge', '22').ok, true);
  // a material that has no 22 gauge takes the gauge back to the standard
  const alu = fabChoices('gauge', { material: 'aluminum' }).map((c) => c.key);
  assert.ok(alu.length);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'material', 'aluminum').ok, true);
  assert.equal(lineFab(job, 'M').gauge === '22', alu.includes('22'));
  assert.equal(fabOf({ endA: 'nope', seam: 'grooved', gauge: '999' }).seam, 'grooved');
  assert.equal(fabOf({ endA: 'nope', gauge: '999' }), undefined);
});

test('the choices are kept in the takeoff file and through the fitting net\'s edits', () => {
  const job = make();
  setFab(job, [{ run: 'M', kind: 'line' }], 'endA', 'tdc');
  setFab(job, [elbow], 'vanes', 4);
  setFab(job, [{ run: 'M', kind: 'cap', which: 'end' }], 'material', 'black_iron');
  setFab(job, [{ run: 'B', kind: 'accessory', acc: 0 }], 'seam', 'button_punch');
  setFab(job, [{ run: 'B', kind: 'collar', which: 'start' }], 'endB', 'raw');
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(job))), { standards: STD });
  assert.deepEqual(lineFab(back, 'M'), { endA: 'tdc' });
  assert.deepEqual(pieceFab(back, elbow), { vanes: 4 });
  assert.deepEqual(pieceFab(back, { run: 'M', kind: 'cap', which: 'end' }), { material: 'black_iron' });
  assert.deepEqual(pieceFab(back, { run: 'B', kind: 'accessory', acc: 0 }), { seam: 'button_punch' });
  assert.deepEqual(pieceFab(back, { run: 'B', kind: 'collar', which: 'start' }), { endB: 'raw' });
  // edits that go through the net (a resize, a move of the branch) keep them
  openNet(back);
  assert.equal(resize(back, { run: 'M', kind: 'straight', seg: 1 }, { shape: 'rect', w: 16, d: 12 }).ok, true);
  assert.equal(move(back, [{ run: 'B', kind: 'collar', which: 'start' }], [12, 0, 0]).ok, true);
  assert.deepEqual(lineFab(back, 'M'), { endA: 'tdc' });
  assert.equal(fabFor(back, elbow).vanes, 4);
  assert.deepEqual(pieceFab(back, { run: 'B', kind: 'accessory', acc: 0 }), { seam: 'button_punch' });
  assert.deepEqual(pieceFab(back, { run: 'B', kind: 'collar', which: 'start' }), { endB: 'raw' });
});

test('AlmostCAM gets the choices with each piece; nothing set is its own standard, as before', () => {
  const job = make();
  const plain = jductcamFromJob(job, { standards: STD }).items;
  assert.ok(plain.every((it) => it.end_a === undefined && it.seam === undefined && it.gauge === undefined));
  setFab(job, [{ run: 'M', kind: 'line' }], 'endA', 'tdc');
  setFab(job, [{ run: 'M', kind: 'line' }], 'material', 'stainless');
  setFab(job, [{ run: 'M', kind: 'line' }], 'driveOn', 'width');
  setFab(job, [elbow], 'endA', 'ductmate');
  setFab(job, [elbow], 'vanes', 6);
  const items = jductcamFromJob(job, { standards: STD }).items;
  const mainStraights = items.filter((it) => it.piece === 'M' && it.type === 'straight_rect');
  assert.ok(mainStraights.length);
  for (const it of mainStraights) {
    assert.equal(it.end_a, 'tdc');
    assert.equal(it.material, 'stainless');
    assert.equal(it.gauge_table, 'STAINLESS');
    assert.equal(it.drive_on, 'width');
  }
  const el = items.find((it) => it.piece === 'M' && /elbow/.test(it.type));
  assert.equal(el.end_a, 'ductmate');
  assert.equal(el.material, 'stainless');
  assert.match(el.special, /Turning vanes: 6/);
  // the branch, its line set nothing: AlmostCAM's standards
  assert.ok(items.filter((it) => it.piece === 'B').every((it) => it.end_a === undefined && it.material === undefined));
  // round work carries no slip / drive side
  assert.deepEqual(fabItem({ driveOn: 'width', seam: 'grooved' }, { shape: 'round' }), { seam: 'grooved' });
});

test('a tee\'s choices go on every duct at it: whichever the tee is made with has them', () => {
  const job = make();
  const t = addTeeJunction(job, { run: 'M', kind: 'straight', seg: 0 }, [120, 0], { side: -1, type: 'tee_rect' });
  assert.equal(t.ok, true);
  // set on the branch's end at the tee; the tee is made with the main
  assert.equal(setFab(job, [{ run: t.made[0], kind: 'tee', which: 'start' }], 'seam', 'pittsburgh').ok, true);
  const tee = buildModel(job, { standards: STD }).pieces.find((p) => p.kind === 'tee');
  assert.ok(tee);
  assert.equal(fabFor(job, { run: tee.run, kind: 'tee', which: tee.which }).seam, 'pittsburgh');
  const it = jductcamFromJob(job, { standards: STD }).items.find((x) => x.type === 'tee_rect');
  assert.equal(it.seam, 'pittsburgh');
});

test('the Square Throat Elbow: a radius elbow with no throat radius - drawn tight, sent with none', () => {
  const sent = (job) => jductcamFromJob(job, { standards: STD }).items.find((x) => x.piece === 'M' && x.type === 'radius_elbow');
  const drawn = (job) => buildModel(job, { standards: STD }).pieces.find((p) => p.kind === 'elbow' && p.vtx === 1);
  const plain = make();
  assert.ok(sent(plain).fit_params.throat > 0);
  for (const throat of [0, 3]) {
    const job = make();
    assert.equal(setFittingType(job, elbow, 'radius_elbow', { params: { 'fit.throat': throat }, base: 'radius' }).ok, true);
    assert.equal(sent(job).fit_params.throat, throat);
    // the model draws the throat set (half an inch at the least: its heel still round)
    assert.equal(drawn(job).R, 20 / 2 + Math.max(0.5, throat));
  }
});

test('a riser\'s choices are its turn up\'s', () => {
  const job = make();
  assert.equal(setEnd(job, { run: 'M', which: 'end' }, 'riser').ok, true);
  assert.equal(setFab(job, [{ run: 'M', kind: 'riser', which: 'end' }], 'seam', 'pittsburgh').ok, true);
  const els = jductcamFromJob(job, { standards: STD }).items.filter((x) => x.piece === 'M' && /elbow/.test(x.type));
  assert.equal(els.length, 2);
  assert.deepEqual(els.map((x) => x.seam || null).sort(), [null, 'pittsburgh']);
});

test('a tee\'s branch, a flange\'s depth, how straight duct and a transition are made: asked where they apply, sent', () => {
  const job = make({ M: { pts: [[0, 0], [20, 0], [20, 15]], sizes: [[20, 12], [14, 12]] } });
  const keys = (ref) => fabTargets(job, ref).map((f) => f.key);
  // the branch only on a tee; construction on a line and its straights; pieces on a line and its transitions
  assert.ok(!keys({ run: 'M', kind: 'line' }).includes('endC'));
  assert.ok(keys({ run: 'M', kind: 'line' }).includes('construction') && keys({ run: 'M', kind: 'line' }).includes('pieces'));
  assert.ok(keys({ run: 'M', kind: 'straight', seg: 0 }).includes('construction'));
  assert.ok(!keys(elbow).includes('construction') && !keys(elbow).includes('pieces'));
  // a flange's depth only while that side is flanged
  assert.ok(!keys({ run: 'M', kind: 'line' }).includes('flangeA'));
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'endA', 'flange_out').ok, true);
  assert.ok(keys({ run: 'M', kind: 'line' }).includes('flangeA') && !keys({ run: 'M', kind: 'line' }).includes('flangeB'));
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'flangeA', 1.5).ok, true);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'flangeA', 40).ok, false);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'construction', 'pinwheel').ok, true);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'pieces', 'panels_cheeks').ok, true);
  assert.equal(setFab(job, [{ run: 'M', kind: 'line' }], 'construction', 'origami').ok, false);
  const items = jductcamFromJob(job, { standards: STD }).items.filter((x) => x.piece === 'M');
  const st = items.find((x) => x.type === 'straight_rect'), el = items.find((x) => /elbow/.test(x.type));
  assert.equal(st.end_a, 'flange_out');
  assert.equal(st.end_a_flange, 1.5);
  assert.equal(st.construction, 'pinwheel');
  assert.equal(el.construction, undefined);
  // a tee's branch connector: its fit_params' branch_end
  const t = addTeeJunction(job, { run: 'M', kind: 'straight', seg: 0 }, [120, 0], { side: -1, type: 'tee_rect' });
  assert.ok(keys({ run: t.made[0], kind: 'tee', which: 'start' }).includes('endC'));
  assert.equal(setFab(job, [{ run: t.made[0], kind: 'tee', which: 'start' }], 'endC', 'tdc').ok, true);
  const tee = jductcamFromJob(job, { standards: STD }).items.find((x) => x.type === 'tee_rect');
  assert.equal(tee.fit_params.branch_end, 'tdc');
  assert.ok(!('_fp' in tee));
  assert.ok(tee.fit_params.branch_width > 0, 'its own fit_params kept');
  // the choices in the file and back
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(job))), { standards: STD });
  assert.deepEqual(lineFab(back, 'M'), { endA: 'flange_out', flangeA: 1.5, construction: 'pinwheel', pieces: 'panels_cheeks' });
});
