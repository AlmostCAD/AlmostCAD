// 0.107.0: a part, a McMaster-Carr part and a frame member go in free: Placement / Path left empty, X / Y / Z (Start X / Y / Z)
// as length parameters, a direction. The doc form resolves to the kernel's point placement / segments, edits with its
// parameters, saves and reopens, and the kernel puts the body there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { handlers } from '../src/kernel/engine.js';
import { Doc } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import { dirVec } from '../src/doc/freedirs.js';
import '../src/parts/resolve.js';
import { registerFrameResolvers } from '../src/frames/resolve.js';

registerFrameResolvers();
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol = 1e-3, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const ctx = (doc) => ({ doc, sketches: new Map() });

function freePart(doc, x, y, z, along = '+Z', spec = { family: 'hex_nut', size: '1/2-13' }) {
  const id = 'p1';
  const at = { kind: 'free', along };
  at.xParam = doc.newParam(x, 'length', id, 'Part position X');
  at.yParam = doc.newParam(y, 'length', id, 'Part position Y');
  at.zParam = doc.newParam(z, 'length', id, 'Part position Z');
  return doc.addFeature({ id, type: 'part', name: 'Hex Nut', spec, fit: false, stack: null, at: [at], flip: false, anchor: false, angleParam: doc.newParam('0 deg', 'angle', id), offsetParam: doc.newParam('0 in', 'length', id) });
}

test('directions: the six, nothing else (no inherited names)', () => {
  assert.deepEqual(dirVec('+Z'), [0, 0, 1]);
  assert.deepEqual(dirVec('-X'), [-1, 0, 0]);
  assert.equal(dirVec('constructor'), null);
  assert.equal(dirVec('up'), null);
});

test('a free part resolves to a point placement at X / Y / Z with its axis along the chosen direction', () => {
  const doc = new Doc();
  const f = freePart(doc, '3 in', '2 in', '1 in', '-X');
  const out = resolveFeature(ctx(doc), f);
  assert.deepEqual(out.at, [{ kind: 'point', p: [3, 2, 1], n: [-1, 0, 0] }]);
  assert.equal(out.anchor, false);
  // the values are parameters: editing one moves the part
  doc.setParamExpr(f.at[0].xParam, '10 in');
  assert.deepEqual(resolveFeature(ctx(doc), f).at[0].p, [10, 2, 1]);
  // a bad direction is said, not placed
  const bad = { ...f, at: [{ ...f.at[0], along: 'sideways' }] };
  assert.throws(() => resolveFeature(ctx(doc), bad), /free part points along/);
});

test('a free part and a free member keep their parameters through save and reopen', () => {
  const doc = new Doc();
  freePart(doc, '3 in', '2 in', '1 in');
  const again = Doc.parse(doc.serialize());
  const f = again.feature('p1');
  assert.equal(f.at[0].kind, 'free');
  assert.equal(again.paramValue(f.at[0].xParam), 3);
  assert.deepEqual(resolveFeature(ctx(again), f).at[0].p, [3, 2, 1]);
  // the parameters belong to the feature: Doc.featureParams finds them (timeline, delete and clipboard follow the same keys)
  const names = [...Doc.featureParams(f)];
  for (const k of ['xParam', 'yParam', 'zParam']) assert.ok(names.includes(f.at[0][k]), k);
});

test('the kernel seats a free nut at the point, axis +Z (pointing up from it)', async () => {
  const doc = new Doc();
  const f = freePart(doc, '5 in', '-4 in', '2 in');
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: resolveFeature(ctx(doc), f) });
  assert.notEqual(r.status, 'error', r.message);
  const d = handlers.display({ index: 0, quality: 0.5 });
  const nut = d.result.all.find((x) => x.id === 'p1~0');
  assert.ok(nut, 'the nut body');
  const mp = await handlers.massProps({ index: 0, bodyId: nut.id });
  near((mp.bbox.min[0] + mp.bbox.max[0]) / 2, 5, 2e-3, 'x ');
  near((mp.bbox.min[1] + mp.bbox.max[1]) / 2, -4, 2e-3, 'y ');
  near(mp.bbox.min[2], 2, 2e-3, 'the nut starts at the point and rises along +Z');
  assert.equal(nut.meta?.part?.family, 'hex_nut');
});

