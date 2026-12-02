// (0.113.0) The kernel side of patterns and mirrors of features, faces and components, Pattern on Path, suppressed
// copies, Pipe, Sphere, Torus, Rib, Web, Emboss, Thicken and the new construction (Tangent Plane, Plane Along Path,
// Plane Through Two Edges, Construction Points, Axis Perpendicular at Point). Made-up parts; volumes against the
// sums worked by hand; every body the validity gate passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { measurePath } from '../src/kernel/pathlen.js';
import { mirrorMatrix } from '../src/kernel/features/patterns.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const XZ = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] };
const at = (z) => ({ ...XY, o: [0, 0, z] });
const rect = (x0, y0, x1, y1) => ({ outer: [
  { type: 'line', a: [x0, y0], b: [x1, y0] }, { type: 'line', a: [x1, y0], b: [x1, y1] },
  { type: 'line', a: [x1, y1], b: [x0, y1] }, { type: 'line', a: [x0, y1], b: [x0, y0] }], holes: [] });
const circ = (cx, cy, r) => ({ outer: [{ type: 'arc', c: [cx, cy], r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [cx, cy], r, a0: Math.PI, a1: Math.PI * 2, ccw: true }], holes: [] });
const extrude = (id, region, frame, d, op = 'new', extra = {}) => ({ id, type: 'extrude', profiles: [{ frame, region }], faces: [], mode: 'one', d1: d, d2: 0, ext1: 'distance', ext2: 'distance', to1: null, to2: null, toOffset1: 0, taper1: 0, taper2: 0, startOffset: 0, flip: false, op, targets: null, ...extra });
const plate = () => extrude('plate', rect(0, 0, 10, 4), XY, 0.5);
const boss = (op = 'join') => extrude('boss', circ(1, 2, 0.5), at(0.5), 1, op);

async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const props = (index, id) => handlers.massProps({ index, bodyId: id });
const bodies = (index) => handlers.display({ index, quality: 0.5 }).result.all.map((b) => b.id);
const ok = (st) => st.forEach((s, i) => assert.notEqual(s.status, 'error', `step ${i}: ${s.message}`));
const valid = async (index, id) => assert.ok((await handlers.checkBody({ index, bodyId: id })).valid, `${id} is valid`);
const PLATE = 10 * 4 * 0.5, BOSS = Math.PI * 0.25;

test('Rectangular Pattern of a feature: the boss built again at each copy, joined to the plate (Identical and Adjust)', async () => {
  for (const compute of ['identical', 'adjust']) {
    const st = await run([plate(), boss(), { id: 'pat', type: 'pattern', kind: 'rect', objects: 'features', feats: [boss()], compute, dir1: { kind: 'origin', name: 'X' }, n1: 4, s1: 2, extent1: false, dir2: null, n2: 1, s2: 0 }]);
    ok(st);
    assert.deepEqual(bodies(2), ['plate'], 'one body: every copy joined');
    near((await props(2, 'plate')).volume, PLATE + 4 * BOSS, 1e-6, `${compute}: `);
    await valid(2, 'plate');
  }
});

test('a suppressed copy is left out; the others keep their places', async () => {
  const st = await run([plate(), boss(), { id: 'pat', type: 'pattern', kind: 'rect', objects: 'features', feats: [boss()], compute: 'identical', dir1: { kind: 'origin', name: 'X' }, n1: 4, s1: 2, extent1: false, dir2: null, n2: 1, s2: 0, skip: ['2.0'] }]);
  ok(st);
  near((await props(2, 'plate')).volume, PLATE + 3 * BOSS, 1e-6);
  const p = await props(2, 'plate');
  near(p.bbox.max[2], 1.5, 1e-6);
});

