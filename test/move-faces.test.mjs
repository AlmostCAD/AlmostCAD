// Moving faces (#86): Move/Copy with Move Object = Faces. A hole in a plate moved and turned (the plate closes up where
// it was, the diameter stays: "Move shifts the location of the cylinder"), a boss moved, a pocket moved, a blind hole
// found from its wall alone (its floor comes with it), a flat side of a block pulled along its normal (a move within its
// own plane changes nothing), and what is refused (a flat face turned, faces of two bodies).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { rotation } from '../src/kernel/xform.js';
import { Doc } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const ext = (id, region, d, { z0 = 0, op = 'new', targets } = {}) => ({
  id, type: 'extrude', profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region }], mode: 'one', ext1: 'distance', d1: d, op, ...(targets ? { targets } : {}),
});
const plate = (id, w, h, t, holes = []) => ext(id, { outer: rectLoop(w, h), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) }, t);

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
const props = (index, bodyId) => handlers.massProps({ index, bodyId });
/** A face ref by what it is and where its middle is. */
function faceRef(index, bodyId, pred) {
  const faces = handlers.topoSigs({ index, bodyId }).faces;
  const i = faces.findIndex(pred);
  assert.ok(i >= 0, 'no such face');
  return { kind: 'face', body: bodyId, sig: handlers.sig({ index, bodyId, kind: 'face', i }).sig };
}
const facesOf = (index, bodyId) => handlers.topoSigs({ index, bodyId }).faces;
// a hole's wall may be two half-cylinders, each with its middle off the axis (2r / pi): within the radius of the axis
const cylAt = (index, bodyId, x, y, tol = 0.5) => facesOf(index, bodyId).filter((g) => g.t === 'CYLINDRE' && Math.hypot(g.c[0] - x, g.c[1] - y) < tol);

