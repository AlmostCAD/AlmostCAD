// A page's text layer judged (pure; engine 1.20): a layer that is there but broken, and which way the sheet's text runs.
//
// 1. Broken. Some sets carry a text layer that does not match the letters drawn: a font whose character map gives
//    control, private-use or replacement characters, Latin letters standing for another script (most of them accented),
//    or letters moved (its words with too few vowels) - or, the drawing's way, text that reads as no drawing's words at
//    all (a character map scrambled in capitals: fontdecode.js mode 'none'). The checks on the characters are docling's
//    (docling/utils/text_quality.py, MIT: its notice in src/jdtakeoff/THIRD-PARTY.txt), judged per font on what this
//    engine read (a font read by its own glyphs is exact and never judged; a glyph the glyph library can learn is no
//    junk). A broken font's text is set aside and the places it is drawn are read by OCR (setread.js); a font that only
//    reads as no drawing's words is suspect: its places are read by OCR too, and the OCR's words take its place only
//    when they read plainly better (a title block's names stay). A font that writes no words (a symbol font putting
//    an Ø or a ° into other fonts' text) is never judged.
// 2. Turned. A sheet drawn turned on its page - most of its text, and its sheet number, running up, down or upside
//    down, with no /Rotate turning it back - is read the right way up (pageread.js turnPage). A page with too little
//    text to tell (a scan, text drawn as lines) is told by OCR (ocr.js pickTurn).
//
//   brokenText(text) -> null | 'junk' | 'junk-lines' | 'latin'
//   layerFonts(pg, decoders) -> [{ font, name, inv, why ('junk' | 'junk-lines' | 'latin' | 'none'), broken, glyphs, lines }]
//   textTurn(pg, skip?) -> { turn (0 | 90 | 180 | 270), n, share } | null
import { buildWords } from './words.js';
import { SHEET_NO } from './sheets.js';
import { tokenReads } from './vocab.js';

/**
 * How much of a text reads as a drawing's words, counting only its tokens of four characters or more: a short token
 * always "reads" (vocab.js takes 1 to 3 letters for a mark or a tag's letters), so a character map scrambled in capitals
 * scored as text. -> { score (0..1), tokens }
 */
