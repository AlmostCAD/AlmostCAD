// OCR for the sheets whose text no font can name (pure; the e-hub batch). Most drawing sets carry their text as text,
// read exactly from the fonts (fontdecode.js) - never OCR'd. Three kinds of sheet do not:
//   scan     a scanned sheet: a picture over most of the page and hardly any text
//   lines    text drawn as strokes (plotted SHX fonts): hardly any glyphs, thousands of short lines; or rows of letters drawn
//            as strokes beside text a font names (the title block live, the drawing's text SHX: strokeText)
//   outlines text drawn as filled glyph outlines: hardly any glyphs, hundreds of small filled shapes
//   dead     text in fonts nothing can name (most of its glyphs unknown, not even by the glyph library)
// For those the page is drawn to a picture and read by Tesseract (tesseract.js, Apache-2.0, run on this PC; its worker,
// core and English data ship with the program: src/jdtakeoff/THIRD-PARTY.txt), once as it lies and once turned a
// quarter (text running up the sheet: duct sizes along a vertical duct). What it reads becomes glyphs in page points,
// the same as decoded text, so the same reading finds the sheet number and title, the schedules, the tags, the sizes and
// the CFM; each glyph keeps how sure Tesseract was (`ocr`, 0..100) and a word under OCR_SURE is a reading to check.
//
//   needsOcr(pg) -> { why: 'scan' | 'lines' | 'outlines' | 'dead' } | null
//   wordsFromTesseract(data, { scale, view, imgH, turned }) -> [{ t, conf, x0, y0, x1, y1, dx, dy }]   page points
//   ocrGlyphs(words, glyphs) -> glyphs to add (words over text that already reads are left out)
//   ocrTiles(W, H) / coreWords(data, tile): a big picture read a tile at a time
//   ocrRegions(pg, words, tables) / ringsOf(pg): the places read again one line each (a ring's inside: a letter drawn in it)

/** A word Tesseract was less sure of than this (percent) is a reading to check. */
export const OCR_SURE = 80;
/** The words a picture gives (wordsFromTesseract, ocrTiles, coreWords, trimSwallowing): readings kept by AlmostTakeoff
 * (ui/ocrcache.js) carry it, so change it with anything those do differently. (2: engine 1.20 - a page whose way up is not
 * known is read at the other quarter turns when it reads poorly as it lies; places carry the turn to read them at.) */
export const OCR_WORDS = 2;
/**
 * A word Tesseract was less sure of than this is not taken as text at all (an empty cell's ruling read as "I", a symbol
 * read as "EE"): it never lands in a label or a value, and where it lies is to check (unsureWords keeps it).
 */
export const OCR_FLOOR = 35;
const ASC = 0.74; // a capital's height in ems (words.js)
const DESC = 0.21;
const DESCENDERS = /[gjpqy,;]/;

/**
 * Text drawn as strokes (SHX fonts plot every letter as a few short lines): the short lines joined where
 * their ends touch into marks; a mark a text's height (3 to 30 points), no wider than it is tall by much, of a few
 * strokes is a letter when it stands in a row of three or more of the same height on the same line, each close to the
 * next, not all alike (text that lies, and text running up the sheet). Diffuser circles (one mark of many strokes),
 * dashed lines (no height, or in a column) and hatching (one mark over and over) do not make rows.
 * -> { letters (in such rows), marks }
 */
export function strokeText(pg) {
  const S = pg.segs || [];
  const idx = [];
  for (let i = 0; i < S.length; i++) { const L = Math.hypot(S[i].x2 - S[i].x1, S[i].y2 - S[i].y1); if (L > 0.05 && L < 12) idx.push(i); }
  if (idx.length < 300) return { letters: 0, marks: 0 };
  const parent = idx.map((_, k) => k);
  const find = (k) => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
  const at = new Map();
  const join = (k, x, y) => {
    const key = `${Math.round(x * 4)},${Math.round(y * 4)}`;
    const o = at.get(key);
    if (o == null) at.set(key, k); else { const a = find(k), b = find(o); if (a !== b) parent[a] = b; }
  };
  idx.forEach((i, k) => { join(k, S[i].x1, S[i].y1); join(k, S[i].x2, S[i].y2); });
  const comps = new Map();
  idx.forEach((i, k) => {
    const r = find(k), s = S[i];
    const c = comps.get(r) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0 };
    c.x0 = Math.min(c.x0, s.x1, s.x2); c.x1 = Math.max(c.x1, s.x1, s.x2); c.y0 = Math.min(c.y0, s.y1, s.y2); c.y1 = Math.max(c.y1, s.y1, s.y2); c.n++;
    comps.set(r, c);
  });
  const marks = [...comps.values()].filter((c) => c.n <= 30);
  // letters in rows, along x (b: [x0, y0, x1, y1, strokes] with y0 the baseline). Letters differ: a row of the same
  // mark over and over (a hatch's slants, a dashed symbol) is not text
  const shape = (b) => `${b[4]}|${Math.round(((b[2] - b[0]) / Math.max(b[3] - b[1], 0.1)) * 3)}`;
  const rows = (boxes) => {
    const L = boxes.filter((b) => { const h = b[3] - b[1], w = b[2] - b[0]; return h >= 3 && h <= 30 && w <= 1.6 * h + 1; }).sort((a, b) => a[1] - b[1]);
    let count = 0;
    for (let i = 0; i < L.length;) {
      let j = i;
      while (j < L.length && L[j][1] - L[i][1] <= 0.6) j++;
      const line = L.slice(i, j).sort((a, b) => (a[3] - a[1]) - (b[3] - b[1]));
      // the same height (within 15%), then along the line
      for (let p = 0; p < line.length;) {
        let q = p;
        const h0 = line[p][3] - line[p][1];
        while (q < line.length && line[q][3] - line[q][1] <= 1.15 * h0) q++;
        const run = line.slice(p, q).sort((a, b) => a[0] - b[0]);
        let n = 1, kinds = new Set([shape(run[0])]);
        for (let k = 1; k <= run.length; k++) {
          const gap = k < run.length ? run[k][0] - run[k - 1][2] : Infinity;
          if (gap <= 1.5 * h0 && gap >= -0.3 * h0) { n++; kinds.add(shape(run[k])); }
          else { if (n >= 3 && kinds.size >= 3) count += n; n = 1; kinds = new Set(k < run.length ? [shape(run[k])] : []); }
        }
        p = q;
      }
      i = j;
    }
    return count;
  };
  const across = rows(marks.map((c) => [c.x0, c.y0, c.x1, c.y1, c.n]));
  const up = rows(marks.map((c) => [c.y0, -c.x1, c.y1, -c.x0, c.n])); // running up the sheet: its baseline is the right side
  return { letters: across + up, marks: marks.length };
}

