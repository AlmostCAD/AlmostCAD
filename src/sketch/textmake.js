// Making, changing and exploding sketch text (0.113.0, c113s; pure, Node-tested). The Text command, the AI control's
// sketch tools and Explode Text all come here. A text sits in a frame of four construction lines (square corners, its
// sides parallel), so the frame can be dimensioned and constrained like any lines; the letters follow the frame.
import { addPoint, addLine, addCons, addConic, deleteEntities, nid } from './model.js';
import { shapeText, singleFrameSize, placedText, textFrame, STROKE_FONT } from './textshape.js';

const DEG = Math.PI / 180;
export const TEXT_DEFAULTS = Object.freeze({ mode: 'single', text: 'TEXT', family: 'Liberation Sans', bold: false, italic: false, height: 0.25, angle: 0, spacing: 0, align: 'left', valign: 'top', fit: true });

/** What a text entity keeps of the options (values checked and put in range). */
function cleanOpts(o) {
  const mode = o.mode === 'multi' ? 'multi' : 'single';
  const align = ['left', 'center', 'right'].includes(o.align) ? o.align : 'left';
  const valign = ['top', 'middle', 'bottom'].includes(o.valign) ? o.valign : 'top';
  const height = Number(o.height);
  if (!(height > 0)) throw new Error('The text height must be greater than zero');
  const spacing = Number(o.spacing) || 0;
  if (spacing < -50 || spacing > 500) throw new Error('Character spacing is a percent of the height from -50 to 500');
  const text = String(o.text ?? '');
  if (!text.trim()) throw new Error('Type the text first');
  if (text.length > 2000) throw new Error('The text is too long (2000 characters at most)');
  return { mode, text, family: String(o.family || TEXT_DEFAULTS.family), bold: !!o.bold, italic: !!o.italic, height, angle: Number(o.angle) || 0, spacing, align, valign, fit: o.fit !== false };
}

/** The letters laid out: the shape a text entity keeps. fields: the {Name} filler (the words shown for the text). */
function shapeOf(font, o, fields = null) {
  return shapeText(font, { text: shownText(o.text, fields), mode: o.mode, spacing: o.spacing, italicMade: !!font.italicMade });
}

// --- 0.114.0 (round 2) --- a text's {Name} fields: parameter Name's value (a text parameter's words) in the letters
export const FIELD_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/;
/** True when a text's words hold a {Name} field. */
export const hasFields = (text) => FIELD_RE.test(String(text ?? ''));
/** The words a text shows: its own with each {Name} filled in by `fields(text)` (a whole-text filler), else as typed. */
export function shownText(text, fields) {
  const t = String(text ?? '');
  if (!fields || !hasFields(t)) return t;
  const r = fields(t);
  return typeof r === 'string' && r.trim() ? r : t;
}
/** Keeps on the entity the words it was laid out with (only for a text with fields: a parameter change re-lays it). */
function markShown(e, fields) {
  if (hasFields(e.text)) e.shown = shownText(e.text, fields); else delete e.shown;
}
/** True when a text's fields now read other words than the ones its letters were laid out with. */
export function fieldsStale(e, fields) {
  return !!e && e.t === 'text' && hasFields(e.text) && shownText(e.text, fields) !== (e.shown ?? e.text);
}
// --- end 0.114.0 ---

/**
 * A new text. at: the frame's first corner (single line: the start of the text, at the bottom of its frame); corner2:
 * the opposite corner (multi-line). font: fontFor()'s result. hp: the parameter its height is kept in (or none).
 * fields: fills its {Name} fields (shownText).
 * -> the text's id.
 */
export function makeText(sk, opts, font, { hp = null, fields = null } = {}) {
  const o = cleanOpts({ ...TEXT_DEFAULTS, ...opts });
  const shape = shapeOf(font, o, fields);
  const a = o.angle * DEG;
  const X = [Math.cos(a), Math.sin(a)], Y = [-Math.sin(a), Math.cos(a)];
  const at = opts.at || [0, 0];
  let p0 = at, W, H;
  if (o.mode === 'multi') {
    const c2 = opts.corner2;
    if (!c2) throw new Error('A multi-line text needs its frame: two corners');
    const d = [c2[0] - at[0], c2[1] - at[1]];
    const dx = d[0] * X[0] + d[1] * X[1], dy = d[0] * Y[0] + d[1] * Y[1];
    if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) throw new Error('The frame has no width or no height');
    p0 = [at[0] + X[0] * Math.min(0, dx) + Y[0] * Math.min(0, dy), at[1] + X[1] * Math.min(0, dx) + Y[1] * Math.min(0, dy)];
    W = Math.abs(dx); H = Math.abs(dy);
  } else [W, H] = singleFrameSize(shape, o.height);
  const corner = (x, y) => [p0[0] + X[0] * x + Y[0] * y, p0[1] + X[1] * x + Y[1] * y];
  const ids = [corner(0, 0), corner(W, 0), corner(W, H), corner(0, H)].map((p, i) => (i === 0 && opts.atPoint ? opts.atPoint : addPoint(sk, p[0], p[1])));
  const L = ids.map((p, i) => addLine(sk, p, ids[(i + 1) % 4], true));
  addCons(sk, { t: 'perpendicular', a: L[0], b: L[1] });
  addCons(sk, { t: 'parallel', a: L[0], b: L[2] });
  addCons(sk, { t: 'parallel', a: L[1], b: L[3] });
  const id = nid(sk, 'tx');
  sk.ents[id] = {
    t: 'text', mode: o.mode, text: o.text, font: { family: o.family }, bold: o.bold, italic: o.italic, h: o.height,
    angle: o.angle, spacing: o.spacing, align: o.align, valign: o.valign, fit: o.fit,
    p0: ids[0], p1: ids[1], p2: ids[2], p3: ids[3], frame: L, shape, cons: false,
    ...(font.stroke ? { stroke: true } : {}), ...(hp ? { hp } : {}),
  };
  markShown(sk.ents[id], fields);
  return id;
}

