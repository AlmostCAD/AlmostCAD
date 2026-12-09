// Geometry helpers for reading plans (pure): the page's lines in a grid for quick "what is near here" questions,
// the axis-aligned lines joined into longer ones, and small vector helpers. Points are page points, y up.

/** The page's drawn lines worth reading: stroked lines, and the outlines of filled shapes that are not white masks. */
export function drawnSegs(pg) {
  const keep = pg.paths.map((p) => p.paint !== 'f' || !/^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/i.test(p.fill || ''));
  // (0.68.0) a letter's strokes OCR read as text are no drawing (ocr.js markTextStrokes)
  return pg.segs.filter((s) => keep[s.p] && !s.ocrText);
}

/** A grid over segments: query(x0, y0, x1, y1) -> the segments whose box meets that box. */
export class SegIndex {
  constructor(segs, cell = 24) {
    this.segs = segs;
    this.cell = cell;
    this.map = new Map();
    segs.forEach((s, i) => {
      const x0 = Math.floor(Math.min(s.x1, s.x2) / cell), x1 = Math.floor(Math.max(s.x1, s.x2) / cell);
      const y0 = Math.floor(Math.min(s.y1, s.y2) / cell), y1 = Math.floor(Math.max(s.y1, s.y2) / cell);
      // a long line goes into every cell along it (bounded: a sheet-long line is ~100 cells)
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          const k = gx * 100003 + gy;
          let l = this.map.get(k);
          if (!l) this.map.set(k, (l = []));
          l.push(i);
        }
      }
    });
  }

  query(x0, y0, x1, y1) {
    const c = this.cell;
    const out = new Set();
    for (let gx = Math.floor(x0 / c); gx <= Math.floor(x1 / c); gx++) {
      for (let gy = Math.floor(y0 / c); gy <= Math.floor(y1 / c); gy++) {
        const l = this.map.get(gx * 100003 + gy);
        if (l) for (const i of l) out.add(i);
      }
    }
    const res = [];
    for (const i of out) {
      const s = this.segs[i];
      if (Math.max(s.x1, s.x2) < x0 || Math.min(s.x1, s.x2) > x1 || Math.max(s.y1, s.y2) < y0 || Math.min(s.y1, s.y2) > y1) continue;
      res.push(i);
    }
    return res;
  }
}

export const len = (s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
export const angDeg = (s) => ((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI + 360) % 180;

/** Distance from a point to a segment. */
export function distToSeg(px, py, s) {
  const vx = s.x2 - s.x1, vy = s.y2 - s.y1;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((px - s.x1) * vx + (py - s.y1) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.x1 + t * vx), py - (s.y1 + t * vy));
}

/**
 * Horizontal and vertical lines joined: pieces on one line (within tol across) that touch or overlap (within gap) are
 * one. -> { H: [{ y, a0, a1, n }], V: [{ x, a0, a1, n }] }  (a0..a1 = the extent along the line, n = pieces)
 */
export function axisLines(segs, { tol = 0.35, gap = 0.6, minLen = 0.5 } = {}) {
  const H = [], V = [];
  for (const s of segs) {
    const dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
    if (dy <= 0.2 && dx >= minLen) H.push({ c: (s.y1 + s.y2) / 2, a0: Math.min(s.x1, s.x2), a1: Math.max(s.x1, s.x2) });
    else if (dx <= 0.2 && dy >= minLen) V.push({ c: (s.x1 + s.x2) / 2, a0: Math.min(s.y1, s.y2), a1: Math.max(s.y1, s.y2) });
  }
  const join = (list) => {
    list.sort((a, b) => a.c - b.c || a.a0 - b.a0);
    // lines: pieces whose cross position is within tol of the line's first piece
    const lines = [];
    let cur = [];
    const flush = () => {
      if (!cur.length) return;
      const c = cur.reduce((s, e) => s + e.c, 0) / cur.length;
      cur.sort((a, b) => a.a0 - b.a0);
      let run = null;
      for (const e of cur) {
        if (run && e.a0 <= run.a1 + gap) { run.a1 = Math.max(run.a1, e.a1); run.n++; } else { if (run) lines.push(run); run = { c, a0: e.a0, a1: e.a1, n: 1 }; }
      }
      if (run) lines.push(run);
      cur = [];
    };
    for (const e of list) {
      if (cur.length && e.c - cur[0].c > tol) flush();
      cur.push(e);
    }
    flush();
    return lines;
  };
  return {
    H: join(H).map((l) => ({ y: l.c, a0: l.a0, a1: l.a1, n: l.n })),
    V: join(V).map((l) => ({ x: l.c, a0: l.a0, a1: l.a1, n: l.n })),
  };
}

/** Sorted-array lookup: the index of the first value >= v. */
export function lowerBound(arr, v, key = (x) => x) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (key(arr[m]) < v) lo = m + 1; else hi = m;
  }
  return lo;
}

/** How much of the stretch a0..a1 the intervals cover (0..1). */
export function coverage(intervals, a0, a1) {
  const L = a1 - a0;
  if (L <= 0) return 0;
  const iv = intervals.map(([s, e]) => [Math.max(a0, s), Math.min(a1, e)]).filter(([s, e]) => e > s).sort((p, q) => p[0] - q[0]);
  let covered = 0, end = a0;
  for (const [s, e] of iv) {
    if (e <= end) continue;
    covered += e - Math.max(s, end);
    end = e;
  }
  return covered / L;
}

/**
 * Equipment is set square to what it sits on: a direction measured off a drawing, turned a little by pairing
 * tolerance or an offset between two ducts' ends, snaps to the nearest of `refs` (unit vectors: the duct's direction,
 * the sheet's axes; each taken either way round) when within `tolDeg`, exactly, with the sign nearest the measured one.
 * Never invents an angle: nothing near gives the measured direction back (a unit drawn at 45 degrees stays so).
 * -> a unit vector
 */
export function squareTo(dir, refs, tolDeg = 20) {
  const l = Math.hypot(dir[0], dir[1]);
  if (!(l > 1e-9)) return null;
  const d = [dir[0] / l, dir[1] / l];
  let best = null;
  for (const r of refs) {
    const rl = Math.hypot(r[0], r[1]);
    if (!(rl > 1e-9)) continue;
    const u = [r[0] / rl, r[1] / rl];
    const c = d[0] * u[0] + d[1] * u[1];
    const ang = Math.acos(Math.min(1, Math.abs(c))) * 180 / Math.PI;
    if (ang <= tolDeg && (!best || ang < best.ang)) best = { ang, u: c >= 0 ? u : [-u[0], -u[1]] };
  }
  return best ? best.u : d;
}

/** The sheet's axes and its diagonals (a unit with no duct to square to: set to the sheet, or drawn at 45). */
export const SHEET_AXES = [[1, 0], [0, 1], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2]];
