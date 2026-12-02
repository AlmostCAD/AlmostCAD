// Plain geometry of library parts that both sides need (no kernel here): the kernel builds the solids from it
// (src/kernel/parts/build.js) and Insert Part / the Parts Library draw their pictures from it (src/commands/parts.js).

/**
 * A bent plate fitting (strut fittings and plates) in its side view: the legs follow a path from the origin along +X,
 * each turning from the last by its angle (degrees, + toward +Z); the path is the plate's outside face, the plate
 * lies on its left (its thickness t), and the side view is pushed across the width w (Y, centred). Holes go through
 * each leg at their distances along it ({at, d}, or a slot {at, d, l}: l along the leg), centred across the width.
 * The path starts at `from` ([x, z], default the origin) heading `start` degrees from +X (default 0): a U fitting
 * starts at the top of a side heading down, so its base lies on the seat (z from 0 to t).
 */
export function bentOutline(g) {
  const p0 = g.from || [0, 0];
  const pts = [[p0[0], p0[1]]], dirs = [];
  let ang = ((g.start || 0) * Math.PI) / 180, x = p0[0], z = p0[1];
  g.legs.forEach((leg, i) => {
    if (i > 0) ang += ((g.turns?.[i - 1] ?? 90) * Math.PI) / 180;
    if (Math.abs(Math.sin(ang)) < 1e-12) ang = Math.round(ang / Math.PI) * Math.PI;
    const d = [Math.cos(ang), Math.sin(ang)];
    dirs.push(d);
    x += d[0] * leg.len; z += d[1] * leg.len;
    pts.push([x, z]);
  });
  const nrm = dirs.map(([dx, dz]) => [-dz, dx]);
  const off = pts.map((p, i) => {
    if (i === 0) return [p[0] + nrm[0][0] * g.t, p[1] + nrm[0][1] * g.t];
    if (i === pts.length - 1) { const n = nrm[i - 1]; return [p[0] + n[0] * g.t, p[1] + n[1] * g.t]; }
    // a mitred corner: the offset lines meet
    const a = nrm[i - 1], b = nrm[i], k = 1 + a[0] * b[0] + a[1] * b[1];
    return [p[0] + (g.t * (a[0] + b[0])) / k, p[1] + (g.t * (a[1] + b[1])) / k];
  });
  return { pts, off, dirs, nrm, outline: [...pts, ...[...off].reverse()] };
}


/**
 * A beam clamp for rod as it hangs on a flange edge (0.99.0), in its own frame: X along the flange edge (the beam), Y from
 * the flange's tip into the flange (toward the web), Z up; the origin at the flange's tip on the face of the jaw the
 * flange rests on (the set screw comes down onto the flange's other face). Its side outline in Y-Z, [[y, z], ...]:
 *   'flange' (a casting, Unistrut's flange clamp): the top jaw over the whole length, the back behind the throat (where
 *            the rod hole goes down past the flange's edge), the bottom jaw thickening from its tip (bot[0]) to the
 *            back (bot[1]); U high, T long, the throat X deep and U - top - bot[1] open
 *   'bent'   (a bar bent round on itself, B-Line's C-type): the rod leg under the flange, the set screw's leg above it,
 *            t thick, `leg` long from the bend; the bend (its inside TO across) behind the flange's tip, as short chords
 */
export function clampSide(g) {
  // a clamp drawn by its side outline as read off its drawing (0.99.0), already in the clamp's frame
  if (g.style === 'outline') return g.side;
  if (g.style === 'flange') {
    const zb = g.bot[1], top = g.U - g.top - zb;
    // y back from the jaws' tip in the catalog's side view -> Y = X - y; z up from the bottom -> Z = z - zb
    return [[g.X, top], [g.X, g.U - zb], [g.X - g.T, g.U - zb], [g.X - g.T, -zb], [0, -zb], [g.X, -g.bot[0]], [g.X, 0], [0, 0], [0, top]];
  }
  const r0 = g.TO / 2, r1 = g.TO / 2 + g.t, n = 16;
  const arc = (r, a0, a1) => Array.from({ length: n + 1 }, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / n;
    return [r * Math.cos(a), g.TO / 2 + r * Math.sin(a)];
  });
  // round the inside of the bend from the rod leg's top up to the set screw leg's underside, then back round the outside
  return [[g.leg, 0], ...arc(r0, -Math.PI / 2, -1.5 * Math.PI), [g.leg, g.TO], [g.leg, g.TO + g.t], ...arc(r1, Math.PI / 2, 1.5 * Math.PI), [g.leg, -g.t]];
}

/**
 * A continuous concrete insert's anchors (0.99.0): tabs bent up out of the channel's back at the catalog's pitch. Each tab
 * and the opening its flat strip leaves in the back (rise + hook long, the tab at its -X end, its top bent over the
 * opening) make one unit centred on a pitch mark, the first half a pitch in from the end; a unit that would cross an end
 * is left off. [{x (the tab's -X face), open: [x0, x1] (the opening along X)}].
 */
export function insertAnchors(g) {
  const out = [], t = g.t, unit = t + g.anchor.rise + g.anchor.hook;
  for (let c = -g.L / 2 + g.anchor.pitch / 2; c < g.L / 2 - 1e-9; c += g.anchor.pitch) {
    const x = c - unit / 2;
    if (x < -g.L / 2 + 0.125 || x + unit > g.L / 2 - 0.125) continue;
    out.push({ x, open: [x + t, x + unit] });
  }
  return out;
}
