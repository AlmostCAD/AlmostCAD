// AlmostTakeoff's OCR (engine/ocr.js + the reading it feeds): made-up sets whose text no font names
// (tools/jdtakeoff-ocr-fixtures.py: letters drawn as outlines, and the same sheets scanned), read with Tesseract
// (tesseract.js, the English data the program ships) from the pictures the page's reader would draw — the sheet index,
// the schedule, the tags, sizes and CFM; a word Tesseract is unsure of puts what uses it to check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { needsOcr, strokeText, wordsFromTesseract, ocrGlyphs, dedupeWords, OCR_SURE } from '../src/jdtakeoff/engine/ocr.js';
import { buildWords } from '../src/jdtakeoff/engine/words.js';
import { buildModel, markOcrChecks, ocrWords } from '../src/jdtakeoff/ui/model.js';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createWorker } = require('tesseract.js');
const FIX = new URL('./fixtures/jdtakeoff/', import.meta.url);
const read = (f) => new Uint8Array(fs.readFileSync(new URL(f, FIX)));
const SCALE = 200 / 72; // the fixture's pictures: 200 dots an inch, as the page's reader draws a 17 x 11 sheet

// Tesseract in Node: the program's English data, copied to a folder of its own (it writes its cache beside it)
const langDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdtakeoff-ocr-'));
fs.copyFileSync(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), path.join(langDir, 'eng.traineddata.gz'));
let workerP = null;
const worker = () => (workerP ||= createWorker('eng', 1, { langPath: langDir, cachePath: langDir, gzip: true }).then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '11', debug_file: '/dev/null' }); return w; }));
test.after(async () => { if (workerP) await (await workerP).terminate(); });

/** The engine's OCR reader, as the page's (ui/ocr.js) but from the fixture's pictures. tweak(words) may change them. */
const reader = (tweak = (w) => w) => async ({ n, pg, regions }) => {
  const w = await worker();
  const view = pg.view;
  const imgH = Math.round((view[3] - view[1]) * SCALE);
  if (regions) {
    // each place a word is expected, as one line (the page's reader does the same on its picture)
    await w.setParameters({ tessedit_pageseg_mode: '7' });
    const out = [];
    for (const [x0, y0, x1, y1] of regions) {
      const rectangle = { left: Math.round((x0 - view[0]) * SCALE), top: Math.round((view[3] - y1) * SCALE), width: Math.round((x1 - x0) * SCALE), height: Math.round((y1 - y0) * SCALE) };
      const r = await w.recognize(fileURLPath(`ocr/p${n}.png`), { rectangle }, { blocks: true, text: false });
      out.push(...wordsFromTesseract(r.data, { scale: SCALE, view, imgH }));
    }
    await w.setParameters({ tessedit_pageseg_mode: '11' });
    return tweak(out);
  }
  const a = await w.recognize(fileURLPath(`ocr/p${n}.png`), {}, { blocks: true, text: false });
  const b = await w.recognize(fileURLPath(`ocr/p${n}-turned.png`), {}, { blocks: true, text: false });
  return tweak([...wordsFromTesseract(a.data, { scale: SCALE, view, imgH }), ...wordsFromTesseract(b.data, { scale: SCALE, view, imgH, turned: true })]);
};
const fileURLPath = (f) => fileURLToPath(new URL(f, FIX));

let OUTLINES = null;
const outlines = async () => (OUTLINES ||= await readSet(read('ocr-outlines-set.pdf'), { pdfjs, ocr: reader() }));

test('a sheet that needs OCR: a scan, text as lines or outlines, dead fonts; one whose text reads does not', () => {
  const pg = (o) => ({ view: [0, 0, 1000, 800], glyphs: [], segs: [], curves: [], paths: [], images: [], ...o });
  assert.deepEqual(needsOcr(pg({ images: [{ x0: 0, y0: 0, x1: 1000, y1: 800 }] })), { why: 'scan' });
  const g = (ch) => ({ ch, size: 10, x: 0, y: 0, dx: 1, dy: 0 });
  assert.equal(needsOcr(pg({ images: [{ x0: 0, y0: 0, x1: 1000, y1: 800 }], glyphs: Array.from({ length: 300 }, () => g('A')) })), null, 'a picture under text that reads');
  assert.deepEqual(needsOcr(pg({ segs: Array.from({ length: 6000 }, () => ({ x1: 0, y1: 0, x2: 2, y2: 0 })) })), { why: 'lines' });
  assert.deepEqual(needsOcr(pg({ glyphs: Array.from({ length: 40 }, () => g('�')) })), { why: 'dead' });
  assert.equal(needsOcr(pg({ glyphs: Array.from({ length: 40 }, () => g('B')) })), null);
});

