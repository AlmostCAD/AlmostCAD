// What the Wall tool snaps to on the architect's sheet under a level's plan (0.106.0, part B6): pure (Node-tested), the lines of
// the sheet's page in plan inches, as src/sheet/snap.js indexes them. A wall is drawn on an architect's page as two parallel
// lines a few inches apart: the pointer inside one snaps to the middle between them, at the wall's end to the end of its middle
// line, and where two walls meet to the corner of their middle lines. Where no wall is drawn the pointer snaps to a drawn line
// (its end first). Picking a point on the sheet for Line Up (`sheetPoint`) wants the page's own corners: a line's end, else the
// line.
//
//   wallSnap(index, q, tol)    -> { p: [x, y], edges: [[a, b], ...] } | null     the middle of a drawn wall, its end, a corner, a line
//   sheetPoint(index, q, tol)  -> { p, edges } | null                           a line's end, else the nearest point of a line
//   SHEET_WORD                 "on the sheet's line": what the hint says
import { snapDuct, cornerOf, nearLines } from '../sheet/snap.js';

export const SHEET_WORD = 'on the sheet\'s line';
const WALL_MIN = 2, WALL_MAX = 24;   // a wall is drawn this thick on a plan (inches): a 2" stud wall to a 24" masonry one
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The nearest point of a segment to q. */
function onSegment(q, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const s = L2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)) : 0;
  return [a[0] + dx * s, a[1] + dy * s];
}

/** A line's end within tol of q, else the nearest point of a line within tol: { p, edges } | null. */
export function sheetPoint(index, q, tol) {
  let best = null;
  for (const l of nearLines(index, q, tol)) {
    for (const e of [l.a, l.b]) { const d = dist(q, e); if (d <= tol && (!best || d < best.d)) best = { p: e.slice(), d, edges: [[l.a, l.b]] }; }
  }
  if (best) return { p: best.p, edges: best.edges };
  for (const l of nearLines(index, q, tol)) {
    const p = onSegment(q, l.a, l.b), d = dist(q, p);
    if (d <= tol && (!best || d < best.d)) best = { p, d, edges: [[l.a, l.b]] };
  }
  return best ? { p: best.p, edges: best.edges } : null;
}

/** The drawn wall q lies in: its middle line { p, dir, w, edges } with the wall's ends along it (t0 < 0 < t1 from p). */
function wallAt(index, q) {
  const m = snapDuct(index, q, { minW: WALL_MIN, maxW: WALL_MAX });
  if (!m) return null;
  let t0 = Infinity, t1 = -Infinity;
  for (const [a, b] of m.edges) for (const e of [a, b]) { const t = (e[0] - m.p[0]) * m.dir[0] + (e[1] - m.p[1]) * m.dir[1]; if (t < t0) t0 = t; if (t > t1) t1 = t; }
  return { ...m, t0, t1 };
}

/**
 * The point the Wall tool takes from the sheet at q (plan inches), `tol` inches of reach: the corner where two drawn walls'
 * middle lines meet, the end of a wall's middle line, the middle of the wall q lies in, else a drawn line (sheetPoint).
 */
export function wallSnap(index, q, tol) {
  if (!index?.lines?.length || !q) return null;
  const R = Math.max(tol, 4);
  const found = [];
  const seen = (m) => found.some((f) => Math.abs(f.dir[0] * m.dir[1] - f.dir[1] * m.dir[0]) < 0.02 && Math.abs((m.p[0] - f.p[0]) * -f.dir[1] + (m.p[1] - f.p[1]) * f.dir[0]) < 0.5);
  const home = wallAt(index, q);
  if (home) found.push(home);
  // the walls round q: where two meet, their corner
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const m = wallAt(index, [q[0] + dx * R, q[1] + dy * R]);
    if (m && !seen(m)) found.push(m);
  }
  let corner = null;
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
    const c = cornerOf(found[i], found[j]);
    if (c && dist(c, q) <= R * 1.5 && (!corner || dist(c, q) < dist(corner.p, q))) corner = { p: c, edges: [...found[i].edges, ...found[j].edges] };
  }
  if (corner) return corner;
  if (home) {
    // at a wall's end: the end of its middle line; else its middle line
    const along = (t) => [home.p[0] + home.dir[0] * t, home.p[1] + home.dir[1] * t];
    if (-home.t0 <= tol) return { p: along(home.t0), edges: home.edges };
    if (home.t1 <= tol) return { p: along(home.t1), edges: home.edges };
    return { p: home.p, edges: home.edges };
  }
  return sheetPoint(index, q, tol);
}
