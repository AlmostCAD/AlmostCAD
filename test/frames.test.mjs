// Structural frame kernel tests: members along lines, miters, trim to frame, trim to face, notch, lengthen.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { handlers } from '../src/kernel/engine.js';
import { createLibrary, sectionProfile, sectionLabel, weightPerFoot } from '../src/frames/sections.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const LIB = createLibrary(JSON.parse(fs.readFileSync('src/frames/aisc-shapes.json', 'utf8')));
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

function section(name) {
  const rec = LIB.get(name);
  assert.ok(rec, `no section ${name}`);
  const p = sectionProfile(rec);
  return { outer: p.outer, holes: p.holes, label: sectionLabel(rec), name: rec.name, family: rec.family, wpf: weightPerFoot(rec), depth: rec.depth, width: rec.width, anchors: p.anchors };
}
async function model(features) {
  handlers.truncate({ from: 0 });
  for (let i = 0; i < features.length; i++) {
    const r = await handlers.evalFeature({ index: i, feature: features[i] });
    assert.notEqual(r.status, 'error', `${features[i].type}: ${r.message}`);
  }
  return handlers.cutList({ index: features.length - 1 }).rows;
}
const UP = [0, 0, 1];
const rectSegs = (w, h) => [
  { a: [0, 0, 0], b: [w, 0, 0], up: UP }, { a: [w, 0, 0], b: [w, h, 0], up: UP },
  { a: [w, h, 0], b: [0, h, 0], up: UP }, { a: [0, h, 0], b: [0, 0, 0], up: UP },
];

test('insert frame: one body per line, centered section, length = line', async () => {
  const sec = section('HSS3X3X3/16');
  const rows = await model([{ id: 'fr', type: 'frame', segments: rectSegs(48, 36), section: sec, place: { anchor: [0, 0] } }]);
  assert.equal(rows.length, 4);
  const lens = rows.map((r) => r.length).sort((a, b) => a - b);
  near(lens[0], 36); near(lens[3], 48);
  for (const r of rows) { assert.equal(r.angle0, 0); assert.equal(r.angle1, 0); near(r.weight, r.wpf * r.length / 12, 1e-9); }
  const vol = handlers.massProps({ index: 0, bodyId: 'fr_m1' }).volume;
  near(vol, 48 * sectionProfile(LIB.get('HSS3X3X3/16')).area, 1e-4);
});

test('miter all four corners: long point lengths add the section, 45 degree ends', async () => {
  const sec = section('HSS3X3X3/16');
  const fr = { id: 'fr', type: 'frame', segments: rectSegs(48, 36), section: sec, place: { anchor: [0, 0] } };
  const m = (id, a, b) => ({ id, type: 'frameMiter', members: [a, b], gap: 0 });
  const rows = await model([fr, m('m1', 'fr_m1', 'fr_m2'), m('m2', 'fr_m2', 'fr_m3'), m('m3', 'fr_m3', 'fr_m4'), m('m4', 'fr_m4', 'fr_m1')]);
  const byId = Object.fromEntries(rows.map((r) => [r.bodyId, r]));
  near(byId.fr_m1.length, 48 + 3, 1e-6); // centerline 48 + half width at each end
  near(byId.fr_m2.length, 36 + 3, 1e-6);
  for (const r of rows) { near(r.angle0, 45, 0.01); near(r.angle1, 45, 0.01); }
});

test('trim to frame: cross member butts between two rails', async () => {
  const sec = section('HSS2X2X1/8');
  const rails = { id: 'r', type: 'frame', segments: [{ a: [0, 0, 0], b: [0, 30, 0], up: UP }, { a: [40, 0, 0], b: [40, 30, 0], up: UP }], section: sec, place: { anchor: [0, 0] } };
  const cross = { id: 'c', type: 'frame', segments: [{ a: [0, 15, 0], b: [40, 15, 0], up: UP }], section: sec, place: { anchor: [0, 0] } };
  const t1 = { id: 't1', type: 'frameTrimTo', members: ['c_m1'], target: 'r_m1', gap: 0 };
  const t2 = { id: 't2', type: 'frameTrimTo', members: ['c_m1'], target: 'r_m2', gap: 0 };
  const rows = await model([rails, cross, t1, t2]);
  const c = rows.find((r) => r.bodyId === 'c_m1');
  near(c.length, 40 - 2, 1e-6); // between the inner faces of the 2" rails
  assert.equal(c.angle0, 0); assert.equal(c.angle1, 0);
});

