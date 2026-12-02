// The DXF clean-up (src/io/overkill.js) and the layer convention of the flat DXFs (src/sheet/flat.js flatToDXFReport,
// src/ui/ductFlats.js blanksToDXFReport): OUTER_PROFILES / INTERIOR_PROFILES / BEND_UP / BEND_DOWN / ETCH / TEXT with
// AlmostCAM's names and colours (its ductlib/dxf_layers.py, branch feat/d-paper), cleaned before writing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { overkill, overkillWords, collinearOverlap } from '../src/io/overkill.js';
import { readDXF } from '../src/io/dxf.js';
import { flatToDXFReport, flatToDXF, markPoint } from '../src/sheet/flat.js';
import { blanksToDXFReport } from '../src/ui/ductFlats.js';
import { STANDARDS } from '../src/sheet/rules.js';

// AlmostCAM's table, copied by hand from its DXF-LAYERS.md (role -> name, ACI colour): the two programs must agree
const CAM_CONVENTION = { cut_outer: ['OUTER_PROFILES', 7], cut_inner: ['INTERIOR_PROFILES', 1], bend_up: ['BEND_UP', 3], bend_down: ['BEND_DOWN', 5], etch: ['ETCH', 6], text: ['TEXT', 2] };
const OUR_KEYS = { cut_outer: 'outer', cut_inner: 'inner', bend_up: 'bendUp', bend_down: 'bendDown', etch: 'etch', text: 'text' };

test('layer table: the same names and colours as AlmostCAM for every shared role', () => {
  for (const [role, [name, color]] of Object.entries(CAM_CONVENTION)) {
    const l = STANDARDS.dxf.layers[OUR_KEYS[role]];
    assert.ok(l, `role ${role} has a layer`);
    assert.equal(l.name, name, role);
    assert.equal(l.color, color, `${role} colour`);
  }
});

test('overkill: zero-length lines, arcs and polyline points go', () => {
  const r = overkill([
    { type: 'LINE', layer: 'A', a: [0, 0], b: [0, 0.0001] },
    { type: 'LINE', layer: 'A', a: [0, 0], b: [1, 0] },
    { type: 'ARC', layer: 'A', c: [0, 0], r: 1, start: 10, end: 10.00001 },
    { type: 'POLYLINE', layer: 'A', pts: [[0, 0], [0, 0], [2, 0], [2, 2]], closed: false },
    { type: 'CIRCLE', layer: 'A', c: [5, 5], r: 0 },
  ]);
  assert.equal(r.report.zero, 4); // the line, the arc, the repeated point, the circle
  assert.equal(r.entities.length, 2);
  assert.deepEqual(r.entities[1].pts, [[0, 0], [2, 0], [2, 2]]);
});

test('overkill: duplicates on one layer go either way round; another layer keeps its own and is a shared edge', () => {
  const r = overkill([
    { type: 'LINE', layer: 'CUT', a: [0, 0], b: [4, 0] },
    { type: 'LINE', layer: 'CUT', a: [4, 0.0002], b: [0, 0] },
    { type: 'LINE', layer: 'BEND', a: [0, 0], b: [4, 0] },
    { type: 'CIRCLE', layer: 'CUT', c: [1, 1], r: 0.25 },
    { type: 'CIRCLE', layer: 'CUT', c: [1, 1.0001], r: 0.25 },
    { type: 'ARC', layer: 'CUT', c: [1, 1], r: 0.25, start: 0, end: 90 }, // on the circle: drawn twice
  ]);
  assert.equal(r.report.duplicate, 3);
  assert.equal(r.entities.filter((e) => e.layer === 'CUT').length, 2);
  assert.equal(r.report.shared.length, 1);
  assert.deepEqual(r.report.shared[0].layers, ['CUT', 'BEND']);
  assert.ok(Math.abs(r.report.shared[0].length - 4) < 1e-9);
});

test('overkill: a collinear overlap on one contour is trimmed to what is new; on another contour it is reported only', () => {
  const r = overkill([
    { type: 'LINE', layer: 'CUT', contour: 'a', a: [0, 0], b: [4, 0] },
    { type: 'LINE', layer: 'CUT', contour: 'a', a: [3, 0], b: [6, 0] }, // 1" already cut
    { type: 'LINE', layer: 'CUT', contour: 'a', a: [1, 0], b: [2, 0] }, // all of it already cut: gone
    { type: 'LINE', layer: 'CUT', contour: 'b', a: [5, 0], b: [8, 0] }, // another contour: 1" shared, left
  ]);
  assert.equal(r.report.overlap, 2);
  const cut = r.entities.filter((e) => e.type === 'LINE');
  assert.equal(cut.length, 3);
  assert.deepEqual(cut[1].a.map((v) => +v.toFixed(9)), [4, 0]);
  assert.deepEqual(cut[1].b.map((v) => +v.toFixed(9)), [6, 0]);
  assert.equal(r.report.shared.length, 1);
  assert.ok(Math.abs(r.report.shared[0].length - 1) < 1e-9);
  assert.ok(r.entities.every((e) => !('contour' in e)), 'the contour keys are not written');
});

