// Filled regions, hatches and "pick an internal point" for 2D drafting on a drawing sheet (pure, no imports: the drawing
// code draws them and the DXF writer saves them). Everything works y UP, inches; the caller flips the sheet's y-down
// coordinates before and after. A "loop" is a closed ring of points [[x, y], ...] without a repeated last point, and a set
// of loops is filled with the even-odd rule (a loop inside another is a hole, an island in a hole is filled again).
//
//   HATCH_PATTERNS     pattern id -> { label, families } (or { label, solid: true }): the hatch patterns in inches at scale 1
//       in the usual hatch-pattern way; a family is { ang, origin: [x, y], delta: [dx, dy], dash: [...] }: lines at ang degrees
//       through origin, each next line dy to the side and dx along, dash = pen pattern (+ drawn, - gap, 0 a dot, [] solid)
//   PATTERN_IDS        the pattern ids in display order, solid first
//   hatchSegments(loops, { pattern, scale, angle, origin, max }) -> { segs, dots, capped }: the pattern's lines clipped
//       exactly to the loops (even-odd), as [[x1, y1, x2, y2]] and dots [[x, y]], stopping at max pieces (capped: true)
//   fillTrapezoids(loops) -> [[p1, p2, p3, p4]] the even-odd filled area cut into horizontal trapezoids (bottom left,
//       bottom right, top right, top left): what an R12 DXF's SOLID entities hold
//   pointInLoops(loops, q) -> boolean, whether q is in the filled area (even-odd)
//   loopArea(loop) -> the signed area (positive = counterclockwise); loopsArea(loops) -> the even-odd filled area
//   boundaryAt(segs, q, { eps }) -> { outer, holes } | null: Boundary / hatch "pick an internal point": from
//       the lines drawn near a click (crossing, overlapping, dangling) the smallest closed region round q, its outline
//       (counterclockwise) and the outlines of the islands inside it (clockwise); null when q is not enclosed

const D2R = Math.PI / 180;

const fam = (ang, ox, oy, dx, dy, ...dash) => ({ ang, origin: [ox, oy], delta: [dx, dy], dash });
const S2 = 0.176776695; // 0.25 / sqrt 2

