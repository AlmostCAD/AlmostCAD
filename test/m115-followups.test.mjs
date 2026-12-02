// The 0.115.0 merge's follow-ups (rounds 3 and 4): the inch fits that were missing (RC9, LC10, LC11, FN1 by the inch
// tables' own limits; FN3 = H7/t6 and FN5 = H8/x7 from ISO 286), the holes a round Extrude cut makes (offered to the
// drawing's Hole & Thread note and Hole Table), the Configuration field of a sheet's notes, and the menu of ADD-INS.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fitDeviation, fitChoices, applyTol } from '../src/drawings/tolerance.js';
import { FIELDS, fillFields, sheetProps } from '../src/drawings/fields.js';
import { designHoles, viewHoles } from '../src/drawings/holes.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { roundCutHoles, loopCircle } from '../src/kernel/features/roundcuts.js';

const near = (a, b, t = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);

// ---------------------------------------------------------------- fits
test('inch fits RC9, LC10, LC11 and FN1 read the inch tables\' limits (thousandths, by inch size range)', () => {
  let f = fitDeviation(1, 'RC9', 'hole'); near(f.upper, 0.005); near(f.lower, 0); assert.equal(f.text, 'RC9');
  f = fitDeviation(1, 'RC9', 'shaft'); near(f.upper, -0.007); near(f.lower, -0.0105);
  f = fitDeviation(1.19, 'RC9', 'shaft'); near(f.upper, -0.007, 1e-12, 'a range includes its upper limit');
  f = fitDeviation(1.2, 'LC10', 'shaft'); near(f.upper, -0.008); near(f.lower, -0.018);
  f = fitDeviation(0.1, 'LC11', 'hole'); near(f.upper, 0.006); near(f.lower, 0);
  f = fitDeviation(5, 'FN1', 'shaft'); near(f.upper, 0.0029); near(f.lower, 0.0022);
  f = fitDeviation(19.69, 'FN1', 'hole'); near(f.upper, 0.0016);
  assert.match(fitDeviation(20, 'RC9', 'hole').error, /runs to 500 mm|runs to 19\.69/);
});

