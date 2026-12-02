// Kernel drawing projection: hidden-line views land in the right view coordinates, true circles are reported, section
// cuts hatch their faces, and dimension anchors (edge signatures) follow the model when it changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} != ${b}`);
const nearV = (a, b, t = 1e-6) => a.forEach((x, i) => near(x, b[i], t));

/** Box 10 x 4 x 2 at the origin with a 2" hole through it (Z) at (7, 2). */
async function model(len = 10) {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'b', type: 'primitive', shape: 'box', p0: [0, 0], w: len, l: 4, h: 2, op: 'new' } });
  await handlers.evalFeature({ index: 1, feature: { id: 'c', type: 'primitive', shape: 'cylinder', center: [len - 3, 2], r: 1, h: 2, op: 'cut', targets: ['b'] } });
  return 1;
}
const FRONT = { dir: [0, -1, 0], x: [1, 0, 0] }, TOP = { dir: [0, 0, 1], x: [1, 0, 0] }, RIGHT = { dir: [1, 0, 0], x: [0, 1, 0] };

test('front / top / right views land in view coordinates (u right, v up)', async () => {
  const idx = await model();
  const f = handlers.projectView({ index: idx, ...FRONT, tol: 0.01 });
  nearV(f.bbox, [0, 0, 10, 2]);
  nearV(f.center, [5, 1]);
  assert.ok(f.visible.length >= 4 && f.hidden.length >= 2, 'outline visible, the hole hidden');
  const t = handlers.projectView({ index: idx, ...TOP, tol: 0.01 });
  nearV(t.bbox, [0, 0, 10, 4]);
  const hole = t.circles.find((c) => Math.abs(c.r - 1) < 1e-9);
  assert.ok(hole && hole.full, 'the hole is a true full circle in the top view');
  nearV(hole.c, [7, 2]);
  const r = handlers.projectView({ index: idx, ...RIGHT, tol: 0.01 });
  nearV(r.bbox, [0, 0, 4, 2]);
  const hidden = handlers.projectView({ index: idx, ...FRONT, hidden: false, tol: 0.01 });
  assert.equal(hidden.hidden.length, 0, 'visible-only style drops hidden lines');
  // per-body snap data: vertices / midpoints / the circle with its edge index
  const b = t.bodies[0];
  assert.equal(b.id, 'b');
  assert.ok(b.snaps.pts.length >= 4 * 8);
  assert.ok(b.snaps.circles.length >= 4 && Math.abs(b.snaps.circles[2] - 1) < 1e-9, 'hole edges are snap circles');
  assert.ok(b.target, 'a visible balloon target');
});

test('a section cut removes the viewer side and hatches the cut faces', async () => {
  const idx = await model();
  // plane x = 7 through the hole, looking from +X
  const s = handlers.projectView({ index: idx, ...RIGHT, hidden: false, tol: 0.01, section: { o: [7, 2, 1], n: [1, 0, 0] } });
  assert.equal(s.hatch.length, 2, 'two cut faces either side of the hole');
  const areas = s.hatch.map((l) => {
    let a = 0;
    const n = l.length;
    for (let k = 0; k < n; k += 2) { const j = (k + 2) % n; a += l[k] * l[j + 1] - l[j] * l[k + 1]; }
    return Math.abs(a / 2);
  });
  areas.forEach((a) => near(a, 1 * 2, 1e-6)); // 1" of wall each side x 2" tall
  nearV(s.bbox, [0, 0, 4, 2]);
});