test('Adjust builds a cut again where each copy lands (through the thin half and the thick half)', async () => {
  // a stepped plate: half 0.5 thick, half 1 thick; a pocket cut down "to" the bottom face of the plate
  const step = extrude('step', rect(5, 0, 10, 4), at(0.5), 0.5, 'join');
  const hole = extrude('hole', circ(1, 2, 0.25), at(3), -10, 'cut');
  const st = await run([plate(), step, hole, { id: 'pat', type: 'pattern', kind: 'rect', objects: 'features', feats: [hole], compute: 'adjust', dir1: { kind: 'origin', name: 'X' }, n1: 2, s1: 7, extent1: false, dir2: null, n2: 1, s2: 0 }]);
  ok(st);
  const hv = Math.PI * 0.0625;
  near((await props(3, 'plate')).volume, PLATE + 5 * 4 * 0.5 - hv * 0.5 - hv * 1, 1e-6);
});

test('Circular Pattern of a cut feature and of faces (a pocket cut, a boss joined)', async () => {
  const disc = extrude('disc', circ(0, 0, 4), XY, 0.5);
  const hole = extrude('h', circ(3, 0, 0.25), at(1), -2, 'cut');
  const st = await run([disc, hole, { id: 'pat', type: 'pattern', kind: 'circ', objects: 'features', feats: [hole], compute: 'identical', axis: { kind: 'origin', name: 'Z' }, n: 6, angle: 360, full: true }]);
  ok(st);
  near((await props(2, 'disc')).volume, Math.PI * 16 * 0.5 - 6 * Math.PI * 0.0625 * 0.5, 1e-6);
  // the same with the hole's face picked: Faces copies the hole (a cut, it was no material)
  const sig = (await handlers.topoSigs({ index: 1, bodyId: 'disc' })).faces;
  const k = sig.findIndex((s) => s.t === 'CYLINDRE' && s.r !== undefined && Math.abs(s.r - 0.25) < 1e-9);
  assert.ok(k >= 0, 'the hole wall');
  const st2 = await run([disc, hole, { id: 'pat', type: 'pattern', kind: 'circ', objects: 'faces', faces: [{ kind: 'face', body: 'disc', sig: sig[k] }], axis: { kind: 'origin', name: 'Z' }, n: 4, angle: 360, full: true }]);
  ok(st2);
  near((await props(2, 'disc')).volume, Math.PI * 16 * 0.5 - 4 * Math.PI * 0.0625 * 0.5, 1e-6);
  await valid(2, 'disc');
  // a boss's faces: material, joined
  const st3 = await run([plate(), boss()]);
  ok(st3);
  const bs = (await handlers.topoSigs({ index: 1, bodyId: 'plate' })).faces;
  const picks = bs.map((s, i) => [s, i]).filter(([s]) => (s.t === 'CYLINDRE') || (s.t === 'PLANE' && Math.abs(s.c[2] - 1.5) < 1e-9)).map(([s]) => ({ kind: 'face', body: 'plate', sig: s }));
  assert.equal(picks.length, 2, 'the boss side and top');
  const st4 = await run([plate(), boss(), { id: 'pat', type: 'pattern', kind: 'rect', objects: 'faces', faces: picks, dir1: { kind: 'origin', name: 'X' }, n1: 3, s1: 3, extent1: false, dir2: null, n2: 1, s2: 0 }]);
  ok(st4);
  near((await props(2, 'plate')).volume, PLATE + 3 * BOSS, 1e-6);
});

