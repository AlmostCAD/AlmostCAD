// (0.113.0 c114c) Configurations: one design, many sizes. The table (rows, columns of every kind, the Default), a row
// written into the design and the kernel building it (volume, faces, the body valid), edits made outside the table
// kept in one row or all, rules that drive and rules that fail (naming the row and why), CSV in and out, text
// parameters, a configured design inserted into another and switched per instance, one undo step, saved and opened
// again, and a design with no configurations left as it was. Made-up parts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Doc, History } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import { pasteClip } from '../src/doc/clipboard.js';
import { handlers } from '../src/kernel/engine.js';
import * as C from '../src/doc/configs.js';
import { evalText, textPieces, renameInText } from '../src/core/textexpr.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };

/** A made-up plate: W x H x T (user parameters), a post on it that one configuration leaves off. */
function plate() {
  const doc = new Doc();
  doc.data.name = 'Plate';
  doc.setUserParam('W', '24 in');
  doc.setUserParam('H', '12 in');
  doc.setUserParam('T', '1/2 in');
  doc.setUserParam('Finish', "'Galv'", 'text');
  doc.data.params.d1 = { expr: '1 in', kind: 'length', owner: 'post', user: false };
  doc.data.params.d2 = { expr: '2 in', kind: 'length', owner: 'post', user: false };
  doc.data.paramSeq = 2;
  doc.data.features = [
    { id: 'box', type: 'primitive', name: 'Box1', shape: 'box', plane: { kind: 'origin', name: 'XY' }, wParam: 'W', lParam: 'H', hParam: 'T', p0: [0, 0], op: 'new' },
    { id: 'post', type: 'primitive', name: 'Cylinder1', shape: 'cylinder', plane: { kind: 'frame', frame: { ...XY, o: [0, 0, 0.5] } }, rParam: 'd1', hParam: 'd2', center: [3, 3], op: 'join' },
  ];
  doc.data.marker = 2;
  doc.data.bodies.box = { name: 'Plate', visible: true };
  return doc;
}

const ctxOf = (doc) => ({ doc, sketches: new Map(), planes: new Map(), axes: new Map(), prefs: {} });
async function build(doc) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (const [i, f] of doc.data.features.slice(0, doc.data.marker).entries()) {
    const payload = f.suppressed ? { id: f.id, type: f.type, suppressed: true } : resolveFeature(ctxOf(doc), f);
    out.push(await handlers.evalFeature({ index: i, feature: payload }));
  }
  return out;
}
const last = (doc) => doc.data.marker - 1;

/** The plate's table: W, H, the post on / off, a part number with {W}; rows Default (24x12), 30x14, 36x18 plain. */
function configured() {
  const doc = plate();
  const t = C.newTable();
  doc.data.configs = t;
  const cW = C.addColumn(doc.data, t, { kind: 'param', key: 'W' });
  const cH = C.addColumn(doc.data, t, { kind: 'param', key: 'H' });
  const cPost = C.addColumn(doc.data, t, { kind: 'suppress', key: 'post' });
  t.rows[0].name = '24x12';
  t.rows[0].partNumber = 'PL-{W}x{H}';
  const r2 = C.addRow(t, { name: '30x14' });
  r2.cells[cW.id] = '30 in'; r2.cells[cH.id] = '14 in';
  const r3 = C.addRow(t, { name: '36x18 plain', copyOf: '30x14' });
  r3.cells[cW.id] = '36 in'; r3.cells[cH.id] = '18 in'; r3.cells[cPost.id] = false;
  return { doc, t, cW, cH, cPost, r2, r3 };
}

