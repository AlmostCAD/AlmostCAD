// A drop with no air device on it where there is no ceiling (round 7: a roof plan's exhaust on its supports, its end
// turning down through the roof - the drop went to "just over the ceiling", 9 ft up, over the duct, so only its turn
// down was built and nothing could be picked to give it a bottom): it goes down to the floor. Made-up job.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { refOf } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const J = (z) => normalizeJob({
  job: 'On the roof', z,
  runs: [{ id: 'EA-1', sys: 'EA', pts: [[10, 5], [40, 5]], sizes: [[16]], start: { k: 'drop' }, end: { k: 'cap' } }],
}, { standards: STD });
const dropOf = (j) => buildModel(solveHeights(j, { standards: STD }).job, { standards: STD }).pieces.find((p) => p.run === 'EA-1' && p.drop);

test('no ceiling: a drop with nothing on it goes down to the floor; under a ceiling, to just over it', () => {
  const roof = J({ ceil: 9, joist: 3, exposed: true });
  const d = dropOf(roof);
  assert.ok(d, 'its drop is built');
  assert.ok(Math.abs(Math.min(d.a[2], d.b[2])) < 0.01, `down to the floor (${d.a[2]}, ${d.b[2]})`);
  assert.deepEqual(refOf(d, 'run:EA-1'), { run: 'EA-1', kind: 'drop', which: 'start' }, 'picked, it is the drop');
  // (under a ceiling: down to just over it, as ever - its turn down takes it all the way there here)
  const room = dropOf(J({ ceil: 9, joist: 12 }));
  assert.ok(!room || Math.min(room.a[2], room.b[2]) >= 110.9, 'no lower than just over the ceiling');
});
