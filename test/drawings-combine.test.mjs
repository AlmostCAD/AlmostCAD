// One drawing per design (0.28): an older design's drawings, one per part, are read as the sheets of one drawing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineDrawings } from '../src/drawings/combine.js';
import { newDrawing, newSheet, titleFields, buildSheet, sheetHeading, headingOf } from '../src/drawings/model.js';
import { Doc } from '../src/doc/document.js';

/** A part's drawing the way create_drawing made them before 0.28: one sheet, the part's bodies, its own title and heading. */
function partDrawing(name, body, extra = {}) {
  const d = newDrawing({ name, bodies: [body], project: 'BRACKET', title: name, heading: null });
  d.open = true;
  d.sheets[0].views.push({ id: `v-${body}`, type: 'base', orient: 'front', scale: 0.5, at: [5, 5], label: 'FRONT VIEW' });
  return Object.assign(d, extra);
}

test('a design with one drawing (or none) is handed back as it is', () => {
  const one = [partDrawing('Plate', 'b1')];
  assert.equal(combineDrawings(one, 'Rack').drawings, one);
  assert.equal(combineDrawings([], 'Rack').combined, 0);
  assert.equal(combineDrawings(undefined, 'Rack').drawings, undefined);
});

test('part drawings become the sheets of one drawing, each keeping its title block, heading and bodies', () => {
  const ds = [partDrawing('Side plate A', 'b1'), partDrawing('Side plate B', 'b2'), partDrawing('Hinge pin', 'b3')];
  ds[1].open = false;
  const r = combineDrawings(ds, 'Rack cart');
  assert.equal(r.combined, 2);
  assert.equal(r.drawings.length, 1);
  const dw = r.drawings[0];
  assert.equal(dw.name, 'Rack cart Drawing');
  assert.equal(dw.id, ds[0].id, 'the first drawing\'s id stays (what pointed at it still finds it)');
  assert.equal(dw.open, true);
  assert.equal(dw.bodies, null);
  assert.deepEqual(dw.sheets.map((s) => s.name), ['Side plate A', 'Side plate B', 'Hinge pin']);
  assert.deepEqual(dw.sheets.map((s) => s.bodies), [['b1'], ['b2'], ['b3']]);
  assert.deepEqual(dw.sheets.map((s) => s.heading), ['BRACKET SIDE PLATE A', 'BRACKET SIDE PLATE B', 'BRACKET HINGE PIN']);
  // the title block of sheet 2 is its own drawing's, and SHEET counts the whole set
  const tf = titleFields(dw, 1);
  assert.equal(tf.title, 'Side plate B');
  assert.equal(tf.sheet, '2/3');
  assert.equal(sheetHeading(dw, dw.sheets[2]), 'BRACKET HINGE PIN');
  // the old drawings are untouched (the reader copies)
  assert.equal(ds[1].sheets[0].bodies, undefined);
});

test('a drawing of several sheets keeps them, named after the drawing and the sheet', () => {
  const a = partDrawing('Frame', 'b1');
  a.sheets.push({ ...newSheet(2), name: 'Sheet 2' });
  const r = combineDrawings([a, partDrawing('Cap', 'b2')], 'Cart');
  assert.deepEqual(r.drawings[0].sheets.map((s) => s.name), ['Frame Sheet 1', 'Frame Sheet 2', 'Cap']);
});

test('drawings of another paper size or style stay drawings of their own', () => {
  const a = partDrawing('Plate', 'b1');
  const b = partDrawing('Tube', 'b2', { style: { ...partDrawing('x', 'y').style, dim: 'in' } });
  const c = partDrawing('Pin', 'b3');
  const r = combineDrawings([a, b, c], 'Cart');
  assert.equal(r.combined, 1);
  assert.deepEqual(r.drawings.map((d) => d.name), ['Cart Drawing', 'Tube']);
  assert.deepEqual(r.drawings[0].sheets.map((s) => s.name), ['Plate', 'Pin']);
  // nothing to combine with the first: as it is
  assert.equal(combineDrawings([b, a], 'Cart').combined, 0);
});

test('section and detail letters two drawings both used are lettered again on the later sheet', () => {
  const a = partDrawing('Plate', 'b1');
  a.sheets[0].views.push({ id: 's1', type: 'section', parent: 'v-b1', section: { a: [0, 0], b: [1, 0], toward: 1, letter: 'A' }, at: [9, 5], label: 'SECTION A-A' });
  const b = partDrawing('Tube', 'b2');
  b.sheets[0].views.push({ id: 's2', type: 'section', parent: 'v-b2', section: { a: [0, 0], b: [1, 0], toward: 1, letter: 'A' }, at: [9, 5], label: 'SECTION A-A' });
  b.sheets[0].views.push({ id: 'd2', type: 'detail', parent: 'v-b2', detail: { c: [0, 0], r: 1, letter: 'B' }, at: [12, 5], scale: 1, label: null });
  const dw = combineDrawings([a, b], 'Cart').drawings[0];
  const s2 = dw.sheets[1].views.find((v) => v.id === 's2');
  assert.equal(s2.section.letter, 'C', 'A is sheet 1\'s and B this sheet\'s detail: the next free one');
  assert.equal(s2.label, 'SECTION C-C');
  const d2 = dw.sheets[1].views.find((v) => v.id === 'd2');
  assert.equal(d2.detail.letter, 'B', 'a letter only this sheet uses stays');
  assert.equal(dw.sheets[0].views.find((v) => v.id === 's1').section.letter, 'A', 'the first sheet keeps its letters');
});

test('a sheet model takes the sheet\'s own heading and title block', () => {
  const dw = combineDrawings([partDrawing('Plate', 'b1'), partDrawing('Tube', 'b2')], 'Cart').drawings[0];
  const m = buildSheet(dw, 1, { views: new Map() });
  assert.equal(m.heading, 'BRACKET TUBE');
  assert.equal(m.title.title, 'Tube');
  assert.equal(m.title.sheet, '2/2');
});

test('opening a design file combines its drawings (Doc reads it so); saving keeps one drawing', () => {
  const data = new Doc().data;
  data.name = 'Push frame';
  data.drawings = [partDrawing('End plate A', 'b1'), partDrawing('End plate B', 'b2')];
  const doc = Doc.parse(JSON.stringify(data));
  assert.equal(doc.data.drawings.length, 1);
  assert.equal(doc.data.drawings[0].sheets.length, 2);
  const again = Doc.parse(doc.serialize());
  assert.equal(again.data.drawings.length, 1);
  assert.deepEqual(again.data.drawings[0].sheets.map((s) => s.name), ['End plate A', 'End plate B']);
});

test('headingOf writes PROJECT TITLE in capitals', () => {
  assert.equal(headingOf('job 1042', 'skid'), 'JOB 1042 SKID');
  assert.equal(headingOf('', 'skid'), 'SKID');
});
