// 0.113.0 threads: the thread data (unified, metric, pipe; notes; nearest size), and in the kernel the Thread command
// (cosmetic changes nothing, modeled cuts a helical groove outside or inside, left hand, length and offset, a pipe
// thread on a cone) and the Hole's Tapped (tap drill, thread depth, modeled), Taper Tapped and On Face placement.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { threadSizes, threadDesignations, threadRow, threadClasses, threadNote, nearestThread, threadSpec, nptDiameters, holeDefaults } from '../src/parts/threads.js';
import { threadOf } from '../src/parts/catalog.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const box = (id, w, l, h) => ({ id, type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w, l, h, op: 'new' });
const rod = (id, r, h) => ({ id, type: 'primitive', shape: 'cylinder', frame: XY, r, h, center: [0, 0], op: 'new' });
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const props = (index, id) => handlers.massProps({ index, bodyId: id });
async function faces(index, body, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: body })).faces;
  return sigs.filter(pred).map((s) => ({ kind: 'face', body, sig: s }));
}
async function edges(index, body, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: body })).edges;
  return sigs.filter(pred).map((s) => ({ kind: 'edge', body, sig: s }));
}

test('the data: unified rows from the parts library and the new file, metric in inches, pipe threads', () => {
  assert.ok(threadSizes('unified').includes('1/4'));
  assert.deepEqual(threadDesignations('unified', '1/4'), ['1/4-20 UNC', '1/4-28 UNF']);
  const r = threadRow('unified', '1/4-20 UNC');
  assert.equal(r.tapDrillDia, threadOf('1/4-20').tap_drill_dia, 'the parts library row is used as it is');
  near(r.pitch, 0.05, 1e-12);
  const m = threadRow('metric', 'M10x1.5');
  near(m.d, 10 / 25.4, 1e-12); near(m.tapDrillDia, 8.5 / 25.4, 1e-12);
  assert.deepEqual(threadDesignations('metric', 'M10'), ['M10x1.5', 'M10x1.25', 'M10x1']);
  const p = threadRow('npt', '1/2-14 NPT');
  near(p.d, 0.84, 1e-12);
  const at0 = nptDiameters(p, 0), at1 = nptDiameters(p, 1);
  near(at0.pitch - at1.pitch, 1 / 16, 1e-12, 'taper 1 in 16 on the diameter: ');
  assert.deepEqual(threadClasses('unified', true), ['1B', '2B', '3B']);
  assert.deepEqual(threadClasses('npt', true), []);
  assert.equal(threadNote({ type: 'unified', designation: '1/4-20 UNC', cls: '2B', hand: 'right' }), '1/4-20 UNC-2B');
  assert.equal(threadNote({ type: 'metric', designation: 'M6x1', cls: '6g', hand: 'left' }), 'M6x1-6g LH');
  assert.equal(threadNote({ type: 'npt', designation: '1/2-14 NPT', cls: '', hand: 'right' }), '1/2-14 NPT');
  assert.equal(nearestThread('unified', 0.5, false), '1/2-13 UNC');
  assert.equal(nearestThread('unified', 0.421875, true), '1/2-13 UNC');
  assert.equal(nearestThread('metric', 6 / 25.4, false), 'M6x1');
  assert.equal(threadSpec({ type: 'unified', designation: '3/8-16 UNC' }, true).cls, '2B');
  assert.throws(() => threadSpec({ type: 'unified', designation: '3/8-99 UNC' }, false), /not a Unified/);
  assert.throws(() => threadSpec({ type: 'metric', designation: 'M6x1', cls: '2A' }, false), /Class "2A"/);
});

const SPEC = (des, internal, o = {}) => ({ ...threadSpec({ type: o.type || 'unified', designation: des, hand: o.hand }, internal), internal });

test('Thread, cosmetic: nothing changes; a face that is not round is refused; a size far off is said', async () => {
  await run([rod('r', 0.25, 2)]);
  const side = await faces(0, 'r', (s) => s.t === 'CYLINDRE');
  const st = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: side, modeled: false, full: true, spec: SPEC('1/2-13 UNC', false) }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near((await props(1, 'r')).volume, Math.PI * 0.0625 * 2, 1e-9);
  const off = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: side, modeled: false, full: true, spec: SPEC('1-8 UNC', false) }]);
  assert.equal(off[1].status, 'warn');
  assert.match(off[1].message, /wants about/);
  const top = await faces(0, 'r', (s) => s.t === 'PLANE');
  const flat = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: top.slice(0, 1), modeled: false, full: true, spec: SPEC('1/2-13 UNC', false) }]);
  assert.equal(flat[1].status, 'error');
  assert.match(flat[1].message, /round face/);
});

