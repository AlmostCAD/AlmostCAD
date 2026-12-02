// (c120m) The MESH tools: Repair (and its report), Remesh, Reduce, Smooth, Plane Cut (fill, split, dowel pins), Shell
// (drain holes), Separate, Combine, Erase and Fill, Reverse Normal, Make Closed Mesh, Generate Face Groups, and Convert
// Mesh's Prismatic method - the pure work (src/mesh) and the engine's steps (volumes, closed, the kernel's validity).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { packMeshes } from '../src/io/meshfiles.js';
import { meshStats } from '../src/io/meshops.js';
import { weld, orient, mergeMeshes, makeMesh, selfIntersections, fillHoles, subMesh } from '../src/mesh/core.js';
import { repairMesh, repairWords, smoothMesh, closeMesh, faceGroups, separateMesh, pickTriangles, eraseAndFill } from '../src/mesh/tools.js';
import { reduceMesh, remeshMesh } from '../src/mesh/remesh.js';
import { planeCut, shellMesh, cylinderMesh } from '../src/mesh/cut.js';
import { Doc } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/meshResolvers.js';
import { meshReportOf } from '../src/automation/meshReport.js';
import { firstModelChange } from '../src/doc/modelChange.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b} (tol ${tol})`);
const XY = ORIGIN_FRAMES.XY;

const box = (sx = 1, sy = sx, sz = sx, o = [0, 0, 0]) => {
  const P = [[0, 0, 0], [sx, 0, 0], [sx, sy, 0], [0, sy, 0], [0, 0, sz], [sx, 0, sz], [sx, sy, sz], [0, sy, sz]].map((p) => p.map((v, i) => v + o[i]));
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return makeMesh(P.flat(), F.flat());
};
/** A sphere of radius r: an icosahedron split `k` times. */
function sphere(r = 1, k = 3) {
  const t = (1 + Math.sqrt(5)) / 2;
  let P = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < k; s++) {
    const mid = new Map(), F2 = [];
    const m = (a, b) => { const key = a < b ? `${a},${b}` : `${b},${a}`; if (!mid.has(key)) { mid.set(key, P.length); P.push(P[a].map((v, i) => (v + P[b][i]) / 2)); } return mid.get(key); };
    for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = F2;
  }
  P = P.map((p) => { const l = Math.hypot(...p); return p.map((v) => (v / l) * r); });
  return makeMesh(P.flat(), F.flat());
}
const vol = (m) => meshStats(m).volume;

test('Repair: loose triangles stitched, a hole filled, flipped triangles turned, a crumb removed, said in its report', () => {
  // the cube written as loose triangles (36 corners), one triangle turned over, one gone, and a crumb beside it
  const c = box(2);
  const loose = [], idx = [];
  for (let t = 0; t < 12; t++) {
    if (t === 3) continue;
    const vs = [c.idx[t * 3], c.idx[t * 3 + 1], c.idx[t * 3 + 2]];
    if (t === 7) vs.reverse();
    for (const v of vs) { idx.push(loose.length / 3); loose.push(c.pos[v * 3], c.pos[v * 3 + 1], c.pos[v * 3 + 2]); }
  }
  const crumb = box(0.01, 0.01, 0.01, [5, 5, 5]);
  const m = mergeMeshes([makeMesh(loose, idx), crumb]);
  assert.equal(meshStats(m).closed, false);
  const { mesh, report } = repairMesh(m);
  assert.equal(report.stitched, 33 - 8);
  assert.equal(report.holesFilled, 1);
  assert.equal(report.piecesRemoved, 1);
  assert.ok(report.flipped >= 1);
  assert.equal(report.closed, true);
  near(vol(mesh), 8, 1e-5, 'repaired volume ');
  assert.match(repairWords(report), /stitched.*small piece.*hole.*flipped.*closed$/);
  assert.equal(repairWords({ ...report, stitched: 0, piecesRemoved: 0, holesFilled: 0, flipped: 0, inverted: 0, degenerate: 0, duplicates: 0, intersecting: 0 }), 'Nothing to fix; closed');
});

