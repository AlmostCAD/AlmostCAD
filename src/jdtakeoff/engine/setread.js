// Opening a drawing set (pdf.js + pdf-lib, both handed in so the engine runs the same in Node tests and in the
// JD Takeoff page): each page read once into glyphs + linework, its text decoded, its words and its sheet found.
//
//   const set = await openSet(bytes, { pdfjs, pdfOptions, lib, sheetPlans })
//   set.pageCount
//   await set.page(n)        -> { n, pg, words, lines, sheet, fonts: [{ name, mode, score, glyphs, order }], unknown,
//                                 schedTitle (it says SCHEDULE somewhere: a schedule may stand on it) }
//   set.rereads()        -> the pages read before a font of theirs that names nothing was told by a later page (to be
//                           read again: forget(n), page(n))
//   await set.layers()   -> Map(optional-content id -> layer name)
//   set.close()
import { readPage, turnPage } from './pageread.js';
import { openRawFonts } from './pdffonts.js';
import { makeDecoders, decodeGlyphs } from './fontdecode.js';
import { buildWords } from './words.js';
import { readSheet, applySheetPlans } from './sheets.js';
import { needsOcr, ocrGlyphs, dedupeWords, ocrRegions, fitToRegions, markLostTokens, unsureWords, markTextStrokes, pickTurn, turnWords, cutAtRules, cellPlaces, finestInCells, placeConf, placeWords, OCR_FLOOR, OCR_SURE } from './ocr.js';
import { layerFonts, textTurn, wordScore } from './textlayer.js';

// (round 8) a unit's tag (letters, a dash, a number) in a schedule's cell is kept down to this sure
const OCR_TAG_FLOOR = 20;
const OCR_TAG_SHAPE = /^[A-Z]{2,6}-\d{1,3}[A-Z]?$/;
import { pageTables } from './grid.js';
import { rasterSegs } from './rasterlines.js';

/**
 * bytes: the PDF; pdfjs: the pdf.js module; pdfOptions: extra getDocument options (the page passes its worker / cmaps /
 * fonts); lib: the glyph library ({ get(key) -> char }); ocr: the OCR reader for a page whose text no font names
 * (engine/ocr.js): async ({ n, page (pdf.js), pg, why, regions? }) -> words in page points [{ t, conf, x0, y0, x1, y1,
 * dx, dy }]; asked once for the whole page, then for the `regions` ([[x0, y0, x1, y1]]) where a word is expected and
 * none was read (each read as one line). A reader that can read the title block first (`ocr.head`: true) is handed
 * `head: { box, decide(words) }`: it reads what covers the box, and when decide says 'stop' returns those words with
 * `stopped` set - a sheet the takeoff never reads (details, sections, demolition, controls, piping) is not read further.
 * (0.68.0) Never the only sheet of a set, nor a sheet with a plan the reviewer marked on it.
 * sheetPlans: { [page]: [{ box, ptPerFt, scale, title }] } - the plans the reviewer marked (Read a Duct Plan), put among
 * that sheet's views (sheets.js applySheetPlans).
 */
