// Revit ducts at their real size (0.101.0): the Revit reader (rvt-rs 0.15.0, vendor/rvt) writes every duct as the box
// Revit keeps for it; src/jdtakeoff/engine/rvtduct.js rebuilds it from its connectors (or its length, or its own size) and
// that box, in the shape Revit says, for the takeoff (ifc.js, ifcTakeoff.js: AlmostTakeoff's Building Model window,
// AlmostCAD's Open Takeoff) and for other trades' models (src/takeoff/ifcmesh.js: Load Model).
// What rvt-rs gives is measured two ways: its own public synthetic Revit file (test/fixtures/rvt/mep-2024.rvt: rvt-rs 0.15.0
// decodes none of its elements), and a made-up model (test/fixtures/rvt-model-made-up.mjs) written by rvt-rs's own writer
// (modelToIfcStep), the way it writes a Revit file with ducts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRecordBox, revitShape, rebuildDuct, paramLengths, learnSizeParams, ownSizeOf } from '../src/jdtakeoff/engine/rvtduct.js';
import { ductTags, readParams } from '../src/io/rvtParams.js';
import { readIfc } from '../src/jdtakeoff/engine/ifc.js';
import { takeoffFromIfc, revitCounts, revitLine, revitWords, ownSizeWords } from '../src/jdtakeoff/engine/ifcTakeoff.js';
import { readModelFile, modelTakeoff } from '../src/takeoff/modelOpen.js';
import { ifcMeshes } from '../src/takeoff/ifcmesh.js';
import { rvtDucts as revitDucts } from '../src/takeoff/models.js';
import { model as madeUpIfc } from './fixtures/ifc-made-up.mjs';
import { rvtIfc, rvtModelOf, elbowEnd, dirAt, RVT_DUCTS, RVT_FITTINGS, PARAM_IDS, savedParametersOf } from './fixtures/rvt-model-made-up.mjs';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} vs ${b} (±${tol})`);
const nearPt = (p, q, tol, what = '') => assert.ok(p.length === q.length && p.every((v, k) => Math.abs(v - q[k]) <= tol), `${what}${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
const deg = (d) => (d * Math.PI) / 180;

let lib = null;
const rvt = async () => {
  if (lib) return lib;
  lib = await import('../vendor/rvt/rvt.js');
  await lib.default({ module_or_path: fs.readFileSync(new URL('../vendor/rvt/rvt_bg.wasm', import.meta.url)) });
  return lib;
};

/** The box round a level duct from a to b (feet), w across by d (inches), turned as it runs. */
function boxOf(a, b, w, d) {
  const u = [b[0] - a[0], b[1] - a[1]];
  const L = Math.hypot(...u);
  const c = Math.abs(u[0] / L), s = Math.abs(u[1] / L);
  const ex = (L * c + (w / 12) * s) / 2, ey = (L * s + (w / 12) * c) / 2, ez = d / 24;
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return { min: [m[0] - ex, m[1] - ey, m[2] - ez], max: [m[0] + ex, m[1] + ey, m[2] + ez] };
}
const port = (p, i, id = 7) => ({ p, name: `Port_${id}_${i}` });

test('what the Revit reader says a body is: the record\'s box (BodySource), as round 9 read it', () => {
  assert.equal(isRecordBox({ BodySource: 'partition_element_record_bbox', ProfileResolved: 'F' }), true);
  assert.equal(isRecordBox({ BodySource: 'partition_family_instance_turned_box', ProfileResolved: false }), true);
  assert.equal(isRecordBox({ BodySource: 'partition_element_record_bbox', ProfileResolved: 'T' }), true, 'IFC\'s .T. (read as T) as before');
  assert.equal(isRecordBox({ BodySource: 'partition_element_record_bbox', ProfileResolved: true }), false);
  assert.equal(isRecordBox({ BodySource: 'partition_pipe_axis_cylinder' }), false, 'a pipe rvt-rs draws as its cylinder');
  assert.equal(isRecordBox({}), false, 'an IFC from Revit or another program');
});

test('the shape Revit says: Pset_DuctSegmentTypeCommon.Shape, else the family in the name; else not said', () => {
  assert.equal(revitShape({ Shape: 'ROUND' }), 'round');
  assert.equal(revitShape({ Shape: 'FLATOVAL' }), 'oval');
  assert.equal(revitShape({ Shape: 'RECTANGULAR', FamilyName: 'Round Duct' }), 'rect', 'the type\'s shape first');
  assert.equal(revitShape({ FamilyName: 'Round Duct' }), 'round');
  assert.equal(revitShape({}, 'Oval Duct:Default:2006'), 'oval');
  assert.equal(revitShape({}, 'Rectangular Duct:Mitered Elbows:2001'), 'rect');
  assert.equal(revitShape({}, 'Duct-2008'), null, 'a duct whose type was not read');
});

test('a duct turned in plan: its line between its two connectors, its section the one that makes Revit\'s box round it', () => {
  const a = [10, 5, 9], b = [10 + 12 * Math.cos(deg(30)), 5 + 12 * Math.sin(deg(30)), 9];
  const r = rebuildDuct({ box: boxOf(a, b, 24, 12), ports: [port(b, 1), port(a, 0)], shape: 'rect' });
  assert.equal(r.how, 'ports');
  nearPt(r.a, a, 1e-9, 'from connector 0 ');
  nearPt(r.b, b, 1e-9, 'to connector 1 ');
  near(r.size.w, 24, 1e-6, 'width ');
  near(r.size.d, 12, 1e-6, 'depth ');
  assert.equal(r.size.shape, 'rect');
  // the box alone, read as before, takes its long side for the duct: 43.6" wide (the reader's old way)
  const bx = boxOf(a, b, 24, 12);
  near((bx.max[1] - bx.min[1]) * 12, 92.785, 0.01, 'the box across: ');
  // round, at 45 degrees; a flat oval as wide as a rectangle across the box, its depth the box's height
  const q = [10 + 8 * Math.cos(deg(135)), 5 + 8 * Math.sin(deg(135)), 9];
  const R = 0.5, s = Math.sin(deg(45));
  const rb = { min: [q[0] - R * s, 5 - R * s, 9 - R], max: [10 + R * s, q[1] + R * s, 9 + R] };
  const round = rebuildDuct({ box: rb, ports: [port([10, 5, 9], 0)], shape: 'round' });
  near(round.size.w, 12, 1e-6, 'diameter ');
  assert.equal(round.size.shape, 'round');
  nearPt(round.b, q, 1e-9, 'its far end, as far past the box\'s middle as its one placed connector ');
  const oval = rebuildDuct({ box: boxOf(a, b, 30, 14), ports: [port(a, 0), port(b, 1)], shape: 'oval' });
  assert.deepEqual([oval.size.shape, Math.round(oval.size.w * 1000) / 1000, Math.round(oval.size.d * 1000) / 1000], ['oval', 30, 14]);
});

test('a sloped duct: its section across and square to it, from the box in 3D', () => {
  const a = [0, -20, 9], b = [10, -20, 11];
  const L = Math.hypot(10, 2), u = [10 / L, 0, 2 / L];
  // the corners of a 12x8: across level (y), its depth square to it and to the duct
  const up = [-u[2], 0, u[0]];
  const pts = [];
  for (const e of [a, b]) for (const sw of [-0.5, 0.5]) for (const sd of [-0.5, 0.5]) pts.push([e[0] + up[0] * sd * (8 / 12), e[1] + sw, e[2] + up[2] * sd * (8 / 12)]);
  const box = { min: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) };
  const r = rebuildDuct({ box, ports: [port(a, 0), port(b, 1)], shape: 'rect' });
  near(r.size.w, 12, 1e-6, 'width ');
  near(r.size.d, 8, 1e-6, 'depth ');
});