test('Repair: crossing triangles are found (two cubes through each other) and taken out', () => {
  const two = mergeMeshes([box(1), box(1, 1, 1, [0.5, 0.5, 0.5])]);
  const bad = selfIntersections(two);
  assert.ok(bad.size >= 4, `crossing: ${bad.size}`);
  assert.equal(selfIntersections(box(1)).size, 0, 'one cube crosses nothing');
  assert.equal(selfIntersections(sphere(1, 2)).size, 0, 'a sphere crosses nothing');
  const { report } = repairMesh(two, { holes: false, pieces: false });
  assert.equal(report.intersecting, bad.size);
});

test('Orient and Reverse Normal: an inside-out cube comes back facing out', () => {
  const c = box(1);
  const inv = makeMesh(c.pos, c.idx.map((v, i, a) => (i % 3 === 1 ? a[i + 1] : i % 3 === 2 ? a[i - 1] : v)));
  assert.equal(meshStats(inv).inverted, true);
  const r = orient(inv);
  assert.equal(r.inverted, 1);
  assert.equal(meshStats(r.mesh).inverted, false);
  near(vol(r.mesh), 1, 1e-6);
});

test('Reduce: half the triangles of a sphere, the shape kept; by tolerance; holes keep their edges', () => {
  const s = sphere(1, 4); // 5120 triangles
  const r = reduceMesh(s, { mode: 'percent', percent: 25 });
  assert.ok(r.after <= 1280 + 4 && r.after >= 1200, `after ${r.after}`);
  assert.equal(meshStats(r.mesh).closed, true);
  near(vol(r.mesh), (4 / 3) * Math.PI, 0.05, 'volume ');
  const t = reduceMesh(s, { mode: 'tolerance', tolerance: 0.01 });
  assert.ok(t.after < 5120 && t.after > r.after, `tolerance kept ${t.after}`);
  assert.ok(t.deviation <= 0.01 + 1e-9);
  near(vol(t.mesh), vol(s), 0.01, 'tolerance volume ');
  // a flat plate's top split fine reduces to almost nothing
  const plate = remeshMesh(box(4, 4, 0.25), { edge: 0.25, iterations: 2 }).mesh;
  const pr = reduceMesh(plate, { mode: 'tolerance', tolerance: 1e-4 });
  assert.ok(pr.after < triCountOf(plate) / 4, `plate ${triCountOf(plate)} -> ${pr.after}`);
  near(vol(pr.mesh), 4, 1e-3);
  // an open mesh: its hole's corners stay where they are
  const open = subMesh(s, Array.from({ length: 5120 }, (_, i) => i).filter((t) => t > 40));
  const loopBefore = meshStats(open).openEdges;
  const ro = reduceMesh(open, { mode: 'percent', percent: 30 });
  assert.equal(meshStats(ro.mesh).openEdges, loopBefore, 'the hole keeps its edges');
});
const triCountOf = (m) => m.idx.length / 3;

test('Remesh: uniform edges on a cube, adaptive finer where it turns; still closed and the same size', () => {
  const r = remeshMesh(box(2), { mode: 'uniform', edge: 0.25, iterations: 3, keepGroups: false });
  assert.ok(r.after > 300, `after ${r.after}`);
  const st = meshStats(r.mesh);
  assert.equal(st.closed, true);
  near(st.volume, 8, 0.05);
  const lens = [];
  for (let t = 0; t < triCountOf(r.mesh); t++) for (let k = 0; k < 3; k++) { const a = r.mesh.idx[t * 3 + k] * 3, b = r.mesh.idx[t * 3 + (k + 1) % 3] * 3; lens.push(Math.hypot(r.mesh.pos[a] - r.mesh.pos[b], r.mesh.pos[a + 1] - r.mesh.pos[b + 1], r.mesh.pos[a + 2] - r.mesh.pos[b + 2])); }
  const mean = lens.reduce((s, x) => s + x, 0) / lens.length;
  assert.ok(mean > 0.17 && mean < 0.4, `mean edge ${mean}`);
  assert.throws(() => remeshMesh(box(100), { edge: 0.001 }), /million triangles/);
  const a = remeshMesh(sphere(1, 3), { mode: 'adaptive', edge: 0.3, iterations: 2 });
  assert.equal(meshStats(a.mesh).closed, true);
});

