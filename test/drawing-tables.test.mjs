// A shop drawing's tables (0.66.0): the duct construction and leakage table (rows from the takeoff's systems with
// SMACNA's pressure classes when a design names none and Table 1-1's seal classes, leakage classes and test pressures
// left for the specification), the label legend, the sheet's piece list, and how they are drawn (a group header over
// three columns, header words on two lines, a note under the frame, a piece number's ring) in the SVG and the DXF.
// Made-up takeoffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces, numberSheets } from '../src/drawings/shoppieces.js';
import {
  constructionRows, constructionTable, legendRows, legendTable, pieceListRows, pieceListTable, sealClassFor, pressureValue, pressureWords, PRESSURE_CLASSES,
} from '../src/drawings/shoptables.js';
import { tableLayout, tableSize, renderSheetSVG } from '../src/drawings/render.js';
import { buildSheet, newDrawing, newSheet } from '../src/drawings/model.js';
import { sheetToDXF } from '../src/drawings/dxf.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const run = (id, sys, extra = {}) => ({ id, sys, pts: [[0, 0], [20, 0]], sizes: [[12, 10]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' }, ...extra });

test('SMACNA: the seven pressure classes, Table 1-1\'s seal classes, the classes written and read back', () => {
  assert.deepEqual(PRESSURE_CLASSES, [0.5, 1, 2, 3, 4, 6, 10]);
  assert.equal(sealClassFor(10), 'A');
  assert.equal(sealClassFor(4), 'A');
  assert.equal(sealClassFor(-4), 'A');
  assert.equal(sealClassFor(3), 'B');
  assert.equal(sealClassFor(2), 'C');
  assert.equal(sealClassFor(1), '');
  assert.equal(sealClassFor(0.5), '');
  // a VAV system's 1/2 and 1 in. wg duct upstream of the boxes: Seal Class C (Table 1-1's note)
  assert.equal(sealClassFor(1, { upstreamOfBoxes: true }), 'C');
  assert.equal(sealClassFor(0.5, { upstreamOfBoxes: true }), 'C');
  for (const v of [0.5, 1, 2, 4, -1, -2, 10]) assert.equal(pressureValue(pressureWords(v)), v, pressureWords(v));
  assert.equal(pressureWords(0.5), '1/2" W.C.');
  assert.equal(pressureWords(-1), '-1" W.C.');
  assert.equal(pressureValue('±2" W.C.'), 2);
  assert.equal(pressureValue('4 in. wg'), 4);
  assert.ok(Number.isNaN(pressureValue('N/A')));
});

test('the construction table\'s rows: a row a duct system of the takeoff, SMACNA\'s classes when the design names none, the rest for the specification', () => {
  // supply with a VAV box, return, exhaust and outside air (listed out of order)
  const job = jobOf({
    vavs: [{ tag: 'VAV-1', xy: [5, 0] }],
    runs: [run('R', 'RA'), run('S1', 'SA', { end: { k: 'vav_in', tag: 'VAV-1' } }), run('E', 'EA'), run('O', 'OA'), run('S2', 'SA', { start: { k: 'vav_out', tag: 'VAV-1' } })],
  });
  const rows = constructionRows(job);
  assert.deepEqual(rows.map((r) => r.system), ['OUTSIDE AIR DUCTWORK', 'SUPPLY UPSTREAM OF VAV BOXES', 'SUPPLY DOWNSTREAM OF VAV BOXES', 'RETURN DUCTWORK', 'EXHAUST DUCTWORK']);
  // 2 in. wg between the fan and the boxes, 1 in. wg for all other duct (S1.4); negative for duct the fan draws from
  assert.deepEqual(rows.map((r) => r.pressure), ['-1" W.C.', '2" W.C.', '1" W.C.', '-1" W.C.', '-1" W.C.']);
  assert.deepEqual(rows.map((r) => r.seal), ['', 'C', '', '', '']);
  // leakage classes and test pressures: only from the specification
  assert.ok(rows.every((r) => r.rect === '' && r.round === '' && r.oval === '' && r.test === ''));
  // no boxes: one supply row
  const plain = constructionRows(jobOf({ runs: [run('S', 'SA'), run('T', 'TA')] }));
  assert.deepEqual(plain.map((r) => [r.system, r.pressure]), [['SUPPLY DUCTWORK', '1" W.C.'], ['TRANSFER AIR DUCTWORK', '1" W.C.']]);
  // a system the takeoff names itself: a row of its own
  const own = constructionRows(jobOf({ runs: [run('S', 'SA'), run('F', 'EA', { scope: { system: 'Boiler flue' } })] }));
  assert.ok(own.some((r) => r.system === 'BOILER FLUE (EXHAUST)'), own.map((r) => r.system).join(' | '));
  // no takeoff: a supply row to start from
  assert.deepEqual(constructionRows(null).map((r) => r.system), ['SUPPLY DUCTWORK']);
});

