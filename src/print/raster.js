// (c120m) PRINT: the slicer's grids. A layer's outline drawn on a grid of cells (even-odd), the distance of each cell
// inside to the nearest cell outside (exact Euclidean distance transform), the outline at a distance in from the edge
// (marching squares, so perimeters fall between cells, not on them), lines clipped to a grid, and bit sets for the
// layers' masks kept for top / bottom and supports. Millimeters. Pure (Node-tested).

/** A grid over a box: { x0, y0, c (cell size), nx, ny }, one border cell of outside all round. */
export function gridFor(box, c, margin = 0) {
  const x0 = box.x0 - margin - c, y0 = box.y0 - margin - c;
  const nx = Math.max(3, Math.ceil((box.x1 - box.x0 + 2 * margin) / c) + 3), ny = Math.max(3, Math.ceil((box.y1 - box.y0 + 2 * margin) / c) + 3);
  return { x0, y0, c, nx, ny };
}
export const loopsBox = (loops) => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const l of loops) for (const p of l) { b.x0 = Math.min(b.x0, p[0]); b.y0 = Math.min(b.y0, p[1]); b.x1 = Math.max(b.x1, p[0]); b.y1 = Math.max(b.y1, p[1]); }
  return b;
};

/** Closed loops ([[x, y]...]) filled even-odd: a cell is in when its middle is. -> Uint8Array nx * ny. */
export function rasterize(loops, g) {
  const m = new Uint8Array(g.nx * g.ny);
  const rows = Array.from({ length: g.ny }, () => []);
  for (const l of loops) {
    for (let i = 0; i < l.length; i++) {
      const a = l[i], b = l[(i + 1) % l.length];
      if (a[1] === b[1]) continue;
      const ya = (a[1] - g.y0) / g.c - 0.5, yb = (b[1] - g.y0) / g.c - 0.5;
      const lo = Math.ceil(Math.min(ya, yb)), hi = Math.floor(Math.max(ya, yb) - 1e-12);
      for (let j = Math.max(0, lo); j <= Math.min(g.ny - 1, hi); j++) {
        const t = (j - ya) / (yb - ya);
        rows[j].push((a[0] - g.x0) / g.c - 0.5 + t * ((b[0] - a[0]) / g.c));
      }
    }
  }
  for (let j = 0; j < g.ny; j++) {
    const xs = rows[j].sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k])), i1 = Math.min(g.nx - 1, Math.floor(xs[k + 1]));
      for (let i = i0; i <= i1; i++) m[j * g.nx + i] ^= 1;
    }
  }
  return m;
}

/** 1-D squared distance transform (Felzenszwalb and Huttenlocher). */
function dt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = v[k];
      s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break;
    }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; }
}

/** Each cell's distance (mm) from its middle to the edge of the region it is in: + inside, - outside. */
export function signedDistance(mask, g) {
  const inside = edt(mask, g, 1), outside = edt(mask, g, 0);
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] ? (Math.sqrt(inside[i]) - 0.5) * g.c : -(Math.sqrt(outside[i]) - 0.5) * g.c;
  return out;
}

/** Squared distance (cells) of every cell whose mask is `want` to the nearest cell whose mask is not. */
export function edt(mask, g, want = 1) {
  const { nx, ny } = g, BIG = 1e20;
  const f = new Float64Array(Math.max(nx, ny)), d = new Float64Array(Math.max(nx, ny)), v = new Int32Array(Math.max(nx, ny)), z = new Float64Array(Math.max(nx, ny) + 1);
  const out = new Float32Array(nx * ny);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) f[j] = mask[j * nx + i] === want ? BIG : 0;
    dt1(f, ny, d, v, z);
    for (let j = 0; j < ny; j++) out[j * nx + i] = d[j];
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) f[i] = out[j * nx + i];
    dt1(f, nx, d, v, z);
    for (let i = 0; i < nx; i++) out[j * nx + i] = d[i];
  }
  return out;
}

