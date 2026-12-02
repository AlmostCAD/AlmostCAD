// Components (0.9, organize / activate / move): New Component (empty, from bodies, the "New Component" operation),
// Move to Component, the active component (features belong to one), moving whole components (bodies, sketches,
// construction, the components inside, anchored riders), copies, Delete Component, a component's origin, and the
// hardware of Insert Part going into the component of the part it is placed on.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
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
const plate = (id, w, h, t, { x0 = 0, y0 = 0, z0 = 0, holes = [], comp = null, op = 'new', newCompName } = {}) => ({
  id, type: 'extrude', comp, op, newCompName, profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h, x0, y0), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }],
  mode: 'one', ext1: 'distance', d1: t,
});
const newComp = (id, comps, parent = null) => ({ id, type: 'component', parent, comp: parent, comps });
const mvc = (id, comps, extra) => ({ id, type: 'move', bodies: [], comps, copy: false, ...extra });
const sketchF = (id, comp, frame = XY) => ({ id, type: 'sketch', frame, comp });

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
const box = async (index, id) => { const b = (await handlers.massProps({ index, bodyId: id })).bbox; return [...b.min, ...b.max]; };
const sameBox = (got, want, tol = 1e-6, what = '') => want.forEach((v, k) => near(got[k], v, tol, `${what}[${k}] `));
const display = (index) => handlers.display({ index, quality: 0.5 }).result;
const ok = (st) => assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => `${x.status}: ${x.message}`)));

test('New Component from bodies; features made in a component put their bodies there; the display lists components', async () => {
  const st = await run([
    plate('a', 4, 2, 1),
    plate('b', 1, 1, 1, { x0: 6 }),
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    plate('d', 1, 1, 1, { x0: 10, comp: 'c#0' }),
    newComp('e', [{ name: 'Inner', bodies: [] }], 'c#0'),
  ]);
  ok(st);
  const r = display(4);
  const comps = Object.fromEntries(r.comps.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(comps).sort(), ['c#0', 'e#0']);
  assert.equal(comps['c#0'].name, 'Bracket');
  assert.equal(comps['c#0'].parent, null);
  assert.equal(comps['e#0'].parent, 'c#0', 'a component inside a component');
  const info = Object.fromEntries(r.all.map((x) => [x.id, x]));
  assert.equal(info.a.comp, 'c#0', 'the picked body went in');
  assert.equal(info.b.comp, undefined, 'the other stays at the top level');
  assert.equal(info.d.comp, 'c#0', 'a body made while the component was active is in it');
});

