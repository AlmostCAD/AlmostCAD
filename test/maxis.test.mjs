// Machine axes (jog) in the kernel: linear / rotary moves held inside the travel, chains (a carriage riding on a
// gantry), and moved bodies displayed from their first mesh transformed (no new tessellation) — exactly matching a
// fresh mesh of the moved shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { meshBody } from '../src/kernel/mesh.js';
import { mulMat, rotation, translation, applyPoint, transformMesh, IDENTITY } from '../src/kernel/xform.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const box = (id, w, h, d, x0 = 0, y0 = 0) => ({ id, type: 'extrude', profiles: [{ frame: XY, region: rect(w, h, x0, y0) }], mode: 'one', ext1: 'distance', d1: d, op: 'new' });
const axis = (id, bodies, dir, pos, extra = {}) => ({ id, type: 'maxis', name: id.toUpperCase(), bodies, kind: 'linear', axis: { kind: 'origin', name: dir }, pos, min: null, max: null, ...extra });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
const bbox = async (index, id) => (await handlers.massProps({ index, bodyId: id })).bbox;

test('matrices: rotation about an offset axis, composition order, identity', () => {
  const r = rotation([1, 0, 0], [0, 0, 1], 90);
  const p = applyPoint(r, [2, 0, 0]);
  near(p[0], 1); near(p[1], 1); near(p[2], 0);
  const m = mulMat(translation([5, 0, 0]), r); // rotate first, then move
  const q = applyPoint(m, [2, 0, 0]);
  near(q[0], 6); near(q[1], 1);
  assert.deepEqual(applyPoint(IDENTITY, [1, 2, 3]), [1, 2, 3]);
});

test('linear axis slides its bodies by the position; limits hold it with a warning', async () => {
  let st = await run([box('a', 2, 2, 1), axis('x', ['a'], 'X', 7.5)]);
  assert.equal(st[1].status, 'ok');
  let bb = await bbox(1, 'a');
  near(bb.min[0], 7.5, 1e-5); near(bb.max[0], 9.5, 1e-5);
  st = await run([box('a', 2, 2, 1), axis('x', ['a'], 'X', 30, { min: -10, max: 12 })]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /X is past its travel \(30 is outside -10 to 12\); it stops at 12/);
  bb = await bbox(1, 'a');
  near(bb.min[0], 12, 1e-5);
  st = await run([box('a', 2, 2, 1), axis('x', ['a'], 'X', 0, { min: 5, max: 1 })]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /reversed/);
  st = await run([box('a', 2, 2, 1), axis('x', [], 'X', 1)]);
  assert.equal(st[1].status, 'error');
});

test('rotary axis turns its bodies about the axis (degrees)', async () => {
  await run([box('a', 4, 1, 1), { ...axis('c', ['a'], 'Z', 90), kind: 'rotary' }]);
  const bb = await bbox(1, 'a');
  near(bb.min[0], -1, 1e-5); near(bb.max[0], 0, 1e-5);
  near(bb.min[1], 0, 1e-5); near(bb.max[1], 4, 1e-5);
});

test('chains: a carriage riding on the gantry moves with it; static parts stay', async () => {
  // rail (static), gantry + carriage (on Y), carriage alone (on X)
  const feats = [box('rail', 20, 1, 1), box('gantry', 2, 10, 1, 0, 0), box('carriage', 1, 1, 1, 0, 0),
    axis('y', ['gantry', 'carriage'], 'Y', 5), axis('x', ['carriage'], 'X', 3)];
  const st = await run(feats);
  assert.deepEqual(st.map((s) => s.status), ['ok', 'ok', 'ok', 'ok', 'ok']);
  const idx = feats.length - 1;
  near((await bbox(idx, 'rail')).min[1], 0, 1e-5);
  near((await bbox(idx, 'gantry')).min[1], 5, 1e-5);
  const c = await bbox(idx, 'carriage');
  near(c.min[0], 3, 1e-5); near(c.min[1], 5, 1e-5);
});

