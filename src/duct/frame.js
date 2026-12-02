// Directions of a duct fitting's frame, in plain words for AI control (0.85.0): which way an opening faces, its width
// direction, and the Turn / Rotate value that sends an elbow (or a tee's branch) toward a direction the caller names.
// Pure math, the kernel's own rules (src/kernel/duct/features.js placement): a fitting's width axis x is the opening's
// x (or, started at a point, horizontal for a level flow and world X for a vertical one), turned about the flow z by
// the roll; an elbow turns toward its x and a tee's branch leaves toward it, so roll r sends it toward x turned r
// degrees about z: 0 = x, 90 = z × x, 180 = -x, 270 = -(z × x).

export const AXES = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
const WORDS = { up: '+Z', down: '-Z' };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-12 ? a.map((c) => c / l) : [0, 0, 0]; };

/** "+X" when v is within a hair of an axis, else the vector rounded to 6 places. */
export function axisName(v) {
  const n = norm(v);
  for (const [k, a] of Object.entries(AXES)) if (dot(n, a) > 1 - 1e-6) return k;
  return n.map((c) => Math.round(c * 1e6) / 1e6);
}

/** The kernel's width direction for a fitting started at a point with flow z: horizontal when z is, else world X. */
export function defaultWidthDir(z) {
  const x = cross([0, 0, 1], z);
  return len(x) < 1e-9 ? [1, 0, 0] : norm(x);
}

/** v turned deg degrees about the unit axis k (right hand). */
export function rotAbout(v, k, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [0, 1, 2].map((i) => v[i] * c + kv[i] * s + k[i] * kd);
}

/** Where each roll value sends an elbow's turn (or a branch) from an opening facing n with width direction x. */
export function turnDirections(n, x) {
  const z = norm(n);
  let w = x.map((c, i) => c - z[i] * dot(x, z));
  w = len(w) < 1e-9 ? defaultWidthDir(z) : norm(w);
  return Object.fromEntries([0, 90, 180, 270].map((r) => [r, norm(rotAbout(w, z, r))]));
}

/** A direction the caller names: "+X" ... "-Z" (a bare "X" is +X), "up", "down", or [x, y, z]. null when it is none. */
export function parseDirection(v) {
  if (Array.isArray(v) && v.length === 3 && v.every((c) => Number.isFinite(Number(c)))) {
    const d = norm(v.map(Number));
    return len(d) > 0.5 ? d : null;
  }
  const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (WORDS[s]) return AXES[WORDS[s]];
  const k = /^[+-]?[xyz]$/.test(s) ? (s.length === 1 ? `+${s}` : s).toUpperCase() : null;
  return k ? AXES[k] : null;
}

/**
 * The roll (0 / 90 / 180 / 270) whose turn heads most nearly toward want, from an opening facing n with width x.
 * {roll, dot, dirs}; roll is null when none heads within about 45 degrees of it (want along n or against it, or a
 * diagonal opening with no turn near it).
 */
export function rollToward(n, x, want) {
  const dirs = turnDirections(n, x);
  let best = null, bestDot = -2;
  for (const r of [0, 90, 180, 270]) {
    const d = dot(dirs[r], want);
    if (d > bestDot + 1e-9) { best = r; bestDot = d; }
  }
  return { roll: bestDot >= 0.7 ? best : null, dot: bestDot, dirs };
}
