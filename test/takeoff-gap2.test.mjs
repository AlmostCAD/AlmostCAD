// JDuctCAM's new (gap2) fittings in AlmostCAD: JDuctCAM's fitting list and the one way sizes become an item; the fittings
// TAKEOFF sends by itself (a round / oval offset as one gored offset fitted to the takeoff's room, rising reducers as
// their offset kinds); MODIFY's Type (a fitting picked for a piece, its own values) and accessories in a straight (a
// damper, an access door, a fire damper), kept through edits and Save / Open; a diffuser's volume damper in its runout.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, parseSize, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { goredOffset, offsetRun } from '../src/takeoff/offsets.js';
import {
  resize, move, splitAt, deletePieces, setFittingType, setFittingValue, addAccessory, attachments, refOf, tidyAuto,
} from '../src/takeoff/edit.js';
import { jductcamFromJob, autoFitting, fittingChoices, pickedFitting, defaultAccessory, accessoryLength } from '../src/takeoff/jductcam.js';
import {
  fittingsList, fittingSpec, itemFromRoles, extraFields, setLiveFittings, resetFittings, fittingsSource, known, ACCESSORY_TYPES, BOUGHT,
} from '../src/duct/jdfittings.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const D = () => normalizeJob({
  job: 'Gap Two', z: { ceil: 8, joist: 11.667 },
  air_types: { A: 'TITUS TMS 24x24, 8" neck' },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 15]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, -12]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    { id: 'R', sys: 'SA', pts: [[0, 10], [16, 10]], sizes: ['12Ø'], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
  terminals: [{ tag: 'D1', type: 'A', xy: [12, -6], cfm: 200, feed: { run: 'B', tap: [10, -5], path: [[11, -5]] } }],
}, { standards: STD });
const job = () => solveHeights(D(), { standards: STD }).job;
const model = (j) => buildModel(j, { standards: STD });
const send = (j) => jductcamFromJob(j, { standards: STD, jobNo: 'G2' });
const run = (j, id) => j.runs.find((r) => r.id === id);

test('gap2: JDuctCAM\'s fitting list (the copy) and sizes -> one item, as its takeoff import makes it', () => {
  resetFittings();
  const all = fittingsList();
  assert.ok(all.length >= 100, `${all.length} fittings`);
  assert.equal(all.filter((f) => f.gap2).length, 65);
  assert.equal(fittingsSource().from, 'copy');
  const go = itemFromRoles('gored_offset', { dia: 10, offset: 12 });
  assert.equal(go.type, 'gored_offset');
  assert.equal(go.fit_params.dia, 10);
  assert.equal(go.fit_params.offset, 12);
  assert.equal(go.fit_params.angle, 45, 'the tile\'s angle when none is given');
  assert.equal(go.fit_params.pieces, 3);
  assert.equal(go.seam, undefined, 'seams and connectors are JDuctCAM\'s standards');
  assert.equal(itemFromRoles('gored_offset', { dia: 10, offset: 12 }, { keepStandards: true }).seam, 'grooved');
  // a pair copied, a value given wins over the tile's
  const yb = itemFromRoles('rect_y_branch', { w: 24, d: 12, w2: 10 }, { params: { 'fit.leg_length': 20 } });
  assert.equal(yb.fit_params.width_left, 10);
  assert.equal(yb.fit_params.width_right, 10);
  assert.equal(yb.fit_params.leg_length, 20);
  // a collar list on the tile's faces
  const pb = itemFromRoles('plenum_box', { w: 24, d: 24, l: 12, dia: 10 });
  assert.deepEqual(pb.fit_params.collars, [{ dia: 10, face: 'top', shape: 'round' }]);
  assert.throws(() => itemFromRoles('gored_offset', { offset: 12 }), /Gored offset needs its duct dia/);
  assert.throws(() => itemFromRoles('no_such_fitting', {}), /no fitting/);
  // its own values: what the tile starts with, no seam / connector, no size the takeoff fills
  const ex = extraFields('damper_box_rect').map((f) => f.key);
  assert.deepEqual(ex, ['fit.blades', 'fit.shaft_dia']);
  // a running JDuctCAM's list replaces the copy; a bad answer does not
  assert.equal(setLiveFittings({ fittings: [{ nope: 1 }] }), false);
  assert.equal(setLiveFittings({ version: '9', fittings: [{ type: 'only_one', label: 'Only', fields: [] }] }), true);
  assert.equal(fittingsSource().from, 'live');
  assert.equal(fittingSpec('gored_offset'), null, 'the live list is what JDuctCAM has');
  assert.deepEqual(known(['gored_offset', 'only_one', 'two_elbows', 'fire_damper']), ['only_one', 'two_elbows', 'fire_damper']);
  resetFittings();
  assert.ok(fittingSpec('gored_offset'));
});

