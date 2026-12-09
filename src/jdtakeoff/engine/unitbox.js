// A unit's drawn box, measured whole (pure). Equipment is drawn as nested rectangles - a roof fan's two or three
// squares, a casing with its own walls drawn inside - and the first pair of lines the reading pairs is the innermost
// (a 23" x 14" fan read 12" x 7"). The box is grown outward through the rectangles that close round it, each side
// within a few inches of the last: the outermost of the nest is the casing. A line further off is the room, a pad or
// another thing: never taken. Points are page points, y up.
import { axisLines } from './geom.js';

/**
 * box: { x0, y0, x1, y1 } (points); segs: the lines near it; ppf: points per foot. -> the grown box (a new object, or
 * the same numbers when nothing closes round it)
 */
export function growUnitBox(box, segs, ppf, { gapFt = 0.35, steps = 6 } = {}) {
  const gap = Math.max(1.5, gapFt * ppf);
  const { H, V } = axisLines(segs, { tol: 0.35, gap: 0.6, minLen: 0.5 });
  let b = { ...box };
  for (let i = 0; i < steps; i++) {
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    // a side's line: within the gap outside the box, running along (nearly) the whole side
    const span = (l, a0, a1) => l.a0 <= a0 + gap && l.a1 >= a1 - gap;
    const pick = (list, ok, dist) => list.filter(ok).sort((p, q) => dist(p) - dist(q))[0] || null;
    const top = pick(H, (l) => l.y > b.y1 + 0.3 && l.y <= b.y1 + gap && span(l, b.x0, b.x1), (l) => l.y - b.y1);
    const bot = pick(H, (l) => l.y < b.y0 - 0.3 && l.y >= b.y0 - gap && span(l, b.x0, b.x1), (l) => b.y0 - l.y);
    const lef = pick(V, (l) => l.x < b.x0 - 0.3 && l.x >= b.x0 - gap && span(l, b.y0, b.y1), (l) => b.x0 - l.x);
    const rig = pick(V, (l) => l.x > b.x1 + 0.3 && l.x <= b.x1 + gap && span(l, b.y0, b.y1), (l) => l.x - b.x1);
    if (!top || !bot || !lef || !rig) break;
    // the lines must close the rectangle: each side's line reaches the corners of the one beside it
    const next = { x0: lef.x, x1: rig.x, y0: bot.y, y1: top.y };
    const closes = top.a0 <= next.x0 + gap && top.a1 >= next.x1 - gap && bot.a0 <= next.x0 + gap && bot.a1 >= next.x1 - gap
      && lef.a0 <= next.y0 + gap && lef.a1 >= next.y1 - gap && rig.a0 <= next.y0 + gap && rig.a1 >= next.y1 - gap;
    if (!closes || (next.x1 - next.x0) > 2 * w + 4 * gap || (next.y1 - next.y0) > 2 * h + 4 * gap) break;
    b = next;
  }
  return b;
}

/**
 * A unit's shape (the stretch it was read from: dir, nrm, u0, u1, rho, dPt, a, b) with its box grown (growUnitBox), for a
 * box square to the sheet's axes: the same shape with its length, width and middle of the whole box. Other angles: as is.
 */
export function growShape(shape, segs, ppf) {
  const [dx, dy] = shape.dir;
  const alongX = Math.abs(dy) < 1e-6, alongY = Math.abs(dx) < 1e-6;
  if (!alongX && !alongY) return shape;
  const half = shape.dPt / 2;
  const [ax, ay] = shape.a, [bx, by] = shape.b;
  const box = { x0: Math.min(ax, bx) - (alongX ? 0 : half), x1: Math.max(ax, bx) + (alongX ? 0 : half), y0: Math.min(ay, by) - (alongY ? 0 : half), y1: Math.max(ay, by) + (alongY ? 0 : half) };
  const g = growUnitBox(box, segs, ppf);
  if (g.x0 === box.x0 && g.x1 === box.x1 && g.y0 === box.y0 && g.y1 === box.y1) return shape;
  const [lx0, lx1, wy0, wy1] = alongX ? [g.x0, g.x1, g.y0, g.y1] : [g.y0, g.y1, g.x0, g.x1];
  const dPt = wy1 - wy0, mid = (wy0 + wy1) / 2;
  const sgn = alongX ? Math.sign(dx) : Math.sign(dy);
  const u0 = sgn >= 0 ? lx0 : -lx1, u1 = sgn >= 0 ? lx1 : -lx0;
  const nrm = shape.nrm, rho = alongX ? nrm[1] * mid : nrm[0] * mid;
  const P = (u) => [dx * u + nrm[0] * rho, dy * u + nrm[1] * rho];
  return { ...shape, u0, u1, rho, dPt, wIn: (dPt / ppf) * 12, a: P(u0), b: P(u1), grown: true };
}