test('overkill: an arc partly on an earlier arc of the same circle keeps only its new part', () => {
  const r = overkill([
    { type: 'ARC', layer: 'CUT', c: [0, 0], r: 2, start: 0, end: 90 },
    { type: 'ARC', layer: 'CUT', c: [0, 0], r: 2, start: 45, end: 180 },
    { type: 'ARC', layer: 'CUT', c: [0, 0], r: 2, start: 350, end: 20 }, // wraps past 0: 350..360 is new
  ]);
  assert.equal(r.report.overlap, 2);
  const arcs = r.entities.map((e) => [Math.round(e.start), Math.round(e.end)]);
  assert.deepEqual(arcs, [[0, 90], [90, 180], [350, 0]]);
});

test('overkill: text, points and polylines on their own pass through', () => {
  const ents = [
    { type: 'TEXT', layer: 'TEXT', p: [0, 0], h: 0.25, text: 'A' },
    { type: 'TEXT', layer: 'TEXT', p: [0, 0], h: 0.25, text: 'A' },
    { type: 'POINT', layer: 'P', p: [1, 1] },
    { type: 'POLYLINE', layer: 'CUT', pts: [[0, 0], [1, 0], [1, 1]], closed: true },
  ];
  const r = overkill(ents);
  assert.equal(r.entities.length, 4);
  assert.equal(r.report.removed, 0);
  assert.equal(overkillWords(r.report), '');
});

test('collinearOverlap: parallel lines apart by more than the tolerance do not overlap', () => {
  assert.equal(collinearOverlap({ a: [0, 0], b: [4, 0] }, { a: [0, 0.01], b: [4, 0.01] }, 0.0005), 0);
  assert.ok(Math.abs(collinearOverlap({ a: [0, 0], b: [4, 0] }, { a: [2, 0], b: [9, 0] }, 0.0005) - 2) < 1e-12);
});

test('overkillWords: what was cleaned up and what is cut twice, in plain words', () => {
  const w = overkillWords({ zero: 1, duplicate: 2, overlap: 1, shared: [{ layers: ['A', 'B'], length: 1.5 }] }, (v) => `${v}"`);
  assert.equal(w, 'Cleaned up: 2 duplicate lines, 1 overlapping line trimmed, 1 zero-length piece. 1 shared edge (1.5") cut twice — left as drawn');
});

// a 10 x 6 blank with its bottom edge drawn twice (the kernel's sliver), a hole and a bend
const FLAT = {
  outer: [
    { type: 'line', a: [0, 0], b: [10, 0] },
    { type: 'line', a: [10, 0], b: [0, 0] },
    { type: 'line', a: [0, 0], b: [10, 0] },
    { type: 'line', a: [10, 0], b: [10, 6] },
    { type: 'line', a: [10, 6], b: [0, 6] },
    { type: 'line', a: [0, 6], b: [0, 0] },
    { type: 'line', a: [0, 6], b: [0, 6.00001] },
  ],
  holes: [[{ type: 'arc', c: [2, 3], r: 0.5, a0: 0, a1: Math.PI * 2 }]],
  bends: [{ up: true, angle: 90, radius: 0.03, center: [[0, 4], [10, 4]], start: [[0, 3.9], [10, 3.9]], end: [[0, 4.1], [10, 4.1]] }],
  size: { w: 10, h: 6 },
};

const byLayer = (dxf) => {
  const d = readDXF(dxf);
  const m = {};
  for (const e of d.entities) (m[e.layer] ||= []).push(e);
  return { d, m };
};

test('flat DXF: cleaned before writing, the part mark on ETCH inside the metal, scribe ticks on ETCH, notes on TEXT', () => {
  const { text, report } = flatToDXFReport(FLAT, { align: false, origin: 'min', bends: true, notes: true, mark: 'P-12', bendMarks: true, label: 'P-12 16 ga' });
  assert.equal(report.duplicate, 2); // the bottom edge twice more
  assert.equal(report.zero, 1);
  const { d, m } = byLayer(text);
  assert.equal(m.OUTER_PROFILES.length, 4);
  assert.equal(m.INTERIOR_PROFILES.length, 1);
  assert.equal(m.BEND_UP.length, 1);
  const etchText = m.ETCH.filter((e) => e.type === 'text');
  const ticks = m.ETCH.filter((e) => e.type === 'line');
  assert.equal(etchText.length, 1);
  assert.equal(etchText[0].text, 'P-12');
  assert.equal(ticks.length, 2);
  for (const t of ticks) assert.ok(Math.abs(Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) - STANDARDS.dxf.etch.bendMarkLength) < 1e-6);
  // the mark sits on the metal, clear of the hole
  const p = etchText[0].p;
  assert.ok(p[0] > 0 && p[0] < 10 && p[1] > 0 && p[1] < 6);
  assert.ok(Math.hypot(p[0] - 2, p[1] - 3) > 0.5);
  const texts = m.TEXT.map((e) => e.text);
  assert.ok(texts.some((t) => /^UP 90/.test(t)));
  assert.ok(texts.includes('P-12 16 ga'));
  for (const n of ['OUTER_PROFILES', 'INTERIOR_PROFILES', 'BEND_UP', 'BEND_DOWN', 'ETCH', 'TEXT']) assert.ok(d.layers.includes(n), `layer ${n} declared`);
  assert.equal(d.layerInfo?.ETCH?.color ?? 6, 6);
});

