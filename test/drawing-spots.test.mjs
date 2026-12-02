// A duct plan's spot elevations (src/drawings/spots.js, 0.78.0, update D2): the heights of the duct where it is picked,
// from the finished floor, in the sheet's words; they follow the duct; laid out with a leader, a shoulder and one or two
// lines; in the DXF. Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces } from '../src/drawings/shoppieces.js';
import { SPOT_SHOWS, spotPiece, spotValues, spotLines, resolveSpots } from '../src/drawings/spots.js';
import { resolvePlanDims } from '../src/drawings/plandims.js';
import { layoutDim } from '../src/drawings/render.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
// a 24x14 main at 10'-6" (its center), then 18x10 flat on top
const MAIN = (zs = [10.5, 128 / 12]) => ({ id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [40, 0]], sizes: [[24, 14], [18, 10]], zs, start: { k: 'cap' }, end: { k: 'cap' } });
const piecesOf = (job) => shopPieces(buildModel(job, { standards: STD }), job, { standards: STD });
const anchor = (x, seg = 0) => ({ p: [x, 0], duct: { run: 'M', seg, side: 0, t: x / 240 - seg } });

test('the duct\'s heights where the spot is: top, bottom and its center line, from the floor', () => {
  const P = piecesOf(jobOf({ runs: [MAIN()] }));
  const el = spotValues(anchor(60), P);
  assert.deepEqual(el, { top: 133, bottom: 119, mid: 126 }, '24x14 at 10\'-6": its top 11\'-1", its bottom 9\'-11"');
  const q = spotPiece(anchor(60), P);
  assert.equal(q.run, 'M');
  assert.equal(q.kind, 'straight');
  // on the 18x10 flat on top: its top stays where the 24x14's was
  const el2 = spotValues(anchor(360, 1), P);
  assert.equal(el2.top, 128 + 5);
  assert.equal(el2.bottom, 128 - 5);
  // nothing of the run there, or no run: null
  assert.equal(spotValues({ p: [60, 200], duct: { run: 'M', seg: 0, side: 0, t: 0.25 } }, P), null);
  assert.equal(spotValues({ p: [60, 0], duct: { run: 'X', seg: 0, side: 0, t: 0.25 } }, P), null);
});

test('a spot in the sheet\'s words: CL= / T= / B=, Top & Bottom on two lines, a prefix and suffix of its own', () => {
  const el = { top: 133, bottom: 119, mid: 126 };
  assert.deepEqual(SPOT_SHOWS.map((s) => s.label), ['Actual (Selected) Elevation', 'Top Elevation', 'Bottom Elevation', 'Top & Bottom Elevation']);
  assert.deepEqual(spotLines({ show: 'actual' }, el), ['CL=10\'-6"']);
  assert.deepEqual(spotLines({ show: 'top' }, el), ['T=11\'-1"']);
  assert.deepEqual(spotLines({ show: 'bottom' }, el), ['B=9\'-11"']);
  assert.deepEqual(spotLines({ show: 'both' }, el), ['T=11\'-1"', 'B=9\'-11"']);
  assert.deepEqual(spotLines({ show: 'both', up: { pre: 'TOD ' }, lo: { pre: 'BOD ', suf: 'AFF' } }, el), ['TOD 11\'-1"', 'BOD 9\'-11" AFF']);
  assert.deepEqual(spotLines({ show: 'bottom', up: { pre: '' } }, el), ['9\'-11"'], 'an empty prefix is none');
  assert.deepEqual(spotLines({ show: 'top' }, null), ['T=?'], 'no heights known');
  assert.deepEqual(spotLines({}, { top: 120.25, bottom: 110, mid: 115.1 }), ['CL=9\'-7"'], 'to the half inch');
});

