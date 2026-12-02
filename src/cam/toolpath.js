// MANUFACTURE (CAM): a toolpath as moves, built the way every operation links its passes (pure).
//
//   move = { k: 'rapid' | 'feed', x, y, z, f: 'cut' | 'plunge' | 'ramp' | 'lead' | 'link' | 'finish' (the feed it runs
//            at), arc: null | { c: [cx, cy], cw } (an arc in the XY plane; z may change along it: a helix),
//            comp: 'left' | 'right' | 'off' (the control's cutter compensation turned on / off on this move) }
//        | { k: 'cycle', cyc: 'drill' | 'dwell' | 'peck' | 'chipbreak' | 'tap' | 'bore' | 'boreStop', x, y, z (bottom),
//            r (retract plane), top (hole top), q (peck), p (dwell s), f: 'plunge' }
//        | { k: 'dwell', s }
//   Lathe moves carry x as the radius and z along the spindle (y unused); thread passes are { k: 'thread', ... }.
//
//   new PathBuilder(heights, opts)      .rapid / .feed / .arc / .helix / .retract / .linkTo, -> .moves
//   resolveFeeds(moves, feeds)          every move's feed class to inches per minute
//   pathStats(moves, machine)           { cutLength, rapidLength, cutTime, rapidTime, time, box }
import { fitArcs } from './grid.js';

export class PathBuilder {
  /** heights: { clearance, retract, feed (a distance above the level's top) } */
  constructor(heights, { tol = 0.001 } = {}) {
    this.h = heights;
    this.tol = tol;
    this.moves = [];
    this.at = null;            // where the tool is: [x, y, z]
  }
  get z() { return this.at ? this.at[2] : Infinity; }
  push(m) {
    if (this.at && m.k !== 'cycle' && !m.arc && Math.abs(m.x - this.at[0]) < 1e-7 && Math.abs(m.y - this.at[1]) < 1e-7 && Math.abs(m.z - this.at[2]) < 1e-7 && !m.comp) return;
    this.moves.push(m);
    if (m.k !== 'cycle') this.at = [m.x, m.y, m.z];
  }
  rapid(x, y, z) { this.push({ k: 'rapid', x, y, z }); }
  feed(x, y, z, f = 'cut', extra = null) { this.push({ k: 'feed', x, y, z, f, ...(extra || {}) }); }
  arc(x, y, z, c, cw, f = 'cut') { this.push({ k: 'feed', x, y, z, f, arc: { c, cw } }); }
  /** Up to the retract height (from below: a feed out of the cut when asked, else a rapid). */
  retract(feedOut = false) {
    if (!this.at || this.at[2] >= this.h.retract - 1e-9) return;
    if (feedOut) this.feed(this.at[0], this.at[1], this.h.retract, 'link');
    else this.rapid(this.at[0], this.at[1], this.h.retract);
  }
  /** Over to (x, y) at the retract height, the first move from the clearance height. */
  goOver(x, y) {
    if (!this.at) { this.rapid(x, y, this.h.clearance); this.rapid(x, y, this.h.retract); return; }
    this.retract();
    this.rapid(x, y, this.at[2]);
  }
  /** Down to z at (x, y) from above: rapid to the feed height over `top`, then plunge. */
  plungeTo(x, y, z, top) {
    this.goOver(x, y);
    const zf = Math.min(this.h.retract, Math.max(z, top) + this.h.feed);
    if (this.at[2] > zf) this.rapid(x, y, zf);
    this.feed(x, y, z, 'plunge');
  }
  /** A helix down to z round (cx, cy), radius r, at most `angle` degrees down (ccw: counter-clockwise seen from above). */
  helixTo(cxy, r, z, top, angle = 2, ccw = true) {
    const [x0, y0] = [cxy[0] + r, cxy[1]];
    this.goOver(x0, y0);
    const zs = Math.min(this.h.retract, top + this.h.feed);
    if (this.at[2] > zs) this.rapid(x0, y0, zs);
    const perTurn = 2 * Math.PI * r * Math.tan((Math.max(0.5, angle) * Math.PI) / 180);
    let zc = this.at[2];
    while (zc > z + 1e-9) {
      // half turns (no arc over 180 degrees)
      for (const [hx, hy] of [[cxy[0] - r, cxy[1]], [x0, y0]]) {
        zc = Math.max(z, zc - perTurn / 2);
        this.arc(hx, hy, zc, cxy, !ccw, 'ramp');
      }
    }
    // a full turn at the bottom: the floor of the helix flat
    this.arc(cxy[0] - r, cxy[1], z, cxy, !ccw, 'cut');
    this.arc(x0, y0, z, cxy, !ccw, 'cut');
  }
  /** Along a polyline at its own z (points [x, y, z]) - lines and true arcs within the tolerance where z holds. */
  along(pts, f = 'cut', { arcs = true } = {}) {
    if (!pts.length) return;
    if (!arcs) { for (const p of pts) this.feed(p[0], p[1], p[2], f); return; }
    // runs at one z get arcs; changing z goes as lines
    let run = [pts[0]];
    const flush = () => {
      if (run.length < 2) return;
      for (const s of fitArcs(run.map((p) => [p[0], p[1], p[2]]), this.tol)) {
        if (s.arc) this.arc(s.to[0], s.to[1], s.to[2] ?? run[0][2], s.arc.c, s.arc.cw, f);
        else this.feed(s.to[0], s.to[1], s.to[2] ?? run[0][2], f);
      }
    };
    for (let i = 1; i < pts.length; i++) {
      if (Math.abs(pts[i][2] - run[0][2]) < 1e-9) run.push(pts[i]);
      else { flush(); this.feed(pts[i][0], pts[i][1], pts[i][2], f); run = [pts[i]]; }
    }
    flush();
  }
}

