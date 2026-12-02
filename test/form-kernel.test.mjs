// (0.113.0 c119t) The Form step in the kernel: a form's cage becomes a solid through its patches (one a four-sided
// face), sewn and checked; its volume against the smooth surface's own (a fine limit mesh); the conversion time and the
// largest distance from the smooth surface, on test forms; an open form refused with what to do (or a surface body
// where the program has them).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { setSurfaceMaker } from '../src/kernel/features/form.js';
import { putSurfaces } from '../src/kernel/features/surface.js';
import * as C from '../src/form/cage.js';
import { limitMesh } from '../src/form/subd.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const props = (index, id) => handlers.massProps({ index, bodyId: id });
const formStep = (id, cage, accuracy = 'standard') => ({ id, type: 'form', cage, accuracy });
/** The volume inside the smooth surface (a limit mesh four levels fine). */
function limitVolume(cage) {
  const m = limitMesh(cage, 4);
  let v = 0;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]].map((i) => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]]);
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
}
const report = [];

const FORMS = {
  'box 4 x 4 x 4 (2 faces a side)': () => C.boxCage({ l: 4, w: 4, h: 4 }),
  'quadball 4" (2 a span)': () => C.quadballCage({ d: 4 }),
  'sphere 4" (8 x 4, poles)': () => C.sphereCage({ d: 4 }),
  'cylinder 4" x 4" (8 x 2)': () => C.cylinderCage({ d: 4, h: 4 }),
  'torus 6" x 2" (8 x 6, all regular)': () => C.torusCage({ d1: 6, d2: 2 }),
  'box with a creased top rim': () => { const b = C.boxCage({ l: 4, w: 4, h: 4 }); const top = C.edgesOf(b).filter((k) => C.parseKey(k).every((i) => b.v[i][2] > 3.99) && C.parseKey(k).some((i) => Math.abs(b.v[i][0]) > 1.99 || Math.abs(b.v[i][1]) > 1.99)); return C.setCrease(b, { edges: top }); },
};

for (const [name, make] of Object.entries(FORMS)) {
  test(`Form to solid: ${name}`, async () => {
    const cage = make();
    const st = await run([formStep('form1', cage)]);
    assert.equal(st[0].status, 'ok', st[0].message);
    const p = await props(0, 'form1');
    const lv = limitVolume(cage);
    const body = handlers.display({ index: 0, quality: 0.5 }).result.all.find((b) => b.id === 'form1');
    const meta = body.meta.form;
    assert.ok(meta.closed && meta.patches > 0, 'a closed solid from its patches');
    // the solid's volume within the patches' deviation times the surface's area (and the limit mesh's own error)
    const tol = Math.max(meta.maxDev * 60, lv * 2e-3);
    assert.ok(Math.abs(p.volume - lv) <= tol, `${name}: volume ${p.volume} vs the smooth surface's ${lv}`);
    assert.ok((await handlers.checkBody({ index: 0, bodyId: 'form1' })).valid, 'the kernel calls it valid');
    report.push(`${name}: ${meta.patches} patches (${meta.regular} exact), ${meta.ms} ms, max deviation ${meta.maxDev.toExponential(2)}", volume ${p.volume.toFixed(4)} (smooth ${lv.toFixed(4)})`);
  });
}

test('Accuracy Fine and Finest: more patches, a smaller deviation, the same volume', async () => {
  const cage = C.boxCage({ l: 4, w: 4, h: 4 });
  const out = [];
  for (const acc of ['standard', 'fine', 'finest']) {
    await run([formStep('form1', cage, acc)]);
    const body = handlers.display({ index: 0, quality: 0.5 }).result.all.find((b) => b.id === 'form1');
    out.push({ acc, ...body.meta.form, volume: (await props(0, 'form1')).volume });
  }
  assert.ok(out[1].maxDev < out[0].maxDev / 3 && out[2].maxDev < out[1].maxDev / 3, out.map((o) => o.maxDev).join(' > '));
  assert.equal(out[1].patches, out[0].patches * 4);
  // Fine and Finest agree closely; Standard is within one percent (its patches round the corners' odd vertices)
  assert.ok(Math.abs(out[2].volume - out[1].volume) < 0.01, out.map((o) => o.volume).join(', '));
  assert.ok(Math.abs(out[2].volume - out[0].volume) / out[2].volume < 0.01, out.map((o) => o.volume).join(', '));
  report.push(...out.map((o) => `box accuracy ${o.acc}: ${o.patches} patches, ${o.ms} ms, max deviation ${o.maxDev.toExponential(2)}"`));
});

