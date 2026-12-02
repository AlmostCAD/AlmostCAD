// A made-up plan sheet whose notes are drawn as strokes (as a plotted single-line font draws them): its number and title live
// text (Helvetica), 24 lines of notes in block letters made of lines, nothing a font names. A reader needs OCR for them.
// strokeSheetPdf() -> the PDF's bytes (Buffer).

/** Block letters as strokes on a 4 x 6 grid (polylines of grid points). */
const LETTERS = {
  A: [[[0, 0], [0, 4], [2, 6], [4, 4], [4, 0]], [[0, 3], [4, 3]]],
  C: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1]]],
  D: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 1], [3, 0], [0, 0]]],
  I: [[[2, 0], [2, 6]], [[1, 6], [3, 6]], [[1, 0], [3, 0]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  P: [[[0, 0], [0, 6], [4, 6], [4, 3], [0, 3]]],
  R: [[[0, 0], [0, 6], [4, 6], [4, 3], [0, 3], [4, 0]]],
  S: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
  T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
  U: [[[0, 6], [0, 0], [4, 0], [4, 6]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  Y: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]],
  0: [[[1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0]]],
  1: [[[1, 5], [2, 6], [2, 0]], [[1, 0], [3, 0]]],
  2: [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [0, 0], [4, 0]]],
};

/** Content-stream strokes of `text` from (x, y), letters `h` points high. */
function strokes(text, x, y, h) {
  const k = h / 6;
  let cx = x;
  let out = '';
  for (const c of text) {
    for (const line of LETTERS[c] || []) {
      out += line.map(([gx, gy], i) => `${(cx + gx * k).toFixed(2)} ${(y + gy * k).toFixed(2)} ${i ? 'l' : 'm'}`).join(' ');
      out += ' S\n';
    }
    cx += 6.5 * k;
  }
  return out;
}

/** A one-page PDF (1224 x 792 points) of `content`, Helvetica as F1. */
function pdf(content) {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1224 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export function strokeSheetPdf() {
  let c = 'BT /F1 18 Tf 1080 60 Td (M-101) Tj ET\nBT /F1 10 Tf 1000 40 Td (HVAC - FLOOR PLAN) Tj ET\n0.6 w\n';
  for (let i = 0; i < 24; i++) c += strokes('SUPPLY AIR DUCT 12X10', 60, 700 - i * 22, 10);
  return pdf(c);
}
