// Sheet metal hems and Corner Closure (0.102.0): six hem types (Flat, Open, Rolled, Teardrop, Rope, Double),
// the rule's Hem deduction, Miter Corners and the wall-overlap refusal, the hem tags on the flat pattern's bends, the
// bend notes, mirror / pattern keeping a hemmed part sheet metal, and Corner Closure (Symmetric gap, Overlap gap at 0 and
// 1, Width extents, Bend transition, the corner relief and its overrides, the refusals).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers, __shapeForTests } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES, volumeOf } from '../src/kernel/occ.js';
import { box } from '../src/kernel/sheet/topo.js';
import { hemPlan, hemFlatExtra, teardropGeometry, ropeGeometry, doubleGeometry, deductedAllowance, HEM_TYPES, HEM_FIELDS } from '../src/sheet/hemgeom.js';
import { evalRule, standardRules, RULE_FIELDS, blankField } from '../src/sheet/rules.js';
import { bendNote, flatToDXF } from '../src/sheet/flat.js';
import { formatLength } from '../src/core/units.js';
import { matchHem } from '../src/kernel/sheet/unfold.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const T = 0.0598, RB = 0.0598, K = 0.44;
const DEG = Math.PI / 180;
const RULE = { name: 'Galvanized 16 ga', T, K, R: RB, reliefShape: 'round', reliefW: T, reliefD: T * 0.5, cornerShape: 'none', cornerSize: 0.25, miterGap: T, hemGap: 0.01 };
const near = (a, b, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m}${a} != ${b}`);
const eq = (a, b, t = 1e-6) => Math.abs(a - b) < t;
const rect = (w, h, x0 = 0, y0 = 0) => ({ outer: [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] }], holes: [] });

async function model(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const okAll = (st) => { for (const s of st) assert.notEqual(s.status, 'error', s.message); };
const edgeRef = (index, body, pred) => {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const k = edges.findIndex(pred);
  assert.ok(k >= 0, 'edge not found');
  return { kind: 'edge', body, sig: edges[k] };
};
const topEdge = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);
const base = (w = 6, h = 4, rule = RULE) => ({ id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: rect(w, h) }], rule, side: 'one', op: 'new' });
const flat = (index, body = 'p') => handlers.flatPattern({ index, bodyId: body, mesh: false }).result;
const hem = (edges, o = {}, rule = RULE) => ({ id: 'h', type: 'smHem', name: 'Hem1', edges, rule, hemType: 'flat', length: 0.5, gap: 1 / 16, radius: 0.125, angle: 225, setback: T, position: 'tangent', ...o });
const PLAN = (type, o = {}) => hemPlan({ type, T, ruleR: RB, hemGap: 0.01, length: 0.5, gap: 1 / 16, radius: 0.125, angle: 225 * DEG, setback: T, ...o });

// ------------------------------------------------------------------ the pure shapes
test('teardrop: past 180 degrees, the tail ends Gap from the sheet and the hem reaches Length', () => {
  for (const [R, g, L] of [[0.125, 1 / 16, 0.5], [0.1, 0.02, 0.75], [T, T / 2, 0.4]]) {
    const { phi, Lf } = teardropGeometry({ T, R, g, L });
    assert.ok(phi > 0 && phi < Math.PI / 2, `phi ${phi}`);
    near(R * (1 + Math.cos(phi)) - Lf * Math.sin(phi), g, 1e-9, 'tail end above the sheet: ');
    near((R + T) * (1 + Math.sin(phi)) + Lf * Math.cos(phi), L, 1e-9, 'reach: ');
  }
  assert.throws(() => teardropGeometry({ T, R: 0.125, g: 0.25, L: 0.5 }), /teardrop gap must be smaller than the bend's inside diameter \(2 x radius = 0\.25 in\); use an Open hem/);
  assert.throws(() => teardropGeometry({ T, R: 0.125, g: 0.05, L: 0.3 }), /Hem length is shorter than the fold itself/);
});

test('rope: curled, turned back flat about the rule radius, the tail parallel and Gap from the sheet', () => {
  const r2 = RB;
  const { phi, Lt } = ropeGeometry({ T, R: 0.125, g: 1 / 16, L: 0.5, r2 });
  // the tail's lower face: R + (R + T + r2) cos(phi) - r2 - T
  near(0.125 + (0.125 + T + r2) * Math.cos(phi) - r2 - T, 1 / 16, 1e-9, 'tail gap: ');
  near(0.5 - (0.125 + T) - (0.125 + T + r2) * Math.sin(phi), Lt, 1e-9);
  // a Gap as big as the curl's diameter is an open hem (no turn back)
  near(ropeGeometry({ T, R: 0.125, g: 0.25, L: 0.5, r2 }).phi, 0, 1e-12);
  assert.throws(() => ropeGeometry({ T, R: 0.125, g: 0.3, L: 0.5, r2 }), /rope gap must not be bigger than the curl's inside diameter/);
  assert.throws(() => ropeGeometry({ T, R: 0.5, g: 0.02, L: 2, r2 }), /Radius is too big for its Gap/);
});

test('double: first fold clears the middle layer (Gap + T/2), second Gap/2, the raw edge Setback short', () => {
  const g = 1 / 16, L = 0.5, S = T;
  const d = doubleGeometry({ T, g, L, S });
  near(d.R1, g + T / 2); near(d.R2, g / 2);
  near(d.Lf2, L - d.R1 - d.R2 - 2 * T); near(d.Lf3, L - S - d.R2 - 2 * T);
  assert.throws(() => doubleGeometry({ T, g, L, S: 0 }), /Setback must be more than/);
  assert.throws(() => doubleGeometry({ T, g, L: 0.5, S: 0.45 }), /Setback must be smaller than its Length: at most 0\.3492 in/);
  assert.throws(() => doubleGeometry({ T, g, L: 0.2, S }), /Hem length is shorter than the fold itself: a double hem with this Gap needs at least/);
});

test('hem plans: the fields each type uses, the refusals, and the folds the flat pattern is told', () => {
  assert.deepEqual(HEM_TYPES, ['flat', 'open', 'rolled', 'teardrop', 'rope', 'double']);
  assert.deepEqual(HEM_FIELDS.double, ['length', 'gap', 'setback']);
  assert.deepEqual(PLAN('flat').folds.map((f) => [f.type, f.r, f.angle]), [['flat', 0.005, 180]]);
  assert.equal(PLAN('double').folds.length, 2);
  near(PLAN('double').folds[1].extra, 2 * T);
  assert.equal(PLAN('rope').folds.length, 2);
  assert.equal(PLAN('rope').folds[1].fold, 2);
  assert.throws(() => PLAN('rolled', { angle: 301 * DEG }), /rolled hem angle must be between 0 and 300 degrees/);
  assert.throws(() => PLAN('flat', { length: 0.05 }), /Hem length is shorter than the fold itself/);
  assert.throws(() => PLAN('flat', { hemGap: 0 }), /a closed hem is modeled with a small gap/);
  assert.throws(() => PLAN('open', { gap: 0 }), /The hem gap must be greater than zero/);
  assert.throws(() => PLAN('teardrop', { radius: 0 }), /The hem radius must be greater than zero/);
});

test('a hem refusal words its lengths with the formatter it is given (the dialog\'s, so the dialog and Ask AI read the user\'s format); decimal inches without one', () => {
  const frac = (v) => formatLength(v, { format: 'fractional', denom: 64 });
  assert.throws(() => PLAN('teardrop', { gap: 0.25, fmt: frac }), /inside diameter \(2 x radius = 1\/4"\); use an Open hem/);
  assert.throws(() => PLAN('rope', { gap: 0.3, fmt: frac }), /\(2 x radius = 1\/4"\)/);
  assert.throws(() => PLAN('double', { setback: 0.45, fmt: frac }), /Setback must be smaller than its Length: at most 11\/32" here/);
  assert.throws(() => PLAN('double', { length: 0.2, fmt: (v) => formatLength(v, { format: 'mm' }) }), /needs at least \d+\.\d\d mm$/);
  // the kernel's own words (no formatter) stay in decimal inches
  assert.throws(() => PLAN('teardrop', { gap: 0.25 }), /\(2 x radius = 0\.25 in\)/);
});

test('the Hem deduction: 16 ga, D 0.031 -> a 1/2 hem adds 0.469, a 1 hem 0.969, a double 1/2 0.938', () => {
  near(hemFlatExtra(PLAN('flat', { length: 0.5 }), { T, K, D: 0.031 }), 0.469, 1e-12);
  near(hemFlatExtra(PLAN('flat', { length: 1 }), { T, K, D: 0.031 }), 0.969, 1e-12);
  near(hemFlatExtra(PLAN('double', { length: 0.5 }), { T, K, D: 0.031 }), 0.938, 1e-12);
  // D 0: a hem adds exactly its width; other types keep the bend math
  near(hemFlatExtra(PLAN('flat'), { T, K, D: 0 }), 0.5, 1e-12);
  near(hemFlatExtra(PLAN('open'), { T, K, D: 0.031 }), hemFlatExtra(PLAN('open'), { T, K, D: null }), 1e-12);
  // without D: today's number (pi (Rh + K T) - 2 (Rh + T) + L)
  const Rh = 0.005;
  near(hemFlatExtra(PLAN('flat'), { T, K }), 0.5 + Math.PI * (Rh + K * T) - 2 * (Rh + T), 1e-12);
  near(deductedAllowance({ r: Rh }, T, 0.031), 2 * (Rh + T) - 0.031, 1e-12);
});

// ------------------------------------------------------------------ the rule's field
test('Hem Deduction in every rule: blank in every template (the bend math), a number in inches, never below 0 or 2 x T', () => {
  assert.ok(RULE_FIELDS.includes('hemDeduction'));
  for (const r of standardRules()) assert.ok(blankField(r.hemDeduction), `${r.name} blank`);
  const r16 = standardRules().find((r) => r.id === 'galv-16');
  assert.equal(evalRule(null, r16).hemD, null);
  near(evalRule(null, { ...r16, hemDeduction: '0.031 in' }).hemD, 0.031, 1e-12);
  near(evalRule(null, { ...r16, hemDeduction: '0.52 * thickness' }).hemD, 0.52 * 0.0598, 1e-12);
  near(evalRule(null, { ...r16, hemDeduction: '0' }).hemD, 0, 1e-12);
  assert.throws(() => evalRule(null, { ...r16, hemDeduction: '-0.01 in' }), /hem deduction can't be negative/);
  assert.throws(() => evalRule(null, { ...r16, hemDeduction: '0.2 in' }), /hem deduction must be less than twice the thickness/);
});

// ------------------------------------------------------------------ the kernel
test('every hem type builds a valid body whose flat pattern is the bend math exactly, both bend positions', async () => {
  await model([base()]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const height = { flat: 2 * T + 0.01, open: 2 * T + 1 / 16, rolled: 2 * (0.125 + T), teardrop: 2 * (0.125 + T), rope: 2 * (0.125 + T), double: 2 / 16 + 3 * T };
  for (const type of HEM_TYPES) {
    for (const position of ['tangent', 'edge']) {
      const st = await model([base(), hem([e], { hemType: type, position })]);
      okAll(st);
      assert.equal(handlers.checkBody({ index: 1, bodyId: 'p' }).valid, true, `${type} ${position} valid`);
      const bb = handlers.massProps({ index: 1, bodyId: 'p' }).bbox;
      near(bb.max[2], height[type], 1e-6, `${type} height: `);
      near(bb.max[0], position === 'tangent' ? 6 : 6 + PLAN(type).R0 + T, 1e-6, `${type} ${position} reach: `);
      const fp = flat(1);
      assert.deepEqual(fp.warnings, [], `${type} ${position}`);
      near(fp.size.w, 6 + hemFlatExtra(PLAN(type), { T, K, position }), 1e-6, `${type} ${position} flat: `);
      // every fold says which hem it is (the DXF note, Fab Check, the AI's answer)
      assert.ok(fp.bends.length >= 1 && fp.bends.every((b) => b.hem === type), `${type} tagged`);
    }
  }
});

test('the rule\'s Hem deduction sets the flat of flat and double hems (both positions); open hems keep the bend math', async () => {
  await model([base()]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const R2 = { ...RULE, hemD: 0.031 };
  for (const [type, L, adds] of [['flat', 0.5, 0.469], ['flat', 1, 0.969], ['double', 0.5, 0.938]]) {
    for (const position of ['tangent', 'edge']) {
      okAll(await model([base(6, 4, R2), hem([e], { hemType: type, length: L, position }, R2)]));
      const outer = handlers.massProps({ index: 1, bodyId: 'p' }).bbox.max[0];
      const fp = flat(1);
      near(fp.size.w - outer, adds, 1e-6, `${type} ${L} ${position}: `);
      assert.ok(fp.bends.every((b) => b.deduction === 0.031));
    }
  }
  okAll(await model([base(6, 4, R2), hem([e], { hemType: 'open' }, R2)]));
  near(flat(1).size.w, 6 + hemFlatExtra(PLAN('open'), { T, K }), 1e-6);
  assert.equal(flat(1).bends[0].deduction, undefined);
});

test('two hems at a corner: refused naming both walls (Miter Corners off), mitered and flat-able with it on', async () => {
  await model([base()]);
  const e1 = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const e2 = edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 4) && eq(x.e[1], 4)));
  let st = await model([base(), hem([e1, e2])]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /^Wall 2 of Hem1 overlaps wall 1 of Hem1 by 0\.\d{4} in at the corner: tick Miter Corners, or hem one of these edges in a Hem of its own\.$/);
  for (const type of ['flat', 'open', 'teardrop', 'double']) {
    st = await model([base(), hem([e1, e2], { hemType: type, miter: true })]);
    okAll(st);
    assert.equal(handlers.checkBody({ index: 1, bodyId: 'p' }).valid, true);
    const fp = flat(1);
    assert.ok(!fp.warnings.some((w) => /did not close|overlaps itself/.test(w)), `${type}: ${fp.warnings}`);
  }
  // a rolled hem's curl (past 180) reaches over the next hem's end too: refused, mitered with Miter Corners
  st = await model([base(), hem([e1, e2], { hemType: 'rolled' })]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /^Wall 2 of Hem1 overlaps wall 1 of Hem1 by/);
  okAll(await model([base(), hem([e1, e2], { hemType: 'rolled', miter: true })]));
  // a curl of 90 degrees stays inside what the later hem is shortened by
  okAll(await model([base(), hem([e1, e2], { hemType: 'rolled', angle: 90 })]));
});

test('bend relief override (open and double hems): a relief where the hem is cut short against an earlier flange', async () => {
  await model([base()]);
  const ex = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const ey = edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 0) && eq(x.e[1], 0)));
  const fl = { id: 'f', type: 'smFlange', edges: [ex], rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } };
  const st0 = await model([base(), fl, hem([ey], { hemType: 'open' })]);
  okAll(st0);
  assert.match(st0[2].message, /Hem shortened by/);
  const v0 = handlers.massProps({ index: 2, bodyId: 'p' }).volume;
  okAll(await model([base(), fl, hem([ey], { hemType: 'open', reliefOverride: { shape: 'rect', width: 0.1, depth: 0.2 } })]));
  const v1 = handlers.massProps({ index: 2, bodyId: 'p' }).volume;
  assert.ok(v0 - v1 > 0.1 * 0.1 * T, `the relief took metal: ${v0 - v1}`);
  // a flat hem has no bend relief override (open and double only)
  okAll(await model([base(), fl, hem([ey], { hemType: 'flat', reliefOverride: { shape: 'rect', width: 0.1, depth: 0.2 } })]));
  const v2 = handlers.massProps({ index: 2, bodyId: 'p' }).volume;
  okAll(await model([base(), fl, hem([ey], { hemType: 'flat' })]));
  near(handlers.massProps({ index: 2, bodyId: 'p' }).volume, v2, 1e-9);
});

test('a mirrored or patterned hemmed part stays sheet metal: its hems tagged, the same flat size', async () => {
  await model([base(4, 3)]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 4) && eq(x.e[0], 4)));
  const feats = [base(4, 3), hem([e], { hemType: 'teardrop' })];
  okAll(await model(feats));
  const f0 = flat(1);
  okAll(await model([...feats, { id: 'm', type: 'mirror', plane: { kind: 'origin', name: 'YZ' }, bodies: ['p'] }]));
  const mid = 'm:p';
  const sg = handlers.topoSigs({ index: 2, bodyId: mid });
  assert.equal(sg.kind, 'sheet');
  assert.equal(sg.meta.hems[0].type, 'teardrop');
  const fm = flat(2, mid);
  near(Math.max(fm.size.w, fm.size.h), Math.max(f0.size.w, f0.size.h), 1e-6);
  assert.ok(fm.bends.every((b) => b.hem === 'teardrop'));
  okAll(await model([...feats, { id: 'pt', type: 'pattern', kind: 'rect', bodies: ['p'], dir1: { kind: 'origin', name: 'Y' }, n1: 3, s1: 5, extent1: false, n2: 1, s2: 0 }]));
  for (const id of ['pt:p:1', 'pt:p:2']) {
    assert.equal(handlers.topoSigs({ index: 2, bodyId: id }).kind, 'sheet');
    const fp = flat(2, id);
    near(fp.size.w, f0.size.w, 1e-6); near(fp.size.h, f0.size.h, 1e-6);
    assert.ok(fp.bends.every((b) => b.hem === 'teardrop'));
  }
});

test('Unfold keeps the hem tags on its bend lines; the flat of an unfolded hemmed body names them', async () => {
  await model([base()]);
  const e = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const feats = [base(), hem([e], { hemType: 'double' })];
  okAll(await model(feats));
  const top = handlers.topoSigs({ index: 1, bodyId: 'p' }).faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], T, 1e-6) && f.c[0] < 5);
  okAll(await model([...feats, { id: 'u', type: 'smUnfold', face: { kind: 'face', body: 'p', sig: top } }]));
  const fp = flat(2);
  assert.equal(fp.bends.length, 2);
  assert.deepEqual(fp.bends.map((b) => [b.hem, b.hemFold]).sort(), [['double', 1], ['double', 2]]);
});

test('a bend is told a hem by its inside radius, and by its angle when two hems share one', () => {
  const tags = [{ type: 'rope', r: 0.0598, angle: 76.5, fold: 2 }, { type: 'teardrop', r: 0.0598, angle: 218.7, fold: 1 }];
  assert.equal(matchHem(tags, 0.0598, 218.6)?.type, 'teardrop');
  assert.equal(matchHem(tags, 0.0598, 76.6)?.fold, 2);
  assert.equal(matchHem(tags, 0.0598, 90), null, 'a 90 degree flange of the same radius is no hem');
  assert.equal(matchHem(tags, 0.07, 218.7), null);
});

test('bend notes name the hem: "UP 180° R0.005 FLAT HEM", a double\'s folds by number; the DXF carries them', () => {
  assert.equal(bendNote({ up: true, angle: 180, radius: 0.005, hem: 'flat', hemFold: 1 }), 'UP 180° R0.005 FLAT HEM');
  assert.equal(bendNote({ up: false, angle: 225, radius: 0.125, hem: 'rolled', hemFold: 1 }), 'DN 225° R0.125 ROLLED HEM');
  assert.equal(bendNote({ up: true, angle: 180, radius: 0.0313, hem: 'double', hemFold: 2 }), 'UP 180° R0.0313 DOUBLE HEM FOLD 2');
  assert.equal(bendNote({ up: true, angle: 76.5, radius: 0.0598, hem: 'rope', hemFold: 2 }), 'UP 76.5° R0.0598 ROPE HEM FOLD 2');
  assert.equal(bendNote({ up: true, angle: 90, radius: 0.0598 }), 'UP 90° R0.0598');
  const data = { outer: rect(6, 4).outer, holes: [], bends: [{ up: true, angle: 180, radius: 0.005, hem: 'flat', hemFold: 1, center: [[5.9, 0], [5.9, 4]], start: [[5.85, 0], [5.85, 4]], end: [[5.95, 0], [5.95, 4]] }] };
  assert.match(flatToDXF(data, { notes: true }), /UP 180%%d R0\.005 FLAT HEM/);
});

// ------------------------------------------------------------------ Corner Closure
const RC = { ...RULE, cornerShape: 'round', cornerSize: 4 * T };
async function twoFlanges(W = 3, H = 2, rule = RC) {
  await model([base(W, H, rule)]);
  const eX = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], W) && eq(x.e[0], W)));
  const eY = edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 0) && eq(x.e[1], 0)));
  const fl = (id, edges) => ({ id, type: 'smFlange', name: id, edges, rule, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } });
  const feats = [base(W, H, rule), fl('F1', [eX]), fl('F2', [eY])];
  okAll(await model(feats));
  const top1 = edgeRef(2, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[0], W) && eq(e.e[0], W));
  const top2 = edgeRef(2, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[1], 0) && eq(e.e[1], 0));
  return { feats, top1, top2, W };
}
const corner = (edges, o = {}, rule = RC) => ({ id: 'C', type: 'smCorner', name: 'CornerClosure1', rule, edges, alignment: 'symmetric', gap: T, overlap: 1, relief: 'default', extents: 'align', transition: 'smooth', ...o });

test('corner closure, symmetric gap: both flanges mitered with Gap between, valid, the flat closes', async () => {
  const { feats, top1, top2, W } = await twoFlanges();
  const st = await model([...feats, corner([top1, top2])]);
  okAll(st);
  assert.equal(handlers.checkBody({ index: 3, bodyId: 'p' }).valid, true);
  const fp = flat(3);
  assert.deepEqual(fp.warnings, []);
  assert.equal(fp.bends.length, 2);
  // F2 (shortened by its Flange to x = W - R - 2T) now runs to the miter: its outer face (y = 0) ends Gap / 2 across
  // the 45 degree line from the outer corner, x = W - Gap / sqrt 2
  const outerF2 = handlers.topoSigs({ index: 3, bodyId: 'p' }).edges.filter((e) => e.t === 'LINE' && eq(e.s[1], 0) && eq(e.e[1], 0) && e.s[2] > 0.5);
  const reach = Math.max(...outerF2.flatMap((e) => [e.s[0], e.e[0]]).filter((x) => x < W - 1e-3));
  near(reach, W - T / Math.SQRT2, 1e-4, 'F2 reaches the miter: ');
});

test('corner closure, overlap gap 0 (open) and 1 (half-open): ends at the other wall\'s faces, Gap short of its inside', async () => {
  const { feats, top1, top2, W } = await twoFlanges();
  const body = async (o) => { okAll(await model([...feats, corner([top1, top2], { alignment: 'overlap', ...o })])); return handlers.topoSigs({ index: 3, bodyId: 'p' }); };
  // open: F1 (picked first, leading) stops at F2's inside face (y = T), F2 stops Gap short of F1's inside (x = W - T - g)
  let sg = await body({ overlap: 0 });
  const f1End = (s) => s.faces.filter((f) => f.t === 'PLANE' && Math.abs(f.n[1]) > 0.99 && f.c[0] > W - T - 1e-6 && f.c[2] > 0.3).map((f) => f.c[1]);
  const f2End = (s) => s.faces.filter((f) => f.t === 'PLANE' && Math.abs(f.n[0]) > 0.99 && f.c[1] < T + 1e-6 && f.c[2] > 0.3 && f.c[0] > W / 2).map((f) => f.c[0]);
  assert.ok(f1End(sg).some((y) => eq(y, T, 1e-4)), `F1 ends at y = T: ${f1End(sg)}`);
  assert.ok(f2End(sg).some((x) => eq(x, W - T - T, 1e-4)), `F2 ends Gap short of F1's inside: ${f2End(sg)}`);
  // half-open: F1 covers F2's thickness (to y = 0)
  sg = await body({ overlap: 1 });
  assert.ok(!f1End(sg).some((y) => eq(y, T, 1e-4)), 'F1 no longer stops at F2\'s inside');
  assert.ok(f2End(sg).some((x) => eq(x, W - T - T, 1e-4)));
  assert.equal(handlers.checkBody({ index: 3, bodyId: 'p' }).valid, true);
  // Flip Overlap: F2 leads (covers F1's end), F1 stops Gap short of F2's inside (y = T + g)
  sg = await body({ overlap: 1, flipOverlap: true });
  assert.ok(f1End(sg).some((y) => eq(y, T + T, 1e-4)), `F1 Gap short of F2: ${f1End(sg)}`);
  assert.deepEqual(flat(3).warnings, []);
});

