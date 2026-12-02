// Detail Level on a shop drawing's duct plan (0.82.0, update E2; ductplan.js coarseItem / fineItems, shopstrips.js
// keyPlanOf single): Coarse draws a duct line by its center line (single line) with a narrow band round it that the
// background and the labels keep off, Medium double line as before, Fine a lined duct's liner dashed inside its walls;
// the title block's key plan single line. Made-up takeoffs (feet in, inches out), as TAKEOFF reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob, pieceLiner } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { planItems, planCurves, coarseItem, coarseItems, fineItems, bandAround, detailOf, DETAIL_LEVELS } from '../src/drawings/ductplan.js';
import { keyPlanOf } from '../src/drawings/shopstrips.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const modelOf = (job) => buildModel(job, { standards: STD });
const polyLen = (pl) => { let s = 0; for (let k = 0; k + 3 < pl.length; k += 2) s += Math.hypot(pl[k + 2] - pl[k], pl[k + 3] - pl[k + 1]); return s; };
const sumLen = (list) => list.reduce((s, pl) => s + polyLen(pl), 0);
const run = (id, pts, size, z, extra = {}) => ({ id, sys: 'SA', pts, sizes: [size], zs: [z], start: { k: 'cap' }, end: { k: 'cap' }, ...extra });

test('the levels: Coarse, Medium, Fine; a view with none is Medium', () => {
  assert.deepEqual(DETAIL_LEVELS.map((L) => L.value), ['coarse', 'medium', 'fine']);
  assert.equal(detailOf({}), 'medium');
  assert.equal(detailOf({ detailLevel: 'coarse' }), 'coarse');
  assert.equal(detailOf({ detailLevel: 'fine' }), 'fine');
  assert.equal(detailOf({ detailLevel: 'nonsense' }), 'medium');
  // (a detail view's own `detail` is its circle, not a level)
  assert.equal(detailOf({ type: 'detail', detail: { c: [0, 0], r: 2, letter: 'A' } }), 'medium');
});

test('Coarse: a straight is its center line alone, its band narrow; its joints go, its caps stay', () => {
  // 12' of 24x14 east, then up a riser at its end
  const job = jobOf({ runs: [run('S-1', [[0, 0], [12, 0]], [24, 14], 10.5)] });
  const items = planItems(modelOf(job));
  const half = 2;
  const straight = items.find((it) => it.kind === 'straight');
  const c = coarseItem(straight, half);
  assert.deepEqual(c.lines.map((l) => l.cls), ['duct'], 'one line');
  assert.ok(Math.abs(polyLen(c.lines[0].pts) - 144) < 1e-6, `as long as the duct (${polyLen(c.lines[0].pts)})`);
  assert.ok(c.lines[0].pts.filter((_, i) => i % 2 === 1).every((y) => Math.abs(y) < 1e-6), 'on its center line (y = 0)');
  // its band: 2" either side (the background and the labels keep that far off)
  const ys = c.feet[0].map((p) => p[1]);
  assert.ok(Math.abs(Math.max(...ys) - 2) < 1e-6 && Math.abs(Math.min(...ys) + 2) < 1e-6, `band ${Math.min(...ys)}..${Math.max(...ys)}`);
  // the double line it came from is left as it was
  assert.equal(straight.lines.filter((l) => l.cls === 'duct').length, 2);
  // joints have no center line: as they are (planCurves draws them; single line leaves them out below)
  const all = coarseItems(items, half);
  const lines = all.flatMap((it) => it.lines);
  assert.ok(all.filter((it) => it.kind === 'joint').every((it) => !it.lines.length), 'a joint draws nothing single line');
  assert.ok(lines.filter((l) => l.cls === 'cap').length === 2, 'the two caps stay (a bar across each end)');
});

test('Coarse: a square elbow\'s line turns at its corner; a tap\'s line runs on to its main\'s center line', () => {
  const job = jobOf({ runs: [
    run('SA-1', [[0, 0], [20, 0], [20, 20]], [24, 14], 10.5, { sizes: [[24, 14], [24, 14]], zs: [10.5, 10.5] }),
    run('SA-2', [[10, 0], [10, -15]], [12, 8], 10.5, { start: { k: 'tap', on: 'SA-1' } }),
  ] });
  const items = planItems(modelOf(job));
  const el = items.find((it) => it.kind === 'elbow');
  assert.ok(el, 'an elbow');
  const ce = coarseItem(el, 1);
  const pts = ce.lines.find((l) => l.cls === 'duct').pts;
  // its line passes through the run's corner (240, 0)
  let near = Infinity;
  for (let k = 0; k + 1 < pts.length; k += 2) near = Math.min(near, Math.hypot(pts[k] - 240, pts[k + 1]));
  assert.ok(near < 1e-6 || el.lines.some((l) => l.cls === 'thin'), `through the corner or along its arc (${near})`);
  const collar = items.find((it) => it.kind === 'collar');
  assert.ok(collar?.center?.length, 'the tap\'s collar has a center line');
  const cc = coarseItem(collar, 1).lines.find((l) => l.cls === 'duct').pts;
  // the main 24" wide on y = 0: its side at y = -12; the collar's line starts on the main's center line (y = 0)
  const ysC = [cc[1], cc[cc.length - 1]];
  assert.ok(ysC.some((y) => Math.abs(y) < 1e-6), `its line starts at the main's center line (${ysC})`);
  assert.ok(ysC.some((y) => y < -12), `and runs out past the main's side (${ysC})`);
});

