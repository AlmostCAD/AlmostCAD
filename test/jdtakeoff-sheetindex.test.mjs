// The sheet index on made-up sheets (engine/sheets.js): what kind a sheet is, its views and their scales, its number.
// Each rule here came from a real set read wrong (a duct plan called piping or a legend, a key plan taken for a view, a
// scale written without the word SCALE, a two-line view title, a sheet number written with a space, a note's
// reference taken for the number); the sets themselves stay out of the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, readSheet, mixedPlan, scaleOf, scaleAndMarks, titledAsPlan, applySheetPlans, clearColumnGap } from '../src/jdtakeoff/engine/sheets.js';
import { defaultPlanView, planWhy } from '../src/jdtakeoff/engine/index.js';
import { markTextStrokes } from '../src/jdtakeoff/engine/ocr.js';
import { drawnSegs } from '../src/jdtakeoff/engine/geom.js';
import { buildWords } from '../src/jdtakeoff/engine/words.js';

test('kindOf: ductwork drawn with piping is a duct plan; ductwork details and schedules are not', () => {
  assert.equal(kindOf('MECHANICAL DUCTWORK AND PIPING'), 'plan');
  assert.equal(kindOf('MECHANICAL DUCTWORK'), 'plan');
  assert.equal(kindOf('MECHANICAL PIPING'), 'piping');
  assert.equal(kindOf('DUCTWORK DEMOLITION PLAN'), 'demo');
  assert.equal(kindOf('DUCTWORK DETAILS'), 'detail');
  assert.equal(kindOf('DUCT CONSTRUCTION SCHEDULE'), 'schedule');
  assert.equal(kindOf('HVAC - FLOOR PLAN'), 'plan');
});

// a page of text: [text, x, y, size] -> what readSheet reads (a 36 x 24 sheet, a frame line left of the title block,
// the small text a drawing is full of: room names, tags)
const SMALL = Array.from({ length: 12 }, (_, i) => [`ROOM ${101 + i}`, 300 + 140 * (i % 6), 600 + 90 * Math.floor(i / 6), 8]);
function sheetOf(texts, segs = []) {
  const glyphs = [];
  for (const [t, x, y, size] of [...texts, ...SMALL]) {
    let cx = x;
    for (const ch of t) {
      glyphs.push({ ch, x: cx, y, dx: 1, dy: 0, size, adv: 0.6 * size, f: 'F1', sp: ch === ' ' });
      cx += 0.6 * size;
    }
  }
  const pg = { view: [0, 0, 2592, 1728], segs: [{ x1: 2400, y1: 40, x2: 2400, y2: 1690 }, ...segs], glyphs };
  return readSheet(pg, buildWords(glyphs.filter((g) => g.ch !== ' ')));
}

test('views: a scale under a two-line title without the word SCALE; a key plan is no view', () => {
  const s = sheetOf([
    ['PARTIAL FLOOR PLAN - AREA A -', 600, 140, 18],
    ['DEMOLITION', 700, 118, 18],
    ['1/8" = 1\'-0"', 720, 98, 10],
    ['KEY PLAN', 2000, 200, 18],
    ['SCALE: 1/8" = 1\'-0"', 1990, 160, 10],
    ['GENERAL NOTES:', 1800, 1500, 18],
    ['1. PATCH ALL HOLES IN WALLS AND FLOORS.', 1800, 1470, 9],
    ['M-101', 2450, 80, 30],
  ]);
  assert.deepEqual(s.views.filter((v) => v.scale).map((v) => [v.title, v.scale]), [['PARTIAL FLOOR PLAN - AREA A - DEMOLITION', '1/8" = 1\'-0"']]);
  assert.ok(!s.views.some((v) => /KEY PLAN/.test(v.title)), 'the key plan is not a view');
  assert.equal(s.kind, 'demo', 'its drawing says demolition (its notes block does not make it a legend)');
});

test('the kind from the drawings before the notes blocks: a plan sheet with GENERAL NOTES is a plan', () => {
  const s = sheetOf([
    ['FIRST FLOOR PLAN - NEW WORK', 600, 140, 18],
    ['SCALE: 1/4" = 1\'-0"', 600, 115, 10],
    ['GENERAL NOTES', 1800, 1500, 18],
    ['M-102', 2450, 80, 30],
  ]);
  assert.equal(s.kind, 'plan');
  assert.equal(s.views.find((v) => v.scale).ptPerFt, 18);
});

