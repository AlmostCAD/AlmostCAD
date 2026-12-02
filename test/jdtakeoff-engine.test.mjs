// Tests for AlmostTakeoff's engine (src/jdtakeoff/engine): reading a drawing set whose text is dead the way a model export writes it
// (test/fixtures/jdtakeoff/sample-set.pdf, made up, written by tools/jdtakeoff-fixtures.py), the sheet index, the
// ruled schedules, the plan's rooms, air devices, tags and VAV box, the duct runs, and what is handed on (AlmostCAD's
// TAKEOFF reads the takeoff, JDuctCAM items come from the same model, the CSV).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { STANDARD_MAC_NAMES, STANDARD_MAC_CHARS } from '../src/jdtakeoff/engine/stdglyphs.js';
import { readFont, simpleCodeToGid } from '../src/jdtakeoff/engine/truetype.js';
import { openRawFonts, fontByName } from '../src/jdtakeoff/engine/pdffonts.js';
import { charOfName, printable, UNKNOWN } from '../src/jdtakeoff/engine/fontdecode.js';
import { textScore, tokenReads } from '../src/jdtakeoff/engine/vocab.js';
import { buildWords } from '../src/jdtakeoff/engine/words.js';
import { kindOf, scaleOf } from '../src/jdtakeoff/engine/sheets.js';
import { numOf, sizeOf, scheduleKind } from '../src/jdtakeoff/engine/schedules.js';
import { sizeLabel } from '../src/jdtakeoff/engine/ducts.js';
import { coverage, axisLines } from '../src/jdtakeoff/engine/geom.js';
import { openSet } from '../src/jdtakeoff/engine/setread.js';
import { pageTables } from '../src/jdtakeoff/engine/grid.js';
import { readSet, airTypesOf } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff, engineJob, jductcamItems, takeoffCsv, lookFlag, forJdcad } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob } from '../src/takeoff/job.js';

const SET = new URL('./fixtures/jdtakeoff/sample-set.pdf', import.meta.url);
const bytes = () => new Uint8Array(fs.readFileSync(SET));
const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
let RESULT = null;
const result = async () => (RESULT ||= await readSet(bytes(), { pdfjs }));

// ───────────────────────────── pure pieces ─────────────────────────────

test('the standard Macintosh glyph order: 258 names, the ones a drawing writes read right', () => {
  assert.equal(STANDARD_MAC_NAMES.length, 258);
  assert.equal(STANDARD_MAC_NAMES[3], 'space');
  assert.equal(STANDARD_MAC_CHARS[36], 'A');
  assert.equal(STANDARD_MAC_CHARS[19], '0');
  assert.equal(STANDARD_MAC_CHARS[STANDARD_MAC_NAMES.indexOf('Oslash')], 'Ø');
  assert.equal(STANDARD_MAC_CHARS[STANDARD_MAC_NAMES.indexOf('degree')], '°');
  assert.equal(STANDARD_MAC_CHARS[0], '');
});

test('glyph names to characters: standard, uniXXXX, uXXXXX, suffixed', () => {
  assert.equal(charOfName('Oslash'), 'Ø');
  assert.equal(charOfName('uni2205'), '∅');
  assert.equal(charOfName('u1F600'), '😀');
  assert.equal(charOfName('A.sc'), 'A');
  assert.equal(charOfName('space'), ' ');
  assert.equal(charOfName('glyph123'), null);
  assert.ok(printable('A') && !printable('\u0001') && !printable('�') && !printable(''));
});

test('the text gate: drawing words read, decoded garbage does not', () => {
  assert.ok(tokenReads('VAV-3B-07') && tokenReads('12"x10"') && tokenReads('SUPPLY') && tokenReads('B214A') && tokenReads('A150'));
  assert.ok(!tokenReads('qzxv') && !tokenReads('!"#$'));
  assert.ok(textScore('HVAC - FLOOR PLAN 16"x12" SA VAV-1').score > 0.8);
  assert.ok(textScore('\u0001\u0002 \u0003\u0004\u0005 \u0006\u0007').score < 0.2);
});

