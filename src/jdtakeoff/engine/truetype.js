// A small TrueType reader (pure, Node-tested): just what reading a drawing set's dead text needs from an embedded font
// program (a PDF's FontFile2): the glyph id of each character code (cmap formats 0, 4, 6, 12), the glyph count, the
// advance widths, the glyph names when the 'post' table carries them, a fingerprint of a glyph's outline (to tell the
// same glyph in another copy of the font) and its contours and box (to tell what kind of mark it is when nothing names
// it: fontorder.js). Never throws on a damaged font: readFont returns null.
//
//   font = { numGlyphs, unitsPerEm, cmaps: [{ platform, encoding, format, map: Map(code -> gid) }],
//            postFormat, postNames (array by gid, or null), advances (array by gid), hasGlyf, capHeight (OS/2, or 0),
//            glyphEmpty(gid), glyphBox(gid) -> { nc, x0, y0, x1, y1 } (thousandths of the em), outlineKey(gid),
//            (0.113.0, sketch Text) glyphContours(gid) -> [[{ x, y, on }]] in font units (composites put together),
//            ascender, descender (hhea, font units) }

const tag4 = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

/** The tables of an sfnt: { tag: { offset, length } }, or null when the bytes are not a TrueType font. */
function tableDir(dv) {
  if (dv.byteLength < 12) return null;
  const ver = dv.getUint32(0);
  // 0x00010000 = TrueType outlines, 'true' = old Apple TrueType; 'OTTO' (CFF) has no glyf and is read for its cmap only
  if (ver !== 0x00010000 && ver !== 0x74727565 && ver !== 0x4f54544f) return null;
  const n = dv.getUint16(4);
  if (12 + n * 16 > dv.byteLength) return null;
  const out = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    const tag = tag4(dv, o);
    const offset = dv.getUint32(o + 8), length = dv.getUint32(o + 12);
    if (offset + length <= dv.byteLength + 3) out[tag] = { offset, length: Math.min(length, dv.byteLength - offset) };
  }
  return out;
}

function readCmapSub(dv, o, end) {
  const format = dv.getUint16(o);
  const map = new Map();
  if (format === 0) {
    for (let c = 0; c < 256 && o + 6 + c < end; c++) {
      const g = dv.getUint8(o + 6 + c);
      if (g) map.set(c, g);
    }
  } else if (format === 4) {
    const segX2 = dv.getUint16(o + 6);
    const seg = segX2 / 2;
    const ends = o + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    if (ranges + segX2 > end) return { format, map };
    for (let s = 0; s < seg; s++) {
      const e = dv.getUint16(ends + 2 * s), st = dv.getUint16(starts + 2 * s);
      const delta = dv.getInt16(deltas + 2 * s), ro = dv.getUint16(ranges + 2 * s);
      if (st > e) continue;
      for (let c = st; c <= e && c !== 0xffff; c++) {
        let g;
        if (ro === 0) g = (c + delta) & 0xffff;
        else {
          const at = ranges + 2 * s + ro + 2 * (c - st);
          if (at + 2 > end) continue;
          g = dv.getUint16(at);
          if (g) g = (g + delta) & 0xffff;
        }
        if (g) map.set(c, g);
      }
    }
  } else if (format === 6) {
    const first = dv.getUint16(o + 6), count = dv.getUint16(o + 8);
    for (let i = 0; i < count && o + 10 + 2 * i + 2 <= end; i++) {
      const g = dv.getUint16(o + 10 + 2 * i);
      if (g) map.set(first + i, g);
    }
  } else if (format === 12) {
    const groups = dv.getUint32(o + 12);
    for (let i = 0; i < groups && o + 16 + 12 * i + 12 <= end; i++) {
      const q = o + 16 + 12 * i;
      const a = dv.getUint32(q), b = dv.getUint32(q + 4), g0 = dv.getUint32(q + 8);
      if (b < a || b - a > 0x10000) continue;
      for (let c = a; c <= b; c++) if (g0 + (c - a)) map.set(c, g0 + (c - a));
    }
  }
  return { format, map };
}

