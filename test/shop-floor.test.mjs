// SHOP workspace: the four pure modules behind the shop floor (no DOM, no three.js of their own; models.js, which does
// build with three.js, is imported only to measure the real machines' footprints and to build one plasma table).
// layout.js: the plan rectangle of a machine, the rows the generic shop is arranged in, the floor, the layout read from /
// written to the preferences, a free spot, overlaps, and the shop's own sizes and speeds over the generic ones.
// flow.js: the machines a piece goes through, in order. post.js: parts nested on a sheet and written as a compact-dialect
// program, read back with gcode.js. player.js: the playback clock.
// Every test asserts numbers. A defect in src/ is a `todo` test of the right behaviour (the suite stays green) with the
// evidence in its name.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  MACHINE_TYPES, LAYOUT, footprintRect, autoArrange, floorFor, layoutOf, layoutToPrefs, freeSpot, overlapping,
  placementProblem, machineParams, shopSpeeds, machineLimit,
} from '../src/shop/layout.js';
import { routeOf, piecesOf, machineFor, needsBeads } from '../src/shop/flow.js';
import { nestParts, writeProgram, SAMPLE_PARTS } from '../src/shop/post.js';
import { Player, clock } from '../src/shop/player.js';
import { parseGcode, analyzeProgram } from '../src/shop/gcode.js';
import { MACHINES, buildMachine, machineDefaults } from '../src/shop/models.js';

const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const nearPt = (p, q, tol = 1e-9, msg = '') => {
  assert.equal(p.length, q.length, `${msg}point size`);
  p.forEach((v, i) => near(v, q[i], tol, `${msg}[${i}] `));
};
const TAU = Math.PI * 2;

// ================================================================== layout.js: the footprints used below
// Twelve machines with made-up plan footprints (inches), none of them centred on its origin and the depths of a row
// differing, so every number below can be worked out by hand. 'lathe' is a type that stands in no row.
const FP = {
  pinSpotter: { x0: -40, x1: 40, y0: -30, y1: 30 },     // 80 x 60
  spotWelder: { x0: -20, x1: 20, y0: -20, y1: 30 },     // 40 x 50
  weldTable: { x0: -40, x1: 40, y0: -24, y1: 36 },      // 80 x 60
  tdc: { x0: -84, x1: 84, y0: -30, y1: 30 },            // 168 x 60
  pittsburgh: { x0: -55, x1: 55, y0: -30, y1: 30 },     // 110 x 60
  edger: { x0: -33, x1: 33, y0: -30, y1: 20 },          // 66 x 50
  beader: { x0: -30, x1: 30, y0: -24, y1: 36 },         // 60 x 60
  rolls: { x0: -24, x1: 24, y0: -20, y1: 30 },          // 48 x 50
  brake: { x0: -72, x1: 72, y0: -36, y1: 44 },          // 144 x 80 (the deepest of the forming row)
  laser: { x0: -130, x1: 130, y0: -40, y1: 60 },        // 260 x 100 (the deepest of the cutting row)
  plasma: { x0: -70, x1: 70, y0: -40, y1: 40 },         // 140 x 80
  shear: { x0: -66, x1: 66, y0: -30, y1: 30 },          // 132 x 60
  lathe: { x0: 0, x1: 30, y0: 0, y1: 20 },              // 30 x 20
};
const fp = (type) => FP[type];
const rectOf = (m) => footprintRect(m, fp(m.type));
const sepX = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1);
const sepY = (a, b) => Math.max(a.y0 - b.y1, b.y0 - a.y1);
const mach = (type, x, y, rot = 0, extra = {}) => ({ id: type, type, x, y, rot, ...extra });

// The generic shop of those footprints, worked out by hand with margin 72, aisle 48, row gap 96 (rows from the front):
//   joining row   y0 = 72   x0 = 72, 200, 288                          deepest 60  -> next row at 72 + 60 + 96  = 228
//   forming row   y0 = 228  x0 = 72, 288, 446, 560, 668, 764           deepest 80  -> next row at 228 + 80 + 96 = 404
//   cutting row   y0 = 404  x0 = 72, 380, 568                          deepest 100
// A machine's origin is its rectangle's front-left corner minus the footprint's x0 / y0.
const GENERIC = [
  ['pinSpotter', 112, 102], ['spotWelder', 220, 92], ['weldTable', 328, 96],
  ['tdc', 156, 258], ['pittsburgh', 343, 258], ['edger', 479, 258], ['beader', 590, 252], ['rolls', 692, 248], ['brake', 836, 264],
  ['laser', 202, 444], ['plasma', 450, 444], ['shear', 634, 434],
];
const GENERIC_FLOOR = { x: 1008, y: 576 };   // right-most 908 (brake) + 72 -> 21 squares of 48; back-most 504 (laser) + 72 = 576 = 12 squares

// ================================================================== layout.js: constants, footprintRect
test('layout: the twelve machine types in the shop catalog order, and the generic layout numbers the hand-worked tables use', () => {
  assert.equal(MACHINE_TYPES.length, 12);
  assert.deepEqual(MACHINE_TYPES, ['plasma', 'laser', 'shear', 'brake', 'tdc', 'pittsburgh', 'edger', 'beader', 'rolls', 'weldTable', 'spotWelder', 'pinSpotter']);
  assert.deepEqual(MACHINE_TYPES, MACHINES.map((m) => m.type), 'machines.json and the models.js catalog list the same machines');
  // the tables below are worked out with these: when the generic layout is retuned, this is the test that says so
  assert.equal(LAYOUT.margin, 72);
  assert.equal(LAYOUT.aisle, 48);
  assert.equal(LAYOUT.rowGap, 96);
  assert.equal(LAYOUT.grid, 48);
  assert.deepEqual(LAYOUT.rows, [['laser', 'plasma', 'shear'], ['tdc', 'pittsburgh', 'edger', 'beader', 'rolls', 'brake'], ['pinSpotter', 'spotWelder', 'weldTable']]);
  assert.deepEqual(LAYOUT.rows.flat().sort(), [...MACHINE_TYPES].sort(), 'every machine stands in exactly one row');
});

test('footprintRect: a footprint turned about the machine origin by 0 / 90 / 180 / 270 and moved to x, y', () => {
  const f = { x0: -10, x1: 30, y0: -5, y1: 15 };          // 40 wide, 20 deep, origin not in the middle
  const at = (rot) => footprintRect({ x: 100, y: 200, rot }, f);
  assert.deepEqual(at(0), { x0: 90, x1: 130, y0: 195, y1: 215 });
  assert.deepEqual(at(90), { x0: 85, x1: 105, y0: 190, y1: 230 });     // (x, y) -> (-y, x): the 40 side now runs along y
  assert.deepEqual(at(180), { x0: 70, x1: 110, y0: 185, y1: 205 });    // (x, y) -> (-x, -y)
  assert.deepEqual(at(270), { x0: 95, x1: 115, y0: 170, y1: 210 });    // (x, y) -> (y, -x)
  for (const rot of [0, 90, 180, 270]) {
    const r = at(rot);
    near((r.x1 - r.x0) * (r.y1 - r.y0), 800, 1e-9, `area at ${rot}: `);
    assert.ok(r.x0 < r.x1 && r.y0 < r.y1, `rot ${rot} keeps the corners in order`);
  }
  // quarter turns only: every other angle snaps to the nearest quarter turn, the same way layoutOf snaps it
  for (const [rot, as] of [[undefined, 0], [0, 0], [360, 0], [450, 90], [-90, 270], [-180, 180], [540, 180], [44, 0], [46, 90], [-45, 0], [135, 180], [225, 270]]) {
    assert.deepEqual(at(rot), at(as), `rot ${rot} reads as ${as}`);
  }
  assert.deepEqual(footprintRect({ x: 100, y: 200 }, f), at(0), 'a machine with no rot is not turned');
  // the footprint is moved, never changed
  assert.deepEqual(f, { x0: -10, x1: 30, y0: -5, y1: 15 });
  // a footprint whose corner is the origin swings about that corner
  assert.deepEqual(footprintRect({ x: 0, y: 0, rot: 90 }, { x0: 0, x1: 30, y0: 0, y1: 20 }), { x0: -20, x1: 0, y0: 0, y1: 30 });
  assert.deepEqual(footprintRect({ x: 0, y: 0, rot: 270 }, { x0: 0, x1: 30, y0: 0, y1: 20 }), { x0: 0, x1: 20, y0: -30, y1: 0 });
});

// ================================================================== layout.js: autoArrange, floorFor
test('autoArrange: all twelve machines in rows, cutting at the back, forming in the middle, joining at the front - exact places', () => {
  const placed = autoArrange(MACHINE_TYPES, fp);
  assert.equal(placed.length, 12);
  // the front row comes first in the result, then the forming row, then the cutting row; each row in the module's own order
  assert.deepEqual(placed.map((m) => [m.type, m.x, m.y]), GENERIC);
  for (const m of placed) { assert.equal(m.id, m.type); assert.equal(m.rot, 0); assert.deepEqual(Object.keys(m).sort(), ['id', 'rot', 'type', 'x', 'y']); }
  // the plan rectangles: a row shares one front line, the next machine stands an aisle (48) along, the next row a row gap (96) past the deepest
  const rows = { join: placed.slice(0, 3), form: placed.slice(3, 9), cut: placed.slice(9) };
  assert.deepEqual(rows.join.map((m) => rectOf(m).x0), [72, 200, 288]);
  assert.deepEqual(rows.form.map((m) => rectOf(m).x0), [72, 288, 446, 560, 668, 764]);
  assert.deepEqual(rows.cut.map((m) => rectOf(m).x0), [72, 380, 568]);
  assert.deepEqual(rows.join.map((m) => rectOf(m).y0), [72, 72, 72]);
  assert.deepEqual(rows.form.map((m) => rectOf(m).y0), Array(6).fill(228));
  assert.deepEqual(rows.cut.map((m) => rectOf(m).y0), [404, 404, 404]);
  assert.deepEqual(rectOf(placed[8]), { x0: 764, x1: 908, y0: 228, y1: 308 }, 'the brake, last of the forming row');
  assert.deepEqual(rectOf(placed[9]), { x0: 72, x1: 332, y0: 404, y1: 504 }, 'the laser, first of the cutting row');
  for (const row of Object.values(rows)) {
    for (let i = 0; i + 1 < row.length; i++) near(rectOf(row[i + 1]).x0 - rectOf(row[i]).x1, LAYOUT.aisle, 1e-9, `${row[i].type} -> ${row[i + 1].type} aisle: `);
  }
  assert.deepEqual(floorFor(placed, fp), GENERIC_FLOOR);
});

test('autoArrange: no two footprints overlap and every machine stays inside the floor margins (all twelve, the made-up footprints)', () => {
  const placed = autoArrange(MACHINE_TYPES, fp);
  const floor = floorFor(placed, fp);
  const rects = placed.map(rectOf);
  rects.forEach((r, i) => {
    assert.ok(r.x0 >= LAYOUT.margin - 1e-9 && r.y0 >= LAYOUT.margin - 1e-9, `${placed[i].id} keeps the front / left margin`);
    assert.ok(r.x1 <= floor.x - LAYOUT.margin + 1e-9 && r.y1 <= floor.y - LAYOUT.margin + 1e-9, `${placed[i].id} keeps the right / back margin`);
    for (let j = i + 1; j < rects.length; j++) {
      assert.ok(sepX(r, rects[j]) >= LAYOUT.aisle - 1e-9 || sepY(r, rects[j]) >= LAYOUT.aisle - 1e-9, `${placed[i].id} and ${placed[j].id} are an aisle apart`);
    }
  });
  assert.equal(overlapping({ machines: placed }, fp).size, 0);
});

test('autoArrange: the same on the real machines (models.js footprints at the generic sizes): rows, aisles, margins, no overlap', () => {
  const real = new Map(MACHINE_TYPES.map((t) => {
    const m = buildMachine(t, machineParams(t, {}));
    const f = { ...m.footprint };
    m.dispose();
    return [t, f];
  }));
  const rfp = (t) => real.get(t);
  const placed = autoArrange(MACHINE_TYPES, rfp);
  assert.equal(placed.length, 12);
  assert.deepEqual(new Set(placed.map((m) => m.type)), new Set(MACHINE_TYPES));
  const floor = floorFor(placed, rfp);
  const rect = (m) => footprintRect(m, rfp(m.type));
  const rects = placed.map(rect);
  rects.forEach((r, i) => {
    assert.ok(r.x1 > r.x0 && r.y1 > r.y0, `${placed[i].id} has a footprint`);
    assert.ok(r.x0 >= LAYOUT.margin - 1e-6 && r.y0 >= LAYOUT.margin - 1e-6, `${placed[i].id} keeps the front / left margin`);
    assert.ok(r.x1 <= floor.x - LAYOUT.margin + 1e-6 && r.y1 <= floor.y - LAYOUT.margin + 1e-6, `${placed[i].id} keeps the right / back margin`);
    for (let j = i + 1; j < rects.length; j++) {
      assert.ok(sepX(r, rects[j]) >= LAYOUT.aisle - 1e-6 || sepY(r, rects[j]) >= LAYOUT.aisle - 1e-6, `${placed[i].id} and ${placed[j].id} are an aisle apart`);
    }
  });
  assert.equal(overlapping({ machines: placed }, rfp).size, 0);
  // the rows: all joining machines on one front line (y0 = margin), forming behind them, cutting at the back
  const front = (types) => placed.filter((m) => types.includes(m.type)).map((m) => rect(m).y0);
  const joinY = front(['pinSpotter', 'spotWelder', 'weldTable']), formY = front(LAYOUT.rows[1]), cutY = front(LAYOUT.rows[0]);
  for (const ys of [joinY, formY, cutY]) assert.ok(ys.every((y) => Math.abs(y - ys[0]) < 1e-6), `a row shares one front line: ${ys}`);
  near(joinY[0], LAYOUT.margin, 1e-6);
  assert.ok(formY[0] >= joinY[0] + LAYOUT.rowGap && cutY[0] >= formY[0] + LAYOUT.rowGap, `rows run front to back: ${joinY[0]} < ${formY[0]} < ${cutY[0]}`);
  // left to right in each row in the module's order, an aisle apart
  for (const row of LAYOUT.rows) {
    const xs = row.map((t) => rect(placed.find((m) => m.type === t)));
    for (let i = 0; i + 1 < xs.length; i++) near(xs[i + 1].x0 - xs[i].x1, LAYOUT.aisle, 1e-6, `${row[i]} -> ${row[i + 1]}: `);
  }
  // the floor is whole grid squares
  near(floor.x % LAYOUT.grid, 0, 1e-9);
  near(floor.y % LAYOUT.grid, 0, 1e-9);
});

test('autoArrange: repeats get ids type, type-2 ...; an unlisted type goes in a last row, which is the front; empty in, empty out', () => {
  const placed = autoArrange(['plasma', 'plasma', 'lathe'], fp);
  // the unlisted type is the last row listed, and the last row listed is the front one: it comes first, at y = margin
  assert.deepEqual(placed, [
    { id: 'lathe', type: 'lathe', x: 72, y: 72, rot: 0 },                        // rect 72..102 x 72..92
    { id: 'plasma', type: 'plasma', x: 142, y: 228, rot: 0 },                    // cutting row behind: 72 + 20 + 96 = 188 -> y0 188, +40
    { id: 'plasma-2', type: 'plasma', x: 330, y: 228, rot: 0 },                  // 72 + 140 + 48 = 260 -> +70
  ]);
  assert.deepEqual(rectOf(placed[1]), { x0: 72, x1: 212, y0: 188, y1: 268 });
  assert.deepEqual(rectOf(placed[2]), { x0: 260, x1: 400, y0: 188, y1: 268 });
  // three of a kind
  assert.deepEqual(autoArrange(['shear', 'shear', 'shear'], fp).map((m) => m.id), ['shear', 'shear-2', 'shear-3']);
  assert.deepEqual(autoArrange([], fp), []);
  // the order of the result is the shop's rows, never the order asked for: a caller pairs by id or type, not by index
  assert.deepEqual(autoArrange(['plasma', 'laser'], fp).map((m) => m.type), ['laser', 'plasma']);
  assert.deepEqual(autoArrange(['brake', 'weldTable', 'shear'], fp).map((m) => m.type), ['weldTable', 'brake', 'shear']);
  // a single machine stands at the margin, whatever its footprint's corner
  assert.deepEqual(autoArrange(['shear'], fp), [{ id: 'shear', type: 'shear', x: 72 + 66, y: 72 + 30, rot: 0 }]);
  // the input list is left alone
  const types = ['plasma', 'laser'];
  autoArrange(types, fp);
  assert.deepEqual(types, ['plasma', 'laser']);
});