/** The hatch patterns by id: { label, families } in inches at scale 1, or { label, solid: true }. */
export const HATCH_PATTERNS = {
  solid: { label: 'Solid fill', solid: true },
  diagonalUp: { label: 'Diagonal up', families: [fam(45, 0, 0, 0, 0.125)] },
  diagonalDown: { label: 'Diagonal down', families: [fam(135, 0, 0, 0, 0.125)] },
  crosshatch: { label: 'Crosshatch', families: [fam(0, 0, 0, 0, 0.125), fam(90, 0, 0, 0, 0.125)] },
  diagonalCross: { label: 'Diagonal crosshatch', families: [fam(45, 0, 0, 0, 0.125), fam(135, 0, 0, 0, 0.125)] },
  horizontal: { label: 'Horizontal', families: [fam(0, 0, 0, 0, 0.125)] },
  vertical: { label: 'Vertical', families: [fam(90, 0, 0, 0, 0.125)] },
  grid: { label: 'Grid 1/4"', families: [fam(0, 0, 0, 0, 0.25), fam(90, 0, 0, 0, 0.25)] },
  steel: { label: 'Steel', families: [fam(45, 0, 0, 0, 0.375), fam(45, S2, 0, 0, 0.375)] },
  brass: { label: 'Brass / bronze', families: [fam(45, 0, 0, 0, 0.25), fam(45, S2, 0, 0, 0.25, 0.125, -0.0625)] },
  plastic: {
    label: 'Plastic / rubber',
    families: [0, 0.176776695, 0.353553391, 0.530330086].map((x) => fam(45, x, 0, 0, 0.75)),
  },
  firebrick: {
    label: 'Fire brick',
    families: [fam(45, 0, 0, 0, 0.25), fam(45, S2, 0, 0, 0.25, 0.3125, -0.0625, 0, -0.0625)],
  },
  marble: { label: 'Marble', families: [fam(45, 0, 0, 0.21875, 0.125, 0.3125, -0.0625, 0, -0.0625)] },
  brick: {
    label: 'Brick',
    // courses 1/4" high, bricks 1/2" long, every other course's joints half a brick over
    families: [fam(0, 0, 0, 0, 0.25), fam(90, 0, 0, 0, 0.5, 0.25, -0.25), fam(90, 0.25, 0.25, 0, 0.5, 0.25, -0.25)],
  },
  earth: {
    label: 'Earth',
    families: [
      fam(0, 0, 0, 0.25, 0.25, 0.25, -0.25), fam(0, 0, 0.09375, 0.25, 0.25, 0.25, -0.25), fam(0, 0, 0.1875, 0.25, 0.25, 0.25, -0.25),
      fam(90, 0.03125, 0.21875, 0.25, 0.25, 0.25, -0.25), fam(90, 0.125, 0.21875, 0.25, 0.25, 0.25, -0.25),
      fam(90, 0.21875, 0.21875, 0.25, 0.25, 0.25, -0.25),
    ],
  },
  dots: { label: 'Dots', families: [fam(0, 0, 0, 0.03125, 0.0625, 0, -0.0625)] },
  // scattered dots: three dot families at unrelated angles whose spacings (0.07"-0.11") do not line up, so no grid shows
  sand: {
    label: 'Sand',
    families: [
      fam(0, 0, 0, 0.045, 0.085, 0, -0.0925),
      fam(65, 0.02, 0.03, 0.031, 0.0975, 0, -0.0725),
      fam(120, 0.05, 0.01, -0.037, 0.079, 0, -0.1125),
    ],
  },
  // aggregate: short irregular dashes at 45, 135 and 15 degrees plus a scatter of dots
  concrete: {
    label: 'Concrete',
    families: [
      fam(45, 0, 0, 0.063, 0.2105, 0.05, -0.1675, 0.03, -0.2),
      fam(135, 0.04, 0.02, -0.0415, 0.2335, 0.0625, -0.215, 0.035, -0.14),
      fam(15, 0.1, 0.05, 0.0777, 0.3055, 0.08, -0.28, 0.04, -0.1925),
      fam(0, 0.06, 0.04, 0.0713, 0.1525, 0, -0.157),
    ],
  },
  honeycomb: {
    label: 'Honeycomb',
    families: [
      fam(0, 0, 0, 0.1875, 0.108253175, 0.125, -0.25),
      fam(120, 0, 0, 0.1875, 0.108253175, 0.125, -0.25),
      fam(60, 0.125, 0, 0.1875, 0.108253175, 0.125, -0.25),
    ],
  },
  zigzag: { label: 'Zigzag', families: [fam(0, 0, 0, 0.125, 0.125, 0.125, -0.125), fam(90, 0.125, 0, 0.125, 0.125, 0.125, -0.125)] },
};

/** The pattern ids in display order (solid first). */
export const PATTERN_IDS = Object.keys(HATCH_PATTERNS);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPt = (p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1]);

/** Keep only the loops that are real rings of finite points. */
function cleanLoops(loops) {
  const out = [];
  if (!Array.isArray(loops)) return out;
  for (const l of loops) {
    if (!Array.isArray(l)) continue;
    const pts = l.filter(isPt);
    if (pts.length >= 3) out.push(pts);
  }
  return out;
}

/**
 * The pattern's lines inside the loops (even-odd), clipped exactly to the loop edges.
 * @param {number[][][]} loops closed rings, y up
 * @param {{pattern: (string|{families: object[]}), scale?: number, angle?: number, origin?: number[], max?: number}} opts
 *   pattern is an id of HATCH_PATTERNS or { families }; scale multiplies every length; angle (degrees) turns the pattern
 *   counterclockwise about origin, which also moves the pattern's origin; max stops the work (capped: true)
 * @returns {{segs: number[][], dots: number[][], capped: boolean}} segs [[x1, y1, x2, y2]], dots [[x, y]]
 */
