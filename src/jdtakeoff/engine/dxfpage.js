// A DXF drawing's sheets as the takeoff engine's pages (#89): each paper-space layout drawn the way it plots - its own
// lines and text, every viewport's model space at the viewport's scale and turn, clipped to the viewport (its outline
// when it has one), the layers frozen in it left out, blocks inserted (nested, arrays, attributes) - into the shape
// pageread.js gives a PDF page: { n, view (points), glyphs, segs, curves, paths, fonts }, plus the text as lines
// (`texts`, what dxfpdf.js writes into the PDF) and the viewports (`viewports`: where each sits, its scale). The DXF
// layer is each path's and glyph's `oc` (the engine's first layer tier). A drawing with no layouts is one page of its
// model space at 1/8" = 1'-0".
//
// The plot: as most offices plot a mechanical sheet - every colour black, the greys (8, 9, 250-255, grey true
// colours) screened, and the architecture's layers (A-WALL, ...: the background a mechanical sheet screens) screened
// grey. A drawing that gives its lines no weights (one weight or none) is plotted with pens by layer: duct heavy, air
// devices and equipment a step finer, notes, leaders and the background fine - the pens the engine tells ducts by.
// The text is set in Helvetica (the PDF's standard font): its capitals as tall as the drawing's text height, each
// line as wide as Helvetica makes it, MTEXT wrapped at its width.
import { StandardFontEmbedder, StandardFonts } from '@cantoo/pdf-lib';
import { parseDxf } from './dxf.js';
import { classOfLayerName } from './layers.js';

const PT_PER_IN = 72;
const DEG = Math.PI / 180;
const CAP = 0.718;            // Helvetica's capital height, as a share of its size
const SCREEN = '#979797';     // the screened grey (what a set's architecture is plotted in)
const DASH = [6, 3];          // a dashed linetype's pattern on the sheet (points)
const MODEL_PT_PER_FT = 9;    // a drawing with no layouts: its model plotted at 1/8" = 1'-0"

const HELV = StandardFontEmbedder.for(StandardFonts.Helvetica);
const advCache = new Map();
/** A character's advance in Helvetica as a share of the font size (what the PDF's text takes). */
function adv(ch) {
  let a = advCache.get(ch);
  if (a === undefined) { try { a = HELV.widthOfTextAtSize(ch, 1); } catch { a = 0.556; } advCache.set(ch, a); }
  return a;
}
const encCache = new Map();
/** The character as the PDF's standard font writes it: itself, or '?' where WinAnsi has none (what pdf.js reads back). */
export function plotChar(ch) {
  let c = encCache.get(ch);
  if (c === undefined) {
    let ok = false;
    try { ok = ch === '?' || (ch >= ' ' && HELV.encodeText(ch).value !== '3F'); } catch { ok = false; }
    c = ok ? ch : '?';
    encCache.set(ch, c);
  }
  return c;
}

