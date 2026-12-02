// Tests for AlmostTakeoff's review screen model (src/jdtakeoff/ui/model.js: the engine's reading as lists of rows, the
// statuses and edits the user makes, and what they change in everything sent on) and the glyph library learning from
// installed fonts (src/jdtakeoff/engine/fontlearn.js). The sets are made up (test/fixtures/jdtakeoff).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { takeoffCsv, engineJob, jductcamItems, lookFlag, LOOK_FLAG } from '../src/jdtakeoff/engine/exports.js';
import { fontNameKey, matchFonts, learnGlyphs } from '../src/jdtakeoff/engine/fontlearn.js';
import { normalizeJob } from '../src/takeoff/job.js';
import {
  buildModel, effective, setItem, clearItem, cleanReview, newReview, addThread, reviewed, countOf, rowsToCheck, planChoices,
  runSizesFrom, sizeArrOf, sizesWords, feetWords, trusted, countWords, fieldError, sortValue, isGlyphRow, scheduleLabels,
  cleanSheetPlans, remapPlanItems, doneByAi, aiCount, systemOf,
} from '../src/jdtakeoff/ui/model.js';

const FIX = (f) => new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url);
const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
let SAMPLE = null;
const sample = async () => (SAMPLE ||= await readSet(new Uint8Array(fs.readFileSync(FIX('sample-set.pdf'))), { pdfjs }));
const listOf = (m, id) => m.listOf.get(id);

test('the schedules\' names: the kind, the section when one sheet has several of a kind, the sheet when the kind is on more than one', () => {
  const sch = (kind, title, sheet) => ({ kind, title, sheet });
  assert.deepEqual(scheduleLabels([
    sch('air_device', 'AIR DEVICE SCHEDULE - SUPPLY AIR DEVICE', 'M901'), sch('air_device', 'AIR DEVICE SCHEDULE - RETURN AIR DEVICE', 'M901'),
    sch('air_device', 'AIR DEVICE SCHEDULE', 'M902'), sch('fan', 'FAN SCHEDULE', 'M901'), sch('other', 'PUMP SCHEDULE', 'M901'),
  ]), ['Diffusers / grilles · Supply · M901', 'Diffusers / grilles · Return · M901', 'Diffusers / grilles · M902', 'Fans', 'Pump Schedule']);
  // (a section that is nothing but the kind's own words keeps them)
  assert.deepEqual(scheduleLabels([sch('air_device', 'SCHEDULE - AIR DEVICES', 'M901'), sch('air_device', 'SCHEDULE - EXHAUST', 'M901')]), ['Diffusers / grilles · Air Devices', 'Diffusers / grilles · Exhaust']);
  assert.deepEqual(scheduleLabels([sch('air_device', 'AIR DEVICE SCHEDULE - SUPPLY', 'M901'), sch('air_device', 'AIR DEVICE SCHEDULE - RETURN', 'M901')]), ['Diffusers / grilles · Supply', 'Diffusers / grilles · Return']);
});

