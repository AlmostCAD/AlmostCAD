// Shop drawing sheets as data (0.88.0, sheetops.js: what the DRAWING commands and the drawing_sheet tool both do to a
// sheet): scales and crop boxes, a crop moving pieces between the sheets that number them, renumbering and a number typed
// by hand, the tables' records (leakage classes only from the specification), delete with what depends on it, the
// sheet and title helpers, the check's problems and the paged rows read answers. Made-up takeoffs and sheets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { shopPieces, drawingNumbers, numberSheets, sheetBoxes } from '../src/drawings/shoppieces.js';
import { sheetChecks } from '../src/drawings/shopcheck.js';
import { newDrawing, newSheet, xform } from '../src/drawings/model.js';
import { checkLayout } from '../src/drawings/titleblock.js';
import { SHOP_SHEETS, SHOP_SCALES } from '../src/drawings/shopstrips.js';
import * as SO from '../src/drawings/sheetops.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
// a 40 ft main (plan points are feet): cut into 60 in pieces along x = 0 .. 480 in
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } };
const piecesOfJob = (job) => shopPieces(buildModel(job, { standards: STD }), job, { standards: STD });
const planView = (o = {}) => ({ id: 'v1', type: 'plan', scale: 1 / 48, at: [10, 10], label: 'DUCTWORK PLAN', showLabel: true, showScale: true, ...o });
/** A drawing of two sheets, each a duct plan: the left half of the job and the right half. */
function twoSheets(a = [-10, -100, 250, 100], b = [250, -100, 500, 100]) {
  const dw = newDrawing({ size: 'ARCH-E', orient: 'portrait' });
  dw.shop = true;
  dw.sheets = [newSheet(1), newSheet(2)];
  dw.sheets[0].id = 's1'; dw.sheets[1].id = 's2';
  dw.sheets[0].views.push(planView({ id: 'v1', crop: a }));
  dw.sheets[1].views.push(planView({ id: 'v2', crop: b }));
  return dw;
}
const onSheet = (nos, id) => Object.keys(nos[id] || {});

// ───────────────────────────── scales and boxes ─────────────────────────────

test('a scale is one the shop sheets are drawn at: as words, as ratio words or as a number', () => {
  assert.deepEqual(SO.shopScale('1/4" = 1\'-0"'), { value: 1 / 48, words: '1/4" = 1\'-0"' });
  assert.equal(SO.shopScale('1/8"=1\'-0"').value, 1 / 96);
  assert.equal(SO.shopScale('1:48').value, 1 / 48);
  assert.equal(SO.shopScale(1 / 64).words, '3/16" = 1\'-0"');
  assert.equal(SO.shopScale('1/16" = 1\'-0"'), null, 'not one of the five');
  assert.equal(SO.shopScale('nonsense'), null);
  assert.equal(SO.shopScale(0), null);
  assert.equal(SO.SHOP_SCALE_WORDS.length, SHOP_SCALES.length);
  assert.equal(SO.scaleWords(1 / 48), '1/4" = 1\'-0"');
  assert.equal(SO.scaleWords(1 / 16), '3/4" = 1\'-0"', 'any other scale in architectural words');
});

test('a crop box: four numbers, the right way round, at least a fifth of an inch on the paper', () => {
  const ok = SO.checkBox([0, 0, 240, 120], 1 / 48);
  assert.deepEqual(ok.box, [0, 0, 240, 120]);
  assert.match(SO.checkBox('0,0,1,1', 1 / 48).why, /four numbers/);
  assert.match(SO.checkBox([0, 0, 10], 1 / 48).why, /four numbers/);
  assert.match(SO.checkBox([0, 0, NaN, 5], 1 / 48).why, /four numbers/);
  assert.match(SO.checkBox([0, 0, '5', 5], 1 / 48).why, /four numbers/);
  assert.match(SO.checkBox([100, 0, 0, 50], 1 / 48).why, /runs backwards/);
  assert.match(SO.checkBox([0, 50, 100, 0], 1 / 48).why, /y points up/);
  assert.match(SO.checkBox([0, 0, 5, 5], 1 / 48).why, /too small.*0\.104/);
});