/**
 * A fan or filter box drawn between flexible connectors: the connector is a band of crossed diagonal strokes either
 * end of it, between lines across, and the pairing took it with the casing (a 50" box read 70"). The shape's ends are cut
 * back to the last line across that has such a band outside it and none beyond: the casing's end. Square to the
 * sheet's axes only. -> the shape (a new one when cut, else the same)
 */
export function trimFlex(shape, segs, ppf, { maxFt = 1.6, minStrokes = 5 } = {}) {
  const [dx, dy] = shape.dir;
  if (Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6) return shape;
  const half = shape.dPt / 2;
  const U = (x, y) => dx * x + dy * y, N = (x, y) => shape.nrm[0] * x + shape.nrm[1] * y;
  const across = [], diag = [];
  for (const g of segs) {
    const sx = g.x2 - g.x1, sy = g.y2 - g.y1, L = Math.hypot(sx, sy);
    if (L < 0.5) continue;
    const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
    const u = U(mx, my), r = N(mx, my);
    if (Math.abs(r - shape.rho) > half + 0.5 || u < shape.u0 - 1 || u > shape.u1 + 1) continue;
    const along = Math.abs((sx * dx + sy * dy) / L);
    if (along < 0.05 && L >= 0.7 * shape.dPt) across.push(u);
    else if (along > 0.55 && along < 0.85 && L < 0.8 * shape.dPt) diag.push(u);
  }
  if (diag.length < minStrokes) return shape;
  const reach = maxFt * ppf;
  const cutEnd = (fromStart) => {
    const e = fromStart ? shape.u0 : shape.u1;
    const dist = (u) => (fromStart ? u - e : e - u);
    let best = null;
    for (const u of across) {
      const d = dist(u);
      if (d < 0.1 * ppf || d > reach) continue;
      const inBand = diag.filter((q) => dist(q) >= -1 && dist(q) <= d + 0.5).length;
      const beyond = diag.filter((q) => dist(q) > d + 0.5 && dist(q) <= d + 0.5 * ppf).length;
      if (inBand >= minStrokes && beyond === 0 && (!best || d > best)) best = d;
    }
    return best;
  };
  const c0 = cutEnd(true), c1 = cutEnd(false);
  if (c0 == null && c1 == null) return shape;
  const u0 = shape.u0 + (c0 || 0), u1 = shape.u1 - (c1 || 0);
  if (u1 - u0 < 0.5 * ppf) return shape;
  const P = (u) => [dx * u + shape.nrm[0] * shape.rho, dy * u + shape.nrm[1] * shape.rho];
  return { ...shape, u0, u1, a: P(u0), b: P(u1), trimmed: true };
}

/**
 * A VAV box's casing with its reheat coil: the coil is drawn as a crossed-hatch band butting the casing, between lines
 * across (the casing piece the reading cuts is only the plain part: 17" of a 36" box). The casing's ends are moved out
 * over a hatched band that touches them, to the last line across it. Square to the sheet's axes only.
 * -> the shape (a new one when extended, else the same)
 */
