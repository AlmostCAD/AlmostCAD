// T-slot aluminum (80/20 style) and strut channel (Unistrut style) in the frame library: profiles that match the
// published areas, catalog weights, shop labels, punched strut backs (P1000T...) with their weights, and members built
// by the kernel — a T-slot frame with mitered corners, a punched strut with the right number of slots, cut list rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { handlers } from '../src/kernel/engine.js';
import { createLibrary, sectionProfile, sectionLabel, weightPerFoot, loopArea, loopBBox } from '../src/frames/sections.js';
import { groupCutList, familyIcon } from '../src/frames/cutlist.js';

const AISC = JSON.parse(fs.readFileSync('src/frames/aisc-shapes.json', 'utf8'));
const EXTRA = JSON.parse(fs.readFileSync('src/frames/profiles-tslot-strut.json', 'utf8'));
const LIB = createLibrary(AISC, EXTRA);
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b} (tol ${tol})`);

test('families: T-slot and strut follow the steel families; the AISC-only library leaves them out', () => {
  const keys = LIB.families().map((f) => f.key);
  assert.deepEqual(keys.slice(-2), ['TSLOT', 'STRUT']);
  assert.equal(LIB.families().find((f) => f.key === 'TSLOT').count, 12);
  // 23 channels (12 single, 11 back-to-back); each single one also with its four punched backs
  assert.equal(LIB.families().find((f) => f.key === 'STRUT').count, 23 + 12 * 4);
  assert.ok(!createLibrary(AISC).families().some((f) => f.key === 'TSLOT' || f.key === 'STRUT'));
  assert.deepEqual(LIB.sizes('TSLOT').slice(0, 6), ['1010', '1020', '1030', '1515', '1530', '1545']);
  assert.deepEqual(LIB.sizes('STRUT').slice(0, 6), ['P1000', 'P1000T', 'P1000HS', 'P1000SL', 'P1000KO', 'P1001']);
  for (const n of ['1515', '1515-s', 'p1000t', 'P1001', 'B52KO']) assert.ok(LIB.get(n), n);
  assert.equal(familyIcon('TSLOT'), 'fr-tslot');
  assert.equal(familyIcon('STRUT'), 'fr-strut');
});

test('T-slot profiles: published sizes, single-module areas match, bores and slots in every face', () => {
  for (const r of LIB.records('TSLOT')) {
    const p = sectionProfile(r);
    const bb = loopBBox(p.outer);
    near(bb.max[0] - bb.min[0], r.w, 1e-9, `${r.name} width `);
    near(bb.max[1] - bb.min[1], r.h, 1e-9, `${r.name} height `);
    assert.ok(loopArea(p.outer) > 0, `${r.name} outer CCW`);
    for (const h of p.holes) assert.ok(loopArea(h) < 0, `${r.name} holes CW`);
    const modules = Math.round(Math.max(r.w, r.h) / r.module);
    assert.equal(p.holes.length, modules + (modules - 1), `${r.name}: a bore per module, a cavity between modules`);
    // single module: the back-fit slot shape reproduces the published area; multi-module runs a few % over
    const err = p.area / r.A - 1;
    if (modules === 1) assert.ok(Math.abs(err) < 0.015, `${r.name} area ${p.area} vs ${r.A}`);
    else assert.ok(err > 0 && err < 0.06, `${r.name} area ${p.area} vs ${r.A}`);
    assert.equal(weightPerFoot(r), r.W, 'catalog weight');
    assert.equal(r.material, 'aluminum');
  }
  assert.equal(sectionLabel(LIB.get('1515')), '1515 T-SLOT');
  near(weightPerFoot(LIB.get('1515')), 1.3476, 1e-9);
  // the 10 series slot opening is .256 wide on every face
  const p = sectionProfile(LIB.get('1010'));
  const xs = p.outer.filter((s) => s.type === 'line' && Math.abs(s.a[1] + 0.5) < 1e-9 && Math.abs(s.b[1] + 0.5) < 1e-9);
  assert.equal(xs.length, 2, 'the bottom face is split by one slot');
  near(xs[1].a[0] - xs[0].b[0], 0.256, 1e-9, 'slot opening ');
});

test('strut channel: areas close to the catalog, lips around a 7/8 slot, back-to-back is one outline', () => {
  // Every Unistrut 1-5/8 channel of catalog 17A and its back-to-back pair, and B-Line's B52. The thin-wall model
  // (inside bend radius .05) lands within 2% on 12 and 14 ga; a .060 16 ga wall comes out about 3% light. A
  // back-to-back pair is drawn as one outline: the four notches where the two backs' outside bends meet are filled
  // (4 (ri + t)^2 (1 - pi/4) more than the two channels).
  const names = ['P1000', 'P1001', 'P1100', 'P1101', 'P2000', 'P2001', 'P3000', 'P3001', 'P3300', 'P3301', 'P4000', 'P4001',
    'P4100', 'P4101', 'P4400', 'P4401', 'P4520', 'P4521', 'B52', 'P5000', 'P5001', 'P5500', 'P5501'];
  for (const name of names) {
    const r = LIB.get(name);
    const p = sectionProfile(r);
    const fill = r.b2b ? 4 * (0.05 + r.t) ** 2 * (1 - Math.PI / 4) : 0;
    const tol = r.t < 0.07 ? 0.035 : 0.02;
    assert.ok(Math.abs((p.area - fill) / r.A - 1) < tol, `${name} area ${p.area} - ${fill} vs ${r.A}`);
    assert.equal(p.holes.length, 0, `${name}: the inside is open to the slot`);
    near(p.bbox.max[0] - p.bbox.min[0], 1.625, 1e-9);
    near(p.bbox.max[1] - p.bbox.min[1], r.h, 1e-9);
    assert.ok(r.W > 0 && r.Ix > 0 && r.Iy > 0, `${name}: the catalog's weight and moments`);
  }
  assert.equal(sectionLabel(LIB.get('P1000')), 'P1000 STRUT');
  assert.equal(LIB.get('P1000').desc, 'Strut 1-5/8 x 1-5/8 12 ga');
  // catalog 17A's numbers (elements of section, weights per foot)
  assert.equal(LIB.get('P1000').W, 1.89);
  assert.equal(LIB.get('P4000').W, 0.83);
  assert.equal(LIB.get('P4400').W, 1.44, 'the drawing page, not the selection chart misprint');
  near(LIB.get('P5001').Ix, 6.227, 1e-12);
  // the 7/8 slot: the top face lips leave exactly .875 between them
  const top = sectionProfile(LIB.get('P1000')).outer.filter((s) => s.type === 'line' && Math.abs(s.a[1] - 0.8125) < 1e-9 && Math.abs(s.b[1] - 0.8125) < 1e-9);
  assert.equal(top.length, 2);
  const inner = top.map((s) => Math.min(Math.abs(s.a[0]), Math.abs(s.b[0])));
  // the lips' flat tops end where the outside bend starts (radius .155 short of the slot edge)
  near(inner[0], 0.4375 + 0.155, 1e-6); near(inner[1], 0.4375 + 0.155, 1e-6);
});

