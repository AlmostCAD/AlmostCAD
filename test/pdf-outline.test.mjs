// A drawing PDF's bookmarks (0.67.0): one per page added to a PDF the way Chromium's printToPDF writes them (a classic
// cross-reference table), as an incremental update read back by pdf.js - each title on its page, the original bytes
// untouched, words in any letters; a PDF that cannot be read that way comes back as it was, never broken. Made-up PDFs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
const { addOutline, outlineError } = require('../electron/pdfoutline.cjs');

/** A small PDF written the way Chromium writes one: numbered objects, a cross-reference table, a trailer. */
function makePdf(nPages, { nested = false, extraCatalog = '' } = {}) {
  const objs = new Map();
  let next = 1;
  const add = (body) => { const n = next++; objs.set(n, body); return n; };
  const set = (n, body) => objs.set(n, body);
  const info = add('<</Producer (made up)>>');
  const content = add('<</Length 0>>\nstream\n\nendstream');
  const catalog = add('');
  const root = add('');
  const pages = [];
  const leafs = nested ? [add(''), add('')] : [root];
  for (let i = 0; i < nPages; i++) {
    const parent = leafs[nested ? (i < nPages / 2 ? 0 : 1) : 0];
    pages.push({ n: add(`<</Type /Page /Parent ${parent} 0 R /MediaBox [0 0 ${612 + i} 792] /Contents ${content} 0 R>>`), parent });
  }
  const kids = (p) => pages.filter((x) => x.parent === p).map((x) => `${x.n} 0 R`).join(' ');
  if (nested) {
    for (const l of leafs) set(l, `<</Type /Pages /Parent ${root} 0 R /Count ${pages.filter((x) => x.parent === l).length} /Kids [${kids(l)}]>>`);
    set(root, `<</Type /Pages /Count ${nPages} /Kids [${leafs.map((l) => `${l} 0 R`).join(' ')}]>>`);
  } else set(root, `<</Type /Pages /Count ${nPages} /Kids [${kids(root)}]>>`);
  set(catalog, `<</Type /Catalog /Pages ${root} 0 R /ViewerPreferences <</Type /ViewerPreferences /DisplayDocTitle true>>${extraCatalog}>>`);
  let out = '%PDF-1.4\n%\xd3\xeb\xe9\xe1\n';
  const at = {};
  for (const [n, body] of objs) { at[n] = Buffer.byteLength(out, 'latin1'); out += `${n} 0 obj\n${body}\nendobj\n`; }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let n = 1; n < next; n++) out += `${String(at[n]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<</Size ${next}\n/Root ${catalog} 0 R\n/Info ${info} 0 R\n/ID [<0123456789abcdef> <0123456789abcdef>]>>\nstartxref\n${xref}\n%%EOF\n`;
  return { pdf: Buffer.from(out, 'latin1'), pages: pages.map((p) => p.n) };
}

/** pdf.js's reading of a PDF's bookmarks: [{ title, page }] and how it opens. */
async function readOutline(buf) {
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false });
  const doc = await task.promise;
  const ol = (await doc.getOutline()) || [];
  const out = [];
  for (const o of ol) {
    const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
    out.push({ title: o.title, page: (await doc.getPageIndex(dest[0])) + 1, fit: dest[1]?.name });
  }
  const mode = await doc.getPageMode();
  const n = doc.numPages;
  await task.destroy();
  return { list: out, mode, pages: n };
}

test('a bookmark a page, in order, each on its page, the PDF opening with them showing', async () => {
  const { pdf } = makePdf(4);
  assert.equal(outlineError(pdf, ['A', 'B', 'C', 'D']), '');
  const out = addOutline(pdf, ['SD-101 DUCTWORK PLAN', 'SD-102 DUCTWORK PLAN', 'SD-103', 'SD-104 ROOF']);
  assert.ok(out.length > pdf.length && out.subarray(0, pdf.length).equals(pdf), 'the original bytes stay as they were: the bookmarks come after');
  const r = await readOutline(out);
  assert.equal(r.pages, 4);
  assert.deepEqual(r.list.map((x) => [x.title, x.page, x.fit]), [['SD-101 DUCTWORK PLAN', 1, 'Fit'], ['SD-102 DUCTWORK PLAN', 2, 'Fit'], ['SD-103', 3, 'Fit'], ['SD-104 ROOF', 4, 'Fit']]);
  assert.equal(r.mode, 'UseOutlines');
  // the catalog keeps what it had
  assert.match(out.toString('latin1').slice(pdf.length), /\/ViewerPreferences <<\/Type \/ViewerPreferences \/DisplayDocTitle true>>/);
  assert.match(out.toString('latin1').slice(pdf.length), /\/ID \[<0123456789abcdef> <0123456789abcdef>\]/, 'the update\'s trailer repeats the file\'s identifiers');
});

test('a page tree of more than one level, words in any letters, fewer titles than pages', async () => {
  const { pdf } = makePdf(6, { nested: true });
  const titles = ['M-101 Ø DUCT – PLAN', 'M-102 (ROOF) \\ PLAN', 'M-103 «É»'];
  const r = await readOutline(addOutline(pdf, titles));
  assert.deepEqual(r.list.map((x) => [x.title, x.page]), [[titles[0], 1], [titles[1], 2], [titles[2], 3]]);
  // a second update on top of the first: still read (it would find the bookmarks already there, and leave it be)
  const twice = addOutline(addOutline(pdf, ['A']), ['B']);
  assert.deepEqual((await readOutline(twice)).list.map((x) => x.title), ['A'], 'bookmarks already there: left as they are');
});

test('a PDF it cannot read this way comes back as it was', () => {
  const { pdf } = makePdf(2);
  assert.equal(addOutline(pdf, ['A', 'B', 'C']), pdf, 'more titles than pages');
  assert.match(outlineError(pdf, ['A', 'B', 'C']), /3 titles for 2 pages/);
  assert.equal(addOutline(pdf, []), pdf, 'no titles');
  const withOutline = makePdf(2, { extraCatalog: ' /Outlines 2 0 R' }).pdf;
  assert.equal(addOutline(withOutline, ['A']), withOutline, 'one with bookmarks of its own');
  // a cross-reference stream (PDF 1.5): not this reader's
  const s = pdf.toString('latin1').replace(/startxref\n(\d+)/, (m, n) => `startxref\n${+n + 3}`);
  const odd = Buffer.from(s, 'latin1');
  assert.equal(addOutline(odd, ['A']), odd);
  assert.match(outlineError(odd, ['A']), /cross-reference/);
  const junk = Buffer.from('not a pdf at all');
  assert.equal(addOutline(junk, ['A']), junk);
});