test('Tesseract\'s words to page points, as it lies and turned; one reading per place; letters as glyphs', () => {
  const data = { blocks: [{ paragraphs: [{ lines: [{ words: [{ text: 'M-102', confidence: 91, bbox: { x0: 100, y0: 50, x1: 200, y1: 80 } }, { text: '—', confidence: 99, bbox: { x0: 0, y0: 0, x1: 5, y1: 5 } }] }] }] }] };
  const [w] = wordsFromTesseract(data, { scale: 2, view: [0, 0, 500, 400], imgH: 800 });
  assert.deepEqual([w.t, w.conf, w.x0, w.x1, w.y0, w.y1, w.dx, w.dy], ['M-102', 91, 50, 100, 360, 375, 1, 0]);
  assert.equal(wordsFromTesseract(data, { scale: 2, view: [0, 0, 500, 400], imgH: 800 }).length, 1, 'no letter or digit: left out');
  // a region read from a picture of its own cut at (60, 40) of the page's: the same place
  const cutData = { blocks: [{ paragraphs: [{ lines: [{ words: [{ text: 'M-102', confidence: 91, bbox: { x0: 40, y0: 10, x1: 140, y1: 40 } }] }] }] }] };
  const [c] = wordsFromTesseract(cutData, { scale: 2, view: [0, 0, 500, 400], imgH: 800, at: [60, 40] });
  assert.deepEqual([c.x0, c.x1, c.y0, c.y1], [w.x0, w.x1, w.y0, w.y1]);
  // turned: the turned picture's x runs up the page
  const [t] = wordsFromTesseract({ blocks: [{ paragraphs: [{ lines: [{ words: [{ text: '10"x8"', confidence: 88, bbox: { x0: 300, y0: 100, x1: 400, y1: 130 } }] }] }] }] }, { scale: 2, view: [0, 0, 500, 400], imgH: 800, turned: true });
  assert.deepEqual([t.x0, t.x1, t.y0, t.y1, t.dx, t.dy], [50, 65, 150, 200, 0, 1], 'up the sheet');
  const d = dedupeWords([{ t: 'IO"x8"', conf: 40, x0: 50, x1: 65, y0: 150, y1: 200 }, t]);
  assert.deepEqual(d.map((x) => x.t), ['10"x8"']);
  // a piece of a word read sideways off a big letter never takes the place of the word, however sure
  const big = { t: 'M701', conf: 93, x0: 2856, x1: 2948, y0: 95, y1: 124, dx: 1, dy: 0 };
  const side = { t: '=', conf: 95, x0: 2856, x1: 2882, y0: 95, y1: 124, dx: 0, dy: 1 };
  assert.deepEqual(dedupeWords([side, big]).map((x) => x.t), ['M701']);
  assert.deepEqual(dedupeWords([side]).map((x) => x.t), ['='], 'alone, it stays');
  // the same small place read both ways: the surer reading stays (a scale's "=" over its sideways "[1]")
  const eq = { t: '=', conf: 77, x0: 139.3, x1: 144.4, y0: 55.8, y1: 59, dx: 1, dy: 0 };
  assert.deepEqual(dedupeWords([{ ...eq, t: '[1]', conf: 73, dx: 0, dy: 1 }, eq]).map((x) => x.t), ['=']);
  // read the same way: a sure word keeps its place against a piece of it read again on its own; an unsure one does not
  const num = { t: 'M901', conf: 91, x0: 2857, x1: 2950, y0: 96, y1: 125, dx: 1, dy: 0 };
  const zero = { t: '0', conf: 96, x0: 2905, x1: 2929, y0: 87, y1: 125, dx: 1, dy: 0 };
  assert.deepEqual(dedupeWords([zero, num]).map((x) => x.t), ['M901']);
  assert.deepEqual(dedupeWords([zero, { ...num, conf: 70 }]).map((x) => x.t), ['0'], 'an unsure word: the surer reading of its place stays');
  const gl = ocrGlyphs([w, t]);
  const { words } = buildWords(gl);
  assert.deepEqual(words.map((x) => x.t).sort(), ['10"x8"', 'M-102']);
  assert.ok(words.every((x) => x.ocr != null), 'each word keeps how sure OCR was');
  assert.equal(words.find((x) => x.t === '10"x8"').ang, 90);
  assert.equal(ocrGlyphs([w], [{ ch: 'M', size: 15, x: 52, y: 362, dx: 1, dy: 0, adv: 40 }]).length, 0, 'a word over text that reads is left out');
});