test('a spot follows the duct: moved, raised, resized; with the duct gone it keeps what it said', () => {
  const job = jobOf({ runs: [MAIN()] });
  const dm = { id: 's1', kind: 'spot', view: 'v', show: 'both', a: anchor(60), off: [1, 1] };
  let spots = resolveSpots([dm], piecesOf(job));
  assert.deepEqual(spotLines(dm, spots.get('s1')), ['T=11\'-1"', 'B=9\'-11"']);
  // raised a foot
  const up = jobOf({ runs: [MAIN([11.5, 140 / 12])] });
  assert.equal(resolvePlanDims([dm], up).size, 0);
  spots = resolveSpots([dm], piecesOf(up));
  assert.deepEqual(spotLines(dm, spots.get('s1')), ['T=12\'-1"', 'B=10\'-11"']);
  // the duct moved 3' north: the point goes with it
  const moved = jobOf({ runs: [{ ...MAIN([11.5, 140 / 12]), pts: [[0, 3], [20, 3], [40, 3]] }] });
  resolvePlanDims([dm], moved);
  assert.deepEqual(dm.a.p, [60, 36]);
  assert.deepEqual(resolveSpots([dm], piecesOf(moved)).get('s1'), { top: 145, bottom: 131, mid: 138 });
  // gone: lost, and it says what it said last
  const lost = resolvePlanDims([dm], jobOf({ runs: [{ ...MAIN(), id: 'N' }] }));
  assert.deepEqual([...lost], ['s1']);
  assert.deepEqual(spotLines(dm, resolveSpots([dm], []).get('s1')), ['T=12\'-1"', 'B=10\'-11"']);
});

test('laid out: an arrowhead on the duct, a leader, a shoulder along the words; two lines astride it; no leader: a cross', () => {
  const p = [2, 5], at = [3, 4];
  const L = layoutDim({ kind: 'spot', p, at, lines: ['CL=10\'-6"'], leader: true, shoulder: true, orient: 'h' });
  assert.deepEqual(L.leader, [2, 5, 3, 4]);
  assert.equal(L.arrows.length, 1);
  assert.deepEqual(L.arrows[0].tip, p, 'the arrowhead on the duct');
  assert.equal(L.shoulder[1], 4);
  assert.equal(L.shoulder[3], 4, 'the shoulder level');
  assert.ok(L.shoulder[2] > L.shoulder[0] + 0.3, 'along the words, away from the duct');
  assert.ok(L.text.y < 4, 'the words above the shoulder');
  assert.equal(L.text.anchor, 'start');
  assert.equal(L.text2, null);
  const two = layoutDim({ kind: 'spot', p, at: [1, 4], lines: ['T=11\'-1"', 'B=9\'-11"'], leader: true, shoulder: true, orient: 'h' });
  assert.ok(two.text.y < 4 && two.text2.y > 4, 'top above the shoulder, bottom under it');
  assert.equal(two.text.anchor, 'end', 'the words run away from the duct (left here)');
  assert.ok(two.shoulder[2] < two.shoulder[0]);
  assert.equal(two.segments.filter((s) => s.role === 'shoulder').length, 1, 'the DXF gets the shoulder');
  assert.ok(two.hits.length >= 3, 'its lines and both lines of words can be picked');
  const bare = layoutDim({ kind: 'spot', p, at: [2.1, 4.9], lines: ['B=9\'-11"'], leader: false, orient: 'h' });
  assert.equal(bare.leader, null);
  assert.equal(bare.arrows.length, 0);
  assert.equal(bare.stubs.length, 2, 'a small cross on the duct');
  const v = layoutDim({ kind: 'spot', p: [2, 6], at: [2, 4], lines: ['T=11\'-1"'], leader: true, shoulder: true, orient: 'v' });
  assert.equal(v.text.angle, -90, 'turned to read from below');
  assert.equal(v.shoulder[0], v.shoulder[2], 'the shoulder up the page');
  assert.ok(v.shoulder[3] < v.shoulder[1]);
});

test('in the DXF: its leader and shoulder on DIM, its arrowhead, both lines of words on DIMTEXT', async () => {
  const { sheetToDXF } = await import('../src/drawings/dxf.js');
  const { readDXF } = await import('../src/io/dxf.js');
  const spot = { id: 's1', kind: 'spot', p: [2, 5], at: [3, 4], lines: ['T=11\'-1"', 'B=9\'-11"'], text: 'T=11\'-1" / B=9\'-11"', leader: true, shoulder: true, orient: 'h' };
  const d = readDXF(sheetToDXF({ w: 17, h: 11, views: [], dims: [spot] }, { include: { border: false, title: false } }));
  const on = (layer, type) => d.entities.filter((e) => e.layer === layer && e.type === type);
  assert.deepEqual(on('DIMTEXT', 'text').map((e) => e.text).sort(), ['B=9\'-11"', 'T=11\'-1"']);
  assert.equal(on('DIM', 'line').length, 2, 'the leader and the shoulder');
  assert.ok(d.entities.some((e) => e.layer === 'DIM' && e.type !== 'line'), 'the arrowhead');
});
