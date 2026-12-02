// The fold view (#87): a sheet metal part's flat pattern from the kernel, folded by shop/fold.js and placed by the flat
// frame, lies on the modeled part at 100 % (its corners where the body's are) and flat in its stationary face's plane
// at 0 %; half way it is between; the pure helpers (the flat as fold.js takes it, the frame as a matrix).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { prepareFold, foldMesh } from '../src/shop/fold.js';
import { foldFlatOf, frameElements } from '../src/motion/folder.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const T = 0.0598, RB = 0.0598, K = 0.44;
const RULE = { name: 'Galvanized 16 ga', T, K, R: RB, reliefShape: 'round', reliefW: T, reliefD: T * 0.5, cornerShape: 'none', cornerSize: 0.25, miterGap: T, hemGap: 0.01 };
const eq = (a, b, t = 1e-6) => Math.abs(a - b) < t;
const rect = (w, h) => ({ outer: [
  { type: 'line', a: [0, 0], b: [w, 0] }, { type: 'line', a: [w, 0], b: [w, h] },
  { type: 'line', a: [w, h], b: [0, h] }, { type: 'line', a: [0, h], b: [0, 0] }], holes: [] });

async function model(features) {
  handlers.truncate({ from: 0 });
  for (let i = 0; i < features.length; i++) {
    const s = await handlers.evalFeature({ index: i, feature: features[i] });
    assert.notEqual(s.status, 'error', s.message);
  }
}
const edgeRef = (index, body, pred) => {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const k = edges.findIndex(pred);
  assert.ok(k >= 0, 'edge not found');
  return { kind: 'edge', body, sig: edges[k] };
};
const topEdge = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);

/** The folded points (world) at share t of every bend: the flat frame applied to fold.js's points. */
function foldedPoints(fp, t) {
  const model = prepareFold(foldFlatOf(fp), { arcSteps: 8 });
  const res = foldMesh(model, model.bends.map((b) => b.angle * t));
  const m = frameElements(fp.frame);
  const P = res.positions, out = [];
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    out.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]);
  }
  return { model, pts: out };
}
const bboxOf = (pts) => pts.reduce((b, p) => ({ min: b.min.map((v, k) => Math.min(v, p[k])), max: b.max.map((v, k) => Math.max(v, p[k])) }), { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });

test('a pan (a base and two flanges): folded at 100 % it is the modeled part, at 0 % it is flat', async () => {
  const base = { id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: rect(6, 4) }], rule: RULE, side: 'one', op: 'new' };
  await model([base]);
  const e1 = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
  const e2 = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 0) && eq(x.e[0], 0)));
  const fl = { id: 'f', type: 'smFlange', edges: [e1, e2], rule: RULE, height: 1.5, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } };
  await model([base, fl]);
  const body = handlers.massProps({ index: 1, bodyId: 'p' }).bbox;
  const fp = handlers.flatPattern({ index: 1, bodyId: 'p', mesh: false }).result;
  assert.equal(fp.bends.length, 2);

  const full = foldedPoints(fp, 1);
  const bb = bboxOf(full.pts);
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(bb.min[k] - body.min[k]) < 0.01, `min[${k}] ${bb.min[k]} vs ${body.min[k]}`);
    assert.ok(Math.abs(bb.max[k] - body.max[k]) < 0.01, `max[${k}] ${bb.max[k]} vs ${body.max[k]}`);
  }

  // flat: every point in the stationary face's plane or a sheet's thickness behind it, the blank's size across
  const flat = foldedPoints(fp, 0);
  const n = fp.frame.n, o = fp.frame.o;
  for (const p of flat.pts) {
    const d = (p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] + (p[2] - o[2]) * n[2];
    assert.ok(d < 1e-6 && d > -T - 1e-6, `a flat point off the sheet (${d})`);
  }
  const fb = bboxOf(flat.pts);
  const span = Math.max(fb.max[0] - fb.min[0], fb.max[1] - fb.min[1], fb.max[2] - fb.min[2]);
  assert.ok(Math.abs(span - Math.max(fp.size.w, fp.size.h)) < 0.01, `the blank's length across (${span} vs ${fp.size.w} x ${fp.size.h})`);

  // half way: the flanges stand at 45 degrees, lower than at 90
  const half = bboxOf(foldedPoints(fp, 0.5).pts);
  assert.ok(half.max[2] < body.max[2] - 0.2 && half.max[2] > T + 0.2, `half folded is part way up (${half.max[2]})`);
});

test('the pure helpers: a kernel flat as fold.js takes it, the frame as a matrix', () => {
  const fp = {
    outer: [{ type: 'line', a: [-1, -1], b: [1, -1] }, { type: 'line', a: [1, -1], b: [1, 1] }, { type: 'line', a: [1, 1], b: [-1, 1] }, { type: 'line', a: [-1, 1], b: [-1, -1] }],
    holes: [[{ type: 'arc', c: [0, 0], r: 0.25, a0: 0, a1: 2 * Math.PI, ccw: true }]], bends: [], rule: { T: 0.05 },
  };
  const f = foldFlatOf(fp);
  assert.equal(f.T, 0.05);
  assert.equal(f.stationary, null, 'the kernel lays the flat on its stationary face\'s centre');
  assert.ok(Array.isArray(f.outer) && f.outer.length >= 4);
  assert.ok(f.holes.length === 1 && f.holes[0].length >= 24, 'a round hole as points');
  const m = frameElements({ o: [1, 2, 3], x: [0, 1, 0], y: [-1, 0, 0], n: [0, 0, 1] }, [10, 0, 0]);
  assert.deepEqual(m, [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 11, 2, 3, 1]);
});
