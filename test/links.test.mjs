// Linked copies (#88, Paste of a component): a Link step shows another occurrence of a component at a place
// of its own; every change to the component shows in every copy, a change made on a copy is made to the component,
// each copy moves on its own, a component inside a copy moves in the component, a copy goes when deleted, the component
// itself deleted stays hidden while copies show it, copies inside copies, the refusals, and a copy's sheet metal part
// keeping its component's flat pattern.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const plate = (id, w, h, t, { x0 = 0, y0 = 0, z0 = 0, comp = null, op = 'new', targets } = {}) => ({
  id, type: 'extrude', comp, op, ...(targets ? { targets } : {}), profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h, x0, y0), holes: [] } }],
  mode: 'one', ext1: 'distance', d1: t,
});
const newComp = (id, comps, parent = null) => ({ id, type: 'component', parent, comp: parent, comps });
const link = (id, of, n = 2, parent = null) => ({ id, type: 'link', of, n, parent, comp: parent });
const mvc = (id, comps, translate) => ({ id, type: 'move', bodies: [], comps, copy: false, translate });
const mvb = (id, bodies, translate) => ({ id, type: 'move', bodies, comps: [], copy: false, translate });
const del = (id, { bodies = [], comps = [] } = {}) => ({ id, type: 'remove', bodies, comps });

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
const bodiesOf = (r) => Object.fromEntries(r.all.map((b) => [b.id, b]));
const compsOf = (r) => Object.fromEntries(r.comps.map((c) => [c.id, c]));

// a bracket: a 4 x 2 x 1 plate in component c#0
const bracket = () => [plate('a', 4, 2, 1), newComp('c', [{ name: 'Bracket', bodies: ['a'] }])];

test('Paste (linked): a copy of the component at its place, numbered, its body a mirror of the component\'s', async () => {
  const st = await run([...bracket(), link('L', 'c#0', 2)]);
  ok(st);
  const r = display(2);
  const comps = compsOf(r), bodies = bodiesOf(r);
  assert.equal(comps['L#0'].link, 'c#0', 'the copy shows the bracket');
  assert.equal(comps['L#0'].n, 2);
  assert.equal(comps['L#0'].name, 'Bracket', 'a copy is named as its component');
  assert.equal(comps['L#0'].parent, null);
  assert.ok(bodies['L#0/a'], 'the copy holds a mirror of the bracket\'s plate');
  assert.equal(bodies['L#0/a'].comp, 'L#0');
  assert.deepEqual({ occ: bodies['L#0/a'].mirror.occ, src: bodies['L#0/a'].mirror.src, root: bodies['L#0/a'].mirror.root }, { occ: 'L#0', src: 'a', root: 'a' });
  sameBox(await box(2, 'L#0/a'), [0, 0, 0, 4, 2, 1], 1e-6, 'right after Paste the copy sits on the bracket ');
  assert.ok(r.bodies.some((b) => b.id === 'L#0/a' && (b.mesh || b.same)), 'the copy is drawn');
});

