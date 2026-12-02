// Ruled tables whose rules are pictures, and the table finder's rules for rules a little off (engine 1.9). A schedule
// pasted into a drawing as an object plots its rules as picture tiles under live text (a whole sheet of schedules read
// none until the rules were read from the pixels); tiles cut heavy rules, pixels put one rule a point off along its
// length, and the edges of two tables near each other must not pull each other's rules. Made-up sheets and tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { thinLines } from '../src/jdtakeoff/engine/rasterlines.js';
import { findTables, edgesOf } from '../src/jdtakeoff/engine/grid.js';
import { readSchedule, readCells, scheduleKind, repairTag, unitPrefix, takeoffSchedules } from '../src/jdtakeoff/engine/schedules.js';
import { withScheduleCfm } from '../src/jdtakeoff/engine/exports.js';
import { readSet } from '../src/jdtakeoff/engine/index.js';

const FIX = (f) => new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url);

test('thinLines: long thin dark runs are lines; a filled box, a short mark and a run cut by the edge are told apart', () => {
  const w = 200, h = 120;
  const dark = new Uint8Array(w * h);
  const fill = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) dark[y * w + x] = 1; };
  fill(10, 20, 190, 23); // a rule 3 px thick, 180 long
  fill(50, 30, 52, 110); // a rule down, 2 px thick
  fill(120, 60, 160, 90); // a filled box: no line
  fill(80, 100, 88, 102); // a mark 8 px long: shorter than a line
  fill(0, 50, 6, 52); // a rule's end cut by the picture's left edge: kept at any length
  const lines = thinLines(dark, w, h, { minPx: 20, maxPx: 8 });
  const H = lines.filter(([, y0, , y1]) => y0 === y1), V = lines.filter(([x0, , x1]) => x0 === x1);
  assert.deepEqual(H.find((l) => l[0] === 10), [10, 21.5, 190, 21.5], 'the rule along its middle');
  assert.ok(V.some((l) => l[0] === 51 && l[1] === 30 && l[3] === 110), 'the rule down');
  assert.ok(!lines.some(([x0, y0]) => x0 >= 120 && x0 < 160 && y0 >= 60 && y0 < 90), 'a filled box is no line');
  assert.ok(!H.some((l) => l[0] === 80), 'a short mark is no line');
  assert.ok(H.some((l) => l[0] === 0 && l[2] === 6), 'a run cut by the edge is kept');
  // a heavy rule the picture's edge cuts lies on the edge (its other half is in the next tile)
  const d2 = new Uint8Array(w * h);
  for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) d2[y * w + x] = 1;
  assert.deepEqual(thinLines(d2, w, h, { minPx: 20, maxPx: 8 }).filter(([, y0, , y1]) => y0 === y1), [[0, 0, 200, 0]]);
});

test('a schedule drawn as a picture under live text reads like a drawn one, square to the sheet and turned', async () => {
  const R = await readSet(new Uint8Array(fs.readFileSync(FIX('raster-table.pdf'))), { pdfjs });
  assert.equal(R.schedules.length, 2);
  for (const [i, s] of R.schedules.entries()) {
    assert.equal(s.page, i + 1);
    assert.equal(s.kind, 'fan');
    assert.equal(s.title, 'FAN SCHEDULE');
    assert.deepEqual(s.columns.map((c) => c.key), ['tag', 'cfm', 'esp_in_wg', 'notes']);
    assert.deepEqual(s.rows.map((r) => [r.tag, r.values.cfm, r.values.esp_in_wg, r.cells.notes]), [['EF-1', 1200, 0.5, '1'], ['EF-2', 800, 0.375, '2'], ['EF-3', 450, 0.25, '-']]);
  }
  assert.equal(R.sheets[1].frame.rotate, 90);
});

// a table from its rules: [x0, x1] columns and [y top .. y bottom] rows, each rule drawn as given
const rule = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
function grid(xs, ys, { dx = () => 0 } = {}) {
  const segs = [];
  for (const y of ys) segs.push(rule(xs[0], y, xs[xs.length - 1], y));
  for (const [k, x] of xs.entries()) segs.push(rule(x + dx(k), ys[0], x + dx(k), ys[ys.length - 1]));
  return segs;
}

