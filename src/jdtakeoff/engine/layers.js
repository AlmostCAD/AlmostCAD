// Every line, arc, fill and word on a sheet given a CLASS - duct (by system), air device, tag, room tag, grid,
// dimension, wall, door, window, fixture, hatch, text, the sheet's own frame... - so the review can show the sheet as
// layers, turn a class off with one click (every door gone, every wall gone) and the reader can tell what it did not
// read (duct-pen lines near no duct run are their own class: what the engine missed) (0.32.0;
// scan and recognize what every line or pixel is, group them in the tree, turn them off).
//
// Three tiers, strongest first:
//   1. the PDF's own optional-content layers (a PDF plotted from a .dwg with layer information, or a model's PDF export that
//      keeps them): the layer name says what it is (AIA / NCS names: A-WALL, A-DOOR, M-HVAC-DUCT, S-GRID...). A model's plain PDF export
//      writes none, so most sets never reach this tier.
//   2. what the engine read on the view: duct runs (their walls and cross lines, by system), air devices, VAV boxes,
//      size tags, device tags, room tags, keynote tags, damper marks, equipment tags, schedules, the sheet's views,
//      title block and border.
//   3. the pen and the geometry of what is left: screened grey = architecture (walls as parallel pairs, doors as
//      arcs with a leaf, windows inside walls, fixtures as small closed shapes), grids (long dashed lines with a
//      bubble), dimensions (numbers with their lines and ticks), hatches and fills, leaders, plain text, pictures.
//
//   classifyPage(page, { sheet, plans, designs, ocg }) -> { classes: [{ id, label, parent, n }], paths: Uint8Array,
//     glyphs: Uint8Array, words: Uint8Array, images: Uint8Array, tier: { ocg, engine, style, other } }
//   class indices point into LAYER_IDS; 0 = 'other' (unclassified).
import { SegIndex } from './geom.js';

// the tree: id -> { label, parent } (parents first)
export const LAYERS = [
  ['other', 'Unclassified', null],
  ['duct', 'Ductwork', null],
  ['duct.SA', 'Supply', 'duct'], ['duct.RA', 'Return', 'duct'], ['duct.EA', 'Exhaust', 'duct'], ['duct.TA', 'Transfer', 'duct'], ['duct.OA', 'Outside air', 'duct'],
  ['duct.unread', 'Not read as a run', 'duct'],
  ['device', 'Air devices', null],
  ['equip', 'Equipment', null],
  ['equip.vav', 'VAV boxes', 'equip'], ['equip.unit', 'Units', 'equip'],
  ['tag', 'Tags and labels', null],
  ['tag.size', 'Duct sizes', 'tag'], ['tag.device', 'Device tags', 'tag'], ['tag.room', 'Room tags', 'tag'], ['tag.keynote', 'Keynotes', 'tag'],
  ['tag.mark', 'Damper and access marks', 'tag'], ['tag.equip', 'Equipment tags', 'tag'], ['tag.leader', 'Leaders', 'tag'],
  ['text', 'Text', null],
  ['text.title', 'View titles', 'text'], ['text.dim', 'Dimension text', 'text'], ['text.note', 'Notes', 'text'], ['text.table', 'Schedule text', 'text'],
  ['dim', 'Dimensions', null],
  ['grid', 'Grids', null],
  ['grid.line', 'Grid lines', 'grid'], ['grid.bubble', 'Grid bubbles', 'grid'],
  ['arch', 'Architecture', null],
  ['arch.wall', 'Walls', 'arch'], ['arch.door', 'Doors', 'arch'], ['arch.window', 'Windows', 'arch'], ['arch.fixture', 'Fixtures and furniture', 'arch'], ['arch.hidden', 'Hidden and ceiling lines', 'arch'], ['arch.other', 'Other architecture', 'arch'],
  ['hatch', 'Hatches and fills', null],
  ['hatch.fill', 'Fills', 'hatch'], ['hatch.mask', 'White masks', 'hatch'], ['hatch.pattern', 'Hatch patterns', 'hatch'],
  ['sheet', 'Sheet', null],
  ['sheet.border', 'Border', 'sheet'], ['sheet.titleblock', 'Title block', 'sheet'], ['sheet.table', 'Schedules', 'sheet'], ['sheet.legend', 'Legend and notes', 'sheet'],
  ['symbol', 'Symbols', null],
  ['pipe', 'Piping and other lines', null],
  ['hidden', 'Dashed lines', null],
  ['heavy', 'Heavy lines', null],
  ['image', 'Pictures', null],
];
export const LAYER_IDS = LAYERS.map((l) => l[0]);
export const LAYER_INDEX = new Map(LAYER_IDS.map((id, i) => [id, i]));
export const layerLabel = (id) => LAYERS.find((l) => l[0] === id)?.[1] || id;
export const layerParent = (id) => LAYERS.find((l) => l[0] === id)?.[2] || null;

/** What an optional-content layer's name says it holds (AIA / NCS layer names, and plain words). */
export function classOfLayerName(name) {
  const t = String(name || '').toUpperCase();
  if (!t) return null;
  if (/WALL/.test(t)) return 'arch.wall';
  if (/DOOR/.test(t)) return 'arch.door';
  if (/GLAZ|WIND/.test(t)) return 'arch.window';
  if (/PIPE|SPRK|MECH-?PIP|REFR|CONDS?\b/.test(t)) return 'pipe';
  if (/HVAC-?EQPM|M-EQPM/.test(t)) return 'equip';
  if (/HVAC|DUCT|CDFF|DIFF/.test(t)) return 'duct';
  if (/FURN|FIXT|EQPM|CASE|PLMB|SANR|APPL/.test(t)) return 'arch.fixture';
  if (/GRID|COLS/.test(t)) return 'grid';
  if (/DIMS?\b|DIMENSION/.test(t)) return 'dim';
  if (/PLUMB/.test(t)) return 'pipe';
  if (/TTLB|TITLE|BORDER|FRAME|SHEET/.test(t)) return 'sheet.titleblock';
  if (/PATT|HATCH|SOLID|FILL/.test(t)) return 'hatch';
  if (/ANNO|TEXT|NOTE|IDEN|SYMB|TAG|LABL/.test(t)) return 'text.note';
  if (/^A-|ARCH|FLOR|CLNG|CEIL|STAIR|ROOF|ELEV/.test(t)) return 'arch.other';
  if (/^E-|ELEC|LITE|POWR|COMM/.test(t)) return 'pipe';
  return null;
}