test('letters drawn as outlines: OCR reads the sheet index, the schedule, and the tag, CFM and sizes on the plan', async () => {
  const r = await outlines();
  assert.deepEqual(r.sheets.map((s) => s.number), ['M-102', 'M-602']);
  assert.match(r.sheets[0].title, /SECOND FLOOR PLAN/);
  assert.match(r.sheets[1].title, /SCHEDULES/);
  assert.ok(r.sheets.every((s) => s.ocr?.done && s.ocr.why === 'outlines' && s.ocr.words > 10), JSON.stringify(r.sheets.map((s) => s.ocr)));
  assert.ok(r.flags.some((f) => /^OCR read the text of M-102, M-602 \(text drawn as outlines\)/.test(f)), r.flags.join(' | '));
  const sch = r.schedules.find((s) => s.kind === 'air_device');
  assert.ok(sch, `the air device schedule (${r.schedules.map((s) => s.kind)})`);
  const A = sch.rows.find((x) => x.tag === 'A');
  assert.equal(A?.values?.max_cfm, 190);
  assert.equal(r.airTypes.A?.service, 'SA');
  const plan = r.plans[0];
  assert.ok(plan, 'the plan view is read');
  const dev = plan.devices.find((d) => d.letter === 'A');
  assert.ok(dev && dev.cfm === 150, `the diffuser's tag A and its 150 cfm (${JSON.stringify(plan.devices.map((d) => [d.letter, d.cfm]))})`);
  const sizes = plan.stretches.filter((s) => s.size).map((s) => `${s.size.w}x${s.size.d}`);
  assert.ok(sizes.includes('14x10'), `the main's size from its label (${sizes})`);
  assert.ok(sizes.includes('10x8'), `the branch's size written up the sheet (${sizes})`);
  assert.deepEqual(plan.rooms.map((x) => x.number).sort(), ['201', '202']);
});

test('a turned set (/Rotate 90) whose letters are outlines: its picture is the sheet as shown, OCR reads it as the upright one', async () => {
  // the page's reader draws a turned sheet as it is shown (engine 1.7): the same pictures as the upright set's
  const r = await readSet(read('ocr-outlines-set-r90.pdf'), { pdfjs, ocr: reader() });
  const up = await outlines();
  assert.deepEqual(r.sheets.map((s) => [s.number, s.title, s.frame.rotate]), up.sheets.map((s) => [s.number, s.title, 90]));
  assert.deepEqual(r.schedules.map((s) => [s.kind, s.rows.length]), up.schedules.map((s) => [s.kind, s.rows.length]));
  const plan = r.plans[0];
  assert.ok(plan, 'the plan view is read');
  assert.deepEqual(plan.devices.map((d) => [d.letter, d.cfm]), up.plans[0].devices.map((d) => [d.letter, d.cfm]));
  assert.deepEqual(plan.stretches.filter((s) => s.size).map((s) => `${s.size.w}x${s.size.d}`).sort(), up.plans[0].stretches.filter((s) => s.size).map((s) => `${s.size.w}x${s.size.d}`).sort());
  assert.deepEqual(plan.rooms.map((x) => x.number).sort(), ['201', '202']);
});

test('a scanned set: OCR reads its sheet index, and its schedule by the rules in the picture (no plan to read)', async () => {
  const r = await readSet(read('ocr-scan-set.pdf'), { pdfjs, ocr: reader() });
  assert.deepEqual(r.sheets.map((s) => s.number), ['M-102', 'M-602']);
  assert.ok(r.sheets.every((s) => s.ocr?.done && s.ocr.why === 'scan'));
  assert.ok(r.flags.some((f) => /\(a scan\)/.test(f)));
  // (the table's rules are pixels: read from the picture, its words by OCR - as the drawn set's)
  const drawn = await outlines();
  assert.deepEqual(r.schedules.map((s) => [s.kind, s.title, s.rows.map((x) => x.tag)]), drawn.schedules.map((s) => [s.kind, s.title, s.rows.map((x) => x.tag)]));
  assert.ok(r.schedules.length >= 1);
});

