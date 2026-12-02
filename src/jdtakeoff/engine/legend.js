// The legend sheet's symbols read as templates, and every place one is drawn on a plan found by its lines (0.33.0;
// the deep-dive's decision 14: "hash normalised path fingerprints for vector sheets first - exact and free"; the
// Fraunhofer legend-informed recogniser's idea, written anew for vector sheets). A legend's symbol is a small drawing
// in paper size (a damper, a sensor, a switch, a valve: annotation, not to scale), beside its description in a ruled
// table (SYMBOL | DESCRIPTION, several pairs of columns across). On the plans the same family draws the same lines
// at the same paper size, turned to its duct or pipe and sometimes mirrored, with other lines through and round it
// (the duct it sits on, a leader): so a symbol is found by one of its lines - its longest, the ANCHOR - and proved by
// the rest: every line of the template, moved as the anchor says, must be drawn there too (and its letters: FD, SD
// and FS are one drawing with different letters in it).
//
//   readLegend(page, { tables })           -> [{ name, box, items, words, n }]   (the templates)
//   findSymbols(page, legend, { region })  -> [{ name, at: [x, y], box, rot (degrees), mirror, score, words, li }]
import { SegIndex, len } from './geom.js';

const DEG = 180 / Math.PI;
const inBox = (x, y, b, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;

/**
 * The legend's entries from a legend sheet's page ({ pg, words, lines }): the ruled table headed SYMBOL / DESCRIPTION
 * (pairs of columns), each description's lines grouped by their gaps into one entry, the symbol's lines, curves and
 * words taken from the symbol column beside it.
 */
export function readLegend(page, { tables = null } = {}) {
  const { pg, words, lines } = page;
  const T = tables || [];
  const out = [];
  for (const t of T) {
    const heads = t.cells.filter((c) => /^(SYMBOL|DESCRIPTION)$/.test((c.text || '').trim()));
    if (!heads.length) continue;
    // the body: the table's last row, one tall cell per column (the entries are not ruled apart); a column is a
    // SYMBOL or DESCRIPTION column by the head word over it (the heads' own cells are cut up by the words' masks)
    const last = Math.max(...t.cells.map((c) => c.r1));
    const body = t.cells.filter((c) => c.r1 === last && c.r0 < last && c.y1 - c.y0 > 40).sort((a, b) => a.x0 - b.x0);
    const kindOf = (c) => heads.find((h) => h.x0 >= c.x0 - 1 && h.x1 <= c.x1 + 1)?.text.trim() || '';
    const cols = body.map((c) => ({ c, kind: kindOf(c) }));
    for (let i = 0; i < cols.length; i++) {
      if (cols[i].kind !== 'SYMBOL' || cols[i + 1]?.kind !== 'DESCRIPTION') continue;
      const sc = cols[i].c, dc = cols[i + 1].c;
      const bodyY0 = sc.y0, bodyY1 = sc.y1;
      const dX = [dc.x0 - 1, dc.x1 + 1], sX = [sc.x0 - 1, sc.x1 + 1];
      // the description lines in the column, top down
      // (a line may run on from the symbol column - "ATFP -OR- ATFP" then the description: only its words in the
      // description column are the description)
      const L = lines.filter((l) => l.x1 > dX[0] && l.x0 < dX[1] && l.cy > bodyY0 && l.cy < bodyY1 && Math.abs(l.ang || 0) < 5)
        .map((l) => ({ ...l, t: (l.words || []).filter((w) => w.cx > dX[0] && w.cx < dX[1]).map((w) => w.t).join(' ') })).filter((l) => l.t).sort((a, b) => b.cy - a.cy);
      const groups = [];
      for (const l of L) {
        const g = groups[groups.length - 1];
        if (g && g.y0 - l.y1 < 0.9 * l.size) { g.lines.push(l); g.y0 = Math.min(g.y0, l.y0); } else groups.push({ lines: [l], y0: l.y0, y1: l.y1 });
      }
      groups.forEach((g, gi) => {
        // the entry's band: halfway to its neighbours
        const above = gi ? groups[gi - 1].y0 : bodyY1, below = gi + 1 < groups.length ? groups[gi + 1].y1 : bodyY0;
        const band = [(g.y0 + below) / 2, (g.y1 + above) / 2];
        const name = g.lines.map((l) => l.t).join(' ').replace(/\s+/g, ' ').trim();
        // "A -OR- B": two drawings of one thing, split at the OR
        const or = words.find((w) => /^-?OR-?$/.test(w.t) && w.cx > sX[0] && w.cx < sX[1] && w.cy > band[0] && w.cy < band[1]);
        const boxes = or ? [[sX[0], band[0], or.x0 - 1, band[1]], [or.x1 + 1, band[0], sX[1], band[1]]] : [[sX[0], band[0], sX[1], band[1]]];
        for (const b of boxes) {
          const e = symbolIn(pg, words, b, { rulesX: [sc.x0, sc.x1], rulesY: t.rowY || [] });
          if (e && e.n >= 2) out.push({ name, ...e, li: out.length });
        }
      });
    }
  }
  return out;
}

/**
 * The symbol drawn in box `b`: its stroked lines and curves (not the table's rules, not a white mask behind a word),
 * its words; a template. items = the lines and curves as one list [{ k: 's' | 'c', p: [x1, y1, x2, y2] | q[8], l }].
 */
function symbolIn(pg, words, b, { rulesX = [], rulesY = [] } = {}) {
  const P = pg.paths, S = pg.segs, Cv = pg.curves;
  const items = [];
  // the table's own rules (its column and row lines) are not the symbol's
  const onRule = (s) => rulesX.some((x) => Math.abs(s.x1 - x) < 1.5 && Math.abs(s.x2 - x) < 1.5) || rulesY.some((y) => Math.abs(s.y1 - y) < 1.5 && Math.abs(s.y2 - y) < 1.5);
  const white = (p) => /^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/i.test(p.fill || '');
  for (const p of P) {
    if (p.paint === 'f') {
      if (white(p) || p.nc) continue;
      // a filled shape (an arrow head, a dot): kept as its outline
      let inside = p.n > 0;
      for (let k = p.s; k < p.s + p.n && inside; k++) { const s = S[k]; if (!inBox(s.x1, s.y1, b) || !inBox(s.x2, s.y2, b)) inside = false; }
      if (inside && p.n <= 8) for (let k = p.s; k < p.s + p.n; k++) { const s = S[k]; if (len(s) >= 0.3) items.push({ k: 's', p: [s.x1, s.y1, s.x2, s.y2], l: len(s), w: 0, fill: true }); }
      continue;
    }
    for (let k = p.s; k < p.s + p.n; k++) {
      const s = S[k];
      if (!inBox(s.x1, s.y1, b) || !inBox(s.x2, s.y2, b) || onRule(s) || len(s) < 0.3) continue;
      items.push({ k: 's', p: [s.x1, s.y1, s.x2, s.y2], l: len(s), w: p.w });
    }
    for (let k = p.c0; k < p.c0 + p.nc; k++) {
      const q = Cv[k].q;
      if (!inBox(q[0], q[1], b) || !inBox(q[6], q[7], b)) continue;
      items.push({ k: 'c', p: q.slice(), l: Math.hypot(q[6] - q[0], q[7] - q[1]), w: p.w });
    }
  }
  if (!items.length) return null;
  // a line drawn twice in the legend (a damper's blade) is one line
  const seen = new Set();
  const uniq = items.filter((it) => { const k = `${it.k}${it.w.toFixed(2)}:${it.p.map((v) => v.toFixed(1)).join(',')}`; const k2 = it.k === 's' ? `${it.k}${it.w.toFixed(2)}:${[it.p[2], it.p[3], it.p[0], it.p[1]].map((v) => v.toFixed(1)).join(',')}` : k; if (seen.has(k) || seen.has(k2)) return false; seen.add(k); return true; });
  items.length = 0; items.push(...chains(uniq));
  const box = boxOf(items);
  const ws = words.filter((w) => inBox(w.cx, w.cy, box, 1) && !/^-?OR-?$/.test(w.t)).map((w) => w.t);
  return { box, items, words: ws, n: items.length };
}

/**
 * Short lines of one pen drawn end to end (a circle or an oval as a polyline of tiny pieces) folded into one item
 * { k: 'p', p: [x, y, x, y, ...], l: the length along it }: proved by sampling along it, never an anchor. A chain
 * of fewer than four pieces stays as its pieces.
 */
function chains(items) {
  const short = (it) => it.k === 's' && it.l < 4;
  const key = (it, end) => `${it.w}|${it.p[end ? 2 : 0].toFixed(1)},${it.p[end ? 3 : 1].toFixed(1)}`;
  const byStart = new Map();
  items.forEach((it, i) => { if (short(it)) { const k = key(it, false); (byStart.get(k) || byStart.set(k, []).get(k)).push(i); } });
  const used = new Set();
  const out = [];
  items.forEach((it, i) => {
    if (!short(it) || used.has(i)) return;
    const members = [i];
    let cur = it;
    for (let guard = 0; guard < 400; guard++) {
      const j = (byStart.get(key(cur, true)) || []).find((q) => !used.has(q) && !members.includes(q));
      if (j == null) break;
      members.push(j);
      cur = items[j];
    }
    if (members.length < 4) return; // (its pieces stay as they are, below)
    for (const j of members) used.add(j);
    const pts = [it.p[0], it.p[1]];
    let l = 0;
    for (const j of members) { pts.push(items[j].p[2], items[j].p[3]); l += items[j].l; }
    out.push({ k: 'p', p: pts, l, w: it.w, fill: it.fill });
  });
  items.forEach((it, i) => { if (!used.has(i)) out.push(it); });
  return out;
}

const boxOf = (items) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) for (let j = 0; j < it.p.length; j += 2) { x0 = Math.min(x0, it.p[j]); x1 = Math.max(x1, it.p[j]); y0 = Math.min(y0, it.p[j + 1]); y1 = Math.max(y1, it.p[j + 1]); }
  return [x0, y0, x1, y1];
};
/** An item's two ends as an anchor line (a curve by its chord). */
const anchorOf = (it) => (it.k === 's' ? { x1: it.p[0], y1: it.p[1], x2: it.p[2], y2: it.p[3], kind: 's' } : { x1: it.p[0], y1: it.p[1], x2: it.p[6], y2: it.p[7], kind: 'c' });

