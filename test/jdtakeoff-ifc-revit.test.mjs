// A Revit file read straight by the Revit reader (round 9, #82): every piece known only by its box and its ports, no Size.
// The office model's takeoff came in with a tee's legs taken the wrong way, branches stopping a takeoff's length short of
// their main, a box's discharge read as its inlet, 6'-10" of flex to every diffuser, a main's end "dropping" to a
// diffuser beside it, and a guessed 12'-0" structure. Made-up models (test/fixtures/ifc-revit-made-up.mjs), in feet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readIfc } from '../src/jdtakeoff/engine/ifc.js';
import { takeoffFromIfc } from '../src/jdtakeoff/engine/ifcTakeoff.js';
import { revitIfc, boxDuct } from './fixtures/ifc-revit-made-up.mjs';

const fit = (id, name, min, max, ports, system = 'Supply Air') => ({ id, type: 'IFCDUCTFITTING', name, min, max, ports, system, props: { Category: 'Duct Fittings' } });
const term = (id, name, min, max, port, system = 'Supply Air') => ({ id, type: 'IFCAIRTERMINAL', name, min, max, ports: [port], system, props: { Category: 'Air Terminals' } });
const read = (pieces, links, storeys) => takeoffFromIfc(readIfc(revitIfc({ pieces, links, storeys })), { name: 'Made-up' });
const near = (a, b, tol = 0.02) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);

test('a stub shorter than it is wide runs between its two ports: a box\'s discharge into a bullhead tee, its legs 30x10 stubs into transitions', () => {
  const z = 10;
  const pieces = [
    // a box's discharge up to the tee
    { id: 'v', type: 'IFCBUILDINGELEMENTPROXY', name: 'VAV Unit - Single Duct: 12"', min: [-1, -2, 9.4], max: [1, 0, 10.6], ports: [[0, -2, z], [0, 0, z]], system: 'Supply Air', props: { Category: 'Air Terminals' } },
    boxDuct('m', 1, 0, 10, [0, z], 30, 10),
    fit('tee', 'Rectangular Tee: Standard', [-1.333, 10, 9.583], [1.333, 12.5, 10.417], [[0, 10, z], [1.333, 11.25, z], [-1.333, 11.25, z]]),
    boxDuct('sE', 0, 1.333, 3.3, [11.25, z], 30, 10), // 1.97 ft long, 2.5 ft wide: its box's long side is across it
    fit('tE', 'Rectangular Transition - Angle: 45 Degree', [3.3, 10.5, 9.583], [4.5, 12, 10.417], [[3.3, 11.25, z], [4.5, 11.25, z]]),
    boxDuct('bE', 0, 4.5, 20, [11.25, z], 18, 10),
    boxDuct('sW', 0, -3.3, -1.333, [11.25, z], 30, 10),
    fit('tW', 'Rectangular Transition - Angle: 45 Degree', [-4.5, 10.5, 9.583], [-3.3, 12, 10.417], [[-3.3, 11.25, z], [-4.5, 11.25, z]]),
    boxDuct('bW', 0, -20, -4.5, [11.25, z], 18, 10),
  ];
  const links = [['v', 1, 'm', 0], ['m', 1, 'tee', 0], ['tee', 1, 'sE', 0], ['sE', 1, 'tE', 0], ['tE', 1, 'bE', 0], ['tee', 2, 'sW', 1], ['sW', 0, 'tW', 0], ['tW', 1, 'bW', 1]];
  const t = read(pieces, links);
  const main = t.runs.find((r) => r.start.k === 'vav_out');
  assert.ok(main && main.end.k === 'tee', `the box's discharge ends in the tee (${JSON.stringify(t.runs.map((r) => [r.id, r.sizes, r.start.k, r.end.k]))})`);
  const legs = t.runs.filter((r) => r.start.k === 'tee');
  assert.equal(legs.length, 2);
  for (const r of legs) {
    assert.deepEqual(r.sizes, [[30, 10], [18, 10]], 'its stub 30x10 (not 23.5x10 along y), then the branch');
    assert.ok(r.pts.every((p) => Math.abs(p[1] - 11.25) < 0.01), `along the leg's line (${JSON.stringify(r.pts)})`);
  }
  assert.deepEqual(main.end.with.sort(), legs.map((r) => r.id).sort());
});

