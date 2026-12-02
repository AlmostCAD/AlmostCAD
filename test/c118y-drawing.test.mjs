// (0.118.0 c118y) Round 2 of the skid test, drawing side, pure parts: a section's cutting line kept a short way past its
// view with its letters inside the border, a detail letter clear of the lines, a tight chain's dots, ordinate words spread
// with jogs and clear of a table, balloon leaders that do not cross, a section's own scale and its place off the line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cutLine, detailLetterAt, CUT_PAST } from '../src/drawings/marksplace.js';
import { chainTerms, spreadOrdinates } from '../src/drawings/dimplace.js';
import { layoutDim, layoutMark } from '../src/drawings/render.js';
import { uncross } from '../src/drawings/layoutops.js';
import { scaleOf, alignAxis } from '../src/drawings/model.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

test('a cutting line runs CUT_PAST past its view, no further', () => {
  // a level line across a view 1..7 wide, drawn 0.6 past each side
  const r = cutLine([0.4, 5], [7.6, 5], [0, -1], [1, 2, 7, 6], [0.43, 0.43, 16.57, 10.57]);
  assert.ok(near(r.a[0], 1 - CUT_PAST) && near(r.b[0], 7 + CUT_PAST), JSON.stringify(r));
  // a line drawn shorter than that stays as drawn
  const s = cutLine([2, 5], [6, 5], [0, -1], [1, 2, 7, 6], [0.43, 0.43, 16.57, 10.57]);
  assert.deepEqual([s.a, s.b], [[2, 5], [6, 5]]);
});

test('its letters stay inside the border: an end by the border slides in along the line', () => {
  // the view runs to 0.5 in from the paper's edge: the end 0.25 in past it would put the letter on the border
  const inside = [0.435, 0.435, 16.565, 10.565];
  const r = cutLine([0, 5], [7, 5], [0, -1], [0.5, 2, 6.75, 6], inside);
  const L = layoutMark({ kind: 'section', a: r.a, b: r.b, dir: [0, -1], label: 'A' });
  for (const t of L.texts) assert.ok(t.x - 0.1 >= inside[0] - 1e-9, `letter at x ${t.x}`);
  assert.ok(r.b[0] <= 7 && near(r.b[0], 6.75 + CUT_PAST), JSON.stringify(r));
});

test('a detail letter goes outside its circle, off the lines and the hatching under it', () => {
  // a level beam's two edges and a hatched band through the circle's upper right: the letter goes elsewhere
  const polys = [[0, 1.6, 6, 1.6], [0, 2.4, 6, 2.4]];
  const hatch = [[0, 1.6, 6, 1.6, 6, 2.4, 0, 2.4]];
  const at = detailLetterAt(2, 2, 0.4, polys, [], [0.4, 0.4, 16.6, 10.6], hatch);
  const box = [at[0] - 0.1, at[1] - 0.13, at[0] + 0.1, at[1] + 0.13];
  assert.ok(Math.hypot(at[0] - 2, at[1] - 2) > 0.4 + 0.1, `outside the circle (${at})`);
  assert.ok(box[3] < 1.6 || box[1] > 2.4, `clear of the beam (${at})`);
  // nothing in the way: the upper right
  const ur = detailLetterAt(2, 2, 0.4, [], [], null);
  assert.ok(ur[0] > 2 && ur[1] < 2);
});

test('a tight chain meets at dots, arrows only at its two ends', () => {
  const T = (t) => ({ prefix: '', whole: t, num: '', den: '', suffix: '' });
  const xs = [1, 1.25, 1.5, 1.75, 2];
  const dims = xs.slice(1).map((x, k) => ({ id: `d${k}`, kind: 'linear', orient: 'h', a: [xs[k], 3], b: [x, 3], at: [0, 3.5], text: T('7') }));
  chainTerms(dims);
  assert.deepEqual(dims.map((d) => d.term), [{ b: 'dot' }, { a: 'dot', b: 'dot' }, { a: 'dot', b: 'dot' }, { a: 'dot' }]);
  const Ls = dims.map(layoutDim);
  const dots = Ls.flatMap((L) => L.arrows.filter((a) => a.dot)).length;
  const arrows = Ls.flatMap((L) => L.arrows.filter((a) => !a.dot));
  assert.equal(dots, 6);
  assert.equal(arrows.length, 2);
  // the two arrows at the ends point in
  assert.ok(arrows.some((a) => near(a.tip[0], 1) && a.dir[0] > 0) && arrows.some((a) => near(a.tip[0], 2) && a.dir[0] < 0));
  // no stub runs past a shared end
  for (const L of Ls) for (const s of L.stubs) assert.ok(Math.min(s[0], s[2]) < 1 + 1e-9 || Math.max(s[0], s[2]) > 2 - 1e-9, JSON.stringify(s));
  // a roomy chain keeps its arrows
  const wide = [0, 3, 6].slice(1).map((x, k) => ({ id: `w${k}`, kind: 'linear', orient: 'h', a: [[0, 3, 6][k], 3], b: [x, 3], at: [0, 3.5], text: T('36') }));
  chainTerms(wide);
  assert.ok(wide.every((d) => !d.term));
});

test('ordinate words that crowd spread with jogs; the row slides clear of a table', () => {
  const T = (t) => ({ prefix: '', whole: t, num: '3', den: '16', suffix: '' });
  const dims = [0, 0.25, 0.5, 0.75, 1].map((dx, k) => ({ id: `o${k}`, kind: 'ordinate', axis: 'x', p: [5 + dx, 4], o: [5, 4], at: [5 + dx, 3.4], text: T(String(k * 7)) }));
  spreadOrdinates(dims, []);
  const xs = dims.map((d) => d.at[0]).sort((a, b) => a - b);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] - xs[k - 1] > 0.2 - 1e-9, `spread: ${xs}`);
  assert.ok(near((xs[0] + xs.at(-1)) / 2, 5.5, 1e-6), 'about the middle of the points');
  assert.ok(dims.some((d) => layoutDim(d).legs.length === 3), 'jogged leaders');
  // a table just right of the row
  const d2 = [0, 0.5, 1].map((dx, k) => ({ id: `q${k}`, kind: 'ordinate', axis: 'x', p: [5 + dx, 4], o: [5, 4], at: [5 + dx, 3.4], text: T('68') }));
  spreadOrdinates(d2, [[6.02, 2, 9, 3.6]]);
  for (const d of d2) { const c = layoutDim(d).text.corners; assert.ok(Math.max(c[0], c[2], c[4], c[6]) < 6.02, `clear of the table: ${d.at}`); }
});

test('balloons whose leaders cross trade places', () => {
  const list = [{ t: [0, 0], o: { pos: [2, 1] } }, { t: [0, 1], o: { pos: [2, 0] } }];
  uncross(list);
  assert.deepEqual(list.map((x) => x.o.pos), [[2, 0], [2, 1]]);
});

test('a section has a scale of its own, or its parent\'s; off its line it moves freely', () => {
  const sheet = { views: [{ id: 'b', type: 'base', scale: 1 / 12 }, { id: 's', type: 'section', parent: 'b', section: { a: [0, 0], b: [10, 0], toward: [5, 5] } }] };
  assert.equal(scaleOf(sheet, sheet.views[1]), 1 / 12);
  sheet.views[1].scale = 1 / 6;
  assert.equal(scaleOf(sheet, sheet.views[1]), 1 / 6);
  assert.equal(alignAxis(sheet.views[1]), 'y');
  sheet.views[1].offLine = true;
  assert.equal(alignAxis(sheet.views[1]), null);
});