test('drawn: the LEAKAGE CLASS header over its three columns, two-line headers, the note under the frame', () => {
  const t = { ...constructionTable({ rows: [{ system: 'SUPPLY UPSTREAM OF VAV BOXES', pressure: '4" W.C.', seal: 'A', rect: '6', round: '3', oval: '3', test: '4" W.C.' }, { system: 'RETURN DUCTWORK', pressure: '±2" W.C.', seal: 'A', rect: '12', round: '6', oval: '6', test: '±2" W.C.' }], note: 'NOTE: TEST IN ACCORDANCE WITH THE SPECIFICATION AND THE SMACNA HVAC AIR DUCT LEAKAGE TEST MANUAL. THIS NOTE IS LONG ENOUGH TO WRAP ONTO A SECOND LINE UNDER THE TABLE.' }), x: 1, y: 2 };
  const T = tableLayout(t);
  const words = T.texts.map((x) => x.text);
  assert.ok(words.includes('DUCT CONSTRUCTION AND LEAKAGE CLASSES') && words.includes('LEAKAGE CLASS'));
  assert.ok(words.includes('PRESSURE') && words.includes('CLASS') && words.includes('RECT.') && words.includes('FLAT OVAL'));
  // the group's words centred over its three columns; RECT. / ROUND / FLAT OVAL in the row under it
  const cols = t.columns;
  const x3 = 1 + cols.slice(0, 3).reduce((s, c) => s + c.w, 0), x6 = x3 + cols[3].w + cols[4].w + cols[5].w;
  const grp = T.texts.find((x) => x.text === 'LEAKAGE CLASS');
  assert.ok(Math.abs(grp.x - (x3 + x6) / 2) < 1e-9);
  const rect = T.texts.find((x) => x.text === 'RECT.');
  assert.ok(rect.y > grp.y + 0.1, 'under its group');
  // a rule under the group across its columns; the rules between its columns start there, the others at the header's top
  const yG = 2 + t.rowH * 2;
  assert.ok(T.grid.some((g) => Math.abs(g[0] - x3) < 1e-9 && Math.abs(g[2] - x6) < 1e-9 && Math.abs(g[1] - yG) < 1e-9 && g[1] === g[3]));
  const xR = x3 + cols[3].w;
  assert.ok(T.grid.some((g) => g[0] === g[2] && Math.abs(g[0] - xR) < 1e-9 && Math.abs(g[1] - yG) < 1e-9));
  assert.ok(T.grid.some((g) => g[0] === g[2] && Math.abs(g[0] - x3) < 1e-9 && Math.abs(g[1] - (2 + t.rowH)) < 1e-9));
  // the note: wrapped, from the frame's left edge, under it; the size counts it
  const notes = T.texts.filter((x) => x.y > 2 + T.frameH);
  assert.ok(notes.length >= 2 && notes.every((x) => x.x === 1 && x.anchor === 'start'));
  assert.ok(T.h > T.frameH && Math.abs(tableSize(t).h - T.h) < 1e-9);
  // the frame: title + two header rows + two rows
  assert.ok(Math.abs(T.frameH - 5 * t.rowH) < 1e-6);
  // a parts list stays as it was (one header row, no note)
  const parts = { x: 0, y: 0, title: 'PARTS LIST', columns: [{ key: 'a', label: 'ITEM', w: 1 }], rows: [{ a: '1' }], rowH: 0.22 };
  const P = tableLayout(parts);
  assert.equal(P.frameH, P.h);
  assert.ok(Math.abs(P.h - 3 * 0.22) < 1e-9);
  assert.equal(P.rings.length, 0);
});

test('the label legend: the words Label Style shows, the piece number in its ring', () => {
  const all = legendRows({});
  assert.ok(all[0].ring && all[0].label === '12');
  for (const w of ['59"', 'T= / B=', 'TU6 / TD6', 'FT / FB / CL', '4"R', 'HEAD', 'VD / FD / SD']) assert.ok(all.some((r) => r.label === w), w);
  const few = legendRows({ numbers: false, heights: false, fittings: false });
  assert.ok(!few.some((r) => r.ring || r.label === 'T= / B=' || r.label === 'HEAD'));
  const T = tableLayout({ ...legendTable({}, {}), x: 0, y: 0 });
  assert.equal(T.rings.length, 1);
  const rg = T.rings[0];
  assert.ok(rg.w > rg.h, 'two figures: a pill');
});