export async function openSet(bytes, { pdfjs, pdfOptions = {}, lib = null, ocr = null, sheetPlans = null } = {}) {
  if (!pdfjs) throw new Error('openSet needs pdf.js');
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // pdf.js takes its copy of the bytes to its worker: pdf-lib reads ours
  const task = pdfjs.getDocument({ data: data.slice(), fontExtraProperties: true, isEvalSupported: false, enableXfa: false, verbosity: 0, ...pdfOptions });
  const doc = await task.promise;
  let raw = null;
  try { raw = await openRawFonts(data); } catch { raw = null; } // a file pdf-lib cannot read: live text only
  const programs = new Map();
  const orders = new Map(); // the orders of fonts that name nothing, told by their text over the pages (fontdecode.js)
  const pendingOn = new Map(); // page -> the keys of such fonts not told when it was read
  const cache = new Map();
  const marked = (n) => Array.isArray(sheetPlans?.[n]) && sheetPlans[n].length > 0;
  return {
    pageCount: doc.numPages,
    doc,
    async page(n) {
      if (cache.has(n)) return cache.get(n);
      const p = await doc.getPage(n);
      const pg = await readPage(p, pdfjs);
      const fonts = raw ? raw.pageFonts(n - 1) : new Map();
      const decoders = makeDecoders(pg, fonts, { lib, programs, orders });
      const pending = Object.values(decoders).map((d) => d.pending).filter(Boolean);
      if (pending.length) pendingOn.set(n, pending); else pendingOn.delete(n);
      decodeGlyphs(pg, decoders);
      // (engine 1.20) the page's text layer judged (textlayer.js): a font whose layer is there but broken (characters that
      // do not belong in text, letters standing for another script or moved) is set aside, and the places it is drawn
      // read by OCR (layerRead) - or, with the sheet read whole by OCR (a scan under a broken text layer of its own), by
      // that reading. A font that reads as no drawing's words at all is only suspect: its places are read and compared
      const judge = () => layerFonts(pg, decoders).map((f) => ({ ...f, glyphs: f.glyphs.map((i) => pg.glyphs[i]) }));
      let layer = judge();
      // (engine 1.20) a sheet drawn turned on its page (its text, and its number, running up, down or upside down with
      // no /Rotate to turn it back): read the right way up - the frame turned (pageread.js turnPage), as /Rotate would
      // (an invisible layer set aside does not vote)
      const tt = textTurn(pg, new Set(layer.filter((f) => f.broken && f.inv).flatMap((f) => f.glyphs)));
      if (tt?.turn) { turnPage(pg, tt.turn); layer = judge(); }
      const gone = new Set(layer.filter((f) => f.broken).flatMap((f) => f.glyphs));
      if (gone.size) pg.glyphs = pg.glyphs.filter((g) => !gone.has(g));
      if (layer.length) pg.layer = { fonts: layer.map((f) => ({ name: f.name, inv: f.inv, why: f.why, broken: f.broken })), read: [] };
      // the lines a page draws in its pictures (a schedule pasted in as a picture, a scan), for its ruled tables: read
      // from the decoded pictures while pdf.js still holds them, only where tables are looked for (a scan; below, a
      // schedule or legend sheet, or a sheet that titles a schedule)
      const raster = async () => {
        if (pg.rsegs !== undefined || !pg.images.length) return;
        try { pg.rsegs = await rasterSegs(pg, p); } catch { pg.rsegs = []; }
      };
      // text no font names (a scan, text drawn as lines or outlines): read by OCR into glyphs like any other
      const need = needsOcr(pg);
      if (need?.why === 'scan') await raster();
      if (!need && layer.length) await layerRead(pg, layer, { n, page: p, ocr });
      if (need) {
        pg.ocr = { why: need.why, words: 0, low: 0, done: false, lowWords: [] };
        if (ocr) {
          try {
            // (round 7) the title block first, where the reader can: a sheet the takeoff never reads, told by its own
            // title, is not read further (a set of 9 sheets of text drawn as lines took 25 minutes, 3 of them details
            // and demolition)
            // (0.68.0: not the only sheet of a set - there is nothing else to read - nor one he marked a plan on)
            const head = ocr.head && doc.numPages > 1 && !marked(n) ? { box: headBox(pg), decide: (ws) => (headSkips(pg, ws) ? 'stop' : 'go') } : null;
            // (engine 1.20) a page whose text could not tell which way it runs (a scan, text drawn as lines) is read at the
            // other quarter turns too when it reads poorly as it lies: it is turned to the one it reads upright at
            const orient = !tt;
            let got = (await ocr({ n, page: p, pg, why: need.why, ...(head ? { head } : {}), ...(orient ? { orient: true } : {}) })) || [];
            if (got.stopped) {
              const read = dedupeWords(got);
              pg.glyphs.push(...ocrGlyphs(read.filter((w) => w.conf >= OCR_FLOOR), pg.glyphs));
              pg.ocr = { why: need.why, words: read.length, low: 0, done: true, head: true, lowWords: [] };
              throw HEAD_ONLY;
            }
            const T = orient ? pickTurn(got) : 0;
            got = turnWords(got, T, T ? turnPage(pg, 90 * T) : null);
            // a word far wider than its letters lost tokens ("24" over "24 x 24"): unsure, and read again
            const first0 = markLostTokens(got);
            const tabs0 = pageTables({ ...pg, glyphs: [...pg.glyphs, ...ocrGlyphs(dedupeWords(first0), pg.glyphs)] });
            // (engine 1.20) a table's words cut at its rules (the page-wide reading joins tight cells across a rule read as
            // a letter, "CFM|SERVICE"), and the cells to read on their own - those a cut word or an unsure one was in: a
            // cell's own reading is the finest, the one kept (after docling's table tokens)
            const cut = cutAtRules(first0, tabs0);
            const first = cut.words;
            const places = cellPlaces(first, tabs0, cut.cells), empty = [];
            // then the diamonds and table cells the page-wide reading left empty, each read as a line of its own
            const base = ocrRegions(pg, first, tabs0, { cells: empty });
            const regions = [...base, ...places.map((c) => c.box)].slice(0, 1500);
            places.forEach((c, i) => { c.ri = base.length + i; });
            const cells = [...places, ...empty].filter((c) => c.ri < regions.length);
            const read1 = (rs) => ocr({ n, page: p, pg, why: need.why, regions: rs });
            let more = regions.length ? markLostTokens((await read1(regions)) || []) : [];
            // a cell read unsure (or a cell that held words read nothing): read again enlarged - its surest reading kept
            more = fitToRegions(await cellsAgain(cells, more, read1, new Set(places)), regions, first);
            const read = dedupeWords([...finestInCells(first, cells, more), ...more]);
            // (a word under OCR_FLOOR is noise, not text: left out of the glyphs, kept among the unsure)
            // (round 8: but a unit's tag read unsure in a table's cell - "CU-7" at 30% in its schedule's first column -
            // is its shape's own evidence: kept, still among the unsure)
            const inTable = (w) => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return tabs0.some((tb) => tb.nRows >= 3 && cx > tb.x0 && cx < tb.x1 && cy > tb.y0 && cy < tb.y1); };
            const kept = (w) => w.conf >= OCR_FLOOR || (w.conf >= OCR_TAG_FLOOR && OCR_TAG_SHAPE.test(String(w.t).trim()) && inTable(w));
            pg.glyphs.push(...ocrGlyphs(read.filter(kept), pg.glyphs));
            // (0.68.0) text drawn as strokes, read: its strokes are text, not the drawing's lines
            if (need.why === 'lines') markTextStrokes(pg, read);
            const low = unsureWords(read, first.filter((w) => w.lost), more);
            pg.ocr = { why: need.why, words: read.length, low: low.length, done: true, lowWords: low.map((w) => ({ t: w.t, conf: Math.round(w.conf), box: [w.x0, w.y0, w.x1, w.y1] })), ...(T ? { turn: 90 * T } : {}) };
          } catch (err) {
            if (err !== HEAD_ONLY) pg.ocr = { why: need.why, words: 0, low: 0, done: false, lowWords: [], error: String(err?.message || err) };
          }
        }
      }
      const { words, lines } = buildWords(pg.glyphs);
      const sheet = marked(n) ? applySheetPlans(readSheet(pg, { words, lines }), sheetPlans[n]) : readSheet(pg, { words, lines });
      const schedTitle = titlesSchedule(lines);
      if (pg.images.length && (sheet.kind === 'schedule' || sheet.kind === 'legend' || schedTitle)) await raster();
      for (const im of pg.images) delete im.data; // (an inline picture's pixels are not kept with the page)
      const unknown = pg.glyphs.reduce((k, g) => k + (g.ch === '�' ? 1 : 0), 0);
      const out = {
        n, pg, words, lines, sheet, unknown, schedTitle: schedTitle || lines.some((l) => /\bSCHEDULES?\b/i.test(String(l.t || ''))),
        fonts: Object.values(decoders).map((d) => ({ name: d.name, mode: d.mode, score: d.score, glyphs: d.glyphs, ...(d.order ? { order: d.order } : {}), ...(d.wrongMap ? { wrongMap: true } : {}) })),
      };
      cache.set(n, out);
      p.cleanup();
      return out;
    },
    /** Lets go of a page's reading (the review keeps what it needs). */
    forget(n) { cache.delete(n); },
    /** The pages read by the Mac order where a font of theirs proved an order of its own on a later page. */
    rereads() {
      return [...pendingOn.entries()].filter(([, keys]) => keys.some((k) => { const e = orders.get(k); return e && e.k != null && e.k !== 0; })).map(([n]) => n);
    },
    /** The PDF's optional-content layers (a PDF plotted from a .dwg with layer information included): Map(id -> name); empty when none. */
    async layers() {
      const out = new Map();
      try {
        const cfg = await doc.getOptionalContentConfig();
        // pdf.js 4 and later: the config is a list of [id, group]; older ones gave getGroups()
        const groups = cfg && typeof cfg[Symbol.iterator] === 'function' ? [...cfg] : Object.entries(cfg?.getGroups?.() || {});
        for (const [id, g] of groups) out.set(String(id), String(g?.name || ''));
      } catch { /* a file with none */ }
      return out;
    },
    async close() { cache.clear(); await task.destroy().catch(() => {}); },
  };
}

