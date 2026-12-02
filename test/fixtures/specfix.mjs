// The made-up specification sections of test/fixtures/spec laid out as a spec book's pages (0.90.0, Read the spec): a
// section starts a page, each page has a header and a footer with the section's own page number ("METAL DUCTS 23 31 13
// - 2"), the outline indented by its level, long paragraphs wrapped under their text, a table's cells (" | ") in columns.
//
//   layoutSpec(text, opts) -> pages [{ n, w, h, lines: [{ t, x0, y0, x1, y1, size }] }] - as pdfsheet.js specText gives them
//     (points, y down from the top left)
//   specPdf(text, opts) -> Uint8Array: the same pages as a PDF (Helvetica)
//   opts: { header (the top line), perPage (lines a page) }
import { readFileSync } from 'node:fs';

const W = 612, H = 792, SIZE = 10, LINE = 14, TOP = 72, LEFT = 72, RIGHT = 540;
const CW = SIZE * 0.5; // a character's width for the layout (Helvetica's average is about this)
const COLS = [LEFT, 250, 360, 440];

/** A fixture's text by its file name. */
export const specText = (name) => readFileSync(new URL(`./spec/${name}`, import.meta.url), 'utf8');

export function layoutSpec(text, { header = 'MADE-UP PROJECT FOR TESTS', perPage = 46 } = {}) {
  const pages = [];
  let page = null, y = 0, sec = { no: '', title: '' }, k = 0;
  const line = (t, x, yy, size = SIZE) => ({ t, x0: x, y0: yy - size * 0.8, x1: x + t.length * size * 0.5, y1: yy + size * 0.2, size });
  const newPage = () => {
    k++;
    page = { n: pages.length + 1, w: W, h: H, lines: [] };
    pages.push(page);
    page.lines.push(line(header, LEFT, 40, 9));
    if (sec.no) page.lines.push(line(`${sec.title} ${sec.no} - ${k}`, 230, 760, 9));
    y = TOP;
  };
  const put = (t, x) => {
    if (!page || y > TOP + perPage * LINE) newPage();
    page.lines.push(line(t, x, y));
    y += LINE;
  };
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) { y += LINE / 2; continue; }
    const m = /^SECTION\s+(\S+(?:\s\d{2}){0,2})\s*-\s*(.+)$/.exec(raw.trim());
    if (m) {
      sec = { no: m[1], title: m[2].trim() };
      k = 0;
      newPage();
      put(raw.trim(), LEFT);
      y += LINE / 2;
      continue;
    }
    if (raw.trim().startsWith('|')) {
      const cells = raw.trim().slice(1).split('|').map((c) => c.trim());
      if (!page || y > TOP + perPage * LINE) newPage();
      cells.forEach((c, i) => { if (c) page.lines.push(line(c, COLS[i] ?? COLS[COLS.length - 1] + 80 * (i - COLS.length + 1), y)); });
      y += LINE;
      continue;
    }
    const indent = (raw.length - raw.trimStart().length) / 2;
    const x = LEFT + indent * 18;
    const t = raw.trim();
    const mk = /^(PART\s+\d+\s*-\s*|\d{1,2}\.\d{1,2}\s+|[A-Za-z]\.\s+|\d{1,2}\.\s+|\(?[0-9a-z]\)\s+)/.exec(t);
    const hang = x + (mk ? mk[0].length * CW : 0);
    const words = t.split(' ');
    let cur = '', first = true;
    for (const wd of words) {
      const room = Math.floor((RIGHT - (first ? x : hang)) / CW);
      if (cur && (cur.length + 1 + wd.length) > room) { put(cur, first ? x : hang); first = false; cur = wd; } else cur = cur ? `${cur} ${wd}` : wd;
    }
    if (cur) put(cur, first ? x : hang);
  }
  return pages;
}

/** The same pages as a PDF (Helvetica), for the reader's round trip. */
export async function specPdf(text, opts = {}) {
  const { PDFDocument, StandardFonts } = await import('@cantoo/pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const p of layoutSpec(text, opts)) {
    const pg = doc.addPage([p.w, p.h]);
    for (const l of p.lines) pg.drawText(l.t, { x: l.x0, y: p.h - (l.y1 - l.size * 0.2), size: l.size, font });
  }
  return doc.save();
}
