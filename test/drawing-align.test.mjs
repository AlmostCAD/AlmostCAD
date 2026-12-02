// Lining up what is written on a sheet (src/drawings/alignment.js, 0.79.0, update D3): Align and
// Distribute - how far each picked thing's words move on the paper (y runs down).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALIGNS, alignMoves, alongMoves, boxOfCorners } from '../src/drawings/alignment.js';

const A = { id: 'a', box: [1, 1, 3, 1.5] }, B = { id: 'b', box: [2, 3, 2.5, 3.2] }, C = { id: 'c', box: [4, 2, 6, 2.4] };
const r6 = (v) => Math.round(v * 1e6) / 1e6 + 0; // (+ 0: no -0)
const by = (moves) => Object.fromEntries(moves.map((m) => [m.id, [r6(m.dx), r6(m.dy)]]));

test('Align Left, Center, Right, Top, Middle, Bottom: to the outermost side, or the middle of them all', () => {
  assert.deepEqual(ALIGNS.map((a) => a.label), ['Align Left', 'Align Center', 'Align Right', 'Align Top', 'Align Middle', 'Align Bottom', 'Distribute Horizontally', 'Distribute Vertically']);
  assert.deepEqual(by(alignMoves([A, B, C], 'left')), { b: [-1, 0], c: [-3, 0] }, 'A is the leftmost: it stays');
  assert.deepEqual(by(alignMoves([A, B, C], 'right')), { a: [3, 0], b: [3.5, 0] });
  assert.deepEqual(by(alignMoves([A, B, C], 'center')), { a: [1.5, 0], b: [1.25, 0], c: [-1.5, 0] }, 'the middle of 1..6 is 3.5');
  assert.deepEqual(by(alignMoves([A, B, C], 'top')), { b: [0, -2], c: [0, -1] });
  assert.deepEqual(by(alignMoves([A, B, C], 'bottom')), { a: [0, 1.7], c: [0, 0.8] });
  assert.deepEqual(by(alignMoves([A, B, C], 'middle')), { a: [0, 0.85], b: [0, -1], c: [0, -0.1] }, 'the middle of 1..3.2 is 2.1');
  assert.deepEqual(alignMoves([A], 'left'), [], 'one alone: nothing');
  assert.deepEqual(alignMoves([A, { id: 'x', box: [0, 0, NaN, 1] }], 'left'), [], 'a box with no size left out');
});

test('Distribute: the first and last stay, the ones between with equal gaps', () => {
  // across: A 1..3, B 2..2.5, C 4..6 -> by middles A (2), B (2.25), C (5); span 1..6 = 5, sizes 2 + 0.5 + 2 = 4.5, gaps 0.25
  assert.deepEqual(by(alignMoves([C, A, B], 'distH')), { b: [1.25, 0] }, 'B from 2 to 3.25');
  // up and down: A 1..1.5, C 2..2.4, B 3..3.2 -> span 2.2, sizes 1.1, gaps 0.55: C from 2 to 2.05
  assert.deepEqual(by(alignMoves([A, B, C], 'distV')), { c: [0, 0.05] });
  assert.deepEqual(alignMoves([A, B], 'distH'), [], 'two: nothing to space');
});

test('Align Along a Line: each one\'s middle onto it, square to it', () => {
  assert.deepEqual(by(alongMoves([A, C], [0, 5], [10, 5])), { a: [0, 3.75], c: [0, 2.8] }, 'a level line: straight down to it');
  assert.deepEqual(by(alongMoves([{ id: 'p', box: [1, -1, 1, -1] }], [0, 0], [1, 1])), { p: [-1, 1] }, 'onto the slant x = y, at its foot');
  const q = alongMoves([{ id: 'p', box: [2, 0, 2, 0] }], [0, 0], [1, 1])[0];
  assert.ok(Math.abs((2 + q.dx) - (0 + q.dy)) < 1e-9, 'on the line x = y');
  assert.ok(Math.abs(q.dx + q.dy) < 1e-9, 'moved square to it');
  assert.deepEqual(alongMoves([A], [1, 1], [1, 1]), [], 'no line: nothing');
  assert.deepEqual(boxOfCorners([[1, 2], [3, 0], [2, 5]]), [1, 0, 3, 5]);
});
