// Round 12 (two new jobs taken off by hand first, one exported from a building model): a view title written as big as the
// scale line under it; a section drawn at the plan's own scale is no plan; a view's area not cut by a view in a column
// beside it; a lined duct's liner is its own; a row of condensing units on one pad; a duct's end facing a unit; the
// system across an inline fan; lines side by side that are no duct. Made-up sheets, geometry and tags.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSheet } from '../src/jdtakeoff/engine/sheets.js';
import { buildWords } from '../src/jdtakeoff/engine/words.js';
import { wallsOf, pairWalls, penLabelSupport } from '../src/jdtakeoff/engine/ducts.js';
import { unitsBeside, linesSideBySide, linerInside, louverOutline, pipeText, INSTRUMENT_TAG, instrumentOf } from '../src/jdtakeoff/engine/notduct.js';
import { offsetsOf } from '../src/jdtakeoff/engine/ductgraph.js';
import { placeVavBoxes, hungBoxesNear } from '../src/jdtakeoff/engine/vavbox.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';
import { facesUnit, systemsAcrossFans, systemsAtFans } from '../src/jdtakeoff/engine/exports.js';

const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
// a page of text [text, x, y, size] and lines -> what readSheet reads (a 36 x 24 sheet, a frame line left of the title block)
function sheetOf(texts, segs = [], small = 8) {
  const glyphs = [];
  const room = Array.from({ length: 24 }, (_, i) => [`ROOM ${101 + i}`, 300 + 140 * (i % 6), 400 + 90 * Math.floor(i / 6), small]);
  for (const [t, x, y, size] of [...texts, ...room]) {
    let cx = x;
    for (const ch of t) { glyphs.push({ ch, x: cx, y, dx: 1, dy: 0, size, adv: 0.6 * size, f: 'F1', sp: ch === ' ' }); cx += 0.6 * size; }
  }
  const pg = { view: [0, 0, 2592, 1728], segs: [seg(2400, 40, 2400, 1690), ...segs], glyphs };
  return readSheet(pg, buildWords(glyphs.filter((g) => g.ch !== ' ')));
}

test('a view title written as big as its scale line, beside the view\'s number over the sheet\'s, is the view\'s title', () => {
  // the sheet's text mostly 11 pt (a title must be 1.3x that or 1.25x its scale line - this one is neither)
  const s = sheetOf([
    ['2', 160, 178, 9.5], ['M-1', 152, 165, 9.5],
    ['MECHANICAL DUCTWORK PLAN - LEVEL 1', 190, 176, 12.6],
    ['1/4" = 1\'-0"', 192, 162, 12.6],
    ['M-101', 2450, 80, 30],
  ], [], 11);
  const v = s.views.filter((x) => x.scale);
  assert.deepEqual(v.map((x) => [x.title, x.scale]), [['MECHANICAL DUCTWORK PLAN - LEVEL 1', '1/4" = 1\'-0"']]);
  // a note line of that size over a scale line, no drawing word in it: no title
  const n = sheetOf([['VERIFY ALL CLEARANCES IN FIELD', 190, 176, 12.6], ['1/4" = 1\'-0"', 192, 162, 12.6], ['M-101', 2450, 80, 30]], [], 11);
  assert.equal(n.views.filter((x) => x.scale).length, 0);
});

test('a plan\'s area is not cut by a section in a column beside it when a row of sections across the top runs over the gap', () => {
  const lines = [];
  // the plan, lower left: x 160 to 1300, y 130 to 1150
  for (let y = 130; y <= 1150; y += 40) lines.push(seg(160, y, 1300, y));
  for (let x = 160; x <= 1300; x += 60) lines.push(seg(x, 130, x, 1150));
  // a section in a column at the right: x 1500 to 2300, y 720 to 1150
  for (let y = 720; y <= 1150; y += 40) lines.push(seg(1500, y, 2300, y));
  // a row of sections across the top: the second runs from x 1000 over the gap to 2300
  for (let y = 1230; y <= 1650; y += 40) { lines.push(seg(160, y, 900, y)); lines.push(seg(1000, y, 2300, y)); }
  const s = sheetOf([
    ['FIRST FLOOR DUCTWORK PLAN', 150, 100, 18], ['SCALE: 1/4" = 1\'-0"', 152, 80, 10],
    ['AHU SECTION', 1500, 700, 18], ['SCALE: 1/4" = 1\'-0"', 1502, 680, 10],
    ['SECTION A', 150, 1200, 18], ['SCALE: 1/4" = 1\'-0"', 152, 1180, 10],
    ['SECTION B', 1000, 1200, 18], ['SCALE: 1/4" = 1\'-0"', 1002, 1180, 10],
    ['M-101', 2450, 80, 30],
  ], lines);
  const plan = s.views.find((v) => /PLAN/.test(v.title));
  assert.ok(plan.y1 > 1100, `the plan reaches up to the top row (${plan.y1}), not the section beside it (700)`);
  assert.ok(plan.x1 > 1300 && plan.x1 < 1500, `and stops at the gap before the section (${plan.x1})`);
});