test('dimension anchors follow the edges they were attached to when the model changes', async () => {
  let idx = await model(10);
  const t = handlers.projectView({ index: idx, ...TOP, tol: 0.01 });
  // the edge along X at y = 0, z = 2 (top front edge): its end at x = 10
  const sigs = handlers.topoSigs({ index: idx, bodyId: 'b' });
  const edges = (sigs.edges || sigs.e || []);
  let ei = -1;
  edges.forEach((g, i) => { if (g.t === 'LINE' && Math.abs(g.s[1]) < 1e-9 && Math.abs(g.e[1]) < 1e-9 && Math.abs(g.s[2] - 2) < 1e-9 && Math.abs(g.e[2] - 2) < 1e-9) ei = i; });
  assert.ok(ei >= 0, 'found the edge');
  const sig = handlers.sig({ index: idx, bodyId: 'b', kind: 'edge', i: ei }).sig;
  const atEnd = sig.e[0] > sig.s[0] ? 'e' : 's';
  const holeI = edges.findIndex((g) => g.t === 'CIRCLE');
  const hsig = handlers.sig({ index: idx, bodyId: 'b', kind: 'edge', i: holeI }).sig;
  const anchors = [{ body: 'b', sig, at: atEnd }, { body: 'b', sig: hsig, at: 'c' }];
  let r = handlers.projectView({ index: idx, ...TOP, tol: 0.01, anchors });
  assert.ok(r.anchors[0] && r.anchors[1], `anchors resolve ${JSON.stringify(r.anchors)}`);
  nearV(r.anchors[0].p, [10, 0]);
  nearV(r.anchors[1].p, [7, 2]); near(r.anchors[1].r, 1);
  void t;
  // the box grows to 16: the end goes to x = 16 and the hole (3 from the end) to x = 13
  idx = await model(16);
  r = handlers.projectView({ index: idx, ...TOP, tol: 0.01, anchors });
  assert.ok(r.anchors[0] && r.anchors[1], `anchors follow ${JSON.stringify(r.anchors)}`);
  nearV(r.anchors[0].p, [16, 0]);
  nearV(r.anchors[1].p, [13, 2]);
  // an anchor on a body that is gone resolves to null
  r = handlers.projectView({ index: idx, ...TOP, tol: 0.01, anchors: [{ body: 'nope', sig, at: 'e' }] });
  assert.equal(r.anchors[0], null);
});

test('an arc seen edge-on gives the outline points it reaches: a tang\'s round end is the part\'s end there', async () => {
  const { bodySnaps } = await import('../src/kernel/drawing/project.js');
  // seen from above (looking down -Z): a round end R3/8 about the Y axis at x = 0, reaching left to x = -3/8 (the half
  // circle from the top through the left to the bottom, in the XZ plane), and a whole ring's edge for comparison
  const top = { o: [0, 0, 0], d: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0] };
  const r = 0.375, P = (a) => [r * Math.cos(a), 0, r * Math.sin(a)];
  const half = { t: 'CIRCLE', s: P(Math.PI / 2), m: P(Math.PI), e: P(3 * Math.PI / 2), cc: [0, 0, 0], ax: [0, 1, 0], r };
  const codes = (sigs) => { const { pts } = bodySnaps(sigs, top); const out = []; for (let k = 0; k < pts.length; k += 4) if (pts[k + 3] >= 4) out.push([pts[k + 3], +pts[k].toFixed(6), +pts[k + 1].toFixed(6)]); return out; };
  // the left end (u-, code 5) only: the right side of its circle is not on the arc
  assert.deepEqual(codes([half]), [[5, -0.375, 0]]);
  // the same arc the other way round (from the bottom through the left to the top) is the same
  const back = { ...half, s: half.e, e: half.s };
  assert.deepEqual(codes([back]), [[5, -0.375, 0]]);
  // the other half (through the right): the right end (u+, code 4)
  const right = { ...half, m: P(0), s: P(-Math.PI / 2), e: P(Math.PI / 2) };
  assert.deepEqual(codes([right]), [[4, 0.375, 0]]);
  // a quarter arc from the top round to the left: its end is the left end already (one point there, the arc's end)
  const quarter = { t: 'CIRCLE', s: P(Math.PI / 2), m: P(3 * Math.PI / 4), e: P(Math.PI), cc: [0, 0, 0], ax: [0, 1, 0], r };
  const qp = bodySnaps([quarter], top).pts;
  const at = []; for (let k = 0; k < qp.length; k += 4) at.push([+qp[k].toFixed(6), +qp[k + 1].toFixed(6)]);
  assert.equal(at.filter((p) => p[0] === -0.375 && p[1] === 0).length, 1, 'one snap at the left end');
  // a short arc that does not get round to either end gives none
  const shortQ = { t: 'CIRCLE', s: P(Math.PI / 2), m: P(0.6 * Math.PI), e: P(0.7 * Math.PI), cc: [0, 0, 0], ax: [0, 1, 0], r };
  assert.deepEqual(codes([shortQ]), []);
  // a whole circle edge-on: both ends, as before
  const ring = { t: 'CIRCLE', s: P(Math.PI / 2), m: P(3 * Math.PI / 2), e: P(Math.PI / 2), cc: [0, 0, 0], ax: [0, 1, 0], r };
  assert.deepEqual(codes([ring]).map((c) => c[0]), [4, 5]);
  // a dimension held on the round end's tip follows it while the arc reaches it, and is orphaned (no point) once the
  // model changes so the arc no longer gets round to it
  const { anchorPoint } = await import('../src/kernel/drawing/project.js');
  assert.deepEqual(anchorPoint(half, 'u-', false, top).map((x) => +x.toFixed(6)), [-0.375, 0, 0]);
  assert.deepEqual(anchorPoint(ring, 'u+', false, top).map((x) => +x.toFixed(6)), [0.375, 0, 0]);
  assert.equal(anchorPoint(shortQ, 'u-', false, top), null);
  assert.equal(anchorPoint(half, 'u+', false, top), null);
});