test('each copy moves on its own; a change to the component shows on every copy where it stands', async () => {
  const feats = [
    ...bracket(),
    link('L', 'c#0', 2), mvc('m1', ['L#0'], [10, 0, 0]),
    link('K', 'c#0', 3), mvc('m2', ['K#0'], [0, 10, 0]),
    // a boss on the bracket itself
    plate('boss', 1, 1, 1, { x0: 1, y0: 0.5, z0: 1, op: 'join', targets: ['a'], comp: 'c#0' }),
  ];
  const st = await run(feats);
  ok(st);
  const at = (k) => feats.findIndex((f) => f.id === k);
  sameBox(await box(at('m1'), 'L#0/a'), [10, 0, 0, 14, 2, 1], 1e-6, 'the first copy moved ');
  sameBox(await box(at('m1'), 'a'), [0, 0, 0, 4, 2, 1], 1e-6, 'the bracket stays ');
  sameBox(await box(at('m2'), 'K#0/a'), [0, 10, 0, 4, 12, 1], 1e-6, 'the second copy moved ');
  sameBox(await box(at('m2'), 'L#0/a'), [10, 0, 0, 14, 2, 1], 1e-6, 'moving the second leaves the first ');
  const last = feats.length - 1;
  sameBox(await box(last, 'a'), [0, 0, 0, 4, 2, 2], 1e-6, 'the boss on the bracket ');
  sameBox(await box(last, 'L#0/a'), [10, 0, 0, 14, 2, 2], 1e-6, 'the boss on the first copy ');
  sameBox(await box(last, 'K#0/a'), [0, 10, 0, 4, 12, 2], 1e-6, 'the boss on the second copy ');
  const v = (await handlers.massProps({ index: last, bodyId: 'K#0/a' })).volume;
  near(v, 9, 1e-6, 'a copy has the component\'s volume ');
});

test('a change made on a copy is made to the component (every copy shows it); a body made in a copy goes into the component', async () => {
  const feats = [
    ...bracket(),
    link('L', 'c#0', 2), mvc('m1', ['L#0'], [10, 0, 0]),
    // a boss joined to the copy, drawn where the copy stands
    plate('boss', 1, 1, 1, { x0: 12, y0: 0.5, z0: 1, op: 'join', targets: ['L#0/a'] }),
    // a new body made with the copy active
    plate('nb', 1, 1, 1, { x0: 10, y0: 5, comp: 'L#0' }),
  ];
  const st = await run(feats);
  ok(st);
  const last = feats.length - 1;
  const bi = feats.findIndex((f) => f.id === 'boss');
  sameBox(await box(bi, 'a'), [0, 0, 0, 4, 2, 2], 1e-6, 'the boss went onto the bracket itself, where it sits on it ');
  near((await handlers.massProps({ index: bi, bodyId: 'a' })).volume, 9, 1e-6, 'the bracket gained the boss ');
  sameBox(await box(bi, 'L#0/a'), [10, 0, 0, 14, 2, 2], 1e-6, 'and the copy shows it ');
  const r = display(last);
  const bodies = bodiesOf(r);
  assert.equal(bodies.nb.comp, 'c#0', 'the body made in the copy is the component\'s');
  sameBox(await box(last, 'nb'), [0, 5, 0, 1, 6, 1], 1e-6, 'in the component it sits where it sits in the copy ');
  assert.ok(bodies['L#0/nb'], 'and the copy has it');
  sameBox(await box(last, 'L#0/nb'), [10, 5, 0, 11, 6, 1], 1e-6, 'where it was made ');
});

test('a Move of a copy\'s body moves it in the component; Remove of a copy\'s body takes it from the component', async () => {
  const feats = [
    plate('a', 4, 2, 1), plate('b', 1, 1, 1, { x0: 5 }),
    newComp('c', [{ name: 'Bracket', bodies: ['a', 'b'] }]),
    link('L', 'c#0', 2), mvc('m1', ['L#0'], [0, 10, 0]),
    mvb('mb', ['L#0/b'], [0, 0, 3]),
    del('rm', { bodies: ['L#0/a'] }),
  ];
  const st = await run(feats);
  ok(st);
  const mb = feats.findIndex((f) => f.id === 'mb');
  sameBox(await box(mb, 'b'), [5, 0, 3, 6, 1, 4], 1e-6, 'the component\'s body moved up as the copy\'s did ');
  sameBox(await box(mb, 'L#0/b'), [5, 10, 3, 6, 11, 4], 1e-6, 'the copy\'s with it ');
  const r = display(feats.length - 1);
  const bodies = bodiesOf(r);
  assert.ok(!bodies.a && !bodies['L#0/a'], 'Remove of the copy\'s plate took the plate from the component and the copy');
  assert.ok(bodies.b && bodies['L#0/b'], 'the other body stays in both');
});