test('a lined duct\'s liner (a lighter dashed line just inside both walls) does not undo its walls; one line between them still does', () => {
  // a 28" duct at 1/4" (42 pt) running up, its ends closed; the liner 3 pt inside each wall, in 7 pt dashes
  const walls = wallsOf([seg(0, 0, 0, 120), seg(42, 0, 42, 120), seg(0, 0, 42, 0), seg(0, 120, 42, 120)]);
  const dashes = (x) => Array.from({ length: 12 }, (_, i) => seg(x, i * 10, x, i * 10 + 7));
  const pairs = (inner) => pairWalls(walls, { minPt: 2.6, maxPt: 60, inner: wallsOf(inner, { minLen: 2 }) }).filter((b) => Math.abs(b.d - 42) < 0.5);
  assert.equal(pairs([]).length, 1, 'alone, the walls pair');
  assert.equal(pairs([...dashes(3), ...dashes(39)]).length, 1, 'with its liner inside both walls: still one duct');
  assert.equal(pairs(dashes(21)).length, 0, 'a lighter line down its middle (a duct in another pen between two walls): not');
  assert.equal(pairs(dashes(3)).length, 0, 'a line along one wall only (a grille\'s edge beside a wall): not');
});

// a stretch along x from x0 to x1 at y, wIn wide at 1/8" (9 pt a foot), its walls as faces
const ppf = 9;
function stretch(x0, x1, y, wIn, { closed = false, fit = 0, size = null } = {}) {
  const dPt = (wIn / 12) * ppf, dir = [1, 0], nrm = [0, 1];
  const face = (r) => ({ dir, nrm, rho: r, u0: x0, u1: x1 });
  // (closed: a line across each end, as closedBox reads them)
  const across = (u) => ({ dir: nrm, nrm: [-dir[0], -dir[1]], rho: -u, u0: y - dPt / 2, u1: y + dPt / 2 });
  return { a: [x0, y], b: [x1, y], dir, nrm, u0: x0, u1: x1, rho: y, theta: 0, wIn, dPt, size, bands: [{ faces: [face(y - dPt / 2), face(y + dPt / 2)], fit, rungs: closed ? 2 : 0, rungWalls: closed ? [across(x0), across(x1)] : [] }] };
}
const text = (t, cx, cy, size = 6) => ({ t, cx, cy, x0: cx - t.length * size * 0.3, x1: cx + t.length * size * 0.3, y0: cy - size / 2, y1: cy + size / 2, size, ang: 0, at: null });

test('condensing units side by side on a pad read as one long box: their tags beside it name it, one for each 8 ft', () => {
  // two units' boxes in line: one 30" box 13 ft long; their tags just above it
  const pad = () => stretch(100, 220, 50, 30);
  const gap = () => stretch(155, 165, 50, 28); // the gap between the two boxes, read as a 28x28
  let found = [];
  let left = unitsBeside([pad(), gap(), stretch(0, 90, 200, 14)], [text('ACCU-1A', 130, 70), text('ACCU-1B', 190, 70)], ppf, found);
  assert.deepEqual(found.sort(), ['ACCU-1A', 'ACCU-1B']);
  assert.equal(left.length, 1, 'the box and the piece between the units go; the duct away from them stays');
  // one unit's tag by 13 ft of it: no (a long duct by a condensing unit is the duct)
  assert.equal(unitsBeside([pad()], [text('ACCU-1A', 130, 70)], ppf, []).length, 1);
  // a tag with a leader ending on the units' outer casing, a few points off the inner box that paired
  found = [];
  unitsBeside([pad()], [{ ...text('ACU-1', 130, 90), at: [130, 66] }, { ...text('ACU-2', 190, 90), at: [190, 66] }], ppf, found);
  assert.deepEqual(found.sort(), ['ACU-1', 'ACU-2']);
  // other units' tags (a fan coil's) do not name a long box
  assert.equal(unitsBeside([pad()], [text('FCU-1', 130, 70), text('FCU-2', 190, 70)], ppf, []).length, 1);
});

