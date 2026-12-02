// CUT (0.116.0): what the design keeps (doc.data.cut) and the shop's stock and machines - parts checked in words, one
// nest per material and thickness, a nest out of date when a part changes, the stock a nest may use (remnants first,
// what the table holds, what is on hand), feeds per material and thickness, Undo as one step, Save and reopen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/doc/document.js';
import {
  cutData, addParts, editPart, removeParts, cleanPart, groupsOf, putNest, staleWhy, stockFor, stockPrefs, feedFor, machineOf,
  thicknessesOf, materialOf, stockWords, fracIn, remnantRecord, settingsOf, nestsOf, partsOf, movePlaced,
} from '../src/cut/doc.js';
import { nestPlan } from '../src/cut/run.js';
import { thicknessFor } from '../src/cut/actions.js';

const src = (body) => ({ kind: 'flat', body });

test('parts: checked in words, names kept apart, grouped one nest per material and thickness', () => {
  const data = {};
  const [a, b] = addParts(data, [
    { src: src('b1'), name: 'Bracket', qty: 4, material: 'galv', T: 0.0598 },
    { src: src('b2'), name: 'Bracket', qty: 2, material: 'Galvanized steel', T: 0.0598, grain: '0-180', priority: 2 },
  ]);
  assert.equal(a.name, 'Bracket'); assert.equal(b.name, 'Bracket (2)', 'a second Bracket is told apart');
  assert.equal(a.gauge, '16', 'the gauge found from the thickness');
  addParts(data, [{ src: src('b3'), name: 'Plate', qty: 1, material: 'cs', T: 0.25 }]);
  const g = groupsOf(data);
  assert.deepEqual([...g.keys()], ['galv|0.0598', 'cs|0.2500'], 'two nests: galvanized 16 ga, 1/4 plate');
  assert.throws(() => cleanPart({ src: src('x'), material: 'gold', T: 0.1 }), /Material: "gold" is not one of/);
  assert.throws(() => cleanPart({ src: src('x'), material: 'galv', T: 0 }), /Thickness: pick/);
  assert.throws(() => cleanPart({ src: src('x'), material: 'galv', T: 0.0598, qty: 0 }), /Quantity: a whole number from 1/);
  assert.throws(() => cleanPart({ src: src('x'), material: 'galv', T: 0.0598, grain: 'sideways' }), /Rotation: "sideways"/);
  assert.throws(() => cleanPart({ src: src('x'), material: 'galv', T: 0.0598, priority: 12 }), /Priority: a whole number from 1/);
  editPart(data, a.id, { qty: 5, name: 'Plate' });
  assert.equal(partsOf(data).find((p) => p.id === a.id).name, 'Plate (2)', 'a rename to a name in use is told apart');
  removeParts(data, [b.id]);
  assert.equal(partsOf(data).length, 2);
  assert.equal(stockWords('cs', 0.1875, null), 'Carbon steel plate 3/16"');
  assert.equal(stockWords('galv', 0.0276, '24'), 'Galvanized steel 24 ga');
  assert.equal(fracIn(0.25), '1/4"');
  assert.ok(thicknessesOf('al').some((t) => t.gauge === null), 'aluminum comes in plate thicknesses too');
  assert.equal(materialOf('Stainless Steel').id, 'ss');
});

test('the design\'s thickness: "From the design" snaps to the material\'s gauge, else is kept; a profile must pick one', () => {
  // 0.115.0 fix: the design's thickness comes back linked (Tauto: the part follows the design)
  assert.deepEqual(thicknessFor('galv', 'auto', 0.0598), { T: 0.0598, gauge: '16', Tauto: true });
  assert.deepEqual(thicknessFor('galv', 'auto', 0.06), { T: 0.0598, gauge: '16', Tauto: true }, 'within 0.003": the gauge');
  assert.deepEqual(thicknessFor('cs', 'auto', 0.5), { T: 0.5, gauge: null, Tauto: true }, 'a thickness the list does not have is kept as it is');
  assert.throws(() => thicknessFor('galv', 'auto', null), /has none in the design/);
  assert.deepEqual(thicknessFor('galv', '0.0276', 0.0598), { T: 0.0276, gauge: '24' }, 'one picked counts over the design\'s');
});

