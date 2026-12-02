// References made on a part a slider has moved (0.15.2): a sketch on the face of a lever a machine axis has turned, and a
// fillet on one of its edges, are found again wherever the axis turns the lever later. The reference carries the move it
// was made in (pm); the sketch's frame rides on the lever. Before, the face was looked for where it stood when the
// sketch was made: "Sketch plane: A referenced face was lost" once the lever had turned far enough.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers, __shapeForTests } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES, volumeOf } from '../src/kernel/occ.js';
import { rotation, applyPoint, applyDir } from '../src/kernel/xform.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
// a lever 1 wide, 4 long (along Y), 1/2 thick, turned about the X axis (it tips up)
const lever = { id: 'lever', type: 'extrude', profiles: [{ frame: XY, region: rect(1, 4) }], mode: 'one', ext1: 'distance', d1: 0.5, op: 'new' };
const turn = (deg) => ({ id: 'turn', type: 'maxis', name: 'TURN', bodies: ['lever'], kind: 'rotary', axis: { kind: 'origin', name: 'X' }, pos: deg, min: null, max: null });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const nearV = (a, b, tol = 1e-6) => a.forEach((x, i) => near(x, b[i], tol));

async function run(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}
/** The lever's top face (its normal the lever's +Z) in the state after feature `index`, with the move it stands in. */
function topFace(index, deg) {
  const up = applyDir(rotation([0, 0, 0], [1, 0, 0], deg), [0, 0, 1]);
  const { faces } = handlers.topoSigs({ index, bodyId: 'lever' });
  const i = faces.findIndex((f) => f.t === 'PLANE' && f.n && f.n[0] * up[0] + f.n[1] * up[1] + f.n[2] * up[2] > 0.9999);
  assert.ok(i >= 0, 'the top face');
  return { i, ...handlers.sig({ index, bodyId: 'lever', kind: 'face', i }) };
}

test('a sketch on a turned lever\'s face rides on the lever wherever the axis turns it', async () => {
  // made with the lever turned 30 degrees
  await run([lever, turn(30)]);
  const top = topFace(1, 30);
  assert.ok(Array.isArray(top.pm) && top.pm.length === 16, 'the reference carries the move it was made in');
  const plane = { kind: 'face', ref: { kind: 'face', body: 'lever', sig: top.sig, pm: top.pm } };
  const F30 = handlers.frame({ index: 2, plane }).frame;
  // a 1/4 square pocket 1/8 deep, at (1/4, 1) .. (1/2, 1 1/4) of the sketch
  const pocket = (frame) => ({ id: 'pocket', type: 'extrude', profiles: [{ frame, region: rect(0.25, 0.25, 0.25, 1) }], mode: 'one', ext1: 'distance', d1: -0.125, op: 'cut' });
  let out = await run([lever, turn(30), pocket(F30)]);
  assert.equal(out[2].status, 'ok', out[2].message);
  near(volumeOf(__shapeForTests(2, 'lever')), 2 - 0.25 * 0.25 * 0.125);
  // an open pocket: the top face has its opening, and no skin is left over it (a frame from the rounded signature sat a
  // hair under the tilted face and closed the pocket in)
  const tops = handlers.topoSigs({ index: 2, bodyId: 'lever' }).faces.filter((f) => f.t === 'PLANE' && Math.abs(f.a - 3.9375) < 1e-6);
  assert.equal(tops.length, 1, 'the top face with the pocket opening');
  const at30 = handlers.topoSigs({ index: 2, bodyId: 'lever' }).faces.filter((f) => f.t === 'PLANE' && Math.abs(f.a - 0.0625) < 1e-6).map((f) => f.c);
  for (const deg of [0, 75, 120, -40]) {
    // the slider turns the lever: the sketch's plane is found again, its frame moved with the lever
    await run([lever, turn(deg)]);
    const F = handlers.frame({ index: 2, plane }).frame;
    const R = rotation([0, 0, 0], [1, 0, 0], deg - 30);
    nearV(F.o, applyPoint(R, F30.o)); nearV(F.x, applyDir(R, F30.x)); nearV(F.y, applyDir(R, F30.y)); nearV(F.n, applyDir(R, F30.n));
    out = await run([lever, turn(deg), pocket(F)]);
    assert.equal(out[2].status, 'ok', `${deg} deg: ${out[2].message}`);
    near(volumeOf(__shapeForTests(2, 'lever')), 2 - 0.25 * 0.25 * 0.125);
    // the pocket's floor is in the same place on the lever (turned back to 30, it is where it was)
    const floors = handlers.topoSigs({ index: 2, bodyId: 'lever' }).faces.filter((f) => f.t === 'PLANE' && Math.abs(f.a - 0.0625) < 1e-6).map((f) => applyPoint(rotation([0, 0, 0], [1, 0, 0], 30 - deg), f.c));
    assert.equal(floors.length, at30.length);
    floors.forEach((c, k) => nearV(c, at30[k], 1e-5));
  }
});