test('circle snaps: a whole circle split into arcs takes a diameter, a lone corner arc a radius', async () => {
  const { bodySnaps } = await import('../src/kernel/drawing/project.js');
  const fr = { o: [0, 0, 0], d: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] };
  const arc = (c, r, a0, a1) => {
    const P = (a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), 0];
    return { t: 'CIRCLE', s: P(a0), e: P(a1), m: P((a0 + a1) / 2), cc: c, ax: [0, 0, 1], r };
  };
  const q = Math.PI / 2;
  // a round end made of four quarter arcs (lofted transition) + one fillet arc elsewhere
  const sigs = [arc([0, 0, 0], 5, 0, q), arc([0, 0, 0], 5, q, 2 * q), arc([0, 0, 0], 5, 2 * q, 3 * q), arc([0, 0, 0], 5, 3 * q, 4 * q), arc([20, 0, 0], 0.5, 0, q)];
  const { circles } = bodySnaps(sigs, fr);
  const full = [];
  for (let k = 0; k < circles.length; k += 6) full.push(circles[k + 4]);
  assert.deepEqual(full, [1, 1, 1, 1, 0]);
  // a half circle alone stays an arc
  const half = bodySnaps([arc([0, 0, 0], 2, 0, Math.PI)], fr).circles;
  assert.equal(half[4], 0);
  const fulls = (sigs) => { const c = bodySnaps(sigs, fr).circles; const out = []; for (let k = 0; k < c.length; k += 6) out.push(c[k + 4]); return out; };
  // a plate's round end: the same 300° arc on its front and back faces (one behind the other) is still an arc
  const end = (z) => arc([0, 0, z], 0.875, Math.PI / 6, 2 * Math.PI - Math.PI / 6);
  assert.deepEqual(fulls([end(0), end(-0.25)]), [0, 0]);
  // a cross hole where a flat face meets a round one: half a circle on the flat (top and bottom faces), and on the
  // round side 3D curves that lie on the hole's wall (they show on the same circle): a whole hole
  const r = 0.164, P = (a, z) => [r * Math.cos(a), r * Math.sin(a), z];
  const wall = (z) => ({ t: 'BSPLINE', s: P(Math.PI / 2, z), m: P(0, z * 0.98), e: P(-Math.PI / 2, z) });
  const flatHalf = (z) => arc([0, 0, z], r, Math.PI / 2, 3 * Math.PI / 2);
  assert.deepEqual(fulls([flatHalf(1), flatHalf(-1), wall(1), wall(-1)]), [1, 1]);
  assert.deepEqual(fulls([flatHalf(1), flatHalf(-1)]), [0, 0], 'without the wall curves it is only half a circle');
  // the same hole's breakout on the round end, seen from the side: the curve's two ends are one point in this view (it
  // runs out over the round and back), so with the round end's half circle it is still not a whole circle
  const fold = { t: 'BSPLINE', s: [0.6641, -1, 0], m: [0.5, -0.9865, 0.1641], e: [0.3359, -1, 0] };
  const side = { o: [0, 0, 0], d: [-1, 0, 0], x: [0, 0, 1], y: [0, 1, 0] };
  const endArc = { t: 'CIRCLE', s: [0, -1, 0], m: [0, 0, 1], e: [0, 1, 0], cc: [0, 0, 0], ax: [1, 0, 0], r: 1 };
  const c2 = bodySnaps([endArc, fold], side).circles;
  assert.equal(c2[4], 0, 'a folded breakout curve does not close the round end');
  // a degenerate edge (a pole: start, middle and end one point) that happens to sit on the circle closes nothing
  const pole = { t: 'OTHER_CURVE', s: [0, 0, 1], m: [0, 0, 1], e: [0, 0, 1] };
  assert.equal(bodySnaps([endArc, pole], side).circles[4], 0, 'a pole on the circle closes nothing');
  // a curve that only touches the circle at its ends is not on it
  const chordish = { t: 'BSPLINE', s: P(Math.PI / 2, 1), m: [0.05, 0, 1], e: P(-Math.PI / 2, 1) };
  assert.deepEqual(fulls([flatHalf(1), chordish]), [0]);
});

