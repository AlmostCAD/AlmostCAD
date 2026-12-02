// Member checks (src/sim/check.js): stress against yield, shear, sag and column buckling on cases worked by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveFrame } from '../src/sim/frame.js';
import { analysisSection } from '../src/sim/sections.js';
import { memberCheck, columnStrength, frameCheck } from '../src/sim/check.js';
import { sectionProfile, barShape } from '../src/frames/sections.js';

const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);
const STEEL = { E: 29e6, G: 11.2e6, Fy: 36000 };
const bar = (w, t) => { const rec = barShape('FB', { w, t }); return { rec, sec: analysisSection(rec, sectionProfile(rec, { fillets: false })) }; };

test('a simply supported bar under a uniform load: M c / I at midspan, 1.5 V / A at the ends', () => {
  const { rec, sec } = bar(2, 4);
  const L = 100, w = -20;
  const res = solveFrame({
    nodes: [{ id: 'a', at: [0, 0, 0] }, { id: 'b', at: [L, 0, 0] }],
    members: [{ id: 'm', a: 'a', b: 'b', A: sec.A, Iy: sec.Iy, Iz: sec.Iz, J: sec.J, E: STEEL.E, G: STEEL.G }],
    supports: [{ node: 'a', fix: ['ux', 'uy', 'uz', 'rx'] }, { node: 'b', fix: ['uy', 'uz'] }],
    loads: [{ member: 'm', w: [0, 0, w] }],
  });
  assert.ok(res.ok, res.error);
  const c = memberCheck(res, 'm', sec, STEEL, { rec });
  const M = (-w * L * L) / 8, S = (2 * 4 * 4) / 6;
  near(c.sigma, M / S, 1e-9, 'bending stress');
  near(c.tau, (1.5 * (-w * L)) / 2 / sec.A, 1e-9, 'shear at the ends');
  near(c.sf, STEEL.Fy / (M / S), 1e-9, 'the least safety factor is in bending');
  near(c.at, L / 2, 1e-9);
  assert.equal(c.why, 'bending and axial stress');
  near(c.sag, (5 * -w * L ** 4) / (384 * STEEL.E * sec.Iy), 1e-6, 'sag');
  near(c.span, L / c.sag, 1e-12);
  assert.equal(c.buckle, undefined, 'nothing squeezes it');
});

test('a slender column: AISC E3 elastic buckling governs, its safety factor comes from Pn', () => {
  const { rec, sec } = bar(2, 4);
  const L = 200, P = 10000;
  const res = solveFrame({
    nodes: [{ id: 'base', at: [0, 0, 0] }, { id: 'top', at: [0, 0, L] }],
    members: [{ id: 'col', a: 'base', b: 'top', A: sec.A, Iy: sec.Iy, Iz: sec.Iz, J: sec.J, E: STEEL.E, G: STEEL.G }],
    supports: [{ node: 'base', fix: ['ux', 'uy', 'uz', 'rz'] }, { node: 'top', fix: ['ux', 'uy'] }],
    loads: [{ node: 'top', F: [0, 0, -P] }],
  });
  assert.ok(res.ok, res.error);
  const c = memberCheck(res, 'col', sec, STEEL, { rec });
  near(c.compression, P, 1e-9);
  const r = 2 / Math.sqrt(12), Fe = (Math.PI ** 2 * STEEL.E) / (L / r) ** 2;
  assert.ok(L / r > 4.71 * Math.sqrt(STEEL.E / STEEL.Fy), 'slender: the elastic branch');
  near(c.buckle.Fcr, 0.877 * Fe, 1e-9, 'Fcr = 0.877 Fe');
  near(c.buckle.sf, (0.877 * Fe * sec.A) / P, 1e-9);
  const f = frameCheck(res, new Map([['col', { sec, rec }]]), new Map([['col', STEEL]]));
  assert.equal(f.least.member, 'col');
  assert.equal(f.least.why, 'buckling under compression');
});

test('a stocky column: the inelastic branch 0.658^(Fy/Fe) Fy', () => {
  const { sec } = bar(4, 4);
  const c = columnStrength(sec, STEEL, 30);
  const r = 4 / Math.sqrt(12), Fe = (Math.PI ** 2 * STEEL.E) / (30 / r) ** 2;
  near(c.Fcr, 0.658 ** (STEEL.Fy / Fe) * STEEL.Fy, 1e-12);
  assert.ok(c.Fcr < STEEL.Fy && c.Fcr > 0.9 * STEEL.Fy);
});
