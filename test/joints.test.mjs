// Joints (#87, Joint and As-Built Joint): the math (degrees of motion per type, the joint origins aligned
// facing or flipped, turned and offset, the motion about the joint frame, limits) and the kernel feature (component 1
// put on component 2 by face / edge snaps, moved by its motion, riding on component 2 from then on: a later move of
// component 2, or a joint's motion before it in the chain, takes it along, a component inside one too; loops refused;
// as built, keeping its pose against component 2; the line a motion turns about).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { jointDofs, alignedFrames, placement, motionMatrix, jointMove, holdInLimits, squareFrame, frameMatrix, moveFrameBy } from '../src/kernel/joints.js';
import { applyPoint } from '../src/kernel/xform.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const nearV = (a, b, tol = 1e-6, what = '') => a.forEach((v, k) => near(v, b[k], tol, `${what}[${k}] `));

// ------------------------------------------------------------------ the math
test('degrees of motion by type and axis choices', () => {
  assert.deepEqual(jointDofs('rigid'), []);
  assert.deepEqual(jointDofs('revolute').map((d) => [d.kind, d.axis]), [['rotary', 'Z']]);
  assert.deepEqual(jointDofs('slider', { slide: 'X' }).map((d) => [d.kind, d.axis]), [['linear', 'X']]);
  assert.deepEqual(jointDofs('cylindrical', { axis: 'Y' }).map((d) => [d.kind, d.axis]), [['rotary', 'Y'], ['linear', 'Y']]);
  assert.deepEqual(jointDofs('pinslot', { rotate: 'Z', slide: 'Z' }).map((d) => d.axis), ['Z', 'X'], 'a slot along its own pin axis slides along the next axis');
  assert.deepEqual(jointDofs('planar', { normal: 'Y' }).map((d) => [d.kind, d.axis]), [['linear', 'X'], ['linear', 'Z'], ['rotary', 'Y']]);
  assert.deepEqual(jointDofs('ball').map((d) => [d.key, d.axis]), [['pitch', 'X'], ['yaw', 'Z'], ['roll', 'Y']]);
});

const F = (o, z, x) => squareFrame(o, z, x);
test('alignment: facing by default (Z opposed), Flip the same way, Angle turns about Z, Offsets along the turned axes', () => {
  const F2 = F([0, 0, 5], [0, 0, 1], [1, 0, 0]);
  const a = alignedFrames(F2);
  nearV(a.target.z, [0, 0, -1]); nearV(a.target.x, [1, 0, 0]); nearV(a.target.y, [0, -1, 0]);
  nearV(alignedFrames(F2, { flip: true }).target.z, [0, 0, 1]);
  const b = alignedFrames(F2, { angle: 90, offset: [1, 0, 2] });
  nearV(b.joint.x, [0, 1, 0]); nearV(b.joint.o, [0, 1, 7], 1e-9, 'the offset along the turned X and along Z');
  // the placement puts F1 exactly on the target
  const F1 = F([10, 3, 0], [0, 0, -1], [0, 1, 0]);
  const m = placement(F1, a.target);
  const moved = moveFrameBy(m, F1);
  nearV(moved.o, a.target.o); nearV(moved.z, a.target.z); nearV(moved.x, a.target.x);
});

test('motion about the joint frame: a turn, a slide, a pin in its slot, a plane, a ball', () => {
  const J = F([1, 1, 0], [0, 0, 1], [1, 0, 0]);
  const at = (m, p) => applyPoint(m, p);
  nearV(at(motionMatrix(J, jointDofs('revolute'), [90]), [2, 1, 0]), [1, 2, 0], 1e-9, 'a quarter turn about Z through the origin');
  nearV(at(motionMatrix(J, jointDofs('slider'), [3]), [0, 0, 0]), [0, 0, 3]);
  // pin-slot: turned about the pin first, then slid along the slot
  nearV(at(motionMatrix(J, jointDofs('pinslot'), [90, 2]), [2, 1, 0]), [3, 2, 0], 1e-9);
  // planar: slid in the plane, turned about its normal
  nearV(at(motionMatrix(J, jointDofs('planar'), [1, 2, 0]), [1, 1, 0]), [2, 3, 0]);
  // ball: roll innermost, then pitch, then yaw (outermost)
  const ball = motionMatrix(J, jointDofs('ball'), [90, 90, 0]); // pitch 90 about X, then yaw 90 about Z
  nearV(at(ball, [1, 2, 0]), [1, 1, 1], 1e-9, 'pitched up about X (y -> z), the yaw turns what stands on the Z axis about itself');
  // the whole joint: placed, then moved
  const r = jointMove(F([5, 5, 0], [0, 0, -1], [1, 0, 0]), F([0, 0, 1], [0, 0, 1], [1, 0, 0]), { type: 'slider', values: [2] });
  nearV(at(r.m, [5, 5, 0]), [0, 0, 3], 1e-9, 'its origin on the other, then slid 2 along Z');
  assert.deepEqual(holdInLimits(5, -1, 3), { v: 3, held: true });
  assert.deepEqual(holdInLimits(1, null, null), { v: 1, held: false });
  assert.equal(holdInLimits(0, 2, 1).reversed, true);
  nearV(frameMatrix(J).slice(12, 15), [1, 1, 0]);
});