test('a reference made without the move (an older design) keeps the frame it always had', async () => {
  await run([lever, turn(30)]);
  const top = topFace(1, 30);
  const old = handlers.frame({ index: 2, plane: { kind: 'face', ref: { kind: 'face', body: 'lever', sig: top.sig } } }).frame;
  // the plain face frame (origin from the world origin, x along a world axis), as 0.15.1 gave it
  assert.ok(Math.abs(old.n[1] + Math.sin(Math.PI / 6)) < 1e-6 && Math.abs(old.n[2] - Math.cos(Math.PI / 6)) < 1e-6);
  // and a pocket from it is open too (the frame is the face's exact plane)
  const out = await run([lever, turn(30), { id: 'pocket', type: 'extrude', profiles: [{ frame: old, region: rect(0.25, 0.25, 0.25, 1) }], mode: 'one', ext1: 'distance', d1: -0.125, op: 'cut' }]);
  assert.equal(out[2].status, 'ok', out[2].message);
  assert.equal(handlers.topoSigs({ index: 2, bodyId: 'lever' }).faces.filter((f) => f.t === 'PLANE' && Math.abs(f.a - 0.0625) < 1e-6).length, 1, 'one pocket floor, no skin');
  // a lever that never moved gives no move with its references
  await run([lever]);
  const plain = handlers.sig({ index: 0, bodyId: 'lever', kind: 'face', i: 0 });
  assert.equal(plain.pm, undefined);
  // the drawing's as-made signatures carry none either
  await run([lever, turn(30)]);
  assert.equal(handlers.sig({ index: 1, bodyId: 'lever', kind: 'face', i: top.i, made: true }).pm, undefined);
});

test('a fillet on an edge of the turned lever holds when the axis turns the lever on', async () => {
  await run([lever, turn(30)]);
  const { edges } = handlers.topoSigs({ index: 1, bodyId: 'lever' });
  // the far end's top edge (along X, at the lever's tip)
  const tip = applyPoint(rotation([0, 0, 0], [1, 0, 0], 30), [0.5, 4, 0.5]);
  const i = edges.findIndex((e) => e.t === 'LINE' && Math.hypot(e.m[0] - tip[0], e.m[1] - tip[1], e.m[2] - tip[2]) < 1e-6);
  assert.ok(i >= 0, 'the tip edge');
  const s = handlers.sig({ index: 1, bodyId: 'lever', kind: 'edge', i });
  const fillet = { id: 'round', type: 'fillet', edges: [{ kind: 'edge', body: 'lever', sig: s.sig, pm: s.pm }], r: 0.125 };
  const v30 = (await run([lever, turn(30), fillet]))[2];
  assert.equal(v30.status, 'ok', v30.message);
  const vol = volumeOf(__shapeForTests(2, 'lever'));
  for (const deg of [0, 100, -60]) {
    const out = await run([lever, turn(deg), fillet]);
    assert.equal(out[2].status, 'ok', `${deg} deg: ${out[2].message}`);
    near(volumeOf(__shapeForTests(2, 'lever')), vol, 1e-6);
  }
});

test('a boss joined onto the turned lever keeps its pose, and a reference made with the axis at home follows it out', async () => {
  // made with the lever at home (the axis holds it: its move is the identity), then turned
  await run([lever, turn(0)]);
  const top0 = topFace(1, 0);
  assert.ok(Array.isArray(top0.pm), 'a part the axis holds at home still carries its move');
  const plane = { kind: 'face', ref: { kind: 'face', body: 'lever', sig: top0.sig, pm: top0.pm } };
  const F0 = handlers.frame({ index: 2, plane }).frame;
  // a 1/4 square boss 1/4 tall joined onto the top, at (1/4, 3) .. (1/2, 3 1/4)
  const boss = (frame) => ({ id: 'boss', type: 'extrude', profiles: [{ frame, region: rect(0.25, 0.25, 0.25, 3) }], mode: 'one', ext1: 'distance', d1: 0.25, op: 'join' });
  for (const deg of [0, 50, -80]) {
    await run([lever, turn(deg)]);
    const F = handlers.frame({ index: 2, plane }).frame;
    const R = rotation([0, 0, 0], [1, 0, 0], deg);
    nearV(F.o, applyPoint(R, F0.o)); nearV(F.n, applyDir(R, F0.n));
    const out = await run([lever, turn(deg), boss(F)]);
    assert.equal(out[2].status, 'ok', `${deg} deg: ${out[2].message}`);
    near(volumeOf(__shapeForTests(2, 'lever')), 2 + 0.25 * 0.25 * 0.25);
    // the joined lever is still held by the axis: what is picked on it next carries the move
    const s = handlers.sig({ index: 2, bodyId: 'lever', kind: 'face', i: 0 });
    assert.ok(Array.isArray(s.pm), `${deg} deg: the joined body keeps its pose`);
    // its as-made shape is the lever with the boss standing up from the top at home
    const made = handlers.sig({ index: 2, bodyId: 'lever', kind: 'face', i: 0, made: true });
    assert.ok(made.sig, 'as made');
    const { faces } = handlers.topoSigs({ index: 2, bodyId: 'lever' });
    const bossTop = faces.find((f) => f.t === 'PLANE' && Math.abs(f.a - 0.0625) < 1e-6 && f.n[0] * F.n[0] + f.n[1] * F.n[1] + f.n[2] * F.n[2] > 0.9999);
    assert.ok(bossTop, `${deg} deg: the boss top faces the lever's way`);
    nearV(applyPoint(rotation([0, 0, 0], [1, 0, 0], -deg), bossTop.c), [0.375, 3.125, 0.75], 1e-5);
  }
});

test('a revolve whose profile crosses its axis fails in words', async () => {
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: { id: 'rev', type: 'revolve', profiles: [{ frame: XY, region: rect(2, 1, -1, 0) }], axis: { kind: 'line', o: [0, 0, 0], d: [0, 1, 0] }, mode: 'full', angle1: 360, op: 'new' } });
  assert.equal(r.status, 'error');
  assert.doesNotMatch(r.message, /WebAssembly|Exception|\d{5,}/, r.message);
  assert.match(r.message, /^Revolve/, r.message);
});