test('schedule cells: numbers, sizes, kinds; scales and sheet kinds', () => {
  assert.equal(numOf('1,250'), 1250);
  assert.equal(numOf('9.6'), 9.6);
  assert.equal(numOf('1/10'), 0.1);
  assert.equal(numOf('(0.5)'), 0.5);
  assert.equal(numOf('<25'), null);
  assert.deepEqual(sizeOf('24 x 24'), { shape: 'rect', w: 24, d: 24 });
  assert.deepEqual(sizeOf('6" DIA'), { shape: 'round', w: 6, d: 6 });
  assert.equal(scheduleKind('VARIABLE AIR VOLUME (VAV) BOX SCHEDULE'), 'vav');
  assert.equal(scheduleKind('DIFFUSER, REGISTER AND GRILLE SCHEDULE'), 'air_device');
  assert.equal(scheduleKind('EXHAUST FAN (EF) SCHEDULE'), 'fan');
  assert.equal(scheduleKind('ROOFTOP AIR HANDLING UNIT (RTU) SCHEDULE'), 'rtu');
  assert.equal(scheduleKind('PUMP (P) SCHEDULE'), 'other');
  assert.deepEqual(scaleOf('SCALE: 1/8" = 1\'-0"'), { text: '1/8" = 1\'-0"', ptPerFt: 9 });
  assert.equal(scaleOf('SCALE:1/4" = 1\' - 0"').ptPerFt, 18);
  assert.equal(scaleOf('1" = 20\'-0"').ptPerFt, 3.6);
  assert.equal(scaleOf('SCALE: NTS').ptPerFt, null);
  // (OCR of a scale drawn as strokes, round 7: "3/16" = 1'-0"" read as 3/16" I IH 0" - an architect's fraction, a few
  // marks, the foot's 0": the scale; not a pipe's size with a word after it, not a fraction no architect's scale has)
  assert.equal(scaleOf('3/16" I IH 0"').ptPerFt, 13.5);
  assert.equal(scaleOf('3/4" PIPE 0"'), null);
  assert.equal(scaleOf('5/16" I IH 0"'), null);
  assert.equal(kindOf('HVAC - SECOND FLOOR PLAN - AREAS A AND B'), 'plan');
  assert.equal(kindOf('MECHANICAL DEMOLITION PLANS - FIRST FLOOR'), 'demo');
  assert.equal(kindOf('PIPING - OVERALL - FIRST FLOOR PLAN'), 'piping');
  assert.equal(kindOf('MECHANICAL - SCHEDULES'), 'schedule');
  assert.equal(kindOf('MECHANICAL - SYMBOLS AND ABBREVIATIONS'), 'legend');
  assert.equal(kindOf('', 'MH201'), 'plan');
});

test('duct size labels: rectangular, flat oval, round, with the system', () => {
  assert.deepEqual(sizeLabel('16"x12" SA'), { shape: 'rect', w: 16, d: 12, sys: 'SA' });
  assert.deepEqual(sizeLabel('26"/18" SA'), { shape: 'oval', w: 26, d: 18, sys: 'SA' });
  assert.deepEqual(sizeLabel('20"Ø SA'), { shape: 'round', w: 20, d: 20, sys: 'SA' });
  assert.deepEqual(sizeLabel('18"x18" RA'), { shape: 'rect', w: 18, d: 18, sys: 'RA' });
  assert.equal(sizeLabel('VAV-3B-07'), null);
  assert.equal(sizeLabel('TYP 2'), null);
  // (round 7: a dual duct system's decks - supply, its cold or its hot deck)
  assert.deepEqual(sizeLabel('8"Ø CD'), { shape: 'round', w: 8, d: 8, sys: 'SA', deck: 'cold' });
  assert.deepEqual(sizeLabel('9"Ø HD'), { shape: 'round', w: 9, d: 9, sys: 'SA', deck: 'hot' });
  // (an existing duct's label: (E) - round 7, left out of the new work)
  assert.deepEqual(sizeLabel('24"x16" CD (E)'), { shape: 'rect', w: 24, d: 16, sys: 'SA', deck: 'cold', existing: true });
  assert.deepEqual(sizeLabel('14"x12" SA'), { shape: 'rect', w: 14, d: 12, sys: 'SA' });
  // (what the label says it is made of, right after its system: aluminum, double wall, lined - round 7)
  assert.deepEqual(sizeLabel('22" ROUND SA-AL-DW'), { shape: 'round', w: 22, d: 22, sys: 'SA', mat: 'aluminum', wall: 'double' });
  assert.deepEqual(sizeLabel('54X12 SA-AL'), { shape: 'rect', w: 54, d: 12, sys: 'SA', mat: 'aluminum' });
  assert.deepEqual(sizeLabel('12"x10" SA LINED'), { shape: 'rect', w: 12, d: 10, sys: 'SA', wall: 'lined' });
  assert.deepEqual(sizeLabel('24X24 SA-AL-DW'), { shape: 'rect', w: 24, d: 24, sys: 'SA', mat: 'aluminum', wall: 'double' });
  // (a note's words further on are not the duct's: the bird screen is stainless, the duct aluminum)
  assert.deepEqual(sizeLabel('12X12 SA-AL UP TO ROOF. PROVIDE SS BIRD SCREEN AT TOP'), { shape: 'rect', w: 12, d: 12, sys: 'SA', mat: 'aluminum' });
  assert.deepEqual(sizeLabel('14"x12" SS EA'), { shape: 'rect', w: 14, d: 12, sys: 'EA', mat: 'stainless' });
  // (OCR's long dashes: "SA—AL", "RA—AL—DW")
  assert.deepEqual(sizeLabel('18” ROUND RA—AL—DW UP'), { shape: 'round', w: 18, d: 18, sys: 'RA', mat: 'aluminum', wall: 'double' });
  assert.equal(sizeLabel('44X32 RG, 7000 CFM'), null, 'a grille\'s face size is not a duct\'s');
  assert.equal(sizeLabel('42X32 LOUVER'), null);
});

