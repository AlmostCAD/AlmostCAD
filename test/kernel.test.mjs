// Kernel feature tests: run the geometry engine directly in Node with OpenCascade.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const circle = (r, c = [0, 0]) => ({ outer: [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }], holes: [] });

/** Evaluate a list of features from scratch; returns {status[], bodies (id -> volume)}. */
async function model(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) {
    const r = await handlers.evalFeature({ index: i, feature: features[i] });
    status.push(r);
  }
  const idx = features.length - 1;
  const disp = handlers.display({ index: idx, quality: 0.5 }).result;
  const vols = {};
  for (const b of disp.all) vols[b.id] = (await handlers.massProps({ index: idx, bodyId: b.id })).volume;
  return { status, vols, ids: disp.all.map((b) => b.id), disp };
}
const ext = (id, region, d1, extra = {}) => ({ id, type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, op: 'new', ...extra });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const total = (v) => Object.values(v).reduce((s, x) => s + x, 0);

test('extrude one side / symmetric / two sides', async () => {
  near(total((await model([ext('a', rect(4, 2), 3)])).vols), 24);
  near(total((await model([ext('a', rect(4, 2), 1, { mode: 'symmetric' })])).vols), 16);
  near(total((await model([ext('a', rect(4, 2), 2, { mode: 'symmetric', symmetricWhole: true })])).vols), 16);
  near(total((await model([ext('a', rect(4, 2), 1, { mode: 'two', d2: 2 })])).vols), 24);
  near(total((await model([ext('a', rect(4, 2), 1, { startOffset: 5 })])).vols), 8);
});

test('extrude taper: positive = outward, negative = inward', async () => {
  const mi = await model([ext('a', rect(4, 4, -2, -2), 2, { taper1: -10 })]);
  const si = 4 - 2 * 2 * Math.tan(10 * Math.PI / 180);
  near(total(mi.vols), (2 / 3) * (16 + si * si + Math.sqrt(16 * si * si)), 1e-4);
  const m = await model([ext('a', rect(4, 4, -2, -2), 2, { taper1: 10 })]);
  const s2 = 4 + 2 * 2 * Math.tan(10 * Math.PI / 180);
  const expect = (2 / 3) * (16 + s2 * s2 + Math.sqrt(16 * s2 * s2));
  near(total(m.vols), expect, 1e-4);
});

test('extrude join / cut / intersect / all', async () => {
  const base = ext('a', rect(4, 4), 2);
  let m = await model([base, ext('b', rect(2, 2, 3, 0), 2, { op: 'join' })]);
  assert.equal(m.ids.length, 1);
  near(total(m.vols), 32 + 4 * 2 - 2 * 1 * 2 + 0); // overlap 1x2x2 counted once
  m = await model([base, ext('b', rect(2, 2, 1, 1), 1, { op: 'cut' })]);
  near(total(m.vols), 32 - 4);
  m = await model([base, ext('b', rect(2, 2, 1, 1), 1, { op: 'cut', ext1: 'all' })]);
  near(total(m.vols), 32 - 8);
  m = await model([base, ext('b', rect(2, 2, 3, 3), 5, { op: 'intersect' })]);
  near(total(m.vols), 1 * 1 * 2);
});