test('corner closure, overlap gap with a corner relief: the leading flange\'s bend ends at the corner (one bend line each, none shorter than the relief width, none of it past the relief)', async () => {
  const { feats, top1, top2, W } = await twoFlanges();
  // where the two bend start lines meet (the flanges are 'inside': each bend starts R + T in from the outer face)
  const pc = [W - RB - T, RB + T];
  const eps = 1e-4, below = RB + T - eps;   // the bend zone, under the walls (they start at z = T + R = 2T)
  // the leading flange's bend zone past the corner point: F1's (along y) below y = pc, F2's (along x) past x = pc
  const pastCorner = (flip) => (flip
    ? box([pc[0] + eps, -0.01, -0.01], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.5, pc[1] + eps + 0.01, below + 0.01)
    : box([pc[0] - eps, -0.5, -0.01], [1, 0, 0], [0, 1, 0], [0, 0, 1], RB + T + 0.01 + eps, 0.5 + pc[1] - eps, below + 0.01));
  for (const relief of ['default', 'round', 'square', 'none']) {
    for (const overlap of [0, 0.5, 1]) {
      for (const flipOverlap of [false, true]) {
        const what = `${relief} relief, Overlap ${overlap}${flipOverlap ? ', Flip Overlap' : ''}`;
        okAll(await model([...feats, corner([top1, top2], { alignment: 'overlap', overlap, flipOverlap, relief })]));
        assert.equal(handlers.checkBody({ index: 3, bodyId: 'p' }).valid, true, what);
        const fp = flat(3);
        assert.deepEqual(fp.warnings, [], what);
        // the flat's bend lines: one for each flange, none a short piece left past the relief
        assert.equal(fp.bends.length, 2, `${what}: ${fp.bends.map((b) => b.length.toFixed(4))}`);
        for (const b of fp.bends) assert.ok(b.length >= RC.reliefW, `${what}: a bend ${b.length.toFixed(4)} in long`);
        // the model: with a relief, nothing of the leading flange's bend is left past the corner (on either face)
        const zone = pastCorner(flipOverlap);
        const com = __shapeForTests(3, 'p').clone().intersect(zone);
        const left = volumeOf(com);
        com.delete?.(); zone.delete?.();
        if (relief === 'none') assert.ok(left > 1e-5, `${what}: without a relief the bend runs on to the closure (${left})`);
        else near(left, 0, 1e-12, `${what}: bend left past the relief: `);
      }
    }
  }
  // Symmetric gap: as it was, one bend line each
  okAll(await model([...feats, corner([top1, top2], { relief: 'default' })]));
  const fs = flat(3);
  assert.equal(fs.bends.length, 2);
  assert.ok(fs.bends.every((b) => b.length >= RC.reliefW));
});

