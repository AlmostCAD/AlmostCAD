// Sketch text (0.113.0, c113s; pure, Node-tested): the letters of a text entity as outlines in the sketch, from a
// TrueType font (src/jdtakeoff/engine/truetype.js reads its glyphs) or from the single-stroke shop font
// (src/sketch/data/strokefont.json, open strokes for marking).
//
// A text entity: { t: 'text', mode: 'single' | 'multi', text, font: { family, style?, path?, stroke? }, bold, italic,
//   align: 'left' | 'center' | 'right', valign: 'top' | 'middle' | 'bottom', angle (degrees, as the frame was set),
//   spacing (percent of the height between letters), fit (multi: shrink the text to its frame), h (height, inches: the
//   height of a capital), hp (the document parameter holding the height), p0..p3 (its frame's corners, counterclockwise
//   from the bottom left as the text reads), frame: [four construction lines], shape }
// `shape` is the text laid out once from its font, in units of the capital's height ({ lines: [{ w, contours: [{ s,
// segs: [{ t: 'L', b } | { t: 'Q', c, b }] }], strokes: [[x, y, ...]] }], desc, pitch, key }): it is saved with the
// sketch, so the text reads the same on a PC without that font, and height, frame and alignment act on it at once.
import STROKE from './data/strokefont.json' with { type: 'json' };

/** Line pitch, in capital heights (baseline to baseline). */
export const LINE_PITCH = 1.6;
const ITALIC_SLANT = 0.21; // a made italic leans like a 12 degree slant
const Q_STEPS = 8;

const r5 = (v) => Math.round(v * 1e5) / 1e5;

/** The single-stroke font's name (the Font list shows it first). */
export const STROKE_FONT = STROKE.name;

/** The glyph id of a character from the font's Unicode cmap (0 when the font has none). */
function gidOf(ttf, ch) {
  const code = ch.codePointAt(0);
  const pref = [(c) => c.platform === 3 && c.encoding === 10, (c) => c.platform === 3 && c.encoding === 1, (c) => c.platform === 0, (c) => c.platform === 3 && c.encoding === 0];
  for (const f of pref) {
    for (const cm of ttf.cmaps.filter(f)) {
      const g = cm.map.get(code) ?? (cm.platform === 3 && cm.encoding === 0 ? cm.map.get(0xf000 + code) : undefined);
      if (g) return g;
    }
  }
  return 0;
}

/** The height of a capital in font units (OS/2's cap height, else the H's box, else 0.7 em). */
function capUnits(ttf) {
  if (ttf.capHeight > 0) return (ttf.capHeight / 1000) * ttf.unitsPerEm;
  const g = gidOf(ttf, 'H');
  const b = g ? ttf.glyphBox(g) : null;
  if (b && b.y1 > 0) return (b.y1 / 1000) * ttf.unitsPerEm;
  return 0.7 * ttf.unitsPerEm;
}

/** A TrueType contour (points on and off the curve) as a start point and line / quadratic segments. */
function contourSegs(pts, X) {
  const n = pts.length;
  if (n < 2) return null;
  // start on a point on the curve (or the middle of two off points)
  let k0 = pts.findIndex((q) => q.on);
  let start;
  if (k0 < 0) { k0 = 0; start = [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2]; } else start = [pts[k0].x, pts[k0].y];
  const segs = [];
  let ctrl = null;
  for (let i = 1; i <= n; i++) {
    const q = pts[(k0 + i) % n];
    const p = [q.x, q.y];
    if (q.on) {
      if (ctrl) { segs.push({ t: 'Q', c: X(ctrl), b: X(p) }); ctrl = null; } else segs.push({ t: 'L', b: X(p) });
    } else if (ctrl) {
      const mid = [(ctrl[0] + p[0]) / 2, (ctrl[1] + p[1]) / 2];
      segs.push({ t: 'Q', c: X(ctrl), b: X(mid) });
      ctrl = p;
    } else ctrl = p;
  }
  if (ctrl) segs.push({ t: 'Q', c: X(ctrl), b: X(start) });
  else if (Math.hypot(segs[segs.length - 1].b[0] - X(start)[0], segs[segs.length - 1].b[1] - X(start)[1]) > 1e-9) segs.push({ t: 'L', b: X(start) });
  // the last segment ends exactly on the start
  const s = X(start);
  segs[segs.length - 1].b = s;
  const out = segs.filter((g, i) => {
    const a = i ? segs[i - 1].b : s;
    return Math.hypot(g.b[0] - a[0], g.b[1] - a[1]) > 1e-7 || (g.t === 'Q' && Math.hypot(g.c[0] - a[0], g.c[1] - a[1]) > 1e-7);
  });
  return out.length >= 2 ? { s, segs: out } : null;
}