// ------------------------------------------------------------------ the kernel
const XY = ORIGIN_FRAMES.XY;
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const plate = (id, w, h, t, { x0 = 0, y0 = 0, z0 = 0, holes = [] } = {}) => ({
  id, type: 'extrude', comp: null, op: 'new', profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h, x0, y0), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }],
  mode: 'one', ext1: 'distance', d1: t,
});
const newComp = (id, name, bodies) => ({ id, type: 'component', parent: null, comp: null, comps: [{ name, bodies }] });

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
const ok = (st) => assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => `${x.status}: ${x.message}`)));
const box = async (index, id) => { const b = (await handlers.massProps({ index, bodyId: id })).bbox; return [...b.min, ...b.max]; };
const sameBox = (got, want, tol = 1e-6, what = '') => want.forEach((v, k) => near(got[k], v, tol, `${what}[${k}] `));
/** A face of a body by its normal (a flat face) at the step index. */
const faceBy = async (index, bodyId, n) => (await handlers.topoSigs({ index, bodyId })).faces.findIndex((f) => f.t === 'PLANE' && f.n && Math.abs(f.n[0] - n[0]) + Math.abs(f.n[1] - n[1]) + Math.abs(f.n[2] - n[2]) < 1e-6);
const snapOn = async (index, bodyId, n, p) => (await handlers.jointSnap({ index, bodyId, kind: 'face', i: await faceBy(index, bodyId, n), p })).snap;

// base B: 6 x 6 x 1 at the origin; block K: 2 x 1 x 2 at x 10 (its bottom face's centre is (11, 0.5, 0))
const setup = () => [plate('b', 6, 6, 1), plate('k', 2, 1, 2, { x0: 10 }), newComp('cb', 'Base', ['b']), newComp('ck', 'Block', ['k'])];
async function jointed(extra = {}, after = []) {
  const feats = setup();
  await run(feats);
  const i = feats.length - 1;
  const o1 = await snapOn(i, 'k', [0, 0, -1], [11, 0.5, 0]);
  const o2 = await snapOn(i, 'b', [0, 0, 1], [3, 3, 1]);
  const j = { id: 'j', type: 'joint', name: 'Rev1', comp1: 'ck#0', comp2: 'cb#0', o1, o2, motion: 'rigid', choices: {}, angle: 0, offset: [0, 0, 0], flip: false, values: [], limits: [], ...extra };
  feats.push(j, ...after);
  const st = await run(feats);
  return { st, feats, last: feats.length - 1 };
}

test('a rigid joint puts the block\'s bottom on the base\'s top, centre on centre, facing', async () => {
  const { st, last } = await jointed();
  ok(st);
  sameBox(await box(last, 'k'), [2, 2.5, 1, 4, 3.5, 3]);
  sameBox(await box(last, 'b'), [0, 0, 0, 6, 6, 1], 1e-9, 'the base stays');
});

test('Flip, Angle and Offset Z', async () => {
  let r = await jointed({ flip: true });
  ok(r.st);
  sameBox(await box(r.last, 'k'), [2, 2.5, -1, 4, 3.5, 1], 1e-6, 'flipped: its bottom faces up, the block below the face ');
  r = await jointed({ angle: 90, offset: [0, 0, 0.5] });
  ok(r.st);
  sameBox(await box(r.last, 'k'), [2.5, 2, 1.5, 3.5, 4, 3.5], 1e-6, 'turned a quarter about Z and lifted 1/2" ');
});

test('motion: a revolute turns it about the joint\'s Z, a slider slides it; limits hold it', async () => {
  let r = await jointed({ motion: 'revolute', values: [90] });
  ok(r.st);
  sameBox(await box(r.last, 'k'), [2.5, 2, 1, 3.5, 4, 3]);
  r = await jointed({ motion: 'slider', values: [5], limits: [{ min: 0, max: 2 }] });
  assert.equal(r.st[r.last].status, 'warn');
  assert.match(r.st[r.last].message, /Rev1 is past its slide limit \(5\); it stops at 2/);
  sameBox(await box(r.last, 'k'), [2, 2.5, 3, 4, 3.5, 5], 1e-6, 'held at its 2" limit ');
});

