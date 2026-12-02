/**
 * render.js - pure SVG string builders for a JDCAD drawing sheet.
 *
 * No DOM, no dependencies: it runs in Node (tests, PDF export) and in the browser alike.
 * Every coordinate is in PAPER INCHES with the origin at the sheet's TOP-LEFT and y DOWN (SVG convention);
 * the caller converts model geometry to paper before calling in. Numbers in the output are rounded to
 * 4 decimals and never use exponent notation; all user text is XML-escaped.
 *
 * Shop conventions (ANSI B 17x11, border with centre tick arrows, title block bottom-right, underlined
 * heading, true stacked fractions) follow the shop's drawing standards.
 *
 * Main entry points:
 *   renderSheetSVG(sheet, opts)  one complete <svg> for a sheet
 *   layoutDim(dim)               dimension geometry as data (testable, also usable for UI hit testing)
 *   layoutMark(mark)             section / detail / centre mark / centreline geometry as data (the DXF exporter reuses it)
 *   stackedText(...)             a dimension number with a true stacked fraction
 *   tableSize(table)             {w, h} of a parts-list table (rows taller where a cell wraps: wrapText, tableRowHeights)
 *   TITLE_BLOCK, drawingArea()   where views may (not) be placed (drawingSideArea(): the strip left of the title block)
 *
 * Layout functions (frameLayout, headingLayout, titleBlockLayout, viewLayout, noteLayout, balloonLayout, tableLayout, layoutDim,
 * layoutMark) return the geometry of each sheet element as plain data. renderSheetSVG draws from them, and so does the DXF
 * exporter (dxf.js), so the two always agree on positions and text sizes.
 */
import { checkLayout, layoutItems } from './titleblock.js';
import { tolBlock, tolString } from './tolerance.js';
import { primsSVG } from './shopsyms.js';
import { parseDimText, partsToString } from './dimtext.js';
import { cloudArcs, cloudPath, deltaCorners } from './clouds.js';
import { bulgeSvg } from './draft.js';

// ------------------------------------------------------------------------------------------ constants

/** Border inset from the paper edge, inches. */
const INSET = 0.375;
const TB_W = 7.5;
const TB_H = 1.6;

/** Title block rectangle {x, y, w, h} (paper inches) for a 17x11 sheet. Callers keep views out of it. */
export const TITLE_BLOCK = Object.freeze({ x: 9.125, y: 9.025, w: TB_W, h: TB_H });

const INK = '#000';
const TANGENT = '#888';
const BEND = '#1a7f37';
const SEL = '#1f7ac0';
const HOV = '#2f8fd8';
const FONT = 'Arial, Helvetica, sans-serif';

const W_VIS = 0.012;
const W_HID = 0.008;
const W_TAN = 0.006;
const W_BEND = 0.008;
const W_DIM = 0.007;
const ARROW_L = 0.125;
const ARROW_HW = 0.04;
const GAP = 1 / 16;
const EXT = 1 / 8;
const TEXT_H = 0.125;
const TEXT_OFF = 0.05; // dimension text baseline sits this far above its dimension line
const STUB = 0.1;
const CHAR_W = 0.55; // estimated glyph advance as a fraction of the font size
const FRAC_SCALE = 0.6;
const TAU = Math.PI * 2;
const EPS = 1e-9;

// ------------------------------------------------------------------------------------------ primitives

/** Round to 4 decimals and print without exponent. Non-finite numbers print as 0 so output never holds NaN. */
export function fmt(v) {
  const x = Number(v);
  if (!Number.isFinite(x)) return '0';
  const r = Math.round(x * 1e4) / 1e4;
  if (r === 0 || Math.abs(r) >= 1e21) return '0'; // also folds -0
  const s = String(r);
  return s.indexOf('e') < 0 ? s : r.toFixed(4).replace(/\.?0+$/, '');
}

const XML_INVALID = /([\uD800-\uDBFF][\uDC00-\uDFFF])|[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF\uD800-\uDFFF]/g;

/** Escape text for XML (& < > " '), dropping characters XML cannot carry. null/undefined become ''. */
export function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(XML_INVALID, (m, pair) => pair || '') // keep valid surrogate pairs, drop everything else XML cannot carry
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Serialise attributes: numbers are rounded, strings escaped, undefined/null/false skipped. */
function attrs(o) {
  let s = '';
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v === undefined || v === null || v === false) continue;
    s += ` ${k}="${typeof v === 'number' ? fmt(v) : esc(v)}"`;
  }
  return s;
}

const el = (name, o, inner) => (inner === undefined ? `<${name}${attrs(o)}/>` : `<${name}${attrs(o)}>${inner}</${name}>`);
const lineEl = (x1, y1, x2, y2, o) => el('line', { x1, y1, x2, y2, ...o });
const textEl = (x, y, str, size, o) => el('text', { x, y, 'font-size': size, ...o }, esc(str));
const finite = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const isPt = (p) => Array.isArray(p) && p.length >= 2 && finite(p[0], p[1]);
const posNum = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const strOf = (v) => (v === undefined || v === null ? '' : String(v));

const COLOR_OK = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/;
/** Accept a hex or named colour only; anything else (url(), expressions) falls back to `dflt`. */
const safeColor = (c, dflt) => (typeof c === 'string' && COLOR_OK.test(c) ? c : dflt);

/** Estimated text width in inches (counts characters, not UTF-16 units). */
const textW = (s, size, k = CHAR_W) => Array.from(String(s)).length * size * k;

/** Unit vector of (dx, dy); `fb` when the length is zero. */
function unit(dx, dy, fb = [1, 0]) {
  const l = Math.hypot(dx, dy);
  return l > 1e-12 ? [dx / l, dy / l] : fb;
}

/** Arrowhead polygon as a flat [x,y, x,y, x,y]: tip at `tip`, pointing along unit `dir`, `len` long, `hw` half-width. */
function arrowPts(tip, dir, len = ARROW_L, hw = ARROW_HW) {
  const bx = tip[0] - dir[0] * len;
  const by = tip[1] - dir[1] * len;
  return [tip[0], tip[1], bx - dir[1] * hw, by + dir[0] * hw, bx + dir[1] * hw, by - dir[0] * hw];
}

// boxes are [minx, miny, maxx, maxy]
const newBox = () => [Infinity, Infinity, -Infinity, -Infinity];
function boxAdd(b, x, y) {
  if (x < b[0]) b[0] = x;
  if (y < b[1]) b[1] = y;
  if (x > b[2]) b[2] = x;
  if (y > b[3]) b[3] = y;
  return b;
}
const boxAddAll = (b, flat) => {
  for (let i = 0; i + 1 < flat.length; i += 2) boxAdd(b, flat[i], flat[i + 1]);
  return b;
};
const boxOk = (b) => b[0] <= b[2] && b[1] <= b[3];
const boxPad = (b, p) => [b[0] - p, b[1] - p, b[2] + p, b[3] + p];

/** Invisible rectangle that makes a thin or empty-looking group easy to hit in the UI. */
// (0.80.0) a dimension's, note's or balloon's hit box: its box and 4 screen pixels round it at any zoom. ('all' takes the
// stroke too, and a stroke left at its default width is a paper inch wide: each box took the clicks half an inch round it,
// and of two dimensions 3/8" apart - Baseline's, Dimension Space's - the one drawn last took both, as labels did in 0.65.)
const hitRect = (b) =>
  el('rect', { class: 'hit', x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], fill: 'transparent', stroke: 'transparent', 'stroke-width': 8, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'all' });
/**
 * (0.65.0) A duct label's hit box: its own box and a hair, its inside only. ('all' also takes a shape's stroke, painted or
 * not, at the default width of one paper inch: a label a tenth of an inch long took the clicks half an inch round it,
 * and of two side by side - a number beside its length - the one drawn last took both.)
 */
const labelHitRect = (b, m = 0.01) =>
  el('rect', { class: 'hit', x: b[0] - m, y: b[1] - m, width: b[2] - b[0] + 2 * m, height: b[3] - b[1] + 2 * m, fill: 'transparent', 'pointer-events': 'fill' });

/**
 * Flat [x,y,...] with every non-finite pair removed (the neighbours join up, exactly as the SVG draws it).
 * @param {ArrayLike<number>} flat
 * @returns {number[]}
 */
export function cleanPts(flat) {
  const out = [];
  if (!flat || typeof flat.length !== 'number') return out;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = flat[i];
    const y = flat[i + 1];
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) out.push(x, y);
  }
  return out;
}

/** SVG path data for polylines (open) or polygons (close = true). Degenerate entries are skipped. */
function pathData(polys, close) {
  let d = '';
  for (const raw of polys || []) {
    const p = cleanPts(raw);
    if (p.length < (close ? 6 : 4)) continue;
    d += `M${fmt(p[0])} ${fmt(p[1])}`;
    for (let i = 2; i < p.length; i += 2) d += `L${fmt(p[i])} ${fmt(p[i + 1])}`;
    if (close) d += 'Z';
  }
  return d;
}

// ------------------------------------------------------------------------------------------ paint / defs

/**
 * Selection styling. Returns paint(id) -> {cls, ink, tan, bend, opacity, hatch}.
 * Selected ids get class `sel` and #1f7ac0; the hovered id gets `hov` and #2f8fd8 at 0.7 opacity.
 * forPrint turns all of it off.
 */
function makePaint(opts) {
  const chosen = typeof opts.selected === 'string' ? [opts.selected] : opts.selected || [];
  const sel = new Set(opts.forPrint ? [] : Array.from(chosen, String));
  const hov = opts.forPrint || opts.hover === undefined || opts.hover === null ? null : String(opts.hover);
  return (id) => {
    const sid = id === undefined || id === null ? null : String(id);
    const isSel = sid !== null && sel.has(sid);
    const isHov = sid !== null && hov === sid;
    const c = isSel ? SEL : isHov ? HOV : null;
    return {
      cls: [isSel ? 'sel' : '', isHov ? 'hov' : ''].filter(Boolean).join(' '),
      ink: c || INK,
      tan: c || TANGENT,
      bend: c || BEND,
      opacity: isHov && !isSel ? 0.7 : null,
      hatch: isSel ? 'jd-hatch-sel' : isHov ? 'jd-hatch-hov' : 'jd-hatch',
      tint: c,
    };
  };
}

/** Opening tag of a selectable group. */
const openG = (kind, id, p, extra) => {
  const dataId = id === undefined || id === null ? null : String(id);
  return `<g${attrs({ 'data-kind': kind, 'data-id': dataId, class: p.cls || null, opacity: p.opacity, ...extra })}>`;
};

/** 45-degree hatch pattern (0.1" spacing, 0.005" lines) drawn in `color`. */
const hatchPattern = (id, color) =>
  el(
    'pattern',
    { id, patternUnits: 'userSpaceOnUse', width: 0.1, height: 0.1, patternTransform: 'rotate(45)' },
    lineEl(0.05, 0, 0.05, 0.1, { stroke: color, 'stroke-width': 0.005 }),
  );

/** Registry of <defs> children, de-duplicated by id. */
function makeDefs() {
  const items = new Map();
  return {
    add(id, xml) {
      if (!items.has(id)) items.set(id, xml);
      return id;
    },
    xml: () => (items.size ? `<defs>${Array.from(items.values()).join('')}</defs>` : ''),
  };
}

// ------------------------------------------------------------------------------------------ stacked text

/**
 * Any dimension text value as parts with string fields. A plain string that is a dimension (`24in`, `10 11/16`,
 * `Ø2 1/2`) is split so its fraction stacks; any other string (`TYP`, `10.5`) stays one plain run.
 * @param {string|{prefix?: string, whole?: string, num?: string, den?: string, suffix?: string}} text
 * @returns {{prefix: string, whole: string, num: string, den: string, suffix: string}}
 */
export function normText(text) {
  if (text !== null && typeof text === 'object') {
    // --- 0.113.0 c115d --- a tolerance rides with the number (tolerance.js)
    return { prefix: strOf(text.prefix), whole: strOf(text.whole), num: strOf(text.num), den: strOf(text.den), suffix: strOf(text.suffix), ...(text.tol && typeof text.tol === 'object' ? { tol: text.tol } : {}) };
  }
  const s = strOf(text);
  return parseDimText(s) || { prefix: '', whole: s, num: '', den: '', suffix: '' };
}

/** Horizontal layout of normalised parts at font size `size` (estimated widths, inches). */
function stackLayout(p, size) {
  // --- 0.113.0 c115d --- the tolerance block after the number (and Basic's box round it) widens the text
  if (p.tol) {
    const { tol, ...base } = p;
    const L0 = stackLayout(base, size);
    const B = tolBlock(tol, size);
    return { ...L0, tolW: B ? B.width : 0, width: L0.width + (B ? B.width : 0) };
  }
  if (p.num === '' || p.den === '') {
    const run = p.prefix + p.whole + p.suffix;
    return { hasFrac: false, run, width: textW(run, size) };
  }
  const left = p.prefix + p.whole;
  const fs = size * FRAC_SCALE;
  const barW = Math.max(Array.from(p.num).length, Array.from(p.den).length) * CHAR_W * fs + 0.04 * size;
  const leftW = textW(left, size);
  const gap1 = left === '' ? 0 : 0.12 * size;
  const suffix = p.suffix.replace(/^\s+/, ''); // SVG would drop a leading space, so it becomes a wider gap instead
  const gap2 = suffix === '' ? 0 : (suffix.length < p.suffix.length ? 0.3 : 0.08) * size;
  return { hasFrac: true, left, leftW, gap1, fs, barW, suffix, gap2, width: leftW + gap1 + barW + gap2 + textW(suffix, size) };
}

/**
 * Draw dimension text with a TRUE stacked fraction: `whole` at full height, then the fraction as numerator over
 * denominator at 0.6x height with a short bar between them, then the suffix. Without a fraction it is one text run.
 * @param {number} x anchor x (paper inches)
 * @param {number} y baseline y of the whole-number text
 * @param {string|{prefix?: string, whole?: string, num?: string, den?: string, suffix?: string}} parts dimension text
 * @param {number} [size=0.125] text height of the whole number
 * @param {'start'|'middle'|'end'} [anchor='start'] which point of the text sits at x
 * @param {string} [fill='#000'] text and bar colour
 * @returns {{svg: string, width: number}} a `<g class="dimtext" data-text="...">` string and its estimated width
 */
export function stackedText(x, y, parts, size = TEXT_H, anchor = 'start', fill = INK) {
  const p = normText(parts);
  // --- 0.113.0 c115d --- the number, then its tolerance block (tolerance.js tolBlock); Basic boxes it all
  if (p.tol) {
    const { tol, ...base } = p;
    const B = tolBlock(tol, size);
    const W = stackLayout(p, size).width;
    const x0 = anchor === 'middle' ? x - W / 2 : anchor === 'end' ? x - W : x;
    const pad = B?.box ? B.width / 2 : 0;
    const main = stackedText(x0 + pad, y, base, size, 'start', fill);
    let s = main.svg;
    for (const it of B?.items || []) s += textEl(x0 + main.width + it.dx, y + it.dy, it.text, it.size, { fill, stroke: 'none' });
    if (B?.box) s += el('rect', { x: x0, y: y - 0.95 * size, width: W, height: 1.2 * size, fill: 'none', stroke: fill, 'stroke-width': W_DIM });
    return { svg: el('g', { class: 'dimtext tol', 'data-text': `${partsToString(base)}${tolString(tol) ? ` ${tolString(tol)}` : ''}` }, s), width: r4(W) };
  }
  const L = stackLayout(p, size);
  const tag = { class: 'dimtext', 'data-text': partsToString(p) };
  const base = { fill, stroke: 'none' };
  if (!L.hasFrac) {
    const run = { x, y, 'font-size': size, 'text-anchor': anchor === 'start' ? null : anchor, ...base };
    return { svg: el('g', tag, L.run === '' ? '' : el('text', run, esc(L.run))), width: r4(L.width) };
  }
  let x0 = anchor === 'middle' ? x - L.width / 2 : anchor === 'end' ? x - L.width : x;
  let s = L.left === '' ? '' : textEl(x0, y, L.left, size, base);
  x0 += L.leftW + L.gap1;
  const mid = x0 + L.barW / 2;
  const barY = y - 0.36 * size;
  const gap = 0.25 * L.fs;
  s += textEl(mid, barY - gap, p.num, L.fs, { 'text-anchor': 'middle', ...base });
  s += lineEl(x0, barY, x0 + L.barW, barY, { stroke: fill, 'stroke-width': Math.max(0.004, 0.05 * size) });
  s += textEl(mid, barY + gap + 0.716 * L.fs, p.den, L.fs, { 'text-anchor': 'middle', ...base });
  x0 += L.barW + L.gap2;
  if (L.suffix !== '') s += textEl(x0, y, L.suffix, size, base);
  return { svg: el('g', tag, s), width: r4(L.width) };
}

