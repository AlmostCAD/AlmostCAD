// TAKEOFF workspace: reading the sheet PDF under the takeoff (bundled on its own as dist/takeoff-pdf.js and loaded the
// first time a sheet is opened: pdf.js and pdf-lib stay out of JDcad's start-up). pdf.js (the legacy build JD PDF
// uses, its worker and data files from dist/jdpdf/) draws a part of a page; pdf-lib keeps just the sheet's page.
//
//   configure(assetsBase)                  where pdf.worker.js and pdfjs/ (cmaps, fonts) are served ('jdpdf/')
//   pages(bytes)                           -> [{ w, h, x0, y0, rotate }] every page's box (points, unrotated)
//   onePage(bytes, n)                      -> Uint8Array: a PDF of page n alone (what the design keeps)
//   renderRegion(bytes, n, region, maxPx)  -> { canvas, scale, region }: region [x0, y0, x1, y1] of page n in its
//                                             own points (y up), drawn at the scale that keeps the canvas <= maxPx
//   openSet(bytes)                         -> a drawing set kept open while its pages are looked at (Open Sheet's
//                                             page pictures): { pages, paper(w, h), draw(n, canvas), close() }
//   pageLines(bytes, n)                    -> [[x1, y1, x2, y2, dashed (1) / leader (2)]] the lines page n draws, in its own points (y
//                                             up): what drawing duct over the sheet snaps to (sheetsnap.js)
//   pageBackground(bytes, n, { arch })     -> a shop drawing's background (0.64.0, drawings/sheetbg.js): the page read by
//                                             AlmostTakeoff's engine and sorted into its layers, the architecture kept
//                                             (arch: an architect's sheet, all of its drawing architecture)
//   specText(bytes, { onPage, stop })      -> (0.90.0, Read Spec) a spec PDF's text lines page by page (drawings/spectext.js)
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readPage, toUserPt } from '../jdtakeoff/engine/pageread.js';
import { buildWords } from '../jdtakeoff/engine/words.js';
import { labelLeaders } from '../jdtakeoff/engine/ducts.js';
import { SegIndex, drawnSegs } from '../jdtakeoff/engine/geom.js';
import { readSet } from '../jdtakeoff/engine/index.js';
import { designTakeoff } from '../jdtakeoff/engine/exports.js';
import { classifyPage } from '../jdtakeoff/engine/layers.js';
import { backgroundOf } from '../drawings/sheetbg.js';
import { specText as specPages } from '../drawings/spectext.js';
import { ocrSpecPage } from './specocr.js';

let base = 'jdpdf/';
// the paper behind the page's drawing (a PDF page is drawn on white, as on the print)
const PAPER = '#ffffff';

export function configure(assetsBase = 'jdpdf/') {
  base = assetsBase.endsWith('/') ? assetsBase : `${assetsBase}/`;
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(`${base}pdf.worker.js`, location.href).href;
}

function options(bytes) {
  return {
    data: new Uint8Array(bytes),
    cMapUrl: `${base}pdfjs/cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${base}pdfjs/standard_fonts/`, wasmUrl: `${base}pdfjs/wasm/`, iccUrl: `${base}pdfjs/iccs/`,
    isEvalSupported: false, enableXfa: false, useSystemFonts: true,
  };
}

/** Every page's box in its own points (unrotated) and its rotation. */
export async function pages(bytes) {
  const task = pdfjs.getDocument(options(bytes));
  try {
    const doc = await task.promise;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      const [x0, y0, x1, y1] = pg.view;
      out.push({ w: x1 - x0, h: y1 - y0, x0, y0, rotate: pg.rotate || 0 });
    }
    return out;
  } finally {
    task.destroy().catch(() => {});
  }
}

/**
 * A PDF kept open while its pages are looked at: pages = every page's box (as pages() gives them); paper(w, h) = a
 * blank sheet of paper w x h css pixels (a canvas at 2x) to draw a page into; draw(n, canvas) = page n drawn into it,
 * fitted, as a viewer shows it (its own /Rotate) — one page at a time (a draw asked while another runs waits its
 * turn); close() cancels what is drawing and lets the PDF go.
 */
export async function openSet(bytes) {
  const task = pdfjs.getDocument(options(bytes));
  const doc = await task.promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const [x0, y0, x1, y1] = pg.view;
    out.push({ w: x1 - x0, h: y1 - y0, x0, y0, rotate: pg.rotate || 0 });
  }
  let closed = false, running = null, queue = Promise.resolve();
  const paper = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * 2));
    canvas.height = Math.max(1, Math.round(h * 2));
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const draw = (n, canvas) => {
    const job = queue.then(async () => {
      if (closed) return false;
      const pg = await doc.getPage(n);
      const vp1 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: Math.min(canvas.width / vp1.width, canvas.height / vp1.height) });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      running = pg.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE });
      try { await running.promise; } finally { running = null; }
      return true;
    });
    queue = job.catch(() => false);
    return job;
  };
  return {
    pages: out,
    paper,
    draw,
    close() {
      closed = true;
      running?.cancel();
      task.destroy().catch(() => {});
    },
  };
}

