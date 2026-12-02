// Ruled tables (pure): the cells a page's horizontal and vertical lines make, the way pdfplumber's "lines" strategy
// finds them (edges snapped and joined, their crossings, the smallest closed box from each crossing), and the text in
// each cell. A schedule drawn with rules reads exactly this way, merged cells and all, whatever its text layer.
//
//   table = { x0, y0, x1, y1, nRows, nCols, colX: [..], rowY: [.. top down], cells: [cell], grid: [[cell index]] }
//   cell  = { r0, r1, c0, c1, x0, y0, x1, y1, lines: [text], text }        r0..r1 / c0..c1 = the rows and columns it spans
import { buildWords } from './words.js';

const SNAP_LINE = 1.5; // points: an edge this close across a line it runs along is part of it
const JOIN = 3; // points: collinear edges this close end to end are one line
const MIN_EDGE = 3;
const ISECT = 3;
const SLIVER = 3; // points: two rules closer than this are one (no text fits between)

/**
 * The page's horizontal and vertical lines, snapped and joined: its drawn lines and the lines read from its pictures
 * (pg.rsegs, rasterlines.js: a schedule pasted in as a picture under live text). region: [x0, y0, x1, y1] to keep
 * (optional).
 */
export function edgesOf(pg, region = null) {
  const H = [], V = [];
  const inR = (x, y) => !region || (x >= region[0] - 1 && x <= region[2] + 1 && y >= region[1] - 1 && y <= region[3] + 1);
  for (const s of pg.rsegs?.length ? [...pg.segs, ...pg.rsegs] : pg.segs) {
    const dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
    if (!inR(s.x1, s.y1) && !inR(s.x2, s.y2)) continue;
    if (dy <= 0.5 && dx >= 1) H.push({ y: (s.y1 + s.y2) / 2, a0: Math.min(s.x1, s.x2), a1: Math.max(s.x1, s.x2) });
    else if (dx <= 0.5 && dy >= 1) V.push({ x: (s.x1 + s.x2) / 2, a0: Math.min(s.y1, s.y2), a1: Math.max(s.y1, s.y2) });
  }
  return { H: joinEdges(snapEdges(H, 'y')), V: joinEdges(snapEdges(V, 'x')) };
}

// Edges close across are one line when they run along each other (their spans overlap or meet): a rule drawn in
// pieces, or read from a picture a pixel off - each edge joins the line whose mean lies within SNAP_LINE of it. Edges
// of other tables that only happen to lie as close across are left where they are (snapping every edge within 3 pt of
// a first one to one mean pulled a table's rule off its line); rules still a little apart are one in the cells (SLIVER).
function snapEdges(list, k) {
  list.sort((a, b) => a[k] - b[k]);
  const clusters = [];
  let active = [];
  for (const e of list) {
    // (members come in order, so a line's mean only grows: one left behind stays behind)
    active = active.filter((c) => c.sum / c.members.length >= e[k] - SNAP_LINE);
    let hit = null, best = Infinity;
    for (const c of active) {
      if (e.a0 > c.a1 + JOIN || e.a1 < c.a0 - JOIN) continue;
      const d = Math.abs(e[k] - c.sum / c.members.length);
      if (d <= SNAP_LINE && d < best) { best = d; hit = c; }
    }
    if (hit) { hit.members.push(e); hit.sum += e[k]; if (e.a0 < hit.a0) hit.a0 = e.a0; if (e.a1 > hit.a1) hit.a1 = e.a1; }
    else { const c = { sum: e[k], a0: e.a0, a1: e.a1, members: [e] }; clusters.push(c); active.push(c); }
  }
  for (const c of clusters) {
    const m = c.sum / c.members.length;
    for (const e of c.members) e[k] = m;
  }
  return list;
}

function joinEdges(list) {
  const k = list.length && 'y' in list[0] ? 'y' : 'x';
  const by = new Map();
  for (const e of list) {
    let l = by.get(e[k]);
    if (!l) by.set(e[k], (l = []));
    l.push(e);
  }
  const out = [];
  for (const [v, l] of by) {
    l.sort((a, b) => a.a0 - b.a0);
    let cur = null;
    for (const e of l) {
      if (cur && e.a0 <= cur.a1 + JOIN) cur.a1 = Math.max(cur.a1, e.a1);
      else { if (cur) out.push(cur); cur = { [k]: v, a0: e.a0, a1: e.a1 }; }
    }
    if (cur) out.push(cur);
  }
  return out.filter((e) => e.a1 - e.a0 >= MIN_EDGE);
}