test('the number: written with a space in its box; a note\'s reference to another sheet is not it', () => {
  const s = sheetOf([
    ['SEE SHEET M-501 FOR THE DAMPER DETAIL', 2420, 900, 9],
    ['SHEET NO.', 2420, 120, 9],
    ['M 4 0 1', 2440, 70, 28],
    ['HVAC PART PLAN', 2420, 300, 12],
  ]);
  assert.equal(s.number, 'M 401');
  assert.equal(s.title, 'HVAC PART PLAN');
  const t = sheetOf([
    ['12 PROVIDE A RELIEF FAN EQUAL TO MODEL XYZ-120B', 2405, 900, 9],
    ['M-301', 2440, 70, 28],
  ]);
  assert.equal(t.number, 'M-301');
});

test('a scale OCR read in pieces ("3/16"" and "1-0"", the "=" lost or misread) under its view\'s title', () => {
  const s = sheetOf([
    ['NEW WORK FIRST FLOOR', 820, 250, 15],
    ['PLAN', 880, 220, 20],
    ['3/16"', 876, 199, 10],
    ['Il', 912, 200, 6], // the "=" read as two marks
    ['1-0"', 934, 200, 10],
    ['H-3', 2450, 80, 30],
  ]);
  const v = s.views.find((q) => q.title === 'PLAN');
  assert.ok(v, JSON.stringify(s.views));
  assert.equal(v.scale, '3/16" = 1\'-0"');
  assert.equal(v.ptPerFt, 13.5);
});

test('a schedule whose tags are a type and a number ("K1-1", "T1-1") reads', async () => {
  const { pageTables } = await import('../src/jdtakeoff/engine/grid.js');
  const { readSchedule } = await import('../src/jdtakeoff/engine/schedules.js');
  const rows = [['MARK', 'SERVICE', 'AIRFLOW (CFM)', 'NECK DIMENSION'], ['K1-1', 'SUPPLY AIR', '135', '8"x6"'], ['K1-2', 'SUPPLY AIR', '275', '16"x6"'], ['T1-1', 'RETURN AIR', '420', '18"x6"']];
  const widths = [60, 90, 90, 90], rh = 20, x0 = 100, top = 500;
  const segs = [], glyphs = [];
  const xs = widths.reduce((a, w) => [...a, a[a.length - 1] + w], [x0]);
  for (let r = 0; r <= rows.length; r++) segs.push({ x1: x0, y1: top - r * rh, x2: xs[xs.length - 1], y2: top - r * rh });
  for (const x of xs) segs.push({ x1: x, y1: top, x2: x, y2: top - rows.length * rh });
  rows.forEach((row, r) => row.forEach((t, c) => { let x = xs[c] + 3; for (const ch of t) { if (ch !== ' ') glyphs.push({ ch, x, y: top - (r + 1) * rh + 6, dx: 1, dy: 0, size: 8, adv: 4.8, f: 'F1' }); x += 4.8; } }));
  const pg = { view: [0, 0, 1000, 800], segs, glyphs, paths: [{ s: 0, n: segs.length, c0: 0, nc: 0, w: 0.5, paint: 's' }], curves: [], images: [] };
  const [tb] = pageTables(pg);
  const s = readSchedule(tb, { aboveText: 'DIFFUSER, REGISTER AND GRILLE SCHEDULE' });
  assert.equal(s?.kind, 'air_device');
  assert.deepEqual(s.rows.map((r) => r.tag), ['K1-1', 'K1-2', 'T1-1']);
});

