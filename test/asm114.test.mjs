// (0.113.0 c114j) Assembly upgrades in the kernel: a Rigid Group moves its components as one (a joint on one takes the
// other; a joint between two of them is refused), the Tangent constraint (a cylinder laid on a flat face, a cylinder
// against a cylinder outside and inside, a sphere on a face), the Center constraint (a block between two walls, two
// midplanes lined up), with offsets held in their limits; a Joint Origin of its own that moves with its component and
// that a joint snaps to; a linked design's bodies read from STEP into a component of their own, moved but never changed
// while linked (and changed once the link is broken); Interference's overlap solids and coincident faces; the contact
// sets' overlap check; the pure math of both constraints.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { tangentMove, centerMove, tangentGap, moveGeom, turnOnto } from '../src/kernel/asm114math.js';
import { applyPoint, applyDir } from '../src/kernel/xform.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const nearV = (a, b, tol = 1e-6, what = '') => a.forEach((v, k) => near(v, b[k], tol, `${what}[${k}] `));
const XY = ORIGIN_FRAMES.XY;
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const plate = (id, w, h, t, { x0 = 0, y0 = 0, z0 = 0 } = {}) => ({
  id, type: 'extrude', comp: null, op: 'new', profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h, x0, y0), holes: [] } }],
  mode: 'one', ext1: 'distance', d1: t,
});
const cyl = (id, r, h, c) => ({ id, type: 'primitive', shape: 'cylinder', comp: null, plane: null, r, h, center: c, op: 'new', w: 0, l: 0, p0: [0, 0] });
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
const faceIdx = async (index, bodyId, pred) => (await handlers.topoSigs({ index, bodyId })).faces.findIndex(pred);
const flat = (n) => (f) => f.t === 'PLANE' && f.n && Math.abs(f.n[0] - n[0]) + Math.abs(f.n[1] - n[1]) + Math.abs(f.n[2] - n[2]) < 1e-6;
const roundF = (f) => f.t === 'CYLINDRE';
const faceRef = async (index, body, pred) => ({ kind: 'face', body, index: await faceIdx(index, body, pred) });

// ------------------------------------------------------------------ the math
test('the math: tangent and center moves', () => {
  const plane = { kind: 'plane', p: [0, 0, 1], n: [0, 0, 1] };
  // an upright cylinder of radius 1/2 above the plane: laid down (its axis in the plane's direction), its side on the face
  const c = { kind: 'cyl', p: [5, 0, 4], d: [0, 0, 1], r: 0.5 };
  let r = tangentMove(c, plane);
  let g = moveGeom(r.m, c);
  near(Math.abs(g.d[2]), 0, 1e-9, 'axis square to the normal ');
  near(tangentGap(g, plane), 0, 1e-9, 'touching ');
  near(g.p[2], 1.5, 1e-9);
  r = tangentMove(c, plane, { offset: 0.25, flip: true });
  g = moveGeom(r.m, c);
  near(g.p[2], 1 - 0.75, 1e-9, 'flipped: under the face, 1/4 off ');
  // two cylinders: outside then inside
  const c2 = { kind: 'cyl', p: [0, 0, 0], d: [0, 1, 0], r: 2 };
  const c1 = { kind: 'cyl', p: [3, 5, 4], d: [0.1, 1, 0], r: 0.5 };
  g = moveGeom(tangentMove(c1, c2).m, c1);
  nearV(g.d.map(Math.abs), [0, 1, 0], 1e-9, 'parallel ');
  near(tangentGap(g, c2), 0, 1e-9);
  g = moveGeom(tangentMove(c1, c2, { flip: true }).m, c1);
  near(Math.hypot(g.p[0], g.p[2]), 1.5, 1e-9, 'inside: 2 - 1/2 from the axis ');
  // a sphere on a face
  const s = { kind: 'sphere', p: [1, 1, 9], r: 1 };
  g = moveGeom(tangentMove(s, plane).m, s);
  nearV(g.p, [1, 1, 2], 1e-9);
  assert.throws(() => tangentMove(plane, plane), /round face/);
  // center: a point between two walls x = 0 and x = 4 -> x = 2 (+ offset)
  const w1 = { kind: 'plane', p: [0, 0, 0], n: [1, 0, 0] }, w2 = { kind: 'plane', p: [4, 2, 0], n: [-1, 0, 0] };
  const pt = { kind: 'plane', p: [9, 1, 1], n: [0, 0, 1] };
  let m = centerMove([pt], [w1, w2]).m;
  nearV(applyPoint(m, pt.p), [2, 1, 1], 1e-9);
  m = centerMove([pt], [w1, w2], { offset: 0.5 }).m;
  near(applyPoint(m, pt.p)[0], 2.5, 1e-9);
  // two midplanes, one turned: lined up
  const a = { kind: 'plane', p: [10, 0, 0], n: [0, 1, 0] }, b = { kind: 'plane', p: [10, 2, 0], n: [0, -1, 0] };
  m = centerMove([a, b], [w1, w2]).m;
  nearV(applyDir(m, [0, 1, 0]).map(Math.abs), [1, 0, 0], 1e-9, 'its faces turned parallel to the walls ');
  near(applyPoint(m, [10, 1, 0])[0], 2, 1e-9, 'its midplane on theirs ');
  assert.throws(() => centerMove([pt], [w1, { kind: 'plane', p: [4, 0, 0], n: [0, 1, 0] }]), /parallel/);
  nearV(applyDir(turnOnto([0, 0, 0], [1, 0, 0], [-1, 0, 0]), [1, 0, 0]), [-1, 0, 0], 1e-9, 'a half turn ');
});