/**
 * The ruled tables a set of edges makes. opts: { maxArea: tables bigger than this share of `page` are the sheet's
 * frame and are dropped (0.45), page: [x0, y0, x1, y1] }. -> [table] (cells without their text: see fillText)
 */
export function findTables({ H, V }, { page = null, maxArea = 0.45 } = {}) {
  H.forEach((e, i) => { e.id = i; });
  V.forEach((e, i) => { e.id = i; });
  // crossings: work top-down (t = -y) the way pdfplumber does
  const pts = new Map();
  const keyOf = (x, t) => `${x}|${t}`;
  const Vs = V.slice().sort((a, b) => a.x - b.x);
  const xs = Vs.map((v) => v.x);
  const lower = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (const h of H) {
    for (let i = lower(xs, h.a0 - ISECT); i < Vs.length && Vs[i].x <= h.a1 + ISECT; i++) {
      const v = Vs[i];
      if (h.y < v.a0 - ISECT || h.y > v.a1 + ISECT) continue;
      const t = -h.y;
      const k = keyOf(v.x, t);
      let p = pts.get(k);
      if (!p) pts.set(k, (p = { x: v.x, t, h: new Set(), v: new Set() }));
      p.h.add(h.id);
      p.v.add(v.id);
    }
  }
  const byX = new Map(), byT = new Map();
  for (const p of pts.values()) {
    (byX.get(p.x) || byX.set(p.x, []).get(p.x)).push(p);
    (byT.get(p.t) || byT.set(p.t, []).get(p.t)).push(p);
  }
  for (const l of byX.values()) l.sort((a, b) => a.t - b.t);
  for (const l of byT.values()) l.sort((a, b) => a.x - b.x);
  const share = (a, b) => { for (const e of a) if (b.has(e)) return true; return false; };
  // the smallest closed box from each crossing (its top left corner)
  const cells = [];
  for (const p of pts.values()) {
    const below = byX.get(p.x).filter((q) => q.t > p.t);
    const right = byT.get(p.t).filter((q) => q.x > p.x);
    let found = null;
    for (const b of below) {
      if (!share(p.v, b.v)) continue;
      for (const r of right) {
        if (!share(p.h, r.h)) continue;
        const br = pts.get(keyOf(r.x, b.t));
        if (br && share(br.v, r.v) && share(br.h, b.h)) { found = { x0: p.x, t0: p.t, x1: r.x, t1: b.t }; break; }
      }
      if (found) break;
    }
    if (found) cells.push(found);
  }
  // tables: cells that share corners
  const parent = cells.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const corner = new Map();
  cells.forEach((c, i) => {
    for (const k of [keyOf(c.x0, c.t0), keyOf(c.x1, c.t0), keyOf(c.x0, c.t1), keyOf(c.x1, c.t1)]) {
      if (corner.has(k)) parent[find(i)] = find(corner.get(k)); else corner.set(k, i);
    }
  });
  const groups = new Map();
  cells.forEach((c, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(c); });
  const pageArea = page ? (page[2] - page[0]) * (page[3] - page[1]) : Infinity;
  const tables = [];
  for (const cellsOf of groups.values()) {
    const x0 = Math.min(...cellsOf.map((c) => c.x0)), x1 = Math.max(...cellsOf.map((c) => c.x1));
    const t0 = Math.min(...cellsOf.map((c) => c.t0)), t1 = Math.max(...cellsOf.map((c) => c.t1));
    if ((x1 - x0) * (t1 - t0) > maxArea * pageArea) continue; // the sheet's frame
    // rules closer than SLIVER are one rule (a heavy rule drawn or read as two, a picture's line a pixel off): the
    // cells between them are no cells, and the cells beside them meet at the first
    const squash = (vals) => { const keep = []; for (const v of vals) if (!keep.length || v - keep[keep.length - 1] >= SLIVER) keep.push(v); return keep; };
    const colX = squash([...new Set(cellsOf.flatMap((c) => [c.x0, c.x1]))].sort((a, b) => a - b));
    const rowT = squash([...new Set(cellsOf.flatMap((c) => [c.t0, c.t1]))].sort((a, b) => a - b));
    const canon = (keep, v) => { let k = keep[0]; for (const q of keep) { if (q <= v + 1e-9) k = q; else break; } return k; };
    const list = [];
    const seen = new Set();
    for (const c of cellsOf) {
      const d = { x0: canon(colX, c.x0), x1: canon(colX, c.x1), t0: canon(rowT, c.t0), t1: canon(rowT, c.t1) };
      const k = `${d.x0}|${d.x1}|${d.t0}|${d.t1}`;
      if (d.x1 > d.x0 && d.t1 > d.t0 && !seen.has(k)) { seen.add(k); list.push(d); }
    }
    if (colX.length < 2 || rowT.length < 2 || !list.length) continue;
    const nCols = colX.length - 1, nRows = rowT.length - 1;
    const grid = Array.from({ length: nRows }, () => new Array(nCols).fill(-1));
    const out = [];
    for (const c of list.sort((a, b) => a.t0 - b.t0 || a.x0 - b.x0)) {
      const cell = {
        r0: rowT.indexOf(c.t0), r1: rowT.indexOf(c.t1), c0: colX.indexOf(c.x0), c1: colX.indexOf(c.x1),
        x0: c.x0, x1: c.x1, y0: -c.t1, y1: -c.t0, lines: [], text: '',
      };
      const idx = out.length;
      out.push(cell);
      for (let r = cell.r0; r < cell.r1; r++) for (let k = cell.c0; k < cell.c1; k++) if (grid[r][k] < 0) grid[r][k] = idx;
    }
    tables.push({ x0: colX[0], x1: colX[nCols], y0: -rowT[nRows], y1: -rowT[0], nRows, nCols, colX, rowY: rowT.map((t) => -t), cells: out, grid });
  }
  return tables.sort((a, b) => b.y1 - a.y1 || a.x0 - b.x0);
}