/** The DXF colour index -> '#rrggbb' (7 = black on paper; the 10-249 wheel computed as the DXF reference lays it out). */
export function aciColor(i) {
  const n = Math.abs(Math.round(i));
  const base = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff', 7: '#000000', 8: '#808080', 9: '#c0c0c0' };
  if (base[n]) return base[n];
  if (n >= 250 && n <= 255) { const g = Math.round(51 + ((n - 250) * (255 - 51)) / 5); const h = g.toString(16).padStart(2, '0'); return `#${h}${h}${h}`; }
  if (n >= 10 && n <= 249) {
    const hue = Math.floor((n - 10) / 10) * 15;
    const shade = (n - 10) % 10;
    const val = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3][shade];
    const sat = shade % 2 === 0 ? 1 : 0.5;
    const f = (k) => { const kk = (k + hue / 60) % 6; return val - val * sat * Math.max(0, Math.min(kk, 4 - kk, 1)); };
    return `#${[f(5), f(3), f(1)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  }
  return '#000000';
}

const lum = (hex) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); return m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : 0; };
const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
/** A layer's own name, without the outside reference it came through ("ARCH|A-WALL", "ARCH$0$A-WALL" -> "A-WALL"). */
export const layerBase = (name) => String(name || '').split(/[|$]/).pop();

/** What a layer is for the plot: 'duct' | 'device' | 'equip' | 'note' | 'arch' | 'sheet' | null (by its name). */
export function penClass(name) {
  const t = layerBase(name).toUpperCase();
  if (/DFF|DIFF|GRIL|GRLL|GRL\b|REGI?S?T?R?\b|REGS|DEVC|TERM|AIRD|LOUV/.test(t)) return 'device';
  if (/ANNO|IDEN|TEXT|NOTE|\bTAG|-TAG|LABL|LEAD|SYMB|DIMS?\b|NPLT|KEYN/.test(t)) return 'note';
  const c = classOfLayerName(t);
  if (c === 'duct') return 'duct';
  if (c === 'equip') return 'equip';
  if (c && c.startsWith('arch')) return 'arch';
  if (c === 'grid' || c === 'dim' || c === 'text.note' || c === 'hatch') return 'note';
  if (c === 'sheet.titleblock') return 'sheet';
  return null;
}
const CLASS_PEN = { duct: 1.2, device: 0.84, equip: 0.84, note: 0.24, arch: 0.24, sheet: 0.5 };

/**
 * The plotted colour: black, a grey a plot screens (8, 9, 250-255 and grey true colours light enough to read as
 * screened), or the screen for the architecture's layers.
 */
export function plotColor(aci, trueColor, layerName) {
  let grey = null;
  if (trueColor != null && trueColor >= 0) {
    const r = (trueColor >> 16) & 255, g = (trueColor >> 8) & 255, b = trueColor & 255;
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 12) grey = hex(r, g, b);
  } else if (aci === 8 || aci === 9 || (aci >= 250 && aci <= 255)) grey = aciColor(aci);
  if (grey && lum(grey) >= 64 && lum(grey) < 250) return grey;
  if (penClass(layerName) === 'arch') return SCREEN;
  return '#000000';
}

/** 2-D affine as [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f (as pageread's matrices). */
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const rot = (deg) => { const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG); return [c, s, -s, c, 0, 0]; };
const tr = (x, y) => [1, 0, 0, 1, x, y];
const sc = (sx, sy) => [sx, 0, 0, sy, 0, 0];
const det = (m) => m[0] * m[3] - m[1] * m[2];

/** An arc (centre, radius, from / to in radians, counter-clockwise) as cubic Bezier pieces of at most 90 degrees. */
function arcBeziers(cx, cy, r, a0, a1) {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
  const out = [];
  for (let k = 0; k < n; k++) {
    const s = a0 + (sweep * k) / n, e = a0 + (sweep * (k + 1)) / n;
    const h = (4 / 3) * Math.tan((e - s) / 4);
    const p0 = [cx + r * Math.cos(s), cy + r * Math.sin(s)], p3 = [cx + r * Math.cos(e), cy + r * Math.sin(e)];
    const p1 = [p0[0] - h * r * Math.sin(s), p0[1] + h * r * Math.cos(s)], p2 = [p3[0] + h * r * Math.sin(e), p3[1] - h * r * Math.cos(e)];
    out.push([...p0, ...p1, ...p2, ...p3]);
  }
  return out;
}

/** A polyline bulge between two vertices as an arc { cx, cy, r, a0, a1 } (counter-clockwise), or null for straight. */
function bulgeArc(p, q, b) {
  if (!b) return null;
  const th = 4 * Math.atan(b);
  const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy);
  if (L < 1e-12) return null;
  const r = L / (2 * Math.sin(Math.abs(th) / 2));
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
  const off = r * Math.cos(Math.abs(th) / 2) * Math.sign(b);
  const cx = mx - (dy / L) * off, cy = my + (dx / L) * off;
  let a0 = Math.atan2(p[1] - cy, p[0] - cx), a1 = Math.atan2(q[1] - cy, q[0] - cx);
  if (b < 0) [a0, a1] = [a1, a0];
  return { cx, cy, r, a0, a1, rev: b < 0 };
}

/** Clip a segment to a rectangle [x0, y0, x1, y1] (Liang-Barsky) -> [x1, y1, x2, y2] | null. */
export function clipSeg(s, R) {
  if (!R) return s;
  let t0 = 0, t1 = 1;
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const p = [-dx, dx, -dy, dy], q = [s[0] - R[0], R[2] - s[0], s[1] - R[1], R[3] - s[1]];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-15) { if (q[i] < 0) return null; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [s[0] + t0 * dx, s[1] + t0 * dy, s[0] + t1 * dx, s[1] + t1 * dy];
}

/** A point inside a polygon (even-odd). */
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A point inside a clip region ({ box, poly? }; none: everywhere). */
function inRegion(x, y, R) {
  if (!R) return true;
  const b = R.box;
  if (x < b[0] - 1e-6 || x > b[2] + 1e-6 || y < b[1] - 1e-6 || y > b[3] + 1e-6) return false;
  return !R.poly || inPoly(x, y, R.poly);
}

/** A segment clipped to a region: the pieces inside it ([x1, y1, x2, y2] each). */
export function clipToRegion(s, R) {
  if (!R) return [s];
  const c = clipSeg(s, R.box);
  if (!c) return [];
  if (!R.poly) return [c];
  // where the segment crosses the outline, then the pieces whose middles are inside
  const dx = c[2] - c[0], dy = c[3] - c[1];
  const ts = [0, 1];
  const P = R.poly;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ex = P[i][0] - P[j][0], ey = P[i][1] - P[j][1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((P[j][0] - c[0]) * ey - (P[j][1] - c[1]) * ex) / den;
    const u = ((P[j][0] - c[0]) * dy - (P[j][1] - c[1]) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    const a = ts[k], b = ts[k + 1];
    if (b - a < 1e-9) continue;
    const m = (a + b) / 2;
    if (!inPoly(c[0] + m * dx, c[1] + m * dy, P)) continue;
    const last = out[out.length - 1];
    if (last && last.b === a) last.b = b; else out.push({ a, b });
  }
  return out.map(({ a, b }) => [c[0] + a * dx, c[1] + a * dy, c[0] + b * dx, c[1] + b * dy]);
}

function makePage(n, view) {
  // (k: the order lines and curves were drawn in, for the PDF's paths)
  return { n, view, rotate: 0, userView: view.slice(), shown: [1, 0, 0, 1, 0, 0], fonts: {}, glyphs: [], segs: [], curves: [], paths: [], images: [], texts: [], dxf: true, k: 0 };
}

/** Whether the drawing gives its lines weights of their own: two or more different weights on its layers and entities. */
function hasWeights(dxf) {
  const ws = new Set();
  for (const L of dxf.layers.values()) if (L.lineweight > 0) ws.add(L.lineweight);
  const walk = (list) => { for (const e of list) { if (e.lineweight > 0) ws.add(e.lineweight); if (ws.size >= 2) return; } };
  walk(dxf.entities);
  for (const b of dxf.blocks.values()) { if (ws.size >= 2) break; walk(b.entities); }
  return ws.size >= 2;
}

/** Words of a line broken where they pass a width (Helvetica's widths at em, width factor wf). */
function wrap(line, width, em, wf) {
  const words = line.split(' ');
  const out = [];
  let cur = '';
  const w = (s) => [...s].reduce((a, ch) => a + adv(plotChar(ch)), 0) * em * wf;
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && w(next) > width * 1.0001) { out.push(cur); cur = word; } else cur = next;
  }
  out.push(cur);
  return out;
}

function drawer(pg, dxf, { weights }) {
  const layerOf = (name) => dxf.layers.get(name) || null;
  const lwDefault = dxf.header?.$LWDEFAULT > 0 ? dxf.header.$LWDEFAULT : 25;
  const lwPt = (lw) => ((lw > 0 ? lw : lwDefault) / 100) * (PT_PER_IN / 25.4);
  const state = { frozen: null }; // the layers frozen in the viewport being drawn
  /** The pen of an entity drawn inside an insert that carries `byBlock` (its colour / weight for BYBLOCK). */
  const pen = (e, byBlock) => {
    const layer = e.layer === '0' && byBlock?.layer ? byBlock.layer : e.layer;
    const L = layerOf(layer);
    let color = e.color, tc = e.trueColor ?? null;
    if (color === 256) { color = L ? L.color : 7; tc = e.trueColor ?? (L?.trueColor ?? null); } else if (color === 0) { color = byBlock?.color ?? 7; tc = byBlock?.trueColor ?? null; }
    let lw = e.lineweight;
    if (lw === -1) lw = L ? L.lineweight : -3;
    else if (lw === -2) lw = byBlock?.lineweight ?? -3;
    let w;
    if (weights) w = lwPt(lw);
    else { const k = penClass(layer); w = k ? CLASS_PEN[k] : lwPt(-3); }
    const lt = String(e.linetype || 'BYLAYER').toUpperCase();
    const ltype = lt === 'BYLAYER' ? String(L?.linetype || 'CONTINUOUS').toUpperCase() : lt === 'BYBLOCK' ? String(byBlock?.linetype || 'CONTINUOUS').toUpperCase() : lt;
    const lt2 = ltype === 'BYLAYER' || ltype === 'BYBLOCK' ? 'CONTINUOUS' : ltype;
    return { color: plotColor(color, tc, layer), w, dash: lt2 !== 'CONTINUOUS' ? DASH.slice() : null, layer, aci: color, tc, lt: lt2, lw };
  };
  const visible = (layerName) => {
    const L = layerOf(layerName);
    if (L && (L.off || L.frozen || L.plot === false)) return false;
    return !(state.frozen && state.frozen.has(layerName));
  };

  function begin(pn) { return { s: pg.segs.length, n: 0, c0: pg.curves.length, nc: 0, closed: false, paint: 's', w: pn.w, color: pn.color, fill: pn.color, dash: pn.dash, oc: pn.layer }; }
  function end(p) { p.n = pg.segs.length - p.s; p.nc = pg.curves.length - p.c0; if (p.n || p.nc) pg.paths.push(p); }
  function seg(m, clip, a, b, pi) {
    const A = ap(m, a[0], a[1]), B = ap(m, b[0], b[1]);
    for (const c of clipToRegion([A[0], A[1], B[0], B[1]], clip)) if (c[0] !== c[2] || c[1] !== c[3]) pg.segs.push({ x1: c[0], y1: c[1], x2: c[2], y2: c[3], p: pi, k: pg.k++ });
  }
  function bez(m, clip, q, pi) {
    const pts = [0, 2, 4, 6].map((k) => ap(m, q[k], q[k + 1]));
    // a curve wholly inside the clip is kept; one crossing it goes as segments clipped (a viewport's edge)
    if (clip && !pts.every((p) => inRegion(p[0], p[1], clip))) {
      let prev = pts[0];
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        const x = u * u * u * pts[0][0] + 3 * u * u * t * pts[1][0] + 3 * u * t * t * pts[2][0] + t * t * t * pts[3][0];
        const y = u * u * u * pts[0][1] + 3 * u * u * t * pts[1][1] + 3 * u * t * t * pts[2][1] + t * t * t * pts[3][1];
        for (const c of clipToRegion([prev[0], prev[1], x, y], clip)) pg.segs.push({ x1: c[0], y1: c[1], x2: c[2], y2: c[3], p: pi, k: pg.k++ });
        prev = [x, y];
      }
      return;
    }
    pg.curves.push({ q: pts.flat(), p: pi, k: pg.k++ });
  }
  /** One text entity's lines as glyphs and as lines of text (TEXT by its alignment, MTEXT by its attachment, wrapped). */
  function text(m, clip, e, str, pn) {
    if (!str) return;
    const style = dxf.styles.get(e.style) || null;
    const h = e.h > 0 ? e.h : style?.height > 0 ? style.height : 0;
    if (!(h > 0)) return;
    let em = h / CAP;
    let wf = (e.wf > 0 ? e.wf : null) ?? (style?.width > 0 ? style.width : 1);
    const plain = [...String(str)].map((ch) => (ch === '\n' ? ch : plotChar(ch))).join('');
    let lines = plain.split('\n');
    if (e.type === 'MTEXT' && e.w > 0) lines = lines.flatMap((ln) => wrap(ln, e.w, em, wf));
    const widthOf = (ln, k = wf) => [...ln].reduce((a, ch) => a + adv(ch), 0) * em * k;
    let ux = Math.cos((e.rot || 0) * DEG), uy = Math.sin((e.rot || 0) * DEG);
    let base = e.p;
    const offs = []; // [ox, oy] of each line in the text's own frame (x along it, y up)
    if (e.type === 'MTEXT') {
      const gap = (5 / 3) * h * (e.ls || 1);
      const col = (e.attach - 1) % 3, row = Math.floor((e.attach - 1) / 3);
      const n = lines.length;
      const first = row === 0 ? -h : row === 1 ? ((n - 1) * gap + h) / 2 - h : (n - 1) * gap;
      lines.forEach((ln, k) => { const w = widthOf(ln); offs.push([col === 1 ? -w / 2 : col === 2 ? -w : 0, first - k * gap]); });
    } else {
      const H = e.halign || 0, V = e.valign || 0;
      const ln = lines[0] || '';
      lines = [ln];
      const w = widthOf(ln);
      if ((H === 3 || H === 5) && e.p2) {
        // aligned (3): the text between its two points, its height scaled; fit (5): its width factor stretched
        const dx = e.p2[0] - e.p[0], dy = e.p2[1] - e.p[1], L = Math.hypot(dx, dy);
        if (L > 1e-9 && w > 0) { ux = dx / L; uy = dy / L; if (H === 5) wf = (wf * L) / w; else em = (em * L) / w; }
        offs.push([0, 0]);
      } else {
        if ((H || V) && e.p2) base = e.p2;
        const hh = em * CAP;
        offs.push([H === 1 || H === 4 ? -w / 2 : H === 2 ? -w : 0, H === 4 ? -hh / 2 : V === 1 ? 0.29 * hh : V === 2 ? -hh / 2 : V === 3 ? -hh : 0]);
      }
    }
    const font = 'DXF:Helvetica';
    if (!pg.fonts[font]) pg.fonts[font] = { name: font, type: 'DXF', missing: false, t3: false, fontMatrix: null, vertical: false };
    const D = [m[0] * ux + m[2] * uy, m[1] * ux + m[3] * uy];
    const dl = Math.hypot(D[0], D[1]) || 1;
    const dir = [D[0] / dl, D[1] / dl];
    const s = Math.sqrt(Math.abs(det(m)));
    const emPt = em * s;
    lines.forEach((ln, li) => {
      const [ox, oy] = offs[li];
      const lx = base[0] + ux * ox - uy * oy, ly = base[1] + uy * ox + ux * oy;
      const P0 = ap(m, lx, ly);
      // each character where Helvetica puts it; the characters outside the clip left out (a line cut by a viewport's edge)
      let along = 0;
      let run = null;
      const close = () => { if (run && run.s.trim()) pg.texts.push(run); run = null; };
      for (const ch of ln) {
        const a = adv(ch) * emPt * wf;
        const x = P0[0] + dir[0] * along, y = P0[1] + dir[1] * along;
        along += a;
        if (!inRegion(x, y, clip)) { close(); continue; }
        pg.glyphs.push({ c: ch.charCodeAt(0), f: font, u: ch, x, y, dx: dir[0], dy: dir[1], size: emPt, adv: a, sp: ch === ' ', oc: pn.layer });
        if (!run) run = { s: '', x, y, dx: dir[0], dy: dir[1], em: emPt, wf, color: pn.color, oc: pn.layer };
        run.s += ch;
      }
      close();
    });
  }

  /** One entity through matrix m (to points), clipped; inserts drawn from their blocks (depth-limited). */
  function draw(e, m, clip, byBlock = null, depth = 0) {
    if (e.hidden) return;
    const pn = pen(e, byBlock);
    if (!visible(pn.layer)) return;
    switch (e.type) {
      case 'LINE': { const p = begin(pn); seg(m, clip, e.a, e.b, pg.paths.length); end(p); break; }
      case 'LWPOLYLINE': case 'POLYLINE': {
        if (e.type === 'POLYLINE' && (e.flags & (16 | 64))) break; // a 3-D mesh or a polyface: no plan lines
        const v = e.pts || [];
        if (v.length < 2) break;
        const p = begin(pn);
        const pi = pg.paths.length;
        const nseg = e.closed ? v.length : v.length - 1;
        for (let i = 0; i < nseg; i++) {
          const a = v[i], b = v[(i + 1) % v.length];
          const arc = bulgeArc(a, b, a[2]);
          if (!arc) seg(m, clip, a, b, pi);
          else {
            const bz = arcBeziers(arc.cx, arc.cy, arc.r, arc.a0, arc.a1);
            for (const q of arc.rev ? bz.reverse().map((x) => [x[6], x[7], x[4], x[5], x[2], x[3], x[0], x[1]]) : bz) bez(m, clip, q, pi);
          }
        }
        p.closed = !!e.closed;
        end(p);
        break;
      }
      case 'CIRCLE': { const p = begin(pn); for (const q of arcBeziers(e.c[0], e.c[1], e.r, 0, 2 * Math.PI)) bez(m, clip, q, pg.paths.length); p.closed = true; end(p); break; }
      case 'ARC': { const p = begin(pn); for (const q of arcBeziers(e.c[0], e.c[1], e.r, e.a0 * DEG, e.a1 * DEG)) bez(m, clip, q, pg.paths.length); end(p); break; }
      case 'ELLIPSE': {
        const p = begin(pn);
        const M = [e.major[0], e.major[1], -e.major[1] * e.ratio, e.major[0] * e.ratio, e.c[0], e.c[1]];
        let t0 = e.t0, t1 = e.t1;
        if (t1 <= t0) t1 += 2 * Math.PI;
        const N = Math.max(8, Math.ceil(((t1 - t0) / (2 * Math.PI)) * 48));
        let prev = ap(M, Math.cos(t0), Math.sin(t0));
        for (let k = 1; k <= N; k++) { const t = t0 + ((t1 - t0) * k) / N; const q = ap(M, Math.cos(t), Math.sin(t)); seg(m, clip, prev, q, pg.paths.length); prev = q; }
        end(p);
        break;
      }
      case 'SPLINE': {
        const pts = e.fit?.length >= 2 ? e.fit : e.ctrl;
        if (!pts || pts.length < 2) break;
        const p = begin(pn);
        for (let i = 0; i + 1 < pts.length; i++) seg(m, clip, pts[i], pts[i + 1], pg.paths.length);
        end(p);
        break;
      }
      case 'SOLID': case 'TRACE': {
        const p = begin(pn);
        p.paint = 'f';
        const [a, b, c, d] = e.pts;
        for (const [u, w] of [[a, b], [b, d], [d, c], [c, a]]) seg(m, clip, u, w, pg.paths.length);
        p.closed = true;
        end(p);
        break;
      }
      case 'TEXT': case 'ATTRIB': if (!e.invisible) text(m, clip, e, e.text, pn); break;
      case 'MTEXT': text(m, clip, e, e.text, pn); break;
      case 'LEADER': {
        const v = e.pts || [];
        if (v.length < 2) break;
        const p = begin(pn);
        for (let i = 0; i + 1 < v.length; i++) seg(m, clip, v[i], v[i + 1], pg.paths.length);
        end(p);
        break;
      }
      case 'MULTILEADER': {
        // its leader lines (the arrow's point on to the landing), then its text as MTEXT at its place
        for (const ln of e.leaders || []) {
          const p = begin(pn);
          for (let i = 0; i + 1 < ln.length; i++) seg(m, clip, ln[i], ln[i + 1], pg.paths.length);
          end(p);
        }
        if (e.text && e.p) text(m, clip, { type: 'MTEXT', p: e.p, h: e.h, rot: e.rot, attach: e.attach || 1, w: e.width || 0, style: e.style }, e.text, pn);
        break;
      }
      case 'ACAD_TABLE':
      case 'INSERT': {
        if (depth > 12) break;
        const blk = dxf.blocks.get(e.block);
        if (blk) {
          const inner = { color: pn.aci, trueColor: pn.tc, lineweight: pn.lw, linetype: pn.lt, layer: pn.layer };
          for (let r = 0; r < (e.rows || 1); r++) for (let c = 0; c < (e.cols || 1); c++) {
            // insertion: move the block's base to the origin, scale, turn, then to the insert point (+ array offsets in the turned frame)
            const local = mul(tr(e.p[0], e.p[1]), mul(rot(e.rot || 0), mul(tr(c * (e.dc || 0), r * (e.dr || 0)), mul(sc(e.sx || 1, e.sy || 1), tr(-blk.base[0], -blk.base[1])))));
            const M2 = mul(m, local);
            for (const be of blk.entities) if (be.type !== 'ATTDEF') draw(be, M2, clip, inner, depth + 1);
          }
        }
        for (const a of e.attribs || []) draw(a, m, clip, byBlock, depth + 1);
        break;
      }
      case 'DIMENSION': {
        const blk = dxf.blocks.get(e.block);
        if (blk && depth < 12) for (const be of blk.entities) draw(be, m, clip, { color: pn.aci, trueColor: pn.tc, lineweight: e.lineweight, layer: pn.layer }, depth + 1);
        break;
      }
      case 'HATCH': {
        // a solid fill is drawn as one (its loops together, holes and all); a pattern's lines are left out (its outline
        // is drawn by the lines it was made from)
        if (!e.solid || !e.loops?.length) break;
        const p = begin(pn);
        p.paint = 'f';
        for (const loop of e.loops) for (let i = 0; i < loop.length; i++) seg(m, clip, loop[i], loop[(i + 1) % loop.length], pg.paths.length);
        p.closed = true;
        end(p);
        break;
      }
      default: break;
    }
  }
  return { draw, state };
}

/** Points per paper unit: inches unless the drawing says millimetres ($MEASUREMENT 1, or $INSUNITS 4). */
export function pointsPerUnit(header) {
  if (header?.$MEASUREMENT === 1 || header?.$INSUNITS === 4) return PT_PER_IN / 25.4;
  if (header?.$INSUNITS === 5) return PT_PER_IN / 2.54;          // centimetres
  if (header?.$INSUNITS === 2) return PT_PER_IN * 12;            // feet (a model in feet, paper in feet: rare)
  return PT_PER_IN;
}

/** The model's units in a foot ($INSUNITS: inches unless it says feet, millimetres, centimetres or metres). */
export function unitsPerFoot(header) {
  switch (header?.$INSUNITS) {
    case 2: return 1;
    case 4: return 304.8;
    case 5: return 30.48;
    case 6: return 0.3048;
    default: return header?.$MEASUREMENT === 1 ? 304.8 : 12;
  }
}

/**
 * The paper-space entities of a layout: the active layout's are in ENTITIES (67 = 1, 410 its name; with no 410, the
 * active one's), every other layout's in its own *Paper_SpaceN block.
 */
function layoutEntities(dxf, lay) {
  const blk = [...dxf.blocks.values()].find((b) => b.record && b.record === lay.blockRecord);
  const active = !blk || /^\*Paper_Space$/i.test(blk.name);
  const own = dxf.entities.filter((e) => e.paper === 1 && (e.layout ? e.layout === lay.name : active));
  const fromBlock = blk && !active ? blk.entities : [];
  return [...own, ...fromBlock];
}

/** A clip outline (the entity a viewport is clipped by) as a polygon in paper units. */
function outlineOf(e) {
  if (!e) return null;
  if (e.type === 'CIRCLE') return Array.from({ length: 48 }, (_, k) => [e.c[0] + e.r * Math.cos((k * 2 * Math.PI) / 48), e.c[1] + e.r * Math.sin((k * 2 * Math.PI) / 48)]);
  if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.pts?.length >= 3) {
    const out = [];
    for (let i = 0; i < e.pts.length; i++) {
      const a = e.pts[i], b = e.pts[(i + 1) % e.pts.length];
      out.push([a[0], a[1]]);
      const arc = bulgeArc(a, b, a[2]);
      if (!arc) continue;
      let s = arc.a0, en = arc.a1;
      while (en <= s) en += 2 * Math.PI;
      const n = Math.max(2, Math.ceil((en - s) / (Math.PI / 18)));
      const pts = [];
      for (let k = 1; k < n; k++) { const t = s + ((en - s) * k) / n; pts.push([arc.cx + arc.r * Math.cos(t), arc.cy + arc.r * Math.sin(t)]); }
      out.push(...(arc.rev ? pts.reverse() : pts));
    }
    return out;
  }
  return null;
}

/**
 * The drawing's sheets as pages: one per paper-space layout with anything on it (its order), each the size of its
 * limits when what it holds lies on them, else of what it holds; with none, one page of the model space at 1/8" =
 * 1'-0". -> [{ name, page }]; page.viewports = [{ box (points), poly?, ptPerFt, scale, twist, frozen }]; the drawing's
 * outside references are in `xrefs` of the list ([names]).
 */
export function dxfPages(dxfOrText) {
  const dxf = typeof dxfOrText === 'string' ? parseDxf(dxfOrText) : dxfOrText;
  const ppu = pointsPerUnit(dxf.header);
  const upf = unitsPerFoot(dxf.header);
  const weights = hasWeights(dxf);
  const model = dxf.entities.filter((e) => e.paper !== 1);
  const layerByHandle = new Map([...dxf.layers.values()].filter((L) => L.handle).map((L) => [L.handle, L.name]));
  const out = [];
  const sheets = dxf.layouts.filter((l) => l.name && !/^model$/i.test(l.name));
  // (R12 and older keep no layouts: a drawing whose paper space holds its sheet - its entities marked paper space - has
  // that one sheet, on the paper limits the header gives; a DWG of AutoCAD R11 drew nothing before)
  if (!dxf.layouts.length && dxf.entities.some((e) => e.paper === 1)) {
    const a = dxf.header?.$PLIMMIN, b = dxf.header?.$PLIMMAX;
    sheets.push({ name: 'Paper space', blockRecord: '', limits: Array.isArray(a) && Array.isArray(b) ? [a[0], a[1], b[0], b[1]] : null });
  }
  for (const lay of sheets) {
    const paper = layoutEntities(dxf, lay);
    if (!paper.length) continue;
    const ext = extentsOf(dxf, paper);
    if (!ext) continue;
    const lim = lay.limits;
    const onLimits = lim && lim[2] > lim[0] && lim[3] > lim[1] && ext[0] >= lim[0] - 0.05 * (lim[2] - lim[0]) && ext[2] <= lim[2] + 0.05 * (lim[2] - lim[0]) && ext[1] >= lim[1] - 0.05 * (lim[3] - lim[1]) && ext[3] <= lim[3] + 0.05 * (lim[3] - lim[1]);
    const [x0, y0, x1, y1] = onLimits ? lim : ext;
    const view = [0, 0, (x1 - x0) * ppu, (y1 - y0) * ppu];
    const pg = makePage(out.length + 1, view);
    pg.sheetName = lay.name;
    pg.viewports = [];
    const D = drawer(pg, dxf, { weights });
    const P = mul(sc(ppu, ppu), tr(-x0, -y0));
    const byHandle = new Map(paper.filter((e) => e.handle).map((e) => [e.handle, e]));
    for (const e of paper) {
      if (e.type === 'VIEWPORT') {
        if (e.id === 1 || !e.viewH || e.off) continue;   // the paper's own viewport; a viewport turned off
        const s = e.h / e.viewH;
        // model -> paper: about the view centre, turned by the twist, scaled, to the viewport's centre
        const V = mul(tr(e.c[0], e.c[1]), mul(sc(s, s), mul(rot(-(e.twist || 0)), tr(-e.view[0], -e.view[1]))));
        const M = mul(P, V);
        const c0 = ap(P, e.c[0] - e.w / 2, e.c[1] - e.h / 2), c1 = ap(P, e.c[0] + e.w / 2, e.c[1] + e.h / 2);
        const box = [Math.min(c0[0], c1[0]), Math.min(c0[1], c1[1]), Math.max(c0[0], c1[0]), Math.max(c0[1], c1[1])];
        const outline = e.clipBy ? outlineOf(byHandle.get(e.clipBy)) : null;
        const poly = outline ? outline.map(([x, y]) => ap(P, x, y)) : null;
        const clip = { box, poly };
        const frozen = new Set((e.frozenLayers || []).map((h) => layerByHandle.get(h)).filter(Boolean));
        const ptPerFt = s * ppu * upf;
        pg.viewports.push({ box, ...(poly ? { poly } : {}), ptPerFt, twist: e.twist || 0, frozen: [...frozen] });
        D.state.frozen = frozen.size ? frozen : null;
        for (const me of model) D.draw(me, M, clip);
        D.state.frozen = null;
        continue;
      }
      D.draw(e, P, null);
    }
    out.push({ name: lay.name, page: pg });
  }
  if (!out.length && model.length) {
    const ext = extentsOf(dxf, model);
    if (ext) {
      const k = MODEL_PT_PER_FT / upf; // points per model unit at 1/8" = 1'-0"
      // a margin round the drawing, as a sheet has (a line from one end of the drawing to the other is no sheet's frame)
      const pad = (0.1 * Math.max(ext[2] - ext[0], ext[3] - ext[1]) * k + 36) / k;
      const [x0, y0, x1, y1] = [ext[0] - pad, ext[1] - pad, ext[2] + pad, ext[3] + pad];
      const pg = makePage(1, [0, 0, (x1 - x0) * k, (y1 - y0) * k]);
      pg.sheetName = 'Model';
      pg.viewports = [{ box: pg.view.slice(), ptPerFt: MODEL_PT_PER_FT, twist: 0, frozen: [], model: true }];
      const D = drawer(pg, dxf, { weights });
      const P = mul(sc(k, k), tr(-x0, -y0));
      for (const e of model) D.draw(e, P, null);
      out.push({ name: 'Model', page: pg });
    }
  }
  out.xrefs = [...dxf.blocks.values()].filter((b) => b.xref).map((b) => b.xref);
  out.weights = weights;
  return out;
}

/** The box round what a list of entities draws (inserts by their blocks' points, roughly), in drawing units. */
function extentsOf(dxf, list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } };
  const walk = (e, m, depth) => {
    const L = dxf.layers.get(e.layer);
    if (L && (L.off || L.frozen || L.plot === false)) return;
    switch (e.type) {
      case 'LINE': add(...ap(m, ...e.a)); add(...ap(m, ...e.b)); break;
      case 'LWPOLYLINE': case 'POLYLINE': case 'SOLID': case 'TRACE': for (const p of e.pts || []) add(...ap(m, p[0], p[1])); break;
      case 'CIRCLE': case 'ARC': add(...ap(m, e.c[0] - e.r, e.c[1] - e.r)); add(...ap(m, e.c[0] + e.r, e.c[1] + e.r)); break;
      case 'TEXT': case 'MTEXT': case 'ATTRIB': add(...ap(m, ...e.p)); break;
      case 'LEADER': for (const p of e.pts || []) add(...ap(m, p[0], p[1])); break;
      case 'MULTILEADER': for (const ln of e.leaders || []) for (const p of ln) add(...ap(m, p[0], p[1])); if (e.p) add(...ap(m, ...e.p)); break;
      case 'HATCH': for (const loop of e.loops || []) for (const p of loop) add(...ap(m, p[0], p[1])); break;
      case 'VIEWPORT': if (e.id !== 1 && !e.off) { add(...ap(m, e.c[0] - e.w / 2, e.c[1] - e.h / 2)); add(...ap(m, e.c[0] + e.w / 2, e.c[1] + e.h / 2)); } break;
      case 'ACAD_TABLE':
      case 'INSERT': {
        const blk = dxf.blocks.get(e.block);
        if (!blk || depth > 8) { add(...ap(m, ...e.p)); break; }
        const local = mul(tr(e.p[0], e.p[1]), mul(rot(e.rot || 0), mul(sc(e.sx || 1, e.sy || 1), tr(-blk.base[0], -blk.base[1]))));
        for (const be of blk.entities) walk(be, mul(m, local), depth + 1);
        break;
      }
      default: break;
    }
  };
  for (const e of list) walk(e, [1, 0, 0, 1, 0, 0], 0);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}