// ------------------------------------------------------------------ rigid groups
// base B: 6 x 6 x 1; block K: 2 x 1 x 2 at x 10; post P: 1 x 1 x 1 at x 20
const setup = () => [plate('b', 6, 6, 1), plate('k', 2, 1, 2, { x0: 10 }), plate('p', 1, 1, 1, { x0: 20 }), newComp('cb', 'Base', ['b']), newComp('ck', 'Block', ['k']), newComp('cp', 'Post', ['p'])];

test('a rigid group: Move/Copy of one moves the other, a joint between two of them is refused, a joint on one takes both', async () => {
  const feats = [...setup(), { id: 'g', type: 'rigidgroup', comps: ['ck#0', 'cp#0'] }, { id: 'm', type: 'move', bodies: [], comps: ['ck#0'], copy: false, translate: [0, 5, 0] }];
  let st = await run(feats);
  ok(st);
  sameBox(await box(feats.length - 1, 'p'), [20, 5, 0, 21, 6, 1], 1e-9, 'the post went with the block ');
  sameBox(await box(feats.length - 1, 'b'), [0, 0, 0, 6, 6, 1], 1e-9, 'the base stays ');
  // a joint from the block onto the post: they are one already
  const i = 6;
  const o1 = (await handlers.jointSnap({ index: i, bodyId: 'k', kind: 'face', i: await faceIdx(i, 'k', flat([0, 0, -1])), p: [11, 0.5, 0] })).snap;
  const o2 = (await handlers.jointSnap({ index: i, bodyId: 'p', kind: 'face', i: await faceIdx(i, 'p', flat([0, 0, 1])), p: [20.5, 0.5, 1] })).snap;
  const o3 = (await handlers.jointSnap({ index: i, bodyId: 'b', kind: 'face', i: await faceIdx(i, 'b', flat([0, 0, 1])), p: [3, 3, 1] })).snap;
  const j = (id, c1, c2, a, b) => ({ id, type: 'joint', name: id, comp1: c1, comp2: c2, o1: a, o2: b, motion: 'rigid', choices: {}, angle: 0, offset: [0, 0, 0], flip: false, values: [], limits: [] });
  st = await run([...setup(), feats[6], j('j1', 'ck#0', 'cp#0', o1, o2)]);
  assert.equal(st[7].status, 'error');
  assert.match(st[7].message, /already moves with Component 1/);
  st = await run([...setup(), feats[6], j('j2', 'ck#0', 'cb#0', o1, o3)]);
  ok(st);
  // the block's bottom on the base's top centre: it moved by (-8, 2.5, 1); the post with it
  sameBox(await box(7, 'k'), [2, 2.5, 1, 4, 3.5, 3]);
  sameBox(await box(7, 'p'), [12, 2.5, 1, 13, 3.5, 2], 1e-6, 'the post kept its place against the block ');
  // two groups sharing a component become one
  st = await run([...setup(), feats[6], { id: 'g2', type: 'rigidgroup', comps: ['cb#0', 'cp#0'] }, { id: 'm', type: 'move', bodies: [], comps: ['cb#0'], copy: false, translate: [0, 0, 3] }]);
  ok(st);
  sameBox(await box(8, 'k'), [10, 0, 3, 12, 1, 5], 1e-9, 'the block too: the groups merged ');
  st = await run([...setup(), { id: 'g', type: 'rigidgroup', comps: ['ck#0'] }]);
  assert.equal(st[6].status, 'error');
  assert.match(st[6].message, /at least two components/);
});

