// Registers and grilles on a duct's side (round 7: an open ceiling's duct mounted supply and exhaust registers, drawn as
// a small box against one of the duct's walls - inside the duct or outside it - as long as the register's neck is wide,
// were never found: their tags were counted where their leaders ended, on the duct's line, and in AlmostCAD each had to
// be put on its duct and turned to the side it was drawn on by hand). A box against a duct's wall, of a width the
// schedule names, a tag reaching it, is a register on that side of the duct. Made-up drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findWallGrilles } from '../src/jdtakeoff/engine/symbols.js';
import { linkTags } from '../src/jdtakeoff/engine/tags.js';
import { connectTerminals, forJdcad } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';

const PPF = 18; // 1/4" = 1'-0"
const IN = PPF / 12;
const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const box = (segs, x0, y0, x1, y1) => segs.push({ x1: x0, y1: y0, x2: x1, y2: y0 }, { x1: x1, y1: y0, x2: x1, y2: y1 }, { x1: x1, y1: y1, x2: x0, y2: y1 }, { x1: x0, y1: y1, x2: x0, y2: y0 });

// a 12" duct running up the page (its walls x 100 and 118, y 0 to 400); a 14" register inside it against its west wall,
// 4" deep; a 16" one outside its east wall, 2" deep
function drawing() {
  const segs = [{ x1: 100, y1: 0, x2: 100, y2: 400 }, { x1: 118, y1: 0, x2: 118, y2: 400 }];
  box(segs, 100, 200, 100 + 4 * IN, 200 + 14 * IN);
  box(segs, 118, 300, 118 + 2 * IN, 300 + 16 * IN);
  // not registers: the same box loose in the room, one against the wall of a width the schedule does not name, and two
  // joints across the duct 4" apart
  box(segs, 300, 200, 300 + 4 * IN, 200 + 14 * IN);
  box(segs, 100, 100, 100 + 4 * IN, 100 + 30 * IN);
  segs.push({ x1: 100, y1: 50, x2: 118, y2: 50 }, { x1: 100, y1: 50 + 4 * IN, x2: 118, y2: 50 + 4 * IN });
  return segs;
}
const LENS = [14 * IN, 16 * IN, 12 * IN];

test('a box against a duct\'s wall, as long as a register\'s neck, is a register on that side; a loose box is not', () => {
  const found = findWallGrilles(drawing(), LENS, { ppf: PPF });
  assert.equal(found.length, 2, JSON.stringify(found.map((d) => [d.cx, d.cy])));
  const west = found.find((d) => d.cy < 250), east = found.find((d) => d.cy > 250);
  assert.ok(west && Math.abs(west.wall[0] - 100) < 0.01 && Math.abs(west.wall[1] - (200 + 7 * IN)) < 0.01, `the inside one on the west wall (${west?.wall})`);
  assert.ok(east && Math.abs(east.wall[0] - 118) < 0.01, `the outside one on the east wall (${east?.wall})`);
  assert.ok(found.every((d) => d.diag === 'none' && Math.abs(Math.max(d.w, d.h) - (d === west ? 14 : 16) * IN) < 0.01));
});

test('a register on a duct\'s side takes the tag whose leader stops short of it, or the tag beside it - not one far off', () => {
  const devices = findWallGrilles(drawing(), LENS, { ppf: PPF });
  const types = { 'K1-2': { service: 'SA', facePt: [16 * IN, 8 * IN], neckIn: null, wallPt: [14 * IN, 6 * IN, 16 * IN, 8 * IN] }, 'X1-1': { service: 'EA', facePt: [20 * IN, 8 * IN], neckIn: null, wallPt: [16 * IN, 6 * IN, 20 * IN, 8 * IN] } };
  // K1-2's leader ends 5 points short of the inside box's back (its arrowhead not part of the line); X1-1 beside the
  // outside one, no leader; Z (a register type with no box) 6 ft away
  const k = { letter: 'K1-2', cfm: 190, typ: 1, cx: 200, cy: 260, r: 10, leader: [100 + 4 * IN + 5, 205], devices: [], flags: [] };
  const x = { letter: 'X1-1', cfm: 345, typ: 1, cx: 118 + 2 * IN + 14, cy: 310, r: 10, leader: null, devices: [], flags: [] };
  const z = { letter: 'K1-2', cfm: 200, typ: 1, cx: 118 + 6 * PPF + 20, cy: 310, r: 10, leader: null, devices: [], flags: [] };
  linkTags([k, x, z], devices, types, { ptPerFt: PPF });
  assert.equal(k.devices.length, 1, 'K1-2 on the inside box');
  assert.ok(k.devices[0].cy < 250 && k.devices[0].how === 'leader');
  assert.equal(x.devices.length, 1, 'X1-1 on the outside box');
  assert.deepEqual(x.devices[0].flags, [], 'its width is X1-1\'s neck');
  assert.equal(z.devices.length, 0, 'nothing for the tag 6 ft off');
});

