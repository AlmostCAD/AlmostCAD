// Reading the text of a page whatever state its text layer is in (pure). Each font of the page gets a decoder:
//
//   live   the font says what its characters are (a ToUnicode map, or a standard encoding pdf.js reads): pdf.js's own
//   glyph  the text is "dead" - a subset TrueType font with no ToUnicode and a wrong encoding, the way a model's PDF export writes them
//          (every font in such an export). Such a font keeps the original glyph ids, so code -> glyph id (the font's own cmap)
//          -> the glyph's name (the 'post' table when it has names, else the standard Macintosh order every Windows
//          TrueType font starts with) -> the character. Exact, with no OCR. A font in an order of its own (the TrueType
//          Roman fonts, a printer driver's) is read by the shift its own text proves (fontorder.js), worked out over
//          every page the font is on (`orders`, kept by the set: a page read before its font was told is read again)
//   none   neither reads: the page's text is read by OCR (engine/ocr.js) or typed once by the person
//
// A glyph nothing names (past the standard 258, no names in the font) is looked up by the fingerprint of its outline
// in the glyph library (glyphs learned from the fonts installed on this PC, or typed once by the user); still unknown, it
// reads as U+FFFD and its fingerprint is kept so the review screen can ask for it.
import { readFont, simpleCodeToGid } from './truetype.js';
import { STANDARD_MAC_NAMES, STANDARD_MAC_CHARS } from './stdglyphs.js';
import { fontByName } from './pdffonts.js';
import { textScore } from './vocab.js';
import { solveOrder } from './fontorder.js';
import { brokenText, scrambled, wordScore } from './textlayer.js';

export const UNKNOWN = '�';
const STD_BY_NAME = new Map(STANDARD_MAC_NAMES.map((n, i) => [n, STANDARD_MAC_CHARS[i]]));

/** A character a person reads (not a control code, not a private-use or replacement character). */
export const printable = (u) => typeof u === 'string' && u.length > 0 && !/[\u0000-\u001f\u007f-\u009f-�]/.test(u);

/** The character of a glyph name: standard names, uniXXXX, uXXXX(XX); null when the name does not say. */
export function charOfName(n) {
  if (!n) return null;
  if (n === 'space' || n === 'nbspace' || n === 'uni00A0') return ' ';
  if (STD_BY_NAME.has(n)) return STD_BY_NAME.get(n) || null;
  let m = /^uni([0-9A-Fa-f]{4})(?:\.|$)/.exec(n);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  m = /^u([0-9A-Fa-f]{4,6})(?:\.|$)/.exec(n);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  const base = n.split('.')[0];
  return base !== n ? charOfName(base) : null;
}

/** The text a run of glyphs reads in content order (a space where they do not touch), with `decode` per glyph. */
function runText(glyphs, decode) {
  let s = '';
  let prev = null;
  for (const g of glyphs) {
    if (prev) {
      const ex = prev.x + prev.dx * prev.adv, ey = prev.y + prev.dy * prev.adv;
      const gap = Math.hypot(g.x - ex, g.y - ey);
      if (gap > 0.35 * Math.max(prev.size, 1)) s += ' ';
    }
    const c = decode(g);
    s += c == null ? UNKNOWN : c;
    prev = g;
  }
  return s;
}

const GIVE_UP = 20000; // glyphs of a font's text that never told its order: it is read by the Mac order from then on

/**
 * The order of a font that names nothing (fontorder.js), told by its text on every page read so far (`orders`, the
 * set's: Map(key -> { key, k, by, uses, runs, n })). -> { chars } (its own order), null (the Mac order) or
 * { pending: key } (not told yet: read by the Mac order for now).
 */
function orderOf(orders, name, prog, glyphs, gidOf) {
  const key = `${String(name || '').replace(/^[A-Z]{6}\+/, '')}|${prog.numGlyphs}`;
  let e = orders.get(key);
  if (!e) orders.set(key, (e = { key, k: null, by: null, uses: new Map(), runs: [], n: 0 }));
  let prev = null, run = [];
  for (const g of glyphs) {
    const gid = gidOf(g.c);
    if (gid == null) continue;
    if (prev) {
      const ex = prev.x + prev.dx * prev.adv, ey = prev.y + prev.dy * prev.adv;
      if (Math.hypot(g.x - ex, g.y - ey) > 0.35 * Math.max(prev.size, 1)) run.push(null);
    }
    run.push(gid);
    e.uses.set(gid, (e.uses.get(gid) || 0) + 1);
    prev = g;
  }
  if (run.length && e.k == null) { e.runs.push(run); e.n += run.length; }
  const box = (gid) => prog.glyphBox(gid), empty = (gid) => prog.glyphEmpty(gid);
  if (e.k == null && e.n <= GIVE_UP) {
    const s = solveOrder({ uses: e.uses, runs: e.runs, box, empty });
    if (s) { e.k = s.k; e.by = s.by; e.runs = []; }
  }
  if (e.k == null) return e.n > GIVE_UP ? null : { pending: key };
  if (e.k === 0) return null;
  return { k: e.k, by: e.by, chars: solveOrder({ uses: e.uses, box, empty, k: e.k }).chars };
}

/**
 * The decoders of a page's fonts. pg = readPage(...); rawFonts = the page's fonts as the file holds them
 * (openRawFonts(...).pageFonts(i)). opts: { lib: { get(key) -> char } (the glyph library), programs (a Map shared
 * across pages: parsed font programs), orders (a Map shared across pages: the orders of fonts that name nothing) }.
 * -> { [loadedName]: { mode: 'live' | 'glyph' | 'none', name, char(g) -> string | null, key(g) -> fingerprint | null,
 *                      score, glyphs, order ({ k, by }: read by its own order), pending (the key of an order not told
 *                      yet), wrongMap (engine 1.20: its character map does not match its letters - read by its glyphs) } }
 */
