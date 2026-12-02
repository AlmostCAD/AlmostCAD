// Drawing model: view frames (third-angle projection, sections), scales (ratio / architectural), transforms,
// dimension measuring and text, the standard layout and the sheet model handed to the renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORIENTS, frameOf, projectedFrame, sideFromOffset, sectionGeometry, formatScale, parseScale, fitScale, snapScale, scaleList,
  xform, mapPolys, nextLetter, newDrawing, newSheet, viewFrame, alignAxis, measureDim, inferOrient, dimDisplay, lineIntersect,
  layoutStandard, buildSheet, titleFields, scaleOf, styleOf, dependents, partsColumns, anchorPoints, angularRays,
  titleForDir, projectedTitle, DEFAULT_STYLE, LINEAR_PRECISIONS, ANGULAR_PRECISIONS, linearPrecisionText, angularPrecisionText,
} from '../src/drawings/model.js';
import { angleText } from '../src/drawings/dimtext.js';
import { renderSheetSVG, titleBlockRect, layoutDim } from '../src/drawings/render.js';

const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) <= t, `${a} != ${b}`);
const nearV = (a, b, t = 1e-9) => { assert.equal(a.length, b.length); a.forEach((x, i) => near(x, b[i], t)); };
const F = (o) => frameOf(ORIENTS[o].dir, ORIENTS[o].x);

test('base orientations are right-handed with Z up where it applies', () => {
  for (const [k, o] of Object.entries(ORIENTS)) {
    const f = frameOf(o.dir, o.x);
    const c = [f.d[1] * f.x[2] - f.d[2] * f.x[1], f.d[2] * f.x[0] - f.d[0] * f.x[2], f.d[0] * f.x[1] - f.d[1] * f.x[0]];
    nearV(c, f.y, 1e-12);
    if (['front', 'back', 'left', 'right'].includes(k) || o.iso) assert.ok(f.y[2] > 0 || k.includes('-b'), `${k} keeps Z up on screen`);
  }
  nearV(F('front').y, [0, 0, 1]);
  nearV(F('top').y, [0, 1, 0]);
  nearV(F('right').x, [0, 1, 0]);
});

test('third-angle projected views: top above the front looks down, right of the front looks from +X', () => {
  const P = F('front');
  const top = projectedFrame(P, 'top');
  nearV(top.d, [0, 0, 1]); nearV(top.x, [1, 0, 0]); nearV(top.y, [0, 1, 0]);
  const right = projectedFrame(P, 'right');
  nearV(right.d, [1, 0, 0]); nearV(right.x, [0, 1, 0]); nearV(right.y, [0, 0, 1]);
  const left = projectedFrame(P, 'left');
  nearV(left.d, [-1, 0, 0]); nearV(left.y, [0, 0, 1]);
  const bottom = projectedFrame(P, 'bottom');
  nearV(bottom.d, [0, 0, -1]); nearV(bottom.y, [0, -1, 0]);
  const iso = projectedFrame(P, 'iso-tr');
  nearV(iso.d, ORIENTS['iso-tr'].dir, 1e-12);
  nearV(iso.x, ORIENTS['iso-tr'].x, 1e-12);
  // first angle mirrors the placement
  nearV(projectedFrame(P, 'right', 'first').d, [-1, 0, 0]);
  // projected from the top view: right of the top looks from +X with Y up on screen
  const tr = projectedFrame(top, 'right');
  nearV(tr.d, [1, 0, 0]); nearV(tr.y, [0, 1, 0]);
  assert.equal(sideFromOffset(5, 0.5), 'right');
  assert.equal(sideFromOffset(-5, 0), 'left');
  assert.equal(sideFromOffset(0.2, -4), 'top');
  assert.equal(sideFromOffset(0, 3), 'bottom');
  assert.equal(sideFromOffset(3, -3), 'iso-tr');
  assert.equal(sideFromOffset(-3, 3), 'iso-bl');
});