/** A sheet with a schedule's title on it (a line ending in SCHEDULE, bigger than the sheet's usual text). */
function titlesSchedule(lines) {
  const sizes = lines.map((l) => l.size).filter((v) => v > 0).sort((a, b) => a - b);
  const typical = sizes.length ? sizes[sizes.length >> 1] : 0;
  return lines.some((l) => /\bSCHEDULES?\s*$/i.test(String(l.t || '').trim()) && String(l.t).trim().split(/\s+/).length <= 8 && l.size >= 1.2 * typical);
}

/** (thrown past the rest of the OCR when a sheet's title block said it is not read) */
const HEAD_ONLY = Symbol('title block only');

/** How many times as big a table cell read unsure is read again (Tesseract reads small letters better bigger). */
const CELL_AGAIN = [2, 3];

/**
 * (engine 1.20) Table cells read on their own (places: { box, cell, ri }) whose reading came back unsure - or, for a cell
 * that held words (held: the places read for their words), nothing - read again twice and three times as big (a lone
 * "C" at 8 points read "Cc" 53% sure; three times as big, "C" 85%): each cell keeps its surest reading. A cell that was
 * empty and read nothing is left alone. more: the first reading of every place (each word's ri saying which); read(regions)
 * -> words. -> the readings, a cell's better one in place of its first (the other places' words untouched)
 */
