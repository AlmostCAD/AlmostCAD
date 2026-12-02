// Selection (0.11): the selection tools' geometry (Select By Boundary's box / cylinder / sphere against a
// body, Seed And Boundary's walk over faces, Select By Size's slider, Select By Name's test), window / crossing /
// freeform regions with and without Select Through, and the kernel's face adjacency.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as THREE from 'three';
import {
  pointInShape, triMeetsShape, bodyAgainst, boundaryPicks, seedFill, sliderSize, sizeSlider, meshCentroid, shapeBox,
  closestOnTriangle, pointInMesh, nameMatcher,
} from '../src/core/selectMath.js';
import { insideRegion, outlineIsClockwise, regionBounds, regionSelect, segmentTouchesRegion, crossesOutline } from '../src/view/region.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

const near = (a, b, tol = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);

/** A closed box mesh (12 triangles, outward) from min to max. */
function cube(min, max) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const positions = new Float32Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { positions, indices };
}

// ------------------------------------------------------------------------------------------- the boundary shapes
test('a point inside, on and outside each boundary shape', () => {
  const box = { type: 'box', c: [1, 2, 3], size: [2, 4, 6] };
  assert.ok(pointInShape(box, 1, 2, 3));
  assert.ok(pointInShape(box, 2, 4, 6), 'a corner counts');
  assert.ok(!pointInShape(box, 2.01, 2, 3));
  const cyl = { type: 'cylinder', c: [0, 0, 0], len: 10, r: 2 };
  assert.ok(pointInShape(cyl, 5, 0, 2), 'on the rim at an end');
  assert.ok(!pointInShape(cyl, 5.01, 0, 0), 'past an end');
  assert.ok(!pointInShape(cyl, 0, 1.5, 1.5), 'outside the radius (2.12)');
  const sph = { type: 'sphere', c: [0, 0, 0], r: 3 };
  assert.ok(pointInShape(sph, 0, 0, 3));
  assert.ok(!pointInShape(sph, 2, 2, 2));
  assert.deepEqual(shapeBox(cyl), { min: [-5, -2, -2], max: [5, 2, 2] });
});

test('a triangle passing through a boundary with no corner inside it still meets it', () => {
  const box = { type: 'box', c: [0, 0, 0], size: [1, 1, 1] };
  // a big triangle slicing through the box's middle (z = 0), its corners far outside
  assert.ok(triMeetsShape(box, [-10, -10, 0], [10, -10, 0], [0, 10, 0]));
  assert.ok(!triMeetsShape(box, [-10, -10, 2], [10, -10, 2], [0, 10, 2]), 'above it');
  assert.ok(!triMeetsShape(box, [2, 2, -5], [3, 2, 5], [2, 3, 0]), 'beside it');
  const cyl = { type: 'cylinder', c: [0, 0, 0], len: 4, r: 1 };
  assert.ok(triMeetsShape(cyl, [0, -5, -5], [0, 5, -5], [0, 0, 5]), 'across the axis');
  assert.ok(!triMeetsShape(cyl, [0, 1.5, -5], [0, 1.5, 5], [1, 1.5, 0]), 'a wall beside it');
  assert.ok(!triMeetsShape(cyl, [3, -5, -5], [3, 5, -5], [3, 0, 5]), 'past its end');
  assert.ok(triMeetsShape(cyl, [-1, 0.9, 0.3], [1, 0.9, 0.3], [0, 3, 3]), 'grazing inside the radius');
  const sph = { type: 'sphere', c: [0, 0, 0], r: 1 };
  assert.ok(triMeetsShape(sph, [-5, -5, 0.5], [5, -5, 0.5], [0, 5, 0.5]));
  assert.ok(!triMeetsShape(sph, [-5, -5, 1.5], [5, -5, 1.5], [0, 5, 1.5]));
  const q = closestOnTriangle([0, 0, 5], [0, 0, 0], [1, 0, 0], [0, 1, 0]);
  assert.deepEqual(q, [0, 0, 0]);
});