function readCmaps(dv, t) {
  if (!t) return [];
  const o = t.offset, end = t.offset + t.length;
  const n = dv.getUint16(o + 2);
  const out = [];
  for (let i = 0; i < n && o + 4 + 8 * i + 8 <= end; i++) {
    const platform = dv.getUint16(o + 4 + 8 * i), encoding = dv.getUint16(o + 6 + 8 * i);
    const sub = o + dv.getUint32(o + 8 + 8 * i);
    if (sub + 4 > end) continue;
    try {
      const { format, map } = readCmapSub(dv, sub, end);
      out.push({ platform, encoding, format, map });
    } catch {
      /* a damaged subtable: the others still count */
    }
  }
  return out;
}

function readPostNames(dv, t, numGlyphs, stdNames) {
  if (!t) return { format: null, names: null };
  const o = t.offset, end = t.offset + t.length;
  const format = dv.getUint32(o) / 65536;
  if (format !== 2 || !stdNames) return { format, names: format === 1 ? stdNames.slice(0, Math.min(258, numGlyphs)) : null };
  const n = dv.getUint16(o + 32);
  const idx = [];
  for (let i = 0; i < n && o + 34 + 2 * i + 2 <= end; i++) idx.push(dv.getUint16(o + 34 + 2 * i));
  const pascal = [];
  for (let p = o + 34 + 2 * n; p < end;) {
    const len = dv.getUint8(p);
    let s = '';
    for (let k = 1; k <= len && p + k < end; k++) s += String.fromCharCode(dv.getUint8(p + k));
    pascal.push(s);
    p += 1 + len;
  }
  const names = idx.map((k) => (k < 258 ? stdNames[k] : pascal[k - 258] ?? ''));
  return { format, names };
}

function readAdvances(dv, tables, numGlyphs) {
  const hhea = tables.hhea, hmtx = tables.hmtx;
  if (!hhea || !hmtx) return [];
  const nLong = dv.getUint16(hhea.offset + 34);
  const out = new Array(numGlyphs).fill(0);
  let last = 0;
  for (let g = 0; g < numGlyphs; g++) {
    if (g < nLong) {
      const at = hmtx.offset + 4 * g;
      if (at + 2 > hmtx.offset + hmtx.length) break;
      last = dv.getUint16(at);
    }
    out[g] = last;
  }
  return out;
}

/** FNV-1a over a string: a short fingerprint. */
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Reads a TrueType font program. stdNames: the standard Macintosh glyph names (to read a 'post' table of format 1 or
 * 2). -> font or null.
 */