/** The transform that takes template anchor (a) onto candidate (c): into the anchor's frame (mirrored or not), out along the candidate. */
function placement(a, c, mirror) {
  const ta = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), tc = Math.atan2(c.y2 - c.y1, c.x2 - c.x1);
  const m = mirror ? -1 : 1;
  const scale = Math.hypot(c.x2 - c.x1, c.y2 - c.y1) / (Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1);
  const ca = Math.cos(-ta), sa = Math.sin(-ta), cc = Math.cos(tc), sc = Math.sin(tc);
  const map = (x, y) => {
    const dx = x - a.x1, dy = y - a.y1;
    const ax = (dx * ca - dy * sa) * scale, ay = (dx * sa + dy * ca) * m * scale;
    return [c.x1 + ax * cc - ay * sc, c.y1 + ax * sc + ay * cc];
  };
  return { map, rot: ((tc - ta) * DEG + 360) % 360, scale };
}

/**
 * Every place a legend symbol is drawn on the page within `region`: by an anchor line (a drawn line of the same
 * length as one of the template's longest, either way round, mirrored or not), proved by the rest of its lines
 * (each within `tol` points of a drawn line) and its letters. Two passes: the legend draws a symbol with context (the
 * duct it sits in), so the first pass, loose, finds where the symbol recurs and which of the template's lines are
 * drawn at every one of them - the CORE; the second pass, strict, finds every instance of the core.
 * -> matches, best first, one per place: [{ name, li, at, box, rot, mirror, score, words, n, hit }]
 */
