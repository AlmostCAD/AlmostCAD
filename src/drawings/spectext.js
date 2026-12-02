// The text of a spec PDF, page by page (0.90.0, Read the spec): each page's lines as AlmostTakeoff's engine reads a
// drawing set's (pageread.js walks what pdf.js draws, fontdecode.js names the letters - a font with no ToUnicode map
// included, words.js puts the letters into words and lines), in points with y DOWN from the top left of the page as it
// is shown - what specread.js reads and the page picture shows. pdf.js is handed in, so the same code runs in Node's
// tests and in AlmostCAD's page (pdfsheet.js specText). A page with no text but a picture (a scan) is read by `ocr` when
// one is handed in (AlmostCAD's page: specocr.js, Tesseract on this PC), else listed as scanned.
//
//   specText(bytes, { pdfjs, pdfOptions, ocr(page) -> lines, onPage(n, count, { ocr }), stop() }) -> { pages: [{ n, w, h,
//       rotate, lines: [{ t, x0, y0, x1, y1, size, ocr? }] }], scanned: [n] (no text, not read), ocrd: [n] (read by OCR),
//       unknown: [n] (pages with letters no font names) }
import { readPage } from '../jdtakeoff/engine/pageread.js';
import { openRawFonts } from '../jdtakeoff/engine/pdffonts.js';
import { makeDecoders, decodeGlyphs } from '../jdtakeoff/engine/fontdecode.js';
import { buildWords } from '../jdtakeoff/engine/words.js';

export async function specText(bytes, { pdfjs, pdfOptions = {}, ocr = null, onPage = null, stop = null } = {}) {
  if (!pdfjs) throw new Error('specText needs pdf.js');
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const task = pdfjs.getDocument({ data: data.slice(), fontExtraProperties: true, isEvalSupported: false, enableXfa: false, verbosity: 0, ...pdfOptions });
  const doc = await task.promise;
  let raw = null;
  try { raw = await openRawFonts(data); } catch { raw = null; } // (a file pdf-lib cannot read: its live text only)
  const programs = new Map(), orders = new Map();
  const pages = [], scanned = [], unknown = [], ocrd = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (stop?.()) break;
      const page = await doc.getPage(n);
      const pg = await readPage(page, pdfjs);
      const decoders = makeDecoders(pg, raw ? raw.pageFonts(n - 1) : new Map(), { lib: null, programs, orders });
      decodeGlyphs(pg, decoders);
      const { lines } = buildWords(pg.glyphs);
      const [vx0, , vx1, vy1] = pg.view;
      const vy0 = pg.view[1];
      const out = [];
      let unk = 0;
      for (const l of lines) {
        // (text up the margin - a turned stamp, a revision mark - is not the spec's running text)
        if (l.ang !== 0 || !String(l.t || '').trim()) continue;
        unk += (String(l.t).match(/�/g) || []).length;
        out.push({ t: l.t, x0: l.x0 - vx0, y0: vy1 - l.y1, x1: l.x1 - vx0, y1: vy1 - l.y0, size: l.size });
      }
      if (!out.length && pg.images.length) {
        // a scan: read by OCR where it can be (a page whose OCR fails is listed as scanned, not read)
        let got = [];
        if (ocr) { onPage?.(n, doc.numPages, { ocr: true }); try { got = (await ocr(page)) || []; } catch { got = []; } }
        if (got.length) { out.push(...got); ocrd.push(n); } else scanned.push(n);
      }
      if (unk > 20) unknown.push(n);
      pages.push({ n, w: vx1 - vx0, h: vy1 - vy0, rotate: page.rotate || 0, lines: out });
      page.cleanup();
      onPage?.(n, doc.numPages);
      // (the page stays responsive while a long book is read)
      if (n % 8 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    task.destroy().catch?.(() => {});
  }
  return { pages, scanned, unknown, ocrd };
}