/**
 * A text changed: its words, font, style, spacing, alignment, height or angle (a new angle turns the frame about its
 * first corner). font: fontFor()'s result for the text as it now is.
 */
export function updateText(sk, id, opts, font, { fields = null } = {}) {
  const e = sk.ents[id];
  if (!e || e.t !== 'text') throw new Error('No such text');
  const now = { mode: e.mode, text: e.text, family: e.font?.family, bold: e.bold, italic: e.italic, height: e.h, angle: e.angle, spacing: e.spacing, align: e.align, valign: e.valign, fit: e.fit };
  const o = cleanOpts({ ...now, ...opts });
  e.shape = shapeOf(font, o, fields);
  if (font.stroke) e.stroke = true; else delete e.stroke;
  // the turn from where the frame reads now (a Move/Copy may have turned it since)
  const fr0 = textFrame(sk, e);
  const now0 = fr0 ? Math.atan2(fr0.X[1], fr0.X[0]) / DEG : Number(e.angle) || 0;
  const turn = (o.angle - now0) * DEG;
  Object.assign(e, { mode: o.mode, text: o.text, font: { family: o.family }, bold: o.bold, italic: o.italic, h: o.height, angle: o.angle, spacing: o.spacing, align: o.align, valign: o.valign, fit: o.fit });
  markShown(e, fields);
  if (Math.abs(turn) > 1e-12) {
    const c = sk.ents[e.p0];
    const cs = Math.cos(turn), sn = Math.sin(turn);
    for (const k of ['p1', 'p2', 'p3']) {
      const q = sk.ents[e[k]];
      const dx = q.x - c.x, dy = q.y - c.y;
      q.x = c.x + dx * cs - dy * sn; q.y = c.y + dx * sn + dy * cs;
    }
  }
  return id;
}

/** A text's options as the dialog and the AI read them. */
export function textOptions(sk, id) {
  const e = sk.ents[id];
  if (!e || e.t !== 'text') return null;
  const fr = textFrame(sk, e);
  const ang = fr ? Math.round((Math.atan2(fr.X[1], fr.X[0]) / DEG) * 1e6) / 1e6 : e.angle || 0;
  return { mode: e.mode, text: e.text, family: e.font?.family || TEXT_DEFAULTS.family, bold: !!e.bold, italic: !!e.italic, height: e.h, angle: ang, spacing: e.spacing || 0, align: e.align || 'left', valign: e.valign || 'top', fit: e.fit !== false, width: fr?.W, frameHeight: fr?.H, stroke: e.font?.family === STROKE_FONT };
}

/**
 * Explode Text: the letters become sketch curves - straight edges lines, curved edges conic curves (Rho 0.5: the
 * letters' own curves exactly), each letter's outline sharing its corner points; the single-stroke font's strokes
 * lines. The text and its frame go. -> { ids (the new curves), removedParams }.
 */
export function explodeText(sk, id) {
  const e = sk.ents[id];
  if (!e || e.t !== 'text') throw new Error('No such text');
  const pl = placedText(sk, e);
  const out = [];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
  for (const c of pl.contours) {
    const first = addPoint(sk, c.s[0], c.s[1]);
    let prev = first, prevP = c.s;
    c.segs.forEach((g, i) => {
      const last = i === c.segs.length - 1;
      const endId = last && near(g.b, c.s) ? first : addPoint(sk, g.b[0], g.b[1]);
      if (g.t === 'Q') out.push(addConic(sk, prev, endId, addPoint(sk, g.c[0], g.c[1]), 0.5));
      else if (!near(prevP, g.b)) out.push(addLine(sk, prev, endId));
      prev = endId; prevP = g.b;
    });
  }
  for (const s of pl.strokes) {
    let prev = addPoint(sk, s[0][0], s[0][1]);
    for (let i = 1; i < s.length; i++) { const q = addPoint(sk, s[i][0], s[i][1]); out.push(addLine(sk, prev, q)); prev = q; }
  }
  const r = deleteEntities(sk, [id]);
  return { ids: out, removedParams: r.removedParams };
}