test('floorFor: every machine plus the margin all round, in whole grid squares, never under 4 x 4 squares', () => {
  assert.deepEqual(floorFor([], fp), { x: 192, y: 192 });                                  // 4 x 48
  assert.deepEqual(floorFor([mach('lathe', 0, 0)], fp), { x: 192, y: 192 });              // 30 + 72 -> 3 squares: raised to 4
  // 408 + 72 = 480 = 10 squares exactly: no spare square; one hair more is the next square
  const wide = { x0: 0, x1: 408, y0: 0, y1: 100 };
  assert.deepEqual(floorFor([mach('x', 0, 0)], () => wide), { x: 480, y: 192 });
  assert.deepEqual(floorFor([mach('x', 0.5, 0)], () => wide), { x: 528, y: 192 });
  assert.deepEqual(floorFor(autoArrange(MACHINE_TYPES, fp), fp), GENERIC_FLOOR);
  // a turned machine counts with its turned rectangle: the brake (144 x 80) turned makes the floor deeper, not wider
  const flat = floorFor([mach('brake', 400, 300)], fp);                                   // x1 472, y1 344
  const turned = floorFor([mach('brake', 400, 300, 90)], fp);                             // x1 436, y1 372
  assert.deepEqual(flat, { x: 576, y: 432 });                                              // ceil(544/48) = 12, ceil(416/48) = 9
  assert.deepEqual(turned, { x: 528, y: 480 });                                            // ceil(508/48) = 11, ceil(444/48) = 10
  // only the right and back edges count (the floor's corner is the origin)
  assert.deepEqual(floorFor([mach('brake', 400, 300), mach('lathe', 5, 5)], fp), flat);
});

// ================================================================== layout.js: layoutOf, layoutToPrefs, freeSpot, overlapping
test('layoutOf: with nothing saved it uses the defaults - the generic shop, sized to fit, labels and arrows on', () => {
  const junk = [undefined, null, {}, { shop: null }, { shop: 'junk' }, { shop: {} }, { shop: { machines: 'no', floor: 5 } }, { fab: { brake: { length: 99 } } }];
  for (const prefs of junk) {
    const L = layoutOf(prefs, fp);
    const why = JSON.stringify(prefs);
    assert.deepEqual(L.machines.map((m) => [m.type, m.x, m.y]), GENERIC, why);
    assert.deepEqual(L.machines, autoArrange(MACHINE_TYPES, fp), why);
    assert.deepEqual(L.floor, GENERIC_FLOOR, why);
    assert.equal(L.floorSet, false, why);
    assert.equal(L.custom, false, why);
    assert.equal(L.labels, true, why);
    assert.equal(L.arrows, true, why);
  }
});

test('layoutOf: it drops bad entries (unknown type, NaN / missing / text x or y), makes ids unique and keeps the rest in order', () => {
  const raw = [
    { id: 'a', type: 'plasma', x: 100, y: 50, rot: 0 },
    { id: 'b', type: 'lathe', x: 10, y: 10 },                 // not a machine of the shop
    { id: 'c', type: 'brake', x: NaN, y: 10 },                // NaN x
    { id: 'd', type: 'brake', x: 10, y: Infinity },
    { id: 'e', type: 'brake', x: '10', y: 10 },               // a number typed as text
    { id: 'f', type: 'brake', y: 10 },                        // no x
    null, 7, 'plasma',                                        // not entries at all
    { type: 'shear', x: 5, y: 6 },                            // no id: the type is the id
    { type: 'shear', x: 7, y: 8 },                            // the id shear is taken: shear-2
    { id: 'shear', type: 'shear', x: 1, y: 2 },               // taken twice over: shear-3
    { id: 'a', type: 'laser', x: 0, y: 0, rot: 90 },          // another a: laser-2 (its own type)
  ];
  const L = layoutOf({ shop: { machines: raw } }, fp);
  assert.deepEqual(L.machines.map((m) => [m.id, m.type, m.x, m.y]), [
    ['a', 'plasma', 100, 50], ['shear', 'shear', 5, 6], ['shear-2', 'shear', 7, 8], ['shear-3', 'shear', 1, 2], ['laser-2', 'laser', 0, 0],
  ]);
  assert.equal(L.custom, true);
  assert.equal(new Set(L.machines.map((m) => m.id)).size, 5);
  assert.equal(raw.length, 13, 'the preferences are read, not changed');
  assert.deepEqual(raw[0], { id: 'a', type: 'plasma', x: 100, y: 50, rot: 0 });
  // every machine entry holds exactly id, type, x, y, rot (and a name only when it has one)
  for (const m of L.machines) assert.deepEqual(Object.keys(m).sort(), ['id', 'rot', 'type', 'x', 'y']);
  // the shop's own empty floor is the shop's own: nothing is put back
  const none = layoutOf({ shop: { machines: [] } }, fp);
  assert.deepEqual(none.machines, []);
  assert.equal(none.custom, true);
  assert.deepEqual(none.floor, { x: 192, y: 192 });
  // all entries bad: the same empty shop
  assert.deepEqual(layoutOf({ shop: { machines: [{ type: 'lathe', x: 1, y: 1 }, { type: 'plasma', x: NaN, y: 1 }] } }, fp).machines, []);
});

test('layoutOf: rotations snap to quarter turns, names are trimmed and cut to 80, x and y are kept as saved', () => {
  const at = (extra) => ({ x: 0, y: 0, ...extra });
  const L = layoutOf({ shop: { machines: [
    at({ type: 'plasma', rot: 100 }), at({ type: 'laser', rot: 200 }), at({ type: 'shear', rot: -90 }), at({ type: 'brake', rot: 450 }),
    at({ type: 'tdc', rot: 360 }), at({ type: 'edger', rot: 44 }), at({ type: 'beader', rot: 46 }), at({ type: 'rolls' }), at({ type: 'weldTable', rot: -45 }),
  ] } }, fp);
  assert.deepEqual(L.machines.map((m) => m.rot), [90, 180, 270, 90, 0, 0, 90, 0, 0]);
  const named = layoutOf({ shop: { machines: [
    at({ type: 'plasma', name: '  Big Red  ' }), at({ type: 'laser', name: '   ' }), at({ type: 'shear', name: 'x'.repeat(100) }),
    at({ type: 'brake', name: 42 }), at({ type: 'tdc' }),
  ] } }, fp).machines;
  assert.equal(named[0].name, 'Big Red');
  assert.equal(named[1].name, undefined);
  assert.equal('name' in named[1], false);
  assert.equal(named[2].name.length, 80);
  assert.equal(named[2].name, 'x'.repeat(80));
  assert.equal('name' in named[3], false);
  assert.equal('name' in named[4], false);
  const exact = layoutOf({ shop: { machines: [{ type: 'plasma', x: 12.3456789, y: -4.5 }] } }, fp).machines[0];
  assert.equal(exact.x, 12.3456789);
  assert.equal(exact.y, -4.5);
  // the labels and the arrows go off only when saved as false
  const flags = (shop) => { const L = layoutOf({ shop }, fp); return [L.labels, L.arrows]; };
  assert.deepEqual(flags({ labels: false, arrows: false }), [false, false]);
  assert.deepEqual(flags({ labels: false }), [false, true]);
  assert.deepEqual(flags({ arrows: false }), [true, false]);
  assert.deepEqual(flags({ labels: 0, arrows: null }), [true, true]);
});

test('layoutOf: it keeps a saved floor size as saved (even smaller than the machines), and sizes the floor to fit when none is saved', () => {
  const machines = [{ id: 'plasma', type: 'plasma', x: 142, y: 112, rot: 0 }];       // rectangle 72..212 x 72..152
  const saved = { x: 600, y: 480 };
  const L = layoutOf({ shop: { machines, floor: saved } }, fp);
  assert.deepEqual(L.floor, { x: 600, y: 480 });
  assert.equal(L.floorSet, true);
  assert.notEqual(L.floor, saved, 'a copy, not the preferences object');
  assert.deepEqual(layoutOf({ shop: { machines, floor: { x: 100, y: 100 } } }, fp).floor, { x: 100, y: 100 });
  // none saved (or a broken one): ceil((212 + 72) / 48) = 6 squares, ceil((152 + 72) / 48) = 5 squares
  for (const floor of [undefined, null, {}, { x: 600 }, { y: 480 }, { x: 0, y: 100 }, { x: 100, y: -1 }, { x: '600', y: 480 }, { x: NaN, y: 480 }, { x: Infinity, y: 480 }, 'big', 600]) {
    const E = layoutOf({ shop: { machines, floor } }, fp);
    assert.deepEqual(E.floor, { x: 288, y: 240 }, JSON.stringify(floor));
    assert.equal(E.floorSet, false, JSON.stringify(floor));
  }
  // a typed floor goes with the generic shop too (the machines are not the shop's own yet)
  const G = layoutOf({ shop: { floor: { x: 2000, y: 1500 } } }, fp);
  assert.equal(G.custom, false);
  assert.equal(G.floorSet, true);
  assert.deepEqual(G.floor, { x: 2000, y: 1500 });
  assert.deepEqual(G.machines.map((m) => [m.type, m.x, m.y]), GENERIC);
});

test('layoutToPrefs -> layoutOf: a saved layout comes back as it was (positions to 3 decimals, the floor only when typed)', () => {
  const L = layoutOf({ shop: { machines: [
    { id: 'plasma', type: 'plasma', x: 142.123456, y: 112.9996, rot: 90, name: 'Plasma' },
    { id: 'brake', type: 'brake', x: 400, y: 300 },
  ], floor: { x: 720, y: 600 }, labels: false, arrows: true } }, fp);
  assert.equal(L.machines[0].x, 142.123456, 'layoutOf keeps the numbers as given');
  const prefs = layoutToPrefs(L);
  assert.deepEqual(prefs, {
    machines: [{ id: 'plasma', type: 'plasma', x: 142.123, y: 113, rot: 90, name: 'Plasma' }, { id: 'brake', type: 'brake', x: 400, y: 300, rot: 0 }],
    floor: { x: 720, y: 600 }, labels: false, arrows: true,
  });
  const back = layoutOf({ shop: JSON.parse(JSON.stringify(prefs)) }, fp);
  assert.deepEqual(back.machines, [{ id: 'plasma', type: 'plasma', x: 142.123, y: 113, rot: 90, name: 'Plasma' }, { id: 'brake', type: 'brake', x: 400, y: 300, rot: 0 }]);
  assert.deepEqual(back.floor, { x: 720, y: 600 });
  assert.equal(back.floorSet, true);
  assert.equal(back.labels, false);
  assert.equal(back.arrows, true);
  assert.equal(back.custom, true);
  assert.deepEqual(layoutToPrefs(back), prefs, 'saving what was read gives the same preferences');
  // a floor that was never typed stays unsaved: it is sized to fit again
  const fit = layoutToPrefs(layoutOf({ shop: { machines: [{ type: 'plasma', x: 142, y: 112 }] } }, fp));
  assert.equal(fit.floor, null);
  assert.deepEqual(layoutOf({ shop: fit }, fp).floor, { x: 288, y: 240 });
  // the generic shop saved: the same machines on the same floor, now the shop's own
  const gen = layoutToPrefs(layoutOf({}, fp));
  assert.equal(gen.machines.length, 12);
  assert.equal(gen.floor, null);
  const genBack = layoutOf({ shop: gen }, fp);
  assert.deepEqual(genBack.machines.map((m) => [m.type, m.x, m.y]), GENERIC);
  assert.deepEqual(genBack.floor, GENERIC_FLOOR);
  assert.equal(genBack.custom, true);
  // a machine without a rot saves 0
  assert.equal(layoutToPrefs({ machines: [{ id: 'a', type: 'plasma', x: 1, y: 2 }], floor: { x: 1, y: 1 }, floorSet: false }).machines[0].rot, 0);
});

test('freeSpot: the first place along the front rows, an aisle clear of every machine and inside the floor; else past the right end', () => {
  // a plasma at the front corner (rectangle 72..212 x 72..152); a shear is 132 x 60, origin 66 / 30 in from its corner
  const one = { machines: [mach('plasma', 142, 112)], floor: { x: 480, y: 480 } };
  // along the front line the first column an aisle clear of 212 (260) on the 24 grid from 72 is 264 (240 is 20 short)
  assert.deepEqual(freeSpot(one, 'shear', fp), { x: 264 + 66, y: 72 + 30 });
  // a floor too narrow for that: the next row clear of the plasma's back (152 + 48 = 200 -> 216 on the grid), at the left margin
  assert.deepEqual(freeSpot({ ...one, floor: { x: 340, y: 480 } }, 'shear', fp), { x: 72 + 66, y: 216 + 30 });
  // no room anywhere: an aisle past the right end of everything, on the front line
  assert.deepEqual(freeSpot({ ...one, floor: { x: 200, y: 200 } }, 'shear', fp), { x: 212 + 48 + 66, y: 72 + 30 });
  // an empty floor: the corner at the margin
  assert.deepEqual(freeSpot({ machines: [], floor: { x: 480, y: 480 } }, 'shear', fp), { x: 72 + 66, y: 72 + 30 });
  assert.deepEqual(freeSpot({ machines: [], floor: { x: 100, y: 100 } }, 'shear', fp), { x: 72 + 48 + 66, y: 72 + 30 });
  // the generic shop: the front row is full to 368, so the new welding table (80 x 60) stands at 432 (408 is 8 short of the aisle)
  const generic = layoutOf({}, fp);
  assert.deepEqual(freeSpot(generic, 'weldTable', fp), { x: 432 + 40, y: 72 + 24 });
  // a machine's own rectangle is what is kept clear, so a machine turned a quarter turn is not in the way of where it was
  assert.deepEqual(freeSpot({ machines: [mach('plasma', 142, 112, 90)], floor: { x: 480, y: 480 } }, 'shear', fp), { x: 240 + 66, y: 72 + 30 });
});

test('freeSpot: whatever the type, the spot is clear of every machine by an aisle, never overlapping, and adding there keeps the layout clean', () => {
  const generic = layoutOf({}, fp);
  for (const type of MACHINE_TYPES) {
    const spot = freeSpot(generic, type, fp);
    const r = footprintRect({ x: spot.x, y: spot.y, rot: 0 }, fp(type));
    assert.ok(r.x0 >= LAYOUT.margin - 1e-9 && r.y0 >= LAYOUT.margin - 1e-9, `${type} starts inside the margin: ${JSON.stringify(r)}`);
    for (const m of generic.machines) {
      const o = rectOf(m);
      assert.ok(sepX(r, o) >= LAYOUT.aisle - 1e-5 || sepY(r, o) >= LAYOUT.aisle - 1e-5, `${type} is an aisle from ${m.id}`);
    }
    const added = { ...generic, machines: [...generic.machines, { id: 'new', type, x: spot.x, y: spot.y, rot: 0 }] };
    assert.equal(overlapping(added, fp).size, 0, `${type} overlaps nothing`);
  }
  // one after another, on a floor that fills up: still never an overlap, still an aisle apart
  let layout = { machines: [], floor: { x: 480, y: 336 } };
  for (let i = 0; i < 8; i++) {
    const type = MACHINE_TYPES[(i * 5) % 12];
    const spot = freeSpot(layout, type, fp);
    layout = { ...layout, machines: [...layout.machines, { id: `m${i}`, type, x: spot.x, y: spot.y, rot: 0 }] };
    const rects = layout.machines.map(rectOf);
    rects.forEach((a, k) => rects.slice(k + 1).forEach((b) => assert.ok(sepX(a, b) >= LAYOUT.aisle - 1e-5 || sepY(a, b) >= LAYOUT.aisle - 1e-5, `step ${i}`)));
  }
  assert.equal(layout.machines.length, 8);
});