// (0.116.0 m116) the engine puts open forms in as surface bodies (src/kernel/engine.js setSurfaceMaker -> putSurfaces)
test('an open form (a plane) becomes a surface body through the engine: kind surface, measured by area, no volume, valid; Thicken makes it a solid', async () => {
  const plane = C.planeCage({ l: 6, w: 4 });
  const g0 = handlers.stats().gate || {};
  const st = await run([formStep('form1', plane)]);
  assert.equal(st[0].status, 'ok', st[0].message);
  const p = await props(0, 'form1');
  assert.equal(p.surface, true, 'a surface body');
  assert.equal(p.volume, 0);
  assert.ok(p.area > 6 * 4 * 0.5 && p.area < 6 * 4 + 1e-6, `area ${p.area}`);
  const g1 = handlers.stats().gate || {};
  assert.equal((g1.bad || 0) - (g0.bad || 0), 0, 'the surface gate passes it');
  const thick = C.thicken(plane, 0.5);
  const st2 = await run([formStep('form1', thick)]);
  assert.equal(st2[0].status, 'ok', st2[0].message);
  const p2 = await props(0, 'form1');
  assert.ok(!p2.surface && p2.volume > 6 * 4 * 0.5 * 0.5 && p2.volume < 6 * 4 * 0.5, `volume ${p2.volume}`);
});

test('without surface bodies (no maker), an open form is refused with what to do', async () => {
  setSurfaceMaker(null);
  try {
    const st = await run([formStep('form1', C.planeCage({ l: 6, w: 4 }))]);
    assert.equal(st[0].status, 'error');
    assert.match(st[0].message, /open edges.*Fill Hole.*Thicken/);
  } finally { setSurfaceMaker((ctx, id, shell, meta) => putSurfaces(ctx, id, shell, { meta })); }
});

test('a custom surface maker gets the open form with its meta', async () => {
  const made = [];
  setSurfaceMaker((ctx, id, shell, meta) => { made.push({ id, meta }); ctx.state.setBody(id, { shape: shell, kind: 'surface', meta }); ctx.result.created.push(id); });
  try {
    const st = await run([formStep('form1', C.planeCage({ l: 6, w: 4 }))]);
    assert.notEqual(st[0].status, 'error', st[0].message);
    assert.equal(made.length, 1);
    assert.equal(made[0].meta.form.closed, false);
  } finally { setSurfaceMaker((ctx, id, shell, meta) => putSurfaces(ctx, id, shell, { meta })); }
});

test('an empty form says so; a suppressed one makes nothing', async () => {
  const st = await run([formStep('form1', C.emptyCage())]);
  assert.equal(st[0].status, 'error');
  assert.match(st[0].message, /empty/);
  const st2 = await run([{ ...formStep('form1', C.boxCage({})), suppressed: true }]);
  assert.equal(st2[0].status, 'suppressed');
});

test('a form edited by the modify tools still makes a valid solid (extruded face, inserted edge, bevel, weld)', async () => {
  let c = C.boxCage({ l: 4, w: 4, h: 4 });
  const top = c.f.findIndex((f) => f.every((i) => c.v[i][2] > 3.99));
  const ex = C.extrudeFaces(c, [top]);
  c = C.transformVerts(ex.cage, ex.verts, C.moveBy([0, 0, 2]));
  c = C.insertEdge(c, [C.edgesOf(c)[0]], 0.3);
  const inner = C.edgesOf(c).find((k) => { try { C.bevelEdges(c, [k], 0.2); return true; } catch { return false; } });
  c = C.bevelEdges(c, [inner], 0.2, 2);
  const st = await run([formStep('form1', c)]);
  assert.equal(st[0].status, 'ok', st[0].message);
  assert.ok((await handlers.checkBody({ index: 0, bodyId: 'form1' })).valid);
});

