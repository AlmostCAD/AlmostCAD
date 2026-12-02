// AlmostTakeoff's OCR reader (the engine's `ocr` option, engine/ocr.js): a sheet whose text no font names is drawn by
// pdf.js to a picture and read by Tesseract (tesseract.js, Apache-2.0) on this PC — its worker, core and English data
// are files of the program (dist/jdtakeoff/ocr/: worker.min.js, core/, lang/eng.traineddata; THIRD-PARTY.txt), never
// fetched. Read twice: as the page lies, and turned a quarter (text running up the sheet), each a tile at a time
// (engine/ocr.js ocrTiles: a sheet of 5,400 words took 16 minutes as one picture), the tiles shared out among a few
// Tesseract workers (one a core this PC can spare, at most four), made on first use and kept. (engine 1.20) A page whose
// way up the engine could not tell from its text (a scan, text drawn as lines) is read at the other two quarter turns too
// when it reads poorly as it lies (engine/ocr.js turnsToRead): the engine picks the turn it reads upright at. The page is
// drawn as the engine reads it: its /Rotate and any turn found for a sheet drawn turned on its page (pg.rotate).
import { createWorker } from 'tesseract.js';
import { wordsFromTesseract, ocrTiles, coreWords, turnsToRead, OCR_WORDS } from '../engine/ocr.js';

/** The picture: about 200 dots an inch, at most 6000 pixels a side and 24 million in all (a 34 x 22 sheet: 150). */
const DPI = 200;
const MAX_SIDE = 6000;
const MAX_PIXELS = 24e6;

/** How this reads, for the readings kept (ocrcache.js): change it with anything here that reads differently. */
export const OCR_FORMAT = `tesseract7-eng-${DPI}-${MAX_SIDE}-${MAX_PIXELS}-psm11-turned-psm7-w${OCR_WORDS}`;

/** Where the OCR files are, beside the page. */
const base = () => new URL('ocr/', globalThis.location?.href || 'file:///').href;

/** How many Tesseract workers read tiles at once: a core this PC can spare each, at most four. */
export const OCR_WORKERS = Math.max(1, Math.min(4, ((globalThis.navigator?.hardwareConcurrency || 2) - 1)));

async function newWorker() {
  const w = await createWorker('eng', 1, {
    workerPath: `${base()}worker.min.js`, corePath: `${base()}core/`, langPath: `${base()}lang/`, gzip: false,
    workerBlobURL: false, cacheMethod: 'none', logger: () => {},
  });
  // sparse text: a drawing's words are scattered, not paragraphs
  // (Tesseract's own notes - "Estimating resolution as 389" - go nowhere, not to the page's console as errors)
  await w.setParameters({ tessedit_pageseg_mode: '11', debug_file: '/dev/null' });
  return w;
}

let poolP = null;

/** The workers (made on first use, kept for the program's life). */
function pool() {
  if (!poolP) {
    poolP = (async () => {
      const first = await newWorker(); // one must start (its failure is the reader's); the rest are a bonus
      const more = await Promise.all(Array.from({ length: OCR_WORKERS - 1 }, () => newWorker().catch(() => null)));
      return [first, ...more.filter(Boolean)];
    })().catch((err) => { poolP = null; throw err; });
  }
  return poolP;
}

/** Runs job(worker) for each item, the items shared out among the workers. -> results in the items' order */
export async function shareOut(workers, items, job) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(workers.map(async (w) => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(w, items[i]);
    }
  }));
  return out;
}