test('gap2: a round offset is two gored elbows - its run is what JDuctCAM\'s offset_geometry makes of it', () => {
  const s10 = parseSize('10Ø');
  for (const dz of [3, 7.75, 12, 21]) {
    const g = goredOffset(dz, 45, s10, 1.5);
    const a = (g.angle * Math.PI) / 180;
    near(2 * g.R * (1 - Math.cos(a)) + g.straight * Math.sin(a), dz, 1e-9, 'offset');
    near(2 * g.R * Math.sin(a) + g.straight * Math.cos(a), g.run, 1e-9, 'run');
    assert.ok(g.R >= 5 - 1e-9, 'never a radius under half the duct');
    assert.ok(g.straight >= 0);
  }
  // a big rise: the standard radius and a straight between; a small one: tighter, then a shallower turn
  const big = goredOffset(21, 45, s10, 1.5);
  near(big.R, 15, 1e-9);
  assert.ok(big.straight > 0);
  const small = goredOffset(1, 45, s10, 1.5);
  near(small.R, 5, 1e-9);
  assert.ok(small.angle < 45);
  // a rectangular offset is the slope alone; a round one is longer by its elbows
  near(offsetRun(12, 45, parseSize('20x12')), 12, 1e-9);
  assert.ok(offsetRun(12, 45, s10, 1.5) > 12 + 5);
});

test('gap2: TAKEOFF sends a round offset as one gored offset, rising reducers as their offset fittings', () => {
  const j = job();
  // R steps down 12" halfway: one offset, the room the geometry made for it
  const k = splitAt(j, { run: 'R', kind: 'straight', seg: 0 }, [96, 120]).vtx;
  move(j, [{ run: 'R', kind: 'straight', seg: k }], [0, 0, -12]);
  const m = model(j);
  const off = m.pieces.find((p) => p.run === 'R' && p.kind === 'transition');
  const g = goredOffset(12, STD.offsetDeg.value, parseSize('12Ø'), STD.elbowRadius.round);
  near(off.length, g.run, 0.01, 'the takeoff made room for the two elbows');
  const out = send(j);
  const go = out.items.filter((it) => it.type === 'gored_offset');
  assert.equal(go.length, 1);
  assert.equal(go[0].fit_params.dia, 12);
  assert.equal(go[0].fit_params.offset, 12);
  near(go[0].fit_params.angle, 45, 1e-9);
  near(go[0].fit_params.straight, g.straight, 1 / 16);
  assert.match(go[0]._note, /two 45° gored elbows/);
  assert.ok(!out.specials.some((s) => /made of two/.test(s._special || '')), 'no hand note for it any more');
  // the fitting AlmostCAD picks by itself, piece by piece
  const p = (a, b, rise, extra = {}) => ({ kind: 'transition', sizeA: parseSize(a), sizeB: parseSize(b), a: [0, 0, 0], b: [30, 0, rise], length: 30, ...extra });
  assert.equal(autoFitting(p('16Ø', '8Ø', 4)).type, 'ecc_cone_reducer', 'flush on one side');
  assert.equal(autoFitting(p('16Ø', '8Ø', 2)), null, 'not flush: a cone (and a note)');
  assert.equal(autoFitting(p('30x12 FO', '24x10 FO', 1)).type, 'oval_reducer_offset');
  assert.equal(autoFitting(p('30x12 FO', '10Ø', 1)).type, 'round_to_oval_offset');
  assert.equal(autoFitting(p('20x12', '12Ø', 2)).type, 'ecc_square_to_round');
  assert.equal(autoFitting(p('20x12', '16x12', 2)), null, 'a rectangular one is transition_rect with offset_y');
  const ov = autoFitting(p('24x10 FO', '24x10 FO', 8), { deg: 45, ratio: 1.5 });
  assert.equal(ov.type, 'oval_offset');
  assert.equal(ov.params['fit.way'], 'easy', 'a flat oval lying flat bends the easy way to go up or down');
});

