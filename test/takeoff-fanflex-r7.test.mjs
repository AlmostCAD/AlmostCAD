// A flex connector where a duct meets a fan or an air handler (round 7: a mechanical room's exhaust fan with its duct to
// a wall grille - the notes call for "flexible connections in all ductwork systems connected to fans", and the takeoff
// listed none). Made in the duct at that end by the Takeoff Standards' fanFlex, an end's own Flex connector row says
// otherwise. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, fanUnit } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { setEndFlex, refOf } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const OFF = { ...STD, fanFlex: { ...STD.fanFlex, value: false } };
const solved = (j, st = STD) => solveHeights(j, { standards: st }).job;
const model = (j, st = STD) => buildModel(solved(j, st), { standards: st });
const list = (j, st = STD) => { const s = solved(j, st); return materialList(s, buildModel(s, { standards: st })); };
const fcs = (j, st) => model(j, st).pieces.filter((p) => p.kind === 'accessory' && p.fc);
const run = (j, id) => j.runs.find((r) => r.id === id);
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });

// an inline exhaust fan EF-9 (16" long, 15" wide, its way east-west) with its 12x12 exhaust west from its face to a
// sidewall grille G-1 on the duct's end; a unit heater UH-2 with a duct on it; a little fan EF-8 on a 6" round duct
const J = () => normalizeJob({
  job: 'Fan flex', z: { ceil: 9, joist: 14 },
  air_types: { G: 'TITUS 355FL 14x14, 12x12 neck, return' },
  units: [
    { tag: 'EF-9', type: 'EF', xy: [10, 12], size: { l: 16, w: 15, h: 18 }, dir: [1, 0], by_hand: true },
    { tag: 'UH-2', type: 'UH', xy: [30, 12], by_hand: true },
    { tag: 'EF-8', type: 'EF', xy: [10, 30], size: { l: 12, w: 12, h: 12 }, dir: [1, 0], by_hand: true },
  ],
  runs: [
    // from EF-9's west face (10 ft less 8") to G-1 at 4 ft
    { id: 'EA-1', sys: 'EA', pts: [[10 - 8 / 12, 12], [4, 12]], sizes: [[12, 12]], start: { k: 'unit', tag: 'EF-9' }, end: { k: 'drop', grille: 'G-1', mount: 'end' } },
    { id: 'SA-3', sys: 'SA', pts: [[30 - 1, 12], [24, 12]], sizes: [[10, 10]], start: { k: 'unit', tag: 'UH-2' }, end: { k: 'cap' } },
    { id: 'EA-2', sys: 'EA', pts: [[10 - 0.5, 30], [5, 30]], sizes: [[6]], start: { k: 'unit', tag: 'EF-8' }, end: { k: 'cap' } },
  ],
  terminals: [{ tag: 'G-1', type: 'G', sys: 'EA', xy: [4, 12], cfm: 350 }],
}, { standards: STD });

test('fans and air handlers take a flex connector; heaters, condensing units and ventilators do not', () => {
  const j = J();
  assert.ok(fanUnit(j, 'EF-9'));
  assert.ok(!fanUnit(j, 'UH-2'));
  for (const [tag, yes] of [['AHU-1', true], ['RTU-2', true], ['RF-1', true], ['BF-01', true], ['MAU-1', true], ['DOAS-1', true], ['FCU-3', true], ['ERV-1', true], ['CU-1', false], ['ACCU-2', false], ['GRV-1', false], ['CUH-1', false], ['VAV-1', false]]) assert.equal(fanUnit(j, tag), yes, tag);
});

test('a duct on a fan has a flex connector at the fan\'s face, listed; the duct is cut round it', () => {
  const j = J();
  const f = fcs(j);
  assert.equal(f.length, 1, 'EA-1 only: no heater, no round duct');
  const p = f[0];
  assert.equal(p.run, 'EA-1');
  assert.equal(p.fc, 'start');
  assert.equal(p.unit, 'EF-9');
  assert.equal(p.type, 'flex_section');
  assert.equal(p.acc, null, 'no accessory of the takeoff\'s own');
  // 6" long, from the fan's face (x 112") west
  const xs = [p.a[0], p.b[0]].sort((a, b) => a - b);
  assert.ok(Math.abs(xs[1] - 112) < 0.01 && Math.abs(xs[0] - 106) < 0.01, `at the face: ${xs}`);
  const L = list(j);
  assert.deepEqual(L.filter((r) => r.item === 'Flex connector').map((r) => [r.group, r.size, r.qty]), [['Accessories', '12×12', 1]]);
  // the run is 5'-4": 4'-10" of straight with the connector out of it
  const st = L.find((r) => r.item === 'Straight duct' && r.size === '12×12');
  assert.ok(st && Math.abs(st.qty - (64 - 6) / 12) < 0.06, `straight ${st?.qty}`);
  // picked, it is the line (its end's Flex connector row)
  assert.deepEqual(refOf(p, 'run:EA-1'), { run: 'EA-1', kind: 'line' });
  // sent to AlmostCAM: the flex connector, said where
  const cam = JSON.stringify(jductcamFromJob(solved(j), { standards: STD }));
  assert.match(cam, /flex connector at EF-9/);
});

test('an end\'s own say: No takes it off (saved and opened again); with the standard off, Yes puts one on', () => {
  const j = J();
  const end = { run: 'EA-1', which: 'start' };
  assert.ok(setEndFlex(j, end, false).ok);
  assert.equal(run(j, 'EA-1').start.fc, false);
  assert.equal(fcs(j).length, 0);
  assert.ok(!list(j).some((r) => r.item === 'Flex connector'));
  const k = again(j);
  assert.equal(run(k, 'EA-1').start.fc, false, 'saved');
  assert.equal(fcs(k).length, 0);
  // back to the standard: no say of its own kept
  assert.ok(setEndFlex(j, end, true).ok);
  assert.equal(run(j, 'EA-1').start.fc, undefined);
  assert.equal(fcs(j).length, 1);
  // the shop's standard off: none, unless the end says yes
  assert.equal(fcs(j, OFF).length, 0);
  assert.ok(setEndFlex(j, end, true, false).ok);
  assert.equal(run(j, 'EA-1').start.fc, true);
  assert.equal(fcs(j, OFF).length, 1);
  // not a fan: refused; not on a unit: refused
  assert.equal(setEndFlex(j, { run: 'SA-3', which: 'start' }, true).why, 'UH-2 is no fan or air handler: no flex connector at it');
  assert.equal(setEndFlex(j, { run: 'EA-1', which: 'end' }, true).why, 'EA-1\'s end is not on a unit');
});

test('a duct drawn into the middle of a fan: its flex connector where it comes out of the fan', () => {
  const j = J();
  run(j, 'EA-1').pts[0] = [120, 144]; // the fan's middle
  const p = fcs(j)[0];
  const xs = [p.a[0], p.b[0]].sort((a, b) => a - b);
  assert.ok(Math.abs(xs[1] - 112) <= 1 && Math.abs(xs[0] - 106) <= 1, `at the face, not in the fan: ${xs}`);
});
