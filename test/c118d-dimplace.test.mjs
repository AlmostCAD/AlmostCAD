// (0.118.0 c118d) Where a dimension added by AI control goes (off the side of what it measures, not the whole view;
// offset paper inches from there; the first clear row when none is given) and where a short dimension's words go (past
// an end clear of its neighbours, or over its line with a leader; slid past an end by their grip). Paper inches, y down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dimBase, placeLinear, linearOffset, dimFrame, dimBoxes, autoTextSides, DIM_OFFSET, DIM_STEP } from '../src/drawings/dimplace.js';
import { layoutDim } from '../src/drawings/render.js';

const near = (a, b, t = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} != ${b}`);
// a short plate (x 1 .. 3, y 4 .. 5) beside a tall post (x 5 .. 6, y 0 .. 9): two parts of one view
const rect = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
const SEGS = [...rect(1, 4, 3, 5), ...rect(5, 0, 6, 9)];

test('a dimension across the short plate stands off the plate, not off the tall post beside it', () => {
  // the plate's top edge, measured above: the plate's top is y 4 (the view's top is the post's, y 0)
  const B = dimBase([1, 4], [3, 4], 'h', 'above', SEGS);
  near(B.base, -4, 1e-9, 'out along n = up: -y');
  const P = placeLinear({ qa: [1, 4], qb: [3, 4], orient: 'h', side: 'above', offset: 0.5, segs: SEGS });
  assert.deepEqual(P.at.map((v) => +v.toFixed(6)), [2, 3.5]);
  // below it: the plate's bottom (y 5), whatever the post reaches
  near(placeLinear({ qa: [1, 4], qb: [3, 4], orient: 'h', side: 'below', offset: 0.25, segs: SEGS }).at[1], 5.25);
  // from the plate's left edge to the post's right edge, below: the post reaches y 9 in that span
  near(placeLinear({ qa: [1, 5], qb: [6, 9], orient: 'h', side: 'below', offset: 0.5, segs: SEGS }).at[1], 9.5);
  // a vertical one on the plate's right goes right of the plate (x 3), not of the post
  near(placeLinear({ qa: [3, 4], qb: [3, 5], orient: 'v', side: 'right', offset: 0.5, segs: SEGS }).at[0], 3.5);
  // a side that does not go with the direction
  assert.equal(dimFrame([0, 0], [1, 0], 'h', 'left'), null);
  assert.equal(placeLinear({ qa: [0, 0], qb: [0, 1], orient: 'v', side: 'below', segs: [] }), null);
});

test('no offset given: the first row clear of the other dimensions, every 3/8"', () => {
  const first = placeLinear({ qa: [1, 5], qb: [3, 5], orient: 'h', side: 'below', segs: SEGS, text: '2' });
  near(first.at[1], 5 + DIM_OFFSET); assert.equal(first.tries, 0);
  const clear = dimBoxes(layoutDim({ kind: 'linear', orient: 'h', a: [1, 5], b: [3, 5], at: first.at, text: '2' }));
  const second = placeLinear({ qa: [1, 5], qb: [2, 5], orient: 'h', side: 'below', segs: SEGS, clear, text: '1' });
  near(second.at[1], 5 + DIM_OFFSET + DIM_STEP, 1e-9, 'the next row out');
  // an offset given is kept exactly, clear or not
  near(placeLinear({ qa: [1, 5], qb: [2, 5], orient: 'h', side: 'below', offset: 0.5, segs: SEGS, clear }).at[1], 5.5);
});

test('linearOffset reads back the side and the offset; aligned dimensions stand off square to their line', () => {
  assert.deepEqual(linearOffset([1, 4], [3, 4], 'h', [2, 3.25], SEGS), { side: 'above', offset: 0.75 });
  assert.deepEqual(linearOffset([3, 4], [3, 5], 'v', [3.625, 4.5], SEGS), { side: 'right', offset: 0.625 });
  const P = placeLinear({ qa: [0, 0], qb: [3, 3], orient: 'aligned', side: 'below', offset: 1, segs: [] });
  near(P.at[0], 1.5 - Math.SQRT1_2); near(P.at[1], 1.5 + Math.SQRT1_2);
});

test('words too long for a short dimension: past b by default, past a or over the line when told', () => {
  const base = { kind: 'linear', orient: 'h', a: [2, 5], b: [2.05, 5], at: [2.02, 5.5], text: '1/4' };
  const B = layoutDim(base);
  assert.ok(B.outside && B.textOut); assert.equal(B.textAt, 'b'); assert.ok(B.text.x > 2.05, 'past b');
  const A = layoutDim({ ...base, tside: 'a' });
  assert.equal(A.textAt, 'a'); assert.ok(A.text.x < 2, 'past a'); assert.equal(A.text.anchor, 'end');
  const O = layoutDim({ ...base, tside: 'above' });
  assert.equal(O.textAt, 'above');
  assert.equal(O.legs.length, 1, 'a short leader from the line');
  near(O.text.x, 2.025);
  // the dimension is below what it measures: its words go further down, away from the part
  assert.ok(O.text.y > 5.5 + 0.1, `under the line (${O.text.y})`);
  assert.ok(O.segments.some((s) => s.role === 'leader'));
});

test('the words slid by their grip past an end stay there (the line runs on under them); over the line they rise', () => {
  const base = { kind: 'linear', orient: 'h', a: [2, 5], b: [2.05, 5], at: [2.02, 5.5], text: '1/4' };
  const P = layoutDim({ ...base, tpos: 8 });
  near(P.text.x, 2.4, 1e-9, 'eight lengths along from a');
  assert.equal(P.text.anchor, 'middle'); assert.equal(P.textAt, 'b');
  assert.ok(P.stubs.some((s) => Math.max(s[0], s[2]) > 2.4), 'the line runs on under the words');
  const N = layoutDim({ ...base, tpos: -8 });
  assert.equal(N.textAt, 'a'); assert.ok(N.text.x < 2);
  const M = layoutDim({ ...base, tpos: 0.5 });
  assert.equal(M.textAt, 'above', 'slid over the short line: raised with a leader');
  // a dimension the words fit: tpos inside the line as before (kept off its ends)
  const W = layoutDim({ kind: 'linear', orient: 'h', a: [0, 5], b: [4, 5], at: [2, 5.5], text: '4', tpos: 0.99 });
  near(W.text.x, 0.95 * 4, 1e-9);
  // a dimension the words fit, told to put them past its end
  const E = layoutDim({ kind: 'linear', orient: 'h', a: [0, 5], b: [4, 5], at: [2, 5.5], text: '4', tside: 'b' });
  assert.equal(E.textAt, 'b'); assert.ok(E.text.x > 4); assert.equal(E.outside, false, 'its arrows stay inside');
});

test('a chain: the short dimension\'s words go where they do not write over the next one', () => {
  const y = 5.5, mk = (id, x0, x1, text) => ({ id, kind: 'linear', orient: 'h', a: [x0, 5], b: [x1, 5], at: [(x0 + x1) / 2, y], text });
  // 3" then 1/4" then 3": past b would land on the third's line and words
  const dims = [mk('d1', 0, 3, '3'), mk('d2', 3, 3.05, '1/4'), mk('d3', 3.05, 6.05, '3')];
  autoTextSides(dims);
  assert.equal(dims[1].tside, 'above', 'neither end is clear: over the line');
  // with room past its end (nothing after it) it stays past b
  const two = [mk('d1', 0, 3, '3'), mk('d2', 3, 3.05, '1/4')];
  autoTextSides(two);
  assert.equal(two[1].tside, undefined, 'past b (the default) is clear');
  // room only before it
  const before = [mk('d2', 3, 3.05, '1/4'), mk('d3', 3.05, 6.05, '3')];
  autoTextSides(before);
  assert.equal(before[0].tside, 'a');
  // a dimension told where its words go keeps it
  const told = [mk('d1', 0, 3, '3'), { ...mk('d2', 3, 3.05, '1/4'), tside: 'b' }, mk('d3', 3.05, 6.05, '3')];
  autoTextSides(told);
  assert.equal(told[1].tside, 'b');
  // the chosen words keep off the neighbours
  const L = layoutDim(dims[1]);
  const mine = dimBoxes({ text: L.text })[0];
  for (const o of [dims[0], dims[2]]) for (const b of dimBoxes(layoutDim(o))) assert.ok(!(mine[0] <= b[2] && b[0] <= mine[2] && mine[1] <= b[3] && b[1] <= mine[3]), `clear of ${o.id}`);
});

test('a short step whose words fit but whose arrows do not: words between the extension lines, arrows flipped outside', () => {
  // a 7 in gap at 1/32 scale is about 1/4" on the paper: "7" fits, its arrows do not
  const y = 5.5, mk = (id, x0, x1, text, extra = {}) => ({ id, kind: 'linear', orient: 'h', a: [x0, 5], b: [x1, 5], at: [(x0 + x1) / 2, y], text, ...extra });
  const S = layoutDim(mk('s', 3, 3.25, '7'));
  assert.equal(S.outside, true, 'arrows outside'); assert.equal(S.textOut, false, 'words between');
  assert.equal(S.text.anchor, 'middle'); near(S.text.x, 3.125);
  assert.ok(S.arrows[0].dir[0] > 0 && S.arrows[1].dir[0] < 0, 'the arrows point in from outside');
  assert.equal(S.stubs.length, 2, 'a tail past each arrow');
  // a chain of them reads cleanly: no words on another's words or line
  const chain = [mk('a', 0, 3, '12'), mk('b', 3, 3.25, '7'), mk('c', 3.25, 3.5, '7'), mk('d', 3.5, 6.5, '12')];
  autoTextSides(chain);
  assert.ok(chain.every((d) => !d.tside), 'all between their lines');
  const L = chain.map((d) => layoutDim(d));
  for (let i = 0; i < L.length; i++) for (let j = 0; j < L.length; j++) {
    if (i === j) continue;
    const mine = dimBoxes({ text: L[i].text })[0];
    for (const b of dimBoxes({ text: L[j].text })) assert.ok(!(mine[0] < b[2] && b[0] < mine[2] && mine[1] < b[3] && b[1] < mine[3]), `${chain[i].id}'s words clear of ${chain[j].id}'s`);
  }
  // told: arrows inside (they cross over), or outside with the words between on a dimension the words do not fit
  assert.equal(layoutDim(mk('i', 3, 3.25, '7', { arrows: 'inside' })).outside, false);
  const O = layoutDim(mk('o', 3, 3.05, '7', { arrows: 'outside' }));
  assert.equal(O.outside, true); assert.equal(O.textOut, false); near(O.text.x, 3.025);
  // a wide dimension told to put its arrows outside keeps its words in the middle
  const W = layoutDim(mk('w', 0, 4, '4', { arrows: 'outside' }));
  assert.equal(W.outside, true); near(W.text.x, 2);
});

test('words dragged off the line onto a leader: where they are put, a leader from the nearest point of the line', () => {
  const T = layoutDim({ kind: 'linear', orient: 'h', a: [3, 5], b: [3.25, 5], at: [3.125, 5.5], text: '7', tlead: [0.6, -0.5] });
  assert.equal(T.textAt, 'leader'); assert.equal(T.textOut, true);
  near(T.text.x, 3.125 + 0.6); near(T.text.y, 5.5 - 0.5 + 0.35 * 0.125);
  assert.equal(T.legs.length, 1);
  const g = T.legs[0];
  near(g[0], 3.25, 1e-9, 'from the line\'s end nearest the words'); near(g[1], 5.5);
  assert.ok(g[2] > 3.25 && g[2] < 3.725 && g[3] < 5.5 && g[3] > 5.0, 'to the edge of the words');
  // right over the line: no leader
  assert.equal(layoutDim({ kind: 'linear', orient: 'h', a: [3, 5], b: [3.25, 5], at: [3.125, 5.5], text: '7', tlead: [0, 0.02] }).legs.length, 0);
  // a dimension on a leader is not moved by the sheet
  const ch = [{ id: 'x', kind: 'linear', orient: 'h', a: [0, 5], b: [0.05, 5], at: [0.02, 5.5], text: '1/4', tlead: [0.3, -0.3] }, { id: 'y', kind: 'linear', orient: 'h', a: [0.05, 5], b: [3, 5], at: [1, 5.5], text: '3' }];
  autoTextSides(ch);
  assert.equal(ch[0].tside, undefined);
});