test('a crop record: the box rounded, the middle it keeps, where it sits; a window dragged and a box give the same crop', () => {
  const X = xform([10, 10], [100, 50], 1 / 48);
  const win = SO.cropOfWindow(X, [8, 7], [12, 13]);
  const [p, r] = [X.U([8, 13]), X.U([12, 7])];
  assert.deepEqual(win.crop, [p[0], p[1], r[0], r[1]].map((x) => Math.round(x * 100) / 100));
  assert.deepEqual(win.at, [10, 10]);
  assert.deepEqual(win.ref2, [(win.crop[0] + win.crop[2]) / 2, (win.crop[1] + win.crop[3]) / 2]);
  const box = SO.cropOfBox(X, [90, 40, 130, 70]);
  assert.deepEqual(box.crop, [90, 40, 130, 70]);
  assert.deepEqual(box.ref2, [110, 55]);
  assert.deepEqual(box.at.map((x) => Math.round(x * 1000) / 1000), X.P([110, 55]).map((x) => Math.round(x * 1000) / 1000), 'the plan stays where it is on the paper');
  const v = planView({ match: [{ side: 'right', sheet: 's2' }] });
  SO.applyCrop(v, box);
  assert.deepEqual(v.crop, [90, 40, 130, 70]);
  assert.deepEqual(v.at, box.at);
  assert.equal(SO.clearCrop(v), true);
  assert.ok(!('crop' in v) && !('ref2' in v) && !('match' in v), 'the whole takeoff again, its match lines gone');
  assert.equal(SO.clearCrop(v), false, 'nothing to clear');
});

test('a box holds duct when a piece or a plan item is in it', () => {
  const pieces = piecesOfJob(jobOf({ runs: [MAIN] }));
  assert.ok(pieces.length >= 7);
  assert.deepEqual(SO.piecesIn(pieces, [-10, -50, 130, 50]).map((p) => Math.round(p.at[0])), [0, 30, 90], 'the start cap and the pieces at x 30 and 90');
  assert.equal(SO.holdsDuct([-10, -50, 130, 50], pieces, []), true);
  assert.equal(SO.holdsDuct([1000, 1000, 1100, 1100], pieces, []), false, 'far from the duct');
  const items = [{ lines: [{ pts: [200, -5, 300, -5, 300, 5] }] }];
  const boxes = SO.itemBoxes(items);
  assert.deepEqual(boxes, [[200, -5, 300, 5]]);
  assert.equal(SO.holdsDuct([250, -50, 260, 50], [], boxes), true, 'an item\'s extent touches it');
  assert.equal(SO.holdsDuct([0, 0, 100, 100], [], boxes), false);
  assert.equal(SO.hasDuct(boxes)([301, 0, 400, 10]), false);
});

// ───────────────────────────── a crop moves pieces between sheets ─────────────────────────────

test('a crop changes which sheet a piece is numbered on; numberChange says which pieces', () => {
  const job = jobOf({ runs: [MAIN] });
  const pieces = piecesOfJob(job);
  const dw = twoSheets();
  const before = drawingNumbers(dw, pieces);
  const left0 = onSheet(before, 's1'), right0 = onSheet(before, 's2');
  assert.ok(left0.length >= 3 && right0.length >= 3, 'each sheet numbers its half');
  assert.equal(left0.length + right0.length, pieces.filter((p) => p.fab).length, 'every shop piece is on one sheet');
  assert.equal(new Set([...left0, ...right0]).size, left0.length + right0.length, 'on one sheet only');
  // the right sheet is cropped wider to the left: the pieces between 130 and 250 are now on both boxes, the first sheet owns them first
  const crop1 = [-10, -100, 130, 100];
  const dw2 = twoSheets(crop1, [130, -100, 500, 100]);
  const after = drawingNumbers(dw2, pieces);
  const moved = SO.numberChange(before, after);
  const s1 = moved.find((m) => m.sheet === 's1'), s2 = moved.find((m) => m.sheet === 's2');
  assert.ok(s1.left.length > 0 && !s1.joined.length, 'the first sheet lost the pieces past its new crop');
  assert.deepEqual(s1.left.sort(), s2.joined.sort(), 'the second sheet picked up the same pieces');
  for (const id of s1.left) assert.ok(pieces.find((p) => p.id === id).at[0] > 130, 'they are the ones past x = 130');
  assert.deepEqual(SO.numberChange(before, before), [], 'no change, nothing said');
});