/**
 * The text laid out from its font: font = { ttf } (a readFont result; `italicMade`: lean it, the font has no italic of
 * its own) or { stroke: true }. -> shape (see the header), in capital heights.
 */
export function shapeText(font, { text = '', mode = 'single', spacing = 0, italicMade = false } = {}) {
  const rows = (mode === 'multi' ? String(text).split(/\r?\n/) : [String(text).replace(/\r?\n/g, ' ')]);
  const extra = (Number(spacing) || 0) / 100;
  const lines = [];
  if (font?.stroke) {
    const cap = STROKE.cap, gap = STROKE.gap;
    for (const row of rows) {
      let x = 0;
      const strokes = [];
      for (const ch of row) {
        const g = STROKE.glyphs[ch] || STROKE.glyphs[ch.toUpperCase()] || STROKE.glyphs['?'];
        for (const s of g.s) {
          const out = [];
          for (let i = 0; i + 1 < s.length; i += 2) {
            const y = s[i + 1] / cap;
            out.push(r5(x + s[i] / cap + (italicMade ? y * ITALIC_SLANT : 0)), r5(y));
          }
          if (out.length >= 4) strokes.push(out);
        }
        x += (g.w + gap) / cap + extra;
      }
      const w = row.length ? x - gap / cap - extra : 0;
      lines.push({ w: r5(Math.max(0, w)), contours: [], strokes });
    }
    return { lines, desc: 0.25, pitch: LINE_PITCH, stroke: true };
  }
  const ttf = font?.ttf;
  if (!ttf) throw new Error('No font to draw the text with');
  const cu = capUnits(ttf);
  for (const row of rows) {
    let x = 0;
    const contours = [];
    let last = 0;
    for (const ch of row) {
      const g = gidOf(ttf, ch);
      const ox = x;
      const X = (p) => { const y = p[1] / cu; return [r5(ox + p[0] / cu + (italicMade ? y * ITALIC_SLANT : 0)), r5(y)]; };
      for (const c of ttf.glyphContours(g)) {
        const cs = contourSegs(c, X);
        if (cs) contours.push(cs);
      }
      last = (ttf.advances[g] || ttf.unitsPerEm * 0.5) / cu;
      x += last + extra;
    }
    lines.push({ w: r5(row.length ? x - extra : 0), contours, strokes: [] });
  }
  const desc = Math.max(0.1, Math.min(0.6, -(ttf.descender || -0.2 * ttf.unitsPerEm) / cu));
  return { lines, desc: r5(desc), pitch: LINE_PITCH };
}

// ------------------------------------------------------------------ the frame and the letters in the sketch
const P = (sk, id) => { const e = sk.ents[id]; return e ? [e.x, e.y] : null; };

/** The text's frame: { o, X, Y (unit axes as it reads), W, H }. */
export function textFrame(sk, e) {
  const o = P(sk, e.p0), a = P(sk, e.p1), b = P(sk, e.p3);
  if (!o || !a || !b) return null;
  let X = [a[0] - o[0], a[1] - o[1]], Y = [b[0] - o[0], b[1] - o[1]];
  const W = Math.hypot(X[0], X[1]), H = Math.hypot(Y[0], Y[1]);
  const ang = ((e.angle || 0) * Math.PI) / 180;
  X = W > 1e-12 ? [X[0] / W, X[1] / W] : [Math.cos(ang), Math.sin(ang)];
  Y = H > 1e-12 ? [Y[0] / H, Y[1] / H] : [-X[1], X[0]];
  return { o, X, Y, W, H };
}