/** A PDF of one page of `bytes` (1-based), its look unchanged. */
export async function onePage(bytes, n) {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const count = src.getPageCount();
  if (!(n >= 1 && n <= count)) throw new Error(`The PDF has ${count} page${count === 1 ? '' : 's'}: there is no page ${n}`);
  if (count === 1) return new Uint8Array(bytes);
  const out = await PDFDocument.create({ updateMetadata: false });
  const [p] = await out.copyPages(src, [n - 1]);
  out.addPage(p);
  return out.save({ useObjectStreams: true });
}

/**
 * Draw a region of a page: region [x0, y0, x1, y1] in the page's points (y up, unrotated), the scale chosen so the
 * longer side is at most maxPx (and never past 6 pixels a point). -> { canvas, scale, region }
 */
export async function renderRegion(bytes, n, region, maxPx = 4096) {
  const task = pdfjs.getDocument(options(bytes));
  try {
    const doc = await task.promise;
    const pg = await doc.getPage(n);
    const [vx0, vy0, vx1, vy1] = pg.view;
    const r = [Math.max(vx0, region[0]), Math.max(vy0, region[1]), Math.min(vx1, region[2]), Math.min(vy1, region[3])];
    if (!(r[2] > r[0] && r[3] > r[1])) throw new Error('The takeoff is off this page');
    const w = r[2] - r[0], h = r[3] - r[1];
    // a picture this big may get no memory: Chromium then draws nothing into it and says nothing (round 7: the sheet
    // under a takeoff came out black). The paper is looked at once laid down: none there, a smaller picture
    let scale, canvas, ctx;
    for (let px = maxPx; ; px = Math.floor(px * 0.7)) {
      scale = Math.min(6, px / Math.max(w, h));
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      // (drawn in memory, not on the graphics card: a big picture there is lost when the card runs short - the 2D
      // context is lost and the picture reads back empty)
      ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      let paper = true;
      try { paper = ctx.getImageData(0, 0, 1, 1).data[3] === 255; } catch { paper = true; }
      if (paper || px <= 1024) break;
      canvas.width = canvas.height = 0;
    }
    const vp = pg.getViewport({ scale, rotation: 0 });
    // the viewport puts the whole page at the scale; this moves the region's top-left corner to the canvas's
    const transform = [1, 0, 0, 1, -(r[0] - vx0) * scale, -(vy1 - r[3]) * scale];
    await pg.render({ canvasContext: ctx, viewport: vp, transform, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise;
    if (ctx.isContextLost?.()) throw new Error('the sheet\'s picture was lost (the computer ran short of memory): open the sheet again');
    return { canvas, scale, region: r };
  } finally {
    task.destroy().catch(() => {});
  }
}

/**
 * The straight lines page n draws, in its own points (y up, unrotated: as renderRegion's region), dashed ones marked
 * (1) and the labels' leaders (2: round 7 - a set whose leaders are drawn in the duct's pen, two side by side snapping a
 * duct drawn over the sheet half a foot off).
 */
export async function pageLines(bytes, n = 1) {
  const task = pdfjs.getDocument(options(bytes));
  try {
    const doc = await task.promise;
    const page = await doc.getPage(n);
    const pg = await readPage(page, pdfjs);
    let leaders = new Set();
    try {
      const { lines } = buildWords(pg.glyphs);
      const segs = drawnSegs(pg);
      leaders = labelLeaders(lines, segs, new SegIndex(segs));
    } catch (e) { console.warn('the sheet\'s leaders not read', e); }
    return pg.segs.map((q) => {
      const a = toUserPt(pg, q.x1, q.y1), b = toUserPt(pg, q.x2, q.y2);
      return [a[0], a[1], b[0], b[1], pg.paths[q.p]?.dash ? 1 : leaders.has(q) ? 2 : 0];
    });
  } finally {
    task.destroy().catch(() => {});
  }
}

/**
 * A shop drawing's background (0.64.0): page n read by AlmostTakeoff's engine as a drawing set is (its plan views, the
 * duct and devices on them), sorted into its layers (layers.js classifyPage) and the architecture kept: sheetbg.js
 * backgroundOf, in the page's own points (y up, unrotated). No OCR: a sheet whose text is drawn as lines keeps its lines.
 */
export async function pageBackground(bytes, n = 1, { arch = false } = {}) {
  const { data, ...pdfOptions } = options(bytes);
  const R = await readSet(data, { pdfjs, pdfOptions });
  try {
    // (an architect's sheet - arch - has no duct to read: its black lines are its walls, sorted by their shapes alone)
    const plans = arch ? [] : R.plans.filter((p) => p.page === n);
    const page = await R.set.page(n);
    const designs = plans.map((p) => designTakeoff(R, p));
    const ocg = await R.set.layers();
    const sorted = classifyPage(page, { plans, designs, ocg, schedules: R.schedules });
    return { ...backgroundOf(page, sorted, { toUser: (x, y) => toUserPt(page.pg, x, y), arch }), plans: plans.length };
  } finally {
    try { await R.set?.close?.(); } catch { /* the set is let go anyway */ }
  }
}

/** (0.90.0, Read Spec) A spec PDF's text, page by page: drawings/spectext.js with this page's pdf.js, a scan read by OCR. */
export async function specText(bytes, o = {}) {
  const { data, ...pdfOptions } = options(bytes);
  const { ocr = true, ...rest } = o;
  return specPages(data, { pdfjs, pdfOptions, ...rest, ocr: ocr === false ? null : ocrSpecPage });
}
