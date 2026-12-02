// One page of a drawing set as the takeoff reads it (pure apart from the pdf.js page it is given): every glyph with
// its character code, its font and where it sits, and every drawn line, box and curve - all in the page's points AS
// THE SHEET IS SHOWN (its /Rotate applied, y up, from the shown sheet's bottom left: engine 1.7). A page with no
// rotation reads in PDF user space as before; a turned one (most sets plot a landscape sheet on a portrait page and
// turn it) reads upright, so its schedules, titles and plans read the way a person reads them. `toUserPt` takes a
// point back to PDF user space (unrotated), the space JD PDF and the TAKEOFF sheet use.
//
// pdf.js's operator list is walked the way its canvas draws it (save / restore, the CTM, forms, the text state and
// matrix, TJ spacing), so a glyph's place here is where pdf.js draws it.
//
//   page = { n, view: [x0, y0, x1, y1] (the shown sheet), rotate, userView (the PDF's own box), shown (the matrix from
//            user space into the shown frame), fonts: { loadedName: { name, type, missing } },
//            glyphs: [{ c, f, u, x, y, dx, dy, size, adv, sp, oc, inv }],   c = the code, f = the font's loadedName,
//                                                                          u = pdf.js's character, (dx, dy) = baseline,
//                                                                          inv = drawn invisible (a scan's text layer)
//            segs:   [{ x1, y1, x2, y2, p }],                              p = the path it belongs to
//            curves: [{ q: [x0, y0, x1, y1, x2, y2, x3, y3], p }],
//            paths:  [{ s, n, c0, nc, closed, paint, w, color, fill, dash, oc }],  paint 's' stroke, 'f' fill,
//                                                                          'b' both; w = line width in points
//            images: [{ x0, y0, x1, y1 }],                                  every picture's box (scans: ocr.js)
//            turn }                                                         (engine 1.20) the quarter turns the sheet
//                                                                          was found drawn at on its page (turnPage)

const IDENT = [1, 0, 0, 1, 0, 0];
const mul = (m1, m2) => [
  m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];
const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/**
 * The page as it is shown: { m (PDF user space -> the shown frame, y up, from the shown sheet's bottom left), view }.
 * /Rotate turns the page clockwise when shown; pdf.js's page viewport does the same (with y down).
 */
export function shownFrame(view, rotate) {
  const [x0, y0, x1, y1] = view;
  const r = (((Math.round(+rotate || 0) % 360) + 360) % 360);
  if (r === 90) return { m: [0, -1, 1, 0, -y0, x1], view: [0, 0, y1 - y0, x1 - x0] };
  if (r === 180) return { m: [-1, 0, 0, -1, x1, y1], view: [0, 0, x1 - x0, y1 - y0] };
  if (r === 270) return { m: [0, 1, -1, 0, y1, -x0], view: [0, 0, y1 - y0, x1 - x0] };
  return { m: IDENT.slice(), view: view.slice() };
}

/** The inverse of an affine matrix [a, b, c, d, e, f]. */
export function invertMatrix(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det].map((v) => v + 0); // (no -0)
}