// ------------------------------------------------------------------ Tangent / Center
test('Tangent: a round bar laid on the base\'s top, then with an offset held by its limits', async () => {
  const feats = [plate('b', 6, 6, 1), cyl('c', 0.5, 4, [20, 0]), newComp('cb', 'Base', ['b']), newComp('cc', 'Bar', ['c'])];
  await run(feats);
  const i = 3;
  const g1 = [await faceRef(i, 'c', roundF)], g2 = [await faceRef(i, 'b', flat([0, 0, 1]))];
  const con = (extra) => ({ id: 't', type: 'aconstraint', name: 'Tangent1', ctype: 'tangent', comp1: 'cc#0', comp2: 'cb#0', g1, g2, flip: false, offset: 0, limits: { min: null, max: null }, ...extra });
  let st = await run([...feats, con()]);
  ok(st);
  let b = await box(4, 'c');
  near(b[2], 1, 1e-6, 'its side on the top face ');
  near(b[5] - b[2], 1, 1e-6, 'lying down: one diameter tall ');
  st = await run([...feats, con({ offset: 2, limits: { min: 0, max: 0.5 } })]);
  assert.equal(st[4].status, 'warn');
  assert.match(st[4].message, /past its offset limit \(2\); it stops at 0\.5/);
  b = await box(4, 'c');
  near(b[2], 1.5, 1e-6, 'held at its 1/2" limit ');
  // rides on the base from then on
  st = await run([...feats, con(), { id: 'm', type: 'move', bodies: [], comps: ['cb#0'], copy: false, translate: [0, 0, 10] }]);
  ok(st);
  near((await box(5, 'c'))[2], 11, 1e-6, 'the bar went with the base ');
});

