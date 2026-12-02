// The pointer's drafting aids on a drawing sheet (0.73.0, update B4): the status bar modes, worked out on the paper
// (inches, y down; the angles they show are the usual ones, counterclockwise from the right with y up). Pure: no DOM.
//
//   MODES: the modes and their keys - GRID (F7, the grid shown), ORTHO (F8), SNAP (F9, the pointer on the grid), POLAR
//     (F10), OSNAP (F3, the object snaps), OTRACK (F11, lines from snap points the pointer rested on), DYN (F12, the
//     length and angle at the pointer); defaultModes() as a new install starts; POLAR_INCS the polar angles offered.
//   orthoAt(from, q): q held straight across or up and down from `from`.
//   polarAt(from, q, inc, tol): q on the nearest ray from `from` every `inc` degrees when within tol of it, else null:
//     { p, ang (degrees), len, guide: { a, b } }.
//   gridAt(q, step, origin): q on the nearest grid point.
//   trackAt(q, { tracks, from, polar, tol }): Object Snap Tracking - q on a line straight across, up and down (and the
//     polar angles) from a point the pointer rested on, or where two such lines cross: { p, guides, how } or null.
//   paperAngle(a, b): the angle a -> b (degrees, counterclockwise, y up), 0..360; ftInches(v): real feet and inches.

const EPS = 1e-9;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const okPt = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

export const MODES = Object.freeze([
  { id: 'grid', label: 'GRID', key: 'F7', tip: 'Show the grid (F7)' },
  { id: 'gsnap', label: 'SNAP', key: 'F9', tip: 'The pointer steps on the grid (F9)' },
  { id: 'ortho', label: 'ORTHO', key: 'F8', tip: 'Straight across or up and down only (F8)' },
  { id: 'polar', label: 'POLAR', key: 'F10', tip: 'Polar tracking: the angles every increment, with a guide line (F10)' },
  { id: 'osnap', label: 'OSNAP', key: 'F3', tip: 'Object snaps (F3)' },
  { id: 'otrack', label: 'OTRACK', key: 'F11', tip: 'Object snap tracking: rest on a snap point, then follow the line from it (F11)' },
  { id: 'dyn', label: 'DYN', key: 'F12', tip: 'Dynamic input: the length and angle at the pointer (F12)' },
]);
export const MODE_KEYS = Object.fromEntries(MODES.map((m) => [m.key, m.id]));
export const POLAR_INCS = Object.freeze([90, 45, 30, 22.5, 18, 15, 10, 5]);

/** The modes as a new install starts: the object snaps, tracking and dynamic input on; the rest off. */
export function defaultModes() { return { grid: false, gsnap: false, ortho: false, polar: false, osnap: true, otrack: true, dyn: true }; }

/** The angle a -> b on the paper, in degrees counterclockwise from the right (y up), 0 <= ang < 360. */
export function paperAngle(a, b) {
  const d = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180 / Math.PI;
  return ((d % 360) + 360) % 360;
}

/** A point `L` from `a` at `deg` (counterclockwise, y up) on the paper. */
function along(a, deg, L) {
  const t = deg * Math.PI / 180;
  return [a[0] + L * Math.cos(t), a[1] - L * Math.sin(t)];
}

/** q held straight across or up and down from `from` (whichever is nearer its way). */
export function orthoAt(from, q) {
  if (!okPt(from) || !okPt(q)) return q;
  const dx = q[0] - from[0], dy = q[1] - from[1];
  return Math.abs(dx) >= Math.abs(dy) ? [q[0], from[1]] : [from[0], q[1]];
}

/** q on the nearest polar ray from `from` (every inc degrees) when it is within tol of it: { p, ang, len, guide }, else null. */
export function polarAt(from, q, inc, tol) {
  if (!okPt(from) || !okPt(q) || !(inc > 0)) return null;
  const L = dist(from, q);
  if (L <= tol) return null;
  const a = paperAngle(from, q);
  const snapped = (Math.round(a / inc) * inc) % 360;
  const p = along(from, snapped, dot(sub(q, from), sub(along(from, snapped, 1), from)));
  if (dist(p, q) > tol || dot(sub(p, from), sub(q, from)) <= 0) return null;
  return { p, ang: snapped, len: dist(from, p), guide: { a: from, b: along(from, snapped, dist(from, p) + tol * 4) } };
}