test('square to the model: its box\'s two sides across, as round 9 read it; a riser\'s both level', () => {
  const r = rebuildDuct({ box: { min: [0, -1, 9.5], max: [20, 1, 10.5] }, ports: [port([0, 0, 10], 0), port([20, 0, 10], 1)], shape: null });
  assert.deepEqual([r.how, r.size], ['ports', { shape: 'rect', w: 24, d: 12 }]);
  const riser = rebuildDuct({ box: { min: [-0.75, -2 / 3, 4.76], max: [0.75, 2 / 3, 9.78] }, ports: [{ p: [0, 0, 4.76] }, { p: [0, 0, 9.78] }] });
  assert.deepEqual([Math.round(riser.size.w * 1000) / 1000, Math.round(riser.size.d * 1000) / 1000], [18, 16]);
  // round, square to the model: the box's sides are its diameter
  assert.deepEqual(rebuildDuct({ box: { min: [7.5, 1.5, 9.5], max: [8.5, 11.5, 10.5] }, ports: [port([8, 1.5, 10], 0)], shape: 'round' }).size, { shape: 'round', w: 12, d: 12 });
});

test('no connector placed: its length gives its line (a stub wider than it is long), else its own size; else nothing', () => {
  const box = { min: [38.75, 0, 10 - 5 / 12], max: [41.25, 1.5, 10 + 5 / 12] };
  const r = rebuildDuct({ box, length: 1.5 });
  assert.equal(r.how, 'length');
  nearPt(r.a, [40, 0, 10], 1e-9, 'along y, ');
  assert.deepEqual([Math.round(r.size.w * 1000) / 1000, Math.round(r.size.d * 1000) / 1000], [30, 10]);
  const s = rebuildDuct({ box, size: { shape: 'rect', w: 30, d: 10 } });
  assert.equal(s.how, 'size');
  nearPt(s.b, [40, 1.5, 10], 1e-9);
  assert.equal(rebuildDuct({ box }), null, 'its box only');
  // a turned duct with nothing placed: its box only
  const a = [30, -20, 10], b = [30 + 8 * Math.cos(deg(30)), -20 + 8 * Math.sin(deg(30)), 10];
  assert.equal(rebuildDuct({ box: boxOf(a, b, 16, 10), shape: 'rect' }), null);
});

