// Move/Copy in a sketch (#86, src/sketch/movecopy.js): the 2-D move, the same move written about another pivot, what
// moves (the points of picked curves, never the origin or projected geometry), and the wiring (the SKETCH tab's
// Move/Copy opens it, M in a sketch, the editor leaving presses and boxes to it, one list of move types).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { moveMap, samePlaceAbout, movingPoints, movable } from '../src/sketch/movecopy.js';
import { MOVE_TYPES } from '../src/commands/movetypes.js';
import { newSketchData, addPoint, addLine, addCircle, addArc } from '../src/sketch/model.js';

const near = (a, b, tol = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < tol);
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the 2-D move: turned about the pivot, then moved', () => {
  assert.ok(near(moveMap({ d: [2, -1] })([1, 1]), [3, 0]));
  assert.ok(near(moveMap({ c: [1, 1], a: 90 })([2, 1]), [1, 2]), 'a quarter turn about (1, 1)');
  assert.ok(near(moveMap({ c: [1, 1], a: 90, d: [10, 0] })([2, 1]), [11, 2]));
  assert.ok(near(moveMap({ c: [0, 0], a: -30 })([0, 0]), [0, 0]), 'the pivot itself stays');
  assert.ok(near(moveMap()([5, 7]), [5, 7]));
});

test('Set Pivot: the same move written about another pivot puts every point in the same place', () => {
  const m = { c: [1, 2], d: [3, -1], a: 37 };
  for (const c2 of [[0, 0], [5, 5], [-2.5, 7.25]]) {
    const m2 = samePlaceAbout(m, c2);
    assert.deepEqual(m2.c, c2);
    assert.equal(m2.a, m.a);
    for (const p of [[0, 0], [4, -3], [1, 2], [10, 10]]) assert.ok(near(moveMap(m)(p), moveMap(m2)(p), 1e-9), `${p} about ${c2}`);
  }
  // no turn: the distances do not change with the pivot
  assert.deepEqual(samePlaceAbout({ c: [0, 0], d: [1, 2], a: 0 }, [9, 9]).d, [1, 2]);
});

test('what moves: every point of the picked curves, once; never the origin or projected geometry', () => {
  const sk = newSketchData();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 4, 0), c = addPoint(sk, 4, 3);
  const l1 = addLine(sk, a, b), l2 = addLine(sk, b, c);
  const cc = addPoint(sk, 10, 10);
  const circ = addCircle(sk, cc, 2);
  const ac = addPoint(sk, 0, 10), as = addPoint(sk, 1, 10), ae = addPoint(sk, 0, 11);
  const arc = addArc(sk, ac, as, ae);
  const lone = addPoint(sk, 7, 7);
  const proj = addPoint(sk, 3, 3, { ref: true });
  const origin = Object.keys(sk.ents).find((id) => sk.ents[id].origin);
  assert.deepEqual(new Set(movingPoints(sk, [l1, l2])), new Set([a, b, c]), 'the shared corner once');
  assert.deepEqual(movingPoints(sk, [circ]), [cc]);
  assert.deepEqual(new Set(movingPoints(sk, [arc])), new Set([ac, as, ae]));
  assert.deepEqual(movingPoints(sk, [lone]), [lone]);
  assert.deepEqual(movingPoints(sk, [proj]), [], 'projected geometry follows what it was projected from');
  if (origin) {
    assert.equal(movable(sk, origin), false);
    assert.deepEqual(movingPoints(sk, [origin]), []);
  }
  assert.equal(movable(sk, l1), true);
  assert.equal(movable(sk, proj), false);
  assert.equal(movable(sk, 'nope'), false);
});

test('one Move/Copy: the SKETCH tab opens the handle version, M in a sketch, the editor steps aside', () => {
  assert.deepEqual(MOVE_TYPES.map((t) => t.value), ['free', 'translate', 'rotate', 'p2p', 'p2pos']);
  const move = read('src/commands/move.js');
  assert.match(move, /import \{ MOVE_TYPES \} from '\.\/movetypes\.js';/, 'bodies and sketches share one row of types');
  const sk = read('src/commands/sketch.js');
  assert.match(sk, /id: 'sk\.move', label: 'Move\/Copy', icon: 'sketch-move', key: 'm', context: 'sketch'.*run: \(app\) => \{ startSketchMove\(app\); \}/);
  assert.doesNotMatch(read('src/sketch/tools.js'), /class MoveTool/, 'the two-click tool is gone');
  const ed = read('src/sketch/editor.js');
  const down = ed.slice(ed.indexOf('  pointerDown(info) {'));
  assert.ok(down.indexOf('if (this.app.command?.inSketch) return false;') < down.indexOf('const hit = this.pickEntity'), 'nothing is dragged under the open command');
  const app = read('src/app/App.js');
  const fin = app.slice(app.indexOf('  finishRegion(reg, crossing, additive) {'));
  assert.ok(fin.indexOf('if (this.command?.inSketch)') < fin.indexOf('this.sketch.boxSelect'), 'a box goes to the command first');
});