test('a register on a duct\'s side goes on its collar on that side; a diffuser drawn the same way is fed from the duct', () => {
  // (feet) SA-1 north along x 0; a 12" duct: its walls at x -0.5 and 0.5
  const runs = () => [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [0, 40]], sizes: [[12]], start: { k: 'cap' }, end: { k: 'cap' }, confidence: 'confirmed' }];
  const terms = () => [
    { tag: 'K1-2-1', type: 'K1-2', sys: 'SA', xy: [-0.36, 10], wall_at: [-0.5, 10], cfm: 190, flags: [] },
    { tag: 'K1-2-2', type: 'K1-2', sys: 'SA', xy: [0.58, 20], wall_at: [0.5, 20], cfm: 190, flags: [] },
    { tag: 'D-1', type: 'D', sys: 'SA', xy: [-0.36, 30], wall_at: [-0.5, 30], cfm: 150, flags: [] },
  ];
  const airTypes = { 'K1-2': { service: 'SA', type: '', model: 'TITUS 300FL', faceIn: { w: 16, d: 8 }, neck: { shape: 'rect', w: 14, d: 6 } }, D: { service: 'SA', type: 'DIFFUSER', faceIn: { w: 24, d: 24 }, neck: { shape: 'round', w: 8, d: 8 }, neckIn: 8 } };
  const air_types = { 'K1-2': { service: 'SUPPLY', type: '', face_in: '16 x 8', neck_in: '14 x 6', model: 'TITUS 300FL' }, D: { service: 'SUPPLY', type: 'DIFFUSER', face_in: '24 x 24', neck_in: '8" DIA' } };
  const d = forJdcad({ job: 'Side registers', z: { ceil: 9, joist: 12 }, air_types, runs: runs(), terminals: terms(), vavs: [] }, airTypes);
  // (1: the left of the way the duct runs - north, so west)
  assert.deepEqual(d.collars.find((c) => c.grille === 'K1-2-1'), { grille: 'K1-2-1', run: 'SA-1', xy: [0, 10], mount: 'side', side: 1 });
  assert.deepEqual(d.collars.find((c) => c.grille === 'K1-2-2'), { grille: 'K1-2-2', run: 'SA-1', xy: [0, 20], mount: 'side', side: -1 });
  assert.ok(!d.collars.some((c) => c.grille === 'D-1'), 'a diffuser goes under no duct\'s side');
  assert.equal(d.terminals.find((t) => t.tag === 'D-1').feed?.run, 'SA-1', 'fed from the duct');
  // AlmostCAD TAKEOFF stands each on the side it was drawn on
  const job = normalizeJob(d, { standards: STD });
  const m = buildModel(solveHeights(job, { standards: STD }).job, { standards: STD });
  const at = (tag) => m.parts.find((p) => p.kind === 'grille' && p.tag === tag)?.at;
  assert.ok(at('K1-2-1')[0] < -6, `K1-2-1 west of the duct (${at('K1-2-1')})`);
  assert.ok(at('K1-2-2')[0] > 6, `K1-2-2 east of it (${at('K1-2-2')})`);
  // connectTerminals alone (no schedule kinds): a grille by its type's word only
  const out = connectTerminals(runs(), terms(), { ...airTypes, 'K1-2': { ...airTypes['K1-2'], type: 'SUPPLY REGISTER' } });
  assert.equal(out.collars.filter((c) => c.mount === 'side').length, 2);
});