/** Whether a page's text needs OCR, and why (null: its text reads). */
export function needsOcr(pg) {
  const W = (pg.view[2] - pg.view[0]) || 1, H = (pg.view[3] - pg.view[1]) || 1;
  const readable = pg.glyphs.filter((g) => g.ch && g.ch !== '�' && g.ch.trim()).length;
  const unknown = pg.glyphs.filter((g) => g.ch === '�').length;
  // a picture over half the page or more, and hardly any text
  const imgArea = (pg.images || []).reduce((a, b) => a + Math.max(0, Math.min(b.x1, pg.view[2]) - Math.max(b.x0, pg.view[0])) * Math.max(0, Math.min(b.y1, pg.view[3]) - Math.max(b.y0, pg.view[1])), 0);
  if (imgArea >= 0.5 * W * H && readable < 50) return { why: 'scan' };
  if (readable < 200) {
    const shortSegs = pg.segs.reduce((n, s) => n + (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 6 ? 1 : 0), 0);
    if (shortSegs > 5000) return { why: 'lines' };
    // filled shapes of curves a line of text high: letters drawn as outlines (a word, or a whole line, per shape)
    let small = 0;
    for (const p of pg.paths) {
      if (p.paint !== 'f' && p.paint !== 'b') continue;
      if (!p.nc) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = p.c0; k < p.c0 + p.nc; k++) { const q = pg.curves[k].q; for (let j = 0; j < 8; j += 2) { x0 = Math.min(x0, q[j]); x1 = Math.max(x1, q[j]); y0 = Math.min(y0, q[j + 1]); y1 = Math.max(y1, q[j + 1]); } }
      if (Math.min(x1 - x0, y1 - y0) < 30) small += p.nc;
    }
    if (small > 400) return { why: 'outlines' };
  }
  if (unknown > 30 && unknown > readable) return { why: 'dead' };
  // text drawn as strokes beside text a font names (a PDF plotted from a .dwg: the title block's text live, the drawing's in SHX)
  const st = strokeText(pg);
  if (st.letters >= 300 && st.letters >= 0.5 * readable) return { why: 'lines' };
  return null;
}

/** (engine 1.20) Which way a word read at each quarter turn runs on the page (y up): as it lies, up, upside down, down. */
const QDIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/**
 * A box [x0, y0, x1, y1] in a picture turned q quarters clockwise, back in the picture before it was turned (w x h).
 * (The turned picture's point is (h - y, x) for one quarter, (w - x, h - y) for two, (y, w - x) for three.)
 */
export function unturnBox([x0, y0, x1, y1], q, w, h) {
  if (q === 1) return [y0, h - x1, y1, h - x0];
  if (q === 2) return [w - x1, h - y1, w - x0, h - y0];
  if (q === 3) return [w - y1, x0, w - y0, x1];
  return [x0, y0, x1, y1];
}

/**
 * Tesseract's words -> page points. data: its result (`blocks` asked for); scale: picture pixels per point; view: the
 * page's view box; q: the quarter turns (clockwise) the picture was turned before reading - 1 (turned: true) reads text
 * running up the sheet, 2 upside down, 3 running down (engine 1.20) - with imgW x imgH the page picture's size before
 * turning (imgW only for 2 and 3); at: [left, top] of a tile's own picture in the (turned) picture it was cut from;
 * cut: { left, top, w, h, k } of a region's own picture cut from the page's picture, made k times as big (engine 1.20: a
 * table cell read again enlarged) and turned q quarters on its own (a region is read from a small picture: handing
 * Tesseract the whole page for each costs 25 times as long). Each word runs the way its turn says (dx, dy). Words with
 * no letter or digit are left out.
 */