test('geometry helpers: coverage of a side, lines joined along their length', () => {
  assert.equal(coverage([[0, 4], [6, 10]], 0, 10), 0.8);
  assert.equal(coverage([[-5, 20]], 0, 10), 1);
  const { H, V } = axisLines([{ x1: 0, y1: 0, x2: 4, y2: 0 }, { x1: 4.3, y1: 0.1, x2: 9, y2: 0.1 }, { x1: 2, y1: 0, x2: 2, y2: 5 }]);
  assert.equal(H.length, 1);
  assert.ok(Math.abs(H[0].a1 - 9) < 1e-9 && H[0].n === 2);
  assert.equal(V.length, 1);
});

test('words: glyphs that touch make a word, a gap or a space ends it, rotated text reads along its baseline', () => {
  const g = (ch, x, y, dx = 1, dy = 0, size = 10, adv = 6) => ({ ch, x, y, dx, dy, size, adv, sp: ch === ' ' });
  const glyphs = [g('V', 0, 0), g('A', 6, 0), g('V', 12, 0), g(' ', 18, 0), g('1', 24, 0), g('8', 100, 0), g('x', 0, 50, 0, 1), g('y', 0, 56, 0, 1)];
  const { words, lines } = buildWords(glyphs);
  assert.deepEqual(words.map((w) => w.t).sort(), ['1', '8', 'VAV', 'xy']);
  assert.equal(words.find((w) => w.t === 'xy').ang, 90);
  assert.ok(lines.some((l) => l.t === 'VAV 1'));
});

// ───────────────────────────── the dead-text set ─────────────────────────────

test('the fixture is dead the way a model export writes it: its fonts carry no ToUnicode, keep glyph ids, and pdf.js reads control codes', async () => {
  const raw = await openRawFonts(bytes());
  const fonts = raw.pageFonts(1);
  const simple = fontByName(fonts, 'AAAAAA+TestSans');
  const cid = fontByName(fonts, 'BBBBBB+TestSans');
  assert.ok(simple && !simple.toUnicode && simple.programKind === 'FontFile2' && simple.encoding === 'WinAnsiEncoding');
  assert.ok(cid && cid.cid && !cid.toUnicode && cid.cidToGid === 'Identity');
  const prog = readFont(simple.program, { stdNames: STANDARD_MAC_NAMES });
  assert.equal(prog.postFormat, 3);
  const map = simpleCodeToGid(prog);
  // code 1 is the first character used on the first sheet ("M" of M-001)
  assert.equal(STANDARD_MAC_CHARS[map.get(1)], 'M');
  assert.ok(prog.advances.length === prog.numGlyphs && prog.outlineKey(map.get(1)));
});

