// SHOP workspace: the math behind the forming machines' animations — the TDC machine, the Pittsburgh machine, the
// edger (male edge), the beader and the 3-roll bender for round duct — plus the point layouts for the spot welder and
// the pin spotter and the path helper for the MIG/TIG gun. Pure (no DOM, no three.js): unit tested in Node, and the 3D
// code draws from the arrays it returns. Every size lives in forming.json (neutral published-style defaults, each one
// marked verify: true); nothing here knows a shop number. Units: INCHES, DEGREES at the API (radians inside), stage
// fractions 0..1.
//
//   An edge profile is a segment program (forming.json): segments [{len, turn}] and one stage window per segment.
//   profileShape(profile, stage, {T}) -> [[u, z], ...]      the edge cross-section at a stage (u away from the body, z up)
//   bendAngles(profile, stage), profileAllowance(profile), smoothstep(x), profileOf(idOrProfile)
//   panelSection(panel, edges, stages) -> [[y, z], ...]     a whole panel across its width, left free edge to right
//   addBeads(section, beads, stage), sweepSection(sectionAt, xs) -> ribbon mesh arrays, stageAlong(x, {...})
//   rolledPath({length, radius, fed}), backRollFor(radius, rolls), roundBlank(D, {T, seam})
//   pinLayout({width, length}, rule), spotLayout(points, rule), resamplePath(points, step), gunAt(path, t, speed)
import FORMING from './forming.json' with { type: 'json' };

/**
 * The neutral numbers (forming.json): profiles (male-edge, pittsburgh, tdc, bead), rolls, pins and spots, each entry
 * marked verify: true until the shop's own measured numbers replace it.
 */
export { FORMING };

const RAD = Math.PI / 180;
const EPS = 1e-9;
/** Longest gap between samples on a rolled strip and on a resampled weld path, in inches. */
const SAMPLE = 0.25;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const finite = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/**
 * Smoothstep 3x^2 - 2x^3 of x held to 0..1: how a bend grows inside its stage window (slow, quick, slow).
 * @param {number} x
 * @returns {number} 0 at x <= 0, 1 at x >= 1, 0.5 at x = 0.5
 */
