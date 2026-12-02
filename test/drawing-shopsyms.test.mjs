// (0.113.0 c115d) Shop drawing symbols, tolerances, hole notes and tables, and the new views: the pure parts (tolerance.js,
// shopsyms.js, symops.js, viewmods.js, symsheet.js, holes.js, fields.js) and the kernel's side (the hole feature's places,
// an exploded projection), through buildSheet, the SVG and the DXF, and a sheet saved and read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { applyTol, decText, fitDeviation, parseFit, holeDev, shaftDev, tolString, normTol, fitChoices } from '../src/drawings/tolerance.js';
import { symbolOut, fcfSize, holeNoteLines, linesText, chamferSizes, chamferCorner, SYM_KINDS } from '../src/drawings/shopsyms.js';
import { fcfFields, weldFields, datumFields, surfaceFields, edgeFields, tolFields, setSymFields } from '../src/drawings/symops.js';
import { auxFrame, viewXform, cleanBreaks, cropOutline, explodeTrails, breakLinePrims, inPoly } from '../src/drawings/viewmods.js';
import { holeTableRows, arcEnds, chamferText, dimTol } from '../src/drawings/symsheet.js';
import { viewHoles, holeAt } from '../src/drawings/holes.js';
import { fillFields, hasFields, massText } from '../src/drawings/fields.js';
import { buildSheet, newDrawing, xform, projectedFrame, frameOf, viewFrame, alignAxis, DEFAULT_STYLE } from '../src/drawings/model.js';
import { renderSheetSVG } from '../src/drawings/render.js';
import { sheetToDXF } from '../src/drawings/dxf.js';
import { readDXF } from '../src/io/dxf.js';
import { handlers } from '../src/kernel/engine.js';

