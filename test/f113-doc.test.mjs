// 0.113.0 solid feature tools as the design keeps them: each new step in its document form (parameters, references)
// resolved and built by the kernel, saved and opened again (the same body), undone (gone) and redone; a design saved by
// 0.112.0 (a chamfer, a fillet and a hole of the old kinds) resolves exactly as before; the thread notes for drawings;
// a sketch scaled with its dimensions.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { Doc, History } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/f113resolve.js';
import { threadNotes } from '../src/view/threadlook.js';
import { scaleSketch } from '../src/commands/f113.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const XY = { kind: 'origin', name: 'XY' };

/** A plate 4 x 2 x 1 (doc form) and the feature under test, built from the document. */
function design(extra) {
  const doc = new Doc();
  const P = (e) => doc.newParam(e, 'length', 'b');
  doc.addFeature({ id: 'b', type: 'primitive', shape: 'box', plane: XY, wParam: P('4 in'), lParam: P('2 in'), hParam: P('1 in'), p0: [0, 0], op: 'new', name: 'Box1' });
  for (const f of extra(doc)) doc.addFeature(f);
  return doc;
}
async function build(doc) {
  const ctx = { doc, sketches: new Map() };
  handlers.truncate({ from: 0 });
  const st = [];
  for (const [i, f] of doc.features.entries()) st.push(await handlers.evalFeature({ index: i, feature: resolveFeature(ctx, f) }));
  return st;
}
async function edgeRef(index, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: 'b' })).edges;
  return { kind: 'edge', body: 'b', sig: sigs.find(pred) };
}
async function faceRef(index, pred) {
  const sigs = (await handlers.topoSigs({ index, bodyId: 'b' })).faces;
  return { kind: 'face', body: 'b', sig: sigs.find(pred) };
}

test('every new step saved, opened again, undone and redone', async () => {
  await build(design(() => []));
  const front = await edgeRef(0, (s) => Math.abs(s.s[2] - 1) < 1e-6 && Math.abs(s.e[2] - 1) < 1e-6 && Math.abs(s.s[1]) < 1e-6 && Math.abs(s.e[1]) < 1e-6);
  const top = await faceRef(0, (s) => s.t === 'PLANE' && Math.abs(s.c[2] - 1) < 1e-6);
  const side = await faceRef(0, (s) => s.t === 'PLANE' && Math.abs(s.c[1]) < 1e-6);
  const left = await edgeRef(0, (s) => Math.abs(s.s[2] - 1) < 1e-6 && Math.abs(s.e[2] - 1) < 1e-6 && Math.abs(s.s[0]) < 1e-6 && Math.abs(s.e[0]) < 1e-6);
  const cases = {
    chamfer: (doc) => [{ id: 'x', type: 'chamfer', name: 'Chamfer1', chamferType: 'angle', edges: [front], dParam: doc.newParam('1/4 in', 'length', 'x'), angleParam: doc.newParam('37.5 deg', 'angle', 'x'), flip: false }],
    fillet: (doc) => [{ id: 'x', type: 'fillet', name: 'Fillet1', radiusType: 'asymmetric', edges: [front], rParam: doc.newParam('1/4 in', 'length', 'x'), r2Param: doc.newParam('1/2 in', 'length', 'x'), flip: true }],
    rule: (doc) => [{ id: 'x', type: 'fillet', name: 'Fillet1', filletType: 'rule', rule: 'all', faces: [top], faces2: [], bodies: [], topology: 'rounds', rParam: doc.newParam('1/8 in', 'length', 'x') }],
    hole: (doc) => [{ id: 'x', type: 'hole', name: 'Hole1', kind: 'simple', through: false, depthParam: doc.newParam('3/4 in', 'length', 'x'), flip: false, tap: 'tapped', thread: { type: 'unified', designation: '1/4-20 UNC', cls: '2B', hand: 'right' }, modeled: false, threadDepthParam: doc.newParam('1/2 in', 'length', 'x'), note: '1/4-20 UNC-2B',
      points: [{ kind: 'face', face: top, e1: front, e2: left, o1Param: doc.newParam('1 in', 'length', 'x'), o2Param: doc.newParam('1 1/2 in', 'length', 'x'), at: [1, 1, 1] }] }],
    splitbody: () => [{ id: 'x', type: 'splitbody', name: 'SplitBody1', bodies: ['b'], tool: { kind: 'plane', plane: { kind: 'frame', frame: { o: [1, 0, 0], n: [1, 0, 0], x: [0, 1, 0], y: [0, 0, 1] } } }, extend: true }],
    splitface: () => [{ id: 'x', type: 'splitface', name: 'SplitFace1', faces: [top], tool: { kind: 'plane', plane: { kind: 'frame', frame: { o: [1, 0, 0], n: [1, 0, 0], x: [0, 1, 0], y: [0, 0, 1] } } }, extend: true }],
    scale: (doc) => [{ id: 'x', type: 'scale', name: 'Scale1', bodies: ['b'], comps: [], point: { kind: 'origin' }, uniform: false, sxParam: doc.newParam('1', 'scalar', 'x'), syParam: doc.newParam('1.5', 'scalar', 'x'), szParam: doc.newParam('2', 'scalar', 'x') }],
    draft: (doc) => [{ id: 'x', type: 'draft', name: 'Draft1', faces: [side], plane: XY, side: 'one', flip: false, angleParam: doc.newParam('5 deg', 'angle', 'x') }],
    offsetface: (doc) => [{ id: 'x', type: 'offsetface', name: 'OffsetFace1', faces: [top], dParam: doc.newParam('1/4 in', 'length', 'x') }],
    replaceface: () => [{ id: 'x', type: 'replaceface', name: 'ReplaceFace1', faces: [top], target: { kind: 'frame', frame: { o: [0, 0, 1.5], n: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] } }, tangentChain: true }],
  };
  for (const [name, make] of Object.entries(cases)) {
    const doc = design(make);
    const st = await build(doc);
    assert.notEqual(st[1].status, 'error', `${name}: ${st[1].message}`);
    const v = (await handlers.massProps({ index: 1, bodyId: 'b' })).volume;
    assert.ok(Math.abs(v - 8) > 1e-6 || name === 'splitface', `${name} changes the body (${v})`);
    // saved and opened again: the same body
    const again = Doc.parse(doc.serialize());
    const st2 = await build(again);
    assert.equal(st2[1].status, st[1].status, `${name} reopened`);
    near((await handlers.massProps({ index: 1, bodyId: 'b' })).volume, v, 1e-9, `${name} reopened: `);
    // undone (the step gone, the plate as it was) and redone
    const h = new History(again);
    h.push('Add');
    again.data.features.splice(1, 1);
    again.data.marker = again.data.features.length;
    h.undo();
    assert.equal(again.features.length, 2);
    h.redo();
    assert.equal(again.features.length, 1, `${name}: redo takes it off again`);
    h.undo();
    await build(again);
    near((await handlers.massProps({ index: 1, bodyId: 'b' })).volume, v, 1e-9, `${name} after undo / redo / undo: `);
  }
});

