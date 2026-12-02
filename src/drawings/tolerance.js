// (0.113.0 c115d) Dimension tolerances: None / Symmetric (±) / Deviation (+ and - of their own) / Limits (the upper and
// lower sizes stacked) / Basic (the number boxed) / Reference (in parentheses) / Fits (a hole or shaft class, ISO 286
// letters and grades or an inch class, from data/fits.json; RC9, LC10, LC11 and FN1 by the inch table's own limits). Pure: no DOM, run in Node tests and in the page.
//
// A dimension keeps its own `tol` ({kind, upper, lower, places, fit, fitShow, member}); a drawing keeps the default for
// new dimensions in `style.tol`. `applyTol(parts, value, tol, opts)` hands the dimension's text parts back with a `tol`
// block the renderer and the DXF writer draw after the number (`tolBlock`).
import FITS from './data/fits.json' with { type: 'json' };

export const TOL_KINDS = [
  { value: 'none', label: 'None' },
  { value: 'symmetric', label: 'Symmetric' },
  { value: 'deviation', label: 'Deviation' },
  { value: 'limits', label: 'Limits' },
  { value: 'basic', label: 'Basic' },
  { value: 'reference', label: 'Reference' },
  { value: 'fit', label: 'Fits' },
];
const KINDS = new Set(TOL_KINDS.map((k) => k.value));
export const TOL_PLACES = [1, 2, 3, 4, 5];
export const FIT_SHOWS = [{ value: 'class', label: 'Class only (H7)' }, { value: 'dev', label: 'Class with deviations' }, { value: 'limits', label: 'Limits with class' }];

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** A tolerance record with every field present (bad values replaced); null / 'none' -> null. */
export function normTol(t) {
  if (!t || typeof t !== 'object' || !KINDS.has(t.kind) || t.kind === 'none') return null;
  const places = TOL_PLACES.includes(t.places) ? t.places : 3;
  const out = { kind: t.kind, places };
  if (t.kind === 'symmetric') out.upper = Math.abs(num(t.upper, 0.005));
  if (t.kind === 'deviation' || t.kind === 'limits') { out.upper = num(t.upper, 0.005); out.lower = num(t.lower, -0.005); }
  if (t.kind === 'fit') {
    out.fit = typeof t.fit === 'string' && t.fit.trim() ? t.fit.trim() : 'H7/g6';
    out.fitShow = FIT_SHOWS.some((f) => f.value === t.fitShow) ? t.fitShow : 'class';
    out.member = t.member === 'shaft' ? 'shaft' : 'hole';
  }
  return out;
}

/** A tolerance as a shop writes it in inches: three places by default, no leading zero (.005, 1.250). */
export function decText(v, places = 3, { sign = false, unit = '' } = {}) {
  const r = Math.round(Math.abs(v) * 10 ** places) / 10 ** places;
  let s = r.toFixed(places);
  if (r < 1 && !unit) s = s.replace(/^0(?=\.)/, '');
  const neg = v < 0 && r !== 0;
  return `${neg ? '-' : sign ? (r === 0 ? '' : '+') : ''}${s}${unit}`;
}

// ------------------------------------------------------------------ fits
const RANGES = FITS.ranges;
const rangeIndex = (mm) => { const i = RANGES.findIndex((u) => mm <= u + 1e-9); return i; };
const stepValue = (steps, mm) => { for (const [u, v] of steps) if (mm <= u + 1e-9) return v; return null; };

/** Standard tolerance IT<grade> at a size (mm), micrometres; null outside the table. */
export function itValue(grade, mm) {
  const row = FITS.it[String(grade)];
  const i = rangeIndex(mm);
  return row && i >= 0 && mm > 0 ? row[i] : null;
}

/** A shaft's limits (micrometres, {es, ei}) for a letter and grade at a size in mm, null when the data has none. */
export function shaftDev(letter, grade, mm) {
  const L = FITS.shafts[letter];
  const it = itValue(grade, mm);
  if (!L || it == null) return null;
  if (L.side === 'sym') return { es: it / 2, ei: -it / 2 };
  let fd = L.steps ? stepValue(L.steps, mm) : L.byRange[rangeIndex(mm)];
  if (fd == null) return null;
  if (L.grades && (grade < L.grades[0] || grade > L.grades[1])) fd = L.otherwise ?? fd;
  return L.side === 'es' ? { es: fd, ei: fd - it } : { ei: fd, es: fd + it };
}