test('the model: the sheets with how their text read, every schedule and the plan lists', async () => {
  const r = await sample();
  const m = buildModel(r, { file: 'Sample Set.pdf' });
  assert.deepEqual(m.sheets.map((s) => [s.number, s.kind, s.read]), [['M-001', 'legend', true], ['M-101', 'plan', true], ['M-601', 'schedule', true]]);
  for (const s of m.sheets) assert.ok(s.chars.total > 100 && s.chars.read === s.chars.total, `${s.number}: every character read`);
  assert.ok(m.sheets.every((s) => s.glyphText), 'the dead text was read from the fonts\' glyphs');
  assert.deepEqual(m.lists.map((l) => l.id), ['s0', 's1', 's2', 'devices', 'runs', 'vavs', 'rooms']);
  assert.deepEqual(m.lists.map((l) => l.label), ['Diffusers / grilles', 'Fans', 'VAV boxes', 'Air devices', 'Duct runs', 'VAV boxes (plans)', 'Rooms']);
  const ad = listOf(m, 's0');
  assert.equal(ad.unit, 'types');
  assert.deepEqual(ad.columns.map((c) => c.label), ['Tag', 'Type', 'Face', 'Neck', 'CFM', 'Service']);
  assert.deepEqual(ad.rows.map((x) => x.id), ['s0:A', 's0:B', 's0:R']);
  assert.equal(ad.rows[1].cells.neck_in, '8" DIA');
  assert.ok(ad.rows.every((x) => x.box && x.page === 3 && x.status0 === 'read'));
  assert.equal(ad.rows[0].fields.length, 8, 'every column of the row can be edited');
  const vav = listOf(m, 's2');
  assert.deepEqual(vav.columns.map((c) => c.label), ['Tag', 'Max CFM', 'Min', 'Inlet']);
  assert.deepEqual(vav.rows.map((x) => [x.id, x.cells.cooling_cfm_max]), [['s2:VAV-1', '1,000'], ['s2:VAV-2', '600']]);
  // the plan: five devices (A-1, A-2, B-1, B-2, R-1), the runs (one to check: the conference room's header has no
  // label; the runouts to the B diffusers are at their 8" neck from the schedule), the VAV box, rooms
  const dev = listOf(m, 'devices');
  assert.deepEqual(dev.rows.map((x) => [x.label, x.cells.type, x.cells.cfm]), [['A-1', 'A', '150'], ['A-2', 'A', '150'], ['B-1', 'B', '250'], ['B-2', 'B', '250'], ['R-1', 'R', '400']]);
  assert.ok(dev.rows.every((x) => x.status0 === 'read' && x.page === 2 && x.box));
  const runs = listOf(m, 'runs');
  assert.equal(runs.rows.length, 8);
  assert.equal(runs.rows.filter((x) => x.status0 === 'check').length, 1);
  const toB = runs.rows.filter((x) => /^to B-\d$/.test(x.cells.to) || /^to B-\d$/.test(x.cells.from));
  assert.equal(toB.length, 2, 'a runout to each B diffuser');
  assert.ok(toB.every((x) => /8Ø$/.test(x.cells.size) && x.status0 === 'read'), `the runouts are 8Ø, read (${toB.map((x) => x.cells.size)})`);
  for (const x of runs.rows) {
    assert.ok(x.line.length >= 2 && x.box, `${x.label}: its centreline on the sheet`);
    assert.match(x.cells.len, /^\d+'-\d+"$/, 'lengths in feet and inches');
  }
  assert.equal(runs.rows.find((x) => x.label === 'SA-1').cells.size, '16×12');
  assert.equal(runs.rows.find((x) => x.label === 'SA-6').cells.to, 'VAV-1 inlet');
  assert.deepEqual(listOf(m, 'vavs').rows.map((x) => [x.label, x.cells.max, x.status0]), [['VAV-1', '1000', 'read']]);
  assert.deepEqual(listOf(m, 'rooms').rows.map((x) => x.cells.number), ['101', '102', '103', '104']);
  assert.equal(listOf(m, 'glyphs'), undefined, 'nothing left unread: no characters list');
  assert.equal(m.byId.size, m.lists.reduce((n, l) => n + l.rows.length, 0), 'every row id is its own');
  assert.deepEqual(planChoices(r).map((p) => [p.sheet, p.devices, p.runs > 0]), [['M-101', 5, true]]);
});

test('statuses: read, to check, accepted, edited, left out, filled in by the AI', async () => {
  const m = buildModel(await sample());
  const run = listOf(m, 'runs').rows.find((x) => x.status0 === 'check');
  const dev = listOf(m, 'devices').rows[0];
  let rv = newReview('1.0');
  assert.equal(effective(run, rv).status, 'check');
  assert.equal(effective(dev, rv).status, 'read');
  assert.equal(countOf(listOf(m, 'runs').rows, rv).check, 1);
  assert.equal(rowsToCheck(m, rv).length, 1);
  rv = setItem(rv, run, { s: 'accepted' });
  assert.equal(effective(run, rv).status, 'accepted');
  assert.equal(rowsToCheck(m, rv).length, 0);
  // an edit keeps only what differs from the reading
  rv = setItem(rv, dev, { s: 'edited', cells: { cfm: '175', room: dev.cells.room } });
  assert.deepEqual(rv.items[dev.id].cells, { cfm: '175' });
  assert.equal(effective(dev, rv).status, 'edited');
  assert.equal(effective(dev, rv).cells.cfm, '175');
  // the AI's answer stays to check until Accept
  rv = setItem(rv, dev, { s: 'edited', cells: { cfm: '180' }, ai: { model: 'qwen3-vl-8b', at: 'now' } });
  assert.equal(effective(dev, rv).status, 'check');
  assert.match(effective(dev, rv).why[0], /values from the AI: check them, then Accept/);
  assert.ok(!trusted(rv.items[dev.id]));
  rv = setItem(rv, dev, { s: 'accepted' });
  assert.equal(effective(dev, rv).status, 'accepted');
  assert.ok(trusted(rv.items[dev.id]));
  // left out
  rv = setItem(rv, dev, { s: 'edited', omit: true, ai: null });
  assert.equal(effective(dev, rv).status, 'omitted');
  assert.equal(countOf(listOf(m, 'devices').rows, rv).total, 4, 'a row left out is not counted');
  // back to the reading
  rv = clearItem(rv, dev);
  assert.equal(effective(dev, rv).status, 'read');
  // Ask AI's thread does not change the status
  rv = addThread(rv, run, { q: 'what size?', a: 'Sizes: 12x12', model: 'm', at: 't' });
  assert.equal(rv.threads[run.id].length, 1);
  assert.equal(effective(run, rv).status, 'accepted');
});

test('a review kept on disk is cleaned before use', () => {
  assert.deepEqual(cleanReview(null, '1.0'), newReview('1.0'));
  assert.deepEqual(cleanReview({ v: 99, items: {} }, '1.0'), newReview('1.0'));
  const r = cleanReview({
    v: 1, engine: '1.0', sendView: { plan: '2' },
    items: { a: { s: 'accepted', t: 'x' }, b: { s: 'edited', cells: { cfm: '150', bad: 3 }, omit: 1, ai: { model: 'm', at: 't', junk: 1 } }, c: { s: 'nope' }, d: null },
    threads: { a: [{ q: 'q', a: 'a', model: 'm', at: 't', x: 1 }, null], b: 'no' },
  }, '1.0');
  assert.deepEqual(Object.keys(r.items), ['a', 'b']);
  assert.deepEqual(r.items.b, { s: 'edited', t: '', cells: { cfm: '150' }, omit: true, ai: { model: 'm', at: 't' } });
  assert.deepEqual(r.threads, { a: [{ q: 'q', a: 'a', model: 'm', at: 't' }] });
  assert.deepEqual(r.sendView, { plan: 2 });
  assert.equal(r.layers, undefined);
  // the layers: the switches, the hidden ones, the reviewer's marks (a line or word put in another layer) - cleaned
  const ly = cleanReview({ v: 1, engine: '1.0', items: {}, layers: { on: 1, colour: 0, hidden: ['arch', 3, 'text.note'], marks: { 10: [{ k: 'p', i: 5, c: 'arch.wall', was: 'pipe', t: 't' }, { k: 'x', i: 1, c: 'a' }, { k: 'w', i: -1, c: 'a' }, null], bad: [{ k: 'p', i: 1, c: 'a' }] } } }, '1.0').layers;
  assert.deepEqual(ly, { on: true, colour: false, hidden: ['arch', 'text.note'], marks: { 10: [{ k: 'p', i: 5, c: 'arch.wall', was: 'pipe', t: 't' }] } });
});

test('a review made on an older engine\'s reading keeps its checks, except of the duct runs (read anew)', () => {
  const kept = { v: 1, engine: '1.0', items: { 's0:VAV-1': { s: 'accepted', t: '' }, 'p0:r:3': { s: 'edited', cells: { size: '12x10' }, t: '' }, 'p1:r:0': { s: 'accepted', t: '' }, 'p0:t:2': { s: 'accepted', t: '' } }, threads: { 'p0:r:3': [{ q: 'q', a: 'a', model: 'm', at: 't' }] } };
  const r = cleanReview(kept, '1.1');
  assert.deepEqual(Object.keys(r.items).sort(), ['p0:t:2', 's0:VAV-1']);
  assert.deepEqual(r.threads, {});
  assert.equal(r.staleRuns, 2);
  assert.equal(r.engine, '1.1', 'saved again, it is this engine\'s');
  // the same engine: nothing goes
  const same = cleanReview({ ...kept, engine: '1.1' }, '1.1');
  assert.equal(Object.keys(same.items).length, 4);
  assert.equal(same.staleRuns, undefined);
});

test('sizes typed for a run: one for all, one per change, one per piece; feet and inches', () => {
  assert.deepEqual(sizeArrOf('12x10'), [12, 10]);
  assert.deepEqual(sizeArrOf('12" x 10"'), [12, 10]);
  assert.deepEqual(sizeArrOf('10Ø'), [10]);
  assert.deepEqual(sizeArrOf('10 dia'), [10]);
  assert.deepEqual(sizeArrOf('12x24 FO'), [24, 12, 'o']);
  assert.equal(sizeArrOf('big'), null);
  for (const t of ['-12x10', '12x10x8', '0x10', '12x', 'x10']) assert.equal(sizeArrOf(t), null, `"${t}" is no size`);
  const sizes = [[12, 10], [12, 10], [10, 8], [10, 8], [8]];
  assert.equal(sizesWords(sizes), '12×10 > 10×8 > 8Ø');
  assert.deepEqual(runSizesFrom('14x10', sizes), [[14, 10], [14, 10], [14, 10], [14, 10], [14, 10]]);
  assert.deepEqual(runSizesFrom('14x10 > 12x8 > 9Ø', sizes), [[14, 10], [14, 10], [12, 8], [12, 8], [9]]);
  assert.deepEqual(runSizesFrom('1x1, 2x2, 3x3, 4x4, 5Ø', sizes), [[1, 1], [2, 2], [3, 3], [4, 4], [5]]);
  assert.match(runSizesFrom('14x10 > 12x8', sizes), /3 \(one per change\)/);
  assert.match(runSizesFrom('14x10 > junk', sizes), /"junk" is not a size/);
  assert.match(runSizesFrom('', sizes), /Type a size/);
  assert.match(runSizesFrom('14x10 > 12x8', [[10, 8]]), /one size/);
  assert.equal(feetWords(23.34), `23'-4"`);
  assert.equal(feetWords(0.99), `1'-0"`, 'twelve inches is a foot');
});

test('what the review makes of the reading: schedules, devices, runs, VAV boxes and rooms as edited', async () => {
  const r = await sample();
  const m = buildModel(r, { file: 'Sample Set.pdf' });
  const row = (list, label) => listOf(m, list).rows.find((x) => x.label === label);
  let rv = newReview('1.0');
  rv = setItem(rv, row('s2', 'VAV-1'), { s: 'edited', cells: { cooling_cfm_max: '1,100' } }); // a schedule cell
  rv = setItem(rv, row('s1', 'EF-1'), { s: 'edited', omit: true }); // a schedule row left out
  rv = setItem(rv, row('s0', 'B'), { s: 'edited', cells: { neck_in: '10" DIA' }, ai: { model: 'm', at: 't' } }); // the AI's, not checked
  rv = setItem(rv, row('devices', 'A-1'), { s: 'edited', cells: { cfm: '175' } });
  rv = setItem(rv, row('devices', 'A-2'), { s: 'edited', cells: { type: 'b' } }); // its schedule letter: B (8" neck)
  rv = setItem(rv, row('devices', 'R-1'), { s: 'edited', omit: true });
  const tapped = listOf(m, 'runs').rows.find((x) => /tap on/.test(x.cells.from) || /tap on/.test(x.cells.to));
  const parent = /tap on (\S+)/.exec(tapped.cells.from + ' ' + tapped.cells.to)[1];
  const resized = listOf(m, 'runs').rows.find((x) => x.label !== parent && x.label !== tapped.label && x.cells.size === '10Ø');
  rv = setItem(rv, resized, { s: 'edited', cells: { size: '12Ø' } });
  rv = setItem(rv, row('runs', parent), { s: 'edited', omit: true });
  rv = setItem(rv, row('rooms', '103'), { s: 'edited', cells: { name: 'BOARD ROOM' } });
  rv = setItem(rv, row('rooms', '104'), { s: 'edited', omit: true });
  const { result, designs } = reviewed(r, rv, { file: 'Sample Set.pdf' });
  // schedules: the edit read again, the row left out gone, the AI's value kept to check
  const v1 = result.takeoffSchedules.vav.find((x) => x.tag === 'VAV-1');
  assert.equal(v1.cooling_cfm_max, 1100);
  assert.equal(v1.confidence, 'confirmed', 'an edit by hand is vouched for');
  assert.equal(result.takeoffSchedules.fans.length, 0);
  assert.equal(result.airTypes.B.neckIn, 10);
  assert.equal(result.takeoffSchedules.air_devices.find((x) => x.symbol === 'B').confidence, 'review', 'the AI\'s answer is not trusted');
  assert.equal(r.takeoffSchedules.fans.length, 1, 'the reading itself is not changed');
  // the plan view
  const d = designs[0];
  const t = (tag) => d.terminals.find((x) => x.tag === tag);
  assert.equal(t('A-1').cfm, 175);
  assert.equal(t('A-1').confidence, 'confirmed');
  assert.equal(t('A-2').type, 'B');
  assert.equal(t('A-2').neck, 10, 'its neck from the B schedule row (as edited)');
  assert.equal(t('R-1'), undefined);
  assert.equal(d.vavs[0].cfm, 1100, 'the VAV box on the plan follows its schedule row');
  const rs = d.runs.find((x) => x.id === resized.label);
  assert.ok(rs.sizes.every((sz) => sz.length === 1 && sz[0] === 12), 'the run is at its edited size');
  assert.equal(rs.confidence, 'confirmed');
  assert.equal(d.runs.find((x) => x.id === parent), undefined);
  const after = d.runs.find((x) => x.id === tapped.label);
  assert.ok([after.start, after.end].some((e) => e.k === 'open' && /left out/.test(e.note)), 'a run tapping into one left out ends open there');
  assert.deepEqual(d.rooms.map((x) => [x[0], x[1]]), [['101', 'OFFICE'], ['102', 'OFFICE'], ['103', 'BOARD ROOM']]);
  // AlmostCAD's TAKEOFF reads the reviewed takeoff; JDuctCAM items, the CSV and the engine job are made from it
  const job = normalizeJob(d, { standards: STD });
  assert.equal(job.terminals.length, 4);
  const jc = jductcamItems(d, { standards: STD });
  assert.ok(jc.items.some((it) => it.type === 'straight_round' && it.diameter === 12), 'the run is cut at its edited size');
  assert.ok(!jc.items.some((it) => it.width === 16 && it.depth === 12), 'the main left out is not cut');
  const csv = takeoffCsv(result, { file: 'Sample Set.pdf', designs });
  assert.match(csv, /A-1,A,SA,175/);
  assert.match(csv, /BOARD ROOM/);
  assert.doesNotMatch(csv, /EF-1/);
  assert.doesNotMatch(csv, /,104,CORRIDOR/);
  const ej = engineJob(result, { file: 'Sample Set.pdf', designs });
  assert.equal(ej.terminals.length, 4);
  assert.deepEqual(ej.rooms.map((x) => x.number), ['101', '102', '103']);
  // every run of the plan left out: none of their fittings are counted either
  let none = newReview('1.0');
  for (const x of listOf(m, 'runs').rows) none = setItem(none, x, { s: 'edited', omit: true });
  const rn = reviewed(r, none, { file: 'Sample Set.pdf' });
  const csvNone = takeoffCsv(rn.result, { file: 'Sample Set.pdf', designs: rn.designs });
  assert.match(csvNone, /Fittings \(as drawn\),Kind,Count\r\n,Tap \/ tee,0\r\n,End cap,0\r\n/);
  // a plan view left out of the takeoff (null) is left out of the CSV and the job
  assert.doesNotMatch(takeoffCsv(result, { file: 'x', designs: [null] }), /AIR DEVICES/);
  assert.equal(engineJob(result, { file: 'x', designs: [null] }).terminals.length, 0);
});

test('words for a count: one of a thing; the flag for the runs to look at, counted again by the review', async () => {
  assert.equal(countWords(1, 'run'), '1 run');
  assert.equal(countWords(0, 'row'), '0 rows');
  assert.equal(countWords(2, 'box', 'boxes'), '2 boxes');
  assert.equal(countWords(1200, 'item'), '1,200 items');
  assert.match(lookFlag(1), /^1 duct run needs a look \(/);
  assert.match(lookFlag(3), /^3 duct runs need a look \(/);
  assert.ok(LOOK_FLAG.test(lookFlag(1)) && LOOK_FLAG.test(lookFlag(12)) && !LOOK_FLAG.test('values from the AI (not checked)'));
  const r = await sample();
  const m = buildModel(r, { file: 'Sample Set.pdf' });
  const looks = (d) => d.flags.filter((f) => LOOK_FLAG.test(f));
  const d0 = reviewed(r, newReview('1.0'), { file: 'Sample Set.pdf' }).designs[0];
  const n0 = d0.runs.filter((x) => x.confidence === 'review').length;
  assert.equal(n0, 1, 'the sample has one run to look at');
  assert.deepEqual(looks(d0), [lookFlag(1)], 'said once, in the singular');
  // a run that was read, left out: still the one flag; the one to look at accepted: no flag
  let rv = newReview('1.0');
  const toLook = listOf(m, 'runs').rows.filter((x) => d0.runs.find((y) => y.id === x.label)?.confidence === 'review');
  assert.equal(toLook.length, 1);
  const other = listOf(m, 'runs').rows.find((x) => !toLook.includes(x));
  rv = setItem(rv, other, { s: 'edited', omit: true });
  assert.deepEqual(looks(reviewed(r, rv, { file: 'Sample Set.pdf' }).designs[0]), [lookFlag(1)]);
  rv = setItem(rv, toLook[0], { s: 'accepted' });
  assert.deepEqual(looks(reviewed(r, rv, { file: 'Sample Set.pdf' }).designs[0]), []);
});

test('the glyph library: a character no font of the set names is learned from the same font installed here', async () => {
  assert.equal(fontNameKey('ABCDEF+ArialNarrow-Bold'), fontNameKey('Arial Narrow Bold'));
  assert.equal(fontNameKey('Arial,BoldMT'), fontNameKey('Arial Bold'));
  assert.equal(fontNameKey('AAAAAA+TestSans'), 'testsans');
  assert.deepEqual(matchFonts(['AAAAAA+TestSans'], [{ path: 'a', names: ['Arial'] }, { path: 'b', names: ['TestSans', 'TestSans Regular'] }]), ['b']);
  assert.deepEqual(matchFonts(['X+Nothing'], [{ path: 'a', names: ['Arial'] }]), []);
  const bytes = new Uint8Array(fs.readFileSync(FIX('glyph-set.pdf')));
  const r = await readSet(bytes, { pdfjs });
  assert.equal(r.unknownGlyphs.length, 1, 'the sigma: past the standard 258 glyphs, with no name');
  const u = r.unknownGlyphs[0];
  assert.match(u.key, /^[0-9a-f]{8}$/);
  assert.equal(u.font, 'AAAAAA+TestSans');
  assert.deepEqual(u.sheets, ['M-002']);
  const m = buildModel(r);
  const g = listOf(m, 'glyphs');
  assert.equal(g.rows.length, 1);
  assert.equal(g.rows[0].status0, 'check');
  assert.equal(g.rows[0].cells.font, 'TestSans');
  assert.ok(g.rows[0].box[0] < 220 && g.rows[0].box[2] > 220, 'outlined where it is on the sheet');
  await r.close();
  const learned = learnGlyphs([u.key, 'ffffffff'], [new Uint8Array(fs.readFileSync(FIX('TestSans-mini.ttf')))]);
  assert.deepEqual(learned, { [u.key]: 'Σ' });
  const r2 = await readSet(bytes, { pdfjs, lib: { get: (k) => learned[k] || null } });
  assert.equal(r2.unknownGlyphs.length, 0);
  const p = await r2.set.page(1);
  assert.ok(p.lines.some((l) => l.t === 'Σ OA = OA 1 + OA 2'));
  // what the library read is listed too (to see, and to correct): read, with its character
  assert.deepEqual(r2.libraryGlyphs.map((x) => [x.key, x.char, x.sheets]), [[u.key, 'Σ', ['M-002']]]);
  const m2 = buildModel(r2);
  assert.equal(listOf(m2, 'glyphs'), undefined);
  const lr = listOf(m2, 'library').rows[0];
  assert.deepEqual([lr.id, lr.cells.char, lr.status0, isGlyphRow(lr)], [`gl:${u.key}`, 'Σ', 'read', true]);
  await r2.close();
});

test('what is typed (or answered by the AI) is checked as the engine checks what it reads', () => {
  const cfm = { key: 'cfm', label: 'CFM', type: 'num', rule: 'cfm' };
  assert.equal(fieldError(cfm, '150', {}), null);
  assert.equal(fieldError(cfm, '1,200', {}), null);
  assert.match(fieldError(cfm, '-5', {}), /outside 1-100000/);
  assert.match(fieldError(cfm, '150/200', {}), /not a whole number/);
  assert.match(fieldError(cfm, 'about 250', {}), /not a number/);
  const inlet = { key: 'inlet', label: 'Inlet', type: 'num', rule: 'inlet_dia_in' };
  assert.equal(fieldError(inlet, '7.5', {}), null);
  assert.match(fieldError(inlet, '40', {}), /outside 4-24/);
  const type = { key: 'type', label: 'Type', type: 'letter' };
  assert.match(fieldError(type, 'Z', {}, { airTypes: { A: {}, B: {} } }), /"Z" is on no air device schedule of the set \(A, B\)/);
  assert.equal(fieldError(type, 'b', {}, { airTypes: { A: {}, B: {} } }), null);
  assert.equal(fieldError(type, 'Z', {}, { airTypes: {} }), null, 'no schedule: nothing to check it by');
  const ch = { key: 'char', label: 'Character', type: 'char' };
  assert.equal(fieldError(ch, ' ', {}), 'Type the character it is');
  assert.equal(fieldError(ch, 'Σ', {}), null);
  // a neck written square over round, as a schedule writes it: what the reader takes is what can be typed
  const neck = { key: 'neck_in', label: 'Neck Size', type: 'size', rule: 'neck_in' };
  assert.equal(fieldError(neck, '12x12/10"Ø', {}), null);
  assert.equal(fieldError(neck, '8" DIA', {}), null);
  assert.match(fieldError(neck, 'ten', {}), /"ten" is not a size/);
  assert.match(fieldError({ key: 'x', label: 'Face', type: 'size' }, '12x12/10"Ø', {}), /is not a size/, 'a size field of its own takes one size');
  const sizes = { key: 'size', label: 'Sizes', type: 'sizes' };
  assert.match(fieldError(sizes, '-12x10', { sizes: [[12, 10]] }), /"-12x10" is not a size/);
  assert.match(fieldError(sizes, '12x10x8', { sizes: [[12, 10]] }), /"12x10x8" is not a size/);
  assert.equal(fieldError(sizes, '14x10', { sizes: [[12, 10]] }), null);
  // the list sorts lengths in feet and inches, sizes by their area, numbers as numbers
  const lens = [`14'-5"`, `17'-8"`, `23'-4"`, `9'-11"`, `104'-2"`, `107'-9"`];
  assert.deepEqual(lens.slice().sort((a, b) => sortValue(a) - sortValue(b)), [`9'-11"`, `14'-5"`, `17'-8"`, `23'-4"`, `104'-2"`, `107'-9"`]);
  assert.ok(sortValue('16×12') > sortValue('10Ø') && sortValue('8×8 > 22×18 FO') === 64 && sortValue('1,000') === 1000 && sortValue('Abc') === 'abc');
});

test('cleanup', async () => {
  if (SAMPLE) await SAMPLE.close();
});

test('the model: dampers and access panels marked on the ducts are a list; one left out is not sent', async () => {
  const r0 = await sample();
  const { designTakeoff } = await import('../src/jdtakeoff/engine/exports.js');
  const d0 = designTakeoff(r0, r0.plans[0], { file: 'Sample Set.pdf' });
  const run = d0.runs[0];
  const ppf = d0.sheet.pt_per_ft, [ox, oy] = d0.sheet.origin_pt;
  const at = (k) => { const a = run.pts[0], b = run.pts[1]; return [ox + (a[0] + (b[0] - a[0]) * k) * ppf, oy + (a[1] + (b[1] - a[1]) * k) * ppf]; };
  const r = { ...r0, plans: r0.plans.map((p, i) => (i ? p : { ...p, marks: [
    { kind: 'vd', at: at(0.3), stretch: null, how: 'symbol', conf: 'confirmed', text: '' },
    { kind: 'fd', at: at(0.6), stretch: null, how: 'label', conf: 'review', text: 'FD' },
  ] })) };
  const m = buildModel(r, { file: 'Sample Set.pdf' });
  const marks = listOf(m, 'marks');
  assert.ok(marks, 'a list of its own');
  assert.equal(marks.label, 'Dampers & access');
  assert.deepEqual(marks.rows.map((x) => [x.cells.mark, x.cells.run, x.status0]), [['VD', run.id, 'read'], ['FD', run.id, 'check']]);
  assert.match(marks.rows[0].cells.what, /damper/i);
  // the FD left out, the VD sent
  const rv = setItem(newReview('1.3'), marks.rows[1], { omit: true });
  const { designs } = reviewed(r, rv, { file: 'Sample Set.pdf' });
  const acc = designs[0].runs.find((x) => x.id === run.id).acc;
  assert.equal(acc.length, 1);
  assert.equal(acc[0].mark, 'VD');
});

test('a device the engine left out as existing (round 7, a renovation) is listed left out, saying why; Accept puts it in what is sent', async () => {
  const r = await sample();
  const dv = r.plans[0].devices.find((d) => d.letter === 'B');
  dv.existing = true;
  try {
    const m = buildModel(r, { file: 'Sample Set.pdf' });
    const rows = listOf(m, 'devices').rows;
    const old = rows.find((x) => x.id.includes(':te:'));
    assert.ok(old, 'listed');
    assert.equal(effective(old, newReview('1.0')).status, 'omitted');
    assert.match(old.why.join(' '), /existing: drawn in a lighter pen/);
    assert.equal(countOf(rows, newReview('1.0')).total, rows.length - 1, 'not counted while left out');
    const before = reviewed(r, newReview('1.0'), { file: 'Sample Set.pdf' }).designs[0];
    assert.ok(!before.terminals.some((t) => t.tag === old.label), 'not sent');
    assert.ok(!('existing_terminals' in before), 'the reviewed design sends no list of them');
    const rv = setItem(newReview('1.0'), old, { s: 'accepted', omit: false });
    assert.equal(effective(old, rv).status, 'accepted');
    const after = reviewed(r, rv, { file: 'Sample Set.pdf' }).designs[0];
    const back = after.terminals.find((t) => t.tag === old.label);
    assert.ok(back, 'Accept put it in');
    assert.ok(!back.existing && !back.flags.some((f) => /existing/.test(f)) && back.confidence === 'confirmed');
  } finally {
    delete dv.existing;
  }
});

test('a schedule row the engine named from its numbered tag (No. HC-X: 2 is HC-2) shows that name, kept when another cell is edited (round 7)', async () => {
  const r = await sample();
  const si = 0;
  const first = r.schedules[si].columns[0]?.key || 'tag';
  const r2 = { ...r, schedules: r.schedules.map((s, i) => (i === si ? { ...s, rows: s.rows.map((row, j) => (j === 0 ? { ...row, tag: 'HC-2', cells: { ...row.cells, [first]: '2' } } : row)) } : s)) };
  const m = buildModel(r2, { file: 'Sample Set.pdf' });
  const row = listOf(m, 's0').rows[0];
  assert.equal(row.cells[first], 'HC-2', 'the list shows the engine\'s tag, not the bare number of its cell');
  // another cell edited: the tag stays the engine's
  const other = r2.schedules[si].columns.find((c, i) => i > 0 && c.type === 'text')?.key || r2.schedules[si].columns[1].key;
  const review = setItem(newReview('test'), row, { cells: { [other]: 'CHANGED' } });
  const out = reviewed(r2, review).result.schedules[si].rows[0];
  assert.equal(out.tag, 'HC-2');
  assert.equal(out.cells[other], 'CHANGED');
  // the tag typed: that one
  const typed = reviewed(r2, setItem(newReview('test'), row, { cells: { [first]: 'HC-9' } })).result.schedules[si].rows[0];
  assert.equal(typed.tag, 'HC-9');
});

test('a duct run is outlined where it is drawn on a sheet shown turned (round 7: on the title block)', async () => {
  const r0 = await sample();
  const lineOf = (r) => {
    const runs = listOf(buildModel(r, { file: 'Sample Set.pdf' }), 'runs');
    return runs.rows.map((x) => [x.id, x.line, x.box]);
  };
  const plain = lineOf(r0);
  assert.ok(plain.length > 0);
  // the same reading, the page shown a quarter turn (a portrait page drawn landscape): the engine's points are the same
  const turned = { ...r0, plans: r0.plans.map((p) => ({ ...p, frame: { rotate: 90, shown: [0, -1, 1, 0, 0, 2592], userView: [0, 0, 2592, 3456] } })) };
  assert.deepEqual(lineOf(turned), plain);
  // and every outline is inside its view
  for (const [, line] of plain) for (const [x, y] of line) {
    const v = r0.plans.find((p) => x >= p.region[0] - 1 && x <= p.region[2] + 1 && y >= p.region[1] - 1 && y <= p.region[3] + 1);
    assert.ok(v, `${x},${y} inside a view`);
  }
});

test('the plan view a send takes counts what is sent: the runs listed, less those left out (round 7)', async () => {
  const r = await sample();
  const m = buildModel(r, { file: 'Sample Set.pdf' });
  const runs = listOf(m, 'runs').rows;
  const sent0 = reviewed(r, newReview('1.3'), { file: 'Sample Set.pdf' }).designs;
  assert.deepEqual(planChoices(r, sent0).map((p) => [p.devices, p.runs]), [[sent0[0].terminals.length, runs.length]]);
  const rv = setItem(newReview('1.3'), runs[0], { omit: true });
  const sent1 = reviewed(r, rv, { file: 'Sample Set.pdf' }).designs;
  assert.equal(planChoices(r, sent1)[0].runs, runs.length - 1);
});

test('a plan view drawn as a picture says so, with its size tags once each spot (round 7)', async () => {
  const r = await sample();
  const { designTakeoff } = await import('../src/jdtakeoff/engine/exports.js');
  const p0 = r.plans[0], ppf = p0.ptPerFt;
  const at = (x, y) => [p0.region[0] + x * ppf, p0.region[1] + y * ppf];
  const plan = { ...p0, picture: true, freeTags: [
    // one intake's two tags (its size, and its size with its air), their leaders a foot apart
    { text: '16x12 OA', x: at(6, 9)[0], y: at(6, 9)[1], at: at(5, 5) }, { text: '16"x12" OA OED', x: at(4, 9)[0], y: at(4, 9)[1], at: at(5, 6) },
    // another intake of that size 20 ft away, and one of another size
    { text: '16x12 OA', x: at(26, 9)[0], y: at(26, 9)[1], at: at(25, 5) }, { text: '16x18 OA', x: at(41, 9)[0], y: at(41, 9)[1], at: at(40, 5) },
  ] };
  const d = designTakeoff(r, plan, { file: 'Sample Set.pdf' });
  const f = d.flags.find((x) => /drawn as a picture/.test(x));
  assert.ok(f, 'said');
  assert.match(f, /Its size tags: 16"x12" OA OED \(2\), 16x18 OA\./);
  assert.ok(!designTakeoff(r, p0, { file: 'Sample Set.pdf' }).flags.some((x) => /drawn as a picture/.test(x)), 'not on a plan of lines');
});

test('(0.68.0) the plans marked by hand are kept with the review; a bad one is dropped', () => {
  const r = cleanReview({ v: newReview('x').v, engine: 'x', items: {}, sheetPlans: {
    1: [{ box: [1, 2, 300, 400], ptPerFt: 9, scale: '1/8" = 1\'-0"', title: 'Floor plan', t: '2026-11-03' }, { box: [1, 2, 3], ptPerFt: 9 }, { box: [0, 0, 1, 1], ptPerFt: 0 }],
    x: [{ box: [0, 0, 1, 1], ptPerFt: 9 }],
  } }, 'x');
  assert.deepEqual(r.sheetPlans, { 1: [{ box: [1, 2, 300, 400], ptPerFt: 9, scale: '1/8" = 1\'-0"', title: 'Floor plan', t: '2026-11-03' }] });
  assert.equal(cleanSheetPlans({ 2: [] }), null);
  assert.equal(cleanReview({ v: newReview('x').v, engine: 'x', items: {} }, 'x').sheetPlans, undefined);
});

test('(0.68.0) a plan marked or taken away: the checks of the other plan views stay with their views', () => {
  const plan = (page, title, x) => ({ page, view: { title }, region: [x, 100, x + 500, 600] });
  const before = [plan(1, 'FIRST FLOOR PLAN', 0), plan(2, 'SECOND FLOOR PLAN', 0)];
  const after = [plan(1, 'Marked plan', 600), plan(1, 'FIRST FLOOR PLAN', 0), plan(2, 'SECOND FLOOR PLAN', 0)];
  const review = { ...newReview('x'), items: { 'p0:dev:1': { s: 'accepted', t: '' }, 'p1:r:2': { s: 'edited', t: '', cells: { size: '12x8' } }, 's0:A': { s: 'accepted', t: '' } }, threads: { 'p1:dev:0': [] }, sendView: { plan: 1 } };
  const moved = remapPlanItems(review, before, after);
  assert.deepEqual(Object.keys(moved.items).sort(), ['p1:dev:1', 'p2:r:2', 's0:A']);
  assert.deepEqual(Object.keys(moved.threads), ['p2:dev:0']);
  assert.deepEqual(moved.sendView, { plan: 2 });
  assert.equal(remapPlanItems(review, before, before), review, 'nothing moved: the same review');
  // a view no longer read: its checks go
  assert.deepEqual(Object.keys(remapPlanItems(review, before, [before[1]]).items).sort(), ['p0:r:2', 's0:A']);
});

test('0.87.0 AI control: an AI accept counts as checked and is marked AI; values from an AI stay to check; a person\'s own accept takes the mark away', async () => {
  const m = buildModel(await sample(), { file: 'Sample Set.pdf' });
  const row = listOf(m, 'devices').rows[0];
  let rev = newReview(1);
  rev = setItem(rev, row, { s: 'accepted', omit: false, by: 'ai' });
  assert.equal(effective(row, rev).status, 'accepted');
  assert.equal(trusted(rev.items[row.id]), true, 'counts as checked');
  assert.equal(doneByAi(rev, row), true);
  assert.equal(aiCount(listOf(m, 'devices').rows, rev), 1);
  // kept on disk and read back
  const back = cleanReview(JSON.parse(JSON.stringify(rev)), 1);
  assert.equal(back.items[row.id].by, 'ai');
  assert.equal(cleanReview({ v: 1, items: { [row.id]: { s: 'accepted', by: 'someone' } } }, 1).items[row.id].by, undefined, 'only "ai" is a mark');
  // values from an AI (ai set): to check until the person accepts; exports send them as not yet checked
  let fixed = setItem(newReview(1), row, { s: 'edited', cells: { cfm: '999' }, omit: false, ai: { model: 'AI control', at: 'now' }, by: 'ai' });
  assert.equal(effective(row, fixed).status, 'check');
  assert.equal(trusted(fixed.items[row.id]), false);
  assert.equal(doneByAi(fixed, row), true);
  // the person accepts it himself: checked, and the AI mark is gone
  fixed = setItem(fixed, row, { s: 'accepted', omit: false, by: null });
  assert.equal(effective(row, fixed).status, 'accepted');
  assert.equal(doneByAi(fixed, row), false);
  assert.equal('by' in fixed.items[row.id], false);
  // left out by AI
  assert.equal(effective(row, setItem(newReview(1), row, { s: 'edited', omit: true, by: 'ai' })).status, 'omitted');
  assert.equal(systemOf('Supply air'), 'SA');
  assert.equal(systemOf('xx'), null);
});
