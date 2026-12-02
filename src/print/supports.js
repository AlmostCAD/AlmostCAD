// (c120m) PRINT's supports. Overhangs come from the parts' triangles: a face leaning more than the support angle from
// upright, facing down, above the first layer. Each is drawn onto the plate's coarse grid (a line wide) with its height.
//   bar   columns under every overhang cell, down to the plate or to the part below (Build Plate Only: a column that
//         would stand on the part is left out), a gap of one layer under the overhang and a cell from the part's
//         walls; printed as lines `100 / density` widths apart, the direction turning each layer
//   tree  a tip every few millimeters under the overhangs; each branch goes down leaning toward its neighbours, joins
//         them, grows thicker, steps round the part, and stands on the plate (or on the part, unless Build Plate Only:
//         then a branch that cannot reach the plate is left out and counted as lost); printed as rings
// -> { layers: [[{ pts, closed }]] per layer, tips, lost }. Millimeters. Pure.
import { bitGet, hatch } from './raster.js';

/** The overhang cells of the parts: Map(cell -> [z...]) and how much area overhangs (mm^2). */
export function overhangCells(parts, G, { angle = 50, minZ = 0 } = {}) {
  const lim = Math.sin((angle * Math.PI) / 180);
  const cells = new Map();
  let area = 0;
  const put = (ck, z) => { const l = cells.get(ck); if (l) l.push(z); else cells.set(ck, [z]); };
  for (const p of parts) {
    const { pos, idx } = p.mesh;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const L = Math.hypot(nx, ny, nz);
      if (!(L > 0) || -nz / L <= lim) continue;
      const zmin = Math.min(pos[a + 2], pos[b + 2], pos[c + 2]);
      if (zmin <= minZ) continue;
      area += Math.abs(nz) / 2;
      // the cells whose middles the triangle covers (seen from below), each with the face's height there
      const P = [[pos[a], pos[a + 1], pos[a + 2]], [pos[b], pos[b + 1], pos[b + 2]], [pos[c], pos[c + 1], pos[c + 2]]];
      const i0 = Math.floor((Math.min(P[0][0], P[1][0], P[2][0]) - G.x0) / G.c), i1 = Math.floor((Math.max(P[0][0], P[1][0], P[2][0]) - G.x0) / G.c);
      const j0 = Math.floor((Math.min(P[0][1], P[1][1], P[2][1]) - G.y0) / G.c), j1 = Math.floor((Math.max(P[0][1], P[1][1], P[2][1]) - G.y0) / G.c);
      const det = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]);
      let hit = false;
      if (Math.abs(det) > 1e-12) {
        for (let j = Math.max(0, j0); j <= Math.min(G.ny - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(G.nx - 1, i1); i++) {
          const x = G.x0 + (i + 0.5) * G.c, y = G.y0 + (j + 0.5) * G.c;
          const l1 = ((P[1][0] - x) * (P[2][1] - y) - (P[2][0] - x) * (P[1][1] - y)) / det;
          const l2 = ((P[2][0] - x) * (P[0][1] - y) - (P[0][0] - x) * (P[2][1] - y)) / det;
          const l3 = 1 - l1 - l2;
          if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
          put(j * G.nx + i, l1 * P[0][2] + l2 * P[1][2] + l3 * P[2][2]);
          hit = true;
        }
      }
      if (!hit) {
        const cx = (P[0][0] + P[1][0] + P[2][0]) / 3, cy = (P[0][1] + P[1][1] + P[2][1]) / 3;
        const i = Math.floor((cx - G.x0) / G.c), j = Math.floor((cy - G.y0) / G.c);
        if (i >= 0 && j >= 0 && i < G.nx && j < G.ny) put(j * G.nx + i, (P[0][2] + P[1][2] + P[2][2]) / 3);
      }
    }
  }
  return { cells, area };
}

/** The layer an overhang at height z rests on: the last whose top is at least `gap` layers below it (-1: none). */
function layerUnder(tops, z, gapLayers) {
  let lo = 0, hi = tops.length - 1, k = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (tops[m] <= z + 1e-9) { k = m; lo = m + 1; } else hi = m - 1; }
  return k - Math.max(0, Math.round(gapLayers));
}