export function extendOverHatch(shape, segs, ppf, { maxFt = 3, minStrokes = 5 } = {}) {
  const [dx, dy] = shape.dir;
  if (Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6) return shape;
  const half = shape.dPt / 2;
  const U = (x, y) => dx * x + dy * y, N = (x, y) => shape.nrm[0] * x + shape.nrm[1] * y;
  const reach = maxFt * ppf;
  const across = [], diag = [];
  for (const g of segs) {
    const sx = g.x2 - g.x1, sy = g.y2 - g.y1, L = Math.hypot(sx, sy);
    if (L < 0.5) continue;
    const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
    const u = U(mx, my), r = N(mx, my);
    if (Math.abs(r - shape.rho) > half + 0.5 || u < shape.u0 - reach || u > shape.u1 + reach) continue;
    const along = Math.abs((sx * dx + sy * dy) / L);
    if (along < 0.05 && L >= 0.7 * shape.dPt) across.push(u);
    else if (along > 0.55 && along < 0.85 && L >= 0.25 * shape.dPt && L < 1.6 * shape.dPt) diag.push(u); // (a coil's hatch runs corner to corner)
  }
  const grow = (fromStart) => {
    const e = fromStart ? shape.u0 : shape.u1;
    const dist = (u) => (fromStart ? e - u : u - e); // outward
    let best = 0;
    for (const u of across) {
      const d = dist(u);
      if (d < 0.1 * ppf || d > reach) continue;
      const inBand = diag.filter((q) => dist(q) >= -1 && dist(q) <= d + 0.5).length;
      const beyond = diag.filter((q) => dist(q) > d + 0.5 && dist(q) <= d + 0.5 * ppf).length;
      // the hatch must start at the casing's end: a stroke within a foot of it
      const touches = diag.some((q) => dist(q) >= -1 && dist(q) <= 0.6 * ppf);
      if (touches && inBand >= minStrokes && beyond === 0 && d > best) best = d;
    }
    return best;
  };
  const g0 = grow(true), g1 = grow(false);
  if (!g0 && !g1) return shape;
  const u0 = shape.u0 - g0, u1 = shape.u1 + g1;
  const P = (u) => [dx * u + shape.nrm[0] * shape.rho, dy * u + shape.nrm[1] * shape.rho];
  return { ...shape, u0, u1, a: P(u0), b: P(u1), extended: true };
}

/**
 * A packaged unit drawn with its sections (a filter section, a fan section, a coil) is paired by the reading at one
 * section: the inner lines are its sections, the outer outline is the unit. The box is grown to the largest closed
 * rectangle round it with no side more than `maxFt` out: each side a line (lines within 2.5 points are one) running along
 * most of the side, the four meeting, the whole no more than eight times the section's area. A section is never made
 * smaller: nothing closing round it leaves it as it is. box: { x0, y0, x1, y1 }; segs: the lines near it.
 */
export function growOuter(box, segs, ppf, { maxFt = 4, cover = 0.85 } = {}) {
  const { H, V } = axisLines(segs, { tol: 2.5, gap: 1.5, minLen: 0.5 });
  const reach = maxFt * ppf;
  const cov = (lines, c, a0, a1) => {
    // the part of a0..a1 the lines at c (within 2.5) cover
    const iv = lines.filter((l) => Math.abs((l.y ?? l.x) - c) <= 2.5).map((l) => [Math.max(a0, l.a0), Math.min(a1, l.a1)]).filter(([s, e]) => e > s).sort((p, q) => p[0] - q[0]);
    let end = a0, got = 0;
    for (const [s, e] of iv) { if (e <= end) continue; got += e - Math.max(s, end); end = e; }
    return a1 > a0 ? got / (a1 - a0) : 0;
  };
  const ys = (lo, hi) => [...new Set(H.filter((l) => l.y >= lo && l.y <= hi).map((l) => Math.round(l.y * 2) / 2))];
  const xs = (lo, hi) => [...new Set(V.filter((l) => l.x >= lo && l.x <= hi).map((l) => Math.round(l.x * 2) / 2))];
  const tops = ys(box.y1 - 1, box.y1 + reach), bots = ys(box.y0 - reach, box.y0 + 1);
  const lefs = xs(box.x0 - reach, box.x0 + 1), rigs = xs(box.x1 - 1, box.x1 + reach);
  const area0 = (box.x1 - box.x0) * (box.y1 - box.y0);
  let best = null;
  for (const t of tops) for (const b of bots) {
    if (t - b <= 0) continue;
    for (const l of lefs) for (const r of rigs) {
      if (r - l <= 0) continue;
      const area = (r - l) * (t - b);
      if (area > 8 * area0 || (best && area <= best.area)) continue;
      if (cov(H, t, l, r) < cover || cov(H, b, l, r) < cover || cov(V, l, b, t) < cover || cov(V, r, b, t) < cover) continue;
      best = { x0: l, x1: r, y0: b, y1: t, area };
    }
  }
  return best && best.area > area0 * 1.02 ? { x0: best.x0, x1: best.x1, y0: best.y0, y1: best.y1 } : box;
}

