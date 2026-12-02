// Renaming a parameter (Doc.renameParam): everything that names it by name follows - expressions, *Param fields, sketch
// dimensions, sliders, motion studies, and a duct fitting's dims ({ W: 'd1' }: 0.112 code review).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/doc/document.js';
import { ductValues } from '../src/duct/resolve.js';
import { FITTINGS } from '../src/duct/catalog.js';

test('renameParam: a duct fitting\'s dims follow the new name; other fields that only look like it do not', () => {
  const doc = new Doc();
  const w = doc.newParam('24 in', 'length', 'f1', 'Straight W');
  const h = doc.newParam('12 in', 'length', 'f1', 'Straight H');
  const l = doc.newParam(`${w} * 2`, 'length', 'f2', 'Plate length');
  doc.data.features.push(
    { id: 'f1', type: 'duct', name: w, dims: { W: w, H: h, L: 60 } },
    { id: 'f2', type: 'plate', lParam: l, sketch: { dims: [{ id: 'd1', param: w }] } },
  );
  doc.data.sliders = [{ param: w }];
  doc.renameParam(w, 'Width');
  const [f1, f2] = doc.data.features;
  assert.deepEqual(f1.dims, { W: 'Width', H: h, L: 60 });
  assert.equal(f1.name, w, 'a name that happens to read like the parameter is no reference');
  assert.equal(f2.sketch.dims[0].param, 'Width');
  assert.equal(doc.param(l).expr, 'Width * 2');
  assert.equal(doc.data.sliders[0].param, 'Width');
  assert.equal(doc.param(w), null);
  assert.equal(doc.param('Width').expr, '24 in');
  // every name in dims is a parameter the design has (the fitting still evaluates)
  for (const v of Object.values(f1.dims)) if (typeof v === 'string') assert.ok(doc.param(v), v);
});

test('renameParam: dims of a fitting made from a takeoff (sendDesign keeps them the same way)', () => {
  const doc = new Doc();
  const d = doc.newParam('10 in', 'length', 'f9', 'Round D');
  doc.data.features.push({ id: 'f9', type: 'duct', dims: { D: d } });
  doc.renameParam(d, 'Dia');
  assert.equal(doc.data.features[0].dims.D, 'Dia');
});

test('renameParam: the renamed fitting still has every value (it failed with "no value" before)', () => {
  const doc = new Doc();
  const [fit, def] = Object.entries(FITTINGS).find(([, d]) => d.fields?.length >= 2);
  const dims = Object.fromEntries(def.fields.map((fl) => [fl.k, doc.newParam(fl.def, fl.kind === 'count' ? 'count' : fl.kind, 'f1', fl.label)]));
  const f = { id: 'f1', type: 'duct', fit, dims };
  doc.data.features.push(f);
  const before = ductValues(doc, f);
  doc.renameParam(dims[def.fields[0].k], 'Renamed');
  assert.deepEqual(ductValues(doc, f), before);
});