test('section geometry: the view looks from the side it is placed on, the cut removes that side', () => {
  const P = F('front'); // u = X, v = Z
  // vertical line at x = 10 in the front view, placed to the right
  const g = sectionGeometry(P, [10, 20], [10, -5], [30, 5]);
  nearV(g.plane.n, [1, 0, 0]);
  near(g.plane.o[0], 10);
  nearV(g.frame.d, [1, 0, 0]);
  nearV(g.frame.y, [0, 0, 1]); // up stays up
  // the same line looked at from the left
  const h = sectionGeometry(P, [10, 20], [10, -5], [-30, 5]);
  nearV(h.plane.n, [-1, 0, 0]);
  nearV(h.frame.y, [0, 0, 1]);
  // horizontal line placed below: looks from below with X still to the right
  const k = sectionGeometry(P, [-5, 3], [40, 3], [10, -20]);
  nearV(k.plane.n, [0, 0, -1]);
  nearV(k.frame.x, [1, 0, 0]);
  assert.equal(sectionGeometry(P, [1, 1], [1, 1], [2, 2]), null);
  assert.equal(alignAxis({ type: 'section', section: { a: [10, 20], b: [10, -5] } }), 'x');
  assert.equal(alignAxis({ type: 'section', section: { a: [-5, 3], b: [40, 3] } }), 'y');
  assert.equal(alignAxis({ type: 'projected', side: 'top' }), 'y');
  assert.equal(alignAxis({ type: 'projected', side: 'iso-tr' }), null);
});

test('scales: ratio and architectural text both ways, fitting and snapping', () => {
  assert.equal(formatScale(1 / 12), '1:12');
  assert.equal(formatScale(2), '2:1');
  assert.equal(formatScale(1), '1:1');
  assert.equal(formatScale(0.75 / 12, 'arch'), '3/4" = 1\'-0"');
  assert.equal(formatScale(1.5 / 12, 'arch'), '1-1/2" = 1\'-0"');
  assert.equal(formatScale(7 / 16 / 12, 'arch'), '7/16" = 1\'-0"');
  assert.equal(formatScale(6 / 12, 'arch'), '6" = 1\'-0"');
  near(parseScale('1:12'), 1 / 12);
  near(parseScale('1/16'), 1 / 16);
  near(parseScale('2:1'), 2);
  near(parseScale('3/4" = 1\'-0"'), 0.0625);
  near(parseScale('1-1/2"=1\''), 0.125);
  near(parseScale('1 1/2" = 1\'-0"'), 0.125);
  near(parseScale('0.0625'), 0.0625);
  assert.equal(parseScale('banana'), null);
  assert.equal(parseScale(''), null);
  // a 200 x 60 model on a 15 x 7 area: 1:14 is too big (14.3 wide > 15? no: 200/14 = 14.29 fits), 1:12 does not
  near(fitScale([200, 60], [15, 7]), 1 / 14);
  near(fitScale([200, 60], [15, 7], 'arch'), 0.75 / 12); // 3/4" = 1' -> 12.5 x 3.75
  near(snapScale(2 / 16), 1 / 8);
  near(snapScale(0.3), 1 / 4);
  assert.ok(scaleList('arch').every((s, i, a) => i === 0 || s < a[i - 1]), 'architectural scales descend');
});

test('view <-> paper transform and polyline mapping (y flips, culling by box)', () => {
  const X = xform([8, 5], [10, 4], 0.25);
  nearV(X.P([10, 4]), [8, 5]);
  nearV(X.P([14, 8]), [9, 4]); // +u right, +v up = paper y smaller
  nearV(X.U(X.P([3.3, -7])), [3.3, -7]);
  const out = mapPolys([[10, 4, 14, 8], [100, 100, 104, 100]], X, [7, 3, 10, 6]);
  assert.equal(out.length, 1);
  nearV(out[0], [8, 5, 9, 4]);
});

