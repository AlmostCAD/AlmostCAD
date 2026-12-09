// Air device symbols on a plan (pure), geometry first: a diffuser or grille is drawn as its face to scale - a box of
// the schedule's face size (24 x 24 at 1/8" = 1'-0" is 18 points) - with an X across it (supply) or one diagonal
// (return, exhaust, transfer), often a circle for a round neck. No model, no template: boxes of the sizes the
// schedule names, checked for their diagonals.
//
//   box = { x0, y0, x1, y1, cx, cy, w, h, diag: 'x' | 'one' | 'none', neckPt (a round neck's diameter in points, or
//           null), score }
import { coverage, SegIndex } from './geom.js';

/**
 * Boxes of the given sizes (points; [w, h] pairs, both ways round): two opposite corners where a horizontal and a
 * vertical line end together, one box size apart, and all four sides drawn (pieces on the side's line count together:
 * a side broken where a duct or a neck meets it still counts). opts: { tol: share of the size a side may be off
 * (0.08), cover: share of each side that must be drawn (0.65) }.
 */
export function findBoxes(segs, sizes, { tol = 0.08, cover = 0.65, index = null } = {}) {
  const idx = index || new SegIndex(segs);
  // the corners: ends of a horizontal and a vertical piece that meet; dir = where the two pieces go from there
  const ends = [];
  segs.forEach((s) => {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    if (Math.abs(dy) <= 0.2 && Math.abs(dx) >= 0.8) {
      ends.push({ h: true, x: s.x1, y: s.y1, d: Math.sign(dx) }, { h: true, x: s.x2, y: s.y2, d: -Math.sign(dx) });
    } else if (Math.abs(dx) <= 0.2 && Math.abs(dy) >= 0.8) {
      ends.push({ h: false, x: s.x1, y: s.y1, d: Math.sign(dy) }, { h: false, x: s.x2, y: s.y2, d: -Math.sign(dy) });
    }
  });
  const C = 4;
  const grid = new Map();
  const gk = (x, y) => Math.floor(x / C) * 100003 + Math.floor(y / C);
  for (const e of ends) if (!e.h) { const k = gk(e.x, e.y); (grid.get(k) || grid.set(k, []).get(k)).push(e); }
  const corners = new Map(); // 'hx,vy' quadrant -> list
  const seenC = new Set();
  for (const e of ends) {
    if (!e.h) continue;
    for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) {
      const l = grid.get(gk(e.x + ix * C, e.y + iy * C));
      if (!l) continue;
      for (const v of l) {
        if (Math.abs(v.x - e.x) > 0.8 || Math.abs(v.y - e.y) > 0.8) continue;
        const q = `${e.d},${v.d}`;
        const key = `${q}|${Math.round(v.x * 4)}|${Math.round(e.y * 4)}`;
        if (seenC.has(key)) continue;
        seenC.add(key);
        (corners.get(q) || corners.set(q, []).get(q)).push({ x: v.x, y: e.y });
      }
    }
  }
  const cgrid = (list) => {
    const m = new Map();
    for (const c of list || []) { const k = gk(c.x, c.y); (m.get(k) || m.set(k, []).get(k)).push(c); }
    return m;
  };
  const TR = cgrid(corners.get('-1,-1')), BR = cgrid(corners.get('-1,1'));
  const near = (m, x, y, tx, ty) => {
    const out = [];
    for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) {
      const l = m.get(gk(x + ix * C, y + iy * C));
      if (l) for (const c of l) if (Math.abs(c.x - x) <= tx && Math.abs(c.y - y) <= ty) out.push(c);
    }
    return out;
  };
  // how much of a side is drawn: the pieces along its line
  const side = (horiz, at, a0, a1) => {
    const ids = horiz ? idx.query(a0 - 0.5, at - 0.5, a1 + 0.5, at + 0.5) : idx.query(at - 0.5, a0 - 0.5, at + 0.5, a1 + 0.5);
    const iv = [];
    for (const i of ids) {
      const s = segs[i];
      if (horiz) { if (Math.abs(s.y1 - at) <= 0.5 && Math.abs(s.y2 - at) <= 0.5) iv.push([Math.min(s.x1, s.x2), Math.max(s.x1, s.x2)]); }
      else if (Math.abs(s.x1 - at) <= 0.5 && Math.abs(s.x2 - at) <= 0.5) iv.push([Math.min(s.y1, s.y2), Math.max(s.y1, s.y2)]);
    }
    return coverage(iv, a0, a1);
  };
  const want = [];
  for (const [w, h] of sizes) {
    want.push([w, h]);
    if (Math.abs(w - h) > 0.5) want.push([h, w]);
  }
  const out = [];
  const seen = new Set();
  const tryBox = (x0, y0, x1, y1) => {
    const key = `${Math.round(x0)}|${Math.round(y0)}|${Math.round(x1)}|${Math.round(y1)}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (side(true, y0, x0, x1) < cover || side(true, y1, x0, x1) < cover || side(false, x0, y0, y1) < cover || side(false, x1, y0, y1) < cover) return;
    out.push({ x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 });
  };
  for (const [w, h] of want) {
    const tw = Math.max(0.8, tol * w), th = Math.max(0.8, tol * h);
    // bottom left -> top right, and top left -> bottom right
    for (const c of corners.get('1,1') || []) for (const o of near(TR, c.x + w, c.y + h, tw, th)) tryBox(c.x, c.y, o.x, o.y);
    for (const c of corners.get('1,-1') || []) for (const o of near(BR, c.x + w, c.y - h, tw, th)) tryBox(c.x, o.y, o.x, c.y);
  }
  return out;
}

/**
 * What is drawn inside a box: its diagonals ('x' both, 'one' one, 'none'), a round neck (the diameter of the ring of
 * short pieces around its middle, points), and how well it reads as an air device (score 0..1).
 */
export function readBox(box, segs, index) {
  const ids = index.query(box.x0 - 0.5, box.y0 - 0.5, box.x1 + 0.5, box.y1 + 0.5);
  const { x0, y0, x1, y1 } = box;
  const W = x1 - x0, H = y1 - y0;
  // the two diagonals: (x0,y0)-(x1,y1) and (x0,y1)-(x1,y0), each as a stretch 0..1 along it
  const d1 = [], d2 = [];
  const ring = []; // ends of short pieces inside the box: [distance from the middle, angle]
  const L1 = Math.hypot(W, H);
  for (const i of ids) {
    const s = segs[i];
    const inside = (x, y) => x >= x0 - 0.6 && x <= x1 + 0.6 && y >= y0 - 0.6 && y <= y1 + 0.6;
    if (!inside(s.x1, s.y1) || !inside(s.x2, s.y2)) continue;
    // distance of both ends from each diagonal line
    const off1 = (x, y) => Math.abs((x - x0) * H - (y - y0) * W) / L1; // from (x0,y0)-(x1,y1)
    const off2 = (x, y) => Math.abs((x - x0) * -H - (y - y1) * W) / L1; // from (x0,y1)-(x1,y0)
    const along1 = (x, y) => ((x - x0) * W + (y - y0) * H) / (L1 * L1);
    const along2 = (x, y) => ((x - x0) * W - (y - y1) * H) / (L1 * L1);
    const slen = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (off1(s.x1, s.y1) < 0.8 && off1(s.x2, s.y2) < 0.8 && slen > 0.5) d1.push([Math.min(along1(s.x1, s.y1), along1(s.x2, s.y2)), Math.max(along1(s.x1, s.y1), along1(s.x2, s.y2))]);
    else if (off2(s.x1, s.y1) < 0.8 && off2(s.x2, s.y2) < 0.8 && slen > 0.5) d2.push([Math.min(along2(s.x1, s.y1), along2(s.x2, s.y2)), Math.max(along2(s.x1, s.y1), along2(s.x2, s.y2))]);
    else if (slen <= 3) {
      for (const [px, py] of [[s.x1, s.y1], [s.x2, s.y2]]) ring.push([Math.hypot(px - box.cx, py - box.cy), Math.atan2(py - box.cy, px - box.cx)]);
    }
  }
  const c1 = coverage(d1, 0, 1), c2 = coverage(d2, 0, 1);
  const diag = c1 >= 0.3 && c2 >= 0.3 ? 'x' : Math.max(c1, c2) >= 0.45 && Math.min(c1, c2) < 0.15 ? 'one' : 'none';
  // a round neck: the smallest radius many short pieces' ends sit at, all the way round (5 of 8 directions)
  let neckPt = null;
  if (ring.length >= 10) {
    const lo = 1.2, hi = 0.42 * Math.min(W, H);
    const counts = [];
    for (let r = lo; r <= hi; r += 0.25) counts.push([r, ring.filter(([d]) => Math.abs(d - r) <= 0.3).length]);
    const max = Math.max(0, ...counts.map((c) => c[1]));
    for (const [r, n] of counts) {
      if (n < Math.max(8, 0.6 * max)) continue;
      // refine to the peak around r, then check it goes round
      const near = counts.filter(([q]) => Math.abs(q - r) <= 0.5).sort((a, b) => b[1] - a[1])[0];
      const pts = ring.filter(([d]) => Math.abs(d - near[0]) <= 0.3);
      const oct = new Set(pts.map(([, a]) => Math.floor(((a + Math.PI) / (2 * Math.PI)) * 8) % 8));
      if (oct.size >= 5) { neckPt = 2 * (pts.reduce((sum, [d]) => sum + d, 0) / pts.length); break; }
    }
  }
  const score = diag === 'x' ? 0.6 + 0.4 * Math.min(1, (c1 + c2) / 1.2) : diag === 'one' ? 0.5 + 0.5 * Math.max(c1, c2) : 0;
  return { ...box, diag, c1, c2, neckPt, score };
}

/**
 * (round 7) Round air devices: an X with a ring round it of a size the schedule names - a duct mounted diffuser drawn as a
 * small ring with an X in it inside a dashed ring of its face size was never found (only square faces were looked for),
 * and its "TYP. OF n" tag put them all where its leader ended. sizesPt: the schedule's faces (square or round) and round
 * necks, [{ dia, face }] in points. A device as findAirDevices' boxes: its w and h its face ring's diameter, diag 'x' (an
 * X is a supply's), round: true. The X: four arms out from the middle or two diagonals across it; a ring: short
 * pieces' ends at one distance all the way round (5 of 8 directions), or a dashed ring's arcs on two opposite sides; a
 * ring of a face size with a ring inside it (one ring with an X is a round duct turning up or down).
 */
export function findRoundDevices(segs, sizesPt, opts = {}) {
  const sizes = (sizesPt || []).filter((z) => z.dia > 2);
  if (!sizes.length) return [];
  const index = opts.index || new SegIndex(segs);
  const maxR = 0.62 * Math.max(...sizes.map((z) => z.dia));
  // the X's strokes: short straight pieces at 45 degrees, rising or falling
  const ups = [], downs = [];
  for (const s of segs) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy);
    if (L < 1 || L > 2.2 * maxR) continue;
    if (Math.abs(Math.abs(dx) - Math.abs(dy)) / L > 0.12) continue;
    (Math.sign(dx) === Math.sign(dy) ? ups : downs).push(s);
  }
  if (!ups.length || !downs.length) return [];
  const near = (s, x, y) => {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - s.x1) * dx + (y - s.y1) * dy) / L2)) : 0;
    return Math.hypot(s.x1 + dx * t - x, s.y1 + dy * t - y);
  };
  const far = (s, x, y) => Math.max(Math.hypot(s.x1 - x, s.y1 - y), Math.hypot(s.x2 - x, s.y2 - y));
  const dIndex = new SegIndex(downs);
  // the middles: where a rising and a falling stroke's lines cross, both strokes reaching close to it (an arm from near
  // the middle, or a diagonal through it) and no further out than a ring could be
  const mids = [];
  for (const u of ups) {
    const x0 = Math.min(u.x1, u.x2), x1 = Math.max(u.x1, u.x2), y0 = Math.min(u.y1, u.y2), y1 = Math.max(u.y1, u.y2);
    for (const i of dIndex.query(x0 - maxR, y0 - maxR, x1 + maxR, y1 + maxR)) {
      const d = downs[i];
      const ax = u.x2 - u.x1, ay = u.y2 - u.y1, bx = d.x2 - d.x1, by = d.y2 - d.y1;
      const den = ax * by - ay * bx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((d.x1 - u.x1) * by - (d.y1 - u.y1) * bx) / den;
      const x = u.x1 + ax * t, y = u.y1 + ay * t;
      if (near(u, x, y) > 0.45 * maxR || near(d, x, y) > 0.45 * maxR || far(u, x, y) > maxR || far(d, x, y) > maxR) continue;
      if (!mids.some((m) => Math.hypot(m.x - x, m.y - y) < 1.5)) mids.push({ x, y });
    }
  }
  // its X: strokes on lines through the middle, out towards 3 or 4 of the diagonal directions (an arm each way, or a
  // diagonal across, two ways) - a dashed ring's or a leader's strokes that cross nearby are no X
  const strokes = [...ups, ...downs];
  const sIndex = new SegIndex(strokes);
  const arms = (m) => {
    const ways = new Set();
    for (const i of sIndex.query(m.x - maxR, m.y - maxR, m.x + maxR, m.y + maxR)) {
      const s = strokes[i];
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy);
      if (Math.abs((m.x - s.x1) * dy - (m.y - s.y1) * dx) / L > 0.8) continue;
      if (near(s, m.x, m.y) > 0.45 * maxR || far(s, m.x, m.y) > maxR) continue;
      for (const [px, py] of [[s.x1, s.y1], [s.x2, s.y2]]) {
        if (Math.hypot(px - m.x, py - m.y) < 1) continue;
        ways.add((px > m.x ? 1 : 0) + (py > m.y ? 2 : 0));
      }
    }
    return ways.size;
  };
  const out = [];
  for (const m of mids) {
    m.arms = arms(m);
    if (m.arms < 3) continue;
    // short pieces' ends round it: distance, direction (8 ways)
    const ring = [];
    for (const i of index.query(m.x - maxR - 1, m.y - maxR - 1, m.x + maxR + 1, m.y + maxR + 1)) {
      const s = segs[i];
      if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > Math.max(3, 0.35 * maxR)) continue;
      for (const [px, py] of [[s.x1, s.y1], [s.x2, s.y2]]) {
        const r = Math.hypot(px - m.x, py - m.y);
        if (r < 1.5 || r > maxR + 0.5) continue;
        ring.push([r, Math.floor(((Math.atan2(py - m.y, px - m.x) + Math.PI) / (2 * Math.PI)) * 8) % 8]);
      }
    }
    // the rings: a distance with ends all the way round, or on two opposite sides (a dashed throw ring's arcs)
    const rings = [];
    for (let r = 2; r <= maxR; r += 0.25) {
      const pts = ring.filter(([d]) => Math.abs(d - r) <= 0.35);
      if (pts.length < 6) continue;
      const oct = new Set(pts.map(([, o]) => o));
      const opposite = [0, 1, 2, 3].filter((o) => oct.has(o) && oct.has(o + 4)).length;
      if (oct.size >= 5 || (oct.size >= 4 && opposite >= 2)) {
        const mean = pts.reduce((a, [d]) => a + d, 0) / pts.length;
        if (!rings.some((q) => Math.abs(q - mean) < 1)) rings.push(mean);
      }
    }
    if (!rings.length) continue;
    // a ring of a face size the schedule names (12%): a round duct turning down is drawn as an X in its ring too, of the
    // duct's size - a face is bigger
    const face = rings.map((r) => [r, Math.min(...sizes.filter((z) => z.face).map((z) => Math.abs(2 * r - z.dia) / z.dia))]).filter(([, e]) => e <= 0.12).sort((p, q) => p[1] - q[1])[0];
    if (!face) continue;
    // and a ring inside it (its neck, its cone): a round riser or drop is one ring with an X, whatever its size
    if (!rings.some((r) => r < 0.8 * face[0])) continue;
    const R = face[0];
    out.push({ x0: m.x - R, y0: m.y - R, x1: m.x + R, y1: m.y + R, cx: m.x, cy: m.y, w: 2 * R, h: 2 * R, diag: 'x', c1: 1, c2: 1, neckPt: null, score: 0.6 + 0.1 * m.arms - 0.5 * face[1], round: true });
  }
  // one device per place: the best of ones that overlap
  out.sort((p, q) => q.score - p.score);
  const kept = [];
  for (const d of out) if (!kept.some((k) => Math.hypot(k.cx - d.cx, k.cy - d.cy) < 0.5 * Math.max(k.w, d.w))) kept.push(d);
  return kept;
}

/**
 * A circle drawn as one closed path of short chords (a curve flattened): its middle and radius by least squares, or null
 * when the points are not on one circle all the way round (an arc, a polygon of few sides, a wiggle).
 */
export function circleOfPath(segs) {
  if (segs.length < 8 || segs.length > 120) return null;
  const pts = [];
  // (the chords' middles too: a polygon of few sides has its corners on a circle, its sides' middles inside it)
  for (const g of segs) pts.push([g.x1, g.y1], [(g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2], [g.x2, g.y2]);
  return circleOfPoints(pts);
}

/** A circle drawn as curves (a PDF circle: four or eight Beziers), sampled: the same fit. curves: [{ q: [8 numbers] }] */
export function circleOfCurves(curves) {
  if (curves.length < 4 || curves.length > 16) return null;
  const pts = [];
  for (const { q } of curves) {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
      pts.push([a * q[0] + b * q[2] + c * q[4] + d * q[6], a * q[1] + b * q[3] + c * q[5] + d * q[7]]);
    }
  }
  return circleOfPoints(pts);
}

function circleOfPoints(pts) {
  let n = 0, sx = 0, sy = 0;
  for (const [x, y] of pts) { n++; sx += x; sy += y; }
  const mx = sx / n, my = sy / n;
  // Kasa fit: x2 + y2 + Dx + Ey + F = 0
  let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of pts) {
    const u = x - mx, v = y - my;
    suu += u * u; suv += u * v; svv += v * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const uc = ((suuu + suvv) * svv - (svvv + svuu) * suv) / (2 * det);
  const vc = ((svvv + svuu) * suu - (suuu + suvv) * suv) / (2 * det);
  const cx = mx + uc, cy = my + vc;
  let rs = 0;
  for (const [x, y] of pts) rs += Math.hypot(x - cx, y - cy);
  const R = rs / n;
  if (!(R > 1)) return null;
  let worst = 0;
  const ways = new Set();
  for (const [x, y] of pts) { worst = Math.max(worst, Math.abs(Math.hypot(x - cx, y - cy) - R)); ways.add(Math.floor(((Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI)) * 8) % 8); }
  if (worst > 0.025 * R + 0.15 || ways.size < 8) return null;
  return { cx, cy, R };
}

/**
 * (tk1) Round air devices drawn as circles only - a face ring with its neck ring inside it, no X (a round diffuser of
 * a school's or an office's plan; the older finder wants an X). `types`: { necks: [dia in points of the schedule's
 * round necks], faces: [dia in points of its round faces] }. A face is a ring whose diameter is a round face's (within
 * 12%) or, with the schedule giving no round face, 1.35 to 3.2 times a neck's with a ring of that neck's diameter
 * inside it, both circles about one middle. A ring with a ring inside it and nothing more is a round diffuser only
 * where the schedule says it is one; a lone ring (a round duct's end, a riser) never is. -> devices as findAirDevices'
 * boxes (round: true, diag 'none', neckPt the inner ring's diameter).
 */
export function findRingDevices(segs, types, opts = {}) {
  const necks = (types?.necks || []).filter((d) => d > 2), faces = (types?.faces || []).filter((d) => d > 2);
  if (!necks.length && !faces.length) return [];
  const byPath = new Map();
  for (const g of segs) {
    if (g.p == null) continue;
    if (Math.hypot(g.x2 - g.x1, g.y2 - g.y1) > 40) continue;
    (byPath.get(g.p) || byPath.set(g.p, []).get(g.p)).push(g);
  }
  const circles = [];
  for (const list of byPath.values()) { const c = circleOfPath(list); if (c) circles.push(c); }
  // (a PDF's circles are Beziers, kept apart from its lines: one path's curves)
  const maxDia = 1.1 * Math.max(...faces, ...necks.map((d) => 3.2 * d));
  const cByPath = new Map();
  for (const k of opts.curves || []) {
    const q = k.q;
    const x0 = Math.min(q[0], q[6]), x1 = Math.max(q[0], q[6]), y0 = Math.min(q[1], q[7]), y1 = Math.max(q[1], q[7]);
    if (x1 - x0 > maxDia || y1 - y0 > maxDia) continue;
    (cByPath.get(k.p) || cByPath.set(k.p, []).get(k.p)).push(k);
  }
  for (const list of cByPath.values()) { const c = circleOfCurves(list); if (c) circles.push(c); }
  if (circles.length < 2) return [];
  const near = (a, b, tol) => Math.abs(a - b) <= tol * b;
  const out = [];
  const used = new Set();
  circles.sort((p, q) => q.R - p.R);
  for (let i = 0; i < circles.length; i++) {
    if (used.has(i)) continue;
    const o = circles[i];
    const inner = circles.map((c, k) => ({ c, k })).filter(({ c, k }) => k !== i && !used.has(k) && c.R < 0.85 * o.R && Math.hypot(c.cx - o.cx, c.cy - o.cy) <= Math.max(0.8, 0.06 * o.R));
    if (!inner.length) continue;
    const dia = 2 * o.R;
    let ok = null;
    if (faces.some((f) => near(dia, f, 0.12))) ok = inner.sort((p, q) => q.c.R - p.c.R)[0];
    else if (!faces.length) ok = inner.find(({ c }) => necks.some((nk) => near(2 * c.R, nk, 0.12)) && dia >= 1.35 * 2 * c.R && dia <= 3.2 * 2 * c.R);
    if (!ok) continue;
    used.add(i); inner.forEach(({ k }) => used.add(k));
    out.push({ x0: o.cx - o.R, y0: o.cy - o.R, x1: o.cx + o.R, y1: o.cy + o.R, cx: o.cx, cy: o.cy, w: dia, h: dia, diag: 'none', c1: 0, c2: 0, neckPt: 2 * ok.c.R, score: 0.55 + 0.05 * inner.length, round: true, ring: true });
  }
  return out;
}

/** Air device symbols in a set of lines: boxes of the face sizes (points) that carry a diagonal. */
/**
 * (round 7) Registers and grilles on a duct's side (duct mounted: an open ceiling's exhaust and supply registers): a
 * small box against one of the duct's walls, inside the duct or outside it, as long along the wall as the register is
 * wide (its neck or face, as the schedule gives it) and a few inches deep - no X, no diagonal. They were never found
 * (only faces with their diagonals were looked for): their tags were counted where their leaders ended, on the duct's
 * line, and the side they stand on was lost. lensPt: the widths to look for (points); ppf: points per foot. A box is one
 * when one long side lies on a long line (the duct's wall, twice its length or more, running past both its ends)
 * and the other does not, 1" to 8" apart (and no deeper than 0.6 of its length), both short sides drawn. A device as
 * findAirDevices' boxes (diag 'none', score 0.55) with wall: the middle of its side on the duct's wall, [x, y] points.
 * Axis-aligned, as findBoxes.
 */
export function findWallGrilles(segs, lensPt, { index = null, ppf = 0 } = {}) {
  const lens = [...new Set((lensPt || []).filter((l) => l > 2).map((l) => Math.round(l * 4) / 4))];
  if (!lens.length || !(ppf > 0)) return [];
  const idx = index || new SegIndex(segs);
  const inch = ppf / 12;
  const span = (horiz, s) => (horiz ? [Math.min(s.x1, s.x2), Math.max(s.x1, s.x2)] : [Math.min(s.y1, s.y2), Math.max(s.y1, s.y2)]);
  const onLine = (horiz, s, at, tol = 0.6) => (horiz ? Math.abs(s.y1 - at) <= tol && Math.abs(s.y2 - at) <= tol : Math.abs(s.x1 - at) <= tol && Math.abs(s.x2 - at) <= tol);
  const near = (horiz, at, a0, a1, tol) => (horiz ? idx.query(a0, at - tol, a1, at + tol) : idx.query(at - tol, a0, at + tol, a1)).map((i) => segs[i]);
  // how much of [a0, a1] the pieces along the line at `at` draw
  const covered = (horiz, at, a0, a1) => coverage(near(horiz, at, a0 - 0.5, a1 + 0.5, 0.6).filter((s) => onLine(horiz, s, at)).map((s) => span(horiz, s)), a0, a1);
  // a long line along [a0, a1] at `at`: one piece twice as long, running past both ends by a quarter of it (a duct's
  // wall between two fittings is short)
  const longLine = (horiz, s, a0, a1) => { const [lo, hi] = span(horiz, s), L = a1 - a0; return hi - lo >= 2 * L && lo <= a0 - 0.25 * L && hi >= a1 + 0.25 * L; };
  const out = [];
  const seen = new Set();
  for (const s of segs) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const horiz = Math.abs(dy) <= 0.3 && Math.abs(dx) > 2;
    if (!horiz && !(Math.abs(dx) <= 0.3 && Math.abs(dy) > 2)) continue;
    const [a0, a1] = span(horiz, s), L = a1 - a0;
    if (!lens.some((l) => Math.abs(L - l) <= Math.max(0.75, 0.1 * l))) continue;
    const at = horiz ? (s.y1 + s.y2) / 2 : (s.x1 + s.x2) / 2;
    // (its back is no part of a long line - a duct's wall, a joint across a duct of that width)
    if (near(horiz, at, a0, a1, 0.6).some((w) => onLine(horiz, w, at) && longLine(horiz, w, a0, a1))) continue;
    const dLo = Math.max(1, inch), dHi = Math.min(8 * inch, 0.6 * L);
    const walls = new Set();
    for (const w of near(horiz, at, a0, a1, dHi + 0.6)) {
      if (horiz ? Math.abs(w.y2 - w.y1) > 0.3 : Math.abs(w.x2 - w.x1) > 0.3) continue;
      const wat = horiz ? (w.y1 + w.y2) / 2 : (w.x1 + w.x2) / 2;
      const d = Math.abs(wat - at);
      if (d >= dLo && d <= dHi && longLine(horiz, w, a0, a1)) walls.add(Math.round(wat * 4) / 4);
    }
    for (const wat of walls) {
      const lo = Math.min(at, wat), hi = Math.max(at, wat);
      // both short sides drawn, from its back to the wall
      if (covered(!horiz, a0, lo, hi) < 0.65 || covered(!horiz, a1, lo, hi) < 0.65) continue;
      const box = horiz ? { x0: a0, y0: lo, x1: a1, y1: hi } : { x0: lo, y0: a0, x1: hi, y1: a1 };
      const key = [box.x0, box.y0, box.x1, box.y1].map((v) => Math.round(v)).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const mid = (a0 + a1) / 2;
      out.push({ ...box, cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, w: box.x1 - box.x0, h: box.y1 - box.y0, diag: 'none', c1: 0, c2: 0, neckPt: null, score: 0.55, wall: horiz ? [mid, wat] : [wat, mid] });
    }
  }
  return out;
}

export function findAirDevices(segs, faceSizesPt, opts = {}) {
  const index = new SegIndex(segs);
  const boxes = findBoxes(segs, faceSizesPt, { ...opts, index }).map((b) => readBox(b, segs, index)).filter((b) => b.diag !== 'none');
  // one symbol per place: the best of boxes that overlap
  boxes.sort((a, b) => b.score - a.score || b.w * b.h - a.w * a.h);
  const kept = [];
  for (const b of boxes) {
    if (kept.some((k) => Math.abs(k.cx - b.cx) < 0.5 * Math.min(k.w, b.w) && Math.abs(k.cy - b.cy) < 0.5 * Math.min(k.h, b.h))) continue;
    kept.push(b);
  }
  return kept;
}