test('what is not a duct\'s end is left: a tap\'s connector on its side, a point off its box, a box no section fits', () => {
  const a = [0, 0, 10], b = [12 * Math.cos(deg(30)), 12 * Math.sin(deg(30)), 10];
  const box = boxOf(a, b, 24, 12);
  // connector 2 (a tap on its side) is not one of its ends
  const mid = [(a[0] + b[0]) / 2 + 0.5, (a[1] + b[1]) / 2 - 0.866, 10];
  const r = rebuildDuct({ box, ports: [port(mid, 2), port(a, 0)], shape: 'rect' });
  nearPt(r.b, b, 1e-9, 'from connector 0 and the box\'s middle ');
  // its connectors named with their flow (rvt-rs: InPort_ a sink, OutPort_ a source) are its ends all the same, in order
  const io = rebuildDuct({ box, ports: [{ p: b, name: 'InPort_7_1' }, { p: a, name: 'OutPort_7_0' }, port(mid, 2)], shape: 'rect' });
  nearPt(io.a, a, 1e-9, 'from OutPort_7_0 ');
  nearPt(io.b, b, 1e-9, 'to InPort_7_1 ');
  // a port off the box: not this duct's
  assert.equal(rebuildDuct({ box, ports: [port([50, 50, 10], 0)], shape: 'rect' }), null);
  // a box twice as wide as the duct across one way: no section makes it
  const wide = { min: box.min.slice(), max: [box.max[0] + 3, box.max[1], box.max[2]] };
  assert.equal(rebuildDuct({ box: wide, ports: [port(a, 0), port([b[0] + 3, b[1], 10], 1)], shape: 'rect' }), null);
});

test('rvt-rs 0.15.0 on its own synthetic Revit 2024 file: the class Duct in its schema, no element decoded - no duct', async () => {
  const L = await rvt();
  const bytes = new Uint8Array(fs.readFileSync(new URL('./fixtures/rvt/mep-2024.rvt', import.meta.url)));
  const sum = L.quickSummary(bytes);
  assert.ok(sum.class_name_sample.includes('Duct'), JSON.stringify(sum.class_name_sample));
  const r = L.openRvtBytesWithDiagnosticsMode(bytes, 'geometry');
  assert.equal(r.diagnostics.decoded.production_walker_elements, 0);
  assert.equal(r.model.entities.filter((e) => e.kind === 'BuildingElement').length, 0);
  const ifc = L.modelToIfcStep(r.model);
  assert.ok(!/IFCDUCTSEGMENT/.test(ifc));
  // the app's way: no duct in it, said
  await assert.rejects(readModelFile({ name: 'mep-2024.rvt', bytes }, { rvtToIfc: async (b) => L.modelToIfcStep(L.openRvtBytesWithDiagnosticsMode(b, 'geometry').model) }), /mep-2024\.rvt: no duct in this model/);
});