test('gap2: MODIFY > Type - a picked fitting is sent with its own values; Save / Open keeps it', () => {
  const j = job();
  const m = model(j);
  const el = m.pieces.find((p) => p.run === 'M' && p.kind === 'elbow');
  const ch = fittingChoices(j, el, STD);
  assert.equal(ch.slot, 'elbow');
  assert.equal(ch.current, 'radius_elbow');
  assert.ok(ch.options.some((o) => o.type === 'octagonal_elbow' && o.base === 'radius'));
  const ref = refOf(el, 'run:M');
  assert.ok(setFittingType(j, ref, 'octagonal_elbow', { base: 'radius' }).ok);
  assert.ok(setFittingValue(j, ref, 'fit.heel_radius', 30).ok);
  const cap = model(j).pieces.find((p) => p.run === 'M' && p.kind === 'cap');
  assert.ok(setFittingType(j, refOf(cap, 'run:M'), 'cap_with_hole').ok);
  assert.ok(setFittingValue(j, refOf(cap, 'run:M'), 'fit.hole_dia', 8).ok);
  const out = send(j);
  const oct = out.items.find((it) => it.type === 'octagonal_elbow');
  assert.ok(oct, 'the octagonal elbow is sent');
  assert.equal(oct.width, 20);
  assert.equal(oct.fit_params.angle, 90);
  assert.equal(oct.fit_params.heel_radius, 30);
  assert.ok(!out.items.some((it) => it.type === 'radius_elbow' && it.piece === 'M'));
  const ch2 = out.items.find((it) => it.type === 'cap_with_hole');
  assert.equal(ch2.fit_params.hole_dia, 8);
  // saved and opened again: the same fittings go
  const again = solveHeights(normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD }), { standards: STD }).job;
  assert.deepEqual(pickedFitting(again, model(again).pieces.find((p) => p.run === 'M' && p.kind === 'elbow')), { type: 'octagonal_elbow', params: { 'fit.heel_radius': 30 } });
  assert.ok(send(again).items.some((it) => it.type === 'cap_with_hole' && it.fit_params.hole_dia === 8));
  // a value back to the tile's, a type that is not a fitting
  assert.ok(setFittingValue(j, ref, 'fit.heel_radius', null).ok);
  assert.equal(pickedFitting(j, model(j).pieces.find((p) => p.run === 'M' && p.kind === 'elbow')).params['fit.heel_radius'], undefined);
  assert.equal(setFittingType(j, ref, '').ok, false);
  // the classic radius elbow is just the elbow again
  assert.ok(setFittingType(j, ref, 'radius_elbow').ok);
  assert.equal(run(j, 'M').fit[1].jElbow, undefined);
  assert.equal(run(j, 'M').fit[1].elbow, 'radius');
});

