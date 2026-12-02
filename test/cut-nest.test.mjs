// CUT (0.116.0): the nester. Every placement is checked on the true outlines (the part gap between parts, the edge
// margin to the sheet's edge), the grain rules are kept, parts go in holes only when asked, coil is cut to length,
// remnants are used first, and the utilization on made-up test sets is measured (printed, and held to a floor).
import test from 'node:test';
import assert from 'node:assert/strict';
import { nest, nestAsync, turnsFor, checkPlacement, remnantOf, cellFor } from '../src/cut/nest.js';
import { normalizePart, shapeOf, placePart, clash, partArea, insideOutline } from '../src/cut/geom.js';

const rect = (w, h) => ({ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] });
const notched = (w, h, n) => ({ outer: [[n, 0], [w - n, 0], [w - n, n], [w, n], [w, h - n], [w - n, h - n], [w - n, h], [n, h], [n, h - n], [0, h - n], [0, n], [n, n]], holes: [] });
const L = (a, b, t) => ({ outer: [[0, 0], [a, 0], [a, t], [t, t], [t, b], [0, b]], holes: [] });
const ring = (R, r) => ({ outer: { circle: [R, R, R] }, holes: [{ circle: [R, R, r] }] });
const part = (id, g, qty, grain = 'free', priority = 5) => ({ id, geom: normalizePart(g), qty, grain, priority });
const sheet = (w, h, extra = {}) => ({ id: `${h}x${w}`, name: `${h}" x ${w}"`, kind: 'sheet', w, h, qty: Infinity, ...extra });

/** Every placement on every sheet stands clear: the gap between parts, the margin to the edge. */
function assertClear(res, parts, { gap = 0.25, margin = 0.125, inHoles = true } = {}) {
  const by = new Map(parts.map((p) => [p.id, p]));
  for (const [k, s] of res.sheets.entries()) {
    const shapes = s.placed.map((q) => shapeOf(placePart(by.get(q.id).geom, q)));
    shapes.forEach((sh, i) => {
      const c = checkPlacement({ ...s.stock, w: s.stock.w }, shapes, i, { gap, margin, inHoles });
      assert.equal(c, null, `sheet ${k + 1} part ${i} (${s.placed[i].id}) stands clear (${JSON.stringify(c)})`);
    });
  }
}
const count = (res) => res.sheets.reduce((t, s) => t + s.placed.length, 0);

test('turns: free by the step, 0 or 180, none', () => {
  assert.deepEqual(turnsFor('free', 90), [0, 90, 180, 270]);
  assert.deepEqual(turnsFor('free', 45).length, 8);
  assert.deepEqual(turnsFor('0-180'), [0, 180]);
  assert.deepEqual(turnsFor('none'), [0]);
  assert.ok(cellFor({ w: 120, h: 60 }, 0.25) >= 0.125 && cellFor({ w: 120, h: 60 }, 0.25) <= 0.25, 'the grid cell');
});

test('squares on a 48 x 96: as many as fit at the gap and the margin (9 x 4 = 36 a sheet), every one clear', () => {
  const parts = [part('sq', rect(10, 10), 40)];
  const res = nest({ parts, stock: [sheet(96, 48)], timeLimit: 1500, tries: 2 });
  assert.equal(res.sheets.length, 2, 'two sheets');
  assert.equal(res.sheets[0].placed.length, 36, `36 on the first (${res.sheets[0].placed.length}): (96 - 2 x 1/8 + 1/4) / 10 1/4 = 9 along, 4 across`);
  assert.equal(count(res), 40, 'all 40 placed');
  assertClear(res, parts);
  // packed tight: the first one at the margin, the next one a part gap along
  const xs = [...new Set(res.sheets[0].placed.map((q) => Math.round(Math.min(q.x, q.x) * 1000) / 1000))].sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] - 0.125) < 1e-6, `the first at the edge margin (${xs[0]})`);
  assert.ok(Math.abs(xs[1] - 10.375) < 1e-6, `the next a part gap on (${xs[1]})`);
});

