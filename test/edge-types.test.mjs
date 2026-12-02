// 0.113.0 edge features in the kernel: the Chamfer's Two Distances and Distance and Angle (with Flip), a 37.5° weld
// bevel on a straight and a round plate edge (with a land, and the whole depth), the Fillet's Asymmetric radius type
// (a quarter ellipse on a square edge, outside and inside), and the Rule Fillet (all edges of faces / a body, the edges
// between two sets of faces, rounds or fillets only). Volumes against the section areas.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { angleLegs, chamferSpec } from '../src/kernel/features/edgeplus.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const box = (id, w, l, h) => ({ id, type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w, l, h, op: 'new' });
const disc = (id, r, h) => ({ id, type: 'primitive', shape: 'cylinder', frame: XY, r, h, center: [0, 0], op: 'new' });
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const props = (index, id) => handlers.massProps({ index, bodyId: id });
/** Edge refs by a predicate on the edge signatures after step `index`. */
async function edges(index, body, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: body })).edges;
  return sigs.map((s, i) => ({ s, i })).filter(({ s }) => pred(s)).map(({ s }) => ({ kind: 'edge', body, sig: s }));
}
async function faces(index, body, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: body })).faces;
  return sigs.map((s, i) => ({ s, i })).filter(({ s }) => pred(s)).map(({ s }) => ({ kind: 'face', body, sig: s }));
}
const z = (s, v) => Math.abs(s.s[2] - v) < 1e-6 && Math.abs(s.e[2] - v) < 1e-6;
const yy = (s, v) => Math.abs(s.s[1] - v) < 1e-6 && Math.abs(s.e[1] - v) < 1e-6;

test('the numbers: the chamfer spec and the second leg of Distance and Angle', () => {
  assert.throws(() => chamferSpec({ chamferType: 'two', d: 0.1, d2: 0 }), /Distance 2/);
  assert.throws(() => chamferSpec({ chamferType: 'angle', d: 0.1, angle: 90 }), /Angle/);
  const [a, b] = angleLegs(0.5, 37.5 * Math.PI / 180, Math.PI / 2);
  near(a, 0.5, 1e-12); near(b, 0.5 * Math.tan(37.5 * Math.PI / 180), 1e-12);
  assert.equal(angleLegs(1, 1.5, 1.7), null);
});