export function wordsFromTesseract(data, { scale, view, imgH, imgW = 0, turned = false, q = turned ? 1 : 0, at = null, cut = null }) {
  const out = [];
  const [ox, oy] = at || [0, 0];
  const words = (data?.blocks || []).flatMap((b) => (b.paragraphs || []).flatMap((p) => (p.lines || []).flatMap((l) => l.words || [])));
  const [dx, dy] = QDIR[q] || QDIR[0];
  for (const w of words) {
    const t = String(w.text || '').trim();
    if (!t || !w.bbox) continue;
    const conf = Math.max(0, Math.min(100, Number(w.confidence) || 0));
    // a mark with no letter or digit only when OCR is sure of it (a scale's "=", a title's "-"): else it is noise
    if (!/[A-Za-z0-9]/.test(t) && (conf < 60 || !/^[-=/:'".]{1,2}$/.test(t))) continue;
    // where it is in the page's picture (pixels, y down)
    let px;
    if (cut) {
      const k = cut.k || 1;
      const b = unturnBox([w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1], q, cut.w * k, cut.h * k).map((v) => v / k);
      px = [b[0] + cut.left, b[1] + cut.top, b[2] + cut.left, b[3] + cut.top];
    } else px = unturnBox([w.bbox.x0 + ox, w.bbox.y0 + oy, w.bbox.x1 + ox, w.bbox.y1 + oy], q, imgW, imgH);
    out.push({ t, conf, x0: view[0] + px[0] / scale, x1: view[0] + px[2] / scale, y0: view[3] - px[3] / scale, y1: view[3] - px[1] / scale, dx, dy });
  }
  return trimSwallowing(out);
}

// ── (engine 1.20) which way up a page reads, by OCR: after docling's page orientation for RapidOCR (MIT; the notice in
// src/jdtakeoff/THIRD-PARTY.txt) - a page that reads poorly as it lies is read at the other quarter turns, and the first
// turn that reads well with twice the letters OCR is sure of is its way up ──

/** A reading this short tells nothing of its way up. */
const ORIENT_MIN_WORDS = 3;

/** The quarter turn a word was read at (its direction on the page): 0 as it lies, 1 up, 2 upside down, 3 down. */
export const quarterOf = (w) => (w.dy > 0.5 ? 1 : w.dx < -0.5 ? 2 : w.dy < -0.5 ? 3 : 0);

/** The letters and digits of a reading's words OCR is sure of. */
export const sureChars = (words) => words.reduce((a, w) => a + (w.conf >= OCR_SURE ? (String(w.t).match(/[A-Za-z0-9]/g) || []).length : 0), 0);

/** A reading reads well: 3 words or more with a letter or digit, at least half of them sure. */
export function readsWell(words) {
  const al = words.filter((w) => /[A-Za-z0-9]/.test(w.t));
  return al.length >= ORIENT_MIN_WORDS && 2 * al.filter((w) => w.conf >= OCR_SURE).length >= al.length;
}

/**
 * The quarter turn (0..3, clockwise) a page reads upright at, from its words read at each turn (their directions): 0
 * when it reads well as it lies; else the first other turn that reads well with at least twice the letters OCR is sure
 * of as it lies; else 0 (nothing reads: left as it lies).
 */
export function pickTurn(words) {
  const by = [[], [], [], []];
  for (const w of words || []) by[quarterOf(w)].push(w);
  if (readsWell(by[0])) return 0;
  const need = Math.max(1, 2 * sureChars(by[0]));
  for (const q of [1, 2, 3]) if (readsWell(by[q]) && sureChars(by[q]) >= need) return q;
  return 0;
}

/**
 * The turns still to read, once a page has been read as it lies and turned a quarter (its words: words), when its way
 * up is not known: none when it reads well as it lies; the half turn when it reads upright turned a quarter (that frame's
 * own text running up the sheet); else both others.
 */
export function turnsToRead(words) {
  const by0 = (words || []).filter((w) => quarterOf(w) === 0);
  if (readsWell(by0)) return [];
  return pickTurn(words) === 1 ? [2] : [2, 3];
}

/**
 * The words of a reading in the page turned `turn` quarters upright (pageread.js turnPage's matrix D): only those read
 * at that turn (now left to right) and the next (now running up the sheet) - the two readings of an upright sheet.
 */
export function turnWords(words, turn, D) {
  const keep = (words || []).filter((w) => { const q = quarterOf(w); return q === turn || q === (turn + 1) % 4; });
  if (!D) return keep;
  const P = (x, y) => [D[0] * x + D[2] * y + D[4], D[1] * x + D[3] * y + D[5]];
  return keep.map((w) => {
    const pts = [P(w.x0, w.y0), P(w.x1, w.y1)];
    const dx = D[0] * w.dx + D[2] * w.dy, dy = D[1] * w.dx + D[3] * w.dy;
    return { ...w, x0: Math.min(pts[0][0], pts[1][0]), x1: Math.max(pts[0][0], pts[1][0]), y0: Math.min(pts[0][1], pts[1][1]), y1: Math.max(pts[0][1], pts[1][1]), dx: Math.round(dx), dy: Math.round(dy) };
  });
}

/**
 * A big page picture cut into tiles to read one at a time (Tesseract's time grows far faster than the words a picture
 * holds: a sheet of 5,400 words took 16 minutes as one picture). Each tile overlaps its neighbors by `overlap` pixels
 * (a word on a seam is whole in one of them); its core - the part it alone answers for - does not: a word belongs to
 * the tile whose core holds its middle (coreWords). -> [{ x0, y0, x1, y1, core: [x0, y0, x1, y1] }] in the picture's
 * pixels.
 */
export function ocrTiles(W, H, { tile = 1600, overlap = 160 } = {}) {
  const nx = Math.max(1, Math.round(W / tile)), ny = Math.max(1, Math.round(H / tile));
  const xs = Array.from({ length: nx + 1 }, (_, i) => Math.round((i * W) / nx));
  const ys = Array.from({ length: ny + 1 }, (_, j) => Math.round((j * H) / ny));
  const out = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const core = [xs[i], ys[j], xs[i + 1], ys[j + 1]];
      out.push({ x0: Math.max(0, core[0] - overlap), y0: Math.max(0, core[1] - overlap), x1: Math.min(W, core[2] + overlap), y1: Math.min(H, core[3] + overlap), core });
    }
  }
  return out;
}

/** Tesseract's reading of a tile (in the tile's own pixels) with only the words whose middle lies in its core. */
export function coreWords(data, tile) {
  const c0 = tile.core[0] - tile.x0, c1 = tile.core[1] - tile.y0, c2 = tile.core[2] - tile.x0, c3 = tile.core[3] - tile.y0;
  const keep = (w) => {
    if (!w?.bbox) return false;
    const mx = (w.bbox.x0 + w.bbox.x1) / 2, my = (w.bbox.y0 + w.bbox.y1) / 2;
    return mx >= c0 && mx < c2 && my >= c1 && my < c3;
  };
  return { blocks: (data?.blocks || []).map((b) => ({ ...b, paragraphs: (b.paragraphs || []).map((p) => ({ ...p, lines: (p.lines || []).map((l) => ({ ...l, words: (l.words || []).filter(keep) })) })) })) };
}

/**
 * Tesseract sometimes gives a line's first word the whole line's box ("24" boxed over "24 x 24", with "x" and "24" as
 * words of their own inside it): such a box ends where the next word of its line starts, so the words after it are not
 * taken for two readings of one place. Pure.
 */
export function trimSwallowing(words) {
  return words.map((w) => {
    const a0 = w.dy ? w.y0 : w.x0, a1 = w.dy ? w.y1 : w.x1;
    const c0 = w.dy ? w.x0 : w.y0, c1 = w.dy ? w.x1 : w.y1;
    let cut = Infinity;
    for (const o of words) {
      if (o === w || o.dy !== w.dy) continue;
      const b0 = w.dy ? o.y0 : o.x0, b1 = w.dy ? o.y1 : o.x1;
      const m = w.dy ? (o.x0 + o.x1) / 2 : (o.y0 + o.y1) / 2;
      // a word starting inside this one, after its start, on its line
      if (b0 > a0 + 0.5 && b0 < a1 && b1 <= a1 + 1 && m > c0 && m < c1) cut = Math.min(cut, b0);
    }
    if (!Number.isFinite(cut)) return w;
    const end = Math.max(a0 + 0.5, cut - 0.5);
    return w.dy ? { ...w, y1: end } : { ...w, x1: end };
  });
}

/** How sure a word is at most when its box is far wider than its letters: Tesseract lost some of what it covers. */
export const LOST_CONF = 40;

/**
 * Words whose box is much longer than their letters can be ("24" over the whole of "24 x 24": Tesseract kept one token
 * of three) are marked `lost` and made unsure (at most LOST_CONF): a reading to check, never a confident one, and a place
 * to read again on its own (ocrRegions). -> new word objects. Pure.
 */
export function markLostTokens(words) {
  return words.map((w) => {
    const along = w.dy ? w.y1 - w.y0 : w.x1 - w.x0;
    const across = w.dy ? w.x1 - w.x0 : w.y1 - w.y0;
    const n = [...w.t].length;
    // a capital or digit is about 0.75 of its cap height wide (narrow ones less); a gap of one letter allowed
    if (!(across > 0) || along <= 1.6 * n * 0.75 * across + across) return w;
    return { ...w, conf: Math.min(w.conf, LOST_CONF), lost: true };
  });
}

/** Two boxes overlap at all. */
const touches = (a, b) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);

