// The golden parts (test/golden/parts.mjs) built again and compared with their recorded numbers
// (test/golden/kernel-parts.json): volumes, areas, centres, boxes, face and edge counts, and the kernel's own validity.
// This is the file a kernel change must pass - a replicad / OCCT upgrade, OCCT 8 through occt-wasm, SMLib, a native
// addon. A number meant to change is re-recorded with `node tools/kernel-golden.mjs` and reviewed in the diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { handlers } from '../src/kernel/engine.js';
import { PARTS, measurePart } from './golden/parts.mjs';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const golden = JSON.parse(fs.readFileSync(new URL('./golden/kernel-parts.json', import.meta.url), 'utf8'));
const REL = 1e-6, ABS = 1e-6;
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= ABS + REL * Math.abs(b), `${what}: ${a} != ${b}`);
const nearV = (a, b, what) => a.forEach((x, i) => near(x, b[i], `${what}[${i}]`));

for (const part of PARTS) {
  test(`golden part ${part.name}: ${part.what}`, async () => {
    const want = golden.parts.find((p) => p.name === part.name);
    assert.ok(want, `${part.name} is not recorded: node tools/kernel-golden.mjs`);
    const got = await measurePart(part);
    assert.deepEqual(got.status, want.status, `feature statuses ${got.messages.join(' | ')}`);
    assert.deepEqual(got.bodies.map((b) => b.id), want.bodies.map((b) => b.id), 'the same bodies');
    for (let i = 0; i < got.bodies.length; i++) {
      const g = got.bodies[i], w = want.bodies[i];
      assert.equal(g.kind, w.kind, `${g.id} kind`);
      near(g.volume, w.volume, `${g.id} volume`);
      near(g.area, w.area, `${g.id} area`);
      nearV(g.center, w.center, `${g.id} centre`);
      nearV(g.bbox.min, w.bbox.min, `${g.id} bbox min`);
      nearV(g.bbox.max, w.bbox.max, `${g.id} bbox max`);
      assert.equal(g.faces, w.faces, `${g.id} faces`);
      assert.equal(g.edges, w.edges, `${g.id} edges`);
      assert.equal(g.valid, true, `${g.id} passes the kernel's own check`);
    }
  });
}

test('the validity gate: a feature\'s bodies are checked; the engine counts what it checked', async () => {
  const before = handlers.stats().gate.checked;
  await measurePart(PARTS[0]);
  const after = handlers.stats().gate;
  assert.ok(after.checked > before, 'bodies were checked');
  assert.equal(after.bad, 0, 'no bad body in the golden parts');
  // checkBody answers the same question for any body
  const last = 2;
  assert.equal(handlers.checkBody({ index: last, bodyId: 'a' }).valid, true);
  assert.equal(handlers.checkBody({ index: last, bodyId: 'a', geom: true }).valid, true);
  assert.throws(() => handlers.checkBody({ index: last, bodyId: 'nope' }), /No such body/);
});
