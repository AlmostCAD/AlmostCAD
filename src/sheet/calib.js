// Where the sheet sits under the takeoff (pure, Node-tested). The takeoff is in plan inches from its own origin; the
// sheet PDF in its page's points (y up, unrotated). A sheet placement: { originPt: [x, y] (the plan origin on the
// page), ptPerFt (the scale: 9 at 1/8" = 1'-0"), rotationDeg (the plan's x axis on the page, counter-clockwise) }.
//
//   toPt(cal, [X, Y])      plan inches -> page points
//   toPlan(cal, [x, y])    page points -> plan inches
//   lineUp(cal, pairs)     two points picked on the sheet (as it lies now, plan inches) and where each belongs ->
//                          the placement that puts them there (moved, turned and scaled)
//   regionFor(cal, box, margin)   the part of the page under a plan box (+ margin inches): [x0, y0, x1, y1] points
//   scaleWords(ptPerFt)    1/8" = 1'-0" when it is one of the usual scales, else 9.02 pt per foot
//   takeoffPage(js, file, count)   the page of this PDF (its file name, how many pages) the takeoff was read from
//   swapPage(sheet, js)    a takeoff opened over another page of its own drawing set: the page it was read from
//   sheetFileNames(js)     the files a takeoff's sheet may be in, next to the takeoff file
import { ptPerFtOf } from '../takeoff/job.js';

const rad = (d) => (d * Math.PI) / 180;

/** A placement from a takeoff's sheet ({ originPt, ptPerFt, scale, rotationDeg }); null when it has no scale. */
export function calOf(sheet) {
  if (!sheet) return null;
  const ppf = sheet.ptPerFt > 0 ? sheet.ptPerFt : ptPerFtOf(sheet.scale);
  if (!(ppf > 0)) return null;
  return { originPt: Array.isArray(sheet.originPt) ? [+sheet.originPt[0] || 0, +sheet.originPt[1] || 0] : [0, 0], ptPerFt: ppf, rotationDeg: +sheet.rotationDeg || 0 };
}

export function toPt(cal, [X, Y]) {
  const k = cal.ptPerFt / 12, t = rad(cal.rotationDeg || 0), c = Math.cos(t), s = Math.sin(t);
  return [cal.originPt[0] + k * (c * X - s * Y), cal.originPt[1] + k * (s * X + c * Y)];
}

export function toPlan(cal, [x, y]) {
  const k = cal.ptPerFt / 12, t = rad(cal.rotationDeg || 0), c = Math.cos(t), s = Math.sin(t);
  const dx = (x - cal.originPt[0]) / k, dy = (y - cal.originPt[1]) / k;
  return [c * dx + s * dy, -s * dx + c * dy];
}

/**
 * Line the sheet up: pairs = [{ from: [X, Y], to: [X, Y] }, { from, to }] in plan inches (from: a point picked on the
 * sheet where it lies now; to: where that point belongs). -> the new placement, or null when the two picks are on
 * one spot.
 */
export function lineUp(cal, pairs) {
  if (!cal || pairs?.length !== 2) return null;
  const p1 = toPt(cal, pairs[0].from), p2 = toPt(cal, pairs[1].from);
  const t1 = pairs[0].to, t2 = pairs[1].to;
  const dp = [p2[0] - p1[0], p2[1] - p1[1]], dt = [t2[0] - t1[0], t2[1] - t1[1]];
  const lt = Math.hypot(dt[0], dt[1]), lp = Math.hypot(dp[0], dp[1]);
  if (lt < 1 || lp < 1e-6) return null;
  // page = origin + k R(theta) plan: the two picks fix k (points per inch) and theta
  const k = lp / lt;
  const theta = Math.atan2(dp[1], dp[0]) - Math.atan2(dt[1], dt[0]);
  const c = Math.cos(theta), s = Math.sin(theta);
  const originPt = [p1[0] - k * (c * t1[0] - s * t1[1]), p1[1] - k * (s * t1[0] + c * t1[1])];
  let deg = (theta * 180) / Math.PI;
  deg = ((deg % 360) + 540) % 360 - 180;
  if (Math.abs(deg) < 1e-9) deg = 0;
  return { originPt, ptPerFt: k * 12, rotationDeg: deg };
}

