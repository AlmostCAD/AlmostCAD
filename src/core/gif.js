// An animated GIF writer (round 9, Record Animation): frames of RGBA pixels -> the bytes of a GIF89a that loops. Written
// here rather than taken from a library (no new code from outside in the app). Pure; Node-tested by decoding it again.
//
//   encodeGIF({width, height, frames: [{rgba, delay}], loop = 0}) -> Uint8Array
//     rgba    Uint8Array / Uint8ClampedArray of width * height * 4 (alpha ignored: the pictures are opaque)
//     delay   how long the frame shows, in hundredths of a second
//     loop    0 = for ever (the NETSCAPE2.0 block), n = n more times, null = once
//
// One palette for all the frames (median cut over a 5-bit-per-channel histogram of every frame, 255 colours) keeps the
// colours from flickering between frames. After the first frame only the box of pixels that changed is written, with
// the pixels in it that did not change left see-through (index 255), so a part moving over a still background costs
// little.

const TRANSPARENT = 255;

/** The palette: up to 255 [r, g, b] by median cut over the frames' colours (5 bits per channel, counted). */
export function buildPalette(frames, max = 255) {
  const hist = new Uint32Array(32768);
  for (const f of frames) {
    const p = f.rgba;
    const step = Math.max(1, Math.floor(p.length / 4 / 200000)); // at most ~200k samples a frame
    for (let i = 0; i < p.length; i += 4 * step) hist[((p[i] >> 3) << 10) | ((p[i + 1] >> 3) << 5) | (p[i + 2] >> 3)]++;
  }
  const bins = [];
  for (let k = 0; k < hist.length; k++) if (hist[k]) bins.push({ r: (k >> 10) & 31, g: (k >> 5) & 31, b: k & 31, n: hist[k] });
  if (!bins.length) return [[0, 0, 0]];
  const boxes = [bins];
  while (boxes.length < max) {
    // split the box with the widest spread (weighted by how many pixels it holds)
    let bi = -1, bestScore = 0, bestCh = 'r';
    boxes.forEach((bx, i) => {
      if (bx.length < 2) return;
      let score = 0, ch = 'r';
      let count = 0;
      for (const b of bx) count += b.n;
      for (const c of ['r', 'g', 'b']) {
        let lo = 31, hi = 0;
        for (const b of bx) { if (b[c] < lo) lo = b[c]; if (b[c] > hi) hi = b[c]; }
        const sc = (hi - lo) * Math.log2(1 + count);
        if (sc > score) { score = sc; ch = c; }
      }
      if (score > bestScore) { bestScore = score; bi = i; bestCh = ch; }
    });
    if (bi < 0) break;
    const bx = boxes[bi].sort((a, b) => a[bestCh] - b[bestCh]);
    const total = bx.reduce((a, b) => a + b.n, 0);
    let acc = 0, cut = 1;
    for (let i = 0; i < bx.length - 1; i++) { acc += bx[i].n; if (acc >= total / 2) { cut = i + 1; break; } }
    boxes.splice(bi, 1, bx.slice(0, cut), bx.slice(cut));
  }
  return boxes.map((bx) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (const x of bx) { r += x.r * x.n; g += x.g * x.n; b += x.b * x.n; n += x.n; }
    const c = (v) => Math.min(255, Math.round(((v / n) * 255) / 31));
    return [c(r), c(g), c(b)];
  });
}

/** Pixels -> palette indices (each colour's nearest, remembered). */
function indexer(palette) {
  const memo = new Map();
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let k = memo.get(key);
    if (k !== undefined) return k;
    let best = 1e9;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const d = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 3;
      if (d < best) { best = d; k = i; }
    }
    memo.set(key, k);
    return k;
  };
}

/** GIF's LZW: indices -> sub-blocked bytes, minimum code size 8. */
export function lzw(indices, minSize = 8) {
  const clear = 1 << minSize, eoi = clear + 1;
  const out = [];
  let cur = 0, bits = 0;
  let size = minSize + 1;
  const put = (code) => {
    cur |= code << bits;
    bits += size;
    while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  let dict = new Map();
  let next = eoi + 1;
  put(clear);
  let prefix = indices.length ? indices[0] : -1;
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i];
    const key = prefix * 256 + c;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > (1 << size) && size < 12) size++;
    } else {
      put(clear);
      dict = new Map();
      next = eoi + 1;
      size = minSize + 1;
    }
    prefix = c;
  }
  if (prefix >= 0) put(prefix);
  put(eoi);
  if (bits > 0) out.push(cur & 255);
  // sub-blocks of at most 255 bytes
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) { const n = Math.min(255, out.length - i); blocks.push(n, ...out.slice(i, i + n)); }
  blocks.push(0);
  return blocks;
}

export function encodeGIF({ width, height, frames, loop = 0 }) {
  if (!(width > 0 && height > 0) || !frames?.length) throw new Error('A GIF needs a size and at least one frame');
  const palette = buildPalette(frames);
  const idx = indexer(palette);
  const bytes = [];
  const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
  const str = (s) => { for (const ch of s) bytes.push(ch.charCodeAt(0)); };
  str('GIF89a');
  u16(width); u16(height);
  bytes.push(0xf7, 0, 0); // global table of 256, 8 bits a colour
  for (let i = 0; i < 256; i++) { const c = palette[i] || [0, 0, 0]; bytes.push(c[0], c[1], c[2]); }
  if (loop !== null && loop !== undefined) { bytes.push(0x21, 0xff, 11); str('NETSCAPE2.0'); bytes.push(3, 1); u16(loop); bytes.push(0); }
  const n = width * height;
  let prev = null;
  for (const f of frames) {
    const p = f.rgba;
    const cur = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) cur[i] = idx(p[j], p[j + 1], p[j + 2]);
    // the box of pixels that changed (the whole picture first)
    let x0 = 0, y0 = 0, x1 = width - 1, y1 = height - 1;
    if (prev) {
      x0 = width; y0 = height; x1 = -1; y1 = -1;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (cur[row + x] !== prev[row + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; } // nothing changed: one see-through pixel holds the time
    }
    const w = x1 - x0 + 1, hgt = y1 - y0 + 1;
    const sub = new Uint8Array(w * hgt);
    for (let y = 0; y < hgt; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y0 + y) * width + x0 + x;
        sub[y * w + x] = prev && cur[i] === prev[i] ? TRANSPARENT : cur[i];
      }
    }
    // graphic control: leave the frame in place, index 255 see-through after the first
    bytes.push(0x21, 0xf9, 4, (1 << 2) | (prev ? 1 : 0));
    u16(Math.max(2, Math.round(f.delay ?? 10)));
    bytes.push(TRANSPARENT, 0);
    bytes.push(0x2c); u16(x0); u16(y0); u16(w); u16(hgt); bytes.push(0);
    bytes.push(8);
    for (const b of lzw(sub, 8)) bytes.push(b);
    prev = cur;
  }
  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}