test('a body against a boundary: wholly in, partly in, out, or holding the whole boundary', () => {
  const m = cube([0, 0, 0], [2, 2, 2]);
  const big = { type: 'box', c: [1, 1, 1], size: [3, 3, 3] };
  assert.deepEqual(bodyAgainst(big, m.positions, m.indices), { all: true, any: true });
  const half = { type: 'box', c: [2, 1, 1], size: [2, 3, 3] };
  assert.deepEqual(bodyAgainst(half, m.positions, m.indices), { all: false, any: true });
  const away = { type: 'sphere', c: [10, 10, 10], r: 1 };
  assert.deepEqual(bodyAgainst(away, m.positions, m.indices), { all: false, any: false });
  // a small sphere inside the block: no corner or face reaches it, but the block holds it
  const inner = { type: 'sphere', c: [1, 1, 1], r: 0.25 };
  assert.deepEqual(bodyAgainst(inner, m.positions, m.indices), { all: false, any: true });
  // a thin bar through a box boundary: no corner inside
  const bar = cube([-10, -0.1, -0.1], [10, 0.1, 0.1]);
  assert.deepEqual(bodyAgainst({ type: 'box', c: [0, 0, 0], size: [1, 1, 1] }, bar.positions, bar.indices), { all: false, any: true });
  // where the body is shown: moved by off
  assert.deepEqual(bodyAgainst(big, m.positions, m.indices, [10, 0, 0]), { all: false, any: false });
  assert.ok(pointInMesh(m.positions, m.indices, [0, 0, 0], [1, 1, 1]));
  assert.ok(!pointInMesh(m.positions, m.indices, [0, 0, 0], [3, 1, 1]));
});

test('Selection Type and Intersected pick as described', () => {
  const inside = { all: true, any: true }, partly = { all: false, any: true }, out = { all: false, any: false };
  assert.deepEqual([inside, partly, out].map((r) => boundaryPicks('inside', false, r)), [true, false, false]);
  assert.deepEqual([inside, partly, out].map((r) => boundaryPicks('inside', true, r)), [true, true, false]);
  assert.deepEqual([inside, partly, out].map((r) => boundaryPicks('outside', false, r)), [false, false, true]);
  assert.deepEqual([inside, partly, out].map((r) => boundaryPicks('outside', true, r)), [false, true, true]);
});

test('the volume centre of a mesh', () => {
  const m = cube([0, 0, 0], [2, 4, 6]);
  const c = meshCentroid(m.positions, m.indices);
  [1, 2, 3].forEach((v, k) => near(c[k], v, 1e-6));
  const c2 = meshCentroid(m.positions, m.indices, [10, 0, 0]);
  near(c2[0], 11, 1e-6);
  assert.equal(meshCentroid(new Float32Array(9), new Uint32Array([0, 1, 2])), null);
});

// ------------------------------------------------------------------------------------------- Seed And Boundary
test('Seed And Boundary walks across shared edges and stops at the boundary', () => {
  // a box: 0 bottom, 1 top, 2..5 sides; edges 0-3 bottom ring, 4-7 top ring, 8-11 uprights
  const fe = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 8, 4, 9], [1, 9, 5, 10], [2, 10, 6, 11], [3, 11, 7, 8]];
  assert.deepEqual(seedFill(fe, 2), [0, 1, 2, 3, 4, 5], 'no boundary: every face');
  assert.deepEqual(seedFill(fe, 2, { faces: [1] }), [0, 2, 3, 4, 5], 'the top face stops it');
  assert.deepEqual(seedFill(fe, 2, { faces: [0, 1] }), [2, 3, 4, 5], 'top and bottom: the sides');
  assert.deepEqual(seedFill(fe, 2, { edges: [8, 9, 10, 11], faces: [1] }), [0, 2, 3, 4, 5], 'cut apart at the uprights, the sides still meet through the bottom');
  assert.deepEqual(seedFill(fe, 2, { edges: [8, 9, 10, 11], faces: [0, 1] }), [2], 'top, bottom and the uprights: the one side');
  assert.deepEqual(seedFill(fe, 1, { faces: [1] }), [1], 'a seed on the boundary: just the seed');
  assert.deepEqual(seedFill(fe, 9), []);
});

