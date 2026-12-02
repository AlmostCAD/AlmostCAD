// Sheet metal kernel tests: flanges, hems, contour flange, bend, rip + convert, and exact flat patterns.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY, XZ = ORIGIN_FRAMES.XZ;
const T = 0.0598, RB = 0.0598, K = 0.44;
const RULE = { name: 'Galvanized 16 ga', T, K, R: RB, reliefShape: 'round', reliefW: T, reliefD: T * 0.5, cornerShape: 'none', cornerSize: 0.25, miterGap: T, hemGap: 0.01 };
const BA90 = (Math.PI / 2) * (RB + K * T);
const BD90 = 2 * (RB + T) - BA90;
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const eq = (a, b, t = 1e-6) => Math.abs(a - b) < t;

const rect = (w, h, x0 = 0, y0 = 0) => ({ outer: [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] }], holes: [] });
const circle = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];

async function model(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  for (const s of st) assert.notEqual(s.status, 'error', s.message);
  return st;
}
const edgeRef = (index, body, pred) => {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const k = edges.findIndex(pred);
  assert.ok(k >= 0, 'edge not found');
  return { kind: 'edge', body, sig: edges[k] };
};
const topEdge = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);
const base = (w = 6, h = 4, rule = RULE, extra = {}) => ({ id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: rect(w, h) }], rule, side: 'one', op: 'new', ...extra });
const flat = (index, body = 'p', stationary = null) => handlers.flatPattern({ index, bodyId: body, mesh: false, stationary }).result;

test('base flange: sheet body of rule thickness', async () => {
  await model([base()]);
  const sg = handlers.topoSigs({ index: 0, bodyId: 'p' });
  assert.equal(sg.kind, 'sheet');
  near(sg.meta.sheet.T, T);
  near(handlers.massProps({ index: 0, bodyId: 'p' }).volume, 24 * T, 1e-9);
  const fp = flat(0);
  near(fp.size.w, 6); near(fp.size.h, 4);
  assert.equal(fp.bends.length, 0);
});

test('edge flange 90 deg: folded envelope and exact flat (OML legs - BD)', async () => {
  await model([base()]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  for (const [pos, minX, maxX] of [['inside', 0, 6], ['outside', 0, 6 + T], ['edge', 0, 6 + RB + T]]) {
    await model([base(), { id: 'f', type: 'smFlange', edges: [e], rule: RULE, height: 1, angle: 90, datum: 'outer', position: pos, extent: { type: 'full' } }]);
    const bb = handlers.massProps({ index: 1, bodyId: 'p' }).bbox;
    near(bb.min[0], minX, 1e-6); near(bb.max[0], maxX, 1e-6); near(bb.max[2], 1, 1e-6);
    const fp = flat(1);
    assert.deepEqual(fp.warnings, []);
    assert.equal(fp.bends.length, 1);
    near(fp.bends[0].angle, 90, 1e-6);
    near(fp.bends[0].radius, RB, 1e-9);
    // flat = OML leg lengths - BD; the OML leg along x is (maxX - minX)
    near(fp.size.w, (maxX - minX) + 1 - BD90, 1e-6);
    near(fp.size.h, 4, 1e-9);
  }
});

test('top and bottom edges of one side give one flange, with a warning', async () => {
  await model([base()]);
  const top = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const bottom = edgeRef(0, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 0) && eq(e.e[2], 0) && eq(e.s[0], 6) && eq(e.e[0], 6));
  const fl = (edges) => ({ id: 'f', type: 'smFlange', edges, rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } });
  await model([base(), fl([top])]);
  const one = handlers.massProps({ index: 1, bodyId: 'p' });
  const st = await model([base(), fl([top, bottom])]);
  const both = handlers.massProps({ index: 1, bodyId: 'p' });
  near(both.volume, one.volume, 1e-9);
  near(both.bbox.min[2], one.bbox.min[2], 1e-9); near(both.bbox.max[2], one.bbox.max[2], 1e-9);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /Both edges of one side/);
});

test('four flanges close a tray with mitered corners and unfold to a cross', async () => {
  await model([base()]);
  const eds = [
    edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6))),
    edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 0) && eq(x.e[0], 0))),
    edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 0) && eq(x.e[1], 0))),
    edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 4) && eq(x.e[1], 4))),
  ];
  await model([base(), { id: 'f', type: 'smFlange', edges: eds, rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } }]);
  const bb = handlers.massProps({ index: 1, bodyId: 'p' }).bbox;
  near(bb.min[0], 0); near(bb.min[1], 0); near(bb.max[0], 6); near(bb.max[1], 4); near(bb.max[2], 1);
  const fp = flat(1);
  assert.deepEqual(fp.warnings, []);
  assert.equal(fp.bends.length, 4);
  near(fp.size.w, 8 - 2 * BD90, 1e-6);
  near(fp.size.h, 6 - 2 * BD90, 1e-6);
});

