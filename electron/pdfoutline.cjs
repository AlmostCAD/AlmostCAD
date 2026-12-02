'use strict';
// A PDF's bookmarks (0.67.0, the shop drawing round's update 3, part 2): one per page, in order, written into a PDF that
// Chromium's printToPDF made, as an incremental update (the original bytes stay as they are; new objects, a new catalog
// and a cross-reference section for them are added at the end). printToPDF can write an outline itself only into a
// tagged PDF, which came out about five times the size and three times as slow on a heavy sheet.
//
//   addOutline(pdf: Buffer, titles: string[]) -> Buffer   the PDF with a bookmark per page (titles[i] -> page i + 1, the
//       whole page in view) that opens with the bookmarks showing; the PDF as it was when it cannot be read this way (a
//       cross-reference stream, no catalog, fewer pages than titles...) - never a broken file
//   outlineError(pdf, titles) -> why addOutline would hand the PDF back as it was ('' when it would not)

/** The cross-reference table's offsets { [obj]: byte } of a classic PDF (the one at `at`, then each /Prev before it). */
function xrefOffsets(s, at) {
  const offs = {};
  const seen = new Set();
  let trailer = null;
  while (Number.isFinite(at) && at >= 0 && !seen.has(at)) {
    seen.add(at);
    if (s.slice(at, at + 4) !== 'xref') throw new Error('no cross-reference table where startxref says (a cross-reference stream?)');
    let i = at + 4;
    const end = s.indexOf('trailer', i);
    if (end < 0) throw new Error('no trailer');
    const rows = s.slice(i, end).split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);
    let k = 0;
    while (k < rows.length) {
      const m = /^(\d+)\s+(\d+)$/.exec(rows[k]);
      if (!m) throw new Error(`a cross-reference row that does not read: ${rows[k]}`);
      const first = +m[1], n = +m[2];
      for (let j = 0; j < n; j++) {
        const e = /^(\d{10})\s+(\d{5})\s+([nf])$/.exec(rows[k + 1 + j] || '');
        if (!e) throw new Error('a cross-reference entry that does not read');
        // the newest section wins: one read first is not overwritten by an older one
        if (e[3] === 'n' && offs[first + j] === undefined) offs[first + j] = +e[1];
      }
      k += 1 + n;
    }
    const sx = s.indexOf('startxref', end);
    const tr = s.slice(end, sx > 0 ? sx : undefined);
    if (!trailer) trailer = tr;
    const prev = /\/Prev\s+(\d+)/.exec(tr);
    at = prev ? +prev[1] : NaN;
  }
  if (!trailer) throw new Error('no trailer');
  return { offs, trailer };
}

/** An object's text (from `n 0 obj` to its `endobj`). */
function objText(s, offs, n) {
  const at = offs[n];
  if (!Number.isFinite(at)) throw new Error(`object ${n} is not in the cross-reference table`);
  const end = s.indexOf('endobj', at);
  if (end < 0) throw new Error(`object ${n} does not end`);
  return s.slice(at, end);
}

/** The outermost dictionary in an object's text: what is between its << and its matching >>. */
function dictOf(t) {
  const a = t.indexOf('<<');
  if (a < 0) throw new Error('no dictionary');
  let depth = 0;
  for (let i = a; i < t.length - 1; i++) {
    if (t[i] === '<' && t[i + 1] === '<') { depth++; i++; } else if (t[i] === '>' && t[i + 1] === '>') { depth--; i++; if (depth === 0) return t.slice(a + 2, i - 1); }
    else if (t[i] === '(') {
      // a literal string: skip to its close, minding escapes and nested brackets
      let d = 1;
      for (i++; i < t.length && d > 0; i++) { if (t[i] === '\\') i++; else if (t[i] === '(') d++; else if (t[i] === ')') d--; }
      i--;
    }
  }
  throw new Error('a dictionary that does not end');
}

/** The pages in order: the page tree walked from the catalog's /Pages. */
function pagesOf(s, offs, pagesRef) {
  const out = [];
  const walk = (n, depth) => {
    if (depth > 32) throw new Error('a page tree too deep');
    const d = dictOf(objText(s, offs, n));
    if (/\/Type\s*\/Pages\b/.test(d)) {
      const kids = /\/Kids\s*\[([^\]]*)\]/.exec(d);
      if (!kids) throw new Error('a page tree node without kids');
      for (const m of kids[1].matchAll(/(\d+)\s+(\d+)\s+R/g)) walk(+m[1], depth + 1);
    } else out.push(n);
  };
  walk(pagesRef, 0);
  return out;
}

