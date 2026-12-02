// Lines drawn as pictures (pure apart from the pdf.js page whose decoded pictures it reads). A schedule pasted into
// a drawing program as an object is plotted as picture tiles under live text: its rules are pixels, its words are text (seen on a
// whole sheet of schedules, 2026-10-27), and a scanned schedule has its rules in its pixels too. The long, thin, dark
// runs of a picture's pixels become lines in the page's points, for the ruled tables (grid.js edgesOf) - nothing else
// reads them.
//
//   await rasterSegs(pg, page) -> [{ x1, y1, x2, y2 }]      pg: the page as pageread.js read it (its images with their
//                                                     matrices); page: the pdf.js page (its decoded pictures)

const KIND_GRAY_1BPP = 1, KIND_RGB = 2, KIND_RGBA = 3;

/** The picture's pixels as a dark / light map (1 = dark), or null when they cannot be had. */
function darkMap(img, { mask = false, fillDark = true } = {}) {
  const w = img?.width | 0, h = img?.height | 0;
  if (!w || !h) return null;
  const out = new Uint8Array(w * h);
  let dark = 0;
  const src = img.data;
  if (src && (mask || img.kind === KIND_GRAY_1BPP)) {
    // one bit a pixel, rows padded to whole bytes; pdf.js hands both with 0 = painted (a mask) / black (a picture)
    if (mask && !fillDark) return null;
    const rowBytes = (w + 7) >> 3;
    if (src.length < rowBytes * h) return null;
    for (let y = 0; y < h; y++) {
      const r = y * rowBytes, o = y * w;
      for (let x = 0; x < w; x++) if (!(src[r + (x >> 3)] & (128 >> (x & 7)))) { out[o + x] = 1; dark++; }
    }
  } else if (src && img.kind === KIND_RGB) {
    if (src.length < w * h * 3) return null;
    for (let i = 0, j = 0; i < w * h; i++, j += 3) if (src[j] * 0.3 + src[j + 1] * 0.59 + src[j + 2] * 0.11 < 128) { out[i] = 1; dark++; }
  } else if (src && (img.kind === KIND_RGBA || src.length === w * h * 4)) {
    for (let i = 0, j = 0; i < w * h; i++, j += 4) if (src[j + 3] > 127 && src[j] * 0.3 + src[j + 1] * 0.59 + src[j + 2] * 0.11 < 128) { out[i] = 1; dark++; }
  } else if (img.bitmap && typeof OffscreenCanvas !== 'undefined') {
    // the app's pdf.js hands decoded pictures as bitmaps: their pixels through a canvas of their own
    try {
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img.bitmap, 0, 0);
      const d = ctx.getImageData(0, 0, w, h).data;
      for (let i = 0, j = 0; i < w * h; i++, j += 4) {
        const painted = mask ? d[j + 3] > 127 : d[j + 3] > 127 && d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11 < 128;
        if (painted) { out[i] = 1; dark++; }
      }
    } catch { return null; }
  } else return null;
  return dark ? out : null;
}

/**
 * The thin dark lines of a dark map, along its rows (horizontal in the picture) and down its columns: runs of minPx
 * or more (a run at the picture's edge counts at any length: tiles cut lines), the same run on consecutive rows taken
 * together as one line as thick as they are, kept when no thicker than maxPx. -> [[x0, y0, x1, y1]] in pixels (y down).
 */
export function thinLines(dark, w, h, { minPx = 20, maxPx = 8 } = {}) {
  const out = [];
  const sweep = (n, len, at, emit) => {
    // n lines (rows or columns) of len pixels; at(i, k) -> dark?
    let open = []; // bands still growing: { s, e, i0, i1 }
    for (let i = 0; i < n; i++) {
      const runs = [];
      let k = 0;
      while (k < len) {
        if (!at(i, k)) { k++; continue; }
        const s = k;
        while (k < len && at(i, k)) k++;
        if (k - s >= minPx || s === 0 || k === len) runs.push([s, k]);
      }
      const next = [];
      const used = new Set();
      for (const b of open) {
        let hit = -1;
        for (let r = 0; r < runs.length; r++) if (!used.has(r) && Math.abs(runs[r][0] - b.s) <= 1 && Math.abs(runs[r][1] - b.e) <= 1) { hit = r; break; }
        if (hit >= 0) { used.add(hit); b.i1 = i; next.push(b); } else emit(b);
      }
      runs.forEach((r, j) => { if (!used.has(j)) next.push({ s: r[0], e: r[1], i0: i, i1: i }); });
      open = next;
    }
    open.forEach(emit);
  };
  const thin = (b) => b.i1 - b.i0 + 1 <= maxPx;
  // where a line lies across its thickness: its middle - or the picture's edge when the edge cuts it (tiles cut a
  // heavy line in two: both halves then lie on the one edge, not on two lines a few points apart)
  const across = (b, n) => (b.i0 === 0 ? 0 : b.i1 === n - 1 ? n : (b.i0 + b.i1 + 1) / 2);
  sweep(h, w, (y, x) => dark[y * w + x], (b) => {
    if (!thin(b) || (b.e - b.s < minPx && b.s !== 0 && b.e !== w)) return;
    const y = across(b, h);
    out.push([b.s, y, b.e, y]);
  });
  sweep(w, h, (x, y) => dark[y * w + x], (b) => {
    if (!thin(b) || (b.e - b.s < minPx && b.s !== 0 && b.e !== h)) return;
    const x = across(b, w);
    out.push([x, b.s, x, b.e]);
  });
  return out;
}