/** Puts the page's text into the tables' cells: each glyph in the cell its middle falls in, read as lines. */
export function fillText(tables, glyphs) {
  for (const tb of tables) {
    const per = tb.cells.map(() => []);
    const rowOf = new Map(); // glyph -> the grid row its middle falls in
    for (const g of glyphs) {
      const mx = g.x + (g.dx * g.adv) / 2 - g.dy * 0.3 * g.size, my = g.y + (g.dy * g.adv) / 2 + g.dx * 0.3 * g.size;
      if (mx < tb.x0 || mx > tb.x1 || my < tb.y0 || my > tb.y1) continue;
      let c = 0;
      while (c < tb.nCols - 1 && mx > tb.colX[c + 1]) c++;
      let r = 0;
      while (r < tb.nRows - 1 && my < tb.rowY[r + 1]) r++;
      const i = tb.grid[r]?.[c];
      if (i >= 0) { per[i].push(g); rowOf.set(g, r); }
    }
    per.forEach((gs, i) => {
      const cell = tb.cells[i];
      if (!gs.length) return;
      const { lines } = buildWords(gs);
      cell.lines = lines.map((l) => l.t.trim()).filter(Boolean);
      cell.text = cell.lines.join(' ').replace(/\s+/g, ' ').trim();
      cell.size = Math.max(...lines.map((l) => l.size));
      // (round 8) a cell over several rows: its text row by row too - a schedule's head drawn on down into its first
      // row in a column with no rule between ("ITEM NO." over "AHU-4" in one cell) splits there (schedules.js)
      if (cell.r1 - cell.r0 > 1) {
        cell.byRow = {};
        for (let r = cell.r0; r < cell.r1; r++) {
          const rg = gs.filter((g) => rowOf.get(g) === r);
          if (rg.length) cell.byRow[r] = buildWords(rg).lines.map((l) => l.t.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        }
      }
    });
  }
  return tables;
}

/** The ruled tables of a page with their text. */
export function pageTables(pg, { region = null } = {}) {
  return fillText(findTables(edgesOf(pg, region), { page: pg.view }), pg.glyphs);
}