test('Pattern on Path: copies along a line and an arc, Path Direction turns them', async () => {
  const P = measurePath([{ type: 'line', a: [0, 0, 0], b: [4, 0, 0] }, { type: 'arc', s: [4, 0, 0], m: [4 + 2 * Math.SQRT1_2, 2 - 2 * Math.SQRT1_2, 0], e: [6, 2, 0] }]);
  near(P.length, 4 + Math.PI, 1e-9, 'length: ');
  const end = P.at(P.length);
  near(end.p[0], 6, 1e-9); near(end.p[1], 2, 1e-9); near(end.t[1], 1, 1e-6);
  const block = extrude('blk', rect(-0.25, -0.25, 0.25, 0.25), XY, 0.5);
  const pathF = { id: 'pp', type: 'pattern', kind: 'path', objects: 'bodies', bodies: ['blk'], path: [{ type: 'line', a: [0, 0, 0], b: [4, 0, 0] }, { type: 'arc', s: [4, 0, 0], m: [4 + 2 * Math.SQRT1_2, 2 - 2 * Math.SQRT1_2, 0], e: [6, 2, 0] }], n: 3, d: 4 + Math.PI, extent: true, start: 0, orient: 'path' };
  const st = await run([block, pathF]);
  ok(st);
  const last = bodies(1).find((b) => b.endsWith(':2'));
  assert.ok(last, 'the last copy');
  const p = await props(1, last);
  near((p.bbox.min[0] + p.bbox.max[0]) / 2, 6, 1e-6); near((p.bbox.min[1] + p.bbox.max[1]) / 2, 2, 1e-6);
  near(p.volume, 0.125, 1e-9);
});

test('Mirror of features (Identical and Adjust), of faces and of a component', async () => {
  for (const compute of ['identical', 'adjust']) {
    const st = await run([plate(), boss(), { id: 'm', type: 'mirror', objects: 'features', feats: [boss()], compute, plane: { kind: 'frame', frame: { o: [5, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] } } }]);
    ok(st);
    const p = await props(2, 'plate');
    near(p.volume, PLATE + 2 * BOSS, 1e-6, `${compute}: `);
  }
  // a revolved knob mirrored with Adjust turns the right way
  const knobProf = { id: 'k', type: 'revolve', profiles: [{ frame: XZ, region: rect(1, 0.5, 1.5, 1) }], faces: [], axis: { kind: 'line', o: [1, 0, 0], d: [0, 0, 1] }, mode: 'angle', angle1: 90, angle2: 0, op: 'join', targets: null };
  const st = await run([plate(), knobProf, { id: 'm', type: 'mirror', objects: 'features', feats: [knobProf], compute: 'adjust', plane: { kind: 'frame', frame: { o: [5, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] } } }]);
  ok(st);
  const one = (await props(1, 'plate')).volume - PLATE;
  near((await props(2, 'plate')).volume, PLATE + 2 * one, 1e-6, 'the knob mirrored: ');
  const bb = (await props(2, 'plate')).bbox;
  near(bb.min[1] + bb.max[1], 4, 1e-6, 'the mirrored knob keeps to the same side');
  // a component mirrored: a new component with its body mirrored
  const comp = { id: 'c', type: 'component', comps: [{ name: 'Lug', bodies: ['lug'] }] };
  const lug = extrude('lug', rect(1, 1, 2, 2), XY, 1);
  const st2 = await run([lug, comp, { id: 'm', type: 'mirror', objects: 'comps', comps: ['c#0'], plane: { kind: 'origin', name: 'YZ' } }]);
  ok(st2);
  const d = handlers.display({ index: 2, quality: 0.5 }).result;
  assert.equal(d.comps.length, 2, 'a new component');
  const copy = d.all.find((b) => b.id !== 'lug');
  assert.ok(copy && copy.comp && copy.comp !== 'c#0', 'the mirrored body is in the new component');
  near((await props(2, copy.id)).bbox.max[0], -1, 1e-9);
});

test('Rectangular Pattern of a component: a component a copy', async () => {
  const lug = extrude('lug', rect(0, 0, 1, 1), XY, 1);
  const st = await run([lug, { id: 'c', type: 'component', comps: [{ name: 'Lug', bodies: ['lug'] }] }, { id: 'p', type: 'pattern', kind: 'rect', objects: 'comps', comps: ['c#0'], dir1: { kind: 'origin', name: 'Y' }, n1: 3, s1: 2, extent1: false, dir2: null, n2: 1, s2: 0 }]);
  ok(st);
  const d = handlers.display({ index: 2, quality: 0.5 }).result;
  assert.equal(d.comps.length, 3);
  assert.equal(d.all.length, 3);
  const ys = await Promise.all(d.all.map(async (b) => (await props(2, b.id)).bbox.min[1]));
  assert.deepEqual(ys.map((y) => Math.round(y)).sort(), [0, 2, 4]);
});