test('the piece list: this sheet\'s numbered pieces in number order (12A after 12), what each is, its size and length', () => {
  const job = jobOf({ runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 12]], sizes: [[16, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }] });
  const P = shopPieces(buildModel(job, { standards: STD }), job, { standards: STD });
  const nos = numberSheets(P, [{ id: 's', boxes: [null] }], {}).s;
  const rows = pieceListRows(P, nos);
  assert.equal(rows.length, Object.keys(nos).length);
  assert.deepEqual(rows.map((r) => Number(r.no)), rows.map((_, i) => i + 1));
  assert.ok(rows.some((r) => r.item === 'STRAIGHT' && r.size === '16x12' && r.len === '60"'));
  assert.ok(rows.some((r) => /^ELBOW/.test(r.item)));
  assert.ok(rows.some((r) => r.item === 'END CAP'));
  // a typed number with a letter sorts by its figures
  const mixed = pieceListRows([{ id: 'a', kind: 'straight', fab: true, size: { shape: 'rect', w: 12, d: 10 }, len: 60 }, { id: 'b', kind: 'straight', fab: true, size: { shape: 'rect', w: 12, d: 10 }, len: 30 }, { id: 'c', kind: 'elbow', fab: true, size: { shape: 'rect', w: 12, d: 10 } }], { a: '12A', b: 3, c: 12 });
  assert.deepEqual(mixed.map((r) => r.no), ['3', '12', '12A']);
  // not on this sheet, or bought: not listed
  assert.equal(pieceListRows([{ id: 'x', kind: 'accessory', fab: false, word: 'FD', size: { shape: 'rect', w: 12, d: 10 } }], { x: 1 }).length, 0);
  assert.equal(pieceListTable({}, P, nos).rows.length, rows.length);
  // a long list goes on in columns side by side, as even as they come (63 pieces at 40 a column: two of 32)
  const many = [], mno = {};
  for (let i = 1; i <= 63; i++) { many.push({ id: `q${i}`, kind: 'straight', fab: true, size: { shape: 'rect', w: 12, d: 10 }, len: 60 }); mno[`q${i}`] = i; }
  const T2 = pieceListTable({}, many, mno);
  assert.equal(T2.count, 63);
  assert.equal(T2.columns.length, 8);
  assert.equal(T2.rows.length, 32);
  assert.deepEqual([T2.rows[0].no0, T2.rows[31].no0, T2.rows[0].no1, T2.rows[30].no1, T2.rows[31].no1], ['1', '32', '33', '63', undefined]);
  assert.deepEqual(T2.columns.map((c) => c.label), ['NO.', 'ITEM', 'SIZE', 'LENGTH', 'NO.', 'ITEM', 'SIZE', 'LENGTH']);
  assert.equal(pieceListTable({ perColumn: 100 }, many, mno).rows.length, 63);
});

test('on the sheet: the tables in the SVG and on TABLES in the DXF, the note too', () => {
  const dw = newDrawing({ size: 'ARCH-E1', orient: 'landscape' });
  const sh = dw.sheets[0] || (dw.sheets.push(newSheet(1)), dw.sheets[0]);
  sh.tables.push(
    { id: 't1', kind: 'construction', at: [2, 2], rows: [{ system: 'RETURN DUCTWORK', pressure: '-1" W.C.', seal: '', rect: '', round: '', oval: '', test: '' }], note: 'NOTE: AS THE SPECIFICATION SAYS.' },
    { id: 't2', kind: 'legend', at: [2, 6] },
    { id: 't3', kind: 'pieces', at: [10, 2] },
  );
  const pieces = [{ id: 'p', kind: 'straight', fab: true, size: { shape: 'rect', w: 12, d: 10 }, len: 60 }];
  const m = buildSheet(dw, 0, { views: new Map(), parts: new Map(), items: new Map(), shop: { pieces }, numbers: { p: 7 } });
  assert.equal(m.tables.length, 3);
  assert.equal(m.tables[0].groups[0].label, 'LEAKAGE CLASS');
  assert.equal(m.tables[2].rows[0].no0, '7');
  const svg = renderSheetSVG(m);
  for (const w of ['LEAKAGE CLASS', 'RETURN DUCTWORK', 'NOTE: AS THE SPECIFICATION SAYS.', 'DUCT LABEL LEGEND', 'PIECE LIST', 'STRAIGHT']) assert.ok(svg.includes(`>${w}<`), w);
  assert.ok(/class="ring"/.test(svg), 'the legend\'s ring');
  const dxf = sheetToDXF(m);
  for (const w of ['LEAKAGE CLASS', 'NOTE: AS THE SPECIFICATION SAYS.', 'PIECE LIST']) assert.ok(dxf.includes(`\n${w}\n`), `${w} in the DXF`);
});
