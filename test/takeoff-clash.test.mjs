// Clashes with other trades' models (0.94.0, src/takeoff/clash.js): the duct's boxes against made-up elements - a beam
// it runs into (how deep, where), a pipe beside it (only within a clearance, how far off), a slab it sits on (no clash),
// a pier it runs inside (wholly inside), the trades checked, the placement of Export IFC undone, accepted clashes, a
// wall's opening it passes through (read by ifcmesh.js), picking an element by its triangle.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareModel, clashesOf, modelMatrix, elementAt } from '../src/takeoff/clash.js';
import { ifcMeshes } from '../src/takeoff/ifcmesh.js';
import { Step } from './fixtures/ifcstep.mjs';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b} (±${tol})`);
const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** An element that is a box (lo to hi, inches), its faces out; `place(p)` puts its points in the model's frame. */
function boxEl(id, name, trade, lo, hi, place = (p) => p) {
  const C = [[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [hi[0], hi[1], lo[2]], [lo[0], hi[1], lo[2]], [lo[0], lo[1], hi[2]], [hi[0], lo[1], hi[2]], [hi[0], hi[1], hi[2]], [lo[0], hi[1], hi[2]]].map(place);
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const box = { min: [0, 1, 2].map((j) => Math.min(...C.map((q) => q[j]))), max: [0, 1, 2].map((j) => Math.max(...C.map((q) => q[j]))) };
  return { id, guid: `G${id}`, name, ifc: 'IFCBUILDINGELEMENTPROXY', type: '', tag: '', trade, storey: null, positions: Float32Array.from(C.flat()), indices: Uint32Array.from(quads.flatMap((q) => [q[0], q[1], q[2], q[0], q[2], q[3]])), box, approx: [] };
}
const meshes = (elements, origin = [0, 0, 0]) => ({ schema: 'IFC4', unit: 'in', inches: 1, origin, storeys: [], elements, skipped: {}, warnings: [] });
const I4 = new THREE.Matrix4().toArray();
// the duct: a 24 x 12 straight along X, its middle 100" up (bottom 94, top 106); a short one at x 500
const DUCT = [
  { key: 'b1', piece: 'p1', kind: 'straight', c: [120, 0, 100], ax: I, h: [120, 12, 6] },
  { key: 'b2', piece: 'p2', kind: 'straight', c: [500, 0, 100], ax: I, h: [20, 12, 6] },
];
const ELEMENTS = [
  boxEl(1, 'W12 beam', 'structure', [50, -100, 102], [56, 100, 120]),
  boxEl(2, 'CW pipe', 'piping', [0, 14, 98], [240, 16, 100]),
  boxEl(3, 'Slab', 'structure', [-50, -50, 80], [300, 50, 94]),
  boxEl(4, 'Pier', 'structure', [400, -50, 50], [600, 50, 150]),
  boxEl(5, 'Cable tray', 'electrical', [150, -50, 96], [160, 50, 100]),
];

test('what the duct hits: how deep and where; what it only sits on is no clash; deepest first', () => {
  const P = prepareModel(meshes(ELEMENTS));
  assert.deepEqual(P.trades.map((t) => t.trade).sort(), ['electrical', 'piping', 'structure']);
  const c = clashesOf(DUCT, [{ id: 'm1', name: 'Structure', prepared: P, matrix: I4, trades: null }]);
  assert.deepEqual(c.map((x) => x.element.name), ['Pier', 'W12 beam', 'Cable tray']);
  const beam = c.find((x) => x.element.name === 'W12 beam');
  assert.equal(beam.key, 'b1#p1|m1|G1');
  assert.equal(beam.item, 'b1');
  assert.equal(beam.hard, true);
  near(beam.depth, 4, 1e-4, 'into the beam 4" (its bottom 102, the duct\'s top 106)');
  [53, 0, 104].forEach((v, j) => near(beam.at[j], v, 1e-4, `at ${j}`));
  [6, 24, 4].forEach((v, j) => near(beam.size[j], v, 1e-4, `size ${j}`));
  assert.equal(beam.element.trade, 'structure');
  assert.equal(beam.piece, 'p1');
  assert.equal(beam.kind, 'straight');
  const pier = c[0];
  assert.equal(pier.inside, true, 'the short duct runs wholly inside the pier');
  assert.equal(pier.piece, 'p2');
  near(pier.depth, 12, 1e-9);
  assert.ok(!c.some((x) => x.element.name === 'Slab'), 'sitting on the slab: no clash');
  assert.ok(!c.some((x) => x.element.name === 'CW pipe'), '2" off: no clash without a clearance');
});

test('a clearance: what comes within it, how far off; the trades checked; accepted clashes', () => {
  const P = prepareModel(meshes(ELEMENTS));
  const md = { id: 'm1', name: 'All', prepared: P, matrix: I4, trades: null };
  const c = clashesOf(DUCT, [md], { clearance: 3 });
  const pipe = c.find((x) => x.element.name === 'CW pipe');
  assert.ok(pipe, 'the pipe 2" off the duct\'s side is within 3"');
  assert.equal(pipe.hard, false);
  near(pipe.gap, 2, 1e-4);
  assert.equal(c[c.length - 1], pipe, 'a near miss after every hit');
  const slab = c.find((x) => x.element.name === 'Slab');
  assert.ok(slab && !slab.hard && slab.gap === 0, 'the slab it sits on: within the clearance, 0 off');
  // only the electrical trade
  const e = clashesOf(DUCT, [{ ...md, trades: new Set(['electrical']) }]);
  assert.deepEqual(e.map((x) => x.element.name), ['Cable tray']);
  near(e[0].depth, 4, 1e-4);
  // accepted
  const a = clashesOf(DUCT, [md], { accepted: new Set(['b1#p1|m1|G1']) });
  assert.equal(a.find((x) => x.key === 'b1#p1|m1|G1').accepted, true);
  assert.equal(a.find((x) => x.element.name === 'Cable tray').accepted, false);
});

test('the placement of Export IFC undone: a model in the project\'s coordinates lands on the takeoff', () => {
  // (the beam as the project has it: the takeoff turned 90 degrees, moved 1000, 500 and on a level 168" up)
  const place = ([x, y, z]) => [-y + 1000, x + 500, z + 168];
  const origin = [1000, 500, 200];
  const local = (p) => { const w = place(p); return [w[0] - origin[0], w[1] - origin[1], w[2] - origin[2]]; };
  const el = boxEl(1, 'W12 beam', 'structure', [50, -100, 102], [56, 100, 120], local);
  el.box = { min: el.box.min.map((v, j) => v + origin[j]), max: el.box.max.map((v, j) => v + origin[j]) };
  const P = prepareModel(meshes([el], origin));
  const m = modelMatrix(origin, { offset: [1000, 500, 0], turn: 90, elevation: 168 });
  const c = clashesOf([DUCT[0]], [{ id: 'm', prepared: P, matrix: m, trades: null }]);
  assert.equal(c.length, 1);
  [53, 0, 104].forEach((v, j) => near(c[0].at[j], v, 1e-3, `at ${j}`));
  near(c[0].depth, 4, 1e-3);
  // Move Z rises over the level too
  const m2 = modelMatrix(origin, { offset: [1000, 500, 10], turn: 90, elevation: 158 });
  near(clashesOf([DUCT[0]], [{ id: 'm', prepared: P, matrix: m2, trades: null }])[0].at[2], 104, 1e-3);
});

test('through a wall\'s opening: no clash; through the wall beside it: a clash (read from an IFC file)', () => {
  const s = new Step();
  s.units({ name: 'INCH', m: 0.0254 });
  const o = s.lp();
  // a wall 8" thick across the duct at x 100 (y -100 to 100, z 0 to 200) with a 30 x 18 opening round the duct
  const wall = s.el('IFCWALL', 'Wall', o, [s.extrude(s.rect(8, 200, [100, 0]), 200)]);
  const op = s.el('IFCOPENINGELEMENT', 'Opening', s.lp(o, [100, 0, 100], [1, 0, 0], [0, 1, 0]), [s.extrude(s.rect(30, 18), 20, [0, 0, -10])]);
  s.add('IFCRELVOIDSELEMENT', "'v'", '$', '$', '$', wall, op);
  const P = prepareModel(ifcMeshes(s.text()));
  const md = { id: 'arch', prepared: P, matrix: I4, trades: null };
  assert.deepEqual(clashesOf([DUCT[0]], [md]), [], 'the 24 x 12 duct passes through the 30 x 18 opening');
  const off = { ...DUCT[0], key: 'b3', piece: 'p3', c: [120, 60, 100] };
  const c = clashesOf([off], [md]);
  assert.equal(c.length, 1, 'beside the opening it runs through the wall');
  near(c[0].depth, 8, 1e-3, 'the wall\'s thickness');
  assert.equal(c[0].element.ifc, 'IFCWALL');
  assert.equal(c[0].element.trade, 'architecture');
});

test('an element picked by its triangle', () => {
  const P = prepareModel(meshes(ELEMENTS));
  const part = P.trades.find((t) => t.trade === 'structure');
  const mesh = new THREE.Mesh(part.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const hit = part.bvh.raycast(new THREE.Ray(new THREE.Vector3(53, 0, 300), new THREE.Vector3(0, 0, -1)), THREE.DoubleSide)
    .sort((a, b) => a.distance - b.distance)[0];
  assert.ok(hit, 'a hit');
  assert.equal(P.elements[elementAt(part, hit.faceIndex)].name, 'W12 beam');
  void mesh;
});

test('a model handed over from the worker: packed, unpacked, the same clashes; an element\'s own triangles', async () => {
  const { packModel, unpackModel, elementGeometry } = await import('../src/takeoff/clash.js');
  const P = prepareModel(meshes(ELEMENTS.map((e) => ({ ...e, positions: e.positions.slice(), indices: e.indices.slice() }))), { keep: false });
  assert.ok(P.elements.every((e) => !e.positions), 'keep: false lets go of each element\'s arrays');
  const { data, transfer } = packModel(P);
  assert.ok(transfer.length >= P.trades.length * 4);
  // (structured clone: what a worker's message does)
  const copy = structuredClone(data, { transfer });
  const U = unpackModel(copy);
  const md = { id: 'm1', name: 'All', prepared: U, matrix: I4, trades: null };
  assert.deepEqual(clashesOf(DUCT, [md]).map((x) => [x.element.name, Math.round(x.depth * 100) / 100]), [['Pier', 12], ['W12 beam', 4], ['Cable tray', 4]]);
  const g = elementGeometry(U, 0);
  assert.equal(g.attributes.position.count, 36, 'the beam: 12 triangles');
  g.computeBoundingBox();
  assert.deepEqual([g.boundingBox.min.x, g.boundingBox.max.z], [50, 120]);
});

test('a box checked before is not checked again (the cache); a moved one is; elements in words', async () => {
  const { elementWords } = await import('../src/takeoff/clash.js');
  const P = prepareModel(meshes(ELEMENTS));
  const md = { id: 'm1', name: 'All', prepared: P, matrix: I4, trades: null, serial: 1 };
  const cache = new Map();
  const first = clashesOf(DUCT, [md], { cache });
  assert.equal(cache.size, 2, 'one entry a box and a model');
  // (the hierarchy is not asked again: a shapecast that throws shows it)
  const real = P.trades.map((t) => t.bvh.shapecast);
  P.trades.forEach((t) => { t.bvh.shapecast = () => { throw new Error('checked again'); }; });
  assert.deepEqual(clashesOf(DUCT, [md], { cache }).map((x) => x.key), first.map((x) => x.key));
  P.trades.forEach((t, i) => { t.bvh.shapecast = real[i]; });
  const moved = [{ ...DUCT[0], c: [120, 0, 130] }, DUCT[1]];
  const again = clashesOf(moved, [md], { cache });
  assert.equal(cache.size, 3);
  assert.ok(!again.some((x) => x.item === 'b1'), 'moved up 30": over the beam (its top 120) and the tray');
  assert.deepEqual(again.map((x) => x.element.name), ['Pier'], 'the short one as it was');
  assert.equal(elementWords({ ifc: 'IFCBEAM', name: 'W-Wide Flange:W12X26:184356' }), 'W-Wide Flange:W12X26 (beam)');
  assert.equal(elementWords({ ifc: 'IFCPIPESEGMENT', name: '', type: 'Pipe Types:Standard' }), 'Pipe Types:Standard', 'the name says it is a pipe');
  assert.equal(elementWords({ ifc: 'IFCPIPESEGMENT', name: 'Copper - Type L' }), 'Copper - Type L (pipe)');
  assert.equal(elementWords({ ifc: 'IFCWALL', name: 'Basic Wall:Interior wall 5"' }), 'Basic Wall:Interior wall 5"');
  assert.equal(elementWords({ ifc: 'IFCFIRESUPPRESSIONTERMINAL' }), 'a sprinkler head');
});

test('CHECKS: the sample takeoff against a model - the rows, their words, accepted ones as notes', async () => {
  const fs = await import('node:fs');
  const { normalizeJob } = await import('../src/takeoff/job.js');
  const { buildModel } = await import('../src/takeoff/geometry.js');
  const { runChecks, checkList, CHECK_WORDS } = await import('../src/takeoff/checks.js');
  const STANDARDS = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
  const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
  const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
  const job = normalizeJob(SAMPLE, { standards: STD });
  const model = buildModel(job, { standards: STD });
  const b = model.boxes.filter((x) => x.kind === 'straight' && Math.abs(x.ax[0][2]) < 0.01).sort((p, q) => q.h[0] - p.h[0])[0];
  // (a spot along it where nothing else of the duct is within 2 ft)
  const ext = (x) => [0, 1, 2].map((i) => x.h[0] * Math.abs(x.ax[0][i]) + x.h[1] * Math.abs(x.ax[1][i]) + x.h[2] * Math.abs(x.ax[2][i]));
  const f = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6].find((t) => model.boxes.every((x) => x === b || [0, 1, 2].some((j) => Math.abs(x.c[j] - (b.c[j] + t * b.h[0] * b.ax[0][j])) > ext(x)[j] + ext(b)[j] * (j === 2 ? 1 : 0) + 24)));
  assert.ok(f !== undefined, 'a clear spot');
  const at = (a, v, w) => [0, 1, 2].map((j) => b.c[j] + (a + f * b.h[0]) * b.ax[0][j] + v * b.ax[1][j] + w * b.ax[2][j]);
  // a beam across its top, 2" into it
  const V = b.h[1] + 2;
  const C = [[-3, -V, b.h[2] - 2], [3, -V, b.h[2] - 2], [3, V, b.h[2] - 2], [-3, V, b.h[2] - 2], [-3, -V, b.h[2] + 10], [3, -V, b.h[2] + 10], [3, V, b.h[2] + 10], [-3, V, b.h[2] + 10]].map(([a, v, w]) => at(a, v, w));
  const el = boxEl(9, 'W-Wide Flange:W10X12:2001', 'structure', [0, 0, 0], [1, 1, 1]);
  el.positions = Float32Array.from(C.flat());
  el.box = { min: [0, 1, 2].map((j) => Math.min(...C.map((q) => q[j]))), max: [0, 1, 2].map((j) => Math.max(...C.map((q) => q[j]))) };
  el.ifc = 'IFCBEAM';
  const P = prepareModel(meshes([el]));
  const linked = [{ id: 'm1', name: 'Structure model', prepared: P, matrix: I4, trades: null }];
  const S = (v) => `${Math.round(v * 2) / 2}"`;
  let ps = runChecks(job, model, { standards: STD, linked, fmt: { long: S, short: S } });
  const row = ps.filter((p) => p.kind === 'trades');
  assert.equal(row.length, 1, JSON.stringify(row.map((p) => p.text)));
  assert.equal(row[0].sev, 'error');
  assert.match(row[0].text, /^\S+ \S+ hits W-Wide Flange:W10X12 \(beam\)$/);
  assert.equal(row[0].sub, 'Structure, Structure model: 2" into it — go over, under or around');
  assert.deepEqual(row[0].items, [b.key]);
  assert.equal(row[0].link.model, 'm1');
  assert.equal(row[0].link.element, 0);
  // accepted: a note
  ps = runChecks(job, model, { standards: STD, linked, clash: { clearance: 0, accepted: [row[0].link.key] }, fmt: { long: S, short: S } });
  const acc = ps.find((p) => p.kind === 'trades');
  assert.equal(acc.sev, 'info');
  assert.match(acc.text, /^Accepted: /);
  // the kind turned off: not checked; nothing shown: no trades row, and the passed row only with a model shown
  assert.ok(!runChecks(job, model, { standards: STD, linked, kinds: new Set(Object.keys(CHECK_WORDS).filter((k) => k !== 'trades')) }).some((p) => p.kind === 'trades'));
  assert.ok(!checkList([], { job, complete: true }).some((r) => r.key === 'ok:trades'));
  assert.ok(checkList([], { job, complete: true, trades: true }).some((r) => r.key === 'ok:trades'));
});