export function supportPaths(parts, { tops, heights, coarse, G, w, S }) {
  const n = tops.length;
  const out = Array.from({ length: n }, () => []);
  const { cells } = overhangCells(parts, G, { angle: S.supportAngle ?? 50, minZ: heights[0] });
  const plateOnly = !!S.plateOnly;
  const gap = S.supportGap ?? 1;
  const model = (i, ck) => bitGet(coarse[i], ck);
  const nearModel = (i, ck) => {
    const ci = ck % G.nx, cj = (ck - ci) / G.nx;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = ci + di, b = cj + dj; if (a >= 0 && b >= 0 && a < G.nx && b < G.ny && bitGet(coarse[i], b * G.nx + a)) return true; }
    return false;
  };
  if ((S.supportType || 'tree') === 'bar') {
    const masks = Array.from({ length: n }, () => null);
    let lost = 0, cols = 0;
    for (const [ck, zs] of cells) {
      zs.sort((a, b) => b - a);
      let below = Infinity; // the lowest layer this cell's columns already reach
      for (const z of zs) {
        const top = layerUnder(tops, z, gap);
        if (top < 0 || top >= below) continue;
        const col = [];
        let landed = false;
        for (let i = top; i >= 0; i--) {
          if (model(i, ck)) { landed = true; break; }
          if (!nearModel(i, ck)) col.push(i);
        }
        below = Math.min(below, col.length ? col[col.length - 1] : top);
        if (landed && plateOnly) { lost++; continue; }
        for (const i of col) { (masks[i] ||= new Uint8Array(G.nx * G.ny))[ck] = 1; }
        cols++;
      }
    }
    const spacing = (w * 100) / Math.max(5, S.supportDensity ?? 15);
    for (let i = 0; i < n; i++) {
      if (!masks[i]) continue;
      for (const [a, b] of hatch(masks[i], G, i % 2 ? Math.PI / 2 : 0, i === 0 ? w * 1.5 : spacing, { minLen: w })) out[i].push({ pts: [a, b], closed: false });
    }
    return { layers: out, tips: cols, lost };
  }
  // tree: tips gathered in buckets a few millimeters across, the highest overhang of each
  const bucket = Math.max(1, Math.round(3 / G.c));
  const tipsBy = new Map();
  for (const [ck, zs] of cells) {
    const ci = ck % G.nx, cj = (ck - ci) / G.nx;
    const key = `${Math.floor(ci / bucket)},${Math.floor(cj / bucket)}`;
    const z = Math.max(...zs);
    const t = tipsBy.get(key);
    if (!t || z > t.z) tipsBy.set(key, { x: G.x0 + (ci + 0.5) * G.c, y: G.y0 + (cj + 0.5) * G.c, z });
  }
  const tips = [...tipsBy.values()].map((t) => ({ ...t, layer: layerUnder(tops, t.z, gap) })).filter((t) => t.layer >= 0);
  const free = (i, x, y, r) => {
    const rr = r + G.c;
    const i0 = Math.floor((x - rr - G.x0) / G.c), i1 = Math.floor((x + rr - G.x0) / G.c), j0 = Math.floor((y - rr - G.y0) / G.c), j1 = Math.floor((y + rr - G.y0) / G.c);
    for (let j = Math.max(0, j0); j <= Math.min(G.ny - 1, j1); j++) for (let ii = Math.max(0, i0); ii <= Math.min(G.nx - 1, i1); ii++) {
      const cx = G.x0 + (ii + 0.5) * G.c, cy = G.y0 + (j + 0.5) * G.c;
      if ((cx - x) ** 2 + (cy - y) ** 2 > rr * rr) continue;
      if (bitGet(coarse[i], j * G.nx + ii)) return false;
    }
    return true;
  };
  const rMax = Math.max(w * 2, 3), r0 = w;
  let active = [];
  let nextId = 0;
  const paths = Array.from({ length: n }, () => []);
  const dead = new Set();
  let lost = 0;
  for (let i = n - 1; i >= 0; i--) {
    for (const t of tips) if (t.layer === i) active.push({ id: nextId++, x: t.x, y: t.y, r: r0, born: i, kids: [] });
    const step = heights[i] * Math.tan((40 * Math.PI) / 180);
    const keep = [];
    for (const b of active) {
      // lean toward the nearest neighbour (to join it), else straight down
      let tx = b.x, ty = b.y, bestD = 10;
      for (const o of active) { if (o === b) continue; const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < bestD) { bestD = d; tx = o.x; ty = o.y; } }
      const dd = Math.hypot(tx - b.x, ty - b.y);
      let nx = b.x, ny = b.y;
      if (dd > 1e-9) { const s = Math.min(step, dd); nx += ((tx - b.x) / dd) * s; ny += ((ty - b.y) / dd) * s; }
      if (!free(i, nx, ny, b.r)) {
        // step round the part: the free spot nearest where it wanted to go
        let best = null, bd = Infinity;
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6, s = step * 2;
          const qx = b.x + Math.cos(a) * s, qy = b.y + Math.sin(a) * s;
          if (!free(i, qx, qy, b.r)) continue;
          const d = Math.hypot(qx - nx, qy - ny);
          if (d < bd) { bd = d; best = [qx, qy]; }
        }
        if (!best) {
          // it stands on the part here
          if (plateOnly) { dead.add(b.id); for (const k of b.kids) dead.add(k); lost++; }
          continue;
        }
        [nx, ny] = best;
      }
      b.x = nx; b.y = ny;
      b.r = Math.min(rMax, b.r + heights[i] * 0.05);
      keep.push(b);
    }
    // branches that meet become one
    active = [];
    for (const b of keep) {
      const o = active.find((x) => Math.hypot(x.x - b.x, x.y - b.y) < (x.r + b.r) * 0.5);
      if (o) { const A = o.r * o.r, B = b.r * b.r; o.x = (o.x * A + b.x * B) / (A + B); o.y = (o.y * A + b.y * B) / (A + B); o.r = Math.min(rMax, Math.sqrt(A + B)); o.kids.push(b.id, ...b.kids); }
      else active.push(b);
    }
    for (const b of active) {
      for (let r = b.r; r >= w * 0.5; r -= w) {
        const seg = Math.max(8, Math.min(24, Math.round((2 * Math.PI * r) / 1.2)));
        paths[i].push({ owner: b.id, kids: b.kids, pts: Array.from({ length: seg }, (_, k) => [b.x + r * Math.cos((k * 2 * Math.PI) / seg), b.y + r * Math.sin((k * 2 * Math.PI) / seg)]), closed: true });
      }
    }
  }
  for (let i = 0; i < n; i++) out[i] = paths[i].filter((p) => !dead.has(p.owner)).map((p) => ({ pts: p.pts, closed: true }));
  return { layers: out, tips: tips.length, lost };
}