/**
 * What OCR leaves unsure on a page: the words under OCR_SURE that stayed, and each `lost` word whose place no sure word
 * of the second reading covers (its tokens may be gone from the cell even when another word won the place). Pure.
 */
export function unsureWords(kept, lost, second) {
  const out = kept.filter((w) => w.conf < OCR_SURE);
  for (const L of lost) {
    if (out.includes(L)) continue;
    if (second.some((w) => w.conf >= OCR_SURE && touches(w, L) && w.x0 <= L.x0 + 2 && w.x1 >= L.x0)) {
      // re-read from its start: covered only if the sure words reach across it
      const cover = second.filter((w) => w.conf >= OCR_SURE && touches(w, L));
      const lo = Math.min(...cover.map((w) => (L.dy ? w.y0 : w.x0))), hi = Math.max(...cover.map((w) => (L.dy ? w.y1 : w.x1)));
      if (lo <= (L.dy ? L.y0 : L.x0) + 3 && hi >= (L.dy ? L.y1 : L.x1) - 3) continue;
    }
    out.push(L);
  }
  return out;
}

/**
 * Places where a word is expected and the page-wide reading may have missed it or misread it: every tag's diamond, every
 * word that lost tokens or that it was unsure of, and every table cell with nothing in it (a lone letter or number beside
 * the ruling is what a page-wide reading gets wrong; a ring in the cell: its inside). The reader reads each as one line of text; of two readings of one
 * place the surer stays (dedupeWords). -> [[x0, y0, x1, y1, q?]] in page points (at most `max`); q (engine 1.20): the
 * quarter turn to read the place at - a word read running up the sheet is read again turned the same way. (engine 1.20) A
 * piece of a word cut at a table's rule is not read again on its own: its cell is (cellPlaces); cells: a list given is
 * told the empty cells of tables read ({ box, cell, ri: its index in the list returned }).
 */