test('the duct pen is told by the drawing\'s lines, not by text drawn as strokes; an 80" duct pairs', async () => {
  const { ductSegs, wallsOf, pairWalls } = await import('../src/jdtakeoff/engine/ducts.js');
  const segs = [], paths = [];
  const add = (x1, y1, x2, y2, w) => { paths.push({ s: segs.length, n: 1, w, paint: 's', color: '#2c2e35', dash: null }); segs.push({ x1, y1, x2, y2, p: paths.length - 1 }); };
  // a main 80" wide at 3/16" (13.5 pt a foot: 90 pt between its walls), 60 ft long, in the 1.44 pen, drawn in pieces
  for (let k = 0; k < 6; k++) { add(100 + k * 135, 500, 235 + k * 135, 500, 1.44); add(100 + k * 135, 590, 235 + k * 135, 590, 1.44); }
  // SHX notes in the 0.72 pen: 8000 strokes 3 pt long - far more length than the duct
  for (let i = 0; i < 8000; i++) add(1000 + (i % 400) * 3, 100 + Math.floor(i / 400) * 12, 1002 + (i % 400) * 3, 103 + Math.floor(i / 400) * 12, 0.72);
  // and a few long thin lines (dimension lines, leaders)
  for (let i = 0; i < 10; i++) add(100, 700 + i * 20, 400, 700 + i * 20, 0.72);
  const pg = { view: [0, 0, 2448, 1584], segs, paths };
  const { width, segs: duct } = ductSegs(pg, [0, 0, 2448, 1584]);
  assert.equal(width, 1.45, 'the heavy pen, not the text\'s');
  assert.equal(duct.length, 12);
  const ppf = 13.5;
  const bands = pairWalls(wallsOf(duct), { minPt: (3.5 / 12) * ppf, maxPt: (100 / 12) * ppf, segs: duct });
  assert.equal(bands.length, 1);
  assert.ok(Math.abs(bands[0].faces[1].rho - bands[0].faces[0].rho) - 90 < 0.5, 'its walls 90 pt apart: 80"');
});

test('a notes block standing in a column beside the plan does not cut the plan\'s area short', () => {
  const s = sheetOf([
    ['BASEMENT PLAN - NEW WORK', 900, 140, 18],
    ['SCALE: 1/4" = 1\'-0"', 900, 115, 10],
    ['PLAN NOTES', 2100, 900, 18],
    ['1. PROVIDE A VOLUME DAMPER IN EVERY BRANCH.', 2100, 870, 9],
    ['GENERAL NOTES', 2100, 1300, 18],
    ['1. COORDINATE WITH THE ARCHITECTURAL DRAWINGS.', 2100, 1270, 9],
    ['M-101', 2450, 80, 30],
  ]);
  const plan = s.views.find((v) => v.scale);
  assert.equal(plan.title, 'BASEMENT PLAN - NEW WORK');
  assert.ok(plan.y1 > 1600, `the plan's area runs up the sheet past the notes' titles (to ${plan.y1})`);
  const notes = s.views.find((v) => v.title === 'PLAN NOTES');
  assert.ok(notes && notes.y1 < 1300, 'a notes block still ends at the next notes title above it');
});

test('(0.63.1) a plan sheet whose scale is only in its title block is read at that scale', () => {
  // no scale under the drawing; the title block (right of the frame line at x = 2400) says SCALE: 1/4" = 1'-0"
  const s = sheetOf([
    ['NEW MECHANICAL PLAN', 2420, 300, 14],
    ['SCALE:', 2420, 220, 8],
    ['1/4" = 1\'-0"', 2420, 200, 9],
    ['M-101', 2450, 80, 30],
  ]);
  assert.equal(s.kind, 'plan');
  const v = s.views.find((x) => x.ptPerFt);
  assert.ok(v, JSON.stringify(s.views));
  assert.deepEqual([v.title, v.scale, v.ptPerFt, v.scaleFrom], ['NEW MECHANICAL PLAN', '1/4" = 1\'-0"', 18, 'title block']);
  // its drawing area: the sheet but the title block
  assert.ok(v.x0 === 0 && v.x1 <= 2400 && v.y1 === 1728);
  // a big plan title in the drawing with no scale under it takes the title block's scale; its notes title does not
  const t = sheetOf([
    ['SECOND FLOOR PLAN', 600, 140, 18],
    ['GENERAL NOTES', 1800, 1500, 18],
    ['MECHANICAL', 2420, 300, 14],
    ['SCALE: 1/8" = 1\'-0"', 2420, 220, 8],
    ['M-102', 2450, 80, 30],
  ]);
  assert.deepEqual(t.views.filter((x) => x.ptPerFt).map((x) => [x.title, x.ptPerFt, x.scaleFrom]), [['SECOND FLOOR PLAN', 9, 'title block']]);
  // a title block saying AS NOTED, or a schedule sheet: nothing taken
  const u = sheetOf([['NEW MECHANICAL PLAN', 2420, 300, 14], ['SCALE: AS NOTED', 2420, 220, 8], ['M-103', 2450, 80, 30]]);
  assert.ok(!u.views.some((x) => x.ptPerFt));
  const w = sheetOf([['MECHANICAL SCHEDULES', 2420, 300, 14], ['SCALE: 1/4" = 1\'-0"', 2420, 220, 8], ['M-601', 2450, 80, 30]]);
  assert.ok(!w.views.some((x) => x.ptPerFt));
  // a sheet with its own scale under the drawing keeps it (the title block's is not used)
  const k = sheetOf([['FIRST FLOOR PLAN - NEW WORK', 600, 140, 18], ['SCALE: 1/8" = 1\'-0"', 600, 115, 10], ['SCALE: 1/4" = 1\'-0"', 2420, 220, 8], ['M-104', 2450, 80, 30]]);
  assert.deepEqual(k.views.filter((x) => x.ptPerFt).map((x) => [x.ptPerFt, x.scaleFrom || '']), [[9, '']]);
});

