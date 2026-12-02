// Drawing data model (pure: no DOM, no app): view orientations and the frames of projected / section views
// (third-angle ANSI by default), drawing scales in ratio and architectural form, view <-> paper transforms, dimension
// measurement and text, title block fields, sheet bookkeeping, and the assembly of the sheet model that render.js
// (SVG) and dxf.js (DXF) draw, from the stored drawing plus the view geometry computed by the kernel.
//
// Coordinates: VIEW coordinates are model inches on the view plane (u = screen right, v = screen up);
// PAPER coordinates are sheet inches, origin top-left, y down. A view maps its projected centre `c` to its paper
// position `at` at scale `s` (paper inches per model inch): x = at.x + s (u - c.u), y = at.y - s (v - c.v).
import { dimText, angleText, parseDimText, partsToString } from './dimtext.js';
import { drawingArea, titleBlockRect, layoutDim, layoutMark, tableSize, PLAN_CURVES } from './render.js';
import { hasField } from './titleblock.js';
import { constructionTable, legendTable, pieceListTable, changesTableOf, hangerTable } from './shoptables.js';
import { draftShape, paperFrame, LINE_STYLES, draftElems } from './draft.js';
import { spotLines } from './spots.js';
import { breakDims } from './dimbreak.js';
import { autoTextSides, chainTerms, spreadOrdinates } from './dimplace.js'; // 0.118.0 c118d, c118y
import { sectionFrame } from './ductsection.js';
// --- 0.113.0 c115d --- auxiliary / break / crop / exploded views, the shop symbols, tolerances, hole tables, fields
import { auxFrame, auxSlide, viewXform } from './viewmods.js';
import { isSym } from './shopsyms.js';
import { sheetSymbols, viewExtras, withTol, arcEnds, holeTableOut } from './symsheet.js';
import { fillFields } from './fields.js';
import { hiddenAnnots } from './viewhide.js';
import { cutLine, detailLetterAt } from './marksplace.js'; // 0.118.0 c118y
import { DEFAULT_STYLE } from './letters.js';

// ------------------------------------------------------------------ small vector helpers
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0]; };
export const V3 = { add, sub, mul, dot, cross, len, norm };

// ------------------------------------------------------------------ sheets
/**
 * Sheet sizes (landscape, inches). The shop standard is ANSI B; shop drawings go on the big ones (0.64.0: ARCH D, E1
 * and E, ANSI E - a duct plan at 1/4" on 36 x 48). `name` is what the title block's SIZE says.
 */
export const SHEET_SIZES = {
  A: { w: 11, h: 8.5, label: 'ANSI A (11 x 8.5)', name: 'A' },
  B: { w: 17, h: 11, label: 'ANSI B (17 x 11)', name: 'B' },
  C: { w: 22, h: 17, label: 'ANSI C (22 x 17)', name: 'C' },
  D: { w: 34, h: 22, label: 'ANSI D (34 x 22)', name: 'D' },
  E: { w: 44, h: 34, label: 'ANSI E (44 x 34)', name: 'E' },
  'ARCH-D': { w: 36, h: 24, label: 'ARCH D (36 x 24)', name: 'ARCH D' },
  'ARCH-E1': { w: 42, h: 30, label: 'ARCH E1 (42 x 30)', name: 'ARCH E1' },
  'ARCH-E': { w: 48, h: 36, label: 'ARCH E (48 x 36)', name: 'ARCH E' },
};

/** A sheet's paper, w x h inches, for its size and its way up (portrait stands the landscape sheet on its end). */
export function sheetDims(size = 'B', orient = 'landscape') {
  const sz = SHEET_SIZES[size] || SHEET_SIZES.B;
  return orient === 'portrait' ? { w: sz.h, h: sz.w } : { w: sz.w, h: sz.h };
}

/** The title block's SIZE for a drawing: its size's name ("ARCH E"). */
export const sizeName = (size) => SHEET_SIZES[size]?.name || String(size || 'B');

// ------------------------------------------------------------------ orientations
const S3 = 1 / Math.sqrt(3), S2 = 1 / Math.sqrt(2);
/** Base view orientations (Z-up world). dir = toward the viewer, x = screen right. */
export const ORIENTS = {
  front: { label: 'Front', title: 'FRONT VIEW', dir: [0, -1, 0], x: [1, 0, 0] },
  top: { label: 'Top', title: 'TOP VIEW', dir: [0, 0, 1], x: [1, 0, 0] },
  right: { label: 'Right', title: 'SIDE VIEW', dir: [1, 0, 0], x: [0, 1, 0] },
  back: { label: 'Back', title: 'BACK VIEW', dir: [0, 1, 0], x: [-1, 0, 0] },
  left: { label: 'Left', title: 'LEFT SIDE VIEW', dir: [-1, 0, 0], x: [0, -1, 0] },
  bottom: { label: 'Bottom', title: 'BOTTOM VIEW', dir: [0, 0, -1], x: [1, 0, 0] },
  'iso-tr': { label: 'Iso Top Right', title: 'ISO VIEW', dir: [S3, -S3, S3], x: [S2, S2, 0], iso: true },
  'iso-tl': { label: 'Iso Top Left', title: 'ISO VIEW', dir: [-S3, -S3, S3], x: [S2, -S2, 0], iso: true },
  'iso-br': { label: 'Iso Bottom Right', title: 'ISO VIEW', dir: [S3, -S3, -S3], x: [S2, S2, 0], iso: true },
  'iso-bl': { label: 'Iso Bottom Left', title: 'ISO VIEW', dir: [-S3, -S3, -S3], x: [S2, -S2, 0], iso: true },
};

/** Orthonormal frame {d, x, y} (d toward the viewer, x screen right, y = d x x screen up). */
export function frameOf(dir, xDir) {
  const d = norm(dir);
  let x = sub(xDir, mul(d, dot(xDir, d)));
  if (len(x) < 1e-9) x = cross(Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], d);
  x = norm(x);
  return { d, x, y: cross(d, x) };
}

/** Is a frame looking straight along a principal axis (an orthographic view whose lengths measure true)? */
export const isAxisFrame = (fr) => [0, 1, 2].some((i) => Math.abs(Math.abs(fr.d[i]) - 1) < 1e-6);

/** Projected view placements relative to the parent (third angle: the view goes on the side it looks from). */
export const PROJ_SIDES = ['right', 'left', 'top', 'bottom', 'iso-tr', 'iso-tl', 'iso-br', 'iso-bl'];

/**
 * Frame of a projected view placed on `side` of a parent with frame P. Third-angle (ANSI): the view placed to the
 * right looks at the parent from its right side. First-angle mirrors the placement.
 */
export function projectedFrame(P, side, angle = 'third') {
  const k = angle === 'first' ? -1 : 1;
  const frameFrom = (toward, up) => {
    const d = norm(toward);
    const x = norm(cross(up, d));
    return { d, x, y: cross(d, x) };
  };
  switch (side) {
    case 'right': return frameFrom(mul(P.x, k), P.y);
    case 'left': return frameFrom(mul(P.x, -k), P.y);
    case 'top': { const d = mul(P.y, k); return { d, x: P.x, y: cross(d, P.x) }; }
    case 'bottom': { const d = mul(P.y, -k); return { d, x: P.x, y: cross(d, P.x) }; }
    default: {
      const sx = side.endsWith('r') ? k : -k;
      const sy = side.includes('-t') ? k : -k;
      const d = norm(add(add(mul(P.x, sx), mul(P.y, sy)), P.d));
      // keep the parent's up: screen right = up x toward
      let x = cross(P.y, d);
      if (len(x) < 1e-9) x = P.x;
      x = norm(x);
      return { d, x, y: cross(d, x) };
    }
  }
}

/** Placement side of a projected view from the cursor offset (paper, y down) relative to the parent's centre. */
export function sideFromOffset(dx, dy) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < 1e-9 && ay < 1e-9) return 'right';
  if (ax > 2 * ay) return dx > 0 ? 'right' : 'left';
  if (ay > 2 * ax) return dy < 0 ? 'top' : 'bottom';
  return `iso-${dy < 0 ? 't' : 'b'}${dx > 0 ? 'r' : 'l'}`;
}

/** Default label of a projected view. */
export function sideTitle(side) {
  return { right: 'SIDE VIEW', left: 'LEFT SIDE VIEW', top: 'TOP VIEW', bottom: 'BOTTOM VIEW' }[side] || 'ISO VIEW';
}

/**
 * The title of a model view from where it looks from: FRONT, TOP, SIDE (right), BACK, LEFT SIDE or BOTTOM VIEW; ISO
 * VIEW when it is not square to the model. A view projected to the right of a SIDE VIEW looks from the back, so it is
 * the BACK VIEW (named by its side alone, it was a second SIDE VIEW).
 */
export function titleForDir(d) {
  if (!d) return 'ISO VIEW';
  for (const o of Object.values(ORIENTS)) if (!o.iso && dot(norm(o.dir), norm(d)) > 0.9999) return o.title;
  return 'ISO VIEW';
}

