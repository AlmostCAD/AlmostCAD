// CUT (0.116.0): the kernel's side - a flat plate read by its face (plateFlat) and a sheet metal body's flat pattern,
// both turned into the CUT workspace's loops (arcs kept as arcs), their areas against the bodies' own. Made-up parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { run, rect, circle, faceRef, SHEET_RULE } from './golden/parts.mjs';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { loopFromSegs, normalizePart, partArea, partBox, loopArea, isCircle, geomSig } from '../src/cut/geom.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const XY = ORIGIN_FRAMES.XY;
const near = (a, b, t, what) => assert.ok(Math.abs(a - b) <= t, `${what}: ${a} vs ${b}`);
const eq = (a, b) => Math.abs(a - b) < 1e-6;
const ext = (id, region, d1) => ({ id, type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, op: 'new' });

test('plateFlat: an 8 x 5 x 1/4 plate with a 2" hole, read by its top face: outline, the hole as a circle, its thickness', async () => {
  const region = rect(8, 5);
  region.holes = [circle(1, [4, 2.5])];
  await run([ext('pl', region, 0.25)]);
  const top = faceRef(0, 'pl', (f) => eq(f.c[2], 0.25) && f.n && eq(f.n[2], 1));
  const r = handlers.plateFlat({ index: 0, bodyId: 'pl', face: top });
  near(r.T, 0.25, 1e-9, 'its thickness');
  const part = normalizePart({ outer: loopFromSegs(r.outer), holes: (r.holes || []).map(loopFromSegs) });
  assert.equal(part.holes.length, 1, 'one hole');
  assert.ok(isCircle(part.holes[0]), 'the hole comes back as a full circle (cut as one block)');
  near(partArea(part), 40 - Math.PI, 1e-6, 'its metal: 8 x 5 less the hole');
  const b = partBox(part);
  near(b.x1 - b.x0, 8, 1e-6, 'length'); near(b.y1 - b.y0, 5, 1e-6, 'width');
  // read by the bottom face: the same plate (thickness and area)
  const bot = faceRef(0, 'pl', (f) => eq(f.c[2], 0) && f.n && eq(f.n[2], -1));
  const r2 = handlers.plateFlat({ index: 0, bodyId: 'pl', face: bot });
  near(r2.T, 0.25, 1e-9, 'its thickness from the other side');
  near(partArea(normalizePart({ outer: loopFromSegs(r2.outer), holes: r2.holes.map(loopFromSegs) })), 40 - Math.PI, 1e-6, 'the same metal');
  // the body picked whole: it lies on its biggest flat face
  const r3 = handlers.plateFlat({ index: 0, bodyId: 'pl', face: null });
  near(r3.T, 0.25, 1e-9, 'whole body: its thickness');
  near(partArea(normalizePart({ outer: loopFromSegs(r3.outer), holes: r3.holes.map(loopFromSegs) })), 40 - Math.PI, 1e-6, 'whole body: the same metal');
});