export function ocrRegions(pg, words, tables = [], { max = 1500, cells = null } = {}) {
  const has = (b) => words.some((w) => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3]; });
  const out = [];
  // diamonds: four 45-degree sides, 4 to 20 points across, their corners shared
  const key = (x, y) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const ends = new Set();
  const diag = [];
  for (const s of pg.segs) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const r = Math.abs(dx);
    if (r < 3 || r > 20 || Math.abs(Math.abs(dy) - r) > 0.3) continue;
    ends.add(key(s.x1, s.y1)); ends.add(key(s.x2, s.y2));
    diag.push(s);
  }
  const seen = new Set();
  for (const s of diag) {
    // as the side from the left corner L down to the bottom corner B
    const [L, B] = s.x1 < s.x2 ? [[s.x1, s.y1], [s.x2, s.y2]] : [[s.x2, s.y2], [s.x1, s.y1]];
    if (!(B[1] < L[1])) continue;
    const r = B[0] - L[0];
    if (!ends.has(key(L[0] + 2 * r, L[1])) || !ends.has(key(L[0] + r, L[1] + r))) continue;
    const k = key(L[0] + r, L[1]);
    if (seen.has(k)) continue;
    seen.add(k);
    // (always read on its own: a lone letter beside the diamond's sides is what a page-wide reading gets wrong)
    out.push([L[0] + r * 0.3, L[1] - r * 0.7, L[0] + r * 1.7, L[1] + r * 0.7]);
  }
  // a word that lost some of its tokens (markLostTokens): read again on its own
  // and a short word it was unsure of ("Cc" for a tag "C"): a line of its own often reads it surely
  for (const w of words) {
    if (!w.lost && !(w.conf < OCR_SURE && [...w.t].length <= 6)) continue;
    if (w.cut) continue; // (engine 1.20: a piece of a word cut at a table's rule - its cell is read: cellPlaces)
    const pad = Math.max(1, Math.min(w.x1 - w.x0, w.y1 - w.y0) * 0.4);
    const q = quarterOf(w);
    out.push(q ? [w.x0 - pad, w.y0 - pad, w.x1 + pad, w.y1 + pad, q] : [w.x0 - pad, w.y0 - pad, w.x1 + pad, w.y1 + pad]);
  }
  // (round 9) a letter in a ring in a table's cell - a control schedule's symbols, T and HT drawn in circles: the ring's
  // inside read on its own (the cell or the whole ring reads back "(7)"; the inside "T" 85% sure). A cell holding a ring is
  // read only there
  const rings = tables.length ? ringsOf(pg) : [];
  for (const tb of tables) {
    for (const c of tb.cells || []) {
      if (c.text) continue;
      const inCell = rings.filter((g) => g.cx - g.r >= c.x0 - 1 && g.cx + g.r <= c.x1 + 1 && g.cy - g.r >= c.y0 - 1 && g.cy + g.r <= c.y1 + 1);
      if (inCell.length) {
        for (const g of inCell) { const k = RING_INSIDE * g.r, b = [g.cx - k, g.cy - k, g.cx + k, g.cy + k]; if (!has(b)) out.push(b); }
        continue;
      }
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      if (h < 6 || h > 40 || w < 6 || w > 320) continue;
      const b = [c.x0 + 1, c.y0 + 1, c.x1 - 1, c.y1 - 1];
      if (!has(b)) { out.push(b); if (isTable(tb)) cells?.push({ box: b, cell: c, ri: out.length - 1 }); }
    }
  }
  return out.slice(0, max);
}

// ── (engine 1.20) a table's cells read by OCR: after docling's table tokens (MIT; the notice in src/jdtakeoff/THIRD-PARTY.txt):
// the finest reading of a cell's text is the one kept. The page-wide reading joins tight cells across their rule (the rule
// read as a letter: "CFM|SERVICE") and lands a cell's text in its neighbour; a cell read on its own reads it right ──


/**
 * A table to cut words in: two rows and two columns at least, 36 points wide and 16 tall at least, its rows and columns
 * 6 points or more on average - a letter's strokes are no table (a scan's "0" boxed by its sides read as rules; the
 * strokes of an "E" written in lines).
 */
const isTable = (tb) => tb.nRows >= 2 && tb.nCols >= 2 && tb.x1 - tb.x0 >= 36 && tb.y1 - tb.y0 >= 16 && (tb.x1 - tb.x0) / tb.nCols >= 6 && (tb.y1 - tb.y0) / tb.nRows >= 6;

/** The cell of a table holding a point (its middle), or null. */
function cellAt(tb, x, y) {
  if (x < tb.x0 || x > tb.x1 || y < tb.y0 || y > tb.y1) return null;
  let c = 0;
  while (c < tb.nCols - 1 && x > tb.colX[c + 1]) c++;
  let r = 0;
  while (r < tb.nRows - 1 && y < tb.rowY[r + 1]) r++;
  const i = tb.grid[r]?.[c];
  return i >= 0 ? tb.cells[i] : null;
}

/**
 * A table's words as its cells hold them: each word read across the page that crosses a rule between two cells is cut
 * there ("CFM|SERVICE" -> "CFM", "SERVICE"), and a "|" in a table's word is a rule read as a letter - dropped, the word
 * cut there ("|ACME" -> "ACME"), each piece kept with its share of the box (letters an equal share of it, as ocrGlyphs
 * places them). Any other letter at a rule is only cut there: the cell read on its own says what it was. A word lying
 * within one cell but over its edge by less than a letter is kept inside it. -> { words, cells: the cells a cut word
 * touched (to read on their own) }. Text that lies (dx 1) only; words outside every table are as they were.
 */
