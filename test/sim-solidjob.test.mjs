// SIMULATION for solid bodies (c117s): the mesh from the bodies' surfaces (volume kept, the faces found, contacts),
// the solve job of every study type on a made-up block, the direct solver against the conjugate gradients, the shape
// optimizer (the target mass, a stiffer layout, symmetry) and its shape (a closed surface, the STL), the studies as
// the design keeps them (one undo step each, saved and opened again), and the report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { meshBodies, surfaceVolume, pointsInside } from '../src/sim/solid/mesher.js';
import { runSolidJob, axisOfFaces } from '../src/sim/solid/job.js';
import { boxMesh, boundaryFaces, elementX, gradients, GAUSS } from '../src/sim/solid/fea.js';
import { solveStaticModel, linearSolver, patternOf } from '../src/sim/solid/solve.js';
import { optimizeShape, tetCentres } from '../src/sim/topo/simp.js';
import { shapeSurface, stlBinary, meshStats, thresholdFor, shapeVolumeAt } from '../src/sim/topo/shape.js';
import { Doc, History } from '../src/doc/document.js';
import { newStudy, activeStudy } from '../src/sim/doc.js';
import { addItem, findItem, replaceItem, removeSolidItem, itemWords, STUDY_TYPES, typeOf, nameFor } from '../src/sim/solidStudy.js';
import { studyReportHTML } from '../src/sim/report117.js';
import { blockSurface, holePlateSurface } from './helpers/simshapes.mjs';

const STEEL = { key: 'a36', name: 'ASTM A36', E: 29e6, nu: 0.3, Fy: 36000, density: 0.2836, k: 29 / 12, alpha: 6.5e-6 };
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);
// the block's faces: 0 bottom, 1 top, 2 front (-y), 3 back (+y), 4 left (-x), 5 right (+x)
const block = (lo, hi, extra = {}) => ({ ...blockSurface(lo, hi), material: 0, ...extra });

test('the mesh: a block keeps its volume and its six faces; a plate\'s hole is meshed finer and its volume kept', () => {
  const b = block([0, 0, 0], [10, 2, 1]);
  assert.equal(surfaceVolume(b), 20);
  const m = meshBodies([b], { size: 0.5 });
  near(m.info.volume, 20, 1e-9, 'the mesh fills the block');
  assert.deepEqual([...new Set(m.faces.map((f) => f.face))].sort(), [0, 1, 2, 3, 4, 5]);
  near(m.faces.filter((f) => f.face === 5).reduce((s, f) => s + f.area, 0), 2, 1e-9, 'the right face\'s area');
  const plate = holePlateSurface(5, 0.5, 0.25, 96);
  const pm = meshBodies([{ ...plate, material: 0 }], { size: 1 });
  near(pm.info.volume, surfaceVolume(plate), 0.01, 'the plate with its hole');
  // the hole (face 2) is meshed finer than the rest: its triangles are smaller than the top's
  const mean = (k) => { const f = pm.faces.filter((x) => x.face === k); return f.reduce((s, x) => s + x.area, 0) / f.length; };
  assert.ok(mean(2) < mean(0), 'curvature refine');
  // a round face's axis from its triangles
  const ax = axisOfFaces(pm.faces.filter((f) => f.face === 2));
  near(Math.abs(ax.dir[2]), 1, 1e-3, 'the hole\'s axis is Z');
  assert.ok(Math.hypot(ax.point[0], ax.point[1]) < 0.02, 'through the middle');
  assert.deepEqual([...pointsInside(plate, [[0, 0, 0.1], [2, 2, 0.1], [9, 9, 0.1]])], [0, 1, 0]);
  // no tet turned over by the pull onto the hole, at its corners or its points, at any size
  for (const size of [0.2, 0.35, 0.5, 0.7]) {
    const mm = meshBodies([{ ...holePlateSurface(2, 0.4, 1, 48), material: 0 }], { size });
    for (let e = 0; e < mm.tets.length / 10; e++) { const X = elementX(mm, e); for (const L of [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], ...GAUSS]) assert.ok(gradients(X, L).det > 0, `size ${size}, tet ${e}`); }
  }
});

test('two bodies that touch: bonded share nodes; Separation keeps each its own, paired', () => {
  const a = block([0, 0, 0], [2, 1, 1]), b = { ...block([2, 0, 0], [4, 1, 1]) };
  const bonded = meshBodies([a, b], { size: 0.5 });
  assert.equal(bonded.pairs.length, 0);
  const apart = meshBodies([a, b], { size: 0.5, contacts: [{ a: 0, b: 1, kind: 'separation' }] });
  assert.ok(apart.pairs.length > 0 && apart.nodes.length > bonded.nodes.length);
  for (const p of apart.pairs) near(Math.abs(p.n[0]), 1, 1e-6, 'paired across the shared face');
});