test('Two Distances: a 1/4 x 1/2 chamfer on a box edge; Flip puts the distances the other way', async () => {
  await run([box('b', 4, 2, 1)]);
  const e = await edges(0, 'b', (s) => z(s, 1) && yy(s, 0));
  assert.equal(e.length, 1);
  const st = await run([box('b', 4, 2, 1), { id: 'c', type: 'chamfer', chamferType: 'two', edges: e, d: 0.25, d2: 0.5, flip: false }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const p = await props(1, 'b');
  near(p.volume, 8 - 0.25 * 0.5 / 2 * 4, 1e-6);
  const a = await props(1, 'b');
  await run([box('b', 4, 2, 1), { id: 'c', type: 'chamfer', chamferType: 'two', edges: e, d: 0.25, d2: 0.5, flip: true }]);
  const b = await props(1, 'b');
  near(b.volume, a.volume, 1e-6);
  assert.ok(Math.abs(a.center[1] - b.center[1]) > 1e-4 || Math.abs(a.center[2] - b.center[2]) > 1e-4, 'flip moves the bevel');
});

test('Distance and Angle: a 37.5° weld bevel on a straight plate edge, with a land and the whole depth', async () => {
  // a 1/2" plate: the bevel down the edge face, 37.5° from it
  await run([box('p', 6, 3, 0.5)]);
  const e = await edges(0, 'p', (s) => z(s, 0.5) && yy(s, 0));
  const t = Math.tan(37.5 * Math.PI / 180);
  for (const [d, flip] of [[0.4375, false], [0.4375, true], [0.5, false], [0.5, true]]) {
    const st = await run([box('p', 6, 3, 0.5), { id: 'c', type: 'chamfer', chamferType: 'angle', edges: e, d, angle: 37.5, flip }]);
    assert.equal(st[1].status, 'ok', `${d} ${flip}: ${st[1].message}`);
    const v = (await props(1, 'p')).volume;
    near(9 - v, 6 * 0.5 * d * d * t, 1e-5, `${d} ${flip}: `);
    assert.equal((await handlers.checkBody({ index: 1, bodyId: 'p' })).valid, true);
    // (round 1 fix) the distance lands on the narrower face, the plate's edge face, whatever the face order: down the
    // edge face (the weld prep), and the bevel 37.5° from it; Flip puts it along the top
    const bevel = (await handlers.topoSigs({ index: 1, bodyId: 'p' })).faces.find((f) => f.t === 'PLANE' && Math.abs(f.n[1]) > 1e-3 && Math.abs(f.n[2]) > 1e-3);
    const want = flip ? [d / 2, 0.5 - d * t / 2] : [d * t / 2, 0.5 - d / 2];
    near(bevel.c[1], want[0], 1e-5, `${d} ${flip} the bevel's middle across: `);
    near(bevel.c[2], want[1], 1e-5, `${d} ${flip} the bevel's middle up: `);
  }
});

test('Distance and Angle on a round plate edge: the weld bevel all the way round (with a land and the whole depth)', async () => {
  await run([disc('d', 3, 0.5)]);
  const e = await edges(0, 'd', (s) => s.t === 'CIRCLE' && Math.abs(s.s[2] - 0.5) < 1e-6);
  assert.equal(e.length, 1);
  const t = Math.tan(37.5 * Math.PI / 180);
  const v0 = Math.PI * 9 * 0.5;
  let sawEdgeFace = false;
  for (const d of [0.4375, 0.5]) for (const flip of [false, true]) {
    const st = await run([disc('d', 3, 0.5), { id: 'c', type: 'chamfer', chamferType: 'angle', edges: e, d, angle: 37.5, flip }]);
    assert.equal(st[1].status, 'ok', `${d} ${flip}: ${st[1].message}`);
    const v = (await props(1, 'd')).volume;
    // Pappus: the triangle (legs a down the rim, a tan 37.5 in) turned about the axis at its centroid's radius
    const down = 2 * Math.PI * (3 - d * t / 3) * (d * d * t / 2);
    const across = 2 * Math.PI * (3 - d / 3) * (d * d * t / 2);
    const cut = v0 - v;
    // the rim is the narrower face: the distance goes down it (Flip: across the top)
    near(cut, flip ? across : down, 1e-4, `${d} ${flip}: cut (down ${down}, across ${across}) `);
    if (Math.abs(cut - down) < 1e-4) sawEdgeFace = true;
    assert.equal((await handlers.checkBody({ index: 1, bodyId: 'd' })).valid, true);
  }
  assert.ok(sawEdgeFace, 'one Flip gives the bevel down the rim');
});

test('Distance and Angle on a tube end: the distance on the end face (the narrower one), as on a plate edge', async () => {
  // a 2" tube, 1/4 wall, 3 long: the outside edge of its top end; the end face (the ring) is the narrower face there
  const tube = [disc('t', 1, 3), { ...disc('h', 0.75, 3), op: 'cut' }];
  await run(tube);
  const e = await edges(1, 't', (s) => s.t === 'CIRCLE' && Math.abs(s.s[2] - 3) < 1e-6 && Math.abs(s.r - 1) < 1e-6);
  assert.equal(e.length, 1);
  const t = Math.tan(37.5 * Math.PI / 180);
  const v0 = Math.PI * (1 - 0.5625) * 3;
  const d = 0.1875;
  for (const flip of [false, true]) {
    const st = await run([...tube, { id: 'c', type: 'chamfer', chamferType: 'angle', edges: e, d, angle: 37.5, flip }]);
    assert.equal(st[2].status, 'ok', st[2].message);
    const cut = v0 - (await props(2, 't')).volume;
    // d in across the end (the bevel 37.5° from the end face, down the side d tan 37.5); Flip: d down the side
    const across = 2 * Math.PI * (1 - d / 3) * (d * d * t / 2), down = 2 * Math.PI * (1 - d * t / 3) * (d * d * t / 2);
    near(cut, flip ? down : across, 1e-4, `flip ${flip}: `);
  }
});

test('Asymmetric fillet: a quarter ellipse on an outside edge and on an inside edge', async () => {
  await run([box('b', 4, 2, 1)]);
  const e = await edges(0, 'b', (s) => z(s, 1) && yy(s, 0));
  const st = await run([box('b', 4, 2, 1), { id: 'f', type: 'fillet', radiusType: 'asymmetric', edges: e, r: 0.25, r2: 0.5 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near(8 - (await props(1, 'b')).volume, (1 - Math.PI / 4) * 0.25 * 0.5 * 4, 1e-6);
  assert.equal((await handlers.checkBody({ index: 1, bodyId: 'b' })).valid, true);
  // equal distances = the constant fillet
  await run([box('b', 4, 2, 1), { id: 'f', type: 'fillet', radiusType: 'asymmetric', edges: e, r: 0.3, r2: 0.3 }]);
  const asym = (await props(1, 'b')).volume;
  await run([box('b', 4, 2, 1), { id: 'f', type: 'fillet', edges: e, r: 0.3 }]);
  near(asym, (await props(1, 'b')).volume, 1e-6);
  // an inside edge: an L (two boxes joined), the corner filled with the ellipse
  const L = [box('b', 4, 2, 1), { id: 'w', type: 'primitive', shape: 'box', frame: { o: [0, 1.5, 1], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, p0: [0, 0], w: 4, l: 0.5, h: 2, op: 'join' }];
  await run(L);
  const inside = await edges(1, 'b', (s) => z(s, 1) && yy(s, 1.5));
  assert.equal(inside.length, 1);
  const st2 = await run([...L, { id: 'f', type: 'fillet', radiusType: 'asymmetric', edges: inside, r: 0.25, r2: 0.5 }]);
  assert.equal(st2[2].status, 'ok', st2[2].message);
  near((await props(2, 'b')).volume - (8 + 4), (1 - Math.PI / 4) * 0.25 * 0.5 * 4, 1e-6);
});

test('Asymmetric on a round edge (a disc rim) and an edge it cannot take', async () => {
  await run([disc('d', 2, 1)]);
  const e = await edges(0, 'd', (s) => s.t === 'CIRCLE' && Math.abs(s.s[2] - 1) < 1e-6);
  const st = await run([disc('d', 2, 1), { id: 'f', type: 'fillet', radiusType: 'asymmetric', edges: e, r: 0.2, r2: 0.4 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const cut = Math.PI * 4 - (await props(1, 'd')).volume;
  // the quarter ellipse's corner piece (1 - π/4) 0.2 x 0.4 turned at about 1.9 in
  assert.ok(cut > 2 * Math.PI * 1.88 * (1 - Math.PI / 4) * 0.08 && cut < 2 * Math.PI * 1.96 * (1 - Math.PI / 4) * 0.08, `rim cut ${cut}`);
  const big = await run([disc('d', 2, 1), { id: 'f', type: 'fillet', radiusType: 'asymmetric', edges: e, r: 3, r2: 0.4 }]);
  assert.equal(big[1].status, 'error');
  assert.match(big[1].message, /can't take the fillet/);
  assert.deepEqual(big[1].faulty?.map((x) => x.body), ['d']);
});

test('Rule Fillet: all edges of a face, of a body, between two sets, rounds or fillets only', async () => {
  const L = [box('b', 4, 2, 1), { id: 'w', type: 'primitive', shape: 'box', frame: { o: [0, 1.5, 1], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, p0: [0, 0], w: 4, l: 0.5, h: 2, op: 'join' }];
  await run(L);
  const top = await faces(1, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6 && Math.abs(s.c[1] - 0.75) < 1e-6);
  assert.equal(top.length, 1, 'the step face');
  // all edges of the step's face: 3 outside (front, two ends) and 1 inside (into the wall)
  let st = await run([...L, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'all', faces: top, r: 0.1, topology: 'both' }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const both = (await props(2, 'b')).volume;
  st = await run([...L, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'all', faces: top, r: 0.1, topology: 'rounds' }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const rounds = (await props(2, 'b')).volume;
  st = await run([...L, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'all', faces: top, r: 0.1, topology: 'fillets' }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const fillets = (await props(2, 'b')).volume;
  const q = (1 - Math.PI / 4) * 0.01;
  near(fillets - 12, q * 4, 1e-5, 'the inside edge filled: ');
  assert.ok(rounds < 12 && both > rounds, `rounds ${rounds} both ${both}`);
  // between: the step's face and the wall's face
  const wall = await faces(1, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[1] - 1.5) < 1e-6 && s.c[2] > 1);
  st = await run([...L, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'between', faces: top, faces2: wall, r: 0.1, topology: 'both' }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 'b')).volume, fillets, 1e-6);
  // a whole body: every edge with a corner
  st = await run([...L, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'all', bodies: ['b'], r: 0.05, topology: 'rounds' }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  assert.ok((await props(2, 'b')).volume < 12);
  // nothing to round
  st = await run([...L, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'between', faces: top, faces2: top, r: 0.1, topology: 'both' }]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /share no/);
});
