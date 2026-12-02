// Export IFC's base quantities (0.100.0, src/takeoff/ifc.js): buildingSMART's Qto_DuctSegmentBaseQuantities on each
// IfcDuctSegment and Qto_DuctFittingBaseQuantities on each IfcDuctFitting, an IfcElementQuantity related by
// IfcRelDefinesByProperties - read back with AlmostTakeoff's own IFC reader (src/jdtakeoff/engine/ifc.js) on the
// made-up takeoff of test/fixtures (feet in, inches out): each quantity on the right element with the right value.
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel, v3 } from '../src/takeoff/geometry.js';
import { cutLengths, jointLength, modelPieceIds } from '../src/takeoff/cuts.js';
import { ifcOfTakeoff, IFC_SCHEMA } from '../src/takeoff/ifc.js';
import { sheetLbSf } from '../src/takeoff/hangers.js';
import { FIXTURE } from './helpers/hanger-tables.mjs';
import { gaugeT } from '../src/duct/catalog.js';
import { parseStep, readIfc } from '../src/jdtakeoff/engine/ifc.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const WHEN = new Date('2026-11-08T12:00:00Z');
const IN2 = 0.0254 * 0.0254, LB = 0.45359237;
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}${a} vs ${b}`);
// the supply main at 24 gauge; the return main has no gauge set
const setup = () => {
  const o = JSON.parse(JSON.stringify(SAMPLE));
  const job = normalizeJob(o, { standards: STD });
  job.runs.find((r) => r.id === 'SA-M').fab = { gauge: '24' };
  return { job, model: buildModel(job, { standards: STD }) };
};
const exportOf = (job, model, opts = {}) => ifcOfTakeoff(job, model, { standards: STD, when: WHEN, ...opts });
const perim = (s) => (s.shape === 'round' ? Math.PI * s.w : 2 * (s.w + s.d));
const area = (s) => (s.shape === 'round' ? (Math.PI * s.w * s.w) / 4 : s.w * s.d);

/** { element id: { set name, quantities { name: { type, value } } } } read back from the STEP text. */
function quantitiesOf(text) {
  const E = parseStep(text);
  const out = new Map();
  for (const rel of E.values()) {
    if (rel.type !== 'IFCRELDEFINESBYPROPERTIES') continue;
    const def = E.get(rel.args[5].ref);
    if (def.type !== 'IFCELEMENTQUANTITY') continue;
    const q = {};
    for (const r of def.args[5]) { const x = E.get(r.ref); q[x.args[0]] = { type: x.type, value: x.args[3], unit: x.args[2], desc: x.args[1] }; }
    for (const r of rel.args[4]) out.set(r.ref, { set: def.args[2], q, rel, def });
  }
  return { E, out };
}

test('each cut of straight duct: Qto_DuctSegmentBaseQuantities with its length, areas and weight from the gauge', () => {
  const { job, model } = setup();
  const r = exportOf(job, model, { units: 'mm' });
  const { E, out } = quantitiesOf(r.text);
  const ids = modelPieceIds(model);
  const joint = jointLength(job, STD);
  const t = gaugeT('galvanized', '24');
  near(t, 0.0276, 0.02, 'a 24 gauge sheet ');
  near(sheetLbSf('galvanized', '24'), FIXTURE.gaugeWeights[24], 1e-9, 'the shop\'s gauge weight table ');
  assert.equal(sheetLbSf('galvanized', null), null, 'no gauge, no weight');
  const segs = [...E.values()].filter((e) => e.type === 'IFCDUCTSEGMENT' && e.args[8].enum === 'RIGIDSEGMENT');
  let n = 0;
  model.pieces.forEach((p, i) => {
    if (p.kind !== 'straight') return;
    const cuts = cutLengths(v3.dist(p.a, p.b) - (p.stub || 0), joint);
    cuts.forEach((Lk, kk) => {
      const seg = [...E.values()].find((e) => e.type === 'IFCDUCTSEGMENT' && e.args[0] === ifcGuidOf(`piece|${ids[i]}@${kk}`));
      assert.ok(seg, `a segment for cut ${kk} of ${p.run}`);
      const x = out.get(seg.id);
      assert.ok(x, `${p.run} cut ${kk} has its quantities`);
      assert.equal(x.set, 'Qto_DuctSegmentBaseQuantities');
      assert.equal(x.q.Length.type, 'IFCQUANTITYLENGTH');
      near(x.q.Length.value, Lk * 25.4, 1e-9, 'Length in mm ');
      assert.equal(x.q.GrossCrossSectionArea.type, 'IFCQUANTITYAREA');
      near(x.q.GrossCrossSectionArea.value, area(p.size) * IN2, 1e-9, 'gross area ');
      near(x.q.OuterSurfaceArea.value, perim(p.size) * Lk * IN2, 1e-9, 'outer surface ');
      if (p.run === 'SA-M') {
        const inner = p.size.shape === 'round' ? { shape: 'round', w: p.size.w - 2 * t } : { shape: 'rect', w: p.size.w - 2 * t, d: p.size.d - 2 * t };
        near(x.q.NetCrossSectionArea.value, (area(p.size) - area(inner)) * IN2, 1e-9, 'net area (the metal) ');
        assert.equal(x.q.GrossWeight.type, 'IFCQUANTITYWEIGHT');
        near(x.q.GrossWeight.value, ((perim(p.size) * Lk) / 144) * FIXTURE.gaugeWeights[24] * LB, 1e-9, 'weight in kg ');
      } else {
        assert.ok(!('GrossWeight' in x.q) && !('NetCrossSectionArea' in x.q), `${p.run}: no gauge set, so no weight or metal area`);
      }
      n++;
    });
  });
  assert.ok(n >= 10, `${n} cuts checked`);
  assert.ok(segs.length >= n);
  for (const e of E.values()) {
    if (e.type === 'IFCELEMENTQUANTITY') assert.equal(e.args.length, IFC_SCHEMA.IFCELEMENTQUANTITY);
    if (/^IFCQUANTITY/.test(e.type)) assert.equal(e.args.length, IFC_SCHEMA[e.type], `${e.type} attributes`);
  }
});

test('the units: the file\'s length unit for lengths, square meters, kilograms - millimeters or feet', () => {
  const { job, model } = setup();
  for (const units of ['mm', 'ft']) {
    const { E, out } = quantitiesOf(exportOf(job, model, { units }).text);
    const set = [...E.values()].find((e) => e.type === 'IFCUNITASSIGNMENT');
    const kinds = set.args[0].map((r) => [E.get(r.ref).args[1].enum, E.get(r.ref).args[2]?.enum, E.get(r.ref).args[3]?.enum]);
    assert.ok(kinds.some(([u, pre, nm]) => u === 'MASSUNIT' && pre === 'KILO' && nm === 'GRAM'), 'kilograms declared');
    assert.ok(kinds.some(([u, , nm]) => u === 'AREAUNIT' && nm === 'SQUARE_METRE'));
    const seg = [...E.values()].find((e) => e.type === 'IFCDUCTSEGMENT' && e.args[2].startsWith('SA-M Straight duct'));
    const q = out.get(seg.id).q;
    const m = readIfc(exportOf(job, model, { units }).text).elements.find((e) => e.name === seg.args[2]);
    // (Length in the file's unit: feet or millimeters; the areas never change with it)
    const lenIn = units === 'ft' ? q.Length.value * 12 : q.Length.value / 25.4;
    near(m.props.Length * (units === 'ft' ? 12 : 1 / 25.4), lenIn, 1e-9, 'the same length as the property ');
    near(q.OuterSurfaceArea.value / IN2, perim(m.size) * lenIn, 1e-6, `${units}: outer area in m2 `);
    assert.equal(q.Length.unit, null, 'the project\'s own unit');
  }
});

test('fittings: Qto_DuctFittingBaseQuantities on the elbows, the transition, tees, caps and collars; a number only where the takeoff has one', () => {
  const { job, model } = setup();
  const { E, out } = quantitiesOf(exportOf(job, model).text);
  const t = gaugeT('galvanized', '24');
  const fits = [...E.values()].filter((e) => e.type === 'IFCDUCTFITTING');
  assert.ok(fits.length >= 10);
  for (const f of fits) {
    const x = out.get(f.id);
    assert.ok(x, `${f.args[2]} has its quantities`);
    assert.equal(x.set, 'Qto_DuctFittingBaseQuantities');
    assert.ok(!('NetWeight' in x.q), 'the standard has no net weight');
  }
  // a radius elbow: its arc on the centerline, the metal around it
  const el = model.pieces.find((p) => p.kind === 'elbow' && !p.mitered && p.run === 'SA-M' && p.R > 0);
  const ef = fits.find((f) => f.args[2].startsWith('SA-M Radius elbow') && f.args[4] === null);
  assert.ok(el && ef);
  const x = out.get(ef.id);
  near(x.q.Length.value, el.R * el.angle * 25.4, 1e-9, 'the arc ');
  near(x.q.GrossCrossSectionArea.value, area(el.size) * IN2, 1e-9);
  near(x.q.OuterSurfaceArea.value, perim(el.size) * el.R * el.angle * IN2, 1e-9, 'the surface (perimeter times the centerline arc) ');
  near(x.q.GrossWeight.value, ((perim(el.size) * el.R * el.angle) / 144) * FIXTURE.gaugeWeights[24] * LB, 1e-9, 'its weight ');
  // the tees, caps and collars: their size is the takeoff's, a length and a surface it does not have
  const cap = fits.find((f) => /End cap/.test(f.args[2]) && f.args[2].startsWith('SA-M'));
  const xc = out.get(cap.id);
  assert.ok(xc.q.GrossCrossSectionArea && xc.q.NetCrossSectionArea);
  assert.ok(!('Length' in xc.q) && !('OuterSurfaceArea' in xc.q) && !('GrossWeight' in xc.q), 'an end cap: size only');
  // the transition: its length through the rings, its surface the sides of the loft
  const tr = model.pieces.find((p) => p.kind === 'transition');
  const tf = fits.find((f) => /Transition|Offset/.test(f.args[2]));
  const xt = out.get(tf.id);
  assert.ok(xt.q.Length.value > 0 && xt.q.OuterSurfaceArea.value > 0);
  near(xt.q.GrossCrossSectionArea.value, area(tr.sizeA) * IN2, 1e-9, 'its inlet ');
  assert.ok(t > 0);
});

test('a line with no gauge gives no weight or metal area, a piece with no size gives no areas; nothing is invented', () => {
  const { job, model } = setup();
  for (const r of job.runs) delete r.fab;
  const { E, out } = quantitiesOf(exportOf(job, model).text);
  for (const [, x] of out) assert.ok(!('GrossWeight' in x.q) && !('NetCrossSectionArea' in x.q), 'no gauge anywhere: no weight, no metal area');
  const seg = [...E.values()].find((e) => e.type === 'IFCDUCTSEGMENT' && /Straight duct/.test(e.args[2]));
  assert.ok(out.get(seg.id).q.OuterSurfaceArea, 'the surface is still the size times the length');
  // flex: its length and its round section, no metal
  const flex = [...E.values()].find((e) => e.type === 'IFCDUCTSEGMENT' && e.args[8].enum === 'FLEXIBLESEGMENT');
  assert.ok(flex, 'the sample has flex');
  const xf = out.get(flex.id);
  assert.equal(xf.set, 'Qto_DuctSegmentBaseQuantities');
  assert.deepEqual(Object.keys(xf.q), ['Length', 'GrossCrossSectionArea']);
  // never on a damper, a box, an air device, a unit or a hanger
  for (const e of E.values()) if (/^IFC(DAMPER|AIRTERMINAL|AIRTERMINALBOX|UNITARYEQUIPMENT|FAN|DISCRETEACCESSORY)$/.test(e.type)) assert.ok(!out.has(e.id), `${e.type} has none`);
});

test('switched off: no quantities and no mass unit; on by default', () => {
  const { job, model } = setup();
  const off = exportOf(job, model, { quantities: false });
  assert.ok(!/IFCELEMENTQUANTITY|IFCQUANTITY|MASSUNIT/.test(off.text));
  const on = exportOf(job, model);
  assert.ok(/Qto_DuctSegmentBaseQuantities/.test(on.text) && /Qto_DuctFittingBaseQuantities/.test(on.text));
  assert.equal(off.elements, on.elements, 'the same elements');
  // (the ids of the elements do not change with it)
  const g = (t) => [...t.matchAll(/IFCDUCTSEGMENT\('([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(g(off.text), g(on.text));
});

test('read back by AlmostTakeoff\'s reader: the quantities are on the element with their names', () => {
  const { job, model } = setup();
  const m = readIfc(exportOf(job, model).text);
  const seg = m.elements.find((e) => e.kind === 'segment' && /^SA-M Straight duct/.test(e.name));
  for (const k of ['Length', 'GrossCrossSectionArea', 'NetCrossSectionArea', 'OuterSurfaceArea', 'GrossWeight']) assert.ok(Number.isFinite(seg.props[k]), `${k} read back`);
  const ra = m.elements.find((e) => e.kind === 'segment' && /^RA-M Straight duct/.test(e.name));
  assert.ok(Number.isFinite(ra.props.OuterSurfaceArea) && !('GrossWeight' in ra.props));
});

// (the GlobalId of an element from its key: ifc.js's own hash)
import { ifcGuid } from '../src/takeoff/ifc.js';
function ifcGuidOf(key) { return ifcGuid(key); }