test('moving a component moves its bodies, sketches, construction, the components inside it and what rides on it; the rest stays', async () => {
  const pl = { id: 'pl', type: 'cplane', mode: 'frame', frame: { o: [0, 0, 5], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, comp: 'c#0' };
  const feats = [
    plate('a', 4, 2, 1),
    plate('root', 1, 1, 1, { x0: 20 }),
    plate('rider', 1, 1, 1, { x0: 0, z0: 1 }),
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    sketchF('sk', 'c#0'),
    pl,
    newComp('e', [{ name: 'Inner', bodies: [] }], 'c#0'),
    plate('in', 1, 1, 1, { x0: 0, y0: 5, comp: 'e#0' }),
    { id: 'an', type: 'anchor', parts: ['rider'], to: 'a', release: false },
    mvc('m', ['c#0'], { translate: [0, 0, 10] }),
  ];
  const st = await run(feats);
  ok(st);
  const last = feats.length - 1;
  sameBox(await box(last, 'a'), [0, 0, 10, 4, 2, 11]);
  sameBox(await box(last, 'in'), [0, 5, 10, 1, 6, 11], 1e-6, 'the inner component\'s body ');
  sameBox(await box(last, 'rider'), [0, 0, 11, 1, 1, 12], 1e-6, 'the anchored rider (top level) ');
  sameBox(await box(last, 'root'), [20, 0, 0, 21, 1, 1], 1e-6, 'a body outside stays ');
  // the sketch and the plane went along; the regenerator is told where the sketch is now
  const frames = st[last].result.frames;
  assert.ok(frames.sk, 'moved sketch frame reported');
  near(frames.sk.o[2], 10);
  const r = display(last);
  near(r.planes.find((p) => p.id === 'pl').frame.o[2], 15, 1e-9, 'construction plane z ');
  const comps = Object.fromEntries(r.comps.map((c) => [c.id, c]));
  near(comps['c#0'].m[14], 10, 1e-9, 'placement z ');
  near(comps['e#0'].m[14], 10, 1e-9, 'the inner component\'s placement z ');
  // an empty component moves too (its placement and its sketches)
  const st2 = await run([newComp('c', [{ name: 'Empty', bodies: [] }]), sketchF('sk', 'c#0'), mvc('m', ['c#0'], { translate: [3, 0, 0] })]);
  ok(st2);
  near(st2[2].result.frames.sk.o[0], 3);
});

test('a copied component: a new component "<name> (1)" with copies of its bodies; the original stays', async () => {
  const st = await run([
    plate('a', 2, 2, 1),
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    mvc('m', ['c#0'], { translate: [5, 0, 0], copy: true }),
  ]);
  ok(st);
  const r = display(2);
  const copy = r.comps.find((c) => c.id !== 'c#0');
  assert.equal(copy.name, 'Bracket (1)');
  near(copy.m[12], 5, 1e-9, 'placement x ');
  const info = Object.fromEntries(r.all.map((x) => [x.id, x]));
  assert.equal(info['m:a'].comp, copy.id, 'the copied body is in the copy');
  assert.equal(info.a.comp, 'c#0');
  sameBox(await box(2, 'm:a'), [5, 0, 0, 7, 2, 1]);
  sameBox(await box(2, 'a'), [0, 0, 0, 2, 2, 1]);
  // the names the app gives (from the names shown in the browser) win, the components inside too
  const st2 = await run([
    plate('a', 2, 2, 1),
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    newComp('e', [{ name: 'Inner', bodies: [] }], 'c#0'),
    mvc('m', ['c#0'], { translate: [5, 0, 0], copy: true, copyNames: { 'c#0': 'Chassis (1)', 'e#0': 'Pin (1)' } }),
  ]);
  ok(st2);
  const names = display(3).comps.map((c) => c.name).sort();
  assert.deepEqual(names, ['Bracket', 'Chassis (1)', 'Inner', 'Pin (1)']);
});

test('Move to Component takes the hardware riding on a body along; to the top level and back', async () => {
  const st = await run([
    plate('a', 2, 2, 1),
    plate('bolt', 0.2, 0.2, 1, { z0: 1 }),
    plate('loose', 0.2, 0.2, 1, { x0: 5 }),
    { id: 'an', type: 'anchor', parts: ['bolt'], to: 'a', release: false },
    newComp('c', [{ name: 'Bracket', bodies: [] }]),
    { id: 'as', type: 'assign', bodies: ['a'], to: 'c#0' },
    { id: 'back', type: 'assign', bodies: ['loose'], to: 'c#0' },
    { id: 'out', type: 'assign', bodies: ['loose'], to: null },
  ]);
  ok(st);
  const info = Object.fromEntries(display(7).all.map((x) => [x.id, x]));
  assert.equal(info.a.comp, 'c#0');
  assert.equal(info.bolt.comp, 'c#0', 'the bolt on it came along');
  assert.equal(info.loose.comp, undefined, 'back at the top level');
  const bad = await run([plate('a', 1, 1, 1), { id: 'as', type: 'assign', bodies: ['a'], to: 'nope#0' }]);
  assert.equal(bad[1].status, 'error');
});

test('Delete Component removes it, the components inside and everything in them (bodies, sketches)', async () => {
  const st = await run([
    plate('a', 2, 2, 1),
    plate('keep', 1, 1, 1, { x0: 5 }),
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    sketchF('sk', 'c#0'),
    newComp('e', [{ name: 'Inner', bodies: [] }], 'c#0'),
    plate('in', 1, 1, 1, { y0: 4, comp: 'e#0' }),
    { id: 'pl', type: 'cplane', mode: 'frame', frame: { o: [0, 0, 5], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, comp: 'e#0' },
    { id: 'rm', type: 'remove', bodies: [], comps: ['c#0'] },
  ]);
  ok(st);
  assert.deepEqual(st[7].result.dropped.sort(), ['pl', 'sk'], 'its sketches and construction are reported gone');
  const r = display(7);
  assert.equal(r.planes.length, 0, 'the construction plane went with it');
  assert.deepEqual(r.comps, []);
  assert.deepEqual(r.all.map((x) => x.id), ['keep']);
});

test('the "New Component" operation makes a component for the new body, under the feature\'s component', async () => {
  const st = await run([
    newComp('c', [{ name: 'Frame', bodies: [] }]),
    plate('p', 2, 2, 1, { op: 'newComp', newCompName: 'Component2', comp: 'c#0' }),
  ]);
  ok(st);
  const r = display(1);
  const nc = r.comps.find((c) => c.id === 'p#0');
  assert.equal(nc.name, 'Component2');
  assert.equal(nc.parent, 'c#0');
  assert.equal(r.all.find((x) => x.id === 'p').comp, 'p#0');
});

test('a component\'s origin planes / point follow it: a sketch on its XY after a move sits on the moved plane', async () => {
  const st = await run([newComp('c', [{ name: 'Box', bodies: [] }]), mvc('m', ['c#0'], { translate: [1, 2, 3] })]);
  ok(st);
  const fr = handlers.frame({ index: 2, plane: { kind: 'origin', name: 'XY', comp: 'c#0' } }).frame;
  near(fr.o[0], 1); near(fr.o[1], 2); near(fr.o[2], 3);
  // a primitive placed on it, and Point to Point from its origin point
  const st2 = await run([
    newComp('c', [{ name: 'Box', bodies: [] }]),
    mvc('m', ['c#0'], { translate: [1, 2, 3] }),
    { id: 'pr', type: 'primitive', shape: 'box', frame: null, plane: { kind: 'origin', name: 'XY', comp: 'c#0' }, w: 1, l: 1, h: 1, p0: [0, 0], op: 'new' },
    { id: 'mv', type: 'move', bodies: ['pr'], copy: false, from: { kind: 'corigin', comp: 'c#0' }, to: { kind: 'xyz', p: [0, 0, 0] } },
  ]);
  ok(st2);
  sameBox(await box(2, 'pr'), [1, 2, 3, 2, 3, 4]);
  sameBox(await box(3, 'pr'), [0, 0, 0, 1, 1, 1]);
});

test('a body joined by a later feature stays in its component and keeps riding on what it rode on', async () => {
  const st = await run([
    plate('base', 4, 4, 1),
    plate('a', 2, 2, 1, { z0: 1 }),
    { id: 'an', type: 'anchor', parts: ['a'], to: 'base', release: false },
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    { ...plate('j', 1, 1, 1, { z0: 2 }), op: 'join', targets: ['a'] },
  ]);
  ok(st);
  const info = Object.fromEntries(display(4).all.map((x) => [x.id, x]));
  assert.equal(info.a.comp, 'c#0');
  assert.equal(info.a.anchor, 'base');
});

test('Insert Part: the hardware goes in the component of the part it is placed on', async () => {
  const p = plate('p', 6, 4, 0.5, { holes: [{ c: [1, 1], d: 0.281 }] });
  await run([p]);
  const { edges } = handlers.topoSigs({ index: 0, bodyId: 'p' });
  const hi = edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.hypot(e.cc[0] - 1, e.cc[1] - 1, e.cc[2] - 0.5) < 1e-6);
  const at = { kind: 'edge', ref: { kind: 'edge', body: 'p', index: hi } };
  const part = { id: 'b', type: 'part', spec: { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, fit: false, stack: { nut: 'hex' }, at: [at], flip: false, angle: 0, offset: 0, anchor: true, comp: 'other#0' };
  const st = await run([p, newComp('c', [{ name: 'Plate', bodies: ['p'] }]), newComp('other', [{ name: 'Other', bodies: [] }]), part]);
  ok(st);
  const info = Object.fromEntries(display(3).all.map((x) => [x.id, x]));
  for (const id of st[3].result.created) assert.equal(info[id].comp, 'c#0', `${id} is in the plate's component (not the active one)`);
});

test('the document puts a new feature in the active component; resolveFeature passes it to the kernel', () => {
  const doc = new Doc();
  doc.activeComp = 'c#0';
  const f = doc.addFeature({ type: 'remove', name: 'Remove1', bodies: [] });
  assert.equal(f.comp, 'c#0');
  const g = doc.addFeature({ type: 'remove', name: 'Remove2', bodies: [], comp: null });
  assert.equal(g.comp, null, 'an explicit component (or none) is kept');
  const out = resolveFeature({ doc, sketches: new Map() }, f);
  assert.equal(out.comp, 'c#0');
  const mv = resolveFeature({ doc, sketches: new Map() }, { id: 'm', type: 'move', moveType: 'translate', bodies: [], comps: ['c#0'], dxParam: null });
  assert.deepEqual(mv.comps, ['c#0']);
  const cp = resolveFeature({ doc, sketches: new Map() }, { id: 'm', type: 'move', moveType: 'translate', bodies: [], comps: ['c#0'], copy: true, copyNames: { 'c#0': 'Chassis (1)' }, dxParam: null });
  assert.deepEqual(cp.copyNames, { 'c#0': 'Chassis (1)' }, 'a copy carries the names the app gave');
});

test('Join keeps to the bodies of the feature\'s component: touching a body elsewhere makes a new body in the component', async () => {
  const st = await run([
    plate('top', 4, 4, 1),
    newComp('c', [{ name: 'Bracket', bodies: [] }]),
    plate('mine', 2, 2, 1, { x0: 10 }),
    newComp('k', [{ name: 'Mine', bodies: ['mine'] }]),
    // made in Bracket, touching the top-level body: not joined to it
    plate('j', 2, 2, 1, { x0: 2, comp: 'c#0', op: 'join' }),
    // made in Mine, overlapping its own body: joined
    plate('j2', 2, 2, 1, { x0: 11, comp: 'k#0', op: 'join' }),
  ]);
  ok(st);
  const info = Object.fromEntries(display(5).all.map((x) => [x.id, x]));
  assert.ok(info.top && info.j, 'the top-level body and a new body');
  assert.equal(info.top.comp, undefined, 'the top-level body stays at the top level');
  assert.equal(info.j.comp, 'c#0', 'the new body is in Bracket');
  sameBox(await box(5, 'top'), [0, 0, 0, 4, 4, 1], 1e-6, 'the top-level body is untouched ');
  assert.ok(!info.j2, 'j2 joined into its component\'s body');
  sameBox(await box(5, 'mine'), [10, 0, 0, 13, 2, 1], 1e-6, 'Mine grew ');
});