test('Smooth: a rough sphere gets rounder and keeps its size; Make Closed Mesh closes every hole', () => {
  const s = sphere(1, 3);
  const rough = makeMesh(s.pos.map((v, i) => v * (1 + 0.05 * Math.sin(i * 12.9898))), s.idx);
  const spread = (m) => { const r = []; for (let i = 0; i < m.pos.length; i += 3) r.push(Math.hypot(m.pos[i], m.pos[i + 1], m.pos[i + 2])); const mu = r.reduce((a, b) => a + b, 0) / r.length; return Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / r.length); };
  const sm = smoothMesh(rough, { iterations: 10, strength: 0.5 });
  assert.ok(spread(sm) < spread(rough) / 2, `${spread(sm)} vs ${spread(rough)}`);
  near(vol(sm), vol(rough), vol(rough) * 0.05, 'Taubin keeps the size ');
  const open = subMesh(s, Array.from({ length: s.idx.length / 3 }, (_, i) => i).filter((t) => t % 50 !== 7));
  assert.ok(meshStats(open).holes > 5);
  const c = closeMesh(open);
  assert.equal(c.closed, true);
  assert.ok(c.filled > 5);
});

test('Face groups: a cube is six flat groups; a cylinder three (two flat ends, one round side); a pick takes a group', () => {
  const g = faceGroups(box(1));
  assert.equal(g.count, 6);
  assert.deepEqual([...new Set(g.kinds)], ['flat']);
  const cy = cylinderMesh([0, 0, 0], [0, 0, 1], 1, 2, 32);
  const gc = faceGroups(cy, { angle: (20 * Math.PI) / 180 });
  assert.equal(gc.count, 3);
  const withGroups = { ...cy, groups: gc.groups };
  const side = pickTriangles(withGroups, [1, 0, 1]);
  assert.equal(side.length, 64);
  assert.equal(pickTriangles(withGroups, [0, 0, 2], { mode: 'triangle' }).length, 1);
});

test('Separate, Combine, Erase and Fill', () => {
  const two = mergeMeshes([box(1), box(1, 1, 1, [3, 0, 0])]);
  const parts = separateMesh(two);
  assert.equal(parts.length, 2);
  for (const p of parts) near(vol(p), 1, 1e-6);
  const g = faceGroups(box(2));
  const c = { ...box(2), groups: g.groups };
  const top = pickTriangles(c, [1, 1, 2]);
  assert.equal(top.length, 2);
  const r = eraseAndFill(c, top);
  assert.equal(r.erased, 2);
  assert.equal(r.filled, 1);
  assert.equal(meshStats(r.mesh).closed, true);
  near(vol(r.mesh), 8, 1e-5);
  const noFill = eraseAndFill(c, top, { fill: false });
  assert.equal(meshStats(noFill.mesh).holes, 1);
});

test('Plane Cut: trim with the cut filled, split in two, dowel pins with pockets in both halves', () => {
  const c = box(4, 4, 2);
  const trim = planeCut(c, [0, 0, 0.5], [0, 0, 1], { keep: 'below', fill: true });
  assert.equal(trim.above, null);
  assert.equal(meshStats(trim.below).closed, true);
  near(vol(trim.below), 8, 1e-4);
  const split = planeCut(sphere(1, 3), [0, 0, 0.2], [0, 0, 1], { keep: 'both', fill: true });
  assert.equal(meshStats(split.below).closed, true);
  assert.equal(meshStats(split.above).closed, true);
  near(vol(split.below) + vol(split.above), vol(sphere(1, 3)), 1e-4);
  const open = planeCut(c, [0, 0, 1], [0, 0, 1], { keep: 'both', fill: false });
  assert.ok(meshStats(open.below).holes === 1 && meshStats(open.above).holes === 1);
  // pins: two pockets 0.25 across and 0.5 deep in each half
  const pins = { count: 2, diameter: 0.25, depth: 0.5, clearance: 0.005 };
  const p = planeCut(c, [0, 0, 1], [0, 0, 1], { keep: 'both', fill: true, pins });
  assert.equal(p.pins.length, 2);
  assert.equal(p.pockets, 2);
  const r = 0.125 + 0.005, ring = Math.PI * r * r * 0.5 * 2 * (24 / (2 * Math.PI)) * Math.sin((2 * Math.PI) / 24);
  for (const half of [p.below, p.above]) {
    assert.equal(meshStats(half).closed, true, 'each half closed with its pockets');
    near(vol(half), 16 - ring, 1e-3, 'half less two pockets ');
  }
  for (const pin of p.pins) { assert.equal(meshStats(pin).closed, true); assert.ok(meshStats(pin).volume > 0); }
});