test('out of date: a part changed in the design, its quantity or rules, a part added or taken away', () => {
  const data = {};
  const [p] = addParts(data, [{ src: src('b1'), name: 'A', qty: 2, material: 'galv', T: 0.0598 }]);
  const nest = putNest(data, { key: 'galv|0.0598', material: 'galv', T: 0.0598, sigs: { [p.id]: { sig: 's1', qty: 2, grain: 'free', priority: 5 } }, sheets: [], left: [] });
  assert.equal(staleWhy(data, nest, new Map([[p.id, 's1']])), null, 'up to date');
  assert.match(staleWhy(data, nest, new Map([[p.id, 's2']])), /A changed in the design/);
  editPart(data, p.id, { qty: 3 });
  assert.match(staleWhy(data, nest, new Map([[p.id, 's1']])), /quantity or nesting rules changed/);
  editPart(data, p.id, { qty: 2 });
  addParts(data, [{ src: src('b2'), name: 'B', qty: 1, material: 'galv', T: 0.0598 }]);
  assert.match(staleWhy(data, nest, new Map([[p.id, 's1']])), /B was added/);
  const other = addParts(data, [{ src: src('b3'), name: 'C', qty: 1, material: 'galv', T: 0.0276 }])[0];
  void other;
  removeParts(data, [p.id]);
  assert.match(staleWhy(data, nest, new Map()), /taken off the list/);
  // 0.115.0 fix: a part that moved to another material or thickness says where it went
  const [q] = addParts(data, [{ src: src('b4'), name: 'D', qty: 1, material: 'galv', T: 0.0598 }]);
  const n2 = putNest(data, { key: 'galv|0.0598', material: 'galv', T: 0.0598, sigs: { [q.id]: { sig: 's', qty: 1, grain: 'free', priority: 5 } }, sheets: [], left: [] });
  editPart(data, q.id, { T: 0.0276 });
  assert.match(staleWhy(data, n2, new Map()), /D is now Galvanized steel 24 ga/);
});

test('stock: remnants of the material first, a specific row over "any", what the table holds, none on hand refused', () => {
  const prefs = { cutStock: {
    library: [
      { size: '48x96', material: '*', T: null, onHand: null },
      { size: '48x96', material: 'galv', T: 0.0598, onHand: 3 },
      { size: '60x120', material: 'galv', T: null, onHand: 0 },
      { size: 'coil60', material: 'galv', T: null, onHand: null },
    ],
    remnants: [remnantRecord({ material: 'galv', T: 0.0598, gauge: '16', rem: { kind: 'rect', w: 30, h: 48 }, from: 'Job S1', n: 1 }), remnantRecord({ material: 'ss', T: 0.05, rem: { kind: 'rect', w: 30, h: 48 }, n: 2 })],
  } };
  const { stock, refused } = stockFor(prefs, { material: 'galv', T: 0.0598, bed: [120, 60] });
  assert.deepEqual(stock.map((s) => [s.kind, s.id === '48x96' ? s.qty : s.kind === 'coil' ? s.w : s.w]), [['remnant', 30], ['sheet', 3], ['coil', 118]], 'the galvanized remnant first, 3 of 48 x 96 on hand (the specific row), coil to its nest limit');
  assert.ok(refused.some((r) => /no 60" x 120" on hand/.test(r)), `none on hand said (${refused})`);
  // (0.118.0) Remnants First off: new stock only (the nester took the remnant anyway when it was offered at all)
  assert.deepEqual(stockFor(prefs, { material: 'galv', T: 0.0598, remnantsFirst: false, bed: [120, 60] }).stock.map((s) => s.kind), ['sheet', 'coil'], 'no remnants when not first');
  const onlyRem = { cutStock: { library: [{ size: '48x96', material: 'galv', T: 0.0598, onHand: 0 }], remnants: prefs.cutStock.remnants } };
  assert.deepEqual(stockFor(onlyRem, { material: 'galv', T: 0.0598, remnantsFirst: false, bed: [120, 60] }).stock.map((s) => s.kind), ['remnant'], 'the remnants when there is no new stock');
  const small = stockFor(prefs, { material: 'galv', T: 0.0598, bed: [60, 40] });
  assert.ok(small.refused.some((r) => /does not fit the table/.test(r)), 'a sheet bigger than the bed is refused');
  const def = stockPrefs({});
  assert.deepEqual(def.library.map((r) => r.size), ['48x96', '48x120', '60x120', 'coil60'], 'the starting library from the data file');
});