export function hatchSegments(loops, opts = {}) {
  const segs = [], dots = [];
  const res = { segs, dots, capped: false };
  const o = opts || {};
  const pat = typeof o.pattern === 'string' ? HATCH_PATTERNS[o.pattern] : o.pattern;
  if (!pat || pat.solid || !Array.isArray(pat.families)) return res;
  const scale = o.scale === undefined ? 1 : o.scale;
  if (!isNum(scale) || scale <= 0) return res;
  const angle = isNum(o.angle) ? o.angle : 0;
  const org = isPt(o.origin) ? o.origin : [0, 0];
  const max = isNum(o.max) && o.max >= 0 ? o.max : 20000;
  const L = cleanLoops(loops);
  if (!L.length) return res;
  const ca = Math.cos(angle * D2R), sa = Math.sin(angle * D2R);
  let work = 0;

  const room = () => {
    if (segs.length + dots.length >= max) { res.capped = true; return false; }
    return true;
  };

  for (const f of pat.families) {
    if (!f || !isNum(f.ang) || !isPt(f.origin) || !isPt(f.delta)) continue;
    const dx = f.delta[0] * scale, dy = f.delta[1] * scale;
    if (Math.abs(dy) < 1e-12) continue;
    const dash = (Array.isArray(f.dash) ? f.dash : []).filter(isNum).map((d) => d * scale);
    const period = dash.reduce((s, d) => s + Math.abs(d), 0);
    const solid = !(period > 1e-12);
    // the family in the world: origin turned about org, direction turned by angle
    const fx = f.origin[0] * scale, fy = f.origin[1] * scale;
    const ox = org[0] + fx * ca - fy * sa, oy = org[1] + fx * sa + fy * ca;
    const a = (f.ang + angle) * D2R;
    const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
    // loop edges in the family frame: t along the line, h across it
    const E = [];
    let hmin = Infinity, hmax = -Infinity;
    for (const l of L) {
      const n = l.length;
      const T = new Array(n), H = new Array(n);
      for (let i = 0; i < n; i++) {
        const px = l[i][0] - ox, py = l[i][1] - oy;
        T[i] = px * ux + py * uy;
        H[i] = px * nx + py * ny;
        if (H[i] < hmin) hmin = H[i];
        if (H[i] > hmax) hmax = H[i];
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (H[i] !== H[j]) E.push([T[i], H[i], T[j], H[j]]);
      }
    }
    if (!E.length) continue;
    const k1 = hmin / dy, k2 = hmax / dy;
    const klo = Math.ceil(Math.min(k1, k2)) - 1, khi = Math.floor(Math.max(k1, k2)) + 1;
    if ((khi - klo + 1) * E.length > 4e8) { res.capped = true; return res; }

    for (let k = klo; k <= khi; k++) {
      const h = k * dy;
      const ts = [];
      for (let i = 0; i < E.length; i++) {
        const e = E[i];
        if ((e[1] > h) !== (e[3] > h)) ts.push(e[0] + ((h - e[1]) / (e[3] - e[1])) * (e[2] - e[0]));
      }
      if (ts.length < 2) continue;
      ts.sort((p, q) => p - q);
      const shift = k * dx;
      for (let i = 0; i + 1 < ts.length; i += 2) {
        const t0 = ts[i], t1 = ts[i + 1];
        if (!(t1 - t0 > 1e-12)) continue;
        const pushSeg = (s0, s1) => {
          if (!room()) return false;
          const A = s0 + shift, B = s1 + shift;
          segs.push([ox + A * ux + h * nx, oy + A * uy + h * ny, ox + B * ux + h * nx, oy + B * uy + h * ny]);
          return true;
        };
        if (solid) {
          if (!pushSeg(t0 - shift, t1 - shift)) return res;
          continue;
        }
        // dashes on this piece; the pattern's phase is measured from the line's own origin (shifted by dx per line)
        const s0 = t0 - shift, s1 = t1 - shift;
        let base = Math.floor(s0 / period) * period;
        while (base < s1) {
          if (++work > 5e7) { res.capped = true; return res; }
          let pos = base;
          for (const d of dash) {
            if (d === 0) {
              if (pos >= s0 - 1e-12 && pos <= s1 + 1e-12) {
                if (!room()) return res;
                const A = pos + shift;
                dots.push([ox + A * ux + h * nx, oy + A * uy + h * ny]);
              }
            } else if (d > 0) {
              const p0 = Math.max(pos, s0), p1 = Math.min(pos + d, s1);
              if (p1 - p0 > 1e-12 && !pushSeg(p0, p1)) return res;
            }
            pos += Math.abs(d);
            if (pos > s1 + 1e-12) break;
          }
          base += period;
        }
      }
    }
  }
  return res;
}

