// Made-up bad PDFs for AlmostTakeoff's OCR (engine 1.20), built when the tests run (pdf-lib), and the program's own OCR
// reader (ui/ocr.js makeOcrPage) on @napi-rs/canvas with Tesseract in Node - the page's reading, the same code. Nothing
// here is taken from a real set: the sheets are the made-up sample set's (tools/jdtakeoff-fixtures.py) and a schedule
// drawn here.
//   turnedSheets(bytes, deg)      every sheet drawn turned on its page (90 / 180 / 270, clockwise) with no /Rotate
//   scrambledMaps(bytes, opts)    fonts given a character map (ToUnicode) that does not match their letters
//   invisibleLayer(bytes, opts)   a text layer drawn invisible over each sheet (a scan's), of characters that do not
//                                 belong in text
//   tightSchedule()               a scanned sheet: an air device schedule with tight cells (text close to the rules)
//   ocrReader() / endOcr()        the page's OCR reader in Node
// Not a test file itself (no .test.): test/jdtakeoff-ocrbad.test.mjs and e2e/electron-ocr.mjs use it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFArray, PDFDict, StandardFonts, rgb, degrees } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { makeOcrPage } from '../src/jdtakeoff/ui/ocr.js';

const require = createRequire(import.meta.url);
export const FIX = new URL('./fixtures/jdtakeoff/', import.meta.url);
export const fixture = (f) => new Uint8Array(fs.readFileSync(new URL(f, FIX)));
/** pdf.js's options in Node: its own standard fonts (Helvetica is not embedded in the made-up sets), no system fonts. */
export const PDF_OPTIONS = { standardFontDataUrl: `${fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url))}`, useSystemFonts: false };

/** A page's content between `pre` and `post` (each a content stream of its own). */
function wrapContents(doc, page, pre, post) {
  const ctx = doc.context;
  const a = ctx.register(ctx.stream(pre)), b = ctx.register(ctx.stream(post));
  const cur = page.node.get(PDFName.of('Contents'));
  const old = cur instanceof PDFArray ? cur : cur && ctx.lookup(cur) instanceof PDFArray ? ctx.lookup(cur) : null;
  const arr = ctx.obj([]);
  arr.push(a);
  if (old) for (let i = 0; i < old.size(); i++) arr.push(old.get(i)); else if (cur) arr.push(cur);
  arr.push(b);
  page.node.set(PDFName.of('Contents'), arr);
}

/**
 * Every sheet of a set drawn turned on its page with no /Rotate to turn it back - what a plotter does when the sheet
 * goes on the paper sideways: deg 90, its text runs up the page; 180, upside down; 270, down the page. Turned upright
 * again (the engine turns it `deg` clockwise, as /Rotate would) it is the set with /Rotate (sample-set-r90.pdf for 90).
 */
export async function turnedSheets(bytes, deg) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const page of doc.getPages()) {
    const { width: W, height: H } = page.getMediaBox();
    // (the made-up sets' pages start at 0, 0)
    const cm = deg === 90 ? [0, 1, -1, 0, H, 0] : deg === 270 ? [0, -1, 1, 0, 0, W] : [-1, 0, 0, -1, W, H];
    wrapContents(doc, page, `q ${cm.join(' ')} cm\n`, '\nQ\n');
    if (deg !== 180) page.setMediaBox(0, 0, H, W);
    page.node.delete(PDFName.of('CropBox'));
    page.setRotation(degrees(0));
  }
  return doc.save({ useObjectStreams: false });
}

