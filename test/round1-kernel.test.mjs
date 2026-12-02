// (0.113.0 round 1 fixes, kernel) Shell of a box whose edges are all rounded (a plain fillet and a Rule Fillet): the
// body comes out valid (the kernel's own solid fixer puts the walls' joins right), the same volume the shell had.
// Emboss on a flat face: the letters pushed straight in, the same cut as before, in one boolean. Made-up parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const box = (id, w, l, h) => ({ id, type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w, l, h, op: 'new' });
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}

test('Shell after rounding every edge of a box (plain fillet, Rule Fillet): a valid body, the walls 1/8 thick', async () => {
  await run([box('b', 4, 4, 2)]);
  const edges = (await handlers.topoSigs({ index: 0, bodyId: 'b' })).edges.map((s) => ({ kind: 'edge', body: 'b', sig: s }));
  for (const round of [{ id: 'f', type: 'fillet', edges, r: 0.25 }, { id: 'f', type: 'fillet', filletType: 'rule', rule: 'all', bodies: ['b'], faces: [], faces2: [], topology: 'both', r: 0.25 }]) {
    const st = await run([box('b', 4, 4, 2), round]);
    assert.equal(st[1].status, 'ok', st[1].message);
    const top = (await handlers.topoSigs({ index: 1, bodyId: 'b' })).faces.find((s) => s.t === 'PLANE' && Math.abs(s.c[2] - 2) < 1e-6);
    const v1 = handlers.massProps({ index: 1, bodyId: 'b' }).volume;
    const sh = await run([box('b', 4, 4, 2), round, { id: 's', type: 'shell', faces: [{ kind: 'face', body: 'b', sig: top }], t: 0.125, direction: 'inside' }]);
    assert.equal(sh[2].status, 'ok', `${round.filletType || 'plain'}: ${sh[2].message}`);
    assert.equal(handlers.checkBody({ index: 2, bodyId: 'b' }).valid, true, 'the shelled body passes the kernel\'s check');
    const v2 = handlers.massProps({ index: 2, bodyId: 'b' }).volume;
    // the walls: about the rounded box's area less its top, 1/8 thick
    assert.ok(v2 > 5.5 && v2 < 7.5 && v2 < v1, `the walls' volume ${v2} (the solid ${v1})`);
  }
});

test('Emboss made quicker gives the same shapes: flat letters pushed straight in, one partly off the face clipped to it; a wrapped deboss', async () => {
  const rect = (x0, y0, x1, y1) => ({ outer: [{ type: 'line', a: [x0, y0], b: [x1, y0] }, { type: 'line', a: [x1, y0], b: [x1, y1] }, { type: 'line', a: [x1, y1], b: [x0, y1] }, { type: 'line', a: [x0, y1], b: [x0, y0] }], holes: [] });
  const circ = (cx, cy, r) => ({ outer: [{ type: 'arc', c: [cx, cy], r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [cx, cy], r, a0: Math.PI, a1: Math.PI * 2, ccw: true }], holes: [] });
  const at3 = { ...XY, o: [0, 0, 3] };
  await run([box('b', 4, 4, 1)]);
  const top = { kind: 'face', body: 'b', sig: (await handlers.topoSigs({ index: 0, bodyId: 'b' })).faces.find((s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-9) };
  // three profiles on the face: sunk 1/16 (their area x the depth)
  const on = [rect(0.5, 0.5, 1.5, 1), rect(2, 0.5, 2.5, 3), circ(3.25, 3.25, 0.5)];
  let st = await run([box('b', 4, 4, 1), { id: 'e', type: 'emboss', profiles: on.map((region) => ({ frame: at3, region })), face: top, mode: 'deboss', depth: 0.0625, wrap: false, angle: 0, dx: 0, dy: 0 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const area = 0.5 + 1.25 + Math.PI * 0.25;
  near(16 - handlers.massProps({ index: 1, bodyId: 'b' }).volume, area * 0.0625, 1e-6, 'sunk: ');
  // raised the same way
  st = await run([box('b', 4, 4, 1), { id: 'e', type: 'emboss', profiles: on.map((region) => ({ frame: at3, region })), face: top, mode: 'emboss', depth: 0.0625, wrap: false, angle: 0, dx: 0, dy: 0 }]);
  near(handlers.massProps({ index: 1, bodyId: 'b' }).volume - 16, area * 0.0625, 1e-6, 'raised: ');
  assert.equal(handlers.checkBody({ index: 1, bodyId: 'b' }).valid, true);
  // a profile running off the face's edge: only the part over the face is sunk
  st = await run([box('b', 4, 4, 1), { id: 'e', type: 'emboss', profiles: [{ frame: at3, region: rect(3.5, 1, 4.5, 2) }], face: top, mode: 'deboss', depth: 0.0625, wrap: false, angle: 0, dx: 0, dy: 0 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near(16 - handlers.massProps({ index: 1, bodyId: 'b' }).volume, 0.5 * 0.0625, 1e-6, 'off the edge: ');
  // a 1 x 0.5 label wrapped round a 2" rod and sunk 0.05: (r² - r0²)/2 x the angle (1 in at r 1) x 0.5
  const rod = { id: 't', type: 'primitive', shape: 'cylinder', frame: { o: [0, -3, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, 1, 0] }, r: 1, h: 6, center: [0, 0], op: 'new' };
  await run([rod]);
  const side = (await handlers.topoSigs({ index: 0, bodyId: 't' })).faces.find((s) => s.t === 'CYLINDRE');
  st = await run([rod, { id: 'e', type: 'emboss', profiles: [{ frame: { ...XY, o: [0, 0, 2] }, region: rect(-0.5, -0.25, 0.5, 0.25) }], face: { kind: 'face', body: 't', sig: side }, mode: 'deboss', depth: 0.05, wrap: true, angle: 0, dx: 0, dy: 0 }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  near(Math.PI * 6 - handlers.massProps({ index: 1, bodyId: 't' }).volume, ((1 - 0.95 ** 2) / 2) * 1 * 0.5, 2e-4, 'wrapped and sunk: ');
  assert.equal(handlers.checkBody({ index: 1, bodyId: 't' }).valid, true);
});