/** How big a single-line text's frame is: [W, H] for height h. */
export function singleFrameSize(shape, h) {
  const w = shape?.lines?.[0]?.w || 0;
  return [Math.max(w * h, h * 0.25), (1 + (shape?.desc ?? 0.25)) * h];
}

/**
 * Each line's placement in the frame: { k (shrink to fit), rows: [{ x0, y0 }] } in frame inches: the letters of row i
 * are at (x0 + k h x, y0 + k h y) from the frame's corner p0.
 */
export function textArrange(e, fr) {
  const sh = e.shape;
  const h = e.h > 0 ? e.h : 0.25;
  if (!sh?.lines?.length) return { k: 1, rows: [] };
  const n = sh.lines.length, pitch = sh.pitch || LINE_PITCH, desc = sh.desc ?? 0.25;
  if (e.mode !== 'multi') return { k: 1, rows: [{ x0: 0, y0: desc * h }] };
  const maxw = Math.max(...sh.lines.map((l) => l.w), 1e-9);
  const caps = 1 + (n - 1) * pitch;
  let k = 1;
  if (e.fit !== false) k = Math.min(1, fr.W / (maxw * h), fr.H / ((caps + desc) * h));
  if (!(k > 0) || !Number.isFinite(k)) k = 1;
  const hk = h * k;
  let top;
  if (e.valign === 'bottom') top = desc * hk + (n - 1) * pitch * hk;
  else if (e.valign === 'middle') top = (fr.H + caps * hk) / 2 - hk;
  else top = fr.H - hk;
  const rows = sh.lines.map((l, i) => {
    const lw = l.w * hk;
    const x0 = e.align === 'center' ? (fr.W - lw) / 2 : e.align === 'right' ? fr.W - lw : 0;
    return { x0, y0: top - i * pitch * hk };
  });
  return { k, rows };
}

/** The letters in sketch coordinates: { contours: [{ s, segs }], strokes: [[[x, y]...]] } (segs as in the shape). */
export function placedText(sk, e) {
  const fr = textFrame(sk, e);
  const out = { contours: [], strokes: [] };
  if (!fr || !e.shape?.lines) return out;
  const { k, rows } = textArrange(e, fr);
  const hk = (e.h > 0 ? e.h : 0.25) * k;
  e.shape.lines.forEach((line, i) => {
    const r = rows[i];
    if (!r) return;
    const T = (p) => {
      const x = r.x0 + p[0] * hk, y = r.y0 + p[1] * hk;
      return [fr.o[0] + fr.X[0] * x + fr.Y[0] * y, fr.o[1] + fr.X[1] * x + fr.Y[1] * y];
    };
    for (const c of line.contours) out.contours.push({ s: T(c.s), segs: c.segs.map((g) => (g.t === 'Q' ? { t: 'Q', c: T(g.c), b: T(g.b) } : { t: 'L', b: T(g.b) })) });
    for (const s of line.strokes) {
      const pts = [];
      for (let j = 0; j + 1 < s.length; j += 2) pts.push(T([s[j], s[j + 1]]));
      out.strokes.push(pts);
    }
  });
  return out;
}

const quadAt = (a, c, b, t) => [(1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1]];
function quadPts(a, c, b, n = Q_STEPS) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(quadAt(a, c, b, i / n));
  return out;
}

/** Polylines that draw a text (a closed one a contour, an open one a stroke). */
export function textPolylines(sk, id) {
  const e = sk.ents[id];
  if (!e) return [];
  const pl = placedText(sk, e);
  const out = [];
  for (const c of pl.contours) {
    const pts = [c.s];
    let a = c.s;
    for (const g of c.segs) {
      if (g.t === 'Q') pts.push(...quadPts(a, g.c, g.b, 6).slice(1)); else pts.push(g.b);
      a = g.b;
    }
    out.push(pts);
  }
  out.push(...pl.strokes.filter((s) => s.length >= 2));
  return out;
}