/** Corners (flat, 4 points) of a text's box in paper space: baseline anchor (x, y), rotated `angle` degrees. */
function textCorners(x, y, angle, anchor, width, size) {
  const x0 = anchor === 'middle' ? -width / 2 : anchor === 'end' ? -width : 0;
  const t = (angle * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const out = [];
  for (const [lx, ly] of [[x0, -0.95 * size], [x0 + width, -0.95 * size], [x0 + width, 0.25 * size], [x0, 0.25 * size]]) {
    out.push(x + lx * c - ly * s, y + lx * s + ly * c);
  }
  return out;
}

/** Text placement record used by layoutDim: baseline anchor, rotation, alignment, estimated width, corners. */
function placeText(parts, size, x, y, angle, anchor) {
  const width = r4(stackLayout(parts, size).width);
  return { x, y, angle: angle + 0, anchor, size, width, parts, corners: textCorners(x, y, angle, anchor, width, size) };
}

// ------------------------------------------------------------------------------------------ dimension layout

/** Text rotation (degrees, in [-90, 90)) for a line along unit `e`: never upside down; vertical reads from the right. */
function readAngle(e) {
  let t = (Math.atan2(e[1], e[0]) * 180) / Math.PI;
  if (t >= 90 - EPS) t -= 180;
  else if (t < -90 - EPS) t += 180;
  return t + 0; // folds -0
}

const mkArrow = (tip, dir, len, hw) => ({ tip, dir, pts: arrowPts(tip, dir, len, hw) });
/** (0.118.0 c118y) A dot terminator (a tight chain's links meet at one): a filled 12-sided round at c, drawn as an arrow is. */
const DOT_R = 0.03;
const mkDot = (c, dir) => { const pts = []; for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; pts.push(c[0] + DOT_R * Math.cos(a), c[1] + DOT_R * Math.sin(a)); } return { tip: c, dir, pts, dot: true }; };
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];

/** SVG arc path from angle a0 to a1 (a1 > a0, increasing angle = the SVG sweep direction in y-down space). */
function arcD(c, r, a0, a1) {
  const p0 = polar(c, r, a0);
  const p1 = polar(c, r, a1);
  return `M${fmt(p0[0])} ${fmt(p0[1])}A${fmt(r)} ${fmt(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${fmt(p1[0])} ${fmt(p1[1])}`;
}

/** Points along an arc (flat), for bounding boxes. */
function arcSamples(c, r, a0, a1) {
  const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 12)));
  const out = [];
  for (let i = 0; i <= n; i++) out.push(...polar(c, r, a0 + ((a1 - a0) * i) / n));
  return out;
}

function emptyLayout(kind) {
  return {
    kind, ext: [], dimLine: null, stubs: [], leader: null, shoulder: null, arc: null, arcExt: [],
    arrows: [], text: null, text2: null, outside: false, bbox: null, hits: [],
    // (0.80.0, update D4) an ordinate's leader pieces; the dimension line as drawn (jogged or broken; null: dimLine); the
    // arc length's mark
    legs: [], dimParts: null, sym: null,
  };
}

/** Linear dimension ('h', 'v' or 'aligned'): extension lines, dimension line, arrows (inside or outside), text. */
function layoutLinear(dim, parts) {
  const { a, b, at } = dim;
  if (!isPt(a) || !isPt(b) || !isPt(at)) return null;
  const orient = dim.orient === 'v' || dim.orient === 'aligned' ? dim.orient : 'h';
  let pa;
  let pb;
  if (orient === 'v') {
    pa = [at[0], a[1]];
    pb = [at[0], b[1]];
  } else if (orient === 'aligned') {
    const u = unit(b[0] - a[0], b[1] - a[1]);
    const n = [-u[1], u[0]];
    const o = (at[0] - a[0]) * n[0] + (at[1] - a[1]) * n[1]; // signed offset of `at` from the a->b line
    pa = [a[0] + n[0] * o, a[1] + n[1] * o];
    pb = [b[0] + n[0] * o, b[1] + n[1] * o];
  } else {
    pa = [a[0], at[1]];
    pb = [b[0], at[1]];
  }
  const L = emptyLayout('linear');
  const e = unit(pb[0] - pa[0], pb[1] - pa[1], orient === 'v' ? [0, 1] : [1, 0]);
  const length = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  const t = readAngle(e);
  const tr = (t * Math.PI) / 180;
  const tv = [Math.cos(tr), Math.sin(tr)]; // reading direction
  const up = [Math.sin(tr), -Math.cos(tr)]; // "above the line" for the reader
  // (0.118.0 c118d) the words and the arrows fit between the extension lines (fitsAll), or only the words (fitsText: the
  // arrows flip outside and the words stay between, as a short step in a chain reads), or neither. `arrows` ('inside' |
  // 'outside') is the dimension's own choice; none: as they fit
  const width = stackLayout(parts, TEXT_H).width;
  const fitsAll = length >= width + 0.3, fitsText = length >= width + 0.06;
  const outside = dim.arrows === 'outside' ? true : dim.arrows === 'inside' ? false : !fitsAll;
  Object.assign(L, { orient, length, outside, textOut: false, dimLine: [pa[0], pa[1], pb[0], pb[1]] });
  for (const [m, pm] of [[a, pa], [b, pb]]) {
    const d = Math.hypot(pm[0] - m[0], pm[1] - m[1]);
    if (d <= EPS) continue; // the dimension line passes through the measured point
    const k = [(pm[0] - m[0]) / d, (pm[1] - m[1]) / d];
    L.ext.push([m[0] + k[0] * GAP, m[1] + k[1] * GAP, pm[0] + k[0] * EXT, pm[1] + k[1] * EXT]);
  }
  const ne = [0 - e[0], 0 - e[1]]; // (0 - x, not -x, so a zero component never becomes -0)
  L.arrows = outside ? [mkArrow(pa, e), mkArrow(pb, ne)] : [mkArrow(pa, ne), mkArrow(pb, e)];
  const tail = ARROW_L + STUB;
  if (outside) L.stubs = [[pa[0] - e[0] * tail, pa[1] - e[1] * tail, pa[0], pa[1]], [pb[0], pb[1], pb[0] + e[0] * tail, pb[1] + e[1] * tail]];
  // (0.118.0 c118y) a chain's shared ends (model.js chainTerms): a dot there, no arrow and no stub past it
  const dotA = dim.term?.a === 'dot', dotB = dim.term?.b === 'dot';
  if (dotA || dotB) {
    if (dotA) L.arrows[0] = mkDot(pa, e);
    if (dotB) L.arrows[1] = mkDot(pb, ne);
    if (outside) L.stubs = L.stubs.filter((_, k) => (k === 0 ? !dotA : !dotB));
    L.dots = (dotA ? 1 : 0) + (dotB ? 1 : 0);
  }
  const k = 0.36 * TEXT_H;
  // between the extension lines, over the line, at t along it (0.05 .. 0.95)
  const between = (tp) => {
    L.text = placeText(parts, TEXT_H, pa[0] + (pb[0] - pa[0]) * tp + up[0] * TEXT_OFF, pa[1] + (pb[1] - pa[1]) * tp + up[1] * TEXT_OFF, t, 'middle');
    return L;
  };
  // above the line (or under it, away from what it measures) with a short leader from the line, at s along it
  const raised = (s) => {
    const f = [pa[0] + e[0] * Math.max(0, Math.min(length, s)), pa[1] + e[1] * Math.max(0, Math.min(length, s))];
    const c = [pa[0] + e[0] * s, pa[1] + e[1] * s];
    const o = [pa[0] - a[0], pa[1] - a[1]];
    const away = Math.hypot(o[0], o[1]) > EPS && o[0] * up[0] + o[1] * up[1] < 0 ? -1 : 1;
    if (away > 0) {
      const rise = TEXT_OFF + 1.5 * TEXT_H + 0.02;
      L.text = placeText(parts, TEXT_H, c[0] + up[0] * rise, c[1] + up[1] * rise, t, 'middle');
      L.legs = [[f[0], f[1], f[0] + up[0] * (rise - 0.25 * TEXT_H - 0.02), f[1] + up[1] * (rise - 0.25 * TEXT_H - 0.02)]];
    } else {
      const drop = 0.95 * TEXT_H + 0.1;
      L.text = placeText(parts, TEXT_H, c[0] - up[0] * drop, c[1] - up[1] * drop, t, 'middle');
      L.legs = [[f[0], f[1], f[0] - up[0] * (drop - 0.95 * TEXT_H - 0.02), f[1] - up[1] * (drop - 0.95 * TEXT_H - 0.02)]];
    }
    L.textAt = 'above'; L.textOut = true;
    return L;
  };
  // beside the line past an end (the line runs on under the words)
  const beside = (end) => {
    const p = end === 'a' ? pa : pb, d = end === 'a' ? ne : e;
    const s0 = tail + 0.06;
    const anchor = d[0] * tv[0] + d[1] * tv[1] >= 0 ? 'start' : 'end';
    if (!outside) L.stubs.push([p[0], p[1], p[0] + d[0] * tail, p[1] + d[1] * tail]);
    L.text = placeText(parts, TEXT_H, p[0] + d[0] * s0 - up[0] * k, p[1] + d[1] * s0 - up[1] * k, t, anchor);
    L.textAt = end; L.textOut = true;
    return L;
  };
  // (0.118.0 c118d) the words dragged off the line onto a leader: tlead = where their middle is, from the line's middle
  // (paper inches); the leader runs from the nearest point of the line to the edge of their box
  if (Array.isArray(dim.tlead) && finite(dim.tlead[0], dim.tlead[1])) {
    const m = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], c = [m[0] + dim.tlead[0], m[1] + dim.tlead[1]];
    L.text = placeText(parts, TEXT_H, c[0] - up[0] * 0.35 * TEXT_H, c[1] - up[1] * 0.35 * TEXT_H, t, 'middle');
    const s = Math.max(0, Math.min(length, (c[0] - pa[0]) * e[0] + (c[1] - pa[1]) * e[1]));
    const f = [pa[0] + e[0] * s, pa[1] + e[1] * s];
    const d = [c[0] - f[0], c[1] - f[1]];
    const lx = Math.abs(d[0] * tv[0] + d[1] * tv[1]) / (width / 2 + 0.03), ly = Math.abs(d[0] * up[0] + d[1] * up[1]) / (0.6 * TEXT_H + 0.03);
    const sc = Math.max(lx, ly);
    if (sc > 1) L.legs = [[f[0], f[1], f[0] + d[0] * (1 - 1 / sc), f[1] + d[1] * (1 - 1 / sc)]];
    L.textAt = 'leader'; L.textOut = true;
    return L;
  }
  const side = dim.tside === 'a' || dim.tside === 'b' || dim.tside === 'above' ? dim.tside : null;
  if (finite(dim.tpos)) {
    const tp = dim.tpos;
    if (tp >= 0 && tp <= 1) {
      // (0.80.0, update D4) words slid along the line by their grip, kept off its ends; over a line too short for them
      // they rise with a leader
      if (fitsText || dim.arrows === 'outside') return between(Math.max(0.05, Math.min(0.95, tp)));
      return raised(tp * length);
    }
    // slid past an end: on the line there (it runs on under them); slid over the line: raised with a leader
    const s = Math.max(-4, Math.min(length + 4, tp * length));
    const clearGap = ARROW_L + 0.04;
    if (s - width / 2 >= length + clearGap || s + width / 2 <= -clearGap) {
      const past = s > length ? s + width / 2 + 0.02 : s - width / 2 - 0.02;
      const from = s > length ? pb : pa, to = [pa[0] + e[0] * past, pa[1] + e[1] * past];
      L.stubs.push([from[0], from[1], to[0], to[1]]);
      L.text = placeText(parts, TEXT_H, pa[0] + e[0] * s + up[0] * TEXT_OFF, pa[1] + e[1] * s + up[1] * TEXT_OFF, t, 'middle');
      L.textAt = s > length ? 'b' : 'a'; L.textOut = true;
      return L;
    }
    return raised(s);
  }
  if (side === 'above') return raised(length / 2);
  if (side) return beside(side);
  // as they fit: between the lines (arrows inside, or flipped outside), else past b (the sheet may pick another side
  // clear of the other dimensions: dimplace.js autoTextSides)
  if (fitsText || dim.arrows === 'outside') return between(0.5);
  return beside('b');
}

/** Diameter / radius dimension: leader from the circle edge (on the ray c -> at) to `at`, shoulder, text. */
function layoutRadial(dim, parts) {
  const { c, at } = dim;
  if (!isPt(c) || !isPt(at) || !finite(dim.r)) return null;
  const r = Math.abs(dim.r);
  const L = emptyLayout(dim.kind);
  const u = unit(at[0] - c[0], at[1] - c[1]);
  const E = [c[0] + u[0] * r, c[1] + u[1] * r];
  const len = Math.hypot(at[0] - E[0], at[1] - E[1]);
  L.leader = [E[0], E[1], at[0], at[1]];
  const dir = len > EPS ? [(E[0] - at[0]) / len, (E[1] - at[1]) / len] : [0 - u[0], 0 - u[1]]; // tail -> tip, the tip touches the circle
  const al = len < ARROW_L ? Math.max(len, 0.06) : ARROW_L;
  L.arrows = [mkArrow(E, dir, al, (ARROW_HW * al) / ARROW_L)];
  const dx = at[0] - E[0];
  const sgn = Math.abs(dx) > 1e-6 ? Math.sign(dx) : u[0] < -1e-6 ? -1 : 1;
  L.shoulder = [at[0], at[1], at[0] + sgn * 0.2, at[1]];
  L.text = placeText(parts, TEXT_H, at[0] + sgn * 0.25, at[1] + 0.36 * TEXT_H, 0, sgn > 0 ? 'start' : 'end');
  return L;
}

/**
 * (0.78.0, update D2) Spot elevation: from the point on the duct (p, an arrowhead there) a leader to `at`, a shoulder
 * along the words when it has one, the words above it (Top & Bottom: the top above, the bottom under); with no leader a
 * small cross at the point and the words where `at` is. orient 'v': the words turned to read from below.
 */
function layoutSpot(dim) {
  const { p, at } = dim;
  if (!isPt(p) || !isPt(at)) return null;
  const lines = (Array.isArray(dim.lines) && dim.lines.length ? dim.lines : [String(dim.text ?? '?')]).slice(0, 2).map((t) => normText(String(t)));
  const L = emptyLayout('spot');
  const vert = dim.orient === 'v';
  const leader = dim.leader !== false, shoulder = leader && dim.shoulder !== false;
  // the way the words run from `at` (away from the point) and the side under their baseline
  const d = vert ? (p[1] >= at[1] ? 1 : -1) : (p[0] <= at[0] ? 1 : -1);
  const E = vert ? [0, -d] : [d, 0], N = vert ? [1, 0] : [0, 1];
  const angle = vert ? -90 : 0, anchor = d > 0 ? 'start' : 'end';
  const at2 = (s, t) => [at[0] + E[0] * s + N[0] * t, at[1] + E[1] * s + N[1] * t];
  const wide = Math.max(...lines.map((pt) => stackLayout(pt, TEXT_H).width));
  // (the line under: its capitals' top as far below as the upper line's baseline is above; a capital is ~0.72 of the text)
  const GAP_T = 0.04, CAP = 0.72;
  const put = (pt, s, t) => { const q = at2(s, t); return placeText(pt, TEXT_H, q[0], q[1], angle, anchor); };
  if (leader) {
    const len = Math.hypot(at[0] - p[0], at[1] - p[1]);
    if (len > EPS) {
      L.leader = [p[0], p[1], at[0], at[1]];
      const al = Math.min(ARROW_L, len * 0.8);
      L.arrows = [mkArrow(p, [(p[0] - at[0]) / len, (p[1] - at[1]) / len], al, (ARROW_HW * al) / ARROW_L)];
    }
  } else {
    const k = 0.05;
    L.stubs = [[p[0] - k, p[1], p[0] + k, p[1]], [p[0], p[1] - k, p[0], p[1] + k]];
  }
  if (shoulder) {
    const e = at2(wide + 0.08, 0);
    L.shoulder = [at[0], at[1], e[0], e[1]];
    L.text = put(lines[0], 0.04, -GAP_T);
    if (lines[1]) L.text2 = put(lines[1], 0.04, GAP_T + CAP * TEXT_H);
  } else {
    const s0 = leader ? 0.05 : 0;
    if (lines[1]) {
      L.text = put(lines[0], s0, -GAP_T);
      L.text2 = put(lines[1], s0, GAP_T + CAP * TEXT_H);
    } else L.text = put(lines[0], s0, 0.36 * TEXT_H);
  }
  return L;
}

