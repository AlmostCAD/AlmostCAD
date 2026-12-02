// (0.113.0 c118f) The design side of surface bodies: what each SURFACE step saved in a design resolves to (its
// parameters read, its sketch curves as world segments: lines, arcs, circles, every other curve a run of points), the
// steps built by the kernel from it, one undo step taking one back, and a design saved and opened again building the
// same - with its analyses (the Analysis folder's records) kept. Designs saved before 0.113.0 have no analyses: an empty
// list. Made-up parts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Doc, History } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/resolve113.js';
import { SURFACE_RESOLVERS, inputPayload } from '../src/surface/resolve.js';
import { analysesOf } from '../src/surface/analysis.js';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XZ = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] };

function design() {
  const doc = new Doc();
  const P = (name, expr, kind = 'length') => { doc.data.params[name] = { expr, kind }; return name; };
  doc.data.features = [
    // an arc (a half circle, radius 3) and a line up the middle (an axis), on XZ
    { id: 'sk', type: 'sketch', name: 'Profile', plane: { kind: 'origin', name: 'XZ' },
      sk: { ents: { o: { t: 'point', x: 0, y: 0 }, s: { t: 'point', x: 3, y: 0 }, e: { t: 'point', x: -3, y: 0 }, a: { t: 'arc', c: 'o', s: 's', e: 'e' },
        p: { t: 'point', x: 0, y: 4 }, l: { t: 'line', p1: 'o', p2: 'p' } }, cons: [], dims: [], proj: [] } },
    { id: 'ex', type: 'surfExtrude', name: 'Extrude1', curves: [{ sketch: 'sk', id: 'a' }], edges: [], profiles: [], mode: 'symmetric', d1Param: P('d1', '8 in'), op: 'new' },
    { id: 'fd', type: 'developSurface', name: 'FlatDevelopment1', body: 'ex', plane: null, dxParam: P('d2', '0 in'), dyParam: P('d3', '0 in') },
  ];
  doc.data.marker = doc.data.features.length;
  doc.data.analyses = [{ id: 'an1', type: 'zebra', name: 'Zebra1', visible: true, bodies: ['ex'], opts: { dir: 'horizontal', density: 20, lock: false } }];
  return doc;
}
const ctxOf = (doc) => ({ doc, sketches: new Map([['sk', { frame: XZ, regions: [] }]]), planes: new Map(), axes: new Map(), prefs: {} });

async function build(doc) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (const [i, f] of doc.data.features.entries()) {
    const payload = f.type === 'sketch' ? { id: f.id, type: 'sketch', frame: XZ } : resolveFeature(ctxOf(doc), f);
    out.push(await handlers.evalFeature({ index: i, feature: payload }));
  }
  return out;
}

test('a surface extrude resolves its arc to a world arc on the sketch, its distance from the parameter', () => {
  const doc = design();
  const p = resolveFeature(ctxOf(doc), doc.feature('ex'));
  assert.equal(p.type, 'surfExtrude');
  near(p.d1, 8, 1e-12);
  assert.equal(p.chains.length, 1);
  const seg = p.chains[0].segs[0];
  assert.equal(seg.type, 'arc');
  assert.deepEqual(seg.s.map((x) => +x.toFixed(9)), [3, 0, 0]);
  near(seg.m[2], 3, 1e-9, 'the arc goes up over the top (XZ: sketch y is world z) ');
  assert.deepEqual(p.chains[0].n, [0, -1, 0]);
});

test('every curve kind reaches the kernel: circles whole, a control point spline as a run of points', () => {
  const doc = design();
  const sk = doc.feature('sk').sk;
  sk.ents.c = { t: 'circle', c: 'o', r: 1 };
  sk.ents.q1 = { t: 'point', x: 0, y: 0 }; sk.ents.q2 = { t: 'point', x: 1, y: 1 }; sk.ents.q3 = { t: 'point', x: 2, y: 0 };
  sk.ents.sp = { t: 'cspline', pts: ['q1', 'q2', 'q3'], closed: false, degree: 3 };
  const p = inputPayload(ctxOf(doc), { curves: [{ sketch: 'sk', id: 'c' }, { sketch: 'sk', id: 'sp' }] });
  const [c, sp] = p.chains[0].segs;
  assert.equal(c.type, 'circle'); assert.equal(c.r, 1);
  assert.equal(sp.type, 'spline');
  assert.ok(sp.pts.length > 10 && !sp.closed);
});

test('the design builds: a surface, then its flat development beside it (exact: pi r long)', async () => {
  const doc = design();
  const st = await build(doc);
  st.forEach((s, i) => assert.equal(s.status, 'ok', `step ${i}: ${s.message}`));
  const ex = handlers.massProps({ index: 1, bodyId: 'ex' });
  assert.ok(ex.surface);
  near(ex.area, Math.PI * 3 * 8, 1e-6);
  const fd = handlers.massProps({ index: 2, bodyId: 'fd' });
  near(fd.bbox.max[0] - fd.bbox.min[0], Math.PI * 3, 1e-6);
  near(fd.bbox.max[1] - fd.bbox.min[1], 8, 1e-6);
});

