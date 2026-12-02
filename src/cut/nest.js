// CUT workspace (0.116.0): the nester. True-shape bottom-left fill: every part, at every turn its grain allows, goes as
// far left (toward the sheet's start, x = 0) and then as low (y = 0) as it fits, the turn that ends nearest the start
// wins, and the parts fill one sheet before the next is opened (the sheet that takes the most of what is left: a
// remnant, a stock size or a length of coil). Several orders of the parts are tried within a time limit and the best
// nest is kept (fewest parts left, least sheet used, the most left over on the last sheet).
//
// How a spot is found: the sheet and each turned part are drawn on a grid of cells (CELL), each part grown by half the
// part gap and drawn so a cell is filled when any point of it could be that close to metal (conservative). A spot
// where the part's cells meet none of the sheet's is a spot where the true outlines stand a full gap apart (the
// grid's no-fit polygon, found column by column with bit sets). The spot is then checked on the true outlines and the
// part slid left and down on them till it touches (to the gap): the grid finds the room, the outlines decide.
//
// Pure (no DOM): runs in Node tests and in the page.
//
//   nest({ parts, stock, gap, margin, step, inHoles, timeLimit, tries, seed, sepOffset }) -> result
//     parts: [{ id, name, geom: { outer, holes }, qty, grain: 'free' | '0-180' | 'none', priority }]  (geom normalized)
//     stock: [{ id, name, kind: 'sheet' | 'coil' | 'remnant', w (along x), h (across, y), outline?: [[x, y]] (remnant
//              of any shape), qty (count; Infinity = as many as needed) }]  in the order they are preferred
//     -> { sheets: [{ stock, placed: [{ id, n, x, y, a }], used, area, util }], left: [{ id, count }], util,
//          partArea, usedArea, tries, ms }
//   checkPlacement(...)  the clearance rules for one part on a sheet (manual moves, swaps)
//   remnantOf(sheet, shapes, opts) -> the offcut a nested sheet leaves (rectangle or the shape the parts leave)
import { placePart, shapeOf, clash, partArea, pointInPoly, pointPolyDist, polyArea, TOL } from './geom.js';

/** (0.118.0) The least part gap (inches): the cut's own width. At 0 the grid saw no metal round a part and stacked them. */
export const MIN_PART_GAP = 0.0625;
export const NEST_DEFAULTS = Object.freeze({ gap: 0.25, margin: 0.125, step: 90, inHoles: true, timeLimit: 4000, tries: 12, seed: 1, sepOffset: 0.125 });
export const GRAINS = Object.freeze(['free', '0-180', 'none']);

/** The turns (degrees) a part may take: free = every step round the circle, 0-180 = as drawn or half a turn, none = as drawn. */
export function turnsFor(grain, step = 90) {
  if (grain === 'none') return [0];
  if (grain === '0-180') return [0, 180];
  const s = Math.max(1, Math.min(180, Number(step) || 90));
  const n = Math.max(1, Math.round(360 / s));
  return Array.from({ length: n }, (_, k) => Math.round(((k * 360) / n) * 1e6) / 1e6);
}

/** The grid cell a sheet is drawn in (inches): about 640 cells along its length, never under 1/16 of the gap's half. */
export function cellFor(stock, gap) {
  return Math.max(0.0625, Math.max(stock.w, stock.h) / 640, Math.min(0.25, gap / 2));
}

// ------------------------------------------------------------------ bit columns
const ONES = 0xffffffff;

/** Bit j of the result = OR of src bits j .. j + len - 1 (words W; bits past the end read as set). */
const SMEAR_TMP = { W: 0, buf: null };
function smear(src, len, W, out) {
  out.set(src);
  let covered = 1;
  if (SMEAR_TMP.W !== W) { SMEAR_TMP.W = W; SMEAR_TMP.buf = new Uint32Array(W); }
  const tmp = SMEAR_TMP.buf;
  while (covered < len) {
    const s = Math.min(covered, len - covered);
    shiftDown(out, s, W, tmp);
    for (let w = 0; w < W; w++) out[w] |= tmp[w];
    covered += s;
  }
  return out;
}
/** out bit j = src bit j + s (bits past the end read as set). */
function shiftDown(src, s, W, out) {
  const q = s >>> 5, r = s & 31;
  for (let w = 0; w < W; w++) {
    const a = w + q < W ? src[w + q] : ONES;
    const b = w + q + 1 < W ? src[w + q + 1] : ONES;
    out[w] = r ? ((a >>> r) | (b << (32 - r))) >>> 0 : a;
  }
  return out;
}
/** The first clear bit in [0, last], or -1. */
function firstZero(bits, last) {
  for (let w = 0; w * 32 <= last; w++) {
    const v = ~bits[w] >>> 0;
    if (!v) continue;
    const j = w * 32 + (31 - Math.clz32(v & -v));
    return j <= last ? j : -1;
  }
  return -1;
}