test('gap2: an accessory sits in its straight, stays with it through edits, and is sent', () => {
  const j = job();
  const st = model(j).pieces.find((p) => p.run === 'M' && p.kind === 'straight' && p.seg === 0);
  const L0 = Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1]);
  const type = defaultAccessory(parseSize('20x12'));
  assert.equal(type, 'damper_sleeve_rect');
  const len = accessoryLength(type, STD);
  assert.equal(len, STD.accessoryIn.damper);
  const res = addAccessory(j, { run: 'M', kind: 'straight', seg: 0 }, [60, 3], type, len);
  assert.ok(res.ok);
  assert.equal(res.acc, 0);
  assert.deepEqual(run(j, 'M').acc[0].xy, [60, 0], 'on the duct\'s centreline');
  let m = model(j);
  const ac = m.pieces.find((p) => p.kind === 'accessory');
  assert.equal(ac.type, 'damper_sleeve_rect');
  near(Math.hypot(ac.b[0] - ac.a[0], ac.b[1] - ac.a[1]), len, 1e-9);
  near((ac.a[0] + ac.b[0]) / 2, 60, 1e-9, 'its middle where it was put');
  const sts = m.pieces.filter((p) => p.run === 'M' && p.kind === 'straight' && p.seg === 0);
  assert.equal(sts.length, 2, 'the straight is cut round it');
  near(sts.reduce((a, p) => a + Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), 0) + len, L0, 1e-6);
  assert.deepEqual(refOf(ac, 'run:M'), { run: 'M', kind: 'accessory', acc: 0 });
  // sent as JDuctCAM's damper sleeve, its length the takeoff's
  let out = send(j);
  const dm = out.items.find((it) => it.type === 'damper_sleeve_rect');
  assert.equal(dm.width, 20);
  assert.equal(dm.length, len);
  assert.equal(dm.fit_params.blades, 2);
  // its Type and length changed
  const ref = { run: 'M', kind: 'accessory', acc: 0 };
  const ch = fittingChoices(j, ac, STD);
  assert.deepEqual(ch.options.map((o) => o.type), ACCESSORY_TYPES.rect);
  assert.ok(setFittingType(j, ref, 'straight_access_door').ok);
  assert.ok(setFittingValue(j, ref, 'len', 18).ok);
  assert.equal(setFittingValue(j, ref, 'len', 1).ok, false);
  out = send(j);
  assert.ok(out.items.some((it) => it.type === 'straight_access_door' && it.length === 18));
  // a fire damper is bought: listed, not cut
  assert.ok(setFittingType(j, ref, 'fire_damper').ok);
  out = send(j);
  assert.ok(out.specials.some((s) => /FIRE DAMPER 20×12/.test(s._special)));
  assert.ok(!out.items.some((it) => /damper|door/.test(it.type)));
  // the run split before it: it stays where it is, on the part it is in
  assert.ok(splitAt(j, { run: 'M', kind: 'straight', seg: 0 }, [30, 0]).ok);
  m = model(j);
  const ac2 = m.pieces.find((p) => p.kind === 'accessory');
  near((ac2.a[0] + ac2.b[0]) / 2, 60, 1e-6);
  // slid along its duct
  assert.ok(move(j, [{ run: 'M', kind: 'accessory', acc: 0 }], [24, 7, 0]).ok);
  near(run(j, 'M').acc[0].xy[0], 84, 1e-6);
  near(run(j, 'M').acc[0].xy[1], 0, 1e-6, 'along the duct only');
  // tidy merges the split again: it stays
  tidyAuto(j);
  assert.equal(attachments(j).filter((a) => a.type === 'acc').length, 1);
  // saved and opened again
  const again = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  assert.deepEqual(run(again, 'M').acc, [{ xy: [84, 0], type: 'fire_damper', len: 18 }]);
  // deleted
  assert.ok(deletePieces(j, [ref]).ok);
  assert.equal(run(j, 'M').acc, undefined);
  assert.equal(model(j).pieces.filter((p) => p.kind === 'accessory').length, 0);
});

test('gap2: a diffuser with a volume damper gets a round damper in its runout', () => {
  const j = job();
  j.terminals[0].vd = true;
  const m = model(j);
  const dm = m.pieces.find((p) => p.kind === 'accessory' && p.key === 'terminal:D1');
  assert.ok(dm, 'the damper is in the runout');
  assert.equal(dm.type, 'round_damper');
  assert.ok(dm.auto);
  const out = send(j);
  const it = out.items.find((x) => x.type === 'round_damper');
  assert.equal(it.diameter, 8);
  assert.match(it._note, /volume damper in the runout/);
  // the runout's spin-in on a rectangular main: a collar or a shoe
  const sp = m.pieces.find((p) => p.kind === 'collar' && p.spinIn);
  const ch = fittingChoices(j, sp, STD);
  assert.deepEqual(ch.options.map((o) => o.type), ['round_collar', 'shoe_tap']);
  assert.ok(setFittingType(j, { terminal: 'D1', part: 'runout' }, 'shoe_tap').ok);
  const sh = send(j).items.find((x) => x.type === 'shoe_tap');
  assert.equal(sh.fit_params.dia, 8);
  assert.equal(sh.fit_params.trunk_dia, 0, 'a flat wall');
});

test('gap2: every accessory and fitting choice AlmostCAD offers is one JDuctCAM has (or bought)', () => {
  for (const list of Object.values(ACCESSORY_TYPES)) for (const t of list) assert.ok(fittingSpec(t) || BOUGHT[t], t);
  const j = job();
  for (const p of model(j).pieces) {
    const ch = fittingChoices(j, p, STD);
    if (!ch) continue;
    for (const o of ch.options) assert.ok(fittingSpec(o.type) || o.type === 'two_elbows' || BOUGHT[o.type], `${p.kind}: ${o.type}`);
    assert.ok(ch.options.some((o) => o.type === ch.current) || ch.slot === 'collar', `${p.kind} current ${ch.current}`);
  }
});

