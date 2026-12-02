// Drawing templates (0.35.0): a title block of your own (titleblock.js) and the template's data (drawtemplate.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STANDARD, checkLayout, cellRects, cellAt, customFields, splitAcross, splitDown, addColumn, removeCell, setCell } from '../src/drawings/titleblock.js';
import { titleBlockLayout, titleBlockRect, renderSheetSVG, drawingArea } from '../src/drawings/render.js';
import { templateFromDrawing, templateFields, applyTemplate, fieldDefault } from '../src/drawings/drawtemplate.js';
import { newDrawing, buildSheet } from '../src/drawings/model.js';

const T = { project: 'JOB 1042', title: 'FAN SKID', approved: 'A', checked: 'C', drawn: 'D', date: '1/2/2026', size: 'B', code: 'X', dwgNo: '9', rev: 'R', scale: '1:4', weight: '', sheet: '1/1', company: 'SHOP', logo: '' };
const box = (r) => [r.x, r.y, r.w, r.h].map((v) => Math.round(v * 1e6) / 1e6);

test('the standard layout draws the same cells as the standard title block', () => {
  const tb = titleBlockRect({ w: 17, h: 11 });
  const a = titleBlockLayout(tb, T).filter((i) => i.kind === 'cell');
  const b = titleBlockLayout(tb, T, STANDARD).filter((i) => i.kind === 'cell');
  assert.deepEqual(b.map((i) => i.label), a.map((i) => i.label));
  assert.deepEqual(b.map((i) => box(i.rect)), a.map((i) => box(i.rect)));
  assert.deepEqual(b.map((i) => i.texts.slice(1).map((t) => t.text)), a.map((i) => i.texts.slice(1).map((t) => t.text)));
  assert.ok(titleBlockLayout(tb, T, STANDARD).some((i) => i.kind === 'company'));
});

test('checkLayout: cleaned, unknown fields made fixed words, sizes kept in range; null when not a layout', () => {
  assert.equal(checkLayout(null), null);
  assert.equal(checkLayout({ cols: [] }), null);
  const l = checkLayout({ w: 99, h: 0.1, cols: [{ w: 1, rows: [{ h: 1, cells: [{ field: 'nope' }, { field: 'custom' }] }] }] });
  assert.equal(l.w, 47.25, '(0.64.0) a strip across a 48" sheet at the most');
  assert.equal(l.h, 0.5);
  assert.equal(l.cols[0].rows[0].cells[0].field, 'text');
  assert.equal(l.cols[0].rows[0].cells[1].name, 'FIELD');
});

test('editing: split across / down, a column, delete, a cell set to a field of your own with a width in inches', () => {
  const rect = { x: 0, y: 0, w: 7.5, h: 1.6 };
  let l = checkLayout(STANDARD);
  l = splitAcross(l, [0, 0, 0]);
  assert.equal(l.cols[0].rows[0].cells.length, 2);
  l = splitDown(l, [1, 0, 0]);
  assert.equal(l.cols[1].rows.length, 2);
  l = addColumn(l, [2, 0, 0], 'right');
  assert.equal(l.cols.length, 4);
  l = setCell(l, [0, 0, 1], { field: 'custom', name: 'PO NUMBER', w: 1.5 }, rect);
  const r = cellRects(l, rect).find((c) => c.path.join() === '0,0,1');
  assert.ok(Math.abs(r.rect.w - 1.5) < 1e-9, r.rect.w);
  assert.deepEqual(customFields(l), ['PO NUMBER']);
  assert.deepEqual(cellAt(l, rect, r.rect.x + 0.1, r.rect.y + 0.1), [0, 0, 1]);
  l = setCell(l, [0, 0, 1], { colW: 3 }, rect);
  assert.ok(Math.abs((7.5 * l.cols[0].w) / l.cols.reduce((s, c) => s + c.w, 0) - 3) < 1e-9);
  l = removeCell(l, [3, 0, 0]);
  assert.equal(l.cols.length, 3);
  // the last cell stays
  const one = checkLayout({ cols: [{ rows: [{ cells: [{ field: 'title' }] }] }] });
  assert.equal(removeCell(one, [0, 0, 0]), one);
});