/**
 * Cells of a shape grown by d, on a grid with cell (u, v) centred at (ox + (u + .5) c, oy + (v + .5) c), u < nu, v < nv:
 * a column of bits per u. A cell is set when any point of it may lie within d of metal (inHoles false: of the outline,
 * the holes counted as metal).
 */
export function rasterShape(sh, d, c, ox, oy, nu, nv, inHoles = true) {
  const W = (nv + 31) >>> 5;
  const cols = Array.from({ length: nu }, () => new Uint32Array(W));
  const reach = d + c * Math.SQRT1_2 + sh.tol;
  const rings = inHoles ? [sh.outer, ...sh.holes] : [sh.outer];
  // the segments near each column, the crossings of each ring with the column's centre line
  const segs = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) segs.push([r[i], r[(i + 1) % r.length]]);
  const allSegs = [];
  for (const r of [sh.outer, ...sh.holes]) for (let i = 0; i < r.length; i++) allSegs.push([r[i], r[(i + 1) % r.length]]);
  for (let u = 0; u < nu; u++) {
    const x = ox + (u + 0.5) * c;
    if (x < sh.box.x0 - reach || x > sh.box.x1 + reach) continue;
    // inside: even-odd crossings of the rings with the line at x
    const ys = [];
    for (const [a, b] of segs) {
      if ((a[0] > x) !== (b[0] > x)) ys.push(a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]));
    }
    ys.sort((p, q) => p - q);
    const near = allSegs.filter(([a, b]) => Math.min(a[0], b[0]) - reach <= x && Math.max(a[0], b[0]) + reach >= x);
    const col = cols[u];
    const v0 = Math.max(0, Math.floor((sh.box.y0 - reach - oy) / c)), v1 = Math.min(nv - 1, Math.ceil((sh.box.y1 + reach - oy) / c));
    let k = 0, inside = false;
    for (let v = v0; v <= v1; v++) {
      const y = oy + (v + 0.5) * c;
      while (k < ys.length && ys[k] <= y) { inside = !inside; k++; }
      let set = inside;
      if (!set) {
        const r2 = reach * reach;
        for (const [a, b] of near) {
          const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
          let t = L2 > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy) / L2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = a[0] + t * dx - x, ey = a[1] + t * dy - y;
          if (ex * ex + ey * ey <= r2) { set = true; break; }
        }
      }
      if (set) col[v >>> 5] |= 1 << (v & 31);
    }
  }
  return cols;
}

// ------------------------------------------------------------------ a sheet being filled
class SheetFill {
  constructor(stock, o) {
    this.stock = stock;
    this.o = o;
    const c = (this.c = cellFor(stock, o.gap));
    this.NX = Math.max(1, Math.floor(stock.w / c + 1e-9));
    this.NY = Math.max(1, Math.floor(stock.h / c + 1e-9));
    this.W = (this.NY + 31) >>> 5;
    this.occ = Array.from({ length: this.NX }, () => new Uint32Array(this.W));
    this.ver = new Int32Array(this.NX);
    this.cache = new Array(this.NX);
    this.firstI = new Map();
    this.tmp = new Uint32Array(this.W); this.sm = new Uint32Array(this.W); this.F = new Uint32Array(this.W);
    this.placed = [];         // { inst, pose, shape }
    this.holeList = [];       // 0.115.0 m115: the holes of the parts placed ({ x0, y0, x1, y1, free: area left }), for parts in holes
    this.d = o.gap / 2;
    const lo = o.margin - this.d, h = c * Math.SQRT1_2;
    this.outline = stock.outline?.length >= 3 ? stock.outline : null;
    this.outlineShape = this.outline ? shapeOf({ outer: this.outline, holes: [] }, 0) : null;
    // the bits past the sheet's width read as metal; the cells the margin keeps clear are metal
    const padFrom = this.NY;
    for (let i = 0; i < this.NX; i++) {
      const col = this.occ[i];
      for (let j = padFrom; j < this.W * 32; j++) col[j >>> 5] |= 1 << (j & 31);
      const x0 = i * c, x1 = x0 + c;
      const xBad = x0 < lo - 1e-9 || x1 > stock.w - lo + 1e-9;
      for (let j = 0; j < this.NY; j++) {
        const y0 = j * c, y1 = y0 + c;
        let bad = xBad || y0 < lo - 1e-9 || y1 > stock.h - lo + 1e-9;
        if (!bad && this.outline) {
          const p = [x0 + c / 2, y0 + c / 2];
          bad = !pointInPoly(p, this.outline) || pointPolyDist(p, this.outline) < Math.max(0, lo) + h;
        }
        if (bad) col[j >>> 5] |= 1 << (j & 31);
      }
    }
  }