test('a new table has one row, the Default and active; a column takes the design\'s value now in every row', () => {
  const { doc, t, cW, cPost } = configured();
  assert.equal(t.rows.length, 3);
  assert.equal(t.default, t.rows[0].id);
  assert.equal(t.active, t.rows[0].id);
  assert.equal(t.rows[0].cells[cW.id], '24 in');
  assert.equal(t.rows[1].cells[cPost.id], true, 'a new row starts from the Default');
  assert.throws(() => C.addColumn(doc.data, t, { kind: 'param', key: 'W' }), /already a column/);
  assert.throws(() => C.addColumn(doc.data, t, { kind: 'param', key: 'Nope' }), /not in this design/);
  assert.throws(() => C.addColumn(doc.data, t, { kind: 'colour', key: 'x' }), /not something a configuration can change/);
  assert.throws(() => C.addRow(t, { name: '30X14' }), /already named/);
  assert.equal(C.freeRowName(t, '30x14'), '30x14 (2)');
  assert.equal(C.columnLabel(doc.data, cPost), 'Cylinder1');
  assert.equal(C.columnKindLabel(doc.data, cW), 'User Parameter');
});

test('switching writes the row into the design and the kernel builds that size (volume, faces, a valid body)', async () => {
  const { doc, t, r2, r3 } = configured();
  await build(doc);
  const post = Math.PI * 1 * 2;
  near((await handlers.massProps({ index: last(doc), bodyId: 'box' })).volume, 24 * 12 * 0.5 + post, 1e-6, '24x12: ');
  assert.deepEqual(C.applyRow(doc.data, t, r2.id).length, 2, 'W and H changed');
  doc._paramCache = null;
  await build(doc);
  near((await handlers.massProps({ index: last(doc), bodyId: 'box' })).volume, 30 * 14 * 0.5 + post, 1e-6, '30x14: ');
  C.applyRow(doc.data, t, r3.id);
  doc._paramCache = null;
  assert.equal(doc.feature('post').suppressed, true, 'the post is suppressed in 36x18 plain');
  await build(doc);
  const m = await handlers.massProps({ index: last(doc), bodyId: 'box' });
  near(m.volume, 36 * 18 * 0.5, 1e-6, '36x18 plain: ');
  const topo = handlers.topoSigs({ index: last(doc), bodyId: 'box' });
  assert.equal(topo.faces.length, 6, 'a plain plate: six faces');
  const chk = await handlers.checkBody({ index: last(doc), bodyId: 'box' });
  assert.equal(chk.valid, true, 'the kernel says the body is valid');
  assert.equal(t.active, r3.id);
});

test('edits made outside the table: drift finds them; kept in the active row only, or in every row', () => {
  const { doc, t, cW, r2 } = configured();
  C.applyRow(doc.data, t, r2.id);
  assert.deepEqual(C.drift(doc.data), []);
  doc.setParamExpr('W', '32 in');
  doc.feature('post').suppressed = true;
  const d = C.drift(doc.data);
  assert.deepEqual(d.map((x) => x.label), ['W', 'Cylinder1']);
  assert.equal(d[0].cell, '30 in');
  assert.equal(d[0].now, '32 in');
  C.keepDrift(d.slice(0, 1), 'row');
  assert.equal(r2.cells[cW.id], '32 in');
  assert.equal(t.rows[0].cells[cW.id], '24 in', 'the other rows keep theirs');
  C.keepDrift(d.slice(1), 'all');
  for (const r of t.rows) assert.equal(r.cells[t.columns[2].id], false, 'suppressed in every row');
  assert.deepEqual(C.drift(doc.data), []);
});

test('rows: the Default and the active one are not deleted; rename and the last row are guarded', () => {
  const { t, r2, r3 } = configured();
  assert.throws(() => C.deleteRow(t, t.rows[0].id), /Default/);
  t.active = r2.id;
  assert.throws(() => C.deleteRow(t, r2.id), /active configuration/);
  assert.ok(C.deleteRow(t, r3.id));
  assert.throws(() => C.renameRow(t, r2.id, ''), /needs a name/);
  C.renameRow(t, r2.id, '30x14 16ga');
  assert.equal(C.findRow(t, '30X14 16GA').id, r2.id);
  const one = C.newTable();
  assert.throws(() => C.deleteRow(one, one.rows[0].id), /at least one/);
});