test('every glyph of the set decodes, and the sheets read', async () => {
  const set = await openSet(bytes(), { pdfjs });
  try {
    assert.equal(set.pageCount, 3);
    const p2 = await set.page(2);
    assert.equal(p2.unknown, 0);
    assert.ok(p2.fonts.some((f) => f.mode === 'glyph') && p2.fonts.some((f) => f.mode === 'live'));
    const text = p2.lines.map((l) => l.t);
    for (const t of ['VAV-1', '16"x12" SA', '10"Ø', 'TYP 2', 'OFFICE', 'CONFERENCE', 'SCALE: 1/8" = 1\'-0"']) assert.ok(text.includes(t), `"${t}" is read (${text.join(' | ')})`);
    assert.ok(p2.words.some((w) => w.t === '10"x8"' && w.ang === 90), 'a size written along a vertical duct');
    assert.ok(p2.words.some((w) => w.t === '101'), 'room numbers in the CID (Identity-H) font');
    const s = p2.sheet;
    assert.equal(s.number, 'M-101');
    assert.equal(s.kind, 'plan');
    assert.equal(s.views.length, 1);
    assert.equal(s.views[0].ptPerFt, 9);
    assert.equal(s.views[0].mark, '1');
    const s1 = (await set.page(1)).sheet, s3 = (await set.page(3)).sheet;
    assert.deepEqual([s1.number, s1.kind], ['M-001', 'legend']);
    assert.deepEqual([s3.number, s3.kind, s3.title], ['M-601', 'schedule', 'MECHANICAL - SCHEDULES']);
  } finally {
    await set.close();
  }
});

test('ruled tables: merged title and header cells, cells by row and column', async () => {
  const set = await openSet(bytes(), { pdfjs });
  try {
    const p3 = await set.page(3);
    const tables = pageTables(p3.pg).filter((t) => t.nRows >= 3);
    assert.equal(tables.length, 3);
    const air = tables.find((t) => t.cells.some((c) => c.text === 'AIR DEVICE SCHEDULE'));
    assert.equal(air.nCols, 8);
    const title = air.cells.find((c) => c.text === 'AIR DEVICE SCHEDULE');
    assert.deepEqual([title.c0, title.c1, title.r0, title.r1], [0, 8, 0, 1]);
    const size = air.cells.find((c) => c.text === 'SIZE (INCHES)');
    assert.equal(size.c1 - size.c0, 2, 'the size header spans face and neck');
  } finally {
    await set.close();
  }
});

test('schedules: kinds, columns from stacked headers, typed values', async () => {
  const r = await result();
  const kinds = r.schedules.map((s) => s.kind).sort();
  assert.deepEqual(kinds, ['air_device', 'fan', 'vav']);
  const vav = r.schedules.find((s) => s.kind === 'vav');
  assert.deepEqual(vav.columns.map((c) => c.key).slice(0, 5), ['tag', 'space_served', 'cooling_cfm_max', 'cooling_cfm_min', 'inlet_dia_in']);
  assert.equal(vav.columns[2].header, 'COOLING CFM / MAX');
  assert.deepEqual(vav.rows.map((x) => [x.tag, x.values.cooling_cfm_max, x.values.cooling_cfm_min, x.values.inlet_dia_in]), [['VAV-1', 1000, 400, 10], ['VAV-2', 600, 250, 8]]);
  const types = airTypesOf(r.schedules);
  assert.deepEqual(Object.keys(types), ['A', 'B', 'R']);
  assert.deepEqual([types.A.service, types.A.neckIn, types.A.faceIn], ['SA', 6, { w: 24, d: 24 }]);
  assert.equal(types.R.service, 'RA');
  assert.equal(r.takeoffSchedules.fans[0].cfm, 250);
  assert.equal(r.takeoffSchedules.air_devices.length, 3);
});

