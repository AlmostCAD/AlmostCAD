// Round 8 (a boiler's flue and combustion air: the engine takes it off, tagged as the system that it is (boiler), and it can be removed / excluded as needed): a size label naming a flue or the
// combustion air tags its line with that service (exhaust / outside air), the line's System; TAKEOFF shows such a line
// in a folder of its own and can leave lines out of the takeoff - kept and shown faded, not in the takeoff list, not sent
// to AlmostCAM, nothing only on them a problem. Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, sysKeyOf, runSystemLabel } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { setLeftOut } from '../src/takeoff/edit.js';
import { setScope } from '../src/takeoff/scopes.js';
import { materialList, takeoffCsv } from '../src/takeoff/engine.js';
import { runChecks } from '../src/takeoff/checks.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';
import { sizeLabel } from '../src/jdtakeoff/engine/ducts.js';
import { madeOfRun } from '../src/jdtakeoff/engine/exports.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
// a 20x12 supply main; a boiler's 4" flue and 4" combustion air, open at both ends (the boiler and the wall)
const J = () => normalizeJob({
  job: 'Boiler room', z: { ceil: 10, joist: 15 },
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'EA-2', sys: 'EA', pts: [[0, 10], [12, 10]], sizes: [[4]], scope: { system: 'Boiler flue' }, start: { k: 'open' }, end: { k: 'open' } },
    { id: 'OA-3', sys: 'OA', pts: [[0, 12], [12, 12]], sizes: [[4]], scope: { system: 'Boiler combustion air' }, start: { k: 'open' }, end: { k: 'open' } },
  ],
}, { standards: STD });
const solved = (j) => solveHeights(j, { standards: STD }).job;

test('AlmostTakeoff: "4"Ø FLUE" and "4"Ø CAI" are a boiler\'s flue (exhaust) and combustion air (outside air), the line tagged so', () => {
  assert.deepEqual(sizeLabel('4"Ø FLUE'), { shape: 'round', w: 4, d: 4, sys: 'EA', service: 'Boiler flue' });
  assert.deepEqual(sizeLabel('6"Ø CAI'), { shape: 'round', w: 6, d: 6, sys: 'OA', service: 'Boiler combustion air' });
  assert.equal(sizeLabel('8"Ø EA').service, undefined, 'an exhaust duct is no flue');
  const st = [{ label: '4"Ø FLUE', service: 'Boiler flue' }, {}];
  const r = { raw: { stretches: [0, 1], parts: [[0], [1]] }, sizes: [{ shape: 'round', w: 4, d: 4 }, { shape: 'round', w: 4, d: 4 }] };
  assert.equal(madeOfRun(st, r).service, 'Boiler flue');
});

test('the line\'s System is the service, its air system kept for its colour and checks; it has a folder of its own', () => {
  const j = J();
  assert.equal(runSystemLabel(run(j, 'EA-2')), 'Boiler flue');
  assert.equal(sysKeyOf(run(j, 'EA-2')), 'EA|Boiler flue');
  assert.equal(sysKeyOf(run(j, 'SA-1')), 'SA');
  // typed in PROPERTIES' System box on a supply line: it goes out as exhaust, its words kept
  assert.ok(setScope(j, [{ run: 'SA-1', kind: 'line' }], 'system', 'Boiler flue').ok);
  assert.equal(run(j, 'SA-1').sys, 'EA');
  assert.equal(run(j, 'SA-1').scope.system, 'Boiler flue');
});

test('left out of the takeoff: not listed, not sent, no problems of its own - one note; put back, it is all there again', () => {
  const j = solved(J());
  const before = runChecks(j, buildModel(j, { standards: STD }), { standards: STD });
  assert.ok(before.some((p) => p.sev !== 'info' && p.items?.includes('run:EA-2')), 'open at both ends: problems while in the takeoff');
  assert.ok(setLeftOut(j, ['EA-2', 'OA-3'], true).ok);
  const m = buildModel(j, { standards: STD });
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(!probs.some((p) => p.items?.length && p.items.every((k) => k === 'run:EA-2' || k === 'run:OA-3') && p.key !== 'left-out'), 'nothing only on them');
  const note = probs.find((p) => p.key === 'left-out');
  assert.equal(note.sev, 'info');
  assert.match(note.text, /2 lines left out of the takeoff/);
  assert.ok(m.pieces.some((p) => p.run === 'EA-2'), 'still built (shown faded)');
  assert.ok(!materialList(j, m, { standards: STD }).some((r) => r.size === '4Ø'), 'the takeoff list has no 4" duct');
  const csv = takeoffCsv(j, m, j.runs.map((r) => `run:${r.id}`), probs, { standards: STD });
  assert.match(csv, /Left out of the takeoff: EA-2 \(Boiler flue\), OA-3 \(Boiler combustion air\)/);
  assert.ok(csv.split('\n').some((l) => l.startsWith('SA-1,')), 'the supply main is a row');
  assert.ok(!csv.split('\n').some((l) => l.startsWith('EA-2,') || l.startsWith('OA-3,')), 'the left-out lines are no rows');
  const cam = jductcamFromJob(j, { standards: STD });
  assert.ok(!cam.items.some((i) => i.piece === 'EA-2' || i.piece === 'OA-3'), 'not sent to AlmostCAM');
  assert.ok(cam.items.some((i) => i.piece === 'SA-1'));
  // written out and read back
  const d = jobToDesign(j);
  assert.equal(d.runs.find((r) => r.id === 'EA-2').left_out, true);
  assert.equal(run(normalizeJob(d, { standards: STD }), 'EA-2').leftOut, true);
  // put back
  assert.ok(setLeftOut(j, ['EA-2', 'OA-3'], false).ok);
  assert.ok(jductcamFromJob(j, { standards: STD }).items.some((i) => i.piece === 'EA-2'));
});
