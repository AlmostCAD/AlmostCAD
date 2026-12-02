// DRAWING's spot elevations on a duct plan (0.78.0, update D2 - the roadmap's D: "Spot Elevation tags a piece's top and
// bottom at a click"): Spot Elevation on a duct piece, from the finished floor - its top, its bottom, both, or the
// elevation where it is picked (on a plan, the duct's center line) - that follows the duct when its height or size
// changes. Pure.
//
// A spot is one of the sheet's dimensions (so it is picked, dragged, deleted and undone as they are):
//   { id, kind: 'spot', view, a: an anchor on the duct (plandims.js: duct {run, seg, side 0, t}, p),
//     off: [dx, dy] where its words sit (paper inches from the view's place), show: 'actual' | 'top' | 'bottom' | 'both',
//     leader: bool, shoulder: bool, orient: 'h' | 'v', up: { pre, suf }, lo: { pre, suf } }
//   up / lo: Single/Upper and Lower Value Prefix and Suffix; a prefix not set is the indicator (T=, B=, CL=).
//   The anchor keeps the heights it last read (a.el), so a spot whose duct is gone still says what it said.
//
//   SPOT_SHOWS                                   [{ id, label }] the four choices, in the usual words
//   spotPiece(an, pieces) -> piece | null        the shop piece the anchor is on (shoppieces.js: top / bottom inches)
//   spotValues(an, pieces) -> { top, bottom, mid } | null
//   spotLines(dm, el) -> [upper] | [upper, lower]  the words, heights as the sheet writes them (10'-4")
//   resolveSpots(dims, pieces) -> Map(id -> { top, bottom, mid }) the plan's spots read again; each anchor keeps them
import { heightWords } from './shoppieces.js';

export const SPOT_SHOWS = [
  { id: 'actual', label: 'Actual (Selected) Elevation' },
  { id: 'top', label: 'Top Elevation' },
  { id: 'bottom', label: 'Bottom Elevation' },
  { id: 'both', label: 'Top & Bottom Elevation' },
];
/** The indicator a value is written with when its prefix is not set. */
export const SPOT_INDICATORS = { top: 'T=', bottom: 'B=', actual: 'CL=' };

const ok = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const fin = (v) => typeof v === 'number' && Number.isFinite(v);

/** Distance from p to the segment [a, b]. */
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

/**
 * The shop piece an anchor stands on: of its run's pieces that have heights, one whose outline holds the point (the
 * nearest such), else the nearest within a foot. null when its run is gone.
 */
export function spotPiece(an, pieces) {
  const p = an?.p;
  if (!ok(p)) return null;
  const run = an?.duct?.run || an?.vtx?.run || null;
  let inside = null, near = null;
  for (const q of pieces || []) {
    if (!q || (run && q.run !== run) || !fin(q.top) || !fin(q.bottom)) continue;
    const a = ok(q.a) ? q.a : q.at, b = ok(q.b) ? q.b : q.at;
    if (!ok(a) || !ok(b)) continue;
    const d = segDist(p, a, b);
    if (d <= (q.half || 0) + 0.5 && (!inside || d < inside.d)) inside = { q, d };
    if (d <= 12 + (q.half || 0) && (!near || d < near.d)) near = { q, d };
  }
  return (inside || near)?.q || null;
}

/** The duct's heights where the anchor is: { top, bottom, mid } inches above the floor, or null. */
export function spotValues(an, pieces) {
  const q = spotPiece(an, pieces);
  return q ? { top: q.top, bottom: q.bottom, mid: (q.top + q.bottom) / 2 } : null;
}

const words = (pre, v, suf) => `${pre}${heightWords(v)}${suf ? (/^[\s(]/.test(suf) ? suf : ` ${suf}`) : ''}`;
// (a prefix of only spaces: none at all)
const prefix = (part, which) => (typeof part?.pre === 'string' ? (part.pre.trim() ? part.pre : '') : SPOT_INDICATORS[which]);
const suffix = (part) => (typeof part?.suf === 'string' ? part.suf : '');

/** A spot's words (see the header): one line, or two for Top & Bottom; '?' where the height is not known. */
export function spotLines(dm, el) {
  const show = SPOT_SHOWS.some((s) => s.id === dm?.show) ? dm.show : 'actual';
  const one = (which, part) => {
    const v = el ? (which === 'actual' ? el.mid : el[which]) : NaN;
    return fin(v) ? words(prefix(part, which), v, suffix(part)) : `${prefix(part, which)}?`;
  };
  if (show === 'both') return [one('top', dm?.up), one('bottom', dm?.lo)];
  return [one(show, dm?.up)];
}

/**
 * The plan's spots read again from the shop pieces: each anchor's heights kept on it (a.el) - a spot whose duct is gone
 * keeps the last ones - and the Map of what each says now.
 */
export function resolveSpots(dims, pieces) {
  const out = new Map();
  for (const dm of dims || []) {
    if (dm?.kind !== 'spot' || !dm.a) continue;
    const el = spotValues(dm.a, pieces);
    if (el) dm.a.el = el;
    const last = dm.a.el && fin(dm.a.el.top) && fin(dm.a.el.bottom) ? dm.a.el : null;
    out.set(dm.id, last ? { top: last.top, bottom: last.bottom, mid: fin(last.mid) ? last.mid : (last.top + last.bottom) / 2 } : null);
  }
  return out;
}