test('a duct\'s end facing a unit within 2 ft runs to it (its transition drawn as tapered lines); beside it or at an angle, not', () => {
  const u = { dir: [1, 0], nrm: [0, 1], u0: 100, u1: 150, rho: 50, dPt: 40 };
  assert.ok(facesUnit([85, 50], [40, 50], u, 2 * ppf), '15 pt short, straight at it');
  assert.ok(!facesUnit([75, 50], [30, 50], u, 2 * ppf), '25 pt short: more than 2 ft');
  assert.ok(!facesUnit([85, 90], [40, 90], u, 2 * ppf), 'running past beside it');
  assert.ok(!facesUnit([85, 50], [55, 20], u, 2 * ppf), 'at 45 degrees');
  assert.ok(facesUnit([125, 20], [125, -20], u, 2 * ppf), 'into its side, square to it');
});

test('a run through an inline fan keeps its system: the run past the fan with no system of its own takes the labelled side\'s', () => {
  const runs = [
    { id: 'RA-1', sys: 'RA', start: { k: 'riser' }, end: { k: 'unit', tag: 'RF-1' } },
    { id: 'SA-1', sys: 'SA', _weakSys: true, start: { k: 'unit', tag: 'RF-1' }, end: { k: 'cap' } },
    { id: 'SA-2', sys: 'SA', _weakSys: true, start: { k: 'unit', tag: 'AHU-1' }, end: { k: 'cap' } },
    { id: 'RA-2', sys: 'RA', start: { k: 'unit', tag: 'AHU-1' }, end: { k: 'open' } },
  ];
  const named = [];
  systemsAcrossFans(runs, (r, sys, why) => { named.push([r.id, sys, why]); r.sys = sys; });
  assert.deepEqual(named, [['SA-1', 'RA', 'fan']], 'past the return fan: return; an air handler changes the air, so not past it');
  // two runs on a fan, neither sure: nothing to take
  const weak = [{ id: 'SA-1', sys: 'SA', _weakSys: true, start: { k: 'unit', tag: 'EF-2' }, end: { k: 'cap' } }, { id: 'SA-2', sys: 'SA', _weakSys: true, start: { k: 'unit', tag: 'EF-2' }, end: { k: 'cap' } }];
  const none = [];
  systemsAcrossFans(weak, (r) => none.push(r.id));
  assert.deepEqual(none, []);
});

test('narrow lines side by side with no size, whose ends miss and with no line across them, are no duct', () => {
  assert.ok(linesSideBySide(stretch(0, 300, 50, 6, { fit: 0.85 })), 'three refrigerant lines each turning on its own');
  assert.ok(!linesSideBySide(stretch(0, 300, 50, 6, { fit: 0.1 })), 'walls that start and end together: a duct');
  assert.ok(!linesSideBySide(stretch(0, 300, 50, 6, { fit: 0.85, closed: true })), 'a line across it: a duct');
  assert.ok(!linesSideBySide(stretch(0, 300, 50, 6, { fit: 0.85, size: { w: 6, d: 6 } })), 'a size of its own: a duct');
  assert.ok(!linesSideBySide(stretch(0, 300, 50, 14, { fit: 0.85 })), '10" and wider: left to the other rules');
});