/** A ToUnicode character map giving each code of `codes` the text to(code); two-byte codes for a Type0 font. */
function toUnicode(codes, to, two) {
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
  const lines = codes.map((c) => `<${hex(c, two ? 4 : 2)}> <${[...to(c)].map((ch) => hex(ch.codePointAt(0), 4)).join('')}>`);
  const chunks = [];
  for (let i = 0; i < lines.length; i += 100) chunks.push(`${Math.min(100, lines.length - i)} beginbfchar\n${lines.slice(i, i + 100).join('\n')}\nendbfchar`);
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Made-Up-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<${two ? '0000' : '00'}> <${two ? 'FFFF' : 'FF'}>\nendcodespacerange\n${chunks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
}

/** Capitals that make no drawing's word together (a character map scrambled in capitals); a space stays a space. */
export const capitals = (c) => (c === 32 ? ' ' : 'QZXJKVWY'[(c * 5 + 3) % 8]);
/** Private-use characters (a symbol font's map put on a text font: characters that do not belong in text). */
export const privateUse = (c) => (c === 32 ? ' ' : String.fromCodePoint(0xe000 + c));

/**
 * The set with the fonts whose base name matches `fonts` given a character map (ToUnicode) of `to(code)`: the letters
 * drawn stay as they were (the font program draws them), the text layer says something else.
 */
export async function scrambledMaps(bytes, { fonts = /./, to = capitals } = {}) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const done = new Set();
  for (const page of doc.getPages()) {
    const fd = page.node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
    for (const [, ref] of fd ? fd.entries() : []) {
      const f = doc.context.lookup(ref, PDFDict);
      if (done.has(f)) continue;
      done.add(f);
      const base = String(f.get(PDFName.of('BaseFont'))?.asString?.() || f.get(PDFName.of('BaseFont')) || '').replace(/^\//, '');
      if (!fonts.test(base)) continue;
      const two = String(f.get(PDFName.of('Subtype'))) === '/Type0';
      const codes = Array.from({ length: two ? 700 : 255 }, (_, i) => i + 1);
      f.set(PDFName.of('ToUnicode'), doc.context.register(doc.context.stream(toUnicode(codes, to, two))));
    }
  }
  return doc.save({ useObjectStreams: false });
}

/**
 * The set with a text layer drawn invisible (render mode 3) over each sheet, the way a scanner's OCR lays one over its
 * picture: `lines` of text in Helvetica whose character map gives to(code) - characters that do not belong in text.
 */
export async function invisibleLayer(bytes, { lines = ['M-102 HVAC SECOND FLOOR PLAN', 'MECHANICAL SCHEDULES SUPPLY RETURN'], to = privateUse } = {}) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed(); // (its dictionary written now, to take the map)
  const ref = font.ref;
  doc.context.lookup(ref, PDFDict).set(PDFName.of('ToUnicode'), doc.context.register(doc.context.stream(toUnicode(Array.from({ length: 255 }, (_, i) => i + 1), to, false))));
  for (const page of doc.getPages()) {
    const { width: W, height: H } = page.getMediaBox();
    page.node.setFontDictionary(PDFName.of('FInv'), ref);
    const esc = (t) => t.replace(/[()\\]/g, (m) => `\\${m}`);
    const body = lines.map((t, i) => `BT /FInv 10 Tf 3 Tr ${(0.08 * W).toFixed(1)} ${(H * 0.5 - 14 * i).toFixed(1)} Td (${esc(t)}) Tj ET`).join('\n');
    wrapContents(doc, page, 'q\n', `\nQ\nq\n${body}\nQ\n`);
  }
  return doc.save({ useObjectStreams: false });
}

// ── a scanned sheet: an air device schedule with tight cells ──

/** The schedule's cells: text 2 points or less from the rules across, its rows 12 points for 8-point text. */
export const TIGHT_ROWS = [
  ['TAG', 'MAX CFM', 'SERVICE', 'TYPE', 'FACE', 'NECK', 'MANUF', 'MODEL'],
  ['A', '190', 'SUPPLY', 'DIFFUSER', '24x24', '6"DIA', 'ACME', 'SQ-1'],
  ['B', '290', 'SUPPLY', 'DIFFUSER', '24x24', '8"DIA', 'ACME', 'SQ-1'],
  ['C', '1150', 'SUPPLY', 'SLOT', '48x6', '10"DIA', 'ACME', 'LS-4'],
  ['R', '800', 'RETURN', 'GRILLE', '24x24', '22x22', 'ACME', 'RG-2'],
  ['E', '75', 'EXHAUST', 'GRILLE', '12x12', '10x10', 'ACME', 'EG-1'],
];

/**
 * A vector sheet (17 x 11) with the tight schedule, its title over it and a title block (M-602): the sheet before it
 * is scanned. pad: points between a cell's text and its rules across.
 */