const near = (a, b, t = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} != ${b}`);
const nearV = (a, b, t = 1e-9) => a.forEach((x, i) => near(x, b[i], t));

// ------------------------------------------------------------------ tolerances
test('tolerance: decimals as a shop writes them; every kind on a dimension\'s text', () => {
  assert.equal(decText(0.005), '.005');
  assert.equal(decText(-0.002, 3, { sign: true }), '-.002');
  assert.equal(decText(0.005, 3, { sign: true }), '+.005');
  assert.equal(decText(1.25, 3), '1.250');
  const p = { prefix: '', whole: '2', num: '1', den: '2', suffix: '' };
  assert.deepEqual(applyTol(p, 2.5, { kind: 'symmetric', upper: 0.005 }).tol, { kind: 'sym', text: '±.005' });
  assert.deepEqual(applyTol(p, 2.5, { kind: 'deviation', upper: 0.005, lower: -0.002 }).tol, { kind: 'dev', up: '+.005', lo: '-.002' });
  const lim = applyTol({ ...p, prefix: 'Ø' }, 2.5, { kind: 'limits', upper: 0.005, lower: -0.002 });
  assert.equal(lim.whole, ''); assert.equal(lim.prefix, 'Ø');
  assert.deepEqual(lim.tol, { kind: 'lim', up: '2.505', lo: '2.498' });
  assert.deepEqual(applyTol(p, 2.5, { kind: 'basic' }).tol, { kind: 'box' });
  const ref = applyTol(p, 2.5, { kind: 'reference' });
  assert.equal(ref.prefix, '('); assert.equal(ref.suffix, ')');
  assert.equal(applyTol(p, 2.5, null), p, 'none: the parts as they are');
  assert.equal(applyTol('45°', 45, { kind: 'symmetric', upper: 0.5, places: 1 }, { angular: true }).tol.text, '±0.5°');
  assert.equal(normTol({ kind: 'none' }), null);
  assert.equal(tolString({ kind: 'dev', up: '+.005', lo: '-.002' }), '+.005/-.002');
});

test('fits: ISO 286 numbers for a hole and a shaft, holes worked out by its rules, inch classes by their symbols', () => {
  // 25 mm (18-30): H7 0 / +21, g6 -7 / -20, k6 +2 / +15, s6 +35 / +48, K7 +6 / -15, N7 -7 / -28, P7 -14 / -35
  assert.deepEqual(holeDev('h', 7, 25), { ES: 21, EI: 0 });
  assert.deepEqual(shaftDev('g', 6, 25), { es: -7, ei: -20 });
  assert.deepEqual(shaftDev('k', 6, 25), { ei: 2, es: 15 });
  assert.deepEqual(shaftDev('s', 6, 25), { ei: 35, es: 48 });
  assert.deepEqual(holeDev('k', 7, 25), { ES: 6, EI: -15 });
  assert.deepEqual(holeDev('n', 7, 25), { ES: -7, EI: -28 });
  assert.deepEqual(holeDev('p', 7, 25), { ES: -14, EI: -35 });
  assert.deepEqual(holeDev('f', 8, 25), { EI: 20, ES: 53 });
  const h = fitDeviation(1, 'H7/g6', 'hole'), s = fitDeviation(1, 'H7/g6', 'shaft');
  near(h.upper, 21 / 25400); near(h.lower, 0);
  near(s.upper, -7 / 25400); near(s.lower, -20 / 25400);
  assert.equal(h.text, 'H7/g6');
  assert.deepEqual(parseFit('RC5'), { hole: 'H8', shaft: 'e7', cls: 'RC5' });
  assert.equal(fitDeviation(2, 'RC5', 'shaft').text, 'RC5');
  assert.match(fitDeviation(25, 'H7/g6').error, /500 mm/);
  assert.equal(fitDeviation(1, 'H7').error, undefined, 'a hole class alone gives a hole its limits');
  assert.match(fitDeviation(1, 'H7', 'shaft').error, /no shaft class/);
  assert.match(fitDeviation(1, 'Z9').error, /not a fit|not in the fits table/);
  const f = applyTol({ prefix: 'Ø', whole: '1', num: '', den: '', suffix: '' }, 1, { kind: 'fit', fit: 'H7/g6', member: 'shaft', fitShow: 'dev' });
  assert.deepEqual(f.tol, { kind: 'dev', cls: 'H7/g6', up: '-.0003', lo: '-.0008' });
  assert.ok(fitChoices().some((c) => c.value === 'RC5') && fitChoices().some((c) => c.value === 'H7/g6'));
});

test('tolFields: what is asked, checked in words', () => {
  assert.deepEqual(tolFields({ kind: 'deviation', upper: 0.005, lower: -0.002 }), { kind: 'deviation', places: 3, upper: 0.005, lower: -0.002 });
  assert.throws(() => tolFields({ kind: 'deviation', upper: -0.01, lower: 0.01 }), /Upper is below Lower/);
  assert.throws(() => tolFields({ kind: 'fit', fit: 'banana' }), /Fit: a hole and shaft class/);
  assert.throws(() => tolFields({ kind: 'fit', fit: 'H7' }, 30), /500 mm/);
  assert.deepEqual(tolFields({ kind: 'none' }), { kind: 'none' });
  assert.throws(() => tolFields({ kind: 'wide' }), /Tolerance: none, symmetric/);
  // a dimension's own, else the drawing's default (None on a dimension keeps none)
  assert.deepEqual(dimTol({ kind: 'linear' }, { tol: { kind: 'basic' } }), { kind: 'basic' });
  assert.deepEqual(dimTol({ kind: 'linear', tol: { kind: 'none' } }, { tol: { kind: 'basic' } }), { kind: 'none' });
  assert.equal(dimTol({ kind: 'spot' }, { tol: { kind: 'basic' } }), null);
});

// ------------------------------------------------------------------ the symbols' fields
test('symops: frames, datums, surfaces, edges and welds checked; their errors say what to fix', () => {
  const f = fcfFields({ characteristic: 'Position', tolerance: '.010', diameter: true, modifiers: ['M'], datums: [{ letter: 'a' }, { letter: 'B', modifier: 'M' }, 'C'] });
  assert.deepEqual(f, { char: 'position', tol: '.010', dia: true, mods: ['M'], datums: [{ l: 'A' }, { l: 'B', m: 'M' }, { l: 'C' }] });
  assert.throws(() => fcfFields({ char: 'flatness', tol: '.002', datums: ['A'] }), /Flatness is a form tolerance: it takes no datum references/);
  assert.throws(() => fcfFields({ char: 'position' }), /give the tolerance/);
  assert.throws(() => fcfFields({ char: 'wobble', tol: '1' }), /Characteristic: one of/);
  assert.throws(() => fcfFields({ char: 'position', tol: '.01', mods: ['Q'] }), /modifier Q is not one of/);
  assert.ok(fcfFields({ char: 'position', tol: '.010', datums: ['A'], composite: { tol: '.004', datums: ['A'] } }).composite);
  assert.throws(() => datumFields({ letter: 'I' }), /not I, O or Q/);
  assert.equal(surfaceFields({ type: 'noremoval', ra: 125, lay: 'X' }).lay, 'X');
  assert.throws(() => surfaceFields({ lay: '?' }), /Lay: one of/);
  assert.throws(() => edgeFields({ type: '±' }), /give the size/);
  const w = weldFields({ arrow: { type: 'fillet', size: '1/4', length: '2', pitch: '6', contour: 'convex', finish: 'g' }, other: { type: 'v', size: '3/8', angle: '60', root: '1/8' }, all_around: true, field: true, tail: 'GMAW' });
  assert.deepEqual(w.arrow, { type: 'fillet', size: '1/4', length: '2', pitch: '6', contour: 'convex', finish: 'G' });
  assert.equal(w.allAround, true); assert.equal(w.field, true); assert.equal(w.tail, 'GMAW');
  assert.throws(() => weldFields({}), /Pick a weld/);
  assert.throws(() => weldFields({ arrow: { type: 'fillet', pitch: '6' } }), /a pitch goes with a length/);
  assert.throws(() => weldFields({ arrow: { type: 'fillet', finish: 'G' } }), /a finish goes with a contour/);
  // an edit replaces what it says, keeps where it is
  const rec = { id: 'x', kind: 'datum', letter: 'A', view: 'v', off: [1, 2] };
  setSymFields(rec, { letter: 'B' });
  assert.deepEqual(rec, { id: 'x', kind: 'datum', letter: 'B', view: 'v', off: [1, 2] });
  assert.equal(SYM_KINDS.size, 7);
});

test('symbols drawn: a frame\'s cells, a composite frame two rows, a weld\'s sides and marks, a datum\'s triangle', () => {
  const one = fcfSize({ tol: '.010', dia: true, datums: [{ l: 'A' }] });
  near(one.h, 0.25);
  assert.equal(one.rows[0].length, 2, 'a tolerance cell and a datum cell');
  near(fcfSize({ tol: '.010', datums: [], composite: { tol: '.004', datums: [] } }).h, 0.5);
  const fr = symbolOut({ id: 'f', kind: 'fcf', char: 'position', dia: true, tol: '.010', mods: ['M'], datums: [{ l: 'A' }, { l: 'B' }] }, { pos: [1, 1], tgt: [0.5, 2] });
  const words = fr.prims.filter((p) => p.t === 'tx').map((p) => p.text);
  assert.deepEqual(words, ['Ø', '.010', 'M', 'A', 'B']);
  assert.ok(fr.prims.some((p) => p.t === 'p' && p.fill), 'its leader ends in an arrowhead');
  const wd = symbolOut({ id: 'w', kind: 'weld', arrow: { type: 'fillet', size: '1/4', length: '2', pitch: '6' }, other: { type: 'bevel', size: '3/8', angle: '45' }, allAround: true, field: true, tail: 'GMAW', dir: 'right' }, { pos: [5, 5], tgt: [4, 6] });
  const ww = wd.prims.filter((p) => p.t === 'tx').map((p) => p.text);
  for (const x of ['1/4', '2-6', '3/8', '45°', 'GMAW']) assert.ok(ww.includes(x), `the weld says ${x} (${ww})`);
  assert.ok(wd.prims.some((p) => p.t === 'c' && Math.abs(p.c[0] - 5) < 1e-9 && Math.abs(p.c[1] - 5) < 1e-9), 'all around: a circle at the junction');
  // the fillet on the arrow side hangs below the line, the bevel on the other side above it
  const ls = wd.prims.filter((p) => p.t === 'l');
  assert.ok(ls.some((l) => Math.max(l.p[1], l.p[3]) > 5.1), 'arrow side below');
  assert.ok(ls.some((l) => Math.min(l.p[1], l.p[3]) < 4.9 && Math.abs(l.p[0] - 5) > 0.1), 'other side above');
  const left = symbolOut({ id: 'w', kind: 'weld', arrow: { type: 'fillet', size: '1/4' }, dir: 'left' }, { pos: [5, 5], tgt: [6, 6] });
  assert.ok(left.bbox[0] < 4.2, 'a left reference line runs left of its junction');
  const dt = symbolOut({ id: 'd', kind: 'datum', letter: 'A' }, { pos: [2, 1], tgt: [2, 2], tgtDir: [0, -1] });
  assert.ok(dt.prims.some((p) => p.t === 'p' && p.fill && p.pts.length === 3), 'its filled triangle');
  assert.ok(dt.prims.some((p) => p.t === 'tx' && p.text === 'A'));
  const sf = symbolOut({ id: 's', kind: 'surface', type: 'removal', ra: '63', lay: 'perp', leader: true }, { pos: [3, 3], tgt: [3.5, 4] });
  assert.ok(sf.prims.some((p) => p.t === 'tx' && p.text === '63'));
  const eg = symbolOut({ id: 'e', kind: 'edge', type: '-', size: '0.3' }, { pos: [3, 3], tgt: [2.5, 3.5] });
  assert.ok(eg.prims.some((p) => p.t === 'tx' && p.text === '-0.3'));
});

test('hole notes: size, THRU or depth, counterbore, countersink, thread', () => {
  assert.equal(linesText(holeNoteLines({ dia: 0.40625, through: true })), 'Ø.406 THRU');
  assert.equal(linesText(holeNoteLines({ dia: 0.25, through: false, depth: 0.75 }, { places: 2 })), 'Ø.25 ↧.75');
  assert.equal(linesText(holeNoteLines({ dia: 0.281, through: true, kind: 'counterbore', cbDia: 0.4375, cbDepth: 0.281 })), 'Ø.281 THRU\n⌴Ø.438 ↧.281');
  assert.equal(linesText(holeNoteLines({ dia: 0.281, through: true, kind: 'countersink', csDia: 0.5, csAngle: 82 })), 'Ø.281 THRU\n⌵Ø.500 X 82°');
  assert.equal(linesText(holeNoteLines({ dia: 0.4219, tapDrill: 0.4219, through: true, thread: { note: '1/2-13 UNC-2B', length: 0.75 } }, { count: 4 })), '4X Ø.422 THRU\n1/2-13 UNC-2B ↧.750');
  assert.equal(linesText(holeNoteLines({ dia: 0.4219, through: true, thread: { note: '1/2-13 UNC-2B', length: 0.75 } }, { oneLine: true })), 'Ø.422 THRU, 1/2-13 UNC-2B ↧.750');
});

test('chamfer notes: the corner the legs meet at, distance x angle and distance x distance', () => {
  // a 1/8 x 45 degree chamfer on the corner (0, 0): its line from (0.125, 0) to (0, 0.125), the legs running away
  const a = [0.125, 0], b = [0, 0.125];
  nearV(chamferCorner(a, b, [1, 0], [0, 1]), [0, 0]);
  const s = chamferSizes(a, b, [1, 0], [0, 1]);
  near(s.d1, 0.125); near(s.d2, 0.125); near(s.angle, 45);
  assert.equal(chamferText({ form: 'dxa' }, s, DEFAULT_STYLE), '1/8 X 45°');
  const s2 = chamferSizes([0.25, 0], [0, 0.125], [1, 0], [0, 1]);
  assert.equal(chamferText({ form: 'dxd' }, s2, DEFAULT_STYLE), '1/4 X 1/8');
  assert.equal(chamferText({ form: 'dxd', fmt: 'dec', places: 3 }, s2, DEFAULT_STYLE), '.250 X .125');
  assert.equal(chamferSizes(a, b, [1, 0], [1, 0]), null);
});

// ------------------------------------------------------------------ views
test('auxiliary view: square to the edge, third angle; along a vertical edge it is the side view', () => {
  const P = frameOf([0, -1, 0], [1, 0, 0]); // front
  const R = projectedFrame(P, 'right');
  const A = auxFrame(P, { e: [0, 1], s: -1 }); // a vertical edge, the view placed to the right
  for (const k of ['d', 'x', 'y']) nearV(A[k], R[k], 1e-12);
  // a 45 degree edge: the view looks square at the face it is
  const B = auxFrame(P, { e: [Math.SQRT1_2, Math.SQRT1_2], s: 1 });
  near(Math.abs(B.d[0] * Math.SQRT1_2 + B.d[2] * Math.SQRT1_2), 0, 1e-12);
  near(B.d[1], 0, 1e-12);
  const sheet = { views: [{ id: 'p', type: 'base', orient: 'front' }, { id: 'a', type: 'aux', parent: 'p', aux: { e: [Math.SQRT1_2, Math.SQRT1_2], s: 1 } }] };
  nearV(viewFrame(sheet, sheet.views[1]).d, B.d, 1e-12);
  const ax = alignAxis(sheet.views[1]);
  assert.ok(ax?.dir && Math.abs(Math.hypot(...ax.dir) - 1) < 1e-12, 'it slides along a slanted line');
  assert.equal(alignAxis({ type: 'aux', aux: { e: [0, 1], s: -1 } }), 'x');
});

test('break view: the stretch taken out, the sides closed up to the gap, the true size kept', () => {
  const X0 = xform([5, 5], [0, 0], 0.5);
  const v = { breaks: [{ axis: 'x', a: -2, b: 2 }, { axis: 'x', a: 1, b: 3 }], breakGap: 0.25 };
  assert.deepEqual(cleanBreaks(v.breaks).x, [[-2, 3]], 'overlapping stretches join');
  const X = viewXform(X0, { breaks: [{ axis: 'x', a: -2, b: 2 }], breakGap: 0.25 });
  // a point right of the break moves left by (4 in at 1/2 scale) - the gap; one left of it moves right; the middle stays
  const pa = X.P([-5, 0]), pb = X.P([5, 0]);
  near(pb[0] - pa[0], 0.5 * 10 - 0.5 * 4 + 0.25, 1e-9);
  nearV(X.U(pb), [5, 0], 1e-6);
  assert.equal(X.keep([0, 0]), false); assert.equal(X.keep([3, 0]), true);
  const lines = X.map([[-5, 0, 5, 0]]);
  assert.equal(lines.length, 2, 'a line across it is cut in two');
  const prims = breakLinePrims(X, [3, 4, 7, 6], 'jagged');
  assert.equal(prims.length, 2, 'a break line each side of the gap');
  assert.equal(viewXform(X0, {}), X0, 'a view with neither is mapped as it was');
});

test('crop view: only what is inside its outline; a circle\'s outline', () => {
  const X = viewXform(xform([5, 5], [0, 0], 1), { cropShape: { pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]] } });
  assert.equal(X.keep([0, 0]), true); assert.equal(X.keep([2, 0]), false);
  const out = X.map([[-3, 0, 3, 0]]);
  assert.equal(out.length, 1);
  nearV(out[0], [4, 5, 6, 5], 1e-9);
  const c = cropOutline('circle', [0, 0], [2, 0]);
  assert.equal(c.length, 48);
  assert.ok(inPoly(c, [1.9, 0]) && !inPoly(c, [2.1, 0]));
  const hatch = X.mapHatch([[-3, -3, 3, -3, 3, 3, -3, 3]]);
  assert.equal(hatch.length, 1); assert.equal(hatch[0].length, 8);
});

test('exploded view: trails from where each part goes to where it is drawn', () => {
  const fr = { d: [0, -1, 0], x: [1, 0, 0], y: [0, 0, 1] };
  const t = explodeTrails([{ id: 'a', center: [0, 5] }, { id: 'b', center: [1, 1] }], { a: [0, 0, 3] }, fr);
  assert.deepEqual(t, [[0, 2, 0, 5]]);
});

// ------------------------------------------------------------------ holes and the hole table
const HOLES = [
  { key: 'h:0', p: [1, 1, 0], d: [0, 0, 1], dia: 0.40625, through: true, depth: 0, kind: 'simple' },
  { key: 'h:1', p: [5, 1, 0], d: [0, 0, 1], dia: 0.40625, through: true, depth: 0, kind: 'simple' },
  { key: 'h:2', p: [3, 3, 0], d: [0, 0, 1], dia: 0.25, through: false, depth: 0.5, kind: 'simple', thread: { note: '5/16-18 UNC-2B', length: 0.4 } },
];
const TOPDATA = { frame: { d: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] }, bbox: [0, 0, 6, 4], circles: [{ c: [1, 1], r: 0.203125 }, { c: [5, 1], r: 0.203125 }, { c: [3, 3], r: 0.125 }] };

test('holes in a view: end on where the view drew their circles; from the side along their axis', () => {
  const top = viewHoles(HOLES, TOPDATA);
  assert.equal(top.length, 3);
  assert.ok(top.every((h) => h.endOn));
  assert.equal(viewHoles(HOLES, { ...TOPDATA, circles: [] }).length, 0, 'no circle drawn: a body the view leaves out');
  const front = viewHoles(HOLES, { frame: { d: [0, -1, 0], x: [1, 0, 0], y: [0, 0, 1] }, bbox: [0, 0, 6, 0.5] });
  assert.ok(front.length === 3 && front.every((h) => !h.endOn));
  assert.equal(holeAt(top, [1.19, 1], 0.05)?.key, 'h:0');
  assert.equal(holeAt(top, [2, 2], 0.05), null);
});

test('hole table: tagged by size (A1, A2, B1), X / Y from its origin, size, depth and thread', () => {
  const holes = viewHoles(HOLES, TOPDATA);
  const { rows, tags } = holeTableRows({ origin: [0, 0], group: true, places: 3 }, holes);
  assert.deepEqual(rows.map((r) => [r.tag, r.x, r.y, r.size, r.depth, r.thread]), [
    ['A1', '3.000', '3.000', 'Ø.250', '.500', '5/16-18 UNC-2B ↧.400'],
    ['B1', '1.000', '1.000', 'Ø.406', 'THRU', ''],
    ['B2', '5.000', '1.000', 'Ø.406', 'THRU', ''],
  ]);
  assert.equal(tags.length, 3);
  const flat = holeTableRows({ origin: [1, 1], group: false }, holes).rows;
  assert.deepEqual(flat.map((r) => [r.tag, r.x, r.y]), [['H1', '2.000', '2.000'], ['H2', '.000', '.000'], ['H3', '4.000', '.000']]);
});

test('fields: {PART NUMBER} and the others filled; unknown braces kept', () => {
  assert.equal(fillFields('PN {PART NUMBER} {MATERIAL} WT {MASS} {NOPE}', { 'PART NUMBER': 'BR-12', MATERIAL: 'A36 STEEL', MASS: massText(4.567) }), 'PN BR-12 A36 STEEL WT 4.57 LB {NOPE}');
  assert.ok(hasFields('X {DATE}')); assert.ok(!hasFields('X {DAT}')); assert.ok(!hasFields(null));
});

test('slot length: a dimension across two arcs measures over them, center to center, or between them', () => {
  const pts = { a: [0, 0], b: [3, 0] };
  const max = arcEnds({ kind: 'linear', orient: 'h', arcs: { mode: 'max', ra: 0.5, rb: 0.5 } }, pts);
  nearV(max.a, [-0.5, 0]); nearV(max.b, [3.5, 0]);
  const min = arcEnds({ kind: 'linear', orient: 'h', arcs: { mode: 'min', ra: 0.5, rb: 0.5 } }, pts);
  nearV(min.a, [0.5, 0]); nearV(min.b, [2.5, 0]);
  assert.equal(arcEnds({ kind: 'linear', arcs: { mode: 'center' } }, pts), pts);
});

// ------------------------------------------------------------------ on the sheet
function sheetWith() {
  const dw = newDrawing({ name: 'T' });
  const sh = dw.sheets[0];
  sh.views.push({ id: 'v1', type: 'base', orient: 'top', scale: 1, at: [6, 5] });
  sh.dims.push({ id: 'd1', kind: 'linear', view: 'v1', orient: 'h', a: { p: [0, 0] }, b: { p: [6, 0] }, off: [0, 2.5], tol: { kind: 'deviation', upper: 0.005, lower: -0.002 } });
  sh.dims.push({ id: 'f1', kind: 'fcf', view: 'v1', dim: 'd1', char: 'position', dia: true, tol: '.010', mods: ['M'], datums: [{ l: 'A' }], off: [0, 0] });
  sh.dims.push({ id: 'x1', kind: 'datum', view: 'v1', dim: 'd1', letter: 'A', off: [0, 0] });
  sh.dims.push({ id: 'w1', kind: 'weld', view: 'v1', off: [2, -3], ta: { p: [6, 4] }, arrow: { type: 'fillet', size: '1/4' }, dir: 'right' });
  sh.dims.push({ id: 'n1', kind: 'holenote', view: 'v1', hole: 'h:2', off: [-1, -2], places: 3, count: 'one' });
  sh.dims.push({ id: 'c1', kind: 'chamfer', view: 'v1', a: { p: [5.875, 4] }, b: { p: [6, 3.875] }, u1: [-1, 0], u2: [0, -1], off: [1, -2], form: 'dxa' });
  sh.notes.push({ id: 'n9', at: [1, 1], text: 'PART {PART NUMBER}' });
  sh.tables.push({ id: 't1', kind: 'holes', view: 'v1', origin: [0, 0], at: [1, 8], title: 'HOLE TABLE', group: true });
  return dw;
}
const curves = { visible: [[0, 0, 6, 0, 6, 4, 0, 4, 0, 0]], hidden: [], tangent: [], hatch: [] };
const dataFor = () => ({ views: new Map([['v1', { center: [3, 2], bbox: [0, 0, 6, 4], frame: TOPDATA.frame, circles: TOPDATA.circles, curves }]]), holes: new Map([['v1', viewHoles(HOLES, TOPDATA)]]), props: { 'PART NUMBER': 'BR-12' } });

test('buildSheet: the symbols drawn where they hang, a tolerance on its dimension, the hole table and its tags, fields filled', () => {
  const out = buildSheet(sheetWith(), 0, dataFor());
  assert.deepEqual(out.dims[0].text.tol, { kind: 'dev', up: '+.005', lo: '-.002' });
  const kinds = out.syms.map((s) => s.kind);
  for (const k of ['fcf', 'datum', 'weld', 'holenote', 'chamfer', 'holetags']) assert.ok(kinds.includes(k), `${k} drawn (${kinds})`);
  const hn = out.syms.find((s) => s.kind === 'holenote');
  assert.deepEqual(hn.prims.filter((p) => p.t === 'tx').map((p) => p.text), ['Ø', '.250', ' ', '.500', '5/16-18 UNC-2B', ' ', '.400'], 'its size, its depth mark and depth, its thread');
  assert.ok(hn.prims.some((p) => p.t === 'tx' && p.text === '5/16-18 UNC-2B'), 'the thread line');
  const ch = out.syms.find((s) => s.kind === 'chamfer');
  assert.ok(ch.prims.some((p) => p.t === 'tx' && p.text === '1/8 X 45°'), 'the chamfer note');
  const t = out.tables.find((x) => x.id === 't1');
  assert.equal(t.rows.length, 3);
  assert.equal(out.notes.find((n) => n.id === 'n9').text, 'PART BR-12');
  // the frame sits under the dimension's words
  const fcf = out.syms.find((s) => s.kind === 'fcf');
  assert.ok(fcf.bbox[1] > out.dims[0].at[1], 'below the dimension line');
  // a frame whose dimension is gone is not drawn
  const dw = sheetWith();
  dw.sheets[0].dims = dw.sheets[0].dims.filter((d) => d.id !== 'd1');
  assert.ok(!buildSheet(dw, 0, dataFor()).syms.some((s) => s.kind === 'fcf'));
});

test('the SVG and the DXF carry them (SYMBOLS, WELDS, the tolerance\'s words); a sheet saved and read back draws the same', () => {
  const dw = sheetWith();
  const out = buildSheet(dw, 0, dataFor());
  const svg = renderSheetSVG(out);
  for (const k of ['fcf', 'weld', 'holenote', 'datum', 'chamfer']) assert.ok(svg.includes(`data-sym="${k}"`), `the SVG draws the ${k}`);
  assert.ok(svg.includes('>+.005<') && svg.includes('>-.002<'), 'the deviation stacked after the number');
  const d = readDXF(sheetToDXF(out));
  const on = (layer) => d.entities.filter((e) => e.layer === layer);
  assert.ok(on('SYMBOLS').length > 5, 'the frame and datum on SYMBOLS');
  assert.ok(on('WELDS').some((e) => e.type === 'text' && e.text === '1/4'), 'the weld\'s size on WELDS');
  assert.ok(on('DIMTEXT').some((e) => e.type === 'text' && e.text === '+.005'), 'the tolerance as its own words');
  assert.ok(on('NOTES').some((e) => e.type === 'text' && e.text === '1/8 X 45°'), 'the chamfer note');
  // saved (JSON) and read back
  const again = JSON.parse(JSON.stringify(dw));
  assert.equal(renderSheetSVG(buildSheet(again, 0, dataFor())), svg);
});

// ------------------------------------------------------------------ the kernel: hole places, an exploded projection
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };

test('kernel: the hole feature hands back each hole\'s place and sizes; the plate is cut and valid', async () => {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'b', type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w: 6, l: 4, h: 0.5, op: 'new' } });
  const st = await handlers.evalFeature({ index: 1, feature: { id: 'h', type: 'hole', points: [{ p: [1, 1, 0.5], d: [0, 0, -1] }, { p: [5, 1, 0.5], d: [0, 0, -1] }], kind: 'counterbore', through: true, dia: 0.28125, depth: 0, cbDia: 0.4375, cbDepth: 0.25 } });
  const holes = st.result?.holes;
  assert.equal(holes?.length, 2);
  assert.deepEqual(holes[0].p, [1, 1, 0.5]); assert.deepEqual(holes[0].d, [0, 0, -1]);
  assert.equal(holes[0].kind, 'counterbore'); near(holes[0].cbDia, 0.4375); assert.equal(holes[0].through, true);
  const mp = handlers.massProps({ index: 1, bodyId: 'b' });
  const want = 6 * 4 * 0.5 - 2 * (Math.PI * 0.140625 ** 2 * 0.25 + Math.PI * 0.21875 ** 2 * 0.25);
  near(mp.volume, want, 1e-6);
  assert.equal(handlers.checkBody({ index: 1, bodyId: 'b' }).valid, true);
});

test('kernel: an exploded projection draws each body moved by its offset; the bodies themselves stay', async () => {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'a', type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w: 2, l: 2, h: 1, op: 'new' } });
  await handlers.evalFeature({ index: 1, feature: { id: 'c', type: 'primitive', shape: 'box', frame: { ...XY, o: [0, 0, 1] }, p0: [0, 0], w: 2, l: 2, h: 1, op: 'new' } });
  const FRONT = { dir: [0, -1, 0], x: [1, 0, 0] };
  const put = handlers.projectView({ index: 1, ...FRONT, tol: 0.01 });
  const apart = handlers.projectView({ index: 1, ...FRONT, tol: 0.01, offsets: { c: [0, 0, 3] } });
  near(put.bbox[3] - put.bbox[1], 2, 1e-6);
  near(apart.bbox[3] - apart.bbox[1], 5, 1e-6);
  const again = handlers.projectView({ index: 1, ...FRONT, tol: 0.01 });
  near(again.bbox[3] - again.bbox[1], 2, 1e-6);
});
