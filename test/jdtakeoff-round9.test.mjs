// Round 9 (the round 8 leftovers): a duct with lines across it keeps its wall from a less sure pair beside it (the gap to a
// pipe's line beyond it); a double line only as long as one dash of a dashed line across from another line is no duct; a
// new duct ending across an existing main drawn lighter taps it; a box set on existing mains has its inlets there; a duct
// stopping just past a unit's corner turns into the unit. Made-up geometry and tags, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls } from '../src/jdtakeoff/engine/ducts.js';
import { notDuct, notDuctFlags, lineIndex, dashOfLine } from '../src/jdtakeoff/engine/notduct.js';
import { existingAcross } from '../src/jdtakeoff/engine/endsymbols.js';
import { designTakeoff, turnsInto } from '../src/jdtakeoff/engine/exports.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const ppf = 9;
const seg = (x1, y1, x2, y2, p = 0) => ({ x1, y1, x2, y2, p });

test('a duct with lines across it keeps its walls from less sure pairs beside it (the gaps to the lines beyond)', () => {
  const segs = [
    seg(0, 0, 90, 0), seg(0, 18, 60, 18), // a 24" duct: its walls (one stops short: they do not end together)
    seg(10, 0, 10, 18), seg(40, 0, 40, 18), // lines across it: its joints
    seg(10, 22, 80, 22), // a pipe's line 4 points beyond one wall
    seg(20, -4, 90, -4), // and a line 4 points beyond the other
  ];
  const bands = pairWalls(wallsOf(segs), { minPt: 2.6, maxPt: 48, segs });
  const duct = bands.find((b) => Math.abs(b.d - 18) < 0.01);
  assert.ok(duct, `the duct stays (${bands.map((b) => b.d.toFixed(1)).join(', ')})`);
  assert.equal(duct.rungs, 2);
  // (the gaps beside it, no lines across them and walls that do not end together, stay as pairs for the rules after)
  assert.equal(bands.filter((b) => Math.abs(b.d - 4) < 0.01).length, 2);
});

// a stretch from (x0, y) to (x1, y), wIn wide, its faces given (walls along x: theta 0, rho = y)
const face = (rho, u0, u1) => ({ theta: 0, rho, u0, u1, len: u1 - u0, dir: [1, 0], nrm: [0, 1] });
const stretch = (x0, x1, y, wIn, faces) => {
  const dPt = (wIn / 12) * ppf;
  return { a: [x0, y], b: [x1, y], dir: [1, 0], nrm: [0, 1], u0: x0, u1: x1, rho: y, theta: 0, wIn, dPt, size: null, bands: [{ faces, rungWalls: [] }] };
};

test('a double line only as long as one dash of a dashed line, across from another line, is no duct', () => {
  // a dashed line at y 100: dashes 9 points long, 3 apart, x 0 to 117; a solid line 21 points above it (a 28" "duct")
  const dashes = [0, 12, 24, 36, 48, 60, 72, 84, 96, 108].map((u) => face(100, u, u + 9));
  const solid = face(121, 30, 75);
  const walls = [...dashes, solid];
  const lineOf = lineIndex(walls);
  assert.equal(dashOfLine(dashes[4], lineOf), true, 'a dash with dashes before and after it, gaps alike');
  assert.equal(dashOfLine(dashes[0], lineOf), false, 'the first dash: nothing before it');
  assert.equal(dashOfLine(solid, lineOf), false, 'a line alone');
  const st = stretch(48, 57, 110.5, 28, [dashes[4], { ...solid, u0: 48, u1: 57 }]);
  const r = notDuct([st], { lines: [], ptPerFt: ppf, walls });
  assert.deepEqual(r.out.map((o) => o.why), ['dashes']);
  assert.match(notDuctFlags(r.out)[0], /1 double line only as long as one piece of a line drawn in pieces \(a dashed pipe\) left out/);
  // a duct's wall broken where a main crosses it: the gaps either side are the main's width and something else's - a duct
  const broken = [face(100, 0, 40), face(100, 58, 70), face(100, 73, 120)];
  assert.equal(dashOfLine(broken[1], lineIndex([...broken, solid])), false, 'gaps of 18 and 3 points: no dash pattern');
  // longer than its dash: a duct whose wall is in one piece there
  const long = stretch(40, 75, 110.5, 28, [face(100, 40, 75), { ...solid, u0: 40, u1: 75 }]);
  assert.equal(notDuct([long], { lines: [], ptPerFt: ppf, walls: [...walls, face(100, 40, 75)] }).keep.length, 1);
  // without the walls (as before): kept
  assert.equal(notDuct([stretch(48, 57, 110.5, 28, [dashes[4], { ...solid, u0: 48, u1: 57 }])], { lines: [], ptPerFt: ppf }).keep.length, 1);
});

