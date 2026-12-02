// TAKEOFF's truer Pressure Drop (0.104.0): the air from the altitude and the temperature, a lined duct's clear airway over
// its liner, each fitting's loss as C x velocity pressure with its C from a correlation (and a label saying where from).
// Formula points are worked by hand from the formulas as written in losses.js's header citations (Idelchik 6-1 / 6-5,
// Weisbach, Crane TP-410 form, the Idelchik tee form) - never from another program's output.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { airProperties, jobAir, airText } from '../src/takeoff/air.js';
import { mitreCoefficient, transitionCoefficient, branchCoefficient, mainCoefficient, bendRadiusFactor, bendAngleFactor, onCurve, lossFor, DUCT_C } from '../src/takeoff/losses.js';
import { pressureDrop } from '../src/takeoff/pressure.js';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { setAir, setPressure, setSpec } from '../src/takeoff/edit.js';
import { AIR } from '../src/takeoff/sizing.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));

test('the air: sea level and 68 F is sizing.js\'s standard air within half a percent; thinner air at altitude', () => {
  const a = airProperties(0, 68);
  near(a.p, 101325, 1e-6);
  near(a.rho, 101325 / (287.05 * (20 + 273.15)), 1e-9);              // ideal gas, R = 287.05
  assert.ok(Math.abs(a.rho / AIR.rho - 1) < 0.005);
  assert.ok(Math.abs(a.nu / AIR.nu - 1) < 0.01);
  const h = airProperties(5000, 68);
  const p5 = 101325 * (1 - 2.25577e-5 * 5000 * 0.3048) ** 5.2559;     // the standard atmosphere as written
  near(h.p, p5, 1e-6);
  assert.ok(h.rho < a.rho && h.nu > a.nu);
  const hot = airProperties(0, 140);
  assert.ok(hot.rho < a.rho && hot.mu > a.mu);                        // hotter: thinner and more viscous
  assert.equal(jobAir({}).standard, true);
  assert.equal(jobAir(null).rho, AIR.rho);
  assert.equal(jobAir({ air: { altitudeFt: 5000 } }).standard, false);
  assert.match(airText(jobAir({})), /Standard air/);
  assert.match(airText(h), /% of standard air/);
});

test('the correlations at points worked by hand from the formulas', () => {
  // mitred 90: A(90) = 1.2; 0.95 sin^2(45) + 2.05 sin^4(45) = 0.475 + 0.5125
  near(mitreCoefficient(90), 1.2 * (0.475 + 0.5125), 1e-12);
  // mitred 45 sits between the curve's 45 point (1.87): A = 1.87
  near(mitreCoefficient(45), 1.87 * (0.95 * Math.sin(Math.PI / 8) ** 2 + 2.05 * Math.sin(Math.PI / 8) ** 4), 1e-12);
  // smooth bend: radius factor 0.21/sqrt(r/W) from r/W = 1 up, 0.21/(r/W)^2.5 below
  near(bendRadiusFactor(1), 0.21, 1e-12);
  near(bendRadiusFactor(4), 0.105, 1e-12);
  near(bendRadiusFactor(0.5), 0.21 / 0.5 ** 2.5, 1e-12);
  near(bendAngleFactor(90), 1, 1e-12);
  near(bendAngleFactor(45), 0.6, 1e-12);
  near(onCurve([[0, 0], [10, 10]], 5), 5, 1e-12);
  // Crane form: contraction 0.8 sin(theta/2)(1 - b2) to 45 degrees; expansion 2.6 sin(theta/2)(1 - b2)^2
  near(transitionCoefficient(0.5, 30, false), 0.8 * Math.sin(Math.PI / 12) * 0.5, 1e-12);
  near(transitionCoefficient(0.5, 30, true), 2.6 * Math.sin(Math.PI / 12) * 0.25, 1e-12);
  near(transitionCoefficient(0.5, 90, true), 0.25, 1e-12);
  // Idelchik tee form: zeta_c = 1 + r^2 - 2 r cos(alpha), per the branch's velocity pressure / r^2
  near(branchCoefficient(1, 90), 2, 1e-12);
  near(branchCoefficient(0.5, 90), (1 + 0.25) / 0.25, 1e-12);
  near(mainCoefficient(0.5), 0.4 * 0.25, 1e-12);
  near(mainCoefficient(1), 0, 1e-12);
});

test('lossFor: the shop table wins, then the formula (always verify), then the rounded default', () => {
  const f = lossFor('elbow', { deg: 90, mitered: false, rOverW: 1, aspect: 1 });
  assert.equal(f.source.kind, 'formula'); assert.equal(f.source.verify, true);
  near(f.c, 0.21, 1e-4);
  const rounded = lossFor('elbow', { deg: 90, mitered: false, rOverW: 1, aspect: 1 }, { rounded: true });
  assert.equal(rounded.c, DUCT_C.elbow90); assert.equal(rounded.source.kind, 'typed');
  const shop = lossFor('elbow', { deg: 90, mitered: true, aspect: 1 }, { standards: { fittingLoss: { elbow: 0.33 } } });
  assert.equal(shop.c, 0.33); assert.equal(shop.source.kind, 'table'); assert.equal(shop.source.verify, false);
  assert.equal(lossFor('elbow', { deg: 90, round: true }).source.kind, 'typed');   // the gore count is not known
  assert.equal(lossFor('nothing', {}), null);
});