test('a component inside a copy moves in the component; the copy itself keeps its place', async () => {
  const feats = [
    plate('a', 4, 2, 1),
    newComp('c', [{ name: 'Bracket', bodies: ['a'] }]),
    newComp('e', [{ name: 'Pin', bodies: [] }], 'c#0'),
    plate('pin', 1, 1, 1, { x0: 1, y0: 0.5, z0: 1, comp: 'e#0' }),
    link('L', 'c#0', 2), mvc('m1', ['L#0'], [10, 0, 0]),
    mvc('mp', ['L#0/e#0'], [0, 0, 2]),
  ];
  const st = await run(feats);
  ok(st);
  const r = display(feats.length - 1);
  const comps = compsOf(r), bodies = bodiesOf(r);
  assert.equal(comps['L#0/e#0'].mirrorOf, 'e#0', 'the pin\'s component in the copy');
  assert.equal(comps['L#0/e#0'].parent, 'L#0');
  assert.equal(bodies['L#0/pin'].comp, 'L#0/e#0');
  const last = feats.length - 1;
  sameBox(await box(last, 'pin'), [1, 0.5, 3, 2, 1.5, 4], 1e-6, 'the pin moved up in the bracket ');
  sameBox(await box(last, 'L#0/pin'), [11, 0.5, 3, 12, 1.5, 4], 1e-6, 'and in the copy ');
  sameBox(await box(last, 'L#0/a'), [10, 0, 0, 14, 2, 1], 1e-6, 'the copy stayed where it was put ');
  near(comps['e#0'].m[14], 2, 1e-9, 'the pin component\'s placement moved ');
});

test('Delete Component: a copy goes; the component itself stays hidden while a copy shows it, and goes with its last copy', async () => {
  const base = [...bracket(), link('L', 'c#0', 2), mvc('m1', ['L#0'], [10, 0, 0])];
  let st = await run([...base, del('d1', { comps: ['L#0'] })]);
  ok(st);
  let r = display(base.length);
  assert.ok(!compsOf(r)['L#0'] && !bodiesOf(r)['L#0/a'], 'the copy and its body are gone');
  assert.ok(bodiesOf(r).a && !bodiesOf(r).a.gone, 'the bracket stays');

  st = await run([...base, del('d2', { comps: ['c#0'] })]);
  ok(st);
  r = display(base.length);
  assert.equal(compsOf(r)['c#0']?.gone, true, 'the bracket is kept, hidden (gone)');
  assert.equal(bodiesOf(r).a?.gone, true, 'its plate is kept, hidden');
  assert.ok(!r.bodies.some((b) => b.id === 'a'), 'and not drawn');
  assert.ok(bodiesOf(r)['L#0/a'] && !bodiesOf(r)['L#0/a'].gone, 'the copy still shows it');
  sameBox(await box(base.length, 'L#0/a'), [10, 0, 0, 14, 2, 1]);

  // a change made on the copy still reaches the hidden component
  st = await run([...base, del('d2', { comps: ['c#0'] }), plate('boss', 1, 1, 1, { x0: 12, y0: 0.5, z0: 1, op: 'join', targets: ['L#0/a'] })]);
  ok(st);
  near((await handlers.massProps({ index: base.length + 1, bodyId: 'L#0/a' })).volume, 9, 1e-6, 'the copy took the boss ');

  st = await run([...base, del('d2', { comps: ['c#0'] }), del('d3', { comps: ['L#0'] })]);
  ok(st);
  r = display(base.length + 1);
  assert.ok(!compsOf(r)['c#0'] && !bodiesOf(r).a, 'with its last copy gone, the bracket goes for good');
});

