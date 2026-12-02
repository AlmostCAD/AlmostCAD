// Tests for the duct hangers on DRAWING's shop drawings (0.91.0): the hangers drawn on a duct plan (src/drawings/ductplan.js
// hangerPlanItems), picked there (ductpick.js hangerTargets), the HANGER SCHEDULE table (shoptables.js hangerTable,
// sheetops.js tableRecord / shopTableSize) and Edit View's Hangers setting (sheetops.js applyPlanEdit).
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { layoutHangers, hangerParts, hangerSchedule, hangerRules } from '../src/takeoff/hangers.js';
import { hangerPlanItems } from '../src/drawings/ductplan.js';
import { hangerTargets } from '../src/drawings/ductpick.js';
import { hangerTable } from '../src/drawings/shoptables.js';
import { tableSize } from '../src/drawings/render.js';
import * as SO from '../src/drawings/sheetops.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = { ...STANDARDS, hangers: { ...STANDARDS.hangers } };
const make = (runs, z = { ceil: 9, joist: 12 }) => {
  const job = normalizeJob({ job: 'Hangers', z, runs }, { standards: STD });
  const model = buildModel(job, { standards: STD });
  return { job, model, parts: hangerParts(job, model, layoutHangers(job, model, STD), STD) };
};
const RECT = { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } };
const ROUND = { id: 'R', sys: 'RA', pts: [[0, 20], [30, 20]], sizes: [[14]], start: { k: 'cap' }, end: { k: 'cap' } };
const SC = 1 / 48;   // 1/4" = 1'-0"
const len = (l) => Math.hypot(l.pts[2] - l.pts[0], l.pts[3] - l.pts[1]);

test('a hanger on the plan: a trapeze across its duct past the rods, a band across a round duct, a dot for each rod', () => {
  const { parts } = make([RECT, ROUND]);
  const { items, texts } = hangerPlanItems(parts, SC);
  assert.equal(items.length, parts.length, 'one a hanger');
  assert.deepEqual(texts, [], 'no rod lengths unless asked');
  const trap = items.find((it) => parts.find((p) => p.id === it.hanger).type === 'trapeze');
  const tp = parts.find((p) => p.id === trap.hanger);
  assert.equal(trap.key, `hanger:${tp.id}`);
  assert.equal(trap.kind, 'hanger');
  assert.equal(trap.hides, false, 'it hides nothing under it');
  // its line: the strut's length between its rods and 0.05 paper in. past each (2.4 in. at 1/4")
  const across = trap.lines.find((l) => l.pts.length === 4);
  assert.ok(Math.abs(len(across) - (tp.member.len + 2 * 0.05 * 48)) < 1e-6, `${len(across)}`);
  // ...across the duct (the duct runs along x: the line runs along y)
  assert.ok(Math.abs(across.pts[0] - across.pts[2]) < 1e-6);
  // the rods: a ring each (0.025 paper in.) where the rod is
  const rings = trap.lines.filter((l) => l.pts.length > 4);
  assert.equal(rings.length, 2);
  for (const [i, r] of rings.entries()) {
    const xs = r.pts.filter((_, k) => k % 2 === 0), ys = r.pts.filter((_, k) => k % 2 === 1);
    const c = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2];
    assert.ok(Math.hypot(c[0] - tp.rods[i].xy[0], c[1] - tp.rods[i].xy[1]) < 0.05, 'the ring is at its rod');
    assert.ok(Math.abs((Math.max(...xs) - Math.min(...xs)) / 2 - 0.025 * 48) < 0.05, 'its radius');
  }
  // under the duct: drawn hidden where the duct is over it (its heights are the strut's, below the duct's bottom)
  assert.ok(trap.z[1] <= tp.bottom + 1e-6);
  // a band: a line across the round duct, 0.05 paper in. past each side
  const band = items.find((it) => parts.find((p) => p.id === it.hanger).type === 'band');
  const bp = parts.find((p) => p.id === band.hanger);
  assert.ok(Math.abs(len(band.lines[0]) - (14 + 2 * 0.05 * 48)) < 1e-6);
  assert.equal(band.lines.length, 2, 'its line and its one rod');
  assert.ok(band.z[0] >= bp.top - 1e-6, 'over the duct');
});

test('rod lengths on the plan: beside each hanger in ft-in, sized to the plan\'s scale', () => {
  const { parts } = make([RECT]);
  const { texts } = hangerPlanItems(parts, SC, { lengths: true });
  assert.equal(texts.length, parts.length);
  for (const [i, t] of texts.entries()) {
    const L = Math.max(...parts[i].rods.map((r) => r.len));
    assert.equal(t.t, `${Math.floor(L / 12)}'-${L % 12}"`);
    assert.equal(t.kind, 'hanger');
    assert.ok(Math.abs(t.size - 0.07 * 48) < 1e-9, '0.07 paper in.');
    // past the strut's end (it does not sit on the duct)
    assert.ok(Math.abs(t.y + t.size / 2 - parts[i].at[1]) > parts[i].member.len / 2);
  }
  // half the scale: twice the size in building inches, the same on paper
  assert.ok(Math.abs(hangerPlanItems(parts, SC / 2, { lengths: true }).texts[0].size - 2 * texts[0].size) < 1e-9);
  // a hanger off its duct is not drawn
  assert.equal(hangerPlanItems([{ ...parts[0], off: true }], SC).items.length, 0);
});