test('rules: a range and a test fail naming the row and why; a driving rule fills its cells', () => {
  const { doc, t, r2, r3 } = configured();
  const cT = C.addColumn(doc.data, t, { kind: 'param', key: 'T' });
  t.rules = ['W in 24..34', 'H <= W', 'if W > 24 then T = 3/4 in', "Finish == 'Galv'"];
  const a = C.runRules(doc.data, t, r2.id);
  assert.deepEqual(a.failures, []);
  assert.equal(r2.cells[cT.id], '3/4 in', 'the driving rule wrote T into 30x14');
  const b = C.runRules(doc.data, t, r3.id);
  assert.equal(b.failures.length, 1);
  assert.equal(b.failures[0].rule, 1);
  assert.equal(b.failures[0].row, '36x18 plain');
  assert.match(C.failureWords(b.failures[0]), /^Rule 1 \(W in 24\.\.34\) fails on 36x18 plain: W is 36 in, not in 24 in\.\.34 in$/);
  assert.equal(t.rows[0].cells[cT.id], '1/2 in', '24x12 is not driven');
  assert.equal(C.checkAllRows(doc.data, t).length, 1);
  t.rules = ['if W > 24 then gauge = 20'];
  assert.match(C.runRules(doc.data, t, r2.id).failures[0].why, /gauge is not a column/);
  t.rules = ['W is big'];
  assert.match(C.runRules(doc.data, t, r2.id).failures[0].why, /write a test such as/);
  t.rules = ["Finish > 'A'"];
  assert.match(C.runRules(doc.data, t, r2.id).failures[0].why, /compared with == or !=/);
  assert.throws(() => C.parseRule('if W > 2'), /needs a then/);
  assert.deepEqual(C.parseRule('W not in 1..2 or H = 3').cond.length, 2);
});

test('the CSV goes out and comes back: rows changed by name, new ones added; unknown columns and bad values refused', () => {
  const { doc, t } = configured();
  const csv = C.tableToCSV(doc.data, t);
  assert.match(csv, /^Name,Part Number,Description,W,H,Cylinder1\r\n24x12,PL-\{W\}x\{H\},,24 in,12 in,On\r\n/);
  const tab = 'Name\tW\tCylinder1\n30x14\t31 in\tOff\n42x20\t42 in\ton\n';
  const r = C.pasteRows(doc.data, t, tab, { doc });
  assert.deepEqual(r, { added: ['42x20'], changed: ['30x14'] });
  assert.equal(C.findRow(t, '42x20').cells[t.columns[1].id], '12 in', 'a new row starts from the Default');
  assert.equal(C.findRow(t, '30x14').cells[t.columns[2].id], false);
  assert.throws(() => C.pasteRows(doc.data, t, 'Name,Colour\nx,red\n', { doc }), /Not columns of the table: Colour/);
  assert.throws(() => C.pasteRows(doc.data, t, 'Name,W\nx,24 mice\n', { doc }), /x: W = 24 mice/);
  assert.equal(t.rows.length, 4, 'a refused paste changes nothing');
  assert.deepEqual(C.parseDelimited('a,"b,""c"""\r\n1,2\n'), [['a', 'b,"c"'], ['1', '2']]);
});

test('text parameters: quoted words, joined pieces, plain words; a number cannot use one; {Name} in part numbers', () => {
  const { doc, t } = configured();
  assert.equal(doc.textValue('Finish'), 'Galv');
  doc.setUserParam('PN', "'PL-' + W + 'x' + H", 'text');
  assert.equal(doc.textValue('PN'), 'PL-24x12');
  doc.setUserParam('Note', 'Galvanized steel', 'text');
  assert.equal(doc.textValue('Note'), 'Galvanized steel');
  doc.setUserParam('Bad', "'x' + Nope", 'text');
  assert.match(doc.evalParams().get('Bad').error, /"Nope" is not a parameter/);
  doc.setUserParam('L', 'Finish * 2');
  assert.match(doc.evalParams().get('L').error, /is a text parameter/);
  assert.equal(C.expandText(doc, t.rows[0].partNumber), 'PL-24x12');
  assert.equal(evalText("'O''Brien'"), "O'Brien");
  assert.equal(textPieces("'a' +"), null);
  doc.renameParam('W', 'Width');
  assert.equal(doc.data.params.PN.expr, "'PL-' + Width + 'x' + H");
  assert.equal(renameInText('Galvanized steel', 'Galvanized', 'X'), 'Galvanized steel');
  assert.equal(doc.textValue('PN'), 'PL-24x12');
});

