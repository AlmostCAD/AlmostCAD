// AlmostTakeoff's OCR on bad PDFs (engine 1.20), after three ideas of docling's (v2.143-2.145, MIT): a text layer that is
// there but broken read by OCR (or by the font's own glyphs) instead of trusted; a sheet drawn turned on its page read
// the right way up; a schedule's tight cells read one by one where the page-wide reading joined them across their rules.
// The bad PDFs are made-up, built here from the made-up sample sets (test/jdtakeoff-badpdf.mjs); OCR is the program's own
// reader (ui/ocr.js) on @napi-rs/canvas with Tesseract and the English data the program ships.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { openSet } from '../src/jdtakeoff/engine/setread.js';
import { brokenText, wordScore, scrambled, textTurn } from '../src/jdtakeoff/engine/textlayer.js';
import { turnPage, shownFrame, toUserPt } from '../src/jdtakeoff/engine/pageread.js';
import { pickTurn, readsWell, turnsToRead, turnWords, quarterOf, wordsFromTesseract, cutAtRules, cellPlaces, finestInCells, placeWords, OCR_SURE } from '../src/jdtakeoff/engine/ocr.js';
import { sheetPlacement, designOrigin } from '../src/jdtakeoff/engine/exports.js';
import { buildModel, turnedWords, ocrWords } from '../src/jdtakeoff/ui/model.js';
import { fixture, PDF_OPTIONS, turnedSheets, scrambledMaps, invisibleLayer, tightSchedule, ocrReader, endOcr, capitals, privateUse, TIGHT_ROWS } from './jdtakeoff-badpdf.mjs';

test.after(endOcr);

const read = (bytes, opts = {}) => readSet(bytes, { pdfjs, pdfOptions: PDF_OPTIONS, ...opts });
/** What a reading says, to compare two readings of one sheet: the index, the schedules, the plans' devices and runs. */
const gist = (r) => ({
  sheets: r.sheets.map((s) => [s.number, s.title, s.kind, (s.views || []).map((v) => [v.title, v.scale])]),
  schedules: r.schedules.map((s) => [s.kind, s.title, s.rows.map((x) => x.cells)]),
  plans: r.plans.map((p) => ({
    devices: p.devices.map((d) => [d.letter, d.cfm, Math.round(d.cx), Math.round(d.cy)]),
    runs: p.runs.map((x) => [x.size ? `${x.size.w}x${x.size.d}` : '', (x.pts || []).map((q) => q.map((v) => Math.round(v)))]),
    rooms: p.rooms.map((x) => x.number),
  })),
});

// ── 1. a text layer that is there but broken ──

