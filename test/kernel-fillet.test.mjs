// Fillet and chamfer: Radius Type (Constant, Chord Length, Variable with a start, an end and points
// along the edge) and a failed fillet or chamfer naming the edges that broke it. Runs the geometry engine in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES, R } from '../src/kernel/occ.js';
import { formatLength } from '../src/core/units.js';
import { sizeWords, sizeOf, faultWords, variableLaw, findFaulty, FAULT_TRIES, radiusAt, nextPosition, pointAlong, positionOn } from '../src/kernel/radiuslaw.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const circle = (r, c = [0, 0]) => ({ outer: [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }], holes: [] });
const ext = (id, region, d1) => ({ id, type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, op: 'new' });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const K = 1 - Math.PI / 4; // a quarter-round's corner: r^2 (1 - pi/4)

async function model(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
const volume = async (index, bodyId) => (await handlers.massProps({ index, bodyId })).volume;
function counts(index) {
  const b = handlers.display({ index, quality: 0.5 }).result.bodies[0];
  return { faces: b.mesh.faceRanges.length / 2, edges: b.mesh.edgeRanges.length / 2, id: b.id };
}
/** Edges (index + signature) of a body after feature `index` that pass a test on their signature. */
function edgesWhere(index, bodyId, pred) {
  const out = [];
  for (let i = 0; i < counts(index).edges; i++) { const { sig } = handlers.sig({ index, bodyId, kind: 'edge', i }); if (pred(sig)) out.push({ i, sig, ref: { kind: 'edge', body: bodyId, sig } }); }
  return out;
}
/** The area of the flat face whose plane is x = x0 (an end face of a box filleted along X). */
function endFaceArea(index, bodyId, x0) {
  for (let i = 0; i < counts(index).faces; i++) {
    const { sig } = handlers.sig({ index, bodyId, kind: 'face', i });
    if (sig.t === 'PLANE' && Math.abs(Math.abs(sig.n[0]) - 1) < 1e-9 && Math.abs(sig.c[0] - x0) < 1e-6) return sig.a;
  }
  return null;
}
const isLineAlong = (sig, axis) => sig.t === 'LINE' && [0, 1, 2].every((k) => (k === axis ? Math.abs(sig.e[k] - sig.s[k]) > 1e-9 : Math.abs(sig.e[k] - sig.s[k]) < 1e-9));

// ------------------------------------------------------------------ words, the law, the search (pure)
test('sizes and failure words read the way the shop writes them', () => {
  assert.equal(sizeWords(0.5), '1/2"');
  assert.equal(sizeWords(1.25), '1 1/4"');
  assert.equal(sizeWords(0.6), '0.6"');
  assert.equal(sizeWords(3 / 64), '3/64"');
  assert.equal(sizeOf({ op: 'fillet', kind: 'constant', r: 0.5 }), 'a 1/2" fillet');
  assert.equal(sizeOf({ op: 'fillet', kind: 'variable', r: 0.25, r2: 0.5, points: [{ t: 0.5, r: 0.75 }] }), 'a 1/4" to 3/4" fillet');
  assert.equal(sizeOf({ op: 'fillet', kind: 'variable', r: 0.25, r2: 0.25, points: [] }), 'a 1/4" fillet');
  assert.equal(sizeOf({ op: 'fillet', kind: 'chord', c: 0.5 }), 'a 1/2" chord length fillet');
  assert.equal(sizeOf({ op: 'chamfer', d: 0.125 }), 'a 1/8" chamfer');
  const f = { op: 'fillet', kind: 'constant', r: 0.5 };
  assert.equal(faultWords(f, 2, 0), 'These 2 edges can\'t take a 1/2" fillet: the radius is bigger than the faces beside them allow');
  assert.equal(faultWords(f, 1, 0), 'This edge can\'t take a 1/2" fillet: the radius is bigger than the faces beside it allow');
  assert.equal(faultWords(f, 0, 3), 'These 3 edges can\'t take a 1/2" fillet with the others: the fillets run into each other');
  assert.equal(faultWords(f, 2, 1), 'These 2 edges can\'t take a 1/2" fillet: the radius is bigger than the faces beside them allow. 1 more edge can\'t take it with the others: the fillets run into each other');
  assert.equal(faultWords({ op: 'chamfer', d: 0.5 }, 1, 0), 'This edge can\'t take a 1/2" chamfer: the distance is bigger than the faces beside it allow');
  assert.equal(faultWords({ op: 'fillet', kind: 'chord', c: 2 }, 1, 0), 'This edge can\'t take a 2" chord length fillet: the chord length is bigger than the faces beside it allow');
  // the app says the size in the design's own length format (App.faultText passes its formatter)
  const mm = (v) => formatLength(v, { format: 'mm' });
  assert.equal(faultWords(f, 2, 0, mm), 'These 2 edges can\'t take a 12.70 mm fillet: the radius is bigger than the faces beside them allow');
  assert.equal(faultWords({ op: 'fillet', kind: 'variable', r: 0.25, r2: 0.5, points: [{ r: 0.375 }] }, 1, 0, mm), 'This edge can\'t take a 6.35 mm to 12.70 mm fillet: the radius is bigger than the faces beside it allow');
});

test('a variable radius: the points in order between the start and the end, wrong numbers said in words', () => {
  assert.deepEqual(variableLaw({ r: 0.25, r2: 0.5, points: [{ t: 0.7, r: 0.3 }, { t: 0.2, r: 0.4 }] }), [[0, 0.25], [0.2, 0.4], [0.7, 0.3], [1, 0.5]]);
  assert.deepEqual(variableLaw({ r: 0, r2: 0.5 }), [[0, 0], [1, 0.5]]);
  assert.throws(() => variableLaw({ r: -0.1, r2: 0.5 }), /Start Radius can't be less than zero/);
  assert.throws(() => variableLaw({ r: 0.1, r2: -1 }), /End Radius can't be less than zero/);
  assert.throws(() => variableLaw({ r: 0, r2: 0 }), /can't both be zero/);
  assert.throws(() => variableLaw({ r: 0.1, r2: 0.2, points: [{ t: 1, r: 0.3 }] }), /Point 1 Position must be between 0 and 1/);
  assert.throws(() => variableLaw({ r: 0.1, r2: 0.2, points: [{ t: 0.5, r: 0.3 }, { t: 0.4, r: 0 }] }), /Point 2 Radius must be greater than zero/);
  assert.throws(() => variableLaw({ r: 0.1, r2: 0.2, points: [{ t: 0.5, r: 0.3 }, { t: 0.5, r: 0.2 }] }), /Point 1 and Point 2 are at the same position/);
});

test('along the edge: Add Point\'s place and radius, a tag\'s point, a click\'s position', () => {
  assert.equal(nextPosition([]), 0.5);
  assert.equal(nextPosition([0.5]), 0.25);
  assert.equal(nextPosition([0.5, 0.25]), 0.75);
  assert.equal(nextPosition([0.1, 0.2, 0.3]), 0.65);
  const law = [[0, 0.25], [0.5, 0.5], [1, 0.25]];
  near(radiusAt(law, 0.25), 0.375);
  near(radiusAt(law, 0.5), 0.5);
  near(radiusAt(law, 1), 0.25);
  near(radiusAt([[0, 0.25], [1, 0.5]], 0.5), 0.375);
  // an L: 4 along X then 2 along Y (6 long)
  const L = [[0, 0, 0], [4, 0, 0], [4, 2, 0]];
  assert.deepEqual(pointAlong(L, 0), [0, 0, 0]);
  assert.deepEqual(pointAlong(L, 0.5), [3, 0, 0]);
  assert.deepEqual(pointAlong(L, 5 / 6), [4, 1, 0]);
  assert.deepEqual(pointAlong(L, 1), [4, 2, 0]);
  near(positionOn(L, [3, 0.1, 0]), 0.5);
  near(positionOn(L, [4.2, 1, 0]), 5 / 6);
  near(positionOn(L, [-1, 0, 0]), 0);
  near(positionOn(L, [9, 9, 0]), 1);
});

test('the search names the edges that break it and why, the ones OpenCascade named blamed first, within its tries', () => {
  // edges 3 and 9 of 12 fail whatever they go with: each built by itself, then the other 10 together
  const alone = (set) => (ks) => !ks.some((k) => set.has(k));
  let r = findFaulty(12, alone(new Set([3, 9])));
  assert.deepEqual(r.bad, [3, 9]);
  assert.deepEqual([...r.alone.values()], [true, true]);
  assert.equal(r.kept.length, 10);
  assert.equal(r.tries, 13);
  // every edge too big: 12 tries, all 12 named (none left unchecked)
  r = findFaulty(12, () => false);
  assert.equal(r.bad.length, 12);
  assert.equal(r.unknown.length, 0);
  // one bad edge among 40 costs a handful in halves (and one more to see it fails by itself), not 40
  r = findFaulty(40, alone(new Set([27])));
  assert.deepEqual(r.bad, [27]);
  assert.equal(r.alone.get(27), true);
  assert.ok(r.tries <= 9, `${r.tries} tries`);
  // two edges that only fail together: each builds by itself, so they run into each other; the one named is blamed
  const pair = (ks) => !(ks.includes(2) && ks.includes(5));
  r = findFaulty(8, pair);
  assert.deepEqual(r.bad, [5]);
  assert.equal(r.alone.get(5), false);
  assert.deepEqual(findFaulty(8, pair, { hint: [2] }).bad, [2]);
  assert.deepEqual(findFaulty(40, (ks) => !(ks.includes(2) && ks.includes(35)), { hint: [2] }).bad, [2]);
  // in halves with OpenCascade named right: one try (all the others build), the named one is bad without another
  let calls = 0;
  r = findFaulty(6, (ks) => { calls++; return !ks.includes(4); }, { hint: [4], singles: 0, aloneTries: 0 });
  assert.deepEqual(r.bad, [4]);
  assert.equal(calls, 1);
  // capped: what was not reached is unknown
  r = findFaulty(64, () => false, { cap: 5, aloneTries: 0 });
  assert.equal(r.tries, 5);
  assert.ok(r.unknown.length > 0);
  // out of time: no try starts
  r = findFaulty(6, () => true, { until: performance.now() - 1 });
  assert.equal(r.tries, 0);
  assert.deepEqual(r.unknown, [0, 1, 2, 3, 4, 5]);
  // one edge only: it is the one, by itself
  r = findFaulty(1, () => true);
  assert.deepEqual(r.bad, [0]);
  assert.equal(r.alone.get(0), true);
  assert.equal(FAULT_TRIES, 32);
});

// ------------------------------------------------------------------ variable radius
test('variable radius: a box edge from 1/4" at its start to 1/2" at its end (OpenCascade\'s own linear fillet, both ends exact)', async () => {
  await model([ext('a', rect(4, 2), 1)]);
  const [top] = edgesWhere(0, 'a', (s) => isLineAlong(s, 0) && Math.abs(s.s[1] - 2) < 1e-9 && Math.abs(s.s[2] - 1) < 1e-9);
  assert.ok(top, 'the top back edge along X');
  const st = await model([ext('a', rect(4, 2), 1), { id: 'f', type: 'fillet', edges: [top.ref], radiusType: 'variable', r: 0.25, r2: 0.5, points: [] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  // the end face at the edge's start has a 1/4 corner, the one at its end a 1/2 corner
  near(endFaceArea(1, 'a', top.sig.s[0]), 2 - K * 0.25 ** 2, 1e-6);
  near(endFaceArea(1, 'a', top.sig.e[0]), 2 - K * 0.5 ** 2, 1e-6);
  // the same solid as OpenCascade's own linear fillet BRepFilletAPI_MakeFillet.Add(R1, R2, E)
  const oc = R.getOC();
  const box = R.makeBox([0, 0, 0], [4, 2, 1]);
  const e = box.edges.find((x) => { const a = x.startPoint, b = x.endPoint; return Math.abs(a.y - 2) < 1e-9 && Math.abs(b.y - 2) < 1e-9 && Math.abs(a.z - 1) < 1e-9 && Math.abs(b.z - 1) < 1e-9; });
  // this box's edge may run the other way: 1/4 goes at the same end of the box
  const same = Math.abs(e.startPoint.x - top.sig.s[0]) < 1e-9;
  const mk = new oc.BRepFilletAPI_MakeFillet(box.wrapped, oc.ChFi3d_FilletShape.ChFi3d_Rational);
  mk.Add(same ? 0.25 : 0.5, same ? 0.5 : 0.25, e.wrapped); mk.Build();
  const lin = R.cast(mk.Shape());
  near(await volume(1, 'a'), R.measureShapeVolumeProperties(lin).volume, 1e-9);
  mk.delete();
  // between the constant 1/4 and the constant 1/2 fillets
  const v = await volume(1, 'a');
  assert.ok(v < 8 - K * 0.0625 * 4 && v > 8 - K * 0.25 * 4, `${v}`);
});

test('variable radius: points along the edge, each with its own radius', async () => {
  await model([ext('a', rect(4, 2), 1)]);
  const [top] = edgesWhere(0, 'a', (s) => isLineAlong(s, 0) && Math.abs(s.s[1] - 2) < 1e-9 && Math.abs(s.s[2] - 1) < 1e-9);
  const st = await model([ext('a', rect(4, 2), 1), { id: 'f', type: 'fillet', edges: [top.ref], radiusType: 'variable', r: 0.25, r2: 0.25, points: [{ t: 0.5, r: 0.5 }] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near(endFaceArea(1, 'a', 0), 2 - K * 0.0625, 1e-6);
  near(endFaceArea(1, 'a', 4), 2 - K * 0.0625, 1e-6);
  // fuller in the middle: more off than a constant 1/4 all along, less than a constant 1/2
  const v = await volume(1, 'a');
  assert.ok(v < 8 - K * 0.0625 * 4 - 0.02 && v > 8 - K * 0.25 * 4, `${v}`);
  // a slice across the middle shows the 1/2 round
  const slab = R.makeBox([1.99, -1, -1], [2.01, 3, 2]);
  const { __shapeForTests } = await import('../src/kernel/engine.js');
  const mid = __shapeForTests(1, 'a').intersect(slab);
  near(R.measureShapeVolumeProperties(mid).volume / 0.02, 2 - K * 0.25, 2e-3);
  // two points out of order are taken in order along the edge
  const st2 = await model([ext('a', rect(4, 2), 1), { id: 'f', type: 'fillet', edges: [top.ref], radiusType: 'variable', r: 0.25, r2: 0.25, points: [{ t: 0.75, r: 0.375 }, { t: 0.25, r: 0.375 }] }]);
  assert.equal(st2[1].status, 'ok', st2[1].message);
});

test('variable radius on an edge that goes all the way round: start and end must match, the edge is named', async () => {
  await model([ext('c', circle(1), 2)]);
  const [rim] = edgesWhere(0, 'c', (s) => s.t === 'CIRCLE' && Math.abs(s.cc[2] - 2) < 1e-9);
  assert.ok(rim);
  let st = await model([ext('c', circle(1), 2), { id: 'f', type: 'fillet', edges: [rim.ref], radiusType: 'variable', r: 0.1, r2: 0.3, points: [] }]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /^This edge goes all the way round, so its start and end are the same point: give it the same Start Radius and End Radius$/);
  assert.deepEqual(st[1].faulty, [{ body: 'c', i: rim.i }]);
  // the same start and end with a point between them builds
  st = await model([ext('c', circle(1), 2), { id: 'f', type: 'fillet', edges: [rim.ref], radiusType: 'variable', r: 0.1, r2: 0.1, points: [{ t: 0.5, r: 0.3 }] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  // a point at the end is refused before any edge is looked at
  st = await model([ext('c', circle(1), 2), { id: 'f', type: 'fillet', edges: [rim.ref], radiusType: 'variable', r: 0.1, r2: 0.1, points: [{ t: 0, r: 0.3 }] }]);
  assert.match(st[1].message, /Point 1 Position must be between 0 and 1/);
});

// ------------------------------------------------------------------ chord length
test('chord length: 1/2" across a square edge is a radius of 1/2 / sqrt 2', async () => {
  await model([ext('a', rect(4, 2), 1)]);
  const [top] = edgesWhere(0, 'a', (s) => isLineAlong(s, 0) && Math.abs(s.s[1] - 2) < 1e-9 && Math.abs(s.s[2] - 1) < 1e-9);
  const st = await model([ext('a', rect(4, 2), 1), { id: 'f', type: 'fillet', edges: [top.ref], radiusType: 'chord', c: 0.5 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const r = 0.5 / Math.SQRT2;
  near(endFaceArea(1, 'a', 0), 2 - K * r * r, 1e-6);
  near(await volume(1, 'a'), 8 - K * r * r * 4, 1e-6);
  const bad = await model([ext('a', rect(4, 2), 1), { id: 'f', type: 'fillet', edges: [top.ref], radiusType: 'chord', c: 0 }]);
  assert.match(bad[1].message, /Chord Length must be greater than zero/);
});

// ------------------------------------------------------------------ a failure names its edges
test('a fillet too big for a 3/8 plate names the 2 edges that broke it and keeps the rest', async () => {
  const plate = ext('p', rect(4, 2), 0.375);
  await model([plate]);
  const topLong = edgesWhere(0, 'p', (s) => isLineAlong(s, 0) && Math.abs(s.s[2] - 0.375) < 1e-9);
  const vertical = edgesWhere(0, 'p', (s) => isLineAlong(s, 2)).slice(0, 2);
  assert.equal(topLong.length, 2); assert.equal(vertical.length, 2);
  const picked = [vertical[0], topLong[0], vertical[1], topLong[1]];
  const st = await model([plate, { id: 'f', type: 'fillet', edges: picked.map((x) => x.ref), r: 0.5 }]);
  assert.equal(st[1].status, 'error');
  assert.equal(st[1].message, 'These 2 edges can\'t take a 1/2" fillet: the radius is bigger than the faces beside them allow');
  assert.deepEqual(st[1].faulty.map((x) => x.i).sort((a, b) => a - b), topLong.map((x) => x.i).sort((a, b) => a - b));
  assert.ok(st[1].faulty.every((x) => x.body === 'p'));
  // the body is left as it was, and the two vertical edges alone take it
  near(await volume(1, 'p'), 3, 1e-9);
  const ok = await model([plate, { id: 'f', type: 'fillet', edges: vertical.map((x) => x.ref), r: 0.5 }]);
  assert.equal(ok[1].status, 'ok', ok[1].message);
  // the preview says the same and names the same edges
  await model([plate]);
  const pv = await handlers.preview({ index: 1, feature: { id: 'f', type: 'fillet', edges: picked.map((x) => x.ref), r: 0.5 } });
  assert.equal(pv.status, 'error');
  assert.equal(pv.message, st[1].message);
  assert.deepEqual(pv.faulty, st[1].faulty);
});

test('edges that each take the fillet but run into each other: the later one is named, in words', async () => {
  const box = ext('b', rect(4, 2), 1);
  await model([box]);
  // the top and bottom edges of the front face (1 in tall): 0.6 fits either, not both
  const front = edgesWhere(0, 'b', (s) => isLineAlong(s, 0) && Math.abs(s.s[1]) < 1e-9);
  assert.equal(front.length, 2);
  for (const e of front) {
    const one = await model([box, { id: 'f', type: 'fillet', edges: [e.ref], r: 0.6 }]);
    assert.equal(one[1].status, 'ok', one[1].message);
  }
  const st = await model([box, { id: 'f', type: 'fillet', edges: front.map((x) => x.ref), r: 0.6 }]);
  assert.equal(st[1].status, 'error');
  assert.equal(st[1].message, 'This edge can\'t take a 0.6" fillet with the others: the fillets run into each other');
  assert.equal(st[1].faulty.length, 1);
  assert.ok(front.some((x) => x.i === st[1].faulty[0].i));
});

test('OpenCascade\'s "done" with a broken body counts as failed: all 12 edges of a 1 in tall box at 3/4', async () => {
  const box = ext('b', rect(4, 2), 1);
  await model([box]);
  const all = edgesWhere(0, 'b', () => true);
  assert.equal(all.length, 12);
  const st = await model([box, { id: 'f', type: 'fillet', edges: all.map((x) => x.ref), r: 0.75 }]);
  assert.equal(st[1].status, 'error', 'not a warning on a body bigger than the box');
  // each of them takes 3/4 by itself (1 in tall faces): the ones named run into the others (on a machine this busy the
  // search may run out of its 6 s first: it then says how many it did not check)
  assert.match(st[1].message, /^(This edge|These \d+ edges) can't take a 3\/4" fillet with the others: the fillets run into each other( \(\d+ more edges? (was|were) not checked\))?$/);
  assert.ok(st[1].faulty.length >= 1 && st[1].faulty.length < 12, `${st[1].faulty.length} edges named`);
  // what is left without the named edges builds (when every edge was checked)
  if (!/not checked\)$/.test(st[1].message)) {
    const named = new Set(st[1].faulty.map((x) => x.i));
    const rest = await model([box, { id: 'f', type: 'fillet', edges: all.filter((x) => !named.has(x.i)).map((x) => x.ref), r: 0.75 }]);
    assert.equal(rest[1].status, 'ok', rest[1].message);
  }
});

test('a chamfer too big for a 3/8 plate names its edges the same way', async () => {
  const plate = ext('p', rect(4, 2), 0.375);
  await model([plate]);
  const topLong = edgesWhere(0, 'p', (s) => isLineAlong(s, 0) && Math.abs(s.s[2] - 0.375) < 1e-9);
  const vertical = edgesWhere(0, 'p', (s) => isLineAlong(s, 2)).slice(0, 1);
  const st = await model([plate, { id: 'c', type: 'chamfer', edges: [...vertical, ...topLong].map((x) => x.ref), d: 0.5 }]);
  assert.equal(st[1].status, 'error');
  assert.equal(st[1].message, 'These 2 edges can\'t take a 1/2" chamfer: the distance is bigger than the faces beside them allow');
  assert.deepEqual(st[1].faulty.map((x) => x.i).sort((a, b) => a - b), topLong.map((x) => x.i).sort((a, b) => a - b));
  // a constant fillet and a chamfer that fit are as before (the golden parts check them to 1e-6)
  const ok = await model([plate, { id: 'c', type: 'chamfer', edges: vertical.map((x) => x.ref), d: 0.5 }]);
  assert.equal(ok[1].status, 'ok', ok[1].message);
  near(await volume(1, 'p'), 3 - 0.125 * 0.375, 1e-9);
});

// ------------------------------------------------------------------ the dialog's tags
test('filletPaths: where a contour starts (the edge\'s own start) and a tangent chain as one closed contour', async () => {
  await model([ext('a', rect(4, 2), 1)]);
  const [top] = edgesWhere(0, 'a', (s) => isLineAlong(s, 0) && Math.abs(s.s[1] - 2) < 1e-9 && Math.abs(s.s[2] - 1) < 1e-9);
  let { paths } = handlers.filletPaths({ index: 0, edges: [top.ref] });
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0].pts[0].map((v) => Math.round(v * 1e6) / 1e6), top.sig.s);
  assert.deepEqual(paths[0].pts[paths[0].pts.length - 1].map((v) => Math.round(v * 1e6) / 1e6), top.sig.e);
  near(paths[0].length, 4);
  assert.equal(paths[0].closed, false);
  assert.deepEqual(paths[0].edges, [top.i]);
  // the four vertical edges rounded: the top outline runs smoothly all the way round
  const verts = edgesWhere(0, 'a', (s) => isLineAlong(s, 2));
  await model([ext('a', rect(4, 2), 1), { id: 'f', type: 'fillet', edges: verts.map((x) => x.ref), r: 0.5 }]);
  const outline = edgesWhere(1, 'a', (s) => Math.abs(s.s[2] - 1) < 1e-9 && Math.abs(s.e[2] - 1) < 1e-9);
  ({ paths } = handlers.filletPaths({ index: 1, edges: [outline[0].ref, outline[3].ref] }));
  assert.equal(paths.length, 1, 'two picks on one chain: one contour');
  assert.equal(paths[0].closed, true);
  near(paths[0].length, 2 * (3 + 1) + Math.PI, 1e-6);
  assert.equal(paths[0].edges.length, 2);
  // a lost reference is left out
  ({ paths } = handlers.filletPaths({ index: 1, edges: [{ kind: 'edge', body: 'nope', sig: top.sig }] }));
  assert.deepEqual(paths, []);
});