test('Shell: a hollow cube with the wall it was asked for; a drain hole keeps it closed; an open mesh is refused', () => {
  const r = shellMesh(box(2), { thickness: 0.1 });
  const st = meshStats(r.mesh);
  assert.equal(st.closed, true);
  near(st.volume, 8 - 1.8 ** 3, 1e-4);
  assert.equal(r.crossing, 0);
  const fine = remeshMesh(box(2), { edge: 0.15, iterations: 1, keepGroups: false }).mesh;
  const h = shellMesh(fine, { thickness: 0.1, holes: [{ p: [1, 1, 0], diameter: 0.4 }] });
  assert.equal(h.holes, 1);
  assert.equal(meshStats(h.mesh).closed, true, 'the hole is lined through the wall');
  assert.ok(meshStats(h.mesh).volume < meshStats(shellMesh(fine, { thickness: 0.1 }).mesh).volume);
  const out = shellMesh(box(2), { thickness: 0.1, direction: 'outside' });
  near(meshStats(out.mesh).volume, 2.2 ** 3 - 8, 1e-4);
  assert.throws(() => shellMesh(subMesh(box(1), [0, 1, 2, 3]), { thickness: 0.1 }), /closed mesh/);
});

test('Shell (fix round): a round drain hole of its diameter on a 12-triangle cube; a remeshed cube\'s wall is not called crossing', () => {
  const s = 40 / 25.4;
  // a coarse cube: two triangles a face, the hole far smaller than they are
  const r = shellMesh(box(s), { thickness: 0.08, holes: [{ p: [s / 2, s / 2, 0], diameter: 0.25 }] });
  assert.equal(r.holes, 1);
  const st = meshStats(r.mesh);
  assert.equal(st.closed, true);
  near(st.volume, s ** 3 - (s - 0.16) ** 3 - Math.PI * 0.125 ** 2 * 0.08, 0.002, 'outer - hollow - the hole through the floor: ');
  // the hole's edge on the bottom face is round, 1/8 in from the spot
  const rim = [];
  for (let i = 0; i < r.mesh.pos.length; i += 3) { const d = Math.hypot(r.mesh.pos[i] - s / 2, r.mesh.pos[i + 1] - s / 2); if (Math.abs(r.mesh.pos[i + 2]) < 1e-5 && d < 0.14) rim.push(d); }
  assert.ok(rim.length >= 24, `the rim has its corners (${rim.length})`);
  for (const d of rim) near(d, 0.125, 1e-4, 'rim radius ');
  assert.equal(r.crossing, 0);
  // a remeshed cube: corners within a wall of a sharp edge kept clear of the wall beside them (no fold, no false warning)
  const fine = remeshMesh(box(s), { edge: 0.1 }).mesh;
  const f = shellMesh(fine, { thickness: 0.08 });
  assert.equal(f.crossing, 0, 'no crossing triangles');
  near(meshStats(f.mesh).volume, s ** 3 - (s - 0.16) ** 3, 0.002);
});

// ------------------------------------------------------------------ the engine's steps
async function run(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}
const insert = (id, m) => ({ id, type: 'mesh', data: packMeshes({ format: 'stl', unit: null, objects: [{ name: id, pos: m.pos, idx: m.idx }] }), units: 'in', fileName: id });
const info = (i, id) => handlers.meshNumbers({ index: i, bodyId: id });

