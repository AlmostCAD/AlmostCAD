// A DXF drawing plotted as a PDF drawing set (#89): each sheet one page as dxfpage.js draws it, every layer of the
// drawing an optional-content layer of the PDF under its own name (the engine's first tier of classes, layers.js; the
// review's Layers list), the text live in Helvetica (exact: a DXF's words are the drawing's own, nothing to decode and
// no OCR). The set then reads as any PDF set does: the review draws it, TAKEOFF lays it under the takeoff, Compare
// compares it, and the PDF can be kept beside the drawing.
//
//   isDxf(bytes) -> bool                       an ASCII DXF (or a binary one: dxfToPdf says how to save it as text)
//   dxfText(bytes) -> string                   its text, by its version and code page
//   await dxfToPdf(bytesOrText, { title }) -> { bytes (the PDF), pages: [{ name, views: [{ x0, y0, x1, y1, ptPerFt,
//                                               scale, model? }] }], xrefs: [the drawings it points at], weights }
import { PDFDocument, PDFName, PDFHexString, PDFString, StandardFonts, StandardFontEmbedder } from '@cantoo/pdf-lib';
import { parseDxf } from './dxf.js';
import { dxfPages } from './dxfpage.js';
import { scaleText } from './sheets.js';

const BINARY = 'AutoCAD Binary DXF';

/** The first bytes of a file as text (Latin-1: a DXF's group codes are ASCII). */
function head(bytes, n = 4096) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < Math.min(n, b.length); i++) s += String.fromCharCode(b[i]);
  return s;
}

/** A DXF drawing: text that starts with a SECTION (after comments), or AutoCAD's binary DXF. */
export function isDxf(bytes) {
  if (typeof bytes === 'string') return /^﻿?\s*(?:999\s*\r?\n[^\r\n]*\r?\n\s*)*0\s*\r?\n\s*SECTION\b/.test(bytes.slice(0, 4096));
  if (!bytes || !bytes.length) return false;
  const t = head(bytes);
  if (t.startsWith(BINARY)) return true;
  return /^(?:\xEF\xBB\xBF)?\s*(?:999\s*\r?\n[^\r\n]*\r?\n\s*)*0\s*\r?\n\s*SECTION\b/.test(t);
}

/**
 * The DXF's text: UTF-8 from AutoCAD 2007 (AC1021) on, before that the code page it names ($DWGCODEPAGE, ANSI_1252
 * when it names none).
 */
export function dxfText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const t = head(b, 65536);
  if (t.startsWith(BINARY)) throw new Error('this is a binary DXF: save the drawing as an ASCII DXF (in AutoCAD: Save As, DXF, Tools > Options > Format ASCII) and open that');
  const ver = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*AC(\d{4})/.exec(t);
  const cp = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*ANSI_(\d{3,4})/i.exec(t);
  let enc = 'utf-8';
  if (ver && Number(ver[1]) < 1021) enc = `windows-${cp ? cp[1] : '1252'}`;
  try { return new TextDecoder(enc).decode(b); } catch { return new TextDecoder('latin1').decode(b); }
}

