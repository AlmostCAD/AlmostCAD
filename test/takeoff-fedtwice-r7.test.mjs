// A diffuser reached both ways - a duct's end drops to it and a runout from another duct feeds it too (round 7: a
// reading that took both would not open in AlmostCAD at all: "link: ... is already connected"): it opens, the runout
// kept as it was, and CHECK says it is fed twice. Made-up job.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { openNet } from '../src/takeoff/netCheck.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));

test('a diffuser dropped to and fed by a runout too opens, and CHECK says it is fed twice', () => {
  const j = normalizeJob({
    job: 'Reached twice', z: { ceil: 9, joist: 12 },
    air_types: { A: 'TITUS TMS 24x24, 8" neck' },
    runs: [
      { id: 'SA-1', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'SA-2', sys: 'SA', pts: [[10, 10], [10, 4]], sizes: [[8]], start: { k: 'cap' }, end: { k: 'drop', grille: 'A-1' } },
    ],
    terminals: [{ tag: 'A-1', type: 'A', xy: [10, 4], cfm: 150, feed: { run: 'SA-1', tap: [10, 0], path: [] } }],
  }, { standards: STD });
  assert.doesNotThrow(() => openNet(j), 'it opens');
  assert.equal(j.terminals[0].feed?.run, 'SA-1', 'the runout kept as it was');
  const s = solveHeights(j, { standards: STD }).job;
  const probs = runChecks(s, buildModel(s, { standards: STD }), { standards: STD });
  const p = probs.find((x) => x.key === 'fed2:A-1');
  assert.ok(p, 'fed twice, said');
  assert.match(p.sub, /SA-2 drops to it and a runout from SA-1 feeds it too/);
});
