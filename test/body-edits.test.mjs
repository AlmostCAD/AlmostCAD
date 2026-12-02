// 0.113.0 body and face edits in the kernel: Split Body (a plane, a face with Extend, sketch curves; both pieces kept),
// Split Face (the body stays one, its face in two), Scale (uniform and non-uniform about a point, a round body too),
// Draft (one side, two sides), Offset Face (a flat face and a round one, out and in), Replace Face (to a plane, to a
// flat face, Tangent Chain). Volumes, face counts and the kernel's validity.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const box = (id, w, l, h, o = [0, 0, 0]) => ({ id, type: 'primitive', shape: 'box', frame: { ...XY, o }, p0: [0, 0], w, l, h, op: 'new' });
const rod = (id, r, h) => ({ id, type: 'primitive', shape: 'cylinder', frame: XY, r, h, center: [0, 0], op: 'new' });
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const props = (index, id) => handlers.massProps({ index, bodyId: id });
const valid = async (index, id) => (await handlers.checkBody({ index, bodyId: id })).valid;
async function faces(index, body, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: body })).faces;
  return sigs.filter(pred).map((s) => ({ kind: 'face', body, sig: s }));
}
const YZ = { kind: 'origin', name: 'YZ' };

test('Split Body: by a plane (both pieces kept), by a face with Extend, by sketch curves; a tool that misses', async () => {
  let st = await run([box('b', 4, 2, 1, [-1, 0, 0]), { id: 's', type: 'splitbody', bodies: ['b'], tool: { kind: 'plane', plane: YZ } }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const made = st[1].result.created;
  assert.equal(made.length, 1);
  const vs = [(await props(1, 'b')).volume, (await props(1, made[0])).volume].sort();
  near(vs[0], 2, 1e-9); near(vs[1], 6, 1e-9);
  // a face of another body, carried past its edges
  const two = [box('b', 4, 2, 1), box('k', 1, 1, 1, [2, 5, 0])];
  await run(two);
  const kside = await faces(1, 'k', (s) => s.t === 'PLANE' && Math.abs(s.c[0] - 2) < 1e-6);
  st = await run([...two, { id: 's', type: 'splitbody', bodies: ['b'], tool: { kind: 'face', ref: kside[0] }, extend: true }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 'b')).volume + (await props(2, st[2].result.created[0])).volume, 8, 1e-9);
  st = await run([...two, { id: 's', type: 'splitbody', bodies: ['b'], tool: { kind: 'face', ref: kside[0] }, extend: false }]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /does not cut the body in two/);
  // sketch curves: a line across the top, pushed square to its sketch
  st = await run([box('b', 4, 2, 1), { id: 's', type: 'splitbody', bodies: ['b'], tool: { kind: 'curves', n: [0, 0, 1], curves: [{ type: 'line', a: [1, -1, 1], b: [3, 3, 1] }] }, extend: true }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'b')).volume + (await props(1, st[1].result.created[0])).volume, 8, 1e-9);
});

test('Split Face: the top face in two, one body, the volume the same', async () => {
  await run([box('b', 4, 2, 1)]);
  const top = await faces(0, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6);
  const st = await run([box('b', 4, 2, 1), { id: 's', type: 'splitface', faces: top, tool: { kind: 'plane', plane: { kind: 'frame', frame: { o: [1.5, 0, 0], n: [1, 0, 0], x: [0, 1, 0], y: [0, 0, 1] } } }, extend: true }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'b')).volume, 8, 1e-9);
  const sigs = (await handlers.topoSigs({ index: 1, bodyId: 'b' })).faces;
  assert.equal(sigs.length, 7, 'six faces and the top in two');
  assert.equal(await valid(1, 'b'), true);
});