test('trim/extend to a plane and lengthen/shorten', async () => {
  const sec = section('L3X3X1/4');
  const leg = { id: 'l', type: 'frame', segments: [{ a: [0, 0, 0], b: [0, 0, 30], up: [0, 1, 0] }], section: sec, place: { anchor: [0, 0] } };
  const trim = { id: 't', type: 'frameTrimFace', members: ['l_m1'], plane: { kind: 'frame', frame: { o: [0, 0, 36], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] } }, offset: 0 };
  let rows = await model([leg, trim]);
  near(rows[0].length, 36, 1e-6);
  const len = { id: 'g', type: 'frameLength', members: ['l_m1'], end: 'start', distance: -2 };
  rows = await model([leg, trim, len]);
  near(rows[0].length, 34, 1e-6);
  const len2 = { id: 'g2', type: 'frameLength', members: ['l_m1'], end: 'both', distance: 1.5 };
  rows = await model([leg, trim, len, len2]);
  near(rows[0].length, 37, 1e-6);
});

test('notch: a beam coped by a column (bounding box with clearance)', async () => {
  const col = { id: 'col', type: 'frame', segments: [{ a: [0, 0, 0], b: [0, 0, 48], up: [0, 1, 0] }], section: section('W8X31'), place: { anchor: [0, 0] } };
  const beam = { id: 'bm', type: 'frame', segments: [{ a: [0, 0, 40], b: [60, 0, 40], up: UP }], section: section('W8X18'), place: { anchor: [0, 0] } };
  const before = await model([col, beam]);
  const v0 = handlers.massProps({ index: 1, bodyId: 'bm_m1' }).volume;
  const notch = { id: 'n', type: 'frameNotch', members: ['bm_m1'], tool: 'col_m1', shape: 'box', clearance: 0.125 };
  await model([col, beam, notch]);
  const v1 = handlers.massProps({ index: 2, bodyId: 'bm_m1' }).volume;
  assert.ok(v1 < v0 - 1, 'material removed by the notch');
  void before;
});

test('base plate with 4 holes and a gusset in the corner', async () => {
  const sec = section('HSS4X4X1/4');
  const col = { id: 'c', type: 'frame', segments: [{ a: [0, 0, 0], b: [0, 0, 36], up: [0, 1, 0] }], section: sec, place: { anchor: [0, 0] } };
  const bp = { id: 'bp', type: 'framePlate', member: 'c_m1', end: 0, t: 0.5, w: 8, l: 8, holes: { count: 4, dia: 0.8125, edge: 1.25 } };
  const beam = { id: 'b', type: 'frame', segments: [{ a: [0, 0, 36], b: [30, 0, 36], up: [0, 1, 0] }], section: sec, place: { anchor: [0, 0] } };
  const gus = { id: 'g', type: 'frameGusset', members: ['c_m1', 'b_m1'], d1: 6, d2: 6, t: 0.375, clip: 0.75 };
  const rows = await model([col, bp, beam, gus]);
  const plate = rows.find((r) => r.bodyId === 'bp_p');
  assert.ok(plate, 'plate row');
  assert.equal(plate.label, 'PL 1/2 x 8 x 8');
  near(plate.weight, (64 - 4 * Math.PI * 0.8125 ** 2 / 4) * 0.5 * 0.2836, 1e-3);
  const bb = handlers.massProps({ index: 3, bodyId: 'bp_p' }).bbox;
  near(bb.max[2], 0); near(bb.min[2], -0.5);
  const g = rows.find((r) => r.bodyId === 'g_g');
  assert.ok(g && /gusset/.test(g.label));
  const gb = handlers.massProps({ index: 3, bodyId: 'g_g' }).bbox;
  // the gusset sits in the inside corner: x from the column face (2) out, z below the beam's bottom (34)
  near(gb.min[0], 2, 1e-6); near(gb.max[2], 34, 1e-6);
});