test('the plan: rooms, air devices with their letters and cfm, the TYP 2 pair, the VAV box', async () => {
  const r = await result();
  assert.equal(r.plans.length, 1);
  const plan = r.plans[0];
  assert.deepEqual(plan.rooms.map((x) => `${x.number} ${x.name}`).sort(), ['101 OFFICE', '102 OFFICE', '103 CONFERENCE', '104 CORRIDOR']);
  const devs = plan.devices.map((d) => `${d.letter}${d.cfm}:${d.how}`).sort();
  assert.deepEqual(devs, ['A150:leader', 'A150:leader', 'B250:near', 'B250:typ', 'R400:leader']);
  // the necks were measured: A 6", B 8"
  assert.deepEqual(plan.devices.filter((d) => d.letter !== 'R').map((d) => d.neckIn).sort(), [6, 6, 8, 8]);
  assert.equal(plan.devices.find((d) => d.letter === 'R').diag, 'one');
  const typ = plan.tags.find((t) => t.letter === 'B');
  assert.equal(typ.typ, 2);
  assert.equal(typ.devices.length, 2);
  assert.deepEqual(plan.vavs.map((v) => v.tag), ['VAV-1']);
  assert.ok(plan.vavs[0].box, 'the box is placed on its casing');
});

test('the ducts: the main from the VAV outlet round its elbow to a cap, branches tapped into it, sizes from labels', async () => {
  const r = await result();
  const d = designTakeoff(r, r.plans[0], { file: 'sample-set.pdf' });
  const main = d.runs.find((x) => x.start.k === 'vav_out');
  assert.ok(main, 'a run leaves the VAV box');
  assert.deepEqual(main.sizes[0], [16, 12]);
  assert.equal(main.end.k, 'cap');
  assert.ok(main.pts.length >= 3, 'it turns (an elbow)');
  const inlet = d.runs.find((x) => x.end.k === 'vav_in');
  assert.ok(inlet && inlet.sizes[0].length === 1 && inlet.sizes[0][0] === 10, 'the 10" round inlet ends at the box');
  const branches = d.runs.filter((x) => x.start.k === 'tap' && x.start.on === main.id);
  assert.ok(branches.length >= 3, `three branches tap the main (${branches.length})`);
  assert.ok(branches.some((x) => JSON.stringify(x.sizes[0]) === '[10,8]' && x.end.k === 'drop'), 'a 10x8 branch drops to its diffuser');
  // the diffusers on the branches hang on the VAV box
  assert.ok(d.terminals.filter((t) => t.type === 'A').every((t) => t.vav === 'VAV-1'));
  assert.deepEqual(d.vavs[0].dir.map(Math.round), [1, 0], 'the air goes through the box left to right');
  // scope tags: the drawing is the sheet it was read from, for the takeoff and each item AlmostCAD makes of it
  assert.deepEqual(d.scope, { drawing: r.plans[0].sheet });
  const { normalizeJob } = await import('../src/takeoff/job.js');
  const { scopeOf } = await import('../src/takeoff/scopes.js');
  const job = normalizeJob(JSON.parse(JSON.stringify(forJdcad(d, r.airTypes || {}))));
  assert.ok(job.runs.length && job.runs.every((x) => scopeOf(job, x).drawing === r.plans[0].sheet));
});

