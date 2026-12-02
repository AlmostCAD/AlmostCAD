// (0.113.0 round 1) Threads on drawings: a view of a threaded rod or a tapped hole draws thread lines (dashed: an
// outside thread's minor diameter, a hole's major) and the sheet writes the thread's note once with a leader; a
// modeled thread is drawn from the design built with the thread as a plain round face (no helix: quick), its
// lines and note as a cosmetic one's. Made-up parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { threadSpec } from '../src/parts/threads.js';
import { threadNotes } from '../src/drawings/model.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const rod = (id, r, h) => ({ id, type: 'primitive', shape: 'cylinder', frame: XY, r, h, center: [0, 0], op: 'new' });
const box = (id, w, l, h) => ({ id, type: 'primitive', shape: 'box', frame: XY, p0: [0, 0], w, l, h, op: 'new' });
const SPEC = (des, internal) => threadSpec({ type: 'unified', designation: des }, internal);
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const FRONT = { dir: [0, -1, 0], x: [1, 0, 0] }, TOP = { dir: [0, 0, 1], x: [1, 0, 0] };

test('a threaded rod: thread lines at the minor diameter seen from the side, a circle end on, and the note (cosmetic and modeled)', async () => {
  await run([rod('r', 0.25, 3)]);
  const side = (await handlers.topoSigs({ index: 0, bodyId: 'r' })).faces.filter((s) => s.t === 'CYLINDRE').map((s) => ({ kind: 'face', body: 'r', sig: s }));
  const minor = SPEC('1/2-13 UNC', false).minorExt / 2;
  for (const modeled of [false, true]) {
    const st = await run([rod('r', 0.25, 3), { id: 't', type: 'thread', faces: side, at: [[0.25, 0, 3]], modeled, full: false, length: 1, offset: 0, spec: SPEC('1/2-13 UNC', false) }]);
    assert.equal(st[1].status, 'ok', st[1].message);
    const t0 = Date.now();
    const f = await handlers.projectView({ index: 1, ...FRONT, simple: true });
    const ms = Date.now() - t0;
    // two lines from the top (z 3) down 1 in, at the minor radius each side of the axis
    assert.equal(f.thread.length, 2, `${modeled}: two thread lines`);
    for (const [k, s] of [[0, 1], [1, -1]]) {
      const [u0, v0, u1, v1] = f.thread[k];
      near(u0, s * minor, 2e-3, `${modeled} line ${k} across: `); near(u1, u0, 1e-9);
      assert.deepEqual([v0, v1].map((v) => Math.round(v * 1e6) / 1e6).sort(), [2, 3], `${modeled}: from z 2 to z 3`);
    }
    assert.equal(f.threadNotes.length, 1);
    assert.equal(f.threadNotes[0].kind, 'side');
    assert.equal(f.threadNotes[0].note, '1/2-13 UNC-2A');
    // the rod drawn from the plain round face: 4 straight outline edges, no helix (a second, not minutes)
    assert.ok(f.visible.length <= 6, `${modeled}: the outline only (${f.visible.length} visible)`);
    assert.ok(ms < 5000, `${modeled}: ${ms} ms`);
    const t = await handlers.projectView({ index: 1, ...TOP, simple: true });
    assert.equal(t.thread.length, 1, 'end on: one circle');
    const c = t.thread[0];
    near(Math.hypot(c[0], c[1]), minor, 1e-6, 'the circle at the minor radius: ');
    assert.equal(t.threadNotes[0].kind, 'end');
  }
  // a view not asked for simply (an older caller) draws as before: no thread lines
  const plain = handlers.projectView({ index: 1, ...FRONT });
  assert.equal(plain.thread, undefined);
});

test('a tapped hole: thread lines at the major diameter, the note with its depth; the sheet writes each note once', async () => {
  const spec = { ...SPEC('1/2-13 UNC', true) };
  const hole = { id: 'h', type: 'hole', points: [{ p: [1, 1, 1], d: [0, 0, -1] }], kind: 'simple', through: false, dia: 0.1, depth: 0.875, tipAngle: 118, tap: 'tapped', thread: spec, threadDepth: 0.75, modeled: false };
  const st = await run([box('b', 2, 2, 1), hole]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const f = await handlers.projectView({ index: 1, ...FRONT, simple: true });
  assert.equal(f.thread.length, 2);
  near(Math.abs(f.thread[0][0] - 1), spec.d / 2, 1e-6, 'at the major radius: ');
  assert.equal(f.threadNotes[0].note, '1/2-13 UNC-2B');
  near(f.threadNotes[0].depth, 0.75, 1e-6, 'its thread depth: ');
  const t = await handlers.projectView({ index: 1, ...TOP, simple: true });
  // on the sheet: the side view writes it (with ▽ and the depth), the top view's offer is not used
  const X = { P: (p) => [5 + p[0], 5 - p[1]] }, Y = { P: (p) => [12 + p[0], 5 - p[1]] };
  const spots = [...t.threadNotes.map((n) => ({ ...n, view: { id: 'top' }, X: Y })), ...f.threadNotes.map((n) => ({ ...n, view: { id: 'front' }, X }))];
  const notes = threadNotes(spots);
  assert.equal(notes.length, 1);
  assert.match(notes[0].id, /^front:/);
  assert.equal(notes[0].text, '1/2-13 UNC-2B ▽3/4');
  assert.deepEqual(notes[0].leader.map((v) => Math.round(v * 1e6) / 1e6), X.P(f.threadNotes[0].p).map((v) => Math.round(v * 1e6) / 1e6));
});