/** Angular dimension: arc about c from c->a to c->b through the direction of `at`, extension rays, arrows, text. */
function layoutAngular(dim, parts) {
  const { c, a, b, at } = dim;
  if (!isPt(c) || !isPt(a) || !isPt(b) || !isPt(at)) return null;
  const da = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const db = Math.hypot(b[0] - c[0], b[1] - c[1]);
  if (da <= EPS || db <= EPS) return null;
  const normA = (x) => ((x % TAU) + TAU) % TAU;
  const aa = Math.atan2(a[1] - c[1], a[0] - c[0]);
  const ab = Math.atan2(b[1] - c[1], b[0] - c[0]);
  const ccw = normA(ab - aa); // sweep a -> b in the increasing-angle direction
  let R = Math.hypot(at[0] - c[0], at[1] - c[1]);
  const aT = R > EPS ? Math.atan2(at[1] - c[1], at[0] - c[0]) : aa + ccw / 2;
  if (R <= EPS) R = 0.5;
  const useCcw = normA(aT - aa) <= ccw; // the arc is the way round a -> b that contains the direction of `at`
  const a0 = useCcw ? aa : ab;
  const sigma = useCcw ? ccw : TAU - ccw;
  if (sigma < 1e-6 || sigma > TAU - 1e-6) return null;
  const a1 = a0 + sigma;
  const L = emptyLayout('angular');
  L.arc = { c: [c[0], c[1]], r: R, a0, a1, d: arcD(c, R, a0, a1), p0: polar(c, R, a0), p1: polar(c, R, a1), sweep: sigma };
  for (const [d, ang] of [[da, aa], [db, ab]]) {
    if (R <= d + GAP) continue; // the arc does not reach past the measured point: no extension ray
    const k = [Math.cos(ang), Math.sin(ang)];
    L.ext.push([c[0] + k[0] * (d + GAP), c[1] + k[1] * (d + GAP), c[0] + k[0] * (R + EXT), c[1] + k[1] * (R + EXT)]);
  }
  const dl = Math.min(ARROW_L / R, 1); // arrow length as an angle
  const inside = R * sigma >= 2 * ARROW_L + 0.1;
  const arrowAt = (ang, tailAng) => {
    const tip = polar(c, R, ang);
    const tail = polar(c, R, tailAng);
    return mkArrow(tip, unit(tip[0] - tail[0], tip[1] - tail[1]));
  };
  L.outside = !inside;
  if (inside) {
    L.arrows = [arrowAt(a0, a0 + dl), arrowAt(a1, a1 - dl)];
  } else {
    const ex = dl + STUB / R;
    L.arrows = [arrowAt(a0, a0 - dl), arrowAt(a1, a1 + dl)];
    L.arcExt = [
      { c: L.arc.c, r: R, a0: a0 - ex, a1: a0, d: arcD(c, R, a0 - ex, a0) },
      { c: L.arc.c, r: R, a0: a1, a1: a1 + ex, d: arcD(c, R, a1, a1 + ex) },
    ];
  }
  const am = a0 + sigma / 2;
  const um = [Math.cos(am), Math.sin(am)];
  const support = (stackLayout(parts, TEXT_H).width / 2) * Math.abs(um[0]) + 0.6 * TEXT_H * Math.abs(um[1]);
  const rc = R + support + 0.04;
  L.text = placeText(parts, TEXT_H, c[0] + um[0] * rc, c[1] + um[1] * rc + 0.35 * TEXT_H, 0, 'middle');
  return L;
}

// ------------------------------------------------------------------ (0.80.0, update D4) ordinate, arc length, jog, breaks

/** A segment's piece from fraction t0 to t1. */
const segPart = (s, t0, t1) => [s[0] + (s[2] - s[0]) * t0, s[1] + (s[3] - s[1]) * t0, s[0] + (s[2] - s[0]) * t1, s[1] + (s[3] - s[1]) * t1];

/** A segment cut where its gaps are ([[t0, t1]] fractions along it): the pieces left. */
export function cutSegment(s, gaps) {
  const g = (gaps || []).map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(1, Math.max(a, b))]).filter(([a, b]) => b > a + 1e-9).sort((p, q) => p[0] - q[0]);
  const out = [];
  let t = 0;
  for (const [a, b] of g) {
    if (a > t + 1e-6) out.push(segPart(s, t, a));
    t = Math.max(t, b);
  }
  if (t < 1 - 1e-6) out.push(segPart(s, t, 1));
  return out;
}

/**
 * Ordinate dimension: from the point measured (p) a leader square to the way
 * it measures (axis 'x': up or down the paper; 'y': across it) out to `at`, with a jog where `at` is not in line with p,
 * and the value beyond `at` along the leader. No arrows.
 */
function layoutOrdinate(dim, parts) {
  const { p, at } = dim;
  if (!isPt(p) || !isPt(at)) return null;
  const xAx = dim.axis !== 'y';
  const j = xAx ? 1 : 0, i = 1 - j; // j: the way the leader runs; i: the way measured
  const d = Math.sign(at[j] - p[j]) || (xAx ? -1 : 1);
  const e = xAx ? [0, d] : [d, 0];
  const run = Math.abs(at[j] - p[j]);
  const L = emptyLayout('ordinate');
  const pt = (along, across) => { const q = [0, 0]; q[j] = p[j] + d * along; q[i] = across; return q; };
  const s0 = Math.min(GAP, run);
  const off = at[i] - p[i];
  if (Math.abs(off) <= 1e-6) {
    if (run > s0 + 1e-6) L.legs.push([...pt(s0, p[i]), ...pt(run, p[i])]);
  } else {
    // square out, across to `at`'s line at a slant, square on to `at`
    const room = Math.max(0, run - s0);
    const tail = Math.min(0.18, room * 0.3), slant = Math.min(0.12, room * 0.4);
    const s1 = Math.max(s0, run - tail - slant), s2 = Math.max(s1, run - tail);
    if (s1 > s0 + 1e-6) L.legs.push([...pt(s0, p[i]), ...pt(s1, p[i])]);
    L.legs.push([...pt(s1, p[i]), ...pt(s2, at[i])]);
    if (run > s2 + 1e-6) L.legs.push([...pt(s2, at[i]), ...pt(run, at[i])]);
  }
  const t = readAngle(e);
  const tr = (t * Math.PI) / 180;
  const tv = [Math.cos(tr), Math.sin(tr)], up = [Math.sin(tr), -Math.cos(tr)];
  const anchor = e[0] * tv[0] + e[1] * tv[1] >= 0 ? 'start' : 'end';
  const k = 0.36 * TEXT_H;
  L.text = placeText(parts, TEXT_H, at[0] + e[0] * 0.05 - up[0] * k, at[1] + e[1] * 0.05 - up[1] * k, t, anchor);
  return L;
}

/** An arc through three points as {c, r, a0, a1, d} (a1 > a0 the increasing way, through the middle one), or null. */
function arcThrough(A, M, B) {
  const ax = A[0], ay = A[1], bx = M[0], by = M[1], cx = B[0], cy = B[1];
  const den = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(den) < 1e-12) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / den;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / den;
  const c = [ux, uy], r = Math.hypot(ax - ux, ay - uy);
  const ang = (q) => Math.atan2(q[1] - uy, q[0] - ux);
  const norm = (x) => ((x % TAU) + TAU) % TAU;
  let a0 = ang(A), a1 = ang(B);
  const am = ang(M);
  // the increasing way from A to B must pass M; else go from B to A
  if (norm(am - a0) > norm(a1 - a0)) [a0, a1] = [a1, a0];
  a1 = a0 + norm(a1 - a0);
  return { c, r, a0, a1, d: arcD(c, r, a0, a1) };
}

/** The arc length's mark: a small arch beside the words (before) or over them (above), on the paper. */
function arcMark(base, tv, up, x, y, w, h) {
  const P = (lx, ly) => [base[0] + tv[0] * lx + up[0] * ly, base[1] + tv[1] * lx + up[1] * ly];
  return arcThrough(P(x - w / 2, y), P(x, y + h), P(x + w / 2, y));
}

/**
 * Arc length: a dimension arc about the measured arc's center as far out (or in) as `at`, extension
 * lines from the arc's ends - square to its middle when it turns 90 degrees or less, along its radii when more
 * - arrows, and the length along the dimension arc's middle with the arc mark before the words or
 * over them (sym 'before' | 'above' | 'none'). arc {c, r, a0, da}: paper, y down, radians, da either way.
 */
function layoutArcLen(dim, parts) {
  const A = dim.arc, at = dim.at;
  if (!A || !isPt(A.c) || !finite(A.r, A.a0, A.da) || !isPt(at)) return null;
  const c = A.c, r = Math.abs(A.r);
  if (!(r > EPS) || Math.abs(A.da) < 1e-6 || Math.abs(A.da) > TAU) return null;
  const lo = A.da >= 0 ? A.a0 : A.a0 + A.da, sweep = Math.abs(A.da), hi = lo + sweep;
  let R = Math.hypot(at[0] - c[0], at[1] - c[1]);
  if (!(R > 0.05)) R = r + 0.375;
  const outward = R >= r;
  const L = emptyLayout('arclen');
  const ends = [polar(c, r, lo), polar(c, r, hi)];
  let f0 = lo, f1 = hi, parallel = false;
  if (sweep <= Math.PI / 2 + 1e-6) {
    const am = (lo + hi) / 2, m = [Math.cos(am), Math.sin(am)];
    const F = [];
    for (const E of ends) {
      const w0 = [E[0] - c[0], E[1] - c[1]];
      const b = w0[0] * m[0] + w0[1] * m[1], q = w0[0] * w0[0] + w0[1] * w0[1] - R * R, disc = b * b - q;
      if (disc < 0) break;
      const t = -b + Math.sqrt(disc); // out along m (outward), or the nearer meeting going in (both roots negative)
      const tIn = -b + Math.sqrt(disc) <= 0 ? -b + Math.sqrt(disc) : -b - Math.sqrt(disc);
      const tt = outward ? t : tIn;
      if (outward ? tt < 0 : tt > 0) break;
      F.push({ E, P: [E[0] + m[0] * tt, E[1] + m[1] * tt], dir: outward ? m : [0 - m[0], 0 - m[1]] });
    }
    if (F.length === 2) {
      parallel = true;
      for (const f of F) L.ext.push([f.E[0] + f.dir[0] * GAP, f.E[1] + f.dir[1] * GAP, f.P[0] + f.dir[0] * EXT, f.P[1] + f.dir[1] * EXT]);
      const norm = (x) => ((x % TAU) + TAU) % TAU;
      f0 = Math.atan2(F[0].P[1] - c[1], F[0].P[0] - c[0]);
      f1 = f0 + norm(Math.atan2(F[1].P[1] - c[1], F[1].P[0] - c[0]) - f0);
    }
  }
  if (!parallel) {
    const sg = outward ? 1 : -1;
    for (const ang of [lo, hi]) {
      const k = [Math.cos(ang), Math.sin(ang)];
      if (Math.abs(R - r) <= GAP) continue;
      L.ext.push([c[0] + k[0] * (r + sg * GAP), c[1] + k[1] * (r + sg * GAP), c[0] + k[0] * (R + sg * EXT), c[1] + k[1] * (R + sg * EXT)]);
    }
  }
  const sw = f1 - f0;
  L.arc = { c: [c[0], c[1]], r: R, a0: f0, a1: f1, d: arcD(c, R, f0, f1), p0: polar(c, R, f0), p1: polar(c, R, f1), sweep: sw };
  const dl = Math.min(ARROW_L / R, 1);
  const inside = R * sw >= 2 * ARROW_L + 0.1;
  const arrowAt = (ang, tailAng) => { const tip = polar(c, R, ang), tail = polar(c, R, tailAng); return mkArrow(tip, unit(tip[0] - tail[0], tip[1] - tail[1])); };
  L.outside = !inside;
  if (inside) L.arrows = [arrowAt(f0, f0 + dl), arrowAt(f1, f1 - dl)];
  else {
    const ex = dl + STUB / R;
    L.arrows = [arrowAt(f0, f0 - dl), arrowAt(f1, f1 + dl)];
    L.arcExt = [{ c: L.arc.c, r: R, a0: f0 - ex, a1: f0, d: arcD(c, R, f0 - ex, f0) }, { c: L.arc.c, r: R, a0: f1, a1: f1 + ex, d: arcD(c, R, f1, f1 + ex) }];
  }
  // the words along the middle of the dimension arc, above it for the reader
  const am = f0 + sw / 2, P = polar(c, R, am);
  const t = readAngle([-Math.sin(am), Math.cos(am)]);
  const tr = (t * Math.PI) / 180;
  const tv = [Math.cos(tr), Math.sin(tr)], up = [Math.sin(tr), -Math.cos(tr)];
  const base = [P[0] + up[0] * TEXT_OFF, P[1] + up[1] * TEXT_OFF];
  const width = stackLayout(parts, TEXT_H).width;
  const sym = dim.sym === 'above' || dim.sym === 'none' ? dim.sym : 'before';
  const mw = 0.55 * TEXT_H, mg = 0.04;
  if (sym === 'before') {
    const G = mw + mg + width;
    L.text = placeText(parts, TEXT_H, base[0] + tv[0] * ((mw + mg) / 2), base[1] + tv[1] * ((mw + mg) / 2), t, 'middle');
    L.sym = arcMark(base, tv, up, -G / 2 + mw / 2, 0.3 * TEXT_H, mw, 0.24 * TEXT_H);
  } else {
    L.text = placeText(parts, TEXT_H, base[0], base[1], t, 'middle');
    if (sym === 'above') L.sym = arcMark(base, tv, up, 0, 0.9 * TEXT_H, Math.max(mw, 0.5 * width), 0.2 * TEXT_H);
  }
  return L;
}

/** A linear dimension's line with a jog at fraction t of the way along it. */
function jogLine(L, t) {
  const s = L.dimLine;
  if (!s || !(t > 0.02 && t < 0.98)) return;
  const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
  const w = Math.min(0.2, len * 0.3), h = 0.75 * TEXT_H;
  if (!(len > 2 * w)) return;
  const e = [(s[2] - s[0]) / len, (s[3] - s[1]) / len], n = [-e[1], e[0]];
  const J = [s[0] + e[0] * len * t, s[1] + e[1] * len * t];
  const q = (a, b) => [J[0] + e[0] * a + n[0] * b, J[1] + e[1] * a + n[1] * b];
  const A = q(-w / 2, 0), B = q(w / 6, h), C = q(-w / 6, -h), D = q(w / 2, 0);
  L.dimParts = [[s[0], s[1], ...A], [...A, ...B], [...B, ...C], [...C, ...D], [...D, s[2], s[3]]];
  L.jog = { at: J, w, h };
}

/** Breaks (Dimension Break): gaps [{ role: 'ext' | 'dim' | 'leader', i, t0, t1 }] cut out of those lines. */
function applyGaps(L, gaps) {
  const by = (role, i) => gaps.filter((g) => g.role === role && g.i === i && finite(g.t0, g.t1)).map((g) => [g.t0, g.t1]);
  const cut = (list, role) => list.flatMap((s, i) => { const g = by(role, i); return g.length ? cutSegment(s, g) : [s]; });
  L.ext = cut(L.ext, 'ext');
  L.dimParts = cut(L.dimParts || (L.dimLine ? [L.dimLine] : []), 'dim');
  L.legs = cut(L.legs, 'leader');
}