test('a branch off a takeoff on its main\'s side starts on the main\'s side, not the takeoff\'s length short of it', () => {
  const pieces = [
    boxDuct('m', 0, 0, 30, [60, 10.83], 38, 16),
    fit('tk', 'Rectangular Takeoff: Standard', [23.92, 57.87, 10.33], [26.08, 58.44, 11.33], [[25, 57.87, 10.83]]),
    boxDuct('b', 1, 26, 57.87, [25, 10.83], 26, 12),
  ];
  const t = read(pieces, [['tk', 0, 'b', 1]]);
  const b = t.runs.find((r) => r.start.k === 'tap');
  assert.ok(b, JSON.stringify(t.runs.map((r) => [r.id, r.start, r.end])));
  assert.ok(near(b.pts[0], [25, 58.417]), `on the 38" main's side, 1'-7" from its line (${JSON.stringify(b.pts[0])})`);
});

test('a diffuser by its face: a runout reaching it is its feed, kept to where its hard duct stops; a main\'s end beside one is no drop', () => {
  const z = 10.83;
  const pieces = [
    boxDuct('m', 0, 0, 20, [0, z], 18, 16),
    // the takeoff on the main's side, a 10" runout to 2 ft short of D-2's middle (its flex not in the model)
    fit('tk', 'Round Takeoff: Standard', [9.58, -1.33, 10.42], [10.42, -0.75, 11.25], [[10, -1.33, z]]),
    boxDuct('ro', 1, -4, -1.33, [10, z], 10, 10),
    // two 24x24 diffusers, each with the 6.6 ft box a Revit family gives: one 2 ft off the main's end
    term('d1', 'Supply Diffuser - Rectangular Face Round Neck: 24x24 - 10 Neck', [18.7, -6.3, 9], [25.3, 0.3, 9.18], [22, -3, 9.18]),
    term('d2', 'Supply Diffuser - Rectangular Face Round Neck: 24x24 - 10 Neck', [6.7, -9.3, 9], [13.3, -2.7, 9.18], [10, -6, 9.18]),
  ];
  const t = read(pieces, [['tk', 0, 'ro', 1]]);
  const main = t.runs.find((r) => r.sizes[0][0] === 18);
  assert.equal(main.end.k, 'cap', `the main's end 2 ft off a diffuser: capped (${JSON.stringify(main.end)})`);
  const fed = t.terminals.filter((x) => x.feed);
  assert.equal(fed.length, 1);
  assert.deepEqual(fed[0].xy, [10, -6]);
  assert.equal(fed[0].feed.run, main.id);
  assert.ok(near(fed[0].feed.tap, [10, -0.75]), `tapped on the main's side (${JSON.stringify(fed[0].feed.tap)})`);
  assert.deepEqual(fed[0].feed.path, [[10, -4]], 'its hard runout to where it stops: the flex from there');
});

test('ducts joined by a union run on through it; a takeoff under a main beside the union is a tap, its drop to the grille; a return no duct reaches is open to the plenum', () => {
  const z = 10.83;
  const pieces = [
    boxDuct('e1', 0, 0, 9.99, [72, z], 16, 10, 'Exhaust Air'),
    fit('u', 'Rectangular Union: Standard', [9.99, 71.33, 10.42], [10.01, 72.67, 11.25], [[9.99, 72, z], [10.01, 72, z]], 'Exhaust Air'),
    boxDuct('e2', 0, 10.01, 20, [72, z], 16, 10, 'Exhaust Air'),
    fit('tk', 'Rectangular Takeoff: Standard', [9.5, 71.5, 10.08], [10.5, 72.5, 10.44], [[10, 72, 10.08]], 'Exhaust Air'),
    boxDuct('dr', 2, 9.33, 10.08, [10, 72], 12, 12, 'Exhaust Air'),
    term('g', 'Exhaust Grill: 24 x 24 Face 12 x 12 Connection', [9, 71, 9], [11, 73, 9.33], [10, 72, 9.33], 'Exhaust Air'),
    // a return diffuser no duct reaches: the air returns through the ceiling
    term('rg', 'Return Diffuser: 24 x 24 Face 12 x 12 Connection', [29, 59, 9], [31, 61, 9.18], [30, 60, 9.18], 'Return Air'),
  ];
  const links = [['e1', 1, 'u', 0], ['u', 1, 'e2', 0], ['tk', 0, 'dr', 1], ['dr', 0, 'g', 0]];
  const t = read(pieces, links);
  const main = t.runs.find((r) => r.sizes[0][0] === 16);
  assert.ok(near(main.pts[0], [0, 72]) && near(main.pts.at(-1), [20, 72]), `one line through the union (${JSON.stringify(t.runs.map((r) => [r.id, r.pts, r.start, r.end]))})`);
  assert.deepEqual([main.start.k, main.end.k], ['cap', 'cap']);
  const drop = t.runs.find((r) => r !== main);
  assert.deepEqual([drop.start.k, drop.start.on, drop.end.k], ['tap', main.id, 'drop']);
  // the return diffuser with no duct: open to the plenum; the exhaust grille on its drop: not
  assert.deepEqual(t.terminals.map((x) => [x.sys, !!x.plenum]).sort(), [['EA', false], ['RA', true]]);
});

