// Round 8 (a schedule sheet whose unit schedules were not found): a schedule's head drawn on down into its first row in
// some columns (no rule under "ITEM NO." over its unit's tag), one row for several units alike ("RTU-5,6"), a schedule
// written as a list (a key down the first column, the unit's values beside it), a long dash in a tag, and a unit's tag
// OCR read unsure in a schedule's cell. Made-up schedules and tags.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findTables, edgesOf, fillText } from '../src/jdtakeoff/engine/grid.js';
import { readSchedule } from '../src/jdtakeoff/engine/schedules.js';

const rule = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
// text as glyphs (6 pt, level), its baseline at y
const text = (s, x, y, size = 6) => [...s].map((ch, i) => ({ ch, x: x + i * 0.6 * size, y, size, dx: 1, dy: 0, adv: 0.6 * size }));

test('a head drawn on down into the first row (no rule under ITEM NO. there): its unit read from that row', () => {
  // columns 0..5 at x 0, 60, 120, 180, 240, 300, 360; rows: the title (1000-980), the group row (980-960), the names
  // (960-940), the unit's row (940-920); the rule at 940 drawn only from x 120 on: ITEM NO. and REQ'D run down into it
  const xs = [0, 60, 120, 180, 240, 300, 360];
  const segs = [rule(0, 1000, 360, 1000), rule(0, 980, 360, 980), rule(120, 960, 360, 960), rule(120, 940, 360, 940), rule(0, 920, 360, 920)];
  for (const [k, x] of xs.entries()) segs.push(rule(x, k === 0 || k === 6 ? 1000 : 980, x, 920));
  const t = findTables(edgesOf({ segs }), { page: [0, 0, 2000, 2000] })[0];
  fillText([t], [
    ...text('AIR HANDLING UNIT SCHEDULE', 100, 987),
    ...text('ITEM NO.', 5, 965), ...text('REQ\'D', 65, 965),
    ...text('FAN DATA', 200, 967), ...text('CFM', 125, 947), ...text('ESP', 185, 947), ...text('HP', 245, 947), ...text('DRIVE', 305, 947),
    ...text('AHU-9', 5, 927), ...text('1', 65, 927), ...text('4000', 125, 927), ...text('0.75', 185, 927), ...text('3', 245, 927), ...text('BELT', 305, 927),
  ]);
  assert.ok(t.cells.some((c) => c.c0 === 0 && c.r1 - c.r0 > 1), 'the first column\'s cell runs from the head into the row');
  const s = readSchedule(t);
  assert.equal(s?.kind, 'rtu', JSON.stringify(s));
  assert.equal(s.title, 'AIR HANDLING UNIT SCHEDULE');
  assert.deepEqual(s.rows.map((r) => r.tag), ['AHU-9']);
  assert.equal(s.rows[0].values.max_supply_cfm, 4000, 'its CFM under FAN DATA');
  assert.equal(s.columns[1].header, 'REQ\'D', 'the head keeps its own words');
  assert.equal(s.rows[0].cells[s.columns[1].key], '1');
});

// a table from its rules (a title row across the whole table), with text put in its cells
const make = (rows, { title = null, cols = 4 } = {}) => {
  const xs = Array.from({ length: cols + 1 }, (_, i) => i * 80), rh = 20;
  const ys = Array.from({ length: rows.length + (title ? 2 : 1) }, (_, i) => 1000 - i * rh);
  const segs = ys.map((y) => rule(xs[0], y, xs[cols], y));
  for (const [k, x] of xs.entries()) segs.push(rule(x, k === 0 || k === cols ? ys[0] : ys[title ? 1 : 0], x, ys[ys.length - 1]));
  const t = findTables(edgesOf({ segs }), { page: [0, 0, 2000, 2000] })[0];
  (title ? [[title], ...rows] : rows).forEach((cells, r) => cells.forEach((tx, c) => {
    const cell = t.cells[t.grid[r][c]];
    if (cell && cell.c0 === c) { cell.text = tx; cell.lines = tx ? [tx] : []; }
  }));
  return t;
};

test('one row for several units alike ("RTU-5,6"): a row each, said so', () => {
  const s = readSchedule(make([['ITEM NO.', 'NO. REQ\'D', 'CFM', 'ESP'], ['RTU-5,6', '2', '6000', '1.5'], ['RTU-7', '1', '3000', '1.0']], { title: 'PACKAGED ROOFTOP UNIT SCHEDULE' }));
  assert.deepEqual(s.rows.map((r) => [r.tag, r.values.max_supply_cfm]), [['RTU-5', 6000], ['RTU-6', 6000], ['RTU-7', 3000]]);
  assert.match(s.rows[0].flags.map((f) => f.text).join(' '), /One row for RTU-5,6: read as RTU-5 and RTU-6/);
  assert.equal(s.rows[0].cells.tag, 'RTU-5');
});

test('a schedule written as a list: the unit its tag row names, its keys its columns (a key under two headings told apart)', () => {
  const s = readSchedule(make([
    ['EQUIPMENT TAG NUMBER', 'PPU-7'], ['AREA SERVED', 'PUMP ROOM'], ['TOTAL CFM', '900'], ['OUTSIDE AIR CFM', '300'],
    ['PREFILTER', ''], ['EFFICIENCY', 'MERV 8'], ['FINAL FILTER', ''], ['EFFICIENCY', 'MERV 14'],
  ], { title: 'POSITIVE PRESSURIZATION SCHEDULE', cols: 2 }));
  assert.equal(s?.kind, 'rtu', 'a pressurization unit is an air unit');
  assert.ok(s.list);
  assert.deepEqual(s.rows.map((r) => r.tag), ['PPU-7']);
  const r = s.rows[0];
  assert.equal(r.values.max_supply_cfm, 900);
  assert.equal(r.values.min_oa_cfm, 300);
  assert.equal(r.cells.area_served, 'PUMP ROOM');
  const eff = s.columns.filter((c) => /EFFICIENCY/.test(c.header)).map((c) => [c.header, r.cells[c.key]]);
  assert.deepEqual(eff, [['PREFILTER / EFFICIENCY', 'MERV 8'], ['FINAL FILTER / EFFICIENCY', 'MERV 14']]);
  // no tag row, or no schedule in its title: not one
  assert.equal(readSchedule(make([['AREA SERVED', 'PUMP ROOM'], ['TOTAL CFM', '900'], ['OUTSIDE AIR CFM', '300'], ['WEIGHT', '950'], ['MODEL', 'X-1']], { title: 'POSITIVE PRESSURIZATION SCHEDULE', cols: 2 })), null);
  assert.equal(readSchedule(make([['EQUIPMENT TAG NUMBER', 'PPU-7'], ['AREA SERVED', 'PUMP ROOM'], ['TOTAL CFM', '900'], ['WEIGHT', '950'], ['MODEL', 'X-1']], { title: 'GENERAL NOTES', cols: 2 })), null);
});

test('a long dash in a tag is a dash ("GS—DW")', () => {
  const s = readSchedule(make([['SYMBOL', 'DESCRIPTION'], ['GS—DW', 'DOUBLE WALL GALVANIZED DUCTWORK'], ['GS', 'GALVANIZED DUCTWORK']], { title: 'DUCTWORK MATERIAL SCHEDULE', cols: 2 }));
  assert.deepEqual(s.rows.map((r) => [r.tag, r.cells.tag]), [['GS-DW', 'GS-DW'], ['GS', 'GS']]);
});