/** Fill in the bounding box and the UI hit rectangles (one around the lines, one around the text). */
function finishLayout(L) {
  const all = newBox();
  const lines = newBox();
  for (const s of L.ext) {
    boxAdd(all, s[0], s[1]);
    boxAdd(all, s[2], s[3]);
  }
  for (const s of [L.dimLine, L.leader, L.shoulder, ...L.stubs, ...L.legs]) {
    if (!s) continue;
    for (const bx of [all, lines]) {
      boxAdd(bx, s[0], s[1]);
      boxAdd(bx, s[2], s[3]);
    }
  }
  for (const ar of L.arrows) {
    boxAddAll(all, ar.pts);
    boxAddAll(lines, ar.pts);
  }
  for (const ac of [L.arc, ...L.arcExt]) {
    if (!ac) continue;
    const pts = arcSamples(ac.c, ac.r, ac.a0, ac.a1);
    boxAddAll(all, pts);
    boxAddAll(lines, pts);
  }
  if (L.sym) boxAddAll(all, arcSamples(L.sym.c, L.sym.r, L.sym.a0, L.sym.a1));
  if (L.text) boxAddAll(all, L.text.corners);
  if (L.text2) boxAddAll(all, L.text2.corners);
  L.segments = [
    ...L.ext.map((p) => ({ role: 'ext', p })),
    ...(L.dimParts || (L.dimLine ? [L.dimLine] : [])).map((p) => ({ role: 'dim', p })),
    ...L.legs.map((p) => ({ role: 'leader', p })),
    ...L.stubs.map((p) => ({ role: 'stub', p })),
    ...(L.leader ? [{ role: 'leader', p: L.leader }] : []),
    ...(L.shoulder ? [{ role: 'shoulder', p: L.shoulder }] : []),
  ];
  L.bbox = boxOk(all) ? all : null;
  L.hits = [];
  if (boxOk(lines)) L.hits.push(boxPad(lines, 0.06));
  if (L.text) L.hits.push(boxPad(boxAddAll(newBox(), L.text.corners), 0.03));
  if (L.text2) L.hits.push(boxPad(boxAddAll(newBox(), L.text2.corners), 0.03));
  return L;
}

/**
 * Lay a dimension out as plain data (nothing is drawn). Paper inches, y down. Returns null when the dim is not
 * drawable (unknown kind, non-finite numbers, degenerate angular rays).
 *
 * Result fields (unused ones are null / empty):
 *   kind        'linear' | 'diameter' | 'radius' | 'angular' | 'spot' | 'ordinate' | 'arclen' (0.80.0)
 *   orient      linear: 'h' | 'v' | 'aligned';   length: measured distance;   outside: arrows (and text) outside
 *   ext         extension lines [[x1,y1,x2,y2]]: start a 1/16" gap from the measured point, 1/8" past the dimension line
 *   dimLine     linear: [x1,y1,x2,y2] from the a-side to the b-side extension line
 *   stubs       linear, outside arrows: short dimension-line tails beyond each arrow
 *   leader      radial: [edge x, edge y, at x, at y];   shoulder: the 0.2" horizontal shoulder at `at`
 *   arc         angular: {c, r, a0, a1, d, p0, p1, sweep} (radians; a1 = a0 + sweep, increasing angle)
 *   arcExt      angular, outside arrows: arc tails beyond the arrows [{c, r, a0, a1, d}]
 *   legs        ordinate: its leader's pieces [[x1,y1,x2,y2]] (square out, the jog, square on)
 *   dimParts    the dimension line as drawn when it is jogged (dim.jog, a fraction along it) or broken (dim.gaps:
 *               [{role: 'ext'|'dim'|'leader', i, t0, t1}] fractions of that line cut out); null: dimLine whole
 *   sym         arc length: the arc mark {c, r, a0, a1, d} before the words or over them (dim.sym 'before'|'above'|'none')
 *   segments    every straight line above as [{role: 'ext'|'dim'|'stub'|'leader'|'shoulder', p: [x1,y1,x2,y2]}]
 *   arrows      [{tip, dir, pts}] filled arrowheads (dir points tail -> tip, pts = flat triangle)
 *   text        {x, y, angle, anchor, size, width, parts, corners}: baseline anchor point, rotation in degrees
 *               (always in [-90, 90): never upside down), alignment, estimated width, box corners
 *   bbox        [minx, miny, maxx, maxy] of everything;   hits: UI hit rectangles [[minx, miny, maxx, maxy]]
 * @param {object} dim a linear / diameter / radius / angular dimension (see renderSheetSVG)
 * @returns {object|null}
 */
export function layoutDim(dim) {
  if (!dim || typeof dim !== 'object') return null;
  const parts = normText(dim.text);
  let L = null;
  if (dim.kind === 'linear') L = layoutLinear(dim, parts);
  else if (dim.kind === 'diameter' || dim.kind === 'radius') L = layoutRadial(dim, parts);
  else if (dim.kind === 'angular') L = layoutAngular(dim, parts);
  else if (dim.kind === 'spot') L = layoutSpot(dim);
  else if (dim.kind === 'ordinate') L = layoutOrdinate(dim, parts);
  else if (dim.kind === 'arclen') L = layoutArcLen(dim, parts);
  if (!L) return null;
  // (0.80.0, update D4) a jog in a linear dimension's line; the breaks Dimension Break cut
  if (L.kind === 'linear' && finite(dim.jog)) jogLine(L, dim.jog);
  if (Array.isArray(dim.gaps) && dim.gaps.length) applyGaps(L, dim.gaps);
  return finishLayout(L);
}

// ------------------------------------------------------------------------------------------ dims, notes, balloons

const ptsAttr = (flat) => {
  const out = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push(`${fmt(flat[i])},${fmt(flat[i + 1])}`);
  return out.join(' ');
};

/** Dimension text, rotated about its baseline anchor when the dimension line is not horizontal. */
function dimTextSVG(tx, ink) {
  const rot = Math.abs(tx.angle) > 1e-9;
  const inner = stackedText(rot ? 0 : tx.x, rot ? 0 : tx.y, tx.parts, tx.size, tx.anchor, ink).svg;
  return rot ? el('g', { transform: `translate(${fmt(tx.x)} ${fmt(tx.y)}) rotate(${fmt(tx.angle)})` }, inner) : inner;
}

/** One dimension as `<g data-kind="dim" data-id>`. */
function dimGroup(dim, p, opts) {
  const L = layoutDim(dim);
  if (!L) return '';
  const ink = p.ink;
  const stroke = { stroke: ink, 'stroke-width': W_DIM };
  let s = '';
  if (!opts.forPrint) for (const h of L.hits) s += hitRect(h);
  for (const e of L.ext) s += lineEl(e[0], e[1], e[2], e[3], { class: 'ext', ...stroke });
  for (const e of L.dimParts || (L.dimLine ? [L.dimLine] : [])) s += lineEl(e[0], e[1], e[2], e[3], { class: 'dim', ...stroke });
  for (const e of L.stubs) s += lineEl(e[0], e[1], e[2], e[3], { class: 'stub', ...stroke });
  for (const e of L.legs) s += lineEl(e[0], e[1], e[2], e[3], { class: 'leader', ...stroke });
  if (L.sym) s += el('path', { class: 'sym', d: L.sym.d, fill: 'none', ...stroke });
  if (L.leader) s += lineEl(L.leader[0], L.leader[1], L.leader[2], L.leader[3], { class: 'leader', ...stroke });
  if (L.shoulder) s += lineEl(L.shoulder[0], L.shoulder[1], L.shoulder[2], L.shoulder[3], { class: 'shoulder', ...stroke });
  for (const ac of [L.arc, ...L.arcExt]) if (ac) s += el('path', { class: 'arc', d: ac.d, fill: 'none', ...stroke });
  for (const ar of L.arrows) s += el('polygon', { class: 'arrow', points: ptsAttr(ar.pts), fill: ink, stroke: 'none' });
  if (L.text) s += dimTextSVG(L.text, ink);
  if (L.text2) s += dimTextSVG(L.text2, ink);
  return `${openG('dim', dim.id, p)}${s}</g>`;
}

/** Leader line from `from` to `to` with a filled arrowhead at `to` (shrinking on very short leaders); null when they coincide. */
function leaderGeom(from, to) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (len <= EPS) return null;
  const al = Math.min(ARROW_L, len * 0.8);
  const dir = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
  return { line: [from[0], from[1], to[0], to[1]], arrow: mkArrow(to, dir, al, (ARROW_HW * al) / ARROW_L) };
}

/**
 * A note as data. Null when its position is not finite. Paper inches, y down.
 *   size     text height (note.size, default 0.125)
 *   anchor   'start' | 'middle' (note.align === 'middle'): which point of each line sits at x
 *   lines    [{x, y, text}] the non-blank lines of the text, baseline y stepping 1.4 x size (blank lines keep their space)
 *   box      [minx, miny, maxx, maxy] around the text (estimated at 0.55 x size per character)
 *   leader   null, or {line: [x1, y1, x2, y2], arrow: {tip, dir, pts}}: from the middle of the side of `box` nearest the target
 *            to the target, ending in a filled arrowhead (null when the target is inside the start point)
 * @param {object} note
 * @returns {{size: number, anchor: string, lines: object[], box: number[], leader: object|null}|null}
 */
export function noteLayout(note) {
  if (!finite(note.x, note.y)) return null;
  const size = posNum(note.size, TEXT_H);
  const all = strOf(note.text).split(/\r\n|\r|\n/);
  const lh = size * 1.4;
  const mid = note.align === 'middle';
  const w = Math.max(...all.map((l) => textW(l, size)));
  const x0 = mid ? note.x - w / 2 : note.x;
  const box = [x0 - 0.04, note.y - 0.8 * size - 0.03, x0 + w + 0.04, note.y + (all.length - 1) * lh + 0.25 * size + 0.03];
  const lines = [];
  all.forEach((l, i) => {
    if (l !== '') lines.push({ x: note.x, y: note.y + i * lh, text: l });
  });
  let leader = null;
  if (isPt(note.leader)) {
    const cx = (box[0] + box[2]) / 2;
    const cy = (box[1] + box[3]) / 2;
    const rx = (note.leader[0] - cx) / ((box[2] - box[0]) / 2);
    const ry = (note.leader[1] - cy) / ((box[3] - box[1]) / 2);
    // leave from the middle of the side of the text box nearest the target
    const from = Math.abs(rx) >= Math.abs(ry) ? [rx >= 0 ? box[2] : box[0], cy] : [cx, ry >= 0 ? box[3] : box[1]];
    leader = leaderGeom(from, note.leader);
  }
  return { size, anchor: mid ? 'middle' : 'start', lines, box, leader };
}

/** One note as `<g data-kind="note" data-id>`: multi-line text (1.4x spacing) and an optional leader with an arrowhead. */
function noteGroup(note, p, opts) {
  const N = noteLayout(note);
  if (!N) return '';
  const ink = p.tint || safeColor(note.color, INK);
  let s = opts.forPrint ? '' : hitRect(N.box);
  // (0.118.0 c118v) a bold note (a heading on a part's sheet)
  for (const l of N.lines) s += textEl(l.x, l.y, l.text, N.size, { 'text-anchor': N.anchor === 'middle' ? 'middle' : null, fill: ink, 'font-weight': note.bold ? 'bold' : null });
  if (N.leader) {
    const ln = N.leader.line;
    s += lineEl(ln[0], ln[1], ln[2], ln[3], { class: 'leader', stroke: ink, 'stroke-width': W_DIM });
    s += el('polygon', { class: 'arrow', points: ptsAttr(N.leader.arrow.pts), fill: ink, stroke: 'none' });
  }
  return `${openG('note', note.id, p)}${s}</g>`;
}

/**
 * A balloon as data. Null when its position is not finite. Paper inches, y down.
 *   x, y, r   the numbered circle (r = balloon.r, default 0.18)
 *   text      the number; size: its font size, shrunk so it fits the circle; it is centred with its baseline 0.36 x size below y
 *   line      [x1, y1, x2, y2] leader from the circle edge to the target; null when there is no leader or the target is inside the circle
 *   dot       {cx, cy, r: 0.02} the small filled dot on the target; null without a leader
 * @param {object} bl
 * @returns {{x: number, y: number, r: number, text: string, size: number, line: number[]|null, dot: object|null}|null}
 */
export function balloonLayout(bl) {
  if (!finite(bl.x, bl.y)) return null;
  const r = posNum(bl.r, 0.18);
  const text = strOf(bl.text);
  const size = Math.min(0.15 * (r / 0.18), (1.6 * r) / (CHAR_W * Math.max(1, Array.from(text).length)));
  let line = null;
  let dot = null;
  if (isPt(bl.leader)) {
    const d = Math.hypot(bl.leader[0] - bl.x, bl.leader[1] - bl.y);
    if (d > r) {
      const u = [(bl.leader[0] - bl.x) / d, (bl.leader[1] - bl.y) / d];
      line = [bl.x + u[0] * r, bl.y + u[1] * r, bl.leader[0], bl.leader[1]];
    }
    dot = { cx: bl.leader[0], cy: bl.leader[1], r: 0.02 };
  }
  return { x: bl.x, y: bl.y, r, text, size, line, dot };
}

/** One balloon as `<g data-kind="balloon" data-id>`: numbered circle, leader ending in a small filled dot. */
function balloonGroup(bl, p, opts) {
  const B = balloonLayout(bl);
  if (!B) return '';
  const ink = p.ink;
  let s = opts.forPrint ? '' : hitRect([B.x - B.r, B.y - B.r, B.x + B.r, B.y + B.r]);
  if (B.line) s += lineEl(B.line[0], B.line[1], B.line[2], B.line[3], { class: 'leader', stroke: ink, 'stroke-width': W_DIM });
  if (B.dot) s += el('circle', { class: 'dot', cx: B.dot.cx, cy: B.dot.cy, r: B.dot.r, fill: ink, stroke: 'none' });
  s += el('circle', { class: 'bubble', cx: B.x, cy: B.y, r: B.r, fill: '#fff', stroke: ink, 'stroke-width': 0.01 });
  if (B.text !== '') s += textEl(B.x, B.y + 0.36 * B.size, B.text, B.size, { 'text-anchor': 'middle', fill: ink });
  return `${openG('balloon', bl.id, p)}${s}</g>`;
}

// ------------------------------------------------------------------------------------------ tables