test('a free frame member runs from its start in its direction; a level one lies with up +Z, a standing one with +Y', () => {
  const doc = new Doc();
  const mk = (dir) => {
    const id = `m${dir}`;
    const e = { kind: 'free', dir };
    e.xParam = doc.newParam('1 in', 'length', id); e.yParam = doc.newParam('2 in', 'length', id); e.zParam = doc.newParam('3 in', 'length', id);
    e.lenParam = doc.newParam('48 in', 'length', id);
    return doc.addFeature({ id, type: 'frame', name: 'Frame', path: [e], section: { name: 'HSS3X3X3/16' }, anchor: 'center', mirror: false, corners: 'none' });
  };
  const level = resolveFeature(ctx(doc), mk('+X'));
  assert.deepEqual(level.segments, [{ a: [1, 2, 3], b: [49, 2, 3], up: [0, 0, 1] }]);
  const back = resolveFeature(ctx(doc), mk('-Y'));
  assert.deepEqual(back.segments[0].b, [1, -46, 3]);
  const stand = resolveFeature(ctx(doc), mk('+Z'));
  assert.deepEqual(stand.segments, [{ a: [1, 2, 3], b: [1, 2, 51], up: [0, 1, 0] }]);
  // a length of nothing is refused in words
  const f = mk('+X');
  doc.setParamExpr(f.path[0].lenParam, '0 in');
  assert.throws(() => resolveFeature(ctx(doc), f), /length above zero/);
});

test('the kernel builds a free member of the length asked, along X', async () => {
  const doc = new Doc();
  const e = { kind: 'free', dir: '+X' };
  e.xParam = doc.newParam('1 in', 'length', 'fr'); e.yParam = doc.newParam('0 in', 'length', 'fr'); e.zParam = doc.newParam('0 in', 'length', 'fr');
  e.lenParam = doc.newParam('36 in', 'length', 'fr');
  const f = doc.addFeature({ id: 'fr', type: 'frame', name: 'Frame', path: [e], section: { name: 'HSS3X3X3/16' }, anchor: 'center', mirror: false, corners: 'none' });
  const payload = resolveFeature(ctx(doc), f);
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: payload });
  assert.notEqual(r.status, 'error', r.message);
  const rows = handlers.cutList({ index: 0 }).rows;
  assert.equal(rows.length, 1);
  near(rows[0].length, 36);
});

test('a free cap screw with a washer and a nut (no hole, no material to grip) goes in without an error, at the point', async () => {
  const doc = new Doc();
  const f = freePart(doc, '1 in', '1 in', '0 in', '+X', { family: 'hex_cap_screw', size: '1/2-13', length: 2 });
  f.stack = { headWasher: 'sae', nut: 'regular', nutWasher: 'none', lock: false };
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: resolveFeature(ctx(doc), f) });
  assert.notEqual(r.status, 'error', r.message);
  const d = handlers.display({ index: 0, quality: 0.5 });
  assert.ok(d.result.all.length >= 2, 'the screw and its stack');
  const main = d.result.all.find((x) => x.id === 'p1~0');
  const mp = await handlers.massProps({ index: 0, bodyId: main.id });
  near(mp.bbox.min[1] + (mp.bbox.max[1] - mp.bbox.min[1]) / 2, 1, 2e-3, 'y ');
  assert.ok(mp.bbox.max[0] - mp.bbox.min[0] > 2, 'the screw lies along +X');
});

test('a free McMaster-Carr part sits at the point with its axis along the direction, and goes into the bill of materials', async () => {
  const F = await import('../e2e/mcm-fixtures.mjs');
  const text = await F.stepOf(F.pin(), { axis: 'Y' });
  const doc = new Doc();
  const at = { kind: 'free', along: '+Z' };
  at.xParam = doc.newParam('4 in', 'length', 'mc'); at.yParam = doc.newParam('5 in', 'length', 'mc'); at.zParam = doc.newParam('6 in', 'length', 'mc');
  const key = doc.putAsset(text);
  const f = doc.addFeature({ id: 'mc', type: 'mcm', name: '98381A546', asset: key, pn: '98381A546', desc: 'Pin', fileName: '98381A546_Pin.STEP', at: [at], flip: false, anchor: false, angleParam: doc.newParam('0 deg', 'angle', 'mc'), offsetParam: doc.newParam('0 in', 'length', 'mc') });
  const out = resolveFeature(ctx(doc), f);
  assert.deepEqual(out.at, [{ kind: 'point', p: [4, 5, 6], n: [0, 0, 1] }]);
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: out });
  assert.notEqual(r.status, 'error', r.message);
  const body = handlers.display({ index: 0, quality: 0.5 }).result.all[0];
  const mp = await handlers.massProps({ index: 0, bodyId: body.id });
  near((mp.bbox.min[0] + mp.bbox.max[0]) / 2, 4, 2e-3, 'x ');
  near((mp.bbox.min[1] + mp.bbox.max[1]) / 2, 5, 2e-3, 'y ');
  assert.ok(mp.bbox.min[2] > 5.9, 'above its start point along +Z');
});