test('Coarse: a duct passing under another is broken where it crosses (by the band, not its width)', () => {
  // SA-1 east at 10'-6", RA-1 north across it 2' lower
  const job = jobOf({ runs: [
    run('SA-1', [[0, 0], [20, 0]], [24, 14], 10.5),
    { ...run('RA-1', [[10, -10], [10, 10]], [18, 10], 8.5), sys: 'RA' },
  ] });
  const items = planItems(modelOf(job));
  const half = 2;
  const cv = planCurves(coarseItems(items, half));
  // the hidden part is RA-1's line under SA-1's band: 4" (2" each side), where double line hides 24"
  const hid = sumLen(cv.hidden);
  assert.ok(Math.abs(hid - 2 * half) < 0.5, `the lower line's hidden piece ${hid.toFixed(2)}" (the band, 4")`);
  const dbl = planCurves(items);
  assert.ok(sumLen(dbl.hidden) > 40, `double line: its two walls hidden across the 24" duct (${sumLen(dbl.hidden).toFixed(1)}")`);
});

test('Fine: a lined duct\'s liner dashed inside each wall, as thick as its liner; an unlined one as it was', () => {
  const job = jobOf({ runs: [
    run('SA-1', [[0, 0], [12, 0]], [24, 14], 10.5, { walls: ['lined'], liners: [1] }),
    run('SA-2', [[0, 10], [12, 10]], [24, 14], 10.5),
  ] });
  const model = modelOf(job);
  const items = planItems(model);
  const linerOf = (it) => pieceLiner(job, model.pieces[it.mi], STD)?.t || 0;
  const fine = fineItems(items, linerOf);
  const lined = fine.find((it) => it.kind === 'straight' && model.pieces[it.mi].run === 'SA-1');
  const liner = lined.lines.filter((l) => l.cls === 'liner');
  assert.equal(liner.length, 2, 'one inside each wall');
  // the liner 1" in from each wall (the walls the sheet metal: 26" when the drawings give clear inside sizes)
  const walls = lined.lines.filter((l) => l.cls === 'duct').map((l) => l.pts[1]).sort((a, b) => a - b);
  const ys = liner.map((l) => l.pts[1]).sort((a, b) => a - b);
  assert.ok(Math.abs(ys[0] - (walls[0] + 1)) < 1e-6 && Math.abs(ys[1] - (walls[1] - 1)) < 1e-6, `1" in from each wall (walls ${walls}, liner ${ys})`);
  assert.equal(lined.liner, 1);
  const plain = fine.find((it) => it.kind === 'straight' && model.pieces[it.mi].run === 'SA-2');
  assert.ok(!plain.lines.some((l) => l.cls === 'liner'), 'no liner on an unlined duct');
  // a liner too thick for the duct is not drawn
  const thick = fineItems(items, () => 13);
  assert.ok(!thick.some((it) => it.lines.some((l) => l.cls === 'liner')));
  // planCurves gives the liner its own kind
  assert.ok(planCurves(fine).liner.length >= 2);
});

test('a band round a line: its outline half either side', () => {
  const b = bandAround([0, 0, 10, 0], 1);
  assert.equal(b.length, 4);
  assert.deepEqual(b.map((p) => p.map((x) => Math.round(x * 1e6) / 1e6)), [[0, 1], [10, 1], [10, -1], [0, -1]]);
  assert.equal(bandAround([0, 0, 0, 0], 1), null);
  assert.equal(bandAround([0, 0, 10, 0], 0), null);
});

test('the key plan single line: the duct by its center lines, as wide as the job', () => {
  const job = jobOf({ runs: [run('SA-1', [[0, 0], [20, 0], [20, 20]], [24, 14], 10.5, { sizes: [[24, 14], [24, 14]], zs: [10.5, 10.5] })] });
  const items = planItems(modelOf(job));
  const dbl = keyPlanOf(items), one = keyPlanOf(items, { single: true });
  assert.ok(dbl && one);
  // double line: closed outlines (their first point again at the end); single line: open center lines
  assert.ok(dbl.polys.every((pl) => pl.length >= 8 && pl[0] === pl[pl.length - 2] && pl[1] === pl[pl.length - 1]));
  assert.ok(one.polys.some((pl) => !(pl[0] === pl[pl.length - 2] && pl[1] === pl[pl.length - 1])), 'open lines');
  // the double line's extent takes in the duct's sides; single line its center lines (12" in from the 24" duct's sides)
  assert.ok(Math.abs(one.ext[1] - 0) < 1e-6 && Math.abs(dbl.ext[1] + 12) < 1e-6, `single ${one.ext} double ${dbl.ext}`);
});

test('Coarse leaves air devices, boxes and units as they are, and a riser its box with its marks', () => {
  const job = jobOf({
    air_types: [{ type: 'A', kind: 'diffuser', face: [24, 24], neck: 10, service: 'supply' }],
    terminals: [{ tag: 'S-1', type: 'A', xy: [30, 30] }],
    runs: [run('SA-1', [[0, 0], [12, 0]], [24, 14], 10.5, { end: { k: 'up' } })],
  });
  const items = planItems(modelOf(job));
  const parts = items.filter((it) => it.mp != null);
  assert.ok(parts.length >= 1, 'the air device is drawn');
  for (const it of parts) assert.equal(coarseItem(it, 2), it, `${it.kind}: as it is`);
  for (const it of items.filter((x) => x.vertical)) assert.equal(coarseItem(it, 2), it, 'a riser: its box and marks');
});