test('without an OCR reader (the engine in Node, no Tesseract): the sheets are said to need it', async () => {
  const r = await readSet(read('ocr-scan-set.pdf'), { pdfjs });
  assert.ok(r.sheets.every((s) => s.ocr && !s.ocr.done));
  assert.ok(r.flags.some((f) => /need OCR, which runs in the AlmostTakeoff tab/.test(f)));
  assert.equal(ocrWords(r.sheets[0]), 'a scan: it needs OCR');
});

test('a word OCR is unsure of: what uses it is to check, saying the word and how sure', async () => {
  // the reading as Tesseract gave it, with the plan's "150" made unsure
  const r = await readSet(read('ocr-outlines-set.pdf'), { pdfjs, ocr: reader((ws) => ws.map((w) => (w.t === '150' ? { ...w, conf: 41 } : w))) });
  assert.ok(r.ocrLow.some((w) => w.t === '150' && w.conf === 41 && w.page === 1));
  const m = buildModel(r, { file: 'ocr-outlines-set.pdf' });
  const devs = m.listOf.get('devices')?.rows || [];
  const a = devs.find((x) => x.cells.type === 'A');
  assert.equal(a?.status0, 'check', JSON.stringify(devs.map((x) => [x.label, x.status0, x.why])));
  assert.ok(a.why.includes('read by OCR: "150" (41% sure)'), a.why.join(' | '));
  assert.match(ocrWords(m.sheets[0]), /^text drawn as outlines|^its text is drawn as outlines: read by OCR, \d+ words, \d+ under 80% sure$/);
  assert.ok(OCR_SURE === 80);
});

test('markOcrChecks: a schedule row holding the word, a run along it; a far row is left alone', () => {
  const lists = [
    { group: 'schedules', rows: [{ page: 1, box: [0, 0, 100, 20], status0: 'read', why: [] }, { page: 1, box: [0, 40, 100, 60], status0: 'read', why: [] }] },
    { group: 'plans', rows: [{ page: 1, box: [200, 200, 400, 210], line: [[200, 205], [400, 205]], status0: 'read', why: [] }] },
  ];
  markOcrChecks(lists, [{ page: 1, t: '1,000', conf: 55, box: [10, 5, 30, 12] }, { page: 1, t: '12x8', conf: 60, box: [300, 210, 330, 218] }, { page: 2, t: 'x', conf: 1, box: [0, 40, 10, 50] }]);
  assert.deepEqual(lists[0].rows.map((r) => r.status0), ['check', 'read']);
  assert.equal(lists[1].rows[0].status0, 'check');
  assert.equal(lists[1].rows[0].why[0], 'read by OCR: "12x8" (60% sure)');
});

test('a word boxed over its whole line keeps only its own box; a word far wider than its letters lost tokens: unsure, read again, never confident', async () => {
  const { trimSwallowing, markLostTokens, unsureWords, ocrRegions, LOST_CONF, OCR_FLOOR } = await import('../src/jdtakeoff/engine/ocr.js');
  const W = (t, x0, x1, conf = 95) => ({ t, conf, x0, x1, y0: 600, y1: 607, dx: 1, dy: 0 });
  // Tesseract's "24" over the whole "24 x 24", with "x" and "24" inside it
  const line = trimSwallowing([W('24', 414.7, 447.5), W('x', 429.1, 433.1), W('24', 437.8, 447.5)]);
  assert.ok(line[0].x1 < 429.1 && line[0].x1 > 420, `trimmed to its own box (${line[0].x1})`);
  assert.deepEqual(markLostTokens(line).map((w) => !!w.lost), [false, false, false], 'trimmed: nothing lost');
  // alone: the cell's other tokens are gone - unsure, a place to read again
  const [lone] = markLostTokens([W('24', 414.7, 447.5)]);
  assert.ok(lone.lost && lone.conf === LOST_CONF && LOST_CONF < OCR_SURE);
  const pg = { view: [0, 0, 1000, 800], segs: [], glyphs: [], paths: [], curves: [] };
  assert.ok(ocrRegions(pg, [lone]).some((b) => b[0] <= 414.7 && b[2] >= 447.5), 'read again on its own');
  assert.ok(ocrRegions(pg, [W('Cc', 124, 130, 58)]).length === 1, 'a short word it was unsure of is read again too');
  // the second reading covers it surely: not unsure; it does not: unsure even when it lost the place to another word
  const again = [W('24', 414.7, 424, 94), W('x', 429.1, 433.1, 94), W('24', 437.4, 447.5, 94)];
  assert.deepEqual(unsureWords(again, [lone], again), []);
  assert.deepEqual(unsureWords([W('24', 437.4, 447.5, 94)], [lone], [W('24', 437.4, 447.5, 94)]).map((w) => w.t), ['24']);
  assert.ok(OCR_FLOOR > 0 && OCR_FLOOR < LOST_CONF + 1, 'a lost word still shows (to check); noise under the floor does not');
});