test('Thread, modeled on a rod: the groove takes 5H/8 deep material off along the length; left hand mirrors it', async () => {
  const L = 1, P = 1 / 13;
  await run([rod('r', 0.25, 2)]);
  const side = await faces(0, 'r', (s) => s.t === 'CYLINDRE');
  const t0 = Date.now();
  const st = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: side, at: [[0.25, 0, 2]], modeled: true, full: false, length: L, offset: 0, spec: SPEC('1/2-13 UNC', false) }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const ms = Date.now() - t0;
  const p = await props(1, 'r');
  const v0 = Math.PI * 0.0625 * 2;
  // the groove's section (trapezoid P/4 at the root, 7P/8 at the face, 5H/8 deep) turned at its radius, for the length
  const h = 0.625 * 0.866025 * P;
  const area = (P / 4 + 7 * P / 8) / 2 * h;
  const removed = v0 - p.volume;
  near(removed, area * 2 * Math.PI * (0.25 - h / 2) * (L / P), 0.12 * removed, 'groove volume: ');
  // the top end threaded (picked near z = 2): the groove's material is gone near the top, the bottom is whole
  assert.ok(p.center[2] < 1 - 1e-4, `centroid moves down ${p.center[2]} (${ms} ms)`);
  assert.equal((await handlers.checkBody({ index: 1, bodyId: 'r' })).valid, true);
  const left = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: side, at: [[0.25, 0, 2]], modeled: true, full: false, length: L, offset: 0, spec: SPEC('1/2-13 UNC', false, { hand: 'left' }) }]);
  assert.equal(left[1].status, 'ok', left[1].message);
  near((await props(1, 'r')).volume, p.volume, 1e-4);
  const past = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: side, modeled: false, full: false, length: 1.5, offset: 0.75, spec: SPEC('1/2-13 UNC', false) }]);
  assert.equal(past[1].status, 'error');
  assert.match(past[1].message, /runs past the face/);
});