/** A projected view's title from its frame on the sheet (its side's title when the frame cannot be worked out). */
export function projectedTitle(sheet, view, angle = 'third') {
  if (String(view.side).startsWith('iso')) return 'ISO VIEW';
  const fr = viewFrame(sheet, view, angle);
  return fr ? titleForDir(fr.d) : sideTitle(view.side);
}

/**
 * Section view frame and cutting plane from a section line a -> b drawn in the parent (view coords) and a point
 * `toward` (view coords) on the side the section view is placed / looked from. Material on that side is removed.
 * Returns {frame, plane: {o, n}} (world), or null for a degenerate line.
 */
export function sectionGeometry(P, a, b, toward) {
  const A = add(mul(P.x, a[0]), mul(P.y, a[1]));
  const t = add(mul(P.x, b[0] - a[0]), mul(P.y, b[1] - a[1]));
  if (len(t) < 1e-9) return null;
  let n = norm(cross(t, P.d));
  const S = add(mul(P.x, toward[0]), mul(P.y, toward[1]));
  if (dot(n, sub(S, A)) < 0) n = mul(n, -1);
  const tu = norm(t);
  let frame;
  if (Math.abs(dot(tu, P.y)) >= Math.abs(dot(tu, P.x))) {
    const up = dot(tu, P.y) >= 0 ? tu : mul(tu, -1);
    frame = { d: n, x: norm(cross(up, n)), y: up };
  } else {
    const right = dot(tu, P.x) >= 0 ? tu : mul(tu, -1);
    frame = { d: n, x: right, y: cross(n, right) };
  }
  // the plane passes through the line; any depth along P.d is on it
  return { frame, plane: { o: A, n } };
}

// ------------------------------------------------------------------ scales
/** Ratio scales (paper / model). */
export const RATIO_SCALES = [4, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 6, 1 / 8, 1 / 10, 1 / 12, 1 / 14, 1 / 16, 1 / 20, 1 / 24, 1 / 25,
  1 / 30, 1 / 32, 1 / 40, 1 / 48, 1 / 50, 1 / 60, 1 / 64, 1 / 80, 1 / 96, 1 / 100, 1 / 120, 1 / 128];
/** Architectural scales as paper inches per foot (the shop's sets use 6", 4", 1-1/2", 3/4", 1-3/4", 7/16", 5/32", 3/16"). */
export const ARCH_SCALES = [12, 6, 4, 3, 2, 1.75, 1.5, 1, 3 / 4, 1 / 2, 7 / 16, 3 / 8, 1 / 4, 3 / 16, 5 / 32, 1 / 8, 3 / 32, 1 / 16];

/** Scales offered for a form, largest first (paper / model). */
export const scaleList = (form = 'ratio') => (form === 'arch' ? ARCH_SCALES.map((a) => a / 12) : RATIO_SCALES.slice());

function fracInch(v) {
  const n = Math.round(v * 64);
  const whole = Math.floor(n / 64);
  let num = n - whole * 64, den = 64;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  if (!num) return String(whole);
  return whole ? `${whole}-${num}/${den}` : `${num}/${den}`;
}

/** Scale text: ratio `1:12` (`2:1` when enlarged) or architectural `3/4" = 1'-0"`. */
export function formatScale(s, form = 'ratio') {
  if (!(s > 0) || !Number.isFinite(s)) return '';
  if (form === 'arch') return `${fracInch(s * 12)}" = 1'-0"`;
  if (s >= 1) {
    const k = s;
    return Math.abs(k - Math.round(k)) < 1e-6 ? `${Math.round(k)}:1` : `${Number(k.toFixed(3))}:1`;
  }
  const n = 1 / s;
  return Math.abs(n - Math.round(n)) < 1e-6 ? `1:${Math.round(n)}` : `1:${Number(n.toFixed(3))}`;
}

/** Parse `1:12`, `1/12`, `2:1`, `3/4" = 1'-0"`, `1-1/2"=1'`, `1 1/2" = 1'-0"` or a plain factor `0.0625`. null if unreadable. */
export function parseScale(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  let m = /^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (m) { const s = Number(m[1]) / Number(m[2]); return s > 0 && Number.isFinite(s) ? s : null; }
  m = /^([\d\s./-]+?)\s*(?:"|in)?\s*=\s*1\s*'(?:\s*-?\s*0\s*"?)?$/i.exec(t);
  if (m) {
    const a = parseInchText(m[1]);
    return a > 0 ? a / 12 : null;
  }
  const v = Number(t);
  return v > 0 && Number.isFinite(v) ? v : null;
}

function parseInchText(s) {
  const t = s.trim().replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
  let total = 0;
  for (const part of t.split(' ')) {
    const f = /^(\d+)\/(\d+)$/.exec(part);
    if (f) { if (Number(f[2]) === 0) return NaN; total += Number(f[1]) / Number(f[2]); continue; }
    const v = Number(part);
    if (!Number.isFinite(v)) return NaN;
    total += v;
  }
  return total;
}

/** Largest listed scale at which a model extent (w x h, model inches) fits a paper box (w x h, paper inches). */
export function fitScale(model, paper, form = 'ratio') {
  const list = scaleList(form);
  const [mw, mh] = model;
  for (const s of list) if (mw * s <= paper[0] + 1e-9 && mh * s <= paper[1] + 1e-9) return s;
  return list[list.length - 1];
}

/** The listed scale nearest to (and not above) `s`, for detail views (2x the parent, snapped). */
export function snapScale(s, form = 'ratio') {
  const list = scaleList(form);
  for (const x of list) if (x <= s * (1 + 1e-6)) return x;
  return list[list.length - 1];
}

// ------------------------------------------------------------------ transforms
/** View <-> paper mapping of a view whose projected centre `c` sits at paper `at`, scale `s`. */
export function xform(at, c, s) {
  return {
    at, c, s,
    P: (p) => [at[0] + s * (p[0] - c[0]), at[1] - s * (p[1] - c[1])],
    U: (q) => [c[0] + (q[0] - at[0]) / s, c[1] - (q[1] - at[1]) / s],
  };
}

/** Map flat polylines [u, v, ...] through a view transform, optionally keeping only those touching a box. */
export function mapPolys(list, X, box = null) {
  // --- 0.113.0 c115d --- a view with breaks or a crop maps (and cuts) its own lines (viewmods.js viewXform)
  if (X.map) return X.map(list, box);
  const out = [];
  const { at, c, s } = X;
  for (const pl of list || []) {
    const q = new Array(pl.length);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k + 1 < pl.length; k += 2) {
      const x = at[0] + s * (pl[k] - c[0]), y = at[1] - s * (pl[k + 1] - c[1]);
      q[k] = x; q[k + 1] = y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (box && (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3])) continue;
    out.push(q);
  }
  return out;
}

// ------------------------------------------------------------------ letters, names
// (c119w) nextLetter and DEFAULT_STYLE live in letters.js (a design's drawings are combined without this file)
export { nextLetter, DEFAULT_STYLE } from './letters.js';

