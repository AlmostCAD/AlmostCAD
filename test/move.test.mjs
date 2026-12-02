// Move/Copy (0.8): the five move types (Free Move about a pivot, Translate, Rotate, Point to Point, Point to
// Position), moves saved before 0.8, copies, and anchors (parts that ride on another part: Insert Part's stack, the
// Anchor feature, Release) carried by Move/Copy and machine axes.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { freeMoveMatrix, freeMoveFields, invertRigid, isIdentity, mulMat, movePivot, squarePivot, applyPoint, WORLD_PIVOT } from '../src/kernel/xform.js';
import { resolveFeature } from '../src/doc/resolve.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const plate = (id, w, h, t, { x0 = 0, y0 = 0, z0 = 0, holes = [] } = {}) => ({
  id, type: 'extrude', profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h, x0, y0), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }],
  mode: 'one', ext1: 'distance', d1: t, op: 'new',
});
const mv = (id, bodies, extra) => ({ id, type: 'move', bodies, copy: false, ...extra });
const anchorF = (id, parts, to) => ({ id, type: 'anchor', parts, to, release: false });
const releaseF = (id, parts) => ({ id, type: 'anchor', parts, to: null, release: true });

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
const box = async (index, id) => { const b = (await handlers.massProps({ index, bodyId: id })).bbox; return [...b.min, ...b.max]; };
const sameBox = (got, want, tol = 1e-6, what = '') => want.forEach((v, k) => near(got[k], v, tol, `${what}[${k}] `));
const all = (index) => handlers.display({ index, quality: 0.5 }).result.all;

