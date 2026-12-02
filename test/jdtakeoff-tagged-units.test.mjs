// Round 8: a wall unit drawn in the duct's pen as a closed box with its tag written beside it (a mini split's indoor
// unit, no leader) is that unit - named by the nearest tag within 3 ft - and TAKEOFF knows a mini split by its letters.
// Made-up tags and places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameCabinets } from '../src/jdtakeoff/engine/notduct.js';
import { unitKind, unitSystem, UNIT_KINDS } from '../src/takeoff/job.js';

const PPF = 9; // 1/8" = 1'-0"
// a box drawn along x from u0 to u1 (points), its middle line at y = rho, d points deep
const box = (u0, u1, rho, d = 7.5) => ({ dir: [1, 0], nrm: [0, 1], u0, u1, rho, dPt: d, a: [u0, rho], b: [u1, rho] });
const tag = (t, x0, y0, w = 40, h = 5) => ({ t, x0, y0, x1: x0 + w, y1: y0 + h, cx: x0 + w / 2, cy: y0 + h / 2, size: h });

test('a box with a unit tag written under it, a foot away: that unit', () => {
  const A = box(100, 135, 50);
  const named = nameCabinets([A], [tag('SSHP-4', 102, 36)], PPF);
  assert.equal(named.get(A), 'SSHP-4');
});

test('two boxes, two tags: each box the tag nearest it, each tag one box', () => {
  const A = box(100, 135, 50), B = box(300, 335, 50);
  const named = nameCabinets([A, B], [tag('MSHP-2', 300, 60), tag('MSHP-1', 104, 36)], PPF);
  assert.equal(named.get(A), 'MSHP-1');
  assert.equal(named.get(B), 'MSHP-2');
});

test('a tag more than 3 ft off, or one already naming a unit, names no box', () => {
  const A = box(100, 135, 50);
  assert.equal(nameCabinets([A], [tag('SSHP-4', 100, 10)], PPF).size, 0); // 36 pt = 4 ft away
  assert.equal(nameCabinets([A], [tag('SSHP-4', 102, 36)], PPF, new Set(['SSHP-4'])).size, 0);
});

test('TAKEOFF reads a split system heat pump\'s letters as a mini split: ductless, no air system', () => {
  for (const t of ['SSHP-4', 'MSHP-1', 'DSHP-2A', 'IDU-3']) assert.equal(unitKind(t), 'MS', t);
  assert.equal(UNIT_KINDS.MS.word, 'Mini split / heat pump');
  assert.equal(unitSystem('SSHP-4'), null);
  // a split's condensing unit outdoors is still one (SCCU, CU)
  assert.equal(unitKind('SCCU-1'), 'ACCU');
  assert.equal(unitKind('CU-2'), 'ACCU');
  assert.equal(unitKind('FCU-3'), 'FCU');
});