const GRID = 0.008;
const T_SIZE = 0.1;
const T_PAD = 0.05;
const hasOwn = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const tableCols = (t) => (t && Array.isArray(t.columns) ? t.columns : []);
const tableRows = (t) => (t && Array.isArray(t.rows) ? t.rows : []);
// (0.66.0) a group header over several columns (the construction table's LEAKAGE CLASS) makes the header two rows
const tableGroups = (t) => (t && Array.isArray(t.groups) ? t.groups.filter((g) => g && Number.isInteger(g.from) && Number.isInteger(g.to) && g.to >= g.from) : []);
const tableHeadRows = (t) => (tableGroups(t).length ? 2 : 1);
const tableTextSize = (t) => posNum(t && t.size, T_SIZE);
const NOTE_GAP = 0.08;
/** A table's note under its frame, wrapped to its width (0.66.0: the construction table's test note). */
function tableNoteLines(t, w) {
  const note = strOf(t && t.note).trim();
  if (!note || !(w > 0)) return [];
  const size = tableTextSize(t), max = Math.max(8, Math.floor(w / (CHAR_W * size)));
  const out = [];
  for (const para of note.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && Array.from(`${line} ${word}`).length > max) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

/**
 * Size of a table in paper inches: width = sum of the column widths; height = rowH x (title row, if the table has
 * a title, + header row(s) + data rows), and its note's lines under the frame when it has one.
 * @param {{title?: string, columns?: {w: number}[], rows?: object[], rowH?: number, groups?: object[], note?: string, size?: number}} table
 * @returns {{w: number, h: number}}
 */
export function tableSize(table) {
  const rowH = posNum(table && table.rowH, 0.22);
  const w = tableCols(table).reduce((sum, c) => sum + posNum(c && c.w, 0), 0);
  const n = tableHeadRows(table) + (strOf(table && table.title) !== '' ? 1 : 0);
  const body = tableRowHeights(table).reduce((a, b) => a + b, 0);
  const notes = tableNoteLines(table, w).length;
  return { w: r4(w), h: r4(n * rowH + body + (notes ? NOTE_GAP + notes * 1.45 * tableTextSize(table) : 0)) };
}

/**
 * (0.118.0) A cell's text in lines that fit `maxW` inches (estimated at 0.55 x size per character, as
 * {@link truncateText}): broken at spaces, a word longer than the whole width broken inside it, a '\n' a line of its
 * own. [] when not one character fits.
 * @param {string} text
 * @param {number} size font size in inches
 * @param {number} maxW available width in inches
 * @returns {string[]}
 */
export function wrapText(text, size, maxW) {
  const fits = (x) => textWidth(x, size) <= maxW + 1e-9;
  if (!(maxW > 0) || !fits('W')) return [];
  const out = [];
  for (const para of strOf(text).split('\n')) {
    let line = '';
    for (let word of para.split(/ +/)) {
      // a word wider than the whole column: as much of it as fits on each line
      while (!fits(word)) {
        if (line) { out.push(line); line = ''; }
        const ch = Array.from(word);
        let k = 1;
        while (k < ch.length && fits(ch.slice(0, k + 1).join(''))) k++;
        out.push(ch.slice(0, k).join(''));
        word = ch.slice(k).join('');
      }
      if (!word) continue;
      if (!line) line = word;
      else if (fits(`${line} ${word}`)) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

// (0.118.0) the sheet's font's advance widths (Arial / Helvetica, per 1000 of the size), for wrapping: capitals are far
// wider than the 0.55 estimate (a 62-character description in capitals ran past its column)
const ADV = (() => {
  const m = new Map();
  const set = (chars, w) => { for (const c of chars) m.set(c, w); };
  set(' !\',./:;[\\]Iftl|', 278); set('ijl', 222); set('"', 355); set('#$0123456789?L_abdeghnopqu', 556); set('%', 889);
  set('&ABEKPSVXY', 667); set("'", 191); set('()-`r', 333); set('*', 389); set('+<=>~×', 584); set('@', 1015);
  set('CDHNRUw', 722); set('FTZ', 611); set('GOQ', 778); set('J', 500); set('M', 833); set('W', 944); set('^', 469);
  set('cksvxyz', 500); set('m', 833); set('{}', 334); set('°', 400); set('Øø', 778);
  return m;
})();
/** How wide a line of text is drawn on the sheet (paper inches; a character the table does not have counts as an M). */
export function textWidth(text, size) {
  let w = 0;
  for (const c of strOf(text)) w += ADV.get(c) ?? 833;
  return (w / 1000) * size;
}

/** The lines of a data cell (a row's value under a column), wrapped to the column less its padding. */
const cellLines = (t, row, c) => {
  const str = hasOwn(row, c && c.key) ? strOf(row[c.key]) : '';
  return str === '' ? [] : wrapText(str, tableTextSize(t), posNum(c && c.w, 0) - 2 * T_PAD);
};

/**
 * (0.118.0) Each data row's height: one line is the row height; a cell whose text wraps makes its row taller by a line
 * each (1.25 x the text size), so the text stays inside its column.
 */
export function tableRowHeights(t) {
  const rowH = posNum(t && t.rowH, 0.22), lh = 1.25 * tableTextSize(t);
  const cols = tableCols(t);
  return tableRows(t).map((row) => {
    const n = Math.max(1, ...cols.map((c) => cellLines(t, row, c).length));
    return r4(rowH + (n - 1) * lh);
  });
}

/**
 * Shorten `text` with an ellipsis so it fits `maxW` inches (estimated at 0.55 x size per character).
 * @param {string} text
 * @param {number} size font size in inches
 * @param {number} maxW available width in inches
 * @returns {string}
 */
export function truncateText(text, size, maxW) {
  const chars = Array.from(strOf(text));
  const maxChars = Math.floor(maxW / (CHAR_W * size) + 1e-9);
  if (chars.length <= maxChars) return chars.join('');
  if (!(maxChars > 0)) return '';
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

/**
 * A table as data. Null when its position is not finite. Paper inches, y down, (x, y) = top-left.
 *   x, y, w, h   the outer frame (see {@link tableSize});  rowH: the row height
 *   texts        [{x, y, text, size: 0.1, anchor: 'start'|'middle'|'end', bold}] in drawing order: the title (bold, centred over the
 *                whole width), the header cells (bold), then the data cells row by row; empty cells are left out; a long title or
 *                header is cut with an ellipsis ({@link truncateText}), a long data cell wraps to its column ({@link wrapText}, one
 *                text per line) and its row grows ({@link tableRowHeights}); a cell's text is padded 0.05" from its side and
 *                centred in its row
 *   grid         [[x1, y1, x2, y2]] the inner rules: horizontal under the title, the header and every data row but the last, then the
 *                vertical column rules from the header's top to the bottom (the outer frame is not repeated)
 * @param {object} t
 * @returns {{x: number, y: number, w: number, h: number, rowH: number, texts: object[], grid: number[][]}|null}
 */
export function tableLayout(t) {
  if (!finite(t.x, t.y)) return null;
  const cols = tableCols(t).map((c) => ({
    key: strOf(c && c.key), label: strOf(c && c.label), w: posNum(c && c.w, 0), align: c && c.align,
  }));
  const rows = tableRows(t);
  const rowH = posNum(t.rowH, 0.22);
  const size = tableTextSize(t);
  const title = strOf(t.title);
  const { w, h } = tableSize(t);
  const groups = tableGroups(t).filter((g) => g.to < cols.length);
  const heads = groups.length ? 2 : 1;
  const notes = tableNoteLines(t, w);
  const frameH = r4(h - (notes.length ? NOTE_GAP + notes.length * 1.45 * size : 0));
  const texts = [];
  const grid = [];
  const rings = [];
  const baseline = (y0, hh = rowH) => y0 + hh / 2 + 0.36 * size; // text centred in the row(s) that start at y0
  const cell = (c, cx, y0, str, bold, hh = rowH, wrapped = null) => {
    if (str === '') return;
    const a = c.align === 'center' ? 'middle' : c.align === 'right' ? 'end' : 'start';
    const tx = a === 'middle' ? cx + c.w / 2 : a === 'end' ? cx + c.w - T_PAD : cx + T_PAD;
    // a header's words on lines of their own ('PRESSURE\nCLASS'), centred together in its height; a data cell's text
    // wrapped to its column (0.118.0: it was cut with an ellipsis)
    const lines = wrapped || str.split('\n').map((ln) => truncateText(ln, size, c.w - 2 * T_PAD));
    const lh = 1.25 * size;
    lines.forEach((ln, k) => texts.push({ x: tx, y: baseline(y0, hh) + (k - (lines.length - 1) / 2) * lh, text: ln, size, anchor: a, bold }));
  };
  let y0 = t.y;
  if (title !== '') {
    const shown = truncateText(title, size, w - 2 * T_PAD);
    texts.push({ x: t.x + w / 2, y: baseline(y0), text: shown, size, anchor: 'middle', bold: true });
    y0 += rowH;
    grid.push([t.x, y0, t.x + w, y0]);
  }
  const bodyTop = y0;
  const colX = [];
  let cx = t.x;
  for (const c of cols) { colX.push(cx); cx += c.w; }
  const groupOf = (i) => groups.find((g) => i >= g.from && i <= g.to) || null;
  for (const g of groups) {
    const x0 = colX[g.from], x1 = colX[g.to] + cols[g.to].w;
    cell({ w: x1 - x0, align: 'center' }, x0, y0, strOf(g.label), true);
    grid.push([x0, y0 + rowH, x1, y0 + rowH]);
  }
  cols.forEach((c, i) => {
    if (groupOf(i)) cell(c, colX[i], y0 + rowH, c.label, true);
    else cell(c, colX[i], y0, c.label, true, heads * rowH);
  });
  y0 += heads * rowH;
  if (rows.length) grid.push([t.x, y0, t.x + w, y0]);
  const heights = tableRowHeights(t);
  rows.forEach((row, i) => {
    const hh = heights[i];
    cols.forEach((c, ci) => {
      const str = hasOwn(row, c.key) ? strOf(row[c.key]) : '';
      cell(c, colX[ci], y0, str, false, hh, cellLines(t, row, c));
      // (a legend's piece number in its ring)
      if (ci === 0 && row && row.ring === true && str !== '') {
        const r = 0.75 * size, rw = Math.max(2 * r, CHAR_W * 0.85 * size * Array.from(str).length + 0.75 * size);
        const mid = c.align === 'center' ? colX[ci] + c.w / 2 : colX[ci] + T_PAD + rw / 2;
        rings.push({ x: mid - rw / 2, y: y0 + hh / 2 - r, w: rw, h: 2 * r, r });
      }
    });
    y0 += hh;
    if (i < rows.length - 1) grid.push([t.x, y0, t.x + w, y0]);
  });
  for (let i = 0; i < cols.length - 1; i++) {
    const xr = colX[i] + cols[i].w;
    // a rule between two columns of one group starts under the group's own row
    const g = groupOf(i);
    const top = g && i + 1 <= g.to ? bodyTop + rowH : bodyTop;
    grid.push([xr, top, xr, t.y + frameH]);
  }
  // the note under the frame, from its left edge
  notes.forEach((ln, k) => texts.push({ x: t.x, y: t.y + frameH + NOTE_GAP + (k + 0.8) * 1.45 * size, text: ln, size, anchor: 'start', bold: false }));
  return { x: t.x, y: t.y, w, h, frameH, rowH, texts, grid, rings };
}

/** One table as `<g data-kind="table" data-id>`: bold title row, bold header row, data rows, 0.008" grid. */
function tableGroup(t, p, opts) {
  const T = tableLayout(t);
  if (!T) return '';
  const ink = p.ink;
  let s = opts.forPrint ? '' : hitRect([T.x, T.y, T.x + T.w, T.y + T.h]);
  s += el('rect', { class: 'frame', x: T.x, y: T.y, width: T.w, height: T.frameH ?? T.h, fill: '#fff', stroke: ink, 'stroke-width': GRID });
  for (const rg of T.rings || []) s += el('rect', { class: 'ring', x: rg.x, y: rg.y, width: rg.w, height: rg.h, rx: rg.r, fill: 'none', stroke: ink, 'stroke-width': W_PLABEL });
  for (const tx of T.texts) {
    const style = { 'text-anchor': tx.anchor === 'start' ? null : tx.anchor, 'font-weight': tx.bold ? 'bold' : null, fill: ink };
    s += textEl(tx.x, tx.y, tx.text, tx.size, style);
  }
  let d = '';
  for (const g of T.grid) d += g[1] === g[3] ? `M${fmt(g[0])} ${fmt(g[1])}H${fmt(g[2])}` : `M${fmt(g[0])} ${fmt(g[1])}V${fmt(g[3])}`;
  if (d) s += el('path', { class: 'grid', d, fill: 'none', stroke: ink, 'stroke-width': GRID });
  return `${openG('table', t.id, p)}${s}</g>`;
}

// ------------------------------------------------------------------------------------------ views

/**
 * A view's layout apart from its curves, as data. Paper inches, y down.
 *   clip       {cx, cy, r} when the view is a circular detail view (the curves are clipped to it), else null
 *   area       [minx, miny, maxx, maxy] the view occupies: the clip circle's box, else the bounds of its curves (null when empty)
 *   label      {x, y, text, size: 0.14, anchor: 'middle'} at `labelAt`, else centred 0.35" below `area`; null without a label
 *   underline  [x1, y1, x2, y2] 0.035" below the label baseline, 0.6 x size per character wide; null without a label
 *   sublabel   {x, y, text, size: 0.11, anchor: 'middle'} 0.19" below the label (on its baseline without one); null without a sublabel
 * @param {object} view
 * @returns {{clip: object|null, area: number[]|null, label: object|null, underline: number[]|null, sublabel: object|null}}
 */
export function viewLayout(view) {
  const cv = view.curves || {};
  const clip = view.clip && finite(view.clip.cx, view.clip.cy, view.clip.r) && view.clip.r > 0 ? view.clip : null;
  const bb = newBox();
  for (const k of ['visible', 'hidden', 'tangent', 'bend', 'hatch', 'thread']) for (const poly of cv[k] || []) boxAddAll(bb, cleanPts(poly));
  // (0.64.0) a duct plan's area is its frame on the paper (view.area): its label goes under the plan, not among its devices
  const own = Array.isArray(view.area) && view.area.length === 4 && view.area.every(Number.isFinite) && view.area[2] > view.area[0] && view.area[3] > view.area[1] ? view.area : null;
  const area = clip ? [clip.cx - clip.r, clip.cy - clip.r, clip.cx + clip.r, clip.cy + clip.r] : own || (boxOk(bb) ? bb : null);
  const label = strOf(view.label);
  const sub = strOf(view.sublabel);
  const out = { clip, area, label: null, underline: null, sublabel: null };
  if (label === '' && sub === '') return out;
  const at = isPt(view.labelAt) ? view.labelAt : [area ? (area[0] + area[2]) / 2 : 0, area ? area[3] + 0.35 : 0];
  if (label !== '') {
    const lw = 0.6 * 0.14 * Array.from(label).length;
    out.label = { x: at[0], y: at[1], text: label, size: 0.14, anchor: 'middle' };
    out.underline = [at[0] - lw / 2, at[1] + 0.035, at[0] + lw / 2, at[1] + 0.035];
  }
  if (sub !== '') out.sublabel = { x: at[0], y: at[1] + (label !== '' ? 0.19 : 0), text: sub, size: 0.11, anchor: 'middle' };
  return out;
}

/**
 * A duct plan's own kinds of line (0.64.0, drawings/ductplan.js and sheetbg.js), drawn under its walls (`visible`) and
 * what passes under them (`hidden`): the sheet's architecture screened grey ('back'; 'backDash' its grids), then air
 * devices, flex, joints and fitting ends, marks (a riser's X; 'symdash' a drop's), end caps.
 */
export const PLAN_CURVES = ['back', 'backDash', 'device', 'flex', 'thin', 'symbol', 'symdash', 'cap', 'liner', 'match'];
/** How each of them is drawn: stroke width (inches), colour (null = the view's ink), dash. */
const PLAN_LOOK = {
  back: [0.005, '#9a9a9a', null], backDash: [0.005, '#9a9a9a', '0.5 0.06 0.08 0.06'], device: [0.007, null, null],
  flex: [0.007, null, null], thin: [0.006, null, null], symbol: [0.007, null, null], symdash: [0.007, null, '0.06 0.04'], cap: [0.022, null, null],
  // (0.82.0, update E2) a lined duct's liner inside its walls, at the Fine detail level: thin and dashed
  liner: [0.005, null, '0.05 0.035'],
  // a match line: a heavy long dash and two short ones
  match: [0.024, null, '0.75 0.1 0.12 0.1 0.12 0.1'],
};
const BACK_TEXT = '#8a8a8a';

// ------------------------------------------------------------------------------------------ duct labels (0.65.0)

/** A duct label's circle and leader lines (inches), its dot's radius, and the white round its letters stand on. */
const W_PLABEL = 0.006, PLABEL_DOT = 0.012, PLABEL_HALO = 0.28;

/**
 * Where a duct plan's label (ductlabels.js, put on the paper by model.js) draws its parts, on the paper (inches, y down):
 *   { cx, cy, rot (degrees, counterclockwise on the paper, about cx, cy), ring: { kind: 'circle', cx, cy, r } |
 *     { kind: 'stadium', x, y, w, h, r } | null, texts: [{ x, y, size, text, anchor: 'middle' | 'start' }] (baselines, before
 *     the turn), leader: [x0, y0, x1, y1] | null, dot: { cx, cy, r } | null, box: [x0, y0, x1, y1] (before the turn) }
 *   null when it is malformed. A number's circle holds up to 3 characters; more go in a rounded box.
 */
export function plabelLayout(L) {
  if (!L || !finite(L.x, L.y, L.w, L.h, L.th) || !(L.th > 0)) return null;
  const x0 = L.x - L.w / 2, texts = [];
  let ring = null;
  if (L.kind === 'num' && L.circle && finite(L.circle.r, L.circle.w)) {
    const r = L.circle.r, cw = L.circle.w, t = strOf(L.circle.text);
    // (a pill round the figures, a circle when it is no wider than it is tall: one figure)
    ring = cw <= 2 * r + 1e-6 ? { kind: 'circle', cx: x0 + r, cy: L.y, r } : { kind: 'stadium', x: x0, y: L.y - r, w: cw, h: 2 * r, r };
    texts.push({ x: x0 + cw / 2, y: L.y + 0.33 * L.th, size: L.th * 0.85, text: t, anchor: 'middle' });
    const more = Array.isArray(L.lines) ? strOf(L.lines[0]) : '';
    if (more) texts.push({ x: x0 + cw + 0.3 * L.th, y: L.y + 0.36 * L.th, size: L.th, text: more, anchor: 'start' });
  } else {
    const lines = (Array.isArray(L.lines) ? L.lines : []).map(strOf);
    const lh = L.kind === 'len' ? L.h : 1.3 * L.th, n = lines.length;
    lines.forEach((t, i) => texts.push({ x: L.x, y: L.y - (n * lh) / 2 + (i + (L.kind === 'len' ? 0.82 : 0.78)) * lh, size: L.th, text: t, anchor: 'middle' }));
  }
  const ld = Array.isArray(L.leader) && L.leader.length === 4 && finite(...L.leader) ? L.leader.slice() : null;
  // (0.79.0) a bend in the leader: two lines, label to bend to end
  const elbow = ld && Array.isArray(L.elbow) && L.elbow.length === 2 && finite(...L.elbow) ? L.elbow.slice() : null;
  return {
    cx: L.x, cy: L.y, rot: Number.isFinite(L.ang) ? L.ang : 0, ring, texts, leader: ld, elbow,
    dot: ld ? { cx: ld[2], cy: ld[3], r: PLABEL_DOT } : null, box: [x0, L.y - L.h / 2, x0 + L.w, L.y + L.h / 2],
  };
}

/** (0.79.0) A duct label's leader as lines: one, or two through its bend. */
export function leaderSegs(P) {
  const ld = P?.leader;
  if (!ld) return [];
  return P.elbow ? [[ld[0], ld[1], P.elbow[0], P.elbow[1]], [P.elbow[0], P.elbow[1], ld[2], ld[3]]] : [ld.slice()];
}

/**
 * One duct label as `<g data-kind="plabel" data-id="pl~<view>~<label>">`: its leader and dot, then (turned with it) its
 * number's circle and its words on a white round so they read over the background. On the screen a label the takeoff has
 * changed under since it was retyped is orange, and one that found no clear spot is outlined in orange.
 */
function plabelGroup(L, viewId, p, opts) {
  const P = plabelLayout(L);
  if (!P) return '';
  const warn = !opts.forPrint && (L.stale || L.crowded);
  const ink = !opts.forPrint && L.stale && !p.tint ? '#c2410c' : p.ink;
  const halo = { stroke: '#fff', 'stroke-width': L.th * PLABEL_HALO, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };
  let s = '';
  if (P.leader) {
    for (const sg of leaderSegs(P)) s += lineEl(sg[0], sg[1], sg[2], sg[3], { class: 'leader', stroke: ink, 'stroke-width': W_PLABEL });
    s += el('circle', { class: 'dot', cx: P.dot.cx, cy: P.dot.cy, r: P.dot.r, fill: ink, stroke: 'none' });
  }
  let g = opts.forPrint ? '' : labelHitRect(P.box);
  if (warn && L.crowded) g += el('rect', { class: 'crowded', x: P.box[0], y: P.box[1], width: P.box[2] - P.box[0], height: P.box[3] - P.box[1], fill: 'none', stroke: '#c2410c', 'stroke-width': 0.008, 'stroke-dasharray': '0.03 0.02' });
  if (P.ring?.kind === 'circle') g += el('circle', { class: 'ring', cx: P.ring.cx, cy: P.ring.cy, r: P.ring.r, fill: '#fff', stroke: ink, 'stroke-width': W_PLABEL });
  if (P.ring?.kind === 'stadium') g += el('rect', { class: 'ring', x: P.ring.x, y: P.ring.y, width: P.ring.w, height: P.ring.h, rx: P.ring.r, fill: '#fff', stroke: ink, 'stroke-width': W_PLABEL });
  P.texts.forEach((t, i) => {
    const inRing = P.ring && i === 0;
    g += textEl(t.x, t.y, t.text, t.size, { 'text-anchor': t.anchor === 'middle' ? 'middle' : null, fill: ink, ...(inRing ? {} : halo) });
  });
  const rot = Math.abs(P.rot) > 0.01 ? `rotate(${fmt(-P.rot)} ${fmt(P.cx)} ${fmt(P.cy)})` : null;
  return `${openG('plabel', `pl~${viewId}~${L.id}`, p)}${s}${rot ? `<g transform="${rot}">${g}</g>` : g}</g>`;
}

/** One view as `<g data-kind="view" data-id>`: hatch, tangent, hidden, bend and visible curves, clip circle, label. */
function viewGroup(view, p, opts, defs) {
  const cv = view.curves || {};
  const V = viewLayout(view);
  const { clip, area } = V;
  const ink = p.ink;
  const path = (cls, d, width, color, dash) => {
    if (!d) return '';
    return el('path', {
      class: cls, d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-dasharray': dash, 'stroke-linejoin': 'round',
    });
  };
  let g = '';
  // (a duct plan) the background, its words, then the plan's own lines under its walls
  for (const k of ['back', 'backDash']) { const [w, c, dash] = PLAN_LOOK[k]; g += path(k, pathData(cv[k]), w, c || ink, dash); }
  for (const t of Array.isArray(view.texts) ? view.texts : []) {
    if (!finite(t.x, t.y, t.size) || !(t.size > 0)) continue;
    const rot = Number.isFinite(t.ang) && Math.abs(t.ang) > 0.01 ? `rotate(${fmt(-t.ang)} ${fmt(t.x)} ${fmt(t.y)})` : null;
    // (a match line's words in the drawing's ink, bold; the background's screened)
    g += t.kind === 'match'
      ? textEl(t.x, t.y, t.text, t.size, { class: 'matchtext', fill: ink, 'font-weight': 'bold', transform: rot })
      // (0.91.0) a hanger's rod length, in the drawing's ink
      : t.kind === 'hanger' ? textEl(t.x, t.y, t.text, t.size, { class: 'hangertext', fill: ink, transform: rot })
      // (0.92.0) a duct section's sizes and heights, in the drawing's ink
      : t.kind === 'section' ? textEl(t.x, t.y, t.text, t.size, { class: 'sectiontext', fill: ink, transform: rot })
      : textEl(t.x, t.y, t.text, t.size, { class: 'backtext', fill: BACK_TEXT, transform: rot });
  }
  for (const k of PLAN_CURVES.slice(2)) { const [w, c, dash] = PLAN_LOOK[k]; g += path(k, pathData(cv[k]), w, c || ink, dash); }
  const hatchD = pathData(cv.hatch, true);
  if (hatchD) {
    defs.add(p.hatch, hatchPattern(p.hatch, ink));
    g += el('path', {
      class: 'hatch', d: hatchD, 'fill-rule': 'evenodd', fill: `url(#${p.hatch})`,
      stroke: ink, 'stroke-width': 0.01, 'stroke-linejoin': 'round',
    });
  }
  g += path('tangent', pathData(cv.tangent), W_TAN, p.tan);
  g += path('hidden', pathData(cv.hidden), W_HID, ink, '0.08 0.04');
  g += path('bend', pathData(cv.bend), W_BEND, p.bend, '0.12 0.05 0.02 0.05');
  // (0.113.0) thread lines (an outside thread's minor diameter, a hole's major): thin and dashed, in the ink
  g += path('thread', pathData(cv.thread), W_HID, ink, '0.06 0.03');
  const vis = pathData(cv.visible);
  if (vis) {
    g += el('path', {
      class: 'visible', d: vis, fill: 'none', stroke: ink, 'stroke-width': W_VIS, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    });
  }
  if (clip) {
    const cid = `jd-clip-${fmt(clip.cx)}_${fmt(clip.cy)}_${fmt(clip.r)}`; // same circle -> same id -> one shared definition
    defs.add(cid, el('clipPath', { id: cid }, el('circle', { cx: clip.cx, cy: clip.cy, r: clip.r })));
    g = el('g', { 'clip-path': `url(#${cid})` }, g);
    g += el('circle', { class: 'clip', cx: clip.cx, cy: clip.cy, r: clip.r, fill: 'none', stroke: ink, 'stroke-width': W_VIS });
  }
  if (V.label) {
    const lb = V.label;
    const u = V.underline;
    g += textEl(lb.x, lb.y, lb.text, lb.size, { 'text-anchor': lb.anchor, fill: ink });
    g += lineEl(u[0], u[1], u[2], u[3], { class: 'underline', stroke: ink, 'stroke-width': 0.008 });
  }
  if (V.sublabel) {
    const sb = V.sublabel;
    g += textEl(sb.x, sb.y, sb.text, sb.size, { 'text-anchor': sb.anchor, fill: ink });
  }
  return `${openG('view', view.id, p)}${!opts.forPrint && area ? hitRect(area) : ''}${g}</g>`;
}

// ------------------------------------------------------------------------------------------ marks

const SEC_CHAIN_W = 0.012; // section cutting-plane line: thin chain ...
const SEC_CHAIN_DASH = '0.6 0.08 0.1 0.08';
const SEC_HEAVY_W = 0.028; // ... with a heavy solid stretch at each end ...
const SEC_HEAVY_L = 0.3;
const SEC_SHAFT_W = 0.014; // ... and an arrow (thin shaft + filled head) at each end
const SEC_SHAFT_L = 0.4; // end of the line -> arrow tip, along the viewing direction
const SEC_ARROW_L = 0.16;
const SEC_ARROW_HW = 0.05;
const SEC_LABEL_L = 0.62; // end of the line -> centre of its letter, along the viewing direction
const MARK_TEXT = 0.22; // section / detail letter height
const MARK_BASE = 0.08; // a letter's baseline sits this far below its visual centre
const DETAIL_W = 0.012;
const DETAIL_DASH = '0.25 0.06 0.06 0.06';
const DETAIL_K = 0.7071; // the circle's upper-right point is (cx + K r, cy - K r)
const CROSS_W = 0.007; // centre mark and centreline
const CROSS_SIZE = 0.25;
const CENTERLINE_DASH = '0.5 0.06 0.1 0.06';

/** Bold letter whose visual centre is (x, y): the baseline is MARK_BASE lower. Never rotated, so never upside down. */
const markLetter = (x, y, text) => ({ x, y: y + MARK_BASE, text, size: MARK_TEXT, anchor: 'middle', bold: true });

const markSeg = (L, role, p, w, dash = null) => L.segments.push({ role, p, w, dash });

/** A mark's letter: a string, or a finite number as text. Anything else (NaN, objects, booleans, ...) is no label at all. */
const markLabel = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

/** Cutting-plane line of a section view: thin chain a -> b, heavy ends, and a shaft + arrowhead + letter at each end along `dir`. */
function layoutSection(m, L) {
  if (!isPt(m.a) || !isPt(m.b) || !Array.isArray(m.dir) || !finite(m.dir[0], m.dir[1])) return false;
  const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
  const dl = Math.hypot(m.dir[0], m.dir[1]);
  if (!(len > EPS) || !(dl > EPS)) return false;
  const e = [(m.b[0] - m.a[0]) / len, (m.b[1] - m.a[1]) / len]; // a -> b
  // viewing direction = the part of `dir` perpendicular to the line (a `dir` along the line has none: nothing to draw)
  const along = (m.dir[0] * e[0] + m.dir[1] * e[1]) / dl;
  const px = m.dir[0] / dl - along * e[0];
  const py = m.dir[1] / dl - along * e[1];
  const pl = Math.hypot(px, py);
  if (!(pl > 1e-6)) return false;
  const d = [px / pl, py / pl];
  const heavy = Math.min(SEC_HEAVY_L, len / 2);
  const label = markLabel(m.label);
  const ends = [[m.a, e], [m.b, [0 - e[0], 0 - e[1]]]]; // each end with the direction pointing back along the line
  markSeg(L, 'chain', [m.a[0], m.a[1], m.b[0], m.b[1]], SEC_CHAIN_W, SEC_CHAIN_DASH);
  for (const [p, back] of ends) markSeg(L, 'heavy', [p[0], p[1], p[0] + back[0] * heavy, p[1] + back[1] * heavy], SEC_HEAVY_W);
  for (const [p] of ends) {
    const tip = [p[0] + d[0] * SEC_SHAFT_L, p[1] + d[1] * SEC_SHAFT_L];
    markSeg(L, 'shaft', [p[0], p[1], tip[0], tip[1]], SEC_SHAFT_W);
    L.arrows.push(mkArrow(tip, [d[0], d[1]], SEC_ARROW_L, SEC_ARROW_HW));
    if (label !== '') L.texts.push(markLetter(p[0] + d[0] * SEC_LABEL_L, p[1] + d[1] * SEC_LABEL_L, label));
  }
  return true;
}

/** Detail-view boundary: dashed circle plus its letter (upper right of the circle unless `at` is given). */
function layoutDetail(m, L) {
  if (!finite(m.cx, m.cy, m.r) || !(m.r > 0)) return false;
  L.circles.push({ cx: m.cx, cy: m.cy, r: m.r, role: 'detail', w: DETAIL_W, dash: DETAIL_DASH });
  const label = markLabel(m.label);
  if (label !== '') {
    const at = isPt(m.at) ? m.at : [m.cx + DETAIL_K * m.r + 0.18, m.cy - DETAIL_K * m.r - 0.08];
    L.texts.push(markLetter(at[0], at[1], label));
  }
  return true;
}

/** Centre mark: a + of two `size` long lines. */
function layoutCenterMark(m, L) {
  const size = m.size === undefined ? CROSS_SIZE : m.size;
  if (!finite(m.cx, m.cy, size) || !(size > 0)) return false;
  const h = size / 2;
  markSeg(L, 'cross', [m.cx - h, m.cy, m.cx + h, m.cy], CROSS_W);
  markSeg(L, 'cross', [m.cx, m.cy - h, m.cx, m.cy + h], CROSS_W);
  return true;
}

/** Centreline: a thin chain line a -> b. */
function layoutCenterLine(m, L) {
  if (!isPt(m.a) || !isPt(m.b) || !(Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) > EPS)) return false;
  markSeg(L, 'centerline', [m.a[0], m.a[1], m.b[0], m.b[1]], CROSS_W, CENTERLINE_DASH);
  return true;
}

/** True when every number of a mark layout is finite (huge but finite input can still overflow while it is laid out). */
const markFinite = (L) =>
  L.segments.every((s) => finite(...s.p)) && L.arrows.every((a) => finite(...a.pts)) &&
  L.circles.every((c) => finite(c.cx, c.cy, c.r)) && L.texts.every((t) => finite(t.x, t.y));

/**
 * Lay a sheet mark out as plain data (nothing is drawn). Paper inches, y down. Returns null for an unknown kind and for
 * degenerate or non-finite input (a == b, a zero `dir` or one along the line, a radius <= 0, ...).
 *
 * Marks (`kind`): `section` { a, b, dir, label } cutting-plane line, `detail` { cx, cy, r, label, at? } detail boundary circle,
 * `centermark` { cx, cy, size = 0.25 } a + cross, `centerline` { a, b } chain line (see renderSheetSVG for the drawing rules).
 *
 * Result fields (unused ones are empty):
 *   kind       the mark kind
 *   segments   straight lines [{role, p: [x1, y1, x2, y2], w, dash}]: stroke width `w` in inches and `dash` (a stroke-dasharray
 *              string, null = solid). A section is [chain, heavy at a, heavy at b, shaft at a, shaft at b] (roles 'chain', 'heavy',
 *              'shaft'); a centre mark is two 'cross' lines; a centreline is one 'centerline'
 *   arrows     [{tip, dir, pts}] filled arrowheads (dir points tail -> tip, pts = flat triangle): a section has one on each shaft
 *   circles    [{cx, cy, r, role: 'detail', w, dash}] the dashed detail circle
 *   texts      [{x, y, text, size, anchor, bold}] letters; (x, y) is the baseline anchor, `anchor` is 'middle', never rotated
 *   bbox       [minx, miny, maxx, maxy] of everything (stroke widths excluded)
 * @param {object} mark a section / detail / centermark / centerline mark
 * @returns {object|null}
 */
export function layoutMark(mark) {
  if (!mark || typeof mark !== 'object') return null;
  const L = { kind: mark.kind, segments: [], arrows: [], circles: [], texts: [], bbox: null };
  let ok = false;
  if (mark.kind === 'section') ok = layoutSection(mark, L);
  else if (mark.kind === 'detail') ok = layoutDetail(mark, L);
  else if (mark.kind === 'centermark') ok = layoutCenterMark(mark, L);
  else if (mark.kind === 'centerline') ok = layoutCenterLine(mark, L);
  if (!ok || !markFinite(L)) return null;
  const box = newBox();
  for (const s of L.segments) boxAddAll(box, s.p);
  for (const ar of L.arrows) boxAddAll(box, ar.pts);
  for (const c of L.circles) boxAddAll(box, [c.cx - c.r, c.cy - c.r, c.cx + c.r, c.cy + c.r]);
  for (const t of L.texts) boxAddAll(box, textCorners(t.x, t.y, 0, t.anchor, textW(t.text, t.size), t.size));
  L.bbox = boxOk(box) && finite(...box) ? box : null; // huge but finite input can overflow here too
  return L.bbox ? L : null;
}

/** One sheet mark as `<g data-kind="mark" data-id>`, drawn from {@link layoutMark}. */
function markGroup(mark, p, opts) {
  const L = layoutMark(mark);
  if (!L) return '';
  const ink = p.ink;
  let s = opts.forPrint ? '' : hitRect(boxPad(L.bbox, 0.06));
  for (const g of L.segments) {
    s += lineEl(g.p[0], g.p[1], g.p[2], g.p[3], { class: g.role, stroke: ink, 'stroke-width': g.w, 'stroke-dasharray': g.dash });
  }
  for (const c of L.circles) {
    s += el('circle', {
      class: c.role, cx: c.cx, cy: c.cy, r: c.r, fill: 'none', stroke: ink, 'stroke-width': c.w, 'stroke-dasharray': c.dash,
    });
  }
  for (const ar of L.arrows) s += el('polygon', { class: 'arrow', points: ptsAttr(ar.pts), fill: ink, stroke: 'none' });
  for (const t of L.texts) {
    s += textEl(t.x, t.y, t.text, t.size, { class: 'label', 'text-anchor': t.anchor, 'font-weight': t.bold ? 'bold' : null, fill: ink });
  }
  return `${openG('mark', mark.id, p)}${s}</g>`;
}

// ------------------------------------------------------------------------------------------ revision clouds (0.67.0)

/** A revision cloud's scallop on the paper (inches along its outline) and its delta's side and lettering. */
export const CLOUD_ARC = 0.3;
const DELTA_SIDE = 0.34, DELTA_TEXT = 0.12;

/**
 * A revision cloud's delta: a triangle holding the revision's number, standing off the cloud's upper right corner
 * (c.tag) -> { pts: flat, c, text, size } or null (no tag: the delta was turned off).
 */
export function cloudDelta(c) {
  if (!Array.isArray(c?.tag) || !Number.isFinite(c.tag[0]) || !Number.isFinite(c.tag[1])) return null;
  const mid = [c.tag[0] + DELTA_SIDE * 0.42, c.tag[1] - DELTA_SIDE * 0.42];
  const tri = deltaCorners(mid, DELTA_SIDE);
  const text = String(c.rev ?? '').trim();
  return { pts: tri.flat(), c: mid, text, size: text.length > 2 ? DELTA_TEXT * 0.75 : DELTA_TEXT };
}

/**
 * (0.67.0) A revision cloud as `<g data-kind="cloud" data-id>`: its scallops round what changed and its delta. It is
 * picked by its outline and its delta, never by its inside (a click inside picks what it clouds).
 */
function cloudGroup(c, p, opts) {
  const pts = asList(c.pts).filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (pts.length < 3) return '';
  const d = cloudPath(cloudArcs(pts, { arc: CLOUD_ARC }));
  let s = opts.forPrint ? '' : el('path', { class: 'hit', d, fill: 'none', stroke: 'transparent', 'stroke-width': 0.1, 'pointer-events': 'stroke' });
  s += el('path', { class: 'cloud', d, fill: 'none', stroke: p.ink, 'stroke-width': 0.014, 'stroke-linejoin': 'round' });
  const D = cloudDelta(c);
  if (D) {
    s += el('polygon', { class: 'delta', points: ptsAttr(D.pts), fill: '#fff', stroke: p.ink, 'stroke-width': 0.014, 'stroke-linejoin': 'round' });
    if (D.text) s += textEl(D.c[0], D.c[1] + D.size * 0.36, D.text, D.size, { class: 'rev', 'text-anchor': 'middle', 'font-weight': 'bold', fill: p.ink });
  }
  return `${openG('cloud', c.id, p)}${s}</g>`;
}

// ------------------------------------------------------------------------------------------ drafting (0.72.0)

const TAU2 = Math.PI * 2;

/** SVG path data of drafting primitives on the paper (draft.js draftShape): lines, polylines with arcs, circles, arcs. */
export function draftPath(prims) {
  let d = '';
  const P = (p) => `${fmt(p[0])} ${fmt(p[1])}`;
  for (const p of asList(prims)) {
    if (p.t === 'line' && isPt(p.a) && isPt(p.b)) d += `M${P(p.a)}L${P(p.b)}`;
    else if (p.t === 'poly' && Array.isArray(p.pts) && p.pts.length > 1 && p.pts.every(isPt)) {
      const n = p.pts.length;
      d += `M${P(p.pts[0])}`;
      for (let i = 0; i < (p.closed ? n : n - 1); i++) {
        const a = p.pts[i], b = p.pts[(i + 1) % n], bu = Array.isArray(p.bulges) ? Number(p.bulges[i]) || 0 : 0;
        const A = bu ? bulgeSvg(a, b, bu) : null;
        d += A ? `A${fmt(A.r)} ${fmt(A.r)} 0 ${A.large} ${A.sweep} ${P(b)}` : (i === n - 1 && p.closed ? 'Z' : `L${P(b)}`);
      }
      if (p.closed && !d.endsWith('Z')) d += 'Z';
    } else if ((p.t === 'circle' || p.t === 'arc') && isPt(p.c) && p.r > 0) {
      const a0 = p.t === 'arc' ? Number(p.a0) || 0 : 0;
      let da = p.t === 'arc' ? Number(p.da) || 0 : TAU2;
      if (!da) continue;
      if (Math.abs(da) > TAU2) da = Math.sign(da) * TAU2;
      const at = (t) => [p.c[0] + p.r * Math.cos(t), p.c[1] + p.r * Math.sin(t)];
      const sweep = da > 0 ? 1 : 0;
      if (Math.abs(da) >= TAU2 - 1e-9) {
        // a whole turn: two halves (one SVG arc cannot end where it starts)
        d += `M${P(at(a0))}A${fmt(p.r)} ${fmt(p.r)} 0 1 ${sweep} ${P(at(a0 + da / 2))}A${fmt(p.r)} ${fmt(p.r)} 0 1 ${sweep} ${P(at(a0))}${p.t === 'circle' ? 'Z' : ''}`;
      } else d += `M${P(at(a0))}A${fmt(p.r)} ${fmt(p.r)} 0 ${Math.abs(da) > Math.PI ? 1 : 0} ${sweep} ${P(at(a0 + da))}`;
    }
  }
  return d;
}

/** SVG path data of closed rings (filled even-odd). */
const ringsPath = (rings) => asList(rings).map((L) => (Array.isArray(L) && L.length > 2 && L.every(isPt) ? `M${L.map((q) => `${fmt(q[0])} ${fmt(q[1])}`).join('L')}Z` : '')).join('');

/**
 * A drafting shape as `<g data-kind="draft" data-id>`: a masking region's white, fills, a hatch's lines, the strokes in
 * its line style and color, its words; cropped by its view. Reference planes are not printed.
 */
function draftGroup(sh, p, opts, defs) {
  if (opts.forPrint && sh.noPrint) return '';
  const ink = p.tint || safeColor(sh.color, INK);
  const strokes = draftPath(sh.prims);
  const area = sh.loops ? ringsPath(sh.loops) : '';
  let g = '';
  if (!opts.forPrint) {
    // what the pointer picks: near a stroke, or anywhere inside a region
    if (area) g += el('path', { class: 'hit', d: area, fill: 'transparent', stroke: 'none', 'fill-rule': 'evenodd', 'pointer-events': 'fill' });
    const fd = asList(sh.fills).map(ringsPath).join('');
    if (strokes || fd) g += el('path', { class: 'hit', d: strokes + fd, fill: fd && !strokes ? 'transparent' : 'none', stroke: 'transparent', 'stroke-width': 0.06, 'pointer-events': fd ? 'all' : 'stroke' });
  }
  if (sh.mask && area) {
    g += el('path', { class: 'mask', d: area, fill: '#fff', 'fill-rule': 'evenodd', stroke: 'none' });
    // (on the screen only) a masking region picked or pointed at shows where it is
    if (p.tint && !opts.forPrint) g += el('path', { class: 'maskedge', d: area, fill: 'none', stroke: p.tint, 'stroke-width': 0.008, 'stroke-dasharray': '0.05 0.03' });
  }
  for (const F of asList(sh.fills)) { const d = ringsPath(F); if (d) g += el('path', { class: 'fill', d, fill: ink, 'fill-rule': 'evenodd', stroke: 'none' }); }
  if (sh.hatch) {
    let d = '';
    for (const sg of asList(sh.hatch.segs)) if (sg.length === 4 && finite(...sg)) d += `M${fmt(sg[0])} ${fmt(sg[1])}L${fmt(sg[2])} ${fmt(sg[3])}`;
    if (d) g += el('path', { class: 'hatch', d, fill: 'none', stroke: ink, 'stroke-width': 0.004 });
    let dots = '';
    for (const q of asList(sh.hatch.dots)) if (isPt(q)) dots += `M${fmt(q[0])} ${fmt(q[1])}h0.0001`;
    if (dots) g += el('path', { class: 'dots', d: dots, fill: 'none', stroke: ink, 'stroke-width': 0.012, 'stroke-linecap': 'round' });
  }
  if (strokes) {
    const dash = Array.isArray(sh.dash) && sh.dash.length ? sh.dash.map(fmt).join(' ') : null;
    g += el('path', {
      class: 'stroke', d: strokes, fill: 'none', stroke: ink, 'stroke-width': posNum(sh.w, 0.005), 'stroke-dasharray': dash,
      'stroke-linejoin': 'round', 'stroke-linecap': dash ? 'butt' : 'round',
    });
  }
  for (const t of asList(sh.texts)) {
    if (!isPt(t.p) || !(t.size > 0)) continue;
    const ang = Number(t.ang) || 0;
    const rot = Math.abs(ang) > 0.01 ? `rotate(${fmt(-ang)} ${fmt(t.p[0])} ${fmt(t.p[1])})` : null;
    g += textEl(t.p[0], t.p[1], strOf(t.text), t.size, { 'text-anchor': t.anchor === 'middle' || t.anchor === 'end' ? t.anchor : 'start', fill: ink, transform: rot, 'font-weight': t.bold ? 'bold' : null });
  }
  if (!g) return '';
  // cropped with its view: a plan's crop or a detail view's circle
  const c = sh.clip;
  if (c?.rect && c.rect.length === 4 && finite(...c.rect)) {
    const [x0, y0, x1, y1] = c.rect;
    const cid = `jd-dclip-${fmt(x0)}_${fmt(y0)}_${fmt(x1)}_${fmt(y1)}`;
    defs.add(cid, el('clipPath', { id: cid }, el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0 })));
    g = el('g', { 'clip-path': `url(#${cid})` }, g);
  } else if (c?.circle && finite(c.circle.cx, c.circle.cy, c.circle.r)) {
    const cid = `jd-clip-${fmt(c.circle.cx)}_${fmt(c.circle.cy)}_${fmt(c.circle.r)}`;
    defs.add(cid, el('clipPath', { id: cid }, el('circle', { cx: c.circle.cx, cy: c.circle.cy, r: c.circle.r })));
    g = el('g', { 'clip-path': `url(#${cid})` }, g);
  }
  return `${openG('draft', sh.id, p)}${g}</g>`;
}

// ------------------------------------------------------------------------------------------ frame, title block, heading

/** Bottom of the heading band: views and notes should stay below this on a sheet that has a heading. */
const HEADING_BOTTOM = 1.1;

/** Title block rectangle for a sheet of size {w, h}: 7.5" x 1.6", bottom-right corner inside the border. */
export function titleBlockRect(sheet) {
  const w = posNum(sheet && sheet.w, 17);
  const h = posNum(sheet && sheet.h, 11);
  // a drawing's own title block (0.35.0, titleblock.js) has its own size, kept inside the border
  const own = sheet && sheet.titleBlock && checkLayout(sheet.titleBlock);
  const bw = own ? Math.min(own.w, w - 2 * INSET) : TB_W;
  const bh = own ? Math.min(own.h, h - 2 * INSET - 0.5) : TB_H;
  return { x: r4(w - INSET - bw), y: r4(h - INSET - bh), w: bw, h: bh };
}

/**
 * Free drawing area inside the border, for placing views: the full width above the title block's top edge.
 * It starts below the heading band (y = 1.1) when the sheet has a heading, else at the border (y = 0.375).
 * The strip left of the title block is {@link drawingSideArea}.
 * @param {{w?: number, h?: number, heading?: string}} sheet
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function drawingArea(sheet) {
  const w = posNum(sheet && sheet.w, 17);
  const h = posNum(sheet && sheet.h, 11);
  const tb = titleBlockRect({ w, h, titleBlock: sheet && sheet.titleBlock });
  const top = strOf(sheet && sheet.heading) !== '' ? HEADING_BOTTOM : INSET;
  // (0.64.0) a title strip down the sheet's right side: the drawing area is the paper left of it
  if (tb.h > (h - 2 * INSET) * 0.6 && tb.w < (w - 2 * INSET) * 0.5) return { x: INSET, y: top, w: r4(tb.x - INSET), h: r4(h - INSET - top) };
  return { x: INSET, y: top, w: r4(w - 2 * INSET), h: r4(tb.y - top) };
}

/**
 * The remaining free strip of paper to the LEFT of the title block, directly below {@link drawingArea}
 * (same width as the title block's left edge, from its top edge down to the border).
 * @param {{w?: number, h?: number}} sheet
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function drawingSideArea(sheet) {
  const w = posNum(sheet && sheet.w, 17);
  const h = posNum(sheet && sheet.h, 11);
  const tb = titleBlockRect({ w, h, titleBlock: sheet && sheet.titleBlock });
  return { x: INSET, y: tb.y, w: r4(tb.x - INSET), h: r4(h - INSET - tb.y) };
}

/**
 * The border and the four centre tick arrows of a w x h sheet as data (paper inches, y down): `border` {x, y, w, h}
 * inset 0.375" from the paper edge, and `ticks` [{edge: 'top'|'right'|'bottom'|'left', pts}] - flat filled triangles
 * (0.12" wide, 0.15" long) pointing inward from the middle of each border edge.
 * @param {number} w paper width
 * @param {number} h paper height
 * @returns {{border: {x: number, y: number, w: number, h: number}, ticks: {edge: string, pts: number[]}[]}}
 */
export function frameLayout(w, h) {
  const bw = w - 2 * INSET;
  const bh = h - 2 * INSET;
  const cx = w / 2;
  const cy = h / 2;
  const hw = 0.06;
  const len = 0.15;
  return {
    border: { x: INSET, y: INSET, w: bw, h: bh },
    ticks: [
      { edge: 'top', pts: [cx - hw, INSET, cx + hw, INSET, cx, INSET + len] },
      { edge: 'right', pts: [INSET + bw, cy - hw, INSET + bw, cy + hw, INSET + bw - len, cy] },
      { edge: 'bottom', pts: [cx + hw, INSET + bh, cx - hw, INSET + bh, cx, INSET + bh - len] },
      { edge: 'left', pts: [INSET, cy + hw, INSET, cy - hw, INSET + len, cy] },
    ],
  };
}

/** Border (0.02") with a filled centre tick arrow pointing inward at the middle of each edge. */
function frameSVG(w, h) {
  const F = frameLayout(w, h);
  const tick = (t) =>
    el('polygon', { 'data-kind': 'centertick', 'data-edge': t.edge, points: ptsAttr(t.pts), fill: INK, stroke: 'none' });
  const b = F.border;
  return el(
    'g',
    { 'data-kind': 'frame' },
    el('rect', { 'data-kind': 'border', x: b.x, y: b.y, width: b.w, height: b.h, fill: 'none', stroke: INK, 'stroke-width': 0.02 }) +
      F.ticks.map(tick).join(''),
  );
}

/** Largest font size <= `size` (not below `min`) at which `str` fits `maxW` inches. */
const fitSize = (str, size, maxW, min = 0.07) => Math.max(min, Math.min(size, maxW / (CHAR_W * Math.max(1, Array.from(str).length))));

/**
 * A title block cell as data: grid rectangle, tiny caps label top-left (texts[0]), value line(s) in the rest of the cell
 * (`align` 'center': each line centred, 0.64.0).
 */
function tbCellLayout(label, x, y, w, h, values, size, align) {
  const texts = [{ x: x + 0.04, y: y + 0.08, text: label, size: 0.06 }];
  const lines = (Array.isArray(values) ? values : [values]).map(strOf).filter((v) => v !== '');
  const slot = (h - 0.1) / Math.max(1, lines.length);
  lines.forEach((v, i) => {
    const sz = fitSize(v, Math.min(size, slot * 0.8), w - 0.1);
    const t = { x: align === 'center' ? x + w / 2 : x + 0.06, y: y + 0.1 + slot * (i + 0.5) + 0.36 * sz, text: v, size: sz };
    if (align === 'center') t.anchor = 'middle';
    texts.push(t);
  });
  return { kind: 'cell', label, rect: { x, y, w, h }, texts };
}

/**
 * The title block as data, in drawing order. `tb` is {@link titleBlockRect}, `t` the sheet's `title` fields. Items:
 *   { kind: 'cell', label, rect: {x, y, w, h}, texts: [{x, y, text, size}] }   a labelled field: texts[0] is the tiny caps label
 *                                                                             (size 0.06), the rest are its value lines
 *   { kind: 'logocell', rect }                                                  the empty middle cell the logo sits in
 *   { kind: 'logo', href, x, y, w, h }                                          only when title.logo is set
 *   { kind: 'company', text: {x, y, text, size, anchor: 'middle'} }             only when title.company is set
 *   { kind: 'outline', rect }                                                   the whole block
 * @param {{x: number, y: number, w: number, h: number}} tb
 * @param {object} t
 * @returns {object[]}
 */
export function titleBlockLayout(tb, t, layout = null) {
  const own = layout && checkLayout(layout);
  if (own) return layoutItems(tb, t, own, tbCellLayout, fitSize);
  const lw = 2.2;
  const mw = 2.3;
  const rw = tb.w - lw - mw;
  const x1 = tb.x + lw;
  const x2 = x1 + mw;
  const rh = tb.h / 3;
  const items = [
    tbCellLayout('APPROVED', tb.x, tb.y, lw, rh, t.approved, 0.12),
    tbCellLayout('CHECKED', tb.x, tb.y + rh, lw, rh, t.checked, 0.12),
    tbCellLayout('DRAWN', tb.x, tb.y + 2 * rh, lw, rh, [t.drawn, t.date], 0.12),
    { kind: 'logocell', rect: { x: x1, y: tb.y, w: mw, h: tb.h } },
  ];
  const logo = strOf(t.logo);
  if (logo !== '') items.push({ kind: 'logo', href: logo, x: x1 + 0.1, y: tb.y + 0.08, w: mw - 0.2, h: tb.h - 0.44 });
  const company = strOf(t.company);
  if (company !== '') {
    const text = { x: x1 + mw / 2, y: tb.y + tb.h - 0.12, text: company, size: fitSize(company, 0.1, mw - 0.1), anchor: 'middle' };
    items.push({ kind: 'company', text });
  }
  const heights = [0.25, 0.3125, 0.21875, 0.21875].map((f) => f * tb.h);
  const tops = [tb.y, tb.y + heights[0], tb.y + heights[0] + heights[1], tb.y + heights[0] + heights[1] + heights[2]];
  items.push(tbCellLayout('PROJECT', x2, tops[0], rw, heights[0], t.project, 0.13));
  items.push(tbCellLayout('TITLE', x2, tops[1], rw, heights[1], t.title, 0.16));
  let x = x2;
  for (const [label, key, f] of [['SIZE', 'size', 1 / 6], ['CODE', 'code', 7 / 30], ['DWG NO', 'dwgNo', 13 / 30], ['REV', 'rev', 1 / 6]]) {
    items.push(tbCellLayout(label, x, tops[2], rw * f, heights[2], t[key], 0.12));
    x += rw * f;
  }
  x = x2;
  for (const [label, key, f] of [['SCALE', 'scale', 0.4], ['WEIGHT', 'weight', 1 / 3], ['SHEET', 'sheet', 4 / 15]]) {
    items.push(tbCellLayout(label, x, tops[3], rw * f, heights[3], t[key], 0.12));
    x += rw * f;
  }
  items.push({ kind: 'outline', rect: { x: tb.x, y: tb.y, w: tb.w, h: tb.h } });
  return items;
}

/** The title block in `<g data-kind="titleblock">`: left APPROVED/CHECKED/DRAWN, middle logo + company, right fields. */
function titleBlockSVG(tb, t, layout = null) {
  let s = '';
  for (const it of titleBlockLayout(tb, t, layout)) {
    const r = it.rect;
    if (it.kind === 'cell') {
      let c = el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: INK, 'stroke-width': 0.008 });
      for (const tx of it.texts) c += textEl(tx.x, tx.y, tx.text, tx.size, { fill: INK, 'text-anchor': tx.anchor === 'middle' ? 'middle' : null });
      s += el('g', { 'data-field': it.label }, c);
    } else if (it.kind === 'grid') {
      // (0.64.0) a shop drawing's block drawn whole: trade coordination, notes, revisions, key plan, disclaimer
      let c = el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: INK, 'stroke-width': 0.008 });
      for (const l of it.lines) c += lineEl(l[0], l[1], l[2], l[3], { stroke: INK, 'stroke-width': 0.006 });
      for (const pl of it.polys || []) c += el('polyline', { points: ptsAttr(pl), fill: 'none', stroke: INK, 'stroke-width': 0.003, 'stroke-linejoin': 'round' });
      for (const l of it.bold || []) c += lineEl(l[0], l[1], l[2], l[3], { stroke: INK, 'stroke-width': 0.014 });
      for (const tx of it.texts) {
        c += textEl(tx.x, tx.y, tx.text, tx.size, {
          fill: INK, 'text-anchor': tx.anchor === 'middle' ? 'middle' : null, 'font-weight': tx.bold ? 'bold' : null,
          transform: tx.angle ? `rotate(${fmt(tx.angle)} ${fmt(tx.x)} ${fmt(tx.y)})` : null,
        });
      }
      s += el('g', { 'data-field': it.field }, c);
    } else if (it.kind === 'logocell') {
      s += el('rect', { class: 'logocell', x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: INK, 'stroke-width': 0.008 });
    } else if (it.kind === 'logo') {
      s += el('image', { href: it.href, x: it.x, y: it.y, width: it.w, height: it.h, preserveAspectRatio: 'xMidYMid meet' });
    } else if (it.kind === 'company') {
      s += textEl(it.text.x, it.text.y, it.text.text, it.text.size, { 'text-anchor': it.text.anchor, fill: INK });
    } else if (it.kind === 'outline') {
      s += el('rect', { class: 'outline', x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: INK, 'stroke-width': 0.014 });
    }
  }
  return el('g', { 'data-kind': 'titleblock' }, s);
}