test('component 1 rides on component 2: a later move of the base takes the block; a chain follows its joints in any order', async () => {
  const mv = { id: 'm', type: 'move', bodies: [], comps: ['cb#0'], copy: false, translate: [10, 0, 0] };
  let r = await jointed({}, [mv]);
  ok(r.st);
  sameBox(await box(r.last, 'k'), [12, 2.5, 1, 14, 3.5, 3], 1e-6, 'the block went with the base ');
  // a third part L jointed onto the block BEFORE the block is jointed onto the base: it still follows
  const feats = setup();
  feats.push(plate('l', 1, 1, 1, { x0: 20 }), newComp('cl', 'Lid', ['l']));
  await run(feats);
  const i = feats.length - 1;
  const jl = { id: 'jl', type: 'joint', name: 'Rigid1', comp1: 'cl#0', comp2: 'ck#0', o1: await snapOn(i, 'l', [0, 0, -1], [20.5, 0.5, 0]), o2: await snapOn(i, 'k', [0, 0, 1], [11, 0.5, 2]), motion: 'rigid', choices: {}, values: [], limits: [] };
  feats.push(jl);
  await run(feats);
  const i2 = feats.length - 1;
  const jk = { id: 'jk', type: 'joint', name: 'Rev1', comp1: 'ck#0', comp2: 'cb#0', o1: await snapOn(i2, 'k', [0, 0, -1], [11, 0.5, 0]), o2: await snapOn(i2, 'b', [0, 0, 1], [3, 3, 1]), motion: 'revolute', choices: {}, values: [90], limits: [] };
  feats.push(jk);
  const st = await run(feats);
  ok(st);
  const last = feats.length - 1;
  sameBox(await box(last, 'k'), [2.5, 2, 1, 3.5, 4, 3]);
  sameBox(await box(last, 'l'), [2.5, 2.5, 3, 3.5, 3.5, 4], 1e-6, 'the lid rode on the block onto the base and round with it ');
  // a loop is refused: the base put on the block now that the block rides on the base
  const loop = { id: 'jx', type: 'joint', name: 'Rigid2', comp1: 'cb#0', comp2: 'ck#0', o1: jk.o2, o2: jk.o1, motion: 'rigid', choices: {}, values: [], limits: [] };
  const st2 = await handlers.evalFeature({ index: feats.length, feature: loop });
  assert.equal(st2.status, 'error');
  assert.match(st2.message, /already moves with Component 1/);
});

test('snaps: a round edge snaps to its centre, Z out of its face; a face to the nearest of its centre and its edges', async () => {
  const feats = [plate('h', 6, 4, 1, { holes: [{ d: 1, c: [2, 2] }] })];
  await run(feats);
  const sig = await handlers.topoSigs({ index: 0, bodyId: 'h' });
  const top = sig.faces.findIndex((f) => f.t === 'PLANE' && f.n && f.n[2] > 0.99);
  const rim = sig.edges.findIndex((e) => e.cc && Math.abs(e.cc[2] - 1) < 1e-6);
  const e = await handlers.jointSnap({ index: 0, bodyId: 'h', kind: 'edge', i: rim, p: [2.5, 2, 1] });
  assert.equal(e.snap.at, 'center');
  nearV(e.frame.o, [2, 2, 1]); nearV(e.frame.z, [0, 0, 1], 1e-6, 'Z out of the top face ');
  const nearHole = await handlers.jointSnap({ index: 0, bodyId: 'h', kind: 'face', i: top, p: [2.2, 2.1, 1] });
  assert.equal(nearHole.snap.at, 'center', 'on the face near the hole: the hole\'s centre');
  const middle = await handlers.jointSnap({ index: 0, bodyId: 'h', kind: 'face', i: top, p: [3.4, 2.1, 1] });
  assert.equal(middle.snap.at, 'face');
  nearV(middle.frame.o.slice(2), [1]);
  const corner = await handlers.jointSnap({ index: 0, bodyId: 'h', kind: 'face', i: top, p: [5.9, 3.9, 1] });
  assert.equal(corner.snap.at, 'end');
  nearV(corner.frame.o, [6, 4, 1]); nearV(corner.frame.z, [0, 0, 1]);
});

test('as built: nothing moves into place; the motion turns it about component 2\'s joint origin', async () => {
  const feats = setup();
  await run(feats);
  const i = feats.length - 1;
  const o2 = await snapOn(i, 'k', [0, 0, -1], [11, 0.5, 0]);
  feats.push({ id: 'ab', type: 'joint', name: 'Rev1', comp1: 'ck#0', comp2: 'cb#0', o1: null, o2, motion: 'revolute', choices: {}, values: [180], limits: [], asBuilt: true });
  const st = await run(feats);
  ok(st);
  // about the block's own bottom centre (11, 0.5, 0), Z down (its face's normal): a half turn keeps its footprint
  sameBox(await box(feats.length - 1, 'k'), [10, 0, 0, 12, 1, 2]);
});