test('the direct factor and the conjugate gradients give the same answer', () => {
  const mesh = boxMesh([0, 0, 0], [12, 1, 1], 12, 2, 2);
  const fixed = new Map();
  for (let n = 0; n < mesh.nodes.length / 3; n++) if (mesh.nodes[3 * n] < 1e-9) fixed.set(n, 'xyz');
  const tip = boundaryFaces(mesh).filter((f) => f.centre[0] > 12 - 1e-9);
  const model = { mesh, materials: [STEEL], fixed, loads: [{ faces: tip, F: [0, 0, -100] }] };
  const d = solveStaticModel(model, { solver: { method: 'direct' } }), it = solveStaticModel(model, { solver: { method: 'iterative', tol: 1e-12 } });
  assert.equal(d.method, 'direct'); assert.equal(it.method, 'iterative');
  near(d.maxMove, it.maxMove, 1e-8); near(d.maxVm, it.maxVm, 1e-7);
  // a part held by nothing: the factor says so in words
  const S = patternOf(mesh);
  assert.throws(() => linearSolver(S, new Float64Array(mesh.nodes.length).fill(1), { solver: { method: 'direct' } }), /move freely/);
});

const steelJob = (type, extra = {}) => ({
  type, bodies: [block([0, 0, 0], [10, 2, 1])], materials: [STEEL], mesh: { size: 0.5 },
  supports: [{ kind: 'fixed', faces: [{ body: 0, face: 4 }] }], loads: [{ kind: 'force', faces: [{ body: 0, face: 5 }], F: [0, 0, -100] }],
  thermal: [{ kind: 'temperature', faces: [{ body: 0, face: 4 }], T: 70 }, { kind: 'convection', faces: [{ body: 0, face: 1 }], h: 5 / 144, ambient: 200 }],
  modes: 4, shape: { target: 0.4, iterations: 16 }, ...extra,
});

test('every study type solves a made-up block, with its results', () => {
  const st = runSolidJob(steelJob('static'));
  // a 10 x 2 x 1 cantilever, 100 lb at its tip: PL³/3EI (+ shear), the wall's stress 6PL / bh²
  near(st.summary.maxMove, (100 * 1000) / (3 * 29e6 * (2 / 12)), 0.06, 'the tip sags');
  near(st.summary.reactions[2], 100, 1e-6, 'the wall holds it');
  assert.ok(st.fields.vm.length === st.mesh.nodes.length / 3 && st.fields.u.length === st.mesh.nodes.length);
  assert.equal(st.mesh.tri.length, st.mesh.faceOf.length * 3);
  const mo = runSolidJob(steelJob('modal'));
  assert.equal(mo.modes.length, 4);
  assert.ok(mo.modes.every((m, i) => i === 0 || m.hz >= mo.modes[i - 1].hz - 1e-6), 'lowest first');
  const th = runSolidJob(steelJob('thermal'));
  assert.ok(th.summary.minT >= 70 - 1e-6 && th.summary.maxT <= 200 + 1e-6 && th.summary.maxT > 100, `between the wall and the air: ${th.summary.minT} to ${th.summary.maxT}`);
  const ts = runSolidJob(steelJob('thermalStress', { loads: [] }));
  assert.ok(ts.fields.T && ts.summary.maxVm > 0, 'the heat makes stress');
  const bu = runSolidJob(steelJob('buckling', { loads: [{ kind: 'force', faces: [{ body: 0, face: 5 }], F: [-1000, 0, 0] }] }));
  assert.ok(bu.modes[0].factor > 1, 'it holds 1000 lb along it');
  // a pressure and a force square to the face are the same thing
  const pr = runSolidJob(steelJob('static', { loads: [{ kind: 'pressure', faces: [{ body: 0, face: 1 }], psi: 5 }] }));
  const fn = runSolidJob(steelJob('static', { loads: [{ kind: 'force', faces: [{ body: 0, face: 1 }], normal: 100 }] }));
  near(pr.summary.maxMove, fn.summary.maxMove, 1e-9, '5 psi on 20 in² = 100 lb');
  // what keeps a study from solving, said
  assert.throws(() => runSolidJob(steelJob('static', { supports: [] })), /Nothing holds the part/);
  assert.throws(() => runSolidJob(steelJob('static', { loads: [] })), /Nothing loads the part/);
  assert.throws(() => runSolidJob(steelJob('thermal', { thermal: [] })), /Nothing takes the heat away/);
  assert.throws(() => runSolidJob(steelJob('static', { supports: [{ kind: 'fixed', faces: [{ body: 0, face: 99 }] }] })), /support: its faces are not on the meshed part/);
});