export async function tightScheduleVector({ pad = 1.6, size = 8, rh = 12 } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([1224, 792]);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const black = rgb(0, 0, 0);
  const line = (x1, y1, x2, y2, w = 0.6) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: w, color: black });
  // frame and title block
  page.drawRectangle({ x: 36, y: 36, width: 1152, height: 720, borderColor: black, borderWidth: 1.2 });
  line(1032, 36, 1032, 756, 1.2);
  page.drawText('MADE-UP SAMPLE SET', { x: 1042, y: 400, size: 9, font: f });
  page.drawText('MECHANICAL - SCHEDULES', { x: 1042, y: 380, size: 9, font: f });
  page.drawText('M-602', { x: 1050, y: 60, size: 22, font: f });
  // the schedule: each column as wide as its widest text and `pad` each side
  const widths = TIGHT_ROWS[0].map((_, k) => Math.max(...TIGHT_ROWS.map((r) => f.widthOfTextAtSize(r[k], size))) + 2 * pad);
  const x0 = 120, top = 600, W = widths.reduce((a, b) => a + b, 0);
  page.drawText('AIR DEVICE SCHEDULE', { x: x0, y: top + 6, size: 10, font: f });
  const nr = TIGHT_ROWS.length;
  for (let r = 0; r <= nr; r++) line(x0, top - r * rh, x0 + W, top - r * rh);
  let x = x0;
  for (let k = 0; k <= widths.length; k++) { line(x, top, x, top - nr * rh); x += widths[k] || 0; }
  TIGHT_ROWS.forEach((row, r) => {
    let cx = x0;
    row.forEach((t, k) => {
      page.drawText(t, { x: cx + pad, y: top - (r + 1) * rh + (rh - 0.72 * size) / 2, size, font: f });
      cx += widths[k];
    });
  });
  return doc.save({ useObjectStreams: false });
}

/** A PDF page drawn to a picture by pdf.js (Node, @napi-rs/canvas): its PNG. */
export async function pagePng(bytes, n = 1, dpi = 200) {
  const { createCanvas } = require('@napi-rs/canvas');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0, ...PDF_OPTIONS });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: dpi / 72 });
    const c = createCanvas(Math.round(vp.width), Math.round(vp.height));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
    return { png: c.toBuffer('image/png'), w: vp.width, h: vp.height };
  } finally { await task.destroy(); }
}

/** A set of pictures only (a scanned set): each page of `bytes` drawn at `dpi` and put on a page of its size. */
export async function scanned(bytes, { dpi = 200 } = {}) {
  const src = await PDFDocument.load(bytes, { updateMetadata: false });
  const out = await PDFDocument.create();
  for (let n = 1; n <= src.getPageCount(); n++) {
    const { png } = await pagePng(bytes, n, dpi);
    const { width, height } = src.getPage(n - 1).getSize();
    const img = await out.embedPng(png);
    out.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  }
  return out.save({ useObjectStreams: false });
}

/** The scanned sheet of the tight schedule. */
export async function tightSchedule(opts) {
  return scanned(await tightScheduleVector(opts));
}

// ── the page's OCR reader in Node ──

let workerP = null;
let langDir = null;
/** One Tesseract worker (the program's English data), made once. */
function worker() {
  if (!workerP) {
    const { createWorker } = require('tesseract.js');
    langDir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'jdtakeoff-ocrbad-'));
    fs.copyFileSync(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), path.join(langDir, 'eng.traineddata.gz'));
    workerP = createWorker('eng', 1, { langPath: langDir, cachePath: langDir, gzip: true }).then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '11', debug_file: '/dev/null' }); return w; });
  }
  return workerP;
}

/**
 * The page's OCR reader (ui/ocr.js) in Node: the page drawn by pdf.js on @napi-rs/canvas, handed to Tesseract as PNG.
 * calls: a list each reading is told to ({ n, regions, orient }).
 */
export function ocrReader(calls = null) {
  const { createCanvas } = require('@napi-rs/canvas');
  const read = makeOcrPage({ canvas: (w, h) => createCanvas(Math.max(1, w), Math.max(1, h)), image: (c) => c.toBuffer('image/png'), pool: async () => [await worker()] });
  const f = async (a) => { calls?.push({ n: a.n, regions: a.regions ? a.regions.length : 0, orient: !!a.orient, head: !!a.head, why: a.why }); return read(a); };
  f.head = true;
  return f;
}

/** The Node reader's worker stopped and its folder removed (test.after). */
export async function endOcr() {
  if (workerP) { try { await (await workerP).terminate(); } catch { /* gone */ } }
  workerP = null;
  if (langDir) fs.rmSync(langDir, { recursive: true, force: true });
  langDir = null;
}