test('a run with no system of its own ending at an exhaust fan (its tag under its box, within 3 ft) is exhaust', () => {
  const run = (id, end) => ({ id, sys: 'SA', _weakSys: true, pts: [[0, 0], [0, 10]], start: { k: 'riser' }, end });
  const runs = [run('SA-1', { k: 'open' }), run('SA-2', { k: 'unit', tag: 'RF-2' }), run('SA-3', { k: 'open' }), { ...run('SA-4', { k: 'open' }), _weakSys: false }];
  runs[2].pts = [[40, 0], [40, 10]];
  runs[3].pts = [[1, 0], [1, 10]];
  const named = [];
  systemsAtFans(runs, (r, sys, why) => { named.push([r.id, sys, why]); r.sys = sys; }, [{ tag: 'EF-1', xy: [0.5, 12.4] }, { tag: 'UH-1', xy: [40, 11] }]);
  assert.deepEqual(named, [['SA-1', 'EA', 'fan'], ['SA-2', 'RA', 'fan']], 'by the exhaust fan\'s tag; on the return fan; not by a unit heater; not a run whose system is sure');
});

test('a louver drawn as a thin box at the wall, its note\'s leader ending on it, is the louver, not a 6" duct', () => {
  const lv = stretch(100, 190, 50, 6);
  assert.ok(louverOutline(lv, [[150, 52]]), 'the leader ends on it');
  assert.ok(!louverOutline(lv, [[150, 80]]), 'a leader ending elsewhere');
  assert.ok(!louverOutline(stretch(100, 190, 50, 6, { size: { w: 6, d: 6 } }), [[150, 52]]), 'a labelled 6" duct');
  assert.ok(!louverOutline(stretch(100, 190, 50, 36), [[150, 52]]), 'the plenum behind it (36" wide)');
});

test('an unsized pair wholly inside a wider duct, along it, is that duct\'s liner outline', () => {
  const duct = stretch(0, 300, 50, 12);
  assert.ok(linerInside(stretch(10, 290, 50, 6), [duct]), 'inside it the whole way');
  assert.ok(!linerInside(stretch(10, 290, 50, 6, { size: { w: 6, d: 6 } }), [duct]), 'a labelled duct stacked over it');
  assert.ok(!linerInside(stretch(200, 500, 50, 6), [duct]), 'only a third of it inside: a duct running on past it');
  assert.ok(!linerInside(stretch(10, 290, 70, 6), [duct]), 'beside it, not inside');
  assert.ok(!linerInside(stretch(10, 290, 50, 11), [duct]), 'nearly as wide: left to the other rules');
});

// a stretch from a to b, wIn wide (at 9 pt a foot)
function S(a, b, wIn) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null };
}

test('an S-bend of two radius elbows back to back (drawn in chords) jogging 2-1/2 widths over is one offset; straight lines alone are not', () => {
  // a 28" duct (21 pt) coming down to y 150, and on 50 pt over from y 110 down
  const st = [S([0, 300], [0, 150], 28), S([50, 110], [50, 0], 28)];
  const chords = [];
  for (const off of [-10.5, 10.5]) {
    let prev = null;
    for (let k = 0; k <= 10; k++) {
      const t = k / 10, p = [50 * (3 * t * t - 2 * t * t * t) + off, 150 - 40 * t];
      if (prev) chords.push(seg(prev[0], prev[1], p[0], p[1]));
      prev = p;
    }
  }
  assert.equal(offsetsOf(st, new SegIndex(chords), chords).length, 1);
  const two = [seg(-10.5, 150, 39.5, 110), seg(10.5, 150, 60.5, 110)];
  assert.equal(offsetsOf(st, new SegIndex(two), two).length, 0, 'two angled lines that far over: not one duct');
});

test('the duct pen is the one the size labels agree with, not a heavier pen that outlines only the units', () => {
  // at 1/4" (18 pt a foot): a 20x12 duct's walls 30 pt apart; a unit's box in a heavier pen, 60 pt across
  const ducts = [seg(0, 100, 300, 100), seg(0, 130, 300, 130)];
  const unit = [seg(400, 100, 520, 100), seg(400, 160, 520, 160), seg(400, 100, 400, 160), seg(520, 100, 520, 160)];
  const labels = [{ w: 20, d: 12, cx: 150, cy: 145 }, { w: 20, d: 12, cx: 60, cy: 90 }];
  assert.equal(penLabelSupport(ducts, labels, 18), 2, 'both labels sit by walls 20" apart');
  assert.equal(penLabelSupport(unit, labels, 18), 0, 'the unit pen: none');
});