test('gap2 (verifier): what JDuctCAM would refuse is not sent as such; accessories go with their duct; only its own values', async () => {
  const { copyLines, setLength } = await import('../src/takeoff/edit.js');
  const { fitToSize } = await import('../src/takeoff/jductcam.js');
  // a small step on a round duct: two elbows, said (JDuctCAM bends its gores round more than half the duct)
  const p = (a, rise) => ({ kind: 'transition', sizeA: parseSize(a), sizeB: parseSize(a), a: [0, 0, 0], b: [20, 0, rise], length: 20 });
  assert.equal(autoFitting(p('14Ø', 3), { deg: 45, ratio: 1.5 }), null);
  assert.equal(autoFitting(p('14Ø', 5), { deg: 45, ratio: 1.5 }).type, 'gored_offset');
  assert.equal(autoFitting(p('24x10 FO', 2), { deg: 45, ratio: 1.5 }), null);
  assert.equal(autoFitting(p('12x12 FO', 9), { deg: 45, ratio: 1.5 }), null, 'an oval as deep as wide is a round');
  // an accessory on a run carried by a length change moves with it; a copied line's go with the copy
  const j = job();
  addAccessory(j, { run: 'M', kind: 'straight', seg: 1 }, [240, 100], 'damper_sleeve_rect', 12);
  const before = run(j, 'M').acc[0].xy.slice();
  assert.ok(setLength(j, { run: 'M', kind: 'straight', seg: 0 }, 300, { current: 240 }).ok);
  near(run(j, 'M').acc[0].xy[0], before[0] + 60, 1e-6, 'carried with the leg after it');
  assert.ok(copyLines(j, ['M'], [0, 120, 0]).ok);
  near(run(j, 'M-copy').acc[0].xy[1], run(j, 'M').acc[0].xy[1] + 120, 1e-6, 'the copy\'s damper is on the copy');
  // only the fitting's own values: never its type, size, count or name
  const ref = { run: 'M', kind: 'accessory', acc: 0 };
  for (const k of ['type', 'qty', 'width', 'piece', 'name']) assert.equal(setFittingValue(j, ref, k, 1).ok, false, k);
  assert.ok(setFittingValue(j, ref, 'fit.blades', 3).ok);
  assert.equal(setFittingType(j, ref, 'damper_box_rect', { params: { qty: 9 } }).ok, false);
  const again = normalizeJob({ ...jobToDesign(j), runs: jobToDesign(j).runs.map((r) => (r.id === 'M' ? { ...r, acc: [{ ...r.acc[0], params: { type: 'tee_rect', 'fit.blades': 3 } }] } : r)) }, { standards: STD });
  assert.deepEqual(run(again, 'M').acc[0].params, { 'fit.blades': 3 }, 'a saved value that is not its own is dropped');
  // its own values fitted to the duct where the tile's would not fit
  assert.ok(fitToSize('damper_sleeve_rect', { w: 48, d: 30, l: 12 })['fit.blades'] >= 3);
  assert.equal(fitToSize('damper_sleeve_rect', { w: 6, d: 4, l: 12 })['fit.blades'], 1);
  assert.equal(fitToSize('cap_with_hole', { w: 14, d: 10 })['fit.hole_dia'], 8);
  assert.equal(fitToSize('cap_with_hole', { w: 14, d: 10 }, { 'fit.hole_dia': 6 })['fit.hole_dia'], 6, 'a value set is kept');
  assert.equal(fitToSize('straight_splitter', { w: 6, d: 4, l: 24 })['fit.split_pos'], 3);
  assert.ok(fitToSize('radius_elbow_adj_back', { w: 20, d: 12, throat: 10 })['fit.heel_radius'] >= 32);
  // four in a straight with room for three: the fourth still shows (short), never dropped
  const k = job();
  for (const x of [30, 60, 90, 120]) addAccessory(k, { run: 'M', kind: 'straight', seg: 0 }, [x, 0], 'damper_sleeve_rect', 60);
  assert.equal(model(k).pieces.filter((q) => q.kind === 'accessory').length, 4);
  // a live list that is not JDuctCAM's shape is not taken
  assert.equal(setLiveFittings({ fittings: [{ type: 'a', label: 'A', fields: [{ role: 'w' }] }] }), false);
  assert.equal(setLiveFittings({ fittings: [{ type: 'a', label: 'A', fields: [], defaults: 'x' }] }), false);
  resetFittings();
});