test('partial flange gets bend reliefs; hem keeps the envelope', async () => {
  await model([base()]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  await model([base(), { id: 'f', type: 'smFlange', edges: [e], rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'offsets', o1: 1, o2: 1 } }]);
  let fp = flat(1);
  assert.deepEqual(fp.warnings, []);
  near(fp.size.w, 7 - BD90, 1e-6);
  assert.ok(fp.outer.length > 8, 'relief notches in the outline');
  await model([base(), { id: 'h', type: 'smHem', edges: [e], rule: RULE, hemType: 'flat', length: 0.5, position: 'tangent' }]);
  const bb = handlers.massProps({ index: 1, bodyId: 'p' }).bbox;
  near(bb.max[0], 6); near(bb.max[2], 2 * T + 0.01, 1e-9);
  fp = flat(1);
  const Rh = 0.005;
  near(fp.size.w, (6 - (Rh + T)) + Math.PI * (Rh + K * T) + (0.5 - (Rh + T)), 1e-6);
  near(fp.bends[0].angle, 180, 1e-6);
});

test('contour flange: chain is the outer face (left) or inner face (right)', async () => {
  const chain = [{ type: 'line', a: [0, 1], b: [0, 0] }, { type: 'line', a: [0, 0], b: [3, 0] }, { type: 'line', a: [3, 0], b: [3, 1] }];
  await model([{ id: 'c', type: 'smContour', chain, frame: XZ, rule: RULE, side: 'left', distance: 4, mode: 'one', op: 'new' }]);
  let bb = handlers.massProps({ index: 0, bodyId: 'c' }).bbox;
  near(bb.min[0], 0); near(bb.max[0], 3); near(bb.max[2], 1);
  let fp = flat(0, 'c');
  near(Math.max(fp.size.w, fp.size.h), 5 - 2 * BD90, 1e-6);
  await model([{ id: 'c', type: 'smContour', chain, frame: XZ, rule: RULE, side: 'right', distance: 4, mode: 'one', op: 'new' }]);
  bb = handlers.massProps({ index: 0, bodyId: 'c' }).bbox;
  near(bb.min[0], -T); near(bb.max[0], 3 + T);
  fp = flat(0, 'c');
  const ibd = 2 * RB - BA90; // inner-mold-line bend deduction
  near(Math.max(fp.size.w, fp.size.h), 5 - 2 * ibd, 1e-6);
});

test('bend on a sketch line keeps the flat length', async () => {
  await model([base()]);
  const sg = handlers.topoSigs({ index: 0, bodyId: 'p' });
  const top = sg.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99);
  for (const pos of ['center', 'start', 'end']) {
    await model([base(), { id: 'b', type: 'smBend', face: { kind: 'face', body: 'p', sig: top }, line: [[3, -1, T], [3, 5, T]], angle: 90, position: pos, rule: RULE }]);
    const fp = flat(1);
    assert.deepEqual(fp.warnings, []);
    near(Math.max(fp.size.w, fp.size.h), 6, 1e-6);
    near(fp.bends[0].angle, 90, 1e-6);
  }
});

test('shell + rip + convert unfolds a tray', async () => {
  const ext = { id: 'b', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 2, op: 'new' };
  await model([ext]);
  let sg = handlers.topoSigs({ index: 0, bodyId: 'b' });
  const shell = { id: 's', type: 'shell', faces: [{ kind: 'face', body: 'b', sig: sg.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99) }], t: T, direction: 'inside' };
  await model([ext, shell]);
  sg = handlers.topoSigs({ index: 1, bodyId: 'b' });
  const corners = sg.edges.filter((e) => e.t === 'LINE' && eq(e.s[0], e.e[0]) && eq(e.s[1], e.e[1]) && (eq(e.s[0], 0) || eq(e.s[0], 6)) && (eq(e.s[1], 0) || eq(e.s[1], 4)));
  assert.equal(corners.length, 4);
  const floor = sg.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], T));
  await model([ext, shell,
    { id: 'r', type: 'smRip', edges: corners.map((sig) => ({ kind: 'edge', body: 'b', sig })), gap: 0.0625, rule: RULE },
    { id: 'c', type: 'smConvert', face: { kind: 'face', body: 'b', sig: floor }, rule: RULE }]);
  const s3 = handlers.topoSigs({ index: 3, bodyId: 'b' });
  assert.equal(s3.kind, 'sheet');
  const stat = s3.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], T, 1e-4));
  const fp = flat(3, 'b', { kind: 'face', sig: stat });
  assert.deepEqual(fp.warnings, []);
  assert.equal(fp.bends.length, 4);
  for (const b of fp.bends) assert.equal(b.up, true);
  near(fp.size.w, 10 - 2 * BD90, 1e-6);
  near(fp.size.h, 8 - 2 * BD90, 1e-6);
});

