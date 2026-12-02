// The drawing cue on the sheet (0.108.0): the red level / green plumb line, its run-on and symbol, the angle arc and the
// length dimension, for every place on the sheet where a straight line runs from a point to the pointer (the DRAFT tools,
// Section View's cut line, Measure, Dimension's preview). The maths is src/core/linecue.js; this file only puts it on the
// paper: paper inches, Y down, strokes in screen pixels (k = 1 / (PPI * zoom)).
import { lineCue, cueSvg, levelPlumbOf, CUE_COLORS } from '../core/linecue.js';

const PPI = 96;
/** The cue's neutral (the arc, the extension and dimension lines): the sheet overlay's grey (the grid's family). */
export const CUE_INK = '#7a8794';
export { CUE_COLORS };

/** The part of the sheet in sight, in paper inches: the run-on stops at its edge. */
export function sheetView(w) {
  const r = w.wrap.getBoundingClientRect();
  const s = PPI * w.zoom;
  let min = [(0 - w.pan[0]) / s, (0 - w.pan[1]) / s];
  let max = [(r.width - w.pan[0]) / s, (r.height - w.pan[1]) / s];
  const dw = w.drawing;
  if (dw && dw.w > 0 && dw.h > 0) {
    const lo = [Math.max(min[0], 0), Math.max(min[1], 0)], hi = [Math.min(max[0], dw.w), Math.min(max[1], dw.h)];
    if (hi[0] > lo[0] && hi[1] > lo[1]) { min = lo; max = hi; }
  }
  return { min, max };
}

/** What a straight run a -> b is on the paper: 'level' | 'plumb' | null (to within rounding). */
export const kindOf = (a, b) => levelPlumbOf(a, b, 1e-9);

/**
 * The cue for a -> b on the sheet ({ cue, kind, svg(ink) } or null when there is nothing to draw: no length). `dims`: the
 * angle arc and the length dimension (DYN on). A free line gets no colour, run-on or symbol; with `dims` it gets the arc
 * and dimension only.
 */
export function sheetCue(w, a, b, { dims = false, kind = undefined } = {}) {
  if (!a || !b || !(Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-9)) return null;
  const k = 1 / (PPI * w.zoom);
  const kd = kind === undefined ? kindOf(a, b) : kind;
  const cue = lineCue(a, b, { kind: kd, unitsPerPx: k, view: sheetView(w), dims, yDown: true });
  return { cue, kind: kd, k, a0: a, svg: (o = {}) => cueSvg(cue, { k, ink: CUE_INK, ...o }) };
}

/**
 * The colour a linear dimension is drawn in while it is placed (a preview only: the placed dimension is ink, never saved or
 * printed in colour): the level red when it will be horizontal, the plumb green when vertical, the ink when aligned.
 * Anything that is not a linear dimension keeps `fallback` (the preview blue).
 */
export function dimPreviewColor(pv, fallback = '#1f7ac0') {
  if (!pv || pv.kind !== 'linear') return fallback;
  if (pv.orient === 'v') return CUE_COLORS.plumb;
  if (pv.orient === 'aligned') return '#000000';
  return CUE_COLORS.level;
}

/**
 * Section View's cut line a -> b (paper): when it is level or plumb (lineHV's, a point snap's, or exactly so), the run-on and
 * the symbol beside the orange dash-dot line (the line keeps its section-line style). '' otherwise. No arc, no dimension.
 */
export function cutCue(w, a, b) {
  const sc = sheetCue(w, a, b, { dims: false });
  return sc?.kind ? sc.svg() : '';
}

/** A measured leg a -> b (paper): { tint, svg } when it is level / plumb (the symbol beside it; the caller tints the leg), else null. */
export function legCue(w, a, b) {
  const sc = sheetCue(w, a, b, { dims: false });
  if (!sc?.kind) return null;
  const cue = { ...sc.cue, lines: [] };
  return { tint: sc.cue.tint, kind: sc.kind, svg: cueSvg(cue, { k: sc.k, ink: CUE_INK }) };
}
