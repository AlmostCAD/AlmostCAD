import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LENGTH_UNITS, ANGLE_UNITS, toFraction, formatLength, formatAngle, parseLength, parseAngle, snapTo,
} from '../src/core/units.js';
import { ExprError } from '../src/core/expr.js';

const near = (actual, expected, eps = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} is not close to ${expected}`);

test('unit tables', () => {
  assert.equal(LENGTH_UNITS.in, 1);
  assert.equal(LENGTH_UNITS['"'], 1);
  assert.equal(LENGTH_UNITS.ft, 12);
  assert.equal(LENGTH_UNITS["'"], 12);
  assert.equal(LENGTH_UNITS.yd, 36);
  near(LENGTH_UNITS.mm, 1 / 25.4);
  near(LENGTH_UNITS.cm, 1 / 2.54);
  near(LENGTH_UNITS.m, 100 / 2.54);
  assert.equal(ANGLE_UNITS.deg, 1);
  assert.equal(ANGLE_UNITS['°'], 1);
  near(ANGLE_UNITS.rad, 180 / Math.PI);
});

test('toFraction reduces and carries', () => {
  assert.deepEqual(toFraction(9.84375), { sign: 1, whole: 9, num: 27, den: 32 });
  assert.deepEqual(toFraction(-0.5), { sign: -1, whole: 0, num: 1, den: 2 });
  assert.deepEqual(toFraction(12), { sign: 1, whole: 12, num: 0, den: 1 });
  assert.deepEqual(toFraction(0), { sign: 1, whole: 0, num: 0, den: 1 });
  assert.deepEqual(toFraction(1 / 64), { sign: 1, whole: 0, num: 1, den: 64 });
  assert.deepEqual(toFraction(0.99999), { sign: 1, whole: 1, num: 0, den: 1 });
  assert.deepEqual(toFraction(-3.99999), { sign: -1, whole: 4, num: 0, den: 1 });
  assert.deepEqual(toFraction(1 / 128), { sign: 1, whole: 0, num: 1, den: 64 }); // ties round away from zero
  assert.deepEqual(toFraction(-0.001), { sign: 1, whole: 0, num: 0, den: 1 }); // rounds to zero: no negative zero
  assert.deepEqual(toFraction(0.3, 16), { sign: 1, whole: 0, num: 5, den: 16 });
  assert.deepEqual(toFraction(2.5, 2), { sign: 1, whole: 2, num: 1, den: 2 });
  assert.deepEqual(toFraction(1.999, 8), { sign: 1, whole: 2, num: 0, den: 1 });
  assert.deepEqual(toFraction(0.75, 12), { sign: 1, whole: 0, num: 3, den: 4 });
  assert.throws(() => toFraction(NaN), RangeError);
  assert.throws(() => toFraction(Infinity), RangeError);
  assert.throws(() => toFraction(1, 0), RangeError);
  assert.throws(() => toFraction(1, 2.5), RangeError);
});

test('formatLength fractional (default)', () => {
  const rows = [
    [9.84375, '9 27/32"'], [-0.5, '-1/2"'], [0, '0"'], [12, '12"'], [1 / 64, '1/64"'],
    [0.99999, '1"'], [-0.99999, '-1"'], [0.001, '0"'], [-0.001, '0"'], [100.5, '100 1/2"'],
    [1 / 3, '21/64"'], [11.99999, '12"'], [-1.5, '-1 1/2"'], [3, '3"'], [0.25, '1/4"'], [24.015625, '24 1/64"'],
  ];
  for (const [v, want] of rows) assert.equal(formatLength(v), want, String(v));
  assert.equal(formatLength(9.84375, { unit: false }), '9 27/32');
  assert.equal(formatLength(-0.5, { unit: false }), '-1/2');
  assert.equal(formatLength(9.84375, { format: 'fractional', denom: 32 }), '9 27/32"');
  assert.equal(formatLength(9.84375, { denom: 16 }), '9 7/8"');
  assert.equal(formatLength(0.3, { denom: 8 }), '1/4"');
  assert.equal(formatLength(NaN), 'NaN');
  assert.equal(formatLength(Infinity), 'Infinity');
  assert.throws(() => formatLength(1, { format: 'bogus' }), RangeError);
});

test('formatLength decimal', () => {
  assert.equal(formatLength(9.84375, { format: 'decimal' }), '9.844 in');
  assert.equal(formatLength(9.84375, { format: 'decimal', unit: false }), '9.844');
  assert.equal(formatLength(9.84375, { format: 'decimal', decimals: 1 }), '9.8 in');
  assert.equal(formatLength(9.84375, { format: 'decimal', decimals: 0 }), '10 in');
  assert.equal(formatLength(0, { format: 'decimal' }), '0.000 in');
  assert.equal(formatLength(-0.0001, { format: 'decimal' }), '0.000 in');
  assert.equal(formatLength(-1.5, { format: 'decimal' }), '-1.500 in');
  assert.equal(formatLength(12, { format: 'decimal', decimals: 2, unit: false }), '12.00');
});

test('formatLength architectural', () => {
  const rows = [
    [30.5, `2'-6 1/2"`], [0.75, `0'-3/4"`], [120, `10'-0"`], [-30, `-2'-6"`], [0, `0'-0"`],
    [12, `1'-0"`], [11.99999, `1'-0"`], [23.99999, `2'-0"`], [5, `0'-5"`], [17.25, `1'-5 1/4"`],
    [-0.001, `0'-0"`], [-0.5, `-0'-1/2"`], [1211.984375, `100'-11 63/64"`],
  ];
  for (const [v, want] of rows) assert.equal(formatLength(v, { format: 'architectural' }), want, String(v));
  assert.equal(formatLength(30.5, { format: 'architectural', denom: 2 }), `2'-6 1/2"`);
  assert.equal(formatLength(30.26, { format: 'architectural', denom: 4 }), `2'-6 1/4"`);
});