test('flat DXF: with the marks off nothing is written on ETCH; flatToDXF is the same text', () => {
  const opts = { align: false, origin: 'min', bends: true };
  const { text } = flatToDXFReport(FLAT, opts);
  assert.equal(flatToDXF(FLAT, opts), text);
  const { m } = byLayer(text);
  assert.equal(m.ETCH, undefined);
});

test('markPoint: inside an L-shaped blank, never in its notch', () => {
  const L = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10]];
  const p = markPoint(L);
  const inNotch = p[0] > 2 && p[1] > 2;
  assert.ok(!inNotch && p[0] > 0 && p[1] > 0);
});

test('duct blanks DXF: outlines on OUTER_PROFILES, folds on BEND_UP, names on TEXT, the part mark on ETCH when asked', () => {
  const blanks = [
    { name: 'Wrapper', W: 20, H: 10, pts: [[0, 0], [20, 0], [20, 10], [0, 10]], bends: [[5, 0, 5, 10], [5, 0, 5, 10]] },
    { name: 'Cheek', W: 8, H: 8, pts: [[0, 0], [8, 0], [8, 8], [0, 8]], bends: [] },
  ];
  const { text, report } = blanksToDXFReport(blanks, { mark: true });
  assert.equal(report.duplicate, 1); // the fold line drawn twice
  const { m } = byLayer(text);
  assert.equal(m.OUTER_PROFILES.length, 2);
  assert.equal(m.BEND_UP.length, 1);
  assert.deepEqual(m.ETCH.map((e) => e.text), ['Wrapper', 'Cheek']);
  assert.equal(m.TEXT.length, 2);
  assert.equal(m.PIECES, undefined);
});

// ---------------------------------------------------------------- the drawing sheet, the SHOP post, what is read back
import { sheetToDXF, sheetToDXFReport } from '../src/drawings/dxf.js';
import { writeProgram, cleanParts } from '../src/shop/post.js';
import { entitiesToCurves, isNonCutLayer, NON_CUT_LAYERS } from '../src/io/dxf.js';

test('drawing DXF: a line drawn twice on a layer is written once; partial overlaps (marks) and a hidden line under a visible one stay', () => {
  const sheet = { w: 17, h: 11, views: [{ curves: { visible: [[1, 1, 5, 1], [5, 1, 1, 1], [1, 1, 3, 1, 3, 2], [2, 2, 2, 2]], hidden: [[1, 1, 5, 1]] } }] };
  const { text, report } = sheetToDXFReport(sheet, { include: { border: false, title: false } });
  assert.equal(report.duplicate, 1, 'the same line backwards');
  assert.equal(report.overlap, 0, 'a partial overlap is kept on a drawing');
  assert.equal(report.shared.length, 0, 'not looked for on a drawing');
  const d = readDXF(text);
  const vis = d.entities.filter((e) => e.layer === 'VISIBLE');
  assert.equal(vis.filter((e) => e.type === 'line' && Math.abs(e.a[1] - e.b[1]) < 1e-9 && Math.abs(Math.abs(e.b[0] - e.a[0]) - 4) < 1e-9).length, 1);
  assert.equal(d.entities.filter((e) => e.layer === 'HIDDEN').length, 1, 'the hidden line under it stays');
  assert.equal(sheetToDXF(sheet, { include: { border: false, title: false } }), text, 'sheetToDXF is the same text');
  const raw = sheetToDXFReport(sheet, { include: { border: false, title: false }, clean: false });
  assert.equal(raw.report, null);
  assert.ok(readDXF(raw.text).entities.filter((e) => e.layer === 'VISIBLE').length > vis.length);
});