export function makeDecoders(pg, rawFonts, { lib = null, programs = new Map(), orders = null } = {}) {
  const byFont = new Map();
  for (const g of pg.glyphs) {
    let list = byFont.get(g.f);
    if (!list) byFont.set(g.f, (list = []));
    list.push(g);
  }
  const out = {};
  for (const [ln, fo] of Object.entries(pg.fonts)) {
    const glyphs = byFont.get(ln) || [];
    const info = fontByName(rawFonts, fo.name);
    const live = (g) => (printable(g.u) ? g.u : g.sp ? ' ' : null);
    let glyph = null, key = () => null, order = null;
    if (info && info.program && info.programKind === 'FontFile2') {
      let prog = programs.get(info);
      if (prog === undefined) { prog = readFont(info.program, { stdNames: STANDARD_MAC_NAMES }); programs.set(info, prog); }
      if (prog) {
        const code2gid = info.cid ? null : simpleCodeToGid(prog);
        const gidOf = (c) => (info.cid ? (info.cidToGid instanceof Uint16Array ? info.cidToGid[c] : c) : code2gid.get(c));
        const named = prog.postFormat === 2 && Array.isArray(prog.postNames);
        // a font with no names: its own order when its text tells one (else the Mac order, below)
        if (!named && !info.toUnicode && prog.hasGlyf && orders && glyphs.length) order = orderOf(orders, fo.name, prog, glyphs, gidOf);
        const own = order?.chars || null;
        glyph = (g) => {
          const gid = gidOf(g.c);
          if (gid == null || gid >= prog.numGlyphs) return null;
          if (named) { const c = charOfName(prog.postNames[gid]); if (c) return c; }
          else if (own) { const c = own.get(gid); if (c != null) return c; }
          else if (gid < 258) { const c = gid === 3 ? ' ' : STANDARD_MAC_CHARS[gid]; if (c) return c; }
          const k = prog.outlineKey(gid);
          const c = (k && lib?.get(k)) || null;
          if (c) g.lib = k; // read through the glyph library (taught or learned): the review lists these too
          return c;
        };
        key = (g) => { const gid = gidOf(g.c); return gid == null ? null : prog.outlineKey(gid); };
      }
    }
    let mode, char, score = 0, wrongMap = false;
    if (info?.toUnicode || !glyph) {
      // the font names its characters (or nothing else can be read): pdf.js's characters; a dead one falls to its glyph
      mode = 'live';
      char = glyph ? (g) => live(g) ?? glyph(g) : live;
      const s = textScore(runText(glyphs, char));
      score = s.score;
      if (!glyph && glyphs.length && s.tokens >= 3 && s.score < 0.15) mode = 'none';
      // (engine 1.20) a character map that is there but does not match the letters drawn - characters that do not belong
      // in text, letters standing for another script or moved (textlayer.js brokenText, docling's checks), or no
      // drawing's words at all - while the font's own glyphs read: read by its glyphs, exact (never OCR what a font names)
      // (judged by its words of four characters or more: textlayer.js wordScore)
      if (glyph && glyphs.length) {
        const layer = runText(glyphs, live);
        if (brokenText(layer) || scrambled(layer)) {
          const own = runText(glyphs, (g) => glyph(g) ?? (g.sp ? ' ' : null));
          const a = wordScore(layer), b = wordScore(own);
          if (!brokenText(own) && b.tokens >= 3 && b.score >= 0.5 && b.score >= a.score + 0.3) {
            mode = 'glyph'; char = (g) => glyph(g) ?? (g.sp ? ' ' : null); score = textScore(own).score; wrongMap = true;
          }
        }
      }
    } else {
      const a = textScore(runText(glyphs, live)), b = textScore(runText(glyphs, glyph));
      // the glyph ids read better (or pdf.js reads control codes): the glyphs; a tie keeps pdf.js's. A font whose own
      // order its text proved reads by its glyphs (the proof is English, more than the drawing words the score knows)
      if (order?.chars || b.score > a.score || (b.score === a.score && glyphs.some((g) => !printable(g.u) && !g.sp))) {
        mode = 'glyph'; char = (g) => glyph(g) ?? (g.sp ? ' ' : null); score = b.score;
      } else {
        mode = 'live'; char = (g) => live(g) ?? glyph(g); score = a.score;
      }
      if (!order?.chars && glyphs.length && Math.max(a.tokens, b.tokens) >= 3 && score < 0.15) mode = 'none';
    }
    out[ln] = { mode, name: fo.name, char, key, score, glyphs: glyphs.length, order: order?.chars ? { k: order.k, by: order.by } : null, pending: order?.pending || null, ...(wrongMap ? { wrongMap: true } : {}) };
  }
  return out;
}

/**
 * Every glyph of a page with its character: g.ch (U+FFFD when unknown), g.key (the outline fingerprint of an unknown);
 * g.lib (its fingerprint) when the glyph library gave the character.
 */
export function decodeGlyphs(pg, decoders) {
  for (const g of pg.glyphs) {
    const d = decoders[g.f];
    const c = d ? d.char(g) : null;
    g.ch = c == null ? UNKNOWN : c;
    if (c == null && d) g.key = d.key(g);
  }
  return pg.glyphs;
}