/**
 * The even-odd filled area cut into horizontal trapezoids, [bottom-left, bottom-right, top-right, top-left] each.
 * @param {number[][][]} loops closed rings, y up
 * @returns {number[][][]} trapezoids of four [x, y] corners
 */
export function fillTrapezoids(loops) {
  const L = cleanLoops(loops);
  const edges = [];
  const ys = [];
  for (const l of L) {
    for (let i = 0; i < l.length; i++) {
      const a = l[i], b = l[(i + 1) % l.length];
      ys.push(a[1]);
      if (a[1] === b[1]) continue;
      edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]);
    }
  }
  ys.sort((p, q) => p - q);
  const out = [];
  const xAt = (e, y) => e[0] + ((y - e[1]) / (e[3] - e[1])) * (e[2] - e[0]);
  for (let i = 0; i + 1 < ys.length; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    if (!(y1 - y0 >= 1e-12)) continue;
    const ym = (y0 + y1) / 2;
    const act = edges.filter((e) => e[1] <= y0 && e[3] >= y1);
    if (act.length < 2) continue;
    act.sort((p, q) => xAt(p, ym) - xAt(q, ym));
    for (let j = 0; j + 1 < act.length; j += 2) {
      const l = act[j], r = act[j + 1];
      out.push([[xAt(l, y0), y0], [xAt(r, y0), y0], [xAt(r, y1), y1], [xAt(l, y1), y1]]);
    }
  }
  return out;
}