export function wordScore(text) {
  const toks = String(text || '').split(/[\s,;]+/).map((t) => t.replace(/^[([{"'.,;:]+|[)\]}"'.,;:]+$/g, '')).filter((t) => [...t].length >= 4);
  return toks.length ? { score: toks.filter(tokenReads).length / toks.length, tokens: toks.length } : { score: 0, tokens: 0 };
}

/** A text that reads as no drawing's words: three long tokens or more, under a fifth of them reading. */
export const scrambled = (text) => { const s = wordScore(text); return s.tokens >= 3 && s.score < 0.2; };

// ── docling's checks (text_quality.py), ported ──
const MIN_CHARS = 20; // less text than this is left alone
const JUNK_SHARE = 0.03; // control, U+FFFD or private-use characters in the text
const JUNK_LINE_SHARE = 0.1; // lines with U+FFFD or a control character...
const MIN_JUNK_LINES = 3; // ...and at least this many
const MIN_LATIN_LETTERS = 50; // Latin letters are judged only when there are this many
const ACCENTED_LATIN_SHARE = 0.5; // real text in Latin script stays far below
const MIN_WORD_LETTERS = 200;
const MIN_VOWEL_SHARE = 0.25; // real text in Latin script stays above about 0.3
const WORD_MIN = 3, WORD_MAX = 20; // shorter tokens are math variables; longer ones base64 or hashes
// base vowels, with æ, œ, ø, dotless i and schwa, which have no base letter
const VOWELS = new Set([...'aeiouyæœøıə']);
const GLYPH_PLACEHOLDER = /GLYPH<[^>]*>/g; // a parser's unmapped glyph
// (the drawing's own: Ø and ø are the diameter sign - 8"Ø - not an accented letter)
const DIAMETER = new Set(['Ø', 'ø']);
// (Python's str.splitlines)
const LINE_BREAKS = /\r\n|[\n\r\u000b\u000c\u001c\u001d\u001e\u0085\u2028\u2029]/;

const isSpace = (ch) => /\s/u.test(ch);
/** A control, surrogate, private-use or replacement character. */
const isJunk = (ch) => ch === '�' || /\p{Cs}|\p{Co}/u.test(ch) || (/\p{Cc}/u.test(ch) && !isSpace(ch));
/** A line with U+FFFD or a control character after its first character (private-use is not counted: icon fonts). */
const hasReplacement = (line) => [...line.trimStart()].slice(1).some((ch) => ch === '�' || (/\p{Cc}/u.test(ch) && !isSpace(ch)));
/** The line without a lone junk character at its start (an unmapped bullet; a broken font puts junk inside words). */
function withoutBullet(line) {
  const cs = [...line.trimStart()];
  if (cs.length >= 2 && isJunk(cs[0]) && isSpace(cs[1])) return cs.slice(1).join('');
  if (cs.length === 1 && isJunk(cs[0])) return '';
  return line;
}
const isLatin = (ch) => /\p{L}/u.test(ch) && /\p{Script=Latin}/u.test(ch);
const isLower = (ch) => ch !== ch.toUpperCase() && ch === ch.toLowerCase();

/**
 * Whether the Latin letters stand for another script or were moved: a non-Latin 8-bit font read as Latin-1 gives
 * mostly accented letters; a character map that moves letters leaves few vowels (accented vowels count by their base
 * letter, so no Latin-script language is penalized; only words with a small letter are counted - acronyms and tags
 * are not).
 */
function wrongLatin(text) {
  const t = text.replace(GLYPH_PLACEHOLDER, ' ');
  const latin = [...t].filter(isLatin);
  if (latin.length < MIN_LATIN_LETTERS) return false;
  // 8-bit code pages decode to U+00C0-U+024F; IPA and Vietnamese tones lie above
  const accented = latin.filter((ch) => { const c = ch.codePointAt(0); return c >= 0xc0 && c <= 0x24f && !DIAMETER.has(ch); }).length;
  if (accented >= ACCENTED_LATIN_SHARE * latin.length) return true;
  const words = [];
  for (const tok of t.split(/\s+/)) {
    const letters = [...tok].filter(isLatin);
    if (letters.length >= WORD_MIN && letters.length <= WORD_MAX && letters.some(isLower)) words.push(...letters);
  }
  if (words.length < MIN_WORD_LETTERS) return false;
  const vowels = words.filter((ch) => VOWELS.has(ch.normalize('NFD')[0].toLowerCase())).length;
  return vowels < MIN_VOWEL_SHARE * words.length;
}

/**
 * Whether a text layer does not match the text drawn (docling's is_broken_text_layer): its text, lines joined by
 * newlines. -> why ('junk': control, private-use or replacement characters; 'junk-lines': such characters in many of its
 * lines; 'latin': letters standing for another script or moved), or null - also when unsure (too little text).
 */
export function brokenText(text) {
  const s = String(text || '').trim();
  if ([...s].length < MIN_CHARS) return null;
  const lines = s.split(LINE_BREAKS).map(withoutBullet);
  const chars = lines.flatMap((l) => [...l].filter((ch) => !isSpace(ch)));
  if (!chars.length) return null;
  // a font whose glyphs were mapped to control, private-use or no code points
  if (chars.filter(isJunk).length >= JUNK_SHARE * chars.length) return 'junk';
  // the same in many lines (unmapped ligatures: "publica�on")
  if (lines.filter(hasReplacement).length >= Math.max(MIN_JUNK_LINES, JUNK_LINE_SHARE * lines.length)) return 'junk-lines';
  return wrongLatin(s) ? 'latin' : null;
}

// ── per font, on a page ──

/** A font must write this many words of two characters or more to be judged (a symbol font's Ø or ° is no layer). */
const MIN_WORDS = 3;

/**
 * The fonts of a page whose text layer is broken (or only suspect), each with its glyphs (indices into pg.glyphs) and
 * its lines (buildWords lines: where it is drawn, its baseline's angle). Judged on what was read (decodeGlyphs): a font
 * read by its own glyphs ('glyph' mode) is exact and left alone; a glyph nothing read that the glyph library can learn
 * (it has an outline key) is no junk. Text drawn invisible (a scan's text layer) is judged on its own. pg: readPage's
 * page with its glyphs decoded; decoders: makeDecoders'.
 */
export function layerFonts(pg, decoders) {
  const groups = new Map();
  (pg.glyphs || []).forEach((g, i) => {
    if (!(g.size > 0)) return;
    const k = `${g.f}\u0000${g.inv ? 1 : 0}`;
    let l = groups.get(k);
    if (!l) groups.set(k, (l = []));
    l.push(i);
  });
  const out = [];
  for (const [k, idx] of groups) {
    const [f, inv] = k.split('\u0000');
    const d = decoders?.[f];
    if (!d || d.mode === 'glyph') continue;
    // the text as read: a glyph the library can learn reads as a mark, not as junk
    const gs = idx.map((i) => { const g = pg.glyphs[i]; return { ...g, ch: g.ch === '�' && g.key ? '#' : g.ch }; });
    const { words, lines } = buildWords(gs);
    if (words.filter((w) => [...String(w.t).trim()].length >= 2).length < MIN_WORDS) continue;
    const text = lines.map((l) => l.t).join('\n');
    const why = brokenText(text) || (d.mode === 'none' || scrambled(text) ? 'none' : null);
    if (!why) continue;
    out.push({
      font: f, name: d.name || '', inv: inv === '1', why, broken: why !== 'none', glyphs: idx,
      lines: lines.map((l) => ({ t: l.t, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, size: l.size, ang: l.ang })),
    });
  }
  return out;
}

// ── which way the text runs ──

/** A page needs this many glyphs of text to tell which way it runs. */
const TURN_MIN = 40;

/**
 * Which way a page's text runs, by its glyphs (their baselines: the text matrices, whatever the characters read): the
 * turn (clockwise, as /Rotate turns a page) that reads the sheet left to right. A sheet drawn turned is told by most of
 * its text running one other way (60% or more, three times what runs left to right) and its sheet number with it - a
 * sheet whose biggest sheet number reads left to right is upright, with a schedule or a view drawn sideways on it. Text
 * drawn invisible counts unless set aside as broken (skip: those glyphs). -> { turn, n, share } or null (too little text
 * to tell).
 */
export function textTurn(pg, skip = null) {
  const n = [0, 0, 0, 0];
  const qOf = (g) => {
    const a = (Math.atan2(g.dy, g.dx) * 180) / Math.PI;
    const q = Math.round(a / 90);
    return Math.abs(a - 90 * q) > 10 ? -1 : ((q % 4) + 4) % 4;
  };
  const glyphs = skip?.size ? (pg.glyphs || []).filter((g) => !skip.has(g)) : pg.glyphs || [];
  for (const g of glyphs) {
    if (!(g.size > 0) || g.sp || !String(g.ch ?? g.u ?? '').trim()) continue;
    const q = qOf(g);
    if (q >= 0) n[q]++;
  }
  const total = n[0] + n[1] + n[2] + n[3];
  if (total < TURN_MIN) return null;
  const best = n.indexOf(Math.max(...n));
  const upright = { turn: 0, n: total, share: n[0] / total };
  if (best === 0 || n[best] < 0.6 * total || n[best] < 3 * n[0]) return upright;
  // its sheet number: the biggest word shaped like one (a letter and a digit)
  const { words } = buildWords(glyphs.filter((g) => g.ch && g.ch !== '�'));
  const nums = words.filter((w) => SHEET_NO.test(w.t) && /\d/.test(w.t) && /[A-Z]/.test(w.t)).sort((a, b) => b.size - a.size);
  if (nums.length) {
    const q = qOf({ dx: nums[0].dx, dy: nums[0].dy });
    if (q !== best) return upright;
  }
  return { turn: 90 * best, n: total, share: n[best] / total };
}