test('overlapping: the machines whose footprints overlap another, by id; touching is not overlapping, rotation counts', () => {
  const planted = { machines: [mach('plasma', 142, 112), mach('shear', 200, 112), mach('brake', 836, 264), mach('laser', 202, 444)] };
  // the plasma (72..212 x 72..152) and the shear (134..266 x 82..142) share a patch; the other two stand clear
  assert.deepEqual(overlapping(planted, fp), new Set(['plasma', 'shear']));
  assert.ok(overlapping(planted, fp) instanceof Set);
  assert.deepEqual(overlapping({ machines: [] }, fp), new Set());
  assert.deepEqual(overlapping({ machines: [mach('plasma', 142, 112)] }, fp), new Set());
  // edge to edge (the weldTable's left side on the plasma's right side, x = 212) is not an overlap; 1e-7 is not; 1e-3 is
  const edge = (x) => overlapping({ machines: [mach('plasma', 142, 112), mach('weldTable', x, 112)] }, fp);
  assert.deepEqual(edge(252), new Set());
  assert.deepEqual(edge(252 - 1e-7), new Set());
  assert.deepEqual(edge(252 - 1e-3), new Set(['plasma', 'weldTable']));
  assert.deepEqual(edge(252.001), new Set(), 'a thousandth apart');
  // a chain: A hits B, B hits C, A and C are apart: all three are flagged
  const chain = { machines: [mach('brake', 200, 200), { ...mach('brake', 330, 200), id: 'b2' }, { ...mach('brake', 460, 200), id: 'b3' }] };
  assert.deepEqual(overlapping(chain, fp), new Set(['brake', 'b2', 'b3']));
  // the turn decides: the shear below the brake (brake 328..472 x 264..344, shear 334..466 x 370..430) is clear ...
  const clear = { machines: [mach('brake', 400, 300), mach('shear', 400, 400)] };
  assert.deepEqual(overlapping(clear, fp), new Set());
  // ... until the brake is turned (356..436 x 228..372 reaches 2 into the shear) or the shear is (370..430 x 334..466 reaches 10 into the brake)
  assert.deepEqual(overlapping({ machines: [mach('brake', 400, 300, 90), mach('shear', 400, 400)] }, fp), new Set(['brake', 'shear']));
  assert.deepEqual(overlapping({ machines: [mach('brake', 400, 300), mach('shear', 400, 400, 90)] }, fp), new Set(['brake', 'shear']));
  assert.deepEqual(overlapping({ machines: [mach('brake', 400, 300, 180), mach('shear', 400, 400, 180)] }, fp), new Set());
});

test('overlapping: a hidden machine is not in the way (it is not shown)', () => {
  const L = { machines: [mach('plasma', 142, 112), mach('shear', 200, 112, 0, { hidden: true })] };
  assert.deepEqual(overlapping(L, fp), new Set());
  L.machines[1].hidden = false;
  assert.deepEqual(overlapping(L, fp), new Set(['plasma', 'shear']));
});

test('placementProblem: on another machine (which one), off the floor (in front, left, past a typed floor, past maxFloor), else null', () => {
  const L = { machines: [mach('plasma', 142, 112), mach('brake', 836, 264)], floor: { x: 1000, y: 600 }, floorSet: false };
  // the shear dropped on the plasma (72..212 x 72..152): which machine it stands on
  assert.deepEqual(placementProblem(L, mach('shear', 200, 112), fp), { kind: 'overlap', other: 'plasma' });
  assert.deepEqual(placementProblem(L, mach('shear', 400, 112), fp), null);
  // the machine itself is not in its own way (moved a little, or turned where it stands)
  assert.equal(placementProblem(L, mach('plasma', 150, 120), fp), null);
  assert.equal(placementProblem(L, mach('brake', 836, 264, 90), fp), null);
  // turned into its neighbour: the brake turned at 300, 300 reaches 300 - 44 .. 300 + 36 across, 300 - 72 .. 300 + 72 deep
  assert.deepEqual(placementProblem({ ...L, machines: [...L.machines, mach('shear', 300, 400)] }, mach('brake', 300, 300, 90), fp), { kind: 'overlap', other: 'shear' });
  // edge to edge is fine (the weld table's left side on the plasma's right side, x = 212)
  assert.equal(placementProblem(L, mach('weldTable', 252, 112), fp), null);
  // off the floor: in front of or left of its corner
  assert.deepEqual(placementProblem(L, mach('shear', 60, 400), fp), { kind: 'off' });          // x0 = 60 - 66 < 0
  assert.deepEqual(placementProblem(L, mach('shear', 400, 20), fp), { kind: 'off' });          // y0 = 20 - 30 < 0
  assert.equal(placementProblem(L, mach('shear', 66, 30), fp), null);                           // on the corner exactly
  // a floor sized to fit grows with the machines, up to maxFloor; a typed floor does not
  assert.equal(placementProblem(L, mach('shear', 2000, 400), fp), null);
  assert.deepEqual(placementProblem(L, mach('shear', LAYOUT.maxFloor, 400), fp), { kind: 'off' });
  assert.deepEqual(placementProblem(L, mach('shear', 400, 99999), fp), { kind: 'off' });
  const typed = { ...L, floorSet: true };
  assert.deepEqual(placementProblem(typed, mach('shear', 990, 400), fp), { kind: 'off' });     // x1 = 1056 > 1000
  assert.equal(placementProblem(typed, mach('shear', 934, 400), fp), null);                     // x1 = 1000
  // not a number: off
  assert.deepEqual(placementProblem(L, mach('shear', NaN, 400), fp), { kind: 'off' });
  // a hidden machine is not in the way
  assert.equal(placementProblem({ ...L, machines: [{ ...L.machines[0], hidden: true }] }, mach('shear', 200, 112), fp), null);
  assert.equal(LAYOUT.maxFloor, 3600);
});

test('autoArrange: entries keep their ids, so two machines of a type each get a place of their own (Arrange in Rows)', () => {
  const items = [{ id: 'b-big', type: 'brake' }, { id: 'p1', type: 'plasma' }, { id: 'b-small', type: 'brake' }, { id: 'w', type: 'weldTable' }];
  const out = autoArrange(items, fp);
  assert.deepEqual(out.map((m) => m.id).sort(), ['b-big', 'b-small', 'p1', 'w']);
  const by = Object.fromEntries(out.map((m) => [m.id, m]));
  assert.deepEqual([by['b-big'].type, by['b-small'].type, by.p1.type, by.w.type], ['brake', 'brake', 'plasma', 'weldTable']);
  // the two brakes stand side by side in the forming row, the first listed on the left, an aisle apart
  const a = rectOf(by['b-big']), b = rectOf(by['b-small']);
  assert.equal(a.y0, b.y0);
  near(b.x0 - a.x1, LAYOUT.aisle);
  assert.deepEqual(overlapping({ machines: out }, fp), new Set());
  // the same places as by type alone: only the ids differ
  assert.deepEqual(out.map(({ id, ...r }) => r), autoArrange(items.map((m) => m.type), fp).map(({ id, ...r }) => r));
});

test('layoutToPrefs -> layoutOf: a hidden machine stays hidden (and only true counts)', () => {
  const L = layoutOf({ shop: { machines: [mach('plasma', 142, 112, 0, { hidden: true }), mach('shear', 400, 112), mach('brake', 836, 264, 0, { hidden: 'yes' })] } }, fp);
  assert.deepEqual(L.machines.map((m) => m.hidden), [true, undefined, undefined]);
  const back = layoutOf({ shop: layoutToPrefs(L) }, fp);
  assert.deepEqual(back.machines.map((m) => !!m.hidden), [true, false, false]);
  assert.deepEqual(layoutToPrefs(L).machines.map((m) => 'hidden' in m), [true, false, false]);
});

// ================================================================== layout.js: the shop's own sizes, speeds and limits over the generic ones
const GEN = {
  plasma: { bedX: 120, bedY: 60, tableZ: 30, cutHeight: 0.0625 },
  laser: { bedX: 240, bedY: 60, tableZ: 34, coilDia: 48, coilWidth: 60 },
  shear: { length: 120, bedZ: 34 },
  brake: { length: 144, tons: 120, dieV: 0.5, dieTop: 38, open: 6 },
  tdc: { length: 168, stations: 14, passZ: 36, passY: -6 },
  pittsburgh: { length: 110, stations: 11, passZ: 36, passY: -6 },
  edger: { length: 66, stations: 6, passZ: 36, passY: -6 },
  beader: { length: 60, stations: 2, passZ: 36, passY: 0, throat: 24 },
  rolls: { rollLength: 48, topDia: 3, bottomDia: 3, backDia: 2.5, pinchZ: 36 },
  weldTable: { topX: 72, topY: 40, topZ: 35 },
  spotWelder: { throat: 18, tipZ: 38 },
  pinSpotter: { tableX: 60, tableY: 48, tableZ: 34 },
};

test('machineParams: with no shop numbers entered every machine gets its generic size (the models.js defaults), as a fresh copy', () => {
  for (const type of MACHINE_TYPES) {
    for (const prefs of [undefined, null, {}, { fab: null }, { fab: 'x' }, { fab: {} }, { fab: { cutting: {} } }, { shop: { machines: [] } }]) {
      assert.deepEqual(machineParams(type, prefs), GEN[type], `${type} ${JSON.stringify(prefs)}`);
    }
    assert.deepEqual(machineParams(type, {}), machineDefaults(type), `${type}: the same numbers models.js builds with`);
  }
  assert.deepEqual(machineParams('lathe', {}), {}, 'an unknown type has no size');
  const a = machineParams('plasma', {});
  a.bedX = 1;
  assert.equal(machineParams('plasma', {}).bedX, 120, 'changing a result does not change the next one');
  const prefs = { fab: { brake: { length: 192 }, cutting: { plasma: { x: 60, y: 144 } } } };
  const before = JSON.stringify(prefs);
  machineParams('brake', prefs); machineParams('plasma', prefs);
  assert.equal(JSON.stringify(prefs), before, 'the preferences are read, not changed');
});

test('machineParams: the plasma and laser tables come from fab.cutting - the long side runs along X, whichever way it was entered', () => {
  const fab = { cutting: { plasma: { x: 60, y: 144 }, laser: { x: 72, y: 288, on: false } } };
  assert.deepEqual(machineParams('plasma', { fab }), { bedX: 144, bedY: 60, tableZ: 30, cutHeight: 0.0625 });
  assert.deepEqual(machineParams('laser', { fab }), { bedX: 288, bedY: 72, tableZ: 34, coilDia: 48, coilWidth: 60 });
  assert.deepEqual(machineParams('plasma', { fab: { cutting: { plasma: { x: 144, y: 60 } } } }), { bedX: 144, bedY: 60, tableZ: 30, cutHeight: 0.0625 });
  assert.deepEqual(machineParams('plasma', { fab: { cutting: { plasma: { x: 48, y: 48 } } } }), { bedX: 48, bedY: 48, tableZ: 30, cutHeight: 0.0625 });
  // each table is its own machine's
  assert.deepEqual(machineParams('laser', { fab: { cutting: { plasma: { x: 60, y: 144 } } } }), GEN.laser);
  assert.deepEqual(machineParams('plasma', { fab: { cutting: { laser: { x: 72, y: 288 } } } }), GEN.plasma);
  // a table half entered, or not a positive number, is not used
  for (const c of [{ x: 60 }, { y: 60 }, { x: 0, y: 60 }, { x: 60, y: -5 }, { x: NaN, y: 60 }, { x: '60', y: '120' }, { x: Infinity, y: 60 }, { rapid: 900 }, null, 'big']) {
    assert.deepEqual(machineParams('plasma', { fab: { cutting: { plasma: c } } }), GEN.plasma, JSON.stringify(c));
  }
  // and the real machine is built on it: the work origin is the bed's -x / -y corner
  const m = buildMachine('plasma', machineParams('plasma', { fab }));
  assert.equal(m.params.bedX, 144);
  assert.equal(m.params.bedY, 60);
  near(m.frames.work.origin[0], -72, 1e-6);
  near(m.frames.work.origin[1], -30, 1e-6);
  m.dispose();
});

test('machineParams: the brake (length, tons), the shear (blade), the rolls (length) and the spot welder (throat)', () => {
  const fab = { brake: { length: 192, tons: 200, dies: [0.5, 0.75] }, shear: { length: 96, mild: 0.1 }, rolls: { length: 60, feedFpm: 20, maxT: 0.06 }, spotWelder: { throat: 30 } };
  assert.deepEqual(machineParams('brake', { fab }), { length: 192, tons: 200, dieV: 0.5, dieTop: 38, open: 6 });
  assert.deepEqual(machineParams('brake', { fab: { brake: { length: 192 } } }), { length: 192, tons: 120, dieV: 0.5, dieTop: 38, open: 6 });
  assert.deepEqual(machineParams('brake', { fab: { brake: { tons: 90 } } }), { length: 144, tons: 90, dieV: 0.5, dieTop: 38, open: 6 });
  assert.deepEqual(machineParams('shear', { fab }), { length: 96, bedZ: 34 });
  // the rolls' length is the roll length, not the machine's length
  assert.deepEqual(machineParams('rolls', { fab }), { rollLength: 60, topDia: 3, bottomDia: 3, backDia: 2.5, pinchZ: 36 });
  assert.equal('length' in machineParams('rolls', { fab }), false);
  assert.deepEqual(machineParams('spotWelder', { fab }), { throat: 30, tipZ: 38 });
  for (const bad of [0, -10, NaN, '192', null, Infinity]) {
    assert.deepEqual(machineParams('brake', { fab: { brake: { length: bad, tons: bad } } }), GEN.brake, `brake ${bad}`);
    assert.deepEqual(machineParams('shear', { fab: { shear: { length: bad } } }), GEN.shear, `shear ${bad}`);
    assert.deepEqual(machineParams('rolls', { fab: { rolls: { length: bad } } }), GEN.rolls, `rolls ${bad}`);
    assert.deepEqual(machineParams('spotWelder', { fab: { spotWelder: { throat: bad } } }), GEN.spotWelder, `throat ${bad}`);
  }
  // the entries are per machine: the brake's length is not the shear's
  assert.deepEqual(machineParams('shear', { fab: { brake: { length: 192 } } }), GEN.shear);
  assert.deepEqual(machineParams('brake', { fab: { shear: { length: 96 } } }), GEN.brake);
});

test('machineParams: the TDC, Pittsburgh, edger and beader take their stations (whole numbers) at the generic pitch; the welding table and pin spotter take nothing', () => {
  for (const t of ['tdc', 'pittsburgh', 'edger', 'beader']) {
    // more stations make a longer machine: the generic machine's length per station, 36" at the least
    const pitch = GEN[t].length / GEN[t].stations;
    assert.deepEqual(machineParams(t, { fab: { [t]: { stations: 20 } } }), { ...GEN[t], stations: 20, length: Math.max(36, Math.round(pitch * 20)) }, t);
    assert.equal(machineParams(t, { fab: { [t]: { stations: GEN[t].stations } } }).length, GEN[t].length, `${t}: its own count keeps its length`);
    // the other numbers of a roll former do not change its size
    assert.deepEqual(machineParams(t, { fab: { [t]: { feedFpm: 40, maxT: 0.05 } } }), GEN[t], t);
    for (const bad of [0, -3, NaN, '20', null]) assert.deepEqual(machineParams(t, { fab: { [t]: { stations: bad } } }), GEN[t], `${t} ${bad}`);
  }
  assert.equal(machineParams('tdc', { fab: { tdc: { stations: 15.6 } } }).stations, 16);
  assert.equal(machineParams('tdc', { fab: { tdc: { stations: 15.4 } } }).stations, 15);
  assert.equal(machineParams('beader', { fab: { beader: { stations: 3 } } }).stations, 3);
  assert.equal(machineParams('tdc', { fab: { tdc: { stations: 20 } } }).length, 240);          // 168" for 14: 12" a station
  assert.equal(machineParams('beader', { fab: { beader: { stations: 1 } } }).length, 36);      // 30" a station, 36" at the least
  // one machine's stations never reach another
  assert.deepEqual(machineParams('pittsburgh', { fab: { tdc: { stations: 20 } } }), GEN.pittsburgh);
  assert.deepEqual(machineParams('edger', { fab: { beader: { stations: 9 } } }), GEN.edger);
  assert.deepEqual(machineParams('weldTable', { fab: { weldTable: { topX: 99 }, weld: { travel: 30 } } }), GEN.weldTable);
  assert.deepEqual(machineParams('pinSpotter', { fab: { pinSpotter: { tableX: 99 } } }), GEN.pinSpotter);
});