/**
 * The sheet heading as data: bold text centred on the paper at baseline y = 0.85", `size` 0.28" unless the text would overrun
 * the border (width estimated at 0.6 x size per character), and its underline [x1, y1, x2, y2] 0.05" below the baseline.
 * Null when the heading is empty.
 * @param {number} w paper width
 * @param {string} heading
 * @returns {{text: string, x: number, y: number, size: number, underline: number[]}|null}
 */
export function headingLayout(w, heading) {
  const text = strOf(heading);
  if (text === '') return null;
  const chars = Array.from(text).length;
  const size = Math.min(0.28, (w - 2 * INSET - 0.5) / (0.6 * chars)); // 0.28" unless the text would overrun the border
  const half = (0.6 * size * chars) / 2;
  const y = 0.85;
  return { text, x: w / 2, y, size, underline: [w / 2 - half, y + 0.05, w / 2 + half, y + 0.05] };
}

/** Large centred bold heading near the top, underlined with an explicit line. */
function headingSVG(w, heading) {
  const H = headingLayout(w, heading);
  if (!H) return '';
  const u = H.underline;
  return el(
    'g',
    { 'data-kind': 'heading' },
    textEl(H.x, H.y, H.text, H.size, { 'text-anchor': 'middle', 'font-weight': 'bold', fill: INK }) +
      lineEl(u[0], u[1], u[2], u[3], { class: 'underline', stroke: INK, 'stroke-width': 0.014 }),
  );
}