test('dimension measuring, orientation inference and text in the drawing style', () => {
  near(measureDim({ kind: 'linear', orient: 'h' }, { a: [0, 0], b: [48, 3] }), 48);
  near(measureDim({ kind: 'linear', orient: 'v' }, { a: [0, 0], b: [48, 3] }), 3);
  near(measureDim({ kind: 'linear', orient: 'aligned' }, { a: [0, 0], b: [3, 4] }), 5);
  near(measureDim({ kind: 'diameter' }, { c: [0, 0], r: 5 }), 10);
  near(measureDim({ kind: 'angular' }, { c: [0, 0], a: [5, 0], b: [0, 7] }), 90);
  assert.equal(inferOrient([0, 0], [4, 2], [2, 3]), 'h');   // below the span -> horizontal
  assert.equal(inferOrient([0, 0], [4, 2], [5, 1]), 'v');   // right of the span -> vertical
  assert.equal(inferOrient([0, 0], [4, 2], [2, 1]), 'aligned');
  assert.equal(inferOrient([0, 0], [0, 2], [3, 1]), 'v');
  const bare = { dim: 'bare', denom: 16 };
  assert.deepEqual(dimDisplay({ kind: 'linear' }, 10.6875, bare), { prefix: '', whole: '10', num: '11', den: '16', suffix: '' });
  assert.deepEqual(dimDisplay({ kind: 'linear' }, 36.0625, { dim: 'in', denom: 16 }), { prefix: '', whole: '36', num: '1', den: '16', suffix: 'in' });
  assert.deepEqual(dimDisplay({ kind: 'diameter' }, 2.5, bare), { prefix: 'Ø', whole: '2', num: '1', den: '2', suffix: '' });
  assert.equal(dimDisplay({ kind: 'angular' }, 45.2, bare), '45°');
  // concept sheets round to 1/4"; a TYP suffix rides along; an override replaces the number
  assert.deepEqual(dimDisplay({ kind: 'linear', denom: 4 }, 10.6875, bare).num, '3');
  assert.equal(dimDisplay({ kind: 'linear', suffix: 'TYP' }, 30, bare).suffix, ' TYP');
  assert.deepEqual(dimDisplay({ kind: 'linear', text: '34 11/16' }, 30, bare).whole, '34');
  assert.equal(dimDisplay({ kind: 'linear', text: 'VARIES' }, 30, bare), 'VARIES');
  nearV(lineIntersect([0, 0], [1, 0], [5, -1], [5, 1]), [5, 0]);
  assert.equal(lineIntersect([0, 0], [1, 0], [0, 1], [1, 1]), null);
  const ang = anchorPoints({ kind: 'angular', lines: [[{ p: [0, 0] }, { p: [10, 0] }], [{ p: [0, 0] }, { p: [0, 6] }]] });
  nearV(ang.c, [0, 0]); nearV(ang.a, [10, 0]); nearV(ang.b, [0, 6]);
  // two edges meeting at a shallow angle: the text position picks the 14° quadrant, not the 166° one
  const t = Math.tan(14 * Math.PI / 180);
  const l1 = [[-10, 0], [0, 0]], l2 = [[0, 0], [12, 12 * t]];
  near(measureDim({ kind: 'angular' }, angularRays(l1[0], l1[1], l2[0], l2[1])), 166, 1e-9);
  near(measureDim({ kind: 'angular' }, angularRays(l1[0], l1[1], l2[0], l2[1], [8, 0.8])), 14, 1e-9);
  near(measureDim({ kind: 'angular' }, angularRays(l1[0], l1[1], l2[0], l2[1], [-8, 0.8])), 166, 1e-9);
});

