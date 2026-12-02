// legcue.js - the drawing cue for the leg a tool is drawing in plan (0.108.0): TAKEOFF's Duct / Add Branch / Mark Rated Wall (in 3D and on a
// shop drawing's sheet) and BUILDING's Wall / Grid Line / Stair share it. The maths is src/core/linecue.js; this adds what a plan tool needs:
// the leg is level or plumb only when it IS (the tool's own steps, snaps or ease made it so), the Perpendicular symbol when it turns 90
// degrees from the leg before (beside the Horizontal / Vertical one when both are so), and the words for the length and the angle.
//
//   const lc = legCue(a, b, { prev, unitsPerPx, view, fmt })   a, b: plan [x, y]; prev: the direction of the leg before (or null)
//   lc.tint ('#e0533f' | '#3aa655' | null)   the leg's own colour when level / plumb
//   lc.cue   linecue's cue (lines, glyph, length, angle)      lc.extra   a second cue holding only the Perpendicular symbol (or null)
//   lc.words { length, angle }                                 the length as the tool's hint says it, the angle 0 to 180
//   paintLeg3d(draw, lc, { z, unitsPerPx, words })             into a DrawLayer (its labels go with the layer's clear())
import { lineCue, levelPlumbOf, CUE_COLORS } from '../core/linecue.js';
import { addCue3d } from './linecue3d.js';

/** Level / plumb to within this much of the leg's length (the tools' own steps are exact; whole inches never are off by this). */
export const LEG_EPS = 1e-6;
/** The neutral colour of the cue's arc, reference, extension and dimension lines in 3D: DESIGN's guide colour. */
export const CUE_INK = 0x9aa9b8;
/** The width (pixels) of a leg in the tint: it reads red / green over the tool's wide ghost (a wall, a duct), not as a hairline in it. */
export const LEG_TINT_PX = 2.4;

/** The colour (CSS) the leg a -> b takes, or null: red when level, green when plumb. */
export function legTint(a, b) {
  const k = levelPlumbOf(a, b, LEG_EPS);
  return k ? CUE_COLORS[k] : null;
}

/** Does the leg b - a turn 90 degrees from the direction `prev` (within LEG_EPS)? */
export function turnsSquare(a, b, prev) {
  if (!prev) return false;
  const d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d), P = Math.hypot(...prev);
  return L > 0 && P > 0 && Math.abs(d[0] * prev[0] + d[1] * prev[1]) / (L * P) < LEG_EPS;
}

export function legCue(a, b, { prev = null, unitsPerPx = 1, view = null, fmt = null, dims = true } = {}) {
  const kind = levelPlumbOf(a, b, LEG_EPS);
  const square = turnsSquare(a, b, prev);
  let cue = lineCue(a, b, { kind: kind || (square ? 'perp' : null), unitsPerPx, view, dims, prev });
  let extra = null;
  if (kind && square) {
    const p = lineCue(a, b, { kind: 'perp', unitsPerPx, prev });
    if (p.glyph) extra = { tint: null, lines: [], glyph: p.glyph, length: null, angle: null };
  }
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const words = { length: fmt ? fmt(L) : String(Math.round(L)), angle: cue.angle ? `${Math.round(cue.angle.value * 10) / 10}°` : null };
  return { tint: cue.tint, cue, extra, words };
}

/** Draws the cue into a DrawLayer at height z (words: a tool with no value boxes). */
export function paintLeg3d(draw, lc, { z = 0, unitsPerPx = 1, words = true } = {}) {
  const to3 = (p) => [p[0], p[1], z];
  const o = { unitsPerPx, ink: CUE_INK, words: words ? lc.words : null };
  const main = draw.cue(lc.cue, to3, o);
  if (lc.extra) {
    const x = addCue3d(draw.vp, draw.group, lc.extra, to3, o);
    draw.cueShown = { remove() { main.remove(); x.remove(); } };
  }
  return draw.cueShown;
}