test('plateFlat: a plate with rounded corners keeps its arcs; a side face is refused in words; a block with a bevel is refused', async () => {
  // a 6 x 4 plate whose two right corners are rounded r 1
  const segs = { outer: [
    { type: 'line', a: [0, 0], b: [5, 0] }, { type: 'arc', c: [5, 1], r: 1, a0: -Math.PI / 2, a1: 0, ccw: true },
    { type: 'line', a: [6, 1], b: [6, 3] }, { type: 'arc', c: [5, 3], r: 1, a0: 0, a1: Math.PI / 2, ccw: true },
    { type: 'line', a: [5, 4], b: [0, 4] }, { type: 'line', a: [0, 4], b: [0, 0] }], holes: [] };
  await run([ext('r', segs, 0.125)]);
  const top = faceRef(0, 'r', (f) => eq(f.c[2], 0.125) && f.n && eq(f.n[2], 1));
  const r = handlers.plateFlat({ index: 0, bodyId: 'r', face: top });
  const outer = loopFromSegs(r.outer);
  assert.equal(outer.b.filter((v) => v !== 0).length, 2, 'two arcs, kept as arcs (bulges)');
  near(Math.abs(loopArea(outer)), 24 - 2 * (1 - Math.PI / 4), 1e-6, 'the exact area with its arcs');
  const side = faceRef(0, 'r', (f) => f.n && eq(f.n[1], -1));
  assert.throws(() => handlers.plateFlat({ index: 0, bodyId: 'r', face: side }), /not a flat plate|no back face/i, 'a side face reads as no plate');
  // a bevelled block: one face leans
  const blk = ext('w', { outer: [{ type: 'line', a: [0, 0], b: [4, 0] }, { type: 'line', a: [4, 0], b: [4, 2] }, { type: 'line', a: [4, 2], b: [0, 2] }, { type: 'line', a: [0, 2], b: [0, 0] }], holes: [] }, 1);
  await run([blk]);
  const { edges } = handlers.topoSigs({ index: 0, bodyId: 'w' });
  const k = edges.findIndex((e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[0], 4) && eq(e.e[0], 4));
  await run([blk, { id: 'ch', type: 'chamfer', edges: [{ kind: 'edge', body: 'w', sig: edges[k] }], d: 0.25 }]);
  const wt = faceRef(1, 'w', (f) => f.n && eq(f.n[2], -1));
  assert.throws(() => handlers.plateFlat({ index: 1, bodyId: 'w', face: wt }), /at an angle|bevel/i, 'a bevel is refused');
});

test('the flat pattern of a sheet metal body as a CUT part: the developed size, bends unfolded; its fingerprint follows a change', async () => {
  const XYf = XY;
  const base = { id: 'p', type: 'smFlange', profiles: [{ frame: XYf, region: rect(6, 4) }], rule: SHEET_RULE, side: 'one', op: 'new' };
  await run([base]);
  const T = SHEET_RULE.T;
  const { edges } = handlers.topoSigs({ index: 0, bodyId: 'p' });
  const k = edges.findIndex((e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && eq(e.s[0], 6) && eq(e.e[0], 6));
  const fl = { id: 'f1', type: 'smFlange', edges: [{ kind: 'edge', body: 'p', sig: edges[k] }], rule: SHEET_RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } };
  await run([base, fl]);
  const fp = handlers.flatPattern({ index: 1, bodyId: 'p', mesh: false }).result;
  const part = normalizePart({ outer: loopFromSegs(fp.outer), holes: (fp.holes || []).map(loopFromSegs) });
  const b = partBox(part);
  // developed length: 6 + 1 (outer height) less the bend deduction; width 4
  near(Math.min(b.x1 - b.x0, b.y1 - b.y0), 4, 1e-6, 'its width');
  assert.ok(Math.max(b.x1 - b.x0, b.y1 - b.y0) > 6.8 && Math.max(b.x1 - b.x0, b.y1 - b.y0) < 7, `its developed length (${Math.max(b.x1 - b.x0, b.y1 - b.y0)})`);
  near(partArea(part), (b.x1 - b.x0) * (b.y1 - b.y0), 1e-6, 'a plain rectangle');
  const s1 = geomSig(part);
  const fl2 = { ...fl, height: 1.5 };
  await run([base, fl2]);
  const fp2 = handlers.flatPattern({ index: 1, bodyId: 'p', mesh: false }).result;
  assert.notEqual(geomSig(normalizePart({ outer: loopFromSegs(fp2.outer), holes: [] })), s1, 'a taller flange: another fingerprint (its nest goes out of date)');
  assert.throws(() => handlers.plateFlat({ index: 1, bodyId: 'p', face: faceRef(1, 'p', (f) => f.n && eq(f.n[2], 1)) }), /bends|angle|round face/i, 'a bent sheet is no flat plate');
});
