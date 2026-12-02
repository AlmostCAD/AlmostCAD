// Tests for AlmostTakeoff's duct runs, round 3 (0.22.0, engine 1.2): lines across a duct (rungs) tell a duct from the gap
// between two, a duct's own cross lines are not a duct, two sizes on one line are two stretches, VAV boxes found by
// their controls box (and cut out of the duct they are drawn on), a box's outlet past a flare, labelled systems that do
// not join, rectangular necks, a 45-degree boot, unlabelled pieces named in the note, and the air devices joined to
// their ducts the way AlmostCAD's TAKEOFF builds them. Made-up geometry only, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches, chainRuns } from '../src/jdtakeoff/engine/ductgraph.js';
import { controlsBoxesNear, placeVavBoxes, cutCasings } from '../src/jdtakeoff/engine/vavbox.js';
import { designTakeoff, neckSize, connectTerminals, forJdcad } from '../src/jdtakeoff/engine/exports.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';

const ppf = 9;
const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
const bandsOf = (segs) => pairWalls(wallsOf(segs), { minPt: 2.6, maxPt: 48 });
const across = (b) => Math.round(Math.abs(b.rho) * 10) / 10;

test('wall pairs: a casing between two wide gaps to the next ducts stays; a duct\'s own cross lines are no duct', () => {
  // a 16" casing (walls 12 points apart) with lines across it at its ends and two seams; an 8" duct either side,
  // 45 points off, running the same length (so the wide pairs across to them start and end together too)
  const duct = (x0, w, y0, y1, seams = []) => [seg(x0, y0, x0, y1), seg(x0 + w, y0, x0 + w, y1), seg(x0, y0, x0 + w, y0), seg(x0, y1, x0 + w, y1), ...seams.map((y) => seg(x0, y, x0 + w, y))];
  const segs = [...duct(100, 12, 0, 54, [20, 24]), ...duct(49, 6, 0, 54), ...duct(157, 6, 0, 54)];
  const bands = bandsOf(segs);
  const vertical = bands.filter((b) => Math.abs(b.theta - Math.PI / 2) < 0.01).map(across).sort((a, b) => a - b);
  assert.deepEqual(vertical, [52, 106, 160], `the casing and both ducts; not the 45-point gaps (${vertical})`);
  assert.ok(bands.every((b) => Math.abs(b.theta - Math.PI / 2) < 0.01), 'the lines across the casing (its seams 4 points apart, its ends) pair as nothing');
  assert.ok(bands.find((b) => across(b) === 106).rungs >= 2, 'the casing has lines across it');
});

test('two sizes on one line: a 26" duct running on into a 28" one are two stretches, not one of 27"', () => {
  // centred on one line: the transition between them too short to pair
  const segs = [seg(-9.75, 0, -9.75, 100), seg(9.75, 0, 9.75, 100), seg(-10.5, 101, -10.5, 200), seg(10.5, 101, 10.5, 200)];
  const st = stretchesOf(bandsOf(segs), { ptPerFt: ppf }).map((s) => Math.round(s.wIn)).sort((a, b) => a - b);
  assert.deepEqual(st, [26, 28]);
});

// a VAV box drawn like the real QA set's: its casing one double line with the outlet below, a narrower inlet above,
// a controls box of fine lines beside the casing's top with a heavy bar between, lines across the casing where it ends
function boxDrawing({ withBar = true } = {}) {
  const heavy = [
    seg(100, -60, 100, 60), seg(112, -60, 112, 60), // casing + outlet (16")
    seg(103, 60, 103, 120), seg(109, 60, 109, 120), // the inlet (8")
    seg(100, 26, 112, 26), seg(100, 30, 112, 30), // lines across where the casing ends
    seg(100, 60, 112, 60), // its top
  ];
  if (withBar) heavy.push(seg(94, 40, 94, 53.5), seg(98.5, 40, 98.5, 53.5), seg(94, 40, 98.5, 40), seg(94, 53.5, 98.5, 53.5));
  const fine = [seg(80, 40, 80, 53.5), seg(80, 40, 98, 40), seg(80, 53.5, 98, 53.5)];
  return { heavy, fine };
}