test('the kernel lists every face\'s edges; a box walks like the drawing says', async () => {
  await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
  handlers.truncate({ from: 0 });
  const rect = (w, h) => [
    { type: 'line', a: [0, 0], b: [w, 0] }, { type: 'line', a: [w, 0], b: [w, h] },
    { type: 'line', a: [w, h], b: [0, h] }, { type: 'line', a: [0, h], b: [0, 0] },
  ];
  const st = await handlers.evalFeature({ index: 0, feature: { id: 'box', type: 'extrude', op: 'new', profiles: [{ frame: ORIGIN_FRAMES.XY, region: { outer: rect(4, 3), holes: [] } }], mode: 'one', ext1: 'distance', d1: 2 } });
  assert.equal(st.status, 'ok', st.message);
  const id = handlers.display({ index: 0, quality: 0.5 }).result.all[0].id;
  const { faceEdges } = handlers.faceAdjacency({ index: 0, bodyId: id });
  assert.equal(faceEdges.length, 6);
  for (const es of faceEdges) assert.equal(es.length, 4);
  assert.equal(new Set(faceEdges.flat()).size, 12);
  // every edge is shared by exactly two faces
  const count = new Map();
  for (const e of faceEdges.flat()) count.set(e, (count.get(e) || 0) + 1);
  assert.ok([...count.values()].every((n) => n === 2));
  // the top face (normal +Z) as the boundary: from a side, the five others
  const sigs = handlers.topoSigs({ index: 0, bodyId: id }).faces;
  const top = sigs.findIndex((s) => s.n && s.n[2] > 0.99 && s.c[2] > 1);
  const side = sigs.findIndex((s) => s.n && Math.abs(s.n[2]) < 0.01);
  assert.ok(top >= 0 && side >= 0, JSON.stringify(sigs.map((s) => s.n)));
  assert.equal(seedFill(faceEdges, side, { faces: [top] }).length, 5);
});

// ------------------------------------------------------------------------------------------- By Size, By Name
test('Select By Size\'s slider runs by ratio and back', () => {
  near(sliderSize(0, 0.5, 50), 0.5);
  near(sliderSize(1, 0.5, 50), 50);
  near(sliderSize(0.5, 0.5, 50), 5, 1e-9, 'the middle is the geometric middle');
  for (const v of [0.5, 1, 3.7, 50]) near(sliderSize(sizeSlider(v, 0.5, 50), 0.5, 50), v, 1e-9);
  near(sliderSize(0.25, 0, 8), 2, 1e-9, 'from zero: straight');
  assert.equal(sizeSlider(0.1, 0.5, 50), 0);
  assert.equal(sizeSlider(99, 0.5, 50), 1);
  assert.equal(sliderSize(0.5, 3, 3), 3);
});

test('Select By Name: not case-sensitive, part of the name, * and ? wildcards', () => {
  const m = nameMatcher('bolt');
  assert.ok(m('1/2-13 Hex Bolt'));
  assert.ok(m('BOLT'));
  assert.ok(!m('Nut'));
  const w = nameMatcher('Plate*');
  assert.ok(w('Plate'));
  assert.ok(w('plate 2'));
  assert.ok(!w('Base Plate'), 'starts with');
  const q = nameMatcher('Body?');
  assert.ok(q('Body7'));
  assert.ok(!q('Body12'));
  assert.ok(!nameMatcher('')('anything'));
  assert.ok(nameMatcher('a.b')('xa.by'), 'a dot is a dot');
  assert.ok(!nameMatcher('a.b*')('axb'), 'a dot is a dot with wildcards too');
});

