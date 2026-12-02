// Tests for src/takeoff (the TAKEOFF workspace's parts that are numbers): reading a takeoff in both shapes (job.js),
// the shop-real model built from it (geometry.js), the checks AlmostCAD runs while it builds (checks.js) and the build /
// list / CSV (engine.js). The made-up jobs in test/fixtures have every problem the checks look for in them on purpose.
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseSize, sizeText, sizeArea, ptPerFtOf, parseAirType, jobFormat, normalizeJob, normalizePart, mergeJob, readingOrder,
  allItems, itemKey, findItem, runLength, roomOf,
} from '../src/takeoff/job.js';
import { buildModel, transitionLength, obb, arcPoints, closestOnRun, modelExtent, v3 } from '../src/takeoff/geometry.js';
import { calOf, toPt, toPlan, lineUp, scaleWords, swapPage, sheetFileNames, takeoffPage } from '../src/sheet/calib.js';
import { runChecks, flows, obbOverlap, tally, ftIn, inText, pieceName, kindsRun, passedText, checkList, CHECK_WORDS, nothingFound } from '../src/takeoff/checks.js';
import {
  TakeoffModel, joinModels, orderKeys, replayTimes, countAt, itemInfo, itemStatus, materialList, takeoffCsv, runSizes,
  SPEEDS, SEC_PER_ITEM,
} from '../src/takeoff/engine.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const STD = read('../src/takeoff/standards.json');
const SAMPLE = read('./fixtures/takeoff-sample.json');
const ENGINE = read('./fixtures/takeoff-engine-sample.json');
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearPt = (p, q, tol, what = '') => p.forEach((v, i) => near(v, q[i], tol, `${what}[${i}]`));
const sample = () => normalizeJob(SAMPLE, { standards: STD });
const finite = (o) => JSON.stringify(o, (k, v) => { if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${k} is ${v}`); return v; });

// ───────────────────────────── job.js ─────────────────────────────

test('sizes: every way a plan or a takeoff writes one', () => {
  assert.deepEqual(parseSize('12x10'), { shape: 'rect', w: 12, d: 10 });
  assert.deepEqual(parseSize('12"x10"'), { shape: 'rect', w: 12, d: 10 });
  assert.deepEqual(parseSize('6"Ø'), { shape: 'round', w: 6, d: 6 });
  assert.deepEqual(parseSize('20Ø'), { shape: 'round', w: 20, d: 20 });
  assert.deepEqual(parseSize('14 dia'), { shape: 'round', w: 14, d: 14 });
  assert.deepEqual(parseSize('36"/28"'), { shape: 'oval', w: 36, d: 28 });
  assert.deepEqual(parseSize('28x36 FO'), { shape: 'oval', w: 36, d: 28 });
  assert.deepEqual(parseSize([37, 28, 'o']), { shape: 'oval', w: 37, d: 28 });
  assert.deepEqual(parseSize([10]), { shape: 'round', w: 10, d: 10 });
  assert.deepEqual(parseSize(8), { shape: 'round', w: 8, d: 8 });
  assert.deepEqual(parseSize({ shape: 'round', w: 9 }), { shape: 'round', w: 9, d: 9 });
  assert.equal(parseSize('abc'), null);
  assert.equal(parseSize(0), null);
  assert.equal(parseSize(null), null);
  assert.equal(sizeText({ shape: 'rect', w: 12, d: 10 }), '12×10');
  assert.equal(sizeText({ shape: 'round', w: 8, d: 8 }), '8Ø');
  assert.equal(sizeText({ shape: 'oval', w: 37, d: 28 }), '37×28 FO');
  assert.equal(sizeText({ shape: 'rect', w: 12.5, d: 10 }), '12.5×10');
  assert.equal(sizeArea({ shape: 'rect', w: 12, d: 10 }), 120);
  near(sizeArea({ shape: 'round', w: 10, d: 10 }), Math.PI * 25, 1e-9);
  near(sizeArea({ shape: 'oval', w: 37, d: 28 }), 9 * 28 + Math.PI * 196, 1e-9, 'flat oval = the flat middle + a round of the short side');
});

test('scale notes: points of paper per real foot', () => {
  assert.equal(ptPerFtOf('1/8" = 1\'-0"'), 9);
  assert.equal(ptPerFtOf('1/4"=1\'-0"'), 18);
  assert.equal(ptPerFtOf('3/16" = 1\'-0"'), 13.5);
  near(ptPerFtOf('1" = 20\''), 3.6, 1e-9);
  assert.equal(ptPerFtOf('NTS'), null);
});

test('air device types from a plan note and from a schedule row', () => {
  const b = parseAirType('B', 'TITUS TMS-AA 24x24, 8" neck, 290 cfm max');
  assert.deepEqual([b.service, b.kind, b.maker, b.model, b.maxCfm], ['SA', 'diffuser', 'TITUS', 'TMS-AA', 290]);
  assert.deepEqual(b.face, { shape: 'rect', w: 24, d: 24 });
  assert.deepEqual(b.neck, { shape: 'round', w: 8, d: 8 });
  const d = parseAirType('D', 'TITUS PXP-AA 24x24 (22x22 neck) return/transfer, 1300 cfm max');
  assert.deepEqual([d.service, d.kind, d.model], ['RA', 'grille', 'PXP-AA']);
  assert.deepEqual(d.neck, { shape: 'rect', w: 22, d: 22 });
  const row = parseAirType('H', { type: 'GRILLE', service: 'RETURN / EXHAUST / TRANSFER', face_in: '8 x 8', neck_in: '6 x 6', max_cfm: 115 });
  assert.deepEqual([row.service, row.kind, row.maxCfm], ['RA', 'grille', 115]);
  assert.deepEqual(row.neck, { shape: 'rect', w: 6, d: 6 });
});

test('a design takeoff becomes a job in inches with its heights, types, schedules and the unit over its risers', () => {
  assert.equal(jobFormat(SAMPLE), 'design');
  const job = sample();
  assert.equal(job.name, 'Sample Building - 1st Floor');
  assert.equal(job.number, 'S-100');
  assert.deepEqual([job.heights.ceiling, job.heights.structure, job.heights.levelHeight], [108, 150, 168]);
  assert.equal(job.jointIn, 60);
  assert.equal(job.sheet.ptPerFt, 9);
  assert.deepEqual(job.sheet.originPt, [72, 72]);
  const sam = findItem(job, 'run', 'SA-M');
  assert.deepEqual(sam.pts, [[120, 600], [300, 600], [480, 600]]);
  assert.deepEqual(sam.segs.map((s) => [sizeText(s.size), s.z]), [['24×16', 126], ['20×14', 126]]);
  assert.equal(sam.start.k, 'riser');
  assert.equal(sam.start.tag, 'RTU-1', 'the unit is read off the riser note');
  assert.equal(findItem(job, 'run', 'RA-M').style, 'mitered');
  const d1 = findItem(job, 'terminal', 'D1');
  assert.deepEqual([d1.kind, d1.sys, d1.type, d1.cfm, d1.vav], ['diffuser', 'SA', 'B', 250, 'VAV-1']);
  assert.deepEqual(d1.feed, { run: 'V1', tap: [240, 840], path: [[228, 840]] });
  assert.deepEqual(d1.face, { shape: 'rect', w: 24, d: 24 });
  assert.equal(findItem(job, 'terminal', 'G1').kind, 'grille');
  assert.deepEqual(job.collars, [{ grille: 'G1', run: 'RA-M', xy: [300, 672] }]);
  assert.equal(job.rooms.length, 4);
  assert.deepEqual(job.schedules.vav.map((s) => [s.tag, s.cfm, s.inlet, s.rooms.join(',')]), [['VAV-1', 750, 10, '101,103'], ['VAV-2', 850, 8, '102'], ['VAV-9', 300, 6, '105']]);
  // the rooftop unit: from the schedule, between its supply and return risers
  assert.equal(job.equipment.length, 1);
  const rtu = job.equipment[0];
  assert.deepEqual([rtu.tag, rtu.type, rtu.cfm, rtu.oa], ['RTU-1', 'RTU', 2000, 300]);
  assert.deepEqual(rtu.xy, [120, 636]);
  assert.deepEqual(rtu.risers.map((r) => r.run), ['SA-M', 'RA-M']);
  assert.throws(() => normalizeJob({ hello: 1 }), /Not a takeoff file/);
});

test("the engine's job.json v0 becomes a job: duct at the ceiling, boxes from the schedule, rooms tie diffusers to boxes", () => {
  assert.equal(jobFormat(ENGINE), 'engine');
  const job = normalizeJob(ENGINE, { standards: STD });
  assert.equal(job.name, 'Sample Clinic');
  assert.equal(job.source, 'M-101.pdf');
  assert.deepEqual([job.sheet.name, job.sheet.page, job.sheet.ptPerFt], ['M-101', 3, 9]);
  assert.deepEqual([job.heights.ceiling, job.heights.structure], [108, 144]);
  assert.deepEqual(job.equipment.map((e) => [e.tag, e.type, e.cfm, e.oa]), [['RTU-1', 'RTU', 2000, 300]]);
  assert.deepEqual(job.vavs.map((v) => [v.tag, v.cfm, v.min, v.inlet]), [['VAV-1', 600, 200, 10]]);
  const r1 = findItem(job, 'run', 'r1');
  assert.deepEqual(r1.segs.map((s) => [sizeText(s.size), s.z]), [['14Ø', 121], ['14Ø', 121]], 'one size; 6" over the ceiling to its bottom');
  assert.deepEqual([r1.start, r1.end], [{ k: 'unit', tag: 'RTU-1' }, { k: 'vav_in', tag: 'VAV-1' }]);
  const r2 = findItem(job, 'run', 'r2');
  assert.deepEqual([r2.start, r2.end.k], [{ k: 'vav_out', tag: 'VAV-1' }, 'open']);
  assert.deepEqual(job.terminals.map((t) => [t.tag, t.kind, t.sys, t.cfm, t.vav]), [['A-1', 'diffuser', 'SA', 300, 'VAV-1'], ['A-2', 'diffuser', 'SA', 300, 'VAV-1'], ['R', 'grille', 'RA', 600, null]]);
  assert.deepEqual(job.types.A.neck, { shape: 'round', w: 8, d: 8 });
  assert.equal(job.terminals[0].src.confidence, 'review');
  assert.deepEqual(job.flags, ['Ceiling height from the reflected ceiling plan']);
});

test('reading order: the unit, the mains, then box by box from the north with its branch and diffusers, then the return', () => {
  const job = sample();
  const keys = job.order.map((e) => itemKey(e.kind, e.id));
  assert.deepEqual(keys, [
    'equipment:RTU-1', 'run:SA-M',
    'run:IN-1', 'vav:VAV-1', 'run:V1', 'terminal:D1', 'terminal:D2', 'terminal:D3',
    'run:IN-2', 'vav:VAV-2', 'run:V2', 'terminal:D4',
    'terminal:D5',
    'run:RA-M', 'terminal:G1', 'run:X-1', 'terminal:G2', 'run:RB-1', 'terminal:G3',
  ]);
  assert.equal(new Set(keys).size, keys.length, 'every item once');
  assert.equal(allItems(job).length, 19);
  assert.deepEqual(readingOrder(job), job.order);
});

test('the engine adds what it reads: new items go on the end of the order, a re-read item stays where it was', () => {
  const part1 = normalizePart({ runs: SAMPLE.runs.slice(0, 2), levels: SAMPLE.levels, ref: 'L1', z: SAMPLE.z, schedules: SAMPLE.schedules }, { standards: STD });
  let m = mergeJob(normalizePart({}, { standards: STD }), part1);
  assert.deepEqual(m.added, ['equipment:RTU-1', 'run:SA-M', 'run:IN-1']);
  assert.deepEqual([m.job.heights.ceiling, m.job.heights.levelHeight], [108, 168]);
  assert.equal(m.job.equipment[0].cfm, 2000, 'the unit gets its cfm from the schedule');
  const part2 = normalizePart({ vavs: SAMPLE.vavs.slice(0, 1), terminals: SAMPLE.terminals.slice(0, 2) }, { standards: STD });
  m = mergeJob(m.job, part2);
  assert.deepEqual(m.added, ['vav:VAV-1', 'terminal:D1', 'terminal:D2']);
  assert.deepEqual(m.job.order.map((e) => e.id), ['RTU-1', 'SA-M', 'IN-1', 'VAV-1', 'D1', 'D2']);
  // read again with a new size: replaced where it stands
  const resized = structuredClone(SAMPLE.runs[1]);
  resized.sizes = [[12]];
  const again = mergeJob(m.job, normalizePart({ runs: [resized] }, { standards: STD }));
  assert.deepEqual(again.added, ['run:IN-1']);
  assert.deepEqual(again.job.order.map((e) => e.id), ['RTU-1', 'SA-M', 'IN-1', 'VAV-1', 'D1', 'D2']);
  assert.equal(sizeText(findItem(again.job, 'run', 'IN-1').segs[0].size), '12Ø');
  assert.equal(sizeText(findItem(m.job, 'run', 'IN-1').segs[0].size), '10Ø', 'the job it was given is not changed');
  // the rest of the runs: the return riser lands on the same unit (one unit, two risers)
  const rest = mergeJob(again.job, normalizePart({ runs: SAMPLE.runs.slice(2) }, { standards: STD }));
  assert.equal(rest.job.equipment.length, 1);
  assert.deepEqual(rest.job.equipment[0].risers.map((r) => r.run), ['SA-M', 'RA-M']);
  assert.deepEqual(rest.job.equipment[0].xy, [120, 636]);
});

test('rooms: by outline when the takeoff has one, else the nearest room tag within 25 ft', () => {
  const job = sample();
  assert.equal(roomOf(job, [18 * 12, 70 * 12]), '101');
  assert.equal(roomOf(job, [200 * 12, 200 * 12]), null);
  job.rooms.push({ number: '200', name: 'BOX', xy: null, poly: [[0, 0], [60, 0], [60, 60], [0, 60]] });
  assert.equal(roomOf(job, [30, 30]), '200');
});

// ───────────────────────────── geometry.js ─────────────────────────────

test('transitions: the steepest side at the standard angle, never under 6"', () => {
  const st = { div: (20 * Math.PI) / 180, conv: (30 * Math.PI) / 180 };
  const r = (w, d) => ({ shape: 'rect', w, d });
  near(transitionLength(r(10, 10), r(20, 10), st), 5 / Math.tan(st.div), 1e-9, 'getting bigger: 20 degrees');
  near(transitionLength(r(20, 10), r(10, 10), st), 5 / Math.tan(st.conv), 1e-9, 'getting smaller: 30 degrees');
  assert.equal(transitionLength(r(12, 10), r(12, 12), st), 6);
  near(transitionLength(r(10, 8), r(10, 8), st, 21), 21, 1e-9, 'an offset: at the offset angle (45 degrees: as long as it rises)');
});

test('risers stand on their plan spot: a radius elbow takes its radius off the level duct; a mitered run turns square', () => {
  const job = sample();
  const m = buildModel(job, { standards: STD });
  finite(m);
  const of = (run, pred) => m.pieces.filter((p) => p.run === run && pred(p));
  // SA-M: 24x16, radius = 1.0 x the 16" depth that turns
  const [elbow] = of('SA-M', (p) => p.riserTurn);
  assert.equal(elbow.mitered, undefined);
  assert.equal(elbow.R, 16);
  nearPt(elbow.start, [136, 600, 126], 1e-9, 'the level duct ends 16" short of the riser');
  nearPt(elbow.end, [120, 600, 142], 1e-9, 'the turn ends over the riser spot');
  const pts = arcPoints(elbow, 6);
  nearPt(pts[0], elbow.start, 1e-9, 'arc start');
  nearPt(pts[6], elbow.end, 1e-9, 'arc end');
  const [riser] = of('SA-M', (p) => p.riser);
  nearPt(riser.a, [120, 600, 142], 1e-9);
  nearPt(riser.b, [120, 600, 168], 1e-9, 'up to the roof (the level above)');
  const [first] = of('SA-M', (p) => p.kind === 'straight' && p.seg === 0);
  near(first.a[0], 136, 1e-9, 'first straight starts where the elbow ends');
  // RA-M is drawn mitered: the turn is a corner block, the riser starts half its depth up
  const [corner] = of('RA-M', (p) => p.riserTurn);
  assert.equal(corner.mitered, true);
  nearPt(corner.at, [120, 672, 126], 1e-9);
  const [up] = of('RA-M', (p) => p.riser);
  nearPt(up.a, [120, 672, 132], 1e-9);
  const ends = m.ends.filter((e) => e.kind === 'riser');
  assert.deepEqual(ends.map((e) => [e.run, e.tag]), [['SA-M', 'RTU-1'], ['RA-M', 'RTU-1']]);
});

test('a run: radius elbows, joints every 60", a transition across the vertex, caps', () => {
  const m = buildModel(sample(), { standards: STD });
  const of = (run, kind) => m.pieces.filter((p) => p.run === run && p.kind === kind);
  // V1 turns 90 degrees at (20, 80): a radius elbow, R = 1.0 x 12" wide
  const [el] = of('V1', 'elbow');
  assert.equal(el.R, 12);
  near(el.angle, Math.PI / 2, 1e-9);
  nearPt(el.start, [240, 948, 126], 1e-9);
  nearPt(el.end, [252, 960, 126], 1e-9);
  const [s0, s1] = of('V1', 'straight');
  nearPt(s0.b, [240, 948, 126], 1e-9, 'the straight stops where the elbow starts');
  nearPt(s1.a, [252, 960, 126], 1e-9);
  // SA-M: joints 60" apart from where its straight starts
  assert.deepEqual(of('SA-M', 'joint').filter((j) => j.size.w === 24).map((j) => j.at[0]), [196, 256]);
  // the 24x16 to 20x14 transition: 6" (the shortest a fitting gets), half each side of the vertex
  const [tr] = of('SA-M', 'transition');
  assert.equal(tr.need, 6);
  assert.equal(tr.short, false);
  nearPt(tr.a, [297, 600, 126], 1e-9);
  nearPt(tr.b, [303, 600, 126], 1e-9);
  assert.equal(of('SA-M', 'straight')[0].b[0], 297, 'the straight before it is cut back');
  assert.equal(pieceName(tr), 'SA-M 24×16 → 20×14');
  // caps where the runs end in a cap
  assert.deepEqual(m.ends.filter((e) => e.kind === 'cap').map((e) => e.run).sort(), ['RA-M', 'SA-M', 'V1', 'V2']);
  assert.equal(m.pieces.filter((p) => p.kind === 'cap').length, 4);
});

test('no room for a transition after a turn: it is flagged; a cap at the area line is a run that continues', () => {
  const job = normalizeJob({
    runs: [
      { id: 'T-1', sys: 'SA', pts: [[0, 0], [10, 0], [10, 1]], sizes: [[24, 12], [8, 8]], zs: [10], start: { k: 'cap', note: 'CONT. TO AREA A' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  const m = buildModel(job, { standards: STD });
  const [el] = m.pieces.filter((p) => p.kind === 'elbow');
  assert.equal(el.mitered, true, 'no room for a radius: mitered');
  const [tr] = m.pieces.filter((p) => p.kind === 'transition');
  assert.equal(tr.short, true);
  near(tr.need, 8 / Math.tan(Math.PI / 6), 1e-9);
  assert.deepEqual(m.ends.map((e) => e.kind), ['continues', 'cap']);
  const probs = runChecks(job, m, { standards: STD });
  const t = probs.find((p) => p.key.startsWith('trans:'));
  assert.equal(t.text, 'T-1: 24×12 → 8×8 needs 1\'-2"');
  assert.equal(t.sub, 'Only 1\'-0" of duct there — a steeper transition');
  assert.ok(probs.some((p) => p.key === 'cont:T-1:start' && p.sev === 'info'));
});

test('diffusers: spin-in on the branch, the hard runout, then flex down to the neck; boxes and the unit', () => {
  const job = sample();
  const m = buildModel(job, { standards: STD });
  const flex = (tag) => m.parts.find((p) => p.kind === 'flex' && p.tag === tag);
  near(flex('D3').length / 12, 11.03, 0.01, 'D3 hangs 11 ft from its branch');
  assert.ok(flex('D1').length < 24, `D1's flex ${flex('D1').length}`);
  assert.equal(flex('D1').dia, 8);
  assert.equal(flex('D1').vd, true);
  const spin = m.pieces.find((p) => p.kind === 'collar' && p.spinIn && p.key === 'terminal:D3');
  nearPt(spin.at, [288, 966, 126], 1e-9, 'on the side of the branch toward the diffuser');
  assert.equal(spin.label, 'D3 runout');
  const d3 = m.parts.find((p) => p.kind === 'diffuser' && p.tag === 'D3');
  assert.deepEqual([d3.face.w, d3.neck.w, d3.at[2]], [24, 8, 108]);
  // a grille on a collar: its neck goes up to the duct over it
  const g1 = m.parts.find((p) => p.kind === 'grille' && p.tag === 'G1');
  assert.deepEqual([g1.collar, g1.neckTop], [true, 120]);
  // VAV-1: the casing between its inlet's end and its branch's start (10" inlet collar)
  const vav = m.parts.find((p) => p.kind === 'vav' && p.tag === 'VAV-1');
  nearPt(vav.casingStart, [240, 730, 126], 1e-9);
  nearPt(vav.casingEnd, [240, 768, 126], 1e-9);
  assert.deepEqual(vav.casing, { w: 14, h: 12.5 });
  // the rooftop unit: the typical size for its cfm, on the roof between its risers, long side along them
  const rtu = m.parts.find((p) => p.kind === 'rtu');
  assert.deepEqual([rtu.tag, rtu.at, rtu.size, rtu.curb, rtu.along], ['RTU-1', [120, 636, 168], { l: 74, w: 47, h: 34 }, 14, [0, 1, 0]]);
  const ext = modelExtent(m);
  assert.ok(ext.min[2] <= 108 && ext.max[2] >= 168 + 14 + 34 - 1, JSON.stringify(ext));
});