test('copies inside copies: a change on the inner copy of an outer copy reaches the innermost component', async () => {
  const feats = [
    plate('x', 1, 1, 1),
    newComp('e', [{ name: 'Bolt', bodies: ['x'] }]),
    newComp('d', [{ name: 'Frame', bodies: [] }]),
    link('P', 'e#0', 2, 'd#0'), mvc('mp', ['P#0'], [5, 0, 0]),
    link('O', 'd#0', 2), mvc('mo', ['O#0'], [0, 10, 0]),
    plate('boss', 0.5, 0.5, 1, { x0: 5.25, y0: 10.25, z0: 1, op: 'join', targets: ['O#0/P#0/x'] }),
  ];
  const st = await run(feats);
  ok(st);
  const r = display(feats.length - 1);
  const bodies = bodiesOf(r);
  assert.ok(bodies['P#0/x'] && bodies['O#0/P#0/x'], 'the bolt in the frame, and in the frame\'s copy');
  assert.equal(bodies['O#0/P#0/x'].mirror.root, 'x');
  const last = feats.length - 1;
  near((await handlers.massProps({ index: last, bodyId: 'x' })).volume, 1.25, 1e-6, 'the bolt itself took the boss ');
  sameBox(await box(last, 'x'), [0, 0, 0, 1, 1, 2], 1e-6, 'where it sits on the bolt ');
  sameBox(await box(last, 'P#0/x'), [5, 0, 0, 6, 1, 2], 1e-6, 'the frame\'s bolt ');
  sameBox(await box(last, 'O#0/P#0/x'), [5, 10, 0, 6, 11, 2], 1e-6, 'the copied frame\'s bolt ');
});

test('refused: a copy inside the component it copies, a copy in a linked copy, two copies changed at once, a joint on a component inside a copy', async () => {
  let st = await run([...bracket(), link('L', 'c#0', 2, 'c#0')]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /cannot go inside the component it copies/);
  st = await run([...bracket(), link('L', 'c#0', 2), link('K', 'c#0', 3, 'L#0')]);
  assert.equal(st[3].status, 'error');
  assert.match(st[3].message, /cannot go inside a linked copy/);
  // one step moving bodies of two copies of the same component, one copy turned: the two moves differ in the component
  st = await run([...bracket(), link('L', 'c#0', 2), mvc('m1', ['L#0'], [10, 0, 0]), link('K', 'c#0', 3),
    { id: 'm2', type: 'move', bodies: [], comps: ['K#0'], copy: false, translate: [0, 10, 0], rotate: { axis: { kind: 'line', o: [0, 0, 0], d: [1, 0, 0] }, angle: 90 } },
    mvb('mm', ['L#0/a', 'K#0/a'], [0, 0, 1])]);
  assert.equal(st[6].status, 'error');
  assert.match(st[6].message, /at once, each its own way/);
  // a body of a copy taken out of it
  st = await run([...bracket(), link('L', 'c#0', 2), { id: 'as', type: 'assign', bodies: ['L#0/a'], to: null }]);
  assert.equal(st[3].status, 'error');
  assert.match(st[3].message, /stays in it/);
});

