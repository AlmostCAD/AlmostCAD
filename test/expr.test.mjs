import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluate, references, isValidParamName, substituteParam, ExprError, LENGTH_UNITS, ANGLE_UNITS,
} from '../src/core/expr.js';

// Parameters used across the tests: W and H are lengths, A an angle, n a plain number, Area an area.
const P = {
  W: { value: 10, dim: 1 },
  H: { value: 4, dim: 1 },
  A: { value: 30, dim: 0, angle: true },
  n: { value: 3, dim: 0 },
  Area: { value: 40, dim: 2 },
};
const params = (name) => (Object.hasOwn(P, name) ? P[name] : undefined);
const val = (src, opts) => evaluate(src, opts).value;
const near = (actual, expected, eps = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} is not close to ${expected}`);
/** Assert that evaluating src throws an ExprError matching `re` (and at char index `pos` when given). */
function fails(src, re, pos, opts) {
  assert.throws(() => evaluate(src, opts), (e) => {
    assert.ok(e instanceof ExprError, `expected ExprError, got ${e}`);
    assert.match(e.message, re);
    if (pos !== undefined) assert.equal(e.pos, pos, `pos for ${JSON.stringify(src)}`);
    return true;
  });
}
const table = (rows, opts) => {
  for (const [src, want] of rows) assert.equal(val(src, opts), want, JSON.stringify(src));
};

test('length units convert to inches', () => {
  table([
    ['24 in', 24], ['24in', 24], ['24 inch', 24], ['24 inches', 24], ['6"', 6], ['6 "', 6],
    ['2 ft', 24], ['2ft', 24], ['2 foot', 24], ['2 feet', 24], ["2'", 24], ['1.5 ft', 18],
    ['10 yd', 360], ['24 IN', 24], ['.5 in', 0.5], ['1e1 in', 10], ['25.4 mm', 1],
  ]);
  near(val('600 mm'), 600 / 25.4);
  near(val('60 cm'), 60 / 2.54);
  near(val('1 m'), 100 / 2.54);
  assert.deepEqual(evaluate('24 in'), { value: 24, dim: 1, angle: false });
});

test('angle units convert to degrees', () => {
  table([['45 deg', 45], ['45deg', 45], ['45°', 45], ['45 °', 45], ['90 DEG', 90]]);
  near(val('1 rad'), 180 / Math.PI);
  near(val('3.141592653589793 rad'), 180, 1e-9);
  assert.deepEqual(evaluate('45deg'), { value: 45, dim: 0, angle: true });
  near(val('pi*rad'), 180, 1e-9);
});

test('unit tables match what the parser accepts', () => {
  for (const [unit, factor] of Object.entries(LENGTH_UNITS)) {
    near(val(`1 ${unit}`), factor, 1e-12);
    assert.equal(evaluate(`1 ${unit}`).dim, 1, unit);
  }
  for (const [unit, factor] of Object.entries(ANGLE_UNITS)) {
    near(val(`1 ${unit}`), factor, 1e-12);
    assert.equal(evaluate(`1 ${unit}`).angle, true, unit);
  }
  assert.ok(Object.isFrozen(LENGTH_UNITS) && Object.isFrozen(ANGLE_UNITS));
});

test('mixed numbers and fractions', () => {
  table([
    ['1 1/2', 1.5], ['1-1/2', 1.5], ['3/4', 0.75], ['3 / 4', 0.75], ['-1 1/2', -1.5],
    ['2 * 1 1/2', 3], ['10 3/8', 10.375], ['(1 1/2) * 2', 3], ['1/2', 0.5], ['5-1/2', 5.5],
    ['5 - 1/2', 4.5], ['5 -1/2', 4.5], ['5- 1/2', 4.5], ['2 3/4 + 1 1/4', 4],
  ]);
  assert.equal(evaluate('1 1/2').dim, 0);
});

test('fractions and mixed numbers accept units', () => {
  table([
    ['1 1/2"', 1.5], ['1-1/2 in', 1.5], ['3/4"', 0.75], ['1/2 in', 0.5], ['3/4 in', 0.75],
    ['-3/4"', -0.75], ['1 1/2 ft', 18], ['5-1/2"', 5.5], ['3/4 IN', 0.75], ['10/4"', 2.5],
  ]);
  assert.equal(evaluate('3/4"').dim, 1);
  // with spaces around the slash the unit binds to the denominator, i.e. ordinary arithmetic
  assert.deepEqual(evaluate('3 / 4 in'), { value: 0.75, dim: -1, angle: false });
});

test('feet-inches notation', () => {
  table([
    ["2'", 24], ["2' 6\"", 30], ["2'-6\"", 30], ["2'6\"", 30],
    ["2'-6 1/2\"", 30.5], ["2' 6 1/2\"", 30.5], ["2'-6-1/2\"", 30.5],
    ["2' + 6\"", 30], ["2' - 6\"", 18], ["-2'-6\"", -30], ["0'-3/4\"", 0.75], ["10'-0\"", 120],
    ["2'-6", 30], ["2.5'", 30], ["2' 6.5\"", 30.5], ["2' 3/4\"", 24.75], ["2'-3/4\"", 24.75],
    ["2' 6 in", 30], ["3'-0\" * 2", 72], ["2'-6\" + 1'", 42], ["2'6\"+1'6\"", 48],
    ["1'-0\"", 12], ["100'-11 63/64\"", 1211 + 63 / 64],
  ]);
  assert.equal(evaluate("2'-6\"").dim, 1);
  // a hyphen that is not hugging the feet mark, or not followed by a number, is plain subtraction
  assert.equal(val("2'-W", { params }), 14);
  assert.equal(val("2' -6\"", { params }), 18);
});

test('typographic characters from pasted text', () => {
  assert.equal(val('2′-6″'), 30);
  assert.equal(val('5 − 2'), 3);
  assert.equal(val('2 × 3'), 6);
  assert.equal(val('6 ÷ 3'), 2);
  assert.equal(val('2 – 1'), 1);
  assert.deepEqual(evaluate('45º'), { value: 45, dim: 0, angle: true });
});

test('operators, precedence and associativity', () => {
  table([
    ['2 + 3 * 4', 14], ['(2 + 3) * 4', 20], ['2 * 3 + 4', 10], ['1 - 2 - 3', -4], ['8 / 4 / 2', 1],
    ['2 ^ 3 ^ 2', 512], ['-2 ^ 2', -4], ['(-2) ^ 2', 4], ['2 ^ -1', 0.5], ['2 - - 1', 3], ['+5', 5],
    ['--3', 3], ['4 ^ (1/2)', 2], ['7 - 2 * 3', 1], ['2 * -3', -6], ['  2\n+\t3 ', 5],
  ]);
  table([['1e3', 1000], ['2e-1', 0.2], ['1.5e1', 15], ['2.', 2]]);
  assert.ok(Object.is(val('0 * -1'), 0), 'negative zero is normalised');
  assert.ok(Object.is(val('-0'), 0));
});

test('dimensions combine through * / ^', () => {
  assert.deepEqual(evaluate('2 in * 3 in'), { value: 6, dim: 2, angle: false });
  assert.deepEqual(evaluate('6 in*in / 2 in'), { value: 3, dim: 1, angle: false });
  assert.deepEqual(evaluate('(2 in) ^ 2'), { value: 4, dim: 2, angle: false });
  assert.deepEqual(evaluate('2 in ^ 2'), { value: 4, dim: 2, angle: false });
  assert.deepEqual(evaluate('(4 in*in) ^ 0.5'), { value: 2, dim: 1, angle: false });
  assert.deepEqual(evaluate('2 in * 3'), { value: 6, dim: 1, angle: false });
  assert.deepEqual(evaluate('6 in / 2 in'), { value: 3, dim: 0, angle: false });
  assert.deepEqual(evaluate('1 / (2 in)'), { value: 0.5, dim: -1, angle: false });
  assert.deepEqual(evaluate('2 ^ 0.5').dim, 0);
  assert.deepEqual(evaluate('in*in'), { value: 1, dim: 2, angle: false });
  assert.deepEqual(evaluate('45 * deg'), { value: 45, dim: 0, angle: true });
});

test('unitless side of + and - is promoted to inches (or degrees)', () => {
  assert.deepEqual(evaluate('1 in + 1'), { value: 2, dim: 1, angle: false });
  assert.deepEqual(evaluate('1 + 1 in'), { value: 2, dim: 1, angle: false });
  assert.deepEqual(evaluate('5 - 1 in'), { value: 4, dim: 1, angle: false });
  assert.deepEqual(evaluate('1 in - 1'), { value: 0, dim: 1, angle: false });
  assert.deepEqual(evaluate('30 deg + 15'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('15 + 30 deg'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('90 deg - 45 deg'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('2 ft + 6 in'), { value: 30, dim: 1, angle: false });
});

test('parameters carry their dimensions', () => {
  const ev = (src) => evaluate(src, { params });
  assert.deepEqual(ev('W'), { value: 10, dim: 1, angle: false });
  assert.deepEqual(ev('W + 2'), { value: 12, dim: 1, angle: false });
  assert.deepEqual(ev('W + 2 in'), { value: 12, dim: 1, angle: false });
  assert.deepEqual(ev('2 + W'), { value: 12, dim: 1, angle: false });
  assert.deepEqual(ev('W - 1/2'), { value: 9.5, dim: 1, angle: false });
  assert.deepEqual(ev('W - 1/2"'), { value: 9.5, dim: 1, angle: false });
  assert.deepEqual(ev('W * 2'), { value: 20, dim: 1, angle: false });
  assert.deepEqual(ev('W * H'), { value: 40, dim: 2, angle: false });
  assert.deepEqual(ev('W / H'), { value: 2.5, dim: 0, angle: false });
  assert.deepEqual(ev('(W + H) / 2'), { value: 7, dim: 1, angle: false });
  assert.deepEqual(ev('W ^ 2'), { value: 100, dim: 2, angle: false });
  assert.deepEqual(ev('W ^ n'), { value: 1000, dim: 3, angle: false });
  assert.deepEqual(ev('Area / W'), { value: 4, dim: 1, angle: false });
  assert.deepEqual(ev('n * W'), { value: 30, dim: 1, angle: false });
  assert.deepEqual(ev('A + 15'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(ev('A * 2'), { value: 60, dim: 0, angle: true });
  assert.deepEqual(ev('A / 2'), { value: 15, dim: 0, angle: true });
  assert.deepEqual(ev('A / A'), { value: 1, dim: 0, angle: false });
  assert.deepEqual(ev("W + 2' 6\""), { value: 40, dim: 1, angle: false });
});

test('parameter lookups are re-evaluated, not cached', () => {
  assert.equal(val('W + 1', { params: () => ({ value: 1, dim: 1 }) }), 2);
  assert.equal(val('W + 1', { params: () => ({ value: 5, dim: 1 }) }), 6);
  assert.deepEqual(evaluate('x', { params: () => ({ value: 3 }) }), { value: 3, dim: 0, angle: false });
});

test('expect coerces or rejects the result kind', () => {
  assert.deepEqual(evaluate('24', { expect: 'length' }), { value: 24, dim: 1, angle: false });
  assert.deepEqual(evaluate('1 ft', { expect: 'length' }), { value: 12, dim: 1, angle: false });
  assert.deepEqual(evaluate('45', { expect: 'angle' }), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('45 deg', { expect: 'angle' }), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('2', { expect: 'scalar' }), { value: 2, dim: 0, angle: false });
  assert.deepEqual(evaluate('2 in', { expect: 'any' }), { value: 2, dim: 1, angle: false });
  fails('45 deg', /Units don't match: expected a length/, undefined, { expect: 'length' });
  fails('W * H', /Units don't match: expected a length/, undefined, { expect: 'length', params });
  fails('2 in', /Units don't match: expected an angle/, undefined, { expect: 'angle' });
  fails('2 in', /Units don't match: expected a unitless number/, undefined, { expect: 'scalar' });
  fails('45 deg', /Units don't match: expected a unitless number/, undefined, { expect: 'scalar' });
  assert.throws(() => evaluate('1', { expect: 'bogus' }), RangeError);
});

test('math functions keep or transform dimensions', () => {
  assert.deepEqual(evaluate('sqrt(4 in*in)'), { value: 2, dim: 1, angle: false });
  assert.deepEqual(evaluate('sqrt(16)'), { value: 4, dim: 0, angle: false });
  assert.deepEqual(evaluate('sqrt(Area)', { params }).dim, 1);
  assert.deepEqual(evaluate('abs(-3 in)'), { value: 3, dim: 1, angle: false });
  assert.deepEqual(evaluate('abs(-45 deg)'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('min(3, 1, 2)'), { value: 1, dim: 0, angle: false });
  assert.deepEqual(evaluate('max(1 in, 2 in, 3 in)'), { value: 3, dim: 1, angle: false });
  assert.deepEqual(evaluate('min(W, 5)', { params }), { value: 5, dim: 1, angle: false });
  assert.deepEqual(evaluate('hypot(3 in, 4 in)'), { value: 5, dim: 1, angle: false });
  assert.deepEqual(evaluate('hypot(3, 4)'), { value: 5, dim: 0, angle: false });
  assert.deepEqual(evaluate('pow(3 in, 2)'), { value: 9, dim: 2, angle: false });
  assert.equal(val('pow(2, 10)'), 1024);
  assert.equal(val('round(2.5)'), 3);
  assert.equal(val('round(-2.5)'), -3);
  assert.equal(val('round(2.4)'), 2);
  assert.deepEqual(evaluate('round(2.4 in)'), { value: 2, dim: 1, angle: false });
  assert.equal(val('floor(2.9)'), 2);
  assert.equal(val('floor(-0.5)'), -1);
  assert.equal(val('ceil(2.1)'), 3);
  assert.deepEqual(evaluate('floor(1.9 in)'), { value: 1, dim: 1, angle: false });
  assert.ok(Object.is(val('ceil(-0.5)'), 0), 'ceil(-0.5) is +0, not -0');
});

test('trig works in degrees and is exact at shop angles', () => {
  assert.equal(val('sin(30)'), 0.5);
  assert.equal(val('sin(30 deg)'), 0.5);
  assert.equal(val('cos(60)'), 0.5);
  assert.equal(val('sin(90)'), 1);
  assert.equal(val('cos(90)'), 0);
  assert.equal(val('cos(180)'), -1);
  assert.equal(val('sin(0)'), 0);
  assert.equal(val('tan(45)'), 1);
  assert.equal(val('sin(-30)'), -0.5);
  assert.equal(val('sin(390)'), 0.5);
  assert.equal(val('sin(A)', { params }), 0.5);
  assert.equal(val('sin(45)'), Math.SQRT1_2);
  near(val('sin(1)'), Math.sin(Math.PI / 180));
  near(val('tan(30)'), Math.tan(Math.PI / 6));
  near(val('cos(37.5)'), Math.cos(37.5 * Math.PI / 180));
  assert.deepEqual(evaluate('sin(30)'), { value: 0.5, dim: 0, angle: false });
  fails('tan(90)', /undefined/, 0);
  fails('sin(1 in)', /Units don't match/, 0);
});

test('inverse trig returns angles in degrees', () => {
  assert.deepEqual(evaluate('atan(1)'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('asin(0.5)'), { value: 30, dim: 0, angle: true });
  assert.deepEqual(evaluate('acos(0.5)'), { value: 60, dim: 0, angle: true });
  assert.deepEqual(evaluate('atan2(1, 1)'), { value: 45, dim: 0, angle: true });
  assert.deepEqual(evaluate('atan2(1 in, 1 in)'), { value: 45, dim: 0, angle: true });
  assert.equal(val('atan2(-1, -1)'), -135);
  assert.equal(val('atan2(3, 0)'), 90);
  assert.equal(val('atan(sin(30) / cos(30))'), 30);
  fails('asin(2)', /between -1 and 1/, 0);
  fails('acos(-1.5)', /between -1 and 1/, 0);
  fails('atan(1 in)', /Units don't match/, 0);
  fails('atan2(1 in, 1 deg)', /Units don't match/, 0);
});

test('constants and function-name case', () => {
  assert.equal(val('pi'), Math.PI);
  assert.equal(val('PI'), Math.PI);
  assert.equal(val('2 * pi'), 2 * Math.PI);
  fails('Pi', /Unknown parameter "Pi"/, 0);
  assert.equal(val('SQRT(9)'), 3);
  assert.equal(val('Sin(30)'), 0.5);
  assert.equal(val('MAX(1, 2)'), 2);
  assert.equal(val('Max', { params: (n) => (n === 'Max' ? { value: 7, dim: 0 } : undefined) }), 7);
  fails('foo(1)', /Unknown function "foo"/, 0);
  fails('m(3)', /Unknown function "m"/, 0);
});

test('syntax errors report a character position', () => {
  fails('', /Empty expression/, 0);
  fails('   ', /Empty expression/, 0);
  fails('1 +', /Unexpected end/, 3);
  fails('(1', /Missing "\)"/, 2);
  fails('1 )', /Unexpected "\)"/, 2);
  fails('1 $ 2', /Unexpected character "\$"/, 2);
  fails('1 2', /Unexpected "2"/, 2);
  fails('1 +* 2', /Unexpected "\*"/, 3);
  fails('2W', /Unexpected "W"/, 1);
  fails('2 W', /Unexpected "W"/, 2);
  fails('2 (3)', /Unexpected "\("/, 2);
  fails('(2)(3)', /Unexpected "\("/, 3);
  fails('(2) 3', /Unexpected "3"/, 4);
  fails('sin(', /Unexpected end/, 4);
  fails('sin(1,', /Unexpected end/, 6);
  fails('sin(1 2)', /Unexpected "2"/, 6);
  fails('sin(1,2)', /sin\(\) takes exactly 1 argument/, 0);
  fails('atan2(1)', /atan2\(\) takes exactly 2 arguments/, 0);
  fails('max()', /max\(\) takes at least 1 argument/, 0);
  fails('2 in in', /Unexpected "in"/, 5);
  fails('"', /Unexpected/, 0);
  fails('3 * ', /Unexpected end/, 4);
  fails('2 ^', /Unexpected end/, 3);
  fails('1,2', /Unexpected ","/, 1);
  assert.throws(() => evaluate('('.repeat(500) + '1' + ')'.repeat(500)), (e) => e instanceof ExprError && /nested too deeply/.test(e.message));
});

test('evaluation errors: parameters, division by zero, units, bad results', () => {
  fails('foo', /Unknown parameter "foo"/, 0, { params });
  fails('1 + foo', /Unknown parameter "foo"/, 4, { params });
  fails('W', /Unknown parameter "W"/, 0);
  assert.throws(() => evaluate('x', { params: () => ({ value: 'abc' }) }), /no numeric value/);
  fails('1/0', /Division by zero/, 1);
  fails('W/0', /Division by zero/, 1, { params });
  fails('1/(2-2)', /Division by zero/, 1);
  fails('3/0"', /Division by zero/, 2);
  fails('1 1/0', /Division by zero/, 4);
  fails('1 in / 0 in', /Division by zero/, 5);
  fails('1 in + 1 deg', /Units don't match/, 5);
  fails('1 deg + 1 in', /Units don't match/, 6);
  fails('1 in * 1 deg', /Units don't match/, 5);
  fails('1 deg * 1 deg', /Units don't match/);
  fails('1 deg / 1 in', /Units don't match/);
  fails('1 / 1 deg', /Units don't match/);
  fails('W * H + W', /Units don't match/, 6, { params });
  fails('2 ^ (1 in)', /Units don't match/);
  fails('W ^ 0.5', /Units don't match/, 2, { params });
  fails('(2 deg) ^ 2', /Units don't match/);
  fails('sqrt(W)', /Units don't match/, 0, { params });
  fails('sqrt(-1)', /negative/, 0);
  fails('10 ^ 400', /not a valid number/);
  fails('(-8) ^ (1/3)', /not a valid number/);
  fails('1e308 * 10', /not a valid number/);
});

test('evaluate accepts numbers and caches without leaking state', () => {
  assert.equal(val(24), 24);
  assert.equal(val('2 + 3'), 5);
  assert.equal(val('2 + 3'), 5); // second call comes from the parse cache
  fails('2 +', /Unexpected end/, 3);
  fails('2 +', /Unexpected end/, 3); // errors are reproducible too
});

test('references lists unique parameter names in order of first use', () => {
  assert.deepEqual(references('W + H*2 - sin(A) + W + 24in + pi + in'), ['W', 'H', 'A']);
  assert.deepEqual(references('2 + 3'), []);
  assert.deepEqual(references('min(a, b, a)'), ['a', 'b']);
  assert.deepEqual(references('foo + bar'), ['foo', 'bar']); // unknown params are fine
  assert.deepEqual(references('sqrt(Area/PI)'), ['Area']);
  assert.deepEqual(references("2'-6\" + Width/2"), ['Width']);
  assert.deepEqual(references('-W ^ 2 + atan2(H, W)'), ['W', 'H']);
  assert.deepEqual(references('SIN(Angle1)'), ['Angle1']);
  assert.deepEqual(references(''), []);
  assert.throws(() => references('(1 + '), ExprError);
  assert.throws(() => references('2W'), ExprError);
});

test('isValidParamName', () => {
  for (const ok of ['W', 'Width', '_x', 'a1', 'Duct_Width2', 'Pi', 'IN']) assert.equal(isValidParamName(ok), true, ok);
  for (const bad of ['', '1a', 'a b', 'a-b', 'a.b', 'in', 'ft', 'mm', 'm', 'deg', 'rad', 'pi', 'PI', 'sin', 'SQRT', 'Max', 'atan2']) {
    assert.equal(isValidParamName(bad), false, bad);
  }
  for (const bad of [null, undefined, 5, {}]) assert.equal(isValidParamName(bad), false);
});

test('substituteParam renames identifier tokens only', () => {
  assert.equal(substituteParam('W + 2*W', 'W', 'Width'), 'Width + 2*Width');
  assert.equal(substituteParam('  W+  2 ', 'W', 'X'), '  X+  2 ');
  assert.equal(substituteParam('Wx + W + xW + W2', 'W', 'Q'), 'Wx + Q + xW + W2');
  assert.equal(substituteParam('sin(A) + 24in + A', 'A', 'B'), 'sin(B) + 24in + B');
  assert.equal(substituteParam('4 in*in', 'in', 'x'), '4 in*in');
  assert.equal(substituteParam('2e3 + e3', 'e3', 'Q'), '2e3 + Q');
  assert.equal(substituteParam("2'-6\" + W", 'W', 'X'), "2'-6\" + X");
  assert.equal(substituteParam('W', 'W', '$&'), '$&');
  assert.equal(substituteParam('W + 1', 'W', 'W'), 'W + 1');
  assert.equal(substituteParam('no params here', 'W', 'X'), 'no params here');
  assert.equal(substituteParam('W + # + W', 'W', 'Q'), 'Q + # + Q'); // untokenizable text never throws
  assert.equal(substituteParam('W + $ + sin(W)', 'W', 'Q'), 'Q + $ + sin(Q)');
  assert.equal(substituteParam('', 'W', 'Q'), '');
  const renamed = substituteParam('Width/2 + Width*n', 'Width', 'W');
  assert.deepEqual(references(renamed), ['W', 'n']);
});