test('Thread, modeled Full Length (round 1 fix): the groove runs out past both free ends; the body is kept, one valid piece', async () => {
  // a 1/2" x 2" rod threaded its whole length: 0.113.0's first build cut nothing here (and lost a 6" rod's body)
  const P = 1 / 13;
  await run([rod('r', 0.25, 2)]);
  const side = await faces(0, 'r', (s) => s.t === 'CYLINDRE');
  const st = await run([rod('r', 0.25, 2), { id: 't', type: 'thread', faces: side, modeled: true, full: true, spec: SPEC('1/2-13 UNC', false) }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const v0 = Math.PI * 0.0625 * 2;
  const h = 0.625 * 0.866025 * P;
  const area = (P / 4 + 7 * P / 8) / 2 * h;
  const removed = v0 - (await props(1, 'r')).volume;
  near(removed, area * 2 * Math.PI * (0.25 - h / 2) * (2 / P), 0.12 * removed, 'the groove the whole length: ');
  assert.equal(handlers.display({ index: 1, quality: 0.5 }).result.all.length, 1, 'one body');
  assert.equal((await handlers.checkBody({ index: 1, bodyId: 'r' })).valid, true);
  // a dialog's preview does not wait for the cut: the groove is shown as its own shape, the rod as it is
  const pv = await handlers.preview({ index: 1, feature: { id: 't', type: 'thread', faces: side, modeled: true, full: true, spec: SPEC('1/2-13 UNC', false) } });
  assert.deepEqual(pv.result.bodies.map((b) => b.id), ['t~groove~r']);
  assert.deepEqual(pv.result.removed, []);
});

test('Hole defaults come from the drill data: the 3/8 screw\'s normal clearance (13/32), the counterbore and depths', () => {
  assert.deepEqual(holeDefaults(), { dia: '13/32 in', cbDia: '5/8 in', cbDepth: '1/4 in', csDia: '3/4 in', depth: '1/2 in', threadDepth: '3/8 in' });
});

test('Thread, modeled in a hole: the teeth cut into the wall; a pipe thread on a cone', async () => {
  const plate = [box('b', 2, 2, 0.75), { id: 'h', type: 'hole', points: [{ p: [1, 1, 0.75], d: [0, 0, -1] }], kind: 'simple', through: true, dia: 0.421875, depth: 0 }];
  await run(plate);
  const wall = await faces(1, 'b', (s) => s.t === 'CYLINDRE');
  assert.equal(wall.length > 0, true);
  const st = await run([...plate, { id: 't', type: 'thread', faces: wall, modeled: true, full: true, spec: SPEC('1/2-13 UNC', true) }]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const before = (await props(1, 'b')).volume, after = (await props(2, 'b')).volume;
  assert.ok(after < before - 0.005, `${before} -> ${after}`);
  assert.equal((await handlers.checkBody({ index: 2, bodyId: 'b' })).valid, true);
});

test('Hole: Tapped (tap drill, thread depth, cosmetic and modeled), Taper Tapped, On Face', async () => {
  const spec = SPEC('3/8-16 UNC', true);
  const pt = [{ p: [1, 1, 1], d: [0, 0, -1] }];
  const tapped = (o) => ({ id: 'h', type: 'hole', points: pt, kind: 'simple', through: false, dia: 0.1, depth: 0.75, tipAngle: 118, tap: 'tapped', thread: spec, threadDepth: 0.5, modeled: false, ...o });
  let st = await run([box('b', 2, 2, 1), tapped()]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const cos = (await props(1, 'b')).volume;
  const r = spec.tapDrillDia / 2;
  const tip = r / Math.tan(59 * Math.PI / 180);
  near(4 - cos, Math.PI * r * r * 0.75 + Math.PI * r * r * tip / 3, 2e-4, 'the tap drill, not the 0.1 diameter: ');
  st = await run([box('b', 2, 2, 1), tapped({ modeled: true })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.ok((await props(1, 'b')).volume < cos - 0.002, 'the modeled thread cuts more');
  assert.equal((await handlers.checkBody({ index: 1, bodyId: 'b' })).valid, true);
  // taper tapped: a 1/2 NPT, cosmetic
  const npt = SPEC('1/2-14 NPT', true, { type: 'npt' });
  const minorTop = nptDiameters(npt, 0).minor;
  st = await run([box('b', 2, 2, 1), { id: 'h', type: 'hole', points: pt, kind: 'simple', through: false, depth: 0.75, tap: 'tapered', thread: { ...npt, minorTop }, threadDepth: npt.l2, modeled: false }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const v = 4 - (await props(1, 'b')).volume;
  const r0 = minorTop / 2, r1 = r0 - npt.l2 / 32;
  const cone = Math.PI * npt.l2 / 3 * (r0 * r0 + r0 * r1 + r1 * r1);
  assert.ok(v > cone * 0.99, `cone ${cone} removed ${v}`);
  // On Face: 1/2 from the front edge, 3/4 from the left edge, on the top face
  await run([box('b', 2, 2, 1)]);
  const top = (await faces(0, 'b', (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6))[0];
  const front = (await edges(0, 'b', (s) => Math.abs(s.s[2] - 1) < 1e-6 && Math.abs(s.e[2] - 1) < 1e-6 && Math.abs(s.s[1]) < 1e-6 && Math.abs(s.e[1]) < 1e-6))[0];
  const leftE = (await edges(0, 'b', (s) => Math.abs(s.s[2] - 1) < 1e-6 && Math.abs(s.e[2] - 1) < 1e-6 && Math.abs(s.s[0]) < 1e-6 && Math.abs(s.e[0]) < 1e-6))[0];
  st = await run([box('b', 2, 2, 1), { id: 'h', type: 'hole', points: [{ kind: 'face', face: top, e1: front, e2: leftE, o1: 0.5, o2: 0.75, at: [1, 1, 1] }], kind: 'simple', through: true, dia: 0.25, depth: 0 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const wall = (await handlers.topoSigs({ index: 1, bodyId: 'b' })).faces.find((s) => s.t === 'CYLINDRE');
  near(wall.ap[0], 0.75, 1e-6, 'x: '); near(wall.ap[1], 0.5, 1e-6, 'y: ');
  const q = await handlers.f113Query({ index: 0, ask: 'offsets', e1: front, e2: leftE, p: [0.3, 0.4, 1] });
  near(q[0], 0.4, 1e-9); near(q[1], 0.3, 1e-9);
  const round = await handlers.f113Query({ index: 1, ask: 'round', refs: [{ kind: 'face', body: 'b', sig: wall }] });
  assert.equal(round[0].internal, true); near(round[0].dia, 0.25, 1e-9);
});
