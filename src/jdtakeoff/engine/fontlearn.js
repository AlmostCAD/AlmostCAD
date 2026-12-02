// The glyph library learning from the fonts installed on this PC (pure). A glyph no font of the set names (past the
// standard 258, no 'post' names) is known by its outline's fingerprint; the same font installed here names that glyph
// through its own Unicode cmap. So: the set's font -> the installed file of that font (by the names it gives itself) ->
// every glyph's fingerprint -> the character its cmap gives it.
//
//   fontNameKey('ABCDEF+ArialNarrow-Bold') === fontNameKey('Arial Narrow Bold')   (the names compared)
//   learnGlyphs(keys, fonts) -> { key: char }   keys = the fingerprints still unknown, fonts = [font bytes]
import { readFont } from './truetype.js';
import { STANDARD_MAC_NAMES } from './stdglyphs.js';
import { printable } from './fontdecode.js';

/** A font's name for matching: no subset tag, no style separators, no foundry endings ("MT", "PS", "Std"), lower case. */
export function fontNameKey(name) {
  return String(name || '')
    .replace(/^[A-Z]{6}\+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .replace(/(mt|ps|std|pro)$/, '')
    .replace(/regular$|roman$|book$/, '');
}

/**
 * The installed fonts to read for a set's fonts: candidates [{ path, names }] (fonts:names) whose own names match one
 * of `setFonts` (BaseFont names). -> [path], best first, at most `max`.
 */
export function matchFonts(setFonts, candidates, { max = 6 } = {}) {
  const want = new Set((setFonts || []).map(fontNameKey).filter(Boolean));
  const out = [];
  for (const c of candidates || []) {
    if (!c || !Array.isArray(c.names)) continue;
    if (c.names.some((n) => want.has(fontNameKey(n)))) out.push(c.path);
    if (out.length >= max) break;
  }
  return out;
}

/** The character of each glyph id of a font, from its Unicode cmaps (the lowest code point wins). -> Map(gid -> char) */
function charsOfGlyphs(font) {
  const out = new Map();
  const uni = font.cmaps.filter((c) => (c.platform === 3 && (c.encoding === 1 || c.encoding === 10)) || c.platform === 0);
  for (const c of uni) {
    for (const [code, gid] of c.map) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const ch = String.fromCodePoint(code);
      if (!printable(ch)) continue;
      const had = out.get(gid);
      if (had === undefined || code < had.codePointAt(0)) out.set(gid, ch);
    }
  }
  return out;
}

/**
 * The characters of glyph fingerprints `keys`, read from installed fonts (`fonts`: their bytes). Only fingerprints a
 * font both draws the same way and names through its cmap are learned. -> { key: char }
 */
export function learnGlyphs(keys, fonts) {
  const want = new Set((keys || []).filter(Boolean));
  const out = {};
  if (!want.size) return out;
  for (const bytes of fonts || []) {
    const font = readFont(bytes, { stdNames: STANDARD_MAC_NAMES });
    if (!font || !font.hasGlyf) continue;
    const chars = charsOfGlyphs(font);
    for (const [gid, ch] of chars) {
      const k = font.outlineKey(gid);
      if (k && k !== 'empty' && want.has(k) && !(k in out)) out[k] = ch;
    }
    if (Object.keys(out).length === want.size) break;
  }
  return out;
}