test('dimension precision: the drawing\'s Linear / Angular Dimension Precision, a dimension\'s own over it', () => {
  // the lists: fractions 1/2 .. 1/128, decimal places of a degree 0 .. 8 shown 0, 0.1, 0.12 ..
  assert.deepEqual(LINEAR_PRECISIONS.map(linearPrecisionText), ['1/2', '1/4', '1/8', '1/16', '1/32', '1/64', '1/128']);
  assert.deepEqual(ANGULAR_PRECISIONS.map(angularPrecisionText), ['0', '0.1', '0.12', '0.123', '0.1234', '0.12345', '0.123456', '0.1234567', '0.12345678']);
  // a new drawing reads to 1/16 and whole degrees unless it is made with others
  assert.equal(newDrawing().style.denom, 16); assert.equal(newDrawing().style.angDecimals, 0);
  assert.equal(DEFAULT_STYLE.denom, 16); assert.equal(DEFAULT_STYLE.angDecimals, 0);
  const d32 = newDrawing({ style: { denom: 32, angDecimals: 2 } });
  assert.equal(d32.style.denom, 32); assert.equal(d32.style.angDecimals, 2); assert.equal(d32.style.dim, 'bare');
  // the document's Linear Dimension Precision: 10 21/32 reads 10 11/16 to 1/16 (to the nearest), 10 21/32 to 1/32
  const v = 10 + 21 / 32;
  const txt = (o) => (typeof o === 'string' ? o : `${o.prefix}${o.whole}${o.num ? ` ${o.num}/${o.den}` : ''}${o.suffix}`);
  assert.equal(txt(dimDisplay({ kind: 'linear' }, v, { dim: 'bare', denom: 16 })), '10 11/16');
  assert.equal(txt(dimDisplay({ kind: 'linear' }, v, { dim: 'bare', denom: 32 })), '10 21/32');
  assert.equal(txt(dimDisplay({ kind: 'linear' }, 10 + 1 / 128, { dim: 'bare', denom: 128 })), '10 1/128');
  assert.equal(txt(dimDisplay({ kind: 'linear' }, 10.3, { dim: 'bare', denom: 2 })), '10 1/2');
  // a dimension's own Linear Precision wins either way (finer or coarser than the document)
  assert.equal(txt(dimDisplay({ kind: 'linear', denom: 32 }, v, { dim: 'bare', denom: 16 })), '10 21/32');
  assert.equal(txt(dimDisplay({ kind: 'diameter', denom: 4 }, v, { dim: 'bare', denom: 64 })), 'Ø10 3/4');
  // angles: the document's Angular Dimension Precision, a dimension's own over it (0 included)
  assert.equal(dimDisplay({ kind: 'angular' }, 45.2468, { dim: 'bare', denom: 16, angDecimals: 0 }), '45°');
  assert.equal(dimDisplay({ kind: 'angular' }, 45.2468, { dim: 'bare', denom: 16, angDecimals: 2 }), '45.25°');
  assert.equal(dimDisplay({ kind: 'angular', decimals: 1 }, 45.2468, { dim: 'bare', denom: 16, angDecimals: 3 }), '45.2°');
  assert.equal(dimDisplay({ kind: 'angular', decimals: 0 }, 45.2468, { dim: 'bare', denom: 16, angDecimals: 3 }), '45°');
  assert.equal(dimDisplay({ kind: 'angular' }, 45.2468, { dim: 'bare', denom: 16 }), '45°'); // an older drawing without it
  // Angular Precision runs to 8 places
  assert.equal(angleText(12.123456789, 8), '12.12345679°');
  assert.equal(angleText(12.123456789, 12), '12.12345679°');
});

test('letters skip I, O, Q and continue past the alphabet', () => {
  const d = newDrawing();
  assert.equal(nextLetter(d), 'A');
  const used = 'ABCDEFGH'.split('').map((l) => ({ id: l, type: 'section', section: { letter: l } }));
  d.sheets[0].views.push(...used);
  assert.equal(nextLetter(d), 'J');
});

