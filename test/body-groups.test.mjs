// Identical plain bodies in the parts list and the bill of materials (0.118.0): names stay unique ("LIFTING LUG (2)"),
// rows group bodies whose names differ only by that suffix and that match in shape (src/parts/groupBodies.js, the
// kernel's shapeKeys: volume, area, principal moments, principal sizes, handedness), or that share a Part Number
// (Doc.partNumberOf: a copy keeps its source's). Also: STEP export names parts as the browser does, the parts table's
// PART NUMBER column, the interference CSV's components.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { baseName, sameShape, groupBodies, needsKeys } from '../src/parts/groupBodies.js';
import { handlers, stepName } from '../src/kernel/engine.js';
import { shapeKey } from '../src/kernel/shapekeys.js';
import { R, ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { Doc } from '../src/doc/document.js';
import { partsColumns, partsHavePn } from '../src/drawings/model.js';
import { bomCSV } from '../src/parts/bom.js';

test('base names and grouping: the suffix, the shape, the part number', () => {
  assert.equal(baseName('LIFTING LUG (12)'), 'LIFTING LUG');
  assert.equal(baseName('Plate (rev A)'), 'Plate (rev A)');
  const lug = { volume: 2.5, area: 20, moments: [1, 2, 3], extents: [0.5, 3, 4], hand: 1 };
  const keys = { a: lug, b: { ...lug, volume: 2.50001 }, c: { ...lug }, d: { ...lug, volume: 3 }, e: { ...lug, hand: -1 } };
  // four lugs, one longer (d) and one a mirror image (e): LUG x3, LUG (4) and LUG (5) alone
  const items = [['a', 'LUG'], ['b', 'LUG (2)'], ['c', 'LUG (3)'], ['d', 'LUG (4)'], ['e', 'LUG (5)'], ['p', 'PLATE']].map(([id, name]) => ({ id, name, group: 'B|' }));
  assert.deepEqual(needsKeys(items).sort(), ['a', 'b', 'c', 'd', 'e']);
  const rows = groupBodies(items, keys);
  assert.deepEqual(rows.map((r) => [r.name, r.ids.length]), [['LUG', 3], ['LUG (4)', 1], ['LUG (5)', 1], ['PLATE', 1]]);
  // the same shape in another material is another row; a row of bodies without the plain name keeps its first name when
  // the plain name is another row's (no two rows of one name)
  const rows2 = groupBodies([{ id: 'a', name: 'LUG', group: 'B|steel' }, { id: 'b', name: 'LUG (2)', group: 'B|alum' }, { id: 'c', name: 'LUG (3)', group: 'B|alum' }], keys);
  assert.deepEqual(rows2.map((r) => [r.name, r.ids]), [['LUG', ['a']], ['LUG (2)', ['b', 'c']]]);
  const rows3 = groupBodies([{ id: 'a', name: 'LUG', group: '' }, { id: 'd', name: 'LUG (4)', group: '' }, { id: 'd2', name: 'LUG (6)', group: '' }], { ...keys, d2: { ...keys.d } });
  assert.deepEqual(rows3.map((r) => [r.name, r.ids]), [['LUG', ['a']], ['LUG (4)', ['d', 'd2']]]);
  // a part number groups whatever the names and shapes; no key never matches
  const rows4 = groupBodies([{ id: 'x', name: 'Gusset', pn: 'SK-104', group: '' }, { id: 'y', name: 'Corner plate', pn: 'sk-104', group: '' }, { id: 'z', name: 'Gusset (2)', group: '' }], {});
  assert.deepEqual(rows4.map((r) => [r.name, r.pn, r.ids]), [['Gusset', 'SK-104', ['x', 'y']], ['Gusset (2)', '', ['z']]]);
  // a part number's row named LUG: the look-alikes without one keep "LUG (2)" (no two rows of one name)
  const rows5 = groupBodies([{ id: 'a', name: 'LUG', pn: 'SK-1', group: '' }, { id: 'b', name: 'LUG (2)', group: '' }, { id: 'c', name: 'LUG (3)', group: '' }], keys);
  assert.deepEqual(rows5.map((r) => [r.name, r.ids]), [['LUG', ['a']], ['LUG (2)', ['b', 'c']]]);
  assert.equal(sameShape(null, lug), false);
  assert.equal(sameShape({ ...lug, extents: null, hand: null }, { ...lug, extents: null, hand: null }), true);
});

test('Part Number on a body: its own, a copy keeps its source\'s, cleared stays cleared', () => {
  const d = new Doc();
  d.bodyState('lug').pn = 'SK-104';
  assert.equal(d.partNumberOf('lug'), 'SK-104');
  assert.equal(d.partNumberOf('move1:lug'), 'SK-104', 'a Move/Copy copy');
  assert.equal(d.partNumberOf('pat1:lug:3'), 'SK-104', 'a pattern copy');
  d.bodyState('pat1:lug:3').pn = '';
  assert.equal(d.partNumberOf('pat1:lug:3'), '', 'taken off the copy');
  assert.equal(d.partNumberOf('other'), '');
  // saved with the design
  assert.equal(Doc.parse(d.serialize ? d.serialize() : JSON.stringify(d.data)).partNumberOf('lug'), 'SK-104');
});

test('the PART NUMBER column, and the bill of materials CSV\'s Part number', () => {
  assert.deepEqual(partsColumns('structural').map((c) => c.label), ['ITEM', 'QTY', 'DESCRIPTION', 'MATERIAL']);
  assert.deepEqual(partsColumns('structural', { pn: true }).map((c) => c.label), ['ITEM', 'QTY', 'DESCRIPTION', 'PART NUMBER', 'MATERIAL']);
  assert.deepEqual(partsColumns('sheetmetal', { pn: true }).map((c) => c.key), ['item', 'qty', 'name', 'pn']);
  assert.equal(partsHavePn([{ desc: 'A' }, { desc: 'B', pn: 'SK-1' }]), true);
  assert.equal(partsHavePn([{ desc: 'A' }]), false);
  const csv = bomCSV({ sections: [{ label: 'OTHER BODIES', rows: [{ item: 1, qty: 4, desc: 'LIFTING LUG', detail: 'P/N SK-104 · 2.50 in³', pn: 'SK-104', material: '', wEach: null, wTotal: null }] }], totals: { pieces: 4, weight: 0 } });
  const lines = csv.trim().split('\r\n');
  assert.ok(lines[1].endsWith(',Part number'));
  assert.ok(lines[2].startsWith('OTHER BODIES,1,4,LIFTING LUG,') && lines[2].endsWith(',SK-104'), lines[2]);
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

/** A lifting lug: a 3/4 x 4 x 3 plate with a 1 x 1 x 1/2 boss off one corner (no mirror plane: it has a hand). */
const lug = (len = 4) => R.makeBaseBox(0.75, len, 3).fuse(R.makeBaseBox(1, 1, 0.5).translate(0.6, len / 2 - 0.7, 3));

test('shape keys: a lug moved and turned matches; a longer one and its mirror image do not', () => {
  const a = shapeKey(lug());
  const b = shapeKey(lug().rotate(37, [0, 0, 0], [0.3, 0.5, 0.8]).translate(40, -12, 7));
  const longer = shapeKey(lug(4.25));
  const mirror = shapeKey(lug().mirror('YZ'));
  assert.ok(a.extents && a.hand !== 0, 'a lug has distinct moments and a hand');
  assert.equal(sameShape(a, b), true, 'moved and turned');
  assert.equal(sameShape(a, longer), false, 'a longer lug');
  assert.ok(Math.abs(mirror.volume - a.volume) < 1e-6 && Math.abs(mirror.area - a.area) < 1e-6, 'the mirror image weighs the same');
  assert.equal(sameShape(a, mirror), false, 'the mirror image is the other hand');
  // a square plate: two equal moments, no principal sizes or hand, still the same as its turned copy
  const sq = shapeKey(R.makeBaseBox(6, 6, 0.25));
  assert.equal(sq.extents, null);
  assert.equal(sameShape(sq, shapeKey(R.makeBaseBox(6, 6, 0.25).rotate(30, [0, 0, 0], [0, 0, 1]))), true);
});

test('STEP export names each part as the browser does (not its internal id)', async () => {
  const XY = ORIGIN_FRAMES.XY;
  const rect = (w, h) => [{ type: 'line', a: [0, 0], b: [w, 0] }, { type: 'line', a: [w, 0], b: [w, h] }, { type: 'line', a: [w, h], b: [0, h] }, { type: 'line', a: [0, h], b: [0, 0] }];
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: { id: 'primitive_k3', type: 'extrude', profiles: [{ frame: XY, region: { outer: rect(2, 3), holes: [] } }], mode: 'one', ext1: 'distance', d1: 0.25, op: 'new' } });
  const id = r.result.created[0];
  const { text } = await handlers.exportSTEP({ index: 0, ids: [id], names: { [id]: 'LIFTING LUG (2)' } });
  assert.match(text, /PRODUCT\('LIFTING LUG \(2\)'/);
  assert.doesNotMatch(text, /PRODUCT\('primitive_/);
  assert.equal(stepName('Plate #3, 1/4 it\'s'), 'Plate #3, 1/4 it_s');
  assert.equal(stepName('Ø16 rod'), '_16 rod');
  // the kernel's shapeKeys handler: a key per body asked, null for one it does not have
  const k = handlers.shapeKeys({ index: 0, ids: [id, 'nope'] }).keys;
  assert.ok(Math.abs(k[id].volume - 1.5) < 1e-6);
  assert.equal(k.nope, null);
});