test('engine: each MESH tool one step on a mesh body, with what it found', async () => {
  const st = await run([
    insert('m1', sphere(1, 3)),
    { id: 'r1', type: 'meshreduce', bodies: ['m1'], mode: 'percent', percent: 50, keepBoundary: true },
    { id: 's1', type: 'meshsmooth', bodies: ['m1'], iterations: 2, strength: 0.4 },
    { id: 'g1', type: 'meshgroups', bodies: ['m1'], angle: 20, minSize: 3 },
    { id: 'c1', type: 'meshcut', bodies: ['m1'], plane: { kind: 'origin', name: 'XY' }, offset: 0.25, flip: false, cutType: 'split', fill: true, pins: 1, pinDia: 0.2, pinDepth: 0.3, pinGap: 0.005 },
    { id: 'v1', type: 'meshreverse', bodies: ['m1'] },
    { id: 'v2', type: 'meshreverse', bodies: ['m1'] },
    { id: 'k1', type: 'meshcombine', bodies: ['m1', 'c1:m1'] },
    { id: 'p1', type: 'meshseparate', bodies: ['m1'] },
    { id: 'h1', type: 'meshshell', bodies: ['m1'], thickness: 0.05, direction: 'inside', holes: [] },
    { id: 'e1', type: 'mesherase', bodies: ['c1:pin1'], points: [[0, 0, 0.25 - 0.15 + 0.005]], select: 'group', fill: true },
  ]);
  for (const s of st) assert.notEqual(s.status, 'error', JSON.stringify(s));
  assert.equal(info(1, 'm1').triangles, 640);
  assert.match(handlers.meshReport({ id: 'r1' }).text, /1,280 triangles -> 640 triangles \(50%\)/);
  // (fix round) the AI's answers carry it: add_feature / edit_feature / get_feature on a mesh step
  const app = { kernel: { call: async (m, a) => handlers[m](a) } };
  const said = await meshReportOf(app, { id: 'r1', type: 'meshreduce' });
  assert.match(said.report, /-> 640 triangles/);
  assert.deepEqual(said.report_bodies.map((b) => [b.before, b.after]), [[1280, 640]]);
  assert.deepEqual(await meshReportOf(app, { id: 'b1', type: 'primitive' }), {}, 'not a mesh step: nothing');
  assert.ok(info(3, 'm1').groups >= 1);
  assert.ok(info(4, 'm1').closed && info(4, 'c1:m1').closed && info(4, 'c1:pin1').closed);
  const total = info(4, 'm1').volume + info(4, 'c1:m1').volume;
  near(info(5, 'm1').volume, info(4, 'm1').volume, 1e-9, 'reverse twice ');
  near(info(7, 'm1').volume, total, 1e-6, 'combined ');
  assert.equal(info(7, 'c1:m1'), null, 'the second half went into the first');
  assert.ok(info(8, 'p1:m1~1'), 'separated again into two bodies');
  assert.ok(info(9, 'm1').volume < info(8, 'm1').volume / 2, 'hollow');
  assert.ok(info(10, 'c1:pin1').closed);
  // a solid picked: refused in words
  const bad = await run([{ id: 'b1', type: 'primitive', shape: 'box', frame: XY, w: 1, l: 1, h: 1, p0: [0, 0], op: 'new' }, { id: 'x', type: 'meshrepair', bodies: ['b1'] }]);
  assert.equal(bad[1].status, 'error');
  assert.match(bad[1].message, /Only mesh bodies take the MESH tools/);
});

test('engine: Repair reports through the preview; an older Convert Mesh resolves as before and Prismatic adds its method', async () => {
  const c = box(1);
  const loose = [], idx = [];
  for (let t = 0; t < 12; t++) for (let k = 0; k < 3; k++) { const v = c.idx[t * 3 + k]; idx.push(loose.length / 3); loose.push(c.pos[v * 3], c.pos[v * 3 + 1], c.pos[v * 3 + 2]); }
  await run([insert('m1', makeMesh(loose, idx))]);
  const pv = await handlers.preview({ index: 1, feature: { id: '__preview', type: 'meshrepair', bodies: ['m1'] } });
  assert.match(pv.result.report.text, /m1: 28 loose vertices stitched; closed/);
  // the step itself (not its preview): the AI's answer gets the same report
  await run([insert('m1', makeMesh(loose, idx)), { id: 'rp', type: 'meshrepair', bodies: ['m1'] }]);
  const rep = await meshReportOf({ kernel: { call: async (m, a) => handlers[m](a) } }, { id: 'rp', type: 'meshrepair' });
  assert.match(rep.report, /28 loose vertices stitched; closed/);
  assert.equal(rep.report_bodies[0].closed, true);
  const doc = new Doc();
  const f = { id: 'cv', type: 'meshsolid', bodies: ['m1'], close: false, keep: false };
  const keys = Object.keys(resolveFeature({ doc, sketches: new Map() }, f)).sort();
  assert.ok(!keys.includes('method') && !keys.includes('groupAngle'), keys.join());
  assert.equal(resolveFeature({ doc, sketches: new Map() }, { ...f, method: 'prismatic' }).method, 'prismatic');
});