test('every kind of column reads and writes the design: visibility, appearance, material, the sheet metal rule, a joint\'s value', () => {
  const doc = plate();
  doc.data.comps = { 'cmp#0': { name: 'Frame', visible: true } };
  doc.data.features.push({ id: 'flg', type: 'smFlange', name: 'Flange1', rule: 'r16' }, { id: 'jt', type: 'joint', name: 'Rev1', dofs: [{ key: 'rot', param: 'Rev1' }] });
  doc.data.params.Rev1 = { expr: '0 deg', kind: 'angle', owner: 'jt', user: false };
  doc.data.sheetRules = [{ id: 'r16', name: 'Galv 16 ga' }, { id: 'r20', name: 'Galv 20 ga' }];
  const t = C.newTable();
  doc.data.configs = t;
  const cols = [
    C.addColumn(doc.data, t, { kind: 'visible', key: 'body:box' }),
    C.addColumn(doc.data, t, { kind: 'visible', key: 'comp:cmp#0' }),
    C.addColumn(doc.data, t, { kind: 'appearance', key: 'body:box' }),
    C.addColumn(doc.data, t, { kind: 'material', key: 'body:box' }),
    C.addColumn(doc.data, t, { kind: 'sheetRule' }),
    C.addColumn(doc.data, t, { kind: 'joint', key: 'Rev1', joint: 'jt' }),
  ];
  assert.deepEqual(cols.map((c) => C.columnLabel(doc.data, c)), ['Plate Visible', 'Frame Visible', 'Plate Appearance', 'Plate Material', 'Sheet Metal Rule', 'Rev1']);
  assert.equal(C.columnKindLabel(doc.data, cols[5]), 'Joint Rev1');
  assert.deepEqual(cols.map((c) => t.rows[0].cells[c.id]), [true, true, '', '', 'r16', '0 deg']);
  const r = C.addRow(t, { name: 'B' });
  const set = ['Off', 'off', 'Paint Red', 'Aluminum 6061', 'Galv 20 ga', '45 deg'];
  const lookups = { appearance: (s) => (s === 'Paint Red' ? 'paint.red' : null), material: (s) => (s === 'Aluminum 6061' ? 'al6061' : null) };
  cols.forEach((c, k) => { r.cells[c.id] = C.parseCell(doc.data, c, set[k], lookups); });
  assert.throws(() => C.parseCell(doc.data, cols[2], 'Purple', lookups), /no appearance is named "Purple"/);
  assert.throws(() => C.parseCell(doc.data, cols[0], 'maybe'), /On or Off/);
  C.applyRow(doc.data, t, r.id, { appearanceRecord: (id) => ({ id, name: 'Paint Red' }) });
  assert.equal(doc.data.bodies.box.visible, false);
  assert.equal(doc.data.comps['cmp#0'].visible, false);
  assert.equal(doc.data.bodies.box.appearance, 'paint.red');
  assert.equal(doc.data.appearances['paint.red'].name, 'Paint Red', 'a library appearance is copied into the design');
  assert.equal(doc.data.bodies.box.material, 'al6061');
  assert.equal(doc.feature('flg').rule, 'r20');
  assert.equal(doc.data.activeSheetRule, 'r20');
  assert.equal(doc.data.params.Rev1.expr, '45 deg');
  assert.equal(C.cellText(doc.data, cols[4], 'r20'), 'Galv 20 ga');
  C.applyRow(doc.data, t, t.rows[0].id);
  assert.equal(doc.data.bodies.box.appearance, undefined);
  assert.equal(doc.data.bodies.box.material, undefined);
  assert.equal(doc.data.bodies.box.visible, true);
  const dt = C.drawingTable(doc.data, t, { doc });
  assert.deepEqual(dt.columns.slice(0, 4), ['CONFIGURATION', 'PART NUMBER', 'DESCRIPTION', 'PLATE VISIBLE']);
  assert.equal(dt.rows[1][3], 'Off');
  assert.equal(dt.active, 0);
});