test('Scale: uniform about a point, non-uniform (a box and a rod), a zero factor refused', async () => {
  let st = await run([box('b', 4, 2, 1), { id: 's', type: 'scale', bodies: ['b'], point: [0, 0, 0], uniform: true, s: 2 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'b')).volume, 64, 1e-9);
  st = await run([box('b', 4, 2, 1), { id: 's', type: 'scale', bodies: ['b'], point: [0, 0, 0], uniform: false, sx: 1, sy: 2, sz: 0.5 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const p = await props(1, 'b');
  near(p.volume, 8, 1e-6);
  near(p.bbox.max[1], 4, 1e-6); near(p.bbox.max[2], 0.5, 1e-6);
  assert.equal(await valid(1, 'b'), true);
  // flat faces stay flat
  assert.ok((await handlers.topoSigs({ index: 1, bodyId: 'b' })).faces.every((s) => s.t === 'PLANE'));
  st = await run([rod('r', 1, 2), { id: 's', type: 'scale', bodies: ['r'], point: [0, 0, 0], uniform: false, sx: 2, sy: 1, sz: 1 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  // (the kernel's volume of a rational B-spline face is read about a percent high; the shape itself is exact)
  near((await props(1, 'r')).volume, Math.PI * 2 * 2, 0.015 * Math.PI * 4, 'an elliptic rod: ');
  near((await props(1, 'r')).bbox.max[0], 2, 1e-6);
  assert.equal(await valid(1, 'r'), true);
  st = await run([box('b', 4, 2, 1), { id: 's', type: 'scale', bodies: ['b'], point: [0, 0, 0], uniform: true, s: 0 }]);
  assert.equal(st[1].status, 'error');
});

test('Draft: a side face tilted 5° about the bottom; two sides about the middle', async () => {
  await run([box('b', 4, 2, 1)]);
  const front = await faces(0, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[1]) < 1e-6);
  const bottom = { kind: 'origin', name: 'XY' };
  let st = await run([box('b', 4, 2, 1), { id: 'd', type: 'draft', faces: front, plane: bottom, angle: 5, side: 'one', flip: false }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const dv = (await props(1, 'b')).volume - 8;
  near(Math.abs(dv), 4 * 0.5 * Math.tan(5 * Math.PI / 180), 1e-6, 'a wedge 1 tall: ');
  st = await run([box('b', 4, 2, 1), { id: 'd', type: 'draft', faces: front, plane: bottom, angle: 5, side: 'one', flip: true }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'b')).volume - 8, -dv, 1e-6, 'flip: the other way: ');
  const mid = { kind: 'frame', frame: { o: [0, 0, 0.5], n: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] } };
  st = await run([box('b', 4, 2, 1), { id: 'd', type: 'draft', faces: front, plane: mid, angle: 5, side: 'symmetric', flip: false }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near(Math.abs((await props(1, 'b')).volume - 8), 2 * 4 * 0.5 * 0.25 * Math.tan(5 * Math.PI / 180), 1e-6, 'two half wedges: ');
  assert.equal(await valid(1, 'b'), true);
});

test('Offset Face: a flat face out and in, a hole\'s wall (a round face)', async () => {
  await run([box('b', 4, 2, 1)]);
  const top = await faces(0, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6);
  let st = await run([box('b', 4, 2, 1), { id: 'o', type: 'offsetface', faces: top, d: 0.25 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'b')).volume, 10, 1e-9);
  st = await run([box('b', 4, 2, 1), { id: 'o', type: 'offsetface', faces: top, d: -0.25 }]);
  near((await props(1, 'b')).volume, 6, 1e-9);
  const holed = [box('b', 4, 2, 1), { id: 'h', type: 'hole', points: [{ p: [2, 1, 1], d: [0, 0, -1] }], kind: 'simple', through: true, dia: 1, depth: 0 }];
  await run(holed);
  const wall = await faces(1, 'b', (s) => s.t === 'CYLINDRE');
  st = await run([...holed, { id: 'o', type: 'offsetface', faces: wall, d: -0.125 }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  // the wall's normals point into the hole: -1/8 takes material off the wall: a 1-1/4 hole
  near((await props(2, 'b')).volume, 8 - Math.PI * 0.625 ** 2, 1e-6);
  assert.equal(await valid(2, 'b'), true);
});

test('Replace Face: the top face to a higher plane, to a lower flat face of another body, Tangent Chain over a fillet', async () => {
  await run([box('b', 4, 2, 1)]);
  const top = await faces(0, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6);
  const at = (z) => ({ kind: 'frame', frame: { o: [0, 0, z], n: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] } });
  let st = await run([box('b', 4, 2, 1), { id: 'r', type: 'replaceface', faces: top, target: at(1.5), tangentChain: false }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'b')).volume, 12, 1e-9);
  st = await run([box('b', 4, 2, 1), { id: 'r', type: 'replaceface', faces: top, target: at(0.75), tangentChain: false }]);
  near((await props(1, 'b')).volume, 6, 1e-9);
  // a flat face of another body as the target
  const two = [box('b', 4, 2, 1), box('k', 1, 1, 0.5, [6, 0, 0])];
  await run(two);
  const ktop = await faces(1, 'k', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 0.5) < 1e-6);
  st = await run([...two, { id: 'r', type: 'replaceface', faces: top, target: { kind: 'face', ref: ktop[0] }, tangentChain: false }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 'b')).volume, 4, 1e-9);
  // Tangent Chain: a top edge rounded; the top and its round go up to the plane together
  const filleted = [box('b', 4, 2, 1)];
  await run(filleted);
  const sigs = (await handlers.topoSigs({ index: 0, bodyId: 'b' })).edges;
  const e = sigs.filter((s) => Math.abs(s.s[2] - 1) < 1e-6 && Math.abs(s.e[2] - 1) < 1e-6 && Math.abs(s.s[1]) < 1e-6 && Math.abs(s.e[1]) < 1e-6).map((s) => ({ kind: 'edge', body: 'b', sig: s }));
  filleted.push({ id: 'f', type: 'fillet', edges: e, r: 0.25 });
  await run(filleted);
  const top2 = await faces(1, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6);
  st = await run([...filleted, { id: 'r', type: 'replaceface', faces: top2, target: at(2), tangentChain: true }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 'b')).volume, 16, 1e-6, 'the round filled up to a square 2 tall: ');
  assert.equal(await valid(2, 'b'), true);
});
