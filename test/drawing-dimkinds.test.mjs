// The dimensions of update D4 (0.80.0): an ordinate (DIMORDINATE), an arc length (DIMARC), a jog in a
// dimension line (DIMJOGLINE) and the breaks of Dimension Break (DIMBREAK) - laid out, measured, built onto the sheet,
// and, on a duct plan, following the duct. Made-up drawings and takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutDim, cutSegment } from '../src/drawings/render.js';
import { newDrawing, buildSheet, measureDim, anchorPoints, arcOfDim, dimDisplay } from '../src/drawings/model.js';
import { gapsOf, sheetObstacles, BREAK_SIZE } from '../src/drawings/dimbreak.js';
import { ductArcs, elbowArc, resolvePlanDims } from '../src/drawings/plandims.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} != ${b}`);
const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (runs) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], runs }, { standards: STD });
const TURN = (w = 24) => ({ id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 20]], sizes: [[w, 14], [w, 14]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } });

test('an ordinate: its leader square out from the point, a jog over to where its words go, no arrows', () => {
  const L = layoutDim({ kind: 'ordinate', p: [2, 3], at: [2, 1.5], axis: 'x', text: '10' });
  assert.equal(L.legs.length, 1, 'in line: one straight leader');
  near(L.legs[0][1], 3 - 1 / 16); near(L.legs[0][3], 1.5);
  assert.equal(L.arrows.length, 0);
  assert.equal(L.text.angle, -90, 'an x ordinate\'s words read up its leader');
  const J = layoutDim({ kind: 'ordinate', p: [2, 3], at: [2.3, 1.5], axis: 'x', text: '10' });
  assert.equal(J.legs.length, 3, 'out of line: square out, the slant, square on');
  near(J.legs[0][0], 2); near(J.legs[2][0], 2.3); near(J.legs[2][3], 1.5);
  const Y = layoutDim({ kind: 'ordinate', p: [2, 3], at: [0.5, 3], axis: 'y', text: '4' });
  assert.equal(Y.text.angle, 0); assert.equal(Y.text.anchor, 'end', 'a y ordinate out to the left: its words end at the leader');
  assert.ok(Y.segments.every((s) => s.role === 'leader'));
});

test('an arc length: extension lines square to a 90-degree arc\'s middle, along the radii past 90; the arc mark', () => {
  const arc = { c: [5, 5], r: 1, a0: -Math.PI / 2, da: Math.PI / 2 };
  const L = layoutDim({ kind: 'arclen', arc, at: [5.9, 4.1], text: '1\'-7"' });
  assert.equal(L.ext.length, 2);
  const m = [Math.SQRT1_2, -Math.SQRT1_2];
  for (const e of L.ext) {
    const d = [e[2] - e[0], e[3] - e[1]], l = Math.hypot(...d);
    near(Math.abs((d[0] * m[0] + d[1] * m[1]) / l), 1, 1e-9);
  }
  near(L.arc.r, Math.hypot(0.9, 0.9), 1e-9);
  assert.ok(L.sym && L.sym.r > 0, 'the arc mark before the words');
  assert.equal(L.arrows.length, 2);
  const wide = layoutDim({ kind: 'arclen', arc: { c: [5, 5], r: 1, a0: 0, da: Math.PI }, at: [5, 6.6], text: '3"' });
  for (const e of wide.ext) {
    const u = [e[0] - 5, e[1] - 5], v = [e[2] - e[0], e[3] - e[1]];
    near(Math.abs(u[0] * v[1] - u[1] * v[0]), 0, 1e-9); // along the radius
  }
  assert.equal(layoutDim({ kind: 'arclen', arc, at: [5.9, 4.1], text: '3"', sym: 'none' }).sym, null);
  const above = layoutDim({ kind: 'arclen', arc, at: [5.9, 4.1], text: '3"', sym: 'above' });
  assert.ok(above.sym && above.bbox, 'over the words');
  assert.equal(layoutDim({ kind: 'arclen', arc: { ...arc, da: 0 }, at: [6, 4], text: '0' }), null);
});