test('one undo step takes a switch back; a design saved and opened again keeps its table and builds the same', async () => {
  const { doc, t, r2 } = configured();
  const h = new History(doc);
  h.push('Switch configuration');
  C.applyRow(doc.data, doc.data.configs, r2.id);
  doc._paramCache = null;
  assert.equal(doc.data.params.W.expr, '30 in');
  assert.equal(h.undo(), 'Switch configuration');
  assert.equal(doc.data.params.W.expr, '24 in');
  assert.equal(doc.data.configs.active, t.rows[0].id, 'the active row came back with it');
  C.applyRow(doc.data, doc.data.configs, r2.id);
  doc._paramCache = null;
  await build(doc);
  const v1 = (await handlers.massProps({ index: last(doc), bodyId: 'box' })).volume;
  const again = Doc.parse(doc.serialize());
  assert.equal(again.data.configs.rows.length, 3);
  assert.equal(C.activeRow(again.data.configs).name, '30x14');
  assert.equal(again.textValue('Finish'), 'Galv');
  await build(again);
  near((await handlers.massProps({ index: last(again), bodyId: 'box' })).volume, v1, 1e-12);
});

test('a design saved before configurations opens with none, and nothing drifts', () => {
  const doc = Doc.parse(JSON.stringify({ ...plate().data, configs: undefined }));
  assert.equal(C.hasConfigs(doc.data), false);
  assert.equal(doc.data.configs, undefined);
  assert.deepEqual(C.drift(doc.data), []);
});

test('a configured design inserted into another: its steps in a component, its own parameters, switched per instance', async () => {
  const src = configured();
  const host = new Doc();
  host.data.name = 'Rack';
  host.setUserParam('W', '24 in');               // the same name and value as the inserted design's: not shared
  const fids = [];
  const insert = (rowName) => {
    const row = C.findRow(src.doc.data.configs, rowName);
    const clip = C.designClip(src.doc.data, src.doc.assets, { rowId: row.id, name: 'Plate' });
    const cid = `cmp${fids.length}`;
    host.addFeature({ id: cid, type: 'component', name: `Plate${fids.length + 1}`, parent: null, comp: null, comps: [{ name: 'Plate', bodies: [] }] });
    let n = 0;
    const res = pasteClip(host, clip, { activeComp: `${cid}#0`, shareUser: false, uid: (p) => `${p}_i${fids.length}_${n++}` });
    const table = C.translateTable(src.doc.data.configs, res.fids, res.pmap);
    table.active = row.id;
    host.compState(`${cid}#0`).design = { name: 'Plate', table };
    fids.push(res.fids);
    return { cid: `${cid}#0`, res, table };
  };
  const a = insert('24x12');
  const b = insert('36x18 plain');
  assert.equal(host.data.params.W.expr, '24 in', 'the host keeps its own W');
  assert.equal(a.res.pmap.get('W'), 'W_2');
  assert.equal(b.res.pmap.get('W'), 'W_3');
  assert.equal(host.data.params.W_3.expr, '36 in', 'the second instance went in at 36x18 plain');
  assert.equal(a.table.columns[0].key, 'W_2');
  assert.equal(a.table.rows[0].partNumber, "PL-{W_2}x{H}", "W renamed (the host has one), H kept");
  const postB = b.res.fids.get('post');
  assert.equal(host.feature(postB).suppressed, true);
  assert.equal(host.feature(b.res.fids.get('box')).comp, b.cid);
  host.data.marker = host.data.features.length;
  host._paramCache = null;
  const boxB = b.res.fids.get('box');
  // the kernel builds both: B is the plain 36 x 18
  const run = async () => { handlers.truncate({ from: 0 }); for (const [i, f] of host.data.features.entries()) { const p = f.suppressed ? { id: f.id, type: f.type, suppressed: true } : resolveFeature(ctxOf(host), f); await handlers.evalFeature({ index: i, feature: p }); } };
  await run();
  near((await handlers.massProps({ index: host.data.features.length - 1, bodyId: boxB })).volume, 36 * 18 * 0.5, 1e-6);
  // switch instance B to 30x14: its own parameters and its post, A untouched
  C.applyRow(host.data, host.data.comps[b.cid].design.table, C.findRow(b.table, '30x14').id);
  host._paramCache = null;
  assert.equal(host.data.params.W_3.expr, '30 in');
  assert.equal(host.data.params.W_2.expr, '24 in');
  assert.equal(host.feature(postB).suppressed, undefined);
  await run();
  near((await handlers.massProps({ index: host.data.features.length - 1, bodyId: boxB })).volume, 30 * 14 * 0.5 + Math.PI * 2, 1e-6);
  assert.equal(C.expandText(host, C.activeRow(host.data.comps[b.cid].design.table).partNumber), '', 'the 30x14 row has no part number of its own');
  assert.equal(C.expandText(host, a.table.rows[0].partNumber), 'PL-24x12', 'instance A\'s part number from its own parameters');
  // the host's table can switch the instance: a Component Configuration column
  const ht = C.newTable();
  host.data.configs = ht;
  const cc = C.addColumn(host.data, ht, { kind: 'compConfig', key: b.cid });
  assert.equal(C.columnLabel(host.data, cc), 'Plate Configuration');
  assert.equal(C.cellText(host.data, cc, ht.rows[0].cells[cc.id]), '30x14');
  const r = C.addRow(ht, { name: 'Big' });
  r.cells[cc.id] = C.parseCell(host.data, cc, '36x18 plain');
  C.applyRow(host.data, ht, r.id);
  assert.equal(host.data.params.W_3.expr, '36 in');
  assert.throws(() => C.parseCell(host.data, cc, '99x99'), /its configurations are 24x12, 30x14, 36x18 plain/);
});