/** A hole's limits (micrometres, {ES, EI}) by the ISO 286 rules worked from the shaft of the same letter. */
export function holeDev(letter, grade, mm) {
  const it = itValue(grade, mm);
  const L = FITS.shafts[letter];
  if (!L || it == null) return null;
  if (L.side === 'sym') return { ES: it / 2, EI: -it / 2 };
  if (L.side === 'es') {
    // A to H: the hole's lower deviation is the shaft's upper one turned over
    const s = shaftDev(letter, grade, mm);
    return s ? { EI: -s.es + 0, ES: -s.es + it } : null;
  }
  const s = shaftDev(letter, grade, mm);
  if (!s) return null;
  const upTo = FITS.holeRules.deltaUpTo[letter] ?? 7;
  let ES;
  if (grade <= upTo) {
    // ES = -ei + delta, delta = IT(n) - IT(n-1) (none up to 3 mm)
    const d = mm <= 3 ? 0 : it - (itValue(grade - 1, mm) ?? it);
    ES = -s.ei + d;
  } else ES = FITS.holeRules.aboveDelta[letter] === 'zero' ? 0 : -s.ei;
  return { ES, EI: ES - it };
}

/** "H7/g6", "H7", "g6", "RC5" -> { hole: 'H7'|null, shaft: 'g6'|null, cls: 'RC5'|null } or null when not a fit. */
export function parseFit(text) {
  const t = String(text || '').trim();
  const cls = t.toUpperCase();
  if (Object.hasOwn(FITS.ansi, cls)) return { ...parseFit(FITS.ansi[cls].fit), cls };
  const m = /^([A-Z]{1,2}\d{1,2})?\s*(?:\/\s*)?([a-z]{1,2}\d{1,2})?$/.exec(t);
  if (!m || (!m[1] && !m[2])) return null;
  return { hole: m[1] || null, shaft: m[2] || null, cls: null };
}
const splitSym = (s) => { const m = /^([A-Za-z]{1,2})(\d{1,2})$/.exec(s); return m ? { letter: m[1].toLowerCase(), grade: Number(m[2]) } : null; };
const LETTERS_WORDS = 'use a letter c d e f g h js k m n p r s t u x (a capital for the hole) and a grade 4 to 13';
/** A class symbol (H7, g6) not in the fits table: words for why, or null (0.118: "H7/q6" was kept and printed). */
const symProblem = (sym) => {
  const s = splitSym(sym);
  return !s || !Object.hasOwn(FITS.shafts, s.letter) || !FITS.it[String(s.grade)] ? `${sym} is not in the fits table: ${LETTERS_WORDS}` : null;
};

/** Whether a fit's words name classes the table has: words for what is wrong (with the fix), or null. */
export function fitProblem(text) {
  const f = parseFit(text);
  if (!f) return `"${String(text ?? '').trim()}" is not a fit: a hole and shaft class (H7/g6), one of them (H7, g6) or an inch class (RC5)`;
  if (f.cls) return null;
  for (const sym of [f.hole, f.shaft]) { if (!sym) continue; const p = symProblem(sym); if (p) return p; }
  return null;
}

/**
 * The upper and lower deviations (inches) a fit gives a dimension of `sizeIn` inches: the hole's (member 'hole') or the
 * shaft's. { upper, lower, text, error }.
 */
