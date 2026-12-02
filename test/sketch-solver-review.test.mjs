// The sketch solver bridge (src/sketch/solver.js), 0.112 code review: a midpoint on an arc holds the point at the arc's
// middle (it slid along the arc before, while counted as fully constrained), and a constraint or dimension that names
// something deleted is left out instead of throwing inside solveSketch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { initSolver, solveSketch, buildPrimitives } from '../src/sketch/solver.js';
import { newSketchData, addPoint, addLine, addArc, addCircle, addCons } from '../src/sketch/model.js';

await initSolver(fileURLToPath(new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url)));
const quiet = (fn) => { const w = process.stdout.write; process.stdout.write = () => true; try { return fn(); } finally { process.stdout.write = w; } };

/** An arc of radius 10 (a dimension) about the origin from 0 to 90 degrees (fixed ends), and a point with a midpoint on it. */
function arcSketch(px, py) {
  const sk = newSketchData();
  const c = addPoint(sk, 0.3, -0.2);
  const s = addPoint(sk, 10, 0, { fixed: true });
  const e = addPoint(sk, 0, 10, { fixed: true });
  const a = addArc(sk, c, s, e);
  sk.dims.push({ id: 'd1', t: 'radius', a, param: 'r' });
  const p = addPoint(sk, px, py);
  addCons(sk, { t: 'midpoint', a: p, b: a });
  return { sk, p };
}

test('a midpoint on an arc is the arc\'s middle, wherever the point starts', () => {
  for (const [x, y] of [[9.5, 2], [3, 9], [7, 7.5]]) {
    const { sk, p } = arcSketch(x, y);
    const r = quiet(() => solveSketch(sk, () => 10));
    assert.ok(r.ok);
    const m = 10 / Math.SQRT2;
    assert.ok(Math.hypot(sk.ents[p].x - m, sk.ents[p].y - m) < 1e-6, `from (${x}, ${y}) it went to (${sk.ents[p].x}, ${sk.ents[p].y})`);
    assert.equal(r.status.get(p), 'full', 'and it counts as fully constrained because it is');
  }
});

test('constraints and dimensions on something deleted are left out (no TypeError inside solveSketch)', () => {
  const sk = newSketchData();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 5, 0), l = addLine(sk, a, b);
  const c0 = addPoint(sk, 10, 10), circ = addCircle(sk, c0, 2);
  for (const t of ['collinear', 'concentric', 'tangent', 'parallel', 'equal', 'midpoint', 'perpendicular']) addCons(sk, { t, a: l, b: 'gone' });
  addCons(sk, { t: 'concentric', a: 'gone', b: circ });
  addCons(sk, { t: 'tangent', a: 'gone', b: l });
  addCons(sk, { t: 'symmetric', a, b, l: 'gone' });
  sk.dims.push({ id: 'd1', t: 'lldistance', a: l, b: 'gone', param: 'x' }, { id: 'd2', t: 'radius', a: 'gone', param: 'y' }, { id: 'd3', t: 'diameter', a: 'gone', param: 'z' });
  // an arc whose centre point was deleted: anything built on it is left out too
  const s1 = addPoint(sk, 1, 1), e1 = addPoint(sk, 2, 2), arc = addArc(sk, 'gone-centre', s1, e1);
  sk.cons.push({ id: 'kx', t: 'midpoint', a: s1, b: arc });
  delete sk.ents[arc]; // and the arc itself gone as well
  const prims = buildPrimitives(sk, () => 3);
  assert.ok(!prims.some((p) => JSON.stringify(p).includes('gone')), JSON.stringify(prims.filter((p) => JSON.stringify(p).includes('gone'))));
  const r = quiet(() => solveSketch(sk, () => 3));
  assert.ok(r.ok);
});