test('a jog in a dimension line, and gaps cut out of a dimension\'s lines', () => {
  const J = layoutDim({ kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, -0.5], text: '4\'-0"', jog: 0.3 });
  assert.equal(J.dimParts.length, 5);
  near(J.dimParts[0][0], 0); near(J.dimParts[4][2], 4);
  assert.ok(J.segments.filter((s) => s.role === 'dim').length === 5);
  assert.deepEqual(cutSegment([0, 0, 10, 0], [[0.4, 0.6], [0.5, 0.7]]), [[0, 0, 4, 0], [7, 0, 10, 0]]);
  const B = layoutDim({ kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, -0.5], text: '4', gaps: [{ role: 'ext', i: 1, t0: 0.4, t1: 0.6 }, { role: 'dim', i: 0, t0: 0.2, t1: 0.25 }] });
  assert.equal(B.ext.length, 3); assert.equal(B.dimParts.length, 2);
  near(B.dimLine[0], 0); near(B.dimLine[2], 4); // (the whole line still says where the dimension is)
});

test('measured: an ordinate across or up from its origin; an arc\'s length, or the part of it measured', () => {
  assert.equal(measureDim({ kind: 'ordinate', axis: 'x' }, { a: [130, 40], o: [10, 0] }), 120);
  assert.equal(measureDim({ kind: 'ordinate', axis: 'y' }, { a: [130, 40], o: [10, 0] }), 40);
  assert.ok(Number.isNaN(measureDim({ kind: 'ordinate', axis: 'x' }, { a: [1, 1] })));
  const dm = { kind: 'arclen', arc: { c: [0, 0], r: 24, a0: 0, da: Math.PI / 2 } };
  near(measureDim(dm, anchorPoints(dm)), 12 * Math.PI);
  const part = { ...dm, part: [0.5, 0.25] };
  near(arcOfDim(part).a0, Math.PI / 8); near(arcOfDim(part).da, Math.PI / 8);
  near(measureDim(part, anchorPoints(part)), 3 * Math.PI);
  assert.equal(dimDisplay({ kind: 'ordinate' }, 0).whole, '0', 'its origin reads 0');
});

test('the sheet: an ordinate and an arc length on the paper, the arc turning the other way; breaks where a line crosses', () => {
  const d = newDrawing({ title: 'Made-up' });
  const sh = d.sheets[0];
  sh.views.push({ id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [5, 6] });
  sh.dims.push({ id: 'o1', kind: 'ordinate', view: 'f', axis: 'x', o: { p: [-20, -10] }, a: { p: [10, -10] }, off: [1, -3] });
  sh.dims.push({ id: 'r1', kind: 'arclen', view: 'f', arc: { c: [0, 0], r: 10, a0: 0, da: Math.PI / 2 }, off: [1.2, -1.2], sym: 'above' });
  // a horizontal line under the views' frame, and a dimension whose extension lines cross it
  sh.dims.push({ id: 'b1', kind: 'linear', view: 'f', orient: 'h', a: { p: [-15, 5] }, b: { p: [15, 5] }, off: [0, -3], brk: { size: 0.125 } });
  const rect = [-20, -10, 20, -10, 20, 10, -20, 10, -20, -10];
  const cross = [-30, 20, 30, 20];
  const views = new Map([['f', { center: [0, 0], curves: { visible: [rect, cross], hidden: [], tangent: [], hatch: [], bend: [] } }]]);
  const m = buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
  const o1 = m.dims.find((x) => x.id === 'o1');
  assert.equal(o1.kind, 'ordinate'); assert.equal(o1.axis, 'x');
  assert.deepEqual(o1.p, [6, 7]); assert.deepEqual(o1.o, [3, 7]);
  assert.equal(o1.text.whole, '30', '30 inches from its origin (the drawing\'s style: bare inches)');
  const r1 = m.dims.find((x) => x.id === 'r1');
  near(r1.arc.r, 1); near(r1.arc.da, -Math.PI / 2, 1e-12); assert.equal(r1.sym, 'above');
  assert.ok(layoutDim(r1), 'it lays out');
  const b1 = m.dims.find((x) => x.id === 'b1');
  assert.ok(Array.isArray(b1.gaps) && b1.gaps.length >= 2, `its extension lines broken where the line crosses (${JSON.stringify(b1.gaps)})`);
  const L = layoutDim(b1);
  assert.ok(L.ext.length >= 4, 'each extension line in two pieces');
  const plain = buildSheet({ ...d, sheets: [{ ...sh, dims: sh.dims.map((x) => ({ ...x, brk: undefined })) }] }, 0, { views, items: new Map(), parts: new Map() });
  assert.equal(plain.dims.find((x) => x.id === 'b1').gaps, undefined, 'no breaks unless asked');
});