test('the rotation rules hold: none stays as drawn, 0-180 only turns over, free may turn a quarter', () => {
  const parts = [part('n', rect(40, 6), 6, 'none'), part('h', L(20, 14, 4), 6, '0-180'), part('f', rect(30, 8), 6, 'free')];
  const res = nest({ parts, stock: [sheet(96, 48)], timeLimit: 1500, tries: 3 });
  for (const s of res.sheets) for (const q of s.placed) {
    if (q.id === 'n') assert.equal(q.a, 0, 'none: as drawn');
    if (q.id === 'h') assert.ok(q.a === 0 || q.a === 180, `0-180: ${q.a}`);
    if (q.id === 'f') assert.ok([0, 90, 180, 270].includes(q.a), `free: quarter turns (${q.a})`);
  }
  assert.equal(count(res), 18);
  assertClear(res, parts);
});

test('parts in holes: discs go inside rings when allowed, never when not; less sheet used with them', () => {
  const parts = [part('ring', ring(10, 7), 4), part('disc', { outer: { circle: [0, 0, 6] }, holes: [] }, 4)];
  const on = nest({ parts, stock: [sheet(96, 48)], inHoles: true, timeLimit: 1500, tries: 3 });
  const off = nest({ parts, stock: [sheet(96, 48)], inHoles: false, timeLimit: 1500, tries: 3 });
  const inside = (res) => {
    const s = res.sheets[0];
    const sh = s.placed.map((q) => ({ id: q.id, s: shapeOf(placePart(parts.find((p) => p.id === q.id).geom, q)) }));
    return sh.filter((d) => d.id === 'disc' && sh.some((r) => r.id === 'ring' && insideOutline(d.s.outer[0], r.s))).length;
  };
  assert.ok(inside(on) >= 3, `with parts in holes, discs sit in the rings (${inside(on)})`);
  assert.equal(inside(off), 0, 'without, none does');
  assertClear(on, parts, { inHoles: true });
  assertClear(off, parts, { inHoles: false });
  const reach = (res) => Math.max(...res.sheets[0].placed.map((q) => shapeOf(placePart(parts.find((p) => p.id === q.id).geom, q)).box.x1));
  assert.ok(reach(on) < reach(off) - 5, `the nest is shorter with parts in holes (${reach(on).toFixed(2)} vs ${reach(off).toFixed(2)})`);
});

test('coil: cut as long as the parts need, the length to a separation offset past the farthest part', () => {
  const parts = [part('w', rect(30, 18), 5)];
  const res = nest({ parts, stock: [{ id: 'coil60', name: 'Coil', kind: 'coil', w: 118, h: 60, qty: Infinity }], timeLimit: 800, tries: 2, sepOffset: 0.125 });
  assert.equal(res.sheets.length, 1);
  const s = res.sheets[0];
  const reach = Math.max(...s.placed.map((q) => shapeOf(placePart(parts[0].geom, q)).box.x1));
  assert.ok(Math.abs(s.length - (reach + 0.125)) < 1e-9, `length = farthest part + 1/8 (${s.length} vs ${reach})`);
  assert.ok(Math.abs(s.used - s.length * 60) < 1e-9, 'used: the length cut off, the coil\'s width');
  assert.ok(s.util > 0.74, `two columns of 30" on 60.5" of coil: 2700 / (60.5 x 60) = 74.4% (${s.util.toFixed(3)})`);
});

test('stock: a remnant listed first takes what fits, a counted size runs out, what fits nowhere is left over', () => {
  const parts = [part('p', rect(20, 10), 6), part('big', rect(130, 10), 1)];
  const stock = [
    { id: 'rem1', name: 'Remnant 1', kind: 'remnant', w: 30, h: 48, qty: 1, remnant: 'rem1' },
    sheet(96, 48, { qty: 1 }),
  ];
  const res = nest({ parts, stock, timeLimit: 800, tries: 2 });
  assert.equal(res.sheets[0].stock.kind, 'remnant', 'the remnant first');
  assert.ok(res.sheets[0].placed.length >= 3, `the remnant holds what fits (${res.sheets[0].placed.length})`);
  assert.equal(res.sheets.length, 2, 'then the one sheet on hand');
  assert.deepEqual(res.left, [{ id: 'big', count: 1 }], 'the 130" part fits no sheet: left over');
  assertClear(res, parts);
  // a remnant of any shape: an L of sheet
  const shaped = { id: 'remL', name: 'L remnant', kind: 'remnant', w: 40, h: 40, qty: 1, outline: [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]] };
  const r2 = nest({ parts: [part('s', rect(8, 8), 4)], stock: [shaped], timeLimit: 600, tries: 1 });
  assert.equal(count(r2), 4, 'four fit in the L');
  assertClear(r2, [part('s', rect(8, 8), 4)]);
  for (const q of r2.sheets[0].placed) assert.ok(q.x + 8 <= 40 && q.y + 8 <= 40 && !(q.x + 8 > 10 + 1e-6 && q.y + 8 > 10 + 1e-6 && q.x > 0.124 && q.y > 9.874 && q.x < 10), 'each inside the L');
});