test('Pipe: round, square and triangular sections, hollow, a distance short of the whole path', async () => {
  const path1 = [{ type: 'line', a: [0, 0, 0], b: [10, 0, 0] }];
  const P = (o) => ({ id: 'p', type: 'pipe', path: path1, pathEdges: [], section: 'circle', size: 1, hollow: false, wall: 0.1, dist: 1, op: 'new', ...o });
  for (const [o, v] of [[{}, Math.PI * 0.25 * 10], [{ section: 'square' }, 10], [{ section: 'triangle' }, (Math.sqrt(3) / 4) * 10],
    [{ hollow: true }, Math.PI * (0.25 - 0.16) * 10], [{ dist: 0.5 }, Math.PI * 0.25 * 5], [{ section: 'square', hollow: true, wall: 0.25 }, (1 - 0.25) * 10]]) {
    const st = await run([P(o)]);
    ok(st);
    near((await props(0, 'p')).volume, v, 1e-5, `${JSON.stringify(o)}: `);
    await valid(0, 'p');
  }
  // round bar along a bend: a line, a quarter arc of radius 3, a line
  const bend = [{ type: 'line', a: [0, 0, 0], b: [5, 0, 0] }, { type: 'arc', s: [5, 0, 0], m: [5 + 3 * Math.SQRT1_2, 3 - 3 * Math.SQRT1_2, 0], e: [8, 3, 0] }, { type: 'line', a: [8, 3, 0], b: [8, 8, 0] }];
  const st = await run([P({ path: bend, size: 0.5 })]);
  ok(st);
  near((await props(0, 'p')).volume, Math.PI * 0.0625 * (10 + 1.5 * Math.PI), 1e-4);
  const bad = await run([P({ hollow: true, wall: 0.6 })]);
  assert.equal(bad[0].status, 'error');
  assert.match(bad[0].message, /Wall Thickness/);
});

test('Sphere and Torus on a plane: their volumes, the torus positions, a sphere cut from a block', async () => {
  let st = await run([{ id: 's', type: 'sphere', frame: XY, center: [1, 1, 5], d: 2, op: 'new' }]);
  ok(st);
  const p = await props(0, 's');
  near(p.volume, (4 / 3) * Math.PI, 1e-6);
  near(p.center[2], 0, 1e-9, 'centered on the plane: ');
  for (const [pos, R] of [['inside', 2.5], ['center', 2], ['outside', 1.5]]) {
    st = await run([{ id: 't', type: 'torus', frame: XY, d1: 4, d2: 1, position: pos, op: 'new' }]);
    ok(st);
    near((await props(0, 't')).volume, 2 * Math.PI ** 2 * R * 0.25, 1e-6, `${pos}: `);
  }
  st = await run([{ id: 't', type: 'torus', frame: XY, d1: 1, d2: 1, position: 'outside', op: 'new' }]);
  assert.equal(st[0].status, 'error');
  st = await run([extrude('b', rect(-2, -2, 2, 2), XY, 2), { id: 's', type: 'sphere', frame: at(2), d: 2, op: 'cut' }]);
  ok(st);
  near((await props(1, 'b')).volume, 32 - (2 / 3) * Math.PI, 1e-6);
});