test('Center: a block between two walls of a channel, and offset', async () => {
  // a channel: two walls 1 thick at x 0..1 and x 5..6 in one body each, one component
  const feats = [plate('w1', 1, 4, 3), plate('w2', 1, 4, 3, { x0: 5 }), plate('k', 2, 1, 1, { x0: 20 }), { id: 'cw', type: 'component', parent: null, comp: null, comps: [{ name: 'Channel', bodies: ['w1', 'w2'] }] }, newComp('ck', 'Block', ['k'])];
  await run(feats);
  const i = 4;
  const g2 = [await faceRef(i, 'w1', flat([1, 0, 0])), await faceRef(i, 'w2', flat([-1, 0, 0]))];
  const g1 = [await faceRef(i, 'k', flat([1, 0, 0])), await faceRef(i, 'k', flat([-1, 0, 0]))];
  const con = (extra) => ({ id: 'c', type: 'aconstraint', name: 'Center1', ctype: 'center', comp1: 'ck#0', comp2: 'cw#0', g1, g2, flip: false, offset: 0, limits: { min: null, max: null }, ...extra });
  let st = await run([...feats, con()]);
  ok(st);
  let b = await box(5, 'k');
  near((b[0] + b[3]) / 2, 3, 1e-6, 'its middle on the channel\'s middle ');
  st = await run([...feats, con({ offset: 0.5 })]);
  ok(st);
  b = await box(5, 'k');
  near(Math.abs((b[0] + b[3]) / 2 - 3), 0.5, 1e-6, 'half an inch off the middle ');
  // one face on component 1 (its top) between the walls
  st = await run([...feats, con({ g1: [g1[0]] })]);
  ok(st);
  near((await box(5, 'k'))[3], 3, 1e-6, 'its right face on the middle ');
  st = await run([...feats, con({ g2: [g2[0]], g1: [g1[0]] })]);
  assert.equal(st[5].status, 'error');
  assert.match(st[5].message, /two faces to centre between/);
});

// ------------------------------------------------------------------ Joint Origin
test('a Joint Origin moves with its component, and a joint snaps to it', async () => {
  const feats = setup();
  await run(feats);
  const i = feats.length - 1;
  const snap = (await handlers.jointSnap({ index: i, bodyId: 'b', kind: 'face', i: await faceIdx(i, 'b', flat([0, 0, 1])), p: [3, 3, 1] })).snap;
  const jo = { id: 'jo', type: 'jorigin', name: 'JointOrigin1', o: snap, onComp: 'cb#0', angle: 90, offset: [1, 0, 0], flip: false };
  feats.push(jo, { id: 'mv', type: 'move', bodies: [], comps: ['cb#0'], copy: false, translate: [0, 10, 0] });
  let st = await run(feats);
  ok(st);
  const [o] = handlers.jointOrigins({ index: feats.length - 1 });
  nearV(o.frame.o, [3, 14, 1], 1e-9, 'turned 90 then 1 along its X (now +Y), moved with the base ');
  nearV(o.frame.z, [0, 0, 1], 1e-9);
  // a joint onto the joint origin: the block's bottom centre goes there
  const o1 = (await handlers.jointSnap({ index: feats.length - 1, bodyId: 'k', kind: 'face', i: await faceIdx(feats.length - 1, 'k', flat([0, 0, -1])), p: [11, 0.5, 0] })).snap;
  feats.push({ id: 'j', type: 'joint', name: 'Rigid1', comp1: 'ck#0', comp2: 'cb#0', o1, o2: { kind: 'jorigin', id: 'jo' }, motion: 'rigid', choices: {}, angle: 0, offset: [0, 0, 0], flip: false, values: [], limits: [] });
  st = await run(feats);
  ok(st);
  const b = await box(feats.length - 1, 'k');
  nearV([(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, b[2]], [3, 14, 1], 1e-6, 'on the joint origin ');
  // gone: the joint says so
  st = await run([...feats.slice(0, 6), { ...jo, suppressed: true }, feats[7], feats[8]]);
  assert.equal(st[8].status, 'error');
  assert.match(st[8].message, /Joint Origin\) is missing/);
});

