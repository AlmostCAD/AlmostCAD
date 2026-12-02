// A renovation's existing duct drawn in the new duct's pen, its size labelled (E) (round 7: a first floor's existing
// exhaust and supply came in as new runs to take off): a run whose labels all say (E) is left out, and a new duct off
// it taps existing duct. Made-up plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sizeLabel } from '../src/jdtakeoff/engine/ducts.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const ppf = 9;
function S(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}

test('a size label that says (E) is an existing duct\'s', () => {
  assert.equal(sizeLabel('14x8 EA (E)').existing, true);
  assert.equal(sizeLabel('22"x16" CD (E)').existing, true);
  assert.equal(sizeLabel('10"Ø RA (EXISTING)').existing, true);
  assert.equal(sizeLabel('14x8 EA').existing, undefined);
});

test('a run labelled (E) is left out; the new duct tapping it taps existing duct', () => {
  const R = (w, d) => ({ shape: 'rect', w, d });
  const stretches = [
    S([0, 300], [400, 300], 14, { size: R(14, 8), label: '14x8 EA (E)', existing: true, sys: 'EA' }),
    S([200, 300], [200, 120], 10, { size: R(10, 8), label: '10x8 EA', sys: 'EA' }),
  ];
  const plan = {
    page: 2, sheet: 'M-2', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000],
    flags: [], rooms: [], tags: [], vavs: [], devices: [], stretches,
    runs: [
      { stretches: [0], parts: [[0]], pts: [[0, 300], [400, 300]], sizes: [R(14, 8)], start: { kind: 'cap' }, end: { kind: 'cap' } },
      { stretches: [1], parts: [[1]], pts: [[200, 300], [200, 120]], sizes: [R(10, 8)], start: { kind: 'tap', stretch: 0 }, end: { kind: 'cap' } },
    ],
  };
  const d = designTakeoff({ airTypes: {}, takeoffSchedules: {} }, plan, { file: 'x.pdf' });
  assert.equal(d.runs.length, 1, 'the existing run left out');
  assert.deepEqual(d.runs[0].start, { k: 'open', existing: true, tap_existing: true });
  assert.ok(d.flags.some((f) => /1 duct run labelled existing \(\(E\)\) left out/.test(f) && /tap existing duct/.test(f)));
});
