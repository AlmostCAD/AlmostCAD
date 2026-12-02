// Frame models from the design's member lines (src/sim/model.js): joints where lines meet, cuts where an end lands
// part way along another, crossings left apart, and a trapeze hanger solved end to end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFrameModel, nearestJoint, onLine } from '../src/sim/model.js';
import { solveFrame, memberStations } from '../src/sim/frame.js';

const SEC = { A: 9.13, Iy: 110, Iz: 37.1, J: 0.536 };
const MAT = { E: 29e6, G: 11.2e6 };
const line = (id, a, b, more = {}) => ({ id, a, b, up: [0, 0, 1], sec: SEC, mat: MAT, ...more });

test('ends that meet share a joint; an end part way along another line cuts it there', () => {
  const m = buildFrameModel([
    line('beam', [0, 0, 100], [200, 0, 100]),
    line('post1', [0, 0, 0], [0, 0, 100]),
    line('post2', [200, 0, 0], [200, 0, 100.0004]), // within the tolerance
    line('hanger', [80, 0, 100], [80, 0, 40]),       // hangs from the beam part way along it
  ]);
  assert.equal(m.nodes.length, 6);
  assert.deepEqual(m.pieces.get('beam'), ['beam.1', 'beam.2']);
  const mid = nearestJoint(m, [80, 0, 100]);
  assert.ok(mid.d < 1e-9);
  assert.ok(m.joints.get(mid.id).lines.has('beam') && m.joints.get(mid.id).lines.has('hanger'));
  assert.deepEqual(onLine(m, 'beam', 0.25), { member: 'beam.1', at: 0.625 });
  assert.deepEqual(onLine(m, 'beam', 0.7), { member: 'beam.2', at: 0.5 });
});

test('lines that only cross stay apart', () => {
  const m = buildFrameModel([line('x', [0, 0, 0], [100, 0, 0]), line('y', [50, -50, 10], [50, 50, 10])]);
  assert.equal(m.nodes.length, 4);
  assert.equal(m.pieces.get('x').length, 1);
});

test('a trapeze: two rods pinned at both ends carry a strut with a duct on it', () => {
  // rods 3/8" (A about 0.078 in² at the root, made up for the test), strut 24" between rods, 300 lb duct load
  const rod = { A: 0.078, Iy: 0.0005, Iz: 0.0005, J: 0.001 };
  const strut = { A: 0.555, Iy: 0.185, Iz: 0.236, J: 0.002 };
  const pin = { a: ['my', 'mz'], b: ['my', 'mz'] };
  const m = buildFrameModel([
    { id: 'rodL', a: [0, 0, 36], b: [0, 0, 0], up: [1, 0, 0], sec: rod, mat: MAT, releases: pin },
    { id: 'rodR', a: [24, 0, 36], b: [24, 0, 0], up: [1, 0, 0], sec: rod, mat: MAT, releases: pin },
    { id: 'strut', a: [0, 0, 0], b: [24, 0, 0], up: [0, 0, 1], sec: strut, mat: MAT },
  ]);
  const top = (x) => nearestJoint(m, [x, 0, 36]).id;
  const hold = (more) => [{ node: top(0), fix: ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'] }, { node: top(24), fix: ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'] }, ...more];
  const loads = [{ member: 'strut', w: [0, 0, -300 / 24] }];
  // pinned rods swing: the solver says so, and names the way it moves
  const loose = solveFrame({ ...m, supports: hold([]), loads });
  assert.equal(loose.ok, false);
  assert.match(loose.error, /can move at joint n\d \(sliding along [XY]\)/);
  // braced sideways (and against rolling) at one end of the strut, as a sway brace does
  const r = solveFrame({ ...m, supports: hold([{ node: nearestJoint(m, [0, 0, 0]).id, fix: ['ux', 'uy', 'rx'] }]), loads });
  assert.ok(r.ok, r.error);
  for (const id of ['rodL', 'rodR']) {
    const st = memberStations(r, id, 4);
    assert.ok(Math.abs(st[2].N - 150) < 1e-6, `${id} carries half in tension (${st[2].N})`);
  }
  const mid = memberStations(r, 'strut', 20).find((s) => Math.abs(s.x - 12) < 1e-9);
  assert.ok(Math.abs(mid.My - (-300 * 24) / 8) < 1e-6, `the strut sags like a simple beam (${mid.My})`);
});