test('(0.63.1) the made-up set with its plan\'s scale only in the title block reads the same plan as the set itself', async () => {
  const fs = await import('node:fs');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { readSet } = await import('../src/jdtakeoff/engine/index.js');
  const fx = (f) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url)));
  const a = await readSet(fx('sample-set.pdf'), { pdfjs });
  const b = await readSet(fx('sample-set-tbscale.pdf'), { pdfjs });
  try {
    const m = b.sheets.find((s) => s.number === 'M-101');
    assert.deepEqual([m.kind, m.title], ['plan', 'NEW MECHANICAL PLAN']);
    assert.equal(b.plans.length, 1);
    assert.equal(b.plans[0].ptPerFt, a.plans[0].ptPerFt);
    const devs = (r) => r.plans[0].devices.map((d) => [d.letter, d.cfm]).sort();
    assert.deepEqual(devs(b), devs(a));
    assert.equal(b.plans[0].runs.length, a.plans[0].runs.length);
    assert.ok(b.flags.some((f) => /^M-101 \(1\/8" = 1'-0"\): no scale is written under the drawing, so it was read at the title block's scale\.$/.test(f)), b.flags.join(' | '));
    assert.ok(!a.flags.some((f) => /title block/.test(f)));
  } finally { await a.close(); await b.close(); }
});

// ── 0.68.0: a one-sheet set at work (its text drawn as lines) read no plan. The rules it brought, on made-up sheets ──

test('(0.68.0) a title naming a plan with the sheet\'s other contents is a plan sheet; alone, those titles keep their kinds', () => {
  for (const t of ['MECHANICAL PLAN, SCHEDULES AND DETAILS', 'HVAC PLAN AND CONTROL DIAGRAM', 'HVAC DEMOLITION AND NEW WORK PLANS', 'ENLARGED PLANS AND SECTIONS']) {
    assert.equal(kindOf(t), 'plan', t);
    assert.equal(mixedPlan(t), true, t);
  }
  for (const [t, k] of [['MECHANICAL SCHEDULES', 'schedule'], ['MECHANICAL DETAILS', 'detail'], ['HVAC DEMOLITION PLAN', 'demo'], ['MECHANICAL PIPING PLAN AND DETAILS', 'piping'],
    ['MECHANICAL LEGEND, NOTES AND KEY PLAN', 'legend'], ['DUCTWORK DETAILS', 'detail'], ['HVAC FLOOR PLAN & NOTES', 'plan'], ['FIRST FLOOR PLAN - NEW WORK', 'plan']]) {
    assert.equal(kindOf(t), k, t);
    assert.equal(mixedPlan(t), false, t);
  }
  // on such a sheet only the drawings titled as plans are read
  assert.equal(titledAsPlan('HVAC - FLOOR PLAN'), true);
  assert.equal(titledAsPlan('FIRST FLOOR PLAN - DUCTWORK AND PIPING'), true);
  assert.equal(titledAsPlan('LEVEL 2 DUCTWORK'), true);
  for (const t of ['AIR DEVICE SCHEDULE', 'DETAIL 1 - DUCT HANGER', 'SECTION A-A', 'PIPING PLAN', 'KEY PLAN', 'DEMOLITION PLAN']) assert.equal(titledAsPlan(t), false, t);
  const sheet = { kind: 'plan', mixed: true };
  assert.equal(defaultPlanView(sheet, { title: 'HVAC - FLOOR PLAN', ptPerFt: 9 }), true);
  assert.equal(defaultPlanView(sheet, { title: 'TYPICAL DUCT CONNECTION', ptPerFt: 18 }), false, 'a detail at 1/4" on that sheet is no plan');
  assert.equal(defaultPlanView({ kind: 'plan' }, { title: 'TYPICAL DUCT CONNECTION', ptPerFt: 18 }), true, 'a plan sheet of its own reads as before');
});