test('a design saved by 0.112.0: chamfers, fillets and holes of the old kinds resolve exactly as before', () => {
  const doc = new Doc();
  const d = doc.newParam('1/8 in', 'length', 'c');
  const e = { kind: 'edge', body: 'b', sig: { t: 'LINE', s: [0, 0, 1], e: [4, 0, 1], m: [2, 0, 1], l: 4 } };
  const ctx = { doc, sketches: new Map() };
  const R = (f) => { const { comp, suppressed, ...rest } = resolveFeature(ctx, f); return rest; };
  assert.deepEqual(R({ id: 'c', type: 'chamfer', edges: [e], dParam: d }), { id: 'c', type: 'chamfer', edges: [e], d: 0.125 });
  assert.deepEqual(R({ id: 'f', type: 'fillet', edges: [e], rParam: d }), { id: 'f', type: 'fillet', edges: [e], r: 0.125 });
  const h = resolveFeature(ctx, { id: 'h', type: 'hole', points: [], kind: 'simple', through: true, diaParam: d, flip: false });
  assert.equal(h.dia, 0.125); assert.equal(h.tap, undefined); assert.equal(h.thread, undefined);
});

test('thread notes for drawings, and a sketch scaled with its length dimensions', () => {
  const doc = new Doc();
  doc.addFeature({ id: 't', type: 'thread', name: 'Thread1', faces: [], note: '1/2-13 UNC-2A', thread: {} });
  doc.addFeature({ id: 'h', type: 'hole', name: 'Hole1', tap: 'tapped', note: '1/4-20 UNC-2B', points: [] });
  doc.addFeature({ id: 'h2', type: 'hole', name: 'Hole2', points: [] });
  assert.deepEqual(threadNotes(doc).map((n) => n.note), ['1/2-13 UNC-2A', '1/4-20 UNC-2B']);
  const p = doc.newParam('2 in', 'length', 's');
  const a = doc.newParam('30 deg', 'angle', 's');
  const sk = { ents: { _o: { t: 'point', x: 0, y: 0, origin: true }, p1: { t: 'point', x: 1, y: 1 }, p2: { t: 'point', x: 3, y: 1 }, c1: { t: 'circle', c: 'p1', r: 0.5 } }, cons: [], dims: [{ id: 'd1', t: 'distance', a: 'p1', b: 'p2', param: p }, { id: 'd2', t: 'angle', a: 'x', b: 'y', param: a }], proj: [], seq: 3 };
  const f = { id: 's', type: 'sketch', sk };
  scaleSketch(doc, f, { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, [1, 1, 0], 2);
  assert.deepEqual([sk.ents.p2.x, sk.ents.p2.y], [5, 1]);
  assert.deepEqual([sk.ents.p1.x, sk.ents.p1.y], [1, 1]);
  assert.equal(sk.ents.c1.r, 1);
  near(doc.paramValue(p), 4, 1e-12);
  near(doc.paramValue(a), 30, 1e-12, 'angles stay: ');
});