test('priority 1 is nested first: on a sheet too small for all, the first priority is placed', () => {
  const parts = [part('late', rect(40, 40), 1, 'free', 9), part('first', rect(40, 40), 1, 'free', 1)];
  const res = nest({ parts, stock: [sheet(48, 48, { qty: 1 })], timeLimit: 500, tries: 1 });
  assert.equal(res.sheets[0].placed[0].id, 'first', 'priority 1 on the sheet');
  assert.deepEqual(res.left, [{ id: 'late', count: 1 }]);
});

test('checks for moves made by hand: off, margin, overlap, close, clear; remnants a nest leaves', () => {
  const st = sheet(96, 48);
  const a = shapeOf(placePart(normalizePart(rect(10, 10)), { x: 1, y: 1, a: 0 }));
  const b = (x, y) => shapeOf(placePart(normalizePart(rect(10, 10)), { x, y, a: 0 }));
  assert.deepEqual(checkPlacement(st, [a, b(11.25, 1)], 1), null, 'clear');
  assert.equal(checkPlacement(st, [a, b(11.1, 1)], 1).kind, 'close');
  assert.equal(checkPlacement(st, [a, b(5, 1)], 1).kind, 'overlap');
  assert.equal(checkPlacement(st, [a, b(0.05, 30)], 1).kind, 'margin');
  assert.equal(checkPlacement(st, [a, b(90, 30)], 1).kind, 'off');
  const nested = { stock: st };
  const rem = remnantOf(nested, [a, b(20, 1)], { minSize: 12 });
  assert.equal(rem.kind, 'rect');
  assert.ok(Math.abs(rem.w - (96 - 30.25)) < 1e-9 && rem.h === 48, `the rectangle past the parts (${rem.w} x ${rem.h})`);
  const sh = remnantOf(nested, [a, b(40, 1)], { minSize: 12, shape: true, band: 2 });
  assert.equal(sh.kind, 'shape', 'the shape the parts leave');
  assert.ok(sh.area > rem.area * 0 + (96 - 50.25) * 48, `bigger than the rectangle past the farthest part (${sh.area.toFixed(1)})`);
  assert.equal(remnantOf({ stock: { ...st, kind: 'coil' } }, [a], {}), null, 'coil keeps no remnant');
});

test('a time limit is kept and nestAsync gives the same answer while yielding', async () => {
  const parts = [part('a', rect(12, 7), 30), part('b', L(14, 10, 3), 12)];
  const t0 = Date.now();
  const r = nest({ parts, stock: [sheet(96, 48)], timeLimit: 300, tries: 50 });
  assert.ok(Date.now() - t0 < 300 + 3000, 'stops near the limit (a try under way finishes)');
  assert.ok(r.tries >= 1 && r.tries < 50, `tries made: ${r.tries}`);
  let seen = 0;
  const ra = await nestAsync({ parts, stock: [sheet(96, 48)], timeLimit: 60000, tries: 2 }, { onProgress: () => { seen++; } });
  assert.equal(seen, 2, 'a progress call a try');
  assert.equal(count(ra), 42);
  let stopNow = false;
  const rs = await nestAsync({ parts, stock: [sheet(96, 48)], timeLimit: 60000, tries: 20 }, { onProgress: () => { stopNow = true; }, stop: () => stopNow });
  assert.equal(rs.tries, 1, 'stop ends it after the try under way');
});