test('clash volumes: boxes that cross overlap by what they share; elbows and transitions are sliced to their shape', () => {
  const A = obb([0, 0, 0], [100, 0, 0], { w: 10, d: 10 }, [0, 1, 0]);
  const B = obb([50, -50, 0], [50, 50, 0], { w: 10, d: 10 }, [1, 0, 0]);
  near(obbOverlap(A, B), 10, 1e-9, 'two 10" ducts crossing at one height');
  const C = obb([50, -50, 12], [50, 50, 12], { w: 10, d: 10 }, [1, 0, 0]);
  assert.equal(obbOverlap(A, C), 0, '2" apart');
  const D = obb([50, -50, 9.2], [50, 50, 9.2], { w: 10, d: 10 }, [1, 0, 0]);
  near(obbOverlap(A, D), 0.8, 1e-9);
  assert.equal(obbOverlap(A, D, 1), 0, 'under the tolerance');
  const m = buildModel(sample(), { standards: STD });
  const v1 = m.boxes.filter((b) => b.key === 'run:V1' && b.kind === 'elbow');
  assert.equal(v1.length, 3, 'a 90 degree elbow: three 30 degree slices');
  const sa = m.boxes.filter((b) => b.key === 'run:SA-M' && b.kind === 'transition');
  assert.equal(sa.length, 3);
});

