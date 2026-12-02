// A return grille open to the ceiling plenum (round 9, #82: a building model's return diffusers with no duct - the air
// returns through the ceiling to the unit's open return): TAKEOFF keeps the mark, saves it, draws the grille with a short
// neck, and CHECK does not call it unconnected; a supply grille refuses it; hooked to a duct, the mark goes. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { setDeviceWall, connect } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const solved = (j) => solveHeights(j, { standards: STD }).job;
const checks = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };
const term = (j, tag) => j.terminals.find((t) => t.tag === tag);

// R-1 a return grille open to the plenum, R-2 one not yet, S-1 a supply grille; a return duct RA-1 ending open near R-2
const J = () => normalizeJob({
  job: 'Plenum return', z: { ceil: 9, joist: 13 },
  air_types: { R: { service: 'RETURN', kind: 'grille', neck_in: [12, 12], face_in: [24, 24] }, S: { service: 'SUPPLY', kind: 'grille', neck_in: [10, 10], face_in: [12, 12] } },
  terminals: [
    { tag: 'R-1', type: 'R', sys: 'RA', xy: [10, 10], plenum: true },
    { tag: 'R-2', type: 'R', sys: 'RA', xy: [30, 10] },
    { tag: 'S-1', type: 'S', sys: 'SA', xy: [50, 10] },
  ],
  runs: [{ id: 'RA-1', sys: 'RA', pts: [[30, 20], [30, 12]], sizes: [[12, 12]], start: { k: 'cap' }, end: { k: 'open' } }],
}, { standards: STD });

test('a return grille open to the plenum is no problem, is saved so, and is drawn in the ceiling with a short neck', () => {
  const j = J();
  assert.equal(term(j, 'R-1').plenum, true);
  const c = checks(j);
  assert.ok(!c.some((p) => p.key === 'grille:R-1'), 'not "R-1 is not connected"');
  assert.ok(c.some((p) => p.key === 'grille:R-2'), 'R-2 (ducted, no duct yet) still is');
  assert.equal(term(normalizeJob(jobToDesign(j), { standards: STD }), 'R-1').plenum, true, 'saved and read back');
  const part = buildModel(solved(j), { standards: STD }).parts.find((p) => p.tag === 'R-1');
  assert.equal(part.plenum, true);
  assert.equal(part.neckTop, 9 * 12 + 3, 'a 3" neck over the ceiling, nothing above it');
});

test('PROPERTIES Mounting sets it (setDeviceWall "plenum"); a supply grille refuses; a duct dropped to the grille takes the mark off', () => {
  const j = J();
  assert.ok(setDeviceWall(j, 'R-2', 'plenum').ok);
  assert.equal(term(j, 'R-2').plenum, true);
  assert.ok(!checks(j).some((p) => p.key === 'grille:R-2'));
  assert.equal(setDeviceWall(j, 'S-1', 'plenum').ok, false, 'a supply grille\'s air comes by duct');
  assert.ok(setDeviceWall(j, 'R-2', '').ok);
  assert.equal(term(j, 'R-2').plenum, undefined, 'ducted again');
  assert.ok(setDeviceWall(j, 'R-2', 'plenum').ok);
  const res = connect(j, { run: 'RA-1', which: 'end' }, { terminal: 'R-2' });
  assert.ok(res.ok, res.why);
  assert.equal(term(j, 'R-2').plenum, undefined, 'its drop now: no longer open to the plenum');
  // in a wall, then open to the plenum: one or the other
  assert.ok(setDeviceWall(j, 'R-1', 'wall').ok);
  assert.deepEqual([term(j, 'R-1').wall, term(j, 'R-1').plenum], [true, undefined]);
});
