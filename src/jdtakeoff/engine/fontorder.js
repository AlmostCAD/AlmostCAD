// Fonts that name nothing, in an order of their own (pure). A TrueType font with no glyph names and no Unicode cmap is
// read by the standard Macintosh order (fontdecode.js): every Windows TrueType font starts with it, a model's PDF exports
// keep it. Some fonts do not: the TrueType Roman fonts a drawing program plots and the fonts a PostScript printer driver re-embeds keep
// the Mac order with a glyph or two taken out or put in (the hyphen moved past the accented letters, three glyphs put
// in before the digits...), so the Mac order reads them shifted: "PARTIAL" as "O@QSH@K", "M101" as "O323".
//
// solveOrder finds the shift and reads every glyph the text uses:
//   letters   the shift whose letters read like English (letter pairs, from a table counted over the program's own
//             help text) by a clear margin; the Mac order itself verified this way is left alone
//   digits    with too few letters to tell (a font kept for the sheet number), the one shift whose digits look like
//             digits: 0 6 9 two contours, 8 three, only a 1 narrow
//   the rest  by its shape (a space has no outline; a full stop is a dot on the line, a comma dips under it, a hyphen is
//             a flat stroke half way up, " ' marks at the top, a colon two dots), among the Mac order's marks near the
//             shift; another mark takes the shift of the glyphs either side of it when they agree, else stays unread
// A shift is never guessed: unverified, the Mac order stands (and a glyph it cannot read goes to the glyph library).
import { STANDARD_MAC_CHARS } from './stdglyphs.js';

// ln P(next letter | letter), A..Z and _ (a word's edge), as levels 0..35 of LO + STEP * level
const PAIRS = [
  '0npq5ho6n5orqt0n4spslmmgn3s', // A
  'rka8u666mi6sdgt66rnbr669o6t', // B
  't5i6rd2tl2trndt62njso292d2n', // C
  'm7lmtok2q82g9api2pqkpeiik2w', // D
  'pgopokfai57pmrlmbsrpbllmn4w', // E
  'p44hps44u44rf4sb4qmpl4b9j4v', // F
  'pdfcu5jro55ncqp75spoq55575v', // G
  's62ax224q22g62s62keoia26g2t', // H
  'lirqpnp151hqmvpm1nsugk1h1mm', // I
  'gccwrcccccccccxkccococcccch', // J
  'h95dwgf5q55dfl5555pjp5e5c5w', // K
  'tidpui83t3aqp3rm3hollhb5n3t', // L
  'upfpuf44n449qjsp44ncj474f4u', // M
  'n1nusgt5l1kkdmq957qqnfb1j8v', // N
  'hmlmlqn1lfkpqtoq1toqrnrl76s', // O
  'tbipt3fir33rcdqm3sqom373m3t', // P
  'jfffjffffffffffffkfoyfmfffr', // Q
  'sdkpucj1p1okjnsd4lpqnhe1n1u', // R
  'ofm7s81rq1niigmlh1osmfh1h1w', // S
  'q9ogs00vq6ghb8rf0npol0j6l0v', // T
  'mnrmmbn7s44pqsdr4sst444874s', // U
  'q88by8b8u88888m88af8i888b8q', // V
  'q5abp8dtu55b5psd5nrb5555b5v', // W
  'palarqajqaaaaaatadauaaaafaw', // X
  '6ed9n6i9f66kk8uq69rl66q666x', // Y
  'ldddydddldddddukddddddddddr', // Z
  'sorpnpmmqkmoonqqeostmjodlf0', // _
];
const LO = -11, STEP = 11 / 35;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const lp = (a, b) => LO + STEP * parseInt(PAIRS[a][b], 36);