// letters drawn as strokes, the way a plotted SHX font draws text: each a few short lines touching end to end, 6 pt high
const LETTERS = {
  A: (x, y, h) => [[x, y, x + 0.35 * h, y + h], [x + 0.35 * h, y + h, x + 0.7 * h, y], [x + 0.18 * h, y + 0.45 * h, x + 0.52 * h, y + 0.45 * h]],
  L: (x, y, h) => [[x, y + h, x, y], [x, y, x + 0.55 * h, y]],
  T: (x, y, h) => [[x, y + h, x + 0.6 * h, y + h], [x + 0.3 * h, y + h, x + 0.3 * h, y]],
  E: (x, y, h) => [[x + 0.55 * h, y + h, x, y + h], [x, y + h, x, y], [x, y, x + 0.55 * h, y], [x, y + 0.5 * h, x + 0.4 * h, y + 0.5 * h]],
  N: (x, y, h) => [[x, y, x, y + h], [x, y + h, x + 0.6 * h, y], [x + 0.6 * h, y, x + 0.6 * h, y + h]],
};
const strokeRows = (rows, perRow, { x0 = 100, y0 = 100, h = 6, turned = false } = {}) => {
  const segs = [];
  const keys = Object.keys(LETTERS);
  for (let r = 0; r < rows; r++) for (let i = 0; i < perRow; i++) {
    for (const [a, b, c, d] of LETTERS[keys[(i + r) % keys.length]](x0 + i * h, y0 + r * 3 * h, h)) segs.push(turned ? { x1: -b + 2000, y1: a, x2: -d + 2000, y2: c } : { x1: a, y1: b, x2: c, y2: d });
  }
  return segs;
};

test('strokeText: letters drawn as strokes stand in rows; circles, dashes and hatching do not', () => {
  const pg = (segs) => ({ view: [0, 0, 3000, 2000], segs, glyphs: [], paths: [], curves: [], images: [] });
  assert.equal(strokeText(pg(strokeRows(10, 40))).letters, 400, 'ten lines of forty letters');
  assert.equal(strokeText(pg(strokeRows(10, 40, { turned: true }))).letters, 400, 'text running up the sheet');
  // circles of 24 short lines (a diffuser's neck), in a row 90 points apart; dashed lines; a hatch of short slants
  const noise = [];
  for (let i = 0; i < 60; i++) for (let k = 0; k < 24; k++) {
    const a = (2 * Math.PI * k) / 24, b = (2 * Math.PI * (k + 1)) / 24, cx = 100 + 90 * i, cy = 500;
    noise.push({ x1: cx + 4 * Math.cos(a), y1: cy + 4 * Math.sin(a), x2: cx + 4 * Math.cos(b), y2: cy + 4 * Math.sin(b) });
  }
  for (let i = 0; i < 400; i++) noise.push({ x1: 100 + i * 6, y1: 800, x2: 103 + i * 6, y2: 800 }, { x1: 900, y1: 100 + i * 6, x2: 900, y2: 103 + i * 6 });
  for (let i = 0; i < 300; i++) noise.push({ x1: 100 + i * 7, y1: 1000, x2: 105 + i * 7, y2: 1005 });
  assert.ok(strokeText(pg(noise)).letters < 50, `no rows of letters (${strokeText(pg(noise)).letters})`);
});