test('an old takeoff gives exactly the numbers it gave in 0.103.0 (the sample\'s Pressure Drop, pinned)', () => {
  const job = normalizeJob(SAMPLE, { standards: {} });
  assert.equal(job.pressure, undefined);
  const r = pressureDrop(job, { standards: {} });
  assert.equal(r.fittings, 'rounded');
  const body = JSON.stringify(r.systems.map((s) => [s.key, s.inWg, s.pieces.map((p) => [p.run, p.inWg, p.friction, p.fittings])]));
  assert.equal(crypto.createHash('sha256').update(body).digest('hex'), '9baa49dfff0811aebcce22c92c2de27580240266730cfabc28d77d6cc14214de');
});

test('a takeoff with Fittings: Formulas names where each fitting\'s C came from; the air changes the loss', () => {
  const base = normalizeJob(SAMPLE, { standards: {} });
  const fm = normalizeJob({ ...SAMPLE, pressure: { fittings: 'formulas' } }, { standards: {} });
  assert.equal(fm.pressure.fittings, 'formulas');
  const r0 = pressureDrop(base, { standards: {} }), r1 = pressureDrop(fm, { standards: {} });
  const fits = r1.systems.flatMap((s) => s.pieces.flatMap((p) => p.fits));
  assert.ok(fits.length > 0);
  for (const f of fits) { assert.ok(f.source.label && f.c >= 0 && typeof f.source.verify === 'boolean'); }
  assert.ok(fits.some((f) => f.source.kind === 'formula' && f.source.verify));
  assert.notEqual(r0.systems[0].inWg, r1.systems[0].inWg);
  // the same takeoff with Formulas, asked for Rounded in the call, gives the old numbers
  const back = pressureDrop(fm, { standards: {}, fittings: 'rounded' });
  assert.equal(back.systems[0].inWg, r0.systems[0].inWg);
  // thin air: the same flow has more speed per pressure, so the friction loss falls with the density
  const hi = pressureDrop({ ...base, air: { altitudeFt: 6000 } }, { standards: {} });
  assert.ok(hi.systems[0].inWg < r0.systems[0].inWg);
  assert.equal(hi.air.standard, false);
});

test('the shop\'s fitting table beats the formulas; the air and fittings round-trip through the saved design', () => {
  const fm = normalizeJob({ ...SAMPLE, pressure: { fittings: 'formulas' }, air: { altitude_ft: 1200, temp_f: 75 } }, { standards: {} });
  const out = jobToDesign(fm);
  assert.deepEqual(out.air, { altitude_ft: 1200, temp_f: 75 });
  assert.deepEqual(out.pressure, { fittings: 'formulas' });
  const old = jobToDesign(normalizeJob(SAMPLE, { standards: {} }));
  assert.equal('air' in old, false); assert.equal('pressure' in old, false);
  const r = pressureDrop(fm, { standards: { fittingLoss: { elbow: 0.5, tee_branch: 0.5, tee_run: 0.5, transition: 0.5 } } });
  const kinds = new Set(r.systems.flatMap((s) => s.pieces.flatMap((p) => p.fits.map((f) => f.source.kind))));
  assert.ok(kinds.has('table'));
});

test('setAir / setPressure / setSpec: checked, optional, clearable', () => {
  const j = {};
  assert.equal(setAir(j, { altitudeFt: 5000, tempF: 72 }).ok, true);
  assert.deepEqual(j.air, { altitudeFt: 5000, tempF: 72 });
  assert.equal(setAir(j, { altitudeFt: 99999 }).ok, false);
  assert.equal(setAir(j, { tempF: 500 }).ok, false);
  assert.equal(setAir(j, { altitudeFt: null, tempF: null }).ok, true);
  assert.equal(j.air, undefined);
  assert.equal(setPressure(j, { fittings: 'formulas' }).ok, true);
  assert.equal(j.pressure.fittings, 'formulas');
  assert.equal(setPressure(j, { fittings: 'junk' }).ok, false);
  assert.equal(setPressure(j, { fittings: null }).ok, true);
  assert.equal(j.pressure, undefined);
  assert.equal(setSpec(j, { linerFace: 'sprayed' }).ok, true);
  assert.equal(j.spec.linerFace, 'sprayed');
  assert.equal(setSpec(j, { linerFace: 'rough' }).ok, false);
  assert.equal(setSpec(j, { linerFace: null }).ok, true);
  assert.equal(j.spec, undefined);
});
