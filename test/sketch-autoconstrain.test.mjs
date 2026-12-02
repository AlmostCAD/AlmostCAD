// 0.113.0 (c113s): AutoConstrain - what a sketch nearly keeps within the tolerances (coincident, concentric, horizontal /
// vertical, midpoint, tangent, perpendicular, parallel, equal), nothing redundant or fighting, the dimensions that fully
// define it, a list item left out, one plan applied as one change; the Under-Constrained List's rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initSolver, solveSketch } from '../src/sketch/solver.js';
import { newSketchData, addPoint, addLine, addCircle, addArc, ORIGIN_ID } from '../src/sketch/model.js';
import { planAutoConstrain, applyAutoPlan, AUTO_KINDS } from '../src/sketch/autoconstrain.js';
import { underRows } from '../src/sketch/underpanel.js';

await initSolver(fileURLToPath(new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url)));
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const NONE = () => NaN;

/** A rectangle drawn by hand: a hair off level and plumb, one corner drawn twice, near the origin. */
function rough() {
  const sk = newSketchData();
  const P = [[0.003, -0.002], [4, 0.01], [4.005, 2], [0, 2.003]].map(([x, y]) => addPoint(sk, x, y));
  const P2 = addPoint(sk, 4.002, 0.011);
  addLine(sk, P[0], P[1]); addLine(sk, P2, P[2]); addLine(sk, P[2], P[3]); addLine(sk, P[3], P[0]);
  return sk;
}

test('a rough rectangle: its corners join, its sides go level and plumb, and with dimensions it is fully defined', () => {
  const sk = rough();
  const plan = planAutoConstrain(sk, NONE, { tol: 1 / 64, angTol: 1, dims: true });
  const words = plan.items.map((i) => i.words);
  assert.ok(words.some((w) => /^Coincident: the origin and point 1$/.test(w)), words.join('; '));
  assert.ok(words.some((w) => /^Coincident: point 2 and point 5$/.test(w)));
  assert.equal(words.filter((w) => /^(Horizontal|Vertical):/.test(w)).length, 4);
  assert.equal(plan.items.filter((i) => i.kind === 'parallel' || i.kind === 'perpendicular').length, 0, 'nothing already held is added');
  assert.equal(plan.dofAfter, 0);
  assert.equal(plan.dims.length, 2, 'its length and height');
  const before = JSON.stringify(sk);
  let n = 0;
  const res = applyAutoPlan(sk, plan, () => `P${++n}`);
  assert.deepEqual(res, { constraints: 6, dims: 2 });
  assert.notEqual(JSON.stringify(sk), before);
  assert.equal(solveSketch(sk, (d) => plan.dims.find((x) => x.d.id === d.id)?.value ?? NaN).dof, 0);
  assert.deepEqual(sk.dims.map((d) => d.param), ['P1', 'P2']);
});

test('the tolerance decides; a kind left off and an item unticked are not added; the plan never touches the sketch it reads', () => {
  const sk = rough();
  const snap = JSON.stringify(sk);
  const tight = planAutoConstrain(sk, NONE, { tol: 1e-4, angTol: 0.01 });
  assert.equal(tight.items.length, 0, 'nothing within a ten-thousandth');
  assert.equal(JSON.stringify(sk), snap);
  const noHV = planAutoConstrain(sk, NONE, { tol: 1 / 64, angTol: 1, kinds: new Set(AUTO_KINDS.filter((k) => k !== 'horizontalVertical')) });
  assert.equal(noHV.items.filter((i) => i.t === 'horizontal' || i.t === 'vertical').length, 0);
  assert.ok(noHV.items.some((i) => i.t === 'perpendicular' || i.t === 'parallel'), 'square corners instead');
  const full = planAutoConstrain(sk, NONE, { tol: 1 / 64, angTol: 1 });
  const key = full.items.find((i) => i.t === 'horizontal').key;
  const skip = planAutoConstrain(sk, NONE, { tol: 1 / 64, angTol: 1, skip: new Set([key]) });
  const off = skip.items.find((i) => i.key === key);
  assert.equal(off.off, true);
  assert.ok(skip.dofAfter >= full.dofAfter);
  assert.ok(skip.items.some((i) => i.t === 'perpendicular' && !i.off), 'the corner squared another way instead');
});

test('circles: centers close together become concentric, nearly equal sizes equal; a line into an arc nearly smooth becomes tangent; a point by a middle a midpoint', () => {
  const sk = newSketchData();
  addCircle(sk, addPoint(sk, 5, 5), 1); addCircle(sk, addPoint(sk, 5.004, 5.003), 0.5);
  addCircle(sk, addPoint(sk, 9, 5), 1.003);
  const a = addPoint(sk, 0, 10), b = addPoint(sk, 4, 10.001);
  addLine(sk, a, b);
  const c = addPoint(sk, 4, 12);
  addArc(sk, c, b, addPoint(sk, 6, 12));
  const m = addPoint(sk, 2.003, 9.997);
  addLine(sk, m, addPoint(sk, 2, 7));
  const plan = planAutoConstrain(sk, NONE, { tol: 1 / 64, angTol: 1 });
  const t = plan.items.map((i) => i.t);
  assert.ok(t.includes('concentric'), t.join(','));
  assert.ok(t.includes('equal'));
  assert.ok(t.includes('tangent'));
  assert.ok(t.includes('midpoint'));
  void ORIGIN_ID;
});

test('the Under-Constrained List: every curve and lone point that can still move, in words; nothing once all is fixed', () => {
  const sk = newSketchData();
  const p = addPoint(sk, 1, 1, { standalone: true });
  const l = addLine(sk, addPoint(sk, 0, 0), addPoint(sk, 3, 0));
  const r = solveSketch(sk, NONE);
  const rows = underRows(sk, r.status);
  assert.deepEqual(rows.map((x) => x.id).sort(), [l, p].sort());
  assert.match(rows.find((x) => x.id === l).words, /^Line \d+$/);
  sk.ents[p].fixed = true;
  for (const q of [sk.ents[l].p1, sk.ents[l].p2]) sk.ents[q].fixed = true;
  assert.deepEqual(underRows(sk, solveSketch(sk, NONE).status), []);
});

test('wiring: the AutoConstrain dialog, AutoConstrain on Finish in the Sketch Palette, the list follows the sketch', () => {
  const cmd = read('src/commands/sketch113.js');
  for (const f of ["'Tolerance'", "'Angle Tolerance'", "'Add Dimensions'", "d.group('CONSTRAINTS')"]) assert.ok(cmd.includes(f), f);
  const ed = read('src/sketch/editor.js');
  assert.match(ed, /'AutoConstrain on Finish'/);
  assert.match(ed, /finishAuto\(this\.app, this\)/);
  assert.match(ed, /this\.underPanel\?\.update\(\)/);
  assert.match(read('src/sketch/autofinish.js'), /ed\.begin\('AutoConstrain'\)/);
});