/** The scale (pixels per point) for a page w x h points. */
export function ocrScale(w, h) {
  let s = DPI / 72;
  s = Math.min(s, MAX_SIDE / Math.max(w, h, 1));
  s = Math.min(s, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
  return s;
}

/** A canvas of the page's (the page's reader). */
function browserCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * The OCR reader, made from: canvas(w, h) -> a new canvas; image(canvas) -> what Tesseract is handed (the page: the
 * canvas itself; Node: its PNG); pool() -> the Tesseract workers. The page's reader is `ocrPage` below; the Node tests
 * make one on @napi-rs/canvas and read exactly as the page does.
 */
export function makeOcrPage({ canvas, image = (c) => c, pool: workersOf }) {
  let last = null; // the page picture drawn last ({ n, rot, canvas, scale, imgH, imgW }): its regions are read from it
  const drop = () => { if (last) last.canvas.width = last.canvas.height = 0; last = null; };

  /** A picture turned q quarters clockwise (a new canvas). */
  const turnPic = (c, q) => {
    const t = canvas(q % 2 ? c.height : c.width, q % 2 ? c.width : c.height);
    const tc = t.getContext('2d');
    if (q === 1) tc.setTransform(0, 1, -1, 0, c.height, 0);
    else if (q === 2) tc.setTransform(-1, 0, 0, -1, c.width, c.height);
    else if (q === 3) tc.setTransform(0, -1, 1, 0, 0, c.width);
    tc.drawImage(c, 0, 0);
    return t;
  };

  /**
   * Draws a page as the engine reads it (its /Rotate and any turn found for a sheet drawn turned: pg.rotate, the frame
   * pageread.js shownFrame / turnPage make): picture (px, py) = ((x - x0) s, (y1 - y) s) in the engine's points, pg.view
   * being the sheet's box in that frame.
   */
  async function draw(page, pg) {
    const view = pg.view;
    const scale = ocrScale(view[2] - view[0], view[3] - view[1]);
    const rot = pg.rotate ?? page.rotate ?? 0;
    const vp = page.getViewport({ scale, rotation: rot });
    const c = canvas(Math.round(vp.width), Math.round(vp.height));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
    return { canvas: c, scale, imgH: c.height, imgW: c.width, rot };
  }

  /** Those tiles of a picture (read at quarter turn q of the page's picture, imgW x imgH) read. */
  async function readTiles(workers, pic, tiles, { scale, view, imgH, imgW, q }) {
    const per = await shareOut(workers, tiles, async (w, t) => {
      const cut = canvas(t.x1 - t.x0, t.y1 - t.y0);
      cut.getContext('2d', { willReadFrequently: true }).drawImage(pic, t.x0, t.y0, cut.width, cut.height, 0, 0, cut.width, cut.height);
      try {
        const r = await w.recognize(image(cut), {}, { blocks: true, text: false });
        return wordsFromTesseract(coreWords(r.data, t), { scale, view, imgH, imgW, q, at: [t.x0, t.y0] });
      } finally { cut.width = cut.height = 0; }
    });
    return per.flat();
  }

  /** A picture read whole, a tile at a time, at quarter turn q. */
  async function readTurn(workers, pic, q, opts) {
    const t = q ? turnPic(pic.canvas, q) : pic.canvas;
    try {
      return await readTiles(workers, t, ocrTiles(t.width, t.height), { ...opts, q });
    } finally { if (q) t.width = t.height = 0; }
  }

  /**
   * The engine's OCR reader: ({ n, page, pg, regions?, head?, orient? }) -> words in page points. The whole page (as it
   * lies, then turned a quarter; with `orient` - its way up not known - the other two turns too when it reads poorly as
   * it lies), or, given `regions` ([x0, y0, x1, y1, q?, k?]), each place read as one line, turned q quarters and made k
   * times as big, on the picture already drawn, each word with `ri`, the index of the place that read it. Given `head`
   * (the title block's box, and decide(words)), the tiles over it
   * are read first: when decide says 'stop' (a sheet the takeoff never reads) those words come back with `stopped` set,
   * and the rest is not read.
   */
  async function ocrPage({ n, page, pg, regions = null, head = null, orient = false }) {
    const view = pg.view;
    const workers = await workersOf();
    if (regions) {
      let pic = last && last.n === n ? last : null;
      const rot = pg.rotate ?? page.rotate ?? 0;
      // (the engine turned the page upright after reading it: the picture turned the same way)
      if (pic && pic.rot !== rot) {
        const q = ((((rot - pic.rot) / 90) % 4) + 4) % 4;
        const t = turnPic(pic.canvas, q);
        pic.canvas.width = pic.canvas.height = 0;
        pic = last = { ...pic, canvas: t, rot, imgH: t.height, imgW: t.width };
      }
      if (!pic) { drop(); pic = last = { n, ...(await draw(page, pg)) }; }
      // each region cut out to a picture of its own (Tesseract handed the whole page for every region takes 25 times as
      // long), the regions shared out among the workers as the tiles are (round 7: one worker read a sheet's 1,500
      // places one after the other - a quarter of an hour on that sheet alone)
      await Promise.all(workers.map((w) => w.setParameters({ tessedit_pageseg_mode: '7' })));
      try {
        const per = await shareOut(workers, regions.map((r, ri) => [r, ri]), async (w, [r, ri]) => {
          // (q: the quarter turn to read it at; k: how many times as big - a table cell read again enlarged, engine 1.20)
          const [x0, y0, x1, y1] = r, q = r[4] || 0, k = r[5] || 1;
          const left = Math.max(0, Math.round((x0 - view[0]) * pic.scale)), top = Math.max(0, Math.round((view[3] - y1) * pic.scale));
          const width = Math.min(pic.canvas.width - left, Math.round((x1 - x0) * pic.scale)), height = Math.min(pic.canvas.height - top, Math.round((y1 - y0) * pic.scale));
          if (width < 2 || height < 2) return [];
          const c = canvas(width * k, height * k);
          const cc = c.getContext('2d', { willReadFrequently: true });
          if (k > 1) { cc.imageSmoothingEnabled = true; cc.imageSmoothingQuality = 'high'; }
          cc.drawImage(pic.canvas, left, top, width, height, 0, 0, width * k, height * k);
          const t = q ? turnPic(c, q) : c;
          try {
            const res = await w.recognize(image(t), {}, { blocks: true, text: false });
            // (each word says which place read it: ri, its index among the regions asked for)
            return wordsFromTesseract(res.data, { scale: pic.scale, view, q, cut: { left, top, w: width, h: height, k } }).map((x) => ({ ...x, ri }));
          } finally { c.width = c.height = 0; if (t !== c) t.width = t.height = 0; }
        });
        return per.flat();
      } finally {
        await Promise.all(workers.map((w) => w.setParameters({ tessedit_pageseg_mode: '11' })));
        drop(); // the picture goes
      }
    }
    drop();
    const pic = await draw(page, pg);
    last = { n, ...pic };
    const c = pic.canvas;
    const opts = { scale: pic.scale, view, imgH: c.height, imgW: c.width };
    const tiles = ocrTiles(c.width, c.height);
    let out;
    if (head) {
      // (round 7) the title block's tiles first: a sheet the takeoff never reads stops there
      const [bx0, by0, bx1, by1] = head.box;
      const s = pic.scale, px = [(bx0 - view[0]) * s, (view[3] - by1) * s, (bx1 - view[0]) * s, (view[3] - by0) * s];
      const over = (t) => t.x1 > px[0] && t.x0 < px[2] && t.y1 > px[1] && t.y0 < px[3];
      out = await readTiles(workers, c, tiles.filter(over), { ...opts, q: 0 });
      if (head.decide(out) === 'stop') {
        drop();
        out.stopped = true;
        return out;
      }
      out.push(...(await readTiles(workers, c, tiles.filter((t) => !over(t)), { ...opts, q: 0 })));
    } else out = await readTiles(workers, c, tiles, { ...opts, q: 0 });
    // turned a quarter clockwise: text running up the sheet reads across
    out.push(...(await readTurn(workers, pic, 1, opts)));
    // (engine 1.20) its way up not known and it reads poorly as it lies: upside down and running down too
    if (orient) for (const q of turnsToRead(out)) out.push(...(await readTurn(workers, pic, q, opts)));
    return out;
  }
  // (it reads a sheet's title block first when asked: engine/setread.js)
  ocrPage.head = true;
  return ocrPage;
}

/** The page's OCR reader (AlmostTakeoff's tab and the web version). */
export const ocrPage = makeOcrPage({ canvas: browserCanvas, pool });