test('a runout with no size label is its diffuser\'s neck (the schedule) where it is drawn that wide', () => {
  const dev = (letter, cx, cy) => ({ letter, cx, cy, x0: cx - 9, y0: cy - 9, x1: cx + 9, y1: cy + 9, cfm: 250, how: 'leader', flags: [], diag: 'x' });
  const st = (wIn, size = null) => ({ wIn, size, sizeFrom: size ? 'label' : undefined, sys: 'SA' });
  const plan = {
    page: 2, sheet: 'M-101', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: 9, region: [0, 0, 1000, 1000],
    flags: [], rooms: [], vavs: [], tags: [],
    devices: [dev('B', 100, 50), dev('B', 300, 50), dev('B', 500, 50), dev('R', 700, 50)],
    stretches: [st(12, { shape: 'rect', w: 12, d: 8 }), st(8), st(8), st(12), st(10), st(8)],
    runs: [
      // a labelled branch, then an unlabelled runout drawn 8" down to a B (8" neck): the runout is 8" round, the run read
      { stretches: [0, 1], pts: [[100, 300], [100, 150], [100, 59]], sizes: [{ shape: 'rect', w: 12, d: 8 }, null], start: { kind: 'cap' }, end: { kind: 'device', device: 0 } },
      // an unlabelled header drawn 12" and an 8" runout: the runout takes the neck, the header stays to check
      { stretches: [3, 2], pts: [[300, 300], [300, 150], [300, 59]], sizes: [null, null], start: { kind: 'cap' }, end: { kind: 'device', device: 1 } },
      // a runout drawn 10" to an 8" neck: not the neck; its drawn size, to check
      { stretches: [4], pts: [[500, 150], [500, 59]], sizes: [null], start: { kind: 'cap' }, end: { kind: 'device', device: 2 } },
      // a grille with no round neck in its schedule: nothing to take
      { stretches: [5], pts: [[700, 150], [700, 59]], sizes: [null], start: { kind: 'cap' }, end: { kind: 'device', device: 3 } },
    ],
  };
  const result = { airTypes: { B: { service: 'SA', neckIn: 8, faceIn: { w: 24, d: 24 } }, R: { service: 'RA', neckIn: null, faceIn: { w: 24, d: 24 } } }, takeoffSchedules: { vav: [] } };
  const d = designTakeoff(result, plan, { file: 'x.pdf' });
  const run = (i) => d.runs.find((x) => x.src === i);
  assert.deepEqual(run(0).sizes, [[12, 8], [8]]);
  assert.equal(run(0).confidence, 'confirmed');
  assert.match(run(0).note, /B device's neck/);
  assert.deepEqual(run(1).sizes, [[12, 12], [8]], 'the header at its drawn width, the runout at the neck');
  assert.equal(run(1).confidence, 'review');
  assert.deepEqual(run(2).sizes, [[10, 10]]);
  assert.equal(run(2).confidence, 'review');
  assert.deepEqual(run(3).sizes, [[8, 8]]);
  assert.equal(run(3).confidence, 'review');
  assert.deepEqual(d.flags.filter((f) => /duct run/.test(f)), [lookFlag(3)]);
});

test('AlmostCAD TAKEOFF reads the takeoff; JDuctCAM items come from its shop-real model; the engine job; the CSV', async () => {
  const r = await result();
  const d = designTakeoff(r, r.plans[0], { file: 'sample-set.pdf' });
  const job = normalizeJob(d, { standards: STD });
  assert.equal(job.runs.length, d.runs.length, 'every run reads');
  assert.equal(job.vavs.length, 1);
  assert.equal(job.terminals.length, 5);
  assert.equal(job.sheet.ptPerFt, 9);
  const jc = jductcamItems(d, { standards: STD });
  const types = new Set(jc.items.map((i) => i.type));
  for (const t of ['straight_rect', 'radius_elbow', 'end_cap']) assert.ok(types.has(t), `${t} in the JDuctCAM items`);
  assert.ok(jc.items.every((i) => i.name && i.type && (i.width || i.diameter || i.fit_params)), 'every item has a name, a type and a size');
  assert.ok(!jc.items.some((i) => 'gauge' in i), 'gauges are left to JDuctCAM');
  const ej = engineJob(r, { file: 'sample-set.pdf' });
  assert.equal(ej.equipment.filter((e) => e.type === 'VAV').length, 2);
  assert.ok(ej.duct_runs.length > 0 && ej.duct_runs.every((x) => x.polyline_ft.length >= 2 && x.size));
  const csv = takeoffCsv(r, { file: 'sample-set.pdf' });
  assert.ok(csv.includes('AIR DEVICE SCHEDULE (M-601)') && csv.includes('DUCT RUNS') && csv.includes('VAV-1'));
});

test('the CSV keeps a text that looks like a spreadsheet formula as text', () => {
  const cells = ['=HYPERLINK("x")', '+1', '@x', '-cmd', '-5', '--', '-', 'OK'];
  const r = { sheets: [], schedules: [{ title: 'T', sheet: 'S', columns: [{ key: 'a', header: 'A' }], rows: cells.map((a) => ({ cells: { a } })) }], plans: [], flags: [] };
  const lines = takeoffCsv(r).split('\r\n');
  const at = lines.indexOf('A') + 1;
  assert.deepEqual(lines.slice(at, at + cells.length), ['"\'=HYPERLINK(""x"")"', "'+1", "'@x", "'-cmd", '-5', '--', '-', 'OK']);
});

test('nothing in the set is left unread: no unknown glyphs, no flags but the dead-text note', async () => {
  const r = await result();
  assert.equal(r.unknownGlyphs.length, 0);
  assert.deepEqual(r.flags, ['3 sheets had text with no character map: read from the fonts\' glyphs.']);
  assert.equal(UNKNOWN, '�');
});

test.after(async () => { if (RESULT) await RESULT.close(); });