test('a pin support holds a round face on its axis and lets it turn', () => {
  const plate = { ...holePlateSurface(3, 0.5, 0.25, 64), material: 0 };
  const job = { type: 'static', bodies: [plate], materials: [STEEL], mesh: { size: 0.5 }, supports: [{ kind: 'pin', faces: [{ body: 0, face: 2 }], radial: true, axial: true, tangential: false }], loads: [{ kind: 'force', faces: [{ body: 0, face: 4 }], F: [0, 100, 0] }] };
  // a push across the plate's end turns it about the pin: nothing holds the turn, so it cannot be solved
  assert.throws(() => runSolidJob(job), /move freely|could not/);
  // held tangentially too, it holds
  const held = runSolidJob({ ...job, supports: [{ ...job.supports[0], tangential: true }] });
  near(held.summary.reactions[1], -100, 1e-4, 'the pin takes the push');
});

test('shape optimization: the target mass kept, a much stiffer layout than the start, symmetric about its plane, a closed shape', () => {
  const mesh = boxMesh([0, 0, 0], [8, 2, 4], 12, 4, 6);
  const fixed = new Map();
  for (let n = 0; n < mesh.nodes.length / 3; n++) if (mesh.nodes[3 * n] < 1e-9) fixed.set(n, 'xyz');
  const tip = boundaryFaces(mesh).filter((f) => f.centre[0] > 8 - 1e-9 && f.centre[2] < 1);
  const r = optimizeShape({ mesh, materials: [STEEL], fixed, loads: [{ faces: tip, F: [0, 0, -1000] }] }, { target: 0.3, iterations: 40, symmetry: [{ point: [0, 1, 0], normal: [0, 1, 0] }] });
  near(r.massShare, 0.3, 0.02, 'the mass kept');
  assert.ok(r.compliance < r.history[0].compliance, 'stiffer than where it began');
  const { c, v } = tetCentres(mesh);
  let lo = 0, hi = 0;
  for (let e = 0; e < r.density.length; e++) (c[3 * e + 1] < 1 ? (lo += r.density[e] * v[e]) : (hi += r.density[e] * v[e]));
  near(lo, hi, 0.01, 'the two halves alike');
  // mostly solid or empty: the projection does its work
  const grey = r.density.filter((x) => x > 0.15 && x < 0.85).length / r.density.length;
  assert.ok(grey < 0.4, `grey share ${grey}`);
  // the shape: a closed surface (each edge shared by two triangles), its volume about the kept share
  const th = thresholdFor(mesh, r.density, r.massShare);
  const s = shapeSurface(mesh, r.density, { threshold: th, faces: boundaryFaces(mesh), smooth: 0 });
  const edges = new Map();
  for (let t = 0; t < s.indices.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = s.indices[t + a], q = s.indices[t + b]; const k = p < q ? `${p},${q}` : `${q},${p}`; edges.set(k, (edges.get(k) || 0) + 1); }
  assert.ok([...edges.values()].every((n) => n === 2), 'closed');
  near(s.volume / 64, shapeVolumeAt(mesh, r.density, th), 0.15, 'its volume');
  near(s.volume, meshStats(s.positions, s.indices).volume, 1e-3);
  const stl = stlBinary(s, 'made-up bracket');
  assert.equal(stl.length, 84 + 50 * (s.indices.length / 3));
  assert.equal(new DataView(stl.buffer).getUint32(80, true), s.indices.length / 3);
  // preserve and obstacle regions are kept solid and empty
  const ne = mesh.tets.length / 10, keep = new Uint8Array(ne), empty = new Uint8Array(ne);
  for (let e = 0; e < ne; e++) { if (c[3 * e] > 7) keep[e] = 1; if (c[3 * e] > 3 && c[3 * e] < 4 && c[3 * e + 2] > 3) empty[e] = 1; }
  const r2 = optimizeShape({ mesh, materials: [STEEL], fixed, loads: [{ faces: tip, F: [0, 0, -1000] }] }, { target: 0.4, iterations: 8, preserve: keep, obstacle: empty });
  for (let e = 0; e < ne; e++) { if (keep[e]) assert.equal(r2.density[e], 1); if (empty[e]) assert.ok(r2.density[e] < 0.01); }
});

test('the shape study through its job: the shape and the regions the loads and supports are on kept', () => {
  const r = runSolidJob(steelJob('shape'));
  assert.ok(r.shape.positions.length > 0 && r.shape.indices.length > 0);
  near(r.summary.massShare, 0.4, 0.03);
  assert.ok(r.summary.preserved > 0, 'the load and support faces kept');
});