test('new drawings follow the standard: ANSI B, Drawn left blank, heading from project + title', () => {
  const d = newDrawing({ project: 'JOB 1042', title: 'Fan Skid' });
  assert.equal(d.size, 'B'); assert.equal(d.w, 17); assert.equal(d.h, 11);
  assert.equal(d.heading, 'JOB 1042 FAN SKID');
  assert.equal(d.title.drawn, '');
  assert.match(d.title.date, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
  for (const k of ['approved', 'checked', 'code', 'dwgNo', 'rev', 'weight']) assert.equal(d.title[k], '');
  d.sheets.push(newSheet(2));
  const t = titleFields(d, 1, { scaleText: '1:12', prefs: { company: 'Shop', logo: 'data:image/png;base64,AA' } });
  assert.equal(t.sheet, '2/2'); assert.equal(t.size, 'B'); assert.equal(t.scale, '1:12'); assert.equal(t.company, 'Shop');
  assert.equal(partsColumns('sheetmetal').map((c) => c.label).join('/'), 'ITEM/QTY/PART NAME');
  assert.equal(partsColumns('structural').map((c) => c.label).join('/'), 'ITEM/QTY/DESCRIPTION/MATERIAL');
});

test('projected views inherit scale and style; iso views draw visible edges', () => {
  const sh = newSheet(1);
  const base = { id: 'b', type: 'base', orient: 'front', scale: 1 / 12, at: [5, 5] };
  const top = { id: 't', type: 'projected', parent: 'b', side: 'top', at: [5, 2] };
  const iso = { id: 'i', type: 'projected', parent: 'b', side: 'iso-tr', at: [10, 2] };
  const det = { id: 'd', type: 'detail', parent: 't', detail: { c: [0, 0], r: 2, letter: 'B' }, scale: 1 / 4, at: [2, 8] };
  sh.views.push(base, top, iso, det);
  near(scaleOf(sh, top), 1 / 12);
  near(scaleOf(sh, det), 1 / 4);
  assert.equal(styleOf(sh, top), 'hidden');
  assert.equal(styleOf(sh, iso), 'visible');
  assert.deepEqual(dependents(sh, 'b').map((v) => v.id).sort(), ['d', 'i', 't']);
  nearV(viewFrame(sh, top).d, [0, 0, 1]);
  nearV(viewFrame(sh, det).d, [0, 0, 1]);
  assert.equal(viewFrame(sh, { type: 'projected', parent: 'gone', side: 'top' }), null);
});

test('standard layout: third-angle arrangement inside the drawing area, clear of a reserved parts list', () => {
  const info = { w: 17, h: 11 };
  const ext = { front: [120, 30], top: [120, 40], right: [40, 30], iso: [110, 70] };
  const L = layoutStandard(info, ext);
  assert.ok(L.at.top[1] < L.at.front[1], 'top above front');
  near(L.at.top[0], L.at.front[0]);
  assert.ok(L.at.right[0] > L.at.front[0], 'side right of front');
  near(L.at.right[1], L.at.front[1]);
  const tb = titleBlockRect(info);
  const s = L.scale;
  const boxes = Object.entries(L.at).map(([k, at]) => [at[0] - s * ext[k][0] / 2, at[1] - s * ext[k][1] / 2, at[0] + s * ext[k][0] / 2, at[1] + s * ext[k][1] / 2]);
  for (const b of boxes) {
    assert.ok(b[0] >= 0.375 && b[2] <= 16.625 && b[1] >= 0.375, `inside the border ${b}`);
    assert.ok(!(b[2] > tb.x && b[3] > tb.y), `clear of the title block ${b}`);
  }
  const R = layoutStandard(info, ext, { reserve: { w: 5.2, h: 2 } });
  assert.ok(R.tableAt && R.scale <= s + 1e-12);
  const ty = R.tableAnchor === 'bottom' ? R.tableAt[1] - 2 : R.tableAt[1];
  const tbox = [R.tableAt[0], ty, R.tableAt[0] + 5.2, ty + 2];
  for (const [k, at] of Object.entries(R.at)) {
    const b = [at[0] - R.scale * ext[k][0] / 2, at[1] - R.scale * ext[k][1] / 2, at[0] + R.scale * ext[k][0] / 2, at[1] + R.scale * ext[k][1] / 2];
    assert.ok(b[2] <= tbox[0] || b[0] >= tbox[2] || b[3] <= tbox[1] || b[1] >= tbox[3], `${k} clear of the parts list`);
  }
});

test('sheet model: views mapped to paper, section and detail callouts, dims follow their view, renders cleanly', () => {
  const d = newDrawing({ project: 'JOB 2075', title: 'Filter Tank' });
  const sh = d.sheets[0];
  const front = { id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [5, 6], label: 'FRONT VIEW' };
  const sec = { id: 's', type: 'section', parent: 'f', section: { a: [10, 20], b: [10, -20], toward: [30, 0], letter: 'A' }, at: [10, 6] };
  const det = { id: 'k', type: 'detail', parent: 'f', detail: { c: [0, 0], r: 5, letter: 'B' }, scale: 0.25, at: [3, 3] };
  sh.views.push(front, sec, det);
  sh.dims.push({ id: 'd1', kind: 'linear', view: 'f', orient: 'h', a: { p: [-20, -10] }, b: { p: [20, -10] }, off: [0, 2] });
  sh.dims.push({ id: 'd2', kind: 'diameter', view: 'f', circle: { c: [0, 0], r: 4 }, off: [1.5, -1.5] });
  sh.balloons.push({ id: 'b1', view: 'f', body: 'x', p: [20, 10], off: [3, -2] });
  sh.notes.push({ id: 'n1', view: 'f', off: [2, 1], leader: [0, 10], text: 'Weld all around' }, { id: 'n2', at: [1, 9.5], text: '*cold/mixed air' });
  sh.marks = [{ id: 'm1', kind: 'centermark', view: 'f', c: [0, 0], r: 4 }];
  const rect = [-20, -10, 20, -10, 20, 10, -20, 10, -20, -10];
  const views = new Map([
    ['f', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
    ['s', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [[-1, -1, 1, -1, 1, 1, -1, 1]], bend: [] } }],
  ]);
  const m = buildSheet(d, 0, { views, items: new Map([['x', 7]]), parts: new Map() });
  assert.equal(m.heading, 'JOB 2075 FILTER TANK');
  assert.equal(m.views.length, 3);
  const fv = m.views.find((v) => v.id === 'f');
  nearV(fv.curves.visible[0].slice(0, 2), [3, 7]); // (-20, -10) at scale 0.1 around (5, 6)
  const sv = m.views.find((v) => v.id === 's');
  assert.equal(sv.label, 'SECTION A-A');
  assert.equal(sv.sublabel, 'SCALE 1:10');
  const dv = m.views.find((v) => v.id === 'k');
  assert.deepEqual(dv.clip, { cx: 3, cy: 3, r: 1.25 });
  assert.equal(dv.label, 'DETAIL B'); assert.equal(dv.sublabel, 'SCALE 1:4');
  const cut = m.marks.find((x) => x.kind === 'section');
  // (0.118.0 c118y) the line drawn past the view stops 1/4 in past its lines (5 .. 7 on the paper)
  nearV(cut.a, [6, 4.75]); nearV(cut.b, [6, 7.25]);
  nearV(cut.dir, [-1, -0]); // removed side is +X (right): arrows look left
  const circ = m.marks.find((x) => x.kind === 'detail');
  assert.equal(circ.label, 'B'); near(circ.r, 0.5);
  assert.ok(m.marks.some((x) => x.kind === 'centermark'));
  const d1 = m.dims.find((x) => x.id === 'd1');
  nearV(d1.a, [3, 7]); nearV(d1.b, [7, 7]); nearV(d1.at, [5, 8]);
  assert.equal(d1.text.whole, '40');
  const d2 = m.dims.find((x) => x.id === 'd2');
  assert.equal(d2.text.prefix, 'Ø'); assert.equal(d2.text.whole, '8'); near(d2.r, 0.4);
  assert.equal(m.balloons[0].text, '7');
  nearV(m.balloons[0].leader, [7, 5]);
  const n1 = m.notes.find((x) => x.id === 'n1');
  nearV([n1.x, n1.y], [7, 7]); nearV(n1.leader, [5, 5]);
  assert.equal(m.title.sheet, '1/1'); assert.equal(m.title.scale, '1:10');
  // moving the view moves everything attached to it
  front.at = [6, 6];
  const m2 = buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
  nearV(m2.dims.find((x) => x.id === 'd1').at, [6, 8]);
  nearV(m2.marks.find((x) => x.kind === 'section').a, [7, 4.75]);
  const svg = renderSheetSVG(m);
  assert.ok(!/NaN/.test(svg));
  assert.ok(svg.includes('SECTION A-A') && svg.includes('DETAIL B') && svg.includes('Weld all around'));
});

