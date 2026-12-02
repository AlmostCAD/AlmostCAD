// 0.108.0: the drawing cue on the sheet (src/drawings/sheetcue.js): level / plumb of a run, the run-on to the sheet's edge,
// the symbol, DYN's spots on the arc and the dimension, the dimension preview's colour, Section View's and Measure's cue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetCue, sheetView, kindOf, dimPreviewColor, cutCue, legCue, CUE_INK, CUE_COLORS } from '../src/drawings/sheetcue.js';
import { orthoAt, polarAt } from '../src/drawings/draftinput.js';

// a stand-in workspace: a 17 x 11 sheet at 100%, panned 20 px, in a 1000 x 700 pane
const W = (zoom = 1) => ({ zoom, pan: [20, 20], drawing: { w: 17, h: 11 }, wrap: { getBoundingClientRect: () => ({ width: 1000, height: 700, left: 0, top: 0 }) } });

test('kindOf: level and plumb on the paper, nothing else', () => {
  assert.equal(kindOf([1, 1], [5, 1]), 'level');
  assert.equal(kindOf([1, 1], [1, 5]), 'plumb');
  assert.equal(kindOf([1, 1], [5, 1.01]), null);
  assert.equal(kindOf([1, 1], [1, 1]), null);
  // ortho and polar at a multiple of 90 land exactly level / plumb
  assert.equal(kindOf([2, 2], orthoAt([2, 2], [6, 2.3])), 'level');
  assert.equal(kindOf([2, 2], orthoAt([2, 2], [2.2, -4])), 'plumb');
  assert.equal(kindOf([2, 2], polarAt([2, 2], [6, 2.01], 90, 0.2).p), 'level');
  assert.equal(kindOf([2, 2], polarAt([2, 2], [2.02, 8], 90, 0.2).p), 'plumb');
  assert.equal(kindOf([2, 2], polarAt([2, 2], [5, -1.01], 45, 0.2).p), null, 'a 45 is neither');
});

test('the soft ease sets c.how = "ease" (the engine reports it)', () => {
  const src = readFileSync(new URL('../src/drawings/drafttools.js', import.meta.url), 'utf8');
  assert.match(src, /done = true; c\.how = 'ease';/);
});

test('sheetView: the sheet in sight, run-on stops at its edge', () => {
  const v = sheetView(W(1));
  assert.deepEqual(v.min, [0, 0]);
  assert.ok(Math.abs(v.max[0] - 10.2083333) < 1e-3 && Math.abs(v.max[1] - 7.0833333) < 1e-3, JSON.stringify(v)); // 700 px - 20 = 680 px = 7.08"
  const sc = sheetCue(W(1), [2, 3], [6, 3]);
  assert.equal(sc.kind, 'level');
  assert.equal(sc.cue.tint, CUE_COLORS.level);
  const run = sc.cue.lines.find((l) => l.role === 'run');
  assert.ok(run && run.dash && Math.abs(run.pts[1][0] - 10.2083333) < 1e-3 && run.pts[1][1] === 3, JSON.stringify(run));
  assert.ok(sc.cue.glyph && sc.cue.glyph.kind === 'horizontal');
  const pl = sheetCue(W(1), [2, 3], [2, 6]);
  assert.equal(pl.cue.tint, CUE_COLORS.plumb);
  assert.equal(pl.cue.glyph.kind, 'vertical');
});

test('a free run has no tint, run-on or symbol; with DYN it has the arc and the length dimension, the angle 0 to 180', () => {
  const free = sheetCue(W(1), [2, 3], [6, 1], { dims: false });
  assert.equal(free.kind, null);
  assert.equal(free.cue.tint, null);
  assert.ok(!free.cue.lines.length && !free.cue.glyph);
  const dyn = sheetCue(W(1), [2, 3], [6, 1], { dims: true });
  assert.ok(dyn.cue.length && dyn.cue.angle);
  assert.ok(dyn.cue.angle.value > 26 && dyn.cue.angle.value < 27, dyn.cue.angle.value); // atan(2/4) up and right
  assert.ok(!dyn.cue.glyph && !dyn.cue.lines.some((l) => l.role === 'run'));
  const back = sheetCue(W(1), [6, 3], [2, 5], { dims: true }); // down and to the left: 0 to 180 on the pointer's side
  assert.ok(back.cue.angle.value > 0 && back.cue.angle.value <= 180);
  assert.equal(sheetCue(W(1), [2, 3], [2, 3]), null);
});

test('the cue draws as SVG in paper inches, nothing coloured but a level / plumb run', () => {
  const svg = sheetCue(W(1), [2, 3], [6, 3], { dims: true }).svg();
  assert.match(svg, /class="cue-run"[^>]*stroke="#e0533f"/);
  assert.match(svg, /class="cue-glyph" data-kind="horizontal"/);
  assert.ok(!/#3aa655|#2f8f4e/.test(svg));
  assert.equal(CUE_INK, '#7a8794');
});

test('the dimension preview: level red, plumb green, aligned ink; others keep the preview blue', () => {
  assert.equal(dimPreviewColor({ kind: 'linear', orient: 'h' }), '#e0533f');
  assert.equal(dimPreviewColor({ kind: 'linear', orient: 'v' }), '#3aa655');
  assert.equal(dimPreviewColor({ kind: 'linear', orient: 'aligned' }), '#000000');
  assert.equal(dimPreviewColor({ kind: 'diameter' }), '#1f7ac0');
  assert.equal(dimPreviewColor(null), '#1f7ac0');
});

test('Section View cut line and Measure legs: the symbol (and run-on for the cut) only when level / plumb', () => {
  assert.match(cutCue(W(1), [2, 3], [8, 3]), /cue-run/);
  assert.match(cutCue(W(1), [2, 3], [8, 3]), /data-kind="horizontal"/);
  assert.match(cutCue(W(1), [2, 3], [2, 8]), /data-kind="vertical"/);
  assert.equal(cutCue(W(1), [2, 3], [8, 4]), '');
  const lc = legCue(W(1), [2, 3], [8, 3]);
  assert.equal(lc.tint, '#e0533f');
  assert.ok(lc.svg.includes('cue-glyph') && !lc.svg.includes('cue-run'));
  assert.equal(legCue(W(1), [2, 3], [8, 4]), null);
});