test('rules a point off along their length are one rule; two tables side by side keep their own rules', () => {
  // table A: its middle rule drawn in two pieces 1 pt apart across (a picture's pixels), its right edge heavy, read
  // as two rules 2 pt apart
  const A = grid([100, 200, 300], [500, 480, 460, 440]);
  A.splice(A.findIndex((s) => s.x1 === 200), 1, rule(200, 500, 200, 470), rule(201, 470, 201, 440));
  A.push(rule(302, 500, 302, 440));
  // table B, below it, whose rules lie 2 pt off A's across: they must not pull A's
  const B = grid([102, 198, 298], [400, 380, 360]);
  const tables = findTables(edgesOf({ segs: [...A, ...B] }), { page: [0, 0, 1000, 1000] });
  const ta = tables.find((t) => t.y1 > 450), tb = tables.find((t) => t.y1 < 450);
  assert.equal(ta.nCols, 2, 'no sliver of a column between the heavy rule\'s two lines, none at the jog');
  assert.equal(ta.nRows, 3);
  assert.deepEqual(tb.colX, [102, 198, 298], 'the table below keeps its own columns');
  assert.ok(Math.abs(ta.colX[1] - 200.5) < 0.6);
});

test('schedules: a revision number before the title is no part of it; a headerless table needs rows; numbered rows are no unit', () => {
  // a table from its rules (a title row across the whole table when there is a title), with text put in its cells
  const make = (rows, { title = null } = {}) => {
    const xs = [0, 60, 120, 180, 240], rh = 20;
    const ys = Array.from({ length: rows.length + (title ? 2 : 1) }, (_, i) => 1000 - i * rh);
    const segs = ys.map((y) => rule(xs[0], y, xs[4], y));
    for (const [k, x] of xs.entries()) segs.push(rule(x, k === 0 || k === 4 ? ys[0] : ys[title ? 1 : 0], x, ys[ys.length - 1]));
    const t = findTables(edgesOf({ segs }), { page: [0, 0, 2000, 2000] })[0];
    (title ? [[title], ...rows] : rows).forEach((cells, r) => cells.forEach((text, c) => {
      const cell = t.cells[t.grid[r][c]];
      if (cell && cell.c0 === c) { cell.text = text; cell.lines = [text]; }
    }));
    return t;
  };
  const s = readSchedule(make([['TAG', 'CFM', 'SP', 'NOTES'], ['EF-1', '400', '0.5', '1'], ['EF-2', '300', '0.5', '1']], { title: '1 FAN SCHEDULE' }));
  assert.equal(s.title, 'FAN SCHEDULE', 'the revision triangle\'s number is left off');
  assert.equal(s.kind, 'fan');
  assert.deepEqual(s.rows.map((r) => r.values.cfm), [400, 300]);
  const one = make([['P-1', 'HEATING WATER', '45', '60']]);
  assert.equal(readSchedule(one, { aboveText: 'PROJECT NUMBER' }), null, 'one headerless row under a title: a title block\'s box');
  const three = make([['S1', '24x24', '8', 'LAY-IN'], ['S2', '12x12', '6', 'LAY-IN'], ['S3', '24x24', '10', 'LAY-IN']]);
  assert.equal(readSchedule(three, { aboveText: 'SUPPLY AIR DEVICE' })?.rows.length, 3, 'a headerless list of types under its title');
  const rooms = make([['AHU', 'SERVICE', 'AREA', 'OA'], ['01', 'CLASSROOM', '931', '300'], ['02', 'CLASSROOM', '906', '300'], ['03', 'LIBRARY', '2362', '600']]);
  assert.equal(readSchedule(rooms, { aboveText: 'RTU-6: GYMNASIUM' })?.kind, 'other', 'rows numbered by room under a unit\'s name: no unit schedule');
  // (round 7) a rooftop unit schedule numbering its rows: the units are RTU-1, RTU-2 on the plans
  const rtus = make([['NO.', 'SERVICE', 'LOCATION', 'ESP'], ['1', 'OFFICE ADMIN', 'ROOF', '1.2'], ['2', 'MEDIA OFFICE', 'ROOF', '0.8']], { title: 'ROOFTOP UNIT SCHEDULE' });
  const rs = readSchedule(rtus);
  assert.equal(rs.kind, 'rtu');
  assert.deepEqual(rs.rows.map((r) => r.tag), ['RTU-1', 'RTU-2']);
});