test('a letter drawn in a ring in a table cell (a control schedule\'s symbols): the ring\'s inside is read on its own, never the cell', async () => {
  const { ocrRegions, ringsOf } = await import('../src/jdtakeoff/engine/ocr.js');
  // a circle as four Béziers (each quarter's handles k = 0.5523 of the radius along the tangents)
  const K = 0.5523;
  const circle = (cx, cy, r, p) => [[r, 0, r, K * r, K * r, r, 0, r], [0, r, -K * r, r, -r, K * r, -r, 0], [-r, 0, -r, -K * r, -K * r, -r, 0, -r], [0, -r, K * r, -r, r, -K * r, r, 0]]
    .map((q) => ({ q: q.map((v, i) => v + (i % 2 ? cy : cx)), p }));
  // a rounded box: each corner's handles at the corner itself (its middles far outside a circle)
  const squircle = (cx, cy, r, p) => [[r, 0, r, r, r, r, 0, r], [0, r, -r, r, -r, r, -r, 0], [-r, 0, -r, -r, -r, -r, 0, -r], [0, -r, r, -r, r, -r, r, 0]]
    .map((q) => ({ q: q.map((v, i) => v + (i % 2 ? cy : cx)), p }));
  const page = (shapes, segs) => {
    const curves = [], paths = [];
    shapes.forEach((mk, i) => { const cs = mk(i); paths.push({ s: 0, n: 0, c0: curves.length, nc: cs.length, paint: 's', w: 1.44 }); curves.push(...cs); });
    return { view: [0, 0, 1000, 800], segs, glyphs: [], paths, curves, images: [] };
  };
  const T = LETTERS.T(48.1, 46.9, 6.2).map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 }));
  // a SYMBOL cell 108 x 60: taller than the empty cells read whole (the cell's rule stopped at 40)
  const tb = { cells: [{ x0: 0, y0: 20, x1: 108, y1: 80, text: '' }] };
  const got = ocrRegions(page([(p) => circle(50, 50, 10, p)], T), [], [tb]);
  assert.equal(got.length, 1, 'one place: the ring\'s inside');
  assert.ok(got[0].every((v, i) => Math.abs(v - [43.8, 43.8, 56.2, 56.2][i]) < 0.01), `the inner square (${got[0].map((v) => v.toFixed(1))})`);
  assert.deepEqual(ringsOf(page([(p) => circle(50, 50, 10, p)], [])), [], 'an empty ring holds nothing to read');
  assert.deepEqual(ocrRegions(page([(p) => circle(50, 50, 10, p)], []), [], [tb]), [], 'nor is its tall cell read');
  assert.deepEqual(ringsOf(page([(p) => squircle(50, 50, 10, p)], T)), [], 'a rounded box is no ring');
  // a short cell holding a ring: read inside the ring only (the cell read whole came back "(7)", surer than the "T")
  const small = { cells: [{ x0: 30, y0: 35, x1: 70, y1: 65, text: '' }] };
  assert.equal(ocrRegions(page([(p) => circle(50, 50, 10, p)], T), [], [small]).length, 1);
  // a cell with its text read already: nothing to read again
  assert.deepEqual(ocrRegions(page([(p) => circle(50, 50, 10, p)], T), [], [{ cells: [{ ...tb.cells[0], text: 'T' }] }]), []);
});

test('needsOcr: a page whose drawing text is strokes beside a live title block is read by OCR; one whose text reads is not', () => {
  const g = (ch) => ({ ch, size: 10, x: 2900, y: 100, dx: 1, dy: 0 });
  const page = (segs, n) => ({ view: [0, 0, 3000, 2000], segs, glyphs: Array.from({ length: n }, () => g('A')), paths: [], curves: [], images: [] });
  assert.deepEqual(needsOcr(page(strokeRows(12, 40), 400)), { why: 'lines' }, '480 stroke letters, 400 glyphs in the title block');
  assert.equal(needsOcr(page(strokeRows(12, 40), 2000)), null, 'most of its text reads: a few rows of strokes are symbols, not its text');
});

test('a big page picture read a tile at a time: tiles overlap, their cores do not; a word belongs to the core that holds its middle', async () => {
  const { ocrTiles, coreWords } = await import('../src/jdtakeoff/engine/ocr.js');
  const tiles = ocrTiles(6000, 4000, { tile: 1600, overlap: 160 });
  assert.equal(tiles.length, 12);
  // the cores cover the picture once
  let area = 0;
  for (const t of tiles) area += (t.core[2] - t.core[0]) * (t.core[3] - t.core[1]);
  assert.equal(area, 6000 * 4000);
  assert.deepEqual(tiles[0], { x0: 0, y0: 0, x1: 1660, y1: 1493, core: [0, 0, 1500, 1333] });
  assert.deepEqual(ocrTiles(900, 700).length, 1, 'a small picture is one tile');
  // a word on the seam: whole in both tiles, kept by the one whose core holds its middle
  const word = (text, x0, x1) => ({ text, confidence: 90, bbox: { x0, y0: 100, x1, y1: 120 } });
  const data = (ws) => ({ blocks: [{ paragraphs: [{ lines: [{ words: ws }] }] }] });
  const [a, b] = tiles; // side by side: a's core ends at x 1500, b's tile starts at 1340
  const seam = word('24X12', 1480, 1540); // middle 1510: b's core
  const inA = coreWords(data([seam, word('S1', 200, 230)]), a).blocks[0].paragraphs[0].lines[0].words.map((w) => w.text);
  const inB = coreWords(data([{ ...seam, bbox: { ...seam.bbox, x0: seam.bbox.x0 - b.x0, x1: seam.bbox.x1 - b.x0 } }]), b).blocks[0].paragraphs[0].lines[0].words.map((w) => w.text);
  assert.deepEqual([inA, inB], [['S1'], ['24X12']]);
});