test('a VAV box is where its controls box sits: on the duct beyond the heavy bar, the casing cut out of its outlet', () => {
  const { heavy, fine } = boxDrawing();
  const all = [...heavy, ...fine.map((g) => ({ ...g, fine: true }))];
  const index = new SegIndex(all);
  const thin = (g) => !!g.fine;
  const cb = controlsBoxesNear(70, 60, all, index, thin, { ptPerFt: ppf });
  assert.ok(cb.some((c) => Math.abs(c.cx - 89) < 1 && Math.abs(c.cy - 46.75) < 1 && c.out[0] > 0.99), 'the controls box opens towards the duct');
  let stretches = stretchesOf(bandsOf(heavy), { ptPerFt: ppf }).filter((s) => s.u1 - s.u0 >= 5);
  const vavs = [{ tag: 'VAV-1', x: 60, y: 70 }];
  const ductIndex = new SegIndex(heavy);
  const places = placeVavBoxes(stretches, vavs, { segs: all, index, thin, ductSegs: heavy, ductIndex, ptPerFt: ppf });
  assert.equal(places.length, 1);
  const q = places[0];
  assert.equal(Math.round(stretches[q.si].wIn), 16, 'the casing, not the bar nor the inlet');
  const ys = q.ends.map((p) => Math.round(p[1])).sort((a, b) => a - b);
  assert.deepEqual(ys, [26, 60], 'from the box\'s top to the last of the lines across it coming close together');
  stretches = cutCasings(stretches, vavs, places);
  const casing = stretches.find((s) => s.vav === 'VAV-1');
  assert.ok(casing && vavs[0].box?.at === 'controls');
  assert.ok(stretches.some((s) => !s.vav && Math.round(s.wIn) === 16 && Math.round(Math.max(s.a[1], s.b[1])) === 26), 'the outlet stays a duct below the casing');
  const { links, endLink } = linkStretches(stretches, { ptPerFt: ppf });
  const runs = chainRuns(stretches, links, endLink);
  const atBox = runs.filter((r) => r.start?.kind === 'vav' || r.end?.kind === 'vav');
  assert.equal(atBox.length, 2, 'the inlet ends at the box and the outlet leaves it');
  // with no heavy bar, a rectangle of fine lines beside a duct is no VAV box (another tag's, a note's)
  const b2 = boxDrawing({ withBar: false });
  const all2 = [...b2.heavy, ...b2.fine.map((g) => ({ ...g, fine: true }))];
  const st2 = stretchesOf(bandsOf(b2.heavy), { ptPerFt: ppf }).filter((s) => s.u1 - s.u0 >= 5);
  assert.equal(placeVavBoxes(st2, [{ tag: 'VAV-1', x: 60, y: 70 }], { segs: all2, index: new SegIndex(all2), thin, ductSegs: b2.heavy, ductIndex: new SegIndex(b2.heavy), ptPerFt: ppf }).length, 0);
});

// a stretch by its ends (the shape ducts.js gives)
function S(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}

test('a box\'s outlet past a flare: every duct facing its free end within 2 1/2 feet joins it; a duct turning beside it does not', () => {
  const stretches = [
    S([100, 200], [100, 160], 14, { vav: 'VAV-3' }), // the casing, its outlet end at y 160
    S([94, 145], [94, 60], 6), // two outlets past a plenum, offset either side
    S([107, 148], [107, 60], 8),
    S([60, 140], [92, 140], 6), // a duct ending beside the box, turning: no elbow onto the casing
  ];
  const { links } = linkStretches(stretches, { ptPerFt: ppf });
  const toBox = links.filter((l) => l.kind === 'vav').map((l) => l.from.s).sort();
  assert.deepEqual(toBox, [1, 2]);
});

test('ducts labelled for two systems do not join end to end', () => {
  const R = (w, d) => ({ shape: 'rect', w, d });
  const stretches = [S([0, 0], [100, 0], 28, { size: R(28, 28), sys: 'RA', sysFrom: 'label' }), S([104, 2], [300, 2], 36, { size: R(36, 28), sys: 'SA', sysFrom: 'label' })];
  const { links } = linkStretches(stretches, { ptPerFt: ppf });
  assert.ok(!links.some((l) => l.to && ((l.from.s === 0 && l.to.s === 1) || (l.from.s === 1 && l.to.s === 0))));
});

