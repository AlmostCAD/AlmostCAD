// (0.115.0 m115) Round holes an Extrude cut makes: a profile that is one whole circle (no islands) cut into the part is
// a hole the drawing's Hole & Thread note and Hole Table offer, as the Hole feature's own are (`result.holes`). Its
// place is the circle's centre on the profile plane (moved by the start offset), its direction the way the cut runs,
// its depth the cut's length; a cut run Through All is a through hole. Nothing about the shape changes.
import { V, P, arcSweepDir } from '../occ.js';

/** The circle a loop of co-circular arcs closes ({c, r} in the sketch frame), else null. */
export function loopCircle(loop) {
  if (!Array.isArray(loop) || !loop.length || !loop.every((g) => g.type === 'arc' && Array.isArray(g.c) && g.r > 0)) return null;
  const c0 = loop[0].c, r0 = loop[0].r;
  if (!loop.every((g) => Math.hypot(g.c[0] - c0[0], g.c[1] - c0[1]) < 1e-9 && Math.abs(g.r - r0) < 1e-9)) return null;
  const total = loop.reduce((a, g) => a + Math.abs(arcSweepDir(g)), 0);
  return Math.abs(total - Math.PI * 2) < 1e-6 ? { c: c0, r: r0 } : null;
}

/**
 * The holes of an Extrude cut: `spans` = [{ region, frame, n, a0, a1, all }] (the profile, its frame, the direction,
 * where the cut starts and ends along it, whether that end is Through All). Returns [{ k, p, d, dia, through, depth,
 * kind: 'simple', cut: true }].
 *
 * (0.118.0 c118d) `measure({ c, n, r, a0, a1, frame, c2 })` (optional: the kernel's, solid.js) finds the material the
 * cut runs through along the hole's axis (c + n t): { entry, exit, through } as t values, or null when the cut takes
 * nothing out there (no hole). The hole then starts where the material starts (not on the sketch plane, nor 100 in
 * off it for a cut run Through All both ways), its depth is the material it went through, and it is THRU when nothing
 * is left past its end (a 1 in cut exactly through a 1 in plate is THRU, not 1 in deep).
 */
export function roundCutHoles(spans, measure = null) {
  const out = [];
  for (const s of spans || []) {
    if (!s?.region || (s.region.holes || []).length) continue;
    const circ = loopCircle(s.region.outer);
    if (!circ || !(Number.isFinite(s.a0) && Number.isFinite(s.a1)) || Math.abs(s.a1 - s.a0) < 1e-9) continue;
    const n = V.norm(s.n);
    const sgn = s.a1 >= s.a0 ? 1 : -1;
    const c = P(s.frame, circ.c);
    let a0 = s.a0, through = !!s.all, depth = s.all ? 0 : Math.abs(s.a1 - s.a0);
    if (measure) {
      let m;
      try { m = measure({ c, n, r: circ.r, a0: s.a0, a1: s.a1, frame: s.frame, c2: circ.c }); } catch { m = undefined; }
      if (m === null) continue;
      if (m && Number.isFinite(m.entry) && Number.isFinite(m.exit)) {
        a0 = m.entry;
        through = !!m.through;
        depth = through ? 0 : Math.abs(m.exit - m.entry);
      }
    }
    const fix = (x) => Math.round(x * 1e9) / 1e9 + 0;
    out.push({
      k: out.length, p: V.add(c, V.mul(n, a0)).map(fix), d: V.mul(n, sgn).map((x) => x + 0), dia: 2 * circ.r,
      through, depth: fix(depth), kind: 'simple', cut: true,
    });
  }
  return out;
}