const DEG = Math.PI / 180;
const lum = (hex) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : 0;
};
const segLen = (s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
const inBox = (x, y, b, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
const segInBox = (s, b, pad = 0) => inBox(s.x1, s.y1, b, pad) && inBox(s.x2, s.y2, b, pad);
const DIM_TEXT = /^(\d+'(-\s?\d+(\s\d+\/\d+)?")?|\d+(\s\d+\/\d+)?"|\d+\/\d+"|\d+'-\d+")$/;
const GRID_TEXT = /^([A-Z]{1,2}|\d{1,2}|[A-Z]\.\d|\d\.\d)$/;

/** A grid of run polylines (sheet points) to ask "which run is this point on, within its half width?" */
class RunIndex {
  constructor(runs, cell = 40) {
    this.cell = cell;
    this.map = new Map();
    this.runs = runs;
    runs.forEach((r, ri) => {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const x0 = Math.min(a[0], b[0]) - r.half, x1 = Math.max(a[0], b[0]) + r.half, y0 = Math.min(a[1], b[1]) - r.half, y1 = Math.max(a[1], b[1]) + r.half;
        for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) for (let cy = Math.floor(y0 / cell); cy <= Math.floor(y1 / cell); cy++) {
          const k = `${cx},${cy}`;
          (this.map.get(k) || this.map.set(k, []).get(k)).push([ri, i]);
        }
      }
    });
  }
  /** The run a point is on (within its half width + pad), nearest first; null when none. */
  at(x, y, pad = 2) {
    const k = `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
    let best = null, bd = Infinity;
    for (const [ri, i] of this.map.get(k) || []) {
      const r = this.runs[ri], a = r.pts[i], b = r.pts[i + 1];
      const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l2)) : 0;
      const d = Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t);
      const half = r.halves ? r.halves[i] : r.half;
      if (d <= half + pad && d < bd) { bd = d; best = r; }
    }
    return best;
  }
}

/**
 * Classify one page. page: setread's page ({ pg, words, lines, sheet }); opts: { plans: the plans read on this page
 * (readSet's plans with .page === page.n), designs: designTakeoff(result, plan) for each of those plans (same order),
 * ocg: Map(oc id -> name) of the PDF's optional-content layers, schedules: the schedules read on this page (their
 * table boxes) }.
 */
export function classifyPage(page, { plans = [], designs = [], ocg = null, schedules = [] } = {}) {
  const pg = page.pg;
  const P = pg.paths, S = pg.segs, G = pg.glyphs, W = page.words || [];
  const pathCls = new Uint8Array(P.length);
  const wordCls = new Uint8Array(W.length);
  const glyphCls = new Uint8Array(G.length);
  const imageCls = new Uint8Array((pg.images || []).length);
  const tier = { ocg: 0, engine: 0, style: 0, other: 0 };
  const C = (id) => LAYER_INDEX.get(id) ?? 0;
  const setPath = (pi, id, t) => { if (pi >= 0 && pi < P.length && !pathCls[pi]) { pathCls[pi] = C(id); tier[t]++; } };
  const setWord = (wi, id, t) => { if (wi >= 0 && wi < W.length && !wordCls[wi]) { wordCls[wi] = C(id); tier[t]++; } };
  const wIdx = new Map(W.map((w, i) => [w, i]));
  const setWordObj = (w, id, t) => setWord(wIdx.get(w) ?? -1, id, t);
  /** The unclassed words whose centre is in box `b` (padded `pad`): their indices. */
  const wordsIn = (b, pad = 0) => { const out = []; for (let wi = 0; wi < W.length; wi++) if (!wordCls[wi] && inBox(W[wi].cx, W[wi].cy, b, pad)) out.push(wi); return out; };
  const segPath = (si) => S[si]?.p ?? -1;
  // segments by path, and the whole page's index
  const index = new SegIndex(S);
  const view = pg.view;
  const pageBox = [view[0], view[1], view[2], view[3]];
  const pw = view[2] - view[0], ph = view[3] - view[1];
  const pathBox = new Array(P.length);
  for (let pi = 0; pi < P.length; pi++) {
    const p = P[pi];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = p.s; k < p.s + p.n; k++) { const s = S[k]; x0 = Math.min(x0, s.x1, s.x2); x1 = Math.max(x1, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2); y1 = Math.max(y1, s.y1, s.y2); }
    for (let k = p.c0; k < p.c0 + p.nc; k++) { const q = pg.curves[k].q; for (let j = 0; j < 8; j += 2) { x0 = Math.min(x0, q[j]); x1 = Math.max(x1, q[j]); y0 = Math.min(y0, q[j + 1]); y1 = Math.max(y1, q[j + 1]); } }
    pathBox[pi] = x0 === Infinity ? [0, 0, 0, 0] : [x0, y0, x1, y1];
  }
  const grey = (p) => lum(p.paint === 'f' ? p.fill : p.color) >= 100;
  const white = (p) => lum(p.paint === 'f' ? p.fill : p.color) >= 250;

  // ── tier 1: the PDF's own layers ──
  if (ocg && ocg.size) {
    for (let pi = 0; pi < P.length; pi++) {
      const id = P[pi].oc;
      if (!id) continue;
      const cls = classOfLayerName(ocg.get(id));
      if (cls) setPath(pi, cls, 'ocg');
    }
    for (let gi = 0; gi < G.length; gi++) {
      const id = G[gi].oc;
      const cls = id ? classOfLayerName(ocg.get(id)) : null;
      if (cls && !glyphCls[gi]) glyphCls[gi] = C(cls);
    }
    // a word takes its first glyph's layer (a hidden text layer hides its words)
    for (let wi = 0; wi < W.length; wi++) { const g0 = W[wi].gi?.[0]; if (g0 != null && glyphCls[g0]) setWord(wi, LAYER_IDS[glyphCls[g0]], 'ocg'); }
  }

  // ── tier 2: what the engine read ──
  // the sheet's border: the biggest closed path near the page's size
  for (let pi = 0; pi < P.length; pi++) {
    const b = pathBox[pi];
    if (b[2] - b[0] > 0.9 * pw && b[3] - b[1] > 0.9 * ph) setPath(pi, 'sheet.border', 'engine');
  }
  // the title block: everything right of the views (the sheet's number and title live there)
  const views = page.sheet?.views || [];
  const viewsX1 = views.length ? Math.max(...views.map((v) => v.x1)) : null;
  const tbX = page.sheet?.numberBox ? Math.min(page.sheet.numberBox[0], page.sheet.titleBox?.[0] ?? Infinity) - 6 : null;
  // (the strip from the views' right edge to the page's edge, when the number and title sit right of the views)
  const titleBlock = tbX != null && viewsX1 != null && tbX > viewsX1 - 30 ? [Math.min(tbX, viewsX1 + 4), view[1], view[2], view[3]] : tbX != null && !views.length ? [tbX, view[1], view[2], view[3]] : null;
  // schedules: the ruled tables read on this page, with their text
  const tables = schedules.filter((s) => s.page === page.n && Array.isArray(s.box)).map((s) => s.box);
  // view titles
  for (const v of views) {
    if (!v.line) continue;
    for (const w of v.line.words || []) setWordObj(w, 'text.title', 'engine');
  }
  // each plan view: the ducts, devices, boxes and tags the engine found there
  plans.forEach((plan, k) => {
    const d = designs[k];
    const ppf = plan.ptPerFt || 9;
    const region = plan.region;
    const ox = Math.floor(region[0]), oy = Math.floor(region[1]);
    // the design's runs back in sheet points, with their half width
    // (a run's width changes along it: each piece between two points has its own size, the widest when none)
    const runs = (d?.runs || []).map((r) => {
      const wOf = (sz) => (sz ? (sz.length === 1 ? sz[0] : Math.max(sz[0], sz[1] || sz[0])) : 0);
      const widest = Math.max(8, ...r.sizes.map(wOf));
      const halves = r.pts.slice(1).map((_, i) => ((wOf(r.sizes[Math.min(i, r.sizes.length - 1)]) || widest) / 12) * ppf / 2);
      return { sys: r.sys, id: r.id, half: Math.max(...halves), halves, pts: r.pts.map(([x, y]) => [ox + x * ppf, oy + y * ppf]) };
    });
    const rix = new RunIndex(runs);
    // the VAV boxes' casings: duct-pen lines between a casing's ends (the engine cut them out of the duct)
    const casings = (plan.vavPlaces || []).filter((v) => v.ends).map((v) => {
      const [a, b] = v.ends;
      const reach = 1.6 * ppf;
      return [Math.min(a[0], b[0]) - reach, Math.min(a[1], b[1]) - reach, Math.max(a[0], b[0]) + reach, Math.max(a[1], b[1]) + reach];
    });
    const ductW = plan.ductWidth;
    const isDuctPen = (p) => ductW != null && p.paint !== 'f' && !grey(p) && Math.abs(p.w - ductW) < 0.03;
    // the double lines the engine left out as pipes, tag boxes or cabinets (notduct.js): their lines are piping, a
    // tag's box or a unit, not duct the engine missed
    const left = (plan.notDuct || []).map((x) => {
      const L = Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]) || 1;
      return { kind: x.kind, text: x.text, a: x.a, b: x.b, dir: [(x.b[0] - x.a[0]) / L, (x.b[1] - x.a[1]) / L], L, half: x.dPt / 2 + 1.5 };
    });
    const leftAt = (px, py) => left.find((q) => {
      const dx = px - q.a[0], dy = py - q.a[1];
      const u = dx * q.dir[0] + dy * q.dir[1], r = -dx * q.dir[1] + dy * q.dir[0];
      return u >= -2 && u <= q.L + 2 && Math.abs(r) <= q.half;
    }) || null;
    // every line drawn in the duct pen inside the view: on a run -> that run's system; on a double line left out ->
    // piping or a tag; near none -> duct not read
    for (let pi = 0; pi < P.length; pi++) {
      const p = P[pi];
      if (pathCls[pi] || !isDuctPen(p) || !p.n) continue;
      const b = pathBox[pi];
      if (!(b[2] >= region[0] && b[0] <= region[2] && b[3] >= region[1] && b[1] <= region[3])) continue;
      let hit = null, miss = 0, off = null, offN = 0;
      for (let k = p.s; k < p.s + p.n && !hit; k++) {
        const s = S[k];
        const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
        // a long line: on the run's wall; a short piece (an elbow's arc, a transition, a fitting's line, a flex
        // wiggle) reaches half a foot past the wall
        const pad = segLen(s) < 8 ? Math.max(2, 0.5 * ppf) : 1.5;
        hit = rix.at(mx, my, pad) || (rix.at(s.x1, s.y1, pad) && rix.at(s.x2, s.y2, pad)) || null;
        if (!hit) {
          miss++;
          const q = left.length ? leftAt(mx, my) : null;
          if (q) { off = q; offN++; }
        }
      }
      if (hit) setPath(pi, LAYER_INDEX.has(`duct.${hit.sys}`) ? `duct.${hit.sys}` : 'duct', 'engine');
      else if (casings.some((c) => inBox(b[0], b[1], c) && inBox(b[2], b[3], c))) setPath(pi, 'equip.vav', 'engine');
      else if (off && offN >= miss / 2) setPath(pi, off.kind === 'pipe' ? 'pipe' : off.kind === 'unit' ? 'equip.unit' : 'tag', 'engine');
      else if (miss) setPath(pi, 'duct.unread', 'engine');
    }
    // the name inside a tag's box
    for (const q of left) {
      if (q.kind !== 'tag') continue;
      const n = [-q.dir[1] * q.half, q.dir[0] * q.half];
      const xs = [q.a[0] + n[0], q.a[0] - n[0], q.b[0] + n[0], q.b[0] - n[0]], ys = [q.a[1] + n[1], q.a[1] - n[1], q.b[1] + n[1], q.b[1] - n[1]];
      for (const wi of wordsIn([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 0.5)) if (W[wi].t && q.text.includes(String(W[wi].t).toUpperCase())) setWord(wi, 'tag', 'engine');
    }
    // air devices: everything inside the symbol's box (its square, diagonals, neck circle)
    for (const dv of plan.devices || []) {
      const b = [dv.x0, dv.y0, dv.x1, dv.y1];
      for (const si of index.query(b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1)) if (segInBox(S[si], b, 1.2)) setPath(segPath(si), 'device', 'engine');
      for (let pi = 0; pi < P.length; pi++) if (!pathCls[pi] && P[pi].nc && inBox(pathBox[pi][0], pathBox[pi][1], b, 1.2) && inBox(pathBox[pi][2], pathBox[pi][3], b, 1.2)) setPath(pi, 'device', 'engine');
    }
    // device tags: the diamond, its words and its leader
    for (const t of plan.tags || []) {
      const b = [t.cx - t.r - 1, t.cy - t.r - 1, t.cx + t.r + 1, t.cy + t.r + 1];
      for (const si of index.query(...b)) if (segInBox(S[si], b, 0.8)) setPath(segPath(si), 'tag.device', 'engine');
      for (const w of [t.word, t.cfmWord, t.typWord]) if (w) setWordObj(w, 'tag.device', 'engine');
      if (t.leader) markLeader([t.cx, t.cy], t.leader, t.r + 1, 'tag.device');
    }
    // size tags and their leaders
    for (const l of plan.labels || []) {
      if (l.box) for (const wi of wordsIn(l.box, 0.5)) setWord(wi, 'tag.size', 'engine');
      if (l.at && l.box) markLeader([(l.box[0] + l.box[2]) / 2, (l.box[1] + l.box[3]) / 2], l.at, Math.max(l.box[2] - l.box[0], l.box[3] - l.box[1]) / 2 + 1, 'tag.size');
    }
    // room tags and their leaders
    for (const r of plan.rooms || []) {
      if (r.tagBox) for (const wi of wordsIn(r.tagBox, 0.5)) setWord(wi, 'tag.room', 'engine');
      if (r.leader) markLeader(r.tag, [r.x, r.y], 3, 'tag.room');
    }
    // VAV boxes: the controls box and the casing lines (the casing's walls are a run's already), the label
    for (const v of plan.vavs || []) {
      if (v.label) for (const wi of wordsIn(v.label, 0.5)) setWord(wi, 'tag.equip', 'engine');
      if (v.box?.at === 'controls') {
        // the controls box: fine lines within 2.6 ft of the casing's middle that form a small rectangle
        const reach = 2.6 * ppf;
        const b = [v.box.x - reach, v.box.y - reach, v.box.x + reach, v.box.y + reach];
        for (const si of index.query(...b)) {
          const p = P[segPath(si)];
          if (!p || pathCls[segPath(si)] || grey(p) || p.w > 0.5 || !segInBox(S[si], b)) continue;
          if (segLen(S[si]) <= reach) setPath(segPath(si), 'equip.vav', 'engine');
        }
      }
    }
    // keynote tags (hexagons) and their text, damper / access marks, equipment tags
    for (const kn of plan.keyed || []) {
      if (!kn.at) continue;
      const b = [kn.at[0] - kn.r - 1, kn.at[1] - kn.r - 1, kn.at[0] + kn.r + 1, kn.at[1] + kn.r + 1];
      for (const si of index.query(...b)) if (segInBox(S[si], b, 0.8)) setPath(segPath(si), 'tag.keynote', 'engine');
      for (const wi of wordsIn(b)) setWord(wi, 'tag.keynote', 'engine');
      for (const tip of kn.tips || []) markLeader(kn.at, tip, kn.r + 1, 'tag.keynote');
    }
    for (const m of plan.marks || []) {
      if (m.text && m.box) for (const wi of wordsIn(m.box, 0.5)) setWord(wi, 'tag.mark', 'engine');
      if (m.at) {
        const b = [m.at[0] - 4, m.at[1] - 4, m.at[0] + 4, m.at[1] + 4];
        for (const si of index.query(...b)) { const pi = segPath(si); if (!pathCls[pi] && !isDuctPen(P[pi]) && segInBox(S[si], b, 1)) setPath(pi, 'tag.mark', 'engine'); }
      }
    }
    for (const e of plan.equipment || []) for (const wi of wordsIn([e.x - 1, e.y - 1, e.x + 1, e.y + 1])) setWord(wi, 'tag.equip', 'engine');
    // the legend's symbols found on the view (legend.js): the non-duct lines in each one's box, and its letters
    (plan.symbols || []).forEach((sy) => {
      const b = sy.box;
      for (const si of index.query(b[0] - 0.8, b[1] - 0.8, b[2] + 0.8, b[3] + 0.8)) {
        const pi = segPath(si), p = P[pi];
        if (!p || pathCls[pi] || isDuctPen(p) || grey(p) || !segInBox(S[si], b, 0.8)) continue;
        setPath(pi, 'symbol', 'engine');
      }
      for (let pi = 0; pi < P.length; pi++) if (!pathCls[pi] && P[pi].nc && !isDuctPen(P[pi]) && inBox(pathBox[pi][0], pathBox[pi][1], b, 0.8) && inBox(pathBox[pi][2], pathBox[pi][3], b, 0.8)) setPath(pi, 'symbol', 'engine');
      for (const wi of wordsIn(b, 1.5)) if ((sy.words || []).includes(W[wi].t)) setWord(wi, 'symbol', 'engine');
    });
    // a unit's outline (the engine left it out as "not duct"): duct-pen lines round an equipment tag
    for (const e of plan.equipment || []) {
      const reach = 4 * ppf;
      for (const si of index.query(e.x - reach, e.y - reach, e.x + reach, e.y + reach)) {
        const pi = segPath(si);
        if (pathCls[pi] === C('duct.unread') && segLen(S[si]) < 8 * ppf) { pathCls[pi] = C('equip.unit'); }
      }
    }
    /** The thin line from a tag to where it points: the pieces along the straight from `from` to `to`. */
    function markLeader(from, to, pad, cls) {
      const b = [Math.min(from[0], to[0]) - pad, Math.min(from[1], to[1]) - pad, Math.max(from[0], to[0]) + pad, Math.max(from[1], to[1]) + pad];
      const L = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (L < 1) return;
      for (const si of index.query(...b)) {
        const pi = segPath(si), p = P[pi];
        if (!p || pathCls[pi] || grey(p) || p.w > 0.5 || p.paint === 'f') continue;
        const s = S[si];
        if (!segInBox(s, b, 0.5)) continue;
        // along the leader: both ends within 2.5 pt of the straight line from -> to
        const d = (x, y) => Math.abs((to[0] - from[0]) * (from[1] - y) - (from[0] - x) * (to[1] - from[1])) / L;
        if (d(s.x1, s.y1) < 2.5 && d(s.x2, s.y2) < 2.5) setPath(pi, cls, 'engine');
      }
    }
  });
  // schedules on the page: their rules and their words
  for (const b of tables) {
    for (const si of index.query(b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1)) if (segInBox(S[si], b, 1)) setPath(segPath(si), 'sheet.table', 'engine');
    for (let wi = 0; wi < W.length; wi++) if (!wordCls[wi] && inBox(W[wi].cx, W[wi].cy, b)) setWord(wi, 'text.table', 'engine');
  }
  // the title block
  if (titleBlock) {
    for (let pi = 0; pi < P.length; pi++) if (!pathCls[pi] && inBox(pathBox[pi][0], pathBox[pi][1], titleBlock) && inBox(pathBox[pi][2], pathBox[pi][3], titleBlock)) setPath(pi, 'sheet.titleblock', 'engine');
    for (let wi = 0; wi < W.length; wi++) if (!wordCls[wi] && inBox(W[wi].cx, W[wi].cy, titleBlock)) setWord(wi, 'sheet.titleblock', 'engine');
  }

  // ── tier 3: the pen and the geometry of what is left ──
  // pictures
  for (let i = 0; i < imageCls.length; i++) imageCls[i] = C('image');
  // fills: white = a mask behind text, grey = architecture (a room fill, a fixture), black = a filled symbol (an arrow head)
  for (let pi = 0; pi < P.length; pi++) {
    const p = P[pi];
    if (pathCls[pi] || p.paint !== 'f') continue;
    if (white(p)) setPath(pi, 'hatch.mask', 'style');
    else if (grey(p)) setPath(pi, 'arch.fixture', 'style');
    else {
      const b = pathBox[pi];
      setPath(pi, Math.max(b[2] - b[0], b[3] - b[1]) < 6 ? 'tag.leader' : 'hatch.fill', 'style');
    }
  }
  // grid lines: long dashed runs of collinear short black pieces across a view, and their bubbles (a circle with one
  // letter or number in it)
  gridLines();
  // dimensions: the numbers, then the lines they sit on (with their ticks)
  for (let wi = 0; wi < W.length; wi++) if (!wordCls[wi] && DIM_TEXT.test(W[wi].t)) setWord(wi, 'text.dim', 'style');
  dimensionLines();
  // the screened grey architecture
  architecture();
  // what is left: a PDF export from a model draws every shape piece by piece (one path per line), so the pieces that touch end
  // to end are put back into SHAPES first, and each shape is classed whole
  shapes();
  hatchPatterns();
  // words left: notes (a word in the title block or a table was taken above)
  for (let wi = 0; wi < W.length; wi++) if (!wordCls[wi]) setWord(wi, 'text.note', 'style');
  // glyphs follow their words
  for (let wi = 0; wi < W.length; wi++) for (const gi of W[wi].gi || []) if (!glyphCls[gi]) glyphCls[gi] = wordCls[wi];
  for (let gi = 0; gi < G.length; gi++) if (!glyphCls[gi]) glyphCls[gi] = C('text.note');

  // ── the tree with counts ──
  const counts = new Map();
  const bump = (ci, n = 1) => counts.set(ci, (counts.get(ci) || 0) + n);
  for (let pi = 0; pi < P.length; pi++) bump(pathCls[pi]);
  for (let wi = 0; wi < W.length; wi++) bump(wordCls[wi]);
  for (let i = 0; i < imageCls.length; i++) bump(imageCls[i]);
  const classes = LAYERS.map(([id, label, parent], ci) => ({ id, label, parent, n: counts.get(ci) || 0 }));
  // a parent counts its children
  for (const c of classes) if (c.parent) classes.find((q) => q.id === c.parent).n += c.n;
  tier.other = (counts.get(0) || 0);
  const boxes = new Float32Array(P.length * 4);
  for (let pi = 0; pi < P.length; pi++) boxes.set(pathBox[pi], pi * 4);
  // the symbols by name, for naming a line (plan index + symbol index -> the legend's words)
  const symbols = [];
  plans.forEach((plan, k) => (plan.symbols || []).forEach((sy) => symbols.push({ plan: k, name: sy.name, box: sy.box, at: sy.at })));
  return { classes: classes.filter((c) => c.n > 0 || !c.parent), paths: pathCls, words: wordCls, glyphs: glyphCls, images: imageCls, boxes, tier, titleBlock, tables, symbols };

  // ───────────────────────────── tier-3 helpers ─────────────────────────────

  /** Grids: the bubbles first (a circle 6 to 44 pt across with one letter or number centred in it), then the long
   * lines of collinear pieces (a dash-dot grid line is drawn piece by piece) that run from a bubble across a view. */
  function gridLines() {
    const regions = plans.length ? plans.map((p) => p.region) : views.map((v) => [v.x0, v.y0, v.x1, v.y1]);
    const bubbles = [];
    for (let pi = 0; pi < P.length; pi++) {
      const p = P[pi];
      if (pathCls[pi] || !p.nc || p.nc < 2 || p.paint === 'f') continue;
      const bb = pathBox[pi];
      const w = bb[2] - bb[0], h = bb[3] - bb[1];
      if (w < 6 || w > 44 || Math.abs(w - h) > 2) continue;
      const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
      let wi = -1;
      for (let k = 0; k < W.length; k++) if (!wordCls[k] && GRID_TEXT.test(W[k].t) && Math.abs(W[k].cx - cx) < w * 0.3 && Math.abs(W[k].cy - cy) < h * 0.3 && W[k].size < h) { wi = k; break; }
      if (wi < 0) continue;
      setPath(pi, 'grid.bubble', 'style');
      setWord(wi, 'grid.bubble', 'style');
      // the mask behind the letter: a small path inside the bubble
      for (let pj = 0; pj < P.length; pj++) if (!pathCls[pj] && inBox(pathBox[pj][0], pathBox[pj][1], bb) && inBox(pathBox[pj][2], pathBox[pj][3], bb)) setPath(pj, 'grid.bubble', 'style');
      bubbles.push({ cx, cy, r: w / 2 });
    }
    if (!bubbles.length) return;
    // candidate pieces: thin to medium, straight, not yet classed, axis-aligned (grids are)
    const cand = [];
    for (let si = 0; si < S.length; si++) {
      const pi = segPath(si), p = P[pi];
      if (!p || pathCls[pi] || p.paint === 'f' || p.w > 1.0) continue;
      const s = S[si];
      const dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
      if (dx > 0.2 && dy > 0.2) continue;
      cand.push({ si, pi, h: dx >= dy, pos: dx >= dy ? (s.y1 + s.y2) / 2 : (s.x1 + s.x2) / 2, a: dx >= dy ? Math.min(s.x1, s.x2) : Math.min(s.y1, s.y2), b: dx >= dy ? Math.max(s.x1, s.x2) : Math.max(s.y1, s.y2), L: Math.max(dx, dy) });
    }
    for (const horiz of [true, false]) {
      const rows = cand.filter((c) => c.h === horiz).sort((a, b) => a.pos - b.pos || a.a - b.a);
      let i = 0;
      while (i < rows.length) {
        let j = i;
        while (j + 1 < rows.length && rows[j + 1].pos - rows[i].pos < 0.4) j++;
        const line = rows.slice(i, j + 1);
        i = j + 1;
        if (line.length < 3) continue;
        const a = Math.min(...line.map((c) => c.a)), b = Math.max(...line.map((c) => c.b));
        const span = b - a;
        // from a bubble (its centre on the line's straight, within 3 pt, an end within its radius + 30 pt)
        const pos = line[0].pos;
        const fromBubble = bubbles.some((q) => Math.abs((horiz ? q.cy : q.cx) - pos) < 3 && [a, b].some((e) => Math.abs((horiz ? q.cx : q.cy) - e) < q.r + 30));
        if (!fromBubble) continue;
        const reg = regions.find((r) => (horiz ? r[1] <= pos && pos <= r[3] : r[0] <= pos && pos <= r[2]));
        const ext = reg ? (horiz ? reg[2] - reg[0] : reg[3] - reg[1]) : Math.max(pw, ph);
        if (span < 0.25 * ext) continue;
        for (const c of line) setPath(c.pi, 'grid.line', 'style');
      }
    }
  }

  /** The lines a dimension's number sits on, and the ticks at their ends: a thin black line within a text height
   * of a dimension number, along its baseline, plus the short pieces touching its ends. */
  function dimensionLines() {
    for (let wi = 0; wi < W.length; wi++) {
      if (wordCls[wi] !== C('text.dim')) continue;
      const w = W[wi];
      const reach = 1.2 * w.size;
      const b = [w.x0 - 4 * w.size, w.y0 - reach, w.x1 + 4 * w.size, w.y1 + reach];
      for (const si of index.query(...b)) {
        const pi = segPath(si), p = P[pi];
        if (!p || pathCls[pi] || grey(p) || p.paint === 'f' || p.w > 0.6) continue;
        const s = S[si];
        const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
        const along = Math.abs(Math.sin(ang - w.ang * DEG)) < 0.1;
        if (!along || !segInBox(s, b, 2)) continue;
        setPath(pi, 'dim', 'style');
        // its ticks and extension lines: short pieces touching its ends
        for (const [ex, ey] of [[s.x1, s.y1], [s.x2, s.y2]]) {
          for (const sj of index.query(ex - 1, ey - 1, ex + 1, ey + 1)) {
            const pj = segPath(sj), q = P[pj];
            if (!q || pathCls[pj] || grey(q) || q.w > 0.6 || segLen(S[sj]) > 14) continue;
            setPath(pj, 'dim', 'style');
          }
        }
      }
    }
  }

  /** The screened grey architecture: doors (an arc with its leaf), walls (long lines with a parallel partner a wall's
   * thickness away), windows (short pieces across a wall), fixtures (small closed shapes), the rest. */
  function architecture() {
    const greyPaths = [];
    for (let pi = 0; pi < P.length; pi++) if (!pathCls[pi] && grey(P[pi]) && P[pi].paint !== 'f') greyPaths.push(pi);
    if (!greyPaths.length) return;
    // doors: a grey arc (a quarter circle or so) - with the straight leaf touching its end
    for (const pi of greyPaths) {
      const p = P[pi];
      if (!p.nc || pathCls[pi]) continue;
      const bb = pathBox[pi];
      const w = bb[2] - bb[0], h = bb[3] - bb[1];
      if (Math.max(w, h) < 4 || Math.max(w, h) > 60) continue;
      setPath(pi, 'arch.door', 'style');
      const q = pg.curves[p.c0].q, qe = pg.curves[p.c0 + p.nc - 1].q;
      for (const [ex, ey] of [[q[0], q[1]], [qe[6], qe[7]]]) {
        for (const sj of index.query(ex - 1, ey - 1, ex + 1, ey + 1)) {
          const pj = segPath(sj);
          if (pathCls[pj] || !grey(P[pj]) || segLen(S[sj]) > 1.3 * Math.max(w, h)) continue;
          setPath(pj, 'arch.door', 'style');
        }
      }
    }
    // walls: grey straight pieces 6 pt or longer with a parallel grey piece 1.5 to 14 pt away overlapping them
    const wallSegs = [];
    for (const pi of greyPaths) {
      if (pathCls[pi]) continue;
      const p = P[pi];
      for (let k = p.s; k < p.s + p.n; k++) if (segLen(S[k]) >= 6) wallSegs.push(k);
    }
    const wallSet = new Set();
    for (const si of wallSegs) {
      const s = S[si];
      const L = segLen(s), ux = (s.x2 - s.x1) / L, uy = (s.y2 - s.y1) / L, nx = -uy, ny = ux;
      const b = [Math.min(s.x1, s.x2) - 14, Math.min(s.y1, s.y2) - 14, Math.max(s.x1, s.x2) + 14, Math.max(s.y1, s.y2) + 14];
      for (const sj of index.query(...b)) {
        if (sj === si) continue;
        const pj = segPath(sj);
        if (!grey(P[pj]) || P[pj].paint === 'f') continue;
        const t = S[sj];
        const Lj = segLen(t);
        if (Lj < 6) continue;
        const vx = (t.x2 - t.x1) / Lj, vy = (t.y2 - t.y1) / Lj;
        if (Math.abs(ux * vx + uy * vy) < 0.995) continue;
        const off = Math.abs((t.x1 - s.x1) * nx + (t.y1 - s.y1) * ny);
        if (off < 1.5 || off > 14) continue;
        // overlapping along the line
        const a0 = 0, a1 = L, b0 = (t.x1 - s.x1) * ux + (t.y1 - s.y1) * uy, b1 = (t.x2 - s.x1) * ux + (t.y2 - s.y1) * uy;
        if (Math.min(a1, Math.max(b0, b1)) - Math.max(a0, Math.min(b0, b1)) < 4) continue;
        wallSet.add(si); wallSet.add(sj);
      }
    }
    for (const si of wallSet) setPath(segPath(si), 'arch.wall', 'style');
    // windows: short grey pieces across a wall (both ends on wall lines, 2-14 pt long), and glass lines between them
    for (const pi of greyPaths) {
      if (pathCls[pi]) continue;
      const p = P[pi];
      let across = 0;
      for (let k = p.s; k < p.s + p.n; k++) {
        const s = S[k];
        const L = segLen(s);
        if (L < 2 || L > 14) continue;
        const onWall = (x, y) => [...index.query(x - 0.8, y - 0.8, x + 0.8, y + 0.8)].some((sj) => wallSet.has(sj));
        if (onWall(s.x1, s.y1) && onWall(s.x2, s.y2)) across++;
      }
      if (across && across >= Math.max(1, p.n / 2)) setPath(pi, 'arch.window', 'style');
    }
    // fixtures: small closed grey shapes, or grey paths with several pieces inside a 60 pt box
    for (const pi of greyPaths) {
      if (pathCls[pi]) continue;
      const p = P[pi];
      const bb = pathBox[pi];
      const w = bb[2] - bb[0], h = bb[3] - bb[1];
      if ((p.closed || p.n >= 3 || p.nc) && Math.max(w, h) <= 60) setPath(pi, 'arch.fixture', 'style');
    }
  }

  /**
   * The unclassed pieces put back into shapes (pieces of one pen touching end to end, within 0.35 pt), each shape
   * classed whole: a grey dashed chain = a hidden or ceiling line; a small grey shape = a fixture; a grey shape
   * spanning a wall's length = a wall (the pairing above found no partner); a small black shape = a symbol
   * (a damper, an arrow, a sensor); a long black dashed chain = a hidden line; black thin lines = other lines; a
   * heavy black line = heavy.
   */
  function shapes() {
    const rest = [];
    for (let pi = 0; pi < P.length; pi++) if (!pathCls[pi] && (P[pi].n || P[pi].nc)) rest.push(pi);
    if (!rest.length) return;
    // endpoints of every rest piece, in a grid; union pieces whose ends meet (same pen family)
    const pen = (p) => `${grey(p) ? 'g' : p.w >= 1.6 ? 'h' : 'k'}`;
    const parent = new Map(rest.map((pi) => [pi, pi]));
    const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(a, b); };
    const cell = 2, grid = new Map();
    const key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    const ends = (pi) => {
      const p = P[pi], out = [];
      for (let k = p.s; k < p.s + p.n; k++) { const s = S[k]; out.push([s.x1, s.y1], [s.x2, s.y2]); }
      for (let k = p.c0; k < p.c0 + p.nc; k++) { const q = pg.curves[k].q; out.push([q[0], q[1]], [q[6], q[7]]); }
      return out;
    };
    for (const pi of rest) for (const [x, y] of ends(pi)) { const k = key(x, y); (grid.get(k) || grid.set(k, []).get(k)).push([pi, x, y]); }
    for (const pi of rest) {
      const f = pen(P[pi]);
      for (const [x, y] of ends(pi)) {
        for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
          for (const [pj, x2, y2] of grid.get(`${Math.floor(x / cell) + gx},${Math.floor(y / cell) + gy}`) || []) {
            if (pj === pi || pen(P[pj]) !== f) continue;
            if (Math.abs(x - x2) <= 0.35 && Math.abs(y - y2) <= 0.35) union(pi, pj);
          }
        }
      }
    }
    const comps = new Map();
    for (const pi of rest) { const r = find(pi); (comps.get(r) || comps.set(r, []).get(r)).push(pi); }
    // dashed chains: lone short pieces that line up with others of their pen along one straight, with even gaps
    const dashed = new Set();
    for (const horiz of [true, false]) {
      const rows = [];
      for (const [, list] of comps) {
        if (list.length !== 1) continue;
        const pi = list[0], p = P[pi];
        if (p.n !== 1) continue;
        const s = S[p.s];
        const dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
        if ((horiz ? dy : dx) > 0.2 || Math.max(dx, dy) > 12) continue;
        rows.push({ pi, pen: pen(p), pos: horiz ? (s.y1 + s.y2) / 2 : (s.x1 + s.x2) / 2, a: horiz ? Math.min(s.x1, s.x2) : Math.min(s.y1, s.y2), b: horiz ? Math.max(s.x1, s.x2) : Math.max(s.y1, s.y2) });
      }
      rows.sort((u, v) => u.pen.localeCompare(v.pen) || u.pos - v.pos || u.a - v.a);
      let i = 0;
      while (i < rows.length) {
        let j = i;
        while (j + 1 < rows.length && rows[j + 1].pen === rows[i].pen && rows[j + 1].pos - rows[i].pos < 0.3) j++;
        // along this straight: chains where each gap is under 8 pt
        let k = i;
        while (k <= j) {
          let m = k;
          while (m + 1 <= j && rows[m + 1].a - rows[m].b < 8 && rows[m + 1].a - rows[m].b > -0.5) m++;
          if (m - k + 1 >= 4) for (let q = k; q <= m; q++) dashed.add(rows[q].pi);
          k = m + 1;
        }
        i = j + 1;
      }
    }
    for (const pi of dashed) setPath(pi, grey(P[pi]) ? 'arch.hidden' : 'hidden', 'style');
    for (const [, list] of comps) {
      const live = list.filter((pi) => !pathCls[pi]);
      if (!live.length) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const pi of live) { const b = pathBox[pi]; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
      const span = Math.max(x1 - x0, y1 - y0);
      const p = P[live[0]];
      let cls;
      if (grey(p)) cls = span <= 60 && live.length >= 2 ? 'arch.fixture' : span > 60 && live.length <= 2 ? 'arch.wall' : 'arch.other';
      else if (p.w >= 1.6) cls = 'heavy';
      else cls = span <= 24 && live.length >= 3 ? 'symbol' : 'pipe';
      for (const pi of live) setPath(pi, cls, 'style');
    }
  }

  /** Hatch patterns: many short parallel thin pieces of one pen packed in one area. */
  function hatchPatterns() {
    const byAng = new Map();
    for (let pi = 0; pi < P.length; pi++) {
      const p = P[pi];
      if (pathCls[pi] !== C('pipe') || p.n !== 1) continue;
      const s = S[p.s];
      const L = segLen(s);
      if (L < 1 || L > 40) continue;
      let ang = Math.round(((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI + 180) % 180);
      if (ang === 180) ang = 0;
      if (ang % 45 !== 0) continue;
      const cell = `${ang}|${Math.floor((s.x1 + s.x2) / 2 / 60)},${Math.floor((s.y1 + s.y2) / 2 / 60)}`;
      (byAng.get(cell) || byAng.set(cell, []).get(cell)).push(pi);
    }
    for (const list of byAng.values()) if (list.length >= 12) for (const pi of list) pathCls[pi] = C('hatch.pattern');
  }
}

/** The classes as a tree for a panel: [{ id, label, n, children: [...] }] (parents first, in LAYERS' order). */
export function layerTree(classes) {
  const nodes = new Map(classes.map((c) => [c.id, { ...c, children: [] }]));
  const roots = [];
  for (const c of classes) {
    const n = nodes.get(c.id);
    if (c.parent && nodes.has(c.parent)) nodes.get(c.parent).children.push(n); else roots.push(n);
  }
  return roots;
}

/** Whether class `id` shows, given the set of hidden ids (a hidden parent hides its children). */
export function layerShown(id, hidden) {
  let q = id;
  while (q) { if (hidden.has(q)) return false; q = layerParent(q); }
  return true;
}
