// The shop's old fitting numbers (Shop fitting #): every mapped number builds a real catalog fitting, the familiar ones land
// where the shop expects, and the command search turns a typed number into the right command.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FITTINGS } from '../src/duct/catalog.js';
import { FAB_NUMBERS, fabLookup, fabNumbersFor, fabSearch, fabText } from '../src/duct/fabNumbers.js';

test('every mapped number points at a catalog fitting, numbers are unique', () => {
  const seen = new Set();
  for (const r of FAB_NUMBERS) {
    assert.ok(!seen.has(r.num), `duplicate ${r.num}`);
    seen.add(r.num);
    if (r.fit) assert.ok(FITTINGS[r.fit], `${r.num} -> ${r.fit}`);
  }
  assert.ok(FAB_NUMBERS.filter((r) => r.fit).length >= 60);
});

test('the familiar numbers', () => {
  const want = { 151: 'sqThroatElbow', 153: 'sqElbow', 154: 'radiusElbow', 101: 'straight', 120: 'transition', 133: 'sqToRound', 170: 'tee',
    197: 'cross', 129: 'endCap', 300: 'roundStraight', 303: 'goreElbow', 314: 'reducer', 342: 'roundTee', 334: 'lateral', 351: 'roundCap', 907: 'tap' };
  for (const [n, fit] of Object.entries(want)) assert.equal(fabLookup(Number(n))?.fit, fit, n);
  assert.equal(fabLookup(155)?.fit, null);            // radius throat / square heel: no pattern yet
  assert.equal(fabLookup(' 151 ')?.num, 151);
  assert.equal(fabLookup('15a'), null);
  assert.equal(fabLookup(99999), null);
});

test('45° gored elbow numbers preset the sweep', () => {
  assert.equal(fabLookup(309).set?.angle, '45 deg');
  assert.equal(fabLookup(303).set?.angle, '90 deg');
});

test('numbers per fitting, lowest first', () => {
  const nums = fabNumbersFor('radiusElbow').map((r) => r.num);
  assert.deepEqual(nums, [154, 163]);
  assert.equal(fabNumbersFor('boot').length, 0);
});

test('command search rows', () => {
  const [r] = fabSearch('151');
  assert.equal(r.cmd, 'duct.sqThroatElbow');
  assert.deepEqual(r.args, { fabNum: 151 });
  assert.match(r.label, /151/);
  const [g] = fabSearch('155');
  assert.equal(g.cmd, null);
  assert.deepEqual(fabSearch('elbow'), []);
  assert.equal(fabText(fabLookup(151)), '151 · Square Throat / Radius Heel Elbow');
});