export function fitDeviation(sizeIn, fitText, member = 'hole') {
  const f = parseFit(fitText);
  if (!f) return { error: `${fitText || 'That'} is not a fit (H7/g6, H7, g6 or RC5)` };
  { const p = fitProblem(fitText); if (p) return { error: p }; }
  const mm = Math.abs(sizeIn) * 25.4;
  if (!(mm > 0)) return { error: 'A fit needs a size over zero' };
  const text = f.cls || [f.hole, f.shaft].filter(Boolean).join('/');
  // RC9, LC10, LC11 and FN1: no ISO shaft symbol, the inch table's own limits (thousandths, by inch size range)
  if (f.cls && Object.hasOwn(FITS.ansiTables, f.cls)) {
    const T = FITS.ansiTables[f.cls];
    const i = T.ranges.findIndex((u) => Math.abs(sizeIn) <= u + 1e-9);
    if (i < 0) return { error: `The ${f.cls} table runs to ${T.ranges[T.ranges.length - 1]}"` };
    const [up, lo] = (member === 'shaft' ? T.shaft : T.hole)[i];
    return { upper: up / 1000, lower: lo / 1000, text };
  }
  if (mm > RANGES[RANGES.length - 1]) return { error: 'The fits table runs to 500 mm (19.69")' };
  const sym = member === 'shaft' ? f.shaft : f.hole;
  if (!sym) return { error: `${text} has no ${member} class` };
  const s = splitSym(sym);
  if (!s || !Object.hasOwn(FITS.shafts, s.letter) || !FITS.it[String(s.grade)]) return { error: symProblem(sym) };
  const from = FITS.shafts[s.letter].from;
  if (from && mm <= from + 1e-9) return { error: `${sym} starts above ${from} mm (${(from / 25.4).toFixed(3).replace(/^0/, '')}")${f.cls ? `: ${f.cls} is for larger sizes` : ''}` };
  const dev = member === 'shaft' ? shaftDev(s.letter, s.grade, mm) : holeDev(s.letter, s.grade, mm);
  if (!dev) return { error: `${sym} has no value at that size` };
  const up = member === 'shaft' ? dev.es : dev.ES, lo = member === 'shaft' ? dev.ei : dev.EI;
  return { upper: up / 25400, lower: lo / 25400, text };
}

/** The fits the dialogs offer: ISO hole basis, shaft basis and the inch classes. */
export function fitChoices() {
  return [
    ...FITS.iso.holeBasis.map((f) => ({ value: f, label: `${f} (hole basis)` })),
    ...FITS.iso.shaftBasis.filter((f) => !FITS.iso.holeBasis.includes(f)).map((f) => ({ value: f, label: `${f} (shaft basis)` })),
    ...Object.entries(FITS.ansi).map(([k, v]) => ({ value: k, label: `${k} ${v.name} (${v.table ? `${v.fit}, the inch table` : v.fit})` })),
  ];
}

// ------------------------------------------------------------------ text
/**
 * The dimension's text parts with its tolerance: `parts` ({prefix, whole, num, den, suffix}, or a plain string) as the
 * dimension shows its number; `value` what it measures (inches, or degrees when `angular`). Returns new parts carrying
 * `tol` (see tolBlock), or the parts as they are with no tolerance. An error (a fit with no value at that size) comes
 * back as `tol.error` and the dimension shows its number with a "?" class.
 */
export function applyTol(parts, value, tol, { angular = false } = {}) {
  const t = normTol(tol);
  if (!t) return parts;
  const p = typeof parts === 'string' ? { prefix: '', whole: parts, num: '', den: '', suffix: '' } : { ...parts };
  const unit = angular ? '°' : '';
  const d = (v, o = {}) => decText(v, t.places, { unit, ...o });
  if (t.kind === 'reference') { p.prefix = `(${p.prefix || ''}`; p.suffix = `${p.suffix || ''})`; return p; }
  if (t.kind === 'basic') { p.tol = { kind: 'box' }; return p; }
  if (t.kind === 'symmetric') { p.tol = { kind: 'sym', text: `±${d(t.upper)}` }; return p; }
  if (t.kind === 'deviation') { p.tol = { kind: 'dev', up: d(t.upper, { sign: true }) || '0', lo: d(t.lower, { sign: true }) || '0' }; return p; }
  const v = Math.abs(value);
  if (t.kind === 'limits') {
    if (!Number.isFinite(v)) return p;
    p.tol = { kind: 'lim', up: d(v + t.upper), lo: d(v + t.lower) };
    p.whole = ''; p.num = ''; p.den = ''; p.suffix = '';
    return p;
  }
  // fits
  const f = fitDeviation(v, t.fit, t.member);
  if (f.error) { p.tol = { kind: 'cls', text: `${parseFit(t.fit)?.cls || t.fit}?`, error: f.error }; return p; }
  const pl = Math.max(t.places, 4);
  const dd = (x, o = {}) => decText(x, pl, o);
  if (t.fitShow === 'dev') { p.tol = { kind: 'dev', cls: f.text, up: dd(f.upper, { sign: true }) || '0', lo: dd(f.lower, { sign: true }) || '0' }; return p; }
  if (t.fitShow === 'limits') {
    p.tol = { kind: 'lim', cls: f.text, up: dd(v + f.upper), lo: dd(v + f.lower) };
    p.whole = ''; p.num = ''; p.den = ''; p.suffix = '';
    return p;
  }
  p.tol = { kind: 'cls', text: f.text };
  return p;
}