test('one undo step takes a surface step back; saved and opened again it builds the same, analyses kept', async () => {
  const doc = design();
  const h = new History(doc);
  const before = doc.data.features.length;
  h.push('Patch');
  doc.addFeature({ id: 'pa', type: 'patch', name: 'Patch1', curves: [{ sketch: 'sk', id: 'a' }, { sketch: 'sk', id: 'l' }], edges: [], profiles: [], continuity: 'connected', op: 'new' });
  assert.equal(doc.data.features.length, before + 1);
  assert.equal(h.undo(), 'Patch');
  assert.equal(doc.data.features.length, before);
  const st1 = await build(doc);
  const a1 = handlers.massProps({ index: 2, bodyId: 'fd' }).area;
  const again = Doc.parse(doc.serialize());
  const st2 = await build(again);
  assert.deepEqual(st2.map((s) => s.status), st1.map((s) => s.status));
  near(handlers.massProps({ index: 2, bodyId: 'fd' }).area, a1, 1e-12);
  assert.equal(analysesOf(again).length, 1);
  assert.equal(analysesOf(again)[0].name, 'Zebra1');
  assert.deepEqual(analysesOf(again)[0].bodies, ['ex']);
});

test('a design saved before 0.113.0 has no analyses; every surface step type has a resolver', () => {
  const doc = new Doc();
  assert.deepEqual(analysesOf(doc), []);
  for (const t of ['surfExtrude', 'surfRevolve', 'surfSweep', 'surfLoft', 'patch', 'ruled', 'offsetSurf', 'boundaryFill', 'trim', 'untrim', 'extend', 'stitch', 'unstitch', 'reverseNormal', 'deleteFace', 'developSurface']) {
    assert.equal(typeof SURFACE_RESOLVERS[t], 'function', t);
  }
  // a revolve's sketch-line axis becomes a world line
  const d = design();
  d.data.features.push({ id: 'rv', type: 'surfRevolve', name: 'Revolve1', curves: [{ sketch: 'sk', id: 'a' }], axis: { kind: 'sketchLine', sketch: 'sk', id: 'l' }, mode: 'angle', angle1Param: 90, op: 'new' });
  const p = resolveFeature(ctxOf(d), d.feature('rv'));
  assert.equal(p.axis.kind, 'line');
  assert.equal(p.angle1, 90);
  // a trim tool of sketch curves carries each sketch's normal
  const t = resolveFeature(ctxOf(d), { id: 't', type: 'trim', bodies: [], tool: { kind: 'curves', curves: [{ sketch: 'sk', id: 'l' }] }, remove: [] });
  assert.deepEqual(t.tool.chains[0].n, [0, -1, 0]);
});

test('a flat development\'s DXF: the outline on CUT, the lines where faces met on BEND (as Export DXF… writes them)', async () => {
  const { writeDXF } = await import('../src/io/dxf.js');
  const L = (a, b) => ({ type: 'line', a, b });
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'du', type: 'surfExtrude', chains: [{ segs: [L([0, 0, 0], [2, 0, 0]), L([2, 0, 0], [2, 1, 0]), L([2, 1, 0], [0, 1, 0]), L([0, 1, 0], [0, 0, 0])], n: [0, 0, 1] }], mode: 'one', d1: 3, op: 'new' } });
  await handlers.evalFeature({ index: 1, feature: { id: 'fd', type: 'developSurface', body: 'du' } });
  const r = handlers.surfaceAnalysis({ index: 1, what: 'flat', bodyId: 'fd' });
  const text = writeDXF({ units: 'in', layers: [{ name: 'CUT', color: 7 }, { name: 'BEND', color: 1, linetype: 'DASHED' }], entities: [
    ...r.outline.map((pts) => ({ type: 'POLYLINE', layer: 'CUT', pts, closed: false })), ...r.bends.map((pts) => ({ type: 'POLYLINE', layer: 'BEND', pts, closed: false }))] });
  assert.match(text, /CUT/);
  assert.match(text, /BEND/);
  // the stretchout's corners: 0..6 along x, 0..3 along y
  const xs = r.outline.flat().map((p) => p[0]), ys = r.outline.flat().map((p) => p[1]);
  near(Math.max(...xs) - Math.min(...xs), 6, 1e-6);
  near(Math.max(...ys) - Math.min(...ys), 3, 1e-6);
});

// 0.116.0 m116: surface_analysis edit keeps the options it is not given; a number out of range is refused with the range
import { analysisOpts as analysisOpts116 } from '../src/surface/automation.js';
test('surface_analysis options: an edit keeps what it is not given; out of range refused with the range (not clamped)', () => {
  assert.deepEqual(analysisOpts116('zebra', { direction: 'vertical' }, { dir: 'horizontal', density: 40, lock: false }), { dir: 'vertical', density: 40, lock: false });
  assert.deepEqual(analysisOpts116('zebra', {}), { dir: 'horizontal', density: 20, lock: false });
  assert.throws(() => analysisOpts116('draft', { angle: 95 }), /options\.angle: 0 to 89 \(got 95\)/);
  assert.throws(() => analysisOpts116('iso', { u: 500 }), /options\.u: 0 to 50 \(got 500\)/);
  assert.throws(() => analysisOpts116('curvature', { kind: 'sideways' }), /options\.kind: one of max, gaussian, mean/);
  assert.deepEqual(analysisOpts116('draft', { angle: 5 }, { angle: 3, pull: { d: [1, 0, 0] } }).pull, { d: [1, 0, 0] });
  assert.deepEqual(analysisOpts116('iso', { v: 12 }, { nu: 20, nv: 8, dir: 'u' }), { nu: 20, nv: 12, dir: 'u' });
});