/** How English a text's letters read: the mean ln P of its letter pairs (words of 2 letters or more) and their count. */
export function letterScore(text) {
  let sum = 0, n = 0;
  for (const w of String(text || '').toUpperCase().split(/[^A-Z]+/)) {
    if (w.length < 2) continue;
    let prev = 26;
    for (const ch of w) { const c = LETTERS.indexOf(ch); sum += lp(prev, c); n++; prev = c; }
    sum += lp(prev, 26); n++;
  }
  return { score: n ? sum / n : 0, n };
}

const KS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
const mac = (gid, k) => (gid + k >= 3 && gid + k < STANDARD_MAC_CHARS.length ? STANDARD_MAC_CHARS[gid + k] || null : null);
const isAlnum = (c) => !!c && /^[A-Za-z0-9]$/.test(c);
const isDigit = (c) => !!c && /^[0-9]$/.test(c);
// the contours a digit has (outline fonts: a ring is two contours)
const DIGIT_NC = { 0: [2], 1: [1], 2: [1], 3: [1], 4: [1, 2], 5: [1], 6: [2], 7: [1], 8: [3], 9: [2] };

/** The kind of mark a glyph's box says it is (h: the cap height): dot comma dash equals top2 top1 colon semicolon other. */
export function shapeOf(b, h) {
  if (!b || !h) return 'other';
  const w = b.x1 - b.x0, ht = b.y1 - b.y0;
  if (b.nc === 0) return 'space';
  if (b.y0 >= 0.45 * h) return b.nc >= 2 && w >= 0.6 * ht ? 'top2' : b.nc === 1 ? 'top1' : 'other';
  if (ht <= 0.22 * h && w <= 0.32 * h && b.y0 >= -0.06 * h && b.y1 <= 0.25 * h) return 'dot';
  if (w <= 0.35 * h && b.y0 < -0.06 * h && b.y1 <= 0.3 * h && ht <= 0.55 * h) return 'comma';
  if (b.nc === 1 && ht <= 0.18 * h && w >= 1.6 * ht && b.y0 >= 0.12 * h && b.y1 <= 0.75 * h) return 'dash';
  if (b.nc === 2 && ht <= 0.55 * h && w >= 1.2 * ht && b.y0 >= 0.1 * h && b.y1 <= 0.8 * h) return 'equals';
  if (b.nc >= 2 && w <= 0.35 * h && b.y1 >= 0.4 * h && b.y1 <= 0.85 * h) return b.y0 >= -0.06 * h ? 'colon' : 'semicolon';
  return 'other';
}
const CLASS_OF = { '.': 'dot', ',': 'comma', '-': 'dash', '=': 'equals', '"': 'top2', '°': 'top2', "'": 'top1', '`': 'top1', ':': 'colon', ';': 'semicolon' };
const classOf = (c) => (c === ' ' ? 'space' : CLASS_OF[c] || 'other');
const CLASS_CHAR = { dot: '.', comma: ',', dash: '-', equals: '=', top2: '"', top1: "'", colon: ':', semicolon: ';', space: ' ' };

/** The text of runs of glyph ids (null: a gap between words) read by the Mac order shifted by k; a blank glyph is a space. */
function textAt(runs, k, empty) {
  let s = '';
  for (const r of runs) {
    for (const gid of r) s += gid == null || empty(gid) ? ' ' : mac(gid, k) || '?';
    s += ' ';
  }
  return s;
}

/** The shift the letters say, when they say it clearly: { k, margin } or null. */
function byLetters(runs, empty) {
  const res = KS.map((k) => ({ k, ...letterScore(textAt(runs, k, empty)) })).sort((a, b) => b.score - a.score);
  const [a, b] = res;
  if (a.n < 24 || a.score < -3.6 || a.score - b.score < 0.5) return null;
  return { k: a.k, margin: a.score - b.score };
}