test('necks: a rectangular one met by a runout drawn as either side; a round one by its diameter', () => {
  const E = { neck: { shape: 'rect', w: 12, d: 8 } };
  assert.deepEqual(neckSize(E, 12.2), { shape: 'rect', w: 12, d: 8 });
  assert.deepEqual(neckSize(E, 8.4), { shape: 'rect', w: 8, d: 12 });
  assert.equal(neckSize(E, 10), null);
  assert.deepEqual(neckSize({ neckIn: 8 }, 7.4), { shape: 'round', w: 8, d: 8 });
});

const dev = (letter, cx, cy) => ({ letter, cx, cy, x0: cx - 9, y0: cy - 9, x1: cx + 9, y1: cy + 9, cfm: 250, how: 'leader', flags: [], diag: 'x' });
const AIR = {
  B: { service: 'SA', type: 'DIFFUSER', neckIn: 8, neck: { shape: 'round', w: 8, d: 8 }, faceIn: { w: 24, d: 24 } },
  D: { service: 'RA', type: 'GRILLE', neckIn: null, neck: { shape: 'rect', w: 22, d: 22 }, faceIn: { w: 24, d: 24 } },
};
const planOf = (stretches, runs, devices = []) => ({
  page: 2, sheet: 'M-101', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000],
  flags: [], rooms: [], tags: [], vavs: [], devices, stretches, runs,
});

test('a 45-degree boot onto a diffuser: the runout stopping short of it is bound to it; the note names pieces to check', () => {
  const R12 = { shape: 'rect', w: 12, d: 10 };
  const plan = planOf(
    [S([0, 300], [300, 300], 12, { size: R12, sizeFrom: 'label' }), S([100, 300], [100, 240], 8), S([200, 300], [200, 250], 10), S([200, 250], [200, 200], 12)],
    [
      { stretches: [0], parts: [[0]], pts: [[0, 300], [300, 300]], sizes: [R12], start: { kind: 'cap' }, end: { kind: 'cap' } },
      { stretches: [1], parts: [[1]], pts: [[100, 300], [100, 240]], sizes: [null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'cap' } },
      { stretches: [2, 3], parts: [[2], [3]], pts: [[200, 300], [200, 250], [200, 200]], sizes: [null, null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'open' } },
    ],
    [dev('B', 118, 222)], // ahead and 45 degrees to one side, 2 feet off
  );
  const d = designTakeoff({ airTypes: AIR, takeoffSchedules: {} }, plan, { file: 'x.pdf' });
  const ro = d.runs.find((r) => r.src === 1);
  assert.deepEqual(ro.sizes, [[8]]);
  assert.equal(ro.end.k, 'drop');
  const two = d.runs.find((r) => r.src === 2);
  assert.equal(two.confidence, 'review');
  // (each piece: how wide it is drawn and how long - round 7, the note's one number read as the duct's width)
  assert.match(two.note, /size not labeled: taken as drawn \(piece 1 of 2, 10" wide, 5'-7" long; piece 2 of 2, 12" wide, 5'-7" long\)/);
});

