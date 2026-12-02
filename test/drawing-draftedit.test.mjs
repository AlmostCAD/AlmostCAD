import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/drawings/draftedit.js';
import { polyPts, arcPoint } from '../src/drawings/draftgeom.js';

const PI = Math.PI;
const near = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || 'value'}: ${a} vs ${b}`);
const ptNear = (p, q, eps = 1e-9) => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) <= eps, `point [${p}] vs [${q}]`);
const ptsNear = (A, B, eps = 1e-9) => {
  assert.equal(A.length, B.length, `point count ${A.length} vs ${B.length}`);
  A.forEach((p, i) => ptNear(p, B[i], eps));
};
const line = (a, b, extra = {}) => ({ id: 'L', kind: 'line', style: 'thin', a, b, ...extra });
const seg = (a, b) => ({ t: 'line', a, b });
const rectPline = (x0, y0, x1, y1) => ({
  id: 'R', kind: 'pline', style: 'medium', pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], bulges: [0, 0, 0, 0], closed: true,
});

// ------------------------------------------------------------------------------------------------ affine maps

test('affine maps: build, compose and read back', () => {
  ptNear(E.mApply(E.mMove([2, 3]), [1, 1]), [3, 4]);
  ptNear(E.mApply(E.mRotate([1, 0], PI / 2), [2, 0]), [1, 1]);
  ptNear(E.mApply(E.mMirror([0, 0], [1, 0]), [3, 2]), [3, -2]);
  ptNear(E.mApply(E.mMirror([0, 1], [1, 2]), [0, 0]), [-1, 1]);
  ptNear(E.mApply(E.mScale([1, 1], 2), [2, 3]), [3, 5]);
  ptNear(E.mApply(E.M_ID, [7, 8]), [7, 8]);
  // A after B: move then rotate is not rotate then move
  const M = E.mMul(E.mRotate([0, 0], PI / 2), E.mMove([1, 0]));
  ptNear(E.mApply(M, [0, 0]), [0, 1]);
  const N = E.mMul(E.mMove([1, 0]), E.mRotate([0, 0], PI / 2));
  ptNear(E.mApply(N, [1, 0]), [1, 1]);
  ptNear(E.mLinear(E.mMove([5, 5]), [1, 2]), [1, 2]);
  near(E.mDet(E.mRotate([3, 3], 1)), 1);
  near(E.mDet(E.mMirror([0, 0], [1, 1])), -1);
  near(E.mScaleOf(E.mScale([0, 0], -3)), 3);
  near(E.mAngleOf(E.mRotate([4, 4], 0.7)), 0.7);
  assert.equal(E.mMirror([1, 1], [1, 1]), null);
  assert.equal(E.mApply([1, 2], [0, 0]), null);
});

test('transformDraft: scale doubles a circle, move/rotate points', () => {
  const c = { id: 'c1', kind: 'circle', style: 'thin', color: '#d00000', c: [1, 1], r: 3 };
  const s = E.transformDraft(c, E.mScale([0, 0], 2));
  assert.deepEqual(s.c, [2, 2]);
  near(s.r, 6);
  assert.equal(s.id, 'c1');
  assert.equal(s.color, '#d00000');
  assert.equal(c.r, 3); // not mutated
  const l = E.transformDraft(line([0, 0], [4, 0]), E.mRotate([0, 0], PI / 2));
  ptNear(l.a, [0, 0]);
  ptNear(l.b, [0, 4]);
  assert.equal(E.transformDraft(c, [1, 2]), null);
});

test('transformDraft: a mirrored arc keeps its points on the mirrored circle, start to start', () => {
  const arc = { kind: 'arc', style: 'thin', c: [1, 0], r: 5, a0: 0, da: PI / 2 };
  const M = E.mMirror([0, 0], [0, 1]); // x -> -x
  const m = E.transformDraft(arc, M);
  ptNear(m.c, [-1, 0]);
  near(m.da, -PI / 2);
  ptNear(arcPoint(m, 0), E.mApply(M, arcPoint(arc, 0)));
  ptNear(arcPoint(m, 1), E.mApply(M, arcPoint(arc, 1)));
  ptNear(arcPoint(m, 0.5), E.mApply(M, arcPoint(arc, 0.5)));
  const r = E.transformDraft(arc, E.mRotate([0, 0], PI / 2));
  near(r.a0, PI / 2);
  near(r.da, PI / 2);
});

test('transformDraft: pline / region bulges, ellipse range, dline, xline, symbol', () => {
  const pl = { kind: 'pline', pts: [[0, 0], [2, 0], [2, 2]], bulges: [0.5, 0, 0], closed: false };
  const mp = E.transformDraft(pl, E.mMirror([0, 0], [1, 0]));
  assert.deepEqual(mp.bulges, [-0.5, 0, 0]);
  ptNear(mp.pts[2], [2, -2]);
  const rg = { kind: 'region', loops: [{ pts: [[0, 0], [1, 0], [1, 1]], bulges: [0.2, 0, 0] }], fill: 'solid' };
  const mr = E.transformDraft(rg, E.mMirror([0, 0], [1, 0]));
  assert.deepEqual(mr.loops[0].bulges, [-0.2, 0, 0]);
  const el = { kind: 'ellipse', c: [0, 0], ax: [4, 0], ratio: 0.5, t0: 0.5, t1: 1.5 };
  const me = E.transformDraft(el, E.mScale([0, 0], 2));
  ptNear(me.ax, [8, 0]);
  near(me.ratio, 0.5);
  const mm = E.transformDraft(el, E.mMirror([0, 0], [1, 0]));
  near(mm.t0, -1.5);
  near(mm.t1, -0.5);
  const dl = E.transformDraft({ kind: 'dline', pts: [[0, 0], [5, 0]], w: 2, just: 'left', caps: 'both' }, E.mMirror([0, 0], [1, 0]));
  assert.equal(dl.just, 'right');
  const xl = E.transformDraft({ kind: 'xline', p: [1, 0], dir: [2, 0] }, E.mRotate([0, 0], PI / 2));
  ptNear(xl.p, [0, 1]);
  ptNear(xl.dir, [0, 1]);
  const sc = E.transformDraft({ kind: 'donut', c: [0, 0], r0: 1, r1: 2 }, E.mScale([0, 0], 3));
  assert.deepEqual([sc.r0, sc.r1], [3, 6]);
});

test('transformDraft: a rotated symbol turns its ang, a mirrored one flips', () => {
  const sym = { id: 's', kind: 'symbol', sym: 'damper', at: [1, 0], ang: 30, size: 12, len: 4 };
  const r = E.transformDraft(sym, E.mRotate([0, 0], PI / 2));
  ptNear(r.at, [0, 1]);
  near(r.ang, 120, 1e-9);
  const s2 = E.transformDraft(sym, E.mScale([0, 0], 2));
  assert.deepEqual([s2.size, s2.len], [24, 8]);
  const m = E.transformDraft(sym, E.mMirror([0, 0], [1, 0]));
  near(m.ang, -30, 1e-9);
  assert.equal(m.flip, true);
  assert.equal(E.transformDraft(m, E.mMirror([0, 0], [1, 0])).flip, false);
  const ar = E.transformDraft({ kind: 'arrow', a: [0, 0], b: [1, 0], size: 0.125 }, E.mScale([0, 0], 2));
  near(ar.size, 0.25);
});

// ------------------------------------------------------------------------------------------------ cutting

test('pathOf: paths of the cuttable kinds', () => {
  assert.equal(E.pathOf(line([0, 0], [3, 4])).length, 5);
  const c = E.pathOf({ kind: 'circle', c: [0, 0], r: 1 });
  assert.equal(c.closed, true);
  near(c.length, 2 * PI);
  const p = E.pathOf(rectPline(0, 0, 10, 5));
  assert.equal(p.closed, true);
  assert.equal(p.elems.length, 4);
  near(p.length, 30);
  const a = E.pathOf({ kind: 'arc', c: [0, 0], r: 2, a0: 0, da: PI });
  near(a.length, 2 * PI);
  assert.equal(E.pathOf({ kind: 'matchline', a: [0, 0], b: [0, 2], text: 'A' }).length, 2);
  const e = E.pathOf({ kind: 'ellipse', c: [0, 0], ax: [10, 0], ratio: 0.5 });
  assert.equal(e.closed, true);
  assert.ok(Math.abs(e.length - 48.4422) < 0.05);
  assert.ok(E.pathOf({ kind: 'spline', pts: [[0, 0], [5, 3], [10, 0]], closed: false }).length > 10);
  assert.equal(E.pathOf({ kind: 'symbol', sym: 'north', at: [0, 0] }), null);
  assert.equal(E.pathOf({ kind: 'point', p: [0, 0] }), null);
  assert.equal(E.pathOf(null), null);
});

test('crossParams: distances along the path, ends left out', () => {
  const d = line([0, 0], [10, 0]);
  const cut = [seg([3, -1], [3, 1]), seg([7, -1], [7, 1]), seg([10, -1], [10, 1]), seg([0, -1], [0, 1]), seg([5, 1], [5, 2])];
  assert.deepEqual(E.crossParams(d, cut), [3, 7]);
  const circ = { kind: 'circle', c: [0, 0], r: 5 };
  const cs = E.crossParams(circ, [seg([3, -10], [3, 10])]);
  assert.equal(cs.length, 2);
  near(cs[0], 5 * Math.atan2(4, 3));
  near(cs[1], 5 * (2 * PI - Math.atan2(4, 3)));
  // a cutting circle
  const hits = E.crossParams(d, [{ t: 'circle', c: [5, 0], r: 2 }]);
  assert.equal(hits.length, 2);
  near(hits[0], 3);
  near(hits[1], 7);
  assert.deepEqual(E.crossParams({ kind: 'point', p: [0, 0] }, cut), []);
});

test('trimDraft: a line crossed at x = 3 and 7 picked at x = 5 keeps both ends', () => {
  const d = line([0, 0], [10, 0], { color: '#d00000' });
  const cut = [seg([3, -2], [3, 2]), seg([7, -2], [7, 2])];
  const r = E.trimDraft(d, cut, [5, 0.2]);
  assert.equal(r.keep.length, 2);
  ptNear(r.keep[0].a, [0, 0]);
  ptNear(r.keep[0].b, [3, 0]);
  ptNear(r.keep[1].a, [7, 0]);
  ptNear(r.keep[1].b, [10, 0]);
  assert.equal(r.keep[0].id, undefined);
  assert.equal(r.keep[0].color, '#d00000');
  assert.equal(r.keep[0].style, 'thin');
  const one = E.trimDraft(d, cut, [1, 0]);
  assert.equal(one.keep.length, 1);
  ptNear(one.keep[0].a, [3, 0]);
  ptNear(one.keep[0].b, [10, 0]);
  assert.equal(E.trimDraft(d, [seg([20, -1], [20, 1])], [5, 0]).why, 'Nothing cuts it there');
  assert.equal(d.b[0], 10);
});

test('trimDraft: a circle crossed by a line keeps the arc on the far side of the pick', () => {
  const circ = { id: 'c', kind: 'circle', style: 'thin', c: [0, 0], r: 5 };
  const r = E.trimDraft(circ, [seg([3, -10], [3, 10])], [5, 0]);
  assert.equal(r.keep.length, 1);
  const a = r.keep[0];
  assert.equal(a.kind, 'arc');
  assert.equal(a.id, undefined);
  const half = Math.atan2(4, 3);
  near(a.a0, half);
  near(a.da, 2 * PI - 2 * half);
  ptNear(arcPoint(a, 0.5), [-5, 0]);
  assert.equal(E.trimDraft(circ, [seg([3, -10], [3, 10]), seg([-3, -10], [-3, 10])], [0, 5]).keep[0].kind, 'arc');
  assert.equal(E.trimDraft(circ, [seg([3, -10], [3, 10])].slice(0, 0), [5, 0]).why, 'It needs two cutting edges to be cut');
  assert.equal(E.trimDraft(circ, [seg([-6, 0], [0, 0])], [5, 0]).why, 'It needs two cutting edges to be cut');
});

test('trimDraft: a closed rectangle between two cutters becomes an open pline', () => {
  const rect = rectPline(0, 0, 10, 5);
  const cut = [seg([3, -1], [3, 6]), seg([7, -1], [7, 6])];
  // the cutters also cross the top edge, but only the crossings next to the pick matter
  const r = E.trimDraft(rect, cut, [5, 0]);
  assert.equal(r.keep.length, 1);
  const p = r.keep[0];
  assert.equal(p.kind, 'pline');
  assert.equal(p.closed, false);
  assert.equal(p.id, undefined);
  assert.equal(p.style, 'medium');
  ptsNear(p.pts, [[7, 0], [10, 0], [10, 5], [0, 5], [0, 0], [3, 0]]);
  assert.deepEqual(p.bulges, [0, 0, 0, 0, 0, 0]);
  assert.equal(rect.closed, true);
});

test('trimDraft: an open pline with an arc, an arc, a spline, rays and ellipses', () => {
  const pl = { kind: 'pline', pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false };
  const t = E.trimDraft(pl, [seg([5, -1], [5, 1])], [2, 0]);
  assert.equal(t.keep.length, 1);
  ptsNear(t.keep[0].pts, [[5, 0], [10, 0], [10, 10]]);
  // a bulge segment cut shorter
  const arcPl = { kind: 'pline', pts: [[0, 0], [10, 0]], bulges: [1], closed: false }; // a half circle, center (5,0) r 5, above? bulge+ = ccw
  const ta = E.trimDraft(arcPl, [seg([5, -10], [5, 10])], [2, -3]);
  const k = ta.keep[0];
  ptNear(k.pts[0], [5, -5]);
  ptNear(k.pts[1], [10, 0]);
  near(k.bulges[0], Math.tan(PI / 8));
  // an arc
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI };
  const tr = E.trimDraft(arc, [seg([0, 0], [0, 10])], [4, 3]);
  near(tr.keep[0].a0, PI / 2);
  near(tr.keep[0].da, PI / 2);
  // a spline becomes a pline
  const sp = { kind: 'spline', style: 'thin', pts: [[0, 0], [5, 3], [10, 0]], closed: false };
  const ts = E.trimDraft(sp, [seg([5, -5], [5, 10])], [1, 0.5]);
  assert.equal(ts.keep[0].kind, 'pline');
  assert.ok(ts.keep[0].pts.length > 3);
  near(ts.keep[0].pts[0][0], 5, 1e-6);
  // a ray becomes a line (and a ray beyond), an xline two rays
  const ray = { kind: 'ray', p: [0, 0], dir: [1, 0] };
  const tray = E.trimDraft(ray, [seg([2, -1], [2, 1]), seg([6, -1], [6, 1])], [4, 0]);
  assert.deepEqual(tray.keep.map((e) => e.kind), ['line', 'ray']);
  ptNear(tray.keep[0].b, [2, 0]);
  ptNear(tray.keep[1].p, [6, 0]);
  const xl = { kind: 'xline', p: [0, 0], dir: [1, 0] };
  const txl = E.trimDraft(xl, [seg([2, -1], [2, 1]), seg([6, -1], [6, 1])], [4, 0]);
  assert.deepEqual(txl.keep.map((e) => e.kind), ['ray', 'ray']);
  ptNear(txl.keep[0].p, [2, 0]);
  ptNear(txl.keep[0].dir, [-1, 0]);
  ptNear(txl.keep[1].p, [6, 0]);
  // a full ellipse becomes a partial one
  const ell = { kind: 'ellipse', c: [0, 0], ax: [10, 0], ratio: 0.5 };
  const te = E.trimDraft(ell, [seg([0, -10], [0, 10]), seg([-1, -10], [-1, 10])], [10, 0]);
  assert.equal(te.keep[0].kind, 'ellipse');
  assert.ok(Number.isFinite(te.keep[0].t0) && te.keep[0].t1 > te.keep[0].t0);
  near(te.keep[0].t0, PI / 2, 0.02);
});

test('extendDraft: a line to a circle, an arc, a pline end', () => {
  const d = line([0, 0], [4, 0]);
  const circ = { t: 'circle', c: [10, 0], r: 3 };
  const r = E.extendDraft(d, [circ], [3.9, 0]);
  ptNear(r.b, [7, 0]);
  ptNear(r.a, [0, 0]);
  assert.equal(r.id, 'L');
  const s = E.extendDraft(d, [seg([-2, -1], [-2, 1])], [0.1, 0]);
  ptNear(s.a, [-2, 0]);
  assert.equal(E.extendDraft(d, [seg([-2, -1], [-2, 1])], [3.9, 0]).why, 'It meets nothing that way');
  assert.equal(d.b[0], 4);
  // an arc carried on to a line
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI / 4 };
  const ea = E.extendDraft(arc, [seg([-10, 5], [10, 5])], [3.5, 3.5]);
  near(ea.a0, 0);
  near(ea.da, PI / 2);
  const eb = E.extendDraft(arc, [seg([5, -10], [5, 10]), seg([-10, -5], [10, -5])], [5, 0.0]);
  near(eb.a0, -PI / 2);
  near(eb.da, PI / 2 + PI / 4);
  // open pline: straight end
  const pl = { kind: 'pline', pts: [[0, 5], [0, 0], [4, 0]], bulges: [0, 0, 0], closed: false };
  const ep = E.extendDraft(pl, [seg([9, -1], [9, 1])], [3.5, 0]);
  ptNear(ep.pts[2], [9, 0]);
  assert.equal(E.extendDraft({ ...pl, closed: true }, [], [3.5, 0]).why.length > 0, true);
  assert.ok(E.extendDraft({ kind: 'circle', c: [0, 0], r: 1 }, [], [0, 0]).why);
});

test('breakDraft: a line, Break at Point, a circle counterclockwise', () => {
  const d = line([0, 0], [10, 0]);
  const b = E.breakDraft(d, [3, 1], [7, -1]);
  assert.equal(b.length, 2);
  ptNear(b[0].a, [0, 0]);
  ptNear(b[0].b, [3, 0]);
  ptNear(b[1].a, [7, 0]);
  ptNear(b[1].b, [10, 0]);
  assert.equal(b[0].id, undefined);
  const rev = E.breakDraft(d, [7, 0], [3, 0]);
  ptNear(rev[0].b, [3, 0]);
  const pt = E.breakDraft(d, [4, 2], [4, 2]);
  assert.equal(pt.length, 2);
  ptNear(pt[0].b, [4, 0]);
  ptNear(pt[1].a, [4, 0]);
  ptNear(pt[1].b, [10, 0]);
  assert.ok(E.breakDraft(d, [0, 0], [0, 0]).why);
  const end = E.breakDraft(d, [-5, 0], [3, 0]);
  assert.equal(end.length, 1);
  ptNear(end[0].a, [3, 0]);
  const circ = { kind: 'circle', style: 'thin', c: [0, 0], r: 5 };
  const cb = E.breakDraft(circ, [5, 0], [0, 5]);
  assert.equal(cb.length, 1);
  assert.equal(cb[0].kind, 'arc');
  near(cb[0].a0, PI / 2);
  near(cb[0].da, 1.5 * PI);
  assert.equal(E.breakDraft(circ, [5, 0], [5, 0]).why, 'A closed shape cannot be broken at one point');
  const cb2 = E.breakDraft(circ, [0, 5], [5, 0]); // from the top counterclockwise to the right: the long way removed
  near(cb2[0].a0, 0);
  near(cb2[0].da, PI / 2);
  // a pline broken at a point keeps its pieces' shape
  const pl = { kind: 'pline', pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false };
  const pb = E.breakDraft(pl, [10, 4], [10, 4]);
  ptsNear(pb[0].pts, [[0, 0], [10, 0], [10, 4]]);
  ptsNear(pb[1].pts, [[10, 4], [10, 10]]);
});

test('splitWithGap: a gap centered on the point', () => {
  const d = line([0, 0], [10, 0]);
  const s = E.splitWithGap(d, [5, 3], 2);
  assert.equal(s.length, 2);
  ptNear(s[0].b, [4, 0]);
  ptNear(s[1].a, [6, 0]);
  ptNear(s[1].b, [10, 0]);
  assert.ok(E.splitWithGap(d, [5, 0], 10).why);
  assert.ok(E.splitWithGap(d, [5, 0], 0).why);
  const near0 = E.splitWithGap(d, [0.5, 0], 2);
  assert.equal(near0.length, 1);
  ptNear(near0[0].a, [1.5, 0]);
  const circ = { kind: 'circle', c: [0, 0], r: 5 };
  const c = E.splitWithGap(circ, [5, 0], 1);
  assert.equal(c.length, 1);
  near(c[0].a0, 0.1);
  near(c[0].da, 2 * PI - 0.2);
});

test('lengthenDraft: delta, total and percent', () => {
  const d = line([0, 0], [10, 0]);
  ptNear(E.lengthenDraft(d, 'end', { delta: 2 }).b, [12, 0]);
  ptNear(E.lengthenDraft(d, 'end', { total: 5 }).b, [5, 0]);
  ptNear(E.lengthenDraft(d, 'end', { percent: 50 }).b, [5, 0]);
  ptNear(E.lengthenDraft(d, 'start', { delta: 3 }).a, [-3, 0]);
  ptNear(E.lengthenDraft(d, 'start', { delta: -4 }).a, [4, 0]);
  assert.ok(E.lengthenDraft(d, 'end', { delta: -10 }).why);
  assert.ok(E.lengthenDraft(d, 'middle', { delta: 1 }).why);
  assert.ok(E.lengthenDraft(d, 'end', {}).why);
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI / 2 };
  const la = E.lengthenDraft(arc, 'end', { delta: 5 * PI / 2 });
  near(la.da, PI);
  near(la.a0, 0);
  const ls = E.lengthenDraft(arc, 'start', { delta: 5 * PI / 2 });
  near(ls.a0, -PI / 2);
  near(ls.da, PI);
  assert.equal(E.lengthenDraft(arc, 'end', { delta: 100 }).why, 'An arc cannot go past a full turn');
  const pl = { kind: 'pline', pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false };
  const lp = E.lengthenDraft(pl, 'end', { delta: 5 });
  ptNear(lp.pts[2], [10, 15]);
  const lp2 = E.lengthenDraft(pl, 'start', { total: 15 }); // 20 -> 15: the first segment loses 5
  ptNear(lp2.pts[0], [5, 0]);
  assert.equal(d.b[0], 10);
});

test('reverseDraft: line, arc, spline, and a pline with an arc keeps its shape', () => {
  const l = E.reverseDraft(line([1, 2], [3, 4]));
  assert.deepEqual([l.a, l.b], [[3, 4], [1, 2]]);
  const a = E.reverseDraft({ kind: 'arc', c: [0, 0], r: 2, a0: 0.5, da: 1 });
  near(a.a0, 1.5);
  near(a.da, -1);
  const pl = { id: 'p', kind: 'pline', pts: [[0, 0], [4, 0], [4, 4], [0, 4]], bulges: [0, 0.5, 0, 0], closed: false };
  const r = E.reverseDraft(pl);
  assert.equal(r.id, 'p');
  assert.deepEqual(r.pts[0], [0, 4]);
  assert.deepEqual(r.bulges, [0, -0.5, 0, 0]);
  const A = polyPts({ pts: pl.pts, bulges: pl.bulges, closed: false }, 4);
  const B = polyPts({ pts: r.pts, bulges: r.bulges, closed: false }, 4);
  ptsNear(B, A.slice().reverse(), 1e-9);
  const cl = { kind: 'pline', pts: [[0, 0], [4, 0], [4, 4]], bulges: [0, 0.3, 0.6], closed: true };
  const rc = E.reverseDraft(cl);
  const P1 = polyPts(cl, 4), P2 = polyPts(rc, 4);
  assert.equal(P1.length, P2.length);
  // the same points on the outline, in the opposite order
  const key = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  assert.deepEqual(P1.map(key).sort(), P2.map(key).sort());
  const sp = E.reverseDraft({ kind: 'spline', pts: [[0, 0], [1, 1], [2, 0]] });
  assert.deepEqual(sp.pts[0], [2, 0]);
  const ar = E.reverseDraft({ kind: 'arrow', a: [0, 0], b: [5, 0], head: 'filled' });
  assert.deepEqual(ar.a, [5, 0]);
  const c = E.reverseDraft({ kind: 'circle', c: [0, 0], r: 1 });
  assert.equal(c.r, 1);
});

// ------------------------------------------------------------------------------------------------ join / explode

test('joinDrafts: three touching lines make a pline', () => {
  const list = [
    line([0, 0], [5, 0], { id: 'a' }),
    line([5, 5], [5, 0], { id: 'b' }), // turned round
    line([5, 5], [10, 5], { id: 'c' }),
    line([50, 50], [60, 60], { id: 'z' }),
  ];
  const r = E.joinDrafts(list);
  assert.deepEqual(r.used, [0, 1, 2]);
  assert.equal(r.joined.length, 1);
  const p = r.joined[0];
  assert.equal(p.kind, 'pline');
  assert.equal(p.id, undefined);
  assert.equal(p.closed, false);
  assert.equal(p.style, 'thin');
  ptsNear(p.pts, [[0, 0], [5, 0], [5, 5], [10, 5]]);
  assert.deepEqual(p.bulges, [0, 0, 0, 0]);
});

test('joinDrafts: collinear lines become one line, a loop closes, arcs of one circle merge', () => {
  const r = E.joinDrafts([line([0, 0], [4, 0]), line([4, 0], [10, 0]), line([8, 0], [12, 0])]);
  assert.deepEqual(r.used, [0, 1, 2]);
  assert.equal(r.joined.length, 1);
  assert.equal(r.joined[0].kind, 'line');
  ptNear(r.joined[0].a, [0, 0]);
  ptNear(r.joined[0].b, [12, 0]);
  const tri = E.joinDrafts([line([0, 0], [4, 0]), line([4, 0], [0, 3]), line([0, 3], [0, 0])]);
  assert.equal(tri.joined[0].closed, true);
  assert.equal(tri.joined[0].pts.length, 3);
  const arcs = E.joinDrafts([
    { kind: 'arc', style: 'thin', c: [0, 0], r: 5, a0: 0, da: PI / 2 },
    { kind: 'arc', style: 'thin', c: [0, 0], r: 5, a0: PI / 2, da: PI / 2 },
    { kind: 'arc', style: 'thin', c: [0, 0], r: 6, a0: 0, da: 1 },
  ]);
  assert.deepEqual(arcs.used, [0, 1]);
  assert.equal(arcs.joined[0].kind, 'arc');
  near(arcs.joined[0].a0, 0);
  near(arcs.joined[0].da, PI);
  // arc + line + open pline chain with bulges kept
  const mix = E.joinDrafts([
    { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI / 2 }, // (5,0) -> (0,5)
    line([0, 5], [-5, 5]),
    { kind: 'pline', pts: [[-5, 5], [-5, 10]], bulges: [0, 0], closed: false },
  ]);
  assert.equal(mix.joined.length, 1);
  const m = mix.joined[0];
  ptsNear(m.pts, [[5, 0], [0, 5], [-5, 5], [-5, 10]]);
  near(m.bulges[0], Math.tan(PI / 8));
  // a lone entity and a closed pline are not joined
  assert.deepEqual(E.joinDrafts([line([0, 0], [1, 1]), rectPline(0, 0, 1, 1)]), { joined: [], used: [] });
  // different views are not joined
  assert.equal(E.joinDrafts([line([0, 0], [1, 0], { view: 'v1' }), line([1, 0], [2, 0])]).joined.length, 0);
});

test('explodeDraft: rectangle, region, dline, donut, symbol, arrow, matchline', () => {
  const lines = E.explodeDraft(rectPline(0, 0, 10, 5));
  assert.equal(lines.length, 4);
  assert.ok(lines.every((e) => e.kind === 'line' && e.id === undefined && e.style === 'medium'));
  ptNear(lines[1].a, [10, 0]);
  ptNear(lines[3].b, [0, 0]);
  const arcPl = E.explodeDraft({ kind: 'pline', pts: [[0, 0], [10, 0]], bulges: [1, 0], closed: false });
  assert.equal(arcPl[0].kind, 'arc');
  near(arcPl[0].r, 5);
  const reg = { id: 'g', kind: 'region', view: 'v', color: '#d00000', fill: 'solid', edge: 'wide',
    loops: [{ pts: [[0, 0], [4, 0], [4, 4]], bulges: [0, 0, 0] }, { pts: [[1, 1], [2, 1], [2, 2]] }] };
  const rp = E.explodeDraft(reg);
  assert.equal(rp.length, 2);
  assert.ok(rp.every((e) => e.kind === 'pline' && e.closed && e.style === 'wide' && e.view === 'v' && !e.loops && e.id === undefined));
  assert.equal(E.explodeDraft({ ...reg, edge: 'none' })[0].style, 'thin');
  assert.deepEqual(rp[1].bulges, [0, 0, 0]);
  const dl = E.explodeDraft({ kind: 'dline', pts: [[0, 0], [10, 0]], w: 2, just: 'center', caps: 'both', style: 'thin' });
  assert.equal(dl.length, 4);
  assert.ok(dl.every((e) => e.kind === 'line'));
  const dn = E.explodeDraft({ kind: 'donut', c: [1, 1], r0: 1, r1: 2 });
  assert.deepEqual(dn.map((e) => e.r), [2, 1]);
  assert.equal(E.explodeDraft({ kind: 'donut', c: [1, 1], r0: 0, r1: 2 }).length, 1);
  const sym = E.explodeDraft({ kind: 'symbol', sym: 'damper', at: [0, 0], ang: 0, size: 12 }, 4);
  assert.deepEqual(sym.map((e) => e.kind).sort(), ['circle', 'line']);
  assert.ok(sym.every((e) => e.sym === undefined && e.at === undefined));
  const ar = E.explodeDraft({ kind: 'arrow', a: [0, 0], b: [10, 0], ends: 'end', head: 'filled', size: 0.125, style: 'thin' }, 8);
  assert.equal(ar.length, 2);
  assert.equal(ar[0].kind, 'line');
  assert.equal(ar[1].kind, 'pline');
  assert.equal(ar[1].closed, true);
  const bl = E.explodeDraft({ kind: 'breakline', a: [0, 0], b: [10, 0], size: 0.25 }, 4);
  assert.equal(bl.length, 1);
  assert.equal(bl[0].kind, 'pline');
  const ins = E.explodeDraft({ kind: 'insulation', pts: [[0, 0], [10, 0]], w: 3 });
  assert.equal(ins[0].kind, 'pline');
  const ml = E.explodeDraft({ kind: 'matchline', a: [0, 0], b: [0, 9], text: 'M1' });
  assert.equal(ml.length, 1);
  assert.equal(ml[0].kind, 'line');
  assert.equal(ml[0].text, undefined);
  const other = E.explodeDraft({ id: 'q', kind: 'circle', c: [0, 0], r: 1 });
  assert.equal(other.length, 1);
  assert.equal(other[0].id, 'q');
});

// ------------------------------------------------------------------------------------------------ offset

test('offsetDraft: line, arc, circle, pline, xline', () => {
  const l = E.offsetDraft(line([0, 0], [10, 0]), 2, [5, 5]);
  ptNear(l.a, [0, 2]);
  ptNear(l.b, [10, 2]);
  assert.equal(l.id, undefined);
  ptNear(E.offsetDraft(line([0, 0], [10, 0]), 2, [5, -5]).a, [0, -2]);
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: 1 };
  near(E.offsetDraft(arc, 2, [0, 0]).r, 3);
  near(E.offsetDraft(arc, 2, [20, 0]).r, 7);
  near(E.offsetDraft(arc, 2, [0, 0]).da, 1);
  assert.equal(E.offsetDraft(arc, 5, [0, 0]), null);
  near(E.offsetDraft({ kind: 'circle', c: [1, 1], r: 3 }, 1, [9, 9]).r, 4);
  const inward = E.offsetDraft(rectPline(0, 0, 10, 5), 1, [5, 2]);
  assert.equal(inward.closed, true);
  ptsNear(inward.pts, [[1, 1], [9, 1], [9, 4], [1, 4]]);
  const outward = E.offsetDraft(rectPline(0, 0, 10, 5), 1, [50, 50]);
  ptsNear(outward.pts, [[-1, -1], [11, -1], [11, 6], [-1, 6]]);
  const cw = { kind: 'pline', pts: [[0, 0], [0, 5], [10, 5], [10, 0]], bulges: [0, 0, 0, 0], closed: true };
  ptsNear(E.offsetDraft(cw, 1, [5, 2]).pts, [[1, 1], [1, 4], [9, 4], [9, 1]]);
  const open = E.offsetDraft({ kind: 'pline', pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0] }, 1, [0, 5]);
  ptsNear(open.pts, [[0, 1], [9, 1], [9, 10]]);
  const xl = E.offsetDraft({ kind: 'xline', p: [0, 0], dir: [1, 0] }, 3, [0, -9]);
  ptNear(xl.p, [0, -3]);
  const ell = E.offsetDraft({ kind: 'ellipse', c: [0, 0], ax: [10, 0], ratio: 0.5 }, 1, [0, 0]);
  assert.equal(ell.kind, 'pline');
  assert.equal(ell.closed, true);
  assert.ok(E.offsetDraft({ kind: 'point', p: [0, 0] }, 1, [1, 1]) === null);
  assert.equal(E.offsetDraft(line([0, 0], [1, 0]), -1, [0, 1]), null);
});

// ------------------------------------------------------------------------------------------------ fillet / chamfer

test('filletDrafts: two perpendicular lines, and r = 0', () => {
  const l1 = line([0, 0], [10, 0], { id: 'l1' });
  const l2 = line([0, 0], [0, 10], { id: 'l2' });
  const r = E.filletDrafts(l1, [5, 0], l2, [0, 5], 2);
  assert.equal(r.ents.length, 3);
  const [a, b, arc] = r.ents;
  ptNear(a.a, [2, 0]);
  ptNear(a.b, [10, 0]);
  ptNear(b.a, [0, 2]);
  ptNear(b.b, [0, 10]);
  assert.equal(a.id, 'l1');
  assert.equal(b.id, 'l2');
  assert.equal(arc.kind, 'arc');
  assert.equal(arc.id, undefined);
  ptNear(arc.c, [2, 2]);
  near(arc.r, 2);
  ptNear(arcPoint(arc, 0), [2, 0]);
  ptNear(arcPoint(arc, 1), [0, 2]);
  assert.equal(l1.a[0], 0);
  // lines that stop short are carried out to the tangent point
  const s1 = line([4, 0], [10, 0]);
  const rs = E.filletDrafts(s1, [8, 0], l2, [0, 5], 2);
  ptNear(rs.ents[0].a, [2, 0]);
  // r = 0: run to the corner
  const z = E.filletDrafts(line([0, 0], [5, 0]), [2, 0], line([8, -3], [8, 8]), [8, 3], 0);
  assert.equal(z.ents.length, 2);
  ptNear(z.ents[0].a, [0, 0]);
  ptNear(z.ents[0].b, [8, 0]);
  ptNear(z.ents[1].a, [8, 0]);
  ptNear(z.ents[1].b, [8, 8]);
  assert.ok(E.filletDrafts(l1, [5, 0], line([0, 1], [10, 1]), [5, 1], 1).why);
  assert.ok(E.filletDrafts(l1, [5, 0], l2, [0, 5], -1).why);
  assert.ok(E.filletDrafts(line([0, 0], [1, 0]), [0.9, 0], l2, [0, 5], 5).why);
  assert.ok(E.filletDrafts(l1, [5, 0], { kind: 'circle', c: [0, 0], r: 1 }, [1, 0], 1).why);
});

test('filletPline: rounds the corner nearest the pick', () => {
  const pl = { id: 'p', kind: 'pline', pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false };
  const r = E.filletPline(pl, [9.5, 0.5], 2);
  assert.equal(r.id, 'p');
  ptsNear(r.pts, [[0, 0], [8, 0], [10, 2], [10, 10]]);
  near(r.bulges[1], Math.tan(PI / 8));
  assert.equal(r.bulges[0], 0);
  const R = polyPts(r, 16);
  assert.ok(R.some((p) => Math.abs(Math.hypot(p[0] - 8, p[1] - 2) - 2) < 1e-9 && p[0] > 8.5));
  assert.ok(E.filletPline(pl, [9.5, 0.5], 20).why);
  assert.equal(E.filletPline(pl, [9.5, 0.5], 0).pts.length, 3);
  const sq = E.filletPline(rectPline(0, 0, 10, 5), [0.2, 0.2], 1);
  assert.equal(sq.pts.length, 5);
  assert.ok(E.filletPline(line([0, 0], [1, 1]), [0, 0], 1).why);
  const tight = E.filletPline({ kind: 'pline', pts: [[0, 0], [2, 0], [2, 5]], bulges: [0, 0, 0] }, [2, 0], 2);
  assert.equal(tight.pts.length, 3); // the fillet uses the whole first segment: no zero-length piece is left
  ptNear(tight.pts[0], [0, 0]);
  ptNear(tight.pts[1], [2, 2]);
});

test('chamferDrafts: two perpendicular lines', () => {
  const l1 = line([0, 0], [10, 0], { id: 'l1' });
  const l2 = line([0, 0], [0, 10], { id: 'l2' });
  const r = E.chamferDrafts(l1, [5, 0], l2, [0, 5], 2, 3);
  assert.equal(r.ents.length, 3);
  ptNear(r.ents[0].a, [2, 0]);
  ptNear(r.ents[1].a, [0, 3]);
  assert.equal(r.ents[2].kind, 'line');
  ptNear(r.ents[2].a, [2, 0]);
  ptNear(r.ents[2].b, [0, 3]);
  assert.equal(r.ents[2].id, undefined);
  const z = E.chamferDrafts(l1, [5, 0], l2, [0, 5], 0, 0);
  assert.equal(z.ents.length, 2);
  ptNear(z.ents[0].a, [0, 0]);
  assert.ok(E.chamferDrafts(l1, [5, 0], l2, [0, 5], 20, 1).why);
  assert.ok(E.chamferDrafts(l1, [5, 0], l2, [0, 5], -1, 1).why);
  assert.ok(E.chamferDrafts(l1, [5, 0], line([0, 1], [10, 1]), [5, 1], 1, 1).why);
});

// ------------------------------------------------------------------------------------------------ stretch / overkill / blend

test('stretchDraft: a rectangle\'s right side, lines, arcs, circles', () => {
  const rect = rectPline(0, 0, 10, 5);
  const s = E.stretchDraft(rect, [9, -1, 11, 6], [3, 0]);
  ptsNear(s.pts, [[0, 0], [13, 0], [13, 5], [0, 5]]);
  assert.equal(s.id, 'R');
  assert.equal(rect.pts[1][0], 10);
  const whole = E.stretchDraft(rect, [-1, -1, 11, 6], [1, 1]);
  ptsNear(whole.pts, [[1, 1], [11, 1], [11, 6], [1, 6]]);
  const l = E.stretchDraft(line([0, 0], [10, 0]), [8, -1, 12, 1], [0, 4]);
  ptNear(l.a, [0, 0]);
  ptNear(l.b, [10, 4]);
  const c = E.stretchDraft({ kind: 'circle', c: [5, 5], r: 2 }, [4, 4, 6, 6], [1, 0]);
  ptNear(c.c, [6, 5]);
  assert.equal(E.stretchDraft({ kind: 'circle', c: [5, 5], r: 2 }, [8, 8, 9, 9], [1, 0]).c[0], 5);
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI / 2 };
  const sa = E.stretchDraft(arc, [4, -1, 6, 1], [0, -5]); // the start (5,0) -> (5,-5)
  ptNear(arcPoint(sa, 0), [5, -5]);
  ptNear(arcPoint(sa, 1), [0, 5]);
  const wa = E.stretchDraft(arc, [-1, -1, 6, 6], [2, 0]);
  ptNear(wa.c, [2, 0]);
  near(wa.r, 5);
  const sp = E.stretchDraft({ kind: 'symbol', sym: 'north', at: [1, 1], ang: 0 }, [0, 0, 2, 2], [3, 0]);
  ptNear(sp.at, [4, 1]);
  const rg = E.stretchDraft({ kind: 'region', loops: [{ pts: [[0, 0], [4, 0], [4, 4], [0, 4]], bulges: [0, 0, 0, 0] }] }, [3, -1, 5, 5], [1, 0]);
  ptsNear(rg.loops[0].pts, [[0, 0], [5, 0], [5, 4], [0, 4]]);
  assert.equal(E.stretchDraft(rect, [0, 0, 1], [1, 1]), null);
});

test('overkillDrafts: duplicates removed, overlaps merged, other styles left alone', () => {
  const list = [
    line([0, 0], [10, 0], { id: 'a' }),
    line([10, 0], [0, 0], { id: 'b' }),
    line([5, 0], [15, 0], { id: 'c' }),
    line([0, 0], [10, 0], { id: 'd', style: 'wide' }),
    line([15, 0], [20, 0], { id: 'e' }), // only touches
    line([0, 1], [10, 1], { id: 'f' }),
    { kind: 'circle', c: [0, 0], r: 1 },
  ];
  const r = E.overkillDrafts(list);
  assert.deepEqual(r.remove, [1, 2]);
  assert.equal(r.replace.length, 1);
  assert.equal(r.replace[0].index, 0);
  assert.equal(r.replace[0].entity.id, 'a');
  ptNear(r.replace[0].entity.a, [0, 0]);
  ptNear(r.replace[0].entity.b, [15, 0]);
  const dup = E.overkillDrafts([line([0, 0], [10, 0]), line([10, 0], [0, 0])]);
  assert.deepEqual(dup, { remove: [1], replace: [] });
  assert.deepEqual(E.overkillDrafts([line([0, 0], [1, 0]), line([2, 0], [3, 0])]), { remove: [], replace: [] });
});

test('blendCurve: between two lines', () => {
  const l1 = line([0, 0], [10, 0], { color: '#1f50d0' });
  const l2 = line([20, 10], [30, 10]);
  const b = E.blendCurve(l1, [9, 0], l2, [21, 10]);
  assert.equal(b.kind, 'pline');
  assert.equal(b.pts.length, 24);
  assert.equal(b.id, undefined);
  assert.equal(b.color, '#1f50d0');
  assert.equal(b.closed, false);
  ptNear(b.pts[0], [10, 0]);
  ptNear(b.pts[23], [20, 10]);
  for (let i = 0; i < 12; i++) ptNear([b.pts[i][0] + b.pts[23 - i][0], b.pts[i][1] + b.pts[23 - i][1]], [30, 10], 1e-9);
  // it leaves along l1 and arrives along l2
  assert.ok(b.pts[1][0] > 10 && Math.abs(b.pts[1][1]) < 0.2);
  assert.ok(b.pts[22][0] < 20 && Math.abs(b.pts[22][1] - 10) < 0.2);
  // from the start of l1 the curve leaves backwards
  const back = E.blendCurve(l1, [0.5, 0], l2, [21, 10]);
  ptNear(back.pts[0], [0, 0]);
  assert.ok(back.pts[1][0] < 0);
  // an arc and an open pline work too; closed plines do not
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI / 2 };
  assert.equal(E.blendCurve(arc, [0, 5], { kind: 'pline', pts: [[0, 20], [10, 20]], bulges: [0, 0] }, [0, 20]).pts.length, 24);
  assert.ok(E.blendCurve(rectPline(0, 0, 1, 1), [0, 0], l2, [20, 10]).why);
  assert.ok(E.blendCurve(l1, [10, 0], line([10, 0], [12, 0]), [10, 0]).why);
});

// ------------------------------------------------------------------------------------------------ grips

test('gripsOf and applyGrip: line, pline, circle, arc, ellipse and the rest', () => {
  const l = line([0, 0], [10, 0]);
  const g = E.gripsOf(l);
  assert.deepEqual(g.map((x) => x.key), ['a', 'b', 'mid']);
  assert.deepEqual(g.map((x) => x.kind), ['end', 'end', 'move']);
  ptNear(g[2].p, [5, 0]);
  ptNear(E.applyGrip(l, 'b', [5, 5]).b, [5, 5]);
  ptNear(E.applyGrip(l, 'b', [5, 5]).a, [0, 0]);
  const mv = E.applyGrip(l, 'mid', [5, 3]);
  ptNear(mv.a, [0, 3]);
  ptNear(mv.b, [10, 3]);
  assert.equal(l.b[0], 10);
  // pline
  const pl = { kind: 'pline', pts: [[0, 0], [10, 0], [10, 10]], bulges: [0, 0, 0], closed: false };
  assert.deepEqual(E.gripsOf(pl).map((x) => x.key), ['v0', 'v1', 'v2', 'm0', 'm1']);
  assert.deepEqual(E.gripsOf({ ...pl, closed: true }).map((x) => x.key).slice(3), ['m0', 'm1', 'm2']);
  ptNear(E.applyGrip(pl, 'v1', [12, 1]).pts[1], [12, 1]);
  const pm = E.applyGrip(pl, 'm0', [5, 2]);
  ptsNear(pm.pts, [[0, 2], [10, 2], [10, 10]]);
  // circle
  const c = { kind: 'circle', c: [1, 1], r: 2 };
  const cg = E.gripsOf(c);
  assert.deepEqual(cg.map((x) => x.key), ['c', 'q0', 'q1', 'q2', 'q3']);
  ptNear(cg[1].p, [3, 1]);
  ptNear(cg[2].p, [1, 3]);
  assert.equal(cg[1].kind, 'radius');
  near(E.applyGrip(c, 'q0', [1, 4]).r, 3);
  ptNear(E.applyGrip(c, 'c', [4, 4]).c, [4, 4]);
  // arc
  const arc = { kind: 'arc', c: [0, 0], r: 5, a0: 0, da: PI / 2 };
  const ag = E.gripsOf(arc);
  assert.deepEqual(ag.map((x) => x.key), ['a0', 'a1', 'am', 'c']);
  ptNear(ag[2].p, [5 * Math.SQRT1_2, 5 * Math.SQRT1_2]);
  const am = E.applyGrip(arc, 'am', [4, 4]);
  ptNear(arcPoint(am, 0), [5, 0]);
  ptNear(arcPoint(am, 1), [0, 5]);
  near(Math.hypot(4 - am.c[0], 4 - am.c[1]), am.r);
  const a1 = E.applyGrip(arc, 'a1', [-5, 0]);
  ptNear(arcPoint(a1, 0), [5, 0]);
  ptNear(arcPoint(a1, 1), [-5, 0]);
  ptNear(arcPoint(a1, 0.5), arcPoint(E.applyGrip(arc, 'a1', [-5, 0]), 0.5));
  // ellipse
  const el = { kind: 'ellipse', c: [0, 0], ax: [10, 0], ratio: 0.5 };
  const eg = E.gripsOf(el);
  assert.deepEqual(eg.map((x) => x.key), ['c', 'ax0', 'ax1', 'mn0', 'mn1']);
  ptNear(eg[3].p, [0, 5]);
  const ex = E.applyGrip(el, 'ax0', [20, 0]);
  ptNear(ex.ax, [20, 0]);
  near(ex.ratio, 0.25);
  const ex2 = E.applyGrip(el, 'ax0', [2, 0]); // shorter than the minor half-axis (5): swapped
  assert.ok(ex2.ratio <= 1);
  near(Math.hypot(ex2.ax[0], ex2.ax[1]), 5);
  const mn = E.applyGrip(el, 'mn0', [0, 8]);
  near(mn.ratio, 0.8);
  ptNear(mn.ax, [10, 0]);
  // the rest
  assert.deepEqual(E.gripsOf({ kind: 'xline', p: [1, 1], dir: [0, 5] }).map((x) => [x.key, x.kind]), [['p', 'move'], ['dir', 'rotate']]);
  ptNear(E.gripsOf({ kind: 'xline', p: [1, 1], dir: [0, 5] })[1].p, [1, 2]);
  ptNear(E.applyGrip({ kind: 'ray', p: [0, 0], dir: [1, 0] }, 'dir', [0, 7]).dir, [0, 1]);
  assert.deepEqual(E.gripsOf({ kind: 'symbol', at: [1, 2] }).map((x) => x.key), ['at']);
  assert.deepEqual(E.gripsOf({ kind: 'donut', c: [1, 2], r0: 1, r1: 2 }).map((x) => x.key), ['c']);
  assert.deepEqual(E.gripsOf({ kind: 'point', p: [1, 2] }).map((x) => x.key), ['c']);
  ptNear(E.applyGrip({ kind: 'point', p: [1, 2] }, 'c', [5, 5]).p, [5, 5]);
  assert.deepEqual(E.gripsOf({ kind: 'spline', pts: [[0, 0], [1, 1]] }).map((x) => x.key), ['v0', 'v1']);
  assert.deepEqual(E.gripsOf({ kind: 'matchline', a: [0, 0], b: [0, 2] }).map((x) => x.key), ['a', 'b', 'mid']);
  const rg = { kind: 'region', loops: [{ pts: [[0, 0], [1, 0], [1, 1]] }, { pts: [[5, 5], [6, 5], [6, 6]] }] };
  assert.deepEqual(E.gripsOf(rg).map((x) => x.key), ['L0v0', 'L0v1', 'L0v2', 'L1v0', 'L1v1', 'L1v2']);
  ptNear(E.applyGrip(rg, 'L1v1', [9, 9]).loops[1].pts[1], [9, 9]);
  assert.deepEqual(E.applyGrip(l, 'zzz', [1, 1]), l);
  assert.deepEqual(E.gripsOf(null), []);
});

// ------------------------------------------------------------------------------------------------ arrays

test('arrayRect: rows x cols without the original', () => {
  const d = line([0, 0], [1, 0], { id: 'x' });
  const a = E.arrayRect(d, 2, 3, 5, 10);
  assert.equal(a.length, 5);
  ptNear(a[0].a, [5, 0]);
  ptNear(a[1].a, [10, 0]);
  ptNear(a[2].a, [0, 10]);
  ptNear(a[4].b, [11, 10]);
  assert.ok(a.every((e) => e.id === undefined));
  assert.deepEqual(E.arrayRect(d, 1, 1, 5, 5), []);
  assert.deepEqual(E.arrayRect(d, 0, 3, 5, 5), []);
});

test('arrayPolar: full turn, partial, without turning', () => {
  const d = { id: 'x', kind: 'line', a: [1, 0], b: [2, 0] };
  const a = E.arrayPolar(d, [0, 0], 4);
  assert.equal(a.length, 3);
  ptNear(a[0].a, [0, 1]);
  ptNear(a[0].b, [0, 2]);
  ptNear(a[1].a, [-1, 0]);
  ptNear(a[2].a, [0, -1]);
  assert.ok(a.every((e) => e.id === undefined));
  const p = E.arrayPolar(d, [0, 0], 3, PI);
  assert.equal(p.length, 2);
  ptNear(p[0].a, [0, 1]);
  ptNear(p[1].a, [-1, 0]);
  const nr = E.arrayPolar(d, [0, 0], 4, 2 * PI, false);
  ptNear(nr[0].a, [0, 1]);
  ptNear(nr[0].b, [1, 1]); // moved round, direction unchanged: b - a still (1, 0)
  const sym = E.arrayPolar({ kind: 'symbol', sym: 'north', at: [3, 0], ang: 0 }, [0, 0], 2);
  near(sym[0].ang, 180);
  assert.deepEqual(E.arrayPolar(d, [0, 0], 1), []);
});

test('arrayPath: copies along a path, aligned or not', () => {
  const d = line([0, 0], [1, 0]);
  const path = [seg([0, 0], [0, 10])];
  const a = E.arrayPath(d, path, 3);
  assert.equal(a.length, 3);
  ptNear(a[0].a, [0, 0]);
  ptNear(a[0].b, [0, 1]);
  ptNear(a[1].a, [0, 5]);
  ptNear(a[1].b, [0, 6]);
  ptNear(a[2].a, [0, 10]);
  const n = E.arrayPath(d, path, 3, false);
  ptNear(n[1].a, [0, 5]);
  ptNear(n[1].b, [1, 5]);
  assert.equal(E.arrayPath(d, path, 1).length, 1);
  assert.equal(E.arrayPath(d, path, 2).length, 2);
  // a circle path: count points round, none repeated
  const ring = E.arrayPath({ kind: 'circle', c: [0, 0], r: 1 }, [{ t: 'circle', c: [10, 0], r: 5 }], 4, false);
  assert.equal(ring.length, 4);
  ptNear(ring[0].c, [15, 0]);
  ptNear(ring[1].c, [10, 5]);
  assert.deepEqual(E.arrayPath(d, [], 3), []);
});

// ------------------------------------------------------------------------------------------------ measuring

test('measureLength, measureArea, angleAt', () => {
  near(E.measureLength(line([0, 0], [3, 4])), 5);
  near(E.measureLength({ kind: 'circle', c: [0, 0], r: 2 }), 4 * PI);
  near(E.measureLength({ kind: 'arc', c: [0, 0], r: 2, a0: 0, da: PI }), 2 * PI);
  near(E.measureLength(rectPline(0, 0, 10, 5)), 30);
  near(E.measureLength({ kind: 'pline', pts: [[0, 0], [10, 0]], bulges: [1, 0] }), 5 * PI);
  assert.equal(E.measureLength({ kind: 'symbol', sym: 'north', at: [0, 0] }), 0);
  assert.equal(E.measureLength({ kind: 'xline', p: [0, 0], dir: [1, 0] }), 0);
  assert.equal(E.measureLength(null), 0);
  const sq = [[0, 0], [10, 0], [10, 5], [0, 5]];
  const m = E.measureArea([sq]);
  near(m.area, 50);
  near(m.perimeter, 30);
  const hole = [[2, 2], [4, 2], [4, 4], [2, 4]];
  const h = E.measureArea([sq, hole]);
  near(h.area, 46);
  near(h.perimeter, 38);
  const island = E.measureArea([[[0, 0], [20, 0], [20, 20], [0, 20]], [[2, 2], [18, 2], [18, 18], [2, 18]], [[5, 5], [8, 5], [8, 8], [5, 8]]]);
  near(island.area, 400 - 256 + 9);
  const bow = E.measureArea([[[0, 0], [2, 2], [2, 0], [0, 2]]]); // two triangles of 1
  near(bow.area, 2);
  near(E.measureArea([[[0, 0], [4, 0], [0, 3]]]).area, 6);
  assert.deepEqual(E.measureArea([]), { area: 0, perimeter: 0 });
  near(E.angleAt([1, 0], [0, 0], [0, 1]), PI / 2);
  near(E.angleAt([1, 0], [0, 0], [-1, 0]), PI);
  near(E.angleAt([1, 0], [0, 0], [1, 1]), PI / 4);
  near(E.angleAt([1, 1], [0, 0], [1, 0]), PI / 4);
  assert.equal(E.angleAt([0, 0], [0, 0], [1, 0]), null);
});