test('as built keeps its pose: made after a revolute joint, it follows when that joint turns', async () => {
  // the block on the base by Rev1 (at 0), then a lid as built onto the block where it stands
  const feats = setup();
  feats.push(plate('l', 1, 1, 1, { x0: -5, y0: 0 }), newComp('cl', 'Lid', ['l']));
  await run(feats);
  const i = feats.length - 1;
  const rev = { id: 'jr', type: 'joint', name: 'Rev1', comp1: 'ck#0', comp2: 'cb#0', o1: await snapOn(i, 'k', [0, 0, -1], [11, 0.5, 0]), o2: await snapOn(i, 'b', [0, 0, 1], [3, 3, 1]), motion: 'revolute', choices: {}, values: [0], limits: [] };
  feats.push(rev);
  ok(await run(feats));
  const iRev = feats.length - 1;
  const rel = await handlers.jointRel({ index: iRev, comp1: 'cl#0', comp2: 'ck#0' });
  const ab = { id: 'ja', type: 'joint', name: 'Rigid1', comp1: 'cl#0', comp2: 'ck#0', o1: null, o2: await snapOn(iRev, 'l', [0, 0, 1], [-4.5, 0.5, 1]), motion: 'rigid', choices: {}, values: [], limits: [], asBuilt: true, rel };
  feats.push(ab);
  ok(await run(feats));
  sameBox(await box(feats.length - 1, 'l'), [-5, 0, 0, -4, 1, 1], 1e-9, 'made: nothing moves ');
  // Rev1 turned a quarter: the lid turns with the block about the base's centre (3, 3)
  rev.values = [90];
  ok(await run(feats));
  // (its centre (-4.5, 0.5) a quarter turn about (3, 3): (5.5, -4.5))
  sameBox(await box(feats.length - 1, 'l'), [5, -5, 0, 6, -4, 1], 1e-6, 'the lid went round with the block ');
  // an older joint with no kept pose moves nothing
  delete ab.rel;
  ok(await run(feats));
  sameBox(await box(feats.length - 1, 'l'), [-5, 0, 0, -4, 1, 1], 1e-9);
});

test('the line a joint\'s motion turns about, where component 2 stands at the end', async () => {
  const mv = { id: 'm', type: 'move', bodies: [], comps: ['cb#0'], copy: false, translate: [10, 0, 0] };
  const { st, feats } = await jointed({ motion: 'cylindrical', choices: { axis: 'Z' }, values: [30, 1] }, [mv]);
  ok(st);
  const j = feats.find((f) => f.id === 'j');
  const at = feats.indexOf(j);
  let l = await handlers.jointAxisLine({ index: at, joint: j, dof: 0 });
  nearV(l.o, [3, 3, 2], 1e-9, 'through the base\'s top centre, slid 1 up ');
  nearV(l.d, [0, 0, 1]);
  l = await handlers.jointAxisLine({ index: at, joint: j, dof: 0, end: feats.length - 1 });
  nearV(l.o, [13, 3, 2], 1e-9, 'the base moved 10 along X since: the line too ');
  assert.throws(() => handlers.jointAxisLine({ index: at, joint: j, dof: 5 }), /no motion 6/);
});

test('a part jointed onto a component inside component 1 moves with it', async () => {
  // the block's component holds a sub-component Pin; a lid jointed onto the pin rides along when the block turns
  const feats = setup();
  feats.push(plate('p', 1, 1, 1, { x0: 10, y0: 3 }), { id: 'cp', type: 'component', parent: 'ck#0', comp: null, comps: [{ name: 'Pin', bodies: ['p'] }] });
  feats.push(plate('l', 1, 1, 1, { x0: 30 }), newComp('cl', 'Lid', ['l']));
  await run(feats);
  const i = feats.length - 1;
  feats.push({ id: 'jl', type: 'joint', name: 'Rigid1', comp1: 'cl#0', comp2: 'cp#0', o1: await snapOn(i, 'l', [0, 0, -1], [30.5, 0.5, 0]), o2: await snapOn(i, 'p', [0, 0, 1], [10.5, 3.5, 1]), motion: 'rigid', choices: {}, values: [], limits: [] });
  const st0 = await run(feats);
  ok(st0);
  const lid0 = await box(feats.length - 1, 'l');
  sameBox(lid0, [10, 3, 1, 11, 4, 2], 1e-6, 'the lid on the pin ');
  const mv = { id: 'm', type: 'move', bodies: [], comps: ['ck#0'], copy: false, translate: [0, 0, 5] };
  feats.push(mv);
  ok(await run(feats));
  sameBox(await box(feats.length - 1, 'l'), [10, 3, 6, 11, 4, 7], 1e-6, 'moving the block takes the pin and the lid on it ');
});