test('the air devices joined to their ducts the way AlmostCAD builds them: runouts are feeds, grilles drops or collars', () => {
  const R12 = [12, 10];
  const runs = [
    { id: 'SA-1', src: 0, sys: 'SA', pts: [[0, 30], [40, 30]], sizes: [R12], start: { k: 'cap' }, end: { k: 'cap' }, confidence: 'confirmed', note: '' },
    { id: 'SA-2', src: 1, sys: 'SA', pts: [[10, 30], [10, 24]], sizes: [[8]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-1' }, confidence: 'confirmed', note: '' },
    { id: 'SA-3', src: 2, sys: 'SA', pts: [[20, 30], [20, 22], [24, 22]], sizes: [[10, 10], [8, 8]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-2' }, confidence: 'review', note: '' },
    { id: 'RA-1', src: 3, sys: 'RA', pts: [[0, 50], [40, 50]], sizes: [[18, 12]], start: { k: 'cap' }, end: { k: 'cap' }, confidence: 'confirmed', note: '' },
    { id: 'RA-2', src: 4, sys: 'RA', pts: [[30, 50], [30, 44]], sizes: [[10, 10]], start: { k: 'tap', on: 'RA-1' }, end: { k: 'drop', grille: 'D-1' }, confidence: 'confirmed', note: '' },
  ];
  const t = (tag, type, sys, xy) => ({ tag, src: tag, type, sys, cfm: 200, xy, flags: [], confidence: 'confirmed', bbox: [0, 0, 1, 1] });
  const terminals = [t('B-1', 'B', 'SA', [10, 24]), t('B-2', 'B', 'SA', [24, 22]), t('B-3', 'B', 'SA', [36, 27]), t('D-1', 'D', 'RA', [30, 44]), t('D-2', 'D', 'RA', [12, 49])];
  const design = { job: 'x', sheet: { name: 'M-101' }, air_types: {}, runs, vavs: [], terminals, collars: [], rooms: [], schedules: {}, flags: [] };
  const j = forJdcad(design, AIR);
  assert.deepEqual(j.terminals.find((x) => x.tag === 'B-1').feed, { run: 'SA-1', tap: [10, 30], path: [[10, 26]] }, 'the runout is B-1\'s feed off SA-1 (round 11: its pipe stops 2 ft short, the flex the rest)');
  assert.ok(!j.runs.some((r) => r.id === 'SA-2') && j.runouts.some((r) => r.id === 'SA-2'));
  assert.deepEqual(j.terminals.find((x) => x.tag === 'B-2').feed, { run: 'SA-3', tap: [24, 22], path: [] }, 'a run of two sizes to check feeds it from its end');
  assert.equal(j.runs.find((r) => r.id === 'SA-3').end.k, 'cap');
  const b3 = j.terminals.find((x) => x.tag === 'B-3');
  assert.equal(b3.feed.run, 'SA-1', 'no runout: fed from the duct 3 feet off, flagged');
  assert.equal(b3.confidence, 'review');
  const ra2 = j.runs.find((r) => r.id === 'RA-2');
  assert.deepEqual([ra2.start, ra2.end], [{ k: 'drop', grille: 'D-1' }, { k: 'tap', on: 'RA-1' }], 'the return drops from its grille');
  assert.deepEqual(j.collars, [{ grille: 'D-2', run: 'RA-1', xy: [12, 50] }], 'a grille under its duct is on a collar');
  assert.equal(design.terminals[0].feed, undefined, 'the review\'s design is left as it was');
  // AlmostCAD's checks find every device fed or connected
  const job = normalizeJob(j);
  const probs = runChecks(job, buildModel(job, {}), {});
  assert.ok(!probs.some((p) => /^(fed|grille):/.test(p.key)), probs.filter((p) => /^(fed|grille):/.test(p.key)).map((p) => p.text).join(' | '));
  // as read, B-1 is on a drop (hard duct down to it - connected since 2026-10-27, a duct's end may drop straight to a
  // diffuser); the join makes it the runout and flex AlmostCAD builds for a runout
  const raw = normalizeJob(design);
  assert.ok(raw.runs.some((r) => ['start', 'end'].some((w) => r[w].k === 'drop' && r[w].grille === 'B-1')), 'B-1 on a drop as read');
  assert.ok(!runChecks(raw, buildModel(raw, {}), {}).some((p) => p.key === 'fed:B-1'), 'a drop feeds it');
  void connectTerminals;
});

test('the joins keep what the takeoff needs: a branch is no runout, a runout with a branch off it stays, a box\'s grille', () => {
  const run = (id, sys, pts, sizes, start, end, confidence = 'confirmed') => ({ id, src: id, sys, pts, sizes, start, end, confidence, note: '' });
  const t = (tag, type, sys, xy) => ({ tag, src: tag, type, sys, cfm: 200, xy, flags: [], confidence: 'confirmed', bbox: [0, 0, 1, 1] });
  const AIR2 = { ...AIR, P: { service: 'RA', type: 'PERFORATED PANEL', neck: null }, G: { service: 'SA', type: 'GRILLE', neck: { shape: 'rect', w: 12, d: 8 } } };
  const runs = [
    run('SA-1', 'SA', [[0, 30], [60, 30]], [[16, 12]], { k: 'cap' }, { k: 'cap' }),
    run('SA-2', 'SA', [[10, 30], [10, 10]], [[14]], { k: 'tap', on: 'SA-1' }, { k: 'drop', grille: 'B-1' }), // 14" to an 8" neck
    run('SA-3', 'SA', [[30, 30], [30, 20]], [[8]], { k: 'tap', on: 'SA-1' }, { k: 'drop', grille: 'B-2' }), // a runout ...
    run('SA-4', 'SA', [[30, 25], [36, 25]], [[8]], { k: 'tap', on: 'SA-3' }, { k: 'drop', grille: 'B-3' }), // ... with one off it
    run('SA-5', 'SA', [[50, 40], [50, 48]], [[12, 8]], { k: 'vav_out', tag: 'VAV-1' }, { k: 'drop', grille: 'G-1' }), // a box to a grille
    run('RA-1', 'RA', [[0, 60], [60, 60]], [[18, 12]], { k: 'cap' }, { k: 'cap' }),
  ];
  const terminals = [t('B-1', 'B', 'SA', [10, 10]), t('B-2', 'B', 'SA', [30, 20]), t('B-3', 'B', 'SA', [36, 25]), t('G-1', 'G', 'SA', [50, 48]), t('P-1', 'P', 'RA', [20, 60.5])];
  const j = forJdcad({ job: 'x', sheet: { name: 'M-101' }, air_types: {}, runs, vavs: [{ tag: 'VAV-1', xy: [50, 39], dir: [0, 1], cfm: 400, inlet: 8 }], terminals, collars: [], rooms: [], schedules: {}, flags: [] }, AIR2);
  const T = (tag) => j.terminals.find((x) => x.tag === tag);
  assert.ok(j.runs.some((r) => r.id === 'SA-2'), 'a 14" duct to an 8" neck stays a run of its own');
  assert.equal(T('B-1').feed.run, 'SA-2');
  assert.ok(j.runs.some((r) => r.id === 'SA-3'), 'a runout another taps into stays a run');
  assert.equal(T('B-3').feed.run, 'SA-3', 'and the one off it is fed from it');
  const s5 = j.runs.find((r) => r.id === 'SA-5');
  assert.deepEqual(s5.start, { k: 'vav_out', tag: 'VAV-1' }, 'a box\'s outlet keeps the box at its start');
  assert.ok(j.collars.some((c) => c.grille === 'G-1' && c.run === 'SA-5'), 'its grille is on a collar at its end');
  assert.ok(j.collars.some((c) => c.grille === 'P-1' && c.run === 'RA-1'), 'a return device of any type name is a grille, on a collar');
});

test('wall pairs: a short closed piece of duct stays (its ends pair across it too, but it is the longer for its width)', () => {
  const box = (x0, w, y0, len) => [seg(x0, y0, x0, y0 + len), seg(x0 + w, y0, x0 + w, y0 + len), seg(x0, y0, x0 + w, y0), seg(x0, y0 + len, x0 + w, y0 + len)];
  const b = bandsOf(box(0, 9, 0, 18)); // 12" x 2'-0"
  assert.ok(b.some((x) => Math.abs(x.d - 9) < 0.1 && Math.abs(x.theta - Math.PI / 2) < 0.01), `the 12" duct (${b.map((x) => x.d)})`);
});

test('one controls box is one VAV box: two tags near it place one; a casing already a box is no other tag\'s', () => {
  const { heavy, fine } = boxDrawing();
  const all = [...heavy, ...fine.map((g) => ({ ...g, fine: true }))];
  const stretches = stretchesOf(bandsOf(heavy), { ptPerFt: ppf }).filter((s) => s.u1 - s.u0 >= 5);
  const places = placeVavBoxes(stretches, [{ tag: 'VAV-1', x: 60, y: 70 }, { tag: 'VAV-2', x: 60, y: 20 }], { segs: all, index: new SegIndex(all), thin: (g) => !!g.fine, ductSegs: heavy, ductIndex: new SegIndex(heavy), ptPerFt: ppf });
  assert.deepEqual(places.map((q) => q.tag), ['VAV-1'], 'the nearer tag');
});

test('dampers and access panels read on the plan go on their runs; a runout\'s volume damper is its diffuser\'s; the notes give every runout one', () => {
  const R12 = { shape: 'rect', w: 12, d: 10 };
  const plan = planOf(
    [S([0, 300], [300, 300], 12, { size: R12, sizeFrom: 'label' })],
    [{ stretches: [0], parts: [[0]], pts: [[0, 300], [300, 300]], sizes: [R12], start: { kind: 'cap' }, end: { kind: 'cap' } }],
  );
  plan.marks = [
    { kind: 'vd', at: [90, 300.5], stretch: 's1', how: 'symbol', conf: 'confirmed', text: '' },
    { kind: 'fd', at: [200, 300], stretch: 's1', how: 'label', conf: 'confirmed', text: 'FD' },
    { kind: 'ap', at: [250, 301], stretch: 's1', how: 'label', conf: 'review', text: 'AP' },
    { kind: 'vd', at: [150, 600], stretch: null, how: 'symbol', conf: 'confirmed', text: '' },
  ];
  const d = designTakeoff({ airTypes: AIR, takeoffSchedules: {}, vdRunouts: true }, plan, { file: 'x.pdf' });
  const acc = d.runs[0].acc;
  assert.deepEqual(acc.map((a) => [a.type, a.mark]), [['damper_sleeve_rect', 'VD'], ['fire_damper', 'FD'], ['straight_access_door', 'AP']]);
  assert.deepEqual(acc[0].xy, [10, 33.33], 'on the duct\'s centreline, in feet');
  assert.match(acc[2].flag, /check/);
  assert.ok(d.flags.some((f) => /1 damper \/ access panel mark on no duct/.test(f)));
  assert.equal(d.vd_runouts, true);
  // a runout with a volume damper marked: its diffuser's damper; the notes: every diffuser fed has one
  const runs = [
    { id: 'SA-1', src: 0, sys: 'SA', pts: [[0, 30], [40, 30]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'cap' }, confidence: 'confirmed', note: '' },
    { id: 'SA-2', src: 1, sys: 'SA', pts: [[10, 30], [10, 24]], sizes: [[8]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-1' }, confidence: 'confirmed', note: '', acc: [{ xy: [10, 28], type: 'round_damper', mark: 'VD', kind: 'vd' }] },
  ];
  const t = (tag, type, sys, xy) => ({ tag, src: tag, type, sys, cfm: 200, xy, flags: [], confidence: 'confirmed', bbox: [0, 0, 1, 1] });
  const design = { job: 'x', sheet: { name: 'M-101' }, air_types: {}, runs, vavs: [], terminals: [t('B-1', 'B', 'SA', [10, 24]), t('B-2', 'B', 'SA', [30, 27])], collars: [], rooms: [], schedules: {}, flags: [] };
  const j = forJdcad(design, AIR);
  assert.equal(j.terminals.find((x) => x.tag === 'B-1').vd, true, 'the damper on its runout');
  assert.ok(!j.terminals.find((x) => x.tag === 'B-2').vd, 'no note: no damper');
  // anything else marked on a runout that becomes a feed is said on its diffuser (never dropped quietly)
  const withFd = { ...design, runs: design.runs.map((r) => (r.id === 'SA-2' ? { ...r, acc: [...r.acc, { xy: [10, 26], type: 'fire_damper', mark: 'FD', kind: 'fd' }] } : r)) };
  const b1 = forJdcad(withFd, AIR).terminals.find((x) => x.tag === 'B-1');
  assert.ok(b1.flags.some((f) => /FD marked on its runout SA-2/.test(f)) && b1.confidence === 'review');
  const k = forJdcad({ ...design, vd_runouts: true }, AIR);
  const b2 = k.terminals.find((x) => x.tag === 'B-2');
  assert.equal(b2.vd, true);
  assert.ok(b2.flags.some((f) => /notes ask for one in every runout/.test(f)));
});