test('(0.68.0) a title wrapped onto a second line in its box is one title, and says the kind', () => {
  const s = sheetOf([
    ['HVAC - FLOOR PLAN', 600, 140, 18], ['SCALE: 1/8" = 1\'-0"', 600, 115, 10],
    ['MECHANICAL PLAN,', 2420, 320, 12], ['SCHEDULES AND DETAILS', 2420, 302, 12], ['PROJECT 123', 2420, 500, 12],
    ['M-101', 2450, 80, 30],
  ]);
  assert.equal(s.title, 'MECHANICAL PLAN, SCHEDULES AND DETAILS');
  assert.deepEqual([s.kind, s.mixed], ['plan', true]);
});

test('(0.68.0) scales through OCR\'s marks: curly and doubled quotes, a grave, a slash read as I or |, the word SCALE misread', () => {
  for (const [t, ppf] of [['SCALE: 1/8" = 1\'-0"', 9], ['1/4” = 1’-0”', 18], ["1/4'' = 1'-0''", 18], ['1/8" = 1`-0"', 9], ['1I8" = 1\'-0"', 9], ['3l16" = 1\'-0"', 13.5], ['1|4" = 1\'-0"', 18]]) {
    assert.equal(scaleOf(t)?.ptPerFt, ppf, t);
  }
  assert.equal(scaleOf('12" = 1\'-0"')?.ptPerFt, 864, 'full size stays full size (not 1/2" with its slash lost)');
  assert.equal(scaleAndMarks('SCAIE: 1/8" = 1\'-0"'), true);
  assert.equal(scaleAndMarks('5CALE 1/4" = 1\'-0"'), true);
  assert.equal(scaleAndMarks('FLOOR PLAN 1/8" = 1\'-0"'), false, 'a title with its scale on one line is a title');
  const s = sheetOf([['FIRST FLOOR PLAN', 600, 140, 18], ['SCAIE: 1/4" = 1\'-0"', 600, 115, 10], ['M-102', 2450, 80, 30]]);
  assert.deepEqual(s.views.filter((v) => v.ptPerFt).map((v) => [v.title, v.ptPerFt]), [['FIRST FLOOR PLAN', 18]]);
});

test('(0.68.0) a title higher up across a clear gap in the drawing (a column of details at the right) does not cut a plan\'s area short', () => {
  // the plan's drawing: lines over the left part, up to the top; the details' column at the right, past a clear gap
  const box = (x0, y0, x1, y1) => [{ x1: x0, y1: y0, x2: x1, y2: y0 }, { x1, y1: y0, x2: x1, y2: y1 }, { x1, y1, x2: x0, y2: y1 }, { x1: x0, y1, x2: x0, y2: y0 }];
  const planLines = [];
  for (let y = 220; y <= 1600; y += 60) planLines.push({ x1: 120, y1: y, x2: 1300, y2: y });
  const details = [...box(1500, 900, 2300, 1500), ...box(1500, 300, 2300, 800)];
  const texts = [['HVAC - FLOOR PLAN', 150, 160, 18], ['SCALE: 1/8" = 1\'-0"', 150, 135, 10], ['DETAIL 1 - DUCT HANGER', 1520, 860, 18], ['NTS', 1520, 835, 10], ['M-101', 2450, 80, 30]];
  const s = sheetOf(texts, [...planLines, ...details]);
  const v = s.views.find((x) => x.title === 'HVAC - FLOOR PLAN');
  assert.ok(v.y1 > 1550, `the plan's area goes on up past the detail's title (${v.y1})`);
  assert.ok(v.x1 > 1300 && v.x1 < 1500, `and stops across at the gap (${v.x1})`);
  // a plan above another in the same column still ends the lower one's area
  const t = sheetOf([['FIRST FLOOR PLAN', 150, 160, 18], ['SCALE: 1/8" = 1\'-0"', 150, 135, 10], ['SECOND FLOOR PLAN', 150, 900, 18], ['SCALE: 1/8" = 1\'-0"', 150, 875, 10], ['M-101', 2450, 80, 30]], planLines);
  assert.ok(t.views.find((x) => x.title === 'FIRST FLOOR PLAN').y1 < 900);
  // one drawing's lines running across: no gap
  assert.equal(clearColumnGap({ view: [0, 0, 2592, 1728], segs: [{ x1: 100, y1: 500, x2: 2000, y2: 500 }, { x1: 100, y1: 700, x2: 2000, y2: 700 }] }, 200, 1800, 0, 1728), null);
});

