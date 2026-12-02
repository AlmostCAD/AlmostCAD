// Read Spec's OCR (0.90.0): a spec page with no text (a scan) drawn by pdf.js at 300 dots an inch and read by Tesseract
// (tesseract.js, Apache-2.0) on this PC, with AlmostTakeoff's OCR files (dist/jdtakeoff/ocr/: its worker, core and English
// data; THIRD-PARTY.txt), never fetched. A page of paragraphs, read as one (page segmentation 3). Its lines come back in
// points, y down from the page's top left as it is shown - the frame spectext.js gives a page's own text in - each with
// how sure Tesseract was of its least sure word.
//
//   ocrSpecPage(page) -> [{ t, x0, y0, x1, y1, size, ocr }]   page: a pdf.js page
import { createWorker } from 'tesseract.js';

const DPI = 300;
const MAX_SIDE = 5000;
/** A word Tesseract is this unsure of is noise (a speck, a stain), not text. */
const FLOOR = 20;
const base = () => new URL('jdtakeoff/ocr/', globalThis.location?.href || 'file:///').href;

let wp = null;
/** The worker (made on first use, kept for the program's life). */
function worker() {
  if (!wp) {
    wp = (async () => {
      const w = await createWorker('eng', 1, {
        workerPath: `${base()}worker.min.js`, corePath: `${base()}core/`, langPath: `${base()}lang/`, gzip: false,
        workerBlobURL: false, cacheMethod: 'none', logger: () => {},
      });
      await w.setParameters({ tessedit_pageseg_mode: '3', debug_file: '/dev/null' });
      return w;
    })().catch((err) => { wp = null; throw err; });
  }
  return wp;
}

/** A scanned page's lines (see the header). */
export async function ocrSpecPage(page) {
  const w = await worker();
  const vp1 = page.getViewport({ scale: 1 });
  const s = Math.min(DPI / 72, MAX_SIDE / Math.max(vp1.width, vp1.height, 1));
  const vp = page.getViewport({ scale: s });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(vp.width));
  c.height = Math.max(1, Math.round(vp.height));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
  try {
    const r = await w.recognize(c, {}, { blocks: true, text: false });
    const out = [];
    for (const b of r.data?.blocks || []) {
      for (const p of b.paragraphs || []) {
        for (const l of p.lines || []) {
          const words = (l.words || []).filter((x) => x.confidence >= FLOOR && String(x.text || '').trim());
          if (!words.length) continue;
          const bb = l.bbox;
          out.push({ t: words.map((x) => x.text).join(' '), x0: bb.x0 / s, y0: bb.y0 / s, x1: bb.x1 / s, y1: bb.y1 / s, size: ((bb.y1 - bb.y0) / s) * 0.8, ocr: Math.round(Math.min(...words.map((x) => x.confidence))) });
        }
      }
    }
    return out;
  } finally {
    c.width = c.height = 0;
  }
}