test('insert frame corner treatments: miter, butt (long through), butt (short through), T joints', async () => {
  const sec = section('HSS3X3X3/16');
  const fr = (corners) => ({ id: 'fr', type: 'frame', segments: rectSegs(48, 36), section: sec, place: { anchor: [0, 0] }, corners });
  let rows = await model([fr('miter')]);
  let by = Object.fromEntries(rows.map((r) => [r.bodyId, r]));
  near(by.fr_m1.length, 51, 1e-6); near(by.fr_m2.length, 39, 1e-6); near(by.fr_m3.length, 51, 1e-6); near(by.fr_m4.length, 39, 1e-6);
  for (const r of rows) { near(r.angle0, 45, 0.01); near(r.angle1, 45, 0.01); }
  rows = await model([fr('butt-long')]);
  by = Object.fromEntries(rows.map((r) => [r.bodyId, r]));
  near(by.fr_m1.length, 51, 1e-6); near(by.fr_m3.length, 51, 1e-6); near(by.fr_m2.length, 33, 1e-6); near(by.fr_m4.length, 33, 1e-6);
  for (const r of rows) { assert.equal(r.angle0, 0); assert.equal(r.angle1, 0); }
  rows = await model([fr('butt-short')]);
  by = Object.fromEntries(rows.map((r) => [r.bodyId, r]));
  near(by.fr_m2.length, 39, 1e-6); near(by.fr_m4.length, 39, 1e-6); near(by.fr_m1.length, 45, 1e-6); near(by.fr_m3.length, 45, 1e-6);
  // T joints: a cross member landing on the middle of two rails is butted between them
  const s2 = section('HSS2X2X1/8');
  const tee = { id: 't', type: 'frame', corners: 'butt-long', section: s2, place: { anchor: [0, 0] }, segments: [
    { a: [0, 0, 0], b: [0, 30, 0], up: UP }, { a: [40, 0, 0], b: [40, 30, 0], up: UP }, { a: [0, 15, 0], b: [40, 15, 0], up: UP }] };
  rows = await model([tee]);
  by = Object.fromEntries(rows.map((r) => [r.bodyId, r]));
  near(by.t_m3.length, 38, 1e-6); near(by.t_m1.length, 30, 1e-6);
});

test('lengthen / shorten keeps a mitered end', async () => {
  const sec = section('HSS3X3X3/16');
  const fr = { id: 'fr', type: 'frame', segments: rectSegs(48, 36), section: sec, place: { anchor: [0, 0] }, corners: 'miter' };
  const v0 = (await model([fr]), handlers.massProps({ index: 0, bodyId: 'fr_m1' }).volume);
  let rows = await model([fr, { id: 'g', type: 'frameLength', members: ['fr_m1'], end: 'end', distance: 2 }]);
  let r = rows.find((x) => x.bodyId === 'fr_m1');
  near(r.length, 53, 1e-6); near(r.angle0, 45, 0.01); near(r.angle1, 45, 0.01);
  near(handlers.massProps({ index: 1, bodyId: 'fr_m1' }).volume, v0 + 2 * sectionProfile(LIB.get('HSS3X3X3/16')).area, 1e-4);
  rows = await model([fr, { id: 'g', type: 'frameLength', members: ['fr_m1'], end: 'both', distance: -1.5 }]);
  r = rows.find((x) => x.bodyId === 'fr_m1');
  near(r.length, 48, 1e-6); near(r.angle0, 45, 0.01); near(r.angle1, 45, 0.01);
});