async function cellsAgain(places, more, read, held) {
  const unsure = (p, ws) => { const o = placeWords(p, ws); return o.length ? placeConf(o) < OCR_SURE : held.has(p); };
  let words = more;
  let todo = places.filter((p) => unsure(p, words));
  for (const k of CELL_AGAIN) {
    if (!todo.length) break;
    const again = markLostTokens((await read(todo.map((p) => [...p.box, 0, k]))) || []);
    todo.forEach((p, i) => {
      const got = placeWords({ box: p.box, ri: i }, again);
      if (placeConf(got) > placeConf(placeWords(p, words))) {
        const mine = new Set(placeWords(p, words));
        words = [...words.filter((w) => !mine.has(w)), ...got.map((w) => ({ ...w, ri: p.ri }))];
      }
    });
    todo = todo.filter((p) => unsure(p, words));
  }
  return words;
}

/** A suspect font's text is the OCR's when the OCR's reads plainly better as a drawing's words (textlayer.js wordScore). */
const SUSPECT_SCORE = 0.4;
const SUSPECT_MARGIN = 0.25;

/**
 * (engine 1.20) The places a broken or suspect text layer is drawn (textlayer.js layerFonts: its lines), on a sheet not
 * read whole by OCR, read by OCR one line each, turned the way the line runs. A broken font's words are the OCR's (its own
 * were set aside); a suspect font's stay unless the OCR's read plainly better as a drawing's words - its long words 0.4
 * or more and 0.25 more than the layer's, OCR sure of half of its words or more (a title block's names stay). Without an
 * OCR reader a broken layer's sheet is said to need OCR. pg.ocr = { why: 'broken', ... } when OCR's words took a place.
 */