test('fan coil and unit ventilator schedules: units of their own, FCU-1 for a numbered row, 1.01 kept, a tag OCR spoiled taken by the rows\' order', () => {
  // (round 7: a fan coil schedule read as a split system's with its units bare 1..11 and its row 11 - OCR read 1" - lost;
  // the unit ventilators' 1.01..1.13 and the split systems' SS—, read by OCR, not read at all)
  const make = (rows, { title = null } = {}) => {
    const n = rows[0].length, xs = Array.from({ length: n + 1 }, (_, i) => i * 60), rh = 20;
    const ys = Array.from({ length: rows.length + (title ? 2 : 1) }, (_, i) => 1000 - i * rh);
    const segs = ys.map((y) => rule(xs[0], y, xs[n], y));
    for (const [k, x] of xs.entries()) segs.push(rule(x, k === 0 || k === n ? ys[0] : ys[title ? 1 : 0], x, ys[ys.length - 1]));
    const t = findTables(edgesOf({ segs }), { page: [0, 0, 2000, 2000] })[0];
    (title ? [[title], ...rows] : rows).forEach((cells, r) => cells.forEach((text, c) => {
      const cell = t.cells[t.grid[r][c]];
      if (cell && cell.c0 === c) { cell.text = text; cell.lines = [text]; }
    }));
    return t;
  };
  const fcu = readSchedule(make([['No. FCU-X', 'AREA SERVED', 'CFM', 'O/A CFM', 'ESP', 'COOLING TOTAL CAP (MBH)'], ['1', 'CORRIDOR', '400', '40', '0.3', '16.0'], ['10', 'KITCHEN', '600', '-', '0.0', '21.0'], ['1"', 'KITCHEN', '600', '-', '0.0', '21.0']], { title: 'FAN COIL UNIT SCHEDULE' }));
  assert.equal(scheduleKind('FAN COIL UNIT SCHEDULE'), 'fcu');
  assert.equal(fcu.kind, 'fcu');
  assert.deepEqual(fcu.rows.map((r) => r.tag), ['FCU-1', 'FCU-10', 'FCU-11']);
  assert.deepEqual(fcu.rows.map((r) => r.values.cfm), [400, 600, 600]);
  assert.equal(fcu.rows[0].values.min_oa_cfm, 40, 'its O/A CFM is the outside air, not its cfm');
  assert.equal(fcu.rows[0].values.cooling_mbh, 16);
  assert.match(fcu.rows[2].flags[0].text, /read "1"": taken as 11 by the rows' order/);
  const uv = readSchedule(make([['UNIT', 'AREA SERVED', 'NOMINAL CFM', 'DESIGN CFM', 'MIN. O/A CFM', 'TYPE'], ['1.01', 'CLASSROOM 12', '1250', '1000', '250', 'VERTICAL'], ['1.02', 'CLASSROOM 11', '1250', '1000', '250', 'VERTICAL']], { title: 'UNIT VENTILATOR SCHEDULE' }));
  assert.equal(uv.kind, 'uv');
  assert.deepEqual(uv.rows.map((r) => [r.tag, r.values.cfm, r.values.min_oa_cfm]), [['1.01', 1000, 250], ['1.02', 1000, 250]], 'its design cfm; its 1.01 kept as the plans write it');
  const ss = readSchedule(make([['UNIT No.', 'AREA SERVED', 'LOCATION', 'MAX CFM', 'COOLING BTUH', 'EAT DB'], ['SS—', 'CLASSROOM 5', 'ROOF', '777', '24000', '80'], ['SS-2', 'CLASSROOM 4', 'ROOF', '1165', '36000', '80']], { title: 'DUCTLESS SPLIT SYSTEM SCHEDULE' }));
  assert.equal(ss.kind, 'split');
  assert.deepEqual(ss.rows.map((r) => r.tag), ['SS-1', 'SS-2']);
  // a header row is no row of data, whatever its first cell
  assert.equal(readSchedule(make([['A-', 'CFM', 'SP', 'NOTES'], ['EF-1', '400', '0.5', '1'], ['EF-2', '300', '0.5', '1']], { title: 'FAN SCHEDULE' })).rows.length, 2);
  assert.equal(repairTag('7"', '6'), '7');
  assert.equal(repairTag('l2', '11'), '12');
  assert.equal(repairTag('SS—', 'SS-3'), 'SS-4');
  assert.equal(unitPrefix('FAN COIL UNIT SCHEDULE - FIRST FLOOR'), 'FCU');
  // the takeoff's: with the units, their cfm the units' on the plans
  const ts = takeoffSchedules([fcu, uv]);
  assert.deepEqual(ts.rtu.map((r) => [r.tag, r.kind, r.max_supply_cfm]), [['FCU-1', 'fcu', 400], ['FCU-10', 'fcu', 600], ['FCU-11', 'fcu', 600], ['1.01', 'uv', 1000], ['1.02', 'uv', 1000]]);
  assert.deepEqual(withScheduleCfm([{ tag: 'FCU-10' }, { tag: 'FCU-99' }], ts).map((u) => u.cfm ?? null), [600, null]);
  // (round 7) a duct-mounted heating coil schedule numbering its rows under No. HC-X: HC-1, its unit, air and coil size
  const hc = readSchedule(make([['No. HC—X', 'SERVICE', 'INTERLOCK', 'CFM', 'TOTAL (MBH)', 'COIL SIZE WxH'], ['1', 'OFFICE A', 'AHU-3', '800', '30', '24"x12"'], ['2', 'OFFICE B', 'AHU-1', '900', '40', '30"x10"']], { title: 'DUCT MOUNTED HEATING COIL SCHEDULE' }));
  assert.equal(scheduleKind('DUCT MOUNTED HEATING COIL SCHEDULE'), 'coil');
  assert.equal(scheduleKind('ELECTRIC DUCT HEATER SCHEDULE'), 'coil');
  assert.equal(scheduleKind('UNIT HEATER SCHEDULE'), 'heater');
  assert.equal(hc.kind, 'coil');
  assert.deepEqual(hc.rows.map((r) => [r.tag, r.cells.unit, r.values.cfm, r.values.mbh]), [['HC-1', 'AHU-3', 800, 30], ['HC-2', 'AHU-1', 900, 40]]);
  assert.deepEqual(hc.rows[0].values.face_size, { shape: 'rect', w: 24, d: 12 });
  assert.equal(unitPrefix('ELECTRIC DUCT HEATER SCHEDULE'), 'EDH');
  const tc = takeoffSchedules([hc]);
  assert.deepEqual(tc.coils.map((r) => [r.tag, r.unit, r.cfm]), [['HC-1', 'AHU-3', 800], ['HC-2', 'AHU-1', 900]]);
  // the tag column naming its letters wins for any schedule: No. EF-X numbers EF-1
  const ef = readSchedule(make([['No. EF-X', 'SERVICE', 'CFM', 'ESP'], ['1', 'TOILET', '400', '0.5'], ['2', 'JANITOR', '150', '0.3']], { title: 'EXHAUST FAN SCHEDULE' }));
  assert.deepEqual(ef.rows.map((r) => r.tag), ['EF-1', 'EF-2']);
});

test('a neck written square over round ("12x12/8"Ø") is its round collar, the square kept beside it', () => {
  const col = [{ key: 'neck_in', header: 'NECK SIZE' }];
  assert.deepEqual(readCells(col, { neck_in: '12x12/8"Ø' }).values.neck_in, { shape: 'round', w: 8, d: 8, square: { w: 12, d: 12 } });
  assert.deepEqual(readCells(col, { neck_in: '12×12/10"ø' }).values.neck_in, { shape: 'round', w: 10, d: 10, square: { w: 12, d: 12 } });
  assert.deepEqual(readCells(col, { neck_in: '12x12' }).values.neck_in, { shape: 'rect', w: 12, d: 12 });
  // (its Ø read by OCR as anything after the inch mark)
  assert.deepEqual(readCells(col, { neck_in: '12x12/8"8' }).values.neck_in, { shape: 'round', w: 8, d: 8, square: { w: 12, d: 12 } });
  assert.deepEqual(readCells([{ key: 'face_in', header: 'FACE' }], { face_in: '24x24/12"Ø' }).values.face_in, { shape: 'rect', w: 24, d: 24 }, 'a face is its square');
});

test('a dual duct terminal schedule: its hot deck inlet beside its cold deck\'s, sizes with their inch marks read (round 7)', () => {
  const make = (rows, { title = null } = {}) => {
    const xs = [0, 60, 120, 180, 240], rh = 20;
    const ys = Array.from({ length: rows.length + (title ? 2 : 1) }, (_, i) => 1000 - i * rh);
    const segs = ys.map((y) => rule(xs[0], y, xs[4], y));
    for (const [k, x] of xs.entries()) segs.push(rule(x, k === 0 || k === 4 ? ys[0] : ys[title ? 1 : 0], x, ys[ys.length - 1]));
    const t = findTables(edgesOf({ segs }), { page: [0, 0, 2000, 2000] })[0];
    (title ? [[title], ...rows] : rows).forEach((cells, r) => cells.forEach((text, c) => {
      const cell = t.cells[t.grid[r][c]];
      if (cell && cell.c0 === c) { cell.text = text; cell.lines = [text]; }
    }));
    return t;
  };
  const s = readSchedule(make([['MARK', 'COLD DECK INLET SIZE', 'HOT DECK INLET SIZE', 'MAXIMUM AIRFLOW (CFM)'], ['DD-1', '8"', '6"', '600'], ['DD-2', '10"', '9"', '1,450']], { title: 'DUAL DUCT TERMINAL UNIT SCHEDULE' }));
  assert.equal(s.kind, 'vav');
  assert.deepEqual(s.columns.map((c) => c.key), ['tag', 'inlet_dia_in', 'hot_inlet_dia_in', 'cooling_cfm_max']);
  assert.deepEqual(s.rows.map((r) => [r.values.inlet_dia_in, r.values.hot_inlet_dia_in, r.values.cooling_cfm_max]), [[8, 6, 600], [10, 9, 1450]]);
  assert.deepEqual(s.rows.flatMap((r) => r.flags), [], 'no "is not a number"');
  assert.deepEqual(takeoffSchedules([s]).vav.map((v) => [v.tag, v.inlet_dia_in, v.hot_inlet_dia_in]), [['DD-1', 8, 6], ['DD-2', 10, 9]]);
  // an inlet with its round mark too
  assert.equal(readCells([{ key: 'inlet_dia_in', header: 'INLET' }], { inlet_dia_in: '10"Ø' }).values.inlet_dia_in, 10);
});

test('an air device schedule\'s BASIS OF DESIGN column is its model (round 7: a lab\'s sidewall grille model was not read)', () => {
  const xs = [0, 60, 120, 180, 240], rh = 20;
  const title = 'DIFFUSER, REGISTER AND GRILLE SCHEDULE';
  const rows = [[title], ['MARK', 'SERVICE', 'FACE DIMENSION', 'BASIS OF DESIGN'], ['S-4', 'SUPPLY AIR', '16"x8"', 'TITUS S301FL'], ['R-2', 'RETURN AIR', '24"x8"', 'TITUS 350FL']];
  const ys = Array.from({ length: rows.length + 1 }, (_, i) => 1000 - i * rh);
  const segs = ys.map((y) => rule(xs[0], y, xs[4], y));
  for (const [k, x] of xs.entries()) segs.push(rule(x, k === 0 || k === 4 ? ys[0] : ys[1], x, ys[ys.length - 1]));
  const t = findTables(edgesOf({ segs }), { page: [0, 0, 2000, 2000] })[0];
  rows.forEach((cells, r) => cells.forEach((text, c) => { const cell = t.cells[t.grid[r][c]]; if (cell && cell.c0 === c) { cell.text = text; cell.lines = [text]; } }));
  const s = readSchedule(t);
  assert.equal(s.kind, 'air_device');
  assert.deepEqual(s.columns.map((c) => c.key), ['symbol', 'service', 'face_in', 'model']);
  assert.equal(takeoffSchedules([s]).air_devices[0].model, 'TITUS S301FL');
});