test('brokenText: docling\'s checks, judged on a drawing\'s text - characters that do not belong, letters for another script, letters moved', () => {
  // a drawing's own text: never broken
  const ordinary = [
    'SUPPLY AIR DIFFUSER 24x24 6" DIA TYP OF 4\nRETURN GRILLE 22x22 SEE SCHEDULE\nVAV-1 VAV-2 EF-1 RTU-3',
    'HVAC - SECOND FLOOR PLAN SCALE: 1/8" = 1\'-0"\n16"x12" SA 12"Ø 10"Ø 8"Ø 14"Ø 6"Ø 12"Ø 10"Ø 8"Ø 14"Ø 6"Ø 12"Ø 10"Ø',
    'Provide volume dampers in all branch runouts to diffusers and grilles as required for balancing. '.repeat(3),
    'Vláda schválila návrh zákona, který zjednodušuje stavební řízení a podporuje výstavbu nových bytů. '.repeat(3),
    `${'The duct runs shown are diagrammatic; offset as required to clear structure. '.repeat(3)}\nx � y\n`, // one stray U+FFFD
    '� Revenue grew in region 1\n� Revenue grew in region 2\n� Revenue grew in region 3\n' + 'Line: the regional teams reported stable demand.\n'.repeat(22), // bullets
    'STM32F407VGT6 LQFP100 GPIO PB12 SPI2_NSS PB13 SPI2_SCK TIM1_CH1N HCLK PCLK1 PCLK2 RCC_CFGR SYSCLK PLLM PLLN\n'.repeat(4),
  ];
  for (const t of ordinary) assert.equal(brokenText(t), null, t.slice(0, 50));
  // what a layer that does not match its letters gives
  const shift = (s, k) => [...s].map((ch) => (/[a-z]/i.test(ch) ? String.fromCharCode(ch.charCodeAt(0) + k) : ch)).join('');
  assert.equal(brokenText(`Net 2,635\n${Array.from({ length: 40 }, (_, i) => String.fromCharCode(0x10 + (i % 15))).join('')}\nTotal 3,004`), 'junk', 'control codes');
  assert.equal(brokenText(Array.from({ length: 30 }, (_, i) => Array.from({ length: 4 }, (__, j) => String.fromCodePoint(0xf021 + ((i + j) % 60))).join('')).join(' ')), 'junk', 'private-use characters');
  // (under 3% of the text, but in several of its lines)
  assert.equal(brokenText(`${'Supply air to the rooms served, balanced to the cfm the schedule gives. '.repeat(6)}\n${['Item ����', 'Item ���', 'Item ���'].join('\n')}`), 'junk-lines', 'U+FFFD in several lines');
  assert.equal(brokenText(Array.from({ length: 40 }, (_, i) => Array.from({ length: 5 }, (__, j) => String.fromCodePoint(0x100 + ((i + j) % 128))).join('')).join(' ')), 'latin', 'another script read as accented Latin');
  assert.equal(brokenText(shift('The quarterly report shows that revenue increased across all regions, driven by strong demand. '.repeat(4), 3)), 'latin', 'letters moved by a broken map');
  assert.equal(brokenText('\u0001\u0002\u0003'), null, 'too little text to judge');
});

test('wordScore: only words of four characters or more judge a layer - scrambled capitals read as nothing, a drawing\'s words do', () => {
  assert.ok(wordScore('MECHANICAL - SCHEDULES SAMPLE MECHANICAL SET SHEET M-601').score > 0.7);
  const scr = 'XQZJK - QZXJKVWYQ XQZJKV QZXJKVWYQZ QZY YQZJK Q-XQZ';
  assert.ok(scrambled(scr) && wordScore(scr).score === 0, 'a map scrambled in capitals');
  assert.ok(!scrambled('QZ XJ KV WY'), 'short tokens alone: too little to tell');
});