async function layerRead(pg, layer, { n, page, ocr }) {
  const broken = layer.filter((f) => f.broken);
  if (!ocr) {
    if (broken.length) pg.ocr = { why: 'broken', words: 0, low: 0, done: false, lowWords: [] };
    return;
  }
  const regions = [], owner = [];
  for (const f of layer) {
    for (const l of f.lines) {
      const pad = Math.max(1, 0.35 * l.size), q = ((Math.round((l.ang || 0) / 90) % 4) + 4) % 4;
      const r = [l.x0 - pad, l.y0 - pad, l.x1 + pad, l.y1 + pad];
      regions.push(q ? [...r, q] : r);
      owner.push(f);
    }
  }
  if (!regions.length) return;
  try {
    const got = dedupeWords(markLostTokens((await ocr({ n, page, pg, why: 'broken', regions })) || []));
    // each word to the font whose line holds its middle
    const per = new Map(layer.map((f) => [f, []]));
    for (const w of got) {
      const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
      const i = regions.findIndex((r) => cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3]);
      if (i >= 0) per.get(owner[i]).push(w);
    }
    const keep = [];
    for (const f of layer) {
      const ws = per.get(f);
      if (!f.broken) {
        const a = wordScore(f.lines.map((l) => l.t).join(' ')), b = wordScore(ws.map((w) => w.t).join(' '));
        const sure = ws.filter((w) => w.conf >= OCR_SURE).length;
        if (!(b.tokens >= 3 && b.score >= SUSPECT_SCORE && b.score >= a.score + SUSPECT_MARGIN && 2 * sure >= ws.length)) continue;
        // (its own glyphs go: the OCR's words take their place)
        const own = new Set(f.glyphs);
        pg.glyphs = pg.glyphs.filter((g) => !own.has(g));
      }
      pg.layer?.read.push(f.name);
      keep.push(...ws);
    }
    if (!pg.layer?.read.length) return;
    pg.glyphs.push(...ocrGlyphs(keep.filter((w) => w.conf >= OCR_FLOOR), pg.glyphs));
    const low = keep.filter((w) => w.conf < OCR_SURE);
    pg.ocr = { why: 'broken', words: keep.length, low: low.length, done: true, lowWords: low.map((w) => ({ t: w.t, conf: Math.round(w.conf), box: [w.x0, w.y0, w.x1, w.y1] })) };
  } catch (err) {
    pg.ocr = { why: 'broken', words: 0, low: 0, done: false, lowWords: [], error: String(err?.message || err) };
  }
}

/** The kinds of sheet the takeoff never reads (index.js keeps plans, schedules and legends): told by the title alone. */
const SKIP_KINDS = new Set(['demo', 'detail', 'controls', 'piping']);

/** Where a sheet's number and title are: its bottom right corner (a fifth of it each way), page points. */
export function headBox(pg) {
  const [X0, Y0, X1, Y1] = pg.view;
  return [X1 - 0.2 * (X1 - X0), Y0, X1, Y0 + 0.2 * (Y1 - Y0)];
}

/**
 * The title block read on its own says the sheet is one the takeoff never reads: its number and its title found, the
 * title a demolition, details / sections, controls or piping sheet's (a title that says nothing - 'other' - is read
 * whole: its drawings may say).
 */
export function headSkips(pg, ws) {
  const glyphs = [...pg.glyphs, ...ocrGlyphs(dedupeWords(ws).filter((w) => w.conf >= OCR_FLOOR), pg.glyphs)];
  const { words, lines } = buildWords(glyphs);
  const sh = readSheet({ ...pg, glyphs }, { words, lines });
  return !!(sh.number && sh.title && SKIP_KINDS.has(sh.kind));
}