test('shopSpeeds: feedFpm x 12 for the roll machines, rapid and pierce from fab.cutting, the weld travel as entered; the generic values when blank', () => {
  // blank: the generic display speeds, nothing from the shop
  for (const prefs of [undefined, null, {}, { fab: null }, { fab: {} }, { fab: { cutting: { plasma: { x: 60, y: 120 } } } }]) {
    const why = JSON.stringify(prefs);
    assert.deepEqual(shopSpeeds('plasma', prefs), { rapid: 1200, pierce: 0.5, fromShop: {} }, why);
    assert.deepEqual(shopSpeeds('laser', prefs), { rapid: 1200, pierce: 0.5, fromShop: {} }, why);
    assert.deepEqual(shopSpeeds('rolls', prefs), { feed: 300, fromShop: {} }, why);
    for (const t of ['tdc', 'pittsburgh', 'edger', 'beader']) assert.deepEqual(shopSpeeds(t, prefs), { feed: 600, fromShop: {} }, `${t} ${why}`);
    assert.deepEqual(shopSpeeds('weldTable', prefs), { weld: 15, fromShop: {} }, why);
    for (const t of ['brake', 'shear', 'spotWelder', 'pinSpotter']) assert.deepEqual(shopSpeeds(t, prefs), { fromShop: {} }, `${t} ${why}`);
  }
  assert.deepEqual(shopSpeeds('lathe', {}), { fromShop: {} });
  const fab = {
    cutting: { plasma: { x: 60, y: 120, rapid: 900, pierce: 0.8 }, laser: { rapid: 1500 } },
    rolls: { feedFpm: 40 }, tdc: { feedFpm: 35 }, pittsburgh: { feedFpm: 50 }, edger: { feedFpm: 12.5 }, beader: { feedFpm: 55 }, weld: { travel: 22 },
  };
  assert.deepEqual(shopSpeeds('plasma', { fab }), { rapid: 900, pierce: 0.8, fromShop: { rapid: true, pierce: true } });
  assert.deepEqual(shopSpeeds('laser', { fab }), { rapid: 1500, pierce: 0.5, fromShop: { rapid: true } });   // the laser's own rapid, the generic pierce
  assert.deepEqual(shopSpeeds('rolls', { fab }), { feed: 480, fromShop: { feed: true } });                    // 40 ft/min x 12 in/ft
  assert.deepEqual(shopSpeeds('tdc', { fab }), { feed: 420, fromShop: { feed: true } });
  assert.deepEqual(shopSpeeds('pittsburgh', { fab }), { feed: 600, fromShop: { feed: true } });               // equal to the generic one, but the shop's
  assert.deepEqual(shopSpeeds('edger', { fab }), { feed: 150, fromShop: { feed: true } });
  assert.deepEqual(shopSpeeds('beader', { fab }), { feed: 660, fromShop: { feed: true } });
  assert.deepEqual(shopSpeeds('weldTable', { fab }), { weld: 22, fromShop: { weld: true } });                  // in/min as entered
  assert.deepEqual(shopSpeeds('brake', { fab }), { fromShop: {} });
  // a number that is not positive is not the shop's
  const bad = { cutting: { plasma: { rapid: 0, pierce: -1 } }, rolls: { feedFpm: 'fast' }, tdc: { feedFpm: NaN }, weld: { travel: null } };
  assert.deepEqual(shopSpeeds('plasma', { fab: bad }), { rapid: 1200, pierce: 0.5, fromShop: {} });
  assert.deepEqual(shopSpeeds('rolls', { fab: bad }), { feed: 300, fromShop: {} });
  assert.deepEqual(shopSpeeds('tdc', { fab: bad }), { feed: 600, fromShop: {} });
  assert.deepEqual(shopSpeeds('weldTable', { fab: bad }), { weld: 15, fromShop: {} });
  // one machine's feed is not another's, and the laser does not borrow the plasma's speeds
  assert.deepEqual(shopSpeeds('pittsburgh', { fab: { tdc: { feedFpm: 35 } } }), { feed: 600, fromShop: {} });
  assert.deepEqual(shopSpeeds('rolls', { fab: { tdc: { feedFpm: 35 } } }), { feed: 300, fromShop: {} });
  assert.deepEqual(shopSpeeds('laser', { fab: { cutting: { plasma: { rapid: 900, pierce: 0.8 } } } }), { rapid: 1200, pierce: 0.5, fromShop: {} });
});

test('machineLimit: the thickest sheet a forming machine takes, from the shop\'s numbers (inches), null when not entered', () => {
  const fab = { tdc: { maxT: 0.0478 }, pittsburgh: { maxT: 0.0359 }, edger: { maxT: 0.0276 }, beader: { maxT: 0.0217 }, rolls: { maxT: 0.0598 } };
  assert.equal(machineLimit('tdc', { fab }), 0.0478);
  assert.equal(machineLimit('pittsburgh', { fab }), 0.0359);
  assert.equal(machineLimit('edger', { fab }), 0.0276);
  assert.equal(machineLimit('beader', { fab }), 0.0217);
  assert.equal(machineLimit('rolls', { fab }), 0.0598);
  for (const prefs of [undefined, null, {}, { fab: null }, { fab: {} }, { fab: { tdc: {} } }, { fab: { tdc: { feedFpm: 30 } } }]) assert.equal(machineLimit('tdc', prefs), null, JSON.stringify(prefs));
  for (const bad of [0, -0.05, NaN, '0.05', null, Infinity]) assert.equal(machineLimit('tdc', { fab: { tdc: { maxT: bad } } }), null, `maxT ${bad}`);
  assert.equal(machineLimit('brake', { fab }), null, 'a machine with no limit entered');
  assert.equal(machineLimit('lathe', { fab }), null);
  assert.equal(machineLimit('pittsburgh', { fab: { tdc: { maxT: 0.05 } } }), null, 'one machine\'s limit is not another\'s');
});

// ================================================================== flow.js: the route of a piece through the machines
const CUT = (machine) => ({ key: 'cut', machine, label: `Cut · ${machine}` });         // "Cut · plasma": the middle dot is U+00B7
const BRAKE = { key: 'brake', machine: 'brake', label: 'Press brake' };
const ASSEMBLE = { key: 'assemble', machine: 'weldTable', label: 'Assemble' };
const WELD_ASSEMBLE = { ...ASSEMBLE, label: 'Weld + assemble' };
const stepKeys = (piece, o) => routeOf(piece, o).map((s) => s.key);
const duct = (o = {}, family = 'rect') => ({ kind: 'duct', duct: { o, def: { family } } });

test('routeOf: a sheet metal part is cut on the main process, then the brake, then weld + assemble', () => {
  assert.deepEqual(routeOf({ kind: 'sheet' }), [CUT('plasma'), BRAKE, WELD_ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'sheet' }, {}), routeOf({ kind: 'sheet' }));
  // the main cutting process picks the machine and the word on the bar; the rest of the route stays
  assert.deepEqual(routeOf({ kind: 'sheet' }, { process: 'laser' }), [CUT('laser'), BRAKE, WELD_ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'sheet' }, { process: 'plasma' }), [CUT('plasma'), BRAKE, WELD_ASSEMBLE]);
  // a punch has no machine on the shop floor: its parts are shown on the plasma table; an unknown process is the plasma too
  assert.deepEqual(routeOf({ kind: 'sheet' }, { process: 'punch' }), [CUT('plasma'), BRAKE, WELD_ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'sheet' }, { process: 'waterjet' }), [CUT('plasma'), BRAKE, WELD_ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'sheet', T: 0.06, name: 'Bracket' }), [CUT('plasma'), BRAKE, WELD_ASSEMBLE], 'the route does not depend on the piece\'s sizes');
});

test('routeOf: a rectangular duct piece - the seam decides the Pittsburgh lock + male edge, the ends the TDC flanges, the liner the pins, all on the flat blank before the brake', () => {
  // the full route in shop order: everything the flat blank gets, then the brake folds it
  assert.deepEqual(routeOf(duct({ seam: 'pittsburgh', endA: 'tdc', endB: 'tdc', liner: '1" Fiberglass' })), [
    CUT('plasma'),
    { key: 'lock', machine: 'pittsburgh', label: 'Pittsburgh' },
    { key: 'edge', machine: 'edger', label: 'Male edge' },
    { key: 'tdc', machine: 'tdc', label: 'TDC flanges' },
    { key: 'pins', machine: 'pinSpotter', label: 'Liner pins' },
    BRAKE,
    ASSEMBLE,
  ]);
  // seam: both Pittsburgh seams lock; no other seam does
  for (const seam of ['pittsburgh', 'lg_pittsburgh']) assert.deepEqual(stepKeys(duct({ seam })), ['cut', 'lock', 'edge', 'brake', 'assemble'], seam);
  for (const seam of ['button_punch', 'grooved', 'sq2r_half_lap', '', undefined]) assert.deepEqual(stepKeys(duct({ seam })), ['cut', 'brake', 'assemble'], String(seam));
  // seam: only the welded seams are welded; every other one is assembled
  for (const seam of ['butt_weld', 'lap_weld']) assert.deepEqual(routeOf(duct({ seam })), [CUT('plasma'), BRAKE, WELD_ASSEMBLE], seam);
  for (const seam of ['pittsburgh', 'lg_pittsburgh', 'button_punch', 'grooved', undefined]) assert.equal(routeOf(duct({ seam })).at(-1).label, 'Assemble', String(seam));
  // ends: one TDC or TDF end is a TDC step (one step for two); no other end is
  for (const [endA, endB] of [['tdc', 'tdc'], ['tdc', 's_and_drive'], ['raw', 'tdc'], ['tdf', 'raw'], ['s_and_drive', 'tdf'], ['tdc', 'tdf']]) {
    assert.deepEqual(stepKeys(duct({ endA, endB })), ['cut', 'tdc', 'brake', 'assemble'], `${endA} / ${endB}`);
  }
  for (const [endA, endB] of [['s_and_drive', 'raw'], ['ductmate', 'flange_out'], ['hammer_lock', 'pocket_2'], [undefined, undefined]]) {
    assert.deepEqual(stepKeys(duct({ endA, endB })), ['cut', 'brake', 'assemble'], `${endA} / ${endB}`);
  }
  assert.deepEqual(routeOf(duct({ endA: 'tdc' })).find((s) => s.key === 'tdc'), { key: 'tdc', machine: 'tdc', label: 'TDC flanges' });
  // liner: pins unless there is none
  for (const liner of ['1" Fiberglass', '2" Duct Liner', 'Liner']) assert.deepEqual(stepKeys(duct({ liner })), ['cut', 'pins', 'brake', 'assemble'], liner);
  for (const liner of ['No Liner', '', undefined, null]) assert.deepEqual(stepKeys(duct({ liner })), ['cut', 'brake', 'assemble'], String(liner));
  assert.deepEqual(routeOf(duct({ liner: '1" Fiberglass' })).find((s) => s.key === 'pins'), { key: 'pins', machine: 'pinSpotter', label: 'Liner pins' });
  // the pins come after the TDC flanges and before the brake, always
  assert.deepEqual(stepKeys(duct({ seam: 'lap_weld', endB: 'tdf', liner: 'x' })), ['cut', 'tdc', 'pins', 'brake', 'assemble']);
  // a duct with no information about it (the fitting could not be read): cut, brake, assemble
  assert.deepEqual(routeOf({ kind: 'duct' }), [CUT('plasma'), BRAKE, ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'duct', duct: null }), [CUT('plasma'), BRAKE, ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'duct', duct: { o: {} } }), [CUT('plasma'), BRAKE, ASSEMBLE]);
  // the main cutting process
  assert.equal(routeOf(duct({}), { process: 'laser' })[0].machine, 'laser');
  assert.equal(routeOf(duct({}), { process: 'punch' })[0].machine, 'plasma');
});

test('needsBeads: SMACNA\'s beading rule - 19" and wider, more than 10 sq ft of panel, 20 ga or lighter, not lined, not round', () => {
  const rect = (v, o = {}) => ({ kind: 'duct', duct: { v, o: { gauge: '24', ...o }, def: { family: 'rect' } } });
  assert.equal(needsBeads(rect({ W: 30, D: 14, L: 60 })), true);                      // 30 x 60 = 1800 sq in
  assert.equal(needsBeads(rect({ W: 19, D: 12, L: 76 })), true);                      // 19 wide: in; 1444 > 1440
  assert.equal(needsBeads(rect({ W: 18.9, D: 12, L: 120 })), false);                  // under 19 wide
  assert.equal(needsBeads(rect({ W: 24, D: 12, L: 60 })), false);                     // 24 x 60 = 1440: not more than 10 sq ft
  assert.equal(needsBeads(rect({ W: 12, D: 24, L: 61 })), true);                      // the deep side counts too
  assert.equal(needsBeads(rect({ W: 20, D: 12, L: 12, W2: 30, D2: 12 }, {})), false); // a short transition: 30 x 12
  assert.equal(needsBeads(rect({ W: 20, D: 12, L: 60, W2: 30, D2: 12 })), true);      // its wide end over the length
  for (const g of ['20', '22', '26', 20]) assert.equal(needsBeads(rect({ W: 30, D: 14, L: 60 }, { gauge: g })), true, `gauge ${g}`);
  for (const g of ['18', '16', 10, '', undefined, 'x']) assert.equal(needsBeads(rect({ W: 30, D: 14, L: 60 }, { gauge: g })), false, `gauge ${g}`);
  assert.equal(needsBeads(rect({ W: 30, D: 14, L: 60 }, { liner: '1" Fiberglass' })), false);   // lined: no beads
  assert.equal(needsBeads(rect({ W: 30, D: 14, L: 60 }, { liner: 'No Liner' })), true);
  assert.equal(needsBeads({ kind: 'duct', duct: { v: { dia: 30, L: 60 }, o: { gauge: '24' }, def: { family: 'round' } } }), false);
  for (const p of [null, {}, { kind: 'sheet' }, { kind: 'duct', duct: null }, rect({})]) assert.equal(needsBeads(p), false, JSON.stringify(p));
  // in the route: right after the cut, before the seams, the TDC flanges and the brake
  assert.deepEqual(stepKeys(rect({ W: 30, D: 14, L: 60 }, { seam: 'pittsburgh', endA: 'tdc' })), ['cut', 'beads', 'lock', 'edge', 'tdc', 'brake', 'assemble']);
  assert.deepEqual(routeOf(rect({ W: 30, D: 14, L: 60 })).find((s) => s.key === 'beads'), { key: 'beads', machine: 'beader', label: 'Beads' });
});

test('routeOf: a round duct piece goes through the rolls (no brake, no Pittsburgh lock); frames are only welded; other kinds have no route', () => {
  assert.deepEqual(routeOf(duct({ seam: 'grooved' }, 'round')), [CUT('plasma'), { key: 'rolls', machine: 'rolls', label: 'Rolls' }, ASSEMBLE]);
  assert.deepEqual(routeOf(duct({ seam: 'butt_weld' }, 'round')), [CUT('plasma'), { key: 'rolls', machine: 'rolls', label: 'Rolls' }, WELD_ASSEMBLE]);
  // whatever the seam says, a round piece is not locked or braked
  for (const seam of ['pittsburgh', 'lg_pittsburgh', 'button_punch', undefined]) assert.deepEqual(stepKeys(duct({ seam }, 'round')), ['cut', 'rolls', 'assemble'], String(seam));
  // a TDC end is not a round duct's (no TDC step); a liner's pins go on the flat blank before it is rolled
  assert.deepEqual(stepKeys(duct({ seam: 'butt_weld', endA: 'tdc', liner: '1" Fiberglass' }, 'round')), ['cut', 'pins', 'rolls', 'assemble']);
  assert.equal(routeOf(duct({}, 'round'), { process: 'laser' })[0].machine, 'laser');
  // other families are rectangular
  assert.deepEqual(stepKeys(duct({ seam: 'pittsburgh' }, 'oval')), ['cut', 'lock', 'edge', 'brake', 'assemble']);
  // frame members: cut elsewhere, only welded here, whatever the process
  assert.deepEqual(routeOf({ kind: 'frame' }), [WELD_ASSEMBLE]);
  assert.deepEqual(routeOf({ kind: 'frame' }, { process: 'laser' }), [WELD_ASSEMBLE]);
  for (const kind of ['solid', 'mesh', 'surface', '', undefined]) assert.deepEqual(routeOf({ kind }), [], String(kind));
  assert.deepEqual(routeOf({}), []);
  // every step of every route is a machine of the shop, and no route repeats a step
  const pieces = [{ kind: 'sheet' }, { kind: 'frame' }, duct({ seam: 'pittsburgh', endA: 'tdc', liner: 'x' }), duct({ seam: 'butt_weld', endB: 'tdf', liner: 'x' }, 'round'), duct({})];
  for (const process of ['plasma', 'laser', 'punch']) {
    for (const piece of pieces) {
      const route = routeOf(piece, { process });
      for (const s of route) assert.ok(MACHINE_TYPES.includes(s.machine), `${s.key} runs on ${s.machine}`);
      assert.equal(new Set(route.map((s) => s.key)).size, route.length);
    }
  }
});

