// Round 8 (heights: offsets that land on a branch's tap, and runouts that tap flush with a plenum's top when the
// side would fit): the height solver keeps a line's offsets off the branches tapped on it (and air devices' collars,
// tees up or down) when there is room before or after them, and a branch that has to come down for a crossing lands that
// low on its main's side when it fits there - no offset right after its tap. Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const solve = (spec) => solveHeights(normalizeJob(spec, { standards: STD }), { standards: STD, all: true }).job;
const offsetsOf = (j, id) => buildModel(j, { standards: STD }).pieces.filter((p) => p.run === id && p.kind === 'transition' && p.offset);
const spans = (j, id, x) => offsetsOf(j, id).some((p) => Math.min(p.a[0], p.b[0]) - 5 < x * 12 && Math.max(p.a[0], p.b[0]) + 5 > x * 12);

test('an offset keeps off a branch tapped where it would have gone, when there is room before it', () => {
  // a 30x14 main north at x 20 ft; a 12x10 duct east across it at y 10 ft (it drops under the main); a 10x8 branch
  // tapped on the 12x10 at x 17.8 ft - where its offset down sat
  const spec = (tapX) => ({
    job: 'Keep off', z: { ceil: 9, joist: 13 },
    runs: [
      { id: 'M', sys: 'SA', pts: [[20, 0], [20, 40]], sizes: [[30, 14]], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'L', sys: 'SA', pts: [[0, 10], [40, 10]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
      ...(tapX != null ? [{ id: 'B', sys: 'SA', pts: [[tapX, 10], [tapX, 22]], sizes: [[10, 8]], start: { k: 'tap', on: 'L' }, end: { k: 'cap' } }] : []),
    ],
  });
  const free = solve(spec(null));
  const off = offsetsOf(free, 'L').find((p) => p.a[0] < 240);
  assert.ok(off, 'the 12x10 drops under the main');
  const x = (off.a[0] + off.b[0]) / 2 / 12;
  const j = solve(spec(x));
  assert.ok(offsetsOf(j, 'L').length >= 1, 'it still drops');
  assert.ok(!spans(j, 'L', x), `no offset over the branch's tap at ${x.toFixed(2)} ft`);
  const z = run(j, 'L').segs.map((s) => s.z);
  assert.ok(Math.min(...z) < Math.max(...z), 'down under the main and back up');
});

test('a branch that has to come down for a crossing lands low on its main\'s side when it fits: no offset after its tap', () => {
  // a 26x16 plenum east; a 6 round runout tapped on its side going north; an 18x8 return across it 2 1/2 ft off the plenum
  const j = solve({
    job: 'Land low', z: { ceil: 9, joist: 13 },
    runs: [
      { id: 'P', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[26, 16]], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'R', sys: 'SA', pts: [[10, 13 / 12], [10, 8]], sizes: [[6]], start: { k: 'tap', on: 'P' }, end: { k: 'cap' } },
      { id: 'X', sys: 'RA', pts: [[0, 3.5], [30, 3.5]], sizes: [[18, 8]], start: { k: 'cap' }, end: { k: 'cap' } },
    ],
  });
  const p = run(j, 'P').segs[0], r = run(j, 'R').segs, x = run(j, 'X').segs[0];
  assert.ok(r[0].z + 3 <= x.z - 4 - 1 + 0.01, 'under the return from its tap');
  assert.ok(r[0].z - 3 >= p.z - 8 - 0.01 && r[0].z + 3 <= p.z + 8 + 0.01, 'its tap on the plenum\'s side');
  assert.ok(r[0].z < p.z + 8 - 3 - 0.5, 'not flush with the plenum\'s top');
  // no offset between its tap and the return: what offset there is comes after it (back up)
  assert.ok(offsetsOf(j, 'R').every((o) => Math.min(o.a[1], o.b[1]) >= (3.5 * 12 + 9) - 0.5), JSON.stringify(offsetsOf(j, 'R').map((o) => [o.a[1], o.b[1]])));
});