/**
 * A picture pdf.js decoded for the page: it may still be on its way from pdf.js's worker when the operator list is
 * done (a few small pictures come after it), so it is waited for - a little while, never for good.
 */
function pictureOf(page, id, waitMs) {
  const objs = id.startsWith('g_') ? page.commonObjs : page.objs;
  try { if (objs.has(id)) return Promise.resolve(objs.get(id)); } catch { return Promise.resolve(null); }
  if (waitMs <= 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), waitMs);
    try { objs.get(id, (data) => { clearTimeout(timer); resolve(data || null); }); } catch { clearTimeout(timer); resolve(null); }
  });
}

/**
 * The lines drawn in a page's pictures, in its points (the shown frame). opts: { minPt (a line at least this long,
 * 6), maxPt (no thicker than this, 2.5), budget (pixels read at most, 400 million), waitMs (how long the page's pictures
 * still coming from pdf.js are waited for, all told: 3 s) }.
 */
export async function rasterSegs(pg, page, { minPt = 6, maxPt = 2.5, budget = 4e8, waitMs = 3000 } = {}) {
  const segs = [];
  const until = Date.now() + waitMs;
  const done = new Map(); // a picture drawn many times (a blank tile) is read once
  let spent = 0;
  for (const im of pg.images || []) {
    const m = im.m;
    if (!m) continue;
    // only pictures square to the sheet (a turned plot turns them a quarter)
    const straight = Math.abs(m[1]) < 1e-6 * Math.abs(m[0]) + 1e-9 && Math.abs(m[2]) < 1e-6 * Math.abs(m[3]) + 1e-9;
    const quarter = Math.abs(m[0]) < 1e-6 * Math.abs(m[1]) + 1e-9 && Math.abs(m[3]) < 1e-6 * Math.abs(m[2]) + 1e-9;
    if (!straight && !quarter) continue;
    let img = null, key = null;
    if (im.id) {
      key = im.id;
      if (!done.has(key)) img = await pictureOf(page, im.id, until - Date.now());
    } else if (im.data) {
      img = im.data;
      if (typeof img.data === 'string') { // a mask kept with the page under an id of its own
        key = img.data;
        if (!done.has(key)) img = await pictureOf(page, img.data, until - Date.now());
      }
    }
    let got = key != null ? done.get(key) : undefined;
    if (got === undefined) {
      const w = img?.width | 0, h = img?.height | 0;
      got = { lines: [], w, h };
      // a pixel's size in points: a picture coarser than 2 pt a pixel draws no rules worth reading
      const pxPt = Math.max(Math.hypot(m[0], m[1]) / (w || 1), Math.hypot(m[2], m[3]) / (h || 1));
      if (w && h && pxPt <= 2 && spent + w * h <= budget) {
        spent += w * h;
        const fillDark = im.mask ? luma(im.fill) < 128 : true;
        const dark = darkMap(img, { mask: !!im.mask, fillDark });
        if (dark) got.lines = thinLines(dark, w, h, { minPx: Math.max(3, Math.round(minPt / pxPt)), maxPx: Math.max(1, Math.round(maxPt / pxPt)) });
      }
      if (key != null) done.set(key, got);
    }
    if (im.data && im.data.data && typeof im.data.data !== 'string') delete im.data; // the pixels are not kept with the page
    const { w, h } = got;
    for (const [x0, y0, x1, y1] of got.lines) {
      const P = (x, y) => { const u = x / w, v = 1 - y / h; return [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]; };
      const [a, b] = P(x0, y0), [c, d] = P(x1, y1);
      segs.push({ x1: a, y1: b, x2: c, y2: d });
    }
  }
  return segs;
}

function luma(color) {
  const s = String(color || '#000000');
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(s);
  if (!m) return 0;
  return parseInt(m[1], 16) * 0.3 + parseInt(m[2], 16) * 0.59 + parseInt(m[3], 16) * 0.11;
}
