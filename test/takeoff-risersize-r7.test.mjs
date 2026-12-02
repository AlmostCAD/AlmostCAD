// A riser of its own size off its duct (round 7: an exhaust header turning up its shaft a size smaller - an end
// riser was its duct's size, and splitting the header near its end left no straight to size). Made-up job.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { setRiserSize } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const list = (j) => { const s = solved(j); return materialList(s, buildModel(s, { standards: STD })); };
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });

// EH-1 30x14 header from its capped end south 4 ft, rising at its south end
const J = () => normalizeJob({
  job: 'Riser size', z: { ceil: 9, joist: 12 }, levels: { L1: 0, L2: 14 },
  runs: [{ id: 'EH-1', sys: 'EA', pts: [[10, 14], [10, 10]], sizes: [[30, 14]], start: { k: 'cap' }, end: { k: 'riser', note: 'up' } }],
}, { standards: STD });

test('a riser of its own size: the turn up in the duct\'s size, a transition up into the riser\'s, the riser that size', () => {
  const j = J();
  assert.ok(setRiserSize(j, { run: 'EH-1', which: 'end' }, { shape: 'rect', w: 30, d: 12 }).ok);
  assert.deepEqual(run(j, 'EH-1').end.riserSize, { shape: 'rect', w: 30, d: 12 });
  const m = model(j);
  const tr = m.pieces.find((p) => p.run === 'EH-1' && p.kind === 'transition' && p.riser);
  assert.ok(tr, 'a transition up the riser');
  assert.deepEqual([tr.sizeA.d, tr.sizeB.d], [14, 12]);
  assert.ok(tr.b[2] > tr.a[2] && Math.abs(tr.a[0] - tr.b[0]) < 0.01, 'vertical, rising');
  const up = m.pieces.find((p) => p.run === 'EH-1' && p.kind === 'straight' && p.riser);
  assert.deepEqual([up.size.w, up.size.d], [30, 12]);
  assert.ok(Math.abs(up.a[2] - tr.b[2]) < 0.01, 'the riser on from the transition');
  assert.ok(list(j).some((r) => r.item === 'Transition' && /30×14/.test(r.size) && /30×12/.test(r.size)), 'the list counts the transition');
  // saved and opened again; back to the duct's size
  assert.deepEqual(run(again(j), 'EH-1').end.riserSize, { shape: 'rect', w: 30, d: 12 });
  assert.ok(setRiserSize(j, { run: 'EH-1', which: 'end' }, null).ok);
  assert.equal(run(j, 'EH-1').end.riserSize, undefined);
  assert.ok(!model(j).pieces.some((p) => p.run === 'EH-1' && p.kind === 'transition'));
  assert.match(setRiserSize(j, { run: 'EH-1', which: 'start' }, { shape: 'rect', w: 30, d: 12 }).why, /no riser/);
});