/** growOuter for a unit's shape (square to the sheet's axes): the same shape with the outer outline's length, width and middle. */
export function growOuterShape(shape, segs, ppf) {
  const [dx, dy] = shape.dir;
  const alongX = Math.abs(dy) < 1e-6, alongY = Math.abs(dx) < 1e-6;
  if (!alongX && !alongY) return shape;
  const half = shape.dPt / 2;
  const [ax, ay] = shape.a, [bx, by] = shape.b;
  const box = { x0: Math.min(ax, bx) - (alongX ? 0 : half), x1: Math.max(ax, bx) + (alongX ? 0 : half), y0: Math.min(ay, by) - (alongY ? 0 : half), y1: Math.max(ay, by) + (alongY ? 0 : half) };
  const g = growOuter(box, segs, ppf);
  if (g === box) return shape;
  const [lx0, lx1, wy0, wy1] = alongX ? [g.x0, g.x1, g.y0, g.y1] : [g.y0, g.y1, g.x0, g.x1];
  const dPt = wy1 - wy0, mid = (wy0 + wy1) / 2;
  const sgn = alongX ? Math.sign(dx) : Math.sign(dy);
  const u0 = sgn >= 0 ? lx0 : -lx1, u1 = sgn >= 0 ? lx1 : -lx0;
  const rho = alongX ? shape.nrm[1] * mid : shape.nrm[0] * mid;
  const P = (u) => [dx * u + shape.nrm[0] * rho, dy * u + shape.nrm[1] * rho];
  return { ...shape, u0, u1, rho, dPt, wIn: (dPt / ppf) * 12, a: P(u0), b: P(u1), grown: true };
}

/**
 * (tk1) The smallest closed rectangle round a point, square to the sheet's axes: an air handler's outline found from its
 * tag, written inside it, where its walls are too far apart to read as a duct's pair. Each side a line (within 2.5 points
 * one) covering `cover` of the side, the four meeting; no more than `maxLen` ft long, no more than `maxWid` wide, no
 * shorter than `minLen`. segs: the lines near the point; at: [x, y]. -> { x0, y0, x1, y1 } or null.
 */
export function boxAroundPoint(segs, at, ppf, { minLen = 6, maxLen = 40, maxWid = 20, minWid = 3, cover = 0.95, tries = 10 } = {}) {
  const { H, V } = axisLines(segs, { tol: 2.5, gap: 1.5, minLen: 0.5 });
  const [cx, cy] = at;
  const hs = H.filter((l) => l.a1 - l.a0 >= 0.5 * minLen * ppf && l.a0 <= cx && l.a1 >= cx);
  const vs = V.filter((l) => l.a1 - l.a0 >= 0.5 * minWid * ppf && l.a0 <= cy && l.a1 >= cy);
  const near = (list, key, sign) => {
    const seen = new Map();
    for (const l of list) { const c = Math.round(l[key] * 2) / 2; if ((c - (key === 'y' ? cy : cx)) * sign > 0 && !seen.has(c)) seen.set(c, Math.abs(c - (key === 'y' ? cy : cx))); }
    return [...seen.entries()].sort((p, q) => p[1] - q[1]).slice(0, tries).map((e) => e[0]);
  };
  const tops = near(hs, 'y', 1), bots = near(hs, 'y', -1), lefs = near(vs, 'x', -1), rigs = near(vs, 'x', 1);
  const cov = (lines, c, a0, a1) => {
    const iv = lines.filter((l) => Math.abs((l.y ?? l.x) - c) <= 2.5).map((l) => [Math.max(a0, l.a0), Math.min(a1, l.a1)]).filter(([s, e]) => e > s).sort((p, q) => p[0] - q[0]);
    let end = a0, got = 0;
    for (const [s, e] of iv) { if (e <= end) continue; got += e - Math.max(s, end); end = e; }
    return a1 > a0 ? got / (a1 - a0) : 0;
  };
  let best = null;
  for (const t of tops) for (const b of bots) {
    const w = (t - b) / ppf;
    if (w < minWid || w > maxWid) continue;
    for (const l of lefs) for (const r of rigs) {
      const len = (r - l) / ppf;
      if (len < minLen || len > maxLen || (best && (r - l) * (t - b) >= best.area)) continue;
      if (cov(H, t, l, r) < cover || cov(H, b, l, r) < cover || cov(V, l, b, t) < cover || cov(V, r, b, t) < cover) continue;
      best = { x0: l, x1: r, y0: b, y1: t, area: (r - l) * (t - b) };
    }
  }
  return best ? { x0: best.x0, y0: best.y0, x1: best.x1, y1: best.y1 } : null;
}