/** A PDF text string for any words: UTF-16 big-endian with its byte order mark, in hex. */
function pdfString(t) {
  const u = String(t);
  let hex = 'FEFF';
  for (let i = 0; i < u.length; i++) hex += u.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}

/** What addOutline would find wrong ('' for nothing), with what it read. */
function readPdf(pdf, titles) {
  const s = Buffer.isBuffer(pdf) ? pdf.toString('latin1') : Buffer.from(pdf).toString('latin1');
  const sx = s.lastIndexOf('startxref');
  if (sx < 0) throw new Error('no startxref');
  const at = parseInt(s.slice(sx + 9, sx + 40).trim(), 10);
  const { offs, trailer } = xrefOffsets(s, at);
  const size = /\/Size\s+(\d+)/.exec(trailer);
  const root = /\/Root\s+(\d+)\s+(\d+)\s+R/.exec(trailer);
  if (!size || !root) throw new Error('a trailer without /Size or /Root');
  if (/\/Encrypt\b/.test(trailer)) throw new Error('an encrypted PDF');
  const cat = dictOf(objText(s, offs, +root[1]));
  if (/\/Outlines\b/.test(cat)) throw new Error('it has bookmarks already');
  const pr = /\/Pages\s+(\d+)\s+\d+\s+R/.exec(cat);
  if (!pr) throw new Error('a catalog without /Pages');
  const pages = pagesOf(s, offs, +pr[1]);
  if (!Array.isArray(titles) || !titles.length) throw new Error('no titles');
  if (pages.length < titles.length) throw new Error(`${titles.length} titles for ${pages.length} pages`);
  const info = /\/Info\s+(\d+\s+\d+\s+R)/.exec(trailer)?.[1] || null;
  // (an update's trailer repeats the last one's entries but /Prev: the file's identifiers too)
  const id = /\/ID\s*\[[^\]]*\]/.exec(trailer)?.[0] || null;
  return { s, at, size: +size[1], root: +root[1], rootGen: +root[2], cat, pages, info, id };
}

function outlineError(pdf, titles) {
  try { readPdf(pdf, titles); return ''; } catch (e) { return e.message || String(e); }
}

function addOutline(pdf, titles) {
  let r;
  try { r = readPdf(pdf, titles); } catch { return pdf; }
  const buf = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
  const n = titles.length;
  const outRoot = r.size;
  const item = (i) => r.size + 1 + i;
  const size = r.size + 1 + n;
  const objs = [];
  objs.push([outRoot, `<</Type /Outlines /First ${item(0)} 0 R /Last ${item(n - 1)} 0 R /Count ${n}>>`]);
  for (let i = 0; i < n; i++) {
    const links = `${i > 0 ? ` /Prev ${item(i - 1)} 0 R` : ''}${i < n - 1 ? ` /Next ${item(i + 1)} 0 R` : ''}`;
    objs.push([item(i), `<</Title ${pdfString(titles[i])} /Parent ${outRoot} 0 R${links} /Dest [${r.pages[i]} 0 R /Fit]>>`]);
  }
  // the catalog again, the same number: what it had, the bookmarks, and opened with them showing
  const mode = /\/PageMode\b/.test(r.cat) ? '' : ' /PageMode /UseOutlines';
  objs.push([r.root, `<<${r.cat} /Outlines ${outRoot} 0 R${mode}>>`]);
  let tail = buf[buf.length - 1] === 0x0a ? '' : '\n';
  let pos = buf.length + tail.length;
  const at = {};
  for (const [num, body] of objs) {
    const t = `${num} ${num === r.root ? r.rootGen : 0} obj\n${body}\nendobj\n`;
    at[num] = pos;
    tail += t;
    pos += Buffer.byteLength(t, 'latin1');
  }
  const row = (o, g = 0) => `${String(o).padStart(10, '0')} ${String(g).padStart(5, '0')} n \n`;
  const xref = pos;
  tail += `xref\n0 1\n0000000000 65535 f \n${r.root} 1\n${row(at[r.root], r.rootGen)}${outRoot} ${n + 1}\n`;
  for (let i = 0; i <= n; i++) tail += row(at[outRoot + i]);
  tail += `trailer\n<</Size ${size} /Root ${r.root} ${r.rootGen} R${r.info ? ` /Info ${r.info}` : ''}${r.id ? ` ${r.id}` : ''} /Prev ${r.at}>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.concat([buf, Buffer.from(tail, 'latin1')]);
}

module.exports = { addOutline, outlineError };