test('a refused crop leaves the drawing as it was', () => {
  const dw = twoSheets();
  const shot = JSON.stringify(dw);
  const pieces = piecesOfJob(jobOf({ runs: [MAIN] }));
  const v = dw.sheets[0].views[0];
  for (const bad of [[0, 0, 5, 5], [100, 0, 0, 50], 'box', [0, 0, 1000000, NaN]]) assert.ok(SO.checkBox(bad, v.scale).why);
  assert.equal(SO.holdsDuct([5000, 5000, 6000, 6000], pieces, []), false);
  assert.equal(JSON.stringify(dw), shot, 'checking changes nothing: the tool refuses before it edits');
});

// ───────────────────────────── numbers ─────────────────────────────

test('renumber: this sheet or every sheet, 1, 2, 3 again from the top', () => {
  const pieces = piecesOfJob(jobOf({ runs: [MAIN] }));
  const dw = twoSheets();
  const nos = drawingNumbers(dw, pieces);
  // a hand-made mess on the second sheet
  const some = onSheet(nos, 's2');
  SO.setPieceNumber(dw.sheets[1], nos.s2, some[0], 99);
  assert.equal(dw.sheets[1].pieceNos[some[0]], 99);
  assert.equal(dw.sheets[1].pieceTop, 99);
  const done = SO.renumber(dw, dw.sheets[0], pieces);
  assert.deepEqual(done.map((x) => x.sheet), ['s1'], 'only this sheet');
  assert.equal(dw.sheets[1].pieceNos[some[0]], 99, 'the other sheet keeps its numbers');
  assert.equal(Math.min(...Object.values(dw.sheets[0].pieceNos)), 1);
  const all = SO.renumber(dw, dw.sheets[0], pieces, { all: true });
  assert.deepEqual(all.map((x) => x.sheet), ['s1', 's2']);
  assert.ok(all.every((x) => x.count > 0));
  assert.equal(Math.max(...Object.values(dw.sheets[1].pieceNos)), onSheet(nos, 's2').length, 'numbers 1..n, the 99 gone');
  assert.equal(dw.sheets[1].pieceTop, onSheet(nos, 's2').length, 'fresh: the highest ever given starts again');
  // the numbers follow the air: the cap end first
  assert.equal(drawingNumbers(dw, pieces).s1[onSheet(nos, 's1')[0]], 1);
});

test('set_number: a number another piece has is found; digits are a number; the sheet keeps the others as they stand', () => {
  const pieces = piecesOfJob(jobOf({ runs: [MAIN] }));
  const dw = twoSheets();
  const nos = drawingNumbers(dw, pieces).s1;
  const [a, b] = Object.keys(nos);
  assert.equal(SO.numberTaken(nos, a, nos[b]), b);
  assert.equal(SO.numberTaken(nos, a, nos[a]), null, 'its own number is not a duplicate');
  assert.equal(SO.numberTaken(nos, a, 4000), null);
  assert.equal(SO.numberValue('12'), 12);
  assert.equal(SO.numberValue(' 5A '), '5A');
  SO.setPieceNumber(dw.sheets[0], nos, a, '5A');
  assert.equal(dw.sheets[0].pieceNos[a], '5A');
  assert.equal(dw.sheets[0].pieceNos[b], nos[b], 'the others as the sheet showed them');
  assert.equal(drawingNumbers(dw, pieces).s1[a], '5A');
});

// ───────────────────────────── tables ─────────────────────────────