export function smoothstep(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * A profile given as its id ('pittsburgh') or as the object itself -> the object.
 * @param {string|object} profile
 * @returns {object} the entry of FORMING.profiles (or the object passed in)
 */
export function profileOf(profile) {
  if (typeof profile === 'string') {
    const p = FORMING.profiles[profile];
    if (!p) throw new Error(`forming: no profile called "${profile}"`);
    return p;
  }
  if (!profile || typeof profile !== 'object') throw new Error('forming: a profile is needed');
  return profile;
}

/**
 * How far each bend of an edge profile has turned at a stage: one signed angle in degrees per segment (the turn at the
 * START of that segment). 0 before its stage window opens, the full turn after it closes, smoothstep inside it.
 * A profile with no forms windows bends every segment over the whole pass [0, 1].
 * @param {string|object} profile
 * @param {number} [stage=1] 0..1
 * @returns {number[]} degrees, + a left turn (toward the side the flange rises to), - a right turn
 */
export function bendAngles(profile, stage = 1) {
  const p = profileOf(profile);
  return (p.segments || []).map((seg, i) => {
    const [s0, s1] = (p.forms && p.forms[i]) || [0, 1];
    const t = s1 > s0 ? (stage - s0) / (s1 - s0) : stage >= s1 ? 1 : 0;
    const k = smoothstep(t);
    return k === 0 ? 0 : seg.turn * k; // a plain 0 (never -0) before the window opens
  });
}

/**
 * Material length the profile takes: the sum of its segment lengths (equals profile.allowance; a bead groove takes none).
 * @param {string|object} profile
 * @returns {number} inches
 */
export function profileAllowance(profile) {
  return (profileOf(profile).segments || []).reduce((sum, seg) => sum + seg.len, 0);
}

/**
 * The edge cross-section at a stage: [[u, z], ...] from the bend line (u = 0, z = 0) outward. u grows along the flat
 * direction away from the panel body before any bend, z is the side the flange rises to. Sharp corners (no radius).
 * A 180 turn is drawn as two 90 corners with a link between them that grows to one sheet thickness T as the fold
 * closes (so the two walls end up T apart and the line never crosses itself). The point count never changes with
 * the stage: one point per segment end, plus one for each 180 link, so sections of one profile can be swept.
 * @param {string|object} profile
 * @param {number} [stage=1] 0..1 through the stations
 * @param {{T?: number}} [opts] sheet thickness, inches
 * @returns {number[][]} [[u, z], ...]
 */
export function profileShape(profile, stage = 1, { T = 0.024 } = {}) {
  const p = profileOf(profile);
  const angles = bendAngles(p, stage);
  const pts = [[0, 0]];
  let u = 0;
  let z = 0;
  let heading = 0; // the way the sheet runs, radians from +u toward +z
  const go = (d) => {
    u += d * Math.cos(heading);
    z += d * Math.sin(heading);
    pts.push([u, z]);
  };
  (p.segments || []).forEach((seg, i) => {
    if (Math.abs(seg.turn) >= 180 - EPS) {
      const sign = Math.sign(seg.turn);
      const a = Math.abs(angles[i]);
      heading += sign * Math.min(a, 90) * RAD;
      go((T * a) / 180);
      heading += sign * Math.max(a - 90, 0) * RAD;
    } else {
      heading += angles[i] * RAD;
    }
    go(seg.len);
  });
  return pts;
}

/**
 * A whole panel's cross-section across its width: the left edge profile (mirrored), the flat body, the right edge
 * profile. y = 0 is the left free edge of the FLAT blank, so a blank with no edges spans y in [0, width]; the edge
 * allowances are part of `width` (the blank width) and each bend line stays where it is as the edge folds in.
 * @param {{width: number, T?: number}} panel blank width and sheet thickness, inches
 * @param {{left?: string|object|null, right?: string|object|null}} edges edge profiles (or their ids); null = a plain edge
 * @param {{left?: number, right?: number}} [stages] stage of each edge, 0..1 (1 when left out)
 * @returns {number[][]} [[y, z], ...] from the left free edge to the right free edge
 */
export function panelSection(panel, edges = {}, stages = {}) {
  const width = panel.width;
  const T = finite(panel.T, 0.024);
  const pts = [];
  if (edges.left) {
    const left = profileOf(edges.left);
    const a = profileAllowance(left);
    const shape = profileShape(left, finite(stages.left, 1), { T });
    for (let i = shape.length - 1; i >= 0; i--) pts.push([a - shape[i][0], shape[i][1]]);
  } else {
    pts.push([0, 0]);
  }
  if (edges.right) {
    const right = profileOf(edges.right);
    const a = profileAllowance(right);
    const shape = profileShape(right, finite(stages.right, 1), { T });
    for (const [u, z] of shape) pts.push([width - a + u, z]);
  } else {
    pts.push([width, 0]);
  }
  return pts;
}

/**
 * Bead grooves pressed into a section. Each bead is {y, profile} at its centre y (profile = the bead entry of
 * forming.json, or its id; the default is 'bead'). A groove is four points: out of the flat at y - width / 2, down to
 * the depth, across the floor, back to the flat at y + width / 2; the depth grows with the stage by smoothstep (so the
 * point count does not change while the beader works). The groove goes into the flat leg that holds all of it;
 * a bead that does not fit on one leg is left out.
 * @param {number[][]} section [[y, z], ...] from panelSection
 * @param {{y: number, profile?: string|object}[]} beads
 * @param {number} [stage=1] 0..1
 * @returns {number[][]} a new section with the beads in (the input is not changed)
 */
export function addBeads(section, beads, stage = 1) {
  const out = section.map((p) => [p[0], p[1]]);
  const k = smoothstep(stage);
  for (const bead of [...(beads || [])].sort((a, b) => a.y - b.y)) {
    const prof = profileOf(bead.profile || 'bead');
    const w = prof.width;
    const depth = prof.depth * k;
    const half = Math.min(finite(prof.floor, w / 2), w) / 2;
    const y0 = bead.y - w / 2;
    const y1 = bead.y + w / 2;
    let at = -1;
    for (let i = 0; i + 1 < out.length && at < 0; i++) {
      if (out[i][0] <= y0 + EPS && out[i + 1][0] >= y1 - EPS) at = i;
    }
    if (at < 0) continue;
    const [ya, za] = out[at];
    const [yb, zb] = out[at + 1];
    const base = (y) => za + ((zb - za) * (y - ya)) / (yb - ya);
    out.splice(
      at + 1, 0,
      [y0, base(y0)],
      [bead.y - half, base(bead.y - half) - depth],
      [bead.y + half, base(bead.y + half) - depth],
      [y1, base(y1)],
    );
  }
  return out;
}

/**
 * A ribbon mesh swept along x (the feed direction) from cross-sections that change along the length. Vertex (k, j)
 * is point j of the section at xs[k]: (x, y, z). Each quad between two rows and two columns is two triangles, wound
 * so a flat section lying in y (x along the feed) faces +z.
 * @param {(x: number) => number[][]} sectionAt [[y, z], ...] at x; the same point count for every x
 * @param {number[]} xs the x stations to sample, sorted
 * @returns {{positions: Float32Array, indices: Uint32Array, rows: number, cols: number}}
 */
export function sweepSection(sectionAt, xs) {
  const rows = xs.length;
  let cols = 0;
  let positions = new Float32Array(0);
  for (let k = 0; k < rows; k++) {
    const sec = sectionAt(xs[k]);
    if (k === 0) {
      cols = sec.length;
      positions = new Float32Array(rows * cols * 3);
    } else if (sec.length !== cols) {
      throw new Error(`sweepSection: the section at x = ${xs[k]} has ${sec.length} points, the first had ${cols}`);
    }
    for (let j = 0; j < cols; j++) {
      const o = (k * cols + j) * 3;
      positions[o] = xs[k];
      positions[o + 1] = sec[j][0];
      positions[o + 2] = sec[j][1];
    }
  }
  const quads = rows > 1 && cols > 1 ? (rows - 1) * (cols - 1) : 0;
  const indices = new Uint32Array(quads * 6);
  let n = 0;
  for (let k = 0; k + 1 < rows && quads > 0; k++) {
    for (let j = 0; j + 1 < cols; j++) {
      const a = k * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[n++] = a; indices[n++] = c; indices[n++] = b;
      indices[n++] = b; indices[n++] = c; indices[n++] = d;
    }
  }
  return { positions, indices, rows, cols };
}

/**
 * The stage of the panel's section at x when its leading edge has travelled `travel` past the first station. The panel
 * lies along x from 0 (its trailing end) to `length` (its leading edge), moving +x; the stations sit at positions
 * st[0..n-1] along the machine (st[0] = 0). A section that has passed station k has stage (k+1)/n; one that has not
 * reached the first has 0.
 * @param {number} x position on the panel, inches from its trailing end
 * @param {{length: number, travel: number, stations: number[]}} feed panel length, how far the leading edge is past station 0, station positions
 * @returns {number} stage 0..1
 */
export function stageAlong(x, { length, travel, stations }) {
  const n = stations ? stations.length : 0;
  if (!n) return 0;
  const at = travel - length + x; // where that section is on the machine
  let passed = 0;
  for (const st of stations) if (at >= st - EPS) passed++;
  return passed / n;
}

/**
 * Rolls (3-roll bending for round duct): the strip's centre line in the x-z plane when `fed` inches have passed the
 * pinch (the pinch is x = 0, z = 0). The unfed part lies straight on the entry side (x < 0, z = 0); the fed part is
 * curled up with the radius R: x = R sin(s / R), z = R (1 - cos(s / R)) for s from 0 to fed. fed is held to the strip
 * length. Sampled every 0.25 in or finer (finer on a tight curl so the polyline stays within 0.01 in of the length).
 * A radius of 0 or less (or Infinity) means no curl: the fed part runs straight on.
 * @param {{length: number, radius: number, fed: number}} strip length and radius in inches, how much has been fed
 * @returns {number[][]} [[x, z], ...] from the trailing end to the leading end
 */
export function rolledPath({ length, radius, fed }) {
  const total = Math.max(0, finite(length, 0));
  const f = clamp(finite(fed, 0), 0, total);
  const lead = total - f;
  const curled = finite(radius, 0) > 0;
  const pts = [];
  if (lead > EPS) {
    const n = Math.ceil(lead / SAMPLE - EPS);
    for (let j = 0; j < n; j++) pts.push([-lead + (lead * j) / n, 0]);
  }
  pts.push([0, 0]);
  const step = curled ? Math.min(SAMPLE, radius / 8) : SAMPLE;
  const m = f > EPS ? Math.ceil(f / step - EPS) : 0;
  for (let j = 1; j <= m; j++) {
    const s = (f * j) / m;
    pts.push(curled ? [radius * Math.sin(s / radius), radius * (1 - Math.cos(s / radius))] : [s, 0]);
  }
  return pts;
}

/**
 * Where the back (bending) roll sits for a radius: the centre of a circle of the back roll's diameter, tangent to the
 * outside of the curled strip at 30 degrees past the pinch (the angle is rolls.backAngle). The curl is the circle of
 * radius R centred at (0, R); the roll centre lies on the line from that centre through the contact point, R + d / 2
 * from it.
 * @param {number} radius inside-the-curl radius of the strip's centre line, inches
 * @param {{backDiameter: number, backAngle?: number}} [rolls] roll sizes (FORMING.rolls unless given)
 * @returns {{x: number, z: number}} the back roll's centre in the same x-z plane as rolledPath
 */
export function backRollFor(radius, rolls = FORMING.rolls) {
  const angle = finite(rolls.backAngle, FORMING.rolls.backAngle) * RAD;
  const reach = radius + rolls.backDiameter / 2;
  return { x: reach * Math.sin(angle), z: radius - reach * Math.cos(angle) };
}

/**
 * Blank length for a round of diameter D: the centre-line circumference pi (D + T) plus a seam allowance.
 * @param {number} D duct diameter, inches
 * @param {{T?: number, seam?: number}} [opts] sheet thickness and seam allowance, inches
 * @returns {number} inches
 */
export function roundBlank(D, { T = 0.024, seam = 0 } = {}) {
  return Math.PI * (D + T) + seam;
}

/** Positions along one side of a panel: the first and last at the edge distance, never farther apart than maxGap. */
function spread(len, edge, maxGap) {
  const run = len - 2 * edge;
  if (run <= EPS) return [len / 2];
  const n = Math.ceil(run / maxGap - EPS);
  return Array.from({ length: n + 1 }, (_, i) => edge + (run * i) / n);
}

/**
 * Insulation pins (duct liner fasteners) on a flat panel, width across x length along. The first row sits at the edge
 * distance from each edge, the pins are spread evenly between them and never farther apart than the maximums, so the
 * layout is symmetric. A panel too small for two rows gets one in the middle.
 * @param {{width: number, length: number}} panel inches
 * @param {{edge: number, across: number, along: number}} [rule] FORMING.pins unless given
 * @returns {number[][]} [[x, y], ...] row by row along the panel
 */
export function pinLayout({ width, length }, rule = FORMING.pins) {
  const xs = spread(width, rule.edge, rule.across);
  const ys = spread(length, rule.edge, rule.along);
  const out = [];
  for (const y of ys) for (const x of xs) out.push([x, y]);
  return out;
}

/** The points of a path as 3D copies (a missing z is 0), with the running length at each. */
function legsOf(points) {
  const pts = (points || []).map((p) => [p[0], p[1], p[2] || 0]);
  const s = [0];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return { pts, s, length: s[s.length - 1] || 0 };
}

/** The point at running length d along a path (points + the running length at each), held to its ends. */
function pointAt(pts, s, d) {
  if (d <= 0) return [...pts[0]];
  let lo = 0;
  let hi = pts.length - 1;
  if (d >= s[hi]) return [...pts[hi]];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid] <= d) lo = mid; else hi = mid;
  }
  const span = s[hi] - s[lo];
  const f = span > 0 ? (d - s[lo]) / span : 0;
  return pts[lo].map((v, i) => v + (pts[hi][i] - v) * f);
}