// ====================================================================== the math
test('free move: turn about the pivot X, then Y, then Z, then move along the pivot axes; fields round trip', () => {
  const P = { o: [5, 0, 2], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  // a turn about Z at the pivot: the pivot itself stays
  const m = freeMoveMatrix(P, [0, 0, 0], [0, 0, 90]);
  sameBox(applyPoint(m, [5, 0, 2]), [5, 0, 2]);
  sameBox(applyPoint(m, [15, 0, 2]), [5, 10, 2]);
  // X then Z (fixed axes): a 4 x 2 x 1 plate at the origin ends up 1 x 4 x 2 (worked by hand)
  const m2 = freeMoveMatrix(WORLD_PIVOT, [0, 0, 0], [90, 0, 90]);
  sameBox(applyPoint(m2, [4, 2, 1]), [1, 4, 2]);
  // a turned pivot: distances run along its own axes
  const T = squarePivot({ o: [1, 2, 3], x: [0, 1, 0], z: [0, 0, 1] });
  sameBox(T.y, [-1, 0, 0]);
  const m3 = freeMoveMatrix(T, [2, 0, 0], [0, 0, 0]);
  sameBox(applyPoint(m3, [0, 0, 0]), [0, 2, 0]);
  // fields from a matrix give it back, for any pivot
  for (const [d, a] of [[[1, 2, 3], [10, -20, 30]], [[0, 0, 0], [0, 90, 0]], [[-2.734375, 0, 0], [0, 0, 0]], [[0, 0, 0], [180, 0, 0]]]) {
    const pv = { o: [1, -2, 3], x: [0, 1, 0], z: [0, 0, 1] };
    const mm = freeMoveMatrix(pv, d, a);
    const f = freeMoveFields(mm, pv);
    const back = freeMoveMatrix(pv, f.d, f.a);
    mm.forEach((v, k) => near(back[k], v, 1e-9, `round trip ${JSON.stringify([d, a])} `));
  }
  // a new pivot keeps the part where it is: same matrix, other numbers
  const before = freeMoveMatrix(WORLD_PIVOT, [3, 0, 0], [0, 0, 45]);
  const pv2 = { o: [10, 10, 0], x: [1, 0, 0], z: [0, 0, 1] };
  const g = freeMoveFields(before, pv2);
  const after = freeMoveMatrix(pv2, g.d, g.a);
  before.forEach((v, k) => near(after[k], v, 1e-9, 'same move about a new pivot '));
  near(g.a[2], 45, 1e-9);
  // inverse, identity, where the pivot goes
  assert.ok(isIdentity(mulMat(invertRigid(before), before), 1e-12));
  assert.ok(isIdentity(freeMoveMatrix(WORLD_PIVOT)));
  sameBox(movePivot(freeMoveMatrix(WORLD_PIVOT, [1, 2, 3]), WORLD_PIVOT).o, [1, 2, 3]);
});

test('resolver: every move type to the kernel form; moves saved before 0.8 read as before', () => {
  const params = { mx: 2, my: -3, ang: 90, ax: 30 };
  const doc = { paramValue: (n) => params[n], evalParams: () => new Map(), feature: () => null };
  const ctx = { doc, sketches: new Map() };
  const legacy = resolveFeature(ctx, { id: 'a', type: 'move', bodies: ['b'], dxParam: 'mx', dyParam: 'my', rotAxis: { kind: 'origin', name: 'Z' }, angleParam: 'ang' });
  assert.deepEqual(legacy.translate, [2, -3, 0]);
  assert.deepEqual(legacy.rotate, { axis: { kind: 'origin', name: 'Z' }, angle: 90 });
  const free = resolveFeature(ctx, { id: 'a', type: 'move', moveType: 'free', bodies: ['b'], dxParam: 'mx', axParam: 'ax', pivot: { o: [1, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } });
  freeMoveMatrix({ o: [1, 0, 0], x: [1, 0, 0], z: [0, 0, 1] }, [2, 0, 0], [30, 0, 0]).forEach((v, k) => near(free.m[k], v));
  const tr = resolveFeature(ctx, { id: 'a', type: 'move', moveType: 'translate', bodies: ['b'], dzParam: 'my' });
  assert.deepEqual(tr.translate, [0, 0, -3]);
  assert.equal(tr.m, undefined);
  assert.throws(() => resolveFeature(ctx, { id: 'a', type: 'move', moveType: 'rotate', bodies: ['b'], angleParam: 'ang' }), /axis/);
  const p2p = resolveFeature(ctx, { id: 'a', type: 'move', moveType: 'p2p', bodies: ['b'], from: { kind: 'origin' }, to: { kind: 'vertex', body: 'b', sig: { t: 'LINE' }, at: 'e' } });
  assert.deepEqual(p2p.from, { kind: 'xyz', p: [0, 0, 0] });
  assert.deepEqual(p2p.to, { kind: 'vertex', ref: { kind: 'edge', body: 'b', sig: { t: 'LINE' }, index: undefined }, at: 'e' });
  const p2pos = resolveFeature(ctx, { id: 'a', type: 'move', moveType: 'p2pos', bodies: ['b'], from: { kind: 'origin' }, pxParam: 'mx', pzParam: 'ang' });
  assert.deepEqual(p2pos.target, [2, 0, 90]);
  const an = resolveFeature(ctx, { id: 'n', type: 'anchor', parts: ['s'], to: 'p' });
  assert.deepEqual([an.type, an.parts, an.to, an.release], ['anchor', ['s'], 'p', false]);
  assert.deepEqual(resolveFeature(ctx, { id: 'n', type: 'anchor', parts: ['s'], to: 'p', release: true }).to, null);
});

// ====================================================================== the kernel
test('free move about a picked corner: the recorded 30 x 30 x 3 plate moved -2 47/64 along Y, then turned about Z', async () => {
  const p = plate('p', 30, 30, 3, { x0: -30 });
  const pivot = { o: [-30, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  const st = await run([p, mv('m', ['p'], { m: freeMoveMatrix(pivot, [0, -2.734375, 0], [0, 0, 0]) })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  sameBox(await box(1, 'p'), [-30, -2.734375, 0, 0, 27.265625, 3]);
  // turn 90 about Z at the low corner: x -30..0 / y 0..30 -> x -60..-30 / y 0..30
  await run([p, mv('m', ['p'], { m: freeMoveMatrix(pivot, [0, 0, 0], [0, 0, 90]) })]);
  sameBox(await box(1, 'p'), [-60, 0, 0, -30, 30, 3]);
});

test('translate, rotate about an origin axis, and a move saved before 0.8 (turn, then move)', async () => {
  const p = plate('p', 10, 6, 1);
  let st = await run([p, mv('m', ['p'], { translate: [5, 0, 2] })]);
  assert.equal(st[1].status, 'ok');
  sameBox(await box(1, 'p'), [5, 0, 2, 15, 6, 3]);
  st = await run([p, mv('m', ['p'], { rotate: { axis: { kind: 'origin', name: 'Z' }, angle: 90 } })]);
  sameBox(await box(1, 'p'), [-6, 0, 0, 0, 10, 1]);
  // the old form: rotate first, then translate
  st = await run([p, mv('m', ['p'], { rotate: { axis: { kind: 'origin', name: 'Z' }, angle: 90 }, translate: [0, 0, 5] })]);
  sameBox(await box(1, 'p'), [-6, 0, 5, 0, 10, 6]);
});

test('point to point: a corner onto a corner, exactly; a hole center; point to position', async () => {
  const a = plate('a', 4, 2, 1);
  const b = plate('b', 3, 3, 0.5, { x0: 10, y0: 10, holes: [{ c: [11.5, 11.5], d: 0.5 }] });
  await run([a, b]);
  const ea = handlers.topoSigs({ index: 1, bodyId: 'a' }).edges;
  const eb = handlers.topoSigs({ index: 1, bodyId: 'b' }).edges;
  // a's corner at (4, 2, 1) and b's corner at (10, 10, 0.5)
  const at = (edges, p) => {
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!e.s || e.t !== 'LINE') continue;
      if (Math.hypot(e.s[0] - p[0], e.s[1] - p[1], e.s[2] - p[2]) < 1e-9) return { kind: 'vertex', ref: { kind: 'edge', body: e.body ?? null, index: i }, at: 's' };
      if (Math.hypot(e.e[0] - p[0], e.e[1] - p[1], e.e[2] - p[2]) < 1e-9) return { kind: 'vertex', ref: { kind: 'edge', body: e.body ?? null, index: i }, at: 'e' };
    }
    throw new Error(`no edge ends at ${p}`);
  };
  const from = at(ea, [4, 2, 1]); from.ref.body = 'a';
  const to = at(eb, [10, 10, 0.5]); to.ref.body = 'b';
  let st = await run([a, b, mv('m', ['a'], { from, to })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  sameBox(await box(2, 'a'), [6, 8, -0.5, 10, 10, 0.5]);
  // onto the hole's center on b's top face
  const hi = eb.findIndex((e) => e.t === 'CIRCLE' && Math.abs(e.cc[2] - 0.5) < 1e-9);
  assert.ok(hi >= 0);
  st = await run([a, b, mv('m', ['a'], { from, to: { kind: 'center', ref: { kind: 'edge', body: 'b', index: hi } } })]);
  sameBox(await box(2, 'a'), [7.5, 9.5, -0.5, 11.5, 11.5, 0.5]);
  // point to position: that corner to (0, 0, 0)
  st = await run([a, b, mv('m', ['a'], { from, target: [0, 0, 0] })]);
  sameBox(await box(2, 'a'), [-4, -2, -1, 0, 0, 0]);
  // a point that cannot be read is an error, in shop words
  st = await run([a, b, mv('m', ['a'], { from: { kind: 'center', ref: { kind: 'edge', body: 'a', index: 0 } }, target: [0, 0, 0] })]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /round edge/);
});

test('copies: the copy moves, the original stays; old copies too', async () => {
  const p = plate('p', 2, 2, 1);
  const st = await run([p, mv('m', ['p'], { copy: true, m: freeMoveMatrix(WORLD_PIVOT, [0, 0, 5], [0, 0, 0]) })]);
  assert.deepEqual(st[1].result.created, ['m:p']);
  sameBox(await box(1, 'p'), [0, 0, 0, 2, 2, 1]);
  sameBox(await box(1, 'm:p'), [0, 0, 5, 2, 2, 6]);
});

test('anchors: what rides on a moved part moves with it, a part moved alone moves alone, copies bring theirs, release', async () => {
  const p = plate('p', 10, 10, 1);
  const s = plate('s', 1, 1, 2, { x0: 2, y0: 2, z0: 1 });       // a block standing on the plate
  const t = plate('t', 1, 1, 1, { x0: 2, y0: 2, z0: 3 });       // and one on the block (rides on s)
  const base = [p, s, t, anchorF('a1', ['s'], 'p'), anchorF('a2', ['t'], 's')];
  let st = await run([...base, mv('m', ['p'], { translate: [5, 0, 0] })]);
  assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => x.message)));
  sameBox(await box(5, 'p'), [5, 0, 0, 15, 10, 1]);
  sameBox(await box(5, 's'), [7, 2, 1, 8, 3, 3], 1e-6, 'anchored ');
  sameBox(await box(5, 't'), [7, 2, 3, 8, 3, 4], 1e-6, 'anchored to the anchored ');
  assert.deepEqual(new Set(st[5].result.modified), new Set(['p', 's', 't']));
  // the UI is told what rides on what
  const info = Object.fromEntries(all(5).map((b) => [b.id, b]));
  assert.equal(info.s.anchor, 'p');
  assert.equal(info.t.anchor, 's');
  assert.equal(info.p.anchor, undefined);
  // the anchored block moved on its own: just it (and what rides on it); the plate stays
  st = await run([...base, mv('m', ['s'], { translate: [0, 3, 0] })]);
  sameBox(await box(5, 'p'), [0, 0, 0, 10, 10, 1]);
  sameBox(await box(5, 's'), [2, 5, 1, 3, 6, 3]);
  sameBox(await box(5, 't'), [2, 5, 3, 3, 6, 4]);
  // copy the plate: its parts come along as copies riding on the copy
  st = await run([...base, mv('m', ['p'], { copy: true, translate: [0, 0, 10] })]);
  assert.deepEqual(new Set(st[5].result.created), new Set(['m:p', 'm:s', 'm:t']));
  const ci = Object.fromEntries(all(5).map((b) => [b.id, b]));
  assert.equal(ci['m:s'].anchor, 'm:p');
  assert.equal(ci['m:t'].anchor, 'm:s');
  assert.equal(ci.s.anchor, 'p', 'the originals keep theirs');
  sameBox(await box(5, 'm:t'), [2, 2, 13, 3, 3, 14]);
  // released: the plate moves alone
  st = await run([...base, releaseF('r', ['s']), mv('m', ['p'], { translate: [5, 0, 0] })]);
  sameBox(await box(6, 's'), [2, 2, 1, 3, 3, 3], 1e-6, 'released stays ');
  assert.equal(Object.fromEntries(all(6).map((b) => [b.id, b])).s.anchor, undefined);
});

test('anchor refusals: itself, a loop, a missing part; the bodies left behind by Combine hand their parts on', async () => {
  const p = plate('p', 10, 10, 1);
  const s = plate('s', 1, 1, 2, { x0: 2, y0: 2, z0: 1 });
  let st = await run([p, s, anchorF('a', ['p'], 'p')]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /itself/);
  st = await run([p, s, anchorF('a1', ['s'], 'p'), anchorF('a2', ['p'], 's')]);
  assert.equal(st[3].status, 'error');
  assert.match(st[3].message, /release it first/);
  st = await run([p, s, anchorF('a', ['s'], 'gone')]);
  assert.equal(st[2].status, 'error');
  // combine: s joins into a bracket b; what rode on s now rides on b
  const b = plate('b', 1, 1, 1, { x0: 2, y0: 2, z0: 3 });
  const bolt = plate('bolt', 0.25, 0.25, 0.5, { x0: 2.4, y0: 2.4, z0: 4 });
  const comb = { id: 'c', type: 'combine', target: 'b', tools: ['s'], op: 'join', keepTools: false, newBody: false };
  st = await run([p, s, b, bolt, anchorF('a', ['bolt'], 's'), comb, mv('m', ['b'], { translate: [0, 0, 1] })]);
  assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => x.message)));
  sameBox(await box(6, 'bolt'), [2.4, 2.4, 5, 2.65, 2.65, 5.5]);
});