test('a drawing with its own title block: the block is drawn, its size moves the drawing area, your own field shows', () => {
  const dw = newDrawing({ project: 'JOB 1042', title: 'FAN SKID' });
  dw.titleBlock = checkLayout({ w: 6, h: 2, cols: [{ w: 1, rows: [{ h: 1, cells: [{ field: 'title' }, { field: 'custom', name: 'PO NUMBER' }] }, { h: 1, cells: [{ field: 'logo' }] }] }] });
  dw.title.custom = { 'PO NUMBER': '4471' };
  const m = buildSheet(dw, 0, { views: new Map() });
  assert.equal(m.title.custom['PO NUMBER'], '4471');
  const svg = renderSheetSVG(m);
  assert.ok(svg.includes('PO NUMBER') && svg.includes('4471') && svg.includes('FAN SKID'));
  const tb = titleBlockRect(m);
  assert.deepEqual([tb.w, tb.h], [6, 2]);
  assert.ok(Math.abs(drawingArea(m).y + drawingArea(m).h - tb.y) < 1e-9);
});

test('a template from a drawing and a new drawing from it: settings, title block, names, notes, fill-ins', () => {
  const dw = newDrawing({ size: 'D', style: { dim: 'in', denom: 32 } });
  dw.titleBlock = checkLayout({ cols: [{ rows: [{ cells: [{ field: 'project' }, { field: 'custom', name: 'CUSTOMER' }] }] }] });
  Object.assign(dw.title, { drawn: 'JD', checked: '[Checker]', project: 'NOT KEPT' });
  dw.title.custom = { CUSTOMER: 'ACME' };
  const sh = dw.sheets[0];
  sh.views.push({ id: 'b', type: 'base', orient: 'top', style: 'visible' }, { id: 'p', type: 'projected', parent: 'b', side: 'right' });
  sh.notes.push({ id: 'n1', at: [1, 2], text: 'GENERAL NOTES: [Gauge] GA', size: 0.125 }, { id: 'n2', view: 'b', off: [0, 0], text: 'ON A VIEW' });
  const data = templateFromDrawing(dw, sh, { notes: true, heading: '[Project] SHOP DRAWING' });
  assert.equal(data.size, 'D');
  assert.equal(data.style.denom, 32);
  assert.deepEqual(data.title, { drawn: 'JD', checked: '[Checker]' });
  assert.deepEqual(data.custom, { CUSTOMER: 'ACME' });
  assert.deepEqual(data.views, { orient: 'top', top: false, side: true, iso: false, style: 'visible', parts: false });
  assert.deepEqual(data.notes.map((n) => n.text), ['GENERAL NOTES: [Gauge] GA']);
  assert.deepEqual(templateFields(data), ['CUSTOMER', 'Checker', 'Gauge']);
  assert.equal(fieldDefault(data, 'CUSTOMER'), 'ACME');
  const a = applyTemplate(data, { Project: 'JOB 2075', CUSTOMER: 'BETA', Gauge: '22', Checker: '' });
  assert.equal(a.w, 34);
  assert.equal(a.heading, 'JOB 2075 SHOP DRAWING');
  assert.equal(a.title.checked, '[Checker]');
  assert.deepEqual(a.title.custom, { CUSTOMER: 'BETA' });
  assert.equal(a.notes[0].text, 'GENERAL NOTES: 22 GA');
  assert.ok(a.notes[0].id && a.notes[0].id !== 'n1');
});

test('a fill-in and a field of your own with the same word are one box, whatever the capitals', () => {
  const data = { titleBlock: checkLayout({ cols: [{ rows: [{ cells: [{ field: 'custom', name: 'CUSTOMER' }] }] }] }), notes: [{ at: [1, 1], text: 'FOR [Customer]' }], title: {} };
  assert.deepEqual(templateFields(data), ['CUSTOMER']);
  const a = applyTemplate(data, { CUSTOMER: 'ACME' });
  assert.equal(a.notes[0].text, 'FOR ACME');
  assert.equal(a.title.custom.CUSTOMER, 'ACME');
});

test('[Project] in a heading or a note with New Drawing\'s Project box left empty prints nothing, not [Project]', () => {
  const a = applyTemplate({ heading: '[Project] SHOP DRAWING', notes: [{ at: [1, 1], text: 'JOB: [Project]' }], title: {} }, { Project: '', Title: '' });
  assert.equal(a.heading, 'SHOP DRAWING');
  assert.equal(a.notes[0].text, 'JOB:');
});