test('the tiles are shared out among the workers, each taking the next as it comes free, the results in order', async () => {
  const { shareOut } = await import('../src/jdtakeoff/ui/ocr.js');
  const done = [];
  const workers = ['w1', 'w2', 'w3'];
  const out = await shareOut(workers, [5, 1, 4, 2, 3], async (w, n) => { await new Promise((r) => setTimeout(r, n * 5)); done.push(w); return n * 10; });
  assert.deepEqual(out, [50, 10, 40, 20, 30]);
  assert.equal(done.length, 5);
  assert.ok(new Set(done).size === 3, 'every worker took a share');
});

test('a sheet the takeoff never reads, told by its title block read first, is not read further by OCR (round 7)', async () => {
  // a reader that reads a title block first (as the page's does): page 1's says MECHANICAL DETAILS (stop), page 2's
  // its schedules title (go on: then all of it, from the fixture's pictures)
  const word = (t, x, y, size) => ({ t, conf: 92, x0: x, x1: x + 0.6 * size * t.length, y0: y - 0.2 * size, y1: y + 0.75 * size, dx: 1, dy: 0 });
  const calls = [];
  const full = reader();
  const fake = async (a) => {
    calls.push({ n: a.n, head: !!a.head, regions: !!a.regions });
    if (a.head) {
      const head = a.n === 1 ? [word('M-501', 1042, 50, 20), word('MECHANICAL', 1038, 120, 7.5), word('DETAILS', 1087, 120, 7.5)] : [];
      if (a.head.decide(head) === 'stop') { head.stopped = true; return head; }
    }
    return full(a);
  };
  fake.head = true;
  const r = await readSet(read('ocr-outlines-set.pdf'), { pdfjs, ocr: fake });
  assert.equal(r.sheets[0].number, 'M-501');
  assert.equal(r.sheets[0].kind, 'detail');
  assert.equal(r.sheets[0].ocr.head, true);
  assert.deepEqual(calls.filter((c) => c.n === 1), [{ n: 1, head: true, regions: false }], 'page 1: its title block only - no second reading, no places');
  assert.equal(r.sheets[1].number, 'M-602', 'page 2 read whole');
  assert.ok(r.schedules.some((s) => s.kind === 'air_device'), 'its schedule read');
  assert.ok(r.flags.some((f) => /OCR read only the title block of M-501 \(details\)/.test(f)), r.flags.join(' | '));
  // a reader that cannot read a title block first is asked for the whole page as before
  const calls2 = [];
  await readSet(read('ocr-outlines-set.pdf'), { pdfjs, ocr: async (a) => { calls2.push(!!a.head); return full(a); } });
  assert.ok(calls2.every((h) => !h));
});

test('a unit\'s tag read unsure in a schedule\'s cell (under the floor) is kept, still unsure; other words that unsure are not (round 8)', async () => {
  // the schedule's A read as a tag 25% sure, its R as a word as unsure
  const tweak = (ws) => ws.map((w) => (w.t === 'A' ? { ...w, t: 'EF-12', conf: 25 } : w.t === 'R' ? { ...w, t: 'RX', conf: 25 } : w));
  const r = await readSet(read('ocr-outlines-set.pdf'), { pdfjs, ocr: async (a) => { const ws = await reader()(a); return a.n === 2 ? tweak(ws) : ws; } });
  const sch = r.schedules.find((s) => s.kind === 'air_device');
  const tags = sch?.rows.map((x) => x.tag) || [];
  assert.ok(tags.includes('EF-12'), JSON.stringify(tags));
  assert.ok(!tags.includes('RX'), 'a word that is no tag stays out under the floor');
  assert.ok(r.ocrLow.some((w) => w.t === 'EF-12' && w.conf === 25 && w.page === 2), 'still listed unsure');
});

// ── 0.68.0: a one-sheet set at work, its text drawn as lines, read no duct, no diffuser, nothing ──
// (tools/jdtakeoff-lines-fixture.py: the plan, its schedule and a detail on one 17 x 11 sheet, every letter strokes)