test('a font\'s character map scrambled where its own glyphs name it: read by its glyphs, exactly as the clean set - no OCR', async () => {
  const calls = [];
  const r = await read(await scrambledMaps(fixture('sample-set.pdf'), { fonts: /\+TestSans$/, to: capitals }), { ocr: ocrReader(calls) });
  const clean = await read(fixture('sample-set.pdf'));
  try {
    assert.deepEqual(gist(r), gist(clean));
    assert.ok(r.sheets.every((s) => s.fonts.some((f) => f.wrongMap && f.mode === 'glyph')), JSON.stringify(r.sheets.map((s) => s.fonts)));
    assert.ok(r.flags.some((f) => /^M-001, M-101, M-601: the character map of their text does not match the letters drawn: read from the fonts' own glyphs\.$/.test(f)), r.flags.join(' | '));
    assert.deepEqual(calls, [], 'never OCR what a font names');
  } finally { await r.close(); await clean.close(); }
});

test('a text layer of characters that do not belong in text (a map of private-use characters): set aside, its places read by OCR', async () => {
  const bytes = await scrambledMaps(fixture('sample-set.pdf'), { fonts: /^Helvetica$/, to: privateUse });
  // without an OCR reader: the broken text is not used, and the sheets are said to need OCR
  const bare = await read(bytes);
  try {
    assert.ok(bare.sheets.every((s) => s.layer?.fonts.some((f) => f.name === 'Helvetica' && f.broken && f.why === 'junk')));
    assert.ok(bare.sheets.every((s) => s.ocr?.why === 'broken' && !s.ocr.done));
    assert.ok(bare.flags.some((f) => /^M-101: its text layer does not match the letters drawn \(characters that do not belong in text\): set aside, it needs OCR, which runs in the AlmostTakeoff tab\.$/.test(f)), bare.flags.join(' | '));
    assert.ok(!bare.flags.some((f) => /^Text no font names/.test(f)), 'said once');
    assert.ok(bare.sheets.every((s) => !/[-]/.test(`${s.number}${s.title}`)));
  } finally { await bare.close(); }
  const calls = [];
  const r = await read(bytes, { ocr: ocrReader(calls) });
  const clean = await read(fixture('sample-set.pdf'));
  try {
    // its places only - the title block's lines, each turned the way it runs - never the whole sheet
    assert.ok(calls.length === 3 && calls.every((c) => c.why === 'broken' && c.regions > 0 && !c.orient), JSON.stringify(calls));
    assert.deepEqual(r.sheets.map((s) => s.number), ['M-001', 'M-101', 'M-601']);
    assert.deepEqual(r.sheets.slice(0, 2).map((s) => s.title), ['MECHANICAL - LEGEND', 'HVAC - FLOOR PLAN']);
    // (the made-up M-601's title runs over its title block's frame line: OCR reads its first word)
    assert.match(r.sheets[2].title, /^MECHANICAL/);
    assert.deepEqual(gist(r).schedules, gist(clean).schedules);
    assert.deepEqual(gist(r).plans, gist(clean).plans);
    assert.ok(r.sheets.every((s) => s.ocr?.why === 'broken' && s.ocr.done && s.layer.read.includes('Helvetica')));
    assert.ok(r.flags.some((f) => /^M-101: its text layer does not match the letters drawn \(characters that do not belong in text\): set aside, its places read by OCR: \d+ words?/.test(f)), r.flags.join(' | '));
    assert.ok(!r.flags.some((f) => /^OCR read the text of/.test(f)), 'said once, with the layer');
    // the review says it on the sheet
    const m = buildModel(r, { file: 'x.pdf' });
    assert.match(ocrWords(m.sheets[1]), /^its text layer does not match the letters drawn: read by OCR, \d+ words?/);
  } finally { await r.close(); await clean.close(); }
});

test('a text layer scrambled in capitals (no drawing\'s words): suspect - its places read by OCR, whose words take its place as they read plainly better', async () => {
  const r = await read(await scrambledMaps(fixture('sample-set.pdf'), { fonts: /^Helvetica$/, to: capitals }), { ocr: ocrReader() });
  try {
    assert.deepEqual(r.sheets.map((s) => s.number), ['M-001', 'M-101', 'M-601']);
    assert.equal(r.sheets[1].title, 'HVAC - FLOOR PLAN');
    assert.ok(r.sheets.every((s) => s.layer?.fonts.some((f) => f.why === 'none' && !f.broken) && s.layer.read.includes('Helvetica')));
    assert.ok(r.flags.some((f) => /^M-001: its text layer does not match the letters drawn \(no words a drawing uses\): set aside, its places read by OCR/.test(f)), r.flags.join(' | '));
  } finally { await r.close(); }
});

test('a suspect font whose OCR reads no better (a title block\'s names): its own text stays', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([1224, 792]);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const names = ['WILLOWBROOK THORNTON HAVERFORD', 'KESSLER MARGOLIS FENWICK', 'BRANTLEY OKONKWO DELACROIX'];
  names.forEach((t, i) => page.drawText(t, { x: 900, y: 200 - 16 * i, size: 10, font: f }));
  const calls = [];
  const set = await openSet(await doc.save(), { pdfjs, pdfOptions: PDF_OPTIONS, ocr: ocrReader(calls) });
  try {
    const p = await set.page(1);
    assert.deepEqual(p.lines.map((l) => l.t), names, 'the text as its layer says');
    assert.deepEqual(calls.map((c) => c.why), ['broken'], 'its places were read');
    assert.deepEqual([p.pg.layer.fonts.map((x) => x.why), p.pg.layer.read], [['none'], []]);
    assert.equal(p.pg.ocr, undefined, 'nothing to say: OCR took no place');
  } finally { await set.close(); }
});

test('a scan under an invisible text layer of characters that do not belong in text: the layer set aside, the sheet read as the scan it is', async () => {
  const r = await read(await invisibleLayer(fixture('ocr-scan-set.pdf')), { ocr: ocrReader() });
  const plain = await read(fixture('ocr-scan-set.pdf'), { ocr: ocrReader() });
  try {
    assert.deepEqual(r.sheets.map((s) => [s.number, s.ocr?.why]), [['M-102', 'scan'], ['M-602', 'scan']]);
    assert.ok(r.sheets.every((s) => s.layer?.fonts.some((f) => f.inv && f.broken)));
    assert.deepEqual(gist(r).schedules, gist(plain).schedules);
    assert.ok(r.flags.some((f) => /^M-102: its invisible text layer does not match the letters drawn \(characters that do not belong in text\): set aside, the sheet read by OCR\.$/.test(f)), r.flags.join(' | '));
  } finally { await r.close(); await plain.close(); }
});

// ── 2. a sheet drawn turned on its page ──

test('textTurn: most of the text, and the sheet number with it, running one other way; a sideways schedule on an upright sheet is no turn', () => {
  const g = (ch, dx, dy, x = 0, y = 0, size = 8) => ({ ch, u: ch, size, x, y, dx, dy, adv: 0.6 * size, sp: false });
  const words = (dx, dy, n, at = 0) => Array.from({ length: n }, (_, i) => g('ABCDEFGH'[i % 8], dx, dy, at + (dx ? i * 5 * dx : 0), at + (dy ? i * 5 * dy : 0)));
  const num = (dx, dy) => [...'M-101'].map((ch, i) => g(ch, dx, dy, 900 + i * 14 * dx, 50 + i * 14 * dy, 24));
  assert.equal(textTurn({ glyphs: words(1, 0, 10) }), null, 'too little text');
  assert.equal(textTurn({ glyphs: [...words(1, 0, 200), ...words(0, 1, 40)] }).turn, 0);
  assert.equal(textTurn({ glyphs: [...words(0, 1, 200), ...words(-1, 0, 20), ...num(0, 1)] }).turn, 90, 'running up');
  assert.equal(textTurn({ glyphs: [...words(-1, 0, 200), ...num(-1, 0)] }).turn, 180, 'upside down');
  assert.equal(textTurn({ glyphs: [...words(0, -1, 200), ...num(0, -1)] }).turn, 270, 'running down');
  assert.equal(textTurn({ glyphs: [...words(0, 1, 200), ...words(1, 0, 30, 5000), ...num(1, 0)] }).turn, 0, 'its sheet number reads left to right');
  const skip = new Set(words(0, 1, 300));
  assert.equal(textTurn({ glyphs: [...words(1, 0, 60), ...skip] }, skip).turn, 0, 'a layer set aside does not vote');
});

test('turnPage: every point turned as /Rotate would show it - the frame the sheet reads in, and back to the page\'s own points', () => {
  for (const deg of [90, 180, 270]) {
    const pg = {
      view: [0, 0, 100, 50], userView: [0, 0, 100, 50], rotate: 0, shown: [1, 0, 0, 1, 0, 0],
      glyphs: [{ x: 10, y: 20, dx: 0, dy: 1 }], segs: [{ x1: 0, y1: 0, x2: 100, y2: 0 }], rsegs: [{ x1: 5, y1: 5, x2: 5, y2: 45 }],
      curves: [{ q: [1, 2, 3, 4, 5, 6, 7, 8] }], images: [{ x0: 0, y0: 0, x1: 100, y1: 50, m: [100, 0, 0, 50, 0, 0] }],
    };
    turnPage(pg, deg);
    const fr = shownFrame([0, 0, 100, 50], deg);
    assert.deepEqual([pg.rotate, pg.turn, pg.view], [deg, deg, fr.view]);
    assert.deepEqual(pg.shown, fr.m);
    const P = (x, y) => [fr.m[0] * x + fr.m[2] * y + fr.m[4], fr.m[1] * x + fr.m[3] * y + fr.m[5]];
    assert.deepEqual([pg.glyphs[0].x, pg.glyphs[0].y], P(10, 20));
    assert.deepEqual([pg.segs[0].x2, pg.segs[0].y2], P(100, 0));
    assert.deepEqual([pg.rsegs[0].x2, pg.rsegs[0].y2], P(5, 45));
    assert.deepEqual(toUserPt(pg, ...P(10, 20)).map((v) => Math.round(v * 1e6) / 1e6), [10, 20], 'back to the page\'s own points');
    assert.deepEqual([pg.images[0].x1 - pg.images[0].x0, pg.images[0].y1 - pg.images[0].y0], deg === 180 ? [100, 50] : [50, 100]);
  }
  // text running up the page, turned 90: left to right
  const pg = { view: [0, 0, 100, 50], userView: [0, 0, 100, 50], rotate: 0, shown: [1, 0, 0, 1, 0, 0], glyphs: [{ x: 0, y: 0, dx: 0, dy: 1 }], segs: [], curves: [], images: [] };
  turnPage(pg, 90);
  assert.deepEqual([pg.glyphs[0].dx, pg.glyphs[0].dy], [1, 0]);
});

test('the sample set drawn turned on its pages (90, 180, 270; no /Rotate): read the right way up, as the set itself', async () => {
  const up = await read(fixture('sample-set.pdf'));
  const r90 = await read(fixture('sample-set-r90.pdf'));
  try {
    for (const deg of [90, 180, 270]) {
      const r = await read(await turnedSheets(fixture('sample-set.pdf'), deg));
      try {
        const a = gist(r), b = gist(up);
        assert.deepEqual(a.sheets, b.sheets, `${deg}: the sheet index`);
        assert.deepEqual(a.schedules, b.schedules, `${deg}: the schedules`);
        assert.deepEqual(a.plans.map((p) => ({ ...p, devices: p.devices.map((d) => d.slice(0, 2)), runs: p.runs.map((x) => x[0]).sort() })), b.plans.map((p) => ({ ...p, devices: p.devices.map((d) => d.slice(0, 2)), runs: p.runs.map((x) => x[0]).sort() })), `${deg}: the plan`);
        assert.ok(r.sheets.every((s) => s.turned === deg && s.frame.rotate === deg));
        const word = { 90: 'its text running up the page', 180: 'upside down', 270: 'its text running down the page' }[deg];
        assert.ok(r.flags.includes(`M-001, M-101, M-601 are drawn turned on the page (${word}): read the right way up.`), r.flags.join(' | '));
        assert.equal(turnedWords(buildModel(r, { file: 'x.pdf' }).sheets[1]), `drawn turned on its page (${word}): read the right way up`);
        assert.equal(turnedWords(buildModel(r, { file: 'x.pdf' }).sheets[1], { short: true }), 'turned on its page: read upright');
        if (deg === 90) {
          // in the frame the set with /Rotate 90 reads in: every point as it reads them, and to TAKEOFF the same way round
          assert.deepEqual(gist(r), gist(r90));
          const [ox, oy] = designOrigin(r.plans[0]);
          assert.deepEqual(sheetPlacement(r.plans[0], ox, oy), sheetPlacement(r90.plans[0], ...designOrigin(r90.plans[0])));
          assert.equal(sheetPlacement(r.plans[0], ox, oy).rotation_deg, 90);
        }
      } finally { await r.close(); }
    }
  } finally { await up.close(); await r90.close(); }
});

test('the orientation rule (docling\'s): as it lies when it reads well; else the first turn that reads well with twice the letters OCR is sure of', () => {
  const W = (t, conf, q) => ({ t, conf, dx: [1, 0, -1, 0][q], dy: [0, 1, 0, -1][q], x0: 0, y0: 0, x1: 10, y1: 5 });
  const good = (q) => ['M-102', 'HVAC', 'SECOND', 'FLOOR', 'PLAN', 'SUPPLY'].map((t) => W(t, 92, q));
  const junk = (q) => ['Ee', 'li', '1I', 'oO', '—e'].map((t) => W(t, 20, q));
  assert.ok(readsWell(good(0)) && !readsWell(junk(0)) && !readsWell(good(0).slice(0, 2)));
  assert.equal(pickTurn([...good(0), ...junk(1)]), 0);
  assert.deepEqual(turnsToRead([...good(0), ...junk(1)]), [], 'reads well as it lies: nothing more read');
  assert.equal(pickTurn([...junk(0), ...good(1)]), 1);
  assert.deepEqual(turnsToRead([...junk(0), ...good(1)]), [2], 'upright a quarter turned: its own text running up is the half turn');
  assert.deepEqual(turnsToRead([...junk(0), ...junk(1)]), [2, 3]);
  assert.equal(pickTurn([...junk(0), ...junk(1), ...good(2), ...junk(3)]), 2);
  assert.equal(pickTurn([...junk(0), ...junk(1), ...junk(2), ...good(3)]), 3);
  assert.equal(pickTurn([...junk(0), ...junk(1), ...junk(2), ...junk(3)]), 0, 'nothing reads: as it lies');
  // the words of the two readings of the upright sheet, in its frame
  const D = shownFrame([0, 0, 100, 50], 270).m;
  const kept = turnWords([W('A1', 90, 3), W('B2', 90, 0), W('C3', 90, 1), W('D4', 90, 2)], 3, D);
  assert.deepEqual(kept.map((w) => [w.t, quarterOf(w)]), [['A1', 0], ['B2', 1]]);
});

test('words read at each quarter turn back on the page: upside down, running down, and a place cut out, enlarged and turned', () => {
  const data = (x0, y0, x1, y1) => ({ blocks: [{ paragraphs: [{ lines: [{ words: [{ text: 'S1', confidence: 90, bbox: { x0, y0, x1, y1 } }] }] }] }] });
  const view = [0, 0, 500, 400], scale = 2, imgW = 1000, imgH = 800;
  // the word at page picture (100..140, 50..70): page points x 50..70, y 365..375
  const at = (q, b) => { const [w] = wordsFromTesseract(data(...b), { scale, view, imgW, imgH, q }); return [w.x0, w.y0, w.x1, w.y1, w.dx, w.dy]; };
  assert.deepEqual(at(0, [100, 50, 140, 70]), [50, 365, 70, 375, 1, 0]);
  assert.deepEqual(at(2, [860, 730, 900, 750]), [50, 365, 70, 375, -1, 0], 'read upside down');
  assert.deepEqual(at(3, [50, 860, 70, 900]), [50, 365, 70, 375, 0, -1], 'read running down');
  // a place cut at (90, 40) 60 x 40 px, made 3 times as big, read turned a quarter
  const [w] = wordsFromTesseract(data(3 * (40 - 30), 3 * 10, 3 * (40 - 10), 3 * 50), { scale, view, q: 1, cut: { left: 90, top: 40, w: 60, h: 40, k: 3 } });
  assert.deepEqual([w.x0, w.y0, w.x1, w.y1, w.dx, w.dy], [50, 365, 70, 375, 0, 1]);
});

test('the scan set drawn turned (no /Rotate): OCR reads it poorly as it lies, finds the turn it reads upright at, and reads it so', async () => {
  const calls = [];
  const r = await read(await turnedSheets(fixture('ocr-scan-set.pdf'), 90), { ocr: ocrReader(calls) });
  const plain = await read(fixture('ocr-scan-set.pdf'), { ocr: ocrReader() });
  try {
    assert.deepEqual(r.sheets.map((s) => [s.number, s.turned, s.frame.rotate]), [['M-102', 90, 90], ['M-602', 90, 90]]);
    assert.ok(calls.filter((c) => !c.regions).every((c) => c.orient), 'its way up was asked for');
    assert.deepEqual(gist(r).schedules, gist(plain).schedules);
    assert.ok(r.flags.includes('M-102, M-602 are drawn turned on the page (its text running up the page): read the right way up.'), r.flags.join(' | '));
  } finally { await r.close(); await plain.close(); }
});

// ── 3. a schedule's tight cells ──

test('a table\'s words cut at its rules: the rule read as a letter dropped, each piece in its cell; a letter\'s strokes are no table', () => {
  // two rows, columns at 100 | 140 | 200 | 260
  const cell = (r0, c0, x0, x1, y0, y1) => ({ r0, r1: r0 + 1, c0, c1: c0 + 1, x0, x1, y0, y1, text: '' });
  const cells = [cell(0, 0, 100, 140, 20, 32), cell(0, 1, 140, 200, 20, 32), cell(0, 2, 200, 260, 20, 32), cell(1, 0, 100, 140, 8, 20), cell(1, 1, 140, 200, 8, 20), cell(1, 2, 200, 260, 8, 20)];
  const tb = { x0: 100, x1: 260, y0: 8, y1: 32, nRows: 2, nCols: 3, colX: [100, 140, 200, 260], rowY: [32, 20, 8], cells, grid: [[0, 1, 2], [3, 4, 5]] };
  const W = (t, x0, x1, y0 = 23, y1 = 29, conf = 60) => ({ t, conf, x0, x1, y0, y1, dx: 1, dy: 0 });
  const { words, cells: touched } = cutAtRules([W('TAG|MAX', 102, 172), W('|ACME', 199, 230, 11, 17, 88), W('SUPPLY', 142, 180, 11, 17, 95), W('X', 400, 405)], [tb]);
  assert.deepEqual(words.map((w) => w.t), ['TAG', 'MAX', 'ACME', 'SUPPLY', 'X']);
  assert.ok(words.find((w) => w.t === 'TAG').x1 <= 141 && words.find((w) => w.t === 'MAX').x0 >= 139, 'each piece on its side of the rule');
  assert.deepEqual(new Set(touched), new Set([cells[0], cells[1], cells[5]]));
  // the cells to read on their own: those cut in and those of a word OCR was unsure of; a sure whole word's is not
  const places = cellPlaces(words, [tb], touched);
  assert.deepEqual(new Set(places.map((p) => p.cell)), new Set([cells[0], cells[1], cells[5]]));
  assert.deepEqual(places.find((p) => p.cell === cells[0]).box, [101, 21, 139, 31], 'a point inside its rules');
  // in a cell read on its own its reading stands in place of a cut piece; a whole word is weighed against it (the surer stays)
  places.forEach((p, i) => { p.ri = i; });
  const own = [{ ...W('TAG', 104, 120, 23, 29, 95), ri: places.findIndex((p) => p.cell === cells[0]) }];
  assert.deepEqual(finestInCells(words, places, own).map((w) => w.t), ['MAX', 'ACME', 'SUPPLY', 'X']);
  assert.deepEqual(placeWords(places[0], [{ t: 'Z', ri: 7 }, { t: 'Y', ri: 0 }]).map((w) => w.t), ['Y'], 'the words a place read: by the reader\'s say');
  // a box of a letter's strokes (an "E" drawn in lines, a scan's "0"): no table to cut in
  const tiny = { ...tb, x0: 100, x1: 106, y0: 20, y1: 26, colX: [100, 103, 106], rowY: [26, 23, 20], nRows: 2, nCols: 2 };
  assert.deepEqual(cutAtRules([W('SCHEDULES', 90, 120, 20, 26, 96)], [tiny]).words.map((w) => w.t), ['SCHEDULES']);
  assert.ok(OCR_SURE === 80);
});

test('a scanned schedule with tight cells (text a point or two from its rules): every cell read right, no rule read as a letter', async () => {
  const calls = [];
  const r = await read(await tightSchedule(), { ocr: ocrReader(calls) });
  try {
    const s = r.schedules.find((x) => x.kind === 'air_device');
    assert.ok(s, r.schedules.map((x) => x.kind).join(','));
    const want = TIGHT_ROWS.slice(1).map((row) => ({ symbol: row[0], max_cfm: row[1], service: row[2], type: row[3], face_in: row[4], neck_in: row[5], mfr: row[6], model: row[7] }));
    assert.deepEqual(s.rows.map((x) => x.cells), want);
    assert.ok(!s.rows.some((x) => Object.values(x.cells).some((v) => /\|/.test(v))), 'no "|"');
    assert.deepEqual(r.airTypes.C && [r.airTypes.C.maxCfm, r.airTypes.C.neckIn], [1150, 10], 'the lone "C" row (read "Cc" before its cell was read again enlarged)');
    assert.equal(r.sheets[0].number, 'M-602');
    assert.ok(calls.some((c) => c.regions > 0), 'cells read on their own');
  } finally { await r.close(); }
});