test('the construction table: the takeoff\'s systems with SMACNA classes; leakage and test pressure only from the specification', () => {
  const job = jobOf({ runs: [MAIN, { ...MAIN, id: 'R', sys: 'RA', pts: [[0, 10], [10, 10]] }] });
  const r = SO.tableRecord('construction', { job });
  assert.equal(r.table.kind, 'construction');
  assert.equal(r.table.at, null);
  assert.deepEqual(r.table.rows.map((x) => x.system), ['SUPPLY DUCTWORK', 'RETURN DUCTWORK']);
  assert.ok(r.table.rows.every((x) => x.rect === '' && x.round === '' && x.oval === '' && x.test === ''), 'blank: they are the specification\'s');
  // rows given
  const given = SO.tableRecord('construction', { job, rows: [{ system: ' EXHAUST ', pressure: '-1" W.C.', seal: 'C' }] });
  assert.deepEqual(given.table.rows, [{ system: 'EXHAUST', pressure: '-1" W.C.', seal: 'C', rect: '', round: '', oval: '', test: '' }]);
  const withLeak = { system: 'SUPPLY', pressure: '2" W.C.', rect: 'CL 6', test: '2" W.C.' };
  const refused = SO.tableRecord('construction', { job, rows: [withLeak] });
  assert.match(refused.why, /rect, test: leakage classes and test pressure come only from the job's specification/);
  assert.match(refused.why, /from_spec/);
  const allowed = SO.tableRecord('construction', { job, rows: [withLeak], fromSpec: true });
  assert.equal(allowed.table.rows[0].rect, 'CL 6');
  assert.match(SO.tableRecord('construction', { job, rows: [] }).why, /rows/);
  assert.match(SO.tableRecord('construction', { job, rows: [{ pressure: '1' }] }).why, /system/);
  assert.match(SO.tableRecord('construction', { job, rows: [{ system: 'X', seal: 'Z' }] }).why, /A, B or C/);
  assert.match(SO.tableRecord('construction', { job, rows: ['x'] }).why, /rows\[0\]/);
  assert.equal(SO.tableRecord('construction', { job, title: ' MY TABLE ', note: ' see spec ' }).table.note, 'see spec');
});

test('the other tables: legend, piece list (per column), changes; a kind that is not one', () => {
  assert.equal(SO.tableRecord('legend').table.title, 'DUCT LABEL LEGEND');
  const p = SO.tableRecord('pieces', { perColumn: 30 });
  assert.equal(p.table.title, 'PIECE LIST');
  assert.equal(p.table.perColumn, 30);
  assert.match(SO.tableRecord('pieces', { perColumn: 3 }).why, /per_column/);
  assert.equal(SO.tableRecord('changes').table.title, 'CHANGES FROM THE CONTRACT DRAWINGS');
  assert.match(SO.tableRecord('legend', { rows: [{ system: 'x' }] }).why, /only the construction table has rows/);
  assert.match(SO.tableRecord('parts').why, /kind: one of construction, legend, pieces, changes/);
  assert.match(SO.tableRecord('legend', { title: 5 }).why, /title/);
  assert.equal(SO.tableWords('pieces'), 'piece list');
});

test('a table\'s size, a spot for it clear of what is there, and putting it on the sheet', () => {
  const job = jobOf({ runs: [MAIN] });
  const pieces = piecesOfJob(job);
  const dw = twoSheets();
  const nos = drawingNumbers(dw, pieces).s1;
  const t = SO.tableRecord('construction', { job }).table;
  const size = SO.shopTableSize(t, { style: dw.style });
  assert.ok(size.w > 6 && size.h > 0.5);
  const pl = SO.tableRecord('pieces').table;
  const psize = SO.shopTableSize(pl, { shop: { pieces }, nos });
  assert.ok(psize.h > size.h, 'a row a numbered piece');
  assert.ok(SO.shopTableSize(SO.tableRecord('legend').table, { style: dw.style }).w > 4);
  assert.ok(SO.shopTableSize(SO.tableRecord('changes').table, { changes: { read: true, rows: [] } }).h > 0);
  const area = { x: 0.375, y: 0.375, w: 34, h: 40 };
  const free = SO.freeSpot(area, size, []);
  assert.equal(free.free, true);
  assert.ok(Math.abs(free.at[0] - (area.x + area.w - size.w - 0.2)) < 0.5 + 1e-9 && Math.abs(free.at[1] - 0.575) < 0.01, 'the top right');
  const clear = SO.freeSpot(area, size, [[free.at[0] - 1, 0, area.x + area.w, free.at[1] + size.h + 1]]);
  assert.equal(clear.free, true);
  assert.ok(clear.at[0] + size.w <= free.at[0] - 1 + 1e-9 || clear.at[1] >= free.at[1] + size.h + 1 - 1e-9, 'clear of the rectangle');
  const full = SO.freeSpot(area, size, [[0, 0, 40, 50]]);
  assert.equal(full.free, false, 'nowhere: the top right corner');
  const sh = dw.sheets[0];
  SO.addTable(sh, t, [3, 4]);
  assert.deepEqual(sh.tables.map((x) => [x.id, x.at]), [[t.id, [3, 4]]]);
});

// ───────────────────────────── delete ─────────────────────────────

/** A sheet with a base view and its projected view, a plan with dimensions, notes, a pinned and a free draft and a duct label. */
function loaded() {
  const sh = newSheet(1);
  sh.views.push({ id: 'b1', type: 'base', label: 'FRONT', at: [3, 3] }, { id: 'p1', type: 'projected', parent: 'b1', label: 'TOP', at: [3, 6] }, { id: 'p2', type: 'projected', parent: 'p1', label: 'SIDE', at: [6, 6] }, planView({ id: 'v1' }));
  sh.dims.push({ id: 'd1', view: 'b1', kind: 'linear' }, { id: 'd2', view: 'v1', kind: 'linear' });
  sh.notes.push({ id: 'n1', at: [1, 1], text: 'NOTE' }, { id: 'n2', at: [1, 2], text: 'ON PLAN', view: 'v1' });
  sh.drafts = [{ id: 'k1', kind: 'line', pinned: true }, { id: 'k2', kind: 'line' }, { id: 'k3', kind: 'line', view: 'v1' }];
  sh.clouds = [{ id: 'rc1', pts: [] }];
  sh.tables.push({ id: 't1', kind: 'legend', at: [1, 1] });
  return sh;
}
const itemsOf = (sh) => (id) => {
  if (id.startsWith('pl~')) { const [, view, label] = id.split('~'); return { kind: 'plabel', obj: sh.views.find((v) => v.id === view), labelId: label }; }
  for (const [kind, list] of [['view', sh.views], ['dim', sh.dims], ['note', sh.notes], ['table', sh.tables], ['draft', sh.drafts], ['cloud', sh.clouds]]) { const obj = list.find((x) => x.id === id); if (obj) return { kind, obj, list }; }
  return null;
};

test('delete: a view\'s children go with it (and are listed), pinned drafting stays, a duct label is hidden', () => {
  const sh = loaded();
  const plan = SO.deletionOf(sh, ['b1', 'k1', 'k2', 'pl~v1~n:x1'], itemsOf(sh));
  assert.deepEqual(plan.deps.map((d) => d.id).sort(), ['p1', 'p2'], 'the views that hang on b1, however deep');
  assert.deepEqual(plan.pins.map((d) => d.id), ['k1']);
  assert.ok(!plan.ids.has('k1') && plan.ids.has('k2') && plan.ids.has('p1') && plan.ids.has('b1'));
  assert.deepEqual(plan.hide.map((x) => x.labelId), ['n:x1']);
  // one picked with its child: the child is not a dependent to ask about
  assert.deepEqual(SO.deletionOf(sh, ['b1', 'p1', 'p2'], itemsOf(sh)).deps, []);
  assert.deepEqual(SO.attachedTo(sh, ['b1'], plan.ids), [{ id: 'd1', kind: 'dimension' }], 'a dimension on it');
  assert.deepEqual(SO.attachedTo(sh, ['v1']).map((x) => x.id).sort(), ['d2', 'k3', 'n2']);
  SO.applyDeletion(sh, plan);
  assert.deepEqual(sh.views.map((v) => v.id), ['v1']);
  assert.deepEqual(sh.dims.map((d) => d.id), ['d2'], 'the dimension on a view that went is gone');
  assert.deepEqual(sh.drafts.map((d) => d.id), ['k1', 'k3'], 'the pinned stays, k2 deleted');
  assert.equal(sh.views[0].plabels['n:x1'].hide, true, 'the label is hidden, not deleted');
  assert.equal(sh.notes.length, 2);
  assert.equal(sh.clouds.length, 1);
});

test('delete a plan: what hangs on it goes; a hidden label comes back with show hidden labels, keeping where it was moved', () => {
  const sh = loaded();
  sh.views[3].plabels = { 'n:a': { at: [1, 2], hide: true }, 'n:b': { hide: true }, 'n:c': { rot: 90 } };
  SO.showHiddenLabels(sh.views[3]);
  assert.deepEqual(sh.views[3].plabels, { 'n:a': { at: [1, 2] }, 'n:c': { rot: 90 } });
  SO.applyDeletion(sh, SO.deletionOf(sh, ['v1'], itemsOf(sh)));
  assert.deepEqual(sh.dims.map((d) => d.id), ['d1']);
  assert.deepEqual(sh.notes.map((n) => n.id), ['n1']);
  assert.deepEqual(sh.drafts.map((d) => d.id), ['k1', 'k2']);
});

test('a sheet: counted, deleted by index (the shown one follows), added with its title', () => {
  const dw = newDrawing({});
  assert.equal(SO.sheetCount(dw.sheets[0]), 0);
  assert.equal(SO.sheetCount(loaded()), 13, 'every list of the sheet: 4 views, 2 dims, 2 notes, a table, a cloud, 3 drafts');
  const s2 = SO.addSheetTo(dw, { name: 'Roof', title: 'ROOF PLAN', dwgNo: 'SD-102' });
  SO.addSheetTo(dw);
  assert.equal(dw.sheets.length, 3);
  assert.equal(s2.name, 'Roof');
  assert.deepEqual(s2.title, { title: 'ROOF PLAN', dwgNo: 'SD-102' });
  assert.equal(dw.sheets[2].name, 'Sheet 3');
  assert.equal(dw.sheets[2].title, undefined);
  assert.equal(SO.deleteSheetAt(dw, 0, 2), 1, 'a sheet before the shown one went: the index moves');
  assert.equal(SO.deleteSheetAt(dw, 1, 1), 0, 'the shown one at the end went: the one before');
  assert.equal(dw.sheets.length, 1);
});

test('title fields: a shop drawing\'s title and number are the sheet\'s, the job\'s fields the drawing\'s; the person\'s stay out', () => {
  const dw = newDrawing({ project: 'MADE-UP JOB', size: 'ARCH-E', orient: 'portrait' });
  dw.shop = true;
  dw.sheets = [newSheet(1)];
  dw.sheets[0].title = { title: 'OLD', dwgNo: 'SD-101' };
  const changed = SO.setTitleFields(dw, dw.sheets[0], { title: ' LEVEL 1 DUCTWORK ', dwg_no: 'SD-101', project: 'OWNER\n JOB \nCITY', job_number: 'J-9', drawn: 'XX' });
  assert.deepEqual(changed, ['title', 'project', 'job_number', 'drawn'], 'the number is as it was');
  assert.deepEqual(dw.sheets[0].title, { title: 'LEVEL 1 DUCTWORK', dwgNo: 'SD-101' });
  assert.equal(dw.title.project, 'OWNER\nJOB\nCITY');
  assert.equal(dw.title.code, 'J-9');
  assert.deepEqual(SO.titleOf(dw, dw.sheets[0]), { title: 'LEVEL 1 DUCTWORK', dwg_no: 'SD-101', project: 'OWNER\nJOB\nCITY', job_number: 'J-9', drawn: 'XX', date: dw.title.date });
  // not a shop drawing: the drawing's fields, unless the sheet has its own
  const part = newDrawing({});
  assert.deepEqual(SO.setTitleFields(part, part.sheets[0], { title: 'BRACKET' }), ['title']);
  assert.equal(part.title.title, 'BRACKET');
  part.sheets[0].title = { title: 'OWN' };
  SO.setTitleFields(part, part.sheets[0], { title: 'BRACKET 2' });
  assert.equal(part.sheets[0].title.title, 'BRACKET 2');
  assert.equal(part.title.title, 'BRACKET');
  for (const k of ['approved', 'checked', 'trades', 'revisions', 'rev', 'notes']) assert.ok(SO.PERSON_FIELDS.includes(k), `${k} is the person's`);
  assert.deepEqual(Object.keys(SO.TITLE_FIELDS), ['title', 'dwg_no', 'project', 'job_number', 'drawn', 'date']);
});

// ───────────────────────────── duct plan views ─────────────────────────────

test('a duct plan view: the scale given, another plan\'s, or the biggest that fits; placed by its middle', () => {
  const dw = newDrawing({ size: 'ARCH-E', orient: 'portrait' });
  dw.titleBlock = checkLayout(SHOP_SHEETS.bottom.titleBlock);
  const area = SO.areaOf(dw, dw.sheets[0]);
  assert.ok(area.w > 30 && area.h > 30 && area.y + area.h <= dw.h);
  const whole = [0, 0, 3600, 2400]; // 300 x 200 ft
  assert.equal(SO.fitShopScale(whole, area), 1 / 96, '1/4" would be 75 in wide: it goes on 1/8"');
  assert.equal(SO.fitShopScale([0, 0, 240, 120], area), 1 / 24, 'a small job takes the biggest scale');
  assert.equal(SO.fitShopScale([0, 0, 1e6, 1e6], area), 1 / 96, 'too big for any: the smallest');
  const v = SO.planViewRecord({ dw, sheet: dw.sheets[0], whole, hasSheet: true });
  assert.equal(v.scale, 1 / 96);
  assert.deepEqual(v.at, [0, 0]);
  assert.ok(!('bg' in v));
  assert.equal(SO.planViewRecord({ dw, sheet: dw.sheets[0], whole, hasSheet: false }).bg, 'none', 'no sheet under it: no background');
  assert.equal(SO.planViewRecord({ dw, sheet: dw.sheets[0], whole, hasSheet: true, scale: 1 / 48, label: 'MY PLAN' }).label, 'MY PLAN');
  dw.sheets[0].views.push(planView({ scale: 1 / 32 }));
  assert.equal(SO.planViewRecord({ dw, sheet: dw.sheets[0], whole, hasSheet: true }).scale, 1 / 32, 'the drawing\'s other plan\'s scale');
  const at = SO.planAt(area);
  assert.ok(at[0] > 17 && at[0] < 19 && at[1] < area.y + area.h);
  SO.placePlanView(v, at, [1800, 1200]);
  assert.deepEqual(v.ref2, [1800, 1200]);
  assert.deepEqual(v.at, at);
});

test('edit view: what is given changes, the rest stays; labels hidden come back', () => {
  const v = planView({ detailLevel: 'fine', bg: 'back', bgGroups: ['wall'], match: [{ side: 'right', sheet: 's2' }], matchOff: true, labels: false, plabels: { 'n:a': { hide: true } } });
  SO.applyPlanEdit(v, { detail: 'medium', bg: 'sheet', groups: ['wall', 'door', 'window', 'fixture', 'other', 'grid', 'room', 'text', 'dim'], matchLines: true, labels: true, unhide: true });
  for (const k of ['detailLevel', 'bg', 'bgGroups', 'matchOff', 'labels', 'plabels']) assert.ok(!(k in v) || k === 'plabels', `${k} back to its default`);
  assert.deepEqual(v.plabels, {}, 'the hidden label is shown again');
  SO.applyPlanEdit(v, { detail: 'coarse', scale: 1 / 96 });
  assert.equal(v.detailLevel, 'coarse');
  assert.equal(v.scale, 1 / 96);
  SO.applyPlanEdit(v, { labels: false, matchLines: false, groups: ['wall'], bg: 'none' });
  assert.deepEqual([v.labels, v.matchOff, v.bgGroups, v.bg, v.detailLevel], [false, true, ['wall'], 'none', 'coarse']);
  SO.applyPlanEdit(v, {});
  assert.equal(v.bg, 'none', 'nothing given: nothing changes');
});

// ───────────────────────────── what read and check answer ─────────────────────────────

test('paging: offset and limit clamped, a page and where the next one starts', () => {
  assert.deepEqual(SO.pageArgs(undefined, undefined), { offset: 0, limit: 25 });
  assert.deepEqual(SO.pageArgs(-3, 0), { offset: 0, limit: 25 });
  assert.deepEqual(SO.pageArgs(10, 500), { offset: 10, limit: 100 });
  assert.deepEqual(SO.pageArgs('4', '7'), { offset: 4, limit: 7 });
  const list = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(SO.page(list, 0, 4), { items: [0, 1, 2, 3], total: 10, next: 4 });
  assert.deepEqual(SO.page(list, 8, 4), { items: [8, 9], total: 10, next: null });
  assert.deepEqual(SO.page(list, 20, 4), { items: [], total: 10, next: null });
});

test('read\'s rows: a piece with its number and heights, a plan view with its crop and settings', () => {
  const pieces = piecesOfJob(jobOf({ runs: [MAIN] }));
  const st = pieces.find((p) => p.kind === 'straight');
  const row = SO.pieceRow(st, 7);
  assert.equal(row.id, st.id);
  assert.equal(row.run, 'M');
  assert.equal(row.kind, 'straight');
  assert.equal(row.size, '24x12');
  assert.equal(row.number, 7);
  assert.equal(row.length_in, 60);
  assert.ok(row.top_in > row.bottom_in && row.made_in_shop === true);
  assert.equal(row.at_plan.length, 2);
  assert.equal(SO.pieceRow(st, undefined).number, null);
  const sh = newSheet(1);
  const v = planView({ crop: [0, 0, 100, 50], detailLevel: 'coarse', bg: 'none', match: [{ side: 'left', sheet: 's' }], plabels: { a: { hide: true }, b: { rot: 90 } } });
  sh.views.push(v);
  const vr = SO.viewRow(sh, v, { bbox: [0, 0, 100, 50], whole: [-60, -60, 500, 200] });
  assert.equal(vr.scale, '1/4" = 1\'-0"');
  assert.ok(Math.abs(vr.scale_number - 1 / 48) < 1e-6);
  assert.deepEqual(vr.crop_plan, [0, 0, 100, 50]);
  assert.deepEqual(vr.whole_plan, [-60, -60, 500, 200]);
  assert.equal(vr.detail, 'coarse');
  assert.equal(vr.background, 'none');
  assert.equal(vr.hidden_labels, 1);
  assert.deepEqual(vr.match_lines, { count: 1, on: true });
  assert.equal(vr.labels_on, true);
  assert.equal(vr.error, null);
  assert.equal(SO.viewRow(sh, v, { error: 'no takeoff' }).error, 'no takeoff');
  assert.equal(SO.viewRow(sh, { id: 'b', type: 'base', scale: 1 / 2, at: [1, 1], label: 'FRONT' }, undefined).crop_plan, undefined, 'a model view has no plan fields');
});

test('the check\'s problems: named severities, a sheet filter, counts and pages', () => {
  const job = jobOf({ runs: [MAIN] });
  const model = buildModel(job, { standards: STD });
  const pieces = shopPieces(model, job, { standards: STD });
  const sheets = [
    { id: 's1', name: 'SD-101', views: [{ id: 'v1', box: [-10, -100, 250, 100], labelsOn: true, labels: [], crowded: 0, plabels: {} }] },
    { id: 's2', name: 'SD-102', views: [{ id: 'v2', box: [250, -100, 500, 100], labelsOn: false, labels: [], crowded: 0, plabels: {} }] },
  ];
  const dw = twoSheets();
  const out = sheetChecks({ job, model, standards: STD, pieces, sheets, numbers: drawingNumbers(dw, pieces), gauges: {}, pressureOf: () => null, takeoff: runChecks(job, model, { standards: STD }) });
  const names = new Map(sheets.map((s) => [s.id, s.name]));
  const all = SO.problemRows(out, { names });
  assert.ok(all.total >= 2, 'labels off on the second plan, open ends');
  assert.equal(all.counts.error + all.counts.warning + all.counts.note, all.total);
  const labelsOff = all.problems.find((p) => p.key === 'labelsoff:v2');
  assert.equal(labelsOff.severity, 'note');
  assert.equal(labelsOff.sheet, 'SD-102');
  assert.equal(labelsOff.sheet_id, 's2');
  assert.deepEqual(labelsOff.fix, { do: 'labelsOn', label: 'Turn Labels On' });
  const only = SO.problemRows(out, { sheetId: 's1', names });
  assert.ok(only.problems.every((p) => p.sheet_id === 's1'), 'only that sheet\'s');
  assert.ok(!only.problems.some((p) => p.key === 'labelsoff:v2'));
  const paged = SO.problemRows(out, { names, offset: 0, limit: 1 });
  assert.equal(paged.problems.length, 1);
  assert.equal(paged.next_offset, 1);
  assert.equal(paged.total, all.total);
  assert.equal(SO.problemRows(out, { names, offset: all.total - 1, limit: 5 }).next_offset, null);
  assert.deepEqual(SO.problemRows(null).problems, [], 'no check: nothing');
});

test('numberSheets and the boxes it reads still work as the commands left them (a plan with labels off has no box)', () => {
  const pieces = piecesOfJob(jobOf({ runs: [MAIN] }));
  const dw = twoSheets();
  dw.sheets[1].views[0].labels = false;
  assert.deepEqual(sheetBoxes(dw).map((s) => s.boxes.length), [1, 0]);
  const nos = numberSheets(pieces, sheetBoxes(dw), {});
  assert.ok(Object.keys(nos.s1).length > 0 && Object.keys(nos.s2).length === 0);
});