test('picking a hanger on the sheet: its line and its rods, not the box round a slanted trapeze', () => {
  const { parts } = make([RECT]);
  const { items } = hangerPlanItems(parts, SC);
  const ts = hangerTargets(items, { pad: 1 });
  assert.equal(ts.length, items.length);
  assert.ok(ts.every((t) => t.hanger && t.ref.hanger && t.key.startsWith('hanger:')));
  // (a level duct along x: the trapeze's box is slim, so the box itself picks it)
  assert.ok(ts.every((t) => t.item.feet.length === 1));
  const slant = make([{ ...RECT, pts: [[0, 0], [30, 30]] }]);
  const st = hangerTargets(hangerPlanItems(slant.parts, SC).items, { pad: 1 });
  assert.ok(st.every((t) => t.item.feet.length === 0), 'a slanted one: only its lines pick it');
});

test('the HANGER SCHEDULE: a row a size and kind, SMACNA\'s notes, a star past the tables, a row saying how when empty', () => {
  const { job, parts } = make([RECT, ROUND]);
  const sch = hangerSchedule(parts, hangerRules(STD, job));
  const t = hangerTable({ title: 'HANGER SCHEDULE' }, sch);
  assert.deepEqual(t.columns.map((c) => c.label), ['DUCT', 'HANGER', 'ROD', 'TRAPEZE, BAND OR STRAP', 'SPACING', 'QTY']);
  assert.equal(t.rows.reduce((a, r) => a + Number(r.count), 0), parts.length, 'every hanger counted once (the cells are text)');
  assert.equal(t.rows.length, 2);
  assert.match(t.rows[0].duct, /^RECTANGULAR/);
  assert.equal(t.rows[0].hanger, 'TRAPEZE');
  assert.equal(t.rows[0].spacing, `8'-0" MAX`);
  assert.match(t.rows[1].duct, /^ROUND/);
  assert.match(t.note, /SMACNA HVAC DUCT CONSTRUCTION STANDARDS/);
  assert.match(t.note, /S4\.0/);
  assert.ok(!/SPECIAL ANALYSIS/.test(t.note));
  // flat oval: rows of its own (not under RECTANGULAR)
  const fo = make([RECT, { ...RECT, id: 'O', pts: [[0, 40], [40, 40]], sizes: [[30, 12, 'o']] }]);
  const fs = hangerSchedule(fo.parts, hangerRules(STD, fo.job));
  assert.ok(fs.rows.some((r) => /^FLAT OVAL 30" \(LONG SIDE\)$/.test(r.duct)) && fs.rows.some((r) => /^RECTANGULAR 24" \(LONG SIDE\)$/.test(r.duct)), fs.rows.map((r) => r.duct).join(' | '));
  // past SMACNA's tables: starred, and the note says how it is sized
  const big = make([{ ...RECT, sizes: [[120, 80]] }], { ceil: 9, joist: 20 });
  const bt = hangerTable({}, hangerSchedule(big.parts, hangerRules(STD, big.job)));
  assert.ok(bt.rows.every((r) => r.duct.endsWith(' *')));
  assert.match(bt.note, /\* PAST THE HANGER TABLES: SIZED BY SPECIAL ANALYSIS\./);
  assert.equal(bt.title, 'HANGER SCHEDULE');
  // nothing laid out yet: one row saying where to lay them out
  const none = hangerTable({ title: 'HANGERS' }, null);
  assert.equal(none.title, 'HANGERS');
  assert.deepEqual(none.rows, [{ duct: 'NO HANGERS LAID OUT (TAKEOFF > MODIFY > LAY OUT HANGERS)' }]);
});

test('a hanger schedule as a shop table: its kind, its title, its size from the schedule', () => {
  assert.ok(SO.TABLE_KINDS.includes('hangers'));
  const r = SO.tableRecord('hangers');
  assert.equal(r.table.kind, 'hangers');
  assert.equal(r.table.title, 'HANGER SCHEDULE');
  assert.equal(SO.tableRecord('hangers', { title: ' HANGERS ' }).table.title, 'HANGERS');
  assert.match(SO.tableRecord('hangers', { rows: [] }).why, /only the construction table has rows/);
  const { job, parts } = make([RECT, ROUND]);
  const schedule = hangerSchedule(parts, hangerRules(STD, job));
  const full = SO.shopTableSize(r.table, { hangers: { schedule } });
  const empty = SO.shopTableSize(r.table, { hangers: null });
  assert.deepEqual(full, tableSize(hangerTable(r.table, schedule)));
  assert.ok(full.h > empty.h, 'two rows and the notes: taller than the empty one');
});

test('Edit View on a duct plan: hangers off, shown, shown with their rod lengths', () => {
  const v = { kind: 'ductplan' };
  SO.applyPlanEdit(v, { hangers: 'on' });
  assert.equal(v.hangers, 'on');
  SO.applyPlanEdit(v, { hangers: 'lengths' });
  assert.equal(v.hangers, 'lengths');
  SO.applyPlanEdit(v, { detail: 'fine' });
  assert.equal(v.hangers, 'lengths', 'left out: stays');
  SO.applyPlanEdit(v, { hangers: 'off' });
  assert.ok(!('hangers' in v));
  SO.applyPlanEdit(v, { hangers: 'sideways' });
  assert.ok(!('hangers' in v), 'anything else: off');
});