test('piecesOf: the sheet, duct and frame bodies that are shown, with their names, metal, size and route', () => {
  const bodies = [
    { id: 's1', kind: 'sheet', meta: { sheet: { T: 0.0598, gauge: 16, material: 'Mild steel' } } },
    { id: 'x1', kind: 'solid', meta: {} },                                                       // not a piece the shop makes
    { id: 'd1', kind: 'duct', meta: { duct: { T: 0.0217 } } },
    { id: 'd2', kind: 'duct' },                                                                  // the fitting could not be read
    { id: 'f1', kind: 'frame', meta: { member: { label: '2x2x1/4 angle' } } },
    { id: 'f2', kind: 'frame', nameHint: 'Strut' },
    { id: 'f3', kind: 'frame' },
    { id: 's2', kind: 'sheet' },
    { id: 's3', kind: 'sheet', meta: { sheet: { T: 0.0359, gauge: 20, name: 'Galvanized' } } },
    { id: 's4', kind: 'sheet', meta: { sheet: { material: 'Aluminum' } } },
    { id: 'h1', kind: 'sheet', meta: { sheet: { T: 0.0598 } } },                                // hidden below
  ];
  const d1 = { fit: 'straight', v: { W: 30, D: 14, L: 60 }, o: { gauge: 26, material: 'galvanized', seam: 'pittsburgh', endA: 'tdc', endB: 'tdc' }, def: { family: 'rect' }, size: '30 x 14 x 60', materialLabel: 'Galvanized' };
  const asked = [];
  const pieces = piecesOf({
    bodies, nameOf: (id) => `Part ${id}`, ductOf: (id) => { asked.push(id); return id === 'd1' ? d1 : null; }, visible: (id) => id !== 'h1',
  });
  assert.deepEqual(pieces.map((p) => p.id), ['s1', 'd1', 'd2', 'f1', 'f2', 'f3', 's2', 's3', 's4'], 'in body order; the solid and the hidden sheet are left out');
  assert.deepEqual(asked, ['d1', 'd2'], 'only the ducts are looked up');
  const by = Object.fromEntries(pieces.map((p) => [p.id, p]));
  // a sheet
  assert.deepEqual({ ...by.s1, route: undefined }, { id: 's1', name: 'Part s1', kind: 'sheet', T: 0.0598, metal: '16 ga Mild steel', size: '', material: 'Mild steel', route: undefined });
  assert.deepEqual(by.s1.route, [CUT('plasma'), BRAKE, WELD_ASSEMBLE]);
  assert.equal(by.s3.metal, '20 ga Galvanized', 'the sheet\'s name stands in for its material');
  assert.equal(by.s3.material, 'Galvanized');
  assert.equal(by.s3.T, 0.0359);
  assert.equal(by.s4.metal, 'Aluminum', 'no gauge: the material alone');
  assert.equal(by.s4.T, null);
  assert.deepEqual([by.s2.T, by.s2.metal, by.s2.material], [null, '', ''], 'a sheet with no sheet data');
  // a duct: its sizes and options come from ductOf, its thickness from the body
  assert.equal(by.d1.duct, d1);
  assert.equal(by.d1.T, 0.0217);
  assert.equal(by.d1.metal, '26 ga Galvanized');
  assert.equal(by.d1.material, 'Galvanized');
  assert.equal(by.d1.size, '30 x 14 x 60');
  assert.equal(by.d1.kind, 'duct');
  // 30" wide, 60" long, 26 ga, not lined: the beading rule asks for beads
  assert.deepEqual(by.d1.route.map((s) => s.key), ['cut', 'beads', 'lock', 'edge', 'tdc', 'brake', 'assemble']);
  assert.equal(by.d2.duct, null);
  assert.deepEqual([by.d2.T, by.d2.metal, by.d2.material, by.d2.size], [null, '', 'Galvanized', '']);
  assert.deepEqual(by.d2.route.map((s) => s.key), ['cut', 'brake', 'assemble']);
  // frame members: the member's label, else the body's name hint, else nothing; only welded
  assert.equal(by.f1.metal, '2x2x1/4 angle');
  assert.equal(by.f2.metal, 'Strut');
  assert.equal(by.f3.metal, '');
  for (const id of ['f1', 'f2', 'f3']) { assert.deepEqual(by[id].route, [WELD_ASSEMBLE]); assert.equal(by[id].T, null); assert.equal(by[id].size, ''); }
  assert.equal(by.f1.name, 'Part f1');
});

test('piecesOf: the metal of a duct from its gauge and material, the main process picks the cutting machine, visible hides pieces', () => {
  const body = [{ id: 'd', kind: 'duct' }];
  const metalOf = (d) => piecesOf({ bodies: body, ductOf: () => d })[0];
  assert.equal(metalOf({ o: { gauge: 24, material: 'stainless' } }).metal, '24 ga stainless', 'no label: the material key');
  assert.equal(metalOf({ o: { gauge: 24, material: 'stainless' } }).material, 'stainless');
  assert.equal(metalOf({ o: { gauge: 24, material: 'stainless' }, materialLabel: 'Stainless 304' }).metal, '24 ga Stainless 304');
  assert.equal(metalOf({ o: { gauge: 24 } }).metal, '24 ga', 'no material at all: just the gauge');
  assert.equal(metalOf({ o: { gauge: 24 } }).material, 'Galvanized');
  assert.equal(metalOf({ o: { gauge: 18, material: 'galvanized' }, size: '12 dia x 48' }).size, '12 dia x 48');
  // the main cutting process: every piece that is cut starts on that machine
  const mixed = [{ id: 'a', kind: 'sheet' }, { id: 'b', kind: 'duct' }, { id: 'c', kind: 'frame' }];
  const first = (process) => piecesOf({ bodies: mixed, process }).map((p) => p.route[0].machine);
  assert.deepEqual(first(undefined), ['plasma', 'plasma', 'weldTable']);
  assert.deepEqual(first('plasma'), ['plasma', 'plasma', 'weldTable']);
  assert.deepEqual(first('laser'), ['laser', 'laser', 'weldTable']);
  assert.deepEqual(first('punch'), ['plasma', 'plasma', 'weldTable']);
  // visible: asked by body id; hidden pieces are gone, the rest keep their order
  assert.deepEqual(piecesOf({ bodies: mixed, visible: (id) => id !== 'b' }).map((p) => p.id), ['a', 'c']);
  assert.deepEqual(piecesOf({ bodies: mixed, visible: () => false }), []);
  assert.deepEqual(piecesOf({ bodies: mixed }).map((p) => p.id), ['a', 'b', 'c']);
  // the defaults: no bodies, the id for a name, no duct information
  assert.deepEqual(piecesOf({}), []);
  assert.deepEqual(piecesOf({ bodies: [] }), []);
  const bare = piecesOf({ bodies: [{ id: 'q7', kind: 'sheet' }] })[0];
  assert.equal(bare.name, 'q7');
  assert.equal(bare.kind, 'sheet');
});

test('machineFor: the id of the first machine of the type on the floor, null when there is none', () => {
  const layout = { machines: [{ id: 'plasma-b', type: 'plasma' }, { id: 'plasma', type: 'plasma' }, { id: 'brake', type: 'brake' }] };
  assert.equal(machineFor(layout, 'plasma'), 'plasma-b', 'the first one listed');
  assert.equal(machineFor(layout, 'brake'), 'brake');
  assert.equal(machineFor(layout, 'laser'), null);
  assert.equal(machineFor(layout, 'lathe'), null);
  for (const empty of [null, undefined, {}, { machines: [] }, { machines: null }]) assert.equal(machineFor(empty, 'plasma'), null, JSON.stringify(empty));
  // the first stays the first when the shop adds another; the next one takes over when it is taken away
  assert.equal(machineFor({ machines: [...layout.machines, { id: 'plasma-3', type: 'plasma' }] }, 'plasma'), 'plasma-b');
  assert.equal(machineFor({ machines: layout.machines.slice(1) }, 'plasma'), 'plasma');
  // the generic shop has one of every type, found by its own id; and every step of a piece's routes lands on a machine there
  const generic = layoutOf({}, fp);
  for (const type of MACHINE_TYPES) assert.equal(machineFor(generic, type), type);
  for (const piece of [{ kind: 'sheet' }, duct({ seam: 'lg_pittsburgh', endA: 'tdc', liner: 'x' }), duct({ seam: 'butt_weld' }, 'round'), { kind: 'frame' }]) {
    for (const process of ['plasma', 'laser']) {
      for (const s of routeOf(piece, { process })) assert.equal(machineFor(generic, s.machine), s.machine, `${s.key} (${process})`);
    }
  }
  // a shop without a laser: a route cut on the laser has no machine for its first step
  const noLaser = layoutOf({ shop: { machines: [{ type: 'plasma', x: 100, y: 100 }, { type: 'brake', x: 300, y: 100 }] } }, fp);
  assert.deepEqual(routeOf({ kind: 'sheet' }, { process: 'laser' }).map((s) => machineFor(noLaser, s.machine)), [null, 'brake', null]);
  assert.deepEqual(routeOf({ kind: 'sheet' }, { process: 'plasma' }).map((s) => machineFor(noLaser, s.machine)), ['plasma', 'brake', null]);
});

// ================================================================== post.js: nestParts
const rect = (w, h, x = 0, y = 0) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];     // counter-clockwise
const part = (name, outer, holes = []) => ({ name, outer, holes });
const boxOf = (lp) => {
  if (!Array.isArray(lp)) { const [cx, cy, r] = lp.circle; return { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r }; }
  const xs = lp.map((p) => p[0]), ys = lp.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};
const perimeter = (lp) => (Array.isArray(lp)
  ? lp.reduce((s, p, i) => s + Math.hypot(lp[(i + 1) % lp.length][0] - p[0], lp[(i + 1) % lp.length][1] - p[1]), 0)
  : TAU * lp.circle[2]);
const signedArea = (lp) => lp.reduce((s, p, i) => s + (p[0] * lp[(i + 1) % lp.length][1] - lp[(i + 1) % lp.length][0] * p[1]), 0) / 2;
const partLength = (p) => perimeter(p.outer) + (p.holes || []).reduce((s, h) => s + perimeter(h), 0);
const programLines = (text) => { assert.ok(text.endsWith('\n'), 'a program ends with a newline'); return text.slice(0, -1).split('\n'); };
const SHEET = { x: 0, y: 0, w: 120, h: 60 };                  // the generic plasma table: 120 along X, 60 along Y

test('nestParts: shelves left to right along X, rows up Y, tallest first, the gap between parts and from the sheet edge', () => {
  const parts = [part('A', rect(40, 20)), part('B', rect(30, 20)), part('C', rect(40, 10))];
  const sheet = { w: 100, h: 50 };
  // gap 0.5 (the default): A and B fill the first shelf (0.5 + 40 + 0.5, then 30); C no longer fits beside them and starts the next shelf
  const n = nestParts(parts, sheet);
  assert.deepEqual(n.placed.map((p) => p.name), ['A', 'B', 'C']);
  assert.deepEqual(n.placed.map((p) => p.outer), [
    [[0.5, 0.5], [40.5, 0.5], [40.5, 20.5], [0.5, 20.5]],
    [[41, 0.5], [71, 0.5], [71, 20.5], [41, 20.5]],
    [[0.5, 21], [40.5, 21], [40.5, 31], [0.5, 31]],
  ]);
  assert.deepEqual(n.left, []);
  assert.deepEqual(n.used, { w: 71.5, h: 31.5 });                // 0.5 + 40 + 0.5 + 30 + 0.5 across; 0.5 + 20 + 0.5 + 10 + 0.5 up
  // the gaps: 0.5 between A and B along X, 0.5 between the shelves
  near(boxOf(n.placed[1].outer).x0 - boxOf(n.placed[0].outer).x1, 0.5);
  near(boxOf(n.placed[2].outer).y0 - boxOf(n.placed[0].outer).y1, 0.5);
  // a gap of 2 moves everything: 2 from the edge, 2 between parts and shelves; C needs 76 + 40 <= 98 and does not fit
  const g = nestParts(parts, sheet, { gap: 2 });
  assert.deepEqual(g.placed.map((p) => p.outer), [
    [[2, 2], [42, 2], [42, 22], [2, 22]],
    [[44, 2], [74, 2], [74, 22], [44, 22]],
    [[2, 24], [42, 24], [42, 34], [2, 34]],
  ]);
  assert.deepEqual(g.used, { w: 76, h: 36 });
  // the sheet's x / y (its corner) do not matter, only its size; and the default gap is the one in machines.json
  assert.deepEqual(nestParts(parts, { x: 5, y: 7, w: 100, h: 50 }), n);
  assert.deepEqual(nestParts(parts, sheet, { gap: undefined }), n);
  assert.deepEqual(nestParts(parts, sheet, {}), n);
  assert.deepEqual(nestParts([], sheet).placed, []);
  assert.deepEqual(nestParts([], sheet).left, []);
});

test('nestParts: the tallest part first, equal heights keep their order, a row of parts runs along X', () => {
  const parts = [part('Short', rect(30, 5)), part('Tall', rect(30, 20)), part('Mid', rect(30, 10)), part('Tall2', rect(30, 20))];
  const n = nestParts(parts, { w: 200, h: 50 });
  assert.deepEqual(n.placed.map((p) => p.name), ['Tall', 'Tall2', 'Mid', 'Short']);
  assert.deepEqual(n.placed.map((p) => boxOf(p.outer).x0), [0.5, 31, 61.5, 92]);           // 30 wide + 0.5 gap each
  assert.deepEqual(n.placed.map((p) => boxOf(p.outer).y0), [0.5, 0.5, 0.5, 0.5]);          // one shelf: they share the front line
  assert.deepEqual(n.used, { w: 122.5, h: 21 });
  // the input is left alone, and the placed loops are new arrays
  assert.deepEqual(parts.map((p) => p.name), ['Short', 'Tall', 'Mid', 'Tall2']);
  assert.notEqual(n.placed[0].outer, parts[1].outer);
  // "tallest" is the height the part has on the sheet: a 10 x 20 bar lies down (20 x 10) and goes after a 30 x 15 plate
  const lying = nestParts([part('Bar', rect(10, 20)), part('Wide', rect(30, 15))], { w: 200, h: 50 });
  assert.deepEqual(lying.placed.map((p) => p.name), ['Wide', 'Bar']);
  assert.deepEqual(boxOf(lying.placed[1].outer), { x0: 31, y0: 0.5, x1: 51, y1: 10.5 });
});

test('nestParts: a part drawn anywhere is moved onto the sheet with its holes (polygons and circles), the input is not changed', () => {
  const p = part('Plate', rect(40, 20, 100, 200), [rect(10, 5, 110, 205), { circle: [130, 212, 3] }]);
  const copy = structuredClone(p);
  const n = nestParts([p], { w: 100, h: 50 });
  assert.deepEqual(p, copy);
  assert.equal(n.placed.length, 1);
  assert.equal(n.placed[0].name, 'Plate');
  assert.deepEqual(n.placed[0].outer, [[0.5, 0.5], [40.5, 0.5], [40.5, 20.5], [0.5, 20.5]]);
  assert.deepEqual(n.placed[0].holes, [[[10.5, 5.5], [20.5, 5.5], [20.5, 10.5], [10.5, 10.5]], { circle: [30.5, 12.5, 3] }]);
  // a part with no holes key: placed with an empty list of holes
  assert.deepEqual(nestParts([{ name: 'Bare', outer: rect(10, 5) }], { w: 100, h: 50 }).placed[0].holes, []);
  // a circle as the outline moves by its box
  assert.deepEqual(nestParts([part('Disc', { circle: [7, 7, 7] })], { w: 100, h: 50 }).placed[0].outer, { circle: [7.5, 7.5, 7] });
});