const HELV = StandardFontEmbedder.for(StandardFonts.Helvetica);
const f3 = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };
const rgb = (hex) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#000000'); return m ? [1, 2, 3].map((k) => f3(parseInt(m[k], 16) / 255)).join(' ') : '0 0 0'; };
const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/** One page's drawing as PDF content: its paths by layer (stroked, or filled even-odd), then its text by layer. */
function contentOf(pg, layerKey) {
  const out = ['1 J 1 j'];
  let open = null;
  const layer = (oc) => {
    const key = oc != null ? layerKey(oc) : null;
    if (key === open) return;
    if (open) out.push('EMC');
    if (key) out.push(`/OC /${key} BDC`);
    open = key;
  };
  // each path's lines and curves in the order they were drawn
  const items = new Map();
  pg.segs.forEach((s) => { (items.get(s.p) || items.set(s.p, []).get(s.p)).push({ k: s.k ?? 0, a: [s.x1, s.y1], b: [s.x2, s.y2] }); });
  pg.curves.forEach((c) => { const q = c.q; (items.get(c.p) || items.set(c.p, []).get(c.p)).push({ k: c.k ?? 0, a: [q[0], q[1]], c: [q[2], q[3], q[4], q[5]], b: [q[6], q[7]] }); });
  let pen = null;
  pg.paths.forEach((p, pi) => {
    const list = (items.get(pi) || []).sort((x, y) => x.k - y.k);
    if (!list.length) return;
    layer(p.oc);
    const fill = p.paint === 'f';
    const want = fill ? `${rgb(p.fill || p.color)} rg` : `${f3(p.w)} w ${rgb(p.color)} RG ${p.dash ? `[${p.dash.map(f3).join(' ')}] 0 d` : '[] 0 d'}`;
    if (want !== pen) { out.push(want); pen = want; }
    let at = null;
    const ops = [];
    for (const it of list) {
      if (!at || !near(at, it.a)) { if (fill && at) ops.push('h'); ops.push(`${f3(it.a[0])} ${f3(it.a[1])} m`); }
      ops.push(it.c ? `${it.c.map(f3).join(' ')} ${f3(it.b[0])} ${f3(it.b[1])} c` : `${f3(it.b[0])} ${f3(it.b[1])} l`);
      at = it.b;
    }
    out.push(ops.join(' '), fill ? 'h f*' : 'S');
  });
  // the text, a line at a time: Helvetica at its size, its width factor as the horizontal scaling
  let fillPen = null;
  for (const t of pg.texts || []) {
    layer(t.oc);
    const col = `${rgb(t.color)} rg`;
    if (col !== fillPen) { out.push(col); fillPen = col; }
    const hexs = HELV.encodeText(t.s).value;
    out.push(`BT /F1 1 Tf ${f3((t.wf || 1) * 100)} Tz ${f3(t.dx * t.em)} ${f3(t.dy * t.em)} ${f3(-t.dy * t.em)} ${f3(t.dx * t.em)} ${f3(t.x)} ${f3(t.y)} Tm <${hexs}> Tj ET`);
  }
  if (open) out.push('EMC');
  return out.join('\n');
}

/**
 * The DXF plotted as a PDF (see the module's words). title: the PDF's title (the drawing's file name). Throws for a
 * binary DXF and for a drawing with nothing to plot.
 */
export async function dxfToPdf(input, { title = '' } = {}) {
  // (0.61.0: a drawing already read - a DWG's model put in parseDxf's shape, dwg.js - is plotted as it is)
  const dxf = input && typeof input === 'object' && !(input instanceof Uint8Array) && Array.isArray(input.entities) ? input : parseDxf(typeof input === 'string' ? input : dxfText(input));
  const pages = dxfPages(dxf);
  if (!pages.length) throw new Error('the drawing has nothing to plot: no sheet (layout) with anything on it, and nothing in its model space');
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = doc.embedStandardFont(StandardFonts.Helvetica);
  // one optional-content layer per drawing layer drawn, in the order first drawn
  const ocgs = new Map();
  const ocgOf = (name) => {
    let o = ocgs.get(name);
    if (!o) {
      const ref = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFHexString.fromText(String(name)) }));
      o = { ref, key: `L${ocgs.size}` };
      ocgs.set(name, o);
    }
    return o;
  };
  const out = [];
  for (const { name, page: pg } of pages) {
    const [x0, y0, x1, y1] = pg.view;
    const page = doc.addPage([Math.max(1, x1 - x0), Math.max(1, y1 - y0)]);
    const used = new Map();
    const content = contentOf(pg, (oc) => { const o = ocgOf(oc); used.set(o.key, o.ref); return o.key; });
    const stream = doc.context.flateStream(content);
    page.node.set(PDFName.of('Contents'), doc.context.register(stream));
    page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: font.ref }, ...(used.size ? { Properties: Object.fromEntries(used) } : {}) }));
    out.push({
      name,
      views: (pg.viewports || []).map((v) => ({ x0: v.box[0], y0: v.box[1], x1: v.box[2], y1: v.box[3], ptPerFt: v.ptPerFt, scale: scaleText(v.ptPerFt), ...(v.model ? { model: true } : {}) })),
    });
  }
  if (ocgs.size) {
    const refs = [...ocgs.values()].map((o) => o.ref);
    doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: refs, D: { Name: PDFString.of('Layers'), Order: refs, ON: refs } }));
  }
  if (title) doc.setTitle(title, { showInWindowTitleBar: false });
  doc.setProducer('AlmostTakeoff');
  doc.setCreator('AlmostTakeoff: plotted from DXF');
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, pages: out, xrefs: pages.xrefs || [], weights: !!pages.weights, layers: [...ocgs.keys()] };
}
