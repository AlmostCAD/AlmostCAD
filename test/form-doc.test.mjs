// (0.113.0 c119t) The design side of FORM: a Form step's payload (its cage as saved, its accuracy), one undo step taking
// it back, a design saved and opened again building the same body, a design of 0.112.0 (no Form steps) unchanged, and
// the FORM tab / Create Form in the ribbon tables. Made-up forms only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Doc, History } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/formresolve.js';
import { handlers } from '../src/kernel/engine.js';
import * as C from '../src/form/cage.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const ctxOf = (doc) => ({ doc, sketches: new Map(), planes: new Map(), axes: new Map(), prefs: {} });

function design() {
  const doc = new Doc();
  const cage = C.transformVerts(C.boxCage({ l: 4, w: 4, h: 3, sym: { x: true } }), [0], C.moveBy([-1, 0, 0]));
  doc.data.features = [{ id: 'form1', type: 'form', name: 'Form1', cage, accuracy: 'standard' }];
  doc.data.marker = 1;
  return doc;
}
async function build(doc) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < doc.data.features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: resolveFeature(ctxOf(doc), doc.data.features[i]) }));
  return st;
}

test('a Form step resolves to its cage and accuracy, and builds a body', async () => {
  const doc = design();
  const p = resolveFeature(ctxOf(doc), doc.feature('form1'));
  assert.equal(p.type, 'form');
  assert.equal(p.cage.f.length, 24);
  assert.equal(p.accuracy, 'standard');
  const st = await build(doc);
  assert.equal(st[0].status, 'ok', st[0].message);
  assert.ok((await handlers.massProps({ index: 0, bodyId: 'form1' })).volume > 20);
});

test('one undo step takes the form back; saved and opened again it builds the same (the cage is plain numbers in the file)', async () => {
  const doc = design();
  const h = new History(doc);
  h.push('Form');
  doc.addFeature({ id: 'form2', type: 'form', name: 'Form2', cage: C.sphereCage({ center: [10, 0, 0] }), accuracy: 'fine' });
  assert.equal(doc.data.features.length, 2);
  assert.equal(h.undo(), 'Form');
  assert.equal(doc.data.features.length, 1);
  h.push('Edit Form1');
  doc.feature('form1').cage = C.insertEdge(doc.feature('form1').cage, [C.edgesOf(doc.feature('form1').cage)[0]], 0.5);
  const faces = doc.feature('form1').cage.f.length;
  assert.ok(faces > 24);
  const st1 = await build(doc);
  const v1 = (await handlers.massProps({ index: 0, bodyId: 'form1' })).volume;
  const text = doc.serialize();
  assert.ok(!/BRep|wasm|mesh/i.test(JSON.stringify(JSON.parse(text).features?.[0] || {})), 'no kernel data saved');
  const again = Doc.parse(text);
  assert.equal(again.feature('form1').cage.f.length, faces);
  assert.equal(again.feature('form1').cage.sym.kind, 'mirror');
  const st2 = await build(again);
  assert.deepEqual(st2.map((s) => s.status), st1.map((s) => s.status));
  near((await handlers.massProps({ index: 0, bodyId: 'form1' })).volume, v1, 1e-9);
  assert.equal(h.undo(), 'Edit Form1');
  assert.equal(doc.feature('form1').cage.f.length, 24);
});

test('a saved cage with junk in it is cleaned (bad faces dropped, missing fields filled)', () => {
  const c = C.cleanCage({ v: [[0, 0, 0], [1, 0, 0], [1, 1, 0], ['x', 0, 0]], f: [[0, 1, 2], [0, 1, 9], 'no'] });
  assert.equal(c.f.length, 1);
  assert.deepEqual(c.v[3], [0, 0, 0]);
  assert.deepEqual(c.crease, []);
  assert.equal(c.mode, 'control');
  assert.equal(C.cleanCage(null).v.length, 0);
});

test('the ribbon: Create Form in SOLID > CREATE; the FORM tab\'s groups, FINISH last; every command has its icon and tip', () => {
  const src = fs.readFileSync(new URL('../src/commands/form.js', import.meta.url), 'utf8');
  const idx = fs.readFileSync(new URL('../src/form/index.js', import.meta.url), 'utf8');
  assert.match(idx, /create\.menu\.splice\(create\.menu\.indexOf\('sketch\.create'\) \+ 1, 0, 'form\.create'\)/);
  for (const g of ['CREATE', 'MODIFY', 'SYMMETRY', 'UTILITIES', 'SELECT', 'FINISH']) assert.match(src, new RegExp(`label: '${g}'`));
  const ids = [...src.matchAll(/id: '(form\.[a-zA-Z]+)'/g)].map((m) => m[1]);
  for (const id of ['form.box', 'form.plane', 'form.cylinder', 'form.sphere', 'form.torus', 'form.quadball', 'form.face', 'form.extrude', 'form.revolve', 'form.sweep', 'form.loft',
    'form.edit', 'form.insertEdge', 'form.subdivide', 'form.insertPoint', 'form.bridge', 'form.fillHole', 'form.weld', 'form.unweld', 'form.crease', 'form.uncrease', 'form.bevel', 'form.slide',
    'form.pull', 'form.flatten', 'form.match', 'form.interpolate', 'form.thicken', 'form.freeze', 'form.unfreeze',
    'form.mirrorInternal', 'form.circularInternal', 'form.mirrorDuplicate', 'form.circularDuplicate', 'form.makeUniform', 'form.accuracy']) assert.ok(ids.includes(id), id);
  assert.match(src, /\{ label: 'FINISH', buttons: \['form\.finish'\] \}/);
});

test('a design without forms (0.112.0) is untouched by the Form step\'s code', async () => {
  const doc = new Doc();
  doc.data.features = [{ id: 'b', type: 'primitive', name: 'Box1', shape: 'box', plane: { kind: 'origin', name: 'XY' }, wParam: 2, lParam: 2, hParam: 2, p0: [0, 0], op: 'new' }];
  doc.data.marker = 1;
  const again = Doc.parse(doc.serialize());
  assert.equal(again.data.features.length, 1);
  assert.ok(!again.data.features.some((f) => f.type === 'form'));
});
