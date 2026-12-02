// The drawing cue (src/core/linecue.js, 0.108.0): the level / plumb colours, the run-on, the symbols, the angle arc and the
// length dimension, the same in every program of the suite.
import test from 'node:test';
import { PDF_DIR } from './helpers/siblings.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { easeLevelPlumb, easePerpPar, levelPlumbOf, lineCue, typedDirection, cueSvg, CUE_COLORS, CUE_PX, GLYPH_ICONS } from '../src/core/linecue.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const nearP = (p, q, tol = 1e-9) => near(p[0], q[0], tol) && near(p[1], q[1], tol);

test('linecue: a pointer within 10 px of level or plumb (and 12 degrees) is eased onto it, the nearer of the two', () => {
  const k = 0.01; // 0.01 inch a pixel
  assert.deepEqual(easeLevelPlumb([0, 0], [3, 0.05], k), { b: [3, 0], kind: 'level' }, '5 px off level, 300 px long');
  assert.deepEqual(easeLevelPlumb([1, 1], [0.95, -2], k), { b: [1, -2], kind: 'plumb' }, 'down is plumb too');
  assert.equal(easeLevelPlumb([0, 0], [3, 0.2], k), null, '20 px off: free');
  assert.equal(easeLevelPlumb([0, 0], [0.3, 0.09], k), null, '9 px off a 30 px line is 17 degrees: not eased');
  assert.equal(easeLevelPlumb([0, 0], [0.08, 0], k), null, 'an 8 px line is not eased');
  assert.equal(easeLevelPlumb([0, 0], [0, 0], k), null);
  assert.deepEqual(easeLevelPlumb([0, 0], [-3, 0.05], k, { tolPx: 4 }), null, 'its own tolerance');
});

test('linecue: perpendicular or parallel to the line before, within 2 degrees', () => {
  const p = easePerpPar([0, 0], [0.03, 2], [1, 0]);
  assert.equal(p.kind, 'perp');
  assert.ok(nearP(p.b, [0, 2]));
  const q = easePerpPar([0, 0], [-4, 0.05], [2, 0]);
  assert.equal(q.kind, 'par');
  assert.ok(nearP(q.b, [-4, 0]));
  assert.equal(easePerpPar([0, 0], [1, 1], [1, 0]), null);
  assert.equal(easePerpPar([0, 0], [1, 1], null), null);
});

test('linecue: what a finished segment is', () => {
  assert.equal(levelPlumbOf([0, 0], [5, 0]), 'level');
  assert.equal(levelPlumbOf([0, 0], [0, -5]), 'plumb');
  assert.equal(levelPlumbOf([0, 0], [5, 0.1]), null);
  assert.equal(levelPlumbOf([0, 0], [0, 0]), null);
});

test('linecue: a level line is red, runs on to the edge of the view, and has the Horizontal symbol a third along, on the dimension\'s side', () => {
  const view = { min: [-10, -10], max: [10, 10] };
  const c = lineCue([0, 0], [4, 0], { kind: 'level', unitsPerPx: 0.01, view, dims: true });
  assert.equal(c.tint, CUE_COLORS.level);
  const run = c.lines.find((l) => l.role === 'run');
  assert.ok(run && run.dash && run.color === CUE_COLORS.level);
  assert.ok(nearP(run.pts[0], [4, 0]) && nearP(run.pts[1], [10, 0]), `to the view's edge: ${JSON.stringify(run.pts)}`);
  assert.equal(c.glyph.kind, 'horizontal');
  assert.ok(nearP(c.glyph.at, [4 / 3, CUE_PX.glyph * 0.01]), `the symbol a third along, above the line (the 0 sits past the end, below): ${c.glyph.at}`);
  assert.ok(c.angle.at[1] < 0 && c.angle.at[0] > 3.5, `the 0 past the end, under the line: ${c.angle.at}`);
  assert.equal(c.angle.value, 0);
  assert.ok(!c.lines.some((l) => l.role === 'arc'), 'no arc at 0 degrees');
  assert.ok(near(c.length.value, 4) && nearP(c.length.at, [2, CUE_PX.dimOffset * 0.01]), 'the length on its dimension, above');
  assert.equal(c.lines.filter((l) => l.role === 'ext').length, 2);
  assert.equal(c.lines.filter((l) => l.role === 'arrow').length, 2, 'the dimension\'s two arrowheads');
  assert.equal(GLYPH_ICONS[c.glyph.kind], 'c-horizontal');
});

test('linecue: a plumb line is green, its arc runs from the reference to it, and the dimension sits on the other side', () => {
  const c = lineCue([0, 0], [0, 3], { kind: 'plumb', unitsPerPx: 0.01, dims: true });
  assert.equal(c.tint, CUE_COLORS.plumb);
  const run = c.lines.find((l) => l.role === 'run');
  assert.ok(nearP(run.pts[1], [0, 3 + CUE_PX.run * 0.01]), 'with no view, a fixed length on');
  assert.equal(c.glyph.kind, 'vertical');
  assert.ok(nearP(c.glyph.at, [CUE_PX.glyph * 0.01, 1]), `the symbol a third along, on the arc's side, inside the arc: ${c.glyph.at}`);
  assert.ok(near(c.angle.value, 90) && c.angle.side === 1);
  const arc = c.lines.find((l) => l.role === 'arc');
  assert.ok(nearP(arc.pts[0], [3, 0]) && nearP(arc.pts.at(-1), [0, 3]), 'radius = the line\'s length, from the reference to the line');
  assert.ok(nearP(c.angle.at, [3 * Math.SQRT1_2, 3 * Math.SQRT1_2]), 'the angle on the arc\'s middle');
  assert.ok(c.length.at[0] < 0, 'the arc is on the +X side, the dimension on the -X side');
  assert.ok(c.lines.some((l) => l.role === 'ref'), 'the reference line');
});