// ------------------------------------------------------------------------------------------ the sheet

const asList = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/**
 * Render one drawing sheet as a complete SVG string (`width="17in" height="11in" viewBox="0 0 17 11"` for ANSI B).
 * All coordinates are paper inches, origin top-left, y down.
 *
 * sheet = { w, h, heading, title, views, marks, dims, notes, balloons, tables }
 *   heading   large centred underlined bold heading (repeat it on every sheet); '' = none
 *   title     { project, title, approved, checked, drawn, date, size, code, dwgNo, rev, scale, weight, sheet, company, logo }
 *   views     [{ id, label, sublabel, labelAt: [x, y], clip: null | {cx, cy, r},
 *                curves: { visible, hidden, tangent, bend: Polyline[], hatch: Polygon[] } }]   (flat [x0, y0, x1, y1, ...])
 *   marks     optional; each is its own `<g data-kind="mark">`, drawn after the views and before tables / dims / notes / balloons:
 *             { id, kind: 'section', a: [x, y], b: [x, y], dir: [dx, dy], label }   cutting-plane line of a SECTION view: thin chain
 *                 line a -> b (0.012", dash 0.6 0.08 0.1 0.08), a heavy solid stretch 0.3" long (0.028") running inwards from each end,
 *                 and at EACH end E an arrow along the viewing direction `dir`: a 0.014" shaft from E to E + dir * 0.4 ending in a filled
 *                 arrowhead (0.16" long, 0.05" half-width, tip at E + dir * 0.4). `dir` is normalised and reduced to its part
 *                 perpendicular to a -> b (a `dir` along the line is degenerate). `label` (bold, 0.22", never rotated) is centred at
 *                 E + dir * 0.62, just beyond the arrowhead, at both ends
 *             { id, kind: 'detail', cx, cy, r, label, at?: [x, y] }   detail-view boundary on the parent view: circle (0.012", dash
 *                 0.25 0.06 0.06 0.06, no fill) and its bold 0.22" letter centred at `at`, else outside the circle, upper right, at
 *                 (cx + 0.7071 r + 0.18, cy - 0.7071 r - 0.08)
 *             { id, kind: 'centermark', cx, cy, size: 0.25 }   a + cross of two `size` long lines (0.007")
 *             { id, kind: 'centerline', a: [x, y], b: [x, y] }   chain line (0.007", dash 0.5 0.06 0.1 0.06)
 *             A degenerate mark (a == b, a zero `dir`, r <= 0, non-finite numbers, unknown kind) draws nothing.
 *   dims      [{ id, kind: 'linear', orient: 'h'|'v'|'aligned', a, b, at, text } |
 *               { id, kind: 'diameter'|'radius', c, r, at, text } | { id, kind: 'angular', c, a, b, at, text }]
 *             text = string | { prefix, whole, num, den, suffix }   (see dimtext.js; fractions are stacked)
 *   notes     [{ id, x, y, text, leader: null | [x, y], color: '#000' | '#d00000', size: 0.125, align: 'start' | 'middle' }]
 *   balloons  [{ id, x, y, r: 0.18, text, leader: [x, y] }]
 *   tables    [{ id, x, y, title, columns: [{ key, label, w, align }], rows: [{ [key]: value }], rowH: 0.22 }]   (x, y = top-left)
 *   clouds    [{ id, pts: [[x, y]], rev, tag: [x, y] | null }]   (0.67.0) revision clouds: scallops round the outline pts, a
 *             delta holding rev off the corner tag (none without one)
 * Unknown or non-finite items are skipped rather than drawn wrong.
 *
 * @param {object} sheet
 * @param {{selected?: string[], hover?: string, forPrint?: boolean}} [opts]
 *   selected: ids drawn selected (class `sel`, #1f7ac0); hover: id drawn hovered (class `hov`, #2f8fd8 at 0.7 opacity);
 *   forPrint: no selection / hover styling and no hit rectangles.
 * @returns {string}
 */