/**
 * The text's pieces for the profiles: its straight edges as lines, its curved edges as smooth polylines (the kernel
 * makes each one smooth edge again), each with an id of its own `<text id>_<contour>_<segment>` (the
 * single-stroke font's strokes: lines).
 */
export function textCurves(sk, id) {
  const e = sk.ents[id];
  if (!e) return [];
  const pl = placedText(sk, e);
  const out = [];
  pl.contours.forEach((c, ci) => {
    let a = c.s;
    c.segs.forEach((g, si) => {
      const pid = `${id}_${ci}_${si}`;
      if (g.t === 'Q') out.push({ id: pid, type: 'polyline', pts: quadPts(a, g.c, g.b), closed: false, smooth: true });
      else out.push({ id: pid, type: 'line', a, b: g.b });
      a = g.b;
    });
  });
  pl.strokes.forEach((s, k) => {
    for (let i = 0; i + 1 < s.length; i++) out.push({ id: `${id}_s${k}_${i}`, type: 'line', a: s[i], b: s[i + 1] });
  });
  return out;
}

/** True when a point of the sketch is inside the letters of a text (nonzero winding over its contours). */
export function insideText(sk, e, p) {
  const pl = placedText(sk, e);
  let wind = 0;
  for (const c of pl.contours) {
    const pts = [c.s];
    let a = c.s;
    for (const g of c.segs) { if (g.t === 'Q') pts.push(...quadPts(a, g.c, g.b, 6).slice(1)); else pts.push(g.b); a = g.b; }
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      if (y0 <= p[1]) { if (y1 > p[1] && (x1 - x0) * (p[1] - y0) - (p[0] - x0) * (y1 - y0) > 0) wind++; } else if (y1 <= p[1] && (x1 - x0) * (p[1] - y0) - (p[0] - x0) * (y1 - y0) < 0) wind--;
    }
  }
  return wind !== 0;
}

/**
 * A single-line text's frame follows its letters: the corners p1, p2, p3 put where the text's width and height put
 * them (the frame keeps its corner p0 and its turn). Returns true when a corner moved.
 */
export function fitSingleFrame(sk, e) {
  if (e.mode === 'multi' || !e.shape) return false;
  const fr = textFrame(sk, e);
  if (!fr) return false;
  const [W, H] = singleFrameSize(e.shape, e.h > 0 ? e.h : 0.25);
  if (Math.abs(W - fr.W) < 1e-9 && Math.abs(H - fr.H) < 1e-9) return false;
  const set = (id, x, y) => { const q = sk.ents[id]; if (q) { q.x = x; q.y = y; } };
  const o = fr.o;
  set(e.p1, o[0] + fr.X[0] * W, o[1] + fr.X[1] * W);
  set(e.p3, o[0] + fr.Y[0] * H, o[1] + fr.Y[1] * H);
  set(e.p2, o[0] + fr.X[0] * W + fr.Y[0] * H, o[1] + fr.X[1] * W + fr.Y[1] * H);
  return true;
}

/**
 * (0.113.0) A click on a letter picks the whole text: the profiles of the text a region is a letter of (its ink, not a
 * hole in an o), or null when the region is not one.
 */
export function textProfileGroup(sk, regions, reg) {
  const textOf = (r) => {
    let id = null;
    for (const g of r.outer || []) {
      const m = /^(tx\d+)_/.exec(g.src || '');
      if (!m) return null;
      if (id && id !== m[1]) return null;
      id = m[1];
    }
    return id;
  };
  const id = textOf(reg);
  const e = id && sk.ents[id];
  if (!e || e.t !== 'text' || !insideText(sk, e, reg.sample)) return null;
  return regions.filter((r) => textOf(r) === id && insideText(sk, e, r.sample));
}