/** The OCR reader for the one-sheet set: its pictures (ocr/lines1.png, turned), as the page's reader draws them. */
const linesReader = (calls = []) => {
  const f = async ({ pg, regions, head }) => {
    calls.push({ head: !!head, regions: !!regions });
    const w = await worker();
    const view = pg.view, imgH = Math.round((view[3] - view[1]) * SCALE);
    if (regions) {
      await w.setParameters({ tessedit_pageseg_mode: '7' });
      const out = [];
      for (const [x0, y0, x1, y1] of regions) {
        const rectangle = { left: Math.round((x0 - view[0]) * SCALE), top: Math.round((view[3] - y1) * SCALE), width: Math.round((x1 - x0) * SCALE), height: Math.round((y1 - y0) * SCALE) };
        const r = await w.recognize(fileURLPath('ocr/lines1.png'), { rectangle }, { blocks: true, text: false });
        out.push(...wordsFromTesseract(r.data, { scale: SCALE, view, imgH }));
      }
      await w.setParameters({ tessedit_pageseg_mode: '11' });
      return out;
    }
    const a = await w.recognize(fileURLPath('ocr/lines1.png'), {}, { blocks: true, text: false });
    const b = await w.recognize(fileURLPath('ocr/lines1-turned.png'), {}, { blocks: true, text: false });
    return [...wordsFromTesseract(a.data, { scale: SCALE, view, imgH }), ...wordsFromTesseract(b.data, { scale: SCALE, view, imgH, turned: true })];
  };
  f.head = true; // (a reader that can read a title block first: the only sheet of a set is never read that way)
  return f;
};
const sizeOf = (r) => (r.size || r.sizes?.[0]) ? `${(r.size || r.sizes[0]).w}x${(r.size || r.sizes[0]).d}` : null;

test('(0.68.0) a one-sheet set, text drawn as lines, titled as a plan with its schedules and details: its plan is read - the ducts, the diffuser and its tag', async () => {
  const calls = [];
  const r = await readSet(read('ocr-lines-one.pdf'), { pdfjs, ocr: linesReader(calls) });
  try {
    const s = r.sheets[0];
    assert.equal(s.ocr.why, 'lines');
    assert.ok(calls.every((c) => !c.head), 'the only sheet is read whole, never by its title block alone');
    assert.deepEqual([s.number, s.title, s.kind, s.mixed], ['M-101', 'MECHANICAL PLAN, SCHEDULES AND DETAILS', 'plan', true]);
    assert.deepEqual(r.schedules.filter((x) => x.kind === 'air_device').flatMap((x) => x.rows.map((row) => row.tag)), ['A', 'R']);
    assert.equal(r.plans.length, 1, 'the plan, not the detail');
    const p = r.plans[0];
    assert.deepEqual([p.view.title, p.view.scale], ['HVAC - FLOOR PLAN', '1/8" = 1\'-0"']);
    // the drawing's own lines only: a letter's strokes made sixteen runs of the two (0.68.0: markTextStrokes)
    assert.deepEqual(p.runs.map(sizeOf).sort(), ['10x8', '14x10']);
    assert.deepEqual(p.devices.map((d) => [d.letter, d.cfm]), [['A', 150]]);
    assert.equal(s.planWhy || '', '');
  } finally { await r.close(); }
});

test('(0.68.0) Read a Duct Plan on that sheet: the box read as one plan at the scale given, in place of the one the engine found there', async () => {
  const marked = { 1: [{ box: [50, 300, 630, 760], ptPerFt: 9, scale: '1/8" = 1\'-0"', title: 'Marked floor plan' }] };
  const r = await readSet(read('ocr-lines-one.pdf'), { pdfjs, ocr: linesReader(), sheetPlans: marked });
  try {
    assert.equal(r.plans.length, 1, 'read once: the engine\'s view inside the box gave way');
    const p = r.plans[0];
    assert.deepEqual([p.view.title, p.view.manual, p.ptPerFt], ['Marked floor plan', true, 9]);
    assert.deepEqual(p.runs.map(sizeOf).sort(), ['10x8', '14x10']);
    assert.deepEqual(p.devices.map((d) => [d.letter, d.cfm]), [['A', 150]]);
    assert.ok(r.flags.some((f) => /^Read as you marked it \(Read a Duct Plan\): M-101 Marked floor plan at 1\/8" = 1'-0"\.$/.test(f)), r.flags.join(' | '));
  } finally { await r.close(); }
});