  /** The sheet's cells smeared by one column pattern of a part (kept till the column changes). */
  smeared(i, pat) {
    let per = this.cache[i];
    if (!per) per = this.cache[i] = new Map();
    let e = per.get(pat);
    if (e && e.ver === this.ver[i]) return e.bits;
    if (!e) { e = { ver: -1, bits: new Uint32Array(this.W) }; per.set(pat, e); }
    const out = e.bits, tmp = this.tmp, sm = this.sm;
    out.fill(0);
    for (const [v0, v1] of pat.runs) {
      smear(this.occ[i], v1 - v0 + 1, this.W, sm);
      shiftDown(sm, v0, this.W, tmp);
      for (let w = 0; w < this.W; w++) out[w] |= tmp[w];
    }
    e.ver = this.ver[i];
    return out;
  }

  /**
   * The leftmost, then lowest, grid spot for a part's raster: { i, j } or null. The sheet only fills up, so a raster
   * never finds room left of where it last found it (the search starts there).
   */
  findSpot(R, from = 0) {
    const { NX, NY, W } = this;
    const F = this.F;
    const last = NY - R.nv;
    if (last < 0 || R.nu > NX) return null;
    const start = Math.max(from, this.firstI.get(R) || 0);
    for (let i = start; i + R.nu <= NX; i++) {
      F.fill(0);
      let full = false;
      for (let u = 0; u < R.nu && !full; u++) {
        const pat = R.pats[u];
        if (!pat) continue;
        const s = this.smeared(i + u, pat);
        for (let w = 0; w < W; w++) F[w] |= s[w];
        if ((u & 7) === 7 && firstZero(F, last) < 0) full = true;
      }
      if (full) continue;
      const j = firstZero(F, last);
      if (j >= 0) { if (!from) this.firstI.set(R, i); return { i, j }; }
    }
    this.firstI.set(R, NX);
    return null;
  }

  /** Can this shape (placed) stand here, on the true outlines? */
  fits(shape) {
    const o = this.o, m = o.margin, b = shape.box;
    if (b.x0 < m - 1e-9 || b.y0 < m - 1e-9 || b.x1 > this.stock.w - m + 1e-9 || b.y1 > this.stock.h - m + 1e-9) return false;
    if (this.outlineShape) {
      if (!shape.outer.every((p) => pointInPoly(p, this.outline))) return false;
      if (m > 0 && clashDist(shape, this.outlineShape) < m - 1e-9) return false;
    }
    for (const q of this.placed) if (clash(shape, q.shape, o.gap, { inHoles: o.inHoles })) return false;
    return true;
  }

  /** The part's metal (grown by half the gap) drawn into the sheet's cells; its holes listed for parts to go in. */
  stamp(shape) {
    const { c, NX, NY } = this;
    if (this.o.inHoles) {
      for (const ring of shape.holes || []) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 - x0 > 2 * this.o.gap && y1 - y0 > 2 * this.o.gap) this.holeList.push({ x0, y0, x1, y1, free: Math.abs(polyArea(ring)) });
      }
    }
    const reach = this.d + c + shape.tol;
    const u0 = Math.max(0, Math.floor((shape.box.x0 - reach) / c)), u1 = Math.min(NX - 1, Math.ceil((shape.box.x1 + reach) / c));
    const cols = rasterShape(shape, this.d, c, u0 * c, 0, u1 - u0 + 1, NY, this.o.inHoles);
    for (let u = 0; u < cols.length; u++) {
      const dst = this.occ[u0 + u], src = cols[u];
      for (let w = 0; w < src.length; w++) dst[w] |= src[w];
      this.ver[u0 + u]++;
    }
  }

  /** The farthest x any part reaches. */
  reach() { return this.placed.reduce((t, q) => Math.max(t, q.shape.box.x1), 0); }
}