test('export file names come from the design and the row; nothing a Windows file name cannot hold', () => {
  assert.equal(C.exportName('Plate', '30x14 16ga', 'step'), 'Plate 30x14 16ga.step');
  assert.equal(C.exportName('Plate', 'a/b: "c"?', 'stl'), 'Plate a-b- -c-.stl');
  assert.equal(C.exportName('Plate', '24x12', 'dxf', 'Flange1'), 'Plate 24x12 Flange1.dxf');
});

test('a parameter renamed in the design: its column, the rules and {Name} in part numbers follow; plain words stay', () => {
  const { doc, t, cW } = configured();
  t.rules = ['W in 24..36', 'if W > 30 then H = 18 in'];
  t.rows[0].description = 'W style plate {W}';
  doc.renameParam('W', 'Width');
  assert.equal(cW.key, 'Width');
  assert.equal(t.rows[0].partNumber, 'PL-{Width}x{H}');
  assert.equal(t.rows[0].description, 'W style plate {Width}');
  assert.deepEqual(t.rules, ['Width in 24..36', 'if Width > 30 then H = 18 in']);
  assert.deepEqual(C.drift(doc.data), []);
  assert.equal(C.columnLabel(doc.data, cW), 'Width');
});

// (0.114.0) a configuration's size of 0 breaks its box in words (the step fails, config_switch names it), never an empty body
test('a box or cylinder of no size fails its step with words', async () => {
  const path = await import('node:path');
  const { handlers } = await import('../src/kernel/engine.js');
  const { ORIGIN_FRAMES } = await import('../src/kernel/occ.js');
  await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
  handlers.truncate({ from: 0 });
  const box = await handlers.evalFeature({ index: 0, feature: { id: 'b', type: 'primitive', shape: 'box', frame: ORIGIN_FRAMES.XY, w: 0, l: 12, h: 0.5, op: 'new' } });
  assert.equal(box.status, 'error');
  assert.match(box.message, /no width or length/);
  const cyl = await handlers.evalFeature({ index: 0, feature: { id: 'c', type: 'primitive', shape: 'cylinder', frame: ORIGIN_FRAMES.XY, r: 0, h: 1, op: 'new' } });
  assert.match(cyl.message, /no diameter/);
  const ok = await handlers.evalFeature({ index: 0, feature: { id: 'b', type: 'primitive', shape: 'box', frame: ORIGIN_FRAMES.XY, w: -2, l: 1, h: 0.5, op: 'new' } });
  assert.equal(ok.status, 'ok', 'a box drawn the other way is still a box');
});