test('rvt-rs\'s own writer on a model with ducts: boxes, the shape as an enumerated value, ports placed where it knows them', async () => {
  const ifc = rvtIfc(await rvt());
  assert.equal((ifc.match(/=IFCDUCTSEGMENT\(/g) || []).length, 9);
  assert.equal((ifc.match(/IFCPROPERTYENUMERATEDVALUE\('Shape',\$,\(IFCLABEL\('ROUND'\)\),\$\)/g) || []).length, 2);
  assert.equal((ifc.match(/IFCQUANTITYLENGTH\('Length'/g) || []).length, 4, 'the four ducts along a model axis');
  assert.match(ifc, /'partition_element_record_bbox'/);
  // a turned duct's own ends are not read, but the fittings' connectors are, and the writer gives its joined port their
  // point; its open end has none
  const ports = ifc.match(/IFCDISTRIBUTIONPORT\([^;]*/g);
  assert.ok(ports.some((p) => /'Port_2002_0','Flow',\$,#\d+/.test(p)) && ports.some((p) => /'Port_2003_1','Flow',\$,\$/.test(p)), 'placed through the elbow; open, unplaced');
  assert.equal((ifc.match(/IFCRELCONNECTSPORTS\(/g) || []).length, 9);
});

test('the made-up Revit model read: every duct at its real size but the one with no connector placed, said so', async () => {
  const m = readIfc(rvtIfc(await rvt()));
  for (const d of RVT_DUCTS) {
    const e = m.elements.find((x) => x.name === d.name);
    assert.ok(e, d.name);
    assert.equal(e.boxOnly, true);
    if (!d.how) { assert.equal(e.revit.how, null, `${d.name}: its box only`); continue; }
    assert.equal(e.revit.how, d.how, d.name);
    assert.deepEqual([e.size.shape, Math.round(e.size.w * 10) / 10, Math.round(e.size.d * 10) / 10], [d.shape, d.w, d.d], d.name);
    nearPt(e.axis.a, d.a, 0.01, `${d.name} from `);
    nearPt(e.axis.b, d.b, 0.01, `${d.name} to `);
  }
  // before 0.101.0 the same file read: one duct of nine at its size on its line (the main along x; the round branch came
  // out round only by its fittings' names)
  const t = takeoffFromIfc(m, { name: 'Made-up Revit Ducts Level 1' });
  const boxed = t.runs.find((r) => r.sizes[0][0] > 40);
  assert.deepEqual(t.ifc.revit, { ducts: 9, real: 8, box: 1, round: 2, oval: 1, fittings: 6, boxRuns: [boxed.id] }, 'the box-only duct named by its line');
  const main = t.runs.find((r) => r.sizes[0][0] === 24);
  assert.deepEqual(main.sizes, [[24, 12], [24, 12], [16, 10]], 'the main, its turned length and the 16x10 after the transition');
  nearPt(main.pts[1], [20.402, 0], 0.002, 'the corner where the main turns 30 degrees ');
  assert.equal(main.pts.length, 4);
  const branch = t.runs.find((r) => r.start.k === 'tap');
  assert.deepEqual([branch.start.on, branch.sizes], [main.id, [[12], [12]]], 'the round branch off the main\'s side, round all the way');
  assert.ok(t.runs.some((r) => JSON.stringify(r.sizes) === '[[30,14,"o"]]' && r.sys === 'RA'), 'the flat oval return');
  assert.ok(t.runs.some((r) => JSON.stringify(r.sizes) === '[[12,8]]'), 'the sloped 12x8');
  assert.ok(t.runs.some((r) => JSON.stringify(r.sizes) === '[[30,10]]' && r.pts[0][1] === 0 && r.pts[1][1] === 1.5), 'the stub along y');
  assert.deepEqual(t.flags.slice(0, 3), [
    '8 of the 9 ducts came in at their Revit size, worked out from their connectors and the box Revit keeps for each (2 round and 1 flat oval, as Revit says).',
    `1 duct came in from its box only (${boxed.id}): the file places neither of its connectors and gives no length or size for it. A box is right only for a duct square to the building: check its size and which way it runs.`,
    'The file has its fittings as boxes: they only join the duct lines here, and AlmostCAD puts in fittings of its own from the duct.',
  ]);
  assert.equal(revitLine(t.ifc.revit), '8 of 9 ducts at their Revit size, 1 from its box only');
});

test('a short angled offset between two 45-degree elbows: one line through it, each end of the short duct at its own elbow', async () => {
  // the elbows' boxes each take in both ends of the 1'-2" duct between them: which end is which comes from their
  // connectors (rvt-rs places a fitting's connectors), not from their boxes
  const a0 = [0, 0, 10], a1 = [10, 0, 10];
  const e1 = elbowEnd(a1, 0, 45, 1.5);
  const s1 = [e1[0] + 1.2 * dirAt(45)[0], e1[1] + 1.2 * dirAt(45)[1], 10];
  const e2 = elbowEnd(s1, 45, 0, 1.5);
  const b1 = [e2[0] + 10, e2[1], 10];
  const D = (id, a, b) => ({ id, name: `Rectangular Duct:Radius Elbows / Taps:${id}`, shape: 'rect', w: 24, d: 12, a, b });
  const model = rvtModelOf({
    ducts: [D(2101, a0, a1), D(2102, e1, s1), D(2103, e2, b1)],
    fittings: [[3101, 'Rectangular Elbow - Radius:1.5 W:3101', [a1, e1], 24, 12, [[2101, 1], [2102, 0]]], [3102, 'Rectangular Elbow - Radius:1.5 W:3102', [s1, e2], 24, 12, [[2102, 1], [2103, 0]]]],
    placed: [2101, 2103],
  });
  const m = readIfc(rvtIfc(await rvt(), model));
  const el = m.elements.find((e) => e.name.endsWith(':3101'));
  const short = m.elements.find((e) => e.name.endsWith(':2102'));
  assert.ok([0, 1, 2].every((k) => s1[k] >= el.box.min[k] - 1e-6 && s1[k] <= el.box.max[k] + 1e-6) && [0, 1, 2].every((k) => e1[k] >= el.box.min[k] && e1[k] <= el.box.max[k]), 'the first elbow\'s box takes in both ends of the short duct');
  assert.equal(short.revit.how, 'ports');
  const t = takeoffFromIfc(m, { name: 'Offset' });
  assert.equal(t.runs.length, 1, JSON.stringify(t.runs.map((r) => [r.id, r.pts, r.start, r.end])));
  assert.deepEqual(t.runs[0].sizes, [[24, 12], [24, 12], [24, 12]]);
  assert.deepEqual([t.runs[0].start.k, t.runs[0].end.k], ['cap', 'cap']);
});

test('its own size where the Revit reader writes it (NominalDiameterOrWidth, NominalHeight: none in 0.15.0) wins over the box', async () => {
  // a turned duct with no connector placed: its own size and its length give no line (its box only), but with its size
  // and one connector its line and size are Revit's own
  const a = [0, 0, 10], b = [8 * Math.cos(deg(30)), 8 * Math.sin(deg(30)), 10];
  const model = rvtModelOf({ ducts: [{ id: 2201, name: 'Rectangular Duct:Radius Elbows / Taps:2201', shape: 'rect', w: 20, d: 10, a, b }], placed: [] });
  const set = model.entities.find((e) => e.kind === 'ElementPropertySet' && e.set.name === 'Pset_DuctSegmentTypeCommon').set;
  set.properties.push({ name: 'NominalDiameterOrWidth', value: { kind: 'PositiveLengthFeet', value: 20 / 12 } }, { name: 'NominalHeight', value: { kind: 'PositiveLengthFeet', value: 10 / 12 } });
  const L = await rvt();
  const e = readIfc(rvtIfc(L, model)).elements[0];
  assert.deepEqual([e.size, e.revit.how], [{ shape: 'rect', w: 20, d: 10 }, null], 'its own size; no line from it: its box only');
  model.entities.find((x) => x.kind === 'Port' && x.index === 0).location_feet = a;
  const e2 = readIfc(rvtIfc(L, model)).elements[0];
  assert.deepEqual([e2.size, e2.revit.how], [{ shape: 'rect', w: 20, d: 10 }, 'ports']);
  nearPt(e2.axis.b, b, 1e-4, 'its far end ');
});

test('the counts in words: all, both, one; nothing for a model with none', () => {
  assert.equal(revitLine({ ducts: 3, real: 3, box: 0 }), 'all 3 ducts at their Revit size');
  assert.equal(revitLine({ ducts: 2, real: 2, box: 0 }), 'both ducts at their Revit size');
  assert.equal(revitLine({ ducts: 1, real: 1, box: 0 }), 'the duct at its Revit size');
  assert.equal(revitLine({ ducts: 4, real: 1, box: 3 }), '1 of 4 ducts at its Revit size, 3 from their box only');
  assert.equal(revitLine({ ducts: 2, real: 0, box: 2 }), '0 of 2 ducts at their Revit size, 2 from their box only');
  assert.deepEqual(revitWords({ ducts: 1, real: 1, box: 0, round: 1, oval: 0, fittings: 0 }), ['The duct came in at its Revit size, worked out from its connectors and the box Revit keeps for it (round, as Revit says).']);
  assert.deepEqual(revitWords({ ducts: 3, real: 0, box: 3, round: 0, oval: 0, fittings: 2, boxRuns: ['SA-1', 'SA-2', 'RA-1'] }), [
    '3 ducts came in from their box only (SA-1, SA-2 and RA-1): the file places neither of their connectors and gives no length or size for them. A box is right only for a duct square to the building: check their size and which way they run.',
    'The file has its fittings as boxes: they only join the duct lines here, and AlmostCAD puts in fittings of its own from the duct.',
  ]);
  assert.equal(revitCounts([{ size: { shape: 'rect' } }]), null, 'an IFC\'s own ducts');
});

test('the app\'s way: a .rvt read through the reader (its IFC), a level\'s takeoff with the counts', async () => {
  const L = await rvt();
  const ifc = rvtIfc(L);
  const read = await readModelFile({ name: 'Made-up Revit Ducts.rvt', bytes: new Uint8Array([1, 2, 3]) }, { rvtToIfc: async () => ifc });
  assert.equal(read.from, 'rvt');
  const t = modelTakeoff(read, read.storeys[0].id);
  assert.equal(t.job, 'Made-up Revit Ducts Level 1');
  assert.deepEqual([t.ifc.revit.real, t.ifc.revit.box], [8, 1]);
  assert.ok(t.runs.every((r) => r.fixed_z && r.sizes.length === r.pts.length - 1));
});

test('an IFC from Revit or another program reads as before: no counts, nothing rebuilt', () => {
  const m = readIfc(madeUpIfc());
  assert.ok(m.elements.every((e) => !e.revit));
  const t = takeoffFromIfc(m, { name: 'Made-up Office' });
  assert.deepEqual(t.ifc, { elements: 18, ducts: 9, lines: 6, runouts: 1 });
  assert.ok(!t.flags.some((f) => /Revit size|box only/.test(f)));
});

test('Load Model: a Revit model\'s ducts drawn at their real size (the box-only one as its box), counted for the message and the AI', async () => {
  const M = ifcMeshes(rvtIfc(await rvt()));
  const vol = (e) => { const P = e.positions, I = e.indices; let v = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]); v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } return v / 6; };
  for (const d of RVT_DUCTS) {
    const e = M.elements.find((x) => x.name === d.name);
    const L = Math.hypot(...d.b.map((v, k) => v - d.a[k])) * 12;
    const area = d.shape === 'round' ? (Math.PI * d.w * d.w) / 4 : d.shape === 'oval' ? (d.w - d.d) * d.d + (Math.PI * d.d * d.d) / 4 : d.w * d.d;
    if (!d.how) { assert.equal(e.revit, 'box'); assert.ok(vol(e) > 3 * area * L, 'its box, three times the duct'); continue; }
    assert.equal(e.revit, 'real', d.name);
    near(vol(e) / (area * L), 1, 0.012, `${d.name}: its volume `);
    assert.equal(e.trade, 'mechanical');
  }
  assert.deepEqual(revitDucts({ elements: M.elements }), { ducts: 9, real: 8, box: 1 });
  // an IFC of another trade (no box-only duct): none
  assert.equal(revitDucts({ elements: ifcMeshes(madeUpIfc()).elements }), null);
});

// ── Revit's own sizes (0.101.1): rvt-rs 0.16.1's savedParameters ──────────────────────────────────────────────────────

const ID = PARAM_IDS;
/** The made-up model with every duct's Tag its ElementId, as a decoded file has it. */
const taggedIfc = async (ducts = RVT_DUCTS, placed = [2001, 2004, 2006]) => rvtIfc(await rvt(), rvtModelOf({ ducts, fittings: ducts === RVT_DUCTS ? RVT_FITTINGS : [], placed, tags: true }));
const sample = (shape, w, d, entries) => ({ shape, w, d, lengths: paramLengths(entries) });
const entry = (id, inches, level = 'instance') => ({ parameter_id: id, storage_type: 'Double', value: inches / 12, si_value: inches * 0.0254, si_unit: 'm', level });

test('a duct\'s length parameters: its own over its type\'s, lengths only', () => {
  const m = paramLengths([entry(-1, 24, 'type'), entry(-1, 20), entry(-2, 10), { parameter_id: -3, storage_type: 'String', value: 'x', si_value: null, level: 'instance' }, { parameter_id: -4, storage_type: 'Integer', value: 3, si_value: null, level: 'instance' }, { parameter_id: -5, storage_type: 'Double', value: 90, si_value: 1.57, si_unit: 'rad', level: 'instance' }]);
  assert.deepEqual([...m.keys()], ['-1', '-2'], 'a string, a whole number and an angle are no size');
  near(m.get('-1'), 20, 1e-9, 'the duct\'s own, not its type\'s ');
  assert.equal(paramLengths(null).size, 0);
});

test('which parameters are the Width, Height and Diameter: learned from the ducts rebuilt from their connectors, decoys left', () => {
  const P = savedParametersOf().elements;
  const sizes = { 2001: ['rect', 24, 12], 2002: ['rect', 24, 12], 2003: ['rect', 16, 10], 2004: ['round', 12, 12], 2005: ['round', 12, 12], 2006: ['oval', 30, 14], 2007: ['rect', 12, 8] };
  const l = learnSizeParams(Object.entries(sizes).map(([id, [sh, w, d]]) => sample(sh, w, d, P[id])));
  assert.deepEqual(l, { width: String(ID.width), height: String(ID.height), diameter: String(ID.diameter), diameterOnRect: false }, 'not Offset, Length, Insulation, Equivalent or Hydraulic Diameter');
  // the diameter that rectangular ducts have too (Equivalent Diameter is a round duct\'s diameter): the one they do not have wins
  const onlyDecoys = learnSizeParams([sample('round', 12, 12, [entry(-9, 12)]), sample('round', 8, 8, [entry(-9, 8)]), sample('rect', 24, 12, [entry(-9, 16)])]);
  assert.deepEqual(onlyDecoys, { width: null, height: null, diameter: '-9', diameterOnRect: true });
  // a size that fits only one duct is a coincidence (two are needed); one duct it does not fit rules it out
  assert.equal(learnSizeParams([sample('rect', 24, 12, [entry(-1, 24), entry(-2, 12)]), sample('rect', 16, 10, [entry(-1, 20), entry(-2, 10)])]), null, 'Width off on one duct; Height on one only');
  assert.equal(learnSizeParams([sample('rect', 24, 12, [entry(-1, 24), entry(-2, 12)])]), null, 'one duct');
  // all square: width and height cannot be told apart
  assert.equal(learnSizeParams([sample('rect', 12, 12, [entry(-1, 12), entry(-2, 12)]), sample('rect', 10, 10, [entry(-1, 10), entry(-2, 10)])]), null);
  // an id that equals the width on every duct but does not have to be the width on one with no record of it is still fine (only ducts that have it count)
  const some = learnSizeParams([sample('rect', 24, 12, [entry(-1, 24), entry(-2, 12)]), sample('rect', 16, 10, [entry(-1, 16), entry(-2, 10)]), sample('rect', 30, 8, [entry(-2, 8)])]);
  assert.deepEqual([some.width, some.height], ['-1', '-2']);
  // within 1/32"
  assert.ok(learnSizeParams([sample('rect', 24, 12, [entry(-1, 24.03), entry(-2, 12)]), sample('rect', 16, 10, [entry(-1, 16), entry(-2, 10.03)])]));
  assert.equal(learnSizeParams([sample('rect', 24, 12, [entry(-1, 24.05), entry(-2, 12)]), sample('rect', 16, 10, [entry(-1, 16), entry(-2, 10)])]), null);
  assert.equal(learnSizeParams([]), null);
  assert.equal(learnSizeParams(), null);
});

test('a duct\'s size as Revit says it: Width and Height, flat oval where its type says, Diameter alone is round', () => {
  const l = { width: '-1', height: '-2', diameter: '-3', diameterOnRect: false };
  const m = (o) => new Map(Object.entries(o));
  assert.deepEqual(ownSizeOf(m({ '-1': 20, '-2': 8 }), l, null), { shape: 'rect', w: 20, d: 8 });
  assert.deepEqual(ownSizeOf(m({ '-1': 30, '-2': 14 }), l, 'oval'), { shape: 'oval', w: 30, d: 14 });
  assert.deepEqual(ownSizeOf(m({ '-3': 10 }), l, null), { shape: 'round', w: 10, d: 10 });
  assert.deepEqual(ownSizeOf(m({ '-3': 10, '-1': 20, '-2': 8 }), l, null), { shape: 'rect', w: 20, d: 8 }, 'with Width and Height it is not round');
  assert.equal(ownSizeOf(m({ '-1': 20 }), l, null), null, 'a Width alone');
  assert.equal(ownSizeOf(m({ '-3': 10 }), l, 'rect'), null, 'a diameter on a duct whose type says rectangular');
  assert.equal(ownSizeOf(m({ '-3': 10 }), { ...l, diameterOnRect: true }, null), null, 'a diameter that rectangular ducts have too');
  assert.deepEqual(ownSizeOf(m({ '-3': 10 }), { ...l, diameterOnRect: true }, 'round'), { shape: 'round', w: 10, d: 10 });
  assert.equal(ownSizeOf(m({ '-1': 20, '-2': 8 }), null, null), null);
});

test('the made-up Revit model with its parameters: every duct takes Revit\'s own size, and the one it can place by it comes in by it', async () => {
  const ifc = await taggedIfc();
  const m = readIfc(ifc, { params: savedParametersOf().elements });
  for (const d of RVT_DUCTS) {
    const e = m.elements.find((x) => x.name === d.name);
    assert.equal(e.revitId, String(d.id));
    assert.equal(e.revit.own, true, d.name);
    assert.deepEqual([e.size.shape, e.size.w, e.size.d], [d.shape, d.w, d.d], d.name);
    assert.equal(e.revit.how, d.how, `${d.name}: its line is as it was`);
  }
  const t = takeoffFromIfc(m, { name: 'Made-up Revit Ducts Level 1' });
  assert.equal(t.ifc.revit.boxRuns.length, 1, 'the duct with no connector placed: its line is still its box\'s');
  assert.deepEqual(t.ifc.revit, { ducts: 9, real: 8, box: 1, round: 2, oval: 1, fittings: 6, own: 9, boxRuns: t.ifc.revit.boxRuns });
  assert.equal(t.flags[1], ownSizeWords(9));
  assert.equal(t.flags[1], 'Sizes read from Revit\'s own Width, Height and Diameter on 9 ducts.');
  assert.equal(ownSizeWords(1), 'Sizes read from Revit\'s own Width, Height and Diameter on 1 duct.');
  // without the parameters the same file reads as in 0.101.0
  const plain = takeoffFromIfc(readIfc(ifc), { name: 'Made-up Revit Ducts Level 1' });
  assert.deepEqual(plain.ifc.revit, { ducts: 9, real: 8, box: 1, round: 2, oval: 1, fittings: 6, boxRuns: plain.ifc.revit.boxRuns });
  assert.ok(plain.runs.some((r) => r.sizes[0][0] > 40), 'before: the turned box-only duct as its box (92"+)');
  assert.ok(!plain.flags.some((f) => /own Width/.test(f)));
});

test('Revit\'s size wins over the solved one; a box-only duct along a model axis comes in by its size; a Diameter alone is round', async () => {
  const D = (id, shape, w, d, a, b, extra = {}) => ({ id, name: `${shape === 'round' ? 'Round' : 'Rectangular'} Duct:Default:${id}`, shape, w, d, a, b, ...extra });
  const ducts = [
    D(2301, 'rect', 24, 12, [0, 0, 10], [10, 0, 10]), D(2302, 'rect', 16, 10, [10, 0, 10], [10, 8, 10]), D(2303, 'rect', 20, 8, [10, 8, 10], [0, 8, 10]),
    D(2304, 'round', 12, 12, [0, 12, 10], [9, 12, 10]), D(2305, 'round', 8, 8, [0, 16, 10], [7, 16, 10]),
    // along y, no length and no type (a typeless duct has none), no connector placed: only its size places it
    D(2306, 'rect', 30, 10, [20, 0, 10], [20, 6, 10], { typeless: true }),
    // a round one with nothing but its diameter
    D(2307, 'round', 10, 10, [30, 0, 10], [30, 5, 10], { typeless: true }),
  ];
  const placed = ducts.filter((d) => !d.typeless).map((d) => d.id);
  const ifc = await taggedIfc(ducts, placed);
  const params = savedParametersOf(ducts, { over: { 2301: { w: 24.25, d: 12 } } }).elements;
  // (2301\'s Width is told 24 1/4": it is a sample whose rebuilt width is 24, so Width is ruled out as a width and nothing is learned for the rest)
  const spoiled = readIfc(ifc, { params });
  assert.ok(spoiled.elements.filter((e) => e.kind === 'segment').every((e) => !e.revit.own || e.size.shape === 'round'), 'Width is off on one rebuilt duct: only the Diameter is learned');
  const ok = readIfc(ifc, { params: savedParametersOf(ducts).elements });
  const by = (id) => ok.elements.find((e) => e.name.endsWith(`:${id}`));
  assert.equal(by(2306).revit.how, 'size', 'placed by its size along y');
  nearPt(by(2306).axis.a, [20, 0, 10], 0.01); nearPt(by(2306).axis.b, [20, 6, 10], 0.01);
  assert.deepEqual([by(2306).size.w, by(2306).size.d], [30, 10]);
  assert.deepEqual([by(2307).size.shape, by(2307).size.w, by(2307).revit.how], ['round', 10, 'size']);
  // a size Revit gives that the box would not (insulation or a different wall): Revit\'s wins
  const sloped = [D(2401, 'rect', 24, 12, [0, 0, 10], [10, 0, 10]), D(2402, 'rect', 16, 10, [10, 0, 10], [10, 8, 10]), D(2403, 'rect', 14, 10, [10, 8, 10], [0, 8, 10]), D(2404, 'rect', 30, 10, [20, 0, 10], [20, 6, 10], { typeless: true })];
  const own = readIfc(await taggedIfc(sloped, [2401, 2402, 2403]), { params: savedParametersOf(sloped, { over: { 2404: { w: 29.5, d: 9.5 } } }).elements });
  const e = own.elements.find((x) => x.name.endsWith(':2404'));
  assert.equal(e.revit.how, 'size');
  assert.deepEqual([e.size.w, e.size.d], [29.5, 9.5], 'its parameters, not its box\'s 30x10');
});

test('nothing to learn from, nothing changes: no ducts rebuilt, no parameter that fits, a duct with no record', async () => {
  const ifc = await taggedIfc();
  const plain = readIfc(ifc);
  const same = (params) => { const m = readIfc(ifc, { params }); assert.deepEqual(m.elements.map((e) => [e.size, e.axis, e.revit]), plain.elements.map((e) => [e.size, e.axis, e.revit])); };
  same({});
  same(null);
  same({ 2001: [], 2002: [] });
  // parameters that are none of the sizes (every length a decoy)
  const decoys = savedParametersOf().elements;
  for (const [id, list] of Object.entries(decoys)) decoys[id] = list.filter((x) => ![ID.width, ID.height, ID.diameter, ID.equivalent, ID.hydraulic].includes(x.parameter_id)); // (offsets, lengths and the like only)
  same(decoys);
  // ids that are not ducts\' tags
  same({ 99999: savedParametersOf().elements[2001] });
  // a duct with no record takes the size it had
  const part = readIfc(ifc, { params: savedParametersOf(RVT_DUCTS, { skip: [2009] }).elements });
  const e9 = part.elements.find((e) => e.name.endsWith(':2009'));
  assert.equal(e9.revit.own, undefined);
  assert.equal(e9.size.w, 30);
});

test('the Revit reader\'s worker asks for the parameters of every duct once, and a failure is only a note', async () => {
  const ifc = await taggedIfc();
  assert.deepEqual(ductTags(ifc), [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009]);
  assert.deepEqual(ductTags(rvtIfc(await rvt())), [], 'a file whose elements have no Tag');
  const calls = [];
  const lib = { savedParameters: (bytes, ids, limits) => { calls.push([bytes, ids, limits]); return JSON.stringify(savedParametersOf()); } };
  const r = readParams(lib, new Uint8Array([1]), ifc);
  assert.equal(calls.length, 1, 'one call for all the ducts');
  assert.deepEqual(calls[0][1], ductTags(ifc));
  assert.equal(calls[0][2], null);
  assert.equal(Object.keys(r.params).length, 9);
  assert.ok(!r.paramsNote);
  // it throws: a note
  const bad = readParams({ savedParameters: () => { throw new Error('unexpected end of file'); } }, new Uint8Array([1]), ifc);
  assert.ok(!bad.params);
  assert.equal(bad.paramsNote, "Revit's own sizes could not be read from this file: the sizes are worked out from the connectors and the boxes.");
  // a Revit release it does not read
  const old = readParams({ savedParameters: () => JSON.stringify({ release: 2012, release_read: false, elements: {} }) }, new Uint8Array([1]), ifc);
  assert.match(old.paramsNote, /not read from a Revit 2012 file/);
  // an older reader without the call, or no duct: no note
  assert.deepEqual(readParams({}, new Uint8Array([1]), ifc), {});
  assert.deepEqual(readParams(lib, new Uint8Array([1]), 'DATA;'), {});
  // the real WebAssembly: it has the call, and a file it cannot read throws (the note)
  const L = await rvt();
  assert.equal(typeof L.savedParameters, 'function');
  const real = readParams(L, new Uint8Array(fs.readFileSync(new URL('./fixtures/rvt/mep-2024.rvt', import.meta.url))), ifc);
  assert.ok(real.params || real.paramsNote);
});

test('the app\'s way with the parameters: the sizes, the line in the notes, the reader\'s note kept', async () => {
  const ifc = await taggedIfc();
  const bytes = new Uint8Array([1, 2, 3]);
  const read = await readModelFile({ name: 'Made-up Revit Ducts.rvt', bytes }, { rvtRead: async (b) => { assert.equal(b, bytes); return { ifc, params: savedParametersOf().elements, note: null }; } });
  const t = modelTakeoff(read, read.storeys[0].id);
  assert.deepEqual([t.ifc.revit.real, t.ifc.revit.box, t.ifc.revit.own], [8, 1, 9]);
  assert.ok(t.flags.includes(ownSizeWords(9)));
  // the note of a failed read of the parameters reaches the takeoff\'s notes, the read goes on
  const failed = await readModelFile({ name: 'Made-up Revit Ducts.rvt', bytes }, { rvtRead: async () => ({ ifc, params: null, note: 'Revit\'s own sizes could not be read from this file (x): the sizes are worked out from the connectors and the boxes.' }) });
  const t2 = modelTakeoff(failed, failed.storeys[0].id);
  assert.ok(t2.flags.some((f) => /own sizes could not be read/.test(f)));
  assert.deepEqual([t2.ifc.revit.real, t2.ifc.revit.own], [8, undefined]);
  // the older way (rvtToIfc alone) still reads
  const old = await readModelFile({ name: 'a.rvt', bytes }, { rvtToIfc: async () => ifc });
  assert.equal(modelTakeoff(old, old.storeys[0].id).ifc.revit.own, undefined);
});

test('Load Model with the parameters: the sizes are Revit\'s, counted for the message and the AI', async () => {
  const ifc = await taggedIfc();
  const vol = (e) => { const P = e.positions, I = e.indices; let v = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]); v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } return v / 6; };
  const plain = ifcMeshes(ifc);
  const over = { 2007: { w: 14, d: 8 }, 2009: { w: 29, d: 9 } };
  const M = ifcMeshes(ifc, { params: savedParametersOf(RVT_DUCTS, { over }).elements });
  const at = (R, id) => R.elements.find((x) => x.name.endsWith(`:${id}`));
  // 2007 (rebuilt from its connectors) is the sample the others were learned from: its Width told 14" rules the Width out, so nothing but the diameter is learned
  assert.equal(revitDucts({ elements: M.elements }).own, 2, 'the two round ducts took their diameter');
  const good = ifcMeshes(ifc, { params: savedParametersOf(RVT_DUCTS, { over: { 2009: { w: 29, d: 9 } } }).elements });
  assert.deepEqual(revitDucts({ elements: good.elements }), { ducts: 9, real: 8, box: 1, own: 8 }, 'every duct drawn at its size but the box-only one (not drawn by it)');
  const L9 = 18;
  near(vol(at(good, 2009)) / (29 * 9 * L9), 1, 0.012, 'the stub at the 29x9 Revit says, not the box\'s 30x10 ');
  near(vol(at(plain, 2009)) / (30 * 10 * L9), 1, 0.012, 'as it was');
  assert.equal(good.elements.find((x) => x.name === 'Duct-2008').revitOwn, undefined);
  assert.equal(revitDucts({ elements: plain.elements }).own, undefined);
});
