// Dimension Break (0.80.0, update D4): where a dimension's extension lines,
// dimension line or an ordinate's leader cross the sheet's other lines and words, a gap - the break size wide where a
// line crosses (1/8" by default), the whole way through a word's box and that much past it. Worked out each time
// the sheet is built, so the gaps follow what moves; the gaps a person put in by hand (Manual) are kept as they are.
//
//   sheetObstacles(out, lays) -> { segs: [{ id, s }], polys: [{ id, pts }] }   what a dimension can be broken by on the
//     built sheet (paper inches): the duct's and the views' lines (not the background's, nor hatching), the other
//     dimensions' lines and words, the notes', balloons' and duct labels' leaders and words, the drafting's lines (arcs and
//     circles in short pieces). lays: Map(dim id -> its layout before any break)
//   gapsOf(L, obs, size, selfId) -> [{ role: 'ext' | 'dim' | 'leader', i, t0, t1 }]   the gaps in a layout's lines
//   breakDims(out, brk)   brk: Map(dim id -> { size, auto, manual }) - each of those paper dimensions gets `gaps`
//     (render.js cuts them out)
import { layoutDim, noteLayout, balloonLayout, plabelLayout, leaderSegs } from './render.js';

// the break size when a dimension says none
export const BREAK_SIZE = 0.125;
// a view's kinds of line a dimension is not broken by (the background's, hatching, a match line)
const SKIP_CURVES = new Set(['back', 'backDash', 'hatch', 'match']);
const ARC_STEP = Math.PI / 18;

const ok = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));

function boxOfSeg(s, pad = 0) {
  return [Math.min(s[0], s[2]) - pad, Math.min(s[1], s[3]) - pad, Math.max(s[0], s[2]) + pad, Math.max(s[1], s[3]) + pad];
}
const overlaps = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Points round an arc (paper angles, either way) as segments. */
function arcSegs(c, r, a0, da) {
  const n = Math.max(2, Math.ceil(Math.abs(da) / ARC_STEP));
  const out = [];
  let p = [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)];
  for (let k = 1; k <= n; k++) {
    const a = a0 + (da * k) / n, q = [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
    out.push([p[0], p[1], q[0], q[1]]);
    p = q;
  }
  return out;
}

/** A flat polyline [x, y, ...] as segments. */
function polySegs(pl) {
  const out = [];
  for (let k = 0; k + 3 < (pl?.length || 0); k += 2) if (ok(pl[k], pl[k + 1], pl[k + 2], pl[k + 3])) out.push([pl[k], pl[k + 1], pl[k + 2], pl[k + 3]]);
  return out;
}

/** Flat corners [x, y, ...] as points. */
const cornerPts = (f) => { const out = []; for (let k = 0; k + 1 < (f?.length || 0); k += 2) out.push([f[k], f[k + 1]]); return out; };

/** A duct label's box on the paper, turned with it (as aligncmds.js wordsBox turns it). */
function labelQuad(P) {
  if (!P?.box) return null;
  const a = ((P.rot || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const T = (x, y) => { const dx = x - P.cx, dy = y - P.cy; return [P.cx + dx * ca + dy * sa, P.cy - dx * sa + dy * ca]; };
  const [x0, y0, x1, y1] = P.box;
  return [T(x0, y0), T(x1, y0), T(x1, y1), T(x0, y1)];
}

/** What a dimension can be broken by on the built sheet (see the header). */
export function sheetObstacles(out, lays = new Map()) {
  const segs = [], polys = [];
  const seg = (id, s) => { if (s && ok(...s)) segs.push({ id, s }); };
  const poly = (id, pts) => { if (pts?.length >= 3 && pts.every((p) => ok(p[0], p[1]))) polys.push({ id, pts }); };
  for (const e of out.views || []) {
    for (const [k, list] of Object.entries(e.curves || {})) {
      if (SKIP_CURVES.has(k)) continue;
      for (const pl of list || []) for (const s of polySegs(pl)) seg(e.id, s);
    }
    for (const L of e.plabels || []) {
      const P = plabelLayout(L);
      if (!P) continue;
      for (const s of leaderSegs(P)) seg(`pl~${e.id}~${L.id}`, s);
      const q = labelQuad(P);
      if (q) poly(`pl~${e.id}~${L.id}`, q);
    }
  }
  for (const d of out.dims || []) {
    const L = lays.get(d.id) || layoutDim(d);
    if (!L) continue;
    for (const g of L.segments || []) seg(d.id, g.p);
    for (const ac of [L.arc, ...(L.arcExt || [])]) if (ac) for (const s of arcSegs(ac.c, ac.r, ac.a0, ac.a1 - ac.a0)) seg(d.id, s);
    for (const t of [L.text, L.text2]) if (t?.corners) poly(d.id, cornerPts(t.corners));
  }
  for (const n of out.notes || []) {
    const N = noteLayout(n);
    if (!N) continue;
    if (N.leader?.line) seg(n.id, N.leader.line);
    const b = N.box;
    poly(n.id, [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]);
  }
  for (const bl of out.balloons || []) {
    const B = balloonLayout(bl);
    if (!B) continue;
    if (B.line) seg(bl.id, B.line);
    const pts = [];
    for (let k = 0; k < 16; k++) pts.push([B.x + B.r * Math.cos((k * Math.PI) / 8), B.y + B.r * Math.sin((k * Math.PI) / 8)]);
    poly(bl.id, pts);
  }
  for (const sh of out.drafts || []) {
    for (const p of sh?.prims || []) {
      if (p.t === 'line') seg(sh.id, [p.a[0], p.a[1], p.b[0], p.b[1]]);
      else if (p.t === 'poly') {
        const pts = p.pts || [];
        for (let k = 0; k + 1 < pts.length; k++) seg(sh.id, [pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]]);
        if (p.closed && pts.length > 2) seg(sh.id, [pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1]]);
      } else if (p.t === 'circle') for (const s of arcSegs(p.c, p.r, 0, 2 * Math.PI)) seg(sh.id, s);
      else if (p.t === 'arc') for (const s of arcSegs(p.c, p.r, p.a0, p.da)) seg(sh.id, s);
    }
  }
  return { segs, polys };
}