test('corner closure: Perpendicular ends square; Trim to bend squares the bend zone; Straight line draws it straight in the flat', async () => {
  const { feats, top1, top2 } = await twoFlanges(3, 2, { ...RC, cornerShape: 'none' });
  const polys = async (o) => {
    okAll(await model([...feats, corner([top1, top2], { relief: 'none', ...o }, { ...RC, cornerShape: 'none' })]));
    const fp = flat(3);
    assert.deepEqual(fp.warnings, []);
    return fp.outer.filter((s) => s.type === 'polyline').length;
  };
  assert.ok(await polys({}) >= 2, 'Smooth: the miter through the bend is a curve in the flat');
  assert.equal(await polys({ transition: 'line' }), 0, 'Straight line');
  assert.equal(await polys({ transition: 'trim' }), 0, 'Trim to bend');
  assert.equal(await polys({ extents: 'perpendicular' }), 0, 'Perpendicular: square ends');
  // Straight line changes the flat only: the folded body is Smooth's
  okAll(await model([...feats, corner([top1, top2], { relief: 'none' }, { ...RC, cornerShape: 'none' })]));
  const vs = handlers.massProps({ index: 3, bodyId: 'p' }).volume;
  okAll(await model([...feats, corner([top1, top2], { relief: 'none', transition: 'line' }, { ...RC, cornerShape: 'none' })]));
  near(handlers.massProps({ index: 3, bodyId: 'p' }).volume, vs, 1e-9);
  assert.equal(handlers.topoSigs({ index: 3, bodyId: 'p' }).meta.transitions[0].type, 'line');
});