test('view titles say where a view looks from: the view to the right of a SIDE VIEW is the BACK VIEW', () => {
  assert.equal(titleForDir([1, 0, 0]), 'SIDE VIEW');
  assert.equal(titleForDir([0, 1, 0]), 'BACK VIEW');
  assert.equal(titleForDir([0, -1, 0]), 'FRONT VIEW');
  assert.equal(titleForDir([0, 0, -1]), 'BOTTOM VIEW');
  assert.equal(titleForDir([-1, 0, 0]), 'LEFT SIDE VIEW');
  assert.equal(titleForDir([0.577, -0.577, 0.577]), 'ISO VIEW');
  assert.equal(titleForDir(null), 'ISO VIEW');
  const sh = newDrawing({}).sheets[0];
  const base = { id: 'b', type: 'base', orient: 'right', scale: 0.1, at: [4, 6] };
  const right = { id: 'r', type: 'projected', parent: 'b', side: 'right', at: [10, 6] };
  const up = { id: 'u', type: 'projected', parent: 'b', side: 'top', at: [4, 2] };
  const iso = { id: 'i', type: 'projected', parent: 'b', side: 'iso-tr', at: [12, 2] };
  const orphan = { id: 'o', type: 'projected', parent: 'gone', side: 'right', at: [1, 1] };
  sh.views.push(base, right, up, iso, orphan);
  assert.equal(projectedTitle(sh, right), 'BACK VIEW');
  assert.equal(projectedTitle(sh, up), 'TOP VIEW');
  assert.equal(projectedTitle(sh, iso), 'ISO VIEW');
  assert.equal(projectedTitle(sh, orphan), 'SIDE VIEW', 'no frame: named by its side');
  // first-angle: the view placed right of a front view looks from the left
  const sh1 = newDrawing({}).sheets[0];
  sh1.views.push({ id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [4, 6] }, { id: 'r', type: 'projected', parent: 'f', side: 'right', at: [10, 6] });
  assert.equal(projectedTitle(sh1, sh1.views[1], 'first'), 'LEFT SIDE VIEW');
});