test('linecue: the angle is the shorter way round (0 to 180), with the side the pointer is on', () => {
  const below = lineCue([0, 0], [Math.cos(-0.5), Math.sin(-0.5)], { unitsPerPx: 0.001, dims: true });
  assert.ok(near(below.angle.value, 0.5 * 180 / Math.PI, 1e-9) && below.angle.side === -1);
  assert.equal(below.tint, null, 'a free line keeps its own colour');
  assert.equal(below.glyph, null);
  assert.ok(below.length.at[1] < 0 && below.length.at[0] > 0, 'the arc above (between X and the line), the dimension below');
  const back = lineCue([0, 0], [-2, 0], { kind: 'level', unitsPerPx: 0.001, dims: true });
  assert.ok(near(back.angle.value, 180) && back.angle.side === 1, 'straight back: 180, the arc over the top');
  assert.ok(back.length.at[1] < 0, '... and the dimension under the line');
});

test('linecue: Y down (paper, a PDF page): the person\'s up, counter-clockwise and above', () => {
  const c = lineCue([0, 0], [0, -3], { kind: 'plumb', unitsPerPx: 0.01, dims: true, yDown: true, view: { min: [-5, -5], max: [5, 5] } });
  assert.ok(near(c.angle.value, 90) && c.angle.side === 1, 'up the page is 90, counter-clockwise');
  const run = c.lines.find((l) => l.role === 'run');
  assert.ok(nearP(run.pts[1], [0, -5]), `runs up to the top edge: ${run.pts[1]}`);
  const lvl = lineCue([0, 0], [3, 0], { kind: 'level', unitsPerPx: 0.01, dims: true, yDown: true });
  assert.ok(lvl.length.at[1] < 0, 'above a level line is smaller Y on paper');
});

test('linecue: the Perpendicular symbol sits in the corner with the line before; short lines carry only their colour', () => {
  const c = lineCue([0, 0], [0, 2], { kind: 'perp', unitsPerPx: 0.01, prev: [1, 0] });
  assert.equal(c.tint, null);
  assert.equal(c.glyph.kind, 'perpendicular');
  assert.ok(c.glyph.at[0] < 0 && c.glyph.at[1] > 0, `between back along the line before and this one: ${c.glyph.at}`);
  const par = lineCue([0, 0], [2, 2], { kind: 'par', unitsPerPx: 0.01 });
  assert.equal(par.glyph.kind, 'parallel');
  const short = lineCue([0, 0], [0.1, 0], { kind: 'level', unitsPerPx: 0.01, dims: true });
  assert.equal(short.tint, CUE_COLORS.level);
  assert.ok(short.lines.some((l) => l.role === 'run'));
  assert.equal(short.glyph, null);
  assert.equal(short.length, null);
  // with its length and angle shown, a line too short for the symbol and their boxes carries no symbol; without them it does
  const mid = lineCue([0, 0], [0, 0.4], { kind: 'plumb', unitsPerPx: 0.01, dims: true });
  assert.equal(mid.glyph, null, 'a 40 px line with its values: no symbol');
  assert.ok(mid.length && mid.angle, '... but its dimension and arc');
  assert.equal(lineCue([0, 0], [0, 0.4], { kind: 'plumb', unitsPerPx: 0.01 }).glyph.kind, 'vertical', 'a 40 px line with no values: the symbol');
  assert.equal(lineCue([0, 0], [0, 0.6], { kind: 'plumb', unitsPerPx: 0.01, dims: true }).glyph.kind, 'vertical', 'a 60 px line with its values: the symbol');
});

test('linecue: a typed angle goes on the side the pointer is on; negative or over 180 as typed', () => {
  assert.ok(nearP(typedDirection(30, 1), [Math.cos(Math.PI / 6), 0.5]));
  assert.ok(nearP(typedDirection(30, -1), [Math.cos(Math.PI / 6), -0.5]));
  assert.ok(nearP(typedDirection(-30, 1), [Math.cos(Math.PI / 6), -0.5]));
  assert.ok(nearP(typedDirection(270, 1), [0, -1]));
  assert.ok(nearP(typedDirection(90, 1, { yDown: true }), [0, -1]), 'on paper, up is -Y');
});

test('linecue: the SVG has the run-on dashed in the tint and the symbol in its chip', () => {
  const c = lineCue([0, 0], [4, 0], { kind: 'level', unitsPerPx: 0.01, dims: true, yDown: true });
  const s = cueSvg(c, { k: 0.01 });
  assert.match(s, /class="cue-run"[^>]*stroke="#e0533f"[^>]*stroke-dasharray="0\.06 0\.04"/);
  assert.match(s, /class="cue-dim"[^>]*stroke="#7a8794"/);
  assert.match(s, /<g class="cue-glyph" data-kind="horizontal"/);
});

test('linecue: AlmostPDF\'s copy is AlmostCAD\'s, word for word', { skip: !fs.existsSync(path.join(PDF_DIR, 'src', 'core')) && 'no AlmostPDF beside' }, () => {
  const pdfDir = PDF_DIR;
  const ours = fs.readFileSync(path.join(ROOT, 'src', 'core', 'linecue.js'), 'utf8');
  const theirs = fs.readFileSync(path.join(pdfDir, 'src', 'core', 'linecue.js'), 'utf8');
  assert.equal(theirs, ours, 'JDPDF/src/core/linecue.js drifted from AlmostCAD\'s src/core/linecue.js (copy it over again)');
});