test('formatLength metric', () => {
  assert.equal(formatLength(250 / 25.4, { format: 'mm' }), '250.00 mm');
  assert.equal(formatLength(250 / 25.4, { format: 'mm', unit: false }), '250.00');
  assert.equal(formatLength(250 / 25.4, { format: 'mm', decimals: 0 }), '250 mm');
  assert.equal(formatLength(1, { format: 'mm' }), '25.40 mm');
  assert.equal(formatLength(1, { format: 'mm', decimals: 3 }), '25.400 mm');
  assert.equal(formatLength(-1, { format: 'mm' }), '-25.40 mm');
  assert.equal(formatLength(0, { format: 'mm' }), '0.00 mm');
  assert.equal(formatLength(1, { format: 'cm' }), '2.54 cm');
  assert.equal(formatLength(10 / 2.54, { format: 'cm' }), '10.00 cm');
  assert.equal(formatLength(10 / 2.54, { format: 'cm', unit: false, decimals: 1 }), '10.0');
});

test('formatAngle', () => {
  assert.equal(formatAngle(45), '45.0°');
  assert.equal(formatAngle(45.25, 2), '45.25°');
  assert.equal(formatAngle(45, 0), '45°');
  assert.equal(formatAngle(-0.04), '0.0°');
  assert.equal(formatAngle(-90), '-90.0°');
  assert.equal(formatAngle(0), '0.0°');
  assert.equal(formatAngle(359.96), '360.0°');
});

test('parseLength and parseAngle', () => {
  assert.equal(parseLength('9 27/32"'), 9.84375);
  assert.equal(parseLength(`2'-6 1/2"`), 30.5);
  assert.equal(parseLength('24'), 24);
  assert.equal(parseLength('2 ft'), 24);
  near(parseLength('600 mm'), 600 / 25.4);
  assert.equal(parseLength('W + 2', (n) => (n === 'W' ? { value: 10, dim: 1 } : undefined)), 12);
  assert.equal(parseAngle('45'), 45);
  assert.equal(parseAngle('45°'), 45);
  assert.equal(parseAngle('90 deg - 45'), 45);
  near(parseAngle('1 rad'), 180 / Math.PI);
  assert.throws(() => parseLength('45 deg'), (e) => e instanceof ExprError && /expected a length/.test(e.message));
  assert.throws(() => parseAngle('3 in'), (e) => e instanceof ExprError && /expected an angle/.test(e.message));
  assert.throws(() => parseLength(''), ExprError);
  assert.throws(() => parseLength('abc'), (e) => e instanceof ExprError && /Unknown parameter "abc"/.test(e.message));
  assert.throws(() => parseLength('2 +'), ExprError);
});

test('format -> parse round trips every 1/64 inch exactly', () => {
  for (let k = 0; k <= 4000; k += 7) {
    for (const v of k === 0 ? [0] : [k / 64, -k / 64]) {
      assert.equal(parseLength(formatLength(v)), v, `fractional ${v}`);
      assert.equal(parseLength(formatLength(v, { format: 'architectural' })), v, `architectural ${v}`);
    }
  }
  for (const v of [0, 1, 12, 24.5, 99.125]) assert.equal(parseLength(formatLength(v, { format: 'decimal' })), v);
});

test('snapTo', () => {
  assert.equal(snapTo(0.30000000000000004, 0.1), 0.3);
  assert.equal(snapTo(7, 2), 8);
  assert.equal(snapTo(-7, 2), -8);
  assert.equal(snapTo(5.1, 0.5), 5);
  assert.equal(snapTo(5.3, 0.5), 5.5);
  assert.equal(snapTo(0.01, 1 / 64), 1 / 64);
  assert.equal(snapTo(1.234, 0), 1.234);
  assert.equal(snapTo(1.234, -1), 1.234);
  assert.equal(snapTo(1.234, NaN), 1.234);
  assert.ok(Number.isNaN(snapTo(NaN, 1)));
  assert.ok(Object.is(snapTo(0.0001, 1), 0));
  assert.ok(Object.is(snapTo(-0.0001, 1), 0), 'no negative zero');
});
