// Export layouts of your own (0.35.0): the takeoff CSV with your top lines, sections, columns, their order and names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { standardLayout, checkLayout, layoutFields, layoutCsv, fieldStart, layoutFileName, SECTIONS } from '../src/jdtakeoff/engine/exportlayout.js';
import { takeoffTables, takeoffCsv } from '../src/jdtakeoff/engine/exports.js';
import { readSet } from '../src/jdtakeoff/engine/index.js';

const small = { sheets: [{ n: 1, number: 'M-101', title: 'PLAN', kind: 'plan', fonts: [] }], schedules: [{ title: 'GRILLES', sheet: 'M-601', columns: [{ key: 'a', header: 'TAG' }], rows: [{ cells: { a: '=G1' } }] }], plans: [], flags: ['a note'] };

test('checkLayout: unknown sections and columns dropped, missing ones added switched off, order kept', () => {
  assert.equal(checkLayout(null), null);
  const l = checkLayout({ title: ['A'], sections: [{ key: 'runs', columns: [{ key: 'size', label: 'SIZE' }, { key: 'bogus' }] }, { key: 'nope' }] });
  assert.equal(l.sections[0].key, 'runs');
  assert.deepEqual(l.sections[0].columns.slice(0, 2).map((c) => [c.key, c.label, c.on]), [['size', 'SIZE', true], ['id', 'Run', false]]);
  assert.equal(l.sections.length, SECTIONS.length);
  assert.ok(l.sections.slice(1).every((s) => !s.on));
});

test('fill-ins: from the top lines, the sections switched on and the file name; [Job Name] starts as the set', () => {
  const l = checkLayout({ title: ['[Job Name] TAKEOFF', 'By [Estimator] on [Date]'], fileName: '[Job Name] - [Bid No]', sections: [{ key: 'sheets', title: 'SHEETS FOR [Client]' }, { key: 'notes', on: false, title: '[Hidden]' }] });
  assert.deepEqual(layoutFields(l), ['Job Name', 'Estimator', 'Date', 'Client', 'Bid No']);
  assert.equal(fieldStart('Job Name', { set: 'Big Job.pdf' }), 'Big Job');
  assert.match(fieldStart('Date'), /^\d\d\/\d\d\/\d{4}$/);
  assert.equal(layoutFileName(l, { 'Job Name': 'JOB 1042', 'Bid No': '7/1' }), 'JOB 1042 - 7-1.csv');
  assert.equal(layoutFileName({ fileName: '' }, {}, 'Set.pdf'), 'Set takeoff.csv');
});

test('a small layout: top lines, the sheets with two columns renamed and reordered, formulas kept as text', () => {
  const l = checkLayout({ title: ['[Job Name] TAKEOFF', ''], sections: [
    { key: 'sheets', title: 'DRAWINGS', columns: [{ key: 'title', label: 'Name' }, { key: 'sheet', label: 'No.' }] },
    { key: 'schedules' }, { key: 'notes', title: 'REMARKS' }] });
  const csv = layoutCsv(small, l, { 'Job Name': 'JOB 1042' });
  assert.equal(csv, ['JOB 1042 TAKEOFF', '', 'DRAWINGS', 'Name,No.', 'PLAN,M-101', '', 'GRILLES (M-601)', 'TAG', "'=G1", '', 'REMARKS', 'a note', ''].join('\r\n'));
});

test('the standard CSV is written from the same tables (one source)', () => {
  const T = takeoffTables(small);
  assert.deepEqual(T.sheets.rows, [{ page: 1, sheet: 'M-101', title: 'PLAN', kind: 'plan', text: 'text layer' }]);
  assert.ok(takeoffCsv(small).startsWith('AlmostTakeoff '));
});

test('a real set in a layout: plan view sections under each plan view, in the layout\'s order and columns', async () => {
  const r = await readSet(new Uint8Array(fs.readFileSync(new URL('./fixtures/jdtakeoff/sample-set.pdf', import.meta.url))), { pdfjs });
  try {
    const l = standardLayout();
    l.sections = [l.sections.find((s) => s.key === 'runs'), l.sections.find((s) => s.key === 'devices')];
    l.sections[0].columns = [{ key: 'size', label: 'SIZE', on: true }, { key: 'length', label: 'FEET', on: true }];
    l.sections[1].title = 'GRILLES & DIFFUSERS';
    const csv = layoutCsv(r, l, { 'Job Name': 'JOB 2075' }, { file: 'sample-set.pdf' });
    const lines = csv.split('\r\n');
    assert.equal(lines[0], 'JOB 2075 TAKEOFF');
    const at = lines.indexOf('DUCT RUNS');
    assert.ok(at > 0 && lines[at + 1] === 'SIZE,FEET', lines.slice(0, 12).join(' | '));
    assert.ok(lines.indexOf('GRILLES & DIFFUSERS') > at, 'devices after runs, as the layout has them');
    assert.ok(!lines.includes('SHEETS') && !lines.includes('ROOMS'));
    assert.ok(lines.some((x) => /VAV-1|^[A-Z]-?\d/.test(x)));
  } finally { await r.close?.(); }
});