test('frame paths: connected lines are oriented head to tail, closed loops counter-clockwise', async () => {
  const { orientChains } = await import('../src/frames/resolve.js');
  const segs = [{ a: [0, 0, 0], b: [0, 36, 0], up: UP }, { a: [48, 36, 0], b: [0, 36, 0], up: UP }, { a: [48, 0, 0], b: [48, 36, 0], up: UP }, { a: [48, 0, 0], b: [0, 0, 0], up: UP }];
  orientChains(segs);
  for (const s of segs) {
    const next = segs.find((t) => t !== s && t.a[0] === s.b[0] && t.a[1] === s.b[1]);
    assert.ok(next, 'every line continues head to tail');
  }
  let area = 0;
  for (const s of segs) area += s.a[0] * s.b[1] - s.b[0] * s.a[1];
  assert.ok(area > 0, 'counter-clockwise about +Z');
  // an open L keeps the first line's direction
  const l = [{ a: [0, 0, 0], b: [10, 0, 0], up: UP }, { a: [10, 10, 0], b: [10, 0, 0], up: UP }];
  orientChains(l);
  assert.deepEqual(l[1].a, [10, 0, 0]);
});

test('placement: on a CCW loop the "left" anchor keeps the section inside, "top" hangs it below the sketch', async () => {
  const sec = section('HSS3X3X3/16');
  const fr = (anchor) => ({ id: 'fr', type: 'frame', segments: rectSegs(48, 36), section: sec, place: { anchor: sec.anchors[anchor] } });
  await model([fr('left')]);
  let bb = handlers.massProps({ index: 0, bodyId: 'fr_m1' }).bbox; // bottom line y = 0, running +x
  near(bb.min[1], 0, 1e-6); near(bb.max[1], 3, 1e-6);
  bb = handlers.massProps({ index: 0, bodyId: 'fr_m2' }).bbox; // right line x = 48, running +y
  near(bb.min[0], 45, 1e-6); near(bb.max[0], 48, 1e-6);
  await model([fr('top')]);
  bb = handlers.massProps({ index: 0, bodyId: 'fr_m1' }).bbox;
  near(bb.max[2], 0, 1e-6); near(bb.min[2], -3, 1e-6);
  // inside-aligned mitered frame: the outside (long point) is the sketch rectangle
  const rows = await model([{ ...fr('left'), corners: 'miter' }]);
  const by = Object.fromEntries(rows.map((r) => [r.bodyId, r]));
  near(by.fr_m1.length, 48, 1e-6); near(by.fr_m2.length, 36, 1e-6);
  for (const r of rows) { near(r.angle0, 45, 0.01); near(r.angle1, 45, 0.01); }
});

test('members along the straight edges of a skeleton body; crowded corners stay square with a warning', async () => {
  const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
  handlers.truncate({ from: 0 });
  let r = await handlers.evalFeature({ index: 0, feature: { id: 'bx', type: 'primitive', shape: 'box', frame: XY, w: 24, l: 18, h: 30, p0: [0, 0], op: 'new' } });
  assert.equal(r.status, 'ok');
  const segments = Array.from({ length: 12 }, (_, i) => ({ edge: { kind: 'edge', body: 'bx', index: i } }));
  r = await handlers.evalFeature({ index: 1, feature: { id: 'sk', type: 'frame', segments, section: section('L2X2X1/4'), place: { anchor: [0, 0] }, corners: 'miter' } });
  assert.equal(r.status, 'warn', r.message);
  assert.match(r.message, /8 corners where three or more members meet were left square/);
  const rows = handlers.cutList({ index: 1 }).rows.filter((x) => x.kind === 'member');
  assert.equal(rows.length, 12);
  const lens = rows.map((x) => Math.round(x.length * 1e6) / 1e6).sort((a, b) => a - b);
  assert.deepEqual(lens, [18, 18, 18, 18, 24, 24, 24, 24, 30, 30, 30, 30]);
});