export function renderSheetSVG(sheet, opts = {}) {
  if (!sheet || typeof sheet !== 'object') throw new TypeError('renderSheetSVG: sheet must be an object');
  const w = sheet.w === undefined ? 17 : sheet.w;
  const h = sheet.h === undefined ? 11 : sheet.h;
  const ok = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
  if (!ok(w) || !ok(h)) throw new RangeError('renderSheetSVG: sheet.w and sheet.h must be positive numbers');
  const o = opts || {};
  const paint = makePaint(o);
  const defs = makeDefs();
  defs.add('jd-hatch', hatchPattern('jd-hatch', INK));
  let body = el('rect', { 'data-kind': 'paper', x: 0, y: 0, width: w, height: h, fill: '#fff' });
  body += frameSVG(w, h) + titleBlockSVG(titleBlockRect({ w, h, titleBlock: sheet.titleBlock }), sheet.title || {}, sheet.titleBlock) + headingSVG(w, sheet.heading);
  for (const v of asList(sheet.views)) body += viewGroup(v, paint(v.id), o, defs);
  // (0.72.0) drafting: masking regions over the views (under their labels), the rest over the labels
  const drafts = asList(sheet.drafts);
  for (const dr of drafts) if (dr.mask) body += draftGroup(dr, paint(dr.id), o, defs);
  // (0.65.0) a duct plan's labels over every view
  for (const v of asList(sheet.views)) for (const L of asList(v.plabels)) body += plabelGroup(L, v.id, paint(`pl~${v.id}~${L.id}`), o);
  for (const dr of drafts) if (!dr.mask) body += draftGroup(dr, paint(dr.id), o, defs);
  for (const m of asList(sheet.marks)) body += markGroup(m, paint(m.id), o);
  for (const t of asList(sheet.tables)) body += tableGroup(t, paint(t.id), o);
  // (0.67.0) revision clouds over the plan and its labels
  for (const c of asList(sheet.clouds)) body += cloudGroup(c, paint(c.id), o);
  for (const d of asList(sheet.dims)) body += dimGroup(d, paint(d.id), o);
  // --- 0.113.0 c115d --- the shop symbols (shopsyms.js prims): a frame, datum, weld ... picks as its record; a view's break
  // lines and trails as the view; a hole table's tags as the table
  for (const sy of asList(sheet.syms)) {
    const owner = sy.owner || sy.id;
    const p = paint(owner);
    const hits = !o.forPrint ? (sy.hits || []).map((b) => hitRect(b)).join('') : '';
    body += `${openG(sy.owner ? (sy.kind === 'holetags' ? 'table' : 'view') : 'dim', owner, p, { 'data-sym': sy.kind })}${hits}${primsSVG(sy.prims || [], p.ink, W_DIM)}</g>`;
  }
  for (const n of asList(sheet.notes)) body += noteGroup(n, paint(n.id), o);
  for (const b of asList(sheet.balloons)) body += balloonGroup(b, paint(b.id), o);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(w)}in" height="${fmt(h)}in" viewBox="0 0 ${fmt(w)} ${fmt(h)}">` +
    `${defs.xml()}<g font-family="${FONT}">${body}</g></svg>`
  );
}