/**
 * The lines where field = level (marching squares between the cells' middles), as loops and open lines of [x, y]:
 * { loops, lines }. `only` (a mask) keeps the squares whose four cells are all in it (the gyroid in the infill).
 */
export function contour(field, g, level, only = null) {
  const { nx, ny, c } = g;
  const X = (i) => g.x0 + (i + 0.5) * c, Y = (j) => g.y0 + (j + 0.5) * c;
  const pts = new Map();
  const at = (key, x, y) => { if (!pts.has(key)) pts.set(key, [x, y]); return key; };
  const hEdge = (i, j) => { const a = field[j * nx + i] - level, b = field[j * nx + i + 1] - level; const t = a / (a - b); return at((j * nx + i) * 2, X(i) + t * c, Y(j)); };
  const vEdge = (i, j) => { const a = field[j * nx + i] - level, b = field[(j + 1) * nx + i] - level; const t = a / (a - b); return at((j * nx + i) * 2 + 1, X(i), Y(j) + t * c); };
  const segs = [];
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    if (only && !(only[j * nx + i] && only[j * nx + i + 1] && only[(j + 1) * nx + i] && only[(j + 1) * nx + i + 1])) continue;
    const a = field[j * nx + i] > level, b = field[j * nx + i + 1] > level, cc = field[(j + 1) * nx + i + 1] > level, d = field[(j + 1) * nx + i] > level;
    const k = (a ? 1 : 0) | (b ? 2 : 0) | (cc ? 4 : 0) | (d ? 8 : 0);
    if (k === 0 || k === 15) continue;
    const bot = () => hEdge(i, j), top = () => hEdge(i, j + 1), left = () => vEdge(i, j), right = () => vEdge(i + 1, j);
    switch (k) {
      case 1: case 14: segs.push([left(), bot()]); break;
      case 2: case 13: segs.push([bot(), right()]); break;
      case 3: case 12: segs.push([left(), right()]); break;
      case 4: case 11: segs.push([right(), top()]); break;
      case 6: case 9: segs.push([bot(), top()]); break;
      case 7: case 8: segs.push([left(), top()]); break;
      case 5: case 10: {
        const mid = (field[j * nx + i] + field[j * nx + i + 1] + field[(j + 1) * nx + i + 1] + field[(j + 1) * nx + i]) / 4 > level;
        if ((k === 5) === mid) { segs.push([left(), top()], [bot(), right()]); } else { segs.push([left(), bot()], [right(), top()]); }
        break;
      }
      default: break;
    }
  }
  // chain the segments by their shared edge points
  const ends = new Map();
  segs.forEach((s, n) => { for (const e of s) { const l = ends.get(e); if (l) l.push(n); else ends.set(e, [n]); } });
  const used = new Uint8Array(segs.length);
  const loops = [], lines = [];
  const walk = (start) => {
    const chain = [segs[start][0], segs[start][1]];
    used[start] = 1;
    for (const dir of [1, -1]) {
      for (;;) {
        const tip = dir === 1 ? chain[chain.length - 1] : chain[0];
        const nxt = (ends.get(tip) || []).find((n) => !used[n]);
        if (nxt === undefined) break;
        used[nxt] = 1;
        const s = segs[nxt];
        const other = s[0] === tip ? s[1] : s[0];
        if (dir === 1) chain.push(other); else chain.unshift(other);
      }
    }
    return chain;
  };
  for (let n = 0; n < segs.length; n++) {
    if (used[n]) continue;
    const ch = walk(n);
    if (ch.length > 3 && ch[0] === ch[ch.length - 1]) loops.push(ch.slice(0, -1).map((k) => pts.get(k)));
    else lines.push(ch.map((k) => pts.get(k)));
  }
  return { loops, lines };
}

