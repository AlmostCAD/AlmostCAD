// units.js - length/angle parsing and formatting for the JDCAD UI boundary.
// Internal lengths are inches; angles are degrees here (radians live only inside geometry code).
// The unit tables are owned by expr.js (the parser needs them) and re-exported so callers import them from here.

import { evaluate } from './expr.js';

export { LENGTH_UNITS, ANGLE_UNITS } from './expr.js';

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/**
 * Split v into a sign and a reduced mixed fraction, rounding |v| to the nearest 1/denom
 * (half away from zero). 9.84375 -> { sign: 1, whole: 9, num: 27, den: 32 }; whole numbers get num 0, den 1.
 * `sign` is -1 only when the rounded magnitude is non-zero, so -0.001 never formats as "-0".
 */
export function toFraction(v, denom = 64) {
  if (!Number.isFinite(v)) throw new RangeError('toFraction needs a finite number');
  if (!Number.isInteger(denom) || denom < 1) throw new RangeError('denom must be a positive integer');
  const n = Math.round(Math.abs(v) * denom); // total 1/denom units; carries into `whole` automatically
  const rem = n % denom;
  const g = gcd(rem, denom); // gcd(0, denom) = denom, so a zero fraction reduces to 0/1
  return { sign: v < 0 && n > 0 ? -1 : 1, whole: Math.floor(n / denom), num: rem / g, den: denom / g };
}

/** "9 27/32", "27/32", or "9" depending on which parts are non-zero. */
function mixedText({ whole, num, den }) {
  if (!num) return String(whole);
  return whole ? `${whole} ${num}/${den}` : `${num}/${den}`;
}

/** toFixed that never prints "-0.000". */
function fixed(v, decimals) {
  const s = v.toFixed(Math.min(20, Math.max(0, decimals | 0)));
  return Number(s) === 0 ? s.replace('-', '') : s;
}

/** Feet-and-inches text such as 2'-6 1/2" (always shows both marks, even for lengths under a foot). */
function architectural(inches, denom) {
  const unitsPerFoot = 12 * denom;
  const total = Math.round(Math.abs(inches) * denom);
  const feet = Math.floor(total / unitsPerFoot);
  const rest = total - feet * unitsPerFoot;
  const rem = rest % denom;
  const g = gcd(rem, denom);
  const body = mixedText({ whole: Math.floor(rest / denom), num: rem / g, den: denom / g });
  return `${inches < 0 && total > 0 ? '-' : ''}${feet}'-${body}"`;
}

/**
 * Format a length given in inches for display.
 * opts: { format: 'fractional'|'decimal'|'architectural'|'mm'|'cm' (default 'fractional'),
 *         denom: 64 (fraction denominator), decimals: 3 (2 for mm/cm), unit: true (append the unit mark) }.
 * Examples: 9 27/32" | 9.844 in | 2'-6 1/2" | 250.00 mm. Architectural always shows its ' and " marks.
 */
export function formatLength(inches, opts = {}) {
  const { format = 'fractional', denom = 64, unit = true } = opts;
  if (!Number.isFinite(inches)) return String(inches);
  switch (format) {
    case 'fractional': {
      const f = toFraction(inches, denom);
      return (f.sign < 0 ? '-' : '') + mixedText(f) + (unit ? '"' : '');
    }
    case 'decimal': return fixed(inches, opts.decimals ?? 3) + (unit ? ' in' : '');
    case 'architectural': return architectural(inches, denom);
    case 'mm': return fixed(inches * 25.4, opts.decimals ?? 2) + (unit ? ' mm' : '');
    case 'cm': return fixed(inches * 2.54, opts.decimals ?? 2) + (unit ? ' cm' : '');
    default: throw new RangeError(`Unknown length format "${format}"`);
  }
}

/** Format an angle in degrees: 45 -> "45.0°". */
export function formatAngle(deg, decimals = 1) {
  if (!Number.isFinite(deg)) return String(deg);
  return `${fixed(deg, decimals)}°`;
}

/**
 * Parse user text to inches (see expr.js for the accepted notation). A bare number counts as inches.
 * `params` is the optional parameter lookup passed through to evaluate(). Throws ExprError.
 */
export function parseLength(str, params) {
  return evaluate(str, { expect: 'length', params }).value;
}

/** Parse user text to degrees; a bare number counts as degrees. Throws ExprError. */
export function parseAngle(str, params) {
  return evaluate(str, { expect: 'angle', params }).value;
}

/** Round v to the nearest multiple of step (half away from zero), without float dust: snapTo(0.30000000000000004, 0.1) -> 0.3. */
export function snapTo(v, step) {
  if (!(step > 0) || !Number.isFinite(v)) return v;
  const k = v / step;
  const r = Math.sign(k) * Math.round(Math.abs(k)) * step;
  return Number(r.toPrecision(12)) + 0; // + 0 turns -0 into 0
}
