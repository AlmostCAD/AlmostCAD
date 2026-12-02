// deletePieces deletes each run's pieces from its far end back, whatever order they were picked in (0.112 code review:
// the sort's comparator answered 0 across runs, not a total order, so picks from two runs mixed together could cut the
// wrong stretch).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { deletePieces, pieceOrder } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
// two long mains of four straights each, side by side
const job = () => solveHeights(normalizeJob({
  job: 'Order', z: { ceil: 8, joist: 11.667 },
  runs: [
    { id: 'P', sys: 'SA', pts: [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'Q', sys: 'SA', pts: [[0, 20], [10, 20], [20, 20], [30, 20], [40, 20]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
}, { standards: STD }), { standards: STD }).job;
const shape = (j) => j.runs.map((r) => ({ id: r.id, pts: r.pts.map((p) => p.map((v) => Math.round(v))), start: r.start.k, end: r.end.k })).sort((a, b) => (a.id < b.id ? -1 : 1));
const S = (run, seg) => ({ run, kind: 'straight', seg });

test('picks from two runs mixed together delete the same as picked run by run', () => {
  const picks = [S('P', 0), S('Q', 3), S('P', 2), S('Q', 1), S('P', 3), S('Q', 0)];
  const want = job();
  assert.ok(deletePieces(want, [S('P', 3), S('P', 2), S('P', 0), S('Q', 3), S('Q', 1), S('Q', 0)]).ok);
  for (let k = 0; k < picks.length; k++) {
    const order = picks.slice(k).concat(picks.slice(0, k)); // every rotation of the mixed order
    const j = job();
    assert.ok(deletePieces(j, order).ok);
    assert.deepEqual(shape(j), shape(want), `order ${order.map((p) => p.run + p.seg).join(' ')}`);
  }
  // what is left: P's straight 10-20 ft and Q's 20-30 ft, nothing else
  const lens = shape(want).map((r) => r.pts);
  assert.equal(lens.length, 2, JSON.stringify(shape(want)));
});

test('pieceOrder: a total order - by run (as first picked), then far end first, then as picked', () => {
  const picks = [S('P', 0), S('Q', 3), S('P', 2), { run: 'Q', kind: 'cap', which: 'end' }, S('Q', 1), { run: 'P', kind: 'elbow', vtx: 2 }];
  const sorted = pieceOrder(picks);
  assert.deepEqual(sorted.map((p) => `${p.run}${p.seg ?? p.vtx ?? p.which}`), ['P2', 'P2', 'P0', 'Qend', 'Q3', 'Q1']);
  assert.deepEqual(sorted[0], picks[2], 'equal places keep their picked order (the straight past vertex 2 before the elbow at it)');
});