/** Points that lie within tol of the line through their neighbours taken out (closed loops keep closing). */
export function simplify(pts, tol, closed = false) {
  if (pts.length < 4) return pts.slice();
  const src = closed ? [...pts, pts[0]] : pts;
  const keep = new Uint8Array(src.length);
  keep[0] = keep[src.length - 1] = 1;
  const stack = [[0, src.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const a = src[i], b = src[j];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    let best = -1, bd = tol;
    for (let k = i + 1; k < j; k++) {
      const p = src[k];
      const d = L > 1e-12 ? Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > bd) { bd = d; best = k; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  const out = src.filter((_, k) => keep[k]);
  if (closed) out.pop();
  return out.length >= (closed ? 3 : 2) ? out : pts.slice(0, closed ? 3 : 2);
}

/**
 * Parallel lines at `angle` (radians), `spacing` apart (offset by `phase`), clipped to the cells set in `mask`: the
 * pieces at least minLen long, every other line run the other way (a zigzag order). -> [[[x, y], [x, y]], ...].
 */
export function hatch(mask, g, angle, spacing, { phase = 0, minLen = 0 } = {}) {
  const d = [Math.cos(angle), Math.sin(angle)], n = [-d[1], d[0]];
  const corners = [[g.x0, g.y0], [g.x0 + g.nx * g.c, g.y0], [g.x0, g.y0 + g.ny * g.c], [g.x0 + g.nx * g.c, g.y0 + g.ny * g.c]];
  const sOf = (p) => p[0] * n[0] + p[1] * n[1], tOf = (p) => p[0] * d[0] + p[1] * d[1];
  const s0 = Math.min(...corners.map(sOf)), s1 = Math.max(...corners.map(sOf)), t0 = Math.min(...corners.map(tOf)), t1 = Math.max(...corners.map(tOf));
  const step = g.c / 2;
  const inside = (x, y) => { const i = Math.floor((x - g.x0) / g.c), j = Math.floor((y - g.y0) / g.c); return i >= 0 && j >= 0 && i < g.nx && j < g.ny && mask[j * g.nx + i] === 1; };
  const out = [];
  let k = 0;
  const first = Math.ceil((s0 - phase) / spacing) * spacing + phase;
  for (let s = first; s <= s1; s += spacing, k++) {
    const runs = [];
    let start = null;
    for (let t = t0; t <= t1 + step; t += step) {
      const x = s * n[0] + t * d[0], y = s * n[1] + t * d[1];
      const inn = t <= t1 && inside(x, y);
      if (inn && start === null) start = t;
      else if (!inn && start !== null) { if (t - step - start >= minLen) runs.push([start, t - step]); start = null; }
    }
    const segs = runs.map(([a, b]) => [[s * n[0] + a * d[0], s * n[1] + a * d[1]], [s * n[0] + b * d[0], s * n[1] + b * d[1]]]);
    if (k % 2) { segs.reverse(); for (const sg of segs) sg.reverse(); }
    out.push(...segs);
  }
  return out;
}

/** The cells of a mask that cannot be reached from its border through cells that are clear: its holes, filled. */
export function fillHolesMask(mask, g) {
  const { nx, ny } = g, out = Uint8Array.from(mask), seen = new Uint8Array(nx * ny);
  const q = [];
  for (let i = 0; i < nx; i++) q.push(i, (ny - 1) * nx + i);
  for (let j = 0; j < ny; j++) q.push(j * nx, j * nx + nx - 1);
  while (q.length) {
    const k = q.pop();
    if (seen[k] || mask[k]) continue;
    seen[k] = 1;
    const i = k % nx, j = (k - i) / nx;
    if (i > 0) q.push(k - 1); if (i < nx - 1) q.push(k + 1); if (j > 0) q.push(k - nx); if (j < ny - 1) q.push(k + nx);
  }
  for (let k = 0; k < out.length; k++) if (!mask[k] && !seen[k]) out[k] = 1;
  return out;
}

// ------------------------------------------------------------------ bit sets over a fixed grid (a mask per layer)
export const bitsNew = (n) => new Uint32Array((n + 31) >>> 5);
export const bitGet = (b, k) => (b[k >>> 5] >>> (k & 31)) & 1;
export const bitSet = (b, k) => { b[k >>> 5] |= 1 << (k & 31); };
export const bitClr = (b, k) => { b[k >>> 5] &= ~(1 << (k & 31)); };