// ───────────────────────────── checks.js ─────────────────────────────

test('the sample job: every problem it was made with, and nothing else', () => {
  const job = sample();
  const m = buildModel(job, { standards: STD });
  const probs = runChecks(job, m, { standards: STD });
  const got = probs.map((p) => `${p.sev} ${p.key}`);
  // errors, warnings, notes; connections, ceiling, clashes, air flow, counts; each in the order the items were read
  assert.deepEqual(got, [
    'error fed:D5', 'error tapoff:X-1:start', 'error open:X-1:end', 'error grille:G3',
    'error struct:run:X-1', 'error ceil:run:RB-1',
    'error clash:run:IN-1|run:RA-M',
    'warn flex:D3',
    'warn boxcfm:VAV-2', 'warn fpm:V2',
    'warn neck:D2', 'warn schedcfm:VAV-2', 'warn notype:D5', 'warn neck:G1', 'warn sched:VAV-9',
    'info friction:SA-M', 'info room:VAV-1:103',
  ]);
  const text = (k) => probs.find((p) => p.key === k);
  assert.equal(text('tapoff:X-1:start').text, 'X-1 misses RA-M');
  assert.equal(text('open:X-1:end').text, 'X-1 8×8: open end');
  assert.equal(text('ceil:run:RB-1').sub, 'Bottom at 8\'-11 1/2", ceiling 9\'-0" + 2" — 2 1/2" too low');
  assert.equal(text('struct:run:X-1').text, 'X-1 8×8 runs into the structure');
  assert.equal(text('clash:run:IN-1|run:RA-M').text, 'RA-M 20×12 crashes into IN-1 10Ø');
  assert.deepEqual(text('clash:run:IN-1|run:RA-M').items, ['run:RA-M', 'run:IN-1'], 'the one read later crashes into the one already there');
  assert.equal(text('flex:D3').text, 'D3: 11\'-0 1/2" of flex');
  assert.equal(text('boxcfm:VAV-2').text, 'VAV-2: diffusers add up to 400 cfm, the box is 800 cfm');
  assert.equal(text('boxcfm:VAV-2').sub, '400 cfm short — diffusers on another sheet, or missed?');
  assert.equal(text('fpm:V2').text, 'V2 6×6: 1,600 fpm');
  assert.equal(text('schedcfm:VAV-2').text, 'VAV-2: 800 cfm on the plan, 850 cfm on the schedule');
  assert.equal(text('neck:D2').text, 'D2: 10Ø runout, type B has a 8Ø neck');
  assert.equal(text('neck:G1').text, 'G1: 24×12 collar on a 22×22 neck');
  assert.equal(text('room:VAV-1:103').text, '103: no diffuser from VAV-1');
  for (const p of probs) assert.ok(p.at === null || p.at.every(Number.isFinite), `${p.key} at`);
  // (round 9) the supply main is far bigger than its 800 cfm needs: a note, never a problem
  assert.equal(text('friction:SA-M').text, 'SA-M 20×14: oversized for 800 cfm');
  assert.deepEqual(tally(probs), { error: 7, warn: 8, info: 2, byKind: { connection: 5, ceiling: 2, clash: 1, airflow: 2, count: 5 } });
});