export function readFont(bytes, { stdNames = null } = {}) {
  try {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const tables = tableDir(dv);
    if (!tables) return null;
    const numGlyphs = tables.maxp ? dv.getUint16(tables.maxp.offset + 4) : 0;
    const unitsPerEm = tables.head ? dv.getUint16(tables.head.offset + 18) || 1000 : 1000;
    const locLong = tables.head ? dv.getInt16(tables.head.offset + 50) === 1 : false;
    const cmaps = readCmaps(dv, tables.cmap);
    const post = readPostNames(dv, tables.post, numGlyphs, stdNames);
    const advances = readAdvances(dv, tables, numGlyphs);
    const loca = tables.loca, glyf = tables.glyf;
    const glyphRange = (g) => {
      if (!loca || !glyf || g < 0 || g >= numGlyphs) return null;
      const a = locLong ? dv.getUint32(loca.offset + 4 * g) : dv.getUint16(loca.offset + 2 * g) * 2;
      const b = locLong ? dv.getUint32(loca.offset + 4 * g + 4) : dv.getUint16(loca.offset + 2 * g + 2) * 2;
      if (b < a || glyf.offset + b > dv.byteLength) return null;
      return [glyf.offset + a, glyf.offset + b];
    };
    const outlineKey = (g, depth = 0) => {
      const r = glyphRange(g);
      if (!r) return null;
      const [a, b] = r;
      if (b === a) return 'empty';
      const nc = dv.getInt16(a);
      const xMin = dv.getInt16(a + 2), yMin = dv.getInt16(a + 4), xMax = dv.getInt16(a + 6), yMax = dv.getInt16(a + 8);
      const q = (v) => Math.round((v * 1000) / unitsPerEm);
      if (nc < 0) {
        // a composite: its parts (their own keys) and where they sit
        if (depth > 4) return null;
        let p = a + 10;
        const parts = [];
        for (let guard = 0; guard < 64 && p + 4 <= b; guard++) {
          const flags = dv.getUint16(p), gi = dv.getUint16(p + 2);
          p += 4;
          let dx, dy;
          if (flags & 1) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2); p += 4; } else { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); p += 2; }
          if (flags & 8) p += 2; else if (flags & 0x40) p += 4; else if (flags & 0x80) p += 8;
          parts.push(`${outlineKey(gi, depth + 1)}@${q(dx)},${q(dy)}`);
          if (!(flags & 0x20)) break;
        }
        return fnv(`c|${parts.join(';')}`);
      }
      // a simple glyph: its contours' points (on / off the curve), in thousandths of the em
      let p = a + 10;
      const ends = [];
      for (let i = 0; i < nc; i++) { ends.push(dv.getUint16(p)); p += 2; }
      const nPts = nc ? ends[nc - 1] + 1 : 0;
      const insLen = dv.getUint16(p);
      p += 2 + insLen;
      const flags = [];
      while (flags.length < nPts && p < b) {
        const f = dv.getUint8(p++);
        flags.push(f);
        if (f & 8) { const rep = dv.getUint8(p++); for (let k = 0; k < rep; k++) flags.push(f); }
      }
      const xs = [], ys = [];
      let x = 0;
      for (let i = 0; i < nPts; i++) {
        const f = flags[i];
        if (f & 2) { const d = dv.getUint8(p++); x += f & 16 ? d : -d; } else if (!(f & 16)) { x += dv.getInt16(p); p += 2; }
        xs.push(x);
      }
      let y = 0;
      for (let i = 0; i < nPts; i++) {
        const f = flags[i];
        if (f & 4) { const d = dv.getUint8(p++); y += f & 32 ? d : -d; } else if (!(f & 32)) { y += dv.getInt16(p); p += 2; }
        ys.push(y);
      }
      let s = `s|${nc}|${q(xMin)},${q(yMin)},${q(xMax)},${q(yMax)}|${ends.join(',')}|`;
      for (let i = 0; i < nPts; i++) s += `${q(xs[i])},${q(ys[i])}${flags[i] & 1 ? '' : '~'};`;
      return fnv(s);
    };
    // a glyph's contours and box in thousandths of the em: { nc, x0, y0, x1, y1 } (a composite: its parts together)
    const glyphBox = (g, depth = 0) => {
      const r = glyphRange(g);
      if (!r) return null;
      const [a, b] = r;
      if (b === a) return { nc: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
      const q = (v) => Math.round((v * 1000) / unitsPerEm);
      const nc = dv.getInt16(a);
      const box = { nc, x0: q(dv.getInt16(a + 2)), y0: q(dv.getInt16(a + 4)), x1: q(dv.getInt16(a + 6)), y1: q(dv.getInt16(a + 8)) };
      if (nc >= 0 || depth > 4) return box;
      // a composite: the box its header gives, the contours of its parts
      let p = a + 10, n = 0;
      for (let guard = 0; guard < 64 && p + 4 <= b; guard++) {
        const flags = dv.getUint16(p), gi = dv.getUint16(p + 2);
        p += 4 + (flags & 1 ? 4 : 2);
        if (flags & 8) p += 2; else if (flags & 0x40) p += 4; else if (flags & 0x80) p += 8;
        n += glyphBox(gi, depth + 1)?.nc || 0;
        if (!(flags & 0x20)) break;
      }
      box.nc = n;
      return box;
    };
    // (0.113.0) a glyph's contours in font units, points on (true) and off (false) the curve; a composite's parts placed
    // by their offsets and scales (the sketch's Text draws letters with them)
    const glyphContours = (g, depth = 0) => {
      const r = glyphRange(g);
      if (!r) return [];
      const [a, b] = r;
      if (b === a) return [];
      const nc = dv.getInt16(a);
      if (nc < 0) {
        if (depth > 4) return [];
        let p = a + 10;
        const out = [];
        for (let guard = 0; guard < 64 && p + 4 <= b; guard++) {
          const flags = dv.getUint16(p), gi = dv.getUint16(p + 2);
          p += 4;
          let dx = 0, dy = 0;
          if (flags & 1) { if (flags & 2) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2); } p += 4; } else { if (flags & 2) { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); } p += 2; }
          let m = [1, 0, 0, 1];
          const f2 = (o) => dv.getInt16(o) / 16384;
          if (flags & 8) { const k = f2(p); m = [k, 0, 0, k]; p += 2; } else if (flags & 0x40) { m = [f2(p), 0, 0, f2(p + 2)]; p += 4; } else if (flags & 0x80) { m = [f2(p), f2(p + 2), f2(p + 4), f2(p + 6)]; p += 8; }
          for (const c of glyphContours(gi, depth + 1)) out.push(c.map((q) => ({ x: m[0] * q.x + m[2] * q.y + dx, y: m[1] * q.x + m[3] * q.y + dy, on: q.on })));
          if (!(flags & 0x20)) break;
        }
        return out;
      }
      let p = a + 10;
      const ends = [];
      for (let i = 0; i < nc; i++) { ends.push(dv.getUint16(p)); p += 2; }
      const nPts = nc ? ends[nc - 1] + 1 : 0;
      const insLen = dv.getUint16(p);
      p += 2 + insLen;
      const flags = [];
      while (flags.length < nPts && p < b) {
        const f = dv.getUint8(p++);
        flags.push(f);
        if (f & 8) { const rep = dv.getUint8(p++); for (let k = 0; k < rep; k++) flags.push(f); }
      }
      const xs = [], ys = [];
      let x = 0;
      for (let i = 0; i < nPts; i++) {
        const f = flags[i];
        if (f & 2) { const d = dv.getUint8(p++); x += f & 16 ? d : -d; } else if (!(f & 16)) { x += dv.getInt16(p); p += 2; }
        xs.push(x);
      }
      let y = 0;
      for (let i = 0; i < nPts; i++) {
        const f = flags[i];
        if (f & 4) { const d = dv.getUint8(p++); y += f & 32 ? d : -d; } else if (!(f & 32)) { y += dv.getInt16(p); p += 2; }
        ys.push(y);
      }
      const out = [];
      let s0 = 0;
      for (const e of ends) {
        const c = [];
        for (let i = s0; i <= e && i < nPts; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
        if (c.length) out.push(c);
        s0 = e + 1;
      }
      return out;
    };
    const hh = tables.hhea;
    const ascender = hh ? dv.getInt16(hh.offset + 4) : Math.round(unitsPerEm * 0.8);
    const descender = hh ? dv.getInt16(hh.offset + 6) : -Math.round(unitsPerEm * 0.2);
    const os2 = tables['OS/2'];
    const capHeight = os2 && os2.length >= 90 && dv.getUint16(os2.offset) >= 2 ? Math.round((dv.getInt16(os2.offset + 88) * 1000) / unitsPerEm) : 0;
    return {
      numGlyphs, unitsPerEm, cmaps, postFormat: post.format, postNames: post.names, advances, hasGlyf: !!(loca && glyf), capHeight,
      glyphEmpty: (g) => { const r = glyphRange(g); return r ? r[0] === r[1] : true; },
      glyphBox: (g) => { try { return glyphBox(g); } catch { return null; } },
      outlineKey: (g) => { try { return outlineKey(g); } catch { return null; } },
      glyphContours: (g) => { try { return glyphContours(g); } catch { return []; } },
      ascender, descender,
    };
  } catch {
    return null;
  }
}

/**
 * The glyph id of each character code of a simple (one-byte) TrueType font as a PDF shows it: the (1,0) Macintosh
 * cmap, else the (3,0) symbol cmap (codes at 0xF000 + code, or the bare code), else the (3,1) Unicode cmap. -> Map.
 */
export function simpleCodeToGid(font) {
  const out = new Map();
  if (!font) return out;
  const pick = (p, e) => font.cmaps.find((c) => c.platform === p && c.encoding === e);
  const mac = pick(1, 0), sym = pick(3, 0), uni = pick(3, 1);
  if (mac) for (const [c, g] of mac.map) if (c < 256 && !out.has(c)) out.set(c, g);
  if (sym) {
    for (const [c, g] of sym.map) {
      const code = c >= 0xf000 && c <= 0xf0ff ? c - 0xf000 : c < 256 ? c : -1;
      if (code >= 0 && !out.has(code)) out.set(code, g);
    }
  }
  if (!out.size && uni) for (const [c, g] of uni.map) if (c < 256 && !out.has(c)) out.set(c, g);
  return out;
}