test('utilization on made-up test sets (measured, held to a floor; printed for the report)', () => {
  const sets = [
    {
      name: 'duct shop mix on a 60 x 120 (wraps, cheeks with a take-off hole, L brackets, rings, discs, cleats)',
      parts: [
        part('wrap', notched(40, 18, 1), 4), part('cheek', { outer: [[0, 0], [24, 0], [24, 16], [0, 16]], holes: [{ circle: [12, 8, 4] }] }, 3),
        part('L', L(20, 14, 4), 6), part('ring', ring(7, 4.5), 4), part('disc', { outer: { circle: [0, 0, 3.5] }, holes: [] }, 6), part('cleat', rect(30, 2), 8, '0-180'),
      ],
      stock: [sheet(120, 60)], floor: 0.7,
    },
    {
      name: 'rectangles of assorted sizes on a 48 x 96',
      parts: [part('a', rect(23, 11), 6), part('b', rect(17, 9), 8), part('c', rect(31, 7), 5), part('d', rect(11, 11), 6), part('e', rect(46, 5), 3)],
      stock: [sheet(96, 48)], floor: 0.75,
    },
    {
      name: 'round parts on a 48 x 96 (rings with discs in their holes)',
      parts: [part('ring', ring(9, 6.5), 6), part('disc', { outer: { circle: [0, 0, 6] }, holes: [] }, 6), part('small', { outer: { circle: [0, 0, 2.5] }, holes: [] }, 10)],
      // 0.115.0: every disc in a ring (a 12" disc in a 13" hole: tried on the true outlines, not the grid) - 54.4% -> 66.8%
      stock: [sheet(96, 48)], floor: 0.6,
    },
  ];
  for (const s of sets) {
    const res = nest({ parts: s.parts, stock: s.stock, timeLimit: 2500, tries: 6 });
    assertClear(res, s.parts);
    const want = s.parts.reduce((t, p) => t + p.qty, 0);
    assert.equal(count(res) + res.left.reduce((t, l) => t + l.count, 0), want, 'every part placed or left over');
    // the utilization of the sheets the parts fill: every sheet but a last one partly used, else the whole
    const area = s.parts.reduce((t, p) => t + p.qty * partArea(p.geom), 0);
    const first = res.sheets[0];
    const full = res.sheets.length > 1 ? first.util : area / (Math.max(...first.placed.map((q) => shapeOf(placePart(s.parts.find((p) => p.id === q.id).geom, q)).box.x1)) * first.stock.h);
    console.log(`# utilization: ${s.name}: ${res.sheets.length} sheet(s), sheet 1 ${(first.util * 100).toFixed(1)}%, of the length used ${(full * 100).toFixed(1)}%, overall ${(res.util * 100).toFixed(1)}%, parts' area ${area.toFixed(0)} sq in, ${res.tries} tries, ${res.ms} ms`);
    assert.ok(full >= s.floor, `${s.name}: ${(full * 100).toFixed(1)}% >= ${s.floor * 100}%`);
  }
});

test('0.115.0 parts in holes with little to spare: every 12" disc goes in a 13" ring (the grid alone found room in some)', () => {
  const parts = [part('ring', ring(9, 6.5), 6), part('disc', { outer: { circle: [0, 0, 6] }, holes: [] }, 6)];
  const res = nest({ parts, stock: [sheet(96, 48)], timeLimit: 60000, tries: 2 });
  assertClear(res, parts);
  const sh = res.sheets[0].placed.map((q) => ({ id: q.id, s: shapeOf(placePart(parts.find((p) => p.id === q.id).geom, q)) }));
  const inRing = sh.filter((d) => d.id === 'disc' && sh.some((r) => r.id === 'ring' && insideOutline(d.s.outer[0], r.s))).length;
  assert.equal(inRing, 6, 'all six discs in rings');
  const reach = Math.max(...sh.map((x) => x.s.box.x1));
  assert.ok(reach <= Math.max(...sh.filter((x) => x.id === 'ring').map((x) => x.s.box.x1)) + 1e-9, `the discs take no sheet past the rings (${reach.toFixed(2)})`);
});

test('clash cross-check: nothing the nester places is closer than the gap by a direct pairwise test', () => {
  const parts = [part('n', notched(20, 12, 1.5), 10), part('d', { outer: { circle: [0, 0, 3] }, holes: [] }, 8)];
  const res = nest({ parts, stock: [sheet(96, 48)], gap: 0.5, margin: 0.25, timeLimit: 800, tries: 2 });
  for (const s of res.sheets) {
    const sh = s.placed.map((q) => shapeOf(placePart(parts.find((p) => p.id === q.id).geom, q)));
    for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) assert.equal(clash(sh[i], sh[j], 0.5), null, `parts ${i} and ${j} clear by 1/2"`);
    for (const x of sh) assert.ok(x.box.x0 >= 0.25 - 1e-9 && x.box.y0 >= 0.25 - 1e-9 && x.box.x1 <= 96 - 0.25 + 1e-9 && x.box.y1 <= 48 - 0.25 + 1e-9, 'inside the 1/4" margin');
  }
});