test('a hole moved along the plate: the plate closes up where it was, the hole is the same size where it went', async () => {
  const P = plate('p', 6, 4, 1, [{ d: 1, c: [2, 2] }]);
  let st = await run([P]);
  const v0 = (await props(0, 'p')).volume;
  near(v0, 24 - Math.PI * 0.25, 1e-6, 'the plate with its hole ');
  const wall = faceRef(0, 'p', (g) => g.t === 'CYLINDRE');
  st = await run([P, { id: 'm', type: 'move', faces: [wall], translate: [2, 0, 0] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'p')).volume, v0, 1e-6, 'the same volume ');
  assert.equal(cylAt(1, 'p', 2, 2).length, 0, 'no hole where it was');
  assert.ok(cylAt(1, 'p', 4, 2).length >= 1, 'the hole at x = 4');
  // the edit keeps working when the distance changes
  st = await run([P, { id: 'm', type: 'move', faces: [wall], translate: [0, 1, 0] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.ok(cylAt(1, 'p', 2, 3).length >= 1, 'the hole at y = 3');
});

test('a hole turned about the plate\'s middle (any rigid move), and a boss and a pocket moved', async () => {
  const P = plate('p', 6, 4, 1, [{ d: 1, c: [1.5, 2] }]);
  await run([P]);
  const wall = faceRef(0, 'p', (g) => g.t === 'CYLINDRE');
  // a half turn about the vertical through (3, 2): (1.5, 2) -> (4.5, 2)
  let st = await run([P, { id: 'm', type: 'move', faces: [wall], m: rotation([3, 2, 0], [0, 0, 1], 180) }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.ok(cylAt(1, 'p', 4.5, 2).length >= 1 && cylAt(1, 'p', 1.5, 2).length === 0, 'turned to the other side');
  // a boss: a 1 x 1 x 1 block on the plate's top
  const B = [plate('p', 6, 4, 1), ext('b', { outer: rectLoop(1, 1, 1, 1), holes: [] }, 1, { z0: 1, op: 'join', targets: ['p'] })];
  st = await run(B);
  near((await props(1, 'p')).volume, 25, 1e-6, 'plate and boss ');
  const bossTop = faceRef(1, 'p', (g) => g.t === 'PLANE' && Math.abs(g.c[2] - 2) < 1e-6);
  st = await run([...B, { id: 'm', type: 'move', faces: [bossTop], translate: [3, 1, 0] }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const pr = await props(2, 'p');
  near(pr.volume, 25, 1e-6, 'the boss moved, not lost ');
  const top = facesOf(2, 'p').find((g) => g.t === 'PLANE' && Math.abs(g.c[2] - 2) < 1e-6);
  assert.ok(top && Math.abs(top.c[0] - 4.5) < 1e-6 && Math.abs(top.c[1] - 2.5) < 1e-6, `the boss's top at (4.5, 2.5) (${top?.c})`);
  // a pocket: 2 x 1, 1/2 deep, picked by its floor; its walls come along
  const K = [plate('p', 6, 4, 1), ext('k', { outer: rectLoop(2, 1, 1, 1), holes: [] }, -0.5, { z0: 1, op: 'cut', targets: ['p'] })];
  st = await run(K);
  near((await props(1, 'p')).volume, 23, 1e-6, 'the pocket ');
  // the floor by its middle (the plate's own sides have their middles half way up too)
  const floor = faceRef(1, 'p', (g) => g.t === 'PLANE' && Math.hypot(g.c[0] - 2, g.c[1] - 1.5, g.c[2] - 0.5) < 1e-6);
  st = await run([...K, { id: 'm', type: 'move', faces: [floor], translate: [2, 1.5, 0] }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 'p')).volume, 23, 1e-6, 'the pocket moved ');
  const fl = facesOf(2, 'p').find((g) => g.t === 'PLANE' && Math.hypot(g.c[0] - 4, g.c[1] - 3, g.c[2] - 0.5) < 1e-6);
  assert.ok(fl, 'its floor at (4, 3)');
  assert.ok(!facesOf(2, 'p').some((g) => g.t === 'PLANE' && Math.hypot(g.c[0] - 2, g.c[1] - 1.5, g.c[2] - 0.5) < 1e-6), 'no floor left where it was');
});

test('a blind hole picked by its wall: its floor comes with it', async () => {
  const H = [plate('p', 6, 4, 1), ext('h', { outer: circleLoop(0.5, [2, 2]), holes: [] }, -0.5, { z0: 1, op: 'cut', targets: ['p'] })];
  let st = await run(H);
  const v0 = (await props(1, 'p')).volume;
  const wall = faceRef(1, 'p', (g) => g.t === 'CYLINDRE');
  st = await run([...H, { id: 'm', type: 'move', faces: [wall], translate: [2, 0, 0] }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 'p')).volume, v0, 1e-6, 'the same volume ');
  const fl = facesOf(2, 'p').find((g) => g.t === 'PLANE' && Math.hypot(g.c[0] - 4, g.c[1] - 2, g.c[2] - 0.5) < 1e-4);
  assert.ok(fl, 'the floor went with the wall');
});

test('a flat side of a block: pulled along its normal; along itself nothing changes; turning it is refused', async () => {
  const P = plate('p', 6, 4, 1);
  await run([P]);
  const end = faceRef(0, 'p', (g) => g.t === 'PLANE' && Math.abs(g.c[0] - 6) < 1e-6);
  let st = await run([P, { id: 'm', type: 'move', faces: [end], translate: [1.5, 0, 0] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'p')).volume, 30, 1e-6, '7.5 x 4 x 1 ');
  st = await run([P, { id: 'm', type: 'move', faces: [end], translate: [-2, 0, 0] }]);
  near((await props(1, 'p')).volume, 16, 1e-6, '4 x 4 x 1 ');
  // a move with a sideways part: only the part along the normal counts
  st = await run([P, { id: 'm', type: 'move', faces: [end], translate: [1, 3, 0] }]);
  near((await props(1, 'p')).volume, 28, 1e-6, 'sideways part ignored ');
  st = await run([P, { id: 'm', type: 'move', faces: [end], translate: [0, 2, 0] }]);
  near((await props(1, 'p')).volume, 24, 1e-6, 'unchanged ');
  assert.match(String(st[1].message || ''), /changes nothing/);
  st = await run([P, { id: 'm', type: 'move', faces: [end], m: rotation([6, 2, 0], [0, 0, 1], 10) }]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /Turning this face is not possible yet/);
});

test('faces of two bodies in one move are refused', async () => {
  const F = [plate('p', 6, 4, 1, [{ d: 1, c: [2, 2] }]), { ...plate('q', 6, 4, 1, [{ d: 1, c: [2, 2] }]), id: 'q', profiles: [{ frame: { ...XY, o: [0, 0, 5] }, region: { outer: rectLoop(6, 4), holes: [circleLoop(0.5, [2, 2])] } }] }];
  await run(F);
  const a = faceRef(1, 'p', (g) => g.t === 'CYLINDRE');
  const b = faceRef(1, 'q', (g) => g.t === 'CYLINDRE');
  const st = await run([...F, { id: 'm', type: 'move', faces: [a, b], translate: [1, 0, 0] }]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /pick faces of one body/);
});

test('Translate\'s Direction: Pick Direction along an axis; Component XYZ along a turned component\'s own axes', async () => {
  const XYp = (id, comp = null) => ({ ...plate(id, 1, 1, 1), comp });
  // Pick Direction: 2" along the Y axis
  let st = await run([plate('p', 1, 1, 1), { id: 'm', type: 'move', bodies: ['p'], along: { axis: { kind: 'origin', name: 'Y' }, d: 2 } }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  let bb = (await props(1, 'p')).bbox;
  near(bb.min[1], 2, 1e-9, 'y min '); near(bb.min[0], 0, 1e-9, 'x min ');
  // Component XYZ: a component turned a quarter about Z, then its body moved 3" along the component's X = the model's Y
  const F = [
    XYp('a'),
    { id: 'c', type: 'component', parent: null, comp: null, comps: [{ name: 'Turned', bodies: ['a'] }] },
    { id: 'r', type: 'move', bodies: [], comps: ['c#0'], copy: false, m: rotation([0, 0, 0], [0, 0, 1], 90) },
    { id: 'm', type: 'move', bodies: ['a'], copy: false, translate: [3, 0, 0], translateIn: 'c#0' },
  ];
  st = await run(F);
  assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => x.message)));
  const b0 = (await props(2, 'a')).bbox, b1 = (await props(3, 'a')).bbox;
  near(b1.min[1] - b0.min[1], 3, 1e-9, 'moved 3 along the model Y ');
  near(b1.min[0] - b0.min[0], 0, 1e-9, 'not along the model X ');
  // a component that is gone: the distances are the design's
  st = await run([XYp('a'), { id: 'm', type: 'move', bodies: ['a'], copy: false, translate: [3, 0, 0], translateIn: 'nope' }]);
  bb = (await props(1, 'a')).bbox;
  near(bb.min[0], 3, 1e-9, 'Design XYZ when the component is gone ');
});

test('the Move feature as saved: faces go to the kernel as picked (never copied); Translate\'s Direction resolved', () => {
  const doc = new Doc();
  const ctx = { doc, sketches: new Map() };
  const face = { kind: 'face', body: 'p', sig: { t: 'CYLINDRE', c: [2, 2, 0.5] } };
  const fm = resolveFeature(ctx, { id: 'm', type: 'move', moveType: 'translate', bodies: [], faces: [face], copy: true, dxParam: null });
  assert.deepEqual(fm.faces, [face]);
  assert.equal(fm.copy, false, 'faces are moved, never copied');
  const dist = doc.newParam('2 in', 'length', 'm');
  const pk = resolveFeature(ctx, { id: 'm', type: 'move', moveType: 'translate', bodies: ['p'], direction: 'pick', dirAxis: { kind: 'origin', name: 'Y' }, distParam: dist });
  assert.equal(pk.along.d, 2);
  assert.ok(pk.along.axis && !pk.translate, 'Pick Direction: one distance along the axis');
  assert.throws(() => resolveFeature(ctx, { id: 'm', type: 'move', moveType: 'translate', bodies: ['p'], direction: 'pick', dirAxis: null, distParam: dist }), /edge or axis/);
  const cx = resolveFeature(ctx, { id: 'm', type: 'move', moveType: 'translate', bodies: ['p'], direction: 'comp', dirComp: 'c#0', dxParam: dist });
  assert.deepEqual(cx.translate, [2, 0, 0]);
  assert.equal(cx.translateIn, 'c#0');
  const dz = resolveFeature(ctx, { id: 'm', type: 'move', moveType: 'translate', bodies: ['p'], dxParam: dist });
  assert.equal(dz.translateIn, undefined, 'Design XYZ (and every move saved before): the design\'s axes');
});
