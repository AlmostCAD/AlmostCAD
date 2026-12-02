// pdf.js 6.5 (0.100.0) and pictures stored as JPEG 2000 (JPXDecode), what that upgrade fixed: the scanned sample sheet
// with its picture stored as JPEG 2000 (test/fixtures/jdtakeoff/ocr-scan-jpx.pdf, page 1 of ocr-scan-set.pdf made by
// tools/fixtures/make-jpx.py) is read by OCR as the same sheet stored as JPEG is. A picture pdf.js could not decode
// would come out blank, with no words to read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { fixture, PDF_OPTIONS, ocrReader, endOcr } from './jdtakeoff-badpdf.mjs';

// the program hands pdf.js the folder of its picture decoders (src/jdtakeoff/ui/pdf.js, wasmUrl): the same here
const WASM = fileURLToPath(new URL('../node_modules/pdfjs-dist/wasm/', import.meta.url));
const read = (bytes) => readSet(bytes, { pdfjs, pdfOptions: { ...PDF_OPTIONS, wasmUrl: WASM }, ocr: ocrReader() });

test.after(endOcr);

test('a scan stored as JPEG 2000 reads as the same scan stored as JPEG', async () => {
  const jpx = await read(fixture('ocr-scan-jpx.pdf'));
  const jpg = await read(fixture('ocr-scan-set.pdf'));
  try {
    const a = jpx.sheets[0], b = jpg.sheets[0];
    assert.equal(a.number, b.number, 'the same sheet number, read off the picture');
    assert.equal(a.ocr?.why, 'scan');
    assert.ok(a.ocr?.done && b.ocr?.done, 'both read by OCR');
    assert.ok(b.ocr.words >= 20, `the JPEG sheet has words to compare (${b.ocr.words})`);
    assert.ok(a.ocr.words >= b.ocr.words * 0.9, `the JPEG 2000 picture read as well: ${a.ocr.words} words against ${b.ocr.words}`);
    const titles = (r) => r.schedules.filter((s) => s.page === 1).map((s) => s.title);
    assert.deepEqual(titles(jpx), titles(jpg), 'the same schedules found on it');
  } finally { await jpx.close(); await jpg.close(); }
});