test('a moved body is displayed from its first mesh, transformed, and matches a fresh mesh of the moved shape', async () => {
  const feats = [box('a', 3, 2, 1), { id: 'h', type: 'extrude', profiles: [{ frame: XY, region: { outer: [{ type: 'arc', c: [1.5, 1], r: 0.4, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [1.5, 1], r: 0.4, a0: Math.PI, a1: 2 * Math.PI, ccw: true }], holes: [] } }], mode: 'one', ext1: 'distance', d1: 1, op: 'cut' },
    { ...axis('c', ['a'], 'Z', 30), kind: 'rotary' }, axis('x', ['a'], 'X', 4)];
  await run(feats);
  const disp = handlers.display({ index: 3, quality: 1 }).result;
  const moved = disp.bodies.find((b) => b.id === 'a').mesh;
  // the same body, meshed from scratch after the same two moves
  const fresh = meshBody(await shapeAfter(3, 'a'), 1);
  assert.equal(moved.faceRanges.length, fresh.faceRanges.length, 'same faces');
  assert.equal(moved.edgeRanges.length, fresh.edgeRanges.length, 'same edges');
  for (let k = 0; k < 3; k++) {
    near(moved.bbox.min[k], fresh.bbox.min[k], 2e-3);
    near(moved.bbox.max[k], fresh.bbox.max[k], 2e-3);
  }
  // every transformed vertex lies on the moved shape: compare unique edge end points as sets
  const pts = (v) => { const out = []; for (let i = 0; i < v.length; i += 3) out.push([v[i], v[i + 1], v[i + 2]]); return out; };
  const fv = pts(fresh.vertices);
  for (const p of pts(moved.vertices)) assert.ok(fv.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-4), `vertex ${p} not on the moved shape`);
  // face i of the display is face i of the shape (picking / references depend on it)
  const sigs = handlers.topoSigs({ index: 3, bodyId: 'a' }).faces;
  for (let i = 0; i < sigs.length; i++) {
    const s = moved.faceRanges[i * 2], c = moved.faceRanges[i * 2 + 1];
    if (s < 0) continue;
    let cx = 0, cy = 0, cz = 0, n = 0;
    for (let k = s; k < s + c; k++) { const vi = moved.indices[k]; cx += moved.positions[vi * 3]; cy += moved.positions[vi * 3 + 1]; cz += moved.positions[vi * 3 + 2]; n++; }
    if (sigs[i].t !== 'PLANE') continue;
    const nrm = sigs[i].n;
    const d = (cx / n - sigs[i].c[0]) * nrm[0] + (cy / n - sigs[i].c[1]) * nrm[1] + (cz / n - sigs[i].c[2]) * nrm[2];
    near(d, 0, 1e-4); // the triangles of display face i lie in the plane of shape face i
  }
});

test('a later change to a moved body drops the mesh shortcut', async () => {
  const feats = [box('a', 3, 2, 1), axis('x', ['a'], 'X', 4), { id: 'f', type: 'fillet', edges: [], r: 0.2 }];
  // fillet every vertical edge of the moved block (by signature, after the move)
  await run(feats.slice(0, 2));
  const edges = handlers.topoSigs({ index: 1, bodyId: 'a' }).edges;
  const vert = edges.map((e, i) => ({ e, i })).filter(({ e }) => e.t === 'LINE' && Math.abs(Math.abs(e.d[2]) - 1) < 1e-9).map(({ e }) => ({ kind: 'edge', body: 'a', sig: e }));
  feats[2].edges = vert;
  const st = await run(feats);
  assert.equal(st[2].status, 'ok', st[2].message);
  const disp = handlers.display({ index: 2, quality: 1 }).result;
  const types = disp.bodies.find((b) => b.id === 'a').mesh.faceTypes;
  assert.ok(types.includes('CYLINDRE'), 'the filleted shape is what is displayed');
});

test('transformMesh copies every array (safe to transfer) and moves the box', () => {
  const d = { positions: new Float32Array([0, 0, 0, 1, 0, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 0]), faceRanges: new Int32Array([0, 3]), faceTypes: ['PLANE'], edgePositions: new Float32Array([0, 0, 0, 1, 0, 0]), edgeRanges: new Int32Array([0, 2]), vertices: new Float32Array([0, 0, 0]), bbox: null };
  const t = transformMesh(d, translation([1, 2, 3]));
  assert.notEqual(t.indices.buffer, d.indices.buffer);
  assert.deepEqual([...t.positions], [1, 2, 3, 2, 2, 3]);
  assert.deepEqual(t.bbox, { min: [1, 2, 3], max: [2, 2, 3] });
});

/** The moved shape itself (for comparing against a fresh mesh). */
async function shapeAfter(index, id) {
  const eng = await import('../src/kernel/engine.js');
  return eng.__shapeForTests(index, id);
}