test('while the engine is still reading, what is still to come is not a problem', () => {
  const job = sample();
  const keys = orderKeys(job);
  const tm = new TakeoffModel(job, STD);
  for (const n of [1, 2, 3, 5, 8, 12]) {
    const built = keys.slice(0, n);
    const probs = runChecks(job, tm.model(built), { standards: STD, built: new Set(built), complete: false });
    for (const p of probs) {
      assert.ok(!/was not built|has no inlet|has no branch|has no discharge duct|open end|no diffusers/.test(p.text), `${n} items: ${p.text}`);
      assert.ok(p.items.every((k) => built.includes(k)), `${n} items: ${p.key} is about an item not read yet`);
    }
  }
  // the box's diffusers are checked once they are all read
  const upTo = (k) => keys.slice(0, keys.indexOf(k) + 1);
  const before = runChecks(job, tm.model(upTo('run:V2')), { standards: STD, built: new Set(upTo('run:V2')), complete: false });
  assert.ok(!before.some((p) => p.key === 'boxcfm:VAV-2'));
  const after = runChecks(job, tm.model(upTo('terminal:D4')), { standards: STD, built: new Set(upTo('terminal:D4')), complete: false });
  assert.ok(after.some((p) => p.key === 'boxcfm:VAV-2'));
  // finished: missing partners are problems now
  const done = keys.filter((k) => k !== 'run:SA-M');
  const finished = runChecks(job, tm.model(done), { standards: STD, built: new Set(done), complete: true });
  assert.ok(finished.some((p) => p.text === 'IN-1 taps into SA-M, which was not built'));
});