test('a unit\'s riser up into the bottom of a main where it turns taps the main (the model joins it to its takeoff only)', () => {
  const z = 10.83;
  const pieces = [
    boxDuct('mL', 1, 64.75, 69.4, [10.8, z], 38, 16),
    fit('el', 'Rectangular Elbow - Radius: 1.5 W', [9.22, 58.42, 10.17], [15.55, 64.75, 11.5], [[10.8, 64.75, z], [15.55, 60, z]]),
    boxDuct('mH', 0, 15.55, 30, [60, z], 38, 16),
    fit('tk', 'Rectangular Takeoff: Standard', [10.03, 63.97, 9.78], [11.56, 65.31, 10.19], [[10.8, 64.64, 9.78]]),
    boxDuct('r', 2, 4.76, 9.78, [10.8, 64.64], 18.375, 16),
    { id: 'ahu', type: 'IFCBUILDINGELEMENTPROXY', name: 'Air Handling Unit - Made-up', min: [9.99, 62.5, 0], max: [12.34, 69.92, 4.76], ports: [[10.8, 64.64, 4.76]], system: 'Supply Air', props: { Category: 'Mechanical Equipment' } },
  ];
  const links = [['mL', 0, 'el', 0], ['el', 1, 'mH', 0], ['tk', 0, 'r', 1], ['r', 0, 'ahu', 0]];
  const t = read(pieces, links);
  const main = t.runs.find((r) => r.sizes.some((s) => s[0] === 38));
  const riser = t.runs.find((r) => r !== main);
  assert.deepEqual([riser.start.k, riser.start.on, riser.end.k, riser.end.tag], ['tap', main.id, 'unit', t.units[0].tag], JSON.stringify(t.runs.map((r) => [r.id, r.start, r.end])));
});

test('a box\'s 11x10 discharge stays its discharge with a "Round Neck" diffuser under its end; the heights from the model', () => {
  const pieces = [
    { id: 'v', type: 'IFCBUILDINGELEMENTPROXY', name: 'VAV Unit - Single Duct: 8"', min: [57.48, 64.08, 10.39], max: [58.98, 65.5, 11.34], ports: [[58, 64.08, 10.83], [58, 65.5, 10.86]], system: 'Supply Air', props: { Category: 'Air Terminals' } },
    fit('tk', 'Round Takeoff: Standard', [57.67, 60.9, 10.5], [58.33, 61.42, 11.17], [[58, 61.42, 10.83]]),
    boxDuct('in', 1, 61.42, 64.08, [58, 10.83], 8, 8),
    boxDuct('dis', 1, 65.5, 67.59, [58, 10.86], 11, 10),
    fit('tr', 'Rectangular Transition - Angle: 45 Degree', [57.17, 67.59, 10.45], [58.83, 68.5, 11.28], [[58, 67.59, 10.86], [58, 68.5, 10.86]]),
    boxDuct('d2', 1, 68.5, 73.08, [58, 10.86], 20, 8),
    term('df', 'Supply Diffuser - Rectangular Face Round Neck: 24x24 - 8 Neck', [52.95, 66.7, 9], [59.55, 73.3, 9.18], [56.25, 70, 9.18]),
  ];
  const links = [['tk', 0, 'in', 0], ['in', 1, 'v', 0], ['v', 1, 'dis', 0], ['dis', 1, 'tr', 0], ['tr', 1, 'd2', 0]];
  const t = read(pieces, links, [['Level 1', 0], ['Roof', 14]]);
  const out = t.runs.find((r) => r.start.k === 'vav_out');
  assert.ok(out, `its discharge leaves it (${JSON.stringify(t.runs.map((r) => [r.id, r.sizes, r.start, r.end]))})`);
  assert.deepEqual(out.sizes[0], [11, 10]);
  assert.ok(!t.runs.some((r) => r.end.k === 'vav_in' && r.sizes.at(-1)[0] === 11), 'not read as a second inlet');
  // the ceiling where the diffuser's face is; the structure just over the highest piece (11.34 + 1": 11'-6"), under the roof
  assert.deepEqual(t.z, { ceil: 9, joist: 11.5 });
});
