// cueview.js - the pure parts of the sketch's drawing cue (0.108.0): which cue a snap made, the part of the sketch's plane in sight
// (where the run-on stops), and where a line's typed length and angle put its end. No DOM, no THREE.
import { levelPlumbOf, typedDirection } from '../core/linecue.js';

/**
 * What the snap made of the segment a -> s.uv: 'level' / 'plumb' (the snap's own easing or the constraint a click would make,
 * or the point it landed on being exactly so), 'perp' / 'par' (to the line before), or null. A point, midpoint or curve snap
 * decides the point first; the cue shows only when that point is level / plumb with a.
 */
export function snapCueKind(a, s) {
  if (!a || !s?.uv) return null;
  if (s.perp) return 'perp';
  if (s.par) return 'par';
  if (s.hv) return s.hv === 'h' ? 'level' : 'plumb';
  const k = levelPlumbOf(a, s.uv, 1e-6);
  return k;
}

/** The box {min, max} in the sketch's U / V that holds the canvas corners' points (null when a corner is not on the plane). */
export function uvViewBox(corners) {
  if (!Array.isArray(corners) || corners.length < 3 || corners.some((p) => !p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return null;
  const us = corners.map((p) => p[0]), vs = corners.map((p) => p[1]);
  return { min: [Math.min(...us), Math.min(...vs)], max: [Math.max(...us), Math.max(...vs)] };
}

/** Which side of the sketch's U axis the pointer is on: +1 counter-clockwise (above it), -1 below. */
export function sideOf(a, b) { return b[1] - a[1] < 0 ? -1 : 1; }

/**
 * The end of a line from `a` whose length and / or angle were typed. `raw` = the pointer (after its snap). A typed angle (0 to
 * 180, or any value taken as typed past that) goes on `side`, the side the pointer is on; a typed length keeps the
 * pointer's angle. Returns { uv, hv: 'h' | 'v' | null } (exactly 0 / 180 / 90 / 270 are level / plumb), or null when nothing was typed.
 */
export function typedLinePoint(a, raw, { length = null, angle = null, side = 1 } = {}) {
  const hasL = Number.isFinite(length) && length > 0, hasA = Number.isFinite(angle);
  if (!hasL && !hasA) return null;
  const d = [raw[0] - a[0], raw[1] - a[1]];
  const L = hasL ? length : Math.hypot(d[0], d[1]);
  const dir = hasA ? typedDirection(angle, side) : (Math.hypot(d[0], d[1]) > 0 ? [d[0] / Math.hypot(d[0], d[1]), d[1] / Math.hypot(d[0], d[1])] : [1, 0]);
  const uv = [a[0] + L * dir[0], a[1] + L * dir[1]];
  const deg = (((Math.atan2(dir[1], dir[0]) * 180) / Math.PI) % 360 + 360) % 360;
  const hv = Math.abs(deg % 180) < 1e-9 || Math.abs((deg % 180) - 180) < 1e-9 ? 'h' : Math.abs((deg % 180) - 90) < 1e-9 ? 'v' : null;
  return { uv, hv };
}
