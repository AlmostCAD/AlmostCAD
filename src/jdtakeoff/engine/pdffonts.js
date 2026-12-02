// The fonts of a drawing set as the PDF file holds them (pdf-lib): what pdf.js does not hand over - whether a font
// carries a ToUnicode map, and its embedded program (FontFile2) with the original glyph ids. One read per font object,
// shared by every page that uses it.
//
//   const raw = await openRawFonts(bytes)
//   raw.pageFonts(pageIndex)  -> Map(name -> info): every font the page and its forms use, by BaseFont name (a Type0
//                                font also by its descendant's name, which is the name pdf.js gives it)
//   info = { name, subtype ('TrueType' | 'Type0' | 'Type1' | 'Type3' | ...), cid (a Type0), toUnicode (bool),
//            encoding (a name, or 'differences'), symbolic (bool), program (Uint8Array | null),
//            programKind ('FontFile2' | 'FontFile3' | 'FontFile' | null), cidToGid ('Identity' | Uint16Array | null) }
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, PDFStream, PDFRef, PDFNumber, decodePDFRawStream } from '@cantoo/pdf-lib';

const N = (s) => PDFName.of(s);
const nameOf = (v) => (v instanceof PDFName ? v.decodeText() : v == null ? '' : String(v));

function streamBytes(s) {
  if (!s) return null;
  try {
    if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
    if (s instanceof PDFStream && typeof s.getContents === 'function') return s.getContents();
  } catch {
    /* a stream that does not decode: no program */
  }
  return null;
}

export async function openRawFonts(bytes) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  const ctx = doc.context;
  const look = (v) => (v instanceof PDFRef ? ctx.lookup(v) : v);
  const pages = doc.getPages();
  const byRef = new Map(); // font dict ref (or the dict) -> info

  function fontInfo(dict) {
    const subtype = nameOf(dict.get(N('Subtype')));
    let name = nameOf(dict.get(N('BaseFont')));
    const info = { name, names: [name], subtype, cid: false, toUnicode: !!dict.get(N('ToUnicode')), encoding: '', symbolic: false, program: null, programKind: null, cidToGid: null };
    const enc = look(dict.get(N('Encoding')));
    if (enc instanceof PDFName) info.encoding = nameOf(enc);
    else if (enc instanceof PDFDict) info.encoding = enc.get(N('Differences')) ? 'differences' : nameOf(enc.get(N('BaseEncoding')));
    let fdHolder = dict;
    if (subtype === 'Type0') {
      info.cid = true;
      const desc = look(dict.get(N('DescendantFonts')));
      const d0 = desc instanceof PDFArray ? look(desc.get(0)) : null;
      if (d0 instanceof PDFDict) {
        fdHolder = d0;
        const dn = nameOf(d0.get(N('BaseFont')));
        if (dn && !info.names.includes(dn)) info.names.push(dn);
        info.descendant = nameOf(d0.get(N('Subtype')));
        const c2g = look(d0.get(N('CIDToGIDMap')));
        if (c2g instanceof PDFName) info.cidToGid = nameOf(c2g);
        else if (c2g instanceof PDFStream) {
          const b = streamBytes(c2g);
          if (b) {
            const m = new Uint16Array(b.length >> 1);
            for (let i = 0; i < m.length; i++) m[i] = (b[2 * i] << 8) | b[2 * i + 1];
            info.cidToGid = m;
          }
        } else info.cidToGid = 'Identity';
      }
    }
    const fd = look(fdHolder.get(N('FontDescriptor')));
    if (fd instanceof PDFDict) {
      const flags = look(fd.get(N('Flags')));
      if (flags instanceof PDFNumber) info.symbolic = !!(flags.asNumber() & 4);
      for (const k of ['FontFile2', 'FontFile3', 'FontFile']) {
        const s = look(fd.get(N(k)));
        if (s) {
          info.programKind = k;
          info.program = streamBytes(s);
          break;
        }
      }
    }
    return info;
  }

  /** The fonts of a resources dict and of the forms (and their forms) it draws. */
  function collect(res, out, seen) {
    res = look(res);
    if (!(res instanceof PDFDict) || seen.has(res)) return;
    seen.add(res);
    const fonts = look(res.get(N('Font')));
    if (fonts instanceof PDFDict) {
      for (const [, v] of fonts.entries()) {
        const key = v instanceof PDFRef ? v.toString() : v;
        let info = byRef.get(key);
        if (!info) {
          const d = look(v);
          if (!(d instanceof PDFDict)) continue;
          try { info = fontInfo(d); } catch { continue; }
          byRef.set(key, info);
          // a Type3 font draws with its own resources (its glyphs may use other fonts)
          if (info.subtype === 'Type3') collect(d.get(N('Resources')), out, seen);
        }
        for (const n of info.names) if (n && !out.has(n)) out.set(n, info);
      }
    }
    const xo = look(res.get(N('XObject')));
    if (xo instanceof PDFDict) {
      for (const [, v] of xo.entries()) {
        const s = look(v);
        if (!(s instanceof PDFStream)) continue;
        if (nameOf(s.dict.get(N('Subtype'))) !== 'Form') continue;
        collect(s.dict.get(N('Resources')), out, seen);
      }
    }
  }

  const cache = new Map();
  return {
    pageCount: pages.length,
    pageFonts(i) {
      if (cache.has(i)) return cache.get(i);
      const out = new Map();
      const pg = pages[i];
      if (pg) {
        try { collect(pg.node.Resources(), out, new Set()); } catch { /* a page without readable resources */ }
      }
      cache.set(i, out);
      return out;
    },
  };
}

/** The font of a page pdf.js named (its font object's name: the BaseFont, subset tag and all). */
export function fontByName(fonts, name) {
  if (!name) return null;
  if (fonts.has(name)) return fonts.get(name);
  // pdf.js may drop or keep a style suffix differently ("Arial,Bold" / "Arial-Bold"): the same subset tag + family
  const tag = /^([A-Z]{6})\+/.exec(name)?.[1];
  if (tag) for (const [k, v] of fonts) if (k.startsWith(`${tag}+`)) return v;
  for (const [k, v] of fonts) if (k.startsWith(name) || name.startsWith(k)) return v;
  return null;
}