test('holes and cuts across a bend appear in the flat', async () => {
  const plate = { outer: rect(6, 4).outer, holes: [circle(0.5, [2, 2])] };
  await model([base(6, 4, RULE, { profiles: [{ frame: XY, region: plate }] })]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const fl = { id: 'f', type: 'smFlange', edges: [e], rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } };
  // a window cut through the bend zone (in the folded state): z in [-0.5, 0.15] around the corner
  const slot = { id: 'x', type: 'extrude', profiles: [{ frame: { o: [0, 0, -0.5], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, region: rect(0.3, 0.5, 5.8, 1.75) }], mode: 'one', ext1: 'distance', d1: 0.65, op: 'cut' };
  await model([base(6, 4, RULE, { profiles: [{ frame: XY, region: plate }] }), fl, slot]);
  const fp = flat(2);
  assert.deepEqual(fp.warnings, []);
  assert.equal(fp.holes.length, 2, 'round hole + the slot mapped across the bend');
  const circ = fp.holes.find((h) => h.length === 1 || h.some((s) => s.type === 'arc'));
  assert.ok(circ, 'the round hole stays a true circle/arc');
});

test('unfold, cut across the bend while flat, refold: exact flat kept', async () => {
  await model([base()]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const fl = { id: 'f', type: 'smFlange', edges: [e], rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } };
  await model([base(), fl]);
  const sg = handlers.topoSigs({ index: 1, bodyId: 'p' });
  const top = sg.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], T, 1e-6));
  const unfold = { id: 'u', type: 'smUnfold', face: { kind: 'face', body: 'p', sig: top } };
  await model([base(), fl, unfold]);
  const bbU = handlers.massProps({ index: 2, bodyId: 'p' }).bbox;
  near(bbU.max[2] - bbU.min[2], T, 1e-9);             // flat
  near(bbU.max[0] - bbU.min[0], 7 - BD90, 1e-6);      // the flange laid out along +x
  // a slot straight through the flat, centered on the bend zone
  const xb = 6 - (RB + T) + BA90 / 2;                 // bend centerline in flat (x)
  const slot = { id: 's', type: 'extrude', profiles: [{ frame: { o: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, region: rect(0.6, 0.25, xb - 0.3, 1.875) }], mode: 'one', ext1: 'distance', d1: 2, op: 'cut' };
  const refold = { id: 'r', type: 'smRefold' };
  await model([base(), fl, unfold, slot, refold]);
  const bbR = handlers.massProps({ index: 4, bodyId: 'p' }).bbox;
  near(bbR.max[0], 6, 1e-6); near(bbR.max[2], 1, 1e-6);  // folded again
  const fp = flat(4);
  assert.equal(fp.holes.length, 1, 'the slot');
  near(fp.size.w, 7 - BD90, 1e-6);
  assert.equal(fp.bends.length, 1);
  // the slot in the flat is the exact rectangle cut while flat
  const pts = fp.holes[0].flatMap((s) => (s.type === 'line' ? [s.a, s.b] : s.pts || []));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  near(Math.max(...xs) - Math.min(...xs), 0.6, 1e-6);
  near(Math.max(...ys) - Math.min(...ys), 0.25, 1e-6);
});

test('convert refuses an end or side face (it measured the part as thick as it is wide); a stout plate still converts', async () => {
  const plate = { id: 'b', type: 'extrude', profiles: [{ frame: XY, region: rect(4, 3) }], mode: 'one', ext1: 'distance', d1: T, op: 'new' };
  await model([plate]);
  const sg = handlers.topoSigs({ index: 0, bodyId: 'b' });
  const end = sg.faces.find((f) => f.t === 'PLANE' && f.n[0] > 0.99);
  handlers.truncate({ from: 1 });
  const bad = await handlers.evalFeature({ index: 1, feature: { id: 'c', type: 'smConvert', face: { kind: 'face', body: 'b', sig: end }, rule: RULE } });
  assert.equal(bad.status, 'error');
  assert.match(bad.message, /measures 4 in through the body.*pick one of the sheet's two broad faces/); // the face at x = 4: through the body along X
  // a 1 in plate 3 x 3 measured through its top: 1 in is a third of the root of its area, still a sheet
  const T1 = { ...RULE, T: 1, R: 1 };
  const block = { id: 'k', type: 'extrude', profiles: [{ frame: XY, region: rect(3, 3, 10, 0) }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' };
  await model([block]);
  const kb = handlers.topoSigs({ index: 0, bodyId: 'k' });
  const top = kb.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99);
  handlers.truncate({ from: 1 });
  const ok = await handlers.evalFeature({ index: 1, feature: { id: 'c2', type: 'smConvert', face: { kind: 'face', body: 'k', sig: top }, rule: T1 } });
  assert.notEqual(ok.status, 'error', ok.message);
});