test('a cross hole through a round tube is a whole hole in the view down its axis, anchored to its wall', async () => {
  // a 1 1/2" tube (1/8" wall) along X, 12" long, with a 21/64 cross hole down Z through both walls at x = 2 (its
  // edges are 3D breakout curves on the round walls: no circular edge shows it)
  const build = async (x) => {
    handlers.truncate({ from: 0 });
    const cyl = (id, r, op, extra = {}) => ({ id, type: 'primitive', shape: 'cylinder', frame: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] }, center: [0, 0], r, h: 12, op, ...extra });
    await handlers.evalFeature({ index: 0, feature: cyl('t', 0.75, 'new') });
    await handlers.evalFeature({ index: 1, feature: cyl('i', 0.625, 'cut', { targets: ['t'] }) });
    await handlers.evalFeature({ index: 2, feature: { id: 'h', type: 'primitive', shape: 'cylinder', frame: { o: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, center: [x, 0], r: 21 / 128, h: 2, op: 'cut', targets: ['t'] } });
    return 2;
  };
  let idx = await build(2);
  const top = handlers.projectView({ index: idx, ...TOP, tol: 0.003 });
  const C = top.bodies[0].snaps.circles;
  const recs = [];
  for (let k = 0; k + 5 < C.length; k += 6) recs.push({ c: [C[k], C[k + 1]], r: C[k + 2], i: C[k + 3], full: C[k + 4], kind: C[k + 5] });
  const hole = recs.find((c) => Math.abs(c.r - 21 / 128) < 1e-6);
  assert.ok(hole, `the cross hole is a circle in the top view (${JSON.stringify(recs)})`);
  assert.equal(hole.kind, 1, 'known by its wall');
  assert.equal(hole.full, 1, 'whole');
  nearV(hole.c, [2, 0]);
  // a dimension anchored to the wall follows the hole when it moves along the tube
  const fsig = handlers.sig({ index: idx, bodyId: 't', kind: 'face', i: hole.i }).sig;
  const anchors = [{ body: 't', sig: fsig, at: 'c', kind: 'face' }];
  let r = handlers.projectView({ index: idx, ...TOP, tol: 0.003, anchors });
  nearV(r.anchors[0].p, [2, 0]); near(r.anchors[0].r, 21 / 128);
  idx = await build(5);
  r = handlers.projectView({ index: idx, ...TOP, tol: 0.003, anchors });
  assert.ok(r.anchors[0], 'the anchor follows');
  nearV(r.anchors[0].p, [5, 0]);
});
