// (0.113.0) The design side of patterns of features, Pattern on Path, Pipe, Sphere, Torus, Rib, Thicken and the new
// construction: what a saved step resolves to (its parameters read, the patterned steps' own payloads inside), the step
// built by the kernel from it, one undo step taking it back, and a design saved and opened again building the same.
// Designs saved before 0.113.0 resolve as they did. Made-up parts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Doc, History } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/resolve113.js';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };

function design() {
  const doc = new Doc();
  const P = (name, expr, kind = 'length') => { doc.data.params[name] = { expr, kind }; return name; };
  doc.data.features = [
    // a sketch with a line along X (a path) and one across (for a rib in the corner of nothing: only its payload is read)
    { id: 'sk', type: 'sketch', name: 'Sketch1', plane: { kind: 'origin', name: 'XY' },
      sk: { ents: { a: { t: 'point', x: 0, y: 0 }, b: { t: 'point', x: 10, y: 0 }, l1: { t: 'line', p1: 'a', p2: 'b' } }, proj: [] } },
    { id: 'plate', type: 'primitive', name: 'Box1', shape: 'box', plane: { kind: 'origin', name: 'XY' }, wParam: P('d1', '12 in'), lParam: P('d2', '4 in'), hParam: P('d3', '1/2 in'), p0: [0, 0], op: 'new' },
    { id: 'post', type: 'primitive', name: 'Cylinder1', shape: 'cylinder', plane: { kind: 'frame', frame: { ...XY, o: [0, 0, 0.5] } }, rParam: P('d4', '1/4 in'), hParam: P('d5', '1 in'), center: [1, 2], op: 'join' },
    { id: 'pat', type: 'pattern', name: 'RectangularPattern1', kind: 'rect', objects: 'features', feats: ['post'], compute: 'identical',
      dir1: { kind: 'origin', name: 'X' }, n1Param: P('d6', '5', 'count'), s1Param: P('d7', '2 in'), extent1: false, dir2: null, skip: ['3.0'] },
    { id: 'pp', type: 'pattern', name: 'PathPattern1', kind: 'path', objects: 'bodies', bodies: ['ball'], path: [{ sketch: 'sk', id: 'l1' }], pathEdges: [],
      nParam: P('d8', '3', 'count'), dParam: P('d9', '10 in'), extent: true, startParam: P('d10', '0', 'scalar'), orient: 'identical' },
    { id: 'pipe', type: 'pipe', name: 'Pipe1', path: [{ sketch: 'sk', id: 'l1' }], pathEdges: [], section: 'circle', sizeParam: P('d11', '1/2 in'), hollow: true, wallParam: P('d12', '1/16 in'), distParam: P('d13', '1', 'scalar'), op: 'new' },
    { id: 'tor', type: 'torus', name: 'Torus1', plane: { kind: 'origin', name: 'XY' }, center: { kind: 'xyz', p: [6, 2, 3] }, d1Param: P('d14', '2 in'), d2Param: P('d15', '1/2 in'), position: 'outside', op: 'new' },
    { id: 'pt', type: 'cpoint', name: 'Point1', mode: 'vertex', point: { kind: 'xyz', p: [1, 2, 3] } },
    { id: 'pl', type: 'cplane', name: 'Plane1', mode: 'path', path: [{ sketch: 'sk', id: 'l1' }], pathEdges: [], atType: 'distance', atParam: P('d16', '2 1/2 in') },
  ];
  // the ball the path pattern copies: a sphere at the path's start (put in before the pattern)
  doc.data.features.splice(4, 0, { id: 'ball', type: 'sphere', name: 'Sphere1', plane: { kind: 'origin', name: 'XY' }, center: { kind: 'xyz', p: [0, 0, 5] }, dParam: P('d17', '1 in'), op: 'new' });
  doc.data.marker = doc.data.features.length;
  return doc;
}

const ctxOf = (doc) => ({ doc, sketches: new Map([['sk', { frame: XY, regions: [] }]]), planes: new Map(), axes: new Map(), prefs: {} });

async function build(doc) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (const [i, f] of doc.data.features.entries()) {
    const payload = f.type === 'sketch' ? { id: f.id, type: 'sketch', frame: XY } : resolveFeature(ctxOf(doc), f);
    out.push(await handlers.evalFeature({ index: i, feature: payload }));
  }
  return out;
}

test('a pattern of features resolves with the patterned step inside it, and builds (one copy suppressed)', async () => {
  const doc = design();
  const p = resolveFeature(ctxOf(doc), doc.feature('pat'));
  assert.equal(p.objects, 'features');
  assert.equal(p.feats.length, 1);
  assert.equal(p.feats[0].type, 'primitive');
  assert.equal(p.feats[0].name, 'Cylinder1');
  near(p.feats[0].r, 0.25, 1e-12);
  assert.deepEqual(p.skip, ['3.0']);
  const st = await build(doc);
  st.forEach((s, i) => assert.notEqual(s.status, 'error', `${doc.data.features[i].name}: ${s.message}`));
  const v = (await handlers.massProps({ index: 3, bodyId: 'plate' })).volume;
  near(v, 12 * 4 * 0.5 + 4 * Math.PI * 0.0625, 1e-6, 'the plate with the post and three of its four copies: ');
});