/** True when q is in the filled area of the loops (even-odd). */
export function pointInLoops(loops, q) {
  if (!isPt(q)) return false;
  let inside = false;
  for (const l of cleanLoops(loops)) {
    for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
      const a = l[i], b = l[j];
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < a[0] + ((q[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
    }
  }
  return inside;
}

/** The signed area of a loop, positive when it runs counterclockwise (y up); 0 for bad input. */
export function loopArea(loop) {
  if (!Array.isArray(loop)) return 0;
  const p = loop.filter(isPt);
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** The even-odd filled area of the loops (holes subtracted), never negative. */
export function loopsArea(loops) {
  let s = 0;
  for (const t of fillTrapezoids(loops)) s += ((t[1][0] - t[0][0]) + (t[2][0] - t[3][0])) / 2 * (t[2][1] - t[0][1]);
  return Math.abs(s);
}

// ---------------------------------------------------------------------------------------------------------------------
// BOUNDARY

/**
 * Boundary / hatch "pick an internal point": the smallest closed region of the drawn lines that contains q.
 * @param {number[][]} segs lines [[x1, y1, x2, y2]], crossing, overlapping and dangling ones included
 * @param {number[]} q the click, [x, y]
 * @param {{eps?: number}} [opts] eps: how near points merge (default 1e-6 of the lines' extent, at least 1e-9)
 * @returns {{outer: number[][], holes: number[][][]}|null} outer counterclockwise, holes clockwise; null when q is not enclosed
 */
export function boundaryAt(segs, q, opts = {}) {
  if (!Array.isArray(segs) || !isPt(q)) return null;
  const S = [];
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const s of segs) {
    if (!Array.isArray(s) || s.length < 4 || !isNum(s[0]) || !isNum(s[1]) || !isNum(s[2]) || !isNum(s[3])) continue;
    if (Math.hypot(s[2] - s[0], s[3] - s[1]) <= 1e-12) continue;
    S.push([s[0], s[1], s[2], s[3]]);
    minx = Math.min(minx, s[0], s[2]); maxx = Math.max(maxx, s[0], s[2]);
    miny = Math.min(miny, s[1], s[3]); maxy = Math.max(maxy, s[1], s[3]);
  }
  const n = S.length;
  if (n < 3) return null;
  const W = maxx - minx, H = maxy - miny;
  let eps = opts && opts.eps;
  if (!(isNum(eps) && eps > 0)) eps = Math.max(1e-9, 1e-6 * Math.max(W, H));

  // (b) intersections, candidate pairs from a uniform grid
  const g = Math.max(1, Math.min(400, Math.round(Math.sqrt(n))));
  const gx = W > 0 ? g : 1, gy = H > 0 ? g : 1;
  const cw = W > 0 ? W / gx : 1, ch = H > 0 ? H / gy : 1;
  const cells = new Array(gx * gy);
  const segCells = new Array(n);
  const clampI = (v, hi) => (v < 0 ? 0 : v > hi ? hi : v);
  for (let i = 0; i < n; i++) {
    const [ax, ay, bx, by] = S[i];
    const xl = Math.min(ax, bx), xh = Math.max(ax, bx), yl = Math.min(ay, by), yh = Math.max(ay, by);
    const c0 = clampI(Math.floor((xl - eps - minx) / cw), gx - 1), c1 = clampI(Math.floor((xh + eps - minx) / cw), gx - 1);
    const mine = [];
    for (let c = c0; c <= c1; c++) {
      let ya = yl, yb = yh;
      if (Math.abs(bx - ax) > eps) {
        const xa = Math.max(xl, minx + c * cw), xb = Math.min(xh, minx + (c + 1) * cw);
        const sl = (by - ay) / (bx - ax);
        const y1 = ay + (xa - ax) * sl, y2 = ay + (xb - ax) * sl;
        ya = Math.max(yl, Math.min(y1, y2)); yb = Math.min(yh, Math.max(y1, y2));
      }
      const r0 = clampI(Math.floor((ya - eps - miny) / ch), gy - 1), r1 = clampI(Math.floor((yb + eps - miny) / ch), gy - 1);
      for (let r = r0; r <= r1; r++) {
        const k = r * gx + c;
        (cells[k] || (cells[k] = [])).push(i);
        mine.push(k);
      }
    }
    segCells[i] = mine;
  }
  const splits = new Array(n);
  const addSplit = (i, t, x, y) => { (splits[i] || (splits[i] = [])).push([t, x, y]); };
  const mark = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const [ax, ay, bx, by] = S[i];
    const rx = bx - ax, ry = by - ay, lr = Math.hypot(rx, ry);
    const ixl = Math.min(ax, bx) - eps, ixh = Math.max(ax, bx) + eps, iyl = Math.min(ay, by) - eps, iyh = Math.max(ay, by) + eps;
    for (const k of segCells[i]) {
      for (const j of cells[k]) {
        if (j <= i || mark[j] === i + 1) continue;
        mark[j] = i + 1;
        const [cx, cy, dx, dy] = S[j];
        if (Math.max(cx, dx) < ixl || Math.min(cx, dx) > ixh || Math.max(cy, dy) < iyl || Math.min(cy, dy) > iyh) continue;
        const sx = dx - cx, sy = dy - cy, ls = Math.hypot(sx, sy);
        const d = rx * sy - ry * sx;
        const qpx = cx - ax, qpy = cy - ay;
        if (Math.abs(d) > 1e-9 * lr * ls) {
          const t = (qpx * sy - qpy * sx) / d, u = (qpx * ry - qpy * rx) / d;
          const tt = eps / lr, uu = eps / ls;
          if (t < -tt || t > 1 + tt || u < -uu || u > 1 + uu) continue;
          const tc = t < 0 ? 0 : t > 1 ? 1 : t, uc = u < 0 ? 0 : u > 1 ? 1 : u;
          let px, py;
          if (tc !== t) { px = ax + tc * rx; py = ay + tc * ry; }
          else if (uc !== u) { px = cx + uc * sx; py = cy + uc * sy; }
          else { px = ax + t * rx; py = ay + t * ry; }
          addSplit(i, tc, px, py);
          addSplit(j, uc, px, py);
        } else {
          // parallel: only a collinear overlap matters, each segment is cut at the other's ends inside it
          const d1 = Math.abs(qpx * ry - qpy * rx) / lr, d2 = Math.abs((dx - ax) * ry - (dy - ay) * rx) / lr;
          if (d1 > eps || d2 > eps) continue;
          const tt = eps / lr, uu = eps / ls;
          for (const [ex, ey] of [[cx, cy], [dx, dy]]) {
            const t = ((ex - ax) * rx + (ey - ay) * ry) / (lr * lr);
            if (t > tt && t < 1 - tt) addSplit(i, t, ex, ey);
          }
          for (const [ex, ey] of [[ax, ay], [bx, by]]) {
            const u = ((ex - cx) * sx + (ey - cy) * sy) / (ls * ls);
            if (u > uu && u < 1 - uu) addSplit(j, u, ex, ey);
          }
        }
      }
    }
  }

  // (c) split, merge near vertices, drop duplicate edges
  const vx = [], vy = [];
  const vgrid = new Map();
  const vid = (x, y) => {
    const cx = Math.floor(x / eps), cy = Math.floor(y / eps);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const list = vgrid.get((cx + a) + ',' + (cy + b));
        if (!list) continue;
        for (const v of list) if (Math.hypot(vx[v] - x, vy[v] - y) <= eps) return v;
      }
    }
    const v = vx.length;
    vx.push(x); vy.push(y);
    const key = cx + ',' + cy;
    const list = vgrid.get(key);
    if (list) list.push(v); else vgrid.set(key, [v]);
    return v;
  };
  const EU = [], EV = [];
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const [ax, ay, bx, by] = S[i];
    const pts = [[0, ax, ay]];
    if (splits[i]) pts.push(...splits[i].sort((p, r) => p[0] - r[0]));
    pts.push([1, bx, by]);
    let prev = vid(pts[0][1], pts[0][2]);
    for (let m = 1; m < pts.length; m++) {
      const cur = vid(pts[m][1], pts[m][2]);
      if (cur === prev) continue;
      const key = (prev < cur ? prev : cur) * 4294967296 + (prev < cur ? cur : prev);
      if (!seen.has(key)) { seen.add(key); EU.push(prev); EV.push(cur); }
      prev = cur;
    }
  }
  const V = vx.length, E0 = EU.length;
  if (E0 < 3) return null;

  // (d) remove dangling vertices again and again
  const adj = Array.from({ length: V }, () => []);
  for (let e = 0; e < E0; e++) { adj[EU[e]].push(e); adj[EV[e]].push(e); }
  const deg = adj.map((a) => a.length);
  const dead = new Uint8Array(E0);
  const stack = [];
  for (let v = 0; v < V; v++) if (deg[v] <= 1) stack.push(v);
  while (stack.length) {
    const v = stack.pop();
    if (deg[v] !== 1) { deg[v] = 0; continue; }
    for (const e of adj[v]) {
      if (dead[e]) continue;
      dead[e] = 1;
      const w = EU[e] === v ? EV[e] : EU[e];
      deg[v]--; deg[w]--;
      if (deg[w] <= 1) stack.push(w);
    }
  }

  // (e) half-edges: 2e runs EU -> EV, 2e + 1 back; each vertex's outgoing ones sorted by angle
  const HF = [], HT = [];
  const out = Array.from({ length: V }, () => []);
  for (let e = 0; e < E0; e++) {
    if (dead[e]) continue;
    const h = HF.length;
    HF.push(EU[e], EV[e]); HT.push(EV[e], EU[e]);
    out[EU[e]].push(h); out[EV[e]].push(h + 1);
  }
  const HN = HF.length;
  if (HN < 6) return null;
  const ang = new Float64Array(HN);
  for (let h = 0; h < HN; h++) ang[h] = Math.atan2(vy[HT[h]] - vy[HF[h]], vx[HT[h]] - vx[HF[h]]);
  const pos = new Int32Array(HN);
  for (let v = 0; v < V; v++) {
    const l = out[v];
    l.sort((a, b) => ang[a] - ang[b]);
    for (let i = 0; i < l.length; i++) pos[l[i]] = i;
  }
  // connected groups
  const par = new Int32Array(V);
  for (let v = 0; v < V; v++) par[v] = v;
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let h = 0; h < HN; h += 2) { const a = find(HF[h]), b = find(HT[h]); if (a !== b) par[a] = b; }

  // trace the faces: arriving at v, leave by the edge next clockwise from the way back
  const seenH = new Uint8Array(HN);
  const faces = [];
  for (let h0 = 0; h0 < HN; h0++) {
    if (seenH[h0]) continue;
    const ids = [];
    let h = h0, guard = 0;
    while (!seenH[h] && guard++ <= HN) {
      seenH[h] = 1;
      ids.push(HF[h]);
      const l = out[HT[h]];
      h = l[(pos[h ^ 1] - 1 + l.length) % l.length];
    }
    let area = 0;
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i], b = ids[(i + 1) % ids.length];
      area += vx[a] * vy[b] - vx[b] * vy[a];
    }
    faces.push({ ids, area: area / 2, comp: find(HF[h0]) });
  }

  const inRing = (ids, x, y) => {
    let inside = false;
    for (let i = 0, j = ids.length - 1; i < ids.length; j = i++) {
      const a = ids[i], b = ids[j];
      if ((vy[a] > y) !== (vy[b] > y) && x < vx[a] + ((y - vy[a]) / (vy[b] - vy[a])) * (vx[b] - vx[a])) inside = !inside;
    }
    return inside;
  };

  // (f) the bounded face of least area round q
  const minArea = eps * eps;
  let best = null;
  for (const f of faces) {
    if (f.area <= minArea || (best && f.area >= best.area)) continue;
    if (inRing(f.ids, q[0], q[1])) best = f;
  }
  if (!best) return null;

  // (g) islands: the outline of every other group inside the region, not itself inside another island
  const outline = new Map();
  for (const f of faces) {
    if (f.comp === best.comp || f.area >= 0) continue;
    const cur = outline.get(f.comp);
    if (!cur || f.area < cur.area) outline.set(f.comp, f);
  }
  const cand = [];
  for (const f of outline.values()) {
    const v0 = f.ids[0];
    if (inRing(best.ids, vx[v0], vy[v0]) && !inRing(f.ids, q[0], q[1])) cand.push(f);
  }
  const holes = [];
  for (const f of cand) {
    const v0 = f.ids[0];
    if (cand.some((o) => o !== f && o.ids.length > 2 && inRing(o.ids, vx[v0], vy[v0]))) continue;
    holes.push(f.ids.map((v) => [vx[v], vy[v]]));
  }
  return { outer: best.ids.map((v) => [vx[v], vy[v]]), holes };
}