/** The page region under a plan box { min: [x, y], max: [x, y] } with a margin (inches): [x0, y0, x1, y1] points. */
export function regionFor(cal, box, margin = 0) {
  const x0 = box.min[0] - margin, y0 = box.min[1] - margin, x1 = box.max[0] + margin, y1 = box.max[1] + margin;
  const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => toPt(cal, p));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const USUAL = [['1/16"', 4.5], ['3/32"', 6.75], ['1/8"', 9], ['3/16"', 13.5], ['1/4"', 18], ['3/8"', 27], ['1/2"', 36], ['3/4"', 54], ['1"', 72], ['1 1/2"', 108], ['3"', 216]];

/** The scale in shop words: 1/8" = 1'-0" (within half a percent of a usual scale), else 9.02 pt per foot. */
export function scaleWords(ptPerFt) {
  const hit = USUAL.find(([, v]) => Math.abs(ptPerFt - v) / v < 0.005);
  return hit ? `${hit[0]} = 1'-0"` : `${(+ptPerFt).toFixed(2)} pt per foot`;
}

/** The usual scales for a pick list: [[ptPerFt, words]]. */
export const SCALES = USUAL.map(([w, v]) => [v, `${w} = 1'-0"`]);

const baseName = (f) => String(f || '').split(/[\\/]/).pop();

/**
 * The page of a PDF the takeoff was read from: js = the takeoff's sheet { file, page }, file = the PDF's file name (a
 * path or a name), count = its pages. -> the page, or null when the takeoff names none, names another file, or a page
 * the PDF does not have. A file is told by its name (any folder in front of it aside, any case).
 */
export function takeoffPage(js, file, count) {
  const want = Math.round(+js?.page);
  if (!(want >= 1) || !(want <= count)) return null;
  if (js.file && baseName(js.file).toLowerCase() !== baseName(file).toLowerCase()) return null;
  return want;
}

/**
 * A takeoff opened over a sheet: when the sheet under it is another page of the drawing set the takeoff was read from,
 * the page to put there instead (null: the sheet stays). sheet = the design's sheet { file, srcPage, srcCount };
 * js = the takeoff's sheet { file, page }. A set is told by its file name; a one-page PDF is its own sheet.
 */
export function swapPage(sheet, js) {
  if (!sheet || !js || !(sheet.srcCount > 1)) return null;
  const want = takeoffPage(js, sheet.file, sheet.srcCount);
  return want && want !== sheet.srcPage ? want : null;
}

/**
 * Does a takeoff name the sheet that is under it now? sheet = the design's sheet { file, name }, js = the takeoff's sheet
 * { file, name }. A sheet is told by its file name without its folder, its ".pdf" or its case; a takeoff that names no
 * sheet names none of them.
 */
export function sameSheet(sheet, js) {
  if (!sheet || !js) return false;
  const stem = (f) => baseName(f).replace(/\.pdf$/i, '').trim().toLowerCase();
  const mine = [sheet.file, sheet.name].map(stem).filter(Boolean);
  return [js.file, js.name].map(stem).filter(Boolean).some((n) => mine.includes(n));
}

/** The PDFs a takeoff's sheet may be in, looked for next to the takeoff file: its own file, then its name as a PDF. */
export function sheetFileNames(js) {
  const out = [];
  if (js?.file && /\.pdf$/i.test(js.file)) out.push(baseName(js.file));
  const name = baseName(js?.name).trim();
  if (name && !/[<>:"|?*]/.test(name)) out.push(`${name}.pdf`);
  return [...new Set(out)];
}