test('Convert Mesh, Prismatic: a plate with a hole comes back with flat faces and a true round hole', async () => {
  // the plate's own triangles (as an STL of it would be), made a mesh body again
  const plateF = { id: 'p1', type: 'extrude', profiles: [{ frame: XY, region: { outer: [{ type: 'line', a: [0, 0], b: [4, 0] }, { type: 'line', a: [4, 0], b: [4, 2] }, { type: 'line', a: [4, 2], b: [0, 2] }, { type: 'line', a: [0, 2], b: [0, 0] }], holes: [[{ type: 'arc', c: [1, 1], r: 0.5, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [1, 1], r: 0.5, a0: Math.PI, a1: 2 * Math.PI, ccw: true }]] } }], mode: 'one', ext1: 'distance', d1: 0.5 };
  await run([plateF]);
  const ex = handlers.exportMeshes({ index: 0, ids: ['p1'], tolerance: 0.001, angularTolerance: 0.1 });
  const m0 = (ex.result || ex).meshes[0];
  const m = weld(makeMesh(m0.pos, m0.idx), 1e-6).mesh;
  assert.equal(meshStats(m).closed, true);
  const st = await run([insert('m1', m), { id: 'cv', type: 'meshsolid', bodies: ['m1'], method: 'prismatic', groupAngle: 20, flatAngle: 0.5, maxHole: 24 }]);
  assert.equal(st[1].status, 'ok', JSON.stringify(st[1]));
  const want = 4 * 2 * 0.5 - Math.PI * 0.25 * 0.5;
  near(handlers.massProps({ index: 1, bodyId: 'cv' }).volume, want, 1e-3, 'prismatic volume ');
  const faces = handlers.topoSigs({ index: 1, bodyId: 'cv' }).faces.map((x) => x.t);
  assert.equal(faces.filter((t) => t === 'PLANE').length, 6);
  assert.ok(faces.includes('CYLINDRE'), faces.join(','));
  assert.ok((await handlers.checkBody({ index: 1, bodyId: 'cv' })).valid);
  assert.match(handlers.meshReport({ id: 'cv' }).text, /6 flat, 1 round/);
  // a cube goes too (six flat faces)
  const st2 = await run([insert('c', box(2)), { id: 'cv2', type: 'meshsolid', bodies: ['c'], method: 'prismatic' }]);
  assert.equal(st2[1].status, 'ok');
  near(handlers.massProps({ index: 1, bodyId: 'cv2' }).volume, 8, 1e-6);
  assert.equal(handlers.topoSigs({ index: 1, bodyId: 'cv2' }).faces.length, 6);
});

test('fillHoles keeps face groups apart: the fill is a group of its own', () => {
  const c = { ...box(1), groups: faceGroups(box(1)).groups };
  const open = subMesh(c, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const r = fillHoles(open);
  assert.equal(r.filled, 1);
  assert.equal(new Set(r.mesh.groups).size, 6);
});

test('undo / redo (fix round): the rebuild starts at the first step that differs, or at the first one a changed parameter reaches', () => {
  const f = (id, extra = {}) => ({ id, type: 'meshrepair', bodies: ['m1'], ...extra });
  const base = { features: [{ id: 'm1', type: 'mesh' }, f('r1'), f('s1', { iterationsParam: 'Smooth_passes' })], params: { Smooth_passes: { expr: '5' } }, marker: 3, settings: {} };
  // the last step and its own parameter taken back (Undo): only the end rebuilt, the mesh's read and repair kept
  const undone = { ...base, features: base.features.slice(0, 2), params: {}, marker: 2 };
  assert.equal(firstModelChange(base, undone), 2);
  assert.equal(firstModelChange(undone, base), 2, 'redo the same');
  // a parameter an earlier step uses: from that step
  const p2 = { ...base, features: [{ id: 'm1', type: 'mesh' }, f('r1', { tolParam: 'tol' }), base.features[2]], params: { ...base.params, tol: { expr: 'w / 2' }, w: { expr: '1 in' } } };
  assert.equal(firstModelChange(p2, { ...p2, params: { ...p2.params, w: { expr: '2 in' } } }), 1, 'w changed: tol reads it, Repair r1 reads tol');
  assert.equal(firstModelChange(base, { ...base, settings: { units: 'mm' } }), 0, 'other design data: everything');
  assert.equal(firstModelChange(base, { ...base, marker: 1 }), 1, 'the marker moved back');
});