/** A point of a page read here (the shown frame) back in PDF user space (unrotated). pg: the page (its `shown`). */
export function toUserPt(pg, x, y) {
  const m = pg && pg.shown ? invertMatrix(pg.shown) : IDENT;
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * (engine 1.20) A sheet drawn turned on its page (its text running up, down or upside down with no /Rotate to turn it
 * back, or the wrong one) read the right way up: every point of the page turned `deg` (90, 180 or 270) further, the way
 * /Rotate turns a page when it is shown - its view, rotate and shown matrix become those of the sheet upright, so the rest
 * of the reading reads it as any sheet, and maps back through the frame as before (toUserPt; exports.js sheetPlacement
 * gives TAKEOFF the whole turn as rotation_deg). The glyphs (and their baselines), lines, curves, pictures and the lines
 * read from pictures (rsegs) are moved in place. -> the matrix that took the old points to the new ones (null: no turn).
 */
export function turnPage(pg, deg) {
  const turn = (((Math.round((+deg || 0) / 90) * 90) % 360) + 360) % 360;
  if (!turn) return null;
  const rot = ((pg.rotate || 0) + turn) % 360;
  const fr = shownFrame(pg.userView || pg.view, rot);
  const D = mul(fr.m, invertMatrix(pg.shown || IDENT));
  const P = (x, y) => [D[0] * x + D[2] * y + D[4], D[1] * x + D[3] * y + D[5]];
  for (const g of pg.glyphs || []) {
    [g.x, g.y] = P(g.x, g.y);
    const dx = D[0] * g.dx + D[2] * g.dy, dy = D[1] * g.dx + D[3] * g.dy;
    g.dx = dx + 0; g.dy = dy + 0; // (no -0)
  }
  for (const s of [...(pg.segs || []), ...(pg.rsegs || [])]) { [s.x1, s.y1] = P(s.x1, s.y1); [s.x2, s.y2] = P(s.x2, s.y2); }
  for (const c of pg.curves || []) for (let k = 0; k < 8; k += 2) [c.q[k], c.q[k + 1]] = P(c.q[k], c.q[k + 1]);
  for (const im of pg.images || []) {
    const pts = [[im.x0, im.y0], [im.x1, im.y0], [im.x0, im.y1], [im.x1, im.y1]].map(([x, y]) => P(x, y));
    im.x0 = Math.min(...pts.map((p) => p[0])); im.x1 = Math.max(...pts.map((p) => p[0]));
    im.y0 = Math.min(...pts.map((p) => p[1])); im.y1 = Math.max(...pts.map((p) => p[1]));
    if (im.m) im.m = mul(D, im.m);
  }
  pg.view = fr.view;
  pg.rotate = rot;
  pg.shown = fr.m;
  pg.turn = ((pg.turn || 0) + turn) % 360;
  return D;
}

/** Reads a pdf.js page (PDFPageProxy). pdfjs: the pdf.js module (its OPS and AnnotationMode). */
export async function readPage(page, pdfjs) {
  const { OPS } = pdfjs;
  const DRAW = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 };
  const ops = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode?.DISABLE ?? 0 });
  const frame = shownFrame(page.view, page.rotate || 0);
  const out = {
    n: page.pageNumber, view: frame.view, rotate: page.rotate || 0, userView: page.view.slice(), shown: frame.m, fonts: {},
    glyphs: [], segs: [], curves: [], paths: [], images: [],
  };
  let st = {
    ctm: frame.m, lw: 1, color: '#000000', fill: '#000000', dash: false,
    font: null, fontName: '', fontSize: 0, fontDir: 1, fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, tm: IDENT, x: 0, y: 0, lx: 0, ly: 0, tr: 0,
  };
  const stack = [];
  const ocStack = [];
  const oc = () => (ocStack.length ? ocStack[ocStack.length - 1] : null);
  const fontObj = (name) => {
    if (!(name in out.fonts)) {
      let fo = null;
      try { fo = page.commonObjs.has(name) ? page.commonObjs.get(name) : null; } catch { fo = null; }
      out.fonts[name] = fo ? { name: String(fo.name || ''), type: String(fo.type || ''), missing: !!fo.missingFile, t3: !!fo.isType3Font, fontMatrix: fo.fontMatrix || null, vertical: !!fo.vertical } : { name: '', type: '', missing: true };
    }
    return out.fonts[name];
  };

  function addPath(op, data) {
    const paint = op === OPS.stroke || op === OPS.closeStroke ? 's'
      : op === OPS.fill || op === OPS.eoFill ? 'f'
        : op === OPS.fillStroke || op === OPS.eoFillStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke ? 'b' : null;
    if (!paint || !data) return; // a clip path or an empty one: nothing drawn
    const m = st.ctm;
    const P = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const pi = out.paths.length;
    const path = { s: out.segs.length, n: 0, c0: out.curves.length, nc: 0, closed: false, paint, w: st.lw * scaleOf(m), color: st.color, fill: st.fill, dash: st.dash, oc: oc() };
    let cx = 0, cy = 0, sx = 0, sy = 0, started = false;
    for (let i = 0; i < data.length;) {
      const k = data[i++];
      if (k === DRAW.moveTo) {
        [cx, cy] = P(data[i++], data[i++]);
        sx = cx; sy = cy; started = true;
      } else if (k === DRAW.lineTo) {
        const [x, y] = P(data[i++], data[i++]);
        if (started && (x !== cx || y !== cy)) out.segs.push({ x1: cx, y1: cy, x2: x, y2: y, p: pi });
        cx = x; cy = y;
      } else if (k === DRAW.curveTo) {
        const [x1, y1] = P(data[i++], data[i++]);
        const [x2, y2] = P(data[i++], data[i++]);
        const [x3, y3] = P(data[i++], data[i++]);
        out.curves.push({ q: [cx, cy, x1, y1, x2, y2, x3, y3], p: pi });
        cx = x3; cy = y3;
      } else if (k === DRAW.quadraticCurveTo) {
        const [x1, y1] = P(data[i++], data[i++]);
        const [x2, y2] = P(data[i++], data[i++]);
        // as a cubic
        out.curves.push({ q: [cx, cy, cx + (2 / 3) * (x1 - cx), cy + (2 / 3) * (y1 - cy), x2 + (2 / 3) * (x1 - x2), y2 + (2 / 3) * (y1 - y2), x2, y2], p: pi });
        cx = x2; cy = y2;
      } else if (k === DRAW.closePath) {
        if (started && (cx !== sx || cy !== sy)) out.segs.push({ x1: cx, y1: cy, x2: sx, y2: sy, p: pi });
        path.closed = true;
        cx = sx; cy = sy;
      } else break; // an operator this reader does not know: the rest of the path is not read
    }
    path.n = out.segs.length - path.s;
    path.nc = out.curves.length - path.c0;
    if (path.n || path.nc) out.paths.push(path);
  }

  function showText(glyphs) {
    const f = st.font;
    const size = st.fontSize;
    if (!f || !size) return;
    const fm = st.fontMatrix || [0.001, 0, 0, 0.001, 0, 0];
    const adv = size * fm[0];
    const hs = st.hs * st.fontDir;
    const M = mul(st.ctm, st.tm);
    // the baseline direction and the size of the em in page points
    const bx = M[0] * hs, by = M[1] * hs;
    const bl = Math.hypot(bx, by) || 1;
    const dx = bx / bl, dy = by / bl;
    const em = size * Math.hypot(M[2], M[3]);
    let x = 0;
    for (const g of glyphs) {
      if (typeof g === 'number') { x -= (g * size) / 1000; continue; }
      if (!g) continue;
      const spacing = (g.isSpace ? st.ws : 0) + st.cs;
      const w = (g.width || 0) * adv;
      const tx = st.x + x * hs, ty = st.y + st.rise;
      const px = M[0] * tx + M[2] * ty + M[4], py = M[1] * tx + M[3] * ty + M[5];
      const cw = w + spacing * st.fontDir;
      // the advance along the baseline in page points (bl carries the horizontal scale and the matrices' own)
      // (engine 1.20: text drawn invisible - render mode 3 or 7, a scan's text layer - is marked: textlayer.js judges it)
      out.glyphs.push({ c: g.originalCharCode, f: st.fontName, u: g.unicode || '', x: px, y: py, dx, dy, size: em, adv: w * bl, sp: !!g.isSpace, oc: oc(), ...(st.tr === 3 || st.tr === 7 ? { inv: true } : {}) });
      x += cw;
    }
    st.x += x * hs;
  }

  const { fnArray, argsArray } = ops;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const a = argsArray[i];
    switch (fn) {
      case OPS.save: stack.push(st); st = { ...st }; break;
      case OPS.restore: if (stack.length) st = stack.pop(); break;
      case OPS.transform: st.ctm = mul(st.ctm, a); break;
      case OPS.paintFormXObjectBegin:
        stack.push(st); st = { ...st };
        if (a[0]) st.ctm = mul(st.ctm, a[0]);
        break;
      case OPS.paintFormXObjectEnd: if (stack.length) st = stack.pop(); break;
      case OPS.beginGroup: stack.push(st); st = { ...st }; break;
      case OPS.endGroup: if (stack.length) st = stack.pop(); break;
      case OPS.setLineWidth: st.lw = a[0]; break;
      case OPS.setDash: st.dash = Array.isArray(a[0]) ? a[0].length > 0 : !!(a[0] && a[0].length); break;
      case OPS.setStrokeRGBColor: st.color = typeof a[0] === 'string' ? a[0] : st.color; break;
      case OPS.setFillRGBColor: st.fill = typeof a[0] === 'string' ? a[0] : st.fill; break;
      case OPS.setGState:
        for (const [k, v] of a[0] || []) {
          if (k === 'LW') st.lw = v;
          else if (k === 'D') st.dash = Array.isArray(v?.[0]) && v[0].length > 0;
          else if (k === 'Font') { st.fontName = v[0]; const fo = fontObj(v[0]); st.font = fo; st.fontSize = Math.abs(v[1]); st.fontDir = v[1] < 0 ? -1 : 1; st.fontMatrix = fo.fontMatrix || [0.001, 0, 0, 0.001, 0, 0]; }
        }
        break;
      case OPS.constructPath: addPath(a[0], a[1]?.[0]); break;
      case OPS.beginText: st.tm = IDENT; st.x = st.lx = 0; st.y = st.ly = 0; break;
      case OPS.setFont: {
        st.fontName = a[0];
        const fo = fontObj(a[0]);
        st.font = fo;
        st.fontSize = Math.abs(a[1]);
        st.fontDir = a[1] < 0 ? -1 : 1;
        st.fontMatrix = fo.fontMatrix || [0.001, 0, 0, 0.001, 0, 0];
        break;
      }
      case OPS.setTextMatrix: st.tm = Array.isArray(a[0]) || ArrayBuffer.isView(a[0]) ? Array.from(a[0]) : Array.from(a); st.x = st.lx = 0; st.y = st.ly = 0; break;
      case OPS.moveText: st.x = st.lx += a[0]; st.y = st.ly += a[1]; break;
      case OPS.setLeadingMoveText: st.lead = a[1]; st.x = st.lx += a[0]; st.y = st.ly += a[1]; break;
      case OPS.setLeading: st.lead = -a[0]; break;
      case OPS.nextLine: st.x = st.lx; st.y = st.ly += st.lead; break;
      case OPS.setCharSpacing: st.cs = a[0]; break;
      case OPS.setWordSpacing: st.ws = a[0]; break;
      case OPS.setHScale: st.hs = a[0] / 100; break;
      case OPS.setTextRise: st.rise = a[0]; break;
      case OPS.setTextRenderingMode: st.tr = a[0]; break;
      case OPS.showText: showText(a[0]); break;
      case OPS.showSpacedText: showText(a[0]); break;
      case OPS.nextLineShowText: st.x = st.lx; st.y = st.ly += st.lead; showText(a[0]); break;
      case OPS.nextLineSetSpacingShowText: st.ws = a[0]; st.cs = a[1]; st.x = st.lx; st.y = st.ly += st.lead; showText(a[2]); break;
      case OPS.beginMarkedContentProps:
        ocStack.push(a[0] === 'OC' && a[1] && typeof a[1] === 'object' ? String(a[1].id ?? a[1].ids?.join('+') ?? '') || null : oc());
        break;
      case OPS.beginMarkedContent: ocStack.push(oc()); break;
      // a picture (a scanned sheet is one over the whole page): its box, for OCR (ocr.js needsOcr); and where its pixels
      // are (the image's matrix: its unit square, top row at 1; pdf.js's id of a picture kept with the page, or the
      // inline picture itself) for the lines drawn in it (rasterlines.js)
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject: {
        const m = st.ctm;
        const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]], ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
        const im = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), m: m.slice() };
        if (fn === OPS.paintImageXObject && typeof a?.[0] === 'string') { im.id = a[0]; im.w = a[1]; im.h = a[2]; } else if (a?.[0] && typeof a[0] === 'object') { im.data = a[0]; im.mask = fn === OPS.paintImageMaskXObject; im.fill = st.fill; }
        out.images.push(im);
        break;
      }
      case OPS.endMarkedContent: ocStack.pop(); break;
      default: break;
    }
  }
  return out;
}