test('nestParts: a part that fits better turned a quarter turn is turned (without mirroring it); one that does not is left upright', () => {
  // an L, 6 wide and 40 tall: lying along the 96 inch side it takes 40 x 6
  const L = part('L', [[0, 0], [6, 0], [6, 10], [2, 10], [2, 40], [0, 40]]);
  const n = nestParts([L], { w: 96, h: 48 });
  assert.deepEqual(n.placed[0].outer, [[40.5, 0.5], [40.5, 6.5], [30.5, 6.5], [30.5, 2.5], [0.5, 2.5], [0.5, 0.5]]);
  const box = boxOf(n.placed[0].outer);
  assert.deepEqual([box.x1 - box.x0, box.y1 - box.y0], [40, 6]);
  near(signedArea(n.placed[0].outer), 120, 1e-9, 'a turn keeps the winding (an area of +120, not -120): ');
  near(signedArea(L.outer), 120, 1e-9);
  // a part wider than tall is not turned
  assert.deepEqual(nestParts([part('Flat', rect(40, 6))], { w: 96, h: 48 }).placed[0].outer, rect(40, 6, 0.5, 0.5));
  // taller than the sheet is wide: it would not fit lying down, so it stands (20 x 100 on a 60 x 120 sheet)
  assert.deepEqual(nestParts([part('Tall', rect(20, 100))], { w: 60, h: 120 }).placed[0].outer, rect(20, 100, 0.5, 0.5));
  // taller than the sheet's depth: it lies down (5 x 70 on 120 x 60), turned about its corner, winding kept
  const lay = nestParts([part('Bar', rect(5, 70))], { w: 120, h: 60 }).placed[0].outer;
  assert.deepEqual(lay, [[70.5, 0.5], [70.5, 5.5], [0.5, 5.5], [0.5, 0.5]]);
  near(signedArea(lay), 350, 1e-9);
  // a turned hole turns with it: a circle hole 2 in from the foot of the 6 x 40 bar
  const bar = nestParts([part('Bar', rect(6, 40), [{ circle: [3, 5, 1] }])], { w: 96, h: 48 }).placed[0];
  assert.deepEqual(bar.outer, [[40.5, 0.5], [40.5, 6.5], [0.5, 6.5], [0.5, 0.5]]);
  assert.deepEqual(bar.holes, [{ circle: [35.5, 3.5, 1] }]);
});

test('nestParts: a part bigger than the sheet is left out by name; one that just fits is placed, one a hair too big is not', () => {
  const sheet = { w: 100, h: 50 };
  const giant = nestParts([part('Giant', rect(200, 100))], sheet);
  assert.deepEqual(giant.placed, []);
  assert.deepEqual(giant.left, ['Giant']);
  // 99 x 49 is the sheet less the gap all round: exactly fits; 0.001 more either way does not
  assert.deepEqual(nestParts([part('Exact', rect(99, 49))], sheet).placed.map((p) => p.outer), [rect(99, 49, 0.5, 0.5)]);
  assert.deepEqual(nestParts([part('Exact', rect(99, 49))], sheet).left, []);
  assert.deepEqual(nestParts([part('Wide', rect(99.001, 49))], sheet).left, ['Wide']);
  assert.deepEqual(nestParts([part('Deep', rect(99, 49.001))], sheet).left, ['Deep']);
  // a tall part that fits lying down is placed
  assert.deepEqual(nestParts([part('Bar', rect(10, 90))], sheet).placed.map((p) => boxOf(p.outer)), [{ x0: 0.5, y0: 0.5, x1: 90.5, y1: 10.5 }]);
  // the rest of the parts are still nested, and the names come back in the order they were tried (tallest first)
  const mixed = nestParts([part('Small', rect(10, 10)), part('Giant', rect(200, 100)), part('Huge', rect(300, 60))], sheet);
  assert.deepEqual(mixed.placed.map((p) => p.name), ['Small']);
  assert.deepEqual(mixed.left, ['Huge', 'Giant']);
  // a part that runs out of room on the sheet is left, the ones before it stay (3 shelves of 20 need 61.5 of 50)
  const full = nestParts([part('R1', rect(99, 20)), part('R2', rect(99, 20)), part('R3', rect(99, 20))], sheet);
  assert.deepEqual(full.placed.map((p) => p.name), ['R1', 'R2']);
  assert.deepEqual(full.left, ['R3']);
  assert.deepEqual(full.placed.map((p) => boxOf(p.outer).y0), [0.5, 21]);
});

// An oversize part must not change where the others go: the shelf it would not fit on is the shelf the next part is moved to.
const A_B_C = [part('A', rect(50, 20)), part('B', rect(130, 10)), part('C', rect(30, 5))];     // B is wider than the 120 inch sheet
test('nestParts: the baseline for the next tests - without B the small C sits beside A on the first shelf', () => {
  const n = nestParts([A_B_C[0], A_B_C[2]], SHEET);
  assert.deepEqual(n.placed.map((p) => p.name), ['A', 'C']);
  assert.deepEqual(n.placed[0].outer, rect(50, 20, 0.5, 0.5));
  assert.deepEqual(n.placed[1].outer, rect(30, 5, 51, 0.5));                                   // 0.5 + 50 + 0.5
  assert.deepEqual(n.used, { w: 81.5, h: 21 });
});

test('nestParts: a part wider than the sheet is left out and changes nothing for the others', () => {
  const n = nestParts(A_B_C, SHEET);
  assert.deepEqual(n.left, ['B']);
  assert.deepEqual(n.placed.map((p) => p.name), ['A', 'C']);
  assert.deepEqual(n.placed[0].outer, rect(50, 20, 0.5, 0.5));
  assert.deepEqual(n.placed[1].outer, rect(30, 5, 51, 0.5), 'C stays beside A');
  assert.deepEqual(n.used, { w: 81.5, h: 21 });
});

test('nestParts: a part bigger than the sheet does not push the first shelf up either', () => {
  const n = nestParts([part('Giant', rect(200, 100)), part('A', rect(40, 20))], { w: 100, h: 50 });
  assert.deepEqual(n.left, ['Giant']);
  assert.deepEqual(n.placed.map((p) => p.outer), [rect(40, 20, 0.5, 0.5)]);
  assert.deepEqual(n.used, { w: 41, h: 21 });
});

// ================================================================== post.js: writeProgram
test('writeProgram: the header (comment, G90, G70, F), one part cut, the separation cut, the park and M30 - the exact lines', () => {
  const text = writeProgram([part('R', rect(10, 6, 5, 5))], { sheet: SHEET });
  assert.deepEqual(programLines(text), [
    '(AlmostCAD - written by AlmostCAD for the Toolpath Check)', 'G90', 'G70', 'F150',
    'G00X5.000Y5.000', 'M03', 'G01X5.000Y11.000', 'G01X15.000Y11.000', 'G01X15.000Y5.000', 'G01X5.000Y5.000', 'M05',     // clockwise from the lowest-left corner
    'G00X15.500Y0.000', 'M03', 'G01X15.500Y60.000', 'M05',                                                              // the separation cut, 0.5 right of the part, the sheet's height
    'G00X120.000Y0.000', 'M30',                                                                                          // park at the sheet's far end
  ]);
  // no spaces in a move and three decimals, the compact way
  for (const l of programLines(text).slice(1)) assert.ok(/^[GMF][0-9A-Z.\-]*$/.test(l), l);
  // the header: the name (without brackets), the feed rounded to a whole number
  const named = programLines(writeProgram([part('R', rect(10, 6, 5, 5))], { name: 'Duct (A) x', feed: 225.4 }));
  assert.equal(named[0], '(Duct A x - written by AlmostCAD for the Toolpath Check)');
  assert.equal(named[3], 'F225');
  assert.equal(programLines(writeProgram([], { feed: 224.6 }))[3], 'F225');
  assert.equal(programLines(writeProgram([], { feed: 90 }))[3], 'F90');
  // no sheet: no separation cut and the park is at the right end of the parts; M30 last
  assert.deepEqual(named.slice(4), ['G00X5.000Y5.000', 'M03', 'G01X5.000Y11.000', 'G01X15.000Y11.000', 'G01X15.000Y5.000', 'G01X5.000Y5.000', 'M05', 'G00X15.000Y0.000', 'M30']);
  // no parts: the header, the park and the end
  assert.deepEqual(programLines(writeProgram([], { sheet: SHEET })), ['(AlmostCAD - written by AlmostCAD for the Toolpath Check)', 'G90', 'G70', 'F150', 'G00X120.000Y0.000', 'M30']);
  assert.deepEqual(programLines(writeProgram([])), ['(AlmostCAD - written by AlmostCAD for the Toolpath Check)', 'G90', 'G70', 'F150', 'G00X0.000Y0.000', 'M30']);
});

test('writeProgram: the separation cut stands 0.5 right of the parts, only when there is room, and can be turned off', () => {
  const sepOf = (right, extra = {}) => programLines(writeProgram([part('R', rect(10, 6, right - 10, 5))], { sheet: SHEET, ...extra })).filter((l) => /^G01X\d+\.\d+Y60\.000$/.test(l));
  assert.deepEqual(sepOf(40), ['G01X40.500Y60.000']);
  assert.deepEqual(sepOf(118.4), ['G01X118.900Y60.000'], '118.9 < 119: the last place there is room');
  assert.deepEqual(sepOf(118.5), [], '119 is not less than 119: no room, no separation cut');
  assert.deepEqual(sepOf(119), []);
  assert.deepEqual(sepOf(40, { separation: false }), []);
  // the cut is the sheet's height, whatever it is
  const tall = programLines(writeProgram([part('R', rect(10, 6, 5, 5))], { sheet: { w: 96, h: 48 } }));
  assert.deepEqual(tall.slice(-6), ['G00X15.500Y0.000', 'M03', 'G01X15.500Y48.000', 'M05', 'G00X96.000Y0.000', 'M30']);
  // the separation stands right of the right-most outline, and the park is the sheet's far end (X = its width), not the parts'
  const two = programLines(writeProgram([part('L', rect(10, 6, 5, 5)), part('R', rect(10, 6, 60, 5))], { sheet: SHEET }));
  assert.deepEqual(two.slice(-6), ['G00X70.500Y0.000', 'M03', 'G01X70.500Y60.000', 'M05', 'G00X120.000Y0.000', 'M30']);
  assert.equal(two.at(-1), 'M30');
});

test('writeProgram: holes first and counter-clockwise (polygon and circle), the outline clockwise, whatever way the loops were drawn', () => {
  const clockwiseHole = [[5, 5], [5, 10], [10, 10], [10, 5]];                       // drawn clockwise
  const p = part('Plate', rect(30, 20), [clockwiseHole, { circle: [22, 10, 3] }]);
  assert.ok(signedArea(clockwiseHole) < 0 && signedArea(p.outer) > 0);
  assert.deepEqual(programLines(writeProgram([p])).slice(4), [
    'G00X5.000Y5.000', 'M03', 'G01X10.000Y5.000', 'G01X10.000Y10.000', 'G01X5.000Y10.000', 'G01X5.000Y5.000', 'M05',    // hole 1: turned counter-clockwise
    'G00X25.000Y10.000', 'M03', 'G03I-3.000J0.000', 'M05',                                                             // hole 2: a full circle, G03 with I / J and no end point
    'G00X0.000Y0.000', 'M03', 'G01X0.000Y20.000', 'G01X30.000Y20.000', 'G01X30.000Y0.000', 'G01X0.000Y0.000', 'M05',    // the outline: clockwise
    'G00X30.000Y0.000', 'M30',
  ]);
  // the same part drawn the other way round gives the same program (the winding of the input does not matter)
  const turned = part('Plate', [...rect(30, 20)].reverse(), [[...clockwiseHole].reverse(), { circle: [22, 10, 3] }]);
  assert.equal(writeProgram([turned]), writeProgram([p]));
  // a circle outline is cut clockwise: G02
  assert.deepEqual(programLines(writeProgram([part('Cap', { circle: [10, 10, 5] })])).slice(4), ['G00X15.000Y10.000', 'M03', 'G02I-5.000J0.000', 'M05', 'G00X15.000Y0.000', 'M30']);
  // every part: all its holes come before its outline (the hole pierces M03 come in this order in the text)
  const lines = programLines(writeProgram([p]));
  const g3 = lines.findIndex((l) => l.startsWith('G03')), outlineStart = lines.indexOf('G00X0.000Y0.000');
  assert.ok(g3 > 0 && g3 < outlineStart);
});

test('writeProgram: the pierce is on the lowest-left vertex, loops are cleaned (repeated and near-equal points), numbers have three decimals', () => {
  // a closing point repeated and a point 0.0002 from the one before: both dropped, four corners cut
  const dirty = part('Dirty', [[0, 0], [10, 0], [10, 0.0002], [10, 6], [0, 6], [0, 0]]);
  assert.deepEqual(programLines(writeProgram([dirty])).slice(4, 11), ['G00X0.000Y0.000', 'M03', 'G01X0.000Y6.000', 'G01X10.000Y6.000', 'G01X10.000Y0.000', 'G01X0.000Y0.000', 'M05']);
  // a diamond: the lowest vertex, then the clockwise walk (left corner, top, right corner, back to the bottom)
  const diamond = part('Diamond', [[5, 0], [10, 5], [5, 10], [0, 5]]);                  // counter-clockwise, lowest vertex (5, 0)
  assert.deepEqual(programLines(writeProgram([diamond])).slice(4, 11), ['G00X5.000Y0.000', 'M03', 'G01X0.000Y5.000', 'G01X5.000Y10.000', 'G01X10.000Y5.000', 'G01X5.000Y0.000', 'M05']);
  // two vertices at the lowest height: the left one
  assert.equal(programLines(writeProgram([part('Trap', [[2, 0], [8, 0], [10, 4], [0, 4]])]))[4], 'G00X2.000Y0.000');
  // rounding to three decimals, no negative zero
  assert.deepEqual(programLines(writeProgram([part('Odd', rect(10, 6, 1.23456, 2.0004))])).slice(4, 11), ['G00X1.235Y2.000', 'M03', 'G01X1.235Y8.000', 'G01X11.235Y8.000', 'G01X11.235Y2.000', 'G01X1.235Y2.000', 'M05']);
  assert.equal(programLines(writeProgram([part('Disc', { circle: [0, -0.0004, 1] })]))[4], 'G00X1.000Y0.000');
  // a loop with fewer than three real points cuts nothing (the park still follows the right-most edge, X = 3)
  assert.deepEqual(programLines(writeProgram([part('Line', [[0, 0], [1, 0]]), part('Dot', [[3, 3], [3, 3.0001], [3, 3]])])), ['(AlmostCAD - written by AlmostCAD for the Toolpath Check)', 'G90', 'G70', 'F150', 'G00X3.000Y0.000', 'M30']);
});

test('writeProgram: parts are cut from right to left (a tie on the left edge: the higher one first), so no rapid runs over a cut part', () => {
  const placed = [part('L', rect(10, 6, 5, 5)), part('M', rect(10, 6, 40, 5)), part('R', rect(10, 6, 80, 5)), part('T', rect(10, 6, 40, 30))];
  const pierces = (text) => { const l = programLines(text); return l.filter((x, i) => x.startsWith('G00') && l[i + 1] === 'M03'); };
  assert.deepEqual(pierces(writeProgram(placed)), ['G00X80.000Y5.000', 'G00X40.000Y30.000', 'G00X40.000Y5.000', 'G00X5.000Y5.000']);       // R, T, M, L
  assert.deepEqual(pierces(writeProgram([...placed].reverse())), pierces(writeProgram(placed)), 'the order of the list does not matter');
  assert.deepEqual(placed.map((p) => p.name), ['L', 'M', 'R', 'T'], 'the list is not reordered');
});