/** Distance between two shapes' boundaries (no containment rule). */
function clashDist(A, B) {
  let best = Infinity;
  const a = A.segs, b = B.segs;
  for (let i = 0; i < a.length; i += 4) for (let j = 0; j < b.length; j += 4) {
    const d = segDistQuick(a, i, b, j);
    if (d < best) best = d;
  }
  return best;
}
function segDistQuick(a, i, b, j) {
  // reuse geom's exact segment distance through a tiny shim (kept local so the hot loop has no closures)
  const ax = a[i], ay = a[i + 1], bx = a[i + 2], by = a[i + 3], cx = b[j], cy = b[j + 1], dx = b[j + 2], dy = b[j + 3];
  const o = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = o(ax, ay, bx, by, cx, cy), d2 = o(ax, ay, bx, by, dx, dy), d3 = o(cx, cy, dx, dy, ax, ay), d4 = o(cx, cy, dx, dy, bx, by);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  const pd = (px, py, qx, qy, rx, ry) => {
    const ex = rx - qx, ey = ry - qy, L2 = ex * ex + ey * ey;
    let t = L2 > 0 ? ((px - qx) * ex + (py - qy) * ey) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(qx + t * ex - px, qy + t * ey - py);
  };
  return Math.min(pd(ax, ay, cx, cy, dx, dy), pd(bx, by, cx, cy, dx, dy), pd(cx, cy, ax, ay, bx, by), pd(dx, dy, ax, ay, bx, by));
}

/** A shape moved by (dx, dy): its segments and box at once, its polygons only when asked for (most moves only test). */
class MovedShape {
  constructor(sh, dx, dy) {
    const base = sh.base || sh, ox = (sh.dx || 0) + dx, oy = (sh.dy || 0) + dy;
    this.base = base; this.dx = ox; this.dy = oy; this.tol = base.tol;
    const segs = new Float64Array(base.segs.length);
    for (let k = 0; k < segs.length; k += 2) { segs[k] = base.segs[k] + ox; segs[k + 1] = base.segs[k + 1] + oy; }
    this.segs = segs;
    this.box = { x0: base.box.x0 + ox, y0: base.box.y0 + oy, x1: base.box.x1 + ox, y1: base.box.y1 + oy };
  }
  get outer() { return this._outer || (this._outer = this.base.outer.map((p) => [p[0] + this.dx, p[1] + this.dy])); }
  get holes() { return this._holes || (this._holes = this.base.holes.map((r) => r.map((p) => [p[0] + this.dx, p[1] + this.dy]))); }
}
const shiftShape = (sh, dx, dy) => new MovedShape(sh, dx, dy);

// ------------------------------------------------------------------ one part's turns, drawn once
class PartTurns {
  constructor(part, o, cellOf) {
    this.part = part;
    this.o = o;
    this.cellOf = cellOf;
    this.turns = turnsFor(part.grain, o.step);
    this.by = new Map();
  }
  /** The part at turn a, drawn on cells of size c: { a, shape (at the origin), nu, nv, ox, oy, pats }. */
  raster(a, c) {
    const key = `${a}|${c}`;
    let R = this.by.get(key);
    if (R) return R;
    const shape = shapeOf(placePart(this.part.geom, { a }));
    const d = this.o.gap / 2;
    const ox = shape.box.x0 - d, oy = shape.box.y0 - d;
    const nu = Math.ceil((shape.box.x1 - shape.box.x0 + 2 * d) / c) + 1;
    const nv = Math.ceil((shape.box.y1 - shape.box.y0 + 2 * d) / c) + 1;
    const cols = rasterShape(shape, d, c, ox, oy, nu, nv, this.o.inHoles);
    const ids = new Map();
    const pats = cols.map((col) => {
      const runs = [];
      let v = 0;
      while (v < nv) {
        if (!(col[v >>> 5] & (1 << (v & 31)))) { v++; continue; }
        const s = v;
        while (v < nv && col[v >>> 5] & (1 << (v & 31))) v++;
        runs.push([s, v - 1]);
      }
      if (!runs.length) return null;
      const k = runs.map((r) => r.join('-')).join(',');
      if (!ids.has(k)) ids.set(k, { id: `${this.part.id}:${a}:${c}:${ids.size}`, runs });
      return ids.get(k);
    });
    R = { a, shape, nu, nv, ox, oy, pats };
    this.by.set(key, R);
    return R;
  }
}