/** Today as the shop writes it in DRAWN: M/D/YYYY. */
export function today(d = new Date()) { return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`; }

let seq = 0;
export const did = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// ------------------------------------------------------------------ drawing records

/**
 * Dimension precision, (Preferences > Drawing, a drawing's Document Settings, a dimension's own dialog):
 * Linear Precision as fractions of an inch 1/2 .. 1/128 (the denominator is stored: style.denom, a dimension's denom), Angular
 * Precision as decimal places of a degree 0 .. 8 (style.angDecimals, a dimension's decimals), shown 0, 0.1, 0.12 .. 0.12345678.
 */
export const LINEAR_PRECISIONS = [2, 4, 8, 16, 32, 64, 128];
export const ANGULAR_PRECISIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const linearPrecisionText = (denom) => `1/${denom}`;
export const angularPrecisionText = (places) => (places > 0 ? `0.${'12345678'.slice(0, places)}` : '0');

/** A new drawing record (stored in doc.data.drawings). */
export function newDrawing({ name = 'Drawing 1', bodies = null, project = '', title = '', heading = null, size = 'B', orient = 'landscape', style = {}, drawn = '' } = {}) {
  const sz = sheetDims(SHEET_SIZES[size] ? size : 'B', orient);
  return {
    id: did('dwg'), name, size: SHEET_SIZES[size] ? size : 'B', ...(orient === 'portrait' ? { orient } : {}), w: sz.w, h: sz.h, bodies,
    style: { ...DEFAULT_STYLE, ...style },
    heading: heading ?? headingOf(project, title),
    title: newTitle({ project, title, drawn }),
    sheets: [newSheet(1)],
  };
}

/** A title block's fields as a new drawing (or a part's new sheet) starts them. */
export function newTitle({ project = '', title = '', drawn = '' } = {}) {
  return { project, title, approved: '', checked: '', drawn, date: today(), code: '', dwgNo: '', rev: '', weight: '', company: null, logo: null, scale: null };
}

/** The heading a project and title make when none is written: PROJECT TITLE in capitals. */
export function headingOf(project = '', title = '') {
  const P = String(project || '').trim(), T = String(title || '').trim();
  // (0.118.0 c118v) a title that already starts with the project ("P1 SKID 03" for project P1) is not given it twice
  if (P && T && (T.toUpperCase() === P.toUpperCase() || T.toUpperCase().startsWith(`${P.toUpperCase()} `))) return T.toUpperCase();
  return [P, T].filter(Boolean).join(' ').toUpperCase();
}

export function newSheet(n) {
  return { id: did('sh'), name: `Sheet ${n}`, views: [], marks: [], dims: [], notes: [], balloons: [], tables: [], scale: null };
}

/** Find a view (and its sheet) by id. */
export function findView(drawing, id) {
  for (const sh of drawing.sheets) { const v = sh.views.find((x) => x.id === id); if (v) return { view: v, sheet: sh }; }
  return null;
}

/** Views that depend on a view (projected, section, detail children), recursively. */
export function dependents(sheet, id) {
  const out = [];
  const walk = (pid) => {
    for (const v of sheet.views) if (v.parent === pid && !out.includes(v)) { out.push(v); walk(v.id); }
  };
  walk(id);
  return out;
}

/** Frame of a view (recursively through its parents). Returns null when a parent is missing. */
export function viewFrame(sheet, view, angle = 'third', depth = 0) {
  if (depth > 20) return null;
  if (view.type === 'base') {
    if (view.dir && view.x) return frameOf(view.dir, view.x);
    const o = ORIENTS[view.orient] || ORIENTS.front;
    return frameOf(o.dir, o.x);
  }
  if (view.type === 'flat' || view.type === 'blank' || view.type === 'plan') return { d: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] };
  const parent = sheet.views.find((v) => v.id === view.parent);
  if (!parent) return null;
  const P = viewFrame(sheet, parent, angle, depth + 1);
  if (!P) return null;
  if (view.type === 'projected') return projectedFrame(P, view.side, angle);
  if (view.type === 'section') return sectionGeometry(P, view.section.a, view.section.b, view.section.toward)?.frame || null;
  if (view.type === 'detail') return P;
  // --- 0.113.0 c115d --- an auxiliary view looks square at the edge it was projected from
  if (view.type === 'aux') return auxFrame(P, view.aux);
  return null;
}

/**
 * Projected centre (view coordinates) that a view maps to its paper position. Model views pin a 3D point (ref3, the
 * base view's bounding box centre when it was placed; projected and section views share their base view's), so a
 * design change leaves unchanged geometry where it was on the sheet and aligned views stay aligned; flat views pin
 * their 2D centre (ref2). Falls back to the current bounding box centre.
 */
export function viewCenter(sheet, view, data) {
  if (!data) return null;
  // (0.92.0) a duct section pins its 2D centre as a duct plan does
  if (view.type === 'flat' || view.type === 'blank' || view.type === 'plan' || view.type === 'ductsection') return view.ref2 || data.center;
  let root = view;
  for (let i = 0; i < 20 && root && (root.type === 'projected' || root.type === 'section' || root.type === 'aux'); i++) root = sheet.views.find((v) => v.id === root.parent);
  const r = root?.ref3;
  const f = data.frame;
  if (r && f) return [r[0] * f.x[0] + r[1] * f.x[1] + r[2] * f.x[2], r[0] * f.y[0] + r[1] * f.y[1] + r[2] * f.y[2]];
  return data.center;
}

/** Effective scale of a view: projected and section views follow their parent's scale. */
export function scaleOf(sheet, view, depth = 0) {
  // (0.118.0 c118v) an auxiliary view may have a scale of its own (drawing_layout edit_view, drawing_symbols aux_view
  // scale, its Edit window); without one it follows its parent's
  // (0.118.0 c118y) a section view too (drawing_layout add_view / edit_view scale, its Edit window's Scale)
  if ((view.type === 'projected' || ((view.type === 'section' || view.type === 'aux') && !(view.scale > 0))) && depth < 20) {
    const p = sheet.views.find((v) => v.id === view.parent);
    if (p) return scaleOf(sheet, p, depth + 1);
  }
  return view.scale || 1;
}

/** Effective line style of a view: its own, else (projected views) the parent's; iso and section views default to visible edges. */
export function styleOf(sheet, view, depth = 0) {
  if (view.style) return view.style;
  if ((view.type === 'projected' || view.type === 'aux') && depth < 20) {
    if (String(view.side || '').startsWith('iso')) return 'visible';
    const p = sheet.views.find((v) => v.id === view.parent);
    if (p) return styleOf(sheet, p, depth + 1);
  }
  if (view.type === 'base' && ORIENTS[view.orient]?.iso) return 'visible';
  if (view.type === 'base') return 'hidden';
  return 'visible';
}

/** Is the view aligned to its parent (moves only along one axis)? 'x' (same paper y), 'y' (same paper x) or null. */
export function alignAxis(view) {
  // --- 0.113.0 c115d --- an auxiliary view slides along its projection line: 'x' / 'y', or { dir } (paper, unit)
  if (view.type === 'aux') {
    const d = auxSlide(view);
    if (!d) return null;
    if (Math.abs(d[1]) < 1e-9) return 'x';
    if (Math.abs(d[0]) < 1e-9) return 'y';
    return { dir: d };
  }
  if (view.type === 'projected') {
    if (view.side === 'right' || view.side === 'left') return 'x';
    if (view.side === 'top' || view.side === 'bottom') return 'y';
    return null;
  }
  if (view.type === 'section' && view.section) {
    // (0.118.0 c118y) a section put off its projection line (offLine: drawing_layout at_paper, Edit View's In line
    // with parent off) moves freely, as a detail view does
    if (view.offLine) return null;
    const { a, b } = view.section;
    const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
    if (dx < 1e-9 * (1 + dy)) return 'x';           // vertical line in the parent -> view sits left/right
    if (dy < 1e-9 * (1 + dx)) return 'y';           // horizontal line -> above/below
    return null;
  }
  return null;
}

// ------------------------------------------------------------------ dimensions
/** Text parts of a length dimension in a drawing's style (prefix Ø / R, suffix TYP ...). */
export function lengthText(value, style = DEFAULT_STYLE, { prefix = '', denom = null, styleOverride = null, suffix = '' } = {}) {
  const parts = dimText(value, { denom: denom || style.denom || 16, style: styleOverride || style.dim || 'bare', prefix });
  if (suffix) parts.suffix = `${parts.suffix}${suffix}`;
  return parts;
}

/** Angle between two 2D rays from c (degrees, 0..180). */
export function angleBetween(c, a, b) {
  const u = [a[0] - c[0], a[1] - c[1]], w = [b[0] - c[0], b[1] - c[1]];
  const lu = Math.hypot(...u), lw = Math.hypot(...w);
  if (lu < 1e-12 || lw < 1e-12) return NaN;
  const cs = Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (lu * lw)));
  return Math.acos(cs) * 180 / Math.PI;
}

/** Intersection of lines p1->p2 and p3->p4 (2D), or null when parallel. */
export function lineIntersect(p1, p2, p3, p4) {
  const d1 = [p2[0] - p1[0], p2[1] - p1[1]], d2 = [p4[0] - p3[0], p4[1] - p3[1]];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12 * Math.hypot(...d1) * Math.hypot(...d2)) return null;
  const t = ((p3[0] - p1[0]) * d2[1] - (p3[1] - p1[1]) * d2[0]) / den;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

/**
 * Measured value of a dimension from its resolved anchor points (view coordinates, model inches):
 * linear h/v/aligned -> length; diameter -> 2r; radius -> r; angular -> degrees. NaN when not measurable.
 */
export function measureDim(dim, pts) {
  const { a, b } = pts;
  switch (dim.kind) {
    case 'linear':
      if (!a || !b) return NaN;
      if (dim.orient === 'h') return Math.abs(b[0] - a[0]);
      if (dim.orient === 'v') return Math.abs(b[1] - a[1]);
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    case 'diameter': return pts.r > 0 ? 2 * pts.r : NaN;
    case 'radius': return pts.r > 0 ? pts.r : NaN;
    case 'angular': return pts.c ? angleBetween(pts.c, pts.a, pts.b) : NaN;
    // (0.80.0, update D4) an ordinate: how far the point is from the origin across (x) or up and down (y)
    case 'ordinate': return a && pts.o ? Math.abs(dim.axis === 'y' ? a[1] - pts.o[1] : a[0] - pts.o[0]) : NaN;
    // (0.80.0) an arc's length: its radius times the angle it turns
    case 'arclen': return pts.arc && pts.arc.r > 0 && Number.isFinite(pts.arc.da) ? Math.abs(pts.arc.r * pts.arc.da) : NaN;
    default: return NaN;
  }
}

/** Linear dimension orientation from where the text is placed (paper): outside the x-span -> v, outside y -> h. */
export function inferOrient(pa, pb, at) {
  const x0 = Math.min(pa[0], pb[0]), x1 = Math.max(pa[0], pb[0]);
  const y0 = Math.min(pa[1], pb[1]), y1 = Math.max(pa[1], pb[1]);
  const outX = at[0] < x0 || at[0] > x1, outY = at[1] < y0 || at[1] > y1;
  if (Math.abs(pa[0] - pb[0]) < 1e-6) return 'v';
  if (Math.abs(pa[1] - pb[1]) < 1e-6) return 'h';
  if (outY && !outX) return 'h';
  if (outX && !outY) return 'v';
  return 'aligned';
}

/** Display text of a dimension: an override string, else the measured value in the drawing style; + suffix. */
export function dimDisplay(dim, value, style = DEFAULT_STYLE) {
  const suffix = dim.suffix ? (/^[\s(]/.test(dim.suffix) ? dim.suffix : ` ${dim.suffix}`) : '';
  if (dim.text != null && String(dim.text).trim() !== '') {
    const t = String(dim.text) + suffix;
    return parseDimText(t) || t;
  }
  if (!Number.isFinite(value)) return '?';
  if (dim.kind === 'angular') return `${angleText(value, dim.decimals ?? style.angDecimals ?? 0)}${suffix}`;
  // a hole size given once for several holes says how many ("2X Ø13/32")
  const prefix = `${dim.qty > 1 ? `${dim.qty}X ` : ''}${dim.kind === 'diameter' ? 'Ø' : dim.kind === 'radius' ? 'R' : ''}`;
  return lengthText(value, style, { prefix, denom: dim.denom || null, styleOverride: dim.style || null, suffix });
}

// ------------------------------------------------------------------ title block
/** Title block fields of a sheet. prefs: {company, logo}; scaleText: the sheet's primary scale. */
export function titleFields(drawing, sheetIndex, { scaleText = '', prefs = {}, weight = '' } = {}) {
  const sheet = drawing.sheets[sheetIndex];
  // a part's sheet carries its own title block fields (drawings/combine.js, a sheet added for a part); they win
  const t = { ...(drawing.title || {}), ...(sheet?.title || {}) };
  const n = drawing.sheets.length;
  const sc = sheet?.scale != null ? sheet.scale : (t.scale != null ? t.scale : scaleText);
  return {
    project: t.project || '', title: t.title || '', approved: t.approved || '', checked: t.checked || '',
    drawn: t.drawn ?? '', date: t.date || '', size: sizeName(drawing.size || 'B'), code: t.code || '', dwgNo: t.dwgNo || '', rev: t.rev || '',
    scale: sc, weight: t.weight || weight || '', sheet: `${sheetIndex + 1}/${n}`,
    company: t.company ?? prefs.company ?? '', logo: t.logo ?? prefs.logo ?? '',
    custom: { ...(drawing.title?.custom || {}), ...(sheet?.title?.custom || {}) },
    // (0.64.0) a shop drawing's title strip: its drawing notes, revisions and the trades' signatures
    notes: t.notes || '', revisions: t.revisions || '', trades: t.trades || null,
  };
}

/** Heading of a sheet: its own (a part's sheet) else the drawing's. */
export function sheetHeading(drawing, sheet) { return (sheet?.heading ?? drawing.heading) || ''; }

/** Scale text of a sheet: its first base view's scale (blank when the sheet has no model views). */
export function sheetScaleText(drawing, sheet) {
  const v = sheet.views.find((x) => x.type === 'base') || sheet.views.find((x) => x.type !== 'detail');
  return v ? formatScale(scaleOf(sheet, v), drawing.style?.scaleForm) : '';
}

// ------------------------------------------------------------------ parts list
/** Parts list columns: structural ITEM / QTY / DESCRIPTION / MATERIAL, sheet metal ITEM / QTY / PART NAME. */
export function partsColumns(style = 'structural', { pn = false } = {}) {
  // (0.118.0) a list with a body's Part Number in it gets a PART NUMBER column after the name / description
  const pnCol = pn ? [{ key: 'pn', label: 'PART NUMBER', w: 1.5, align: 'left' }] : [];
  if (style === 'sheetmetal') {
    return [
      { key: 'item', label: 'ITEM', w: 0.5, align: 'center' },
      { key: 'qty', label: 'QTY', w: 0.5, align: 'center' },
      { key: 'name', label: 'PART NAME', w: 4.2, align: 'left' },
      ...pnCol,
    ];
  }
  return [
    { key: 'item', label: 'ITEM', w: 0.5, align: 'center' },
    { key: 'qty', label: 'QTY', w: 0.5, align: 'center' },
    { key: 'desc', label: 'DESCRIPTION', w: 3.6, align: 'left' },
    ...pnCol,
    { key: 'material', label: 'MATERIAL', w: 1.7, align: 'left' },
  ];
}
/** Does a parts list carry a Part Number (its table then has the column)? */
export const partsHavePn = (rows) => (rows || []).some((r) => r?.pn);

// ------------------------------------------------------------------ layout
/**
 * Auto layout of the standard views (third angle): top over front, side right of front, iso upper right.
 * ext = {front: [w, h], top: [w, h], right: [w, h], iso: [w, h]} model extents (missing views are skipped).
 * Returns {scale, at: {front, top, right, iso}} in paper inches inside the drawing area of the sheet.
 */
export function layoutStandard(sheetInfo, ext, { form = 'ratio', gap = 1.1, reserve = null } = {}) {
  const full = drawingArea(sheetInfo);
  if (reserve && reserve.w > 0 && reserve.h > 0) {
    // a table goes either in a band right above the title block or in a column at the top right: keep the bigger scale
    const tb = titleBlockRect(sheetInfo);
    const band = { ...full, h: full.h - reserve.h - 0.3 };
    const col = { ...full, w: full.w - reserve.w - 0.3 };
    const A = layoutIn(band, ext, form, gap), B = layoutIn(col, ext, form, gap);
    if (B.scale > A.scale + 1e-12) return { ...B, tableAt: [full.x + full.w - reserve.w, full.y + 0.1], tableAnchor: 'top' };
    // docked on the title block: anchored at its bottom so added rows grow upward
    return { ...A, tableAt: [tb.x + tb.w - reserve.w, tb.y - 0.12], tableAnchor: 'bottom' };
  }
  return layoutIn(full, ext, form, gap);
}

function layoutIn(area, ext, form, gap) {
  const has = (k) => !!ext[k];
  const [fw, fh] = ext.front || [0, 0];
  const c1 = Math.max(fw, ext.top?.[0] || 0);
  const c2 = Math.max(ext.right?.[0] || 0, ext.iso?.[0] || 0);
  const r1 = Math.max(ext.top?.[1] || 0, ext.iso?.[1] || 0);
  const r2 = Math.max(fh, ext.right?.[1] || 0);
  const cols = (c1 > 0 ? 1 : 0) + (c2 > 0 ? 1 : 0), rows = (r1 > 0 ? 1 : 0) + (r2 > 0 ? 1 : 0);
  const availW = area.w - gap * (cols + 1);
  const availH = area.h - gap * (rows + 0.5) - 0.3;
  const s = fitScale([c1 + c2, r1 + r2], [availW, availH], form);
  // centre the grid in the area
  const W = s * (c1 + c2) + gap * (cols - 1), H = s * (r1 + r2) + gap * (rows - 1);
  const x0 = area.x + (area.w - W) / 2, y0 = area.y + (area.h - H) / 2 - 0.15;
  const at = {};
  const colX = [x0 + (s * c1) / 2, x0 + s * c1 + gap + (s * c2) / 2];
  const rowY = [y0 + (s * r1) / 2, y0 + (r1 > 0 ? s * r1 + gap : 0) + (s * r2) / 2];
  if (has('front')) at.front = [colX[0], rowY[1]];
  if (has('top')) at.top = [colX[0], rowY[0]];
  if (has('right')) at.right = [colX[1], rowY[1]];
  if (has('iso')) at.iso = [colX[1], rowY[0]];
  return { scale: s, at };
}

/** Default parts list spot: right-aligned on top of the title block. Returns the table's BOTTOM-left corner. */
export function partsListSpot(sheetInfo, size) {
  const tb = titleBlockRect(sheetInfo);
  return [tb.x + tb.w - size.w, tb.y - 0.12];
}

// ------------------------------------------------------------------ sheet model
/**
 * Build the render.js / dxf.js sheet model of one sheet.
 * data = {
 *   views: Map(viewId -> {center, curves: {visible, hidden, tangent, bend, hatch}, notes?: [{p, text}], error?}),
 *   anchors: Map(dimId -> {a, b, c, r} resolved view coords), items: Map(bodyId -> item no.), parts: Map(tableId -> rows),
 *   orphans: Set(dimId)
 * }
 * opts = {prefs: {company, logo}, weight}
 */
/** The tallest a duct plan's background words are lettered on the paper (inches). */
export const BACK_TEXT_MAX = 0.16;

const validBox = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1];

/**
 * (0.113.0) The thread notes of a sheet: each thread (a Thread step's, a tapped hole's) written once, on the first
 * view that shows it from the side (else the first that shows it end on), its words ("1/2-13 UNC-2A"; a blind tapped
 * hole's with its thread depth, "1/2-13 UNC-2B ▽3/4") with a leader to its thread line. spots: the views' offers
 * ({ key, kind, p, out, note, depth, view, X }).
 */
export function threadNotes(spots, style = DEFAULT_STYLE) {
  const out = [];
  const best = new Map();
  for (const sp of spots) {
    if (!sp?.note || !Array.isArray(sp.p)) continue;
    const was = best.get(sp.key);
    if (!was || (was.kind !== 'side' && sp.kind === 'side')) best.set(sp.key, sp);
  }
  const SIZE = 0.125, GAP = 0.5;
  for (const sp of best.values()) {
    const X = sp.X;
    const P = X.P(sp.p), Q = X.P([sp.p[0] + sp.out[0], sp.p[1] + sp.out[1]]);
    let dx = Q[0] - P[0], dy = Q[1] - P[1];
    const L = Math.hypot(dx, dy) || 1;
    dx /= L; dy /= L;
    const text = sp.depth > 0 ? `${sp.note} \u25BD${partsToString(lengthText(sp.depth, style))}` : sp.note;
    // the words sit off the line, at the end of a leader GAP long, reading away from the part
    const ex = P[0] + dx * GAP, ey = P[1] + dy * GAP;
    const w = 0.55 * SIZE * text.length;
    const x = dx < -0.2 ? ex - w : ex;
    if (!Number.isFinite(x) || !Number.isFinite(ey)) continue;
    out.push({ id: `${sp.view.id}:thread:${sp.key}`, x, y: ey + 0.3 * SIZE, text, leader: P, color: '#000', size: SIZE, align: 'start', thread: true });
  }
  return out;
}

export function buildSheet(drawing, sheetIndex, data, opts = {}) {
  const sheet = drawing.sheets[sheetIndex];
  const w = drawing.w || 17, h = drawing.h || 11;
  const style = { ...DEFAULT_STYLE, ...(drawing.style || {}) };
  const form = style.scaleForm;
  const out = {
    w, h, heading: sheetHeading(drawing, sheet), titleBlock: drawing.titleBlock || null,
    title: titleFields(drawing, sheetIndex, { scaleText: sheetScaleText(drawing, sheet), prefs: opts.prefs || {}, weight: opts.weight }),
    views: [], marks: [], dims: [], notes: [], balloons: [], tables: [],
  };
  const xf = new Map();
  const threadNoteSpots = [];
  // (0.73.0) a duct plan's background lines Linework restyled: drafting of their own (see below)
  const lwDrafts = [];
  for (const v of sheet.views) {
    const d = data.views?.get(v.id);
    if (v.type === 'detail') {
      const pd = data.views?.get(v.parent);
      if (!pd || !v.detail) continue;
      const X = xform(v.at, v.detail.c, v.scale);
      xf.set(v.id, X);
      const r = v.detail.r * v.scale;
      const box = [v.at[0] - r, v.at[1] - r, v.at[0] + r, v.at[1] + r];
      const cv = pd.curves || {};
      out.views.push({
        id: v.id,
        label: v.showLabel === false ? '' : (v.label ?? `DETAIL ${v.detail.letter}`),
        // (0.118.0 c118v) the SCALE line under its label is a switch of its own (showScale false takes it off)
        sublabel: v.showLabel === false || v.showScale === false ? '' : `SCALE ${formatScale(v.scale, form)}`,
        labelAt: v.labelOff ? [v.at[0] + v.labelOff[0], v.at[1] + v.labelOff[1]] : [v.at[0], v.at[1] + r + 0.4],
        clip: { cx: v.at[0], cy: v.at[1], r },
        curves: {
          visible: mapPolys(cv.visible, X, box), hidden: mapPolys(cv.hidden, X, box), tangent: mapPolys(cv.tangent, X, box),
          bend: mapPolys(cv.bend, X, box), hatch: mapPolys(cv.hatch, X, box), thread: mapPolys(cv.thread, X, box),
        },
      });
      continue;
    }
    if (!d || !d.center) continue;
    // --- 0.113.0 c115d --- breaks and a crop (viewXform: the same X for its lines, its dimensions and its symbols)
    const X = viewXform(xform(v.at, viewCenter(sheet, v, d), scaleOf(sheet, v)), v);
    xf.set(v.id, X);
    const cv = d.curves || {};
    const curves = { visible: mapPolys(cv.visible, X), hidden: mapPolys(cv.hidden, X), tangent: mapPolys(cv.tangent, X), bend: mapPolys(cv.bend, X), hatch: X.mapHatch ? X.mapHatch(cv.hatch) : mapPolys(cv.hatch, X), thread: mapPolys(cv.thread, X) };
    // (0.113.0) the places this view offers for its threads' notes (one view of the sheet writes each: below)
    for (const n of d.threadNotes || []) threadNoteSpots.push({ ...n, view: v, X });
    // (0.64.0) a duct plan's own kinds of line (ductplan.js) and its background's (sheetbg.js), and the background's words
    for (const k of PLAN_CURVES) if (cv[k]?.length) curves[k] = mapPolys(cv[k], X);
    // (0.73.0, update B4) Linework on a duct plan's background lines: hidden on this sheet ('none'), or drawn in a line
    // style as drafting of its own (it prints and goes out in the DXF as drafting does; nothing picks it)
    if (d.plan && v.linework && typeof v.linework === 'object') {
      for (const k of ['back', 'backDash']) {
        const o = v.linework[k];
        if (!o || typeof o !== 'object' || !cv[k]?.length) continue;
        const keep = [];
        cv[k].forEach((pl, i) => {
          const st = o[i];
          if (st === undefined || (st !== 'none' && !LINE_STYLES[st])) { keep.push(pl); return; }
          if (st === 'none') return;
          const pts = [];
          for (let j = 0; j + 1 < pl.length; j += 2) pts.push([pl[j], pl[j + 1]]);
          if (pts.length > 1) lwDrafts.push({ id: `lw~${v.id}~${k}~${i}`, kind: 'pline', pts, bulges: pts.map(() => 0), closed: false, style: st, view: v.id });
        });
        curves[k] = mapPolys(keep, X);
      }
    }
    const isSecDet = v.type === 'section' || v.type === 'ductsection';
    let label = v.showLabel === false ? '' : (v.label ?? '');
    if (v.type === 'section' && v.label == null) label = `SECTION ${v.section.letter}-${v.section.letter}`;
    if (v.type === 'ductsection' && v.label == null && v.showLabel !== false) label = `SECTION ${v.cut?.letter}-${v.cut?.letter}`;
    // (0.118.0 c118v) a section's SCALE line shows unless showScale is false; the other views' only when it is true
    const sub = v.showLabel === false ? '' : ((isSecDet ? v.showScale !== false : v.showScale) ? `SCALE ${formatScale(scaleOf(sheet, v), form)}` : (v.sublabel || ''));
    const entry = { id: v.id, label, sublabel: sub, curves };
    // (0.64.0) a duct plan's frame on the paper: what it shows (its crop), the label under it; (0.92.0) a duct section's
    if ((d.plan || d.dsec) && validBox(d.bbox)) {
      const a = X.P([d.bbox[0], d.bbox[3]]), b = X.P([d.bbox[2], d.bbox[1]]);
      entry.area = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      // (0.92.0) a duct section's caption goes under its whole box (the ceiling line and its words are in it)
      if (d.dsec) entry.dsec = true;
    }
    if (v.labelOff) entry.labelAt = [v.at[0] + v.labelOff[0], v.at[1] + v.labelOff[1]];
    if (d.texts?.length) {
      // words on the view (a duct plan's background: room names, grid letters), sized and turned with the view
      entry.texts = [];
      for (const t of d.texts) {
        const p = X.P([t.x, t.y]);
        let size = t.size * X.s;
        if (!(size >= 0.02) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
        // a background's words no bigger on the paper than a room name is lettered (a 1/8" plan's names drawn at 1/2" would
        // be half an inch tall): made smaller about their middle, where they were
        if ((t.kind || 'back') === 'back' && size > BACK_TEXT_MAX) {
          const a = ((t.ang || 0) * Math.PI) / 180, cut = size - BACK_TEXT_MAX;
          const along = (cut * 0.55 * String(t.t).length) / 2, up = cut * 0.35;
          // (paper y runs down: the words' reading direction is [cos a, -sin a], their up [-sin a, -cos a])
          p[0] += along * Math.cos(a) - up * Math.sin(a);
          p[1] += -along * Math.sin(a) - up * Math.cos(a);
          size = BACK_TEXT_MAX;
        }
        entry.texts.push({ x: p[0], y: p[1], text: t.t, size, ang: t.ang || 0, kind: t.kind || 'back' });
      }
    }
    // (0.65.0) a duct plan's labels (ductlabels.js) on the paper: their middles, sizes and leaders through the view
    if (d.labels?.length) {
      entry.plabels = [];
      for (const L of d.labels) {
        const c = X.P(L.c);
        if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
        const k = X.s;
        entry.plabels.push({
          id: L.id, kind: L.kind, x: c[0], y: c[1], w: L.w * k, h: L.h * k, th: L.th * k, ang: L.ang || 0, lines: L.lines || [],
          circle: L.circle ? { r: L.circle.r * k, w: L.circle.w * k, text: L.circle.text } : null,
          leader: L.leader ? [...X.P([L.leader[0], L.leader[1]]), ...X.P([L.leader[2], L.leader[3]])] : null,
          // (0.79.0) a bend a person put in its leader, and whether its end is free
          elbow: L.leader && L.elbow ? X.P(L.elbow) : null, free: !!L.free,
          crowded: !!L.crowded, edited: !!L.edited, stale: !!L.stale,
        });
      }
    }
    out.views.push(entry);
    viewExtras(v, X, d, entry, out); // --- 0.113.0 c115d ---
    for (const n of d.notes || []) {
      const p = X.P(n.p);
      out.notes.push({ id: `${v.id}:n:${out.notes.length}`, x: p[0], y: p[1], text: n.text, size: n.size || 0.09, align: 'middle', color: n.color || '#000' });
    }
  }
  out.notes.push(...threadNotes(threadNoteSpots, style));
  // (0.64.0) a key plan in a shop drawing's title strip: the whole job's duct, every sheet's area, this sheet's hatched
  if (hasField(drawing.titleBlock, 'keyplan')) {
    const mine = sheet.views.filter((v) => v.type === 'plan' && data.views?.get(v.id)?.key);
    const key = mine.length ? data.views.get(mine[0].id) : null;
    if (key?.key) {
      const areas = [];
      for (const s of drawing.sheets) for (const v of s.views) if (v.type === 'plan') areas.push(validBox(v.crop) ? v.crop.slice() : key.whole);
      const own = mine.map((v) => data.views.get(v.id).bbox).filter(validBox);
      const all = areas.filter(validBox);
      // one sheet showing the whole job: nothing to point out
      const whole = all.length === 1 && own.length === 1 && key.whole && own[0].every((x, i) => Math.abs(x - key.whole[i]) < 1);
      out.title.keyplan = { ext: key.key.ext, polys: key.key.polys, areas: whole ? [] : all, mine: whole ? [] : own };
    }
  }
  // callout marks on parents: section lines, detail circles
  // (0.118.0 c118y) a cutting line a short way past its view, its letters inside the border; a detail's letter outside
  // its circle, clear of the lines it is drawn over
  const inBorder = [0.375 + 0.06, 0.375 + 0.06, w - 0.375 - 0.06, h - 0.375 - 0.06];
  const entryBox = (id) => { const e = out.views.find((x) => x.id === id); return e ? (e.clip ? [e.clip.cx - e.clip.r, e.clip.cy - e.clip.r, e.clip.cx + e.clip.r, e.clip.cy + e.clip.r] : e.area || polysBox(e.curves)) : null; };
  for (const v of sheet.views) {
    const X = xf.get(v.parent);
    if (!X) continue;
    if (v.type === 'section' && v.section) {
      const pv = sheet.views.find((x) => x.id === v.parent);
      const P = viewFrame(sheet, pv, style.angle);
      const g = P && sectionGeometry(P, v.section.a, v.section.b, v.section.toward);
      if (!g) continue;
      const n2 = [dot(g.plane.n, P.x), -dot(g.plane.n, P.y)]; // removed side, on paper
      const dir = [-n2[0], -n2[1]];
      const { a, b } = cutLine(X.P(v.section.a), X.P(v.section.b), dir, entryBox(v.parent), inBorder);
      out.marks.push({ id: `${v.id}:cut`, kind: 'section', a, b, dir, label: v.section.letter });
    } else if (v.type === 'ductsection' && v.cut) {
      // (0.92.0) a duct section's cut line on its duct plan: its arrows the way it looks (paper y runs down)
      const F = sectionFrame(v.cut);
      if (!F) continue;
      out.marks.push({ id: `${v.id}:cut`, kind: 'section', a: X.P(v.cut.a), b: X.P(v.cut.b), dir: [F.look[0], -F.look[1]], label: v.cut.letter });
    } else if (v.type === 'detail' && v.detail) {
      const c = X.P(v.detail.c);
      const pe = out.views.find((x) => x.id === v.parent);
      const cv = pe?.curves || {};
      const polys = [...(cv.visible || []), ...(cv.hidden || []), ...(cv.tangent || []), ...(cv.hatch || []), ...(cv.thread || [])];
      const others = out.views.filter((x) => x.id !== v.parent && x.id !== v.id).map((x) => entryBox(x.id)).filter(Boolean);
      const r = v.detail.r * X.s;
      out.marks.push({ id: `${v.id}:circle`, kind: 'detail', cx: c[0], cy: c[1], r, label: v.detail.letter, at: detailLetterAt(c[0], c[1], r, polys, others, inBorder, cv.hatch || []) });
    }
  }
  // free marks (center marks, centerlines)
  // (0.118.0) what hangs on a body hidden in its view (viewhide.js): kept, not drawn
  const gone = hiddenAnnots(sheet);
  for (const m of sheet.marks || []) {
    if (gone.marks.has(m.id)) continue;
    const X = m.view ? xf.get(m.view) : null;
    if (m.view && !X) continue;
    const P = (p) => (X ? X.P(p) : p);
    if (m.kind === 'centermark') { const c = P(m.c); out.marks.push({ id: m.id, kind: 'centermark', cx: c[0], cy: c[1], size: m.size || Math.max(0.12, Math.min(0.5, (m.r || 0.1) * (X?.s || 1) * 2.4)) }); }
    else if (m.kind === 'centerline') out.marks.push({ id: m.id, kind: 'centerline', a: P(m.a), b: P(m.b) });
  }
  // (0.67.0) revision clouds: on a duct plan in its plan inches (they move with it), or drawn on the paper; a delta
  // holding the revision's number at each (none when it is turned off)
  out.clouds = [];
  for (const c of sheet.clouds || []) {
    const X = c.view ? xf.get(c.view) : null;
    if (c.view && !X) continue;
    const P = (p) => (X ? X.P(p) : [p[0], p[1]]);
    const pts = (Array.isArray(c.pts) ? c.pts : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(P);
    if (pts.length < 3) continue;
    const tag = c.delta !== false && Array.isArray(c.tag) ? P(c.tag) : null;
    out.clouds.push({ id: c.id, pts, rev: c.rev == null ? '' : String(c.rev), tag, auto: !!c.auto });
  }
  // (0.72.0, update B3) drafting (draft.js): lines, shapes, regions and symbols on a view (moved and cropped with it: a
  // duct plan's crop, a detail view's circle) or on the paper
  out.drafts = [];
  const entryOf = new Map(out.views.map((e) => [e.id, e]));
  const paper = paperFrame();
  for (const dft of [...(Array.isArray(sheet.drafts) ? sheet.drafts : []), ...lwDrafts]) {
    if (!dft || typeof dft !== 'object') continue;
    const X = dft.view ? xf.get(dft.view) : paper;
    if (!X) continue;
    const e = dft.view ? entryOf.get(dft.view) : null;
    const clip = e?.clip ? { circle: e.clip } : (Array.isArray(e?.area) ? { rect: e.area } : null);
    let shp = null;
    try { shp = draftShape(dft, X, { clip, sheet: { w, h } }); } catch { shp = null; }
    if (shp) out.drafts.push(shp);
  }
  // dimensions
  const dimView = new Map(sheet.dims.map((d) => [d.id, d.view]));
  const markView = new Map(sheet.views.filter((v) => v.type === 'section' || v.type === 'ductsection').map((v) => [`${v.id}:cut`, v.parent]));
  const balloonView = new Map(sheet.balloons.map((b) => [b.id, b.view]));
  const symList = []; // --- 0.113.0 c115d --- the shop symbols, drawn once the dimensions they hang on are
  for (const dm of sheet.dims) {
    if (gone.dims.has(dm.id)) continue;
    if (isSym(dm)) { symList.push(dm); continue; }
    // (0.80.0) an arc length of drafting on the bare paper has no view: the paper's frame
    const X = dm.view ? xf.get(dm.view) : (dm.kind === 'arclen' ? paperFrame() : null);
    if (!X) continue;
    const at = [X.at[0] + dm.off[0], X.at[1] + dm.off[1]];
    // (0.80.0) an arc length on a drafting arc measures it as it is now (one deleted: as it was)
    const live = dm.kind === 'arclen' && dm.a?.draft ? draftArcOf(sheet, dm.a) : null;
    // --- 0.113.0 c115d --- a slot's length across its arcs; the dimension's tolerance
    const pts = arcEnds(dm, data.anchors?.get(dm.id) || anchorPoints(live ? { ...dm, arc: live } : dm, X.U(at)));
    const value = measureDim(dm, pts);
    const text = withTol(dm, dimDisplay(dm, value, style), value, style);
    if (dm.kind === 'linear') {
      if (!pts.a || !pts.b) continue;
      out.dims.push({ id: dm.id, kind: 'linear', orient: dm.orient, a: X.P(pts.a), b: X.P(pts.b), at, text, ...(Number.isFinite(dm.jog) ? { jog: dm.jog } : {}), ...(Number.isFinite(dm.tpos) ? { tpos: dm.tpos } : {}), ...(dm.tside === 'a' || dm.tside === 'b' || dm.tside === 'above' ? { tside: dm.tside } : {}), ...(Array.isArray(dm.tlead) && dm.tlead.length === 2 && dm.tlead.every(Number.isFinite) ? { tlead: [dm.tlead[0], dm.tlead[1]] } : {}), ...(dm.arrows === 'inside' || dm.arrows === 'outside' ? { arrows: dm.arrows } : {}) });
    } else if (dm.kind === 'diameter' || dm.kind === 'radius') {
      if (!pts.c || !(pts.r > 0)) continue;
      out.dims.push({ id: dm.id, kind: dm.kind, c: X.P(pts.c), r: pts.r * X.s, at, text });
    } else if (dm.kind === 'angular') {
      if (!pts.c || !pts.a || !pts.b) continue;
      out.dims.push({ id: dm.id, kind: 'angular', c: X.P(pts.c), a: X.P(pts.a), b: X.P(pts.b), at, text });
    } else if (dm.kind === 'spot') {
      // (0.78.0, update D2) a spot elevation: the heights the plan read for it (spots.js), else the ones it last said
      if (!pts.a) continue;
      const el = data.views?.get(dm.view)?.spots?.get(dm.id) ?? dm.a?.el ?? null;
      const lines = spotLines(dm, el);
      out.dims.push({ id: dm.id, kind: 'spot', p: X.P(pts.a), at, lines, text: lines.join(' / '), leader: dm.leader !== false, shoulder: dm.leader !== false && dm.shoulder !== false, orient: dm.orient === 'v' ? 'v' : 'h' });
    } else if (dm.kind === 'ordinate') {
      // (0.80.0, update D4) an ordinate dimension: the point it measures, its origin, the way it measures
      if (!pts.a || !pts.o) continue;
      out.dims.push({ id: dm.id, kind: 'ordinate', p: X.P(pts.a), o: X.P(pts.o), axis: dm.axis === 'y' ? 'y' : 'x', at, text });
    } else if (dm.kind === 'arclen') {
      // (0.80.0) an arc length: the arc on the paper (y down: its angles turn the other way)
      const A = pts.arc;
      if (!A || !(A.r > 0)) continue;
      out.dims.push({ id: dm.id, kind: 'arclen', arc: { c: X.P(A.c), r: A.r * X.s, a0: 0 - A.a0, da: 0 - A.da }, at, text, sym: dm.sym === 'above' || dm.sym === 'none' ? dm.sym : 'before' });
    }
  }
  // tables (docked tables keep their bottom edge and grow upward); a shop drawing's (0.66.0): the duct construction
  // table, the label legend and the sheet's piece list (data.shop: the takeoff's shop pieces, data.numbers this sheet's)
  for (const t of sheet.tables) {
    let tb;
    if (t.kind === 'construction') tb = { id: t.id, x: t.at[0], y: t.at[1], ...constructionTable(t) };
    else if (t.kind === 'legend') tb = { id: t.id, x: t.at[0], y: t.at[1], ...legendTable(t, drawing.style?.labels) };
    else if (t.kind === 'pieces') tb = { id: t.id, x: t.at[0], y: t.at[1], ...pieceListTable(t, data.shop?.pieces || [], data.numbers || {}) };
    // (0.76.0) the changes from the contract drawings (data.changes: { read, rows } from changespanel.js changesOf)
    else if (t.kind === 'changes') tb = { id: t.id, x: t.at[0], y: t.at[1], ...changesTableOf(t, data.changes?.rows || [], { read: data.changes?.read !== false }) };
    // (0.91.0) the hanger schedule (data.hangers: the takeoff's hangers, views.js hangersOfTakeoff)
    else if (t.kind === 'hangers') tb = { id: t.id, x: t.at[0], y: t.at[1], ...hangerTable(t, data.hangers?.schedule || null) };
    // --- 0.113.0 c115d --- a hole table: the holes its view shows, tagged at the holes
    else if (t.kind === 'holes') {
      const H = holeTableOut(t, xf.get(t.view) || null, data.holes?.get(t.view));
      tb = { id: t.id, x: t.at[0], y: t.at[1], ...H.table };
      if (H.prims.length) (out.syms ||= []).push({ id: `${t.id}:tags`, kind: 'holetags', owner: t.id, prims: H.prims, bbox: null, hits: [] });
    }
    else {
      const rows = data.parts?.get(t.id) || [];
      tb = { id: t.id, x: t.at[0], y: t.at[1], title: t.title ?? 'PARTS LIST', columns: t.columns || partsColumns(t.style, { pn: partsHavePn(rows) }), rows, rowH: t.rowH || 0.22 };
      // (0.118.1 B9) a list grown wider than when it was placed (a PART NUMBER column once a body has a part number)
      // keeps its right edge inside the drawing area: it moves left, never off the sheet's border
      const area = drawingArea({ w, h, titleBlock: drawing.titleBlock }), right = area.x + area.w, tw = tableSize(tb).w;
      if (tb.x + tw > right + 1e-6) tb.x = Math.max(area.x, right - tw);
    }
    if (t.anchor === 'bottom') tb.y = t.at[1] - tableSize(tb).h;
    out.tables.push(tb);
  }
  autoTextSides(out.dims); // (0.118.0 c118d) short dimensions' words clear of their neighbours
  // (0.118.0 c118y) a chain's links meet at dots when their arrows do not fit; ordinate words of one row spread with
  // jogs where they crowd, clear of the tables and the title block
  chainTerms(out.dims);
  { const tbr = titleBlockRect({ w, h, titleBlock: drawing.titleBlock }); spreadOrdinates(out.dims, [...out.tables.map((t) => { const z = tableSize(t); return [t.x, t.y, t.x + z.w, t.y + z.h]; }), [tbr.x, tbr.y, tbr.x + tbr.w, tbr.y + tbr.h]]); }
  sheetSymbols(symList, { xf, data, out, style }); // --- 0.113.0 c115d ---
  // notes (free or attached to a view; leader targets in view coords move with the view)
  for (const n of sheet.notes) {
    const X = n.view ? xf.get(n.view) : null;
    if (n.view && !X) continue;
    const pos = X ? [X.at[0] + n.off[0], X.at[1] + n.off[1]] : n.at;
    const leader = n.leader ? (X && n.leaderView !== false ? X.P(n.leader) : n.leader) : null;
    out.notes.push({ id: n.id, x: pos[0], y: pos[1], text: fillFields(n.text, data.props), leader, color: n.color || '#000', size: n.size || 0.125, align: n.align || 'start', ...(n.bold ? { bold: true } : {}) });
  }
  // balloons
  for (const b of sheet.balloons) {
    if (gone.balloons.has(b.id)) continue;
    const X = xf.get(b.view);
    if (!X) continue;
    const item = b.text ?? (data.items?.get(b.body) ?? '?');
    out.balloons.push({ id: b.id, x: X.at[0] + b.off[0], y: X.at[1] + b.off[1], r: b.r || 0.18, text: String(item), leader: X.P(b.p) });
  }
  // view labels sit under the view and under the dimensions / balloons hanging below it, clear of the other views and
  // of what stands on the sheet: every dimension's text and lines (not its thin extension lines), section marks, balloons
  const marksOf = [];
  for (const dm of out.dims) for (const b of layoutDim(dm)?.hits || []) marksOf.push({ view: dimView.get(dm.id), b, dim: true });
  for (const m of out.marks) { const b = layoutMark(m)?.bbox; if (b) marksOf.push({ view: markView.get(m.id), b }); }
  for (const bl of out.balloons) { const r = bl.r || 0.18; marksOf.push({ view: balloonView.get(bl.id), b: [bl.x - r, bl.y - r, bl.x + r, bl.y + r] }); }
  // --- 0.113.0 c115d --- the shop symbols stand on the sheet as dimensions do
  const symView = new Map(symList.map((d) => [d.id, d.view]));
  for (const sy of out.syms || []) if (sy.bbox && symView.has(sy.id)) marksOf.push({ view: symView.get(sy.id), b: sy.bbox, dim: true });
  const CLEAR = 0.04; // paper inches kept between a caption and what it passes
  for (const e of out.views) {
    if (e.labelAt || e.clip || (!e.label && !e.sublabel)) continue;
    const area = e.dsec && e.area ? e.area.slice() : polysBox(e.curves);
    if (!area) continue;
    let bottom = area[3];
    for (const dm of out.dims) {
      if (dimView.get(dm.id) !== e.id) continue;
      const L = layoutDim(dm);
      const b = L?.bbox;
      if (!b || b[1] < area[1] || b[2] < area[0] || b[0] > area[2]) continue;
      if (b[1] > area[3] + 1.5) continue;
      bottom = Math.max(bottom, b[3]);
    }
    for (const m of out.marks) {
      if (m.kind !== 'section' || markView.get(m.id) !== e.id) continue;
      const b = layoutMark(m)?.bbox;
      if (!b || b[3] <= area[3] || b[2] < area[0] || b[0] > area[2]) continue;
      bottom = Math.max(bottom, b[3]);
    }
    // --- 0.113.0 c115d --- a symbol hanging under the view (a frame under its dimension)
    for (const sy of out.syms || []) {
      const b = sy.bbox;
      if (!b || symView.get(sy.id) !== e.id || b[1] < area[1] || b[2] < area[0] || b[0] > area[2] || b[1] > area[3] + 1.5) continue;
      bottom = Math.max(bottom, b[3]);
    }
    for (const bl of out.balloons) {
      if (balloonView.get(bl.id) !== e.id) continue;
      const r = bl.r || 0.18;
      if (bl.y - r < area[3] - 1e-9 || bl.x + r < area[0] || bl.x - r > area[2] || bl.y - r > area[3] + 1.5) continue;
      bottom = Math.max(bottom, bl.y + r);
    }
    const cx = (area[0] + area[2]) / 2;
    const lw = 0.6 * 0.14 * Math.max(String(e.label || '').length, String(e.sublabel || '').length * 0.8) / 2;
    // the caption's ink: its letters up to 0.16 over the baseline; under it the underline, or the scale line when it has one
    const below = e.sublabel ? 0.23 : 0.06;
    const onBox = (b, x, y, pad = 0) => x + lw > b[0] - pad && x - lw < b[2] + pad && y + below > b[1] - pad && y - 0.16 < b[3] + pad;
    // another view, or what another view has standing on the sheet (its dimensions, section marks, balloons)
    const clash = (y, x = cx) => out.views.some((o) => {
      if (o === e) return false;
      const b = o.clip ? [o.clip.cx - o.clip.r, o.clip.cy - o.clip.r, o.clip.cx + o.clip.r, o.clip.cy + o.clip.r] : polysBox(o.curves);
      return b && onBox(b, x, y, CLEAR);
    }) || marksOf.some((k) => k.view !== e.id && onBox(k.b, x, y, CLEAR));
    let y = bottom + 0.35;
    if (clash(y)) {
      // no room under it (the view below is in the way): over the view, above whatever is over it (dimensions, section
      // marks, balloons), rather than on them or on the view below; right under the view only when that is taken too
      let top = area[1];
      const over = (b) => b && b[1] < area[1] - 1e-9 && b[1] >= area[1] - 1.5 && b[2] >= area[0] && b[0] <= area[2];
      for (const dm of out.dims) {
        if (dimView.get(dm.id) !== e.id) continue;
        const b = layoutDim(dm)?.bbox;
        if (over(b)) top = Math.min(top, b[1]);
      }
      for (const m of out.marks) {
        if (m.kind !== 'section' || markView.get(m.id) !== e.id) continue;
        const b = layoutMark(m)?.bbox;
        if (over(b)) top = Math.min(top, b[1]);
      }
      for (const bl of out.balloons) {
        if (balloonView.get(bl.id) !== e.id) continue;
        const r = bl.r || 0.18;
        const b = [bl.x - r, bl.y - r, bl.x + r, bl.y + r];
        if (over(b)) top = Math.min(top, b[1]);
      }
      // as far over it as a caption under a view sits under it: the foot of the caption (its underline, or the scale
      // under it) a quarter inch clear
      const above = top - 0.28 - (e.sublabel ? 0.19 : 0);
      const room = drawingArea({ w, h, heading: out.heading, titleBlock: out.titleBlock });
      y = clash(above) || above - 0.16 < room.y ? area[3] + 0.35 : above;
    }
    // right under the view (no room under its dimensions nor over it): slid sideways off what of its own hangs there (a
    // section line's letter, a dimension's text, line and arrows; its thin extension lines may cross the caption), within
    // the view's width when it can, else further out
    let x = cx;
    if (y === area[3] + 0.35 && bottom > area[3]) {
      const hits = (cx2) => marksOf.some((k) => k.view === e.id && onBox(k.b, cx2, y, CLEAR));
      if (hits(cx)) {
        // within the view's width first, then on out to either side as far as the drawing area goes
        const room = drawingArea({ w, h, heading: out.heading, titleBlock: out.titleBlock });
        const inRoom = (x2) => x2 - lw >= room.x && x2 + lw <= room.x + room.w;
        const reach = Math.max(0, (area[2] - area[0]) / 2 - lw) + 3;
        for (let d = 0.25; d <= reach + 1e-9; d += 0.25) {
          if (inRoom(cx - d) && !hits(cx - d) && !clash(y, cx - d)) { x = cx - d; break; }
          if (inRoom(cx + d) && !hits(cx + d) && !clash(y, cx + d)) { x = cx + d; break; }
        }
      }
    }
    e.labelAt = [x, y];
  }
  // (0.80.0, update D4) Dimension Break: the dimensions set to break get their gaps where the sheet's lines cross them
  const brk = new Map(sheet.dims.filter((d) => d.brk && typeof d.brk === 'object').map((d) => [d.id, d.brk]));
  if (brk.size) breakDims(out, brk);
  return out;
}

/** Paper box [x0, y0, x1, y1] of a view's mapped curves (null when empty). */
function polysBox(cv) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const k of ['visible', 'hidden', 'tangent', 'bend', 'hatch', 'thread']) {
    for (const pl of cv?.[k] || []) {
      for (let i = 0; i + 1 < pl.length; i += 2) {
        if (pl[i] < a) a = pl[i]; if (pl[i] > c) c = pl[i]; if (pl[i + 1] < b) b = pl[i + 1]; if (pl[i + 1] > d) d = pl[i + 1];
      }
    }
  }
  return a <= c ? [a, b, c, d] : null;
}

/**
 * Angular dimension rays from two lines (view coordinates): their intersection `c` and one point on each ray, the
 * rays chosen so the quadrant holding `at` (the text position, view coordinates) is the one dimensioned.
 * Without `at` the rays run to the far ends of the lines. Returns {c, a, b} or null for parallel lines.
 */
export function angularRays(l1a, l1b, l2a, l2b, at = null) {
  const c = lineIntersect(l1a, l1b, l2a, l2b);
  if (!c) return null;
  const far = (p, q) => (Math.hypot(p[0] - c[0], p[1] - c[1]) > Math.hypot(q[0] - c[0], q[1] - c[1]) ? p : q);
  const fa = far(l1a, l1b), fb = far(l2a, l2b);
  const la = Math.max(Math.hypot(fa[0] - c[0], fa[1] - c[1]), 1e-6), lb = Math.max(Math.hypot(fb[0] - c[0], fb[1] - c[1]), 1e-6);
  const d1 = [(fa[0] - c[0]) / la, (fa[1] - c[1]) / la], d2 = [(fb[0] - c[0]) / lb, (fb[1] - c[1]) / lb];
  if (!at) return { c, a: fa, b: fb };
  const w0 = [at[0] - c[0], at[1] - c[1]];
  const wl = Math.hypot(...w0);
  if (wl < 1e-9) return { c, a: fa, b: fb };
  const w = [w0[0] / wl, w0[1] / wl];
  const ang = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
  let best = null, bs = Infinity;
  for (const s1 of [1, -1]) {
    for (const s2 of [1, -1]) {
      const r1 = [d1[0] * s1, d1[1] * s1], r2 = [d2[0] * s2, d2[1] * s2];
      const miss = ang(r1, w) + ang(w, r2) - ang(r1, r2); // 0 when `at` lies inside this angle
      if (miss < bs - 1e-9) { bs = miss; best = { c, a: [c[0] + r1[0] * la, c[1] + r1[1] * la], b: [c[0] + r2[0] * lb, c[1] + r2[1] * lb] }; }
    }
  }
  return best;
}

/**
 * (0.80.0, update D4) The arc an arc length measures: its arc {c, r, a0, da} (view coordinates, y up, radians, da either
 * way) cut to its part ([t0, t1] fractions of the arc) when it measures a part. Null when it has none.
 */
export function arcOfDim(dm) {
  const A = dm?.arc;
  if (!A || !Array.isArray(A.c) || !Number.isFinite(A.r) || !Number.isFinite(A.a0) || !Number.isFinite(A.da)) return null;
  const part = Array.isArray(dm.part) && dm.part.length === 2 && dm.part.every(Number.isFinite) ? dm.part : null;
  if (!part) return { c: A.c, r: A.r, a0: A.a0, da: A.da };
  const t0 = Math.max(0, Math.min(1, Math.min(...part))), t1 = Math.max(0, Math.min(1, Math.max(...part)));
  return { c: A.c, r: A.r, a0: A.a0 + A.da * t0, da: A.da * (t1 - t0) };
}

/** (0.80.0) A drafting item's arc as it is now ({ draft, ei }: the item and its arc's number), or null. */
export function draftArcOf(sheet, an) {
  const d = (sheet?.drafts || []).find((x) => x.id === an?.draft);
  if (!d) return null;
  let el = null;
  try { el = draftElems(d)[an.ei]; } catch { el = null; }
  return el?.t === 'arc' && el.r > 0 ? { c: [el.c[0], el.c[1]], r: el.r, a0: el.a0, da: el.da } : null;
}

/** Stored (last known) anchor points of a dimension, view coordinates. atView: the text position (view coords). */
export function anchorPoints(dm, atView = null) {
  const p = (an) => (an?.p ? an.p : null);
  // (0.80.0, update D4) an ordinate's point and origin; an arc length's arc (the part of it measured)
  if (dm.kind === 'ordinate') return { a: p(dm.a), o: p(dm.o) };
  if (dm.kind === 'arclen') return { arc: arcOfDim(dm) };
  if (dm.kind === 'diameter' || dm.kind === 'radius') return { c: dm.circle?.c || null, r: dm.circle?.r };
  if (dm.kind === 'angular') {
    const l1 = dm.lines?.[0], l2 = dm.lines?.[1];
    if (!l1 || !l2 || !p(l1[0]) || !p(l1[1]) || !p(l2[0]) || !p(l2[1])) return {};
    return angularRays(p(l1[0]), p(l1[1]), p(l2[0]), p(l2[1]), atView) || {};
  }
  return { a: p(dm.a), b: p(dm.b) };
}