test('(0.68.0) a plan marked by hand: its own view at the scale given, the engine\'s view inside it giving way; why none was read', () => {
  const sheet = { kind: 'schedule', title: 'MECHANICAL SCHEDULES', views: [
    { title: 'FLOOR PLAN', scale: '1/4" = 1\'-0"', ptPerFt: 18, tx: 300, ty: 120, x0: 0, y0: 90, x1: 1200, y1: 900 },
    { title: 'FAN SCHEDULE', scale: '', ptPerFt: null, tx: 1500, ty: 800, x0: 1300, y0: 780, x1: 2300, y1: 1700 },
  ] };
  const out = applySheetPlans(sheet, [{ box: [100, 140, 1150, 880], ptPerFt: 9, scale: '1/8" = 1\'-0"', title: 'Ground floor' }]);
  assert.deepEqual([out.kind, out.kindRead, out.manual], ['plan', 'schedule', true]);
  assert.deepEqual(out.views.map((v) => [v.title, v.ptPerFt, !!v.manual]), [['FAN SCHEDULE', null, false], ['Ground floor', 9, true]], 'the plan under the box gave way to it');
  assert.equal(defaultPlanView(out, out.views[1]), true);
  assert.equal(applySheetPlans(sheet, [{ box: [0, 0, 1, Number.NaN], ptPerFt: 9 }]), sheet, 'a bad box changes nothing');
  // why a sheet had no plan view read, in words that quote nothing of it
  assert.match(planWhy({ kind: 'schedule', views: [{ title: 'FLOOR PLAN', ptPerFt: 9 }] }, 0), /title reads as a schedules sheet's, so the plan on it was not read/);
  assert.equal(planWhy({ kind: 'schedule', views: [{ title: 'FAN SCHEDULE', ptPerFt: null }] }, 0), '', 'a schedules sheet says so plainly');
  assert.match(planWhy({ kind: 'detail', ocr: { head: true }, views: [] }, 0), /title block alone/);
  assert.match(planWhy({ kind: 'plan', views: [{ title: 'FLOOR PLAN', ptPerFt: null }] }, 0), /no scale was read/);
  assert.match(planWhy({ kind: 'plan', views: [] }, 0), /no drawing title/);
  assert.match(planWhy({ kind: 'plan', views: [{ title: 'FLOOR PLAN', ptPerFt: 54 }] }, 0), /not a plan's/);
  assert.equal(planWhy({ kind: 'plan', views: [] }, 1), '');
});

test('(0.68.0) the strokes of a word OCR read are text, not the drawing: a duct wall past the word stays', () => {
  const pg = { view: [0, 0, 1000, 800], paths: [{ paint: 's' }], segs: [
    { x1: 100, y1: 100, x2: 100, y2: 110, p: 0 }, { x1: 104, y1: 100, x2: 104, y2: 110, p: 0 }, // an H's legs
    { x1: 100, y1: 105, x2: 104, y2: 105, p: 0 },
    { x1: 50, y1: 98, x2: 400, y2: 98, p: 0 }, // a duct's wall running under the word
    { x1: 300, y1: 300, x2: 318, y2: 318, p: 0 }, // a diffuser's X where OCR read a mark it was unsure of
  ] };
  const n = markTextStrokes(pg, [{ t: 'HVAC', conf: 92, x0: 99, y0: 99.5, x1: 140, y1: 110.5 }, { t: 'X(', conf: 52, x0: 298, y0: 298, x1: 320, y1: 320 }]);
  assert.equal(n, 3);
  assert.deepEqual(drawnSegs(pg).map((s) => s.x2 - s.x1), [350, 18]);
});