test('corner closure relief: Default is the rule\'s, Corner Relief Shape wins, the 2-bend corner override replaces the rule\'s', async () => {
  const { feats, top1, top2 } = await twoFlanges();
  const vol = async (o) => { okAll(await model([...feats, corner([top1, top2], o)])); return handlers.massProps({ index: 3, bodyId: 'p' }).volume; };
  const none = await vol({ relief: 'none' });
  const def = await vol({ relief: 'default' });
  assert.ok(def < none - 1e-6, 'the rule\'s round relief takes metal');
  const big = await vol({ relief: 'round', reliefSize: 0.4 });
  assert.ok(big < def - 1e-6, 'a bigger Relief Size takes more');
  near(await vol({ relief: 'default', corner2: { shape: 'none', size: 0 } }), none, 1e-9);
  near(await vol({ relief: 'default', corner3: { shape: 'none', size: 0 } }), def, 1e-9);
});

test('corner closure refusals: one flange, two edges only, a gap of 0, Overlap past 1, flanges that do not meet', async () => {
  const { feats, top1, top2, W } = await twoFlanges();
  const err = async (o, edges = [top1, top2]) => { const st = await model([...feats, corner(edges, o)]); assert.equal(st[3].status, 'error'); return st[3].message; };
  const sameFlange = edgeRef(2, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[0], W - T) && eq(e.e[0], W - T));
  assert.match(await err({}, [top1, sameFlange]), /Those edges are on one flange: pick one edge on each of the two flanges at the corner/);
  assert.match(await err({}, [top1]), /Select one edge from each of two flanges that meet at a corner/);
  assert.match(await err({ gap: 0 }), /The gap must be greater than zero/);
  assert.match(await err({ alignment: 'overlap', overlap: 1.5 }), /Overlap must be between 0 and 1/);
  // two flanges on opposite edges never meet
  await model([base(3, 2, RC)]);
  const eA = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 3) && eq(x.e[0], 3)));
  const eB = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 0) && eq(x.e[0], 0)));
  const fl = { id: 'F', type: 'smFlange', name: 'F', edges: [eA, eB], rule: RC, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } };
  okAll(await model([base(3, 2, RC), fl]));
  const tA = edgeRef(1, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[0], 3) && eq(e.e[0], 3));
  const tB = edgeRef(1, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[0], 0) && eq(e.e[0], 0));
  const st = await model([base(3, 2, RC), fl, corner([tA, tB])]);
  assert.equal(st[2].status, 'error');
  assert.match(st[2].message, /Those flanges do not meet at a corner/);
});

