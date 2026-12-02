// A duct line in the air at both ends is one problem that says so, not two alike (round 7: the problems list showed
// "OA-1 16×6: open end" twice, word for word). Made-up job.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const checks = (j) => { const s = solveHeights(j, { standards: STD }).job; return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };

test('a line open at both ends: one problem, "open at both ends"; open at one end: "open end" as before', () => {
  const j = normalizeJob({
    job: 'Open ends', z: { ceil: 10, joist: 14, exposed: false },
    runs: [
      { id: 'OA-9', sys: 'OA', pts: [[0, 5], [0, 6]], sizes: [[16, 6]], start: { k: 'open' }, end: { k: 'open' } },
      { id: 'EA-7', sys: 'EA', pts: [[10, 5], [14, 5]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'open' } },
    ],
  }, { standards: STD });
  const ps = checks(j);
  const both = ps.filter((p) => /^OA-9 /.test(p.text) && p.sev === 'error' && p.kind === 'connection');
  assert.equal(both.length, 1, JSON.stringify(ps.map((p) => p.text)));
  assert.equal(both[0].text, 'OA-9 16×6: open at both ends');
  assert.equal(both[0].key, 'open:OA-9');
  assert.match(both[0].sub, /Both its ends are in the air/);
  const one = ps.filter((p) => /^EA-7 .*open/.test(p.text));
  assert.deepEqual(one.map((p) => [p.key, p.text]), [['open:EA-7:end', 'EA-7 12×10: open end']]);
});