test('the same change on two copies (or on a copy and its component) is made once; two that differ are refused; a piece cut off a copy is the component\'s', async () => {
  // a cut with a square at x0 on each piece's spot (the bracket at 0, copies at 10 and 20)
  const cut = (id, xs, { w = 1, y0 = 0.5, h = 1 } = {}) => ({
    id, type: 'extrude', comp: null, op: 'cut', mode: 'one', ext1: 'distance', d1: 1,
    profiles: xs.map((x0) => ({ frame: XY, region: { outer: rectLoop(w, h, x0, y0), holes: [] } })),
  });
  const rows = () => [...bracket(), link('L', 'c#0', 2), mvc('m1', ['L#0'], [10, 0, 0]), link('K', 'c#0', 3), mvc('m2', ['K#0'], [20, 0, 0])];
  // a hole through both copies, the same spot on each: one hole in the bracket, every copy shows it
  let feats = [...rows(), cut('h', [11.5, 21.5])];
  let st = await run(feats);
  ok(st);
  let last = feats.length - 1;
  near((await handlers.massProps({ index: last, bodyId: 'a' })).volume, 7, 1e-6, 'one hole in the bracket ');
  near((await handlers.massProps({ index: last, bodyId: 'L#0/a' })).volume, 7, 1e-6, 'the first copy shows it ');
  near((await handlers.massProps({ index: last, bodyId: 'K#0/a' })).volume, 7, 1e-6, 'the second too ');
  // through the bracket and a copy, the same spot: once
  feats = [...rows(), cut('h', [1.5, 11.5])];
  st = await run(feats);
  ok(st);
  near((await handlers.massProps({ index: feats.length - 1, bodyId: 'a' })).volume, 7, 1e-6, 'the bracket and its copy drilled alike: one hole ');
  // another spot on each copy: refused
  st = await run([...rows(), cut('h', [11.5, 20.5])]);
  assert.equal(st[6].status, 'error');
  assert.match(st[6].message, /at once, each its own way/);
  // the bracket drilled at one spot, its copy at another: refused (the bracket's own change is not lost)
  st = await run([...rows(), cut('h', [0.5, 11.5])]);
  assert.equal(st[6].status, 'error');
  // a slot across the first copy cuts it in two: both pieces the bracket's, the new one with the id the copy gave it
  feats = [...rows(), cut('slot', [11.5], { w: 0.5, y0: -1, h: 4 })];
  st = await run(feats);
  ok(st);
  last = feats.length - 1;
  const r = display(last);
  const bodies = bodiesOf(r);
  const mine = Object.values(bodies).filter((b) => b.comp === 'c#0' && !b.gone).map((b) => b.id).sort();
  assert.equal(mine.length, 2, `the bracket in two pieces: ${mine}`);
  assert.ok(mine.every((id) => !id.includes('/')), `ids of the bracket's own: ${mine}`);
  const piece = mine.find((id) => id !== 'a');
  assert.ok(bodies[`L#0/${piece}`] && bodies[`K#0/${piece}`], 'each copy shows the new piece');
  let vol = 0;
  for (const id of mine) vol += (await handlers.massProps({ index: last, bodyId: id })).volume;
  near(vol, 7, 1e-6, 'the slot taken out once ');
  sameBox(await box(last, `L#0/${piece}`), (await box(last, piece)).map((v, k) => v + (k % 3 === 0 ? 10 : 0)), 1e-6, 'the copy shows the piece where the bracket has it ');
});

test('a copy\'s sheet metal part keeps its component\'s flat pattern', async () => {
  const T = 0.0598;
  const RULE = { name: 'Galvanized 16 ga', T, K: 0.44, R: T, reliefShape: 'round', reliefW: T, reliefD: T * 0.5, cornerShape: 'none', cornerSize: 0.25, miterGap: T, hemGap: 0.01 };
  const feats = [
    { id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: { outer: rectLoop(6, 4), holes: [] } }], rule: RULE, side: 'one', op: 'new' },
    newComp('c', [{ name: 'Panel', bodies: ['p'] }]),
    link('L', 'c#0', 2),
    { id: 'm', type: 'move', bodies: [], comps: ['L#0'], copy: false, translate: [10, 0, 0], rotate: { axis: { kind: 'line', o: [0, 0, 0], d: [0, 0, 1] }, angle: 90 } },
  ];
  const st = await run(feats);
  ok(st);
  const last = feats.length - 1;
  const a = handlers.flatPattern({ index: last, bodyId: 'p', mesh: false }).result;
  const b = handlers.flatPattern({ index: last, bodyId: 'L#0/p', mesh: false }).result;
  near(a.size.w * a.size.h, b.size.w * b.size.h, 1e-6, 'the same blank ');
  near(Math.max(a.size.w, a.size.h), Math.max(b.size.w, b.size.h), 1e-6, 'the same size ');
});