/**
 * Spot welds along a polyline seam: the first and last at the end distance from the seam's ends, the rest spread evenly
 * between them at a pitch never over the rule's pitch. A seam too short for two welds gets one in the middle.
 * @param {number[][]} points the seam, [[x, y, z], ...] (a missing z is 0)
 * @param {{pitch: number, end: number}} [rule] FORMING.spots unless given
 * @returns {number[][]} [[x, y, z], ...] in order along the seam
 */
export function spotLayout(points, rule = FORMING.spots) {
  const { pts, s, length } = legsOf(points);
  if (!pts.length) return [];
  const run = length - 2 * rule.end;
  let at;
  if (run <= EPS) {
    at = [length / 2];
  } else {
    const n = Math.ceil(run / rule.pitch - EPS);
    at = Array.from({ length: n + 1 }, (_, i) => rule.end + (run * i) / n);
  }
  return at.map((d) => pointAt(pts, s, d));
}

/**
 * A path resampled for a welding gun. Each leg of the polyline is cut into equal pieces no longer than `step`, so every
 * corner of the original stays a sample point and the gun never cuts one.
 * @param {number[][]} points the path, [[x, y, z], ...] (a missing z is 0)
 * @param {number} [step=0.25] longest gap between samples, inches
 * @returns {{points: number[][], s: number[], length: number}} samples, the running length at each, the total length
 */