test('FN3 = H7/t6 and FN5 = H8/x7 from ISO 286; t has no value at 24 mm and under (FN3 starts above .945")', () => {
  // 1.5" = 38.1 mm: t6 ei 48, IT6 16 -> +.00189 / +.00252; x7 ei 80, IT7 25 -> +.00315 / +.00413; H8 +39 um
  let f = fitDeviation(1.5, 'FN3', 'shaft'); near(f.lower, 48 / 25400, 1e-9); near(f.upper, 64 / 25400, 1e-9);
  f = fitDeviation(1.5, 'FN5', 'shaft'); near(f.lower, 80 / 25400, 1e-9); near(f.upper, 105 / 25400, 1e-9);
  f = fitDeviation(1.5, 'FN5', 'hole'); near(f.upper, 39 / 25400, 1e-9); near(f.lower, 0);
  f = fitDeviation(0.5, 'FN3', 'shaft');
  assert.match(f.error, /t6 starts above 24 mm \(\.945"\): FN3 is for larger sizes/);
  // a t hole by the ISO rule (delta up to IT7): T7 at 38.1 mm = -48 + (25 - 16) = -39 .. -64
  f = fitDeviation(1.5, 'T7', 'hole'); near(f.upper, -39 / 25400, 1e-9); near(f.lower, -64 / 25400, 1e-9);
  // the dialog's list: every inch class
  const v = fitChoices().map((c) => c.value);
  for (const k of ['RC1', 'RC9', 'LC1', 'LC10', 'LC11', 'LT6', 'LN3', 'FN1', 'FN2', 'FN3', 'FN4', 'FN5']) assert.ok(v.includes(k), k);
  assert.match(fitChoices().find((c) => c.value === 'LC11').label, /LC11 Locational clearance \(H13, the inch table\)/);
  // a dimension's text with a table class
  const p = applyTol({ prefix: 'Ø', whole: '1', num: '', den: '', suffix: '' }, 1, { kind: 'fit', fit: 'RC9', member: 'shaft', fitShow: 'dev' });
  assert.deepEqual(p.tol, { kind: 'dev', cls: 'RC9', up: '-.0070', lo: '-.0105' });
});

// ---------------------------------------------------------------- the Configuration field
test('the Configuration field: the active configuration\'s name; its part number fills PART NUMBER when the title block has none', () => {
  assert.ok(FIELDS.some((f) => f.key === 'CONFIGURATION' && f.label === 'Configuration'));
  assert.equal(fillFields('{CONFIGURATION} / {PART NUMBER}', { CONFIGURATION: 'Long', 'PART NUMBER': 'BR-12L' }), 'Long / BR-12L');
  const dw = { sheets: [{ name: 'Sheet 1', views: [], title: {} }], title: {}, style: {} };
  const doc = {
    name: 'Bracket', data: { configs: { rows: [{ id: 'r1', name: 'Short', partNumber: 'BR-6S', cells: {} }, { id: 'r2', name: 'Long', partNumber: 'BR-12L', cells: {} }], columns: [], active: 'r2', default: 'r1' } },
    bodyState: () => null, materialOf: () => null,
  };
  let p = sheetProps({ doc, vp: null }, dw, 0, { ids: [] });
  assert.equal(p.CONFIGURATION, 'Long');
  assert.equal(p['PART NUMBER'], 'BR-12L');
  doc.data = {};
  p = sheetProps({ doc, vp: null }, dw, 0, { ids: [] });
  assert.equal(p.CONFIGURATION, '', 'no configurations: nothing');
  assert.equal(p['PART NUMBER'], 'Bracket');
});

// ---------------------------------------------------------------- round cuts as holes
const XY = ORIGIN_FRAMES.XY;
const line = (a, b) => ({ type: 'line', a, b });
const rect = (w, h) => ({ outer: [line([0, 0], [w, 0]), line([w, 0], [w, h]), line([w, h], [0, h]), line([0, h], [0, 0])], holes: [] });
const circle = (r, c) => ({ outer: [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }], holes: [] });
const topFrame = { ...XY, o: [0, 0, 0.5] };

test('roundCutHoles: a whole circle profile is a hole (its centre, direction, depth or THRU); anything else is not', () => {
  assert.deepEqual(loopCircle(circle(0.25, [1, 2]).outer), { c: [1, 2], r: 0.25 });
  assert.equal(loopCircle(rect(1, 1).outer), null);
  const h = roundCutHoles([
    { region: circle(0.25, [1, 2]), frame: topFrame, n: [0, 0, 1], a0: 0, a1: -0.375, all: false },
    { region: circle(0.5, [3, 2]), frame: topFrame, n: [0, 0, 1], a0: 0, a1: -100, all: true },
    { region: rect(1, 1), frame: topFrame, n: [0, 0, 1], a0: 0, a1: -1, all: false },
    { region: { ...circle(1, [5, 5]), holes: [circle(0.5, [5, 5]).outer] }, frame: topFrame, n: [0, 0, 1], a0: 0, a1: -1, all: false },
  ]);
  assert.equal(h.length, 2);
  assert.deepEqual(h[0], { k: 0, p: [1, 2, 0.5], d: [0, 0, -1], dia: 0.5, through: false, depth: 0.375, kind: 'simple', cut: true });
  assert.equal(h[1].through, true); assert.equal(h[1].depth, 0); assert.equal(h[1].dia, 1);
});

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

test('an Extrude cut of a circle hands its hole back with the step; the drawing finds it in a top view and in a side view', async () => {
  handlers.truncate({ from: 0 });
  const base = { id: 'f1', type: 'extrude', profiles: [{ frame: XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 0.5, op: 'new' };
  const r0 = await handlers.evalFeature({ index: 0, feature: base });
  assert.equal(r0.status, 'ok');
  assert.equal(r0.result.holes, undefined, 'a new body is no hole');
  const cut = { id: 'f2', type: 'extrude', profiles: [{ frame: topFrame, region: circle(0.25, [2, 2]) }, { frame: topFrame, region: circle(0.1875, [4, 2]) }], mode: 'one', ext1: 'all', d1: 1, flip: true, op: 'cut', targets: null };
  const r1 = await handlers.evalFeature({ index: 1, feature: cut });
  assert.equal(r1.status, 'ok', r1.message);
  const holes = r1.result.holes;
  assert.equal(holes.length, 2);
  assert.deepEqual(holes.map((x) => x.dia), [0.5, 0.375]);
  assert.ok(holes.every((x) => x.through && x.cut && x.d[2] === -1 && Math.abs(x.p[2] - 0.5) < 1e-9));
  // (0.118.0 c118d) down into the plate: a cut up into the air takes nothing out and makes no hole (holes are measured
  // against the material now)
  const blind = { ...cut, id: 'f3', profiles: [{ frame: topFrame, region: circle(0.25, [5, 3]) }], ext1: 'distance', d1: -0.25 };
  const r2 = await handlers.evalFeature({ index: 2, feature: blind });
  assert.equal(r2.result.holes[0].through, false); near(r2.result.holes[0].depth, 0.25);
  // the drawing's list of holes reads them from the steps' results
  const status = new Map([['f1', r0], ['f2', r1], ['f3', r2]]);
  const app = { doc: { activeFeatures: () => [base, cut, blind] }, regen: { status } };
  const all = designHoles(app);
  assert.deepEqual(all.map((x) => x.key), ['f2:0', 'f2:1', 'f3:0']);
  // a top view (looking down -Z): each end on, matched to the circles the view drew
  const top = { frame: { d: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0] }, circles: [{ c: [2, 2], r: 0.25 }, { c: [4, 2], r: 0.1875 }, { c: [5, 3], r: 0.25 }], bodies: [] };
  assert.equal(viewHoles(all, top).filter((x) => x.endOn).length, 3);
  const front = { frame: { d: [0, 1, 0], x: [1, 0, 0], y: [0, 0, 1] }, circles: [], bodies: [], bbox: [0, 0, 6, 0.5] };
  assert.equal(viewHoles(all, front).filter((x) => !x.endOn).length, 3, 'seen from the side');
});
