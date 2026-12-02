// (c120m) PRINT's built-in FFF slicer. Each layer of the plate's parts (meshes placed on the bed, millimeters) is cut at
// its middle, drawn on a grid of cells a quarter of a line wide, and turned into paths:
//   walls      outlines at w/2, 3w/2 ... in from the edge (marching squares on the distance from the edge)
//   solid      lines one width apart, 45 / 135 deg turn about, where the part has a top or bottom within the top /
//              bottom layer counts (decided on a coarse mask of every layer)
//   infill     grid (two directions), lines (one, turning 90 deg a layer), or gyroid (the gyroid surface's zero line), at
//              the density asked (the lines' room over the room inside the walls); 100% laid as solid
//   skirt/brim the first layer: loops round the parts at the skirt distance, or brim loops touching them
//   supports   src/print/supports.js (bar or tree, under overhangs past the support angle, build plate only)
// and the thin places a nozzle cannot fill (walls thinner than the line width) are counted for the checks.
// Pure (Node-tested): sliceSteps is a generator so the page can slice without stopping (sliceAsync).
import { planeSection, chainSegments } from '../io/meshops.js';
import { gridFor, loopsBox, rasterize, signedDistance, contour, simplify, hatch, fillHolesMask, bitsNew, bitGet, bitSet } from './raster.js';
import { supportPaths } from './supports.js';

export const PATH_TYPES = ['skirt', 'brim', 'wall-outer', 'wall-inner', 'solid', 'infill', 'support'];

/** The z of each layer's top: the first layer, then the layer height to the top of the tallest part. */
export function layerTops(maxZ, first, h) {
  const out = [];
  for (let z = first; z < maxZ + h * 0.5 - 1e-9; z += h) out.push(Math.round(z * 1e6) / 1e6);
  if (!out.length) out.push(first);
  return out;
}

/** Where a plane at height z cuts a mesh: closed loops of [x, y] (open pieces counted in `open`). */
export function sectionLoops(mesh, z) {
  const polys = planeSection(mesh, [0, 0, z], [0, 0, 1]);
  const loops = [];
  let open = 0;
  for (const p of polys) {
    const closed = p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1], p[0][2] - p[p.length - 1][2]) < 1e-9;
    if (!closed) { open++; continue; }
    loops.push(p.slice(0, -1).map((q) => [q[0], q[1]]));
  }
  return { loops, open };
}

export function meshBoxOf(mesh) {
  const b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (let i = 0; i < mesh.idx.length; i++) { const v = mesh.idx[i] * 3; const x = mesh.pos[v], y = mesh.pos[v + 1], z = mesh.pos[v + 2]; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; if (z < b.z0) b.z0 = z; if (z > b.z1) b.z1 = z; }
  return b;
}

/** The slicer's numbers from the settings and the printer: line width, layer heights, spacing... */
export function sliceNumbers(S, printer) {
  const w = Math.round(printer.nozzle * (S.widthFactor || 1.125) * 1000) / 1000;
  return {
    w, h: S.layer, h0: S.firstLayer || S.layer, walls: Math.max(1, Math.round(S.walls)), top: Math.max(0, Math.round(S.top)), bottom: Math.max(0, Math.round(S.bottom)),
    density: Math.max(0, Math.min(100, S.infill)) / 100, pattern: S.pattern || 'grid',
  };
}

/** Rotate a loop to start at its point nearest p (less travel between paths). */
function startNear(loop, p) {
  if (!p) return loop;
  let best = 0, bd = Infinity;
  loop.forEach((q, k) => { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < bd) { bd = d; best = k; } });
  return loop.slice(best).concat(loop.slice(0, best));
}

/**
 * Slice a plate, a layer at a time. parts: [{ id, name, mesh }] placed on the bed (mm, z from 0). Yields { done, of }
 * between layers; returns { layers: [{ z, h, paths: [{ type, pts, closed, w }] }], thin: [{ z, area }], open, box, n }.
 */