test('punched backs: names, patterns and weights (published P1000T, the rest less the punched holes)', () => {
  const t = LIB.get('P1000T');
  assert.deepEqual({ kind: t.pattern.kind, w: t.pattern.w, l: t.pattern.l, pitch: t.pattern.pitch }, { kind: 'slot', w: 0.5625, l: 1.125, pitch: 2 });
  assert.equal(t.W, 1.85);
  assert.equal(t.pattern.label, '9/16 x 1-1/8 slots on 2" centers');
  assert.equal(sectionLabel(t), 'P1000T STRUT');
  const hs = LIB.get('P1000HS');
  near(hs.W, 1.89 - (Math.PI * 0.28125 ** 2 * 0.105 * 0.2836 * 12) / 1.875, 1e-9);
  assert.equal(LIB.get('P1001T'), null, 'back-to-back channels are not punched');
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

function section(name) {
  const rec = LIB.get(name);
  const p = sectionProfile(rec);
  const out = { outer: p.outer, holes: p.holes, label: sectionLabel(rec), name: rec.name, family: rec.family, wpf: weightPerFoot(rec), depth: rec.depth, width: rec.width };
  if (rec.pattern) out.pattern = { ...rec.pattern, at: [0, -rec.h / 2], dir: [0, 1], t: rec.t };
  return out;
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

test('a T-slot frame: mitered corners, aluminum weights, cut list grouped by profile and length', async () => {
  const segs = [[0, 0, 24, 0], [24, 0, 24, 18], [24, 18, 0, 18], [0, 18, 0, 0]].map(([x0, y0, x1, y1]) => ({ a: [x0, y0, 0], b: [x1, y1, 0], up: UP }));
  const rows = await model([{ id: 'fr', type: 'frame', segments: segs, section: section('1515'), place: { anchor: [0, 0] }, corners: 'miter' }]);
  assert.equal(rows.length, 4);
  const g = groupCutList(rows, { denom: 16 });
  assert.equal(g.items.length, 2, 'two lengths, two pieces each');
  for (const it of g.items) { assert.equal(it.label, '1515 T-SLOT'); assert.equal(it.family, 'TSLOT'); assert.equal(it.qty, 2); }
  const long = g.items.find((it) => it.length > 24);
  near(long.length, 25.5, 1e-6, 'a mitered 24" side measures long point to long point ');
  near(long.wEach, 1.3476 * 25.5 / 12, 1e-6);
  const vol = handlers.massProps({ index: 0, bodyId: 'fr_m1' }).volume;
  assert.ok(vol > 0 && vol < 25.5 * 2.25);
});

test('a punched strut: slots through the back, centred on the length, 1/4" clear of the ends', async () => {
  const L = 24;
  const rows = await model([{ id: 's', type: 'frame', segments: [{ a: [0, 0, 0], b: [L, 0, 0], up: UP }], section: section('P1000T'), place: { anchor: [0, 0] } }]);
  assert.equal(rows[0].label, 'P1000T STRUT');
  near(rows[0].weight, 1.85 * L / 12, 1e-9);
  const plain = await model([{ id: 's', type: 'frame', segments: [{ a: [0, 0, 0], b: [L, 0, 0], up: UP }], section: section('P1000'), place: { anchor: [0, 0] } }]);
  assert.equal(plain[0].label, 'P1000 STRUT');
  const v0 = (await (async () => { await model([{ id: 's', type: 'frame', segments: [{ a: [0, 0, 0], b: [L, 0, 0], up: UP }], section: section('P1000'), place: { anchor: [0, 0] } }]); return handlers.massProps({ index: 0, bodyId: 's_m1' }).volume; })());
  await model([{ id: 's', type: 'frame', segments: [{ a: [0, 0, 0], b: [L, 0, 0], up: UP }], section: section('P1000T'), place: { anchor: [0, 0] } }]);
  const v1 = handlers.massProps({ index: 0, bodyId: 's_m1' }).volume;
  // floor((24 - .5 - 1.125) / 2) + 1 = 12 slots of (1.125 - .5625) x .5625 + a 9/16 circle, through .105
  const slot = (1.125 - 0.5625) * 0.5625 + Math.PI * 0.28125 ** 2;
  near(v0 - v1, 12 * slot * 0.105, 2e-3, 'material punched out ');
  // the slots are in the back web: a probe through the back at the member middle finds no material at a slot centre
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 's_m1' });
  const slotWalls = faces.filter((f) => f.t === 'CYLINDRE' && Math.abs(f.r - 0.28125) < 1e-6);
  assert.equal(slotWalls.length, 24, 'two round ends per slot');
  for (const f of slotWalls) assert.ok(f.ap[2] < -0.8 || Math.abs(f.ax[2]) > 0.99, 'slot walls run through the back');
});