/** Slide a placed shape toward -x (axis 0) or -y (axis 1) till it would stop fitting; the last pose that fits. */
function slide(fill, pose, shape, axis, step) {
  let cur = { ...pose }, curShape = shape;
  const move = (s) => (axis ? shiftShape(shape, 0, s - pose.y) : shiftShape(shape, s - pose.x, 0));
  const key = axis ? 'y' : 'x';
  let lo = pose[key], hi = null;
  for (let n = 0; n < 4000; n++) {
    const next = lo - step;
    const sh = move(next);
    if (!fill.fits(sh)) { hi = next; break; }
    lo = next; cur = { ...cur, [key]: next }; curShape = sh;
  }
  if (hi === null) return { pose: cur, shape: curShape };
  // between lo (fits) and hi (does not): bisect to 1/1000"
  for (let k = 0; k < 12 && lo - hi > 0.001; k++) {
    const mid = (lo + hi) / 2;
    const sh = move(mid);
    if (fill.fits(sh)) { lo = mid; cur = { ...cur, [key]: mid }; curShape = sh; } else hi = mid;
  }
  return { pose: cur, shape: curShape };
}

/**
 * (0.115.0 m115) A spot inside a hole of a part already placed (parts in holes): the grid draws a part grown by half the
 * gap and a cell set when it may be that near, so a part that fits a hole with little to spare (a 12" disc in a 13"
 * ring) finds no free cells there. Each hole big enough is tried on the true outlines directly: the part's box centred
 * on the hole's, then slid left and down to touch (so a big hole keeps room for more). -> { pose, shape } or null.
 */
function placeInHole(fill, turns) {
  if (!fill.o.inHoles || !fill.holeList.length) return null;
  const gap = fill.o.gap, area = partArea(turns.part.geom);
  let best = null;
  for (const H of fill.holeList) {
    if (area > H.free + 1e-9) continue;   // what is in it already leaves too little
    for (const a of turns.turns) {
      const R = turns.raster(a, fill.c);
      const b = R.shape.box, w = b.x1 - b.x0, hh = b.y1 - b.y0;
      if (w + 2 * gap > H.x1 - H.x0 + 1e-9 || hh + 2 * gap > H.y1 - H.y0 + 1e-9) continue;
      const pose = { x: (H.x0 + H.x1) / 2 - (b.x0 + b.x1) / 2, y: (H.y0 + H.y1) / 2 - (b.y0 + b.y1) / 2, a };
      const shape = shiftShape(R.shape, pose.x, pose.y);
      if (!fill.fits(shape)) continue;
      let p = { pose, shape };
      for (let k = 0; k < 2; k++) {
        p = slide(fill, p.pose, p.shape, 0, fill.c / 4);
        p = slide(fill, p.pose, p.shape, 1, fill.c / 4);
      }
      const score = p.shape.box.x1 + p.shape.box.y1 * 1e-3;
      if (!best || score < best.score - 1e-9) best = { ...p, score, hole: H };
    }
  }
  if (best) best.hole.free -= area;
  return best;
}

/** Place one part on a sheet at its best turn: { pose, shape } or null. A hole of a part placed comes first. */
function placeOn(fill, turns) {
  const inHole = placeInHole(fill, turns);   // 0.115.0 m115: metal that would be scrap otherwise
  if (inHole) return inHole;
  let best = null;
  for (const a of turns.turns) {
    const R = turns.raster(a, fill.c);
    let from = 0;
    for (let guard = 0; guard < 8; guard++) {
      const spot = fill.findSpot(R, from);
      if (!spot) break;
      const pose = { x: spot.i * fill.c - R.ox, y: spot.j * fill.c - R.oy, a };
      let shape = shiftShape(R.shape, pose.x, pose.y);
      if (!fill.fits(shape)) { from = spot.i + 1; continue; }
      // touch: left, down, left again (to the gap, on the true outlines)
      let p = { pose, shape };
      for (let k = 0; k < 2; k++) {
        p = slide(fill, p.pose, p.shape, 0, fill.c / 2);
        p = slide(fill, p.pose, p.shape, 1, fill.c / 2);
      }
      const score = p.shape.box.x1 + p.shape.box.y1 * 1e-3;
      if (!best || score < best.score - 1e-9) best = { ...p, score };
      break;
    }
  }
  return best;
}