/** Where segment s crosses segment o: the fraction along s, or null (parallel, or no crossing). */
function crossAt(s, o) {
  const dx = s[2] - s[0], dy = s[3] - s[1], ex = o[2] - o[0], ey = o[3] - o[1];
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return null;
  const fx = o[0] - s[0], fy = o[1] - s[1];
  const t = (fx * ey - fy * ex) / den, u = (fx * dy - fy * dx) / den;
  if (t <= 1e-9 || t >= 1 - 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return t;
}

/** The part of segment s inside a convex polygon: [t0, t1] fractions along s, or null (Cyrus-Beck). */
function insideOf(s, pts) {
  const p = [s[0], s[1]], d = [s[2] - s[0], s[3] - s[1]];
  const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  let t0 = 0, t1 = 1;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    if (Math.abs(nx) + Math.abs(ny) < 1e-12) continue;
    if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const num = (p[0] - a[0]) * nx + (p[1] - a[1]) * ny, den = d[0] * nx + d[1] * ny;
    if (Math.abs(den) < 1e-12) { if (num < 0) return null; continue; }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return t1 - t0 > 1e-9 ? [t0, t1] : null;
}

/** The lines of a laid-out dimension that may be broken: [{ role, i, s }] (as render.js applyGaps counts them). */
export function breakable(L) {
  return [
    ...(L?.ext || []).map((s, i) => ({ role: 'ext', i, s })),
    ...((L?.dimParts || (L?.dimLine ? [L.dimLine] : [])).map((s, i) => ({ role: 'dim', i, s }))),
    ...(L?.legs || []).map((s, i) => ({ role: 'leader', i, s })),
  ];
}

/** The gaps in a layout's lines where the obstacles cross them (see the header). */
export function gapsOf(L, obs, size = BREAK_SIZE, selfId = null) {
  const out = [];
  for (const { role, i, s } of breakable(L)) {
    const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
    if (!(len > 1e-6)) continue;
    const h = size / 2 / len;
    const bx = boxOfSeg(s, size);
    for (const o of obs.segs || []) {
      if (o.id === selfId || !overlaps(bx, boxOfSeg(o.s))) continue;
      const t = crossAt(s, o.s);
      if (t != null) out.push({ role, i, t0: Math.max(0, t - h), t1: Math.min(1, t + h) });
    }
    for (const o of obs.polys || []) {
      if (o.id === selfId) continue;
      const xs = o.pts.map((p) => p[0]), ys = o.pts.map((p) => p[1]);
      if (!overlaps(bx, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])) continue;
      const r = insideOf(s, o.pts);
      if (r) out.push({ role, i, t0: Math.max(0, r[0] - h), t1: Math.min(1, r[1] + h) });
    }
  }
  return out;
}

/** Each paper dimension the sheet breaks gets its gaps (see the header). */
export function breakDims(out, brk) {
  if (!brk?.size || !out?.dims?.length) return;
  const lays = new Map(out.dims.map((d) => [d.id, layoutDim(d)]));
  let obs = null;
  for (const pd of out.dims) {
    const b = brk.get(pd.id);
    const L = b && lays.get(pd.id);
    if (!L) continue;
    const size = b.size > 0 ? b.size : BREAK_SIZE;
    const gaps = [];
    if (b.auto !== false) gaps.push(...gapsOf(L, (obs ||= sheetObstacles(out, lays)), size, pd.id));
    for (const m of Array.isArray(b.manual) ? b.manual : []) if (m && ok(m.i, m.t0, m.t1)) gaps.push({ role: m.role, i: m.i, t0: m.t0, t1: m.t1 });
    if (gaps.length) pd.gaps = gaps;
  }
}