export function* sliceSteps(parts, S, printer) {
  const N = sliceNumbers(S, printer);
  const { w, h, h0 } = N;
  const boxes = parts.map((p) => meshBoxOf(p.mesh));
  const box = boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), z1: Math.max(a.z1, b.z1) }), { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity });
  if (!parts.length || !(box.z1 > 0)) throw new Error('Nothing on the plate to slice: add parts first');
  const tops = layerTops(box.z1, h0, h);
  const heights = tops.map((z, i) => (i === 0 ? z : z - tops[i - 1]));
  const outMargin = S.adhesion === 'brim' ? (S.brimWidth || 6) + 2 * w : S.adhesion === 'skirt' ? (S.skirtDistance || 4) + (S.skirtLoops || 1) * w + 2 * w : 2 * w;
  // pass 1: each layer's loops, and its coarse mask (a line wide) for top / bottom and supports
  const G = gridFor(box, w, outMargin + 2 * w);
  const coarse = [];
  const sections = [];
  let open = 0;
  for (let i = 0; i < tops.length; i++) {
    const zm = tops[i] - heights[i] / 2;
    const loops = [];
    parts.forEach((p, k) => { if (boxes[k].z0 <= zm && boxes[k].z1 >= zm) { const s = sectionLoops(p.mesh, zm); loops.push(...s.loops); open += s.open; } });
    sections.push(loops);
    const m = rasterize(loops, G);
    const bits = bitsNew(m.length);
    for (let k = 0; k < m.length; k++) if (m[k]) bitSet(bits, k);
    coarse.push(bits);
    if (i % 20 === 0) yield { stage: 'cut', done: i, of: tops.length };
  }
  // supports, all layers at once (they hang from what is above)
  const sup = S.supports ? supportPaths(parts, { tops, heights, coarse, G, w, S }) : { layers: tops.map(() => []), tips: 0, lost: 0 };
  const layers = [];
  const thin = [];
  let last = null;
  // the lines' spacing gives the density asked: one direction (lines) a line in each `w / density`, two (grid; the
  // gyroid's wave is as long as grid's lines) one in each `2 w / density` either way; 100% is laid solid
  const full = N.density >= 0.995;
  const spacing = N.density > 0 ? ((N.pattern === 'lines' ? 1 : 2) * w) / N.density : Infinity;
  for (let i = 0; i < tops.length; i++) {
    const loops = sections[i], hz = heights[i];
    const paths = [];
    const add = (type, pts, closed) => { if (pts.length >= 2) { paths.push({ type, pts, closed, w }); last = pts[closed ? 0 : pts.length - 1]; } };
    if (loops.length) {
      const lb = loopsBox(loops);
      // a quarter of a line a cell, coarser on a big layer (at most about 1.5 million cells)
      const span = (lb.x1 - lb.x0 + 2 * (i === 0 ? outMargin : w)) * (lb.y1 - lb.y0 + 2 * (i === 0 ? outMargin : w));
      const g = gridFor(lb, Math.max(w / 4, Math.sqrt(span / 1.5e6)), i === 0 ? outMargin : w);
      const mask = rasterize(loops, g);
      const d = signedDistance(mask, g);
      // first layer: skirt or brim round the parts (outside their outline, holes left out)
      if (i === 0 && (S.adhesion === 'skirt' || S.adhesion === 'brim')) {
        const solidMask = fillHolesMask(mask, g);
        const od = signedDistance(solidMask, g);
        for (let k = 0; k < od.length; k++) od[k] = -od[k];
        const levels = S.adhesion === 'brim' ? Array.from({ length: Math.max(1, Math.round((S.brimWidth || 6) / w)) }, (_, k) => w / 2 + k * w).reverse()
          : Array.from({ length: Math.max(1, S.skirtLoops || 1) }, (_, k) => (S.skirtDistance || 4) + w / 2 + k * w).reverse();
        for (const L of levels) for (const lp of contour(od, g, L).loops) add(S.adhesion, startNear(simplify(lp, 0.02, true), last), true);
      }
      // walls, inner first, the outer last (its seam where the last path ended)
      for (let k = N.walls - 1; k >= 0; k--) {
        for (const lp of contour(d, g, w / 2 + k * w).loops) add(k === 0 ? 'wall-outer' : 'wall-inner', startNear(simplify(lp, 0.02, true), last), true);
      }
      // what is left inside the walls: solid near a top or bottom, else the infill
      const thr = N.walls * w - 0.15 * w;
      const solid = new Uint8Array(mask.length), sparse = new Uint8Array(mask.length);
      let anySolid = false, anySparse = false;
      for (let j = 0; j < g.ny; j++) for (let ii = 0; ii < g.nx; ii++) {
        const k = j * g.nx + ii;
        if (d[k] < thr) continue;
        const x = g.x0 + (ii + 0.5) * g.c, y = g.y0 + (j + 0.5) * g.c;
        const ci = Math.floor((x - G.x0) / G.c), cj = Math.floor((y - G.y0) / G.c), ck = cj * G.nx + ci;
        let isSolid = false;
        for (let s = 1; s <= N.top && !isSolid; s++) if (i + s >= tops.length || !bitGet(coarse[i + s], ck)) isSolid = true;
        for (let s = 1; s <= N.bottom && !isSolid; s++) if (i - s < 0 || !bitGet(coarse[i - s], ck)) isSolid = true;
        if (isSolid) { solid[k] = 1; anySolid = true; } else { sparse[k] = 1; anySparse = true; }
      }
      if (anySparse && full) { for (let k = 0; k < sparse.length; k++) if (sparse[k]) { solid[k] = 1; anySolid = true; } anySparse = false; }
      if (anySolid) for (const [a, b] of hatch(solid, g, (i % 2 ? 135 : 45) * Math.PI / 180, w, { minLen: w * 0.6 })) add('solid', [a, b], false);
      if (anySparse && spacing < Infinity) {
        if (N.pattern === 'gyroid') {
          const per = spacing * 1.2, kk = (2 * Math.PI) / per, zc = tops[i] * kk;
          const field = new Float32Array(mask.length);
          for (let j = 0; j < g.ny; j++) for (let ii = 0; ii < g.nx; ii++) {
            const x = (g.x0 + (ii + 0.5) * g.c) * kk, y = (g.y0 + (j + 0.5) * g.c) * kk;
            field[j * g.nx + ii] = Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(zc) + Math.sin(zc) * Math.cos(x);
          }
          const r = contour(field, g, 0, sparse);
          for (const ln of [...r.lines, ...r.loops.map((l) => [...l, l[0]])]) if (ln.length >= 2) add('infill', simplify(ln, 0.02), false);
        } else {
          const angs = N.pattern === 'lines' ? [(i % 2 ? 135 : 45)] : [45, 135];
          for (const a of angs) for (const [p, q] of hatch(sparse, g, (a * Math.PI) / 180, spacing, { minLen: w })) add('infill', [p, q], false);
        }
      }
      // walls thinner than a line: inside, but no cell round it as far from the edge as half a line
      const r = Math.max(1, Math.round(w / g.c));
      const rowMax = new Float32Array(mask.length), mx = new Float32Array(mask.length);
      for (let j = 0; j < g.ny; j++) for (let ii = 0; ii < g.nx; ii++) { let v = -Infinity; for (let s = Math.max(0, ii - r); s <= Math.min(g.nx - 1, ii + r); s++) v = Math.max(v, d[j * g.nx + s]); rowMax[j * g.nx + ii] = v; }
      for (let ii = 0; ii < g.nx; ii++) for (let j = 0; j < g.ny; j++) { let v = -Infinity; for (let s = Math.max(0, j - r); s <= Math.min(g.ny - 1, j + r); s++) v = Math.max(v, rowMax[s * g.nx + ii]); mx[j * g.nx + ii] = v; }
      let thinCells = 0, tx = 0, ty = 0;
      for (let k = 0; k < mask.length; k++) if (mask[k] && mx[k] < w * 0.45) { thinCells++; tx += k % g.nx; ty += Math.floor(k / g.nx); }
      if (thinCells * g.c * g.c > 0.05) thin.push({ z: tops[i], area: thinCells * g.c * g.c, at: [g.x0 + (tx / thinCells + 0.5) * g.c, g.y0 + (ty / thinCells + 0.5) * g.c] });
    }
    for (const sp of sup.layers[i] || []) add('support', startNear(sp.pts, last), sp.closed);
    layers.push({ z: tops[i], h: hz, paths });
    if (i % 5 === 0) yield { stage: 'paths', done: i, of: tops.length };
  }
  return { layers, thin, open, box, n: N, supports: { tips: sup.tips, lost: sup.lost } };
}

/** Slice at once (Node, tests, the AI's slice). */
export function slicePlate(parts, S, printer) {
  const it = sliceSteps(parts, S, printer);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** Slice giving the page a moment every few layers: onProgress({ stage, done, of }); stop() ends it (null back). */
export async function sliceAsync(parts, S, printer, { onProgress = null, stop = null } = {}) {
  const it = sliceSteps(parts, S, printer);
  let t = Date.now();
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
    if (stop?.()) return null;
    if (Date.now() - t > 40) { onProgress?.(r.value); await new Promise((res) => setTimeout(res, 0)); t = Date.now(); }
  }
}

export { chainSegments };