export function findSymbols(page, legend, { region = null, tol = 0.7, minScore = 0.85, ductWidth = null, anchors = 4, scales = [0.5, 2] } = {}) {
  const { pg, words } = page;
  const S = pg.segs, P = pg.paths, Cv = pg.curves;
  const inR = (x, y) => !region || inBox(x, y, region);
  // the lines a symbol may be drawn with: stroked, black, not the duct pen (its lines are ducts), in the region
  const grey = (p) => { const m = /^#([0-9a-f]{2})/i.exec(p.color || ''); return m ? parseInt(m[1], 16) >= 100 : false; };
  const okPath = (p) => p && p.paint !== 'f' && !grey(p) && (ductWidth == null || Math.abs(p.w - ductWidth) > 0.05);
  const index = new SegIndex(S);
  const chords = Cv.map((c) => ({ x1: c.q[0], y1: c.q[1], x2: c.q[6], y2: c.q[7] }));
  const curveIndex = new SegIndex(chords);
  const byLen = [];
  for (let si = 0; si < S.length; si++) { const s = S[si]; if (okPath(P[s.p]) && inR(s.x1, s.y1)) byLen.push({ k: 's', i: si, l: len(s), w: P[s.p].w }); }
  byLen.sort((a, b) => a.l - b.l);
  const curvesByLen = [];
  Cv.forEach((c, ci) => { if (okPath(P[c.p]) && inR(c.q[0], c.q[1])) curvesByLen.push({ k: 'c', i: ci, l: Math.hypot(c.q[6] - c.q[0], c.q[7] - c.q[1]), w: P[c.p].w }); });
  curvesByLen.sort((a, b) => a.l - b.l);
  // the lines of a length between lo and hi, in pen `w` (the family draws its lines in the legend's pens)
  const near = (list, lo, hi, w) => { const out = []; let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (list[m].l < lo) a = m + 1; else b = m; } for (let i = a; i < list.length && list[i].l <= hi; i++) if (w == null || Math.abs(list[i].w - w) < 0.08) out.push(list[i]); return out; };
  /** Whether a line from (x1,y1) to (x2,y2) is drawn (a seg with both ends within tol, either way round, or a longer line carrying it). */
  const penOk = (p, w) => w == null || w === 0 || Math.abs(p.w - w) < 0.08;
  /**
   * Whether a line from (x1,y1) to (x2,y2) is drawn: sampled along, each sample within tol of a drawn line of the
   * pen running the same way (so a line drawn in pieces, or as part of a longer line, counts); 9 of 10 samples.
   */
  // the drawn line of pen `w` running the way (ux, uy) under the point (px, py), within tol: its index or -1
  // (the index's cells read straight, no set built: this runs millions of times)
  const cell = index.cell;
  const under = (px, py, ux, uy, w) => {
    const gx0 = Math.floor((px - tol) / cell), gx1 = Math.floor((px + tol) / cell), gy0 = Math.floor((py - tol) / cell), gy1 = Math.floor((py + tol) / cell);
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const list = index.map.get(gx * 100003 + gy);
      if (!list) continue;
      for (const si of list) {
        const s = S[si];
        const p = P[s.p];
        if (!okPath(p) || !penOk(p, w)) continue;
        const sl = len(s);
        if (sl < 0.2) continue;
        const vx = (s.x2 - s.x1) / sl, vy = (s.y2 - s.y1) / sl;
        if (Math.abs(ux * vx + uy * vy) < 0.985) continue; // not the same way (10 degrees)
        const t = ((px - s.x1) * vx + (py - s.y1) * vy);
        if (t < -tol || t > sl + tol) continue;
        if (Math.hypot(px - s.x1 - vx * t, py - s.y1 - vy * t) <= tol) return si;
      }
    }
    return -1;
  };
  const drawnSeg = (x1, y1, x2, y2, w = null, used = null) => {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (L < 0.2) return true;
    const ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    // the middle first: nothing there, nothing to sample
    const mid = under((x1 + x2) / 2, (y1 + y2) / 2, ux, uy, w);
    if (mid < 0) return false;
    const n = Math.max(2, Math.ceil(L / 3));
    let on = 0;
    const ids = [mid];
    for (let i = 0; i <= n; i++) {
      const px = x1 + ux * (L * i) / n, py = y1 + uy * (L * i) / n;
      const hit = under(px, py, ux, uy, w);
      if (hit >= 0) { on++; ids.push(hit); }
    }
    const ok = on >= 0.9 * (n + 1);
    if (ok && used) for (const id of ids) used.add(id);
    return ok;
  };
  const drawnCurve = (q, w = null, used = null) => {
    const mid = [0.125 * q[0] + 0.375 * q[2] + 0.375 * q[4] + 0.125 * q[6], 0.125 * q[1] + 0.375 * q[3] + 0.375 * q[5] + 0.125 * q[7]];
    for (const ci of curveIndex.query(Math.min(q[0], q[6]) - tol, Math.min(q[1], q[7]) - tol, Math.max(q[0], q[6]) + tol, Math.max(q[1], q[7]) + tol)) {
      const c = Cv[ci].q;
      if (!okPath(P[Cv[ci].p]) || !penOk(P[Cv[ci].p], w)) continue;
      const ends = (Math.hypot(c[0] - q[0], c[1] - q[1]) <= tol && Math.hypot(c[6] - q[6], c[7] - q[7]) <= tol) || (Math.hypot(c[0] - q[6], c[1] - q[7]) <= tol && Math.hypot(c[6] - q[0], c[7] - q[1]) <= tol);
      if (!ends) continue;
      const cm = [0.125 * c[0] + 0.375 * c[2] + 0.375 * c[4] + 0.125 * c[6], 0.125 * c[1] + 0.375 * c[3] + 0.375 * c[5] + 0.125 * c[7]];
      if (Math.hypot(cm[0] - mid[0], cm[1] - mid[1]) <= 2 * tol) { if (used) used.add(-1 - ci); return true; }
    }
    return false;
  };
  const drawnItem = (it, map, used = null) => {
    if (it.k === 's') { const [ax, ay] = map(it.p[0], it.p[1]), [bx, by] = map(it.p[2], it.p[3]); return drawnSeg(ax, ay, bx, by, it.fill ? null : it.w, used); }
    if (it.k === 'p') {
      // a polyline: its pieces sampled in turn, nine of ten of them drawn
      let on = 0, n = 0;
      for (let j = 0; j + 3 < it.p.length; j += 2) {
        const [ax, ay] = map(it.p[j], it.p[j + 1]), [bx, by] = map(it.p[j + 2], it.p[j + 3]);
        n++;
        if (drawnSeg(ax, ay, bx, by, it.fill ? null : it.w, used)) on++;
      }
      return n > 0 && on >= 0.9 * n;
    }
    const q = [];
    for (let j = 0; j < 8; j += 2) { const [px, py] = map(it.p[j], it.p[j + 1]); q.push(px, py); }
    return drawnCurve(q, it.w, used);
  };
  /** One pass over the templates: the matches of each (with which items were drawn), by the given anchors. */
  const pass = (templates, min, nAnchors, { needWords = false, minHits = 0 } = {}) => {
    const out = [];
    templates.forEach((e, li) => {
      if (!e || e.items.length < 2) return;
      const order = e.items.map((it, i) => i).sort((a, b) => e.items[b].l - e.items[a].l);
      const seen = new Set();
      // the anchors: the longest lines, and the longest of each pen (the legend draws a damper in a duct: the duct's
      // lines are the longest, the damper's own are in another pen) and the longest curve
      // (a symbol whose scale on this sheet is known: only that scale, give or take a tenth)
      const sc = e.scale ? [e.scale / 1.1, e.scale * 1.1] : scales;
      const candsOf = (i) => { const it = e.items[i]; const pen = it.fill ? null : it.w; return it.k === 's' ? near(byLen, it.l * sc[0], it.l * sc[1], pen) : near(curvesByLen, it.l * sc[0], it.l * sc[1], pen); };
      // the anchors: the lines worth anchoring on (4 pt or longer), the rarest on the page first, a few of them
      // (two of each pen: a symbol's own pen may draw its longest line in pieces on the plan - a damper's stem across
      // its duct - while a shorter one stays whole)
      const rare = order.filter((i) => e.items[i].l >= 4 && e.items[i].k !== 'p' && !e.items[i].fill).map((i) => ({ i, c: candsOf(i), pen: e.items[i].fill ? 'f' : e.items[i].w.toFixed(2) })).filter((a) => a.c.length && a.c.length <= 3000).sort((a, b) => a.c.length - b.c.length);
      const perPen = new Map();
      const anchorsOf = rare.filter((a) => { const n = perPen.get(a.pen) || 0; perPen.set(a.pen, n + 1); return n < 2; }).slice(0, nAnchors + 2);
      for (const { i: ai, c: candList } of anchorsOf) {
        const a = anchorOf(e.items[ai]);
        const aLen = e.items[ai].l;
        if (aLen < 2) continue;
        const cands = e.items[ai].k === 's' ? candList.map((c) => S[c.i]) : candList.map((c) => chords[c.i]);
        // the lines of the anchor's own pen first (a symbol's own lines), longest first, then the rest
        const penOf = (i) => (e.items[i].fill ? 'f' : e.items[i].w.toFixed(2));
        const aPen = penOf(ai);
        const order = e.items.map((it, i) => i).sort((a, b) => (penOf(a) === aPen ? 0 : 1) - (penOf(b) === aPen ? 0 : 1) || e.items[b].l - e.items[a].l);
        const penCount = new Map();
        for (const i of order) penCount.set(penOf(i), (penCount.get(penOf(i)) || 0) + 1);
        for (const c0 of cands) {
          for (const flip of [false, true]) {
            const c = flip ? { x1: c0.x2, y1: c0.y2, x2: c0.x1, y2: c0.y1 } : c0;
            for (const mirror of [false, true]) {
              const { map, rot, scale } = placement(a, c, mirror);
              const hits = new Uint8Array(e.items.length);
              const used = new Set(); // the drawn lines this placement stands on (two finds on the same lines are one)
              let hit = 0, miss = 0;
              const need = Math.max(minHits, Math.ceil(e.items.length * min) - (e.full && e.items.length <= 5 ? 1 : 0));
              const allowed = e.items.length - need;
              // the gate: the anchor's own pen must recur - two of its three longest drawn here (the anchor is one) -
              // else this is nothing; a pen with the anchor alone hands the gate to the next pen
              let ok = true, gate = false, gateTries = 0, gateHits = 0, gatePen = aPen;
              if ((penCount.get(aPen) || 0) < 2) gatePen = order.map(penOf).find((pn) => pn !== aPen) || aPen;
              for (const i of order) { // pen by pen, the longest first: a miss early ends it (the anchor itself is the candidate)
                const drawn = i === ai || drawnItem(e.items[i], map, used);
                if (drawn) { hits[i] = 1; hit++; } else if (++miss > allowed) { ok = false; break; }
                if (!gate && penOf(i) === gatePen) {
                  gateTries++;
                  if (drawn) gateHits++;
                  if (gateHits >= 2) gate = true;
                  else if (gateTries >= 3 || gateTries >= penCount.get(gatePen)) { ok = false; break; }
                }
              }
              if (!gate) ok = false;
              if (!ok || hit < need) continue;
              const score = hit / e.items.length;
              const boxOfPlaced = (list) => { const pts = []; for (const it of list) for (let j = 0; j < it.p.length; j += 2) pts.push(map(it.p[j], it.p[j + 1])); return [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))]; };
              const box = boxOfPlaced(e.items);
              // its letters sit somewhere in the legend's whole drawing (a damper's letters beside it, over the duct
              // it is drawn in) - and the family may put them on the other side: within the drawing's reach of its centre
              const fullBox = e.full ? boxOfPlaced(e.full) : box;
              const reach = 0.6 * Math.hypot(fullBox[2] - fullBox[0], fullBox[3] - fullBox[1]) + 2;
              const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
              const wordBox = [cx - reach, cy - reach, cx + reach, cy + reach];
              // its letters, when it has any: they must be here (FD, SD and FS are one drawing with other letters)
              if (needWords && e.words.length) {
                const here = words.filter((w) => inBox(w.cx, w.cy, wordBox)).map((w) => w.t);
                if (!e.words.every((t) => here.includes(t))) continue;
              }
              const key = `${Math.round(box[0])},${Math.round(box[1])},${mirror ? 'm' : ''}${Math.round(rot / 15)}`;
              if (seen.has(key)) continue;
              seen.add(key);
              out.push({ name: e.name, li, used, at: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box, wordBox, rot: Math.round(rot * 10) / 10, mirror, scale: Math.round(scale * 100) / 100, score: Math.round(score * 100) / 100, n: e.items.length, hit, hits, words: [] });
            }
          }
        }
      }
    });
    return out;
  };
  // pass 1, loose: where each symbol recurs, and which of its lines are drawn there
  const loose = pass(legend, 0, anchors, { needWords: true, minHits: 4 });
  // the core of each symbol, from the loose finds AT ONE SCALE: a family draws its instances one size on a sheet,
  // so the finds cluster at that scale and the stray ones (other things at other sizes) fall outside it
  const cores = legend.map((e, li) => {
    const all = loose.filter((f) => f.li === li);
    if (all.length < 2) return null;
    const bins = new Map();
    for (const f of all) { const k = Math.round(Math.log(f.scale) / Math.log(1.08)); bins.set(k, (bins.get(k) || 0) + 1); }
    const [kBest, nBest] = [...bins.entries()].sort((a, b) => b[1] - a[1])[0];
    if (nBest < 2) return null;
    const sc = Math.pow(1.08, kBest);
    const m = all.filter((f) => f.scale > sc / 1.12 && f.scale < sc * 1.12).sort((a, b) => b.hit - a.hit).slice(0, 30);
    const count = new Float64Array(e.items.length);
    for (const f of m) for (let i = 0; i < e.items.length; i++) count[i] += f.hits[i];
    // a pen is kept or dropped whole: the legend draws the symbol's own lines in one pen and its context (the duct a
    // damper sits in) in others; a symbol's own lines all recur, so a pen with more than one line missing is context
    const pens = new Map();
    e.items.forEach((it, i) => { const k = it.fill ? 'f' : it.w.toFixed(2); (pens.get(k) || pens.set(k, []).get(k)).push(i); });
    const keepPen = new Set();
    for (const [k, idx] of pens) {
      const low = idx.filter((i) => count[i] < 0.5 * m.length).length;
      const mean = idx.reduce((a, i) => a + count[i], 0) / (idx.length * m.length);
      if (low <= 1 && mean >= 0.6) keepPen.add(k);
    }
    const keep = e.items.filter((it) => keepPen.has(it.fill ? 'f' : it.w.toFixed(2)));
    // a core worth having: three lines or more, a fair share of the symbol's ink
    const ink = (list) => list.reduce((s, it) => s + it.l, 0);
    if (keep.filter((it) => !it.fill).length < 3 || ink(keep) < 0.12 * ink(e.items) || ink(keep) * sc < 10) return null;
    return { ...e, items: keep, n: keep.length, full: e.items, scale: sc };
  });
  // pass 2, strict, with the cores (a symbol with no recurring core: its whole drawing, strict)
  // (a core is the lines drawn at every instance; one of them may still stretch with its duct - the damper's stem
  // runs the duct's width - so three of four proved is a find, given its letters)
  const strict = pass(cores, minScore, 3, { minHits: 3 }).filter((f) => f.hit >= 3);
  // its letters: every word of the template inside the box here
  const found = [];
  for (const f of strict) {
    const e = legend[f.li];
    const here = words.filter((w) => inBox(w.cx, w.cy, f.wordBox)).map((w) => w.t);
    if (e.words.length && !e.words.every((t) => here.includes(t))) continue;
    found.push({ ...f, words: here, core: true });
  }
  // one match per place: the best (most lines proved, then the score); a lesser one on the same spot, inside it or
  // mostly over it (a three-sided symbol found turned about its own triangle) goes
  found.sort((p, q) => q.hit - p.hit || q.score - p.score);
  const kept = [];
  const overlap = (a, b) => {
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    if (w <= 0 || h <= 0) return 0;
    const area = (r) => Math.max(1, (r[2] - r[0]) * (r[3] - r[1]));
    return (w * h) / Math.min(area(a), area(b));
  };
  for (const f of found) {
    const shared = (k) => { let n = 0; for (const id of f.used) if (k.used.has(id)) n++; return n; };
    const dup = kept.some((k) => Math.hypot(k.at[0] - f.at[0], k.at[1] - f.at[1]) < 2 || (k.li === f.li && (shared(k) >= 2 || overlap(k.box, f.box) > (f.hit < k.hit ? 0.1 : 0.5))) || (inBox(f.box[0], f.box[1], k.box, 0.5) && inBox(f.box[2], f.box[3], k.box, 0.5) && f.hit <= k.hit));
    if (!dup) kept.push(f);
  }
  return kept.map(({ hits, wordBox, used, ...f }) => f);
}