// ------------------------------------------------------------------ the whole nest
/** A small seeded random number source (mulberry32). */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The orders tried: biggest first by area, by length, by width, by outline; then shuffles of the first. */
function orders(insts, count, seed) {
  const key = [
    (t) => t.area,
    (t) => Math.max(t.bw, t.bh),
    (t) => Math.min(t.bw, t.bh),
    (t) => t.bw + t.bh,
  ];
  // priority 1 goes first, then 2 ... (5 = normal); within a priority the biggest first
  const base = (k) => insts.slice().sort((p, q) => (p.priority - q.priority) || (k(q) - k(p)) || p.seq - q.seq);
  const out = key.map(base);
  const r = rng(seed);
  for (let n = out.length; n < count; n++) {
    const o = base(key[n % key.length]);
    // swap a few neighbours of the same priority
    // (one part alone has no neighbour: 0.115.0 fix, a nest of a single part threw here)
    for (let s = 0; o.length > 1 && s < Math.max(2, o.length / 4); s++) {
      const i = Math.floor(r() * (o.length - 1));
      if (o[i].priority === o[i + 1].priority) [o[i], o[i + 1]] = [o[i + 1], o[i]];
    }
    out.push(o);
  }
  return out.slice(0, Math.max(1, count));
}

/** What a sheet costs: its whole area, or for coil the length cut off it (to the separation cut). */
function consumed(fill, o) {
  if (fill.stock.kind === 'coil') return Math.min(fill.stock.w, fill.reach() + o.sepOffset) * fill.stock.h;
  if (fill.outline) return Math.abs(polyArea(fill.outline));
  return fill.stock.w * fill.stock.h;
}

/** The most area a sheet can give. */
function consumedMax(fill) {
  return fill.outline ? Math.abs(polyArea(fill.outline)) : fill.stock.w * fill.stock.h;
}

/** Fill one sheet from the parts still to go (in order); returns the instances it took. */
function fillSheet(fill, todo, turnsOf, deadline) {
  const took = [];
  const failed = new Set();   // a part that did not fit will not fit later either: the sheet only fills up
  let free = consumedMax(fill) - 0;
  for (const inst of todo) {
    if (deadline && Date.now() > deadline && took.length) break;
    if (failed.has(inst.id) || inst.area > free + 1e-9) continue;
    const p = placeOn(fill, turnsOf.get(inst.id));
    if (!p) { failed.add(inst.id); continue; }
    free -= inst.area;
    fill.placed.push({ inst, pose: p.pose, shape: p.shape });
    fill.stamp(p.shape);
    took.push(inst);
  }
  return took;
}

/** One complete nest of the instances in one order. */
function runOrder(order, stock, o, turnsOf) {
  let todo = order.slice();
  const left = new Map(stock.map((s) => [s.id, Number.isFinite(s.qty) ? Math.max(0, s.qty) : Infinity]));
  const sheets = [];
  while (todo.length) {
    let best = null;
    for (const s of stock) {
      if (!(left.get(s.id) > 0)) continue;
      const fill = new SheetFill(s, o);
      const took = fillSheet(fill, todo, turnsOf);
      if (!took.length) continue;
      const area = took.reduce((t, i) => t + i.area, 0);
      const ratio = area / consumed(fill, o);
      // the sheet that takes the most of what is left for what it costs; a tie goes to the one listed first
      if (!best || ratio > best.ratio + 1e-9) best = { s, fill, took, ratio };
      // a remnant listed first that takes everything left wins outright
      if (took.length === todo.length && s.kind === 'remnant') break;
    }
    if (!best) break;
    left.set(best.s.id, left.get(best.s.id) - 1);
    sheets.push(best.fill);
    const taken = new Set(best.took);
    todo = todo.filter((i) => !taken.has(i));
  }
  return { sheets, left: todo };
}