/** The shift the digits say (their contours, the narrow 1), when exactly one shift fits them all: k or null. */
function byDigits(uses, box) {
  const fit = [];
  for (const k of KS) {
    const ds = [...uses.keys()].map((gid) => ({ gid, d: mac(gid, k), b: box(gid) })).filter((q) => isDigit(q.d) && q.b && q.b.nc > 0);
    if (new Set(ds.map((q) => q.d)).size < 2) continue;
    const width = (q) => q.b.x1 - q.b.x0;
    const others = ds.filter((q) => q.d !== '1').map(width).sort((p, q) => p - q);
    const wide = others.length ? others[others.length >> 1] : 0;
    let bad = 0, strong = 0;
    for (const q of ds) {
      if (!DIGIT_NC[q.d].includes(q.b.nc)) bad++;
      else if (q.b.nc >= 2) strong++;
      if (q.d === '1' && wide && width(q) <= 0.75 * wide) strong++; // a 1 is narrow (unless it stands on a foot)
      else if (q.d !== '1' && wide && width(q) <= 0.5 * wide) bad++; // only a 1 is that narrow
    }
    if (!bad && strong) fit.push(k);
  }
  return fit.length === 1 ? fit[0] : null;
}

/**
 * uses: Map(gid -> count) of the glyphs the text uses; runs: [[gid | null]] the text (null: a gap between words);
 * box(gid) -> { nc, x0, y0, x1, y1 } | null; empty(gid) -> bool; k: a shift found before (the same font on an earlier
 * page) to read the glyphs by.
 * -> null (nothing says yet), { k: 0, by, chars: null } (the Mac order, verified) or { k, by: 'letters' | 'digits' |
 *    'before', chars: Map(gid -> char | null) }
 */
export function solveOrder({ uses, runs = [], box, empty = () => false, k = null }) {
  let by = 'before';
  if (k == null) {
    const L = byLetters(runs, empty);
    if (L) { k = L.k; by = 'letters'; }
    else {
      const D = byDigits(uses, box);
      if (D == null) return null;
      k = D; by = 'digits';
    }
  }
  if (k === 0) return { k: 0, by, chars: null };
  // the cap height: the capitals' and digits' tops
  const tops = [...uses.keys()].filter((gid) => /^[A-Z0-9]$/.test(mac(gid, k) || '')).map((gid) => box(gid)?.y1 || 0).filter((v) => v > 0).sort((a, b) => a - b);
  const H = tops.length ? tops[tops.length >> 1] : 700;
  const chars = new Map();
  const anchor = new Map(); // gid -> its shift, where sure
  const rest = [];
  for (const gid of [...uses.keys()].sort((a, b) => a - b)) {
    if (empty(gid)) { chars.set(gid, ' '); continue; }
    const c = mac(gid, k);
    if (isAlnum(c)) { chars.set(gid, c); anchor.set(gid, k); continue; }
    const cls = shapeOf(box(gid), H);
    if (cls === 'space') { chars.set(gid, ' '); continue; }
    if (cls !== 'other') {
      // a mark of the Mac order near the shift with this shape; else (moved far off) the shape's own mark
      let best = null;
      for (let d = -4; d <= 4; d++) {
        const m = mac(gid, k + d);
        if (m && classOf(m) === cls && (!best || Math.abs(d) < Math.abs(best.d))) best = { m, d };
      }
      if (best) { chars.set(gid, best.m); anchor.set(gid, k + best.d); } else chars.set(gid, CLASS_CHAR[cls]);
      continue;
    }
    rest.push(gid);
  }
  // any other mark: the shift of the sure glyphs either side of it, when they agree and it reads as such a mark there
  const sure = [...anchor.keys()].sort((a, b) => a - b);
  for (const gid of rest) {
    let lo = null, hi = null;
    for (const a of sure) { if (a < gid) lo = a; else if (a > gid && hi == null) hi = a; }
    const ks = [...new Set([lo, hi].filter((a) => a != null).map((a) => anchor.get(a)))];
    const cands = ks.map((kk) => mac(gid, kk)).filter((m) => m && !isAlnum(m) && classOf(m) === 'other');
    chars.set(gid, ks.length === 1 && cands.length === 1 ? cands[0] : null);
  }
  return { k, by, chars };
}