test('a feature picked after the pattern, a deleted one, a step that makes no shape: each says why', () => {
  const doc = design();
  doc.feature('pat').feats = ['post', 'pipe', 'gone', 'sk'];
  const p = resolveFeature(ctxOf(doc), doc.feature('pat'));
  assert.match(p.feats[1].error, /after this step/);
  assert.match(p.feats[2].error, /deleted/);
  assert.match(p.feats[3].error, /no shape of its own/);
});

test('Pattern on Path, Pipe, Torus, Plane Along Path and a point build from their parameters', async () => {
  const doc = design();
  const st = await build(doc);
  st.forEach((s, i) => assert.notEqual(s.status, 'error', `${doc.data.features[i].name}: ${s.message}`));
  const d = handlers.display({ index: doc.data.features.length - 1, quality: 0.5 }).result;
  const copies = d.all.filter((b) => b.id.startsWith('pp:ball:'));
  assert.equal(copies.length, 2, 'two copies along the path');
  const xs = await Promise.all(copies.map(async (b) => { const q = await handlers.massProps({ index: 5, bodyId: b.id }); return Math.round((q.bbox.min[0] + q.bbox.max[0]) / 2 * 1000) / 1000; }));
  assert.deepEqual(xs.sort((a, b) => a - b), [5, 10]);
  near((await handlers.massProps({ index: 6, bodyId: 'pipe' })).volume, Math.PI * (0.25 ** 2 - 0.1875 ** 2) * 10, 1e-5);
  near((await handlers.massProps({ index: 7, bodyId: 'tor' })).volume, 2 * Math.PI ** 2 * 0.75 * 0.0625, 1e-6);
  assert.deepEqual(d.points.find((x) => x.id === 'pt').p, [1, 2, 3]);
  near(d.planes.find((x) => x.id === 'pl').frame.o[0], 2.5, 1e-9);
});

test('the parameters drive the copies: a new quantity and spacing rebuild', async () => {
  const doc = design();
  doc.setParamExpr('d6', '3');
  doc.setParamExpr('d7', '3 in');
  doc.feature('pat').skip = [];
  await build(doc);
  near((await handlers.massProps({ index: 3, bodyId: 'plate' })).volume, 24 + 3 * Math.PI * 0.0625, 1e-6);
});

test('one undo step takes the pattern back; a design saved and opened again builds the same', async () => {
  const doc = design();
  const h = new History(doc);
  const before = doc.data.features.length;
  h.push('Rectangular Pattern');
  doc.addFeature({ id: 'p2', type: 'pattern', name: 'RectangularPattern2', kind: 'rect', objects: 'faces', faces: [], dir1: { kind: 'origin', name: 'Y' }, n1Param: 2, s1Param: 1 });
  assert.equal(doc.data.features.length, before + 1);
  assert.equal(h.undo(), 'Rectangular Pattern');
  assert.equal(doc.data.features.length, before);
  const st1 = await build(doc);
  const v1 = (await handlers.massProps({ index: 3, bodyId: 'plate' })).volume;
  const again = Doc.parse(doc.serialize());
  const st2 = await build(again);
  assert.deepEqual(st2.map((s) => s.status), st1.map((s) => s.status));
  near((await handlers.massProps({ index: 3, bodyId: 'plate' })).volume, v1, 1e-12);
  assert.deepEqual(again.feature('pat').skip, ['3.0']);
  assert.equal(again.feature('pp').kind, 'path');
});

test('a body pattern and a mirror saved before 0.113.0 resolve as they did (no object type, no copies left out)', () => {
  const doc = design();
  const old = { id: 'o', type: 'pattern', name: 'RectangularPattern9', kind: 'rect', bodies: ['plate'], dir1: { kind: 'origin', name: 'X' }, n1Param: 3, s1Param: 2, extent1: false, dir2: null, join: false };
  const p = resolveFeature(ctxOf(doc), old);
  assert.equal(p.objects, 'bodies');
  assert.deepEqual(p.bodies, ['plate']);
  assert.deepEqual(p.skip, []);
  assert.equal(p.n1, 3);
  const m = resolveFeature(ctxOf(doc), { id: 'm', type: 'mirror', bodies: ['plate'], plane: { kind: 'origin', name: 'YZ' }, join: true });
  assert.equal(m.objects, 'bodies');
  assert.equal(m.join, true);
  // the old plane and axis ways still resolve
  assert.equal(resolveFeature(ctxOf(doc), { id: 'c', type: 'cplane', mode: 'offset', base: { kind: 'origin', name: 'XY' }, dParam: 2 }).d, 2);
  assert.equal(resolveFeature(ctxOf(doc), { id: 'a', type: 'caxis', mode: '2pt', points: [[0, 0, 0], [1, 0, 0]] }).points.length, 2);
});