/** Score a nest: fewer parts left, less sheet used, more left over at the end of the last sheet. */
function scoreOf(run, o) {
  const leftArea = run.left.reduce((t, i) => t + i.area, 0);
  const used = run.sheets.reduce((t, f) => t + consumed(f, o), 0);
  const last = run.sheets[run.sheets.length - 1];
  return [run.left.length, leftArea, run.sheets.length, used, last ? last.reach() : 0];
}
const better = (a, b) => { for (let k = 0; k < a.length; k++) { if (a[k] < b[k] - 1e-6) return true; if (a[k] > b[k] + 1e-6) return false; } return false; };

/** The nest, try by try: yields { tries, of } after each order tried and returns the result (see the header). */
function* nestSteps(input) {
  const t0 = Date.now();
  const o = { ...NEST_DEFAULTS, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
  const parts = (input.parts || []).filter((p) => p.geom && (p.qty ?? 1) > 0);
  const stock = (input.stock || []).filter((s) => s.w > 0 && s.h > 0);
  const insts = [];
  let seq = 0;
  for (const p of parts) {
    const area = partArea(p.geom);
    const shape = shapeOf(p.geom);
    const bw = shape.box.x1 - shape.box.x0, bh = shape.box.y1 - shape.box.y0;
    for (let n = 0; n < Math.max(1, Math.round(p.qty ?? 1)); n++) insts.push({ id: p.id, n, area, bw, bh, priority: Number.isFinite(Number(p.priority)) ? Number(p.priority) : 5, seq: seq++ });
  }
  const turnsOf = new Map(parts.map((p) => [p.id, new PartTurns(p, o, null)]));
  let best = null, tries = 0;
  const deadline = t0 + Math.max(0, o.timeLimit);
  const list = orders(insts, Math.max(1, o.tries), o.seed);
  for (const order of list) {
    if (tries > 0 && (Date.now() > deadline || input.stop?.())) break;
    const run = runOrder(order, stock, o, turnsOf);
    tries++;
    const sc = scoreOf(run, o);
    if (!best || better(sc, best.sc)) best = { run, sc };
    yield { tries, of: list.length, sheets: best.run.sheets.length, left: best.run.left.length };
  }
  const run = best?.run || { sheets: [], left: insts };
  const sheets = run.sheets.map((f) => {
    const area = f.placed.reduce((t, q) => t + q.inst.area, 0);
    const used = consumed(f, o);
    const s = f.stock;
    return {
      stock: { ...s, qty: undefined },
      length: s.kind === 'coil' ? Math.min(s.w, f.reach() + o.sepOffset) : s.w,
      placed: f.placed.map((q) => ({ id: q.inst.id, n: q.inst.n, x: q.pose.x, y: q.pose.y, a: q.pose.a })),
      area, used, util: used > 0 ? area / used : 0,
    };
  });
  const leftCount = new Map();
  for (const i of run.left) leftCount.set(i.id, (leftCount.get(i.id) || 0) + 1);
  const partArea_ = sheets.reduce((t, s) => t + s.area, 0), usedArea = sheets.reduce((t, s) => t + s.used, 0);
  return {
    sheets,
    left: [...leftCount].map(([id, count]) => ({ id, count })),
    partArea: partArea_, usedArea, util: usedArea > 0 ? partArea_ / usedArea : 0,
    tries, ms: Date.now() - t0,
  };
}

/** Nest the parts (see the header), all at once. */
export function nest(input) {
  const it = nestSteps(input);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * Nest the parts, giving the page a moment between tries (onProgress({ tries, of, sheets, left })); `stop()` true ends
 * it after the try under way (the best so far is kept).
 */
export async function nestAsync(input, { onProgress = null, stop = null } = {}) {
  const it = nestSteps({ ...input, stop });
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
    onProgress?.(r.value);
    await new Promise((res) => setTimeout(res, 0));
  }
}

// ------------------------------------------------------------------ checks for moves made by hand

/**
 * What is wrong with one placed part on a sheet: null when it stands clear, else { kind: 'off' | 'margin' | 'overlap'
 * | 'close', other (the index of the part it is too near) }. shapes: every part on the sheet placed (shapeOf); k:
 * the one to check.
 */
export function checkPlacement(stock, shapes, k, { gap = NEST_DEFAULTS.gap, margin = NEST_DEFAULTS.margin, inHoles = true } = {}) {
  const sh = shapes[k], b = sh.box;
  if (b.x1 < 0 || b.y1 < 0 || b.x0 > stock.w || b.y0 > stock.h) return { kind: 'off' };
  const t = sh.tol;
  if (b.x0 + t < -1e-9 || b.y0 + t < -1e-9 || b.x1 - t > stock.w + 1e-9 || b.y1 - t > stock.h + 1e-9) return { kind: 'off' };
  if (b.x0 < margin - 1e-9 || b.y0 < margin - 1e-9 || b.x1 > stock.w - margin + 1e-9 || b.y1 > stock.h - margin + 1e-9) return { kind: 'margin' };
  if (stock.outline?.length >= 3) {
    if (!sh.outer.every((p) => pointInPoly(p, stock.outline))) return { kind: 'off' };
    const os = shapeOf({ outer: stock.outline, holes: [] }, 0);
    if (margin > 0 && clashDist(sh, os) < margin - 1e-9) return { kind: 'margin' };
  }
  for (let i = 0; i < shapes.length; i++) {
    if (i === k) continue;
    const c = clash(sh, shapes[i], gap, { inHoles });
    if (c) return { kind: c, other: i };
  }
  return null;
}

/**
 * The offcut a nested sheet leaves past its parts (never on coil: the coil goes on): { kind: 'rect' | 'shape', w, h,
 * outline (its own frame, x from 0), area } or null when it is under minSize across or along.
 *   rect  = the sheet's whole width from a part gap past the farthest part to the sheet's end
 *   shape = the sheet less what the parts take, stepped along their right side in bands (shape: true)
 */
export function remnantOf(sheet, shapes, { gap = NEST_DEFAULTS.gap, minSize = 12, band = 2, shape = false } = {}) {
  const s = sheet.stock;
  if (s.kind === 'coil' || !shapes.length) return null;
  const W = s.w, H = s.h;
  const reach = shapes.reduce((t, q) => Math.max(t, q.box.x1), 0);
  const cut = Math.min(W, reach + gap);
  if (!shape || s.outline?.length >= 3) {
    if (W - cut < minSize || H < minSize) return null;
    return { kind: 'rect', w: W - cut, h: H, outline: null, area: (W - cut) * H };
  }
  // the parts' right side, band by band (each band clear of every part in it by a gap)
  const n = Math.max(1, Math.ceil(H / band));
  const xs = [];
  for (let k = 0; k < n; k++) {
    const y0 = k * band, y1 = Math.min(H, y0 + band);
    let x = 0;
    for (const q of shapes) if (q.box.y1 > y0 - gap && q.box.y0 < y1 + gap) x = Math.max(x, q.box.x1 + gap);
    xs.push(Math.min(W, x));
  }
  const minX = Math.min(...xs);
  if (W - minX < minSize) return null;
  // the outline: up the stepped left side, across the top, down the sheet's end
  const pts = [[W, 0]];
  for (let k = 0; k < n; k++) {
    const y0 = k * band, y1 = Math.min(H, y0 + band);
    const x = xs[k];
    if (!pts.length || pts[pts.length - 1][0] !== x) { pts.push([x, y0]); }
    pts.push([x, y1]);
  }
  pts.push([W, H]);
  // drop points along a straight line
  const clean = [];
  for (const p of pts) {
    const q = clean[clean.length - 1], r = clean[clean.length - 2];
    if (q && Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9) continue;
    if (q && r && ((Math.abs(r[0] - q[0]) < 1e-9 && Math.abs(q[0] - p[0]) < 1e-9) || (Math.abs(r[1] - q[1]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9))) clean[clean.length - 1] = p;
    else clean.push(p);
  }
  // a stepped offcut too narrow anywhere along the sheet's end is no better than the rectangle
  const outline = clean.map((p) => [p[0] - minX, p[1]]);
  const area = Math.abs(polyArea(outline));
  const rectArea = Math.max(0, W - Math.max(...xs)) * H;
  if (Math.max(...xs) - minX < 1e-6) return W - cut >= minSize ? { kind: 'rect', w: W - cut, h: H, outline: null, area: (W - cut) * H } : null;
  return { kind: 'shape', w: W - minX, h: H, outline, area, rectArea };
}

export { TOL };