test('machines: feeds per material and thickness (the table, between its rows, the shop\'s own), the laser not set up', () => {
  const m = machineOf({}, 'plasma');
  assert.equal(m.post, 'compact'); assert.deepEqual(m.park, [120, 0]); assert.equal(m.leads, false, 'no lead-ins on the plasma by default');
  assert.deepEqual(feedFor(m, 'galv', 0.0598), { feed: 175, from: 'table' });
  const mid = feedFor(m, 'galv', 0.05);
  assert.equal(mid.from, 'between'); assert.ok(mid.feed < 210 && mid.feed > 175);
  assert.equal(feedFor(m, 'gold', 0.1).from, 'machine');
  const laser = machineOf({}, 'laser');
  assert.equal(laser.post, null); assert.equal(laser.ready, false); assert.deepEqual(laser.bed, [240, 60]);
  const shop = machineOf({ fab: { cutting: { plasma: { x: 60, y: 144 } } }, cutMachines: { plasma: { leads: true } } }, 'plasma');
  assert.deepEqual(shop.bed, [144, 60], 'the bed from Shop Machines when the shop sized it');
  assert.equal(shop.leads, true, 'the shop\'s own lead-in choice');
});

test('a nest plan: parts whose outline is known, the stock, the settings; parts with no outline are said', () => {
  const data = {};
  const [a, b] = addParts(data, [{ src: src('b1'), name: 'A', qty: 2, material: 'galv', T: 0.0598 }, { src: src('b2'), name: 'B', qty: 1, material: 'galv', T: 0.0598 }]);
  const geom = { outer: [[0, 0], [5, 0], [5, 5], [0, 5]], holes: [] };
  const plan = nestPlan(data, {}, (id) => (id === a.id ? { geom, sig: 'x' } : { error: 'its body is gone' }));
  assert.equal(plan.jobs.length, 1);
  assert.equal(plan.jobs[0].input.parts.length, 1, 'only the part with an outline');
  assert.match(plan.jobs[0].missing[0].why, /its body is gone/);
  assert.equal(plan.jobs[0].input.gap, 0.25); assert.equal(plan.jobs[0].input.margin, 0.125, 'the shop\'s nesting rules by default');
  assert.equal(plan.sigOf(a.id), 'x');
  void b;
});

test('Undo takes a change back as one step; Save and reopen keep the parts, the nests and the DXF file kept with them', () => {
  const doc = new Doc();
  doc.history.push('Add Parts');
  const asset = doc.putAsset('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n');
  addParts(doc.data, [{ src: { kind: 'dxf', asset, file: 'Gusset.dxf', index: 0 }, name: 'Gusset', qty: 3, material: 'galv', T: 0.0276 }]);
  doc.history.push('Nest');
  putNest(doc.data, { key: 'galv|0.0276', material: 'galv', T: 0.0276, gauge: '24', machine: 'plasma', sigs: {}, sheets: [{ stock: { id: '48x96', kind: 'sheet', w: 96, h: 48 }, placed: [{ id: partsOf(doc.data)[0].id, n: 0, x: 1, y: 1, a: 0 }], area: 1, used: 1, util: 1 }], left: [] });
  const nid = nestsOf(doc.data)[0].id;
  doc.history.push('Move Gusset');
  movePlaced(doc.data, nid, 0, 0, { x: 5, y: 2 });
  assert.equal(nestsOf(doc.data)[0].sheets[0].placed[0].x, 5);
  doc.history.undo();
  assert.equal(nestsOf(doc.data)[0].sheets[0].placed[0].x, 1, 'Undo: the part back where it was');
  doc.history.undo();
  assert.equal(nestsOf(doc.data).length, 0, 'Undo: the nest gone');
  doc.history.redo();
  assert.equal(nestsOf(doc.data).length, 1, 'Redo: the nest back');
  // saved and opened again
  const text = doc.serialize();
  assert.ok(JSON.parse(text).assets?.[asset], 'the DXF file is kept in the file');
  const re = Doc.parse(text);
  assert.ok(re.asset(asset), 'and is there again when it is opened');
  const data = re.data;
  assert.equal(partsOf(data)[0].name, 'Gusset');
  assert.equal(nestsOf(data)[0].sheets[0].placed[0].x, 1);
  assert.equal(settingsOf(data).gap, 0.25);
  // a design from before CUT opens with no cutting data, and asks for none
  assert.equal(cutData({}), null);
});