test('machine axes carry anchored parts; Insert Part anchors its whole stack to the part it goes into', async () => {
  const p = plate('p', 6, 4, 0.5, { holes: [{ c: [1, 1], d: 0.281 }] });
  const s = plate('s', 1, 1, 1, { x0: 4, y0: 2, z0: 0.5 });
  await run([p, s]);
  const { edges } = handlers.topoSigs({ index: 1, bodyId: 'p' });
  const hi = edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.hypot(e.cc[0] - 1, e.cc[1] - 1, e.cc[2] - 0.5) < 1e-6);
  const at = { kind: 'edge', ref: { kind: 'edge', body: 'p', index: hi } };
  const part = (anchor) => ({ id: 'b', type: 'part', spec: { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, fit: false, stack: { headWasher: 'sae', nut: 'hex' }, at: [at], flip: false, angle: 0, offset: 0, anchor });
  // anchored (new Insert Parts): the stack rides on the plate
  let st = await run([p, s, part(true), mv('m', ['p'], { translate: [0, 0, 10] })]);
  assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => x.message)));
  const ids = st[2].result.created;
  assert.deepEqual(new Set(ids), new Set(['b~0w', 'b~0', 'b~0n']));
  const info = Object.fromEntries(all(3).map((x) => [x.id, x]));
  for (const id of ids) assert.equal(info[id].anchor, 'p', `${id} rides on the plate`);
  for (const id of ids) assert.ok((await box(3, id))[2] > 9, `${id} moved with the plate`);
  // not anchored (Insert Parts saved before 0.8): the stack stays
  st = await run([p, s, part(undefined), mv('m', ['p'], { translate: [0, 0, 10] })]);
  for (const id of ids) assert.ok((await box(3, id))[5] < 2, `${id} stayed`);
  // a machine axis moving the plate carries the anchored stack, and an anchored block
  const axis = { id: 'x', type: 'maxis', name: 'X', bodies: ['p'], kind: 'linear', axis: { kind: 'origin', name: 'X' }, pos: 7, min: null, max: null };
  st = await run([p, s, part(true), anchorF('a', ['s'], 'p'), axis]);
  assert.ok(st.every((x) => x.status === 'ok'), JSON.stringify(st.map((x) => x.message)));
  sameBox(await box(4, 's'), [11, 2, 0.5, 12, 3, 1.5]);
  const screw = await box(4, 'b~0');
  near((screw[0] + screw[3]) / 2, 8, 1e-3, 'screw center x ');
});
