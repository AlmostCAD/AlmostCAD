// (0.118.0 c118d) Dimensions to edge middles and to centerlines: the kernel's snaps (an arc's middle; the axis of a round
// face seen from the side - a post, a hole's wall) and the anchors that keep a dimension on them as the design changes
// (a post made taller keeps its dimension on its axis, at the same part of its length). Made-up parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { bodySnaps, faceAxis, axisPoint, canonicalAxis } from '../src/kernel/drawing/project.js';

const near = (a, b, t = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} != ${b}`);
const nearV = (a, b, t = 1e-6) => a.forEach((x, i) => near(x, b[i], t));
const FRONT = { dir: [0, -1, 0], x: [1, 0, 0] };

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

/** A 6 x 4 x 1/2 plate with a 1/2 in hole through it at (1, 2), and a 1 in round post `h` tall standing on it at (4, 2). */
async function model(h = 4) {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'pl', type: 'primitive', shape: 'box', p0: [0, 0], w: 6, l: 4, h: 0.5, op: 'new' } });
  await handlers.evalFeature({ index: 1, feature: { id: 'ho', type: 'primitive', shape: 'cylinder', center: [1, 2], r: 0.25, h: 0.5, op: 'cut', targets: ['pl'] } });
  await handlers.evalFeature({ index: 2, feature: { id: 'po', type: 'primitive', shape: 'cylinder', center: [4, 2], r: 0.5, h, op: 'new' } });
  return 2;
}
const axesOf = (b) => { const out = []; const A = b.snaps.axes || []; for (let k = 0; k + 5 < A.length; k += 6) out.push({ a: [A[k], A[k + 1]], b: [A[k + 2], A[k + 3]], fi: A[k + 4], r: A[k + 5] }); return out; };

test('a round face seen from the side has its axis as a snap line, as long as the face; end on it has none', async () => {
  const idx = await model(4);
  const f = handlers.projectView({ index: idx, ...FRONT, tol: 0.01 });
  const post = f.bodies.find((b) => b.id === 'po'), plate = f.bodies.find((b) => b.id === 'pl');
  const pa = axesOf(post);
  assert.equal(pa.length, 1, 'one axis line for the post');
  near(pa[0].a[0], 4); near(pa[0].b[0], 4);
  assert.deepEqual([pa[0].a[1], pa[0].b[1]].sort((x, y) => x - y).map((v) => +v.toFixed(6)), [0, 4], 'from its bottom to its top');
  near(pa[0].r, 0.5);
  const ha = axesOf(plate);
  assert.equal(ha.length, 1, 'the hole\'s wall seen from the side');
  near(ha[0].a[0], 1); near(Math.abs(ha[0].b[1] - ha[0].a[1]), 0.5);
  // seen from above the post and the hole are circles: no axis lines
  const t = handlers.projectView({ index: idx, dir: [0, 0, 1], x: [1, 0, 0], tol: 0.01 });
  assert.equal(t.bodies.every((b) => !(b.snaps.axes || []).length), true);
});

test('an axis anchor stays on the post\'s axis at the same part of its length as the post grows; a lost face orphans it', async () => {
  let idx = await model(4);
  const f = handlers.projectView({ index: idx, ...FRONT, tol: 0.01 });
  const ax = axesOf(f.bodies.find((b) => b.id === 'po'))[0];
  const sig = handlers.sig({ index: idx, bodyId: 'po', kind: 'face', i: ax.fi }).sig;
  // the point 3/4 of the way up the post (t from the end its axis starts at)
  const anchors = [{ body: 'po', sig, kind: 'axis', at: 'axis', t: 0.75 }];
  let r = handlers.projectView({ index: idx, ...FRONT, tol: 0.01, anchors });
  nearV(r.anchors[0].p, [4, 3]);
  // the post twice as tall: still on its axis, 3/4 of the way up
  idx = await model(8);
  r = handlers.projectView({ index: idx, ...FRONT, tol: 0.01, anchors });
  assert.ok(r.anchors[0], 'it follows the taller post');
  nearV(r.anchors[0].p, [4, 6]);
  // no post: orphaned
  handlers.truncate({ from: 2 });
  r = handlers.projectView({ index: 1, ...FRONT, tol: 0.01, anchors });
  assert.equal(r.anchors[0], null);
});

test('an arc\'s middle is a snap (an open round edge); a whole circle\'s is not', () => {
  const fr = { o: [0, 0, 0], d: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] };
  const P = (a, r = 1) => [r * Math.cos(a), r * Math.sin(a), 0];
  const arc = { t: 'CIRCLE', s: P(0), m: P(Math.PI / 2), e: P(Math.PI), cc: [0, 0, 0], ax: [0, 0, 1], r: 1 };
  const ring = { t: 'CIRCLE', s: P(0, 2), m: P(Math.PI, 2), e: P(0, 2), cc: [0, 0, 0], ax: [0, 0, 1], r: 2 };
  const mids = (sigs) => { const { pts } = bodySnaps(sigs, fr); const out = []; for (let k = 0; k < pts.length; k += 4) if (pts[k + 3] === 8) out.push([+pts[k].toFixed(6), +pts[k + 1].toFixed(6), pts[k + 2]]); return out; };
  assert.deepEqual(mids([arc]), [[0, 1, 0]]);
  assert.deepEqual(mids([ring]), []);
});

test('faceAxis: the axis runs one way whichever way the face was built, between the edges bounding it', () => {
  assert.deepEqual(canonicalAxis([0, 0, -1]), [0, 0, 1]);
  assert.deepEqual(canonicalAxis([0.6, -0.8, 0]), [-0.6, 0.8, 0], 'its largest way made +');
  const face = { t: 'CYLINDRE', ax: [0, 0, -1], ap: [1, 1, 10], c: [1, 1.5, 2], r: 0.5 };
  const edges = [{ t: 'CIRCLE', s: [1.5, 1, 0], e: [1.5, 1, 0], m: [0.5, 1, 0], cc: [1, 1, 0] }, { t: 'CIRCLE', s: [1.5, 1, 4], e: [1.5, 1, 4], m: [0.5, 1, 4], cc: [1, 1, 4] }];
  const A = faceAxis(face, 3, edges, [[3, 0], [3, 1]]);
  nearV(A.a, [1, 1, 0]); nearV(A.b, [1, 1, 4]);
  nearV(axisPoint(A, 0.25), [1, 1, 1]);
  assert.equal(faceAxis({ t: 'PLANE', c: [0, 0, 0] }, 0), null);
});