test('Rib: a line across the inside corner of an angle grows to the two legs', async () => {
  // an angle: a 4 x 0.5 base and a 0.5 x 4 leg, 2 deep (along Y); the rib's line from (0.5, 3) to (3, 0.5) on XZ at y = -1
  const base = extrude('a', rect(0, 0, 4, 0.5), XZ, -2);
  const leg = extrude('l', rect(0, 0, 0.5, 4), XZ, -2, 'join');
  const fr = { ...XZ, o: [0, 1, 0] };
  const line = [{ type: 'line', a: [0.5, 1, 3], b: [3, 1, 0.5] }];
  const st = await run([base, leg, { id: 'r', type: 'rib', frame: fr, curves: [line], thick: 'symmetric', t: 0.25, t2: 0, depth: 'next', d: 0, flip: false, flipDepth: false, op: 'join', targets: null }]);
  ok(st);
  const v0 = (await props(1, 'a')).volume, v1 = (await props(2, 'a')).volume;
  near(v1 - v0, 0.5 * 2.5 * 2.5 * 0.25, 1e-6, 'the triangle between the line and the legs, 1/4 thick: ');
  await valid(2, 'a');
  // a Depth instead: a strip 0.5 deep along the line (with the ends running to the legs)
  const st2 = await run([base, leg, { id: 'r', type: 'rib', frame: fr, curves: [line], thick: 'one', t: 0.25, depth: 'distance', d: 0.5, flipDepth: false, op: 'join' }]);
  ok(st2);
  const v2 = (await props(2, 'a')).volume;
  assert.ok(v2 - v0 > 0 && v2 - v0 < v1 - v0, 'less than to the legs');
  // a gusset from a round post down to a plate: the line's ends stop in the post and the plate, the rib fills between
  const plate2 = extrude('pl', rect(-6, -2, 6, 2), XY, 0.5);
  const post = extrude('pl2', circ(0, 0, 0.25), XY, 1.5, 'join');
  const st4 = await run([plate2, post, { id: 'r', type: 'rib', frame: XZ, curves: [[{ type: 'line', a: [0.25, 0, 1.5], b: [2, 0, 0.5] }]], thick: 'symmetric', t: 0.125, depth: 'next', op: 'join' }]);
  ok(st4);
  const g = (await props(2, 'pl')).volume - (await props(1, 'pl')).volume;
  assert.ok(g > 0.105 && g < 0.115, `the gusset: about half 1.75 x 1 x 1/8 (${g})`);
  // in the open: nothing closes it off
  const st3 = await run([base, leg, { id: 'r', type: 'rib', frame: { ...XZ, o: [0, 1, 0] }, curves: [[{ type: 'line', a: [10, 1, 10], b: [12, 1, 12] }]], thick: 'symmetric', t: 0.25, depth: 'next', op: 'join' }]);
  assert.equal(st3[2].status, 'error');
});

test('A pattern of a rib whose copies fall off the part: they are left out and the step says how many and why', async () => {
  // the angle is 2 deep (y 0..2); the rib at y = 1, copies 0.75 apart: the first lands on it, the next two in the open
  const base = extrude('a', rect(0, 0, 4, 0.5), XZ, -2);
  const leg = extrude('l', rect(0, 0, 0.5, 4), XZ, -2, 'join');
  const rib = { id: 'r', name: 'Rib1', type: 'rib', frame: { ...XZ, o: [0, 1, 0] }, curves: [[{ type: 'line', a: [0.5, 1, 3], b: [3, 1, 0.5] }]], thick: 'symmetric', t: 0.25, t2: 0, depth: 'next', d: 0, flip: false, flipDepth: false, op: 'join', targets: null };
  for (const compute of ['identical', 'adjust']) {
    const st = await run([base, leg, rib, { id: 'pat', type: 'pattern', kind: 'rect', objects: 'features', feats: [{ ...rib, at: 2 }], compute, dir1: { kind: 'origin', name: 'Y' }, n1: 4, s1: 0.75, extent1: false, dir2: null, n2: 1, s2: 0 }]);
    assert.equal(st[3].status, 'warn', `${compute}: ${st[3].message}`);
    assert.match(st[3].message, /^2 of the 3 copies of Rib1 could not be made \(copies 3, 4\): (they fall off the part|.*meets no faces)/, compute);
    assert.deepEqual(bodies(3), ['a'], `${compute}: no rib left floating as a body of its own`);
    const one = (await props(2, 'a')).volume - (await props(1, 'a')).volume;
    near((await props(3, 'a')).volume - (await props(2, 'a')).volume, one, 1e-6, `${compute}: the one copy on the part: `);
  }
  // a hole pattern running off a plate: the holes off it are said the same way
  const hole = (x) => extrude('h', circ(x, 2, 0.25), at(1), -2, 'cut');
  const pat = (x) => ({ id: 'pat', type: 'pattern', kind: 'rect', objects: 'features', feats: [{ ...hole(x), name: 'Hole1', at: 1 }], compute: 'identical', dir1: { kind: 'origin', name: 'X' }, n1: 3, s1: 2, extent1: false, dir2: null, n2: 1, s2: 0 });
  let st = await run([plate(), hole(7), pat(7)]);
  assert.equal(st[2].status, 'warn');
  assert.equal(st[2].message, '1 of the 2 copies of Hole1 could not be made (copy 3): it does not reach into the part (nothing there to cut)');
  // none of them on the part: nothing is made and the warning says so
  st = await run([plate(), hole(9), pat(9)]);
  assert.equal(st[2].status, 'warn');
  assert.equal(st[2].message, '2 of the 2 copies of Hole1 could not be made (copies 2, 3): they do not reach into the part (nothing there to cut)');
});