test('corner closure on a closed box made by Convert (shell, rip, convert): the ripped corner closed, the flat still a cross', async () => {
  const ext = { id: 'b', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 2, op: 'new' };
  await model([ext]);
  let sg = handlers.topoSigs({ index: 0, bodyId: 'b' });
  const shell = { id: 's', type: 'shell', faces: [{ kind: 'face', body: 'b', sig: sg.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99) }], t: T, direction: 'inside' };
  await model([ext, shell]);
  sg = handlers.topoSigs({ index: 1, bodyId: 'b' });
  const corners = sg.edges.filter((e) => e.t === 'LINE' && eq(e.s[0], e.e[0]) && eq(e.s[1], e.e[1]) && (eq(e.s[0], 0) || eq(e.s[0], 6)) && (eq(e.s[1], 0) || eq(e.s[1], 4)));
  const floor = sg.faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], T));
  const feats = [ext, shell,
    { id: 'r', type: 'smRip', edges: corners.map((sig) => ({ kind: 'edge', body: 'b', sig })), gap: 0.125, rule: RULE },
    { id: 'c', type: 'smConvert', face: { kind: 'face', body: 'b', sig: floor }, rule: RULE }];
  okAll(await model(feats));
  // the top edges of the two walls at the corner x = 6, y = 0
  const s3 = handlers.topoSigs({ index: 3, bodyId: 'b' });
  const wallTop = (pred) => { const k = s3.edges.findIndex((e) => e.t === 'LINE' && eq(e.s[2], 2) && eq(e.e[2], 2) && pred(e)); assert.ok(k >= 0); return { kind: 'edge', body: 'b', sig: s3.edges[k] }; };
  const a = wallTop((e) => eq(e.s[0], 6) && eq(e.e[0], 6));
  const b = wallTop((e) => eq(e.s[1], 0) && eq(e.e[1], 0));
  // every alignment, either flange first (a bend made again about its axis reversed once left the body invalid)
  for (const [edges, cfg] of [[[a, b], { alignment: 'overlap', overlap: 1 }], [[a, b], { alignment: 'symmetric' }], [[b, a], { alignment: 'overlap', overlap: 0 }]]) {
    const st = await model([...feats, corner(edges, { gap: 0.03, relief: 'none', ...cfg }, RULE)]);
    okAll(st);
    assert.equal(handlers.checkBody({ index: 4, bodyId: 'b' }).valid, true, JSON.stringify(cfg));
    const stat = handlers.topoSigs({ index: 4, bodyId: 'b' }).faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], T, 1e-4));
    const fp = handlers.flatPattern({ index: 4, bodyId: 'b', mesh: false, stationary: { kind: 'face', sig: stat } }).result;
    assert.deepEqual(fp.warnings, []);
    assert.equal(fp.bends.length, 4, 'each bend one bend line: the new end merged with its bend');
  }
});