test('a view label with no room under its dimensions goes over the view, above the dimensions there', () => {
  const rect = [-20, -10, 20, -10, 20, 10, -20, 10, -20, -10]; // 4 x 2 on paper at 1:10
  const views = new Map([
    ['t', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
    ['f', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
  ]);
  const sheetWith = (tAt, dims) => {
    const d = newDrawing({ project: 'P', title: 'T' });
    const sh = d.sheets[0];
    sh.views.push({ id: 't', type: 'base', orient: 'top', scale: 0.1, at: tAt, label: 'TOP VIEW' }, { id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [tAt[0], tAt[1] + 3.5], label: 'FRONT VIEW' });
    sh.dims.push(...dims);
    return buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
  };
  // a dimension 1.0 under the top view (box y 3.5..5.5 on paper): the label under it would sit on the front view (7..9)
  const below = { id: 'd1', kind: 'linear', view: 't', orient: 'h', a: { p: [-20, -10] }, b: { p: [20, -10] }, off: [0, 2.05] };
  let m = sheetWith([5, 4.5], [below]);
  let t = m.views.find((v) => v.id === 't');
  assert.ok(t.labelAt[1] < 3.5 - 0.2, `over the view (${t.labelAt})`);
  near(t.labelAt[0], 5);
  // a dimension over the view too: the label goes above it
  const over = { id: 'd2', kind: 'linear', view: 't', orient: 'h', a: { p: [-20, 10] }, b: { p: [20, 10] }, off: [0, -1.4] };
  m = sheetWith([5, 4.5], [below, over]);
  t = m.views.find((v) => v.id === 't');
  const overAt = m.dims.find((x) => x.id === 'd2').at[1];
  assert.ok(t.labelAt[1] < overAt - 0.2, `above the dimension over the view (${t.labelAt[1]} vs ${overAt})`);
  // no room over it either (the heading): right under the view, as before
  m = sheetWith([5, 2.3], [below]);
  t = m.views.find((v) => v.id === 't');
  near(t.labelAt[1], 3.3 + 0.35);
  // room under the dimensions: under them, as always
  const f = m.views.find((v) => v.id === 'f');
  assert.ok(f.labelAt[1] > 6.8, `the front view's label under it (${f.labelAt})`);
  // a dimension over the view measured to a point inside it (its extension line runs into the view): above it too
  const inside = { id: 'd4', kind: 'linear', view: 't', orient: 'h', a: { p: [-20, 10] }, b: { p: [8, 0] }, off: [0, -1.4] };
  m = sheetWith([5, 4.5], [below, inside]);
  t = m.views.find((v) => v.id === 't');
  const insideAt = m.dims.find((x) => x.id === 'd4').at[1];
  assert.ok(t.labelAt[1] < insideAt - 0.2, `above a dimension that reaches into the view (${t.labelAt[1]} vs ${insideAt})`);
  // nothing hanging under the view, the view below too close for a caption under it: over the view as well
  const d = newDrawing({ project: 'P', title: 'T' });
  d.sheets[0].views.push({ id: 't', type: 'base', orient: 'top', scale: 0.1, at: [5, 4.5], label: 'TOP VIEW' }, { id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [5, 6.9], label: 'FRONT VIEW' });
  m = buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
  t = m.views.find((v) => v.id === 't');
  assert.ok(t.labelAt[1] < 3.5 - 0.2, `nothing under it, no room: over the view (${t.labelAt})`);
});

test('a caption right under its view slides sideways off its own dimension there (0.15.2)', () => {
  const rect = [-20, -10, 20, -10, 20, 10, -20, 10, -20, -10]; // 4 x 2 on paper at 1:10
  const views = new Map([
    ['t', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
    ['f', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
  ]);
  const d = newDrawing({ project: 'P', title: 'T' });
  const sh = d.sheets[0];
  // the top view high on the sheet (no room over it: the heading), the front view close under it
  sh.views.push({ id: 't', type: 'base', orient: 'top', scale: 0.1, at: [5, 2.3], label: 'TOP VIEW' }, { id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [5, 5.8], label: 'FRONT VIEW' });
  // a dimension well under it (no room for the caption under it) and one right under the view, its text where the caption goes
  sh.dims.push({ id: 'd1', kind: 'linear', view: 't', orient: 'h', a: { p: [-20, -10] }, b: { p: [20, -10] }, off: [0, 2.05] });
  sh.dims.push({ id: 'd2', kind: 'linear', view: 't', orient: 'h', a: { p: [-20, -10] }, b: { p: [0, -10] }, off: [-1, 1.4] });
  const m = buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
  const t = m.views.find((v) => v.id === 't');
  near(t.labelAt[1], 3.3 + 0.35); // right under the view, as before
  const lw = (0.6 * 0.14 * 'TOP VIEW'.length) / 2;
  const box = layoutDim(m.dims.find((x) => x.id === 'd2')).bbox;
  const [x, y] = t.labelAt;
  const overlaps = x + lw > box[0] && x - lw < box[2] && y + 0.25 > box[1] && y - 0.16 < box[3];
  assert.ok(!overlaps, `the caption (${x.toFixed(2)}, ${y.toFixed(2)}) clear of the dimension's text ${box.map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(x - 5) > 0.2 && x - lw >= 3 - 1e-9 && x + lw <= 7 + 1e-9, `slid sideways within the view's width (${x})`);
  // nothing of its own there: centred under the view
  sh.dims.pop();
  const m2 = buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
  near(m2.views.find((v) => v.id === 't').labelAt[0], 5);
});

test('a caption over its view keeps above a balloon over the view', () => {
  const rect = [-20, -10, 20, -10, 20, 10, -20, 10, -20, -10];
  const views = new Map([
    ['t', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
    ['f', { center: [0, 0], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }],
  ]);
  const d = newDrawing({ project: 'P', title: 'T' });
  const sh = d.sheets[0];
  sh.views.push({ id: 't', type: 'base', orient: 'top', scale: 0.1, at: [5, 4.5], label: 'TOP VIEW' }, { id: 'f', type: 'base', orient: 'front', scale: 0.1, at: [5, 8], label: 'FRONT VIEW' });
  sh.dims.push({ id: 'd1', kind: 'linear', view: 't', orient: 'h', a: { p: [-20, -10] }, b: { p: [20, -10] }, off: [0, 2.05] });
  // a balloon centred 0.3 over the view's top edge (3.5), its leader to the part
  sh.balloons.push({ id: 'b1', view: 't', body: 'x', p: [0, 10], off: [0.2, -1.3] });
  const m = buildSheet(d, 0, { views, items: new Map([['x', 1]]), parts: new Map() });
  const t = m.views.find((v) => v.id === 't');
  const bl = m.balloons[0];
  assert.ok(bl.y < 3.5, `the balloon is over the view (${bl.y})`);
  assert.ok(t.labelAt[1] < bl.y - bl.r - 0.2, `the caption above the balloon (${t.labelAt[1]} vs ${bl.y - bl.r})`);
});