/** q on the nearest point of the grid every `step` from `origin`. */
export function gridAt(q, step, origin = [0, 0]) {
  if (!okPt(q) || !(step > EPS)) return q;
  return [origin[0] + Math.round((q[0] - origin[0]) / step) * step, origin[1] + Math.round((q[1] - origin[1]) / step) * step];
}

/** The foot of q on the line through p along unit u, and how far q is from it. */
function footOn(p, u, q) {
  const s = dot(sub(q, p), u);
  const f = add(p, mul(u, s));
  return { f, d: dist(f, q), s };
}

/** Where the lines p + s u and r + t v cross, or null (parallel). */
function cross(p, u, r, v) {
  const den = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(den) < 1e-12) return null;
  const w = sub(r, p);
  const s = (w[0] * v[1] - w[1] * v[0]) / den;
  return add(p, mul(u, s));
}

/**
 * Object Snap Tracking: the lines straight across and up and down (and every `polar` degrees when given) through each
 * point the pointer rested on (`tracks`), and the polar rays from `from`: q where two of them cross (within 1.5 tol),
 * else on the nearest one (within tol). { p, guides: [{ a, b }], how: 'track' | 'track2' } or null.
 */
export function trackAt(q, { tracks = [], from = null, polar = 0, tol = 0.05 } = {}) {
  if (!okPt(q)) return null;
  const angs = polar > 0 ? Array.from({ length: Math.round(180 / polar) }, (_, i) => i * polar) : [0, 90];
  const lines = [];
  for (const t of tracks) {
    if (!okPt(t)) continue;
    for (const a of angs) { const r = a * Math.PI / 180; lines.push({ p: t, u: [Math.cos(r), -Math.sin(r)], src: t }); }
  }
  if (okPt(from) && polar > 0) for (const a of angs) { const r = a * Math.PI / 180; lines.push({ p: from, u: [Math.cos(r), -Math.sin(r)], src: from }); }
  if (!lines.length) return null;
  const guide = (L, p) => ({ a: L.p, b: add(p, mul(sub(p, L.p), tol / Math.max(dist(p, L.p), EPS) * 4)) });
  // two lines from different points crossing near q
  let best = null;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[i].src === lines[j].src) continue;
      const x = cross(lines[i].p, lines[i].u, lines[j].p, lines[j].u);
      if (!x) continue;
      const d = dist(x, q);
      if (d <= tol * 1.5 && (!best || d < best.d)) best = { p: x, d, guides: [guide(lines[i], x), guide(lines[j], x)], how: 'track2' };
    }
  }
  if (best) return best;
  for (const L of lines) {
    if (L.src === from) continue;
    const { f, d, s } = footOn(L.p, L.u, q);
    if (d <= tol && Math.abs(s) > tol && (!best || d < best.d)) best = { p: f, d, guides: [guide(L, f)], how: 'track' };
  }
  return best;
}

/** Real feet and inches to the nearest 1/16" (on a view: Measure, the tools' lengths): 12'-6 1/2", 0'-3 3/8". */
export function ftInches(v) {
  const neg = v < 0;
  const t = Math.round(Math.abs(v) * 16) / 16;
  let ft = Math.floor(t / 12 + 1e-9), rest = t - ft * 12;
  if (rest >= 12 - 1e-9) { ft++; rest = 0; }
  const whole = Math.floor(rest + 1e-9);
  let n = Math.round((rest - whole) * 16), d = 16;
  while (n && n % 2 === 0) { n /= 2; d /= 2; }
  return `${neg ? '-' : ''}${ft}'-${whole}${n ? ` ${n}/${d}` : ''}"`;
}