test('a form of two pieces (copies round an axis) makes a body each', async () => {
  const piece = C.boxCage({ l: 2, w: 2, h: 2, center: [4, 0, 0] });
  const two = C.circularDuplicate(piece, [0, 0, 0], [0, 0, 1], 2);
  const st = await run([formStep('form1', two)]);
  assert.equal(st[0].status, 'ok', st[0].message);
  const ids = handlers.display({ index: 0, quality: 0.5 }).result.all.map((b) => b.id).sort();
  assert.deepEqual(ids, ['form1', 'form1~1']);
});

test('report: conversion time and deviation on the test forms', () => {
  console.log(`\n  Form conversion (this container):\n  ${report.join('\n  ')}`);
  assert.ok(report.length >= 6);
});

// 0.116.0 m116: one creased edge (two darts) put the one-patch-a-face surface 0.45 in off the smooth one; the cage is
// split once more there until the patches are within 1% of the form's size
test('one creased edge on a box: the finished body stays within 1% of the smooth surface (refined once)', async () => {
  let c = C.boxCage({ l: 4, w: 4, h: 4 });
  const f0 = c.f[0];
  c = C.setCrease(c, { edges: [C.ek(f0[0], f0[1])] });
  const st = await run([formStep('form1', c)]);
  assert.equal(st[0].status, 'ok', st[0].message);
  const body = handlers.display({ index: 0, quality: 0.5 }).result.all.find((b) => b.id === 'form1');
  const meta = body.meta.form;
  assert.ok(meta.maxDev < 0.05, `max deviation ${meta.maxDev} (was 0.45)`);
  assert.ok(meta.refined >= 1, `refined ${meta.refined}`);
  const lv = limitVolume(c), p = await props(0, 'form1');
  assert.ok(Math.abs(p.volume - lv) / lv < 0.005, `volume ${p.volume} vs the smooth surface's ${lv}`);
  assert.ok((await handlers.checkBody({ index: 0, bodyId: 'form1' })).valid);
});

// 0.116.0 m116: a form built once is found again when the design is built again (a document switch, a reopen): the
// same shape, so its display mesh is kept too (the same token), and no time spent sewing its patches
test('a form evaluated again (the design rebuilt) is the same shape from the cache: same token, no sewing', async () => {
  const cage = C.sphereCage({ d: 4, center: [30, 0, 0] });
  const t0 = performance.now();
  await run([formStep('formC', cage)]);
  const first = performance.now() - t0;
  const tok1 = handlers.display({ index: 0, quality: 0.5 }).result.bodies.find((b) => b.id === 'formC').token;
  const v1 = (await props(0, 'formC')).volume;
  const t1 = performance.now();
  await run([formStep('formC', cage)]);
  const again = performance.now() - t1;
  const d2 = handlers.display({ index: 0, quality: 0.5, known: { formC: tok1 } }).result.bodies.find((b) => b.id === 'formC');
  assert.equal(d2.token, tok1, 'the same shape: its mesh kept');
  assert.ok(d2.same, 'the display knows it is the same');
  near116((await props(0, 'formC')).volume, v1);
  assert.ok(again < first / 3, `built again in ${again.toFixed(0)} ms (first ${first.toFixed(0)} ms)`);
  // an edited cage is built anew
  await run([formStep('formC', C.sphereCage({ d: 5, center: [30, 0, 0] }))]);
  assert.ok((await props(0, 'formC')).volume > v1 * 1.5);
});
function near116(a, b) { assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${a} vs ${b}`); }