export function cutAtRules(words, tables) {
  const out = [], touched = new Set();
  const real = (tables || []).filter(isTable);
  for (const w of words || []) {
    const my = (w.y0 + w.y1) / 2;
    const tb = w.dx === 1 && !w.dy ? real.find((t) => my > t.y0 && my < t.y1 && w.x1 > t.x0 && w.x0 < t.x1) : null;
    if (!tb) { out.push(w); continue; }
    const chars = [...w.t];
    const adv = (w.x1 - w.x0) / Math.max(1, chars.length);
    const cuts = new Set(), drop = new Set();
    // a "|": a rule read as a letter (no schedule writes one)
    chars.forEach((ch, i) => { if (ch === '|') { drop.add(i); cuts.add(i); cuts.add(i + 1); } });
    // the table's column rules across the word, where no "|" was read on them
    for (const xr of tb.colX.filter((x) => x > w.x0 + 0.5 * adv && x < w.x1 - 0.5 * adv)) {
      const k = (xr - w.x0) / adv; // where the rule falls along the word, in letters
      if (![...drop].some((i) => Math.abs(i + 0.5 - k) <= 1.5)) cuts.add(Math.round(k));
    }
    if (!cuts.size) { out.push(clipToCell(w, tb)); continue; }
    // the pieces between the cuts, without the rule's "|"
    const bounds = [0, ...[...cuts].filter((c) => c > 0 && c < chars.length).sort((a, b) => a - b), chars.length];
    for (let j = 0; j + 1 < bounds.length; j++) {
      const idx = [];
      for (let i = bounds[j]; i < bounds[j + 1]; i++) if (!drop.has(i)) idx.push(i);
      const t = idx.map((i) => chars[i]).join('');
      if (!idx.length || (!/[A-Za-z0-9]/.test(t) && !/^[-=/:'".]{1,2}$/.test(t))) continue;
      const piece = { ...w, t, x0: w.x0 + idx[0] * adv, x1: w.x0 + (idx[idx.length - 1] + 1) * adv, cut: true };
      out.push(piece);
      const c = cellAt(tb, (piece.x0 + piece.x1) / 2, my);
      if (c) touched.add(c);
    }
  }
  return { words: out, cells: [...touched] };
}

/** A word over its cell's edge a little (less than a letter, its middle well inside): kept inside the cell. */
function clipToCell(w, tb) {
  const c = cellAt(tb, (w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2);
  if (!c) return w;
  const n = Math.max(1, [...w.t].length), adv = (w.x1 - w.x0) / n;
  const x0 = w.x0 < c.x0 && c.x0 - w.x0 < adv ? c.x0 + 0.2 : w.x0, x1 = w.x1 > c.x1 && w.x1 - c.x1 < adv ? c.x1 - 0.2 : w.x1;
  return x0 === w.x0 && x1 === w.x1 ? w : { ...w, x0, x1 };
}

/**
 * The cells of a page's tables to read on their own: the cells a word read across the page was cut in (cutAtRules) -
 * their own reading is finer than the cut word's pieces - and the cells holding a word OCR was unsure of or that lost
 * tokens: one more reading of its place, weighed against the others (ocrRegions reads a short one again padded: "180"
 * 73% sure read "190" 96% there; its cell "130" 82%). (Empty cells are read by ocrRegions.) -> [{ box: [x0, y0, x1, y1]
 * (1 point inside the cell's rules), cell }]
 */
export function cellPlaces(words, tables, cut = []) {
  const out = new Map();
  const add = (c) => { if (c && !out.has(c)) out.set(c, { box: [c.x0 + 1, c.y0 + 1, c.x1 - 1, c.y1 - 1], cell: c }); };
  for (const c of cut) add(c);
  for (const w of words || []) {
    if (!(w.conf < OCR_SURE || w.lost) || w.dy) continue;
    for (const tb of (tables || []).filter(isTable)) add(cellAt(tb, (w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2));
  }
  // (cells too small to hold a line of text, or too big to be one, are left as they were)
  return [...out.values()].filter(({ cell: c }) => c.y1 - c.y0 >= 6 && c.y1 - c.y0 <= 40 && c.x1 - c.x0 >= 6 && c.x1 - c.x0 <= 320);
}

/** A word's middle inside a box (a point's room round it). */
const midIn = (w, b) => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return cx >= b[0] - 1 && cx <= b[2] + 1 && cy >= b[1] - 1 && cy <= b[3] + 1; };

/**
 * The words a place read (a place: { box, ri } - ri its index among the regions read): those the reader says it read
 * (their `ri`), or, from a reader that does not say, those whose middle is in it.
 */
export function placeWords(p, words) {
  return (words || []).filter((w) => (w.ri != null ? w.ri === p.ri : midIn(w, p.box)));
}

/**
 * In a cell read on its own its reading stands in place of the pieces of words cut at its rules (docling's table tokens:
 * a coarser reading is dropped where a finer one covers it); a whole word read across the page stays, to be weighed
 * against the cell's reading as any two readings of a place are (dedupeWords: the surer stays). places: cellPlaces' (and
 * the empty cells read), each with its `ri`; own: the words read in those places. A place that read nothing keeps the
 * pieces. -> the page-wide words that stay
 */
export function finestInCells(words, places, own) {
  const read = places.filter((p) => placeWords(p, own).some((w) => /[A-Za-z0-9]/.test(w.t)));
  return (words || []).filter((w) => !w.cut || !read.some((p) => midIn(w, p.box)));
}

/** How sure a place's reading is: its least sure word (0 when it read nothing). */
export const placeConf = (ws) => (ws.length ? Math.min(...ws.map((w) => w.conf)) : 0);

/** Half the side of the square read inside a ring, in radii (its corners stay off the ring's line, 0.62 * sqrt 2 < 0.9). */
const RING_INSIDE = 0.62;

/**
 * Rings with something drawn inside: a path of curves alone (a circle drawn as four or more Béziers, its ends meeting),
 * about as wide as it is tall, 8 to 40 points across, every curve's ends and middle at its radius (a circle, not a rounded
 * box), and a stroke, glyph or another path's curve inside its inner square (a letter drawn in it). -> [{ cx, cy, r }]
 */
export function ringsOf(pg) {
  const S = pg.segs || [], Cv = pg.curves || [], P = pg.paths || [];
  const bez = (q, t) => { const u = 1 - t; return [u * u * u * q[0] + 3 * u * u * t * q[2] + 3 * u * t * t * q[4] + t * t * t * q[6], u * u * u * q[1] + 3 * u * u * t * q[3] + 3 * u * t * t * q[5] + t * t * t * q[7]]; };
  const found = [];
  P.forEach((p, pi) => {
    if (!p.nc || p.n || p.nc < 4 || p.nc > 8) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = p.c0; k < p.c0 + p.nc; k++) { const q = Cv[k].q; for (let j = 0; j < 8; j += 2) { x0 = Math.min(x0, q[j]); x1 = Math.max(x1, q[j]); y0 = Math.min(y0, q[j + 1]); y1 = Math.max(y1, q[j + 1]); } }
    const w = x1 - x0, h = y1 - y0;
    if (w < 8 || w > 40 || Math.abs(w - h) > 0.15 * Math.max(w, h)) return;
    const qa = Cv[p.c0].q, qe = Cv[p.c0 + p.nc - 1].q;
    if (Math.hypot(qa[0] - qe[6], qa[1] - qe[7]) > 0.05 * w) return;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = (w + h) / 4;
    for (let k = p.c0; k < p.c0 + p.nc; k++) {
      for (const t of [0, 0.5, 1]) { const [x, y] = bez(Cv[k].q, t); if (Math.abs(Math.hypot(x - cx, y - cy) - r) > 0.1 * r) return; }
    }
    found.push({ cx, cy, r, pi });
  });
  if (!found.length) return [];
  return found.filter(({ cx, cy, r, pi }) => {
    const k = RING_INSIDE * r;
    const inside = (x, y) => Math.abs(x - cx) <= k && Math.abs(y - cy) <= k;
    if (S.some((s) => inside(s.x1, s.y1) && inside(s.x2, s.y2))) return true;
    if ((pg.glyphs || []).some((g) => g.ch && g.ch.trim() && inside(g.x, g.y))) return true;
    return Cv.some((c) => c.p !== pi && inside(c.q[0], c.q[1]) && inside(c.q[6], c.q[7]));
  }).map(({ cx, cy, r }) => ({ cx, cy, r }));
}

/**
 * A word read in a region of its own often comes back as big as the region (the diamond's sides or the cell's ruling
 * taken in): such a word gets the page's usual letter height, centred where it was. words: the region reading; others:
 * the page-wide reading (its usual height). Pure.
 */
export function fitToRegions(words, regions, others = []) {
  const hs = others.filter((w) => /[A-Za-z0-9]/.test(w.t)).map((w) => (w.dy ? w.x1 - w.x0 : w.y1 - w.y0)).sort((a, b) => a - b);
  const usual = hs.length ? hs[hs.length >> 1] : null;
  return words.map((w) => {
    const r = regions.find((b) => w.x0 >= b[0] - 1 && w.x1 <= b[2] + 1 && w.y0 >= b[1] - 1 && w.y1 <= b[3] + 1);
    // (across its baseline: a word read running up the sheet is as tall as it is wide on the page - engine 1.20)
    const h = w.dy ? w.x1 - w.x0 : w.y1 - w.y0;
    if (!r || !usual || h < 0.85 * (w.dy ? r[2] - r[0] : r[3] - r[1]) || usual >= h) return w;
    if (w.dy) { const cx = (w.x0 + w.x1) / 2; return { ...w, x0: cx - usual / 2, x1: cx + usual / 2 }; }
    const cy = (w.y0 + w.y1) / 2;
    return { ...w, y0: cy - usual / 2, y1: cy + usual / 2 };
  });
}

/** Two boxes overlap by more than a third of the smaller. */
function overlaps(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return false;
  const area = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);
  return w * h > Math.min(area(a), area(b)) / 3;
}

/**
 * One reading per place: of two words on the same spot (the straight pass and the turned one) the surer one stays. A
 * piece of a word - lying mostly inside a word at least twice its size with more letters and digits - is no reading of
 * that place at all, however sure, when that word is credible: read the other way and 60% sure or more (round 7: a
 * sheet's big "M701" lost to "=", its M read sideways by the turned pass, 95% sure: the sheet had no number), or read
 * the same way and sure (OCR_SURE: "M901", 91%, lost to its "0" read again on its own). A junk word read across a block
 * of text swallows nothing: it is not credible; nor does an unsure word keep the pieces a second reading made of it.
 */
export function dedupeWords(words) {
  const area = (r) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
  const alnum = (w) => (String(w.t).match(/[A-Za-z0-9]/g) || []).length;
  const inside = (a, b) => {
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return w > 0 && h > 0 && w * h >= 0.7 * area(a);
  };
  const piece = (w) => words.some((o) => o !== w && o.conf >= (!o.dy !== !w.dy ? 60 : OCR_SURE) && alnum(o) > alnum(w) && area(o) >= 2 * area(w) && inside(w, o));
  const sorted = words.filter((w) => !piece(w)).sort((a, b) => b.conf - a.conf);
  const kept = [];
  for (const w of sorted) if (!kept.some((k) => overlaps(k, w))) kept.push(w);
  return kept;
}

/**
 * Glyphs for OCR words (each letter its share of the word along its baseline), skipping a word over text the page's
 * own glyphs already read. Each glyph: { c: 0, f: 'OCR', u, ch, x, y, dx, dy, size, adv, sp: false, ocr: conf }.
 */
/**
 * (0.68.0) Text drawn as strokes, once OCR has read it, is text - not drawing: the strokes of each word OCR is sure of
 * (OCR_SURE, or 60 for two letters or digits or more) marked `ocrText` so the plan reader leaves them out (geom.js
 * drawnSegs). A letter's strokes made duct
 * walls (an H's legs a duct's width apart at 1/8"), leaders and boxes - a one-sheet set read sixteen runs where it had
 * two. A stroke is the word's when both its ends are inside the word's box (a little room round it) and it is no
 * longer than the box is high: a duct wall, a leader or a tag's diamond running past a word is left as it is.
 * -> how many strokes were marked
 */
export function markTextStrokes(pg, words) {
  const boxes = [];
  for (const w of words || []) {
    // (sure of it; or fairly sure of two letters or digits or more: a lone mark read at 50 may be a diffuser's X)
    const alnum = (String(w.t || '').match(/[A-Za-z0-9]/g) || []).length;
    if (!alnum || !(w.conf >= OCR_SURE || (w.conf >= 60 && alnum >= 2))) continue;
    const hgt = w.dy ? w.x1 - w.x0 : w.y1 - w.y0;
    if (!(hgt > 0)) continue;
    const pad = 0.15 * hgt;
    boxes.push({ x0: w.x0 - pad, y0: w.y0 - pad, x1: w.x1 + pad, y1: w.y1 + pad, max: 1.2 * hgt });
  }
  if (!boxes.length) return 0;
  // a grid over the boxes (a sheet holds thousands of words)
  const CELL = 40, grid = new Map();
  boxes.forEach((b, i) => {
    for (let gx = Math.floor(b.x0 / CELL); gx <= Math.floor(b.x1 / CELL); gx++) {
      for (let gy = Math.floor(b.y0 / CELL); gy <= Math.floor(b.y1 / CELL); gy++) {
        const k = gx * 100003 + gy;
        const l = grid.get(k);
        if (l) l.push(i); else grid.set(k, [i]);
      }
    }
  });
  let n = 0;
  for (const sg of pg.segs || []) {
    const len = Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1);
    const near = grid.get(Math.floor(sg.x1 / CELL) * 100003 + Math.floor(sg.y1 / CELL)) || [];
    for (const i of near) {
      const b = boxes[i];
      if (len <= b.max && sg.x1 >= b.x0 && sg.x1 <= b.x1 && sg.y1 >= b.y0 && sg.y1 <= b.y1 && sg.x2 >= b.x0 && sg.x2 <= b.x1 && sg.y2 >= b.y0 && sg.y2 <= b.y1) {
        sg.ocrText = true;
        n++;
        break;
      }
    }
  }
  return n;
}

export function ocrGlyphs(words, glyphs = []) {
  const own = glyphs.filter((g) => g.ch && g.ch !== '�' && g.ch.trim() && g.size > 0).map((g) => {
    const s = g.size;
    return { x0: Math.min(g.x, g.x + g.dx * (g.adv || s * 0.5)) - Math.abs(g.dy) * s, x1: Math.max(g.x, g.x + g.dx * (g.adv || s * 0.5)) + Math.abs(g.dy) * s * 0.2, y0: Math.min(g.y, g.y + g.dy * (g.adv || s * 0.5)) - s * 0.2, y1: Math.max(g.y, g.y + g.dy * (g.adv || s * 0.5)) + s * ASC };
  });
  // each word's size and baseline (across the text: y for text that lies, -x for text running up)
  const placed = [];
  for (const w of words) {
    if (own.length && own.some((o) => overlaps(o, w))) continue;
    const along = w.dy ? w.y1 - w.y0 : w.x1 - w.x0;
    const across = w.dy ? w.x1 - w.x0 : w.y1 - w.y0;
    if (!(along > 0) || !(across > 0)) continue;
    const desc = DESCENDERS.test(w.t);
    // the box is cap height (plus a descender when a letter has one) across the baseline
    const size = across / (ASC + (desc ? DESC : 0));
    // the baseline: the box's bottom (above a descender); turned text: its right side (the letters' tops point left)
    const base = w.dy ? w.x1 - (desc ? DESC * size : 0) : w.y0 + (desc ? DESC * size : 0);
    placed.push({ w, along, size, base, a0: w.dy ? w.y0 : w.x0, a1: w.dy ? w.y1 : w.x1, mark: !/[A-Za-z0-9]/.test(w.t) || /^[xX×]$/.test(w.t) });
  }
  // a mark alone ("-", "=") or a size's "x" is not a letter's height: it takes the size and baseline of the word beside it
  // on its line
  for (const p of placed) {
    if (!p.mark) continue;
    const mid = p.w.dy ? (p.w.x0 + p.w.x1) / 2 : (p.w.y0 + p.w.y1) / 2;
    let best = null, bd = Infinity;
    for (const q of placed) {
      if (q === p || q.mark || q.w.dy !== p.w.dy) continue;
      const lo = p.w.dy ? q.base - q.size * ASC : q.base, hi = p.w.dy ? q.base : q.base + q.size * ASC;
      if (mid < lo - 0.2 * q.size || mid > hi + 0.2 * q.size) continue;
      const gap = Math.max(q.a0 - p.a1, p.a0 - q.a1, 0);
      if (gap < 3 * q.size && gap < bd) { bd = gap; best = q; }
    }
    if (best) { p.size = best.size; p.base = best.base; }
  }
  const out = [];
  for (const p of placed) {
    const w = p.w;
    const chars = [...w.t];
    const adv = p.along / chars.length;
    chars.forEach((ch, i) => {
      const x = w.dy ? p.base : w.x0 + i * adv;
      const y = w.dy ? w.y0 + i * adv : p.base;
      out.push({ c: 0, f: 'OCR', u: ch, ch, x, y, dx: w.dx, dy: w.dy, size: p.size, adv, sp: false, ocr: w.conf });
    });
  }
  return out;
}