test('a new duct ending across an existing main drawn lighter taps it; not grey casework, not a fine leader, not lines short of its width', () => {
  // pens: 0 the duct's (1.26), 1 a lighter black (0.5), 2 a grey (0.5, #979797), 3 a fine leader (0.18)
  const paths = [{ w: 1.26 }, { w: 0.5, color: '#000000' }, { w: 0.5, color: '#979797' }, { w: 0.18, color: '#000000' }];
  const ctx = (segs) => ({ segs, index: new SegIndex(segs), paths });
  // a 12" duct (9 points) going right, its end at x 100, y 200; the existing main's walls across its way (along y)
  const end = { p: [100, 200], out: [1, 0], d: 9 };
  const main = (x0, gap, pen = 1, reach = 20) => [seg(x0, 200 - reach, x0, 200 + reach, pen), seg(x0 + gap, 200 - reach, x0 + gap, 200 + reach, pen)];
  const opt = { ductPen: 1.26, ptPerFt: ppf };
  assert.equal(existingAcross(end, ctx(main(100.5, 13.5)), opt), true, 'an 18" existing main right at its end');
  assert.equal(existingAcross(end, ctx(main(97, 13.5)), opt), true, 'its end 3 points into the main (the nearer wall short of it by 4" at most)');
  assert.equal(existingAcross(end, ctx(main(100.5, 13.5, 2)), opt), false, 'grey: the architecture, casework');
  assert.equal(existingAcross(end, ctx(main(100.5, 13.5, 3)), opt), false, 'a fine line: leaders, dimensions');
  assert.equal(existingAcross(end, ctx(main(100.5, 13.5, 0)), opt), false, 'in the duct\'s own pen: new duct');
  assert.equal(existingAcross(end, ctx(main(100.5, 13.5, 1, 3)), opt), false, 'lines short of the duct\'s width: not a main across its way');
  assert.equal(existingAcross(end, ctx(main(106, 13.5)), opt), false, 'the main 6 points (8") past its end: not at it');
  assert.equal(existingAcross(end, ctx(main(100.5, 40)), opt), false, 'walls further apart than twice its width and a foot');
  assert.equal(existingAcross(end, ctx([seg(100.5, 180, 100.5, 220, 1)]), opt), false, 'one line alone');
  // drawn in pieces along its line (broken under a tag): counts by the pieces together
  const pieces = [seg(100.5, 180, 100.5, 198, 1), seg(100.5, 199, 100.5, 220, 1), seg(114, 180, 114, 220, 1)];
  assert.equal(existingAcross(end, ctx(pieces), opt), true);
});

test('a duct\'s end turns into a unit beside its way: just past the unit\'s corner, the unit to one side within 2 ft', () => {
  // a 12" duct (9 points) along x ending at (100, 50); the units as stretches' shapes (along dir from u0 to u1, rho across)
  const unit = (u0, u1, rho, dPt) => ({ dir: [1, 0], nrm: [0, 1], u0, u1, rho, dPt });
  const p = [100, 50], q = [40, 50];
  assert.equal(turnsInto(p, q, 9, unit(95, 140, 70, 20), 18), true, 'beside it, 10 points off its line');
  assert.equal(turnsInto(p, q, 9, unit(104, 140, 70, 20), 18), true, 'starting 4 points past its end');
  assert.equal(turnsInto(p, q, 9, unit(105, 140, 50, 20), 18), false, 'ahead across its line: the older rule\'s (onUnitBox)');
  assert.equal(turnsInto(p, q, 9, unit(95, 140, 90, 20), 18), false, '30 points off: more than 2 ft');
  assert.equal(turnsInto(p, q, 9, unit(40, 90, 70, 20), 18), false, 'behind its end');
  assert.equal(turnsInto(p, q, 9, unit(112, 140, 70, 20), 18), false, 'further on than it is wide');
});