// ================================================================== post.js: SAMPLE_PARTS
test('SAMPLE_PARTS: two notched wraps, a cheek with a round hole, a round cap and two cleats, all counter-clockwise', () => {
  assert.deepEqual(SAMPLE_PARTS.map((p) => p.name), ['Wrap 1', 'Wrap 2', 'Cheek', 'Cap', 'Cleat 1', 'Cleat 2']);
  assert.deepEqual(SAMPLE_PARTS.map((p) => boxOf(p.outer)), [
    { x0: 0, y0: 0, x1: 40, y1: 18 }, { x0: 0, y0: 0, x1: 40, y1: 18 }, { x0: 0, y0: 0, x1: 24, y1: 16 },
    { x0: 0, y0: 0, x1: 14, y1: 14 }, { x0: 0, y0: 0, x1: 30, y1: 2 }, { x0: 0, y0: 0, x1: 30, y1: 2 },
  ]);
  assert.equal(SAMPLE_PARTS[0].outer.length, 12, 'a rectangle with its four corners notched 1 x 1');
  near(perimeter(SAMPLE_PARTS[0].outer), 116, 1e-9);                          // a notch keeps the perimeter of its rectangle: 2 x (40 + 18)
  near(signedArea(SAMPLE_PARTS[0].outer), 40 * 18 - 4, 1e-9);                   // four 1 x 1 corners gone
  assert.deepEqual(SAMPLE_PARTS[2].holes, [{ circle: [12, 8, 4] }]);
  assert.deepEqual(SAMPLE_PARTS[3].outer, { circle: [7, 7, 7] });
  assert.deepEqual(SAMPLE_PARTS.filter((p) => p.holes.length).map((p) => p.name), ['Cheek']);
  for (const p of SAMPLE_PARTS) if (Array.isArray(p.outer)) assert.ok(signedArea(p.outer) > 0, `${p.name} is counter-clockwise`);
  // the lengths the program will cut (the hand sum: 2 x 116 + 80 + 8 pi + 14 pi + 2 x 64)
  const total = SAMPLE_PARTS.reduce((s, p) => s + partLength(p), 0);
  near(total, 440 + 22 * Math.PI, 1e-9);
});

// ================================================================== post.js -> gcode.js: the written program read back
const CHECK_IDS = ['reading', 'on-sheet', 'torch-rapid', 'holes-first', 'rapid-over-cut', 'open', 'double-cut', 'separation', 'lead-ins', 'feed', 'units'];
const chk = (a, id) => a.checks.find((c) => c.id === id);
const badChecks = (a) => a.checks.filter((c) => c.sev === 'error' || c.sev === 'warn').map((c) => `${c.id} (${c.sev}): ${c.title}`);
/** The program of a nest, read back the way the Toolpath Check reads it (the generic plasma speeds). */
function readBack(placed, sheet, opts = {}) {
  const text = writeProgram(placed, { sheet, ...opts });
  const parsed = parseGcode(text);
  const analysis = analyzeProgram(parsed, { sheet, rapidSpeed: 1200, pierceTime: 0.5 });
  return { text, parsed, analysis };
}

test('round trip: SAMPLE_PARTS nested on the plasma sheet - the Toolpath Check finds nothing wrong, the cut is the perimeters plus the separation cut', () => {
  const nest = nestParts(SAMPLE_PARTS, SHEET);
  assert.deepEqual(nest.left, []);
  // the shelves worked out by hand: Wrap 1, Wrap 2, Cheek along the front (0.5, 41, 81.5), the cap no longer fits (106 + 14 > 119.5) and starts the second shelf at y = 19
  assert.deepEqual(nest.placed.map((p) => [p.name, boxOf(p.outer).x0, boxOf(p.outer).y0]), [
    ['Wrap 1', 0.5, 0.5], ['Wrap 2', 41, 0.5], ['Cheek', 81.5, 0.5], ['Cap', 0.5, 19], ['Cleat 1', 15, 19], ['Cleat 2', 45.5, 19],
  ]);
  assert.deepEqual(nest.placed[2].holes, [{ circle: [93.5, 8.5, 4] }], 'the cheek\'s hole moved with it');
  assert.deepEqual(nest.used, { w: 106, h: 33.5 });
  const { text, parsed, analysis: a } = readBack(nest.placed, SHEET, { name: 'Sample sheet' });
  assert.deepEqual(parsed.warnings, [], 'every line of the program is read');
  assert.equal(parsed.units, 'in');
  assert.equal(parsed.feedSet, true);
  assert.equal(parsed.dialect, 'compact');
  assert.equal(parsed.lines, programLines(text).length);
  assert.equal(parsed.moves.at(-1).type, 'end');
  // the eleven checks, and none of them an error or a warning
  assert.deepEqual(a.checks.map((c) => c.id), CHECK_IDS);
  assert.deepEqual(badChecks(a), []);
  assert.deepEqual(a.checks.map((c) => c.sev), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'info', 'info', 'ok', 'ok']);
  assert.equal(chk(a, 'separation').title, 'Separation cut at X=106.000');
  assert.equal(chk(a, 'separation').count, 1);
  nearPt(chk(a, 'separation').at, [106, 30]);
  assert.equal(chk(a, 'feed').title, 'Feed F150 (in/min)');
  // the cuts in program order: right to left, the cheek's hole before the cheek; holes counter-clockwise, outlines clockwise, the separation open
  assert.deepEqual(a.contours.map((c) => c.dir), ['ccw', 'cw', 'cw', 'cw', 'cw', 'cw', 'cw', null]);
  assert.deepEqual(a.contours.map((c) => c.closed), [true, true, true, true, true, true, true, false]);
  const starts = [[97.5, 8.5], [81.5, 0.5], [45.5, 19], [42, 0.5], [15, 19], [14.5, 26], [1.5, 0.5], [106, 0]];   // hole, Cheek, Cleat 2, Wrap 2, Cleat 1, Cap, Wrap 1, separation
  starts.forEach((s, i) => nearPt(a.contours[i].start, s, 1e-9, `contour ${i}: `));
  nearPt(a.contours[7].end, [106, 60]);
  assert.deepEqual(a.parts, [{ outer: 1, holes: [0] }, { outer: 2, holes: [] }, { outer: 3, holes: [] }, { outer: 4, holes: [] }, { outer: 5, holes: [] }, { outer: 6, holes: [] }]);
  // the numbers: what is cut is the perimeters (holes included) plus the separation cut, the hand sum 500 + 22 pi
  const perimeters = nest.placed.reduce((s, p) => s + partLength(p), 0);
  near(perimeters, 440 + 22 * Math.PI, 1e-9);
  near(a.stats.cutLength, perimeters + SHEET.h, 1e-9);
  near(a.stats.cutLength, 500 + 22 * Math.PI, 1e-9);
  near(a.contours.reduce((s, c) => s + c.length, 0), a.stats.cutLength, 1e-9);
  assert.equal(a.stats.travelLength, 0);
  assert.deepEqual([a.stats.contours, a.stats.parts, a.stats.holes, a.stats.pierces], [8, 6, 1, 8]);
  assert.equal(a.stats.open, 1, 'the separation cut is the one cut that does not close');
  // the times: cut at F150, 8 pierces of 0.5 s, nothing else
  near(a.stats.time.cut, (a.stats.cutLength / 150) * 60, 1e-9);
  near(a.stats.time.pierce, 4, 1e-12);
  assert.equal(a.stats.time.dwell, 0);
  near(a.stats.time.total, a.stats.time.cut + a.stats.time.rapid + a.stats.time.pierce, 1e-9);
  near(a.timeline.total, a.stats.time.total, 1e-9);
  // everything cut is on the sheet: from the parts' left edge (0.5) to the separation cut (X = 106, Y = 0 to 60)
  near(a.stats.extents.minX, 0.5); near(a.stats.extents.minY, 0); near(a.stats.extents.maxX, 106); near(a.stats.extents.maxY, 60);
});

test('round trip: a nest of my own (a plate with a square and a round hole, a lying bar, a disc, a strap) - the exact program and a clean check', () => {
  const sheet = { x: 0, y: 0, w: 96, h: 48 };
  const parts = [
    part('Panel', rect(30, 20), [[[10, 7], [10, 13], [20, 13], [20, 7]], { circle: [25, 10, 2] }]),     // the square hole drawn clockwise
    part('Strap', rect(60, 4)),
    part('Upright', [[0, 0], [0, 40], [6, 40], [6, 0]]),                                                    // 6 x 40, drawn clockwise: lies down
    part('Disc', { circle: [5, 5, 5] }),
  ];
  const nest = nestParts(parts, sheet);
  assert.deepEqual(nest.left, []);
  assert.deepEqual(nest.placed.map((p) => [p.name, boxOf(p.outer).x0, boxOf(p.outer).y0]), [['Panel', 0.5, 0.5], ['Disc', 31, 0.5], ['Upright', 41.5, 0.5], ['Strap', 0.5, 21]]);
  assert.deepEqual(nest.used, { w: 82, h: 25.5 });
  const { text, parsed, analysis: a } = readBack(nest.placed, sheet, { name: 'Own nest', feed: 180 });
  assert.deepEqual(programLines(text), [
    '(Own nest - written by AlmostCAD for the Toolpath Check)', 'G90', 'G70', 'F180',
    'G00X41.500Y0.500', 'M03', 'G01X41.500Y6.500', 'G01X81.500Y6.500', 'G01X81.500Y0.500', 'G01X41.500Y0.500', 'M05',        // the upright, lying down
    'G00X41.000Y5.500', 'M03', 'G02I-5.000J0.000', 'M05',                                                                  // the disc: a full clockwise circle
    'G00X0.500Y21.000', 'M03', 'G01X0.500Y25.000', 'G01X60.500Y25.000', 'G01X60.500Y21.000', 'G01X0.500Y21.000', 'M05',    // the strap
    'G00X10.500Y7.500', 'M03', 'G01X20.500Y7.500', 'G01X20.500Y13.500', 'G01X10.500Y13.500', 'G01X10.500Y7.500', 'M05',     // the panel: square hole, now counter-clockwise
    'G00X27.500Y10.500', 'M03', 'G03I-2.000J0.000', 'M05',                                                                 // round hole
    'G00X0.500Y0.500', 'M03', 'G01X0.500Y20.500', 'G01X30.500Y20.500', 'G01X30.500Y0.500', 'G01X0.500Y0.500', 'M05',        // the panel's outline, last
    'G00X82.000Y0.000', 'M03', 'G01X82.000Y48.000', 'M05',                                                                 // separation cut: 0.5 right of the upright
    'G00X96.000Y0.000', 'M30',
  ]);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.dialect, 'compact');
  assert.deepEqual(a.checks.map((c) => c.id), CHECK_IDS);
  assert.deepEqual(badChecks(a), []);
  assert.equal(chk(a, 'separation').title, 'Separation cut at X=82.000');
  assert.equal(chk(a, 'feed').title, 'Feed F180 (in/min)');
  assert.deepEqual(a.contours.map((c) => c.dir), ['cw', 'cw', 'cw', 'ccw', 'ccw', 'cw', null]);
  assert.deepEqual(a.parts, [{ outer: 0, holes: [] }, { outer: 1, holes: [] }, { outer: 2, holes: [] }, { outer: 5, holes: [3, 4] }]);
  assert.deepEqual([a.stats.contours, a.stats.parts, a.stats.holes, a.stats.pierces, a.stats.open], [7, 4, 2, 7, 1]);
  // 92 (upright) + 10 pi (disc) + 128 (strap) + 32 (square hole) + 4 pi (round hole) + 100 (outline) + 48 (separation)
  const perimeters = nest.placed.reduce((s, p) => s + partLength(p), 0);
  near(perimeters, 92 + 128 + 32 + 100 + 14 * Math.PI, 1e-9);
  near(a.stats.cutLength, perimeters + 48, 1e-9);
  near(a.stats.cutLength, 400 + 14 * Math.PI, 1e-9);
  near(a.stats.time.cut, (a.stats.cutLength / 180) * 60, 1e-9, 'timed at the F180 of the file: ');
  // a feed given to the check overrides the file's, as it does for any program
  near(analyzeProgram(parsed, { sheet, feed: 90 }).stats.time.cut, (a.stats.cutLength / 90) * 60, 1e-9);
});

test('round trip: the same nest on the 240 x 60 laser sheet - one shelf, clean; and a part left out is not in the program', () => {
  const laser = { x: 0, y: 0, w: 240, h: 60 };
  const nest = nestParts(SAMPLE_PARTS, laser);
  assert.deepEqual(nest.left, []);
  assert.deepEqual(nest.placed.map((p) => [p.name, boxOf(p.outer).x0, boxOf(p.outer).y0]), [
    ['Wrap 1', 0.5, 0.5], ['Wrap 2', 41, 0.5], ['Cheek', 81.5, 0.5], ['Cap', 106, 0.5], ['Cleat 1', 120.5, 0.5], ['Cleat 2', 151, 0.5],
  ]);
  assert.deepEqual(nest.used, { w: 181.5, h: 19 });
  const { parsed, analysis: a } = readBack(nest.placed, laser);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(badChecks(a), []);
  assert.equal(chk(a, 'separation').title, 'Separation cut at X=181.500');
  near(a.stats.cutLength, 440 + 22 * Math.PI + 60, 1e-9);
  assert.deepEqual([a.stats.parts, a.stats.holes, a.stats.pierces], [6, 1, 8]);
  // a part that does not fit is not written: only A and the separation cut
  const some = nestParts([part('A', rect(50, 20)), part('Giant', rect(300, 100))], SHEET);
  assert.deepEqual(some.left, ['Giant']);
  const r = readBack(some.placed, SHEET);
  assert.deepEqual(badChecks(r.analysis), []);
  assert.deepEqual([r.analysis.stats.parts, r.analysis.stats.contours], [1, 2]);
  near(r.analysis.stats.cutLength, 140 + 60, 1e-9);
  // no parts at all: a program that cuts nothing, and the file itself has nothing to complain about
  const none = readBack([], SHEET);
  assert.equal(none.analysis.stats.contours, 0);
  assert.equal(none.analysis.stats.cutLength, 0);
  assert.equal(none.analysis.stats.pierces, 0);
  assert.deepEqual(none.parsed.warnings, []);
  assert.deepEqual(badChecks(none.analysis), []);
  assert.equal(none.parsed.moves.at(-1).type, 'end');
});

// ================================================================== player.js
/**
 * Stand-in for the browser's frame clock, which Node does not have: the Player reads performance.now() and runs on
 * requestAnimationFrame / cancelAnimationFrame. frame(ms) runs the one pending frame with the clock ms later; advance(ms)
 * moves the clock with no frame (time passing while paused). Frames of 62.5 ms are 0.0625 s, exact in binary.
 */
function frameClock() {
  const had = {
    now: Object.getOwnPropertyDescriptor(performance, 'now'),
    raf: Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'),
    caf: Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame'),
  };
  let now = 5000, nextId = 1;
  const queue = new Map();
  const calls = { raf: 0, caf: [] };
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true, writable: true });
  globalThis.requestAnimationFrame = (fn) => { calls.raf += 1; const id = nextId++; queue.set(id, fn); return id; };
  globalThis.cancelAnimationFrame = (id) => { calls.caf.push(id); queue.delete(id); };
  return {
    calls,
    get pending() { return queue.size; },
    frame(ms) {
      now += ms;
      const [id, fn] = queue.entries().next().value;
      queue.delete(id);
      fn(now);
    },
    advance(ms) { now += ms; },
    restore() {
      if (had.now) Object.defineProperty(performance, 'now', had.now); else delete performance.now;
      for (const [name, d] of [['requestAnimationFrame', had.raf], ['cancelAnimationFrame', had.caf]]) {
        if (d) Object.defineProperty(globalThis, name, d); else delete globalThis[name];
      }
    },
  };
}
const withFrames = (fn) => { const fc = frameClock(); try { return fn(fc); } finally { fc.restore(); } };
/** Every event of the types, in order, as [type, ...args]. */
const record = (p, types = ['load', 'time', 'state', 'speed', 'end']) => {
  const log = [];
  for (const type of types) p.on(type, (...a) => log.push([type, ...a]));
  return log;
};
/** A simulation as the SHOP sims hand it over: 10 s, steps at 2 4 6 8, an apply that remembers the times it was shown. */
const sim = (extra = {}) => {
  const seen = [];
  return { seen, duration: 10, marks: [{ t: 2, label: 'a' }, { t: 4, label: 'b' }, { t: 6, label: 'c' }, { t: 8, label: 'd' }], apply: (t) => seen.push(t), label: 'Toolpath', speeds: [1, 4, 16], speed: 4, ...extra };
};
const timesOf = (log) => log.filter((e) => e[0] === 'time').map((e) => e[1]);

test('Player: a new player has nothing loaded; clear() brings a loaded one back to that and says load', () => {
  const p = new Player();
  assert.deepEqual([p.duration, p.t, p.label, p.speed], [0, 0, '', 1]);
  assert.deepEqual(p.marks, []);
  assert.deepEqual(p.speeds, [1]);
  assert.equal(p.apply, null);
  assert.equal(p.loaded, false);
  assert.ok(!p.playing);
  assert.equal(p.atEnd, true, 'nothing to play is at its end');
  assert.equal(p.markIndex(), -1);
  withFrames((fc) => {
    p.play();                                           // nothing loaded: nothing starts
    assert.ok(!p.playing);
    assert.equal(fc.calls.raf, 0);
  });
  p.load(sim({ label: 'Bends' }));
  p.seek(5);
  p.setSpeed(16);
  const log = record(p);
  p.clear();
  assert.deepEqual(log, [['load']]);
  assert.deepEqual([p.duration, p.t, p.label, p.speed, p.loaded], [0, 0, '', 1, false]);
  assert.deepEqual([p.marks, p.speeds], [[], [1]]);
  assert.equal(p.apply, null);
});