test('overkill stays quick on a drawing-sized list (5000 lines)', () => {
  const ents = [];
  for (let i = 0; i < 5000; i++) ents.push({ type: 'LINE', layer: 'VISIBLE', a: [(i % 100) * 0.3, Math.floor(i / 100) * 0.3], b: [(i % 100) * 0.3 + 0.2, Math.floor(i / 100) * 0.3] });
  ents.push({ ...ents[42] });
  const t0 = Date.now();
  const r = overkill(ents, { shared: false, overlap: false });
  assert.equal(r.report.duplicate, 1);
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});

test('SHOP post: a hole drawn twice (or on the outline) is cut once, said in the program; points along a straight edge go', () => {
  const sq = [[0, 0], [10, 0], [10, 6], [0, 6]];
  const hole = [[2, 2], [4, 2], [4, 4], [2, 4]];
  const parts = [{ name: 'P', outer: [[0, 0], [5, 0], [10, 0], [10, 6], [0, 6]], holes: [hole, [...hole].reverse(), [[4, 4], [2, 4], [2, 2], [4, 2]], sq, { circle: [7, 3, 1] }, { circle: [7, 3, 1] }] }];
  const { parts: clean, removed } = cleanParts(parts);
  assert.equal(removed, 4, 'the same hole backwards and from another corner, the outline as a hole, the second circle');
  assert.equal(clean[0].holes.length, 2);
  const prog = writeProgram(parts, { sheet: { w: 120, h: 48 } }).split('\n');
  assert.equal(prog[1], '(clean-up: 4 holes drawn twice cut once)');
  assert.equal(prog.filter((l) => l === 'M03').length, 3 + 1, 'a square hole, a circle, the outline, the separation cut');
  assert.ok(!prog.includes('G01X5.000Y0.000'), 'the point along the bottom edge is not a move of its own');
});

test('a DXF read back: lines on ETCH, TEXT and the bend layers are guides, not cuts', () => {
  assert.deepEqual([...NON_CUT_LAYERS], ['ETCH', 'TEXT', 'BEND_UP', 'BEND_DOWN', 'BEND_EXTENTS', 'CONSTRUCTION']);
  for (const k of ['etch', 'text', 'bendUp', 'bendDown', 'extents']) assert.ok(isNonCutLayer(STANDARDS.dxf.layers[k].name), k);
  for (const k of ['outer', 'inner']) assert.ok(!isNonCutLayer(STANDARDS.dxf.layers[k].name), k);
  assert.ok(isNonCutLayer('bend'), 'any BEND layer, any case');
  const curves = entitiesToCurves([
    { type: 'line', layer: 'OUTER_PROFILES', a: [0, 0], b: [1, 0] },
    { type: 'line', layer: 'ETCH', a: [0, 0], b: [0, 1] },
    { type: 'circle', layer: 'TEXT', c: [0, 0], r: 1 },
    { type: 'polyline', layer: 'BEND_UP', pts: [[0, 0], [1, 1]] },
  ], { explode: true });
  assert.deepEqual(curves.map((c) => c.cut), [true, false, false, false]);
});

test('Insert DXF: the guides come into the sketch as construction lines, the cut lines as lines', async () => {
  const { addCurvesToSketch } = await import('../src/sketch/insert.js');
  const { newSketchData } = await import('../src/sketch/model.js');
  const sk = newSketchData();
  const curves = entitiesToCurves([
    { type: 'line', layer: 'OUTER_PROFILES', a: [0, 0], b: [4, 0] },
    { type: 'line', layer: 'ETCH', a: [1, 1], b: [2, 1] },
    { type: 'arc', layer: 'BEND_DOWN', c: [0, 0], r: 1, a0: 0, a1: 1 },
  ]);
  assert.deepEqual(addCurvesToSketch(sk, curves), { guides: 2 });
  const lines = Object.values(sk.ents).filter((e) => e.t === 'line' || e.t === 'arc');
  assert.deepEqual(lines.map((e) => e.cons), [false, true, true]);
});

test('SHOP post: points left out of a fine curve stay within 0.0005" of the drawn loop (each chord against the original points)', async () => {
  const { straightenLoop } = await import('../src/shop/post.js');
  for (const [r, n] of [[0.4, 360], [3, 720], [12, 720], [40, 2000]]) {
    const orig = Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
    const kept = straightenLoop(orig);
    let worst = 0;
    for (const p of orig) {
      let best = Infinity;
      for (let i = 0; i < kept.length; i++) {
        const a = kept[i], b = kept[(i + 1) % kept.length];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
        const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
        best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
      }
      worst = Math.max(worst, best);
    }
    assert.ok(worst <= 5e-4 + 1e-12, `r ${r}, ${n} points: ${worst}`);
    assert.ok(kept.length < n || r < 1, `r ${r}: ${kept.length} of ${n} kept`);
  }
  assert.deepEqual(straightenLoop([[0, 0], [5, 0], [10, 0], [10, 3], [10, 6], [0, 6]]), [[0, 0], [10, 0], [10, 6], [0, 6]]);
});