// ------------------------------------------------------------------ linked design (xref) and Interference
test('a linked design: its bodies in a component of their own, moved but not changed while linked', async () => {
  // the other design: a 2 x 2 x 2 block, written as STEP by the kernel the way designBodies does
  await run([plate('x', 2, 2, 2, { x0: 1 })]);
  const { bodies } = await handlers.designBodies({ index: 0 });
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].src, 'x');
  const xr = { id: 'xr', type: 'xref', name: 'Link1', fileName: 'Bracket', compName: 'Bracket', linked: true, comp: null, bodies: [{ key: 'x', name: 'Block', src: 'x', data: bodies[0].data }] };
  let st = await run([xr]);
  ok(st);
  const d = handlers.display({ index: 0 }).result;
  assert.ok(d.comps.some((c) => c.id === 'xr#0' && c.name === 'Bracket'), 'a component named after the design');
  const rec = d.all.find((x) => x.id === 'xr~x');
  assert.equal(rec.comp, 'xr#0');
  assert.equal(rec.meta.xref, 'xr');
  sameBox(await box(0, 'xr~x'), [1, 0, 0, 3, 2, 2], 1e-6);
  // moved: fine
  st = await run([xr, { id: 'm', type: 'move', bodies: [], comps: ['xr#0'], copy: false, translate: [5, 0, 0] }]);
  ok(st);
  // a cut into it: refused while linked; allowed once the link is broken
  const cut = { id: 'cut', type: 'extrude', comp: null, op: 'cut', targets: ['xr~x'], profiles: [{ frame: { ...XY, o: [0, 0, 2] }, region: { outer: rectLoop(1, 1, 1.5, 0.5), holes: [] } }], mode: 'one', ext1: 'distance', d1: -1 };
  st = await run([xr, cut]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /belongs to the linked design Bracket/);
  st = await run([{ ...xr, linked: false }, cut]);
  ok(st);
  near((await handlers.massProps({ index: 1, bodyId: 'xr~x' })).volume, 8 - 1, 1e-6, 'local: the cut takes 1 cubic inch ');
});

test('Interference: overlapping pairs with their volume and overlap solid; coincident faces when asked; contact check', async () => {
  const feats = [plate('a', 2, 2, 2), plate('b', 2, 2, 2, { x0: 1 }), plate('c', 2, 2, 2, { x0: 3 }), plate('e', 1, 1, 1, { x0: 10 })];
  await run(feats);
  let r = handlers.interference114({ index: 3, groups: [['a'], ['b'], ['c'], ['e']] }).result;
  assert.equal(r.pairs.length, 1, JSON.stringify(r.pairs.map((p) => [p.a, p.b, p.volume])));
  const p = r.pairs[0];
  assert.deepEqual([p.a, p.b].sort(), ['a', 'b']);
  near(p.volume, 4, 1e-6, 'a 1 x 2 x 2 overlap ');
  nearV(p.at, [1.5, 1, 1], 1e-6);
  assert.ok(p.mesh && p.mesh.positions?.length > 0, 'its overlap solid comes as a mesh');
  r = handlers.interference114({ index: 3, groups: [['a'], ['b'], ['c'], ['e']], coincident: true }).result;
  const touch = r.pairs.filter((x) => x.touch).map((x) => [x.a, x.b].sort().join('|'));
  assert.deepEqual(touch, ['b|c'], 'b and c share a face at x 3; a is an inch from c, e touches nothing');
  // contact: only between groups
  let c = handlers.contactCheck({ index: 3, sets: [[['a'], ['b']]] });
  assert.equal(c.hits.length, 1);
  c = handlers.contactCheck({ index: 3, sets: [[['a', 'b'], ['e']]] });
  assert.equal(c.hits.length, 0, 'a and b in one member do not count');
  // (0.114.0) offsets: bodies looked at moved (Component Drag's waiting positions): e pulled into c overlaps it, a
  // pulled 1" away from b no longer does
  c = handlers.contactCheck({ index: 3, sets: [[['c'], ['e']]], offsets: { e: [-5.5, 0, 0] } });
  assert.equal(c.hits.length, 1); near(c.hits[0].volume, 0.5, 1e-6, 'e (1 x 1 x 1) half inside c ');
  c = handlers.contactCheck({ index: 3, sets: [[['a'], ['b']]], offsets: { a: [-1, 0, 0] } });
  assert.equal(c.hits.length, 0);
  c = handlers.contactCheck({ index: 3, sets: [[['a'], ['b']]], offsets: { a: [0, 0, 0] } });
  assert.equal(c.hits.length, 1, 'a zero offset is the body where it is');
});

