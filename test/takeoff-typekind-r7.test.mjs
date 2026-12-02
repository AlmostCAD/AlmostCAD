// A supply air device type a diffuser or a grille (round 7: a lab's duct-mounted supply grilles - a sidewall grille model in a
// BASIS OF DESIGN column, wide, low faces - came in as diffusers, which cannot go on a duct, and nothing in TAKEOFF changed
// that). Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, parseAirType, airMount } from '../src/takeoff/job.js';
import { setTypeKind, deviceOnDuct, setCollarMount } from '../src/takeoff/edit.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const dev = (j, tag) => j.terminals.find((t) => t.tag === tag);
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });
const checks = (j) => { const t = solveHeights(j, { standards: STD }).job; return runChecks(t, buildModel(t, { standards: STD }), { standards: STD }); };

test('a supply type is a grille by its model (a sidewall register\'s) or its face (wide and low), else a diffuser', () => {
  const k = (v) => parseAirType('X', v).kind;
  assert.equal(airMount('TITUS S301FL'), 'side', 'with its letter in front');
  assert.equal(k({ service: 'SUPPLY AIR', model: 'TITUS S301FL', face_in: '18"x6"' }), 'grille');
  assert.equal(k({ service: 'SUPPLY AIR', face_in: '20"x8"' }), 'grille', 'a 20x8 face: a sidewall register');
  assert.equal(k({ service: 'SUPPLY AIR', face_in: '24"x24"' }), 'diffuser');
  assert.equal(k({ service: 'SUPPLY AIR', face_in: '18"', neck_in: '12"' }), 'diffuser', 'round');
  assert.equal(k({ service: 'SUPPLY AIR', face_in: '24"x12"' }), 'diffuser', 'a half-size lay-in diffuser');
  assert.equal(k({ service: 'SUPPLY AIR', type: 'LINEAR SLOT', face_in: '48"x4"' }), 'diffuser', 'a linear slot diffuser');
  assert.equal(k({ service: 'SUPPLY', type: 'diffuser', face_in: '18 x 6' }), 'diffuser', 'one that says it is a diffuser');
});

// box V-1 (400 cfm) with its discharge SA-1 along y 10 ft; S-1, S-2 (18x6 faces, read as diffusers) beside it, fed by
// flex
const J = () => normalizeJob({
  job: 'Kind', z: { ceil: 9, joist: 12 },
  air_types: { S: { service: 'SUPPLY', type: 'diffuser', face_in: '18 x 6', neck_in: '16 x 4', max_cfm: 240 } },
  vavs: [{ tag: 'V-1', cfm: 400, inlet: 8, xy: [-2, 10], dir: [1, 0] }],
  runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 10], [20, 10]], sizes: [[12]], start: { k: 'vav_out', tag: 'V-1' }, end: { k: 'cap' } }],
  terminals: [
    { tag: 'S-1', type: 'S', sys: 'SA', xy: [5, 8.7], cfm: 200, feed: { run: 'SA-1', tap: [5, 10], path: [] } },
    { tag: 'S-2', type: 'S', sys: 'SA', xy: [12, 8.7], cfm: 200, feed: { run: 'SA-1', tap: [12, 10], path: [] } },
  ],
}, { standards: STD });

test('a type made a grille: every one of its devices; put on the duct, it stands on the side it is drawn on', () => {
  const j = J();
  assert.equal(dev(j, 'S-1').kind, 'diffuser');
  assert.ok(setTypeKind(j, 'S', 'grille').ok);
  assert.deepEqual([dev(j, 'S-1').kind, dev(j, 'S-2').kind, j.types.S.kind], ['grille', 'grille', 'grille']);
  assert.equal(again(j).types.S.kind, 'grille', 'saved');
  // on SA-1: under it, then stood on the side drawn (south of the east-running duct: its right)
  assert.ok(deviceOnDuct(j, 'S-1', { run: 'SA-1', point: [60, 120] }).ok);
  assert.ok(setCollarMount(j, 'S-1', 'side').ok);
  assert.equal(j.collars.find((c) => c.grille === 'S-1').side, -1);
  // a grille on its duct's collar is fed from the box that duct leaves
  assert.ok(deviceOnDuct(j, 'S-2', { run: 'SA-1', point: [144, 120] }).ok);
  assert.ok(!checks(j).some((p) => p.key === 'boxcfm:V-1'), 'V-1 feeds its grilles');
  // back to diffusers: refused while one stands on the duct's side (under it is a diffuser's place too)
  assert.match(setTypeKind(j, 'S', 'diffuser').why, /S-1 is standing on a duct: a diffuser goes under a duct or on flex/);
  assert.ok(setCollarMount(j, 'S-1', 'ceiling').ok);
  assert.ok(setTypeKind(j, 'S', 'diffuser').ok);
  assert.match(setTypeKind(j, 'Q', 'grille').why, /Q is not on the air device schedule/);
});