test('notes naming a pipe, and instruments\' tags, are no duct\'s', () => {
  for (const t of ['RS/RL UP TO LEVEL 2', 'R/RL DOWN TO LOWER LEVEL', 'REFRIGERANT PIPING (ACU-1)', 'CONDENSATE DRAIN', '1" CD UP TO LEVEL 2']) assert.ok(pipeText(t), t);
  for (const t of ['24x12 SA', '26" x 24" RA UP', 'RL-1', 'RETURN AIR']) assert.ok(!pipeText(t), t);
  for (const t of ['AFMS-1', 'T-4', 'TT', 'H-1', 'SD', 'D-3-1']) assert.ok(INSTRUMENT_TAG.test(t), t);
  for (const t of ['AHU-1', 'VAV-3', 'CD-2', 'RF-1']) assert.ok(!INSTRUMENT_TAG.test(t), t);
  // an airflow station's small box on a duct's side, its tag's leader ending on it
  const box = stretch(100, 115, 50, 6);
  assert.equal(instrumentOf(box, [{ l: text('AFMS-1', 130, 70), at: [108, 51] }], ppf), 'AFMS-1');
  assert.equal(instrumentOf(stretch(100, 160, 50, 6), [{ l: text('AFMS-1', 130, 70), at: [108, 51] }], ppf), null, 'longer than 3 ft: no instrument');
});

test('an inline fan\'s own closed box beside its tag is the fan (its ducts run to it); a long duct by a fan\'s tag is not', () => {
  const found = [];
  const left = unitsBeside([stretch(100, 125, 50, 16, { closed: true }), stretch(0, 90, 200, 14)], [text('VF-3', 112, 66)], ppf, found);
  assert.deepEqual(found, ['VF-3']);
  assert.equal(left.length, 1, 'the fan\'s box goes; the duct away from it stays');
  assert.equal(unitsBeside([stretch(100, 400, 50, 14, { closed: true })], [text('IF-1', 250, 66)], ppf, []).length, 1, 'a 33 ft capped duct by an inline fan\'s tag stays');
  assert.equal(unitsBeside([stretch(100, 125, 50, 16, { closed: true })], [text('EF-2', 112, 66)], ppf, []).length, 1, 'an exhaust fan\'s tag: the older reading (its ducts are what the plan draws)');
});

test('a VAV box whose controls are closed boxes of the duct\'s pen hung on its casing\'s wall is placed there (no fine-line controls box, no leader)', () => {
  // at 1/4" (18 pt a foot): a 12" casing (18 pt) along x from 0 to 200 at y 100; its controls 1.5 ft x 0.5 ft (27 x 9 pt)
  // hung under its wall (y 109 to 118), x 60 to 87; the tag 5 ft off, under it
  const pf = 18;
  const casing = (() => { const a = [0, 100], b = [200, 100]; return { a, b, dir: [1, 0], nrm: [0, 1], u0: 0, u1: 200, rho: 100, dPt: 18, wIn: 12, size: null, vav: null }; })();
  const box = (x0, y0, x1, y1) => [seg(x0, y0, x1, y0), seg(x1, y0, x1, y1), seg(x1, y1, x0, y1), seg(x0, y1, x0, y0)];
  const run = (lines, tag = { tag: 'V-1', x: 74, y: 190 }) => placeVavBoxes([casing], [tag], { segs: [], index: new SegIndex([]), thin: () => true, ductSegs: lines, ductIndex: new SegIndex(lines), ptPerFt: pf });
  assert.equal(hungBoxesNear(74, 150, box(60, 109, 87, 118), new SegIndex(box(60, 109, 87, 118)), { ptPerFt: pf }).length, 1, 'the closed box is found');
  const p = run(box(60, 109, 87, 118));
  assert.equal(p.length, 1);
  assert.ok(p[0].u0 <= 74 && p[0].u1 >= 74 && p[0].controls.hung, `on the casing by its controls (${p[0].u0} to ${p[0].u1})`);
  assert.equal(run(box(60, 125, 87, 134)).length, 0, 'a box 7 pt off the wall hangs on nothing');
  assert.equal(run(box(60, 109, 160, 118)).length, 0, 'a 5.6 ft box is no controls box');
  assert.equal(run(box(60, 109, 87, 118), { tag: 'V-1', x: 74, y: 260 }).length, 0, 'a tag more than 7 ft off names nothing');
});