test('Web: two crossing lines in an open box grow down to its floor', async () => {
  const box = extrude('box', rect(0, 0, 4, 4), XY, 2);
  const pocket = extrude('pk', rect(0.25, 0.25, 3.75, 3.75), at(2), -1.75, 'cut');
  const top = at(2);
  const lines = [[{ type: 'line', a: [2, 1, 2], b: [2, 3, 2] }], [{ type: 'line', a: [1, 2, 2], b: [3, 2, 2] }]];
  const st = await run([box, pocket, { id: 'w', type: 'web', frame: top, curves: lines, thick: 'symmetric', t: 0.25, depth: 'next', d: 0, flip: false, flipDepth: false, op: 'join', targets: null }]);
  ok(st);
  const v0 = (await props(1, 'box')).volume, v1 = (await props(2, 'box')).volume;
  // two walls 3.5 long, 1.75 high, 1/4 thick, crossing (the crossing counted once)
  near(v1 - v0, (2 * 3.5 * 0.25 - 0.25 * 0.25) * 1.75, 1e-6);
  await valid(2, 'box');
});

test('Emboss: raised and sunk on a flat face, projected and wrapped round a pipe, turned by the alignment angle', async () => {
  const blk = extrude('b', rect(0, 0, 4, 4), XY, 1);
  const prof = { frame: at(3), region: rect(1, 1, 2, 3) };
  const sigs = async (i, id) => (await handlers.topoSigs({ index: i, bodyId: id })).faces;
  let st = await run([blk]);
  const topK = (await sigs(0, 'b')).findIndex((s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-9);
  const top = { kind: 'face', body: 'b', sig: (await sigs(0, 'b'))[topK] };
  for (const [mode, dv] of [['emboss', 2 * 0.1], ['deboss', -2 * 0.1]]) {
    st = await run([blk, { id: 'e', type: 'emboss', profiles: [prof], face: top, mode, depth: 0.1, wrap: false, angle: 0, dx: 0, dy: 0 }]);
    ok(st);
    near((await props(1, 'b')).volume, 16 + dv, 1e-6, `${mode}: `);
  }
  st = await run([blk, { id: 'e', type: 'emboss', profiles: [prof], face: top, mode: 'emboss', depth: 0.1, wrap: false, angle: 90, dx: 0, dy: 0 }]);
  ok(st);
  const bb = (await props(1, 'b')).bbox;
  near(bb.max[2], 1.1, 1e-9);
  // a pipe 2" across along Y; a 1 x 0.5 label on a plane above it, parallel to the axis
  const tube = { id: 't', type: 'pipe', path: [{ type: 'line', a: [0, -3, 0], b: [0, 3, 0] }], pathEdges: [], section: 'circle', size: 2, hollow: false, dist: 1, op: 'new' };
  st = await run([tube]);
  const side = (await sigs(0, 't')).find((s) => s.t === 'CYLINDRE');
  const label = { frame: at(2), region: rect(-0.5, -0.25, 0.5, 0.25) };
  for (const wrap of [false, true]) {
    st = await run([tube, { id: 'e', type: 'emboss', profiles: [label], face: { kind: 'face', body: 't', sig: side }, mode: 'emboss', depth: 0.05, wrap, angle: 0, dx: 0, dy: 0 }]);
    ok(st);
    const added = (await props(1, 't')).volume - Math.PI * 6;
    // wrapped: 1" round the face (an arc of 1" at r = 1) by 0.5 along, 0.05 out: (r1² - r²)/2 x angle x 0.5
    const want = wrap ? ((1.05 ** 2 - 1) / 2) * 1 * 0.5 : null;
    if (wrap) near(added, want, 2e-4, 'wrapped: ');
    else assert.ok(added > 0.024 && added < 0.027, `projected ${added}`);
    await valid(1, 't');
  }
});

test('Thicken: a face grown one side, flipped and symmetric; a round face as a new body', async () => {
  const blk = extrude('b', rect(0, 0, 2, 2), XY, 1);
  await run([blk]);
  const sigs = (await handlers.topoSigs({ index: 0, bodyId: 'b' })).faces;
  const top = { kind: 'face', body: 'b', sig: sigs.find((s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-9) };
  for (const [o, v, z] of [[{ dir: 'one' }, 4 * 0.25, 1.25], [{ dir: 'one', flip: true }, 4 * 0.25, 1], [{ dir: 'symmetric' }, 4 * 0.25, 1.125]]) {
    const st = await run([blk, { id: 'th', type: 'thicken', faces: [top], t: 0.25, op: 'new', ...o }]);
    ok(st);
    const p = await props(1, 'th');
    near(p.volume, v, 1e-6); near(p.bbox.max[2], z, 1e-9);
  }
  const st = await run([blk, { id: 'th', type: 'thicken', faces: [top], t: 0.25, dir: 'one', op: 'join' }]);
  ok(st);
  near((await props(1, 'b')).volume, 5, 1e-6);
  const tube = { id: 't', type: 'pipe', path: [{ type: 'line', a: [0, 0, 0], b: [0, 0, 4] }], pathEdges: [], section: 'circle', size: 2, dist: 1, op: 'new' };
  await run([tube]);
  const side = (await handlers.topoSigs({ index: 0, bodyId: 't' })).faces.find((s) => s.t === 'CYLINDRE');
  const st2 = await run([tube, { id: 'th', type: 'thicken', faces: [{ kind: 'face', body: 't', sig: side }], t: 0.125, dir: 'one', op: 'new' }]);
  ok(st2);
  near((await props(1, 'th')).volume, Math.PI * (1.125 ** 2 - 1) * 4, 1e-6);
});

test('Construction: tangent plane, plane along a path, plane through two edges, points, axis square to a face', async () => {
  const tube = { id: 't', type: 'pipe', path: [{ type: 'line', a: [0, 0, 0], b: [0, 0, 4] }], pathEdges: [], section: 'circle', size: 2, dist: 1, op: 'new' };
  const blk = extrude('b', rect(5, 0, 7, 2), XY, 1);
  await run([tube, blk]);
  const tsig = (await handlers.topoSigs({ index: 1, bodyId: 't' })).faces.find((s) => s.t === 'CYLINDRE');
  const bsig = await handlers.topoSigs({ index: 1, bodyId: 'b' });
  const lines = bsig.edges.filter((e) => e.t === 'LINE');
  const e1 = lines.find((e) => Math.abs(e.s[2] - 1) < 1e-9 && Math.abs(e.e[2] - 1) < 1e-9);
  const e2 = lines.find((e) => e !== e1 && Math.abs(e.s[2] - 1) < 1e-9 && Math.abs(e.e[2] - 1) < 1e-9 && (Math.hypot(e.s[0] - e1.s[0], e.s[1] - e1.s[1]) < 1e-9 || Math.hypot(e.e[0] - e1.s[0], e.e[1] - e1.s[1]) < 1e-9));
  const vert = lines.find((e) => Math.abs(e.s[2] - e.e[2]) > 0.5);
  const roundTop = bsig.edges.length;
  assert.ok(e1 && e2 && vert && roundTop);
  const feats = [tube, blk,
    { id: 'tp', type: 'cplane', mode: 'tangent', face: { kind: 'face', body: 't', sig: tsig }, angle: 90, ref: { kind: 'origin', name: 'YZ' } },
    { id: 'pp', type: 'cplane', mode: 'path', path: [{ type: 'line', a: [0, 0, 0], b: [0, 0, 4] }], pathEdges: [], at: 0.25, atType: 'proportion' },
    { id: 'p2', type: 'cplane', mode: '2edges', edges: [{ kind: 'edge', ref: { kind: 'edge', body: 'b', sig: e1 } }, { kind: 'edge', ref: { kind: 'edge', body: 'b', sig: e2 } }] },
    { id: 'pt1', type: 'cpoint', mode: '2edges', edges: [{ kind: 'edge', ref: { kind: 'edge', body: 'b', sig: e1 } }, { kind: 'edge', ref: { kind: 'edge', body: 'b', sig: e2 } }] },
    { id: 'pt2', type: 'cpoint', mode: 'edgePlane', axis: { kind: 'edge', ref: { kind: 'edge', body: 'b', sig: vert } }, plane: { kind: 'frame', frame: at(0.5) } },
    { id: 'pt3', type: 'cpoint', mode: 'center', edge: { kind: 'edge', body: 't', sig: (await handlers.topoSigs({ index: 1, bodyId: 't' })).edges.find((e) => e.t === 'CIRCLE' && Math.abs(e.cc[2] - 4) < 1e-9) } },
    { id: 'ax', type: 'caxis', mode: 'perpPoint', face: { kind: 'face', body: 't', sig: tsig }, point: { kind: 'xyz', p: [3, 0, 2] } },
    { id: 'pt4', type: 'cpoint', mode: 'vertex', point: { kind: 'xyz', p: [1, 2, 3] } },
  ];
  const st = await run(feats);
  ok(st);
  const d = handlers.display({ index: feats.length - 1, quality: 0.5 }).result;
  const pl = Object.fromEntries(d.planes.map((p) => [p.id, p.frame]));
  // tangent at 90 deg from YZ's normal (+X) about Z: touching the tube at +Y
  near(pl.tp.o[1], 1, 1e-6); near(Math.abs(pl.tp.n[1]), 1, 1e-9);
  near(pl.pp.o[2], 1, 1e-9); near(Math.abs(pl.pp.n[2]), 1, 1e-9);
  near(Math.abs(pl.p2.n[2]), 1, 1e-9); near(pl.p2.o[2], 1, 1e-9);
  const pts = Object.fromEntries(d.points.map((p) => [p.id, p.p]));
  near(pts.pt1[2], 1, 1e-9);
  near(pts.pt2[2], 0.5, 1e-9);
  near(pts.pt3[2], 4, 1e-9); near(pts.pt3[0], 0, 1e-9);
  assert.deepEqual(pts.pt4, [1, 2, 3]);
  const ax = d.axes.find((a) => a.id === 'ax');
  near(ax.o[0], 1, 1e-6); near(Math.abs(ax.d[0]), 1, 1e-9);
  // a pattern copy turns about a mirror the right way round: a mirror matrix twice is no move
  const m = mirrorMatrix([1, 2, 3], [0, 0.6, 0.8]);
  const q = [0, 0, 0];
  const P = (mm, p) => [mm[0] * p[0] + mm[4] * p[1] + mm[8] * p[2] + mm[12], mm[1] * p[0] + mm[5] * p[1] + mm[9] * p[2] + mm[13], mm[2] * p[0] + mm[6] * p[1] + mm[10] * p[2] + mm[14]];
  const back = P(m, P(m, q));
  back.forEach((v) => near(v, 0, 1e-12));
});
