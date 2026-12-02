import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/drawings/draftgeom.js';

const PI = Math.PI;
const near = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || 'value'}: ${a} vs ${b}`);
const ptNear = (p, q, eps = 1e-9) => {
  assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) <= eps, `point [${p}] vs [${q}]`);
};

// signed area of a bulge poly (counterclockwise positive), arcs included
function polyArea(poly) {
  const n = poly.pts.length;
  let a = 0;
  const m = poly.closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const p = poly.pts[i], q = poly.pts[(i + 1) % n];
    a += (p[0] * q[1] - q[0] * p[1]) / 2;
    const b = poly.bulges[i];
    if (b) {
      const da = 4 * Math.atan(b);
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const r = L / (2 * Math.sin(Math.abs(da) / 2));
      a += Math.sign(da) * (r * r / 2) * (Math.abs(da) - Math.sin(Math.abs(da)));
    }
  }
  return a;
}

test('arcFromBulge, bulgeOf, arcPoint, arcEnds', () => {
  const a = g.arcFromBulge([1, 0], [-1, 0], 1);
  ptNear(a.c, [0, 0]);
  near(a.r, 1);
  near(a.a0, 0);
  near(a.da, PI);
  near(g.bulgeOf(a), 1);
  ptNear(g.arcPoint(a, 0.5), [0, 1]);
  const [s, e] = g.arcEnds(a);
  ptNear(s, [1, 0]);
  ptNear(e, [-1, 0]);
  const cw = g.arcFromBulge([1, 0], [-1, 0], -1);
  near(cw.da, -PI);
  ptNear(g.arcPoint(cw, 0.5), [0, -1]);
  // a quarter arc: bulge tan(pi/8)
  const q = g.arcFromBulge([1, 0], [0, 1], Math.tan(PI / 8));
  ptNear(q.c, [0, 0]);
  near(q.r, 1);
  // a major arc: bulge 2 sweeps more than a semicircle
  const big = g.arcFromBulge([1, 0], [-1, 0], 2);
  assert.ok(big.da > PI);
  near(big.r * Math.sin(big.da / 2), 1);
  assert.equal(g.arcFromBulge([0, 0], [1, 0], 0), null);
  assert.equal(g.arcFromBulge([1, 1], [1, 1], 1), null);
  assert.equal(g.arcFromBulge([NaN, 0], [1, 0], 1), null);
});

test('arc3 and circle3', () => {
  const a = g.arc3([1, 0], [0, 1], [-1, 0]);
  ptNear(a.c, [0, 0]);
  near(a.r, 1);
  near(a.a0, 0);
  near(a.da, PI);
  const b = g.arc3([-1, 0], [0, 1], [1, 0]);
  near(b.a0, PI);
  near(b.da, -PI);
  assert.equal(g.arc3([0, 0], [1, 1], [2, 2]), null);
  const k = g.circle3([0, 0], [2, 0], [0, 2]);
  ptNear(k.c, [1, 1]);
  near(k.r, Math.SQRT2);
  assert.equal(g.circle3([0, 0], [1, 0], [2, 0]), null);
  assert.equal(g.circle3([0, 0], [0, 0], [2, 0]), null);
  assert.equal(g.circle3([0, 0], [1, 0], [NaN, 2]), null);
});

test('arcStartEndRadius', () => {
  const up = g.arcStartEndRadius([1, 0], [-1, 0], 1, [0, 5]);
  ptNear(up.c, [0, 0]);
  near(up.da, PI);
  ptNear(g.arcPoint(up, 0.5), [0, 1]);
  const down = g.arcStartEndRadius([0, 0], [2, 0], Math.SQRT2, [1, -5]);
  ptNear(down.c, [1, 1]);
  near(down.da, PI / 2);
  ptNear(g.arcPoint(down, 0.5), [1, 1 - Math.SQRT2]);
  const other = g.arcStartEndRadius([0, 0], [2, 0], Math.SQRT2, [1, 5]);
  ptNear(other.c, [1, -1]);
  near(other.da, -PI / 2);
  assert.equal(g.arcStartEndRadius([0, 0], [2, 0], 0.9, [1, 1]), null);
  assert.equal(g.arcStartEndRadius([0, 0], [0, 0], 1, [1, 1]), null);
  assert.equal(g.arcStartEndRadius([0, 0], [2, 0], -1, [1, 1]), null);
});

test('arcCenterEnds', () => {
  const ccw = g.arcCenterEnds([0, 0], [1, 0], [0, 2], true);
  near(ccw.r, 1);
  near(ccw.a0, 0);
  near(ccw.da, PI / 2);
  const cw = g.arcCenterEnds([0, 0], [1, 0], [0, 2], false);
  near(cw.da, -1.5 * PI);
  const full = g.arcCenterEnds([0, 0], [1, 0], [5, 0], true);
  near(full.da, 2 * PI);
  assert.equal(g.arcCenterEnds([0, 0], [0, 0], [1, 0], true), null);
  assert.equal(g.arcCenterEnds([0, 0], [1, 0], [0, 0], true), null);
});

test('arcTangent', () => {
  const a = g.arcTangent([0, 0], [5, 0], [1, 1]);
  ptNear(a.c, [0, 1]);
  near(a.r, 1);
  near(a.a0, -PI / 2);
  near(a.da, PI / 2);
  ptNear(g.arcPoint(a, 1), [1, 1]);
  const cw = g.arcTangent([0, 0], [1, 0], [1, -1]);
  ptNear(cw.c, [0, -1]);
  near(cw.da, -PI / 2);
  assert.equal(g.arcTangent([0, 0], [1, 0], [4, 0]), null);
  assert.equal(g.arcTangent([0, 0], [0, 0], [4, 1]), null);
  assert.equal(g.arcTangent([0, 0], [1, 0], [0, 0]), null);
});

test('filletArc', () => {
  const f = g.filletArc({ a: [0, 0], b: [10, 0] }, { a: [0, 0], b: [0, 10] }, 1, [5, 0], [0, 5]);
  ptNear(f.arc.c, [1, 1]);
  near(f.arc.r, 1);
  ptNear(f.t1, [1, 0]);
  ptNear(f.t2, [0, 1]);
  near(f.arc.da, -PI / 2);
  ptNear(g.arcPoint(f.arc, 0), [1, 0]);
  ptNear(g.arcPoint(f.arc, 1), [0, 1]);
  assert.equal(f.keep1, 'b');
  assert.equal(f.keep2, 'b');
  const g2 = g.filletArc({ a: [0, 0], b: [10, 0] }, { a: [0, 0], b: [0, 10] }, 1, [-5, 0], [0, -5]);
  ptNear(g2.arc.c, [-1, -1]);
  assert.equal(g2.keep1, 'a');
  assert.equal(g2.keep2, 'a');
  // lines meeting away from their endpoints, picks on mixed sides
  const g3 = g.filletArc({ a: [0, 0], b: [10, 0] }, { a: [3, -5], b: [3, 5] }, 0.5, [8, 0], [3, -4]);
  ptNear(g3.arc.c, [3.5, -0.5]);
  assert.equal(g3.keep1, 'b');
  assert.equal(g3.keep2, 'a');
  assert.equal(g.filletArc({ a: [0, 0], b: [1, 0] }, { a: [0, 1], b: [1, 1] }, 1, [0, 0], [0, 1]), null);
  assert.equal(g.filletArc({ a: [0, 0], b: [1, 0] }, { a: [0, 0], b: [0, 1] }, 0, [1, 0], [0, 1]), null);
  assert.equal(g.filletArc({ a: [0, 0], b: [0, 0] }, { a: [0, 0], b: [0, 1] }, 1, [1, 0], [0, 1]), null);
});

test('circleTTR', () => {
  const xAxis = { t: 'line', a: [0, 0], b: [1, 0] };
  // externally tangent to a circle sitting above the axis: the only solution
  const one = g.circleTTR(xAxis, [0, 0], { t: 'circle', c: [0, 3], r: 1 }, [0, 2], 1);
  ptNear(one.c, [0, 1]);
  near(one.r, 1);
  // three solutions; the picks choose the left one
  const circ = { t: 'circle', c: [0, 4], r: 2 };
  const left = g.circleTTR(xAxis, [-5, 0], circ, [-2, 3.5], 3);
  ptNear(left.c, [-Math.sqrt(24), 3]);
  const right = g.circleTTR(xAxis, [5, 0], circ, [2, 3.5], 3);
  ptNear(right.c, [Math.sqrt(24), 3]);
  const mid = g.circleTTR(xAxis, [0, 0], circ, [0, 2], 3);
  ptNear(mid.c, [0, 3]);
  // two lines: the corner circle
  const yAxis = { t: 'line', a: [0, 0], b: [0, 1] };
  const corner = g.circleTTR(xAxis, [5, 0], yAxis, [0, 5], 2);
  ptNear(corner.c, [2, 2]);
  // parallel lines of gap 6 with r = 1: no solution; concentric circles: none
  assert.equal(g.circleTTR(xAxis, [0, 0], { t: 'line', a: [0, 6], b: [1, 6] }, [0, 6], 1), null);
  assert.equal(g.circleTTR({ t: 'circle', c: [0, 0], r: 1 }, [1, 0], { t: 'circle', c: [0, 0], r: 5 }, [5, 0], 1), null);
  assert.equal(g.circleTTR(xAxis, [0, 0], yAxis, [0, 0], 0), null);
});

test('rect2, rect3, rectCenter', () => {
  const r = g.rect2([3, 4], [1, 1]);
  assert.deepEqual(r.pts, [[1, 1], [3, 1], [3, 4], [1, 4]]);
  assert.equal(r.closed, true);
  assert.deepEqual(r.bulges, [0, 0, 0, 0]);
  near(polyArea(r), 6);
  assert.equal(g.rect2([0, 0], [0, 5]), null);
  const r3 = g.rect3([0, 0], [4, 0], [1, 3]);
  assert.deepEqual(r3.pts, [[0, 0], [4, 0], [4, 3], [0, 3]]);
  const r3b = g.rect3([0, 0], [4, 0], [1, -2]);
  near(polyArea(r3b), 8);
  ptNear(r3b.pts[2], [4, -2]);
  assert.equal(g.rect3([0, 0], [4, 0], [9, 0]), null);
  assert.equal(g.rect3([0, 0], [0, 0], [9, 1]), null);
  const rc = g.rectCenter([5, 5], [7, 6]);
  assert.deepEqual(rc.pts, [[3, 4], [7, 4], [7, 6], [3, 6]]);
  assert.equal(g.rectCenter([5, 5], [5, 6]), null);
});

test('polygon', () => {
  const h = g.polygon([1, 1], [3, 1], 6, 'inscribed');
  assert.equal(h.pts.length, 6);
  ptNear(h.pts[0], [3, 1]);
  for (const p of h.pts) near(Math.hypot(p[0] - 1, p[1] - 1), 2);
  assert.ok(polyArea(h) > 0);
  near(polyArea(h), (3 * Math.sqrt(3) / 2) * 4);
  const sq = g.polygon([0, 0], [1, 0], 4, 'circumscribed');
  assert.equal(sq.pts.length, 4);
  near(polyArea(sq), 4);
  const mids = sq.pts.map((p, i) => {
    const q = sq.pts[(i + 1) % 4];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
  assert.ok(mids.some((m) => Math.hypot(m[0] - 1, m[1]) < 1e-9));
  assert.equal(g.polygon([0, 0], [1, 0], 2, 'inscribed'), null);
  assert.equal(g.polygon([0, 0], [1, 0], 2000, 'inscribed'), null);
  assert.equal(g.polygon([0, 0], [1, 0], 5.5, 'inscribed'), null);
  assert.equal(g.polygon([0, 0], [0, 0], 5, 'inscribed'), null);
  assert.equal(g.polygon([0, 0], [1, 0], 5, 'weird'), null);
});

test('slot', () => {
  const s = g.slot([0, 0], [4, 0], 2);
  assert.equal(s.pts.length, 4);
  assert.deepEqual(s.bulges, [0, 1, 0, 1]);
  near(polyArea(s), 8 + PI);
  ptNear(s.pts[0], [0, -1]);
  ptNear(s.pts[2], [4, 1]);
  assert.equal(g.slot([1, 1], [1, 1], 2), null);
  assert.equal(g.slot([0, 0], [1, 0], 0), null);
});

test('roundCorners', () => {
  const sq = g.rect2([0, 0], [10, 10]);
  const r = g.roundCorners(sq, 1);
  assert.equal(r.pts.length, 8);
  assert.equal(r.closed, true);
  near(r.bulges[0], Math.tan(PI / 8));
  near(r.bulges[1], 0);
  near(polyArea(r), 100 - (4 - PI));
  ptNear(r.pts[0], [0, 1]);
  ptNear(r.pts[1], [1, 0]);
  // radius reduced to half the 1-long sides
  const small = g.roundCorners(g.rect2([0, 0], [1, 1]), 5);
  assert.equal(small.pts.length, 8);
  near(polyArea(small), 1 - 0.25 * (4 - PI));
  // open poly: the ends are not corners
  const open = g.roundCorners({ pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false }, 1);
  assert.equal(open.pts.length, 4);
  assert.equal(open.closed, false);
  near(open.bulges[1], Math.tan(PI / 8));
  // a clockwise corner gives a negative bulge
  const cwOpen = g.roundCorners({ pts: [[0, 0], [10, 0], [10, -10]], bulges: [0, 0, 0], closed: false }, 1);
  assert.ok(cwOpen.bulges[1] < 0);
  // collinear vertex stays, corners next to arcs stay
  const col = g.roundCorners({ pts: [[0, 0], [5, 0], [10, 0], [10, 10]], bulges: [0, 0, 0, 0], closed: false }, 1);
  assert.equal(col.pts.length, 5);
  const sl = g.roundCorners(g.slot([0, 0], [4, 0], 2), 0.5);
  assert.equal(sl.pts.length, 4);
  // r <= 0 gives a copy
  const copy = g.roundCorners(sq, 0);
  assert.deepEqual(copy, sq);
  assert.notEqual(copy, sq);
  assert.equal(g.roundCorners(null, 1), null);
  assert.equal(g.roundCorners(sq, NaN), null);
});

test('ellipseFrom3, ellipsePoint, ellipseParamAt, ellipsePts', () => {
  const e = g.ellipseFrom3([0, 0], [4, 0], [0, 2]);
  assert.deepEqual(e.ax, [4, 0]);
  near(e.ratio, 0.5);
  ptNear(g.ellipsePoint(e, 0), [4, 0]);
  ptNear(g.ellipsePoint(e, PI / 2), [0, 2]);
  ptNear(g.ellipsePoint(e, PI), [-4, 0]);
  // a longer second axis swaps: the major axis turns 90 degrees
  const sw = g.ellipseFrom3([0, 0], [4, 0], [0, 6]);
  ptNear(sw.ax, [0, 6]);
  near(sw.ratio, 4 / 6);
  ptNear(g.ellipsePoint(sw, PI / 2), [-4, 0]);
  // a tilted axis
  const tilt = g.ellipseFrom3([1, 1], [1, 4], [3, 1]);
  near(tilt.ratio, 2 / 3);
  assert.equal(g.ellipseFrom3([0, 0], [0, 0], [1, 1]), null);
  assert.equal(g.ellipseFrom3([0, 0], [4, 0], [2, 0]), null);
  near(g.ellipseParamAt(e, [0, 5]), PI / 2);
  near(g.ellipseParamAt(e, [-3, 0]), PI);
  const t = g.ellipseParamAt(e, [4, 4]);
  const p = g.ellipsePoint(e, t);
  near(p[0], p[1]);
  near(g.ellipseParamAt(e, [1, -1e-3]) > 3 * PI / 2 ? 1 : 0, 1);
  assert.equal(g.ellipseParamAt(e, [0, 0]), null);
  const pts = g.ellipsePts(e, 0, 2 * PI);
  assert.equal(pts.length, 73);
  ptNear(pts[0], pts[72], 1e-9);
  for (const q of pts) near((q[0] / 4) ** 2 + (q[1] / 2) ** 2, 1);
  const half = g.ellipsePts(e, 0, PI, 10);
  assert.equal(half.length, 11);
  ptNear(half[5], [0, 2]);
  assert.equal(g.ellipsePts(e, 0, PI).length, 37);
  assert.equal(g.ellipsePts(e, 0, 0.1).length, 9);
  assert.equal(g.ellipsePts(e, 2, 1), null);
});

test('splineBeziers and splinePts', () => {
  const two = g.splineBeziers([[0, 0], [3, 0]], false);
  assert.equal(two.length, 1);
  assert.deepEqual(two[0], [[0, 0], [1, 0], [2, 0], [3, 0]]);
  const pts = [[0, 0], [1, 1], [2, 0], [3, 1]];
  const open = g.splineBeziers(pts, false);
  assert.equal(open.length, 3);
  open.forEach((s, i) => {
    ptNear(s[0], pts[i]);
    ptNear(s[3], pts[i + 1]);
  });
  // continuity of tangents between neighbouring segments
  const t1 = [open[0][3][0] - open[0][2][0], open[0][3][1] - open[0][2][1]];
  const t2 = [open[1][1][0] - open[1][0][0], open[1][1][1] - open[1][0][1]];
  near(t1[0] * t2[1] - t1[1] * t2[0], 0, 1e-9);
  const closed = g.splineBeziers([[0, 0], [2, 0], [2, 2], [0, 2]], true);
  assert.equal(closed.length, 4);
  ptNear(closed[3][3], [0, 0]);
  // repeated neighbours are dropped
  assert.equal(g.splineBeziers([[0, 0], [0, 0], [1, 1], [1, 1], [2, 0]], false).length, 2);
  // collinear evenly spaced points stay on the line
  for (const s of g.splineBeziers([[0, 0], [1, 0], [2, 0], [3, 0]], false)) for (const p of s) near(p[1], 0);
  assert.equal(g.splineBeziers([[1, 1], [1, 1]], false), null);
  assert.equal(g.splineBeziers([[1, 1]], false), null);
  assert.equal(g.splineBeziers([[1, 1], [NaN, 2]], false), null);
  const sp = g.splinePts([[0, 0], [1, 1], [2, 0]], false, 4);
  assert.equal(sp.length, 9);
  ptNear(sp[0], [0, 0]);
  ptNear(sp[4], [1, 1]);
  ptNear(sp[8], [2, 0]);
  assert.equal(g.splinePts([[0, 0], [1, 1], [2, 0]], false).length, 33);
  const loop = g.splinePts([[0, 0], [2, 0], [2, 2], [0, 2]], true, 2);
  assert.equal(loop.length, 9);
  ptNear(loop[0], loop[8]);
  assert.equal(g.splinePts([[0, 0]], false), null);
});

test('polyElems and polyPts', () => {
  const sq = g.rect2([0, 0], [2, 2]);
  const el = g.polyElems(sq);
  assert.equal(el.length, 4);
  assert.ok(el.every((x) => x.t === 'line'));
  assert.deepEqual(el[3], { t: 'line', a: [0, 2], b: [0, 0] });
  const sl = g.polyElems(g.slot([0, 0], [4, 0], 2));
  assert.deepEqual(sl.map((x) => x.t), ['line', 'arc', 'line', 'arc']);
  ptNear(sl[1].c, [4, 0]);
  near(sl[1].da, PI);
  const open = g.polyElems({ pts: [[0, 0], [1, 0], [1, 1]], bulges: [0, 0, 0], closed: false });
  assert.equal(open.length, 2);
  assert.equal(g.polyPts(sq).length, 4);
  assert.equal(g.polyPts(g.slot([0, 0], [4, 0], 2), 8).length, 4 + 2 * 15);
  assert.equal(g.polyPts(g.slot([0, 0], [4, 0], 2), 2).length, 4 + 2 * 3);
  assert.equal(g.polyPts({ pts: [[0, 0], [1, 0], [1, 1]], bulges: [0, 0, 0], closed: false }).length, 3);
  for (const p of g.polyPts(g.slot([0, 0], [4, 0], 2))) assert.ok(Math.abs(p[1]) <= 1 + 1e-9);
  assert.equal(g.polyElems({ pts: [[0, 0]], bulges: [0], closed: false }), null);
  assert.equal(g.polyPts(null), null);
});

test('offsetPoly', () => {
  const sq = g.rect2([0, 0], [1, 1]);
  const inner = g.offsetPoly(sq, 0.1);
  assert.equal(inner.pts.length, 4);
  assert.equal(inner.closed, true);
  assert.deepEqual(inner.bulges, [0, 0, 0, 0]);
  ptNear(inner.pts[0], [0.1, 0.1]);
  ptNear(inner.pts[2], [0.9, 0.9]);
  near(polyArea(inner), 0.64);
  const outer = g.offsetPoly(sq, -0.2);
  near(polyArea(outer), 1.4 * 1.4);
  const line = g.offsetPoly({ pts: [[0, 0], [10, 0]], bulges: [0, 0], closed: false }, 1);
  assert.deepEqual(line.pts, [[0, 1], [10, 1]]);
  const right = g.offsetPoly({ pts: [[0, 0], [10, 0]], bulges: [0, 0], closed: false }, -1);
  assert.deepEqual(right.pts, [[0, -1], [10, -1]]);
  // miter at an open right-angle corner
  const L = g.offsetPoly({ pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false }, 1);
  assert.equal(L.pts.length, 3);
  ptNear(L.pts[1], [9, 1]);
  // a sharp turn on the outside is bevelled
  const sharp = g.offsetPoly({ pts: [[0, 0], [10, 0], [0, 1]], bulges: [0, 0, 0], closed: false }, -0.1);
  assert.equal(sharp.pts.length, 4);
  // collinear and repeated vertices are dropped
  const col = g.offsetPoly({ pts: [[0, 0], [5, 0], [5, 0], [10, 0]], bulges: [0, 0, 0, 0], closed: false }, 1);
  assert.equal(col.pts.length, 2);
  // arcs are tessellated: a full circle offset inward
  const circ = { pts: [[1, 0], [-1, 0]], bulges: [1, 1], closed: true };
  const ci = g.offsetPoly(circ, 0.5);
  for (const p of ci.pts) near(Math.hypot(p[0], p[1]), 0.5, 1e-2);
  assert.equal(g.offsetPoly({ pts: [[0, 0], [0, 0]], bulges: [0, 0], closed: false }, 1), null);
  assert.equal(g.offsetPoly(sq, NaN), null);
  assert.equal(g.offsetPoly(null, 1), null);
});

test('dlineSides', () => {
  const path = [[0, 0], [10, 0]];
  const c = g.dlineSides(path, 2, 'center');
  assert.deepEqual(c.left, [[0, 1], [10, 1]]);
  assert.deepEqual(c.right, [[0, -1], [10, -1]]);
  const l = g.dlineSides(path, 2, 'left');
  assert.deepEqual(l.left, path);
  assert.deepEqual(l.right, [[0, -2], [10, -2]]);
  const r = g.dlineSides(path, 2, 'right');
  assert.deepEqual(r.right, path);
  assert.deepEqual(r.left, [[0, 2], [10, 2]]);
  assert.equal(g.dlineSides(path, 0, 'center'), null);
  assert.equal(g.dlineSides([[1, 1], [1, 1]], 2, 'center'), null);
  assert.equal(g.dlineSides(path, 2, 'diagonal'), null);
});

test('elemsLength and pointsAlong', () => {
  const line = { t: 'line', a: [0, 0], b: [3, 4] };
  near(g.elemsLength([line]), 5);
  near(g.elemsLength([{ t: 'arc', c: [0, 0], r: 2, a0: 0, da: PI }]), 2 * PI);
  near(g.elemsLength([{ t: 'circle', c: [0, 0], r: 1 }]), 2 * PI);
  near(g.elemsLength([line, { t: 'circle', c: [0, 0], r: 1 }]), 5 + 2 * PI);
  assert.equal(g.elemsLength(null), 0);
  const ten = [{ t: 'line', a: [0, 0], b: [10, 0] }];
  const four = g.pointsAlong(ten, { count: 4 });
  assert.equal(four.length, 3);
  ptNear(four[0].p, [2.5, 0]);
  ptNear(four[1].p, [5, 0]);
  ptNear(four[2].p, [7.5, 0]);
  near(four[0].ang, 0);
  const step = g.pointsAlong(ten, { step: 3, from: 'start' });
  assert.deepEqual(step.map((s) => s.p[0]), [3, 6, 9]);
  const exact = g.pointsAlong(ten, { step: 5, from: 'start' });
  assert.deepEqual(exact.map((s) => s.p[0]), [5, 10]);
  const end = g.pointsAlong(ten, { step: 4, from: 'end' });
  assert.deepEqual(end.map((s) => s.p[0]), [6, 2]);
  // a chain: along the second element
  const chain = [{ t: 'line', a: [0, 0], b: [4, 0] }, { t: 'line', a: [4, 0], b: [4, 4] }];
  const mid = g.pointsAlong(chain, { count: 2 });
  ptNear(mid[0].p, [4, 0]);
  const m3 = g.pointsAlong(chain, { count: 4 });
  ptNear(m3[2].p, [4, 2]);
  near(m3[2].ang, PI / 2);
  // a circle element is closed: N points from angle 0, counterclockwise
  const ring = g.pointsAlong([{ t: 'circle', c: [0, 0], r: 2 }], { count: 4 });
  assert.equal(ring.length, 4);
  ptNear(ring[0].p, [2, 0]);
  near(ring[0].ang, PI / 2);
  ptNear(ring[1].p, [0, 2]);
  // a closed chain gives N points too
  const closed = g.polyElems(g.rect2([0, 0], [4, 4]));
  const cp = g.pointsAlong(closed, { count: 4 });
  assert.equal(cp.length, 4);
  ptNear(cp[0].p, [0, 0]);
  ptNear(cp[1].p, [4, 0]);
  // arcs go by their sweep direction
  const cwArc = g.pointsAlong([{ t: 'arc', c: [0, 0], r: 1, a0: PI / 2, da: -PI }], { count: 2 });
  ptNear(cwArc[0].p, [1, 0]);
  near(cwArc[0].ang, -PI / 2);
  assert.equal(g.pointsAlong(ten, { count: 0 }), null);
  assert.equal(g.pointsAlong(ten, { step: 0 }), null);
  assert.equal(g.pointsAlong([], { count: 3 }), null);
  assert.equal(g.pointsAlong([{ t: 'line', a: [0, 0], b: [0, 0] }], { count: 3 }), null);
});

test('nearestOnElem', () => {
  const line = { t: 'line', a: [0, 0], b: [10, 0] };
  const a = g.nearestOnElem(line, [4, 3]);
  ptNear(a.p, [4, 0]);
  near(a.d, 3);
  near(a.u, 0.4);
  const b = g.nearestOnElem(line, [15, 0]);
  ptNear(b.p, [10, 0]);
  near(b.u, 1);
  near(b.d, 5);
  const arc = { t: 'arc', c: [0, 0], r: 1, a0: 0, da: PI / 2 };
  const c = g.nearestOnElem(arc, [2, 2]);
  ptNear(c.p, [Math.SQRT1_2, Math.SQRT1_2]);
  near(c.u, 0.5);
  near(c.d, Math.hypot(2, 2) - 1);
  const d = g.nearestOnElem(arc, [2, -1]);
  ptNear(d.p, [1, 0]);
  near(d.u, 0);
  const e = g.nearestOnElem(arc, [-0.1, 3]);
  ptNear(e.p, [0, 1]);
  near(e.u, 1);
  const circ = g.nearestOnElem({ t: 'circle', c: [0, 0], r: 2 }, [0, 5]);
  ptNear(circ.p, [0, 2]);
  near(circ.d, 3);
  near(circ.u, 0.25);
  const cwArc = g.nearestOnElem({ t: 'arc', c: [0, 0], r: 1, a0: 0, da: -PI / 2 }, [1, -1]);
  ptNear(cwArc.p, [Math.SQRT1_2, -Math.SQRT1_2]);
  assert.equal(g.nearestOnElem({ t: 'line', a: [1, 1], b: [1, 1] }, [0, 0]), null);
  assert.equal(g.nearestOnElem(line, [NaN, 0]), null);
});

test('intersectElems', () => {
  const h = { t: 'line', a: [0, 0], b: [10, 0] };
  const v = { t: 'line', a: [4, -2], b: [4, 2] };
  const x = g.intersectElems(h, v);
  assert.equal(x.length, 1);
  ptNear(x[0], [4, 0]);
  assert.deepEqual(g.intersectElems(h, { t: 'line', a: [4, 1], b: [4, 5] }), []);
  assert.deepEqual(g.intersectElems(h, { t: 'line', a: [0, 1], b: [10, 1] }), []);
  assert.deepEqual(g.intersectElems(h, { t: 'line', a: [2, 0], b: [20, 0] }), []);
  const circ = { t: 'circle', c: [5, 0], r: 2 };
  const two = g.intersectElems(h, circ);
  assert.equal(two.length, 2);
  assert.ok(two.some((p) => Math.abs(p[0] - 3) < 1e-9) && two.some((p) => Math.abs(p[0] - 7) < 1e-9));
  const tangent = g.intersectElems(h, { t: 'circle', c: [5, 2], r: 2 });
  assert.equal(tangent.length, 1);
  ptNear(tangent[0], [5, 0]);
  // a segment that stops short of the circle
  assert.equal(g.intersectElems({ t: 'line', a: [0, 0], b: [4, 0] }, circ).length, 1);
  // a half arc, bounded
  const upper = { t: 'arc', c: [5, 0], r: 2, a0: 0, da: PI };
  const lineDown = { t: 'line', a: [5, -5], b: [5, 5] };
  const ua = g.intersectElems(lineDown, upper);
  assert.equal(ua.length, 1);
  ptNear(ua[0], [5, 2]);
  assert.equal(g.intersectElems({ t: 'line', a: [3, -5], b: [3, 5] }, upper).length, 1);
  assert.equal(g.intersectElems({ t: 'line', a: [4, -5], b: [4, -1] }, upper).length, 0);
  // clockwise arc
  const cw = { t: 'arc', c: [0, 0], r: 1, a0: 0, da: -PI / 2 };
  const hit = g.intersectElems({ t: 'line', a: [0, -5], b: [5, -5] }, cw);
  assert.equal(hit.length, 0);
  const hit2 = g.intersectElems({ t: 'line', a: [0.5, -5], b: [0.5, 5] }, cw);
  assert.equal(hit2.length, 1);
  ptNear(hit2[0], [0.5, -Math.sqrt(0.75)]);
  // circle-circle, arc-arc, arc-circle
  const cc = g.intersectElems({ t: 'circle', c: [0, 0], r: 1 }, { t: 'circle', c: [1, 0], r: 1 });
  assert.equal(cc.length, 2);
  for (const p of cc) near(p[0], 0.5);
  assert.equal(g.intersectElems({ t: 'circle', c: [0, 0], r: 1 }, { t: 'circle', c: [2, 0], r: 1 }).length, 1);
  assert.equal(g.intersectElems({ t: 'circle', c: [0, 0], r: 1 }, { t: 'circle', c: [5, 0], r: 1 }).length, 0);
  assert.deepEqual(g.intersectElems({ t: 'circle', c: [0, 0], r: 1 }, { t: 'circle', c: [0, 0], r: 1 }), []);
  assert.deepEqual(g.intersectElems({ t: 'circle', c: [0, 0], r: 1 }, { t: 'circle', c: [0, 0], r: 2 }), []);
  const a1 = { t: 'arc', c: [0, 0], r: 1, a0: 0, da: PI };
  const a2 = { t: 'arc', c: [1, 0], r: 1, a0: 0, da: PI };
  const aa = g.intersectElems(a1, a2);
  assert.equal(aa.length, 1);
  ptNear(aa[0], [0.5, Math.sqrt(0.75)]);
  const lower = { t: 'arc', c: [1, 0], r: 1, a0: PI, da: PI };
  assert.equal(g.intersectElems(a1, lower).length, 0);
  assert.equal(g.intersectElems(a1, { t: 'circle', c: [1, 0], r: 1 }).length, 1);
  assert.deepEqual(g.intersectElems(null, h), []);
});

test('breakLine', () => {
  const b = g.breakLine([0, 0], [10, 0], 2);
  assert.equal(b.length, 6);
  ptNear(b[0], [0, 0]);
  ptNear(b[1], [4, 0]);
  ptNear(b[2], [5 - 1 / 3, 1.2]);
  ptNear(b[3], [5 + 1 / 3, -1.2]);
  ptNear(b[4], [6, 0]);
  ptNear(b[5], [10, 0]);
  assert.deepEqual(g.breakLine([0, 0], [2.9, 0], 2), [[0, 0], [2.9, 0]]);
  assert.equal(g.breakLine([0, 0], [0, 0], 2), null);
  assert.equal(g.breakLine([0, 0], [5, 0], 0), null);
  assert.equal(g.breakLine([0, 0], [5, NaN], 1), null);
});

test('insulationPts', () => {
  const w = 2;
  const pts = g.insulationPts([0, 0], [10, 0], w);
  // k = round(10 / 1) = 10 loops, 24 samples each
  assert.equal(pts.length, 241);
  // it starts at the first loop's back and ends at the last loop's front: x runs from 0 to 10 and never past
  assert.ok(Math.abs(pts[0][0]) < 1e-9 && Math.abs(pts[240][0] - 10) < 1e-9, JSON.stringify([pts[0], pts[240]]));
  for (const p of pts) {
    assert.ok(Math.abs(p[1]) <= w / 2 + 1e-9, 'inside the width');
    assert.ok(p[0] >= -1e-9 && p[0] <= 10 + 1e-9, 'between the ends');
  }
  assert.ok(pts.some((p) => p[1] > 0.99) && pts.some((p) => p[1] < -0.99));
  // it loops back on itself: x is not monotonic
  let back = false;
  for (let i = 1; i < pts.length; i++) if (pts[i][0] < pts[i - 1][0] - 1e-12) back = true;
  assert.ok(back);
  // along a tilted line it stays within w/2 of the line
  const t = g.insulationPts([0, 0], [3, 4], 1);
  for (const p of t) assert.ok(Math.abs((4 * p[0] - 3 * p[1]) / 5) <= 0.5 + 1e-9);
  assert.equal(g.insulationPts([0, 0], [0, 0], 1), null);
  assert.equal(g.insulationPts([0, 0], [1, 0], 0), null);
  // a short run still gets one loop
  assert.equal(g.insulationPts([0, 0], [0.1, 0], 2).length, 25);
});

test('arrowHead', () => {
  const f = g.arrowHead([10, 0], [1, 0], 3, 'filled');
  assert.equal(f.closed, true);
  ptNear(f.pts[0], [10, 0]);
  ptNear(f.pts[1], [7, 1]);
  ptNear(f.pts[2], [7, -1]);
  const o = g.arrowHead([10, 0], [5, 0], 3, 'open');
  assert.equal(o.closed, false);
  ptNear(o.pts[0], [7, 1]);
  ptNear(o.pts[1], [10, 0]);
  ptNear(o.pts[2], [7, -1]);
  const d = g.arrowHead([2, 3], [0, 1], 4, 'dot');
  ptNear(d.circle.c, [2, 3]);
  near(d.circle.r, 1);
  const t = g.arrowHead([5, 5], [1, 0], 2, 'tick');
  ptNear(t.line[0], [5 - Math.SQRT1_2, 5 - Math.SQRT1_2]);
  ptNear(t.line[1], [5 + Math.SQRT1_2, 5 + Math.SQRT1_2]);
  near(Math.hypot(t.line[1][0] - t.line[0][0], t.line[1][1] - t.line[0][1]), 2);
  assert.equal(g.arrowHead([0, 0], [0, 0], 3, 'filled'), null);
  assert.equal(g.arrowHead([0, 0], [1, 0], 0, 'filled'), null);
  assert.equal(g.arrowHead([0, 0], [1, 0], 3, 'star'), null);
});