// ------------------------------------------------------------------------------------------- regions
test('a region: inside tests, outline direction, bounds', () => {
  const rect = { rect: { x0: 10, y0: 10, x1: 20, y1: 30 } };
  assert.ok(insideRegion(rect, 15, 20));
  assert.ok(!insideRegion(rect, 25, 20));
  const poly = { poly: [[0, 0], [10, 0], [10, 10], [0, 10]] };
  assert.ok(insideRegion(poly, 5, 5));
  assert.ok(!insideRegion(poly, 15, 5));
  // screen y grows down: right, then down, then left is clockwise as seen
  assert.equal(outlineIsClockwise([[0, 0], [10, 0], [10, 10], [0, 10]]), true);
  assert.equal(outlineIsClockwise([[0, 0], [0, 10], [10, 10], [10, 0]]), false);
  assert.deepEqual(regionBounds({ poly: [[3, 4], [9, 1], [5, 8]] }), { x0: 3, y0: 1, x1: 9, y1: 8 });
});

/**
 * A camera looking down on the XY plane: 10 px to the inch, (0, 0) at the middle of a 200 x 200 view (`from`: another
 * direction to look from, Z up).
 */
function fakeView(boxes, from = [0, 0, 50]) {
  const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
  cam.up.set(0, from[0] || from[1] ? 0 : 1, from[0] || from[1] ? 1 : 0);
  cam.position.set(...from);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const vp = {
    width: 200, height: 200, nav: { camera: cam }, bodies: new Map(),
    bodyOffset: () => [0, 0, 0],
    toScreen(v) { const p = new THREE.Vector3(v.x ?? v[0], v.y ?? v[1], v.z ?? v[2]).project(cam); return { x: (p.x * 0.5 + 0.5) * 200, y: (-p.y * 0.5 + 0.5) * 200, z: p.z }; },
    raycaster(x, y) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2((x / 200) * 2 - 1, -(y / 200) * 2 + 1), cam); return rc; },
  };
  for (const [id, min, max] of boxes) {
    const m = cube(min, max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo);
    mesh.updateMatrixWorld();
    // six faces of two triangles each (the order cube() lists them)
    const faceRanges = new Int32Array(12);
    for (let f = 0; f < 6; f++) { faceRanges[f * 2] = f * 6; faceRanges[f * 2 + 1] = 6; }
    const triFace = new Int32Array(12);
    for (let t = 0; t < 12; t++) triFace[t] = Math.floor(t / 2);
    // its 12 edges, one straight piece each
    const P = (i) => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]];
    const pairs = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const edgePositions = new Float32Array(pairs.flatMap(([i, j]) => [...P(i), ...P(j)]));
    const edgeRanges = new Int32Array(pairs.flatMap((_, k) => [k * 2, 2]));
    vp.bodies.set(id, { id, mesh, group: { visible: true }, triFace, data: { positions: m.positions, indices: m.indices, faceRanges, edgeRanges, edgePositions, vertices: m.positions } });
  }
  return vp;
}
const ids = (items, kind = 'body') => items.filter((i) => i.kind === kind).map((i) => i.bodyId).sort();
/** Screen rectangle around model x / y (inches). */
const around = (x0, y0, x1, y1) => ({ rect: { x0: (x0 + 10) * 10, y0: (10 - y1) * 10, x1: (x1 + 10) * 10, y1: (10 - y0) * 10 } });

