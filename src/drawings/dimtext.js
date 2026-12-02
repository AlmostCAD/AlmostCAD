/**
 * dimtext.js - dimension number formatting for drawing sheets.
 *
 * Pure functions (no DOM, no dependencies) so they run in Node tests and in the browser.
 * Lengths are inches. Rule: dimensions are TRUE fractions, never decimals - reduced
 * (8/16 -> 1/2), to 1/16 by default and finer (1/32, 1/64) on request.
 *
 * A dimension text is carried as "parts" so the renderer can stack the fraction:
 *   { prefix: 'Ø', whole: '2', num: '1', den: '2', suffix: 'in' }   ->   Ø2 1/2in
 */

/** Greatest common divisor of two non-negative integers. */
function gcd(a, b) {
  let x = a;
  let y = b;
  while (y) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/** Unit marks appended after the number, by dimension style ('ftin': feet and inches, a shop drawing's plan: 10'-4 1/2"). */
const STYLE_SUFFIX = { bare: '', in: 'in', mark: '"', ftin: '"' };

/**
 * Split a length into sign, whole inches and a reduced fraction.
 * |value| is rounded to the nearest 1/denom (ties round up), then the fraction is reduced.
 * `num` is 0 (and `den` 1) when there is no fraction. A value that rounds to zero is never negative.
 * @param {number} value length in inches
 * @param {number} [denom=16] finest fraction, a positive integer (16, 32, 64 ...)
 * @returns {{neg: boolean, whole: number, num: number, den: number}}
 */
export function fracParts(value, denom = 16) {
  const v = Number(value);
  if (!Number.isFinite(v)) throw new RangeError(`fracParts: value must be a finite number (got ${value})`);
  if (!Number.isInteger(denom) || denom < 1) throw new RangeError(`fracParts: denom must be a positive integer (got ${denom})`);
  const n = Math.round(Math.abs(v) * denom + 1e-9); // total count of 1/denom units
  const whole = Math.floor(n / denom);
  const rem = n - whole * denom;
  const neg = v < 0 && n > 0;
  if (rem === 0) return { neg, whole, num: 0, den: 1 };
  const g = gcd(rem, denom);
  return { neg, whole, num: rem / g, den: denom / g };
}

/**
 * Dimension text as stackable parts (all strings).
 * `whole` is '' when it is 0 and a fraction exists (1/2 shows as just the stacked 1/2); `num`/`den` are ''
 * when there is no fraction. A negative value puts '-' in front of `prefix`.
 * @param {number} value length in inches
 * @param {{denom?: number, style?: 'bare'|'in'|'mark'|'ftin', prefix?: string}} [opts]
 *   style: 'bare' = no unit mark (structural sheets), 'in' = suffix `in` (sheet-metal sheets), 'mark' = suffix `"`,
 *   'ftin' = feet and inches from a foot up (10'-4 1/2"; under a foot as 'mark').
 *   prefix: 'Ø' for a diameter, 'R' for a radius.
 * @returns {{prefix: string, whole: string, num: string, den: string, suffix: string}}
 */
export function dimText(value, { denom = 16, style = 'bare', prefix = '' } = {}) {
  if (!Object.prototype.hasOwnProperty.call(STYLE_SUFFIX, style)) throw new RangeError(`dimText: unknown style "${style}"`);
  const f = fracParts(value, denom);
  const hasFrac = f.num > 0;
  // (0.64.0) feet and inches from a foot up: 10'-4 1/2" (the fraction still stacks after the inches)
  const ftin = style === 'ftin' && f.whole >= 12 ? `${Math.floor(f.whole / 12)}'-${f.whole % 12}` : null;
  return {
    prefix: `${f.neg ? '-' : ''}${prefix}`,
    whole: ftin ?? (f.whole === 0 && hasFrac ? '' : String(f.whole)),
    num: hasFrac ? String(f.num) : '',
    den: hasFrac ? String(f.den) : '',
    suffix: STYLE_SUFFIX[style],
  };
}

/**
 * Plain one-line form of dimension text parts: `10 11/16`, `1/2in`, `Ø2 1/2`, `36 1/16in`.
 * Missing fields count as ''.
 * @param {{prefix?: string, whole?: string, num?: string, den?: string, suffix?: string}} parts
 * @returns {string}
 */
export function partsToString(parts) {
  const p = parts || {};
  const whole = p.whole === undefined || p.whole === null ? '' : String(p.whole);
  const num = p.num === undefined || p.num === null ? '' : String(p.num);
  const den = p.den === undefined || p.den === null ? '' : String(p.den);
  const frac = num !== '' && den !== '' ? `${num}/${den}` : '';
  return `${p.prefix || ''}${whole}${whole !== '' && frac !== '' ? ' ' : ''}${frac}${p.suffix || ''}`;
}

/**
 * Plain-string form of a length: `10 11/16`, `1/2in`, `Ø2 1/2`, `36 1/16in` (same options as {@link dimText}).
 * @param {number} value length in inches
 * @param {{denom?: number, style?: 'bare'|'in'|'mark', prefix?: string}} [opts]
 * @returns {string}
 */
export function dimTextString(value, opts) {
  return partsToString(dimText(value, opts));
}

/** A dimension string: optional '-', optional Ø/R, whole and/or fraction, optional in or " mark, optional trailing text. */
const DIM_STRING = /^(-?)([ØR]?)(?:(\d+)(?: (\d+)\/(\d+))?|(\d+)\/(\d+))(in|")?( \S.*)?$/;

/**
 * Parse a plain dimension string (`10 11/16`, `24in`, `Ø2 1/2`, `1/2"`) back into parts so a renderer can
 * stack its fraction. Text after the number rides along in `suffix` (`34 11/16 TYP` -> suffix ` TYP`; the
 * a user attaches notes such as `(Spaced no more than 10" apart)` to a dimension this way). Anything that does not
 * start with a number (`TYP`, `(see note)`), decimals (`10.5`) and multi-line text return null: draw those as plain text.
 * @param {string} str
 * @returns {{prefix: string, whole: string, num: string, den: string, suffix: string}|null}
 */
export function parseDimText(str) {
  const m = typeof str === 'string' ? DIM_STRING.exec(str) : null;
  if (!m) return null;
  const fracNum = m[4] !== undefined ? m[4] : m[6];
  const fracDen = m[5] !== undefined ? m[5] : m[7];
  return {
    prefix: m[1] + m[2],
    whole: m[3] !== undefined ? m[3] : '',
    num: fracNum !== undefined ? fracNum : '',
    den: fracDen !== undefined ? fracDen : '',
    suffix: (m[8] || '') + (m[9] || ''),
  };
}

/**
 * Angle text: rounded to `decimals` places, trailing zeros kept (`45°`, `22.5°`, `45.00°` at two places).
 * @param {number} deg angle in degrees
 * @param {number} [decimals=0] decimal places (0-8, the Angular Precision)
 * @returns {string}
 */
export function angleText(deg, decimals = 0) {
  const v = Number(deg);
  if (!Number.isFinite(v)) throw new RangeError(`angleText: angle must be a finite number (got ${deg})`);
  const d = Math.max(0, Math.min(8, Math.trunc(Number(decimals)) || 0)); // the Angular Precision runs to 8 places
  const f = 10 ** d;
  const r = Math.round(Math.abs(v) * f + 1e-9) / f;
  // trailing zeros kept, as the drawing shows them (Display Trailing Zeros on): 45.00° at 0.12
  const s = r.toFixed(d);
  return `${v < 0 && r !== 0 ? '-' : ''}${s}°`;
}

/**
 * A sheet or plate thickness as the shop says it: a fraction when it is one (3/16, 1/4), else three decimals (.040,
 * .063: aluminum sheet is sold by its decimal thickness, and .040 and .050 must not both read 3/64). '' for none.
 * @param {number} T thickness in inches
 * @returns {string}
 */
export function thicknessText(T) {
  const t = Number(T);
  if (!(t > 0) || !Number.isFinite(t)) return '';
  const f = fracParts(t, 64);
  if (Math.abs(f.whole + f.num / f.den - t) < 1e-6) return partsToString({ whole: f.whole || !f.num ? String(f.whole) : '', num: f.num ? String(f.num) : '', den: f.num ? String(f.den) : '' });
  return t < 1 ? t.toFixed(3).replace(/^0/, '') : t.toFixed(3);
}