// a plan as the reading gives it: stretches, runs with their ends, the units' boxes
function S(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}
const R = (w, d) => ({ shape: 'rect', w, d });
// a unit drawn as a box (a stretch's shape with its tag), dPt points deep
const U = (tag, a, b, dPt) => ({ ...S(a, b, (dPt / ppf) * 12), tag });
const planOf = (stretches, runs, extra = {}) => ({ page: 2, sheet: 'M-2', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000], flags: [], rooms: [], tags: [], vavs: [], devices: [], stretches, runs, ...extra });

test('the design: a tap on an existing main, a box set on existing mains, a duct turned into a unit beside it', () => {
  const stretches = [
    S([100, 300], [400, 300], 12, { size: R(12, 10), label: '12x10 SA', sys: 'SA' }), // taps an existing main at its start
    S([100, 600], [300, 600], 12, { size: R(12, 10), label: '12x10 EA', sys: 'EA' }), // ends just past a unit's corner
    S([500, 100], [700, 100], 16, { size: R(16, 10), sys: 'SA' }), // DD-1's discharge
  ];
  const plan = planOf(stretches, [
    { stretches: [0], parts: [[0]], pts: [[100, 300], [400, 300]], sizes: [R(12, 10)], start: { kind: 'open', existing: true, tapExisting: true }, end: { kind: 'cap' } },
    { stretches: [1], parts: [[1]], pts: [[100, 600], [300, 600]], sizes: [R(12, 10)], start: { kind: 'cap' }, end: { kind: 'open' } },
    { stretches: [2], parts: [[2]], pts: [[500, 100], [700, 100]], sizes: [R(16, 10)], start: { kind: 'cap' }, end: { kind: 'cap' } },
  ], {
    unitShapes: [U('DH-9', [296, 630], [380, 630], 40)],
    vavs: [{ tag: 'DD-1', x: 480, y: 100, label: [470, 95, 490, 105], existingInlets: true }],
  });
  const d = designTakeoff({ airTypes: {}, takeoffSchedules: { vav: [{ tag: 'DD-1', cooling_cfm_max: 600, inlet_dia_in: 10, hot_inlet_dia_in: 8 }] } }, plan, { file: 'x.pdf' });
  const run = (k) => d.runs.find((r) => r.src === k);
  assert.deepEqual(run(0).start, { k: 'open', existing: true, tap_existing: true });
  assert.deepEqual(run(1).end, { k: 'unit', tag: 'DH-9' }, 'its open end beside the unit: into it');
  const v = d.vavs.find((x) => x.tag === 'DD-1');
  assert.equal(v.inlet_existing, true);
  assert.equal(v.hot_inlet_existing, true, 'a dual duct terminal: its hot deck too');
  // a single duct box: its inlet only; a box not set on existing duct: neither
  const d2 = designTakeoff({ airTypes: {}, takeoffSchedules: { vav: [{ tag: 'DD-1', cooling_cfm_max: 600, inlet_dia_in: 10 }] } }, { ...plan, vavs: [{ ...plan.vavs[0] }] }, { file: 'x.pdf' });
  assert.equal(d2.vavs[0].inlet_existing, true);
  assert.equal(d2.vavs[0].hot_inlet_existing, undefined);
  const d3 = designTakeoff({ airTypes: {}, takeoffSchedules: {} }, { ...plan, vavs: [{ ...plan.vavs[0], existingInlets: false }] }, { file: 'x.pdf' });
  assert.equal(d3.vavs[0].inlet_existing, undefined);
});

test('a short duct between two ends at one unit is not turned into it twice (a stub beside its own unit)', () => {
  const stretches = [S([300, 600], [340, 600], 12, { size: R(12, 10), sys: 'EA' })];
  const plan = planOf(stretches, [
    { stretches: [0], parts: [[0]], pts: [[300, 600], [340, 600]], sizes: [R(12, 10)], start: { kind: 'open' }, end: { kind: 'open' } },
  ], { unitShapes: [U('DH-9', [296, 625], [344, 625], 30)] });
  const d = designTakeoff({ airTypes: {}, takeoffSchedules: {} }, plan, { file: 'x.pdf' });
  const ends = [d.runs[0]?.start, d.runs[0]?.end];
  assert.equal(ends.filter((e) => e?.k === 'unit' && e.tag === 'DH-9').length, 1, `one end into DH-9 (${JSON.stringify(ends)})`);
});
