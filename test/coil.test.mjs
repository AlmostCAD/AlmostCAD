// Coil (CREATE > Coil) in the kernel: a spring (round wire, new body), the section Inside / On Center / Outside the
// diameter, the three ways to give its size (revolutions + height, revolutions + pitch, height + pitch), left hand as
// the mirror of right hand, a taper, an Acme screw joined onto a rod, a helical slot cut through a tube, and the
// errors that keep a coil from running into itself or its axis. Volumes against Pappus: turns x 2π x r̄ x area.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers, __shapeForTests } from '../src/kernel/engine.js';
import { R } from '../src/kernel/occ.js';
import { coilSection, coilDepth } from '../src/kernel/features/solid.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const Z = { kind: 'origin', name: 'Z' };
const coil = (o) => ({ id: 'c', type: 'coil', axis: Z, mode: 'revPitch', diameter: 1.5, revs: 4, height: 2, pitch: 0.3, taper: 0, size: 0.125, offset: 0, section: 'circle', position: 'center', lefthand: false, op: 'new', ...o });
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const props = async (index, id) => handlers.massProps({ index, bodyId: id });
const cyl = (id, r, h, z0 = 0, op = 'new') => ({ id, type: 'primitive', shape: 'cylinder', frame: { o: [0, 0, z0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, r, h, center: [0, 0], op });

test('a spring: round wire on center, revolutions and pitch; its volume and height', async () => {
  const st = await run([coil()]);
  assert.equal(st[0].status, 'ok', st[0].message);
  const p = await props(0, 'c');
  near(p.volume, 4 * 2 * Math.PI * 0.75 * Math.PI * 0.0625 ** 2, 2e-4, 'volume: ');
  near(p.bbox.min[2], -0.0625, 1e-3); near(p.bbox.max[2], 4 * 0.3 + 0.0625, 1e-3);
  near(p.bbox.max[0], 0.75 + 0.0625, 2e-3, 'outer radius: ');
});

test('section position: inside, on center and outside the diameter', async () => {
  for (const [pos, rOut] of [['inside', 0.75], ['center', 0.8125], ['outside', 0.875]]) {
    await run([coil({ section: 'square', position: pos, revs: 2 })]);
    const p = await props(0, 'c');
    near(Math.max(p.bbox.max[0], p.bbox.max[1], -p.bbox.min[0], -p.bbox.min[1]), rOut, 3e-3, `${pos}: `);
    // the square's centre at r̄: volume = turns x 2π r̄ x side²
    near(p.volume, 2 * 2 * Math.PI * (rOut - 0.0625) * 0.125 ** 2, 3e-4, `${pos} volume: `);
  }
});

test('the three ways to give its size', async () => {
  const h = async (o) => { await run([coil({ section: 'square', ...o })]); return (await props(0, 'c')).bbox.max[2]; };
  near(await h({ mode: 'revHeight', revs: 4, height: 2 }), 2 + 0.0625, 2e-3, 'revs + height: ');
  near(await h({ mode: 'revPitch', revs: 3, pitch: 0.4 }), 1.2 + 0.0625, 2e-3, 'revs + pitch: ');
  near(await h({ mode: 'heightPitch', height: 1.5, pitch: 0.25 }), 1.5 + 0.0625, 2e-3, 'height + pitch: ');
});

test('left hand is the mirror of right hand', async () => {
  await run([coil({ section: 'square', revs: 2 })]);
  const right = __shapeForTests(0, 'c').clone();
  await run([coil({ section: 'square', revs: 2, lefthand: true })]);
  const left = __shapeForTests(0, 'c');
  const v = R.measureShapeVolumeProperties(left).volume;
  const overlapSame = R.measureShapeVolumeProperties(left.intersect(right)).volume;
  assert.ok(overlapSame < 0.6 * v, `left differs from right (${overlapSame} of ${v})`);
  // the start lies toward the frame's x (Y for the Z axis): the mirror through the plane of the axis and the start
  const mirrored = right.mirror([1, 0, 0], [0, 0, 0]);
  near(R.measureShapeVolumeProperties(left.intersect(mirrored)).volume, v, 2e-3 * v, 'left = right mirrored: ');
});

test('a taper widens it as it rises', async () => {
  await run([coil({ section: 'square', revs: 3, pitch: 0.4, taper: 10 })]);
  const p = await props(0, 'c');
  const top = 0.875 + 1.2 * Math.tan(10 * Math.PI / 180);
  assert.ok(p.bbox.max[0] > 0.9 && p.bbox.max[0] <= top + 0.01, `wider at the top (${p.bbox.max[0]})`);
  const st = await run([coil({ section: 'square', revs: 10, pitch: 0.4, taper: -45 })]);
  assert.equal(st[0].status, 'error');
  assert.match(st[0].message, /taper runs the coil into its axis/);
});

test('an Acme screw: the thread joined onto a rod; a helical slot cut through a tube', async () => {
  // 1/2" rod, 10 threads per inch: depth half the pitch, outside the rod's diameter
  const st = await run([cyl('rod', 0.25, 1.4, -0.2), coil({ diameter: 0.5, mode: 'revPitch', revs: 4, pitch: 0.1, section: 'acme', size: 0.05, position: 'outside', op: 'join', targets: ['rod'] })]);
  assert.deepEqual(st.map((s) => s.status), ['ok', 'ok'], st[1].message);
  const rod = Math.PI * 0.25 ** 2 * 1.4;
  const tipW = 0.3707 * 0.1, baseW = tipW + 2 * 0.05 * Math.tan(14.5 * Math.PI / 180);
  const area = (tipW + baseW) / 2 * 0.05;
  const rbar = 0.25 + 0.05 * (baseW + 2 * tipW) / (3 * (baseW + tipW)); // trapezoid centroid from the root
  const p = await props(1, 'rod');
  near(p.volume, rod + 4 * 2 * Math.PI * rbar * area, 3e-4, 'rod + thread: ');
  near(p.bbox.max[0], 0.3, 2e-3, 'the thread stands half the pitch proud: ');
  // the tube 2" OD x 1/8" wall: a square slot through its wall, one turn over 2 1/2"
  const tube = [cyl('t', 1, 3), cyl('h', 0.875, 3, 0, 'cut')];
  const st2 = await run([...tube, coil({ diameter: 2, mode: 'revHeight', revs: 1, height: 2.5, section: 'square', size: 0.25, position: 'inside', offset: 0.25, op: 'cut' })]);
  assert.deepEqual(st2.map((s) => s.status), ['ok', 'ok', 'ok'], st2[2].message);
  const v0 = Math.PI * (1 - 0.875 ** 2) * 3;
  near((await props(2, 't')).volume, v0 - 2 * Math.PI * (1 - 0.0625) * 0.25 * 0.125, 3e-3, 'tube less the slot: ');
});

test('what keeps a coil from running into itself or its axis', async () => {
  let st = await run([coil({ section: 'circle', size: 0.4, pitch: 0.3 })]);
  assert.equal(st[0].status, 'error');
  assert.match(st[0].message, /The pitch \(0\.3\) is not more than the section is wide \(0\.4\): the turns would run into each other/);
  st = await run([coil({ diameter: 0.2, size: 0.15, position: 'inside', pitch: 0.5 })]);
  assert.match(st[0].message, /The section reaches the axis/);
  st = await run([coil({ revs: 0 })]);
  assert.match(st[0].message, /Revolutions: more than zero/);
  st = await run([coil({ revs: 1000, pitch: 0.2 })]);
  assert.match(st[0].message, /1000 revolutions is more than a coil can have here/);
  // the Acme form: crest flat 0.3707 p, 29° included
  const s = coilSection('acme', 0.05, 0.1, 0.25, 0.3);
  near(s.poly[1][1] * -2, 0.03707, 1e-9);
  near(s.width, 0.03707 + 0.1 * Math.tan(14.5 * Math.PI / 180), 1e-9);
  near(coilDepth('triangle', 0.2), 0.2 * Math.sqrt(3) / 2, 1e-12);
  assert.deepEqual(coilSection('triangleIn', 0.2, 1, 1, 1.1732).poly.map((q) => q[0]), [1.1732, 1.1732, 1], 'an inside triangle points inward');
});

test('a coil in a bore: teeth joined to the wall, a groove cut in it, a round wire against it (no shared faces left)', async () => {
  // a nut: 2" across, a 1" bore, 3" long; the coil 1" across in the bore, 5 turns of 0.2 pitch, 1" up
  const nut = [cyl('t', 1, 3), cyl('h', 0.5, 3, 0, 'cut')];
  const v0 = Math.PI * (1 - 0.25) * 3;
  const inBore = (o) => coil({ diameter: 1, mode: 'revPitch', revs: 5, pitch: 0.2, size: 0.08, offset: 1, op: 'join', targets: ['t'], ...o });
  // square teeth inside the bore (their outer side on the wall): the nut gains exactly the teeth
  let st = await run([...nut, inBore({ section: 'square', position: 'inside' })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 't')).volume, v0 + 5 * 2 * Math.PI * 0.46 * 0.08 ** 2, 2e-4, 'square teeth: ');
  // an internal Acme thread (its base on the wall, the point inward): the teeth, one body
  st = await run([...nut, inBore({ section: 'acmeIn', position: 'inside' })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const p = await props(2, 't');
  assert.ok(p.volume > v0 + 0.09 && p.volume < v0 + 0.12, `acme teeth: ${p.volume - v0}`);
  // a square groove cut into the wall from the bore (its inner side on the bore): exactly the groove comes out
  st = await run([...nut, inBore({ section: 'square', position: 'outside', op: 'cut' })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  near((await props(2, 't')).volume, v0 - 5 * 2 * Math.PI * 0.54 * 0.08 ** 2, 2e-4, 'square groove: ');
  // a round wire against the wall (Inside, join) comes back (it used to hang), joined to the nut
  st = await run([...nut, inBore({ section: 'circle', position: 'inside' })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  assert.ok((await props(2, 't')).volume > v0 + 0.06, 'the wire joined');
  // a thread "joined" where the body already is (inside the wall) changes nothing
  st = await run([...nut, inBore({ section: 'acme', position: 'outside' })]);
  near((await props(2, 't')).volume, v0, 1e-6, 'buried: ');
});

test('a long screw: hundreds of turns keep their shape', async () => {
  const tip = 0.3707 * 0.1, base = tip + 2 * 0.04 * Math.tan(14.5 * Math.PI / 180), area = (tip + base) / 2 * 0.04;
  const rbar = 0.5 + 0.04 * (base + 2 * tip) / (3 * (base + tip));
  for (const turns of [160, 200]) {
    const st = await run([coil({ diameter: 1, mode: 'revPitch', revs: turns, pitch: 0.1, section: 'acme', size: 0.04, position: 'outside' })]);
    assert.equal(st[0].status, 'ok', `${turns} turns: ${st[0].message}`);
    near((await props(0, 'c')).volume, turns * 2 * Math.PI * rbar * area, 1e-3 * turns * 2 * Math.PI * rbar * area, `${turns} turns: `);
  }
});

test('a rod\'s round face as the axis: the coil runs along the rod from where it starts; a coil touching nothing says so', async () => {
  // a 1/2" rod standing on z = 1 to 4
  await run([cyl('rod', 0.25, 3, 1)]);
  const faces = handlers.topoSigs({ index: 0, bodyId: 'rod' }).faces;
  const fi = faces.findIndex((g) => g.t === 'CYLINDRE');
  const sig = handlers.sig({ index: 0, bodyId: 'rod', kind: 'face', i: fi }).sig;
  const axis = { kind: 'face', body: 'rod', sig };
  let st = await run([cyl('rod', 0.25, 3, 1), coil({ axis, diameter: 0.5, mode: 'revPitch', revs: 10, pitch: 0.1, section: 'acme', size: 0.05, position: 'outside', op: 'join', targets: ['rod'] })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const pr = await props(1, 'rod');
  // on the rod: from one end of its face along it (half the section past that end)
  assert.ok(pr.bbox.min[2] > 1 - 0.05 && pr.bbox.max[2] < 4 + 0.05, `along the rod (${pr.bbox.min[2]} .. ${pr.bbox.max[2]})`);
  near(pr.bbox.max[0], 0.3, 2e-3, 'the thread stands proud: ');
  // joined: the rod gained the thread (10 turns of it)
  assert.ok(pr.volume > Math.PI * 0.0625 * 3 + 0.02, `the thread joined (${pr.volume})`);
  // a spring joined to a body it does not touch: made a body of its own, and the feature says so
  st = await run([cyl('rod', 0.25, 3, 1), coil({ diameter: 3, mode: 'revPitch', revs: 2, pitch: 0.3, op: 'join' })]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /touches no body/);
});
