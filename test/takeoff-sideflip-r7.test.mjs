// A sidewall grille on its duct's side stays on that side when its duct is turned end for end (round 7: its side is the
// left or right of the way the duct runs, so a duct joined to another, or put into a box's discharge from its far end,
// turned round under it and the grille jumped to the duct's other side). Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { connect } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const model = (j) => buildModel(solveHeights(j, { standards: STD }).job, { standards: STD });
const grilleAt = (j, tag) => model(j).parts.find((p) => p.kind === 'grille' && p.tag === tag)?.at;

// SA-1 runs north along x 0 to y 10 ft; SA-2 comes back south from y 20 ft to just past it; a sidewall supply grille G-1
// stands on SA-2's east side at y 15 ft, and K-2 on SA-1's west side at y 5 ft
const J = () => normalizeJob({
  job: 'Turned round', z: { ceil: 9, joist: 12 },
  air_types: { F: 'TITUS 301FL 14x10, 12x8 neck, supply grille' },
  vavs: [{ tag: 'V-1', cfm: 400, inlet: 8, xy: [6, 8], dir: [0, 1] }],
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [0, 10]], sizes: [[12]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'SA-2', sys: 'SA', pts: [[0, 20], [0, 10.5]], sizes: [[12]], start: { k: 'open' }, end: { k: 'open' } },
  ],
  terminals: [
    { tag: 'G-1', type: 'F', sys: 'SA', xy: [0.9, 15], cfm: 200 },
    { tag: 'K-2', type: 'F', sys: 'SA', xy: [-0.9, 5], cfm: 200 },
  ],
  // (side 1: the left of the way the duct runs - SA-2 runs south, so its left is east; SA-1 runs north, its right west)
  collars: [
    { grille: 'G-1', run: 'SA-2', xy: [0, 15], mount: 'side', side: 1 },
    { grille: 'K-2', run: 'SA-1', xy: [0, 5], mount: 'side', side: 1 },
  ],
}, { standards: STD });

test('a sidewall grille stays on its side when its duct is joined to another and turned round', () => {
  const j = J();
  assert.ok(grilleAt(j, 'G-1')[0] > 0, 'G-1 east of SA-2 before');
  assert.ok(grilleAt(j, 'K-2')[0] < 0, 'K-2 west of SA-1 before');
  const res = connect(j, { run: 'SA-1', which: 'end' }, { run: 'SA-2', which: 'end' });
  assert.ok(res.ok, res.why);
  assert.equal(j.runs.length, 1, 'one line');
  assert.ok(grilleAt(j, 'G-1')[0] > 0, `G-1 still east of its duct (${grilleAt(j, 'G-1')})`);
  assert.ok(grilleAt(j, 'K-2')[0] < 0, `K-2 still west (${grilleAt(j, 'K-2')})`);
  // saved and opened again, the same
  const k = normalizeJob(jobToDesign(j), { standards: STD });
  assert.ok(grilleAt(k, 'G-1')[0] > 0 && grilleAt(k, 'K-2')[0] < 0);
});

test('a sidewall grille stays on its side when its duct goes into a box\'s discharge from its far end', () => {
  const j = J();
  // (V-1 faces north 6 ft east of the lines, its discharge on its north end, just south of SA-2's end: SA-2 put into it
  // by that end turns round - out of the box at its start, running north)
  const res = connect(j, { run: 'SA-2', which: 'end' }, { vav: 'V-1', side: 'out' });
  assert.ok(res.ok, res.why);
  const r = j.runs.find((x) => x.id === 'SA-2');
  assert.equal(r.start.k, 'vav_out', 'out of the box at its start now');
  assert.ok(r.pts[r.pts.length - 1][1] > r.pts[0][1], 'running north now');
  assert.ok(grilleAt(j, 'G-1')[0] > 0, `G-1 still east of SA-2 (${grilleAt(j, 'G-1')})`);
});