/** Every move's feed class as inches per minute (lathe moves carry inches per turn: ipr). */
export function resolveFeeds(moves, feeds) {
  const by = { cut: feeds.feed, plunge: feeds.plunge, ramp: feeds.ramp, lead: feeds.lead ?? feeds.feed, link: feeds.feed, finish: feeds.finish ?? feeds.feed };
  for (const m of moves) if (m.k === 'feed' || m.k === 'cycle') m.F = by[m.f || 'cut'] ?? feeds.feed;
  return moves;
}

const arcLen = (from, m) => {
  const r = Math.hypot(from[0] - m.arc.c[0], from[1] - m.arc.c[1]);
  let a0 = Math.atan2(from[1] - m.arc.c[1], from[0] - m.arc.c[0]), a1 = Math.atan2(m.y - m.arc.c[1], m.x - m.arc.c[0]);
  let sw = m.arc.cw ? a0 - a1 : a1 - a0;
  sw = ((sw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (sw < 1e-9) sw = 2 * Math.PI;
  return Math.hypot(r * sw, m.z - from[2]);
};
export { arcLen };

/**
 * Lengths and times of a milling toolpath on a machine (rapids at its rapid rate on the longest axis, feeds as
 * programmed; a canned cycle by its strokes). -> { cutLength, rapidLength, cutTime, rapidTime, time (s), box }
 */
export function pathStats(moves, machine, start = null) {
  let at = start;
  let cutL = 0, rapL = 0, cutT = 0, rapT = 0;
  const rapid = machine?.rapid || 500;
  const box = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  const grow = (x, y, z) => { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z); };
  for (const m of moves) {
    if (m.k === 'dwell') { cutT += m.s || 0; continue; }
    if (m.k === 'cycle') {
      const depth = Math.max(0, m.r - m.z);
      const pecks = m.q > 0 ? Math.ceil(depth / m.q) : 1;
      const strokes = m.cyc === 'peck' ? pecks * depth : depth;   // a deep peck goes back to R each time
      const feedL = depth * (m.cyc === 'tap' || m.cyc === 'bore' ? 2 : 1);
      cutL += feedL; cutT += (feedL / Math.max(0.1, m.F || 1)) * 60 + (m.p || 0);
      rapL += strokes; rapT += (strokes / rapid) * 60;
      if (at) { const d = Math.max(Math.abs(m.x - at[0]), Math.abs(m.y - at[1])); rapL += d; rapT += (d / rapid) * 60; }
      at = [m.x, m.y, m.r];
      grow(m.x, m.y, m.z); grow(m.x, m.y, m.r);
      continue;
    }
    if (m.k !== 'rapid' && m.k !== 'feed') continue;
    grow(m.x, m.y, m.z);
    if (!at) { at = [m.x, m.y, m.z]; continue; }
    if (m.k === 'rapid') {
      const d = Math.max(Math.abs(m.x - at[0]), Math.abs(m.y - at[1]), Math.abs(m.z - at[2]));
      rapL += Math.hypot(m.x - at[0], m.y - at[1], m.z - at[2]); rapT += (d / rapid) * 60;
    } else {
      const L = m.arc ? arcLen(at, m) : Math.hypot(m.x - at[0], m.y - at[1], m.z - at[2]);
      cutL += L; cutT += (L / Math.max(0.1, m.F || 1)) * 60;
    }
    at = [m.x, m.y, m.z];
  }
  return { cutLength: cutL, rapidLength: rapL, cutTime: cutT, rapidTime: rapT, time: cutT + rapT, box, end: at };
}