test('extrude two disjoint profiles as new bodies -> 2 bodies', async () => {
  const f = { id: 'a', type: 'extrude', profiles: [{ frame: XY, region: rect(1, 1) }, { frame: XY, region: rect(1, 1, 3, 0) }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' };
  const m = await model([f]);
  assert.equal(m.ids.length, 2);
});

test('revolve full and partial around an axis line', async () => {
  const prof = { frame: XY, region: rect(1, 1, 2, 0) };
  const axis = { kind: 'line', o: [0, 0, 0], d: [0, 1, 0] };
  let m = await model([{ id: 'r', type: 'revolve', profiles: [prof], axis, mode: 'full', op: 'new' }]);
  near(total(m.vols), Math.PI * (9 - 4) * 1, 1e-6);
  m = await model([{ id: 'r', type: 'revolve', profiles: [prof], axis, mode: 'angle', angle1: 90, op: 'new' }]);
  near(total(m.vols), Math.PI * 5 / 4, 1e-6);
  m = await model([{ id: 'r', type: 'revolve', profiles: [prof], axis: { kind: 'origin', name: 'Y' }, mode: 'symmetric', angle1: 90, symmetricWhole: true, op: 'new' }]);
  near(total(m.vols), Math.PI * 5 / 4, 1e-6);
});

test('fillet / chamfer / shell resolve refs by signature', async () => {
  const base = ext('a', rect(8, 4), 2);
  await model([base]);
  // vertical edge at x=8,y=0
  const idx = 0;
  const disp = handlers.display({ index: idx, quality: 0.5 }).result;
  const bodyId = disp.all[0].id;
  // find the vertical edge at (8,0)
  let edgeI = -1;
  for (let i = 0; i < 12; i++) {
    const { sig } = handlers.sig({ index: idx, bodyId, kind: 'edge', i });
    if (sig.t === 'LINE' && Math.abs(sig.m[0] - 8) < 1e-6 && Math.abs(sig.m[1]) < 1e-6) { edgeI = i; break; }
  }
  assert.ok(edgeI >= 0);
  const edgeSig = handlers.sig({ index: idx, bodyId, kind: 'edge', i: edgeI }).sig;
  let m = await model([base, { id: 'f', type: 'fillet', edges: [{ kind: 'edge', body: bodyId, sig: edgeSig }], r: 0.5 }]);
  near(total(m.vols), 64 - (0.25 - Math.PI * 0.25 / 4) * 2, 1e-6);
  m = await model([base, { id: 'c', type: 'chamfer', edges: [{ kind: 'edge', body: bodyId, sig: edgeSig }], d: 0.5 }]);
  near(total(m.vols), 64 - 0.5 * 0.5 / 2 * 2, 1e-6);
  // top face
  let faceI = -1;
  for (let i = 0; i < 6; i++) { const { sig } = handlers.sig({ index: 0, bodyId, kind: 'face', i }); if (Math.abs(sig.c[2] - 2) < 1e-6) faceI = i; }
  const faceSig = handlers.sig({ index: 0, bodyId, kind: 'face', i: faceI }).sig;
  m = await model([base, { id: 's', type: 'shell', faces: [{ kind: 'face', body: bodyId, sig: faceSig }], t: 0.125 }]);
  near(total(m.vols), 64 - 7.75 * 3.75 * 1.875, 1e-6);
  // refs survive a size change (topological naming): box grows to 10 wide
  const big = ext('a', rect(10, 4), 2);
  m = await model([big, { id: 'f', type: 'fillet', edges: [{ kind: 'edge', body: bodyId, sig: edgeSig }], r: 0.5 }]);
  assert.equal(m.status[1].status, 'ok', m.status[1].message);
});

test('combine, move, mirror, patterns', async () => {
  const a = ext('a', rect(2, 2), 2), b = ext('b', rect(2, 2, 1, 1), 2);
  let m = await model([a, b, { id: 'c', type: 'combine', target: 'a', tools: ['b'], op: 'cut' }]);
  assert.equal(m.ids.length, 1); near(total(m.vols), 8 - 2);
  m = await model([a, b, { id: 'c', type: 'combine', target: 'a', tools: ['b'], op: 'join' }]);
  near(total(m.vols), 8 + 8 - 2);
  m = await model([a, { id: 'm', type: 'move', bodies: ['a'], translate: [5, 0, 0], copy: true }]);
  assert.equal(m.ids.length, 2);
  const bb = (await handlers.massProps({ index: 1, bodyId: 'm:a' })).bbox;
  near(bb.min[0], 5);
  m = await model([a, { id: 'm', type: 'move', bodies: ['a'], rotate: { axis: { kind: 'origin', name: 'Z' }, angle: 90 } }]);
  const bb2 = (await handlers.massProps({ index: 1, bodyId: 'a' })).bbox;
  near(bb2.min[0], -2);
  m = await model([a, { id: 'mi', type: 'mirror', bodies: ['a'], plane: { kind: 'origin', name: 'YZ' } }]);
  assert.equal(m.ids.length, 2);
  m = await model([a, { id: 'p', type: 'pattern', kind: 'rect', bodies: ['a'], dir1: { kind: 'origin', name: 'X' }, n1: 3, s1: 3, extent1: false, n2: 1, s2: 0 }]);
  assert.equal(m.ids.length, 3);
  m = await model([ext('a', rect(1, 1, 3, 0), 1), { id: 'p', type: 'pattern', kind: 'circ', bodies: ['a'], axis: { kind: 'origin', name: 'Z' }, n: 4, full: true }]);
  assert.equal(m.ids.length, 4);
});

test('holes: through, blind with tip, counterbore', async () => {
  const base = ext('a', rect(4, 4, -2, -2), 1);
  let m = await model([base, { id: 'h', type: 'hole', points: [{ p: [0, 0, 1], d: [0, 0, -1] }], dia: 0.5, through: true, kind: 'simple' }]);
  near(total(m.vols), 16 - Math.PI * 0.0625 * 1, 1e-6);
  m = await model([base, { id: 'h', type: 'hole', points: [{ p: [0, 0, 1], d: [0, 0, -1] }], dia: 0.5, depth: 0.5, tipAngle: 118, kind: 'simple' }]);
  const cone = Math.PI * 0.0625 * (0.25 / Math.tan(59 * Math.PI / 180)) / 3;
  near(total(m.vols), 16 - Math.PI * 0.0625 * 0.5 - cone, 1e-5);
  m = await model([base, { id: 'h', type: 'hole', points: [{ p: [0, 0, 1], d: [0, 0, -1] }], dia: 0.5, through: true, kind: 'counterbore', cbDia: 1, cbDepth: 0.25 }]);
  near(total(m.vols), 16 - Math.PI * 0.0625 * 0.75 - Math.PI * 0.25 * 0.25, 1e-6);
});

test('press pull, primitives, construction planes/axes, sketch frames', async () => {
  const base = ext('a', rect(4, 4), 1);
  await model([base]);
  let topI = -1;
  for (let i = 0; i < 6; i++) { const { sig } = handlers.sig({ index: 0, bodyId: 'a', kind: 'face', i }); if (Math.abs(sig.c[2] - 1) < 1e-6) topI = i; }
  const top = { kind: 'face', body: 'a', sig: handlers.sig({ index: 0, bodyId: 'a', kind: 'face', i: topI }).sig };
  let m = await model([base, { id: 'pp', type: 'presspull', face: top, d: 0.5 }]);
  near(total(m.vols), 24);
  m = await model([{ id: 'bx', type: 'primitive', shape: 'box', frame: XY, w: 2, l: 3, h: 4, p0: [0, 0], op: 'new' }, { id: 'cy', type: 'primitive', shape: 'cylinder', frame: XY, r: 1, h: 2, center: [10, 0], op: 'new' }]);
  near(total(m.vols), 24 + Math.PI * 2);
  m = await model([base, { id: 'pl', type: 'cplane', mode: 'offset', base: { kind: 'face', ref: top }, d: 2 }]);
  const fr = handlers.frame({ index: 2, plane: { kind: 'cplane', id: 'pl' } }).frame;
  near(fr.o[2], 3);
  const fr2 = handlers.frame({ index: 1, plane: { kind: 'face', ref: top } }).frame;
  near(fr2.o[2], 1); near(fr2.n[2], 1);
  m = await model([base, { id: 'ax', type: 'caxis', mode: '2pt', points: [[0, 0, 0], [0, 0, 5]] }]);
  assert.equal(m.status[1].status, 'ok');
});

test('extrude "to object": construction plane, planar face, parallel plane refused', async () => {
  const base = ext('a', rect(4, 4), 1);
  await model([base]);
  let topI = -1;
  for (let i = 0; i < 6; i++) { const { sig } = handlers.sig({ index: 0, bodyId: 'a', kind: 'face', i }); if (Math.abs(sig.c[2] - 1) < 1e-6) topI = i; }
  const top = { kind: 'face', body: 'a', sig: handlers.sig({ index: 0, bodyId: 'a', kind: 'face', i: topI }).sig };
  const to = (to1) => ext('b', rect(1, 1, 10, 0), 0, { ext1: 'to', to1 });
  // a plane 2 in above the top face (z = 3)
  let m = await model([base, { id: 'pl', type: 'cplane', mode: 'offset', base: { kind: 'face', ref: top }, d: 2 }, to({ kind: 'cplane', id: 'pl' })]);
  assert.equal(m.status[2].status, 'ok', m.status[2].message);
  near(m.vols.b, 3);
  // the plane of the top face (z = 1), even away from the face itself
  m = await model([base, to(top)]);
  assert.equal(m.status[1].status, 'ok', m.status[1].message);
  near(m.vols.b, 1);
  // a plane parallel to the extrude direction cannot be reached
  m = await model([base, to({ kind: 'origin', name: 'YZ' })]);
  assert.equal(m.status[1].status, 'error');
});

test('STEP export and re-import keeps volume', async () => {
  await model([ext('a', rect(3, 2), 1)]);
  const { text } = await handlers.exportSTEP({ index: 0, ids: null });
  assert.match(text, /ISO-10303-21/);
  // labelled inches, so other programs (and JDCAD) read it at its real size
  assert.match(text, /\.INCH\.|INCH/);
  const m = await model([{ id: 'imp', type: 'import', data: text, units: 'file', name: 'part' }]);
  near(total(m.vols), 6, 1e-6);
  const info = await handlers.inspectSTEP({ text });
  near(info.bbox.max[0] - info.bbox.min[0], 3, 1e-6);
});

test('STEP files come in at their real size: millimetres converted, old imports kept as they were', async () => {
  const { R } = await import('../src/kernel/occ.js');
  const { readStep } = await import('../src/kernel/step.js');
  // a 25.4 mm cube written in millimetres (what McMaster-Carr and most programs send)
  const cube = R.makeBaseBox(25.4, 25.4, 25.4);
  const mm = await R.exportSTEP([{ shape: cube, name: 'cube' }], { unit: 'MM', modelUnit: 'MM' }).text();
  R.getOC().Interface_Static.SetCVal('xstep.cascade.unit', 'MM');
  const m = await model([{ id: 'imp', type: 'import', data: mm, units: 'file', name: 'cube' }]);
  near(total(m.vols), 1, 1e-6);
  // an Insert STEP saved before 0.10 (no units) reads the numbers as it always did
  const old = await model([{ id: 'imp', type: 'import', data: mm, name: 'cube' }]);
  near(total(old.vols), 25.4 ** 3, 1e-6);
  near(readStep(mm, { units: 'raw' }).boundingBox.width, 25.4, 1e-6);
  near(readStep(mm).boundingBox.width, 1, 1e-6);
  // the unit setting is put back after every read (it is process-wide)
  near(readStep(mm, { units: 'raw' }).boundingBox.width, 25.4, 1e-6);
  assert.throws(() => readStep('not a step file'), /STEP/);
});

test('errors are reported, not thrown', async () => {
  const m = await model([ext('a', rect(2, 2), 1), { id: 'f', type: 'fillet', edges: [{ kind: 'edge', body: 'zzz', sig: { t: 'LINE', s: [0, 0, 0], e: [1, 0, 0], m: [0.5, 0, 0], l: 1 } }], r: 0.1 }]);
  assert.equal(m.status[1].status, 'error');
  near(total(m.vols), 4);
});

test('display meshes carry face/edge ranges', async () => {
  const m = await model([ext('a', { ...circle(1) }, 2)]);
  const b = m.disp.bodies[0].mesh;
  assert.ok(b.positions.length > 0 && b.indices.length > 0);
  assert.equal(b.faceRanges.length / 2, 3);
  assert.ok(b.edgePositions.length > 0);
});

test('profiles with holes extrude as real holes (annulus, plate with hole)', async () => {
  const ring = { outer: circle(1.5, [6, -5]).outer, holes: [circle(1, [6, -5]).outer] };
  near(total((await model([ext('a', ring, 3)])).vols), Math.PI * (2.25 - 1) * 3, 1e-6);
  const plate = { outer: rect(6, 4).outer, holes: [circle(0.5, [2, 2]).outer, circle(0.5, [4, 2]).outer] };
  near(total((await model([ext('a', plate, 0.25)])).vols), (24 - 2 * Math.PI * 0.25) * 0.25, 1e-6);
});