test('the studies as the design keeps them: types, items added, edited and taken out, one undo step each, saved and opened again', () => {
  const doc = new Doc();
  const h = new History(doc);
  h.push('New Study');
  newStudy(doc.data, null, { type: 'modal', kind: 'solid' });
  const st = activeStudy(doc.data);
  assert.equal(typeOf(st), 'modal'); assert.equal(st.name, 'Modal Frequencies 1'); assert.equal(st.modes, 8);
  assert.equal(nameFor(doc.data.simulation.studies, 'modal', 'solid'), 'Modal Frequencies 2');
  h.push('Add Fixed Support');
  const sup = addItem(activeStudy(doc.data), 'supports', { kind: 'fixed', faces: [{ kind: 'face', body: 'b1', sig: { t: 'PLANE' } }] });
  assert.equal(itemWords(sup, 'supports'), 'Fixed on 1 face');
  h.push('Edit Pin Support');
  replaceItem(activeStudy(doc.data), sup.id, { kind: 'pin', faces: sup.faces, radial: true, axial: false, tangential: false });
  assert.equal(itemWords(findItem(activeStudy(doc.data), sup.id).item, 'supports'), 'Pin on 1 face (radial)');
  // saved and opened again: the same
  const again = Doc.parse(doc.serialize());
  assert.deepEqual(again.data.simulation, doc.data.simulation);
  assert.equal(h.undo(), 'Edit Pin Support');
  assert.equal(activeStudy(doc.data).supports[0].kind, 'fixed');
  assert.equal(h.undo(), 'Add Fixed Support');
  assert.equal(activeStudy(doc.data).supports.length, 0);
  h.redo();
  assert.equal(removeSolidItem(activeStudy(doc.data), activeStudy(doc.data).supports[0].id), 'supports');
  // a frame study made the 0.96 way is a static frame study
  newStudy(doc.data);
  assert.equal(typeOf(activeStudy(doc.data)), 'static');
  assert.equal(activeStudy(doc.data).name, 'Frame study 1');
  assert.equal(Object.keys(STUDY_TYPES).length, 6);
});

test('the report: each type\'s numbers, the study, the materials and what it covers', () => {
  const st = { id: 's', name: 'Bracket heat', type: 'thermal', kind: 'solid', thermal: [{ id: 't1', kind: 'temperature', faces: [{}], F: 200 }], mesh: {} };
  const run = { ...runSolidJob(steelJob('thermal')), names: { b1: 'Bracket' }, bodyIds: [] };
  const html = studyReportHTML(run, { docName: 'Made-up part', study: st, date: new Date(2026, 10, 19) });
  assert.match(html, /<h1>THERMAL<\/h1>/);
  assert.match(html, /Temperature 200 °F on 1 face/);
  assert.match(html, /ASTM A36/);
  assert.match(html, /Steady-state heat conduction/);
  const mo = runSolidJob(steelJob('modal'));
  const mh = studyReportHTML(mo, { study: { name: 'Vibe', type: 'modal', kind: 'solid' } });
  assert.match(mh, /First natural frequency: [\d.]+ Hz/);
  assert.equal((mh.match(/<tr><td>\d<\/td>/g) || []).length, 4, 'a row a mode');
});

// 0.116.0 m116: a Moment on faces of a solid study (GENERATIVE's, shared): a square bar twisted at its end
import { boxSurface as boxSurface116 } from '../src/sim/topo/generative.js';
test('a static stress study takes a Moment: a 1 x 1 x 10 in steel bar fixed at one end, 1000 in·lb about its axis at the other', () => {
  const bar = { ...boxSurface116([0, 0, 0], [1, 1, 10]), material: 0 };
  const steel = { key: 'a36', name: 'A36', E: 29e6, nu: 0.26, Fy: 36000, density: 0.2836 };
  // box faces: 0 bottom (z 0), 1 top (z 10)
  const r = runSolidJob({ type: 'static', bodies: [bar], materials: [steel], mesh: { size: 0.25 }, supports: [{ kind: 'fixed', faces: [{ body: 0, face: 0 }] }], loads: [{ kind: 'moment', faces: [{ body: 0, face: 1 }], M: [0, 0, 1000] }] });
  // the twist at the free end: theta = T L / (G J), J = 0.141 a^4 for a square; the corner moves theta x 0.707 in
  const G = steel.E / (2 * (1 + steel.nu)), theta = (1000 * 10) / (G * 0.141), corner = theta * Math.SQRT1_2;
  assert.ok(Math.abs(r.summary.maxMove - corner) / corner < 0.15, `the end's corner turns ${r.summary.maxMove} in (by hand ${corner})`);
  // the most shear on a square's side: T / (0.208 a^3); von Mises root 3 of it, away from the fixed end
  const vm = Math.sqrt(3) * (1000 / 0.208);
  assert.ok(r.summary.maxVm > 0.7 * vm && r.summary.maxVm < 2.5 * vm, `stress ${r.summary.maxVm} psi (by hand ${vm} along the bar)`);
  assert.equal(itemWords({ kind: 'moment', faces: [{}], inlb: 1000, axis: '+z' }, 'loads'), 'Moment 1000 in·lb about +Z on 1 face');
});