const CW = 0.55; // glyph advance, as render.js estimates it
const tw = (s, size) => Array.from(String(s || '')).length * size * CW;

/**
 * How a tolerance block sits after the number: { width, before, items: [{dx, dy, text, size}], box } relative to the start
 * of the block (dx) and the number's baseline (dy, paper y down). `before`: width added before the number (none yet).
 * `box`: draw a rectangle round the whole text (Basic).
 */
export function tolBlock(tol, size) {
  if (!tol || typeof tol !== 'object') return null;
  const fs = 0.7 * size;
  const gap = 0.1 * size;
  const items = [];
  let x = 0;
  const run = (text, sz = size) => { if (!text) return; items.push({ dx: x + gap, dy: 0, text, size: sz }); x += gap + tw(text, sz); };
  const stack = (up, lo) => {
    const w = Math.max(tw(up, fs), tw(lo, fs));
    items.push({ dx: x + gap, dy: -0.46 * size, text: up, size: fs });
    items.push({ dx: x + gap, dy: 0.26 * size, text: lo, size: fs });
    x += gap + w;
  };
  if (tol.kind === 'box') return { width: 0.16 * size, items, box: true };
  if (tol.kind === 'sym' || tol.kind === 'cls') { run(tol.text); return { width: x, items }; }
  if (tol.kind === 'dev') { if (tol.cls) run(tol.cls); stack(tol.up, tol.lo); return { width: x, items }; }
  if (tol.kind === 'lim') {
    // the limits take the number's place: no gap before them when nothing comes first
    const w = Math.max(tw(tol.up, 0.8 * size), tw(tol.lo, 0.8 * size));
    items.push({ dx: 0, dy: -0.5 * size, text: tol.up, size: 0.8 * size });
    items.push({ dx: 0, dy: 0.32 * size, text: tol.lo, size: 0.8 * size });
    x = w;
    if (tol.cls) run(tol.cls);
    return { width: x, items };
  }
  return null;
}

/** One line of a tolerance for a plain listing (AI read-back, a DXF fallback): "±.005", "+.005/-.002", "1.255/1.245". */
export function tolString(tol) {
  if (!tol) return '';
  if (tol.kind === 'sym' || tol.kind === 'cls') return tol.text;
  if (tol.kind === 'dev') return `${tol.cls ? `${tol.cls} ` : ''}${tol.up}/${tol.lo}`;
  if (tol.kind === 'lim') return `${tol.up}/${tol.lo}${tol.cls ? ` ${tol.cls}` : ''}`;
  if (tol.kind === 'box') return '[BASIC]';
  return '';
}

/**
 * 0.115.0 fix: a dimension's words for a listing, its tolerance with it ("Ø1.0013/1.0000 RC4"): a fit shown as limits
 * takes the number's place, so the number alone read "Ø" or nothing. parts: dimtext parts (or a string).
 */
export function dimListText(parts, toString) {
  if (typeof parts === 'string') return parts;
  const base = toString(parts);
  if (!parts?.tol) return base.trim();
  // limits stand where the number was: right after a Ø or R
  const sep = parts.tol.kind === 'lim' && !parts.whole && !parts.num ? '' : ' ';
  return `${base}${sep}${tolString(parts.tol)}`.trim();
}