test('only the kinds asked for; the standards move the limits', () => {
  const job = sample();
  const m = buildModel(job, { standards: STD });
  const clashOnly = runChecks(job, m, { standards: STD, kinds: new Set(['clash']) });
  assert.deepEqual(clashOnly.map((p) => p.kind), ['clash']);
  const looser = structuredClone(STD);
  looser.velocityFpm.supplyDownstream = 2000;
  looser.airflowTolerancePct.value = 60;
  looser.flexMaxFt.value = 12;
  const keys = runChecks(job, m, { standards: looser }).map((p) => p.key);
  for (const k of ['fpm:V2', 'boxcfm:VAV-2', 'flex:D3']) assert.ok(!keys.includes(k), k);
  const tighter = structuredClone(STD);
  tighter.clearanceIn.ceiling = 20;
  assert.ok(runChecks(job, m, { standards: tighter, kinds: new Set(['ceiling']) }).length > 2);
});

test('crash or tight: overlaps under 1/2" are the plan\'s own slop, under 2" a nudge, over that a crash', () => {
  const at = (z) => normalizeJob({
    runs: [
      { id: 'A', sys: 'SA', pts: [[0, 10], [20, 10]], sizes: [[10, 10]], zs: [10], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'B', sys: 'RA', pts: [[10, 0], [10, 20]], sizes: [[10, 10]], zs: [z], start: { k: 'cap' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  const run = (z) => { const job = at(z); return runChecks(job, buildModel(job, { standards: STD }), { standards: STD, kinds: new Set(['clash']) }); };
  const [crash] = run(10.25);
  assert.deepEqual([crash.sev, crash.text, crash.sub], ['error', 'B 10×10 crashes into A 10×10', 'They overlap by 7" — one has to go over, under or around']);
  const [tight] = run(10 + 9 / 12);
  assert.deepEqual([tight.sev, tight.text, tight.sub], ['warn', 'B 10×10 is tight against A 10×10', 'They overlap by 1" — nudge one up, down or over']);
  assert.deepEqual(run(10 + 9.7 / 12), []);
  assert.deepEqual(run(11), []);
});

test('air flow along the runs: supply carries what is downstream, return what came in', () => {
  const fl = flows(sample());
  assert.deepEqual([fl.get('SA-M').total, ...fl.get('SA-M').segs], [1550, 1550, 800]);
  assert.deepEqual([fl.get('IN-1').total, fl.get('IN-2').total], [750, 800]);
  assert.deepEqual(fl.get('V1').segs, [750, 500], 'D1 comes off the first leg');
  assert.equal(fl.get('RA-M').total, 900);
  assert.deepEqual(fl.get('RA-M').segs, [900]);
  assert.equal(fl.get('RB-1').total, 300);
});

test('air flow goes the way each line is fed: a supply drawn toward its riser, a return branch drawn out from its tap', () => {
  // S: drawn from its last diffuser (dropped at its start) to its riser down from the roof; B: tapped on S, 250 cfm
  // R: a return main up a riser at its end; Q: a branch tapped on R at its start, dropping to a 300 cfm grille at its end
  const job = normalizeJob({
    job: 'ways', z: { ceil: 9, joist: 12 },
    air_types: { A: { service: 'SUPPLY', type: 'diffuser', neck_in: '8"Ø' }, G: { service: 'RETURN', type: 'grille', neck_in: '10x10' } },
    runs: [
      { id: 'S', sys: 'SA', pts: [[0, 0], [10, 0], [20, 0]], sizes: [[8], [12, 10]], start: { k: 'drop', grille: 'A-1' }, end: { k: 'riser', note: 'up' } },
      { id: 'B', sys: 'SA', pts: [[15, 0], [15, -6]], sizes: [[8]], start: { k: 'tap', on: 'S' }, end: { k: 'drop', grille: 'A-2' } },
      { id: 'R', sys: 'RA', pts: [[0, 20], [20, 20]], sizes: [[14, 10]], start: { k: 'cap' }, end: { k: 'riser', note: 'up' } },
      { id: 'Q', sys: 'RA', pts: [[10, 20], [10, 28]], sizes: [[10, 10]], start: { k: 'tap', on: 'R' }, end: { k: 'drop', grille: 'G-1' } },
    ],
    terminals: [
      { tag: 'A-1', type: 'A', xy: [0, 0], cfm: 200 },
      { tag: 'A-2', type: 'A', xy: [15, -6], cfm: 250 },
      { tag: 'G-1', type: 'G', sys: 'RA', xy: [10, 28], cfm: 300 },
    ],
  }, { standards: {} });
  const fl = flows(job);
  assert.deepEqual(fl.get('S').segs, [200, 450], 'the 8"Ø by A-1 carries its 200 cfm; the 12x10 by the riser all 450');
  assert.equal(fl.get('Q').total, 300, 'the drop at Q\'s end counts');
  assert.deepEqual(fl.get('Q').segs, [300], 'Q carries the grille\'s air to its tap');
  assert.equal(fl.get('R').total, 300);
});

test('lengths and heights the way the list writes them', () => {
  assert.equal(ftIn(126), '10\'-6"');
  assert.equal(ftIn(107.6), '8\'-11 1/2"');
  assert.equal(ftIn(-14), '-1\'-2"');
  assert.equal(inText(2.4), '2 1/2"');
  assert.equal(inText(0.2), '1/2"');
  assert.equal(inText(7), '7"');
  assert.equal(inText(18), '1\'-6"');
});

// ───────────────────────────── engine.js ─────────────────────────────

test('the item-by-item model is the whole model', () => {
  const job = sample();
  const keys = orderKeys(job);
  const tm = new TakeoffModel(job, STD);
  const joined = tm.model(keys);
  const whole = buildModel(job, { standards: STD });
  assert.equal(joined.pieces.length, whole.pieces.length);
  assert.equal(joined.parts.length, whole.parts.length);
  assert.equal(joined.boxes.length, whole.boxes.length);
  for (const b of joined.boxes) if (b.piece >= 0) assert.equal(joined.pieces[b.piece].key, b.key);
  assert.equal(tm.item('run:V1'), tm.item('run:V1'), 'cached');
  tm.forget('run:V1');
  assert.notEqual(tm.cache.has('run:V1'), true);
  assert.deepEqual(joinModels([]), { pieces: [], parts: [], ends: [], boxes: [] });
  assert.deepEqual(runChecks(job, joined, { standards: STD }).map((p) => p.key), runChecks(job, whole, { standards: STD }).map((p) => p.key));
});

test('the replay: an item a beat', () => {
  assert.deepEqual(SPEEDS, [1, 4, 16]);
  assert.equal(SEC_PER_ITEM, 1);
  assert.deepEqual(replayTimes(3), { duration: 3, marks: [{ t: 1, i: 0 }, { t: 2, i: 1 }, { t: 3, i: 2 }] });
  assert.deepEqual([0, 0.99, 1, 2.5, 3, 9, NaN, -1].map((t) => countAt(t, 3)), [0, 0, 1, 2, 3, 3, 0, 0]);
  assert.equal(countAt(1.5, 10, 0.5), 3);
});

test('list rows and their status', () => {
  const job = sample();
  const row = (k) => itemInfo(job, k);
  assert.deepEqual([row('run:SA-M').title, row('run:SA-M').sub, row('run:SA-M').sys], ['SA-M', 'Supply · 24×16 → 20×14 · 30\'-0"', 'SA']);
  assert.equal(row('run:RA-M').sub, 'Return · 20×12 · 20\'-0"');
  assert.equal(row('vav:VAV-1').sub, '750 cfm · 10" inlet');
  assert.equal(row('terminal:D1').sub, 'Type B diffuser · 250 cfm · 8Ø');
  assert.equal(row('terminal:G1').sub, 'Type D return grille · 600 cfm · 24×12');
  assert.equal(row('equipment:RTU-1').sub, '2,000 cfm · rooftop unit');
  assert.equal(row('run:NOPE').sub, '');
  assert.equal(runSizes(findItem(job, 'run', 'V1')), '12×10');
  near(runLength(findItem(job, 'run', 'V1')), 312, 1e-9);
  const st = itemStatus([{ sev: 'warn', items: ['a', 'b'] }, { sev: 'error', items: ['b'] }, { sev: 'info', items: ['c'] }]);
  assert.deepEqual([...st], [['a', 'warn'], ['b', 'error'], ['c', 'info']]);
});

test('the takeoff list: a transition is one row whichever way its line runs (the bigger end first)', () => {
  // (round 7: five fan coils' return transitions came out as 27×6 → 25×10 three times and 25×10 → 27×6 twice)
  const job = normalizeJob({ job: 't', z: { ceil: 9, joist: 12 }, runs: [
    { id: 'RA-1', sys: 'RA', pts: [[0, 0], [5, 0], [10, 0]], sizes: ['27x6', '25x10'], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'RA-2', sys: 'RA', pts: [[0, 10], [5, 10], [10, 10]], sizes: ['25x10', '27x6'], start: { k: 'cap' }, end: { k: 'cap' } },
  ] }, { standards: STD });
  const rows = materialList(job, buildModel(job, { standards: STD })).filter((r) => r.item === 'Transition');
  assert.deepEqual(rows.map((r) => [r.size, r.qty]), [['25×10 → 27×6', 2]]);
});

test('the takeoff list: duct by size, fittings, flex, devices, boxes and units, and the CSV', () => {
  const job = sample();
  const keys = orderKeys(job);
  const m = new TakeoffModel(job, STD).model(keys);
  const list = materialList(job, m);
  const qty = (group, item, size) => list.find((r) => r.group === group && r.item === item && r.size === size)?.qty;
  assert.equal(qty('Duct', 'Straight duct', '24×16'), Math.round(((297 - 136) / 12) * 10) / 10, 'from the riser elbow to the transition');
  assert.equal(qty('Duct', 'Riser', '24×16'), Math.round(((168 - 142) / 12) * 10) / 10);
  assert.equal(qty('Fittings', 'Radius elbow 90°', '12×10'), 1);
  assert.equal(qty('Fittings', 'Radius elbow 90°', '24×16'), 1, 'the turn up into the riser');
  assert.equal(qty('Fittings', 'Mitered elbow 90°', '20×12'), 1);
  assert.equal(qty('Fittings', 'Transition', '24×16 → 20×14'), 1);
  assert.equal(qty('Fittings', 'End cap', '20×14'), 1);
  assert.equal(qty('Fittings', 'Tap collar', '10Ø'), 1);
  assert.equal(qty('Flex and runouts', 'Spin-in', '8Ø'), 2);
  assert.equal(qty('Flex and runouts', 'Volume damper', '10Ø'), 2);
  assert.equal(qty('Air devices', 'Diffuser type B', '24×24 TMS-AA'), 3);
  assert.equal(qty('Air devices', 'Return grille type D', '24×24 PXP-AA'), 3);
  assert.equal(qty('VAV boxes', 'VAV box', '10" inlet'), 1);
  assert.equal(qty('Units', 'Rooftop unit', 'RTU-1'), 1);
  assert.deepEqual([...new Set(list.map((r) => r.group))], ['Duct', 'Fittings', 'Flex and runouts', 'Air devices', 'VAV boxes', 'Units']);
  assert.equal(list.filter((r) => r.group === 'Duct')[0].item, 'Straight duct');
  // within one item, the biggest duct first (by its area: 24×16 before 20×14 before 12×10)
  const straight = list.filter((r) => r.item === 'Straight duct').map((r) => r.size);
  const areaOf = (t) => t.split(/[×Ø]/).filter(Boolean).map(Number).reduce((a, b) => a * b, 1);
  for (let i = 1; i < straight.length; i++) if (!straight[i].includes('Ø') && !straight[i - 1].includes('Ø')) assert.ok(areaOf(straight[i - 1]) >= areaOf(straight[i]), `${straight[i - 1]} before ${straight[i]}`);
  const probs = runChecks(job, m, { standards: STD });
  const csv = takeoffCsv(job, m, keys, probs);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Takeoff: Sample Building - 1st Floor (S-100)');
  assert.equal(lines[1], '"Sheet: M-101, 1/8"" = 1\'-0"""', 'a cell with quotes in it is quoted, its quotes doubled');
  assert.equal(lines[3], 'Item,What,System,Size,Length,CFM,Problems,Drawing,Floor,Change order,User 1,User 2,Material,Wall', 'the scope tags after the item\'s own columns, then a line\'s material and wall');
  assert.equal(lines[4], 'RTU-1,Rooftop unit,Supply,,,2000,,M-101,,,,,,', 'the drawing: the sheet it was read from');
  assert.equal(lines[5], 'SA-M,Duct run,Supply,24×16 → 20×14,"30\'-0""",,,M-101,,,,,,');
  assert.ok(lines.includes('X-1,Duct run,Return,8×8,"5\'-0""",,3 (error),M-101,,,,,,'), 'X-1: misses its main, open end, into the structure');
  assert.ok(lines.includes('D3,Type B diffuser,Supply,8Ø,,250,1 (warning),M-101,,,,,,'));
  assert.ok(lines.includes('Group,Item,Size,Qty,Unit'));
  assert.ok(lines.includes('Units,Rooftop unit,RTU-1,1,ea'));
  assert.ok(csv.endsWith('\r\n'));
});

test('the checks that ran and found nothing: their words for the panel, the ceiling check only with a height', () => {
  const job = sample();
  assert.deepEqual(kindsRun(job), Object.keys(CHECK_WORDS).filter((k) => k !== 'hangers' && k !== 'trades' && k !== 'makeup' && k !== 'rated'), 'the sample gives the ceiling and the structure: all five run (no hangers laid out, no other trade\'s model)');
  assert.deepEqual(kindsRun({ ...job, hangers: { items: [] } }), Object.keys(CHECK_WORDS).filter((k) => k !== 'trades' && k !== 'makeup' && k !== 'rated'), 'hangers laid out: the hanger check runs too');
  assert.ok(kindsRun({ ...job, zones: [{ id: 'K', name: 'K', rooms: ['101'] }] }).includes('makeup'), '(0.104.0) zones made: the make-up air check runs');
  assert.deepEqual(kindsRun(job, null, { trades: true }), Object.keys(CHECK_WORDS).filter((k) => k !== 'hangers' && k !== 'makeup' && k !== 'rated'), '(0.94.0) another trade\'s model shown: Clear of other trades runs');
  assert.equal(CHECK_WORDS.trades, 'Clear of other trades');
  assert.ok(kindsRun({ ...job, ratedWalls: [{ id: 'W1', a: [0, 0], b: [10, 0], rating: '1 HR', kind: 'fire' }] }).includes('rated'), '(0.104.0) a rated wall marked: the rated wall check runs');
  assert.ok(kindsRun(job, null, { rated: true }).includes('rated'), '(0.104.0) a model with walls shown: the rated wall check runs');
  assert.deepEqual(kindsRun(job, new Set(['clash', 'count'])), ['clash', 'count'], 'the kinds turned on, in the panel\'s order');
  const noHeights = { ...job, heights: {} };
  assert.deepEqual(kindsRun(noHeights), ['connection', 'clash', 'airflow', 'count'], 'no heights: no ceiling check');
  assert.equal(passedText('clash', job), 'No duct lines crash into each other');
  assert.equal(passedText('ceiling', job), 'Every duct fits between the ceiling and the structure');
  assert.equal(passedText('ceiling', { heights: { ceiling: 108 } }), 'Every duct clears the ceiling');
  assert.equal(passedText('ceiling', { heights: { structure: 150 } }), 'Every duct clears the structure');
  for (const k of Object.keys(CHECK_WORDS)) assert.ok(passedText(k, job).length > 10, k);
  assert.equal(nothingFound({ complete: true }), 'No problems found — every check passed.');
  assert.match(nothingFound({ complete: false }), /^Nothing found so far — the checks finish when everything is built/);
  assert.match(nothingFound({ complete: true, anyKind: false }), /^Every check is turned off/);
  // the panel's CHECKS list: the checks that passed only once everything is built
  const found = [{ key: 'clash:a|b', kind: 'clash', sev: 'error', text: 'A crashes into B' }, { key: 'room:x', kind: 'count', sev: 'info', text: 'a note' }];
  assert.deepEqual(checkList(found, { job, complete: false }).map((r) => r.key), ['clash:a|b', 'room:x'], 'while it reads: what was found, nothing passed');
  const done = checkList(found, { job, complete: true });
  assert.deepEqual(done.map((r) => r.key), ['clash:a|b', 'room:x', 'ok:connection', 'ok:ceiling', 'ok:airflow'], 'all built: the kinds with nothing found pass (a note counts as found)');
  assert.ok(done.slice(2).every((r) => r.sev === 'ok' && r.text === passedText(r.key.slice(3), job)));
  assert.deepEqual(checkList([], { job, kinds: new Set(['clash']), complete: true }).map((r) => r.key), ['ok:clash'], 'a kind turned off is not listed');
  assert.deepEqual(checkList([], { job, kinds: new Set(['trades']), complete: true, trades: true }).map((r) => r.text), ['The duct is clear of the other trades\' models shown']);
});

test('where the sheet sits: plan inches to page points and back, Line Up from two points', () => {
  const cal = calOf({ originPt: [100, 50], scale: '1/8" = 1\'-0"', rotationDeg: 0 });
  assert.deepEqual(cal, { originPt: [100, 50], ptPerFt: 9, rotationDeg: 0 });
  nearPt(toPt(cal, [120, 240]), [190, 230], 1e-9, 'ten feet over, twenty up');
  nearPt(toPlan(cal, toPt(cal, [37, -12])), [37, -12], 1e-9);
  const turned = { originPt: [10, 20], ptPerFt: 18, rotationDeg: 90 };
  nearPt(toPlan(turned, toPt(turned, [48, 96])), [48, 96], 1e-9, 'turned and back');
  // the sheet drawn 28 pt off: two picks and where they belong put it back
  const off = (28 / 9) * 12;
  const fixed = lineUp(calOf({ originPt: [100, 72], ptPerFt: 9 }), [{ from: [120 - off, 600], to: [120, 600] }, { from: [480 - off, 600], to: [480, 600] }]);
  nearPt(fixed.originPt, [72, 72], 1e-6);
  near(fixed.ptPerFt, 9, 1e-9);
  near(fixed.rotationDeg, 0, 1e-9);
  assert.equal(lineUp(cal, [{ from: [0, 0], to: [5, 5] }, { from: [0, 0], to: [9, 9] }]), null, 'two picks on one spot');
  assert.equal(scaleWords(9), '1/8" = 1\'-0"');
});

test("a takeoff's sheet: the page of its own drawing set, its PDF next to the takeoff file", () => {
  const set = { file: 'Sample Mechanical Set.pdf', srcPage: 1, srcCount: 40 };
  assert.equal(swapPage(set, { file: 'Sample Mechanical Set.pdf', page: 12 }), 12, 'the cover of its set under it: its page instead');
  assert.equal(swapPage(set, { page: 12 }), 12, 'a takeoff that names no file reads the set it is over');
  assert.equal(swapPage({ ...set, srcPage: 12 }, { page: 12 }), null, 'already its page');
  assert.equal(swapPage(set, { file: 'Another Set.pdf', page: 12 }), null, 'another set: the sheet stays');
  assert.equal(swapPage(set, { file: 'sample mechanical set.PDF', page: 12 }), 12, 'the name as Windows reads it');
  assert.equal(swapPage(set, { file: 'C:\\Jobs\\Sample\\Sample Mechanical Set.pdf', page: 12 }), 12, 'its file named with a folder in front');
  assert.equal(swapPage({ file: 'M-101.pdf', srcPage: 1, srcCount: 1 }, { page: 12 }), null, 'a one-page PDF is its own sheet');
  assert.equal(swapPage(set, { page: 50 }), null, 'a page the set does not have');
  assert.equal(swapPage(set, { page: null }), null, 'a takeoff that says no page');
  assert.equal(swapPage(null, { page: 3 }), null);
  // Open Sheet: the page of the PDF picked from the start (a set the takeoff does not name: none)
  assert.equal(takeoffPage({ file: 'Sample Mechanical Set.pdf', page: 12 }, 'Sample Mechanical Set.pdf', 40), 12);
  assert.equal(takeoffPage({ file: 'Drawings/Sample Mechanical Set.pdf', page: 12 }, 'SAMPLE MECHANICAL SET.PDF', 40), 12, 'a folder in front, another case');
  assert.equal(takeoffPage({ page: 12 }, 'Any Set.pdf', 40), 12, 'a takeoff that names no file');
  assert.equal(takeoffPage({ file: 'Another Set.pdf', page: 12 }, 'Sample Mechanical Set.pdf', 40), null, 'another file');
  assert.equal(takeoffPage({ file: 'Sample Mechanical Set.pdf', page: 41 }, 'Sample Mechanical Set.pdf', 40), null, 'a page it does not have');
  assert.equal(takeoffPage({ file: 'Sample Mechanical Set.pdf', page: null }, 'Sample Mechanical Set.pdf', 40), null, 'no page said');
  assert.equal(takeoffPage(null, 'Sample Mechanical Set.pdf', 40), null, 'no takeoff');
  assert.deepEqual(sheetFileNames({ name: 'M-101', file: 'Sample Mechanical Set.pdf', page: 12 }), ['Sample Mechanical Set.pdf', 'M-101.pdf']);
  assert.deepEqual(sheetFileNames({ name: 'M-101', file: 'C:\\jobs\\set.pdf' }), ['set.pdf', 'M-101.pdf'], 'a file named with its folder: its name');
  assert.deepEqual(sheetFileNames({ name: 'A/B?' }), [], 'a name no file can have');
  assert.deepEqual(sheetFileNames({ name: 'M-101', file: 'plan.dwg' }), ['M-101.pdf'], 'only PDFs');
  // the page a takeoff names, or none
  assert.equal(normalizeJob({ ...SAMPLE, sheet: { name: 'M-101', scale: '1/8" = 1\'-0"' } }, { standards: STD }).sheet.page, null, 'no page said: none');
  assert.equal(normalizeJob({ ...SAMPLE, sheet: { name: 'M-101', page: 12 } }, { standards: STD }).sheet.page, 12);
});

test('the standards file: neutral defaults, every group marked to verify', () => {
  for (const [k, v] of Object.entries(STD)) {
    if (k.startsWith('_')) continue;
    assert.equal(v.verify, true, `${k} is not marked verify`);
  }
  assert.equal(STD.clashIn.tight, 0.5);
  assert.equal(STD.clashIn.crash, 2);
});

test('duct sizing by equal friction (round 9): a main far over the design rate is undersized, with the size that carries it', async () => {
  const { sectionLoss, sizeSection } = await import('../src/takeoff/sizing.js');
  // a ductulator's numbers: 1,200 cfm in a 14x10 loses about 0.19" w.g. per 100 ft at 1,234 fpm
  const l = sectionLoss({ q: 1200, shape: 'rect', w: 14, h: 10 });
  near(l.rate, 0.186, 0.005); near(l.V, 1234.3, 0.1);
  const s = sizeSection({ q: 1200, rate: 0.1, shape: 'rect', h: 10 });
  assert.deepEqual([s.w, s.h], [20, 10]);
  // the sample job's supply main squeezed to 8x6: undersized (a warning naming the size that carries its air)
  const job = sample();
  const main = job.runs.find((r) => r.id === 'SA-M');
  const was = main.segs.map((sg) => sg.size);
  main.segs.forEach((sg) => { sg.size = { w: 8, d: 6 }; });
  const probs = runChecks(job, buildModel(job, { standards: STD }), { standards: STD, kinds: new Set(['airflow']) });
  const f = probs.find((p) => p.key === 'friction:SA-M');
  assert.ok(f && f.sev === 'warn' && /undersized for/.test(f.text) && /carries it at/.test(f.sub), JSON.stringify(f));
  // its own sizes: not undersized; a design rate set loose enough lets the squeezed one by
  main.segs.forEach((sg, i) => { sg.size = was[i]; });
  assert.ok(!runChecks(job, buildModel(job, { standards: STD }), { standards: STD, kinds: new Set(['airflow']) }).some((p) => p.key === 'friction:SA-M' && p.sev === 'warn'));
  main.segs.forEach((sg) => { sg.size = { w: 8, d: 6 }; });
  const loose = structuredClone(STD);
  loose.frictionInWg.supplyUpstream = loose.frictionInWg.supplyDownstream = 50;
  assert.ok(!runChecks(job, buildModel(job, { standards: loose }), { standards: loose, kinds: new Set(['airflow']) }).some((p) => p.key === 'friction:SA-M' && p.sev === 'warn'));
});
