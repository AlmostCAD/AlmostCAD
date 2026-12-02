// Cut list grouping, stock nesting and CSV / HTML output (pure functions, no kernel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupCutList, nestStock, stockPlan, cutListCSV, cutListHTML, familyIcon } from '../src/frames/cutlist.js';

const M = (id, label, length, a0 = 0, a1 = 0, wpf = 6.87, family = 'HSSR') => ({ bodyId: id, name: id, kind: 'member', label, family, wpf, length, angle0: a0, angle1: a1, weight: wpf * length / 12 });
const P = (id, label, w, l, t, weight) => ({ bodyId: id, name: id, kind: 'plate', label, family: 'PL', length: Math.max(w, l), width: Math.min(w, l), t, angle0: 0, angle1: 0, weight });

test('groups members by section, length to 1/16 and end angles in either order; plates by description', () => {
  const rows = [
    M('a', 'HSS3x3x3/16', 51), M('b', 'HSS3x3x3/16', 51.0001, 45, 45), M('c', 'HSS3x3x3/16', 51, 45, 45),
    M('d', 'HSS3x3x3/16', 28, 0, 22.5), M('e', 'HSS3x3x3/16', 28.01, 22.5, 0),
    M('f', 'W8x31', 120, 0, 0, 31, 'W'), M('g', 'L3x3x1/4', 30, 0, 0, 4.9, 'L'),
    P('p1', 'PL 1/2 x 6 x 6', 6, 6, 0.5, 4.96), P('p2', 'PL 1/2 x 6 x 6', 6, 6, 0.5, 4.96), P('p3', 'PL 1/2 x 6 x 6', 6, 6, 0.5, 5.10),
  ];
  const g = groupCutList(rows);
  // W first, then L, then HSS; plates last
  assert.deepEqual(g.items.map((i) => i.label), ['W8x31', 'L3x3x1/4', 'HSS3x3x3/16', 'HSS3x3x3/16', 'HSS3x3x3/16', 'PL 1/2 x 6 x 6', 'PL 1/2 x 6 x 6']);
  const hss = g.items.filter((i) => i.label === 'HSS3x3x3/16');
  assert.deepEqual(hss.map((i) => [i.qty, i.length, i.angle0, i.angle1]), [[2, 51, 45, 45], [1, 51, 0, 0], [2, 28, 22.5, 0]]);
  assert.deepEqual(g.items.map((i) => i.item), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(g.totals.pieces, 10);
  assert.equal(g.totals.members, 7);
  assert.equal(g.totals.plates, 3);
  assert.ok(Math.abs(g.totals.weight - rows.reduce((a, r) => a + r.weight, 0)) < 1e-9);
});

test('stock nesting: first-fit decreasing with kerf, over-length pieces reported', () => {
  const n = nestStock([100, 100, 100, 39, 39, 300], 240, 0.125);
  assert.deepEqual(n.long, [300]);
  assert.equal(n.sticks.length, 2);
  assert.deepEqual(n.sticks[0].cuts, [100, 100, 39]);
  assert.deepEqual(n.sticks[1].cuts, [100, 39]);
  assert.ok(Math.abs(n.sticks[0].drop - (240 - 239 - 0.375)) < 1e-9);
  // exact fit: the last piece needs no kerf after it
  assert.equal(nestStock([120, 119.875], 240, 0.125).sticks.length, 1);
  const plan = stockPlan(groupCutList([M('a', 'HSS3x3x3/16', 51), M('b', 'HSS3x3x3/16', 51), M('c', 'HSS3x3x3/16', 39), M('d', 'L2x2x1/4', 20, 0, 0, 3.19, 'L')]).items, { stick: 240, kerf: 0.125 });
  assert.deepEqual(plan.map((s) => [s.label, s.pieces, s.total, s.sticks]), [['L2x2x1/4', 1, 20, 1], ['HSS3x3x3/16', 3, 141, 1]]);
});

test('CSV and printable HTML carry items, totals and the stock plan', () => {
  const g = groupCutList([M('a', 'HSS3x3x3/16', 51, 45, 45), M('b', 'HSS3x3x3/16', 51, 45, 45), P('p', 'PL 1/2 x 6 x 6', 6, 6, 0.5, 4.96)]);
  const csv = cutListCSV(g, { docName: 'Stand, rev "A"', stick: 240, kerf: 0.125 });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'Cut list,"Stand, rev ""A"""');
  assert.match(lines[2], /^1,2,HSS3x3x3\/16,51\.0000,"51""",45°,45°,29\.20,58\.(39|40),a b$/);
  assert.match(lines[3], /^2,1,PL 1\/2 x 6 x 6,6\.0000,"6"" x 6""",,,4\.96,4\.96,p$/);
  assert.match(csv, /HSS3x3x3\/16,2,102\.0000,"8'-6""",1,/);
  const html = cutListHTML(g, { docName: '<Stand>', stick: 240, kerf: 0.125, date: new Date(2026, 9, 2) });
  assert.match(html, /&lt;Stand&gt;/);
  assert.match(html, /STOCK — 20'-0&quot; sticks, 1\/8&quot; kerf/);
  assert.match(html, /<td class="n">58\.4<\/td>/);
  assert.equal(familyIcon('HSSR'), 'fr-hss');
  assert.equal(familyIcon(null, 'gusset'), 'fr-gusset');
});