test('Player.load: duration, marks sorted (the ones without a time dropped), apply, label, speeds and speed; it shows time 0 (events: load, time)', () => {
  const p = new Player();
  const log = record(p);
  const marks = [{ t: 9, label: 'c' }, { t: 3, label: 'a' }, { t: NaN }, { t: 6, label: 'b' }, { t: Infinity }, { t: '4' }, { label: 'no time' }];
  const s = sim({ duration: 12, marks, label: 'Bends' });
  p.load(s);
  assert.equal(p.duration, 12);
  assert.deepEqual(p.marks, [{ t: 3, label: 'a' }, { t: 6, label: 'b' }, { t: 9, label: 'c' }]);
  assert.deepEqual(marks.map((m) => m.t), [9, 3, NaN, 6, Infinity, '4', undefined], 'the sim\'s own list is not reordered');
  assert.equal(p.label, 'Bends');
  assert.deepEqual(p.speeds, [1, 4, 16]);
  assert.equal(p.speed, 4);
  assert.equal(p.t, 0);
  assert.equal(p.loaded, true);
  assert.equal(p.atEnd, false);
  assert.equal(p.apply, s.apply);
  assert.deepEqual(s.seen, [0], 'apply shows time 0 once');
  assert.deepEqual(log, [['load'], ['time', 0]]);
  // the speed: the sim's own when it is one of its speeds, else the first
  p.load(sim({ speeds: [2, 8], speed: 8 }));
  assert.equal(p.speed, 8);
  p.load(sim({ speeds: [2, 8], speed: 3 }));
  assert.equal(p.speed, 2);
  p.load(sim({ speeds: [2, 8], speed: undefined }));
  assert.equal(p.speed, 2);
  // no speeds: just 1x, whatever speed it asks for
  for (const speeds of [undefined, []]) {
    p.load(sim({ speeds, speed: 4 }));
    assert.deepEqual(p.speeds, [1]);
    assert.equal(p.speed, 1);
  }
  // no duration / a negative one: 0 long; no apply: nothing loaded to play; no label / marks: empty
  for (const duration of [undefined, -5, NaN, 0]) { p.load(sim({ duration })); assert.equal(p.duration, 0, String(duration)); }
  p.load({});
  assert.deepEqual([p.duration, p.label, p.loaded, p.marks, p.speeds, p.speed, p.t], [0, '', false, [], [1], 1, 0]);
  p.load({ duration: 7, apply: () => {} });
  assert.deepEqual([p.duration, p.label, p.loaded, p.marks], [7, '', true, []]);
  // loading replaces the time and the marks of what was there
  p.load(sim());
  p.seek(6);
  p.load(sim({ duration: 3, marks: [{ t: 1 }] }));
  assert.deepEqual([p.t, p.duration, p.marks], [0, 3, [{ t: 1 }]]);
});

test('Player.seek: clamps to 0..duration, calls apply(t) with the clamped time and emits time; NaN goes to the start', () => {
  const p = new Player();
  const s = sim({ duration: 12 });
  p.load(s);
  const log = record(p, ['time']);
  for (const t of [4.5, -3, 99, NaN, undefined, 12, 0, -Infinity]) p.seek(t);
  assert.deepEqual(s.seen, [0, 4.5, 0, 12, 0, 0, 12, 0, 0]);
  assert.deepEqual(timesOf(log), [4.5, 0, 12, 0, 0, 12, 0, 0]);
  p.seek(7.25);
  assert.equal(p.t, 7.25);
  assert.equal(p.atEnd, false);
  p.seek(12);
  assert.equal(p.atEnd, true);
  p.seek(12 - 1e-10);
  assert.equal(p.atEnd, true, 'within a billionth of the end counts as the end');
  p.seek(11.999);
  assert.equal(p.atEnd, false);
  // nothing loaded: there is nowhere to go
  const empty = new Player();
  empty.seek(5);
  assert.equal(empty.t, 0);
});

test('Player.seek: +Infinity goes to the end like any time past it', () => {
  const p = new Player();
  p.load(sim({ duration: 12 }));
  p.seek(Infinity);
  assert.equal(p.t, 12);
  assert.equal(p.atEnd, true);
});

test('Player.seek: an apply that throws is logged and pauses the player; the time event still comes', () => withFrames((fc) => {
  const errors = mock.method(console, 'error', () => {});
  try {
    const p = new Player();
    let boom = false;
    p.load(sim({ speed: 1, apply: () => { if (boom) throw new Error('bad frame'); } }));
    const log = record(p, ['time', 'state', 'end']);
    p.play();
    boom = true;
    fc.frame(100);                                              // one 0.1 s step: the apply of 0.1 throws
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(errors.mock.calls[0].arguments[0].message, 'bad frame');
    assert.ok(!p.playing);
    assert.deepEqual(log, [['state', true], ['state', false], ['time', 0.1]]);
    near(p.t, 0.1);
    // a frame already asked for does nothing once paused
    fc.frame(100);
    assert.equal(fc.pending, 0);
    near(p.t, 0.1);
    assert.equal(log.length, 3);
  } finally { errors.mock.restore(); }
}));

test('Player: next / prev / first / last / goMark step between the marks, markIndex says where the clock is', () => {
  const p = new Player();
  p.load(sim());                                                 // 10 s, marks at 2 4 6 8
  const log = record(p, ['time']);
  const walk = (name, n) => Array.from({ length: n }, () => { p[name](); return p.t; });
  assert.equal(p.markIndex(), -1);
  assert.deepEqual(walk('next', 6), [2, 4, 6, 8, 10, 10], 'forward: each mark, then the end, and it stays there');
  assert.deepEqual(walk('prev', 6), [8, 6, 4, 2, 0, 0], 'back: each mark, then the start');
  assert.equal(log.length, 12, 'every step says time');
  // between marks, before the first, after the last
  const from = (t, name) => { p.seek(t); p[name](); return p.t; };
  assert.deepEqual([from(5, 'next'), from(5, 'prev')], [6, 4]);
  assert.deepEqual([from(1, 'next'), from(1, 'prev')], [2, 0]);
  assert.deepEqual([from(9, 'next'), from(9, 'prev')], [10, 8]);
  // on a mark (or within a millionth of it) is at that mark: next is the one after, prev the one before
  assert.deepEqual([from(4, 'next'), from(4, 'prev')], [6, 2]);
  assert.deepEqual([from(4.0000005, 'next'), from(4.0000005, 'prev')], [6, 2]);
  assert.deepEqual([from(3.9999995, 'next'), from(3.9999995, 'prev')], [6, 2]);
  // markIndex: the mark at or before the time
  assert.deepEqual([0, 1.999, 2, 3.9, 4, 5, 8, 10].map((t) => p.markIndex(t)), [-1, -1, 0, 0, 1, 1, 3, 3]);
  assert.equal(p.markIndex(1.9999995), 0, 'a millionth short of a mark is at the mark');
  p.seek(6.5);
  assert.equal(p.markIndex(), 2, 'no time given: the clock\'s');
  // goMark, first, last
  p.goMark(0); assert.equal(p.t, 2);
  p.goMark(3); assert.equal(p.t, 8);
  const before = log.length;
  p.goMark(9); p.goMark(-1); p.goMark(4);
  assert.equal(p.t, 8, 'no such mark: nothing moves');
  assert.equal(log.length, before, 'and nothing is said');
  p.first(); assert.equal(p.t, 0);
  p.last(); assert.equal(p.t, 10);
  // a mark at 0 is the start: next leaves it, the player's first is not before it
  p.load(sim({ marks: [{ t: 0 }, { t: 5 }] }));
  assert.equal(p.markIndex(), 0);
  p.next(); assert.equal(p.t, 5);
  p.prev(); assert.equal(p.t, 0);
  // no marks: next goes to the end, prev to the start
  p.load(sim({ marks: [] }));
  p.seek(3); p.next(); assert.equal(p.t, 10);
  p.seek(3); p.prev(); assert.equal(p.t, 0);
  assert.equal(p.markIndex(), -1);
});

test('Player.setSpeed: any positive number is the speed (and is announced); zero, negative and not-a-number are ignored', () => {
  const p = new Player();
  p.load(sim());
  assert.equal(p.speed, 4);
  const log = record(p, ['speed']);
  p.setSpeed(16);
  assert.equal(p.speed, 16);
  p.setSpeed(2.5);                                               // not one of the sim's speeds: still taken
  assert.equal(p.speed, 2.5);
  for (const bad of [0, -1, -16, NaN, undefined, null, 'x']) p.setSpeed(bad);
  assert.equal(p.speed, 2.5);
  assert.deepEqual(log, [['speed', 16], ['speed', 2.5]]);
  p.setSpeed(1);
  assert.deepEqual(log.at(-1), ['speed', 1]);
  assert.deepEqual(p.speeds, [1, 4, 16], 'the list of speeds a sim offers is not changed');
});

test('Player.play / pause / toggle: the clock advances by the real time (never more than 0.1 s a frame) times the speed', () => withFrames((fc) => {
  const p = new Player();
  const s = sim({ duration: 10, speed: 1 });
  p.load(s);
  const log = record(p, ['time', 'state', 'speed', 'end']);
  p.play();
  assert.equal(p.playing, true);
  assert.deepEqual([fc.calls.raf, fc.pending], [1, 1]);
  assert.deepEqual(log, [['state', true]]);
  p.play();                                                      // already playing: nothing again
  assert.deepEqual([fc.calls.raf, fc.pending, log.length], [1, 1, 1]);
  fc.frame(62.5); near(p.t, 0.0625, 1e-12);                      // 1x: the real time
  fc.frame(62.5); near(p.t, 0.125, 1e-12);
  fc.frame(500); near(p.t, 0.225, 1e-12);                        // a stall (a busy frame) counts for 0.1 s at most
  fc.frame(-30); near(p.t, 0.225, 1e-12);                        // a clock that went back adds nothing
  p.setSpeed(4);
  fc.frame(62.5); near(p.t, 0.475, 1e-12);                       // 4x
  assert.deepEqual([fc.calls.raf, fc.pending], [6, 1], 'one frame asked for after each frame');
  assert.equal(p.playing, true);
  assert.deepEqual(log.filter((e) => e[0] === 'state' || e[0] === 'speed'), [['state', true], ['speed', 4]]);
  const times = timesOf(log);
  assert.equal(times.length, 5);
  [0.0625, 0.125, 0.225, 0.225, 0.475].forEach((t, i) => near(times[i], t, 1e-12));
  near(s.seen.at(-1), 0.475, 1e-12);
  // pause: stops, cancels the frame it was waiting for, says so once
  p.pause();
  assert.equal(p.playing, false);
  assert.deepEqual([fc.pending, fc.calls.caf.length], [0, 1]);
  assert.deepEqual(log.at(-1), ['state', false]);
  p.pause();
  assert.deepEqual([fc.calls.caf.length, log.filter((e) => e[0] === 'state').length], [1, 2], 'pausing a paused player does nothing');
  // time that passes while paused is not played: play starts counting from the moment it is pressed
  fc.advance(5000);
  p.toggle();
  assert.equal(p.playing, true);
  fc.frame(62.5); near(p.t, 0.725, 1e-12);
  p.toggle();
  assert.equal(p.playing, false);
  near(p.t, 0.725, 1e-12);
  assert.deepEqual(log.filter((e) => e[0] === 'state').map((e) => e[1]), [true, false, true, false]);
}));

test('Player: at the end it seeks to the duration, stops and says time, state false, end - in that order; play() at the end starts again from 0', () => withFrames((fc) => {
  const p = new Player();
  const s = sim({ duration: 2, speed: 4 });                      // 4x: a 62.5 ms frame is 0.25 s of the program
  p.load(s);
  const log = record(p, ['time', 'state', 'end']);
  p.play();
  for (let i = 0; i < 7; i++) fc.frame(62.5);
  assert.equal(p.t, 1.75);
  assert.equal(p.playing, true);
  assert.equal(log.filter((e) => e[0] === 'end').length, 0);
  fc.frame(62.5);                                                // 1.75 + 0.25 = 2: the end
  assert.equal(p.t, 2);
  assert.equal(p.playing, false);
  assert.equal(p.atEnd, true);
  assert.equal(fc.pending, 0, 'no frame is asked for after the end');
  assert.deepEqual(log.slice(-3), [['time', 2], ['state', false], ['end']]);
  assert.deepEqual(s.seen, [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  // again: from the start
  log.length = 0;
  p.play();
  assert.deepEqual(log, [['time', 0], ['state', true]]);
  assert.equal(p.t, 0);
  fc.frame(62.5);
  assert.equal(p.t, 0.25);
  // a stall at the end does not play past it: the last frame lands exactly on the duration
  p.seek(1.9);
  fc.frame(10000);                                               // 0.1 s x 4 = 0.4 -> 2.3: the end, shown as 2
  assert.equal(p.t, 2);
  assert.equal(s.seen.at(-1), 2);
  assert.equal(p.playing, false);
  assert.deepEqual(log.slice(-3), [['time', 2], ['state', false], ['end']]);
  // a simulation with no length ends on its first frame
  const z = new Player();
  z.load(sim({ duration: 0 }));
  const zlog = record(z, ['time', 'state', 'end']);
  z.play();
  fc.frame(16);
  assert.deepEqual(zlog, [['time', 0], ['state', true], ['time', 0], ['state', false], ['end']]);
}));

test('Player: pause(), next / prev / first / last, clear() and load() stop a playing player (state false) and nothing keeps running', () => withFrames((fc) => {
  const p = new Player();
  p.load(sim({ speed: 1 }));
  const log = record(p, ['state', 'load']);
  const stops = (name, ...args) => {
    p.play();
    assert.equal(p.playing, true, `before ${name}`);
    log.length = 0;
    p[name](...args);
    assert.equal(p.playing, false, `after ${name}`);
    assert.equal(fc.pending, 0, `${name} leaves no frame waiting`);
    assert.equal(log.filter((e) => e[0] === 'state' && e[1] === false).length, 1, `${name} says state false once`);
  };
  stops('pause');
  stops('next');
  stops('prev');
  stops('first');
  stops('last');
  stops('goMark', 1);
  stops('clear');
  assert.deepEqual(log, [['state', false], ['load']], 'clear: stops, then load');
  p.load(sim({ speed: 1 }));
  stops('load', sim({ duration: 4 }));
  assert.deepEqual(log.map((e) => e[0]), ['state', 'load'], 'load: stops, then load');
  assert.equal(p.duration, 4);
  assert.equal(p.t, 0);
  // goMark with no such mark leaves it playing
  p.load(sim({ speed: 1 }));
  p.play();
  p.goMark(99);
  assert.equal(p.playing, true);
  p.toggle();
  assert.equal(p.playing, false);
}));

// ================================================================== player.js: clock
test('clock: m:ss for the bar and the panels - two digits of minutes and seconds, hours only when there are some, rounded to the second', () => {
  const cases = [
    [0, '00:00'], [0.4, '00:00'], [0.5, '00:01'], [1, '00:01'], [7, '00:07'], [9.6, '00:10'], [59, '00:59'], [59.4, '00:59'], [59.5, '01:00'], [60, '01:00'],
    [65, '01:05'], [600, '10:00'], [754.2, '12:34'], [3599, '59:59'], [3599.4, '59:59'], [3599.6, '1:00:00'], [3600, '1:00:00'], [3661, '1:01:01'],
    [3725, '1:02:05'], [36000, '10:00:00'], [86399, '23:59:59'],
  ];
  for (const [s, text] of cases) assert.equal(clock(s), text, `clock(${s})`);
  // nothing before 0, and no time is no time
  for (const s of [-1, -3600, NaN, undefined, null]) assert.equal(clock(s), '00:00', `clock(${s})`);
  assert.equal(clock(), '00:00');
  // the length of a program from the Toolpath Check: the time of the sample sheet at its F150
  const sample = readBack(nestParts(SAMPLE_PARTS, SHEET).placed, SHEET).analysis.timeline.total;
  assert.equal(clock(sample), clock(Math.round(sample)));
  assert.match(clock(sample), /^\d\d:\d\d$/);
});