export function resamplePath(points, step = SAMPLE) {
  const { pts, s, length } = legsOf(points);
  if (!pts.length) return { points: [], s: [], length: 0 };
  const out = [[...pts[0]]];
  const run = [0];
  const gap = step > 0 ? step : SAMPLE;
  for (let i = 1; i < pts.length; i++) {
    const leg = s[i] - s[i - 1];
    if (leg <= EPS) continue;
    const n = Math.ceil(leg / gap - EPS);
    for (let k = 1; k <= n; k++) {
      out.push(k === n ? [...pts[i]] : pts[i - 1].map((v, c) => v + ((pts[i][c] - v) * k) / n));
      run.push(k === n ? s[i] : s[i - 1] + (leg * k) / n);
    }
  }
  return { points: out, s: run, length };
}

/**
 * Where a gun is after time t at speed v along a resampled path.
 * @param {{points: number[][], s: number[], length: number}} path from resamplePath
 * @param {number} t seconds since the start
 * @param {number} speed travel speed, inches per minute
 * @returns {{at: number[], s: number, done: boolean}} the gun's [x, y, z], how far along the path (inches), and whether it has reached the end
 */
export function gunAt(path, t, speed) {
  if (!path || !path.points || !path.points.length) return { at: [0, 0, 0], s: 0, done: true };
  const d = Math.max(0, (finite(speed, 0) * finite(t, 0)) / 60);
  const s = Math.min(d, path.length);
  return { at: pointAt(path.points, path.s, s), s, done: s >= path.length - EPS };
}