test('a rigid group keeps its components as they stood when it was made: a joint before it moving one moves the others', async () => {
  const feats = setup();
  await run(feats);
  const i = feats.length - 1;
  const o1 = (await handlers.jointSnap({ index: i, bodyId: 'k', kind: 'face', i: await faceIdx(i, 'k', flat([0, 0, -1])), p: [11, 0.5, 0] })).snap;
  const o2 = (await handlers.jointSnap({ index: i, bodyId: 'b', kind: 'face', i: await faceIdx(i, 'b', flat([0, 0, 1])), p: [3, 3, 1] })).snap;
  const j = (v) => ({ id: 'j', type: 'joint', name: 'Slider1', comp1: 'ck#0', comp2: 'cb#0', o1, o2, motion: 'slider', choices: { slide: 'X' }, angle: 0, offset: [0, 0, 0], flip: false, values: [v], limits: [] });
  feats.push(j(0));
  await run(feats);
  const m0 = handlers.compMatrices({ index: feats.length - 1, comps: ['ck#0', 'cp#0'] });
  assert.equal(Object.keys(m0).length, 2);
  const g = { id: 'g', type: 'rigidgroup', name: 'RigidGroup1', comps: ['ck#0', 'cp#0'], m0 };
  let st = await run([...feats, g]);
  ok(st);
  sameBox(await box(7, 'p'), [20, 0, 0, 21, 1, 1], 1e-9, 'made where it stands: nothing moves ');
  // the slide changed: the Block moved 3 along the joint's X at the joint's step; the Post follows at the group's step
  st = await run([...feats.slice(0, 6), j(3), g]);
  ok(st);
  const kb = await box(7, 'k'), pb = await box(7, 'p');
  sameBox(pb, [20 + (kb[0] - 2), 0 + (kb[1] - 2.5), 0 + (kb[2] - 1), 21 + (kb[0] - 2), 1 + (kb[1] - 2.5), 1 + (kb[2] - 1)], 1e-6, 'the post moved as the block did ');
});

test('a rigid group moving a member that another member rides on does not move the rider twice', async () => {
  // the post rides on the block (a joint); the group {post, block} is made; then a step before the group moves the post
  // alone: the group moves the block the same way, and the post (riding on it) is not moved a second time
  const feats = setup();
  await run(feats);
  const i = feats.length - 1;
  const snap = async (id, n, p) => (await handlers.jointSnap({ index: i, bodyId: id, kind: 'face', i: await faceIdx(i, id, flat(n)), p })).snap;
  const o1 = await snap('p', [0, 0, -1], [20.5, 0.5, 0]), o2 = await snap('k', [0, 0, 1], [11, 0.5, 2]);
  const jt = { id: 'j', type: 'joint', name: 'Rigid1', comp1: 'cp#0', comp2: 'ck#0', o1, o2, motion: 'rigid', choices: {}, angle: 0, offset: [0, 0, 0], flip: false, values: [], limits: [] };
  const mvPost = (dz) => ({ id: 'm', type: 'move', bodies: [], comps: ['cp#0'], copy: false, translate: [0, 0, dz] });
  await run([...feats, jt, mvPost(0)]);
  const m0 = handlers.compMatrices({ index: 7, comps: ['cp#0', 'ck#0'] });
  const k0 = await box(7, 'k'), p0 = await box(7, 'p');
  const g = { id: 'g', type: 'rigidgroup', name: 'RigidGroup1', comps: ['cp#0', 'ck#0'], m0 };
  const st = await run([...feats, jt, mvPost(2), g]);
  ok(st);
  const kb = await box(8, 'k'), pb = await box(8, 'p');
  near(pb[2] - p0[2], 2, 1e-6, 'the post moved 2 up, once ');
  near(kb[2] - k0[2], 2, 1e-6, 'the block went with it ');
});