test('window picks what is wholly inside and in sight; Select Through also what is hidden behind', () => {
  // A in front (top at z = 2), B right below it and hidden by it, C off to the side
  const vp = fakeView([['A', [-2, -2, 0], [2, 2, 2]], ['B', [-1, -1, -6], [1, 1, -4]], ['C', [5, -1, 0], [7, 1, 2]]]);
  const kinds = new Set(['body']);
  assert.deepEqual(ids(regionSelect(vp, around(-3, -3, 3, 3), { kinds })), ['A'], 'B is hidden behind A');
  assert.deepEqual(ids(regionSelect(vp, around(-3, -3, 3, 3), { kinds, through: true })), ['A', 'B'], 'Select Through');
  assert.deepEqual(ids(regionSelect(vp, around(-3, -3, 6, 3), { kinds })), ['A'], 'C only partly inside: not a window pick');
  assert.deepEqual(ids(regionSelect(vp, around(-3, -3, 6, 3), { kinds, crossing: true })), ['A', 'C'], 'a crossing takes what it touches');
  assert.deepEqual(ids(regionSelect(vp, around(-3, -3, 6, 3), { kinds, crossing: true, through: true })), ['A', 'B', 'C']);
  // faces: the window over A gives its faces in sight (the top) — not B's
  const faces = regionSelect(vp, around(-3, -3, 3, 3), { kinds: new Set(['face']) });
  assert.ok(faces.length >= 1 && faces.every((f) => f.bodyId === 'A'), JSON.stringify(faces));
  // a freeform outline (a diamond around C)
  const diamond = { poly: [[160, 75], [190, 100], [160, 125], [130, 100]] };
  assert.deepEqual(ids(regionSelect(vp, diamond, { kinds })), ['C']);
  // a hidden body is never picked
  vp.bodies.get('C').group.visible = false;
  assert.deepEqual(ids(regionSelect(vp, around(-3, -3, 8, 3), { kinds, crossing: true })), ['A']);
});

test('Select Through off: only the faces and edges in sight, not the ones round the back that share their corners', () => {
  // a cube seen from the front right, above: top, front and right in sight; bottom, back and left not
  const vp = fakeView([['K', [-2, -2, -2], [2, 2, 2]]], [50, -50, 50]);
  const all = { rect: { x0: 0, y0: 0, x1: 200, y1: 200 } };
  const faces = regionSelect(vp, all, { kinds: new Set(['face']) });
  assert.deepEqual(faces.map((f) => f.i).sort(), [1, 2, 3], `faces in sight: top 1, front 2, right 3 (${faces.map((f) => f.i)})`);
  const edges = regionSelect(vp, all, { kinds: new Set(['edge']) });
  assert.equal(edges.length, 9, `9 edges in sight (${edges.map((e) => e.i)})`);
  // the three hidden ones meet at the far corner (min x, max y, min z): edges 1, 4, 10
  for (const k of [1, 4, 10]) assert.ok(!edges.some((e) => e.i === k), `edge ${k} is round the back`);
  assert.equal(regionSelect(vp, all, { kinds: new Set(['face']), through: true }).length, 6, 'Select Through: all six');
  assert.equal(regionSelect(vp, all, { kinds: new Set(['edge']), through: true }).length, 12, 'Select Through: all twelve');
  // crossing a part of the view: the same rule
  const half = { rect: { x0: 0, y0: 0, x1: 100, y1: 200 } };
  const cf = regionSelect(vp, half, { kinds: new Set(['face']), crossing: true });
  assert.ok(cf.every((f) => [1, 2, 3].includes(f.i)), `crossing: faces in sight only (${cf.map((f) => f.i)})`);
});

test('a screen segment touching a region: an end inside, or crossing its outline', () => {
  const r = { rect: { x0: 10, y0: 10, x1: 20, y1: 20 } };
  assert.ok(segmentTouchesRegion(r, { x: 0, y: 15 }, { x: 30, y: 15 }), 'straight through, both ends outside');
  assert.ok(crossesOutline(r, [0, 15], [30, 15]));
  assert.ok(segmentTouchesRegion(r, [15, 15], [40, 40]), 'one end inside');
  assert.ok(!crossesOutline(r, [12, 12], [18, 18]), 'wholly inside: crosses nothing');
  assert.ok(!segmentTouchesRegion(r, [0, 0], [30, 5]), 'passing by');
  const lasso = { poly: [[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]] };
  assert.ok(crossesOutline(lasso, [5, 20], [25, 20]), 'a concave outline: the segment leaves it between its ends');
});