test('Dimension Break: a gap the break size wide where a line crosses, through a word\'s box and past it; not by itself', () => {
  const L = layoutDim({ kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, -1], text: '4' });
  const obs = { segs: [{ id: 'x', s: [-1, -0.5, 5, -0.5] }, { id: 'me', s: [-1, -0.6, 5, -0.6] }], polys: [] };
  const g = gapsOf(L, obs, BREAK_SIZE, 'me');
  assert.equal(g.length, 2, 'both extension lines, once each');
  for (const x of g) {
    const s = L.ext[x.i], len = Math.hypot(s[2] - s[0], s[3] - s[1]);
    near((x.t1 - x.t0) * len, BREAK_SIZE, 1e-9);
  }
  const box = { segs: [], polys: [{ id: 'w', pts: [[1.5, -1.2], [2.5, -1.2], [2.5, -0.8], [1.5, -0.8]] }] };
  const gb = gapsOf(L, box, 0.1);
  assert.equal(gb.length, 1); assert.equal(gb[0].role, 'dim');
  near(gb[0].t0 * 4, 1.45, 1e-9); near(gb[0].t1 * 4, 2.55, 1e-9);
  const o = sheetObstacles({ views: [{ id: 'v', curves: { visible: [[0, 0, 1, 0]], back: [[0, 1, 1, 1]] } }], dims: [], notes: [], balloons: [] });
  assert.equal(o.segs.length, 1, 'not by the background\'s lines');
});

test('on a duct plan: a radius elbow\'s arcs, followed when the duct is resized; an ordinate lost with its run', () => {
  const job = jobOf([TURN(24)]);
  const pieces = buildModel(job, { standards: STD }).pieces;
  const arcs = ductArcs(job, pieces);
  assert.deepEqual(arcs.map((a) => a.ref.side), ['c', 'in', 'out']);
  const c = arcs[0];
  near(c.r, 24); near(c.da, Math.PI / 2); assert.equal(c.ref.vtx.i, 1);
  const dm = { id: 'a1', kind: 'arclen', view: 'p', a: JSON.parse(JSON.stringify(arcs[2].ref)), arc: { c: arcs[2].c, r: arcs[2].r, a0: arcs[2].a0, da: arcs[2].da } };
  // the duct made 30 wide: its elbow's heel goes out with it
  const job2 = jobOf([TURN(30)]);
  const pieces2 = buildModel(job2, { standards: STD }).pieces;
  const A2 = elbowArc(dm.a, job2, pieces2);
  near(A2.r, pieces2.find((p) => p.kind === 'elbow').R + 15);
  const lost = resolvePlanDims([dm], job2, pieces2);
  assert.equal(lost.size, 0); near(dm.arc.r, A2.r);
  const od = { id: 'o', kind: 'ordinate', view: 'p', axis: 'x', o: { p: [0, 0], vtx: { run: 'M', i: 0 } }, a: { p: [240, 0], vtx: { run: 'M', i: 1 } } };
  assert.equal(resolvePlanDims([od], job2, pieces2).size, 0);
  const other = jobOf([{ ...TURN(24), id: 'N' }]);
  assert.equal(resolvePlanDims([od], other, buildModel(other, { standards: STD }).pieces).has('o'), true, 'its run gone: lost, where it was');
});
